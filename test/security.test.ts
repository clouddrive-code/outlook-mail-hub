import { describe, it, expect, vi } from 'vitest';
import { extractVerificationCode } from '../src/codeRadar';
import { loginLocked, LOGIN_MAX_FAILURES } from '../src/security';
import { app } from '../src/index';

describe('code radar grouped codes', () => {
  it('extracts hyphenated and spaced codes', () => {
    expect(extractVerificationCode('验证码 123-456')).toBe('123456');
    expect(extractVerificationCode('Your code 731 905')).toBe('731905');
  });
});

describe('login throttling', () => {
  it('locks after max failures', async () => {
    const db = { prepare: () => ({ bind: () => ({ first: async () => ({ n: LOGIN_MAX_FAILURES }) }) }) } as any;
    expect(await loginLocked(db, '1.2.3.4', 'admin')).toBe(true);
  });
  it('does not lock when table missing', async () => {
    const db = { prepare: () => ({ bind: () => ({ first: async () => { throw new Error('no table'); } }) }) } as any;
    expect(await loginLocked(db, '1.2.3.4', 'admin')).toBe(false);
  });
});

describe('health + security headers', () => {
  it('GET /api/health is public', async () => {
    const db = { prepare: () => ({ first: async () => ({ 1: 1 }) }) } as any;
    const res = await app.request('/api/health', {}, { DB: db } as any);
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const body = await res.json() as any;
    expect(body.data.status).toBe('ok');
  });
});
