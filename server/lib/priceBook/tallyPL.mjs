
import { firmCore, firmLabel, priceFirm, interCompanyTest } from './firms.mjs';
import { isTallyPrimary } from '../hierarchy.mjs';

const nk = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const ymd8 = (v) => String(v || '').replace(/[^0-9]/g, '').slice(0, 8);
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const TOP = ['sales accounts', 'purchase accounts', 'direct expenses', 'direct incomes', 'indirect expenses', 'indirect incomes'];

function fullPath(wh, ledger) {
  const lg = wh.ledgerGroupOf?.(ledger);
  if (!lg) return '';
  const ch = lg.direct && typeof wh.ledgerHier?.chain === 'function' ? wh.ledgerHier.chain(lg.direct) : null;
  return ch?.length ? [...ch].reverse().join(' / ') : lg.path || '';
}
export function plGroupOf(path) {
  const parts = String(path || '').split(' / ').map(nk);
  return TOP.find((t) => parts.includes(t)) || null;
}
function unplaced(wh, ledger) {
  if (typeof wh.ledgerHier?.chain !== 'function') return false; 
  const lg = wh.ledgerGroupOf?.(ledger);
  const direct = String(lg?.direct || '').trim();
  if (!direct || direct === '(Ungrouped)') return true;
  if (nk(direct) === 'primary') return false; 
  const ch = wh.ledgerHier.chain(direct);
  return !ch.length || !isTallyPrimary(ch[ch.length - 1]);
}

const cache = new WeakMap();
export function bookPL(wh, isOwn = () => false) {
  const hit = cache.get(wh);
  if (hit) return hit;
  const groupOf = new Map(); const sum = Object.fromEntries(TOP.map((t) => [t, 0]));
  const partyOf = new Map((wh.vouchers || []).map((v) => [v.id, v.party]));
  let interFirm = 0;
  const lost = new Map(); 
  for (const e of wh.ledgerEntries || []) {
    if (e.postsToLedger === false || !e.ledger) continue;
    let g = groupOf.get(e.ledger);
    if (g === undefined) { g = plGroupOf(fullPath(wh, e.ledger)) || (unplaced(wh, e.ledger) ? 'unplaced' : null); groupOf.set(e.ledger, g); }
    if (!g) continue;
    const amt = Number(e.amount) || 0;
    if (g === 'unplaced') { lost.set(e.ledger, (lost.get(e.ledger) || 0) + amt); continue; }
    sum[g] += amt;
    if (g === 'sales accounts' && isOwn(partyOf.get(e.voucherId))) interFirm += amt;
  }
  const ss = wh.stockSummary || [];
  const out = {
    sales: r2(sum['sales accounts']), directIncomes: r2(sum['direct incomes']),
    purchases: r2(-sum['purchase accounts']), directExpenses: r2(-sum['direct expenses']),
    indirectExpenses: r2(-sum['indirect expenses']), indirectIncomes: r2(sum['indirect incomes']),
    openingStock: r2(ss.reduce((a, s) => a + (Number(s.openingVal) || 0), 0)),
    closingStock: r2(ss.reduce((a, s) => a + (Number(s.closingVal) || 0), 0)),
    interFirmSales: r2(interFirm),
  };
  const lostRows = [...lost].filter(([, a]) => Math.abs(a) >= 0.5).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  if (lostRows.length) {
    out.unplaced = { ledgers: lostRows.length, amount: r2(lostRows.reduce((s, [, a]) => s + Math.abs(a), 0)), names: lostRows.slice(0, 5).map(([n]) => n) };
  }
  cache.set(wh, out);
  return out;
}

export function figures(p) {
  const costOfGoods = r2(p.openingStock + p.purchases + p.directExpenses - p.closingStock);
  const gross = r2(p.sales + p.directIncomes - costOfGoods);
  const net = r2(gross - p.indirectExpenses + p.indirectIncomes);
  const pct = (x) => (p.sales > 0 ? r2((x / p.sales) * 100) : null);
  return { ...p, costOfGoods, gross, net, grossPct: pct(gross), netPct: pct(net), expensePct: pct(p.indirectExpenses) };
}

export function tallyMargins({ used, until, firm = 'all' } = {}) {
  firm = priceFirm(firm);
  const isOwn = interCompanyTest();
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
  const firms = [];
  for (const wh of used || []) {
    if (/testing/i.test(wh.name)) continue;
    if ((until?.get?.(wh.name) || '99991231') !== '99991231') continue;
    const core = firmCore(wh.name);
    if (firm !== 'all' && core !== firm) continue;
    if (!(wh.stockSummary || []).length) continue;
    firms.push({ key: core, label: firmLabel(core), book: wh.name, from: ymd8(wh.voucherMinDate), to: [ymd8(wh.voucherMaxDate), today].sort()[0], ...figures(bookPL(wh, isOwn)) });
  }
  firms.sort((a, b) => b.sales - a.sales);
  return { ok: true, firms };
}
