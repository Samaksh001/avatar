import { createHash, timingSafeEqual } from 'node:crypto';

const digits = (p) => String(p || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
const sha = (s) => createHash('sha256').update(String(s)).digest();

export function reviewPhone(env = process.env) {
  const p = digits(env.SCAN_REVIEW_PHONE);
  if (!/^[6-9]\d{9}$/.test(p) || !/^\d{6}$/.test(String(env.SCAN_REVIEW_CODE || '').trim())) return null;
  // Never a way in to an admin account.
  if (String(env.SCAN_ADMIN_PHONES || '').split(/[,\s]+/).map(digits).includes(p)) return null;
  return p;
}
export const isReviewPhone = (phone) => { const p = reviewPhone(); return !!p && digits(phone) === p; };
export const reviewCodeOk = (code) => !!reviewPhone() && timingSafeEqual(sha(String(code || '').trim()), sha(String(process.env.SCAN_REVIEW_CODE).trim()));

// What the demo account may send. Everything else that is not a plain read is refused.
const MAY = new Set(['/api/otp', '/api/login', '/api/logout', '/api/my/notices/read', '/api/my/calc']);
export const reviewMay = (method, path) => method === 'GET' || method === 'HEAD' || (method === 'POST' && MAY.has(path));
export const REVIEW_NO = 'This is a demo account, so nothing is saved. A real account can do this.';
