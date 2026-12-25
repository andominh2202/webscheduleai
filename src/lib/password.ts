import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const PREFIX = 'scrypt';
const KEY_LENGTH = 64;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const key = (await scrypt(password, salt, KEY_LENGTH)) as Buffer;
  return `${PREFIX}$${salt}$${key.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  stored: string | null
): Promise<{ valid: boolean; legacy: boolean }> {
  if (!stored || !stored.startsWith(`${PREFIX}$`)) {
    return { valid: false, legacy: false };
  }
  const parts = stored.split('$');
  if (
    parts.length !== 3 ||
    !/^[0-9a-f]{32}$/.test(parts[1]) ||
    !/^[0-9a-f]{128}$/.test(parts[2])
  ) {
    return { valid: false, legacy: false };
  }
  const expected = Buffer.from(parts[2], 'hex');
  const actual = (await scrypt(password, parts[1], KEY_LENGTH)) as Buffer;
  return { valid: timingSafeEqual(expected, actual), legacy: false };
}

export function getPasswordFingerprint(storedHash: string | null | undefined): string | null {
  if (!storedHash) return null;
  return createHash('sha256').update(storedHash).digest('hex').slice(0, 16);
}
