import * as Retailer from './retailer360.mjs';
import * as Assignment from './retailerAssignment.mjs';
import * as Perm from './permissions.mjs';
import * as Iam from './iamDirectory.mjs';
import * as Credit from './creditControl.mjs';
import { promiseOutcome } from './promiseRules.mjs';
import * as FieldForce from './fieldForce.mjs';
import { round2, todayIndiaYmd } from './util.mjs';

export function leadsOnly(m) { return m.role === 'Senior Salesman' && !m.shops && !m.tallyGroup && !m.handAssigned; }
export function memberProblem(m) {
  if (m.shops || leadsOnly(m)) return null;
  if (!m.tallyGroup && !m.handAssigned) return `${m.name} is not linked to a Tally group and has no shops given by hand. Ask the office to link him on the People page.`;
  return `No shop of ${m.tallyGroup ? `the Tally group "${m.tallyGroup}"` : 'his'} is in this company. He may sell under the other company.`;
}

export function teamSummary({ user, firm }) {
  const ids = user ? Perm.visibleSalesmanUserIds(user) : [];
  if (ids === null) return { ok: true, everyone: true, members: [], totals: null };
  const visible = ids.map(Number);
  const ctx = Assignment.scopeContext();
  const users = new Map();
  try { for (const u of Iam.listUsers() || []) users.set(Number(u.id), u); } catch {  }
  const profiles = new Map();
  try { for (const p of Iam.listSalesmanProfiles() || []) profiles.set(Number(p.userId), p); } catch {  }

  const members = new Map(visible.map((id) => {
    const u = users.get(id), p = profiles.get(id);
    return [id, {
      userId: id, name: p?.salesmanName || u?.name || `User ${id}`, role: u?.role || '', self: id === Number(user.id),
      tallyGroup: p?.linkedLedgerGroup || p?.linkedTallyName || '', handAssigned: 0,
      shops: 0, sales: 0, due: 0, owing: 0,
      promises: { made: 0, open: 0, kept: 0, broken: 0, keptValue: 0, brokenValue: 0 },
      today: { checkedIn: false, checkInTime: null, visits: 0 },
    }];
  }));

  const all = Retailer.listRetailers({ firm: firm || '__combined__', limit: 100000, offset: 0, withOldBooks: true }).rows || [];
  const scoped = Assignment.filterRowsBySalesmanScope(all, visible);
  const shops = [];
  for (const r of scoped) {
    const owner = Assignment.teamOwnerOf(r, visible, ctx, user.id);
    const m = members.get(owner);
    if (!m) continue;
    m.sales += Number(r.totalSales) || 0;
    if (r.oldBookOnly) continue;
    m.shops += 1;
    const due = Math.max(0, Number(r.outstanding) || 0);
    m.due += due; if (due > 0) m.owing += 1;
    if (ctx.manualOf(r.firm, r.ledgerName)?.includes(owner)) m.handAssigned += 1;
    shops.push({ id: r.id, firm: r.firm, ledgerName: r.ledgerName, ownerId: owner, ownerName: m.name, totalSales: r.totalSales, outstanding: r.outstanding });
  }

  let promises = [];
  try { promises = Assignment.filterRowsBySalesmanScope(Credit.getPromises({ firm: firm || '__combined__' }).rows || [], visible); } catch { promises = []; }
  for (const p of promises) {
    const taker = Number(p.salesman_user_id);
    const owner = members.has(taker) ? taker : Assignment.teamOwnerOf(p, visible, ctx, user.id);
    const m = members.get(owner);
    if (!m) continue;
    const how = promiseOutcome(p);
    if (!how) continue; 
    m.promises.made += 1;
    if (how === 'open' || how === 'late' || how === 'part') m.promises.open += 1;
    if (how === 'kept') { m.promises.kept += 1; m.promises.keptValue += Number(p.fulfilled_amount || p.promise_amount) || 0; }
    if (how === 'broken') { m.promises.broken += 1; m.promises.brokenValue += Number(p.promise_amount) || 0; }
  }

  const today = todayIndiaYmd();
  try {
    for (const a of FieldForce.listAttendance({ date: today })) {
      const m = members.get(Number(a.user_id));
      if (m && a.check_in_time) { m.today.checkedIn = !a.check_out_time; m.today.checkInTime = a.check_in_time; }
    }
    for (const v of FieldForce.listVisits({ firm: firm || '__combined__', from: today, to: today })) {
      const m = members.get(Number(v.user_id));
      if (m) m.today.visits += 1;
    }
  } catch {  }

  const list = [...members.values()].map((m) => ({
    ...m, sales: round2(m.sales), due: round2(m.due),
    promises: { ...m.promises, keptValue: round2(m.promises.keptValue), brokenValue: round2(m.promises.brokenValue),
      reliability: m.promises.kept + m.promises.broken ? Math.round((m.promises.kept / (m.promises.kept + m.promises.broken)) * 100) : null },
    leadsOnly: leadsOnly(m), problem: memberProblem(m),
  }));
  list.sort((a, b) => Number(a.self) - Number(b.self) || b.sales - a.sales || a.name.localeCompare(b.name));
  const totals = {
    salesmen: list.filter((m) => !m.self).length,
    shops: scoped.length,
    sales: round2(list.reduce((a, m) => a + m.sales, 0)),
    due: round2(list.reduce((a, m) => a + m.due, 0)),
    owing: list.reduce((a, m) => a + m.owing, 0),
  };
  shops.sort((a, b) => (b.totalSales || 0) - (a.totalSales || 0));
  return { ok: true, members: list, totals, topShops: shops.slice(0, 8) };
}
