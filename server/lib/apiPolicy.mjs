import { sameBusiness } from './companyFamily.mjs';

export const PUBLIC_API = [
  '/auth/login',
  '/auth/me',
  '/auth/logout',
  '/whatsapp/webhook',
  '/public/account-confirmation',
  '/public/order-link/catalogue',
  '/public/order-link/place',
  '/scan-bridge',
  '/books-status',
  '/public/brand',
];

export function normalizeApiPath(path) {
  const p = String(path || '/').split('?')[0].replace(/\/+$/, '');
  return p || '/';
}

export function isPublicApiPath(path) {
  const p = normalizeApiPath(path);
  return PUBLIC_API.some((a) => p === a || p.startsWith(a + '/'));
}

let companyList = () => [];
/** The server says once where the list of companies comes from. */
export function companiesFrom(fn) { companyList = fn; }
/** Every company there is has been ticked, so the ticks hold nothing back. */
function everyCompanyTicked(named) {
  let all = [];
  try { all = companyList() || []; } catch { return false; }
  return all.length > 0 && all.every((c) => named.some((n) => n === c.key || n === c.name || sameBusiness(n, c.name)));
}

export function viewsAllFirms(user, hasViewAllFirms) {
  if (!user) return false;
  if (user.role === 'Admin') return true;
  if (!hasViewAllFirms) return false;
  const named = namedFirms(user);
  return named.length === 0 || everyCompanyTicked(named);
}

export function namedFirms(user) {
  return (user?.firmAccess || []).filter((firm) => !!firm && firm !== '__combined__');
}

export function askedFirms({ body, query } = {}) {
  return [body?.firm, query?.firm].flat(9).filter(Boolean);
}

export function firmBoundaryViolation(user, requestedFirm, canViewAll) {
  if (!user) return null;            
  if (!requestedFirm) return null;   
  if (requestedFirm === '__combined__' && !canViewAll) {
    return { status: 403, error: 'Not permitted to view all firms' };
  }
  // No company ticked means no company, not every company.
  if (!canViewAll && !(user.firmAccess || []).includes(requestedFirm)) {
    return { status: 403, error: namedFirms(user).length ? 'Firm access denied' : 'No company is ticked for your login. Ask the owner to tick one.' };
  }
  return null;
}
