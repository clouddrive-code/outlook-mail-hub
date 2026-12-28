import { Hono } from 'hono';
import type { AccountRow, AppEnv } from '../types';
import { first } from '../db';
import { fail, notFound } from '../response';
import { hashShareToken } from '../utils/crypto';
import { fetchEmailDetail, fetchEmails } from '../graph';
import { getTokenAndRefresh } from './emails';
import { extractVerificationCode as radarExtract } from '../codeRadar';
import { serveEmbeddedAsset } from '../serveAssets';

const share = new Hono<AppEnv>();

share.use('*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Robots-Tag', 'noindex, nofollow, noarchive');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), clipboard-write=(self)');
  c.header(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'"
  );
});

export function extractVerificationCode(text: string): string | null {
  return radarExtract(text) ?? text.match(/\b\d{4,8}\b/)?.[0] ?? null;
}

async function resolveAccount(db: D1Database, token: string): Promise<AccountRow | null> {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  return first<AccountRow>(
    db,
    `SELECT a.* FROM account_share_links sl
     JOIN accounts a ON a.id = sl.account_id
     WHERE sl.token_hash = ?`,
    [await hashShareToken(token)]
  );
}

// Share page JS/CSS are served under /s/ on purpose: static-asset
// routing only runs the Worker first for /api/* and /s/*, so a plain
// /assets/share.js request is answered by the ASSETS binding's uploaded
// (possibly stale) copy and never reaches this code. Whitelisted names
// only; inlined copy first, ASSETS as fallback.
const SHARE_ASSETS = new Set(['share.js', 'share.css']);
share.get('/assets/:file', async (c) => {
  const file = c.req.param('file');
  if (!SHARE_ASSETS.has(file)) return notFound('收码页面不可用');
  const embedded = serveEmbeddedAsset(`/assets/${file}`);
  if (embedded) return embedded;
  if (c.env.ASSETS) {
    const assetUrl = new URL(`/assets/${file}`, c.req.url);
    const response = await c.env.ASSETS.fetch(new Request(assetUrl));
    if (response.ok) return new Response(response.body, { status: response.status, headers: response.headers });
  }
  return notFound('收码页面不可用');
});

// Public page shell. Sensitive data remains behind token validation in the API.
share.get('/:token', async (c) => {
  const assetUrl = new URL('/share.html', c.req.url);
  // Inlined page first (single-file Edit code deploy), ASSETS as fallback:
  // the binding's uploaded copy can lag behind the pasted code.
  const response =
    serveEmbeddedAsset('/share.html') ??
    (c.env.ASSETS ? await c.env.ASSETS.fetch(new Request(assetUrl)) : null);
  if (!response || !response.ok) return notFound('收码页面不可用');
  return new Response(response.body, { status: response.status, headers: response.headers });
});

// Public endpoint is intentionally GET-only and returns only a fixed mailbox/email shape.
share.get('/:token/data', async (c) => {
  const account = await resolveAccount(c.env.DB, c.req.param('token'));
  if (!account || account.status === 'disabled') return notFound('收码链接无效或已禁用');

  const tokenResult = await getTokenAndRefresh(c.env.DB, account);
  if (!tokenResult.token) return fail('MAIL_AUTH_FAILED', '邮箱授权暂不可用，请稍后重试', 502);

  // Inbox + junk merged: verification mail often lands in junk, and a
  // code-receiving link that cannot see it is useless. The list carries
  // no body/preview summary — the full mail is one tap away via /email —
  // which also keeps message content out of the list response entirely.
  const result = await fetchEmails(tokenResult.token, { folder: 'all', top: 20, includeBody: true });
  if (result.error) {
    return fail('MAIL_FETCH_FAILED', '暂时无法读取邮件，请稍后重试', 502);
  }

  const items = (result.items ?? []).map((email) => {
    const body = email.body?.content ?? email.bodyPreview ?? '';
    return {
      id: email.id,
      subject: email.subject || '(无主题)',
      from: {
        name: email.from?.emailAddress?.name ?? '',
        address: email.from?.emailAddress?.address ?? '未知',
      },
      receivedDateTime: email.receivedDateTime,
      folder: email.folder === 'junkemail' ? 'junkemail' : 'inbox',
      verificationCode: extractVerificationCode(`${email.subject ?? ''}\n${body}`),
    };
  });

  return c.json(
    { success: true, data: { email: account.email, items } },
    200
  );
});

// Details are restricted to message IDs in the latest 20 inbox+junk
// messages for this link's mailbox — the same set the list endpoint
// returns, so a link can never be used to read arbitrary mail by id.
share.get('/:token/email', async (c) => {
  const account = await resolveAccount(c.env.DB, c.req.param('token'));
  if (!account || account.status === 'disabled') return notFound('收码链接无效或已禁用');

  const messageId = c.req.query('id');
  if (!messageId || messageId.length > 2048) return notFound('邮件不存在');

  const tokenResult = await getTokenAndRefresh(c.env.DB, account);
  if (!tokenResult.token) return fail('MAIL_AUTH_FAILED', '邮箱授权暂不可用，请稍后重试', 502);

  const recent = await fetchEmails(tokenResult.token, { folder: 'all', top: 20 });
  if (recent.error) return fail('MAIL_FETCH_FAILED', '暂时无法读取邮件，请稍后重试', 502);
  const listed = (recent.items ?? []).find((email) => email.id === messageId);
  if (!listed) return notFound('邮件不存在');

  const result = await fetchEmailDetail(tokenResult.token, messageId);
  if (result.error || !result.item) return notFound('邮件不存在');

  const email = result.item;
  return c.json({
    success: true,
    data: {
      subject: email.subject || '(无主题)',
      from: {
        name: email.from?.emailAddress?.name ?? '',
        address: email.from?.emailAddress?.address ?? '未知',
      },
      receivedDateTime: email.receivedDateTime,
      folder: listed.folder === 'junkemail' ? 'junkemail' : 'inbox',
      body: (email.body?.content ?? email.bodyPreview ?? '').slice(0, 20000),
      bodyContentType: email.body?.contentType ?? 'text',
    },
  });
});

export default share;
