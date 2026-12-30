
import { headOf } from './heads.mjs';

const nk = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const ymd8 = (v) => { const s = String(v || '').trim(); return /^\d{8}$/.test(s) ? s : s.replace(/[^0-9]/g, '').slice(0, 8); };
const r0 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n));

export function ieGroups(path) {
  const parts = String(path || '').split(' / ').map((x) => x.trim()).filter(Boolean);
  const i = parts.findIndex((p) => nk(p) === 'indirect expenses');
  return i < 0 ? null : parts.slice(i + 1);
}

function fullPath(wh, ledger) {
  const lg = wh.ledgerGroupOf?.(ledger);
  if (!lg) return '';
  const ch = lg.direct && typeof wh.ledgerHier?.chain === 'function' ? wh.ledgerHier.chain(lg.direct) : null;
  return ch?.length ? [...ch].reverse().join(' / ') : lg.path;
}

const bookCache = new WeakMap();
export function bookIndirect(wh) {
  const hit = bookCache.get(wh);
  if (hit) return hit;
  const groupsOf = new Map(); const perVoucher = new Map();
  for (const e of wh.ledgerEntries || []) {
    if (e.postsToLedger === false || !e.ledger) continue;
    let g = groupsOf.get(e.ledger);
    if (g === undefined) { g = ieGroups(fullPath(wh, e.ledger)); groupsOf.set(e.ledger, g); }
    if (!g) continue;
    const k = `${e.voucherId}\u0000${e.ledger}`;
    const o = perVoucher.get(k);
    if (o) o.amt += Number(e.amount) || 0; else perVoucher.set(k, { ledger: e.ledger, d: ymd8(e.date), amt: Number(e.amount) || 0 });
  }
  const days = new Map(); 
  for (const o of perVoucher.values()) {
    const k = `${o.ledger}\u0000${o.d}`; let x = days.get(k);
    if (!x) days.set(k, x = { ledger: o.ledger, d: o.d, dr: 0, cr: 0 });
    if (o.amt < 0) x.dr += -o.amt; else x.cr += o.amt; 
  }
  const out = { groups: new Map([...groupsOf].filter(([, g]) => g)), days: [...days.values()] };
  bookCache.set(wh, out);
  return out;
}

export function readIndirect(books, until, { from, to, companyOf }) {
  const rows = new Map();
  for (const wh of books || []) {
    if (/testing/i.test(wh.name)) continue;
    const firm = companyOf(wh.name); const last = until?.get?.(wh.name) || '99991231';
    const b = bookIndirect(wh);
    for (const x of b.days) {
      if (x.d > last || (from && x.d < from) || (to && x.d > to)) continue;
      const month = x.d.slice(0, 6); const k = `${firm}\u0000${x.ledger}\u0000${month}`;
      let r = rows.get(k);
      if (!r) rows.set(k, r = { firm, book: wh.name, ledger: x.ledger, groups: b.groups.get(x.ledger) || [], month, dr: 0, cr: 0 });
      r.dr += x.dr; r.cr += x.cr;
    }
  }
  return [...rows.values()];
}

export function groupSummary(rows, firm = null) {
  const led = new Map();
  for (const r of rows) {
    if (firm && r.firm !== firm) continue;
    const k = `${r.firm}\u0000${r.ledger}`; const o = led.get(k) || { top: r.groups[0] || r.ledger, net: 0 };
    o.net += r.dr - r.cr; led.set(k, o);
  }
  const m = new Map();
  for (const l of led.values()) {
    const o = m.get(l.top) || { group: l.top, dr: 0, cr: 0, ledgers: 0 };
    if (l.net >= 0) o.dr += l.net; else o.cr += -l.net; o.ledgers += 1; m.set(l.top, o);
  }
  return [...m.values()].map((o) => ({ group: o.group, dr: r0(o.dr), cr: r0(o.cr), net: r0(o.dr - o.cr), ledgers: o.ledgers })).sort((a, b) => b.net - a.net);
}


const has = (re, ...xs) => xs.some((x) => re.test(x));
export function defaultHead(ledger, groups) {
  const n = nk(ledger); const g = (groups || []).map(nk); const top = g[0] || ''; const all = [n, ...g];
  if (/^r\s*\/\s*off|round\s*off/.test(n)) return { head: 'round_off' };
  if (/\brent\b|godown rent/.test(n)) return { head: 'godown' }; 
  if (top === 'staff exp' || /\bsalary\b|\(staff\)|\bstaff\b/.test(n) && !/staff\s*(sale|welfare)/.test(n)) {
    const tour = has(/tour/, ...all) || /local exp/.test(n);
    if (has(/replacement|\brep\b|\brepl/, n)) return { head: 'repl_staff' };
    if (!tour && has(/dispa?tc?e?ch|dispatch|driver|guard|security|labour/, n)) return { head: 'dispatch_staff' };
    if (tour) return { head: 'sales_tour', kind: 'tour' };
    if (/travel/.test(n)) return { head: 'travelling', kind: 'travel' };
    if (top === 'staff exp' || /salary|staff/.test(n)) return { head: 'sales_staff', kind: 'salary' };
  }
  if (has(/travel/, ...g)) return { head: 'travelling', kind: 'travel' };
  if (/tour/.test(n)) return { head: 'sales_tour', kind: 'tour' };
  if (/electrician|dealer meet/.test(n) || top === 'electrician exp') return { head: 'electrician_meet' };
  if (/scheme|coupon|tod\b|incentive|support/.test(n) || top === 'scheme') return { head: 'scheme' };
  if (/advert/.test(n) || /advert/.test(top)) return { head: 'advertisement' };
  if (top === 'service center exp' || /service cent/.test(n)) return { head: 'service_centre' };
  if (top === 'bank charges' || /bank|upi|interest|intrest|term loan/.test(n)) return { head: /int[e]?rest|intrest|loan/.test(n) ? 'bank_interest' : 'bank_charges' };
  if (/insurance/.test(n) || top === 'insurance') return { head: 'insurance' };
  if (top === 'legal charges' || /legal|fees|association|associtaion|bis\b/.test(n)) return { head: 'legal' };
  if (/discount/.test(n)) return { head: 'discount' };
  if (/bad debt/.test(n)) return { head: 'bad_debts' };
  if (/home|personal|medical/.test(n) || top === 'personal exp') return { head: 'home' };
  if (/repl|freight\s*rep|\(\(replacement/.test(n)) return { head: 'repl_freight' };
  if (/tempo|tampo/.test(n)) return { head: /trans/.test(n) ? 'trans_tempo' : 'local_tempo' };
  if (/labour/.test(n)) return { head: 'labour' };
  if (/pack/.test(n)) return { head: 'packing' };
  if (/courier|cartage/.test(n)) return { head: 'courier' };
  if (/freight|petrol|fastag/.test(n)) return { head: 'sales_freight' };
  if (/electric/.test(n) || has(/electric/, ...g)) return { head: 'electricity' };
  if (/phone|recharge|internet|telephone|airtel|fiber|jio/.test(n) || has(/phone|telephone/, ...g)) return { head: 'phone' };
  if (/print|stationar|stationer|catlogue|catalogue|office exp/.test(n)) return { head: 'print' };
  if (/^tea/.test(n)) return { head: 'tea' };
  if (/repair|maint/.test(n)) return { head: 'repair' };
  if (/godown|rent/.test(n)) return { head: 'godown' };
  if (/tax|nagar nigam/.test(n)) return { head: 'taxes' };
  if (/misc/.test(n)) return { head: 'misc' };
  if (/software|loyalty/.test(n)) return { head: 'misc' };
  return { head: 'other' };
}

const FIRST_NAME_RULES = [];
const firstWord = (s) => nk(s).replace(/[^\p{L}\p{M} ]/gu, ' ').trim().split(' ')[0] || '';
export function salesmanOf(ledger, groups, firm, names) {
  const pick = (to) => names.find((x) => nk(x) === to) || (() => { const h = names.filter((x) => firstWord(x) === to); return h.length === 1 ? h[0] : null; })();
  const ownGroup = (groups || []).slice(1).reverse().find((x) => !/^(tour exp|salary emloyees|salary employees|travelling expenses)$/.test(nk(x))) || '';
  for (const text of [nk(ledger), nk(ownGroup)]) {
    if (!text) continue;
    for (const r of FIRST_NAME_RULES) if ((!r.firm || r.firm === firm) && r.re.test(text)) { const p = pick(r.to); if (p) return p; }
    const w = firstWord(text); if (w.length < 3) continue;
    const hits = names.filter((x) => firstWord(x) === w);
    if (hits.length === 1) return hits[0];
  }
  return null;
}

export function headLedgers(rows, map = {}, names = []) {
  const led = new Map();
  for (const r of rows) {
    const k = `${r.firm}|${r.ledger}`; let o = led.get(k);
    if (!o) led.set(k, o = { key: k, firm: r.firm, ledger: r.ledger, groups: r.groups, dr: 0, cr: 0, months: {} });
    o.dr += r.dr; o.cr += r.cr; o.months[r.month] = (o.months[r.month] || 0) + r.dr - r.cr;
  }
  return [...led.values()].map((o) => {
    const d = defaultHead(o.ledger, o.groups); const own = map[o.key];
    const head = own?.head || d.head; const kind = headOf(head).salesman || null;
    const autoMan = kind ? salesmanOf(o.ledger, o.groups, o.firm, names) : null;
    const salesman = own && 'salesman' in own ? (own.salesman || null) : autoMan;
    const salesGroup = (o.groups || []).some((x) => /^sales\s*staff\s*salary$/.test(nk(x)));
    const finalHead = !own?.head && kind === 'salary' && !salesman && !salesGroup ? 'other_staff' : head;
    return { ...o, amount: r0(o.dr - o.cr), dr: r0(o.dr), cr: r0(o.cr), group: o.groups.join(' > '), head: finalHead, salesman: headOf(finalHead).salesman ? salesman : null, defaultHead: d.head, edited: !!own };
  }).sort((a, b) => b.amount - a.amount);
}

export const APART = new Set(['bank_interest']);

export function tallyStatement({ ledgers, from, to, sales, firm = null, withApart = false }) {
  const lines = new Map(); const men = new Map(); const apart = new Map();
  for (const l of ledgers) {
    if (firm && l.firm !== firm) continue;
    if (APART.has(l.head) && !withApart) { const a = apart.get(l.head) || { head: l.head, label: headOf(l.head).label, amount: 0, firms: {} }; a.amount += l.amount; a.firms[l.firm] = r0((a.firms[l.firm] || 0) + l.amount); apart.set(l.head, a); continue; }
    const k = `${l.head}|${l.firm}`; const o = lines.get(k) || { head: l.head, firm: l.firm, amount: 0, ledgers: 0 };
    o.amount += l.amount; o.ledgers += 1; lines.set(k, o);
    const kind = headOf(l.head).salesman;
    if (kind && l.salesman) {
      const m = men.get(l.salesman) || { salesman: l.salesman, salary: 0, tour: 0, travel: 0, other: 0, ledgers: [] };
      m[kind] = (m[kind] || 0) + l.amount; m.ledgers.push(`${l.ledger} (${l.firm})`); men.set(l.salesman, m);
    }
  }
  return {
    source: 'tally', period_from: from, as_on: to, sales,
    lines: [...lines.values()].map((o) => ({ ...o, amount: r0(o.amount) })),
    salesmen: [...men.values()].map((m) => ({ ...m, salary: r0(m.salary), tour: r0(m.tour), travel: r0(m.travel), other: r0(m.other), note: `Tally: ${m.ledgers.join(', ')}` })),
    apart: [...apart.values()].map((a) => ({ ...a, amount: r0(a.amount), pct: sales > 0 ? Math.round((a.amount / sales) * 10000) / 100 : null })),
  };
}

export function monthly(ledgers, salesByMonth, firm = null) {
  const m = new Map();
  for (const l of ledgers) {
    if (firm && l.firm !== firm) continue;
    for (const [mo, amt] of Object.entries(l.months)) {
      const o = m.get(mo) || { month: mo, expense: 0, heads: {} };
      if (!APART.has(l.head)) { o.expense += amt; o.heads[l.head] = (o.heads[l.head] || 0) + amt; } m.set(mo, o);
    }
  }
  return [...m.values()].sort((a, b) => a.month.localeCompare(b.month)).map((o) => {
    const sales = salesByMonth?.[o.month] ?? null;
    return { month: o.month, sales: r0(sales), expense: r0(o.expense), pct: sales > 0 ? Math.round((o.expense / sales) * 10000) / 100 : null,
      heads: Object.fromEntries(Object.entries(o.heads).map(([k, v]) => [k, r0(v)])) };
  });
}

export function sheetCheck(sheet, tally) {
  if (!sheet) return null;
  const sum = (lines) => lines.reduce((mm, l) => (l.amount == null ? mm : mm.set(l.head, (mm.get(l.head) || 0) + l.amount)), new Map());
  const a = sum(sheet.lines || []); const b = sum(tally.lines || []);
  const names = new Map((sheet.lines || []).map((l) => [l.head, l.label]));
  const keys = [...new Set([...a.keys(), ...b.keys()])];
  const rows = keys.map((k) => ({ head: k, label: headOf(k, names.get(k)).label, sheet: a.has(k) ? r0(a.get(k)) : null, tally: b.has(k) ? r0(b.get(k)) : null }))
    .map((r) => ({ ...r, diff: r.sheet != null && r.tally != null ? r.tally - r.sheet : null })).sort((x, y) => Math.abs(y.diff ?? y.tally ?? 0) - Math.abs(x.diff ?? x.tally ?? 0));
  const tot = (k) => rows.reduce((s, r) => s + (r[k] || 0), 0);
  return { asOn: sheet.as_on, from: sheet.period_from, rows, sheetTotal: tot('sheet'), tallyTotal: tot('tally') };
}
