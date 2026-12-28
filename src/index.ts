import { Hono } from 'hono';
import type { AppEnv, Env } from './types';
import { authMiddleware, requireAdmin } from './auth';
import { ensureSchema } from './schema';
import { serveEmbeddedAsset } from './serveAssets';
import { fail, ok } from './response';
import { query } from './db';
import { runTokenRefresh, runEmailPush } from './cron';
import authRoutes from './routes/auth';
import groupRoutes from './routes/groups';
import accountRoutes from './routes/accounts';
import emailRoutes from './routes/emails';
import settingRoutes from './routes/settings';
import tempEmailRoutes from './routes/tempEmails';
import oauthRoutes from './routes/oauth';
import externalRoutes from './routes/external';
import tagRoutes from './routes/tags';
import shareRoutes from './routes/share';
import shareAdminRoutes from './routes/shareAdmin';
import userRoutes from './routes/users';

const app = new Hono<AppEnv>();

app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'same-origin');
  if (new URL(c.req.url).protocol === 'https:') c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (c.req.path.startsWith('/api/')) c.header('Cache-Control', 'no-store');
});

// Public liveness probe (no data leaked); DB ping only.
app.get('/api/health', async (c) => {
  let db = 'ok';
  try { await c.env.DB.prepare('SELECT 1').first(); } catch { db = 'error'; }
  return ok({ status: db === 'ok' ? 'ok' : 'degraded', db, time: new Date().toISOString() });
});

// Global error handler: turn opaque 500s into actionable JSON so the frontend
// can surface a real message (and so misconfigured deployments self-explain).
app.onError((err, c) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error('Unhandled error:', msg);

  // Most common deploy mistake: remote D1 not migrated → tables missing
  if (/no such table|no such column/i.test(msg)) {
    return fail(
      'DB_NOT_READY',
      '数据库未就绪：远程库可能没迁移。请运行 wrangler d1 migrations apply outlook-email-db --remote',
      500
    );
  }
  // Other database failures: surface the real reason (e.g. "too many SQL variables")
  // instead of masking every D1 error as a migration problem. Prefix match covers
  // D1_ERROR / D1_TYPE_ERROR / SQLITE_ERROR / SQLITE_CONSTRAINT etc.
  if (/D1_|SQLITE_|not authorized/i.test(msg)) {
    return fail('DB_ERROR', `数据库操作失败：${msg}`, 500);
  }
  // Web Crypto throws when COOKIE_SECRET is empty/unset
  if (/key|HMAC|crypto|importKey/i.test(msg)) {
    return fail(
      'CONFIG_MISSING',
      '服务端密钥未配置：请用 wrangler secret put 设置 COOKIE_SECRET（和 ADMIN_PASSWORD）',
      500
    );
  }
  return fail('INTERNAL_ERROR', '服务器内部错误，请检查部署配置（数据库迁移 / Secrets）', 500);
});

// Schema bootstrap only where needed: public entry points, and after
// auth for protected routes (unauthenticated requests touch no DB).
const schemaMiddleware = async (c: { env: Env }, next: () => Promise<void>) => {
  await ensureSchema(c.env).catch((err) => console.error('ensureSchema failed:', err));
  await next();
};
app.use('/api/auth/*', schemaMiddleware);
app.use('/api/oauth/*', schemaMiddleware);
app.use('/api/external/*', schemaMiddleware);
app.use('/s/*', schemaMiddleware);

// Auth routes (no middleware)
app.route('/api/auth', authRoutes);

// OAuth callback (no auth middleware - handles redirect from Microsoft)
app.route('/api/oauth', oauthRoutes);

// External API (no cookie auth - uses its own API-key check)
app.route('/api/external', externalRoutes);

// Public read-only mailbox links use their own random bearer token, not API keys.
app.route('/s', shareRoutes);

// Protected API routes
app.use('/api/*', authMiddleware());
app.use('/api/*', schemaMiddleware);
app.route('/api/share-links', shareAdminRoutes);
app.route('/api/groups', groupRoutes);
app.route('/api/tags', tagRoutes);
app.route('/api/accounts', accountRoutes);
app.route('/api/accounts/:id/emails', emailRoutes);
app.use('/api/settings', requireAdmin());
app.use('/api/settings/*', requireAdmin());
app.route('/api/settings', settingRoutes);
app.use('/api/users', requireAdmin());
app.use('/api/users/*', requireAdmin());
app.route('/api/users', userRoutes);
app.route('/api/temp-emails', tempEmailRoutes);
app.use('/api/audit', requireAdmin());
app.get('/api/audit', async (c) => {
  const limit = Math.min(parseInt(c.req.query('limit') || '100', 10) || 100, 500);
  const rows = await query(c.env.DB, 'SELECT id, actor, action, detail, created_at FROM audit_log ORDER BY id DESC LIMIT ?', [limit]).catch(() => []);
  return ok(rows);
});

export { app };

export default {
  fetch: async (req: Request, env: Env, ctx: ExecutionContext) => {
    const { pathname } = new URL(req.url);
    const isApi = pathname.startsWith('/api/') || pathname.startsWith('/s/');
    if (!isApi) {
      // Static frontend: an inlined copy (single-file Worker pasted via
      // Edit code) wins over the ASSETS binding, whose uploaded files may
      // be older than the pasted code; normal wrangler/Pages builds have
      // no inlined copy and fall through to ASSETS.
      const embedded = serveEmbeddedAsset(pathname, req);
      if (embedded) return embedded;
      if (env.ASSETS) {
        const res = await env.ASSETS.fetch(req);
        if (res.ok) return res;
      }
      return new Response('Not Found', { status: 404 });
    }
    return app.fetch(req, env, ctx);
  },
  // Cron Trigger entry: refresh a batch of account tokens (gated by settings)
  scheduled: (event: ScheduledController, env: Env, ctx: ExecutionContext) => {
    // Separate cron invocations (every 30 min = token rotation, hourly at
    // :15 = email push) so each job gets its own free-plan 50-subrequest
    // budget instead of competing inside one invocation.
    // Note: Cloudflare Pages has no Cron Triggers — token rotation and
    // email push only run in the Worker deployment.
    const job = async () => {
      await ensureSchema(env).catch(() => undefined);
      if (event.cron === '15 * * * *') await runEmailPush(env);
      else await runTokenRefresh(env);
    };
    ctx.waitUntil(job());
  },
};
