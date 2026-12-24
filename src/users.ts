/**
 * Multi-user accounts, adapted from cf_outlook's functions/api/auth.ts
 * (GPL-3.0): PBKDF2 password hashing via WebCrypto, no dependencies.
 * The users table is optional — legacy single-admin (ADMIN_PASSWORD)
 * keeps working whether or not any user rows exist.
 */
export type Role = 'admin' | 'user';

export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: Role;
  disabled: number;
  created_at: string;
  updated_at: string;
}

const PBKDF2_ITERATIONS = 50_000;

function toHex(buf: ArrayBuffer | Uint8Array): string {
  return [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function fromHex(hex: string): Uint8Array {
  return new Uint8Array(hex.match(/.{1,2}/g)?.map((b) => parseInt(b, 16)) ?? []);
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    key,
    256
  );
  return toHex(bits);
}

export async function hashUserPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(password, salt, PBKDF2_ITERATIONS);
  return `$pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${hash}`;
}

export async function verifyUserPassword(password: string, stored: string): Promise<boolean> {
  const parts = (stored || '').split('$'); // ['', 'pbkdf2', iter, saltHex, hashHex]
  if (parts.length !== 5 || parts[1] !== 'pbkdf2') return false;
  const iterations = parseInt(parts[2], 10);
  if (!iterations || iterations > 600_000) return false;
  const computed = await derive(password, fromHex(parts[3]), iterations);
  const expected = parts[4];
  if (computed.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i++) diff |= computed.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

export function isValidUsername(u: string): boolean {
  return /^[A-Za-z0-9_.-]{3,32}$/.test(u);
}

/** First registered user becomes admin (cf_outlook behaviour); later users are plain users. */
export function roleForNewUser(existingUserCount: number): Role {
  return existingUserCount === 0 ? 'admin' : 'user';
}
