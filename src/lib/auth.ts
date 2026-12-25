import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import Google from 'next-auth/providers/google';
import crypto from 'crypto';
import { getPasswordFingerprint, verifyPassword } from '@/lib/password';
import { getCachedUserAuth } from '@/lib/auth-cache';
import { checkRateLimit, resetRateLimit } from '@/lib/rate-limit';
import { PrismaAdapter } from '@auth/prisma-adapter';
import { prisma } from '@/lib/prisma';

const hasAuthSecret = Boolean(process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET);
if (process.env.NODE_ENV === 'production' && !hasAuthSecret) {
  console.error(
    '[Auth Security Warning] AUTH_SECRET / NEXTAUTH_SECRET is not set in production!'
  );
}

const LOGIN_IDENTIFIER_LIMIT = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

const providers = [
  Credentials({
    name: 'credentials',
    credentials: {
      identifier: { label: 'Email hoặc Tên đăng nhập', type: 'text' },
      email: { label: 'Email', type: 'text' },
      password: { label: 'Mật khẩu', type: 'password' },
    },
    async authorize(credentials) {
      const rawIdentifier = String(
        credentials?.identifier ?? credentials?.email ?? ''
      )
        .trim()
        .toLowerCase();
      const password =
        typeof credentials?.password === 'string' ? credentials.password : '';

      if (!rawIdentifier || !password) return null;

      const rateLimitKey = `auth:login:id:${rawIdentifier}`;
      const rl = checkRateLimit(rateLimitKey, LOGIN_IDENTIFIER_LIMIT, LOGIN_WINDOW_MS);
      if (!rl.allowed) {
        return null;
      }

      let user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: { equals: rawIdentifier, mode: 'insensitive' } },
            { username: { equals: rawIdentifier, mode: 'insensitive' } },
          ],
        },
      });

      if (!user || !user.password) {
        return null;
      }

      const passwordCheck = await verifyPassword(password, user.password);
      if (!passwordCheck.valid) return null;

      resetRateLimit(rateLimitKey);

      if (!user.calendarToken) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: { calendarToken: crypto.randomBytes(16).toString('hex') },
        });
      }

      return {
        id: user.id,
        email: user.email,
        name: user.name,
        image: user.image,
        passwordFingerprint: getPasswordFingerprint(user.password),
      } as {
        id: string;
        email: string;
        name: string | null;
        image: string | null;
        passwordFingerprint: string | null;
      };
    },
  }),
  ...(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET
    ? [
        Google({
          clientId: process.env.AUTH_GOOGLE_ID,
          clientSecret: process.env.AUTH_GOOGLE_SECRET,
          authorization: {
            params: {
              scope:
                'openid email profile https://www.googleapis.com/auth/calendar.events',
              access_type: 'offline',
            },
          },
        }),
      ]
    : []),
];

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma),
  session: {
    strategy: 'jwt',
    maxAge: 30 * 24 * 60 * 60, // 30 days
  },
  trustHost:
    Boolean(process.env.AUTH_URL || process.env.NEXTAUTH_URL) ||
    process.env.NODE_ENV !== 'production',
  secret:
    process.env.AUTH_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    (process.env.NODE_ENV !== 'production'
      ? 'webschedule-super-secret-key-32chars-min-length-dev'
      : undefined),
  pages: {
    signIn: '/login',
  },
  providers,
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.pwfp =
          'passwordFingerprint' in user
            ? ((user as { passwordFingerprint?: string | null }).passwordFingerprint ?? null)
            : user.id
              ? (await getCachedUserAuth(user.id)).pwfp
              : null;
        return token;
      }

      if (token.id) {
        const state = await getCachedUserAuth(String(token.id));
        if (!state.exists || (token.pwfp ?? null) !== state.pwfp) {
          return null;
        }
      }

      return token;
    },
    async session({ session, token }) {
      if (session.user && token?.id) {
        session.user.id = token.id as string;
      }
      return session;
    },
  },
});
