import * as Retailer from './retailer360.mjs';
import * as Assignment from './retailerAssignment.mjs';
import * as Perm from './permissions.mjs';
import * as Iam from './iamDirectory.mjs';
import * as VisitAccess from './visitAccess.mjs';
import * as BillAccess from './billAccess.mjs';
import * as Succession from './companySuccession.mjs';
import { normName, searchRank, searchWords } from './util.mjs';
import { todayShop } from './warehouseRuntime.mjs';

const FIELD_ROLES = new Set(['Salesman', 'Senior Salesman']);
const OTHERS_ROOM = 15;
export function visitRowsThatFit(mine, others, limit) {
  const shownMine = mine.slice(0, limit);
  const shownOthers = others.slice(0, Math.max(OTHERS_ROOM, limit - shownMine.length));
  return { mine: shownMine, others: shownOthers, more: { mine: mine.length - shownMine.length, others: others.length - shownOthers.length } };
}

/** A shop's number typed whole (50020, or ५००२०): that very shop comes first, before the near ones. */
function exactNumber(q) {
  const w = searchWords(q);
  return w.length === 1 && /^\d{2,}$/.test(w[0]) ? w[0] : '';
}

function scopeOf(user) {
  if (!user || !FIELD_ROLES.has(user.role)) return null;
  return Perm.visibleSalesmanUserIds(user);
}

export function orderVisitRows(rows, { search = '', firm = '' } = {}) {
  const q = String(search || '').trim();
  return rows.map((r, i) => ({ r, i, rank: q ? searchRank(q, r.ledgerName) : 0, away: firm && r.firm !== firm ? 1 : 0 }))
    .sort((a, b) => a.rank - b.rank || a.away - b.away || (a.r.mine ? 0 : 1) - (b.r.mine ? 0 : 1) || a.i - b.i)
    .map((x) => x.r);
}

export function visitRetailerSearch({ user, firm, search = '', limit = 60 }) {
  const q = String(search || '').trim();
  const visible = scopeOf(user);
  if (visible !== null && firm && firm !== '__combined__' && !Perm.canViewFirm(user, firm)) return { total: 0, rows: [], error: 'Your login does not open this company.' };
  const found = [...(Retailer.listRetailers({ firm, search: q || undefined, limit: 100000, offset: 0 }).rows || [])];
  if (q && firm && firm !== '__combined__') {
    let others = [];
    try { const names = Succession.combinedCompanyNames(); others = names.includes(firm) ? names.filter((n) => n !== firm && Perm.canViewFirm(user, n)) : []; } catch { others = []; }
    for (const name of others) {
      try { found.push(...(Retailer.listRetailers({ firm: name, search: q, limit: 100000, offset: 0 }).rows || [])); } catch {  }
    }
  }
  const opened = found.filter((r) => !r.deletedInTally)
    .filter((r) => visible === null || Perm.canViewFirm(user, r.firm));
  const mineIds = visible === null ? null : new Set(Assignment.filterRowsBySalesmanScope(opened, visible).map((r) => r.id));
  // With the owner's "see all shops" switch off, other salesmen's shops show only for a name he types (3 letters or more).
  const onlyMine = mineIds !== null && searchWords(q).join('').length < 3 && !VisitAccess.seeAllShopsSetting();
  // A number names one shop: "500" is the start of every shop number, so it does not open the other men's shops.
  const typedNumber = mineIds !== null && !VisitAccess.seeAllShopsSetting() && searchWords(q).every((w) => /^\d+$/.test(w)) ? searchWords(q).join('') : '';
  const named = (r) => !typedNumber || searchWords(r.ledgerName).includes(typedNumber) || (typedNumber.length >= 10 && String(r.mobile || '').replace(/\D/g, '').endsWith(typedNumber.slice(-10)));
  const all = mineIds === null ? opened : opened.filter((r) => mineIds.has(r.id) || (!onlyMine && named(r)));
  const ordered = orderVisitRows(all.map((r) => {
    const mine = mineIds === null || mineIds.has(r.id);
    return { id: r.id, ledgerName: r.ledgerName, state: r.state, firm: r.firm, mine, ...(mine ? {} : { underSalesman: r.salesman || null }) };
  }), { search: q, firm });
  const fit = visitRowsThatFit(ordered.filter((r) => r.mine), ordered.filter((r) => !r.mine), limit);
  VisitAccess.recordOffered(user, fit.others);
  const number = exactNumber(q);
  const isIt = (r) => !!number && searchWords(r.ledgerName).includes(number);
  const rows = [...fit.mine, ...fit.others];
  return { total: ordered.length, rows: [...rows.filter(isIt).map((r) => ({ ...r, exact: true })), ...rows.filter((r) => !isIt(r))], more: fit.more };
}

/** An order draft is open to the person who wrote it, his senior, and the office. The company is checked before this. */
export function draftInScope(user, draft) {
  if (!user || !draft) return !!user;
  const visible = scopeOf(user);
  if (visible === null) return true;
  const mine = new Set(visible.map((id) => Iam.getUser(id)?.name).concat(user.name).filter(Boolean).map((n) => String(n).trim().toLowerCase()));
  return mine.has(String(draft.created_by ?? draft.createdBy ?? '').trim().toLowerCase());
}

export const NOT_YOUR_VISIT = 'Only the person who started this visit, his senior or the owner can end it.';
export function endVisitRefusal(user, visit) {
  if (!user) return { status: 401, error: 'Not authenticated' };
  if (!visit || user.role === 'Admin' || Number(visit.user_id) === Number(user.id)) return null;
  const team = user.role === 'Senior Salesman' ? Perm.visibleSalesmanUserIds(user) || [] : [];
  return team.map(Number).includes(Number(visit.user_id)) ? null : { status: 403, error: NOT_YOUR_VISIT };
}

export function myCompanies({ user, companies = [] }) {
  const visible = scopeOf(user);
  if (visible === null) return { ok: true, everyone: true, firms: [] };
  const firms = [];
  for (const c of companies) {
    if (!c || !c.key) continue;
    if (!Perm.canViewFirm(user, c.key) && !Perm.canViewFirm(user, c.name)) continue;
    let shops = null;
    try {
      const rows = (Retailer.listRetailers({ firm: c.key, limit: 100000, offset: 0 }).rows || []).filter((r) => !r.deletedInTally);
      shops = Assignment.filterRowsBySalesmanScope(rows, visible).length;
    } catch { shops = null; }
    firms.push({ firm: c.key, name: c.name || c.key, oldBooks: !!c.oldBooks, shops });
  }
  return { ok: true, firms };
}

export function mayReadStatement({ user, firm, ledger }) {
  const visible = scopeOf(user);
  if (visible === null) return true;
  if (!ledger) return false;
  const shop = VisitAccess.findShop(firm, todayShop(firm, ledger)); 
  if (!shop || !BillAccess.companyOpen(user, [shop.firm])) return false;
  return !!VisitAccess.accessTo(user, shop.firm, shop.ledgerName);
}

/** A visit is for a shop in the books. While the books load nothing is refused. */
export function unknownShopRefusal(firm, ledger) {
  if (!firm || !ledger) return { ok: false, status: 400, error: 'Choose the shop first.' };
  try { if (VisitAccess.findShop(firm, todayShop(firm, ledger)) || VisitAccess.findShop(firm, ledger)) return null; } catch { return null; }
  return { ok: false, status: 400, error: `"${String(ledger).slice(0, 80)}" is not a shop in the books. Choose a shop from the list.` };
}

export function noticeOutOfScopeVisit({ user, firm, retailerLedgerName, visitId }) {
  try {
    const visible = scopeOf(user);
    if (visible === null || !retailerLedgerName) return { outOfScope: false };
    const found = (Retailer.listRetailers({ firm, search: todayShop(firm, retailerLedgerName), limit: 100000, offset: 0 }).rows || [])
      .filter((r) => normName(r.ledgerName) === normName(todayShop(firm, retailerLedgerName)));
    if (!found.length) return { outOfScope: false };
    if (Assignment.filterRowsBySalesmanScope(found, visible).length) return { outOfScope: false };
    VisitAccess.grantFromVisit({ user, firm, ledger: found[0].ledgerName, visitId });
    const owner = found[0].salesman || null;
    const who = user.name || `User ${user.id}`;
    const message = `${who} checked in at ${retailerLedgerName}${owner ? `, which is under ${owner}` : ', which has no salesman'}. `
      + `If ${who} looks after this shop now, add it to his parties (People > his Tally group, or the retailer's salesman). `
      + 'He can open its statement meanwhile, but it will not show in his own lists or reports until you do.';
    for (const roleTarget of ['Accountant', 'Admin']) {
      Iam.notify({ roleTarget, firm, title: 'Visit at a shop outside his list', message, module: 'Field Force', entityType: 'visit', entityId: visitId ?? null, priority: 'Normal' });
    }
    return { outOfScope: true, underSalesman: owner };
  } catch {
    return { outOfScope: false };
  }
}
