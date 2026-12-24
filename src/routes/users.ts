import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { ok, badRequest, notFound } from '../response';
import { query, first, run } from '../db';
import { hashUserPassword, isValidUsername, type UserRow } from '../users';

/** Admin-only user management (mounted behind auth + requireAdmin). */
const users = new Hono<AppEnv>();

users.get('/', async (c) => {
  const rows = await query<Omit<UserRow, 'password_hash'> & { account_count: number }>(
    c.env.DB,
    `SELECT u.id, u.username, u.role, u.disabled, u.created_at, u.updated_at,
            (SELECT COUNT(*) FROM accounts a WHERE a.owner_id = u.id) AS account_count
     FROM users u ORDER BY u.id`
  );
  return ok(rows);
});

users.post('/', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as { username?: string; password?: string; role?: string };
  const username = body.username?.trim() ?? '';
  if (!isValidUsername(username)) return badRequest('用户名需为 3-32 位字母、数字或 _.-');
  if (!body.password || body.password.length < 8) return badRequest('密码至少 8 位');
  const role = body.role === 'admin' ? 'admin' : 'user';
  try {
    const result = await run(
      c.env.DB,
      'INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)',
      [username, await hashUserPassword(body.password), role]
    );
    return ok({ id: result.meta.last_row_id, username, role }, '用户已创建');
  } catch {
    return badRequest('用户名已存在');
  }
});

users.put('/:id', async (c) => {
  const id = parseInt(c.req.param('id'), 10);
  const existing = await first<UserRow>(c.env.DB, 'SELECT * FROM users WHERE id = ?', [id]);
  if (!existing) return notFound('用户不存在');
  const body = (await c.req.json().catch(() => ({}))) as { role?: string; disabled?: boolean; password?: string };
  const role = body.role === 'admin' || body.role === 'user' ? body.role : existing.role;
  const disabled = body.disabled === undefined ? existing.disabled : body.disabled ? 1 : 0;
  const hash = body.password
    ? (body.password.length >= 8 ? await hashUserPassword(body.password) : null)
    : existing.password_hash;
  if (hash === null) return badRequest('密码至少 8 位');
  await run(
    c.env.DB,
    'UPDATE users SET role = ?, disabled = ?, password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [role, disabled, hash, id]
  );
  return ok(null, '用户已更新');
});

users.delete('/:id', async (c) => {
  const id = parseInt(c.req.param('id'), 10);
  const existing = await first<UserRow>(c.env.DB, 'SELECT * FROM users WHERE id = ?', [id]);
  if (!existing) return notFound('用户不存在');
  // Their mailbox accounts revert to legacy-admin ownership, never deleted.
  await run(c.env.DB, 'UPDATE accounts SET owner_id = NULL WHERE owner_id = ?', [id]);
  await run(c.env.DB, 'DELETE FROM users WHERE id = ?', [id]);
  return ok(null, '用户已删除，其邮箱账号已转归管理员');
});

export default users;
