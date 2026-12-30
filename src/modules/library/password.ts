import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    ),
  );
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, salt);
  return ['scrypt', salt, hash.toString('hex')].join('$');
}
export async function verifyPassword(password: string, encoded: string | null | undefined) {
  const [method, salt, hash] = encoded?.split('$') ?? [];
  const actual = await derive(password, salt ?? '00000000000000000000000000000000');
  const expected = Buffer.from(hash ?? '', 'hex');
  return (
    method === 'scrypt' && actual.length === expected.length && timingSafeEqual(actual, expected)
  );
}
