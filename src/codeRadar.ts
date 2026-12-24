/**
 * Verification-code radar, adapted from cf_outlook's codeParser
 * (src/services/codeParser.ts, GPL-3.0) and unified with the simpler
 * extractor previously embedded in cf-outlook-email's share route.
 * Extracts 4-8 digit/alphanumeric codes from subject, preview and HTML,
 * with truncation so large HTML bodies stay cheap on Workers.
 */
const KEYWORDS = [
  '验证码', '动态码', '校验码', '安全码', '确认码', '验证代码',
  'verification code', 'verify code', 'security code', 'confirmation code',
  'one-time passcode', 'one-time password', 'passcode', 'otp', 'pin',
  'auth code', 'access code',
];
const STOP_WORDS = new Set([
  'here', 'your', 'this', 'from', 'with', 'have', 'when', 'what', 'then',
  'some', 'into', 'only', 'also', 'more', 'mail', 'team', 'code', 'help',
  'user', 'pass', 'view', 'click', 'open', 'send', 'sent', 'read', 'free',
]);
const MAX_HTML_SCAN_CHARS = 24 * 1024;
const EXPLICIT_REGEXES = [
  /(?:验证码|动态码|校验码|安全码|确认码|验证代码|otp|passcode|pin)(?:\s+is|\s*为|\s*是)?[:：\t ]*([A-Za-z0-9]{4,8})\b/i,
  /(?:verification|confirmation|security|auth|access)\s+code(?:\s+is)?[:：\t ]*([A-Za-z0-9]{4,8})\b/i,
  /one[\s-]*time\s+(?:password|passcode|code)(?:\s+is)?[:：\t ]*([A-Za-z0-9]{4,8})\b/i,
  /(?:enter|use|with)\s+(?:code|pin)[:：\t ]*([A-Za-z0-9]{4,8})\b/i,
  /【[^】]{1,40}】[^0-9\r\n]{0,40}([0-9]{4,8})/i,
  /([0-9]{4,8})\s*(?:为您的|是您的|是本次)/i,
  /(?:code|pin)[:：\t ]+([0-9]{4,8})\b/i,
];
const HTML_STYLED_PATTERN = /<(?:span|strong|b|div|p|td|h[1-6])[^>]{0,240}style="[^"]{0,240}(?:font-size:\s*(?:[2-4]\d|1[89])px|letter-spacing)[^"]{0,240}"[^>]{0,120}>\s*([A-Za-z0-9]{4,8})\s*<\//i;
const HTML_SIMPLE_TAG_PATTERN = /<(?:span|strong|b|h[1-4])[^>]{0,160}>\s*([0-9]{4,8})\s*<\//i;

function isValidCandidate(val: string): boolean {
  if (!val || val.length < 4 || val.length > 8) return false;
  if (STOP_WORDS.has(val.toLowerCase())) return false;
  if (/^[0-9]{4}$/.test(val)) {
    const n = parseInt(val, 10);
    if (n >= 1990 && n <= 2035) return false; // likely a year
  }
  if (/^[a-z]+$/.test(val)) return false; // plain lowercase word
  return true;
}

export function extractVerificationCode(
  subject?: string | null,
  bodyPreview?: string | null,
  bodyHtml?: string | null
): string | null {
  const text = `${subject || ''}\n${bodyPreview || ''}`;
  for (const regex of EXPLICIT_REGEXES) {
    const code = text.match(regex)?.[1]?.trim();
    if (code && isValidCandidate(code)) return code;
  }
  // Grouped codes: 123-456 / 123 456 near a keyword
  const grouped = text.match(/(?:验证码|code|otp|pin)[^0-9]{0,20}([0-9]{3})[- ]([0-9]{3,4})\b/i);
  if (grouped) return grouped[1] + grouped[2];
  const lower = text.toLowerCase();
  if (KEYWORDS.some((k) => lower.includes(k))) {
    for (const num of text.match(/\b([0-9]{4,8})\b/g) ?? []) {
      if (isValidCandidate(num)) return num;
    }
  }
  if (bodyHtml) {
    const snippet = bodyHtml.slice(0, MAX_HTML_SCAN_CHARS);
    for (const pattern of [HTML_STYLED_PATTERN, HTML_SIMPLE_TAG_PATTERN]) {
      const code = snippet.match(pattern)?.[1]?.trim();
      if (code && isValidCandidate(code)) return code;
    }
  }
  return null;
}

/** Attach a radar code to a mail list item (subject + preview). */
export function withVerificationCode<T extends { subject?: string; bodyPreview?: string }>(
  item: T
): T & { verificationCode: string | null } {
  return { ...item, verificationCode: extractVerificationCode(item.subject, item.bodyPreview) };
}
