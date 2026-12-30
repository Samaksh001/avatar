import * as Policy from './apiPolicy.mjs';
import * as Perm from './permissions.mjs';

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

function isCustomer(g) {
  if (!g) return false;
  if (/sundry\s*debtors/i.test(String(g.root || '')) || /sundry\s*debtors/i.test(String(g.path || ''))) return true;
  if (g.root) return false; 
  const s = String(g.salesmen || '').trim();
  return !!s && s !== '(No salesman)' && s !== '(Ungrouped)';
}

export function companyOpen(user, names) {
  if (!user) return false;
  const canViewAll = Policy.viewsAllFirms(user, Perm.can(user, 'viewAllFirms'));
  return [...new Set((names || []).filter(Boolean))].some((n) => !Policy.firmBoundaryViolation(user, n, canViewAll) || Perm.canViewFirm(user, n));
}

export function billRefusal(user, wh, voucher, asked, { mappings = () => [], mayOpenShop = () => false } = {}) {
  if (!user) return { status: 401, error: 'Not authenticated' };
  if (!wh || !voucher) return { status: 404, error: 'Bill not found.' };
  if (!companyOpen(user, [wh.name, wh.key, asked])) return { status: 403, error: 'Firm access denied' };
  if (user.role === 'Salesman' || user.role === 'Senior Salesman') {
    const visible = Perm.visibleSalesmanUserIds(user);
    if (visible !== null) {
      const g = wh.ledgerGroupOf ? wh.ledgerGroupOf(voucher.party) : null;
      const ids = visible.map(Number);
      const mapped = (mappings(wh.name) || []).some((m) => same(m.retailer_ledger_name, voucher.party) && ids.includes(Number(m.assigned_salesman_user_id)));
      if (!mapped && !isCustomer(g)) return { status: 403, error: 'This bill is not for a shop.' };
      if (!mapped && !mayOpenShop(wh.name, voucher.party)) return { status: 403, error: 'This bill is not for one of your parties. Find the shop in the search and pick it, or start a visit there, then try again.' };
    }
  }
  return null;
}
