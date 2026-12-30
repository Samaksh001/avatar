import { round2, isOwnGoods, isAvatarRootGroup } from './util.mjs';
import { companyOf, familyOfItem, undoNotes, UNDO_DAYS } from './productHealth.mjs';
import { ownFirmTest } from './ownParties.mjs'; 
import { companyFamily } from './companyFamily.mjs';
import { saleQty, saleValue } from './salesValue.mjs';

const per100 = (back, sold) => { const v = backPer100({ back, sold }); return v == null ? null : v < 0.1 ? Math.round(v * 1e4) / 1e4 : round2(v); };

export const isReplacementType = (t) => /replac|repalc/i.test(String(t || ''));
const coreOf = (name) => companyFamily(name) || String(name || '').trim().toLowerCase();

export const isAvatarLine = (f, book, linked = null) => isOwnGoods(f) || isAvatarRootGroup(String(f?.stockGroupPath || '').split(' / ')[0].trim()) || !!linked?.(book, f.name);

export function backPer100({ back, sold, months = 0, soldBefore = 0, monthsBefore = 0 }) {
  const b = Number(back) || 0; const s = Number(sold) || 0; const sb = Number(soldBefore) || 0;
  const m = Number(months) || 0; const mb = Number(monthsBefore) || 0;
  if (!(m > 0) || !(mb > 0)) return s > 0 ? (b / s) * 100 : null;
  const base = s + sb;
  return base > 0 ? ((b / m) / (base / (m + mb))) * 100 : null;
}

const yearBack = (d) => { const s = String(d); const y = Number(s.slice(0, 4)) - 1; const md = s.slice(4) === '0229' ? '0228' : s.slice(4); return `${y}${md}`; };
const daysBack = (d, n) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8) - n)).toISOString().slice(0, 10).replace(/-/g, '');

export function replacementRatio(books, { from = null, to = null, firm = null, minSold = 0, avatar = false, withLast = false, until = null, linked = null } = {}) {
  const want = firm && firm !== '__combined__' ? coreOf(firm) : null;
  const rows = new Map();
  const months = new Map();
  const types = new Map();
  const used = [];
  const own = { sold: 0, replaced: 0 };
  const isOwnFirm = ownFirmTest();
  const start = from ? daysBack(from, UNDO_DAYS) : null;
  const lines = []; const seen = new Map();
  const spares = new Map();
  const isSpare = (f) => { const k = `${f.stockGroupPath}\u001f${f.name}`; if (!spares.has(k)) spares.set(k, !!familyOfItem(f.stockGroupPath, f.name)?.spare); return spares.get(k); };
  for (const wh of books || []) {
    if (want !== null && coreOf(wh.name) !== want) continue;
    used.push(wh.name);
    const co = companyOf(wh.name); const last = until?.get?.(wh.name) || '99991231';
    for (const f of wh.items || []) {
      if (f.date > last || (start && f.date < start) || (to && f.date > to)) continue;
      const repl = isReplacementType(f.voucherType);
      if (repl && Number(f.signed) > 0) continue;
      if (!repl && f.cls !== 'SALES') continue;
      if (avatar && !isAvatarLine(f, wh.name, linked)) continue;
      const inDates = !from || f.date >= from;
      const qty = repl ? Math.abs(Number(f.qty) || 0) : saleQty(f);
      if (isOwnFirm(f.party)) { if (inDates) { if (repl) own.replaced += qty; else own.sold += qty; } continue; }
      const k = `${co}|${f.date}|${f.voucherNo}|${f.party}|${f.name}|${f.mag}`;
      if (seen.has(k) && seen.get(k) !== wh.name) continue; seen.set(k, wh.name);
      lines.push({ f, book: wh.name, vid: f.voucherId, kind: repl ? 'REPL' : 'SALES', party: f.party || '', d: String(f.date || ''), item: f.name, qty, amt: repl ? Math.abs(Number(f.mag) || 0) : saleValue(f), inDates });
    }
  }
  const undo = undoNotes(lines);
  const undone = { notes: new Set(), pieces: 0, value: 0 };
  for (const l of lines) {
    if (!l.inDates) continue;
    const { f, qty, amt } = l; const repl = l.kind === 'REPL';
    if (repl && undo.has(`${l.book}|${l.vid}`)) { undone.notes.add(`${l.book}|${l.vid}`); undone.pieces += qty; undone.value += amt; continue; }
    let r = rows.get(f.name);
    if (!r) {
      r = { name: f.name, group: f.rootStockGroup || f.group || '', subGroup: f.directStockGroup || '', spareSold: 0, sold: 0, soldValue: 0, replaced: 0, replacedValue: 0, replacements: new Set(), parties: new Set(), lastReplaced: '' };
      rows.set(f.name, r);
    }
    const mk = l.d.slice(0, 6);
    let m = months.get(mk);
    if (!m) { m = { month: mk, sold: 0, replaced: 0, replacedValue: 0 }; months.set(mk, m); }
    if (repl) {
      m.replaced += qty; m.replacedValue += amt;
      r.replaced += qty; r.replacedValue += amt;
      r.replacements.add(`${l.book}\u001f${l.vid}`);
      if (f.party) r.parties.add(f.party);
      if (l.d > r.lastReplaced) r.lastReplaced = l.d;
      types.set(f.voucherType, (types.get(f.voucherType) || 0) + 1);
    } else {
      if (isSpare(f)) r.spareSold += qty; else m.sold += qty;
      r.sold += qty; r.soldValue += amt;
    }
  }
  const out = [...rows.values()].filter((r) => r.replaced > 0 || r.sold >= minSold).map((r) => ({
    name: r.name, group: r.group, subGroup: r.subGroup, ...(r.spareSold > 0 ? { spareSold: r.spareSold } : {}),
    sold: round2(r.sold), replaced: round2(r.replaced),
    ratioPct: per100(r.replaced, r.sold),
    soldValue: round2(r.soldValue), replacedValue: round2(r.replacedValue),
    replacementBills: r.replacements.size, parties: r.parties.size, lastReplaced: r.lastReplaced || null,
  }));
  const soldIn = (r) => r.sold - (r.spareSold || 0);
  const byGroup = new Map();
  for (const r of out) {
    const g = byGroup.get(r.group) || { group: r.group, sold: 0, replaced: 0, replacedValue: 0, products: 0, replacedProducts: 0 };
    g.sold += soldIn(r); g.replaced += r.replaced; g.replacedValue += r.replacedValue; g.products++; if (r.replaced > 0) g.replacedProducts++;
    byGroup.set(r.group, g);
  }
  const groups = [...byGroup.values()].filter((g) => g.replaced > 0)
    .map((g) => ({ ...g, sold: round2(g.sold), replaced: round2(g.replaced), replacedValue: round2(g.replacedValue), ratioPct: per100(g.replaced, g.sold) }))
    .sort((a, b) => b.replaced - a.replaced);
  const sold = out.reduce((a, r) => a + soldIn(r), 0);
  const replaced = out.reduce((a, r) => a + r.replaced, 0);
  out.sort((a, b) => (b.ratioPct ?? 1e9) - (a.ratioPct ?? 1e9) || b.replaced - a.replaced);
  const byMonth = [...months.values()].filter((m) => m.month.length === 6).sort((a, b) => a.month.localeCompare(b.month))
    .map((m) => ({ month: m.month, sold: round2(m.sold), replaced: round2(m.replaced), replacedValue: round2(m.replacedValue), ratioPct: per100(m.replaced, m.sold) }));
  let last = null;
  if (withLast && from && to) {
    const l = replacementRatio(books, { from: yearBack(from), to: yearBack(to), firm, minSold, avatar, until, linked });
    last = { from: yearBack(from), to: yearBack(to), total: l.total, byMonth: l.byMonth };
  }
  return {
    rows: out, groups, byMonth, last, books: used, replacementTypes: [...types.keys()],
    ownCompany: { sold: round2(own.sold), replaced: round2(own.replaced) },
    undone: { notes: undone.notes.size, pieces: round2(undone.pieces), value: round2(undone.value) },
    sparesSold: round2(out.reduce((a, r) => a + (r.spareSold || 0), 0)),
    total: { sold: round2(sold), replaced: round2(replaced), ratioPct: per100(replaced, sold), replacedValue: round2(out.reduce((a, r) => a + r.replacedValue, 0)), products: out.filter((r) => r.replaced > 0).length },
  };
}
