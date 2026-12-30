const COMMON = new Set(['password', 'password1', 'password123', 'admin123', 'admin@123', '12345678', '123456789', '1234567890',
  'qwerty123', 'avatar', 'avatar123', 'avatar@123', 'alpha123', 'beta1234', 'welcome1', 'welcome123', 'abc12345', 'demo12345', '11111111', '00000000']);

/** The owner's setting, never below 8. */
export const minPasswordLength = (setting) => { const n = Math.floor(Number(setting)); return n > 8 && n <= 64 ? n : 8; };
export function weakPasswordError(password, { username = '', mobile = '', min = 8 } = {}) {
  const p = String(password ?? '');
  const least = minPasswordLength(min);
  if (p.length < least) return `Password must be at least ${least} characters.`;
  const low = p.toLowerCase();
  if (COMMON.has(low)) return 'This password is too common. Choose another.';
  if (/^(.)\1+$/.test(p)) return 'Password cannot be one character repeated.';
  const u = String(username || '').toLowerCase().split('@')[0];
  if (u && u.length >= 3 && low.includes(u)) return 'Password cannot contain the login name.';
  const m = String(mobile || '').replace(/\D/g, '');
  if (m.length >= 6 && p.includes(m.slice(-6))) return 'Password cannot contain the mobile number.';
  return null;
}
