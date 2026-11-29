import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function databaseUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.hostname.includes('pooler.supabase.com') && (!url.port || url.port === '5432')) {
      url.port = '6543';
    }
    url.searchParams.delete('pgbouncer');
    url.searchParams.delete('connection_limit');
    url.searchParams.delete('pool_timeout');
    return url.toString();
  } catch {
    return raw;
  }
}

const connectionString = databaseUrl();
const pool = new Pool({
  connectionString,
  max: 3,
  idleTimeoutMillis: 20000,
});
const adapter = new PrismaPg(pool);

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({ adapter });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}