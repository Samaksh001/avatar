
export const MUTED_COMPANIES = ['Alpha Electricals 15'];

const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const MUTED = new Set(MUTED_COMPANIES.map(squash));

let retired = () => false;
export function setRetiredCompanyCheck(fn) { retired = typeof fn === 'function' ? fn : () => false; }

export function isTestCompany(firm) { return /(^|[^a-z])test/i.test(String(firm || '')); }

export function notificationsMuted(firm) {
  const name = String(firm || '').trim();
  if (!name) return false;
  if (isTestCompany(name) || MUTED.has(squash(name))) return true;
  try { return !!retired(name); } catch { return false; }
}
