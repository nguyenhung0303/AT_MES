import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// The default applies only to accounts which have never set a password.
export const initialPassword = '1';
export const validPassword = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 256 && value.trim().length > 0;

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return 'scrypt-v1:' + salt.toString('hex') + ':' + key.toString('hex');
}

export async function matchesPassword(password: string, stored?: string) {
  if (stored === undefined) return password === initialPassword;
  if (typeof stored !== 'string' || !/^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{64}$/.test(stored)) return false;
  const [, salt, expected] = stored.split(':');
  const key = await derive(password, Buffer.from(salt, 'hex'));
  return timingSafeEqual(key, Buffer.from(expected, 'hex'));
}
