import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { ok, badRequest, fail } from '../response';
import {
  verifyPassword, issueSessionCookie, issueUserSessionCookie,
  buildSetCookie, buildClearCookie, parseSession, getSessionFromCookie,
} from '../auth';
import { generateRandomCode, createCaptchaToken, verifyCaptcha, renderCaptchaSvg } from '../captcha';
import { hashUserPassword, verifyUserPassword, isValidUsername, roleForNewUser, type UserRow } from '../users';
import { first, run } from '../db';
import { clientIp, loginLocked, recordLogin, audit } from '../security';

const auth = new Hono<AppEnv>();

function sessionResponse(c: { req: { url: string } }, value: string, data: unknown) {
  const secure = new URL(c.req.url).protocol === 'https:';
  return new Response(JSON.stringify({ success: true, data }), {
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': buildSetCookie(value, secure) },
  });
}

function registerAllowed(env: AppEnv['Bindings']): boolean {
  // Self-registration is opt-in when a legacy admin password exists;
  // without one, the first registered user bootstraps the deployment.
  return env.ALLOW_REGISTER === 'true' || !env.ADMIN_PASSWORD;
}

// GET /api/auth/captcha -> { captchaId, svg }
auth.get('/captcha', async (c) => {
  if (!c.env.COOKIE_SECRET) return fail('CONFIG_MISSING', '服务端未配置 COOKIE_SECRET', 500);
  const code = generateRandomCode(4);
  const captchaId = await createCaptchaToken(code, c.env.COOKIE_SECRET);
  return ok({ captchaId, svg: renderCaptchaSvg(code) });
});

// POST /api/auth/register { username, password, captchaId, captcha }
auth.post('/register', async (c) => {
  if (!c.env.COOKIE_SECRET) return fail('CONFIG_MISSING', '服务端未配置 COOKIE_SECRET', 500);
  if (!registerAllowed(c.env)) return badRequest('本站未开放注册，请联系管理员创建账号');
  const body = (await c.req.json().catch(() => ({}))) as Record<string, string>;
  const username = body.username?.trim() ?? '';
  const password = body.password ?? '';
  if (!isValidUsername(username)) return badRequest('用户名需为 3-32 位字母、数字或 _.-');
  if (password.length < 8) return badRequest('密码至少 8 位');
  const cap = await verifyCaptcha(body.captchaId ?? '', body.captcha ?? '', c.env.COOKIE_SECRET);
  if (!cap.valid) return badRequest(cap.reason ?? '验证码错误');

  const count = await first<{ n: number }>(c.env.DB, 'SELECT COUNT(*) AS n FROM users');
  const role = roleForNewUser(count?.n ?? 0);
  try {
    const result = await run(
      c.env.DB,
      'INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)',
      [username, await hashUserPassword(password), role]
    );
    const user = { id: Number(result.meta.last_row_id), username, role };
    return sessionResponse(c, await issueUserSessionCookie(c.env.COOKIE_SECRET, user), { user });
  } catch {
    return badRequest('用户名已存在');
  }
});

// POST /api/auth/login
//  - { password }                      legacy single-admin (ADMIN_PASSWORD)
//  - { username, password, captcha* }  multi-user (captcha required)
auth.post('/login', async (c) => {
  if (!c.env.COOKIE_SECRET) {
    return fail('CONFIG_MISSING', '服务端未配置 COOKIE_SECRET：请运行 wrangler secret put COOKIE_SECRET', 500);
  }
  const body = (await c.req.json().catch(() => ({}))) as Record<string, string>;
  const password = body.password?.trim();
  if (!password) return badRequest('请输入密码');
  const username = body.username?.trim();
  const ip = clientIp(c.req.raw);
  const identity = username || 'admin';
  if (await loginLocked(c.env.DB, ip, identity)) {
    return fail('RATE_LIMITED', '登录失败次数过多，请 15 分钟后再试', 429);
  }

  if (username) {
    const cap = await verifyCaptcha(body.captchaId ?? '', body.captcha ?? '', c.env.COOKIE_SECRET);
    if (!cap.valid) return badRequest(cap.reason ?? '验证码错误');
    const row = await first<UserRow>(c.env.DB, 'SELECT * FROM users WHERE username = ?', [username]);
    if (!row || row.disabled || !(await verifyUserPassword(password, row.password_hash))) {
      await recordLogin(c.env.DB, ip, identity, false);
      return badRequest('用户名或密码错误');
    }
    await recordLogin(c.env.DB, ip, identity, true);
    await audit(c.env.DB, username, 'login', ip);
    const user = { id: row.id, username: row.username, role: row.role };
    return sessionResponse(c, await issueUserSessionCookie(c.env.COOKIE_SECRET, user), { user });
  }

  const valid = await verifyPassword(c.env.DB, password, c.env.ADMIN_PASSWORD ?? '');
  if (!valid) { await recordLogin(c.env.DB, ip, identity, false); return badRequest('密码错误'); }
  await recordLogin(c.env.DB, ip, identity, true);
  await audit(c.env.DB, 'admin', 'login', ip);
  return sessionResponse(c, await issueSessionCookie(c.env.COOKIE_SECRET), {
    user: { id: 0, username: 'admin', role: 'admin', legacy: true },
  });
});

auth.post('/logout', async () =>
  new Response(JSON.stringify({ success: true, data: {} }), {
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': buildClearCookie() },
  })
);

// GET /api/auth/me -> { loggedIn, user?, allowRegister }
auth.get('/me', async (c) => {
  const sessionVal = getSessionFromCookie(c.req.header('Cookie') ?? null);
  const user = sessionVal && c.env.COOKIE_SECRET
    ? await parseSession(sessionVal, c.env.COOKIE_SECRET)
    : null;
  return ok({ loggedIn: Boolean(user), user, allowRegister: registerAllowed(c.env) });
});

export default auth;
