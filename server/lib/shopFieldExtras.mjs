import * as Retailer from './retailer360.mjs';
import * as Credit from './creditControl.mjs';
import * as Perm from './permissions.mjs';
import * as VisitAccess from './visitAccess.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { getShopsToVisit } from './geoShopsToVisit.mjs';
import { geoFactsKey } from './geoMarket/engine.mjs';
import { loadWholesaleCategoryMap } from './geoMarket/geoStore.mjs';
import { normName, round2 } from './util.mjs';

const ON_ACCOUNT_NAME = 'bill reference';

export function shopFor(user, id) {
  const d = Retailer.decodeRetailerId(id);
  if (!d || !d.firm || !d.ledgerName) return { error: 'Shop not found.' };
  if (user && user.role !== 'Admin' && !Perm.canViewFirm(user, d.firm)) return { error: 'Your login does not open this company.' };
  if (VisitAccess.isFieldUser(user) && !VisitAccess.accessTo(user, d.firm, d.ledgerName)) {
    return { error: VisitAccess.NOT_YOUR_SHOP, notYourParty: true };
  }
  return { firm: d.firm, ledgerName: d.ledgerName };
}

export function unpaidBills({ user, id }) {
  const shop = shopFor(user, id);
  if (shop.error) return { ok: false, ...shop };
  let ageing;
  try { ageing = Credit.partyAgeing(shop.firm); } catch (e) { return { ok: false, error: 'Bills could not be read just now.' }; }
  const party = ageing.get(`${shop.firm}::${normName(shop.ledgerName)}`);
  const all = party?.bills || [];
  const bills = all
    .filter((b) => String(b.billName || '').trim().toLowerCase() !== ON_ACCOUNT_NAME)
    .map((b) => ({ bill: b.billName, date: b.billDate || null, dueDate: b.dueDate || null, amount: round2(b.open), ageDays: b.ageDays, overdueDays: b.overdueDays || 0, overdue: !!b.overdue }));
  const onAccount = all.filter((b) => String(b.billName || '').trim().toLowerCase() === ON_ACCOUNT_NAME).reduce((a, b) => a + (Number(b.open) || 0), 0);
  return {
    ok: true, firm: shop.firm, ledgerName: shop.ledgerName,
    hasBillData: ageing.size > 0,
    bills,
    billTotal: round2(bills.reduce((a, b) => a + b.amount, 0)),
    overdueTotal: round2(bills.filter((b) => b.overdue).reduce((a, b) => a + b.amount, 0)),
    onAccount: round2(onAccount),
  };
}

const OFFERS_KEEP_MS = 10 * 60_000;
const LOOK_AGAIN_MS = 5000;
const offersKept = new Map(); 
function offersByShop(firm, whs) {
  const now = performance.now();
  const kept = offersKept.get(firm);
  if (kept && now - kept.looked < LOOK_AGAIN_MS && kept.whs.length === whs.length && kept.whs.every((w, i) => w.deref() === whs[i])) return kept.byShop;
  const key = `${geoFactsKey(whs, null)}::${JSON.stringify([...loadWholesaleCategoryMap()])}::${new Date().toDateString()}`;
  if (kept && kept.key === key && now - kept.at < OFFERS_KEEP_MS) { kept.looked = now; return kept.byShop; }
  const byShop = new Map();
  for (const r of getShopsToVisit(whs, { range: null, limit: 100000 }).rows || []) {
    const k = normName(r.shop);
    if (!byShop.has(k)) byShop.set(k, []);
    byShop.get(k).push(r);
  }
  offersKept.set(firm, { key, at: now, looked: now, whs: whs.map((w) => new WeakRef(w)), byShop }); 
  return byShop;
}

export function sellThese({ user, id }) {
  const shop = shopFor(user, id);
  if (shop.error) return { ok: false, ...shop };
  const whs = resolveWarehouses(shop.firm);
  const row = (offersByShop(shop.firm, whs).get(normName(shop.ledgerName)) || []).find((r) => (!r.firm || r.firm === shop.firm || whs.length === 1));
  if (!row) return { ok: true, offers: [], note: 'Nothing to suggest for this shop yet.' };
  return {
    ok: true,
    offers: [{ offer: row.offer, why: row.why, atStake: row.atStake, kind: row.offerKind }, ...(row.also || []).map((name) => ({ offer: name, why: '', atStake: null, kind: 'also' }))],
  };
}
