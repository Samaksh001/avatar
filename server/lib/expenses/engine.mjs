import { firmShort, ownBrandName } from '../companyProfileCore.mjs';
import { headOf, fyStartOf, GROUP_ORDER } from './heads.mjs';

const r2 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);
const r0 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n));
const ymdDate = (v) => { const t = String(v || ''); return Date.UTC(Number(t.slice(0, 4)), Number(t.slice(4, 6)) - 1, Number(t.slice(6, 8))); };
const nk = (v) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
const pct = (part, whole) => (whole > 0 && part != null ? (part / whole) * 100 : null);
const SALESMAN_KEYS = { salary: 'sales_staff', tour: 'sales_tour', travel: 'travelling' };

export function rupees(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  const a = Math.abs(n); const s = n < 0 ? '-' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2)} cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(2)} lakh`;
  return `${s}₹${Math.round(a).toLocaleString('en-IN')}`;
}
const p2 = (n) => (n == null ? '—' : `${n.toFixed(2)}%`);

export function band(p, s) {
  if (p == null) return 'unknown';
  if (p <= s.floor) return 'great';
  if (p <= s.target) return 'good';
  if (p <= s.ceiling) return 'watch';
  return 'over';
}

function headTable(statement, prev) {
  const sum = (lines) => {
    const m = new Map();
    for (const l of lines || []) {
      const o = m.get(l.head) || { head: l.head, label: headOf(l.head, l.label).label, group: headOf(l.head).group, amount: 0, unknown: false, firms: {} };
      if (l.amount == null) o.unknown = true; else { o.amount += l.amount; o.firms[l.firm] = (o.firms[l.firm] || 0) + l.amount; }
      m.set(l.head, o);
    }
    return m;
  };
  const now = sum(statement.lines); const before = prev ? sum(prev.lines) : new Map();
  const keys = [...new Set([...now.keys(), ...before.keys()])];
  return keys.map((k) => {
    const a = now.get(k); const b = before.get(k);
    const amount = a && !(a.unknown && !a.amount) ? a.amount : null;
    const prevAmount = b && !(b.unknown && !b.amount) ? b.amount : null;
    const p = pct(amount, statement.sales); const pp = prev ? pct(prevAmount, prev.sales) : null;
    return {
      head: k, label: (a || b).label, group: (a || b).group, amount: r2(amount), pct: r2(p), unknown: amount == null,
      firms: a?.firms || {}, prevAmount: r2(prevAmount), prevPct: r2(pp), prevUnknown: !!prev && prevAmount == null,
      changePts: p != null && pp != null ? r2(p - pp) : null,
      growthPct: amount != null && prevAmount > 0 ? r2((amount / prevAmount - 1) * 100) : null,
    };
  }).sort((x, y) => GROUP_ORDER.indexOf(x.group) - GROUP_ORDER.indexOf(y.group) || (y.amount || 0) - (x.amount || 0));
}

export function sheetFirmOf(statement) {
  const firms = new Set((statement?.lines || []).map((l) => l.firm));
  return firms.size === 1 && !firms.has('combined') ? [...firms][0] : null;
}

function firmSplit(statement, facts) {
  const sales = facts?.byFirm || {};
  const total = Object.values(sales).reduce((a, n) => a + (n || 0), 0);
  if (!(total > 0)) return [];
  const only = sheetFirmOf(statement);
  return Object.keys(sales).sort((a, b) => firmShort(a).localeCompare(firmShort(b))).map((f) => {
    const share = (sales[f] || 0) / total;
    if (only && only !== f) return { firm: f, salesShare: r2(share * 100), sales: r0(sales[f] || 0), noSheet: true, ownHeads: 0, sharedHeads: 0, expense: null, pct: null };
    let own = 0; let shared = 0;
    for (const l of statement.lines) { if (l.amount == null) continue; if (l.firm === f) own += l.amount; else if (l.firm === 'combined') shared += l.amount * share; }
    const firmSales = only ? statement.sales : statement.sales * share;
    return { firm: f, salesShare: r2(share * 100), sales: r0(firmSales), ownHeads: r0(own), sharedHeads: r0(shared), expense: r0(own + shared), pct: r2(pct(own + shared, firmSales)) };
  });
}

export function placeShop(path, salesman, teams = []) {
  const parts = String(path || '').split(' / ').map((p) => p.trim()).filter(Boolean);
  const at = parts.findIndex((p) => nk(p) === 'sundry debtors');
  const top = at >= 0 ? parts[at + 1] : null;
  const team = top && teams.find((t) => nk(t.name) === nk(top));
  if (!team) {
    const inTeam = teams.find((t) => t.members.some((m) => nk(m) === nk(salesman)));
    return { name: salesman, team: inTeam ? inTeam.name : null };
  }
  for (const p of parts.slice(at + 2)) { const m = team.members.find((x) => nk(x) === nk(p)); if (m) return { name: m, team: team.name }; }
  return { name: team.name, team: team.name };
}

export function analyse({ statement, prev = null, facts = null, settings, structure = { teams: [], seniors: [] }, expenseByMonth = null, today = null }) {
  const s = settings;
  const heads = headTable(statement, prev);
  const known = heads.filter((h) => h.amount != null);
  const total = known.reduce((a, h) => a + h.amount, 0);
  const totalPct = pct(total, statement.sales);
  const prevTotal = prev ? heads.filter((h) => h.prevAmount != null).reduce((a, h) => a + h.prevAmount, 0) : null;
  const prevPct = prev ? pct(prevTotal, prev.sales) : null;
  const atTarget = statement.sales * s.target / 100;
  const groups = GROUP_ORDER.map((g) => {
    const hs = heads.filter((h) => h.group === g); if (!hs.length) return null;
    const amt = hs.reduce((a, h) => a + (h.amount || 0), 0); const pa = hs.reduce((a, h) => a + (h.prevAmount || 0), 0);
    return { group: g, amount: r0(amt), pct: r2(pct(amt, statement.sales)), prevAmount: prev ? r0(pa) : null, prevPct: prev ? r2(pct(pa, prev.sales)) : null };
  }).filter(Boolean);
  const company = {
    sales: statement.sales, expense: r0(total), pct: r2(totalPct), band: band(totalPct, s),
    prevSales: prev?.sales ?? null, prevExpense: r0(prevTotal), prevPct: r2(prevPct),
    salesGrowthPct: prev?.sales > 0 ? r2((statement.sales / prev.sales - 1) * 100) : null,
    expenseGrowthPct: prevTotal > 0 ? r2((total / prevTotal - 1) * 100) : null,
    salesForTarget: r0(total / (s.target / 100)), salesGapForTarget: r0(Math.max(0, total / (s.target / 100) - statement.sales)),
    cutForTarget: r0(Math.max(0, total - atTarget)), roomUnderTarget: r0(Math.max(0, atTarget - total)),
    salesForCeiling: r0(total / (s.ceiling / 100)),
    unknownHeads: heads.filter((h) => h.unknown).map((h) => ({ head: h.head, label: h.label, prevPct: h.prevPct })),
    sheetFirm: sheetFirmOf(statement),
    ...(() => { const f = sheetFirmOf(statement); const b = f ? facts?.byFirm?.[f] : facts?.total; return { bookSales: b ?? null, bookDiffPct: b > 0 ? r2((statement.sales / b - 1) * 100) : null }; })(),
  };
  const growers = heads.filter((h) => h.changePts != null && h.changePts >= 0.02).sort((a, b) => b.changePts - a.changePts);
  const fallers = heads.filter((h) => h.changePts != null && h.changePts <= -0.02).sort((a, b) => a.changePts - b.changePts);

  const sheetOwn = Object.fromEntries(Object.entries(SALESMAN_KEYS).map(([k, head]) => [k, heads.find((h) => h.head === head)?.amount || 0]));
  const salesTeamTotal = sheetOwn.salary + sheetOwn.tour + sheetOwn.travel;
  const overheadPct = pct(total - salesTeamTotal, statement.sales);
  const roomPct = s.target - overheadPct; 
  const ceilingRoomPct = s.ceiling - overheadPct;
  const costs = new Map((statement.salesmen || []).map((c) => [c.salesman, c]));
  const factRows = facts?.salesmen || [];
  const companyAvatarShare = pct(factRows.reduce((a, x) => a + (x.avatarSales || 0), 0), factRows.reduce((a, x) => a + (x.sales || 0), 0));
  const names = [...new Set([...factRows.map((x) => x.name), ...costs.keys()])];
  const salesmen = names.map((name) => {
    const f = factRows.find((x) => x.name === name) || { name, team: null, shops: 0, sales: 0, avatarSales: 0, profit: 0, coveredSales: 0, byFirm: {}, byMonth: {}, byTown: [], byBrand: [] };
    const teamOf = f.team || (structure.teams || []).find((t) => nk(t.name) === nk(name) || t.members.some((m) => nk(m) === nk(name)))?.name || null;
    const seniorOf = (structure.seniors || []).find((x) => x.members.some((m) => nk(m) === nk(name)))?.name || null;
    const isSenior = (structure.seniors || []).some((x) => nk(x.name) === nk(name));
    const c = costs.get(name);
    const cost = c ? (c.salary || 0) + (c.tour || 0) + (c.travel || 0) + (c.other || 0) : null;
    const avatar = f.byBrand.filter((b) => b.avatar); const others = f.byBrand.filter((b) => !b.avatar);
    const marginOf = (list) => { const cov = list.reduce((a, b) => a + (b.coveredSales || 0), 0); return cov > 0 ? (list.reduce((a, b) => a + (b.profit || 0), 0) / cov) * 100 : null; };
    const avatarMargin = marginOf(avatar); const otherMargin = marginOf(others);
    const out = {
      name, team: teamOf, isTeam: !!teamOf && nk(teamOf) === nk(name), senior: seniorOf, isSenior, shops: f.shops || 0, byMonth: f.byMonth || {},
      sales: r0(f.sales), avatarSales: r0(f.avatarSales), avatarShare: r2(pct(f.avatarSales, f.sales)),
      profit: r0(f.profit), marginPct: r2(f.coveredSales > 0 ? (f.profit / f.coveredSales) * 100 : null),
      avatarMarginPct: r2(avatarMargin), otherMarginPct: r2(otherMargin),
      byFirm: f.byFirm, byTown: f.byTown, byBrand: f.byBrand,
      costEntered: !!c, salary: c?.salary ?? null, tour: c?.tour ?? null, travel: c?.travel ?? null, other: c?.other ?? null, cost: r0(cost),
    };
    if (cost == null) return { ...out, status: 'no-cost' };
    const ownPct = pct(cost, f.sales); const loaded = ownPct == null ? null : ownPct + overheadPct;
    const needed = roomPct > 0 ? cost / (roomPct / 100) : null;
    const neededCeiling = ceilingRoomPct > 0 ? cost / (ceilingRoomPct / 100) : null;
    const raise = (c.salary || 0) * s.incrementPct / 100;
    const neededRaise = roomPct > 0 ? (cost + raise) / (roomPct / 100) : null;
    const extraForRaise = neededRaise != null ? Math.max(0, neededRaise - f.sales) : null;
    const viaAvatar = avatarMargin > 0 ? raise / (avatarMargin / 100) : null;
    const viaOthers = otherMargin > 0 ? raise / (otherMargin / 100) : null;
    return {
      ...out, ownPct: r2(ownPct), loadedPct: r2(loaded), band: band(loaded, s),
      salesNeeded: r0(needed), salesGap: needed != null ? r0(Math.max(0, needed - f.sales)) : null, salesNeededCeiling: r0(neededCeiling),
      raise: r0(raise), salesForRaise: r0(neededRaise),
      extraForRaise: r0(extraForRaise), raiseFromAvatar: r0(viaAvatar), raiseFromOthers: r0(viaOthers),
      earnedRaise: extraForRaise === 0 && raise > 0,
      status: band(loaded, s),
    };
  }).sort((a, b) => (b.loadedPct ?? -1) - (a.loadedPct ?? -1) || (b.sales || 0) - (a.sales || 0));

  const entered = salesmen.filter((x) => x.costEntered);
  const enteredOwn = { salary: entered.reduce((a, x) => a + (x.salary || 0), 0), tour: entered.reduce((a, x) => a + (x.tour || 0), 0), travel: entered.reduce((a, x) => a + (x.travel || 0), 0) };
  const team = {
    sheet: { salary: r0(sheetOwn.salary), tour: r0(sheetOwn.tour), travel: r0(sheetOwn.travel), total: r0(salesTeamTotal), pct: r2(pct(salesTeamTotal, statement.sales)) },
    entered: { ...Object.fromEntries(Object.entries(enteredOwn).map(([k, v]) => [k, r0(v)])), salesmen: entered.length },
    notGiven: r0(Math.max(0, salesTeamTotal - (enteredOwn.salary + enteredOwn.tour + enteredOwn.travel))),
    overheadPct: r2(overheadPct), roomPct: r2(roomPct), ceilingRoomPct: r2(ceilingRoomPct), companyAvatarShare: r2(companyAvatarShare),
  };

  const rollup = (rows) => {
    const sales = rows.reduce((a, x) => a + (x.sales || 0), 0); const avatarSales = rows.reduce((a, x) => a + (x.avatarSales || 0), 0);
    const costRows = rows.filter((x) => x.costEntered); const cost = costRows.reduce((a, x) => a + (x.cost || 0), 0);
    const ownPct = costRows.length ? pct(cost, sales) : null; const loaded = ownPct == null ? null : ownPct + overheadPct;
    return { sales: r0(sales), avatarSales: r0(avatarSales), avatarShare: r2(pct(avatarSales, sales)), shops: rows.reduce((a, x) => a + (x.shops || 0), 0),
      cost: costRows.length ? r0(cost) : null, costMissing: rows.filter((x) => !x.costEntered && x.sales > 0).map((x) => x.name),
      ownPct: r2(ownPct), loadedPct: r2(loaded), band: loaded == null ? 'no-cost' : band(loaded, s),
      salesNeeded: costRows.length && roomPct > 0 ? r0(cost / (roomPct / 100)) : null };
  };
  const teams = (structure.teams || []).map((t) => {
    const rows = salesmen.filter((x) => x.team && nk(x.team) === nk(t.name));
    if (!rows.length) return null;
    const own = rows.find((x) => x.isTeam) || null;
    return { name: t.name, ...rollup(rows), own: own ? { sales: own.sales, shops: own.shops, cost: own.cost } : null,
      members: rows.filter((x) => !x.isTeam).sort((a, b) => b.sales - a.sales).map((x) => x.name) };
  }).filter(Boolean);
  const days = Math.max(1, (ymdDate(statement.as_on) - ymdDate(statement.period_from)) / 86400000 + 1);
  const months = days / (365.25 / 12);
  const seniors = (structure.seniors || []).map((x) => {
    const rows = salesmen.filter((r) => nk(r.name) === nk(x.name) || x.members.some((m) => nk(m) === nk(r.name)));
    const self = rows.find((r) => nk(r.name) === nk(x.name)) || null;
    const c = [...costs.values()].find((r) => nk(r.salesman) === nk(x.name));
    const cost = c ? (c.salary || 0) + (c.tour || 0) + (c.travel || 0) + (c.other || 0) : null;
    const sales = rows.reduce((a, r) => a + (r.sales || 0), 0); const avatarSales = rows.reduce((a, r) => a + (r.avatarSales || 0), 0);
    const ownPct = cost == null ? null : pct(cost, sales);
    const avatarPerMonth = avatarSales / months;
    return { name: x.name, members: x.members, found: rows.filter((r) => r !== self).map((r) => r.name), ownShops: self ? { sales: self.sales, shops: self.shops } : null,
      sales: r0(sales), avatarSales: r0(avatarSales), avatarShare: r2(pct(avatarSales, sales)), cost: r0(cost), costEntered: !!c,
      ownPct: r2(ownPct), avatarCostPct: r2(cost == null ? null : pct(cost, avatarSales)),
      avatarPerMonth: r0(avatarPerMonth), avatarTarget: x.avatarTarget ?? null,
      avatarTargetPct: x.avatarTarget > 0 ? r2(pct(avatarPerMonth, x.avatarTarget)) : null };
  });

  const result = { asOn: statement.as_on, from: statement.period_from, source: statement.source || 'sheet', apart: statement.apart || [], overheadPct: r2(overheadPct), roomPct: r2(roomPct), settings: s, company, groups, heads, growers, fallers, firms: firmSplit(statement, facts), team, salesmen, teams, seniors,
    notes: { netOfCreditNotes: true } };
  result.forecast = forecast({ statement, facts, settings: s, company, salesmen, overheadPct, roomPct, expenseByMonth, today });
  result.guidance = guidance(result);
  return result;
}

const DAY = 86400000;
const monthKey = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
const daysInMonth = (key) => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)), 0)).getUTCDate();
export function fyEndOf(ymd) { const y = Number(String(ymd).slice(0, 4)); const m = Number(String(ymd).slice(4, 6)); return `${m >= 4 ? y + 1 : y}0331`; }
function runRates(byMonth, from, asOn) {
  const start = ymdDate(from); const end = ymdDate(asOn); const fyEnd = ymdDate(fyEndOf(asOn));
  const daysDone = Math.round((end - start) / DAY) + 1; const daysLeft = Math.max(0, Math.round((fyEnd - end) / DAY));
  const ytd = Object.entries(byMonth || {}).filter(([k]) => k >= from.slice(0, 6) && k <= asOn.slice(0, 6)).reduce((a, [, v]) => a + (Number(v?.sales ?? v) || 0), 0);
  const cur = asOn.slice(0, 6); const keys = [];
  for (let t = Date.UTC(Number(cur.slice(0, 4)), Number(cur.slice(4, 6)) - 2, 1); keys.length < 3; t = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() - 1, 1)) keys.push(monthKey(t));
  const last3Keys = keys.filter((k) => k >= from.slice(0, 6));
  const last3 = last3Keys.length ? last3Keys.reduce((a, k) => a + (Number(byMonth?.[k]?.sales ?? byMonth?.[k]) || 0), 0) / last3Keys.reduce((a, k) => a + daysInMonth(k), 0) : null;
  const perDay = daysDone > 0 ? ytd / daysDone : 0;
  return { daysDone, daysLeft, ytd, perDay, last3PerDay: last3, last3Months: last3Keys.slice().reverse(),
    yearAtYtdRate: ytd + perDay * daysLeft, yearAtLast3Rate: last3 == null ? null : ytd + last3 * daysLeft };
}
export function forecast({ statement, facts, settings: s, company, salesmen, overheadPct, roomPct, expenseByMonth = null, today = null }) {
  if (!facts || !(company.expense > 0)) return null;
  const from = statement.period_from; const asOn = statement.as_on; const fyEnd = fyEndOf(asOn);
  // The year end can only be worked out from a year that starts on 1 April and runs up to now.
  if (from !== fyStartOf(asOn) || (today && asOn < today)) return null;
  const firm = company.sheetFirm;
  const bookMonths = firm ? facts.byFirmMonth?.[firm] || {} : facts.byMonth || {};
  const r = runRates(bookMonths, from, asOn);
  if (!(r.ytd > 0)) return null;
  const scale = statement.sales / r.ytd; 
  const expPerDay = company.expense / r.daysDone;
  const yearExpense = company.expense + expPerDay * r.daysLeft;
  const monthsLeft = r.daysLeft / (365.25 / 12);
  const scenario = (bookYear) => {
    if (bookYear == null) return null;
    const sales = bookYear * scale; const ratio = pct(yearExpense, sales);
    const salesNeeded = yearExpense / (s.target / 100);
    const aheadSales = monthsLeft > 0 ? Math.max(0, sales - statement.sales) / monthsLeft : null;
    const aheadExpense = monthsLeft > 0 ? (expPerDay * r.daysLeft) / monthsLeft : null;
    const t = s.target / 100;
    return { sales: r0(sales), expense: r0(yearExpense), pct: r2(ratio), band: band(ratio, s), underTarget: ratio != null && ratio <= s.target,
      salesPerMonthAhead: r0(aheadSales), expensePerMonthAhead: r0(aheadExpense),
      moreSalesPerMonth: aheadSales == null ? null : r0(Math.max(0, aheadExpense / t - aheadSales)),
      cutPerMonth: aheadSales == null ? null : r0(Math.max(0, aheadExpense - aheadSales * t)),
      roomPerMonth: aheadSales == null ? null : r0(Math.max(0, aheadSales * t - aheadExpense)),
      catchUpSalesPerMonth: monthsLeft > 0 ? r0(Math.max(0, salesNeeded - sales) / monthsLeft) : null,
      catchUpCutPerMonth: monthsLeft > 0 ? r0(Math.max(0, yearExpense - sales * t) / monthsLeft) : null };
  };
  const months = [];
  for (let t = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(4, 6)) - 1, 1); monthKey(t) <= fyEnd.slice(0, 6); t = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() + 1, 1)) {
    const k = monthKey(t); const days = daysInMonth(k);
    const done = k < asOn.slice(0, 6) ? days : k === asOn.slice(0, 6) ? Number(asOn.slice(6, 8)) : 0;
    const actual = done > 0 ? (Number(bookMonths[k]) || 0) * scale : null;
    const rest = days - done;
    const projected = (perDay) => (perDay == null ? null : r0((actual || 0) + perDay * scale * rest));
    const expActual = expenseByMonth && done > 0 ? Number(expenseByMonth[k]) || 0 : null;
    months.push({ month: k, partial: done > 0 && done < days, actual: r0(actual), projectedYtdRate: rest > 0 ? projected(r.perDay) : null, projectedLast3Rate: rest > 0 ? projected(r.last3PerDay) : null,
      expense: r0(expActual != null ? expActual + expPerDay * rest : expPerDay * days), expenseActual: r0(expActual) });
  }
  const men = salesmen.filter((x) => x.sales > 0 || x.costEntered).map((x) => {
    const m = runRates(x.byMonth || {}, from, asOn);
    const yearCost = x.cost == null ? null : x.cost * (m.daysDone + m.daysLeft) / m.daysDone;
    const loaded = (sales) => (yearCost == null || !(sales > 0) ? null : r2(pct(yearCost, sales) + overheadPct));
    const need = (cost) => (cost == null || !(roomPct >= 0.5) ? null : r0((cost / 12) / (roomPct / 100)));
    const raiseYear = (x.salary || 0) * (m.daysDone + m.daysLeft) / m.daysDone * s.incrementPct / 100;
    return { name: x.name, team: x.team, senior: x.senior, salesSoFar: x.sales, perMonthSoFar: r0(m.perDay * 365.25 / 12), perMonthLast3: m.last3PerDay == null ? null : r0(m.last3PerDay * 365.25 / 12),
      yearSales: r0(m.yearAtYtdRate), yearSalesLast3: r0(m.yearAtLast3Rate), yearCost: r0(yearCost),
      yearPct: loaded(m.yearAtYtdRate), yearPctLast3: loaded(m.yearAtLast3Rate), yearBand: yearCost == null ? 'no-cost' : band(loaded(m.yearAtLast3Rate ?? m.yearAtYtdRate), s),
      perMonthForBand: need(yearCost), perMonthForRaise: yearCost == null ? null : need(yearCost + raiseYear) };
  });
  return {
    fyEnd, daysDone: r.daysDone, daysLeft: r.daysLeft, monthsLeft: r2(monthsLeft), overheadPct: r2(overheadPct), roomPct: r2(roomPct), last3Months: r.last3Months, firm: firm || 'combined', scaleToSheet: r2(scale),
    ytdRate: scenario(r.yearAtYtdRate), last3Rate: scenario(r.yearAtLast3Rate), months, salesmen: men,
    notes: expenseByMonth ? ['Expenses are Tally\'s own, month by month; the months ahead run at this year\'s daily rate.', 'Sales are net of credit notes.'] : ['The sheet gives only the year-to-date expense, so it is spread evenly by day over the year.', 'Month sales are Tally\'s, scaled to the sheet\'s sales total.', 'Sales are net of credit notes.'],
  };
}

export function guidance(a) {
  const s = a.settings; const c = a.company; const out = []; const own = ownBrandName();
  const tone = { great: 'good', good: 'good', watch: 'warn', over: 'bad', unknown: 'info' };
  const head = c.pct == null ? null : c.band === 'over' || c.band === 'watch'
    ? `Expenses are ${p2(c.pct)} of sales (${rupees(c.expense)} on ${rupees(c.sales)}) — above your ${s.target}% target. To get back under it: ${rupees(c.salesGapForTarget)} more sales at today's costs, or ${rupees(c.cutForTarget)} less cost.`
    : `Expenses are ${p2(c.pct)} of sales (${rupees(c.expense)} on ${rupees(c.sales)}) — inside your ${s.target}% target, with ${rupees(c.roomUnderTarget)} of room.`;
  if (head) out.push({ tone: tone[c.band], text: head + (c.prevPct != null ? ` Last year it was ${p2(c.prevPct)}${c.salesGrowthPct != null ? `; sales grew ${c.salesGrowthPct}% and costs ${c.expenseGrowthPct ?? '—'}%` : ''}.` : '') });
  for (const x of a.apart || []) if (x.amount > 0) out.push({ tone: 'info', text: `${x.label} is kept out of this: ${rupees(x.amount)} (${p2(x.pct)} of sales) on its own.` });
  for (const g of a.growers.slice(0, 3)) out.push({ tone: g.changePts >= 0.1 ? 'bad' : 'warn', head: g.head, text:`${g.label} went from ${p2(g.prevPct)} to ${p2(g.pct)} of sales (${rupees(g.prevAmount)} → ${rupees(g.amount)}${g.growthPct != null ? `, up ${Math.round(g.growthPct)}%` : ''}). Check what changed before it grows again.` });
  if (a.fallers[0]) { const f = a.fallers[0]; out.push({ tone: 'good', head: f.head, text:`${f.label} fell from ${p2(f.prevPct)} to ${p2(f.pct)} of sales — keep doing what changed there.` }); }
  for (const u of c.unknownHeads) out.push({ tone: 'info', text: `${u.label} has no figure on this date${u.prevPct != null ? ` (it was ${p2(u.prevPct)} last year)` : ''}, so it is left out — enter it to make the total exact.` });
  const noSales = a.salesmen.filter((x) => x.costEntered && !x.isTeam && x.cost > 0 && x.sales < x.cost);
  if (noSales.length) out.push({ tone: 'warn', text: `${noSales.map((x) => x.name).join(', ')}: salary or tour is booked against ${noSales.length === 1 ? 'this name' : 'these names'} but the sales are smaller than the cost. If ${noSales.length === 1 ? 'it is' : 'they are'} not a salesman, move the ledger on the Tally ledgers tab.` });
  const tight = a.roomPct != null && a.roomPct < 0.5;
  if (tight && a.salesmen.some((x) => x.costEntered)) out.push({ tone: 'warn', text: `The office's other costs already take ${p2(a.overheadPct)} of sales, leaving ${a.roomPct > 0 ? p2(a.roomPct) : 'nothing'} of your ${s.target}% for the sales team. No salesman can fit under ${s.target}% until those come down — compare salesmen by their own cost (Salesmen tab).` });
  const over = tight ? [] : a.salesmen.filter((x) => x.costEntered && !x.isTeam && x.sales >= x.cost && (x.band === 'over' || x.band === 'watch'));
  for (const x of over.slice(0, 4)) {
    out.push({ tone: x.band === 'over' ? 'bad' : 'warn', who: x.name, text: `${x.name} costs ${p2(x.loadedPct)} with the office's share (${rupees(x.cost)} on ${rupees(x.sales)} of sales): he needs ${rupees(x.salesGap)} more to reach ${s.target}%${x.avatarShare != null ? `. Only ${Math.round(x.avatarShare)}% of what he sells is ${own}` : ''}${x.avatarMarginPct != null ? ` — ${own} earns ${x.avatarMarginPct.toFixed(1)}% margin against ${x.otherMarginPct != null ? `${x.otherMarginPct.toFixed(1)}%` : 'less'} on other brands, so push ${own} first` : ''}.` });
  }
  const raises = tight ? [] : a.salesmen.filter((x) => x.costEntered && x.raise > 0 && !x.isTeam && x.sales >= x.cost);
  const earned = raises.filter((x) => x.earnedRaise);
  if (earned.length) out.push({ tone: 'good', text: `${earned.map((x) => x.name).join(', ')} already sell${earned.length === 1 ? 's' : ''} enough to carry a ${s.incrementPct}% raise inside ${s.target}%.` });
  for (const x of raises.filter((r) => !r.earnedRaise && r.extraForRaise > 0 && r.band !== 'over').slice(0, 3)) {
    out.push({ tone: 'info', who: x.name, text: `For ${x.name}'s ${s.incrementPct}% raise (${rupees(x.raise)}): his sales must reach ${rupees(x.salesForRaise)}, ${rupees(x.extraForRaise)} more than now${x.raiseFromAvatar != null ? `, best as ${own} — ${rupees(x.raiseFromAvatar)} of ${own} pays for the raise` : ''}${x.raiseFromOthers != null ? ` (other brands would need ${rupees(x.raiseFromOthers)})` : ''}.` });
  }
  const best = a.salesmen.filter((x) => x.costEntered && x.loadedPct != null).sort((p, q) => p.loadedPct - q.loadedPct)[0];
  if (best && best.band !== 'over') out.push({ tone: 'good', who: best.name, text: `${best.name} is the most efficient: ${p2(best.loadedPct)} with overheads on ${rupees(best.sales)}.` });
  const noCost = a.salesmen.filter((x) => !x.costEntered && x.sales > 0);
  if (a.team.notGiven > 0 && noCost.length) out.push({ tone: 'info', text: a.source === 'tally'
    ? `${rupees(a.team.notGiven)} of Tally's salesman salary, tour and travel is in ledgers not tied to a salesman (${noCost.length} salesmen have sales but no cost found). Tie them on the Tally ledgers tab to see each one's ratio.`
    : `${rupees(a.team.notGiven)} of the sheet's sales-team cost is not yet put against a salesman (${noCost.length} salesmen have sales but no salary entered). Enter them on the Salesmen tab to see each one's ratio.` });
  if (a.source !== 'tally' && c.bookDiffPct != null && Math.abs(c.bookDiffPct) >= 3) out.push({ tone: 'info', text: `The sheet's sales (${rupees(c.sales)}) differ from the Tally books for the same dates (${rupees(c.bookSales)}) by ${c.bookDiffPct}%. The ratio uses the sheet's figure.` });
  return out;
}
