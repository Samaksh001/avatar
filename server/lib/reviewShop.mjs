import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import * as RateLimit from './rateLimit.mjs';
import * as Growth from './retailerGrowth.mjs';
import * as Extras from './retailerShopExtras.mjs';
import { photoFor } from './retailerPhotos.mjs';

export const REVIEW_FILE = path.join(DATA_ROOT, 'review-shop.json');
export const DEMO_NO = 'This is a demo account, so nothing is sent or saved. A real shop can do this.';
const DAYS = 60;
const PRE = 'demo.';

const hashOf = (password, salt) => crypto.scryptSync(String(password), salt, 32).toString('hex');
const same = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
export function makeReviewShop(login, password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return { login: String(login).trim().toLowerCase(), salt, hash: hashOf(password, salt), key: crypto.randomBytes(32).toString('hex') };
}
function config() {
  try { const c = JSON.parse(fs.readFileSync(REVIEW_FILE, 'utf8')); return c?.login && c.salt && c.hash && String(c.key || '').length >= 32 ? c : null; } catch { return null; }
}
const sign = (c, exp) => crypto.createHmac('sha256', c.key).update(`${c.login}|${c.hash}|${exp}`).digest('base64url');
const tokenOk = (c, token) => { const [, exp, sig] = String(token).split('.'); return !!c && Number(exp) > Date.now() && same(sig || '', sign(c, exp)); };

const ymd = (daysAgo) => new Date(Date.now() + 330 * 60_000 - daysAgo * 86400_000).toISOString().slice(0, 10).replace(/-/g, '');
const iso = (daysAgo) => ymd(daysAgo).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
const SHOP = 'Demo Electricals';
const COMPANY = 'Avatar';

const PLAIN = [['Avatar LED Bulb 9W', 'Lighting'], ['Avatar LED Panel 15W Round', 'Lighting'], ['Avatar 6A Switch', 'Switches'], ['Avatar 16A Socket', 'Switches'], ['Avatar Ceiling Fan 1200mm', 'Fans'], ['Avatar House Wire 1.5 sq mm', 'Wires']];
const madeUpRate = (n) => 45 + (crypto.createHash('sha256').update(n).digest()[0] % 40) * 10;
let kept = { at: 0, items: null };
function items() {
  if (kept.items && Date.now() - kept.at < 10 * 60_000) return kept.items;
  const out = [];
  let pack = null; try { pack = Growth.learnPack(); } catch { pack = null; }
  const nameOf = new Map((pack?.families || []).map((f) => [f.slug, f.name]));
  const per = new Map(); const seen = new Set();
  for (const [code, fam] of Object.entries(pack?.codeFamily || {})) {
    const series = pack.codeSeries?.[code];
    if (!series || !nameOf.has(fam) || (per.get(fam) || 0) >= 3 || seen.has(`${fam}|${series}`)) continue;
    const n = `${code} ${series} Avatar`;
    const p = Extras.livePhoto(photoFor(n, nameOf.get(fam)));
    if (!p) continue;
    seen.add(`${fam}|${series}`); per.set(fam, (per.get(fam) || 0) + 1);
    out.push({ n, b: 'Avatar', c: nameOf.get(fam), u: 'PCS', s: 1, a: 1, p, f: fam, g: series });
  }
  if (out.length < 6) for (const [n, c] of PLAIN) out.push({ n, b: 'Avatar', c, u: 'PCS', s: 1, a: 1 });
  kept = { at: Date.now(), items: out };
  return out;
}

function demo() {
  const list = items();
  const line = (i, qty) => { const it = list[i % list.length]; const rate = madeUpRate(it.n); return { name: it.n, qty, unit: it.u, rate, amount: qty * rate }; };
  const mkBill = (id, no, ago, lines, extra = {}) => ({ id, no, type: 'Sales', date: ymd(ago), amount: lines.reduce((s, l) => s + l.amount, 0), lines, ...extra });
  const sent = { dispatch: 'sent', transporter: 'Demo Transport', lr: 'LR-10452' };
  const bills = [
    mkBill(1003, 'DEMO/103', 3, [line(0, 40), line(3, 25)], sent),
    mkBill(1002, 'DEMO/102', 16, [line(6, 30), line(9, 20)], sent),
    mkBill(1001, 'DEMO/101', 41, [line(12, 50), line(1, 60)], sent),
  ];
  const paid = [{ id: 2001, no: 'DEMO/R1', ago: 20, amount: bills[2].amount }];
  const balance = bills[0].amount + bills[1].amount;
  bills[0].due = bills[0].amount; bills[1].due = bills[1].amount; bills[2].due = 0;
  const entries = [...bills.map((b) => ({ voucherId: b.id, voucherNo: b.no, voucherType: 'Sales', cls: 'SALES', date: b.date, debit: b.amount, credit: 0 })),
    ...paid.map((r) => ({ voucherId: r.id, voucherNo: r.no, voucherType: 'Receipt', cls: 'RECEIPT', date: ymd(r.ago), debit: 0, credit: r.amount }))].sort((a, b) => a.date.localeCompare(b.date));
  const order = (id, ago, status, stage, lines) => ({ id, number: `DEMO-${id}`, date: ymd(ago), status, stage, total: lines.reduce((s, l) => s + l.amount, 0), qty: lines.reduce((s, l) => s + l.qty, 0), items: lines.map((l) => ({ name: l.name, ordered: l.qty, approved: stage === 'Placed' ? 0 : l.qty, unit: l.unit, rate: l.rate, amount: l.amount, status })), placedBy: '' });
  const orders = [order(503, 0, 'Submitted', 'Placed', [line(2, 100), line(4, 24)]), order(502, 4, 'Dispatched', 'Dispatched', [line(0, 40), line(3, 25)]), order(501, 18, 'Delivered', 'Delivered', [line(6, 30), line(9, 20)])];
  const account = {
    shop: SHOP, company: COMPANY, firm: COMPANY, address: 'Main Market, Lakeview', gstin: '', mobile: '',
    balance, creditLimit: balance + 50000, availableCredit: 50000, paymentHold: null, lastBillDate: bills[0].date,
    billedThisYear: bills.reduce((s, b) => s + b.amount, 0), avatarThisYear: bills.reduce((s, b) => s + b.amount, 0),
    categoriesBought: 3, avatarCategoriesBought: 3, orderWhatsApp: '', asOf: new Date().toISOString(),
  };
  return { list, bills, paid, entries, orders, account };
}
const pub = ({ lines, ...b }) => b;
const schemes = () => [{ id: 1, name: 'Demo scheme', on: 'Avatar lighting', onType: 'family', target: 50000, gift: 'Demo gift', from: ymd(10), to: ymd(-50) }];
const range = (q) => (/^\d{8}$/.test(q?.from || '') && /^\d{8}$/.test(q?.to || '') ? { from: q.from, to: q.to } : { from: ymd(365), to: ymd(0) });

function statement(d, r) {
  let bal = 0; for (const e of d.entries) if (e.date < r.from) bal += e.credit - e.debit;
  const opening = bal;
  const lines = d.entries.filter((e) => e.date >= r.from && e.date <= r.to).map((e) => { bal += e.credit - e.debit; return { ...e, balance: bal }; });
  return { opening, closing: bal, lines };
}
function billOf(d, id) {
  const b = d.bills.find((x) => x.id === id);
  if (b) return { bill: { voucher: { no: b.no, type: 'Sales', cls: 'SALES', date: b.date, amount: b.amount, mag: b.amount }, items: b.lines }, invoice: { lines: b.lines.map((l) => ({ ...l, disc: 0 })), itemsTotal: b.amount, charges: [], total: b.amount }, paper: null };
  const r = d.paid.find((x) => x.id === id);
  return r ? { bill: { voucher: { no: r.no, type: 'Receipt', cls: 'RECEIPT', date: ymd(r.ago), amount: r.amount, mag: r.amount }, items: [], rows: [] }, invoice: null, paper: null } : null;
}

export function demoAnswer(method, p, query = {}, body = {}) {
  if (method === 'POST') {
    if (p === '/logout' || p === '/search-log') return { ok: true };
    if (p === '/prices') { const have = new Set(items().map((i) => i.n)); return { ok: true, prices: Object.fromEntries((Array.isArray(body?.names) ? body.names : []).slice(0, 500).map(String).filter((n) => have.has(n)).map((n) => [n, madeUpRate(n)])) }; }
    if (p === '/assistant') return { ok: true, reply: 'This is a demo account, so the assistant is switched off here. In a real shop it answers questions about products, bills and orders.' };
    return null;
  }
  if (method !== 'GET') return null;
  const d = demo();
  const one = /^\/bills\/(\d+)$/.exec(p);
  if (one) { const b = billOf(d, Number(one[1])); return b ? { ok: true, ...b } : null; }
  switch (p) {
    case '/me': return { ok: true, login: 'demo', account: d.account, language: '' };
    case '/home': return { ok: true, account: d.account, openOrders: d.orders.filter((o) => o.stage !== 'Delivered'), shortages: { count: 0, value: 0 }, recentBills: d.bills.map(pub), schemes: schemes() };
    case '/catalogue': return { ok: true, shop: SHOP, company: COMPANY, items: d.list, usual: d.list.slice(0, 4).map((i) => ({ n: i.n, q: 10, p: madeUpRate(i.n) })), brands: ['Avatar'], avatarOnly: true, otherBrandWords: [], asOf: d.account.asOf };
    case '/avatar': {
      const by = new Map(); for (const i of d.list) by.set(i.c, (by.get(i.c) || 0) + 1);
      const categories = [...by].map(([category, n], k) => ({ category, items: n, buys: k < 3, value: k < 3 ? 20000 - k * 5000 : 0 }));
      return { ok: true, range: { categories, buying: Math.min(3, categories.length), total: categories.length }, schemes: schemes(), items: d.list };
    }
    case '/orders': return { ok: true, rows: d.orders };
    case '/bills': { const r = range(query); return { ok: true, range: r, rows: d.bills.filter((b) => b.date >= r.from && b.date <= r.to).map(pub) }; }
    case '/statement': { const r = range(query); return { ok: true, range: r, shop: SHOP, company: COMPANY, statement: statement(d, r) }; }
    case '/pay': return { ok: true, amount: d.account.balance, balance: d.account.balance, company: COMPANY, asOf: d.account.asOf, upi: null, bank: null, contact: { phone: '', mobile: '', email: '', whatsapp: '' } };
    case '/balance-confirm': return { ok: true, balance: d.account.balance, today: ymd(0), last: null, rows: [], done: false, capacities: ['Owner'], terms: null };
    case '/pay-online': return { ok: true, on: false, rows: [] };
    case '/schemes': return { ok: true, rows: schemes() };
    case '/support': return { ok: true, rows: [{ reference: 'DEMO-C1', kind: 'warranty', product: d.list[0].n, problem: 'Stopped working', billNo: 'DEMO/102', stage: 'Visit planned', date: iso(2), updated: iso(1), centre: 'Demo service centre', visitOn: iso(-1), steps: [{ on: iso(2), text: 'Received' }, { on: iso(1), text: 'Visit planned' }] }] };
    case '/updates': return { ok: true, rows: [{ kind: 'dispatched', date: ymd(3), title: 'Bill DEMO/103 is on the way', body: 'Demo Transport, LR-10452', ref: 'DEMO/103' }, { kind: 'payment', date: ymd(20), title: 'Payment received', body: null, ref: 'DEMO/R1' }] };
    case '/learn': { let l = null; try { l = Extras.learnForShop(Growth.learnPack()); } catch { l = null; } return l ? { ok: true, ...l, codeFamily: undefined, codeSeries: undefined } : { ok: true, topics: [], answers: [], families: [], divisions: [] }; }
    case '/profile': return { ok: true, profile: {}, consentAt: null, complete: 0 };
    case '/ad-requests': return { ok: true, rows: [], types: [] };
    case '/item-history': return { ok: true, found: 0, lines: [], since: '' };
    case '/orders/progress': case '/shortages': case '/promises': case '/promos': case '/notifications': case '/messages': case '/better': return { ok: true, rows: [] };
    default: return null; 
  }
}

function readJson(req, max = 65536) {
  if (req._body) return Promise.resolve(req.body && typeof req.body === 'object' ? req.body : {});
  return new Promise((resolve) => {
    let raw = ''; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > max) { req.destroy(); resolve({}); return; } raw += c; });
    req.on('end', () => { let b; try { b = JSON.parse(raw || '{}'); } catch { b = {}; } req.body = b && typeof b === 'object' ? b : {}; req._body = true; resolve(req.body); });
    req.on('error', () => resolve({}));
  });
}

export function reviewShop({ store }) {
  const send = (res, status, body) => { res.setHeader('Cache-Control', 'no-store'); return res.status(status).json(body); };
  return async (req, res, next) => {
    try {
      const auth = String(req.headers.authorization || '');
      const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
      const p = req.path.replace(/\/+$/, '') || '/';
      if (req.method === 'POST' && p.toLowerCase() === '/login') {
        const c = config(); if (!c) return next();
        const body = await readJson(req, 8192);
        if (String(body.login || '').trim().toLowerCase() !== c.login) return next();
        for (const [k, limit] of [[`rlogin:ip:${RateLimit.clientIp(req)}`, { max: 20, windowMs: 15 * 60_000 }], [`rlogin:id:${c.login}`, { max: 10, windowMs: 15 * 60_000 }]]) {
          if (!RateLimit.consume(store, k, limit, Date.now()).allowed) return send(res, 429, { ok: false, error: 'Too many tries. Wait a few minutes and try again.' });
        }
        if (!same(hashOf(body.password || '', c.salt), c.hash)) return send(res, 401, { ok: false, error: 'Login id or password is wrong.' });
        const exp = Date.now() + DAYS * 86400_000;
        return send(res, 200, { ok: true, token: `${PRE}${exp}.${sign(c, exp)}`, expiresAt: new Date(exp).toISOString() });
      }
      if (!token.startsWith(PRE)) return next();
      if (!tokenOk(config(), token)) return send(res, 401, { ok: false, error: 'Please sign in again.' });
      const body = req.method === 'POST' && p === '/prices' ? await readJson(req) : {};
      const out = demoAnswer(req.method, p, req.query || {}, body);
      return out ? send(res, 200, out) : send(res, 403, { ok: false, error: DEMO_NO });
    } catch (e) {
      console.error(`  Demo shop ${req.method} ${req.path} failed: ${e?.message || e}`);
      return send(res, 500, { ok: false, error: 'Something went wrong. Please try again.' });
    }
  };
}
