import { first, run } from './db';

// D1-backed login throttling: Workers are stateless, so counters live in DB.
// 10 failures per IP+identity in 15 minutes locks further attempts (429).
export const LOGIN_MAX_FAILURES = 10;
export const LOGIN_WINDOW_MINUTES = 15;

export function clientIp(req: Request): string {
  return req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'unknown';
}

export async function loginLocked(db: D1Database, ip: string, identity: string): Promise<boolean> {
  try {
    const row = await first<{ n: number }>(db,
      `SELECT COUNT(*) AS n FROM login_attempts WHERE ip=? AND identity=? AND success=0
       AND created_at >= datetime('now', '-${LOGIN_WINDOW_MINUTES} minutes')`, [ip, identity]);
    return (row?.n ?? 0) >= LOGIN_MAX_FAILURES;
  } catch { return false; } // table missing on unmigrated DB: don't lock everyone out
}

export async function recordLogin(db: D1Database, ip: string, identity: string, success: boolean): Promise<void> {
  try {
    await run(db, 'INSERT INTO login_attempts (ip, identity, success) VALUES (?,?,?)', [ip, identity, success ? 1 : 0]);
    if (success) await run(db, 'DELETE FROM login_attempts WHERE ip=? AND identity=? AND success=0', [ip, identity]);
    // opportunistic prune
    await run(db, `DELETE FROM login_attempts WHERE created_at < datetime('now','-1 day')`);
  } catch { /* best effort */ }
}

export async function audit(db: D1Database, actor: string, action: string, detail = ''): Promise<void> {
  try {
    await run(db, 'INSERT INTO audit_log (actor, action, detail) VALUES (?,?,?)', [actor, action, detail.slice(0, 500)]);
  } catch { /* best effort, never break the operation */ }
}
