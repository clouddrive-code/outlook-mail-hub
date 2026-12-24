import { describe, it, expect } from 'vitest';
import { extractVerificationCode } from '../src/codeRadar';
import { generateRandomCode, createCaptchaToken, verifyCaptcha, renderCaptchaSvg } from '../src/captcha';
import { hashUserPassword, verifyUserPassword, isValidUsername, roleForNewUser } from '../src/users';
import {
  issueSessionCookie, issueUserSessionCookie, parseSession,
  canAccessAccount, ownerCondition,
} from '../src/auth';

describe('code radar (from cf_outlook)', () => {
  it('extracts Chinese and English codes', () => {
    expect(extractVerificationCode('您的验证码是 582041')).toBe('582041');
    expect(extractVerificationCode('Your verification code is 731905')).toBe('731905');
    expect(extractVerificationCode('【某平台】您的动态码 902134，请勿泄露')).toBe('902134');
    expect(extractVerificationCode('Security code: AB12CD')).toBe('AB12CD');
  });
  it('extracts from preview and styled HTML', () => {
    expect(extractVerificationCode('Sign in', 'Use code 445566 to continue')).toBe('445566');
    expect(extractVerificationCode('Hello', '', '<div style="font-size:32px">778899</div>')).toBe('778899');
  });
  it('rejects years, stop words and code-free mail', () => {
    expect(extractVerificationCode('Your code is 2026')).toBeNull();
    expect(extractVerificationCode('Newsletter', 'This week in tech, no numbers here')).toBeNull();
    expect(extractVerificationCode('')).toBeNull();
  });
});

describe('captcha (from cf_outlook, B/W)', () => {
  it('roundtrips and rejects wrong input / tampering', async () => {
    const code = generateRandomCode(4);
    expect(code).toHaveLength(4);
    const token = await createCaptchaToken(code, 'test-secret');
    expect((await verifyCaptcha(token, code.toLowerCase(), 'test-secret')).valid).toBe(true);
    expect((await verifyCaptcha(token, 'ZZZZ', 'test-secret')).valid).toBe(false);
    expect((await verifyCaptcha(token, code, 'other-secret')).valid).toBe(false);
    expect((await verifyCaptcha(token + 'x', code, 'test-secret')).valid).toBe(false);
  });
  it('renders grayscale SVG', () => {
    const svg = renderCaptchaSvg('AB23');
    expect(svg).toContain('<svg');
    expect(svg).not.toMatch(/#(2563eb|7c3aed|db2777|059669|d97706)/);
  });
});

describe('multi-user auth', () => {
  it('PBKDF2 hash/verify', async () => {
    const hash = await hashUserPassword('correct horse battery');
    expect(hash).toMatch(/^\$pbkdf2\$\d+\$[0-9a-f]+\$[0-9a-f]+$/);
    expect(await verifyUserPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyUserPassword('wrong', hash)).toBe(false);
    expect(await verifyUserPassword('x', 'not-a-hash')).toBe(false);
  });
  it('username rules and first-user-admin', () => {
    expect(isValidUsername('alice_1')).toBe(true);
    expect(isValidUsername('ab')).toBe(false);
    expect(isValidUsername('a b c')).toBe(false);
    expect(roleForNewUser(0)).toBe('admin');
    expect(roleForNewUser(3)).toBe('user');
  });
  it('legacy and user sessions both parse; tampering fails', async () => {
    const legacy = await parseSession(await issueSessionCookie('s3cret'), 's3cret');
    expect(legacy).toMatchObject({ id: 0, role: 'admin', legacy: true });
    const user = await parseSession(
      await issueUserSessionCookie('s3cret', { id: 7, username: 'alice', role: 'user' }),
      's3cret'
    );
    expect(user).toEqual({ id: 7, username: 'alice', role: 'user' });
    const forged = await issueUserSessionCookie('s3cret', { id: 7, username: 'alice', role: 'user' });
    expect(await parseSession(forged.replace(':user:', ':admin:'), 's3cret')).toBeNull();
    expect(await parseSession(forged, 'wrong')).toBeNull();
  });
  it('owner scoping: admin sees all, user only own, legacy NULL is admin-only', () => {
    const admin = { id: 1, username: 'root', role: 'admin' as const };
    const alice = { id: 7, username: 'alice', role: 'user' as const };
    expect(canAccessAccount(admin, { owner_id: null })).toBe(true);
    expect(canAccessAccount(alice, { owner_id: 7 })).toBe(true);
    expect(canAccessAccount(alice, { owner_id: 8 })).toBe(false);
    expect(canAccessAccount(alice, { owner_id: null })).toBe(false);
    expect(ownerCondition(admin)).toEqual({ sql: '', params: [] });
    expect(ownerCondition(alice)).toEqual({ sql: 'a.owner_id = ?', params: [7] });
  });
});
