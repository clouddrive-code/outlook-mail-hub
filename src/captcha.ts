/**
 * Stateless SVG captcha, adapted from cf_outlook's functions/api/captcha.ts
 * (GPL-3.0). Changes: black & white rendering, and the HMAC secret is
 * always supplied by the caller (COOKIE_SECRET) — no hardcoded fallback.
 */
import { hmacSign, hmacVerify } from './utils/crypto';

const CAPTCHA_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const CAPTCHA_TTL_MS = 5 * 60 * 1000;

export function generateRandomCode(length = 4): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return [...bytes].map((b) => CAPTCHA_CHARS[b % CAPTCHA_CHARS.length]).join('');
}

/** Token format: base64url(CODE:EXPIRES_AT).hmac_hex — code itself is not readable without decoding, and tampering breaks the HMAC. */
export async function createCaptchaToken(code: string, secret: string): Promise<string> {
  const payload = `${code.toUpperCase()}:${Date.now() + CAPTCHA_TTL_MS}`;
  const sig = await hmacSign(payload, secret);
  const b64 = btoa(payload).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64}.${sig}`;
}

export async function verifyCaptcha(
  captchaId: string,
  userInput: string,
  secret: string
): Promise<{ valid: boolean; reason?: string }> {
  if (!captchaId || !userInput) return { valid: false, reason: '验证码不能为空' };
  const [b64, sig] = captchaId.split('.');
  if (!b64 || !sig) return { valid: false, reason: '无效的验证码凭证' };
  let payload: string;
  try {
    payload = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
  } catch {
    return { valid: false, reason: '验证码解析错误' };
  }
  const [expectedCode, expiresAtStr] = payload.split(':');
  if (!expectedCode || Date.now() > Number(expiresAtStr)) {
    return { valid: false, reason: '验证码已过期，请点击重新获取' };
  }
  if (!(await hmacVerify(payload, sig, secret))) {
    return { valid: false, reason: '验证码凭证校验失败' };
  }
  if (expectedCode.toUpperCase() !== userInput.trim().toUpperCase()) {
    return { valid: false, reason: '验证码输入错误' };
  }
  return { valid: true };
}

export function renderCaptchaSvg(text: string, width = 120, height = 40): string {
  let chars = '';
  const charWidth = width / (text.length + 1);
  for (let i = 0; i < text.length; i++) {
    const x = charWidth * (i + 0.6) + (Math.random() * 4 - 2);
    const y = height / 2 + (Math.random() * 6 - 3) + 6;
    const rotate = (Math.random() * 36 - 18).toFixed(1);
    const fontSize = Math.floor(Math.random() * 4 + 22);
    chars += `<text x="${x}" y="${y}" font-family="monospace" font-weight="bold" font-size="${fontSize}" fill="#111" transform="rotate(${rotate}, ${x}, ${y})" text-anchor="middle">${text[i]}</text>`;
  }
  let lines = '';
  for (let i = 0; i < 3; i++) {
    lines += `<path d="M ${Math.floor(Math.random() * 20)} ${Math.floor(Math.random() * height)} Q ${Math.floor(width / 2 + (Math.random() * 30 - 15))} ${Math.floor(Math.random() * height)} ${Math.floor(width - Math.random() * 20)} ${Math.floor(Math.random() * height)}" stroke="#999" stroke-width="1.5" fill="none" opacity="0.5"/>`;
  }
  let dots = '';
  for (let i = 0; i < 20; i++) {
    dots += `<circle cx="${Math.floor(Math.random() * width)}" cy="${Math.floor(Math.random() * height)}" r="${(Math.random() * 1.5 + 0.5).toFixed(1)}" fill="#bbb" opacity="0.5"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="background:#fff;border:1px solid #ddd;border-radius:6px;user-select:none">${dots}${lines}${chars}</svg>`;
}
