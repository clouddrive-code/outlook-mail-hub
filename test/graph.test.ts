import { describe, it, expect, vi, afterEach } from 'vitest';
import { getAccessToken, fetchEmails } from '../src/graph';
import { getTokenAndRefresh } from '../src/accountToken';
import type { AccountRow } from '../src/types';

afterEach(() => vi.unstubAllGlobals());

function tokenError(description: string) {
  return Response.json(
    { error: 'invalid_grant', error_description: description },
    { status: 400 }
  );
}

describe('getAccessToken scope fallback', () => {
  it('falls back to Mail.Read when Mail.ReadWrite was never granted', async () => {
    const scopes: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const scope = new URLSearchParams(init.body as string).get('scope')!;
      scopes.push(scope);
      if (scope.includes('ReadWrite')) {
        return tokenError('AADSTS65001: The user or administrator has not consented to use the application');
      }
      return Response.json({ access_token: 'at', refresh_token: 'rotated' });
    }));
    const res = await getAccessToken('cid', 'rt');
    expect(res.token).toBe('at');
    expect(res.newRefreshToken).toBe('rotated');
    expect(scopes[0]).toContain('Mail.ReadWrite');
    expect(scopes[1]).toContain('Mail.Read');
  });

  it('reports IMAP-only accounts as permanent scope errors with re-auth guidance', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      tokenError('AADSTS70011: The provided value for the input parameter scope is not valid')
    ));
    const res = await getAccessToken('cid', 'rt');
    expect(res.token).toBeUndefined();
    expect(res.error?.code).toBe('SCOPE_NOT_GRANTED');
    expect(res.error?.permanent).toBe(true);
    expect(res.error?.message).toContain('重新授权');
  });

  it('does not waste scope retries on a dead refresh token', async () => {
    const fetchMock = vi.fn(async () =>
      tokenError('AADSTS700082: The refresh token has expired due to inactivity')
    );
    vi.stubGlobal('fetch', fetchMock);
    const res = await getAccessToken('cid', 'rt');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.error?.permanent).toBe(true);
    expect(res.error?.message).toContain('重新授权');
  });
});

describe('fetchEmails resilience', () => {
  it('retries 429 and then succeeds', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429, headers: { 'Retry-After': '0' } }))
      .mockResolvedValueOnce(Response.json({ value: [{ id: '1' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await fetchEmails('at', { folder: 'inbox', top: 20 });
    expect(res.items).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('surfaces Graph 401 as permanent IMAP/scope guidance, not a bare status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      Response.json(
        { error: { code: 'InvalidAuthenticationToken', message: 'Access token validation failure' } },
        { status: 401 }
      )
    ));
    const res = await fetchEmails('at', {});
    expect(res.error?.code).toBe('UNAUTHORIZED');
    expect(res.error?.permanent).toBe(true);
    expect(res.error?.message).toContain('IMAP');
  });

  it('rejects unknown folders and clamps paging params', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toContain('$top=50');
      expect(url).toContain('$skip=0');
      return Response.json({ value: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    expect((await fetchEmails('at', { folder: '../me/messages' })).error?.code).toBe('BAD_FOLDER');
    await fetchEmails('at', { top: 9999, skip: -5 });
  });

  it('junk folder: retries without $orderby when Graph rejects it', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes('$orderby')) {
        return Response.json({ error: { code: 'InefficientFilter', message: 'filter too complex' } }, { status: 400 });
      }
      return Response.json({ value: [{ id: 'j1', subject: 'spammy', receivedDateTime: '2026-12-26T00:00:00Z' }] });
    }));
    const res = await fetchEmails('at', { folder: 'junkemail', top: 20 });
    expect(res.error).toBeUndefined();
    expect(res.items).toHaveLength(1);
    expect(res.items?.[0].folder).toBe('junkemail');
    expect(urls[0]).toContain('/mailFolders/junkemail/messages');
  });

  it('junk folder: resolves real folder id when well-known name 404s', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/mailFolders/junkemail/messages')) {
        return Response.json({ error: { code: 'ErrorItemNotFound', message: 'not found' } }, { status: 404 });
      }
      if (url.includes('/me/mailFolders?')) {
        return Response.json({ value: [
          { id: 'inbox-id', displayName: 'Inbox', wellKnownName: 'inbox' },
          { id: 'junk-id-123', displayName: '垃圾邮件', wellKnownName: null },
        ] });
      }
      if (url.includes('/mailFolders/junk-id-123/messages')) {
        return Response.json({ value: [{ id: 'j2', subject: 'in junk', receivedDateTime: '2026-12-26T01:00:00Z' }] });
      }
      return Response.json({ value: [] });
    }));
    const res = await fetchEmails('at', { folder: 'junkemail', top: 20 });
    expect(res.error).toBeUndefined();
    expect(res.items?.[0].id).toBe('j2');
    expect(res.items?.[0].folder).toBe('junkemail');
  });

  it('keyword search does not combine $search with $orderby or $skip', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const decoded = decodeURIComponent(url);
      expect(decoded).toContain('$search=');
      expect(decoded).not.toContain('$orderby');
      // Graph 400s on $skip+$search, even $skip=0 — this broke all search.
      expect(decoded).not.toContain('$skip');
      return Response.json({ value: [] });
    });
    vi.stubGlobal('fetch', fetchMock);
    await fetchEmails('at', { keyword: 'code "123"' });
  });

  it('keyword search pages client-side instead of sending $skip', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({
      id: `m${i}`,
      subject: `hit ${i}`,
      receivedDateTime: `2026-01-0${5 - i}T00:00:00Z`,
    }));
    const fetchMock = vi.fn(async (url: string) => {
      const decoded = decodeURIComponent(url);
      expect(decoded).not.toContain('$skip');
      expect(decoded).toContain('$top=4');
      return Response.json({ value: rows.slice(0, 4) });
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await fetchEmails('at', { keyword: 'hit', top: 2, skip: 2 });
    expect(res.items?.map((m) => m.id)).toEqual(['m2', 'm3']);
    expect(res.nextSkip).toBe(4);
  });
});

describe('getTokenAndRefresh persistence', () => {
  const acc = {
    id: 7, email: 'a@b.c', client_id: 'cid', refresh_token: 'old-rt',
    password: '', group_id: 1, remark: '', status: 'active',
    created_at: '', updated_at: '',
  } as AccountRow;

  function mockDb(changes = 1) {
    const binds: unknown[][] = [];
    const stmt = {
      bind: vi.fn((...args: unknown[]) => { binds.push(args); return stmt; }),
      run: vi.fn(async () => ({ meta: { changes } })),
      first: vi.fn(async () => null),
      all: vi.fn(async () => ({ results: [] })),
    };
    return { db: { prepare: vi.fn(() => stmt) } as unknown as D1Database, binds };
  }

  it('persists rotated token with compare-and-swap on the redeemed token', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      Response.json({ access_token: 'at', refresh_token: 'new-rt' })
    ));
    const { db, binds } = mockDb();
    const res = await getTokenAndRefresh(db, acc);
    expect(res.token).toBe('at');
    expect(binds[0]).toContain('new-rt');
    expect(binds[0]).toContain('old-rt'); // CAS guard
  });

  it('transient token failure does not flip status to error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('oops', { status: 503 })));
    const { db, binds } = mockDb();
    const res = await getTokenAndRefresh(db, acc);
    expect(res.token).toBeUndefined();
    expect(res.permanent).toBeFalsy();
    // status param stays 'active'; last_error is recorded
    expect(binds[0][0]).toBe('active');
    expect(String(binds[0][1])).toContain('503');
  });
});
