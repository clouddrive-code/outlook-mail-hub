import { Context, Next } from 'hono';
import { hmacSign, hmacVerify, hashPassword } from './utils/crypto';
import { first } from './db';
import { unauthorized } from './response';
import type { AppEnv, Env, SessionUser, SettingRow } from './types';

const COOKIE_NAME = 'session';
const COOKIE_MAX_AGE = 7 * 24 * 60 * 60; // 7 days

export const LEGACY_ADMIN: SessionUser = { id: 0, username: 'admin', role: 'admin', legacy: true };

function expiry(): number {
  return Math.floor(Date.now() / 1000) + COOKIE_MAX_AGE;
}

/** Legacy single-admin session: payload `admin:<exp>` (unchanged format). */
export async function issueSessionCookie(secret: string): Promise<string> {
  const payload = `admin:${expiry()}`;
  return `${payload}.${await hmacSign(payload, secret)}`;
}

/** Multi-user session: payload `u:<id>:<role>:<exp>:<base64url(username)>`. */
export async function issueUserSessionCookie(secret: string, user: SessionUser): Promise<string> {
  const name = btoa(unescape(encodeURIComponent(user.username)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const payload = `u:${user.id}:${user.role}:${expiry()}:${name}`;
  return `${payload}.${await hmacSign(payload, secret)}`;
}

/** Parse + verify a session cookie; accepts both legacy and user payloads. */
export async function parseSession(cookieValue: string, secret: string): Promise<SessionUser | null> {
  const lastDot = cookieValue.lastIndexOf('.');
  if (lastDot === -1) return null;
  const payload = cookieValue.slice(0, lastDot);
  const sig = cookieValue.slice(lastDot + 1);
  if (!(await hmacVerify(payload, sig, secret))) return null;
  const parts = payload.split(':');
  const now = Math.floor(Date.now() / 1000);
  if (parts[0] === 'admin' && parts.length === 2) {
    return now < parseInt(parts[1], 10) ? LEGACY_ADMIN : null;
  }
  if (parts[0] === 'u' && parts.length === 5) {
    const [, id, role, exp, name] = parts;
    if (role !== 'admin' && role !== 'user') return null;
    if (!(now < parseInt(exp, 10))) return null;
    let username = '';
    try {
      username = decodeURIComponent(escape(atob(name.replace(/-/g, '+').replace(/_/g, '/'))));
    } catch { return null; }
    return { id: parseInt(id, 10), username, role };
  }
  return null;
}

export async function verifySession(cookieValue: string, secret: string): Promise<boolean> {
  return (await parseSession(cookieValue, secret)) !== null;
}

export function buildSetCookie(value: string, secure: boolean): string {
  const parts = [`${COOKIE_NAME}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${COOKIE_MAX_AGE}`];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function buildClearCookie(): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function getSessionFromCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const c of cookieHeader.split(';')) {
    const [name, ...rest] = c.trim().split('=');
    if (name === COOKIE_NAME) return rest.join('=');
  }
  return null;
}

/** Legacy admin password check against stored hash or ADMIN_PASSWORD secret. */
export async function verifyPassword(db: D1Database, password: string, adminPassword: string): Promise<boolean> {
  const row = await first<SettingRow>(db, 'SELECT value FROM settings WHERE key = ?', ['login_password_hash']);
  if (row) return (await hashPassword(password)) === row.value;
  if (adminPassword && password === adminPassword) {
    const hashed = await hashPassword(password);
    await db
      .prepare(`INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('login_password_hash', ?, CURRENT_TIMESTAMP)`)
      .bind(hashed)
      .run();
    return true;
  }
  return false;
}

/** Admins (incl. legacy) see every account; plain users only their own (owner_id = their id). */
export function canAccessAccount(user: SessionUser | undefined, account: { owner_id?: number | null }): boolean {
  if (!user || user.role === 'admin') return true; // undefined = internal/test call without middleware
  return account.owner_id === user.id;
}

/** SQL fragment + params restricting an accounts query to the session user. */
export function ownerCondition(user: SessionUser | undefined, alias = 'a'): { sql: string; params: unknown[] } {
  if (!user || user.role === 'admin') return { sql: '', params: [] };
  return { sql: `${alias}.owner_id = ?`, params: [user.id] };
}

export function authMiddleware() {
  return async (c: Context<AppEnv>, next: Next) => {
    const session = getSessionFromCookie(c.req.header('Cookie') ?? null);
    const user = session ? await parseSession(session, c.env.COOKIE_SECRET) : null;
    if (!user) return unauthorized();
    c.set('user', user);
    await next();
  };
}

/** Guard for admin-only routes (user management, settings). */
export function requireAdmin() {
  return async (c: Context<AppEnv>, next: Next) => {
    if (c.get('user')?.role !== 'admin') {
      return c.json({ success: false, error: { code: 'FORBIDDEN', message: '需要管理员权限' } }, 403);
    }
    await next();
  };
}

export type { Env };
