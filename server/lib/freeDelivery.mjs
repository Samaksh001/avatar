import * as RetailerUpdates from './retailerUpdates.mjs';

let portal = null;
async function retailerPortal() { if (!portal) portal = await import('./retailerPortal.mjs'); return portal; }

export async function retailerAppAccounts(firm, ledger) {
  if (!ledger) return [];
  const R = await retailerPortal();
  return R.accountsOf(firm, ledger);
}

export async function toRetailerApp({ firm, ledger, kind = 'note', title, body, link = null, by = 'BI' }) {
  const accounts = await retailerAppAccounts(firm, ledger);
  if (!accounts.length) return { delivered: null, noRetailerApp: true };
  const R = await retailerPortal();
  const r = R.sendNotification({ title, body, link, accountIds: accounts.map((a) => a.id), createdBy: by, audienceLabel: `${title}: ${ledger}` });
  try { RetailerUpdates.postUpdate({ firm: accounts[0].opens, ledger: accounts[0].ledger, kind, title, body }, { source: by, by }); } catch {  }
  return r?.ok === false ? { delivered: null, error: r.error } : { delivered: 'retailer_app', accounts: accounts.length };
}

export function waMeLink(phone, text) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(String(text || ''))}`;
}
