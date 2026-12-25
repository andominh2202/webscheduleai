import { prisma } from '@/lib/prisma';
import { getPasswordFingerprint } from '@/lib/password';

interface CachedUserAuth {
  exists: boolean;
  pwfp: string | null;
  expiresAt: number;
}

const CACHE_TTL_MS = 10_000;
const MAX_CACHE_ENTRIES = 2_000;

const globalForAuthCache = globalThis as unknown as {
  __wsUserAuthCache?: Map<string, CachedUserAuth>;
};

const cache =
  globalForAuthCache.__wsUserAuthCache ??
  (globalForAuthCache.__wsUserAuthCache = new Map<string, CachedUserAuth>());

function pruneCache(now: number) {
  for (const [key, entry] of cache.entries()) {
    if (entry.expiresAt <= now) {
      cache.delete(key);
    }
  }
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const excess = cache.size - MAX_CACHE_ENTRIES + 1;
    let removed = 0;
    for (const key of cache.keys()) {
      cache.delete(key);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export async function getCachedUserAuth(
  userId: string
): Promise<{ exists: boolean; pwfp: string | null }> {
  const now = Date.now();
  const cached = cache.get(userId);
  if (cached && cached.expiresAt > now) {
    return { exists: cached.exists, pwfp: cached.pwfp };
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, password: true },
  });

  const entry: CachedUserAuth = {
    exists: Boolean(user),
    pwfp: getPasswordFingerprint(user?.password ?? null),
    expiresAt: now + CACHE_TTL_MS,
  };

  if (cache.size >= MAX_CACHE_ENTRIES) {
    pruneCache(now);
  }
  cache.set(userId, entry);
  return { exists: entry.exists, pwfp: entry.pwfp };
}

export function invalidateUserAuthCache(userId: string): void {
  cache.delete(userId);
}
