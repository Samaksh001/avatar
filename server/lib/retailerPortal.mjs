import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';
import { letterheadFor } from './invoiceLetterhead.mjs';
import * as Iam from './iamDirectory.mjs';
import { weakPasswordError } from './passwordRules.mjs';
import { salesmanUserIdsFor } from './partyNotify.mjs';
import { ringBell, seniorsOf } from './orderBells.mjs';
import { photoFor } from './retailerPhotos.mjs';
import { productMedia } from './productMedia.mjs';
import { pickMedia } from './itemPicture.mjs';
import { keptMetaDb } from './metaDbRuntime.mjs';
import { resolveWarehouses, getWarehouse, isShop, listCompanies, nameShared, todayShop } from './warehouseRuntime.mjs';
import { encodeRetailerId } from './retailer360FactsCore.mjs';
import * as Retailer from './retailer360.mjs';
import { getGeoResolvedRetailers } from './geoMarket/engine.mjs';
import { catalogueFor, placeOrder, retailerRate, sentOrder, wholeOnly } from './orderLink.mjs';
import { catalogRows } from './orderCatalog.mjs';
import * as OrderStore from './orderManagementStore.mjs';
import * as Shortage from './shortageEngine.mjs';
import * as CreditStore from './creditControlStore.mjs';
import * as OrderHolds from './orderHolds.mjs';
import * as SchemeStore from './schemeStore.mjs';
import * as R from './reports.mjs';
import * as RateLimit from './rateLimit.mjs';
import { reviewShop } from './reviewShop.mjs';
import { normName, round2 } from './util.mjs';
import { PORT, loadSettings } from '../config.mjs';
import * as Agent from './aiAgent.mjs';
import * as Growth from './retailerGrowth.mjs';
import * as Ads from './advertisement.mjs';
import * as Competitor from './competitorReports.mjs';
import * as Updates from './retailerUpdates.mjs';
import { isApproved, openOrdersOf } from './orderPromised.mjs';
import * as DispatchEngine from './dispatchEngine.mjs';
import { shopStatusLine } from './dispatchProgress.mjs';
import { dispatchStateFor } from './billFlow.mjs';
import * as Succession from './companySuccession.mjs';
import * as TaxInvoice from './taxInvoicePdf.mjs';
import { shopReceipts, shopVoucher } from './shopVoucher.mjs';
import { paidLines } from './shopAsk.mjs';
import { allBooks } from './serviceAccess.mjs';
import * as OnlinePay from './onlinePay/razorpay.mjs';
import { keepCompany } from './replacementCompany.mjs';
import { shopHoldReason, shopBoardNote, shopBoardAnswer } from './shopReads.mjs';
import { otherBrandWords } from './avatarOnly.mjs';
import { hasOwnBrand, mentionsOwnBrand, ownBrandName, profile, profileVersion } from './companyProfile.mjs';
import { sniffType } from './imageCheck.mjs';
import { itemGstRate } from './itemGst.mjs';
import { shopIndex, shopSearch } from './shopSearch.mjs';
import { retailerSsoUrl } from './scanBridge.mjs';
import { placeOf } from './serviceRouting.mjs';
import { rememberShopCode, shopCodes } from './shopHappyCode.mjs';
import { tellSalesmanOfComplaint } from './shopComplaints.mjs';
import * as Extras from './retailerShopExtras.mjs';
import { confirmState, answerBalance } from './shopBalanceConfirm.mjs';
import { inTurns } from './slices.mjs';
import { booksAsOn } from './booksAsOn.mjs';
import { progressForOrders, progressRows, idsFrom } from './orderBillLink.mjs';

export const RETAILER_API_PREFIX = '/api/retailer';
const SESSION_DAYS = 30;

let schemaReady = false;
function db() {
  const d = keptMetaDb();
  if (!schemaReady) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS retailer_accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        login TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        firm TEXT NOT NULL,
        ledger_name TEXT NOT NULL,
        display_name TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        created_by TEXT,
        created_at TEXT NOT NULL,
        last_login_at TEXT
      );
      CREATE TABLE IF NOT EXISTS retailer_sessions (
        token_hash TEXT PRIMARY KEY,
        account_id INTEGER NOT NULL REFERENCES retailer_accounts(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        user_agent TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_retailer_sessions_account ON retailer_sessions(account_id);
    `);
    schemaReady = true;
  }
  return d;
}
const nowIso = () => new Date().toISOString();
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(password), salt, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
function verifyPassword(password, stored) {
  const [algo, saltHex, keyHex] = String(stored || '').split('$');
  if (algo !== 'scrypt' || !saltHex || !keyHex) return false;
  const key = crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), 32, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(keyHex, 'hex');
  return want.length === key.length && crypto.timingSafeEqual(want, key);
}

let oldCopiesGone = false;
/** Only the one-way hash is kept. Older versions also kept a copy that could be unlocked: it is wiped the first time. */
function accountsDb() {
  const d = db();
  if (!oldCopiesGone) {
    if (d.prepare('PRAGMA table_info(retailer_accounts)').all().some((c) => c.name === 'password_sealed')) d.exec('UPDATE retailer_accounts SET password_sealed = NULL WHERE password_sealed IS NOT NULL');
    try { fs.rmSync(path.join(DATA_ROOT, 'secrets', 'retailer-logins.key'), { force: true }); } catch {  }
    oldCopiesGone = true;
  }
  return d;
}
/** The asked login id if nobody has it, else the first free one like it: city.tonk2, city.tonk3. */
export function freeLogin(wanted) {
  const base = String(wanted || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 36);
  if (base.length < 4) return '';
  const used = accountsDb().prepare('SELECT 1 FROM retailer_accounts WHERE login = ?');
  for (let n = 1; n < 1000; n += 1) { const id = n === 1 ? base : `${base}${n}`; if (!used.get(id)) return id; }
  return '';
}
/** Shop logins follow the same password rule as office logins. */
const weakShopPassword = (password, login) => weakPasswordError(password, { username: login, min: Iam.getSecuritySettings()?.min_password_length });
export function updateAccount(id, { login: newLogin, password } = {}) {
  const d = accountsDb();
  const acc = d.prepare('SELECT * FROM retailer_accounts WHERE id=?').get(Number(id));
  if (!acc) return { ok: false, error: 'No such login.' };
  const weak = password != null && String(password) !== '' && weakShopPassword(password, String(newLogin ?? '').trim() || acc.login);
  if (weak) return { ok: false, error: weak };
  if (newLogin != null && String(newLogin).trim().toLowerCase() !== acc.login) {
    const next = String(newLogin).trim().toLowerCase();
    if (!/^[a-z0-9._-]{4,40}$/.test(next)) return { ok: false, error: 'Login id: 4-40 letters, digits, dot, dash or underscore.' };
    if (d.prepare('SELECT id FROM retailer_accounts WHERE login=? AND id<>?').get(next, acc.id)) return { ok: false, status: 409, error: `"${next}" is already used by another shop. "${freeLogin(next)}" is free.` };
    d.prepare('UPDATE retailer_accounts SET login=? WHERE id=?').run(next, acc.id);
  }
  if (password != null && String(password) !== '') {
    d.prepare('UPDATE retailer_accounts SET password_hash=? WHERE id=?').run(hashPassword(password), acc.id);
    d.prepare('DELETE FROM retailer_sessions WHERE account_id=?').run(acc.id);
  }
  return { ok: true };
}

const dropCode = (s) => normName(s).replace(/^\d+\s+/, '');
const warehouseLedger = (firm, name) => {
  let wh = null;
  try { wh = getWarehouse(firm); } catch (e) { if (e?.code === 'BOOKS_LOADING') throw e; return null; }
  const exact = wh?.ledgerByName?.get(normName(name))?.name;
  if (exact || !wh?.ledgerByName) return exact || null;
  const want = dropCode(name);
  if (!want) return null;
  const fits = [];
  for (const [key, l] of wh.ledgerByName) if (dropCode(key) === want) fits.push(l.name);
  return fits.length === 1 ? fits[0] : null;
};
export function createAccount({ login, password, firm, ledgerName, createdBy, findLedger = warehouseLedger }) {
  const id = String(login || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{4,40}$/.test(id)) return { ok: false, error: 'Login id: 4-40 letters, digits, dot, dash or underscore.' };
  const weak = weakShopPassword(password, id);
  if (weak) return { ok: false, error: weak };
  if (typeof firm !== 'string' || !firm.trim() || typeof ledgerName !== 'string' || !ledgerName.trim()) return { ok: false, error: 'Pick the shop first.' };
  const exact = findLedger(firm, ledgerName);
  if (!exact) return { ok: false, error: `No shop "${ledgerName}" in ${firm}. Pick the shop from the list as you type.` };
  const ledger = { name: exact };
  const d = accountsDb();
  const existing = d.prepare('SELECT id, firm, ledger_name FROM retailer_accounts WHERE login = ?').get(id);
  if (existing) {
    const free = freeLogin(id);
    const same = existing.firm === firm && normName(existing.ledger_name) === normName(ledger.name);
    return { ok: false, status: 409, suggestion: free, error: same
      ? `This shop already has the login "${id}". To give it a new password, open the shop in the list and press Change login or password.`
      : `"${id}" is already used by ${existing.ledger_name}. "${free}" is free.` };
  }
  const r = d.prepare('INSERT INTO retailer_accounts (login, password_hash, firm, ledger_name, display_name, created_by, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, hashPassword(password), firm, ledger.name, ledger.name, createdBy || 'admin', nowIso());
  return { ok: true, id: r.lastInsertRowid, login: id };
}
export function listAccounts() {
  return db().prepare('SELECT id, login, firm, ledger_name, active, created_by, created_at, last_login_at FROM retailer_accounts ORDER BY created_at DESC').all();
}
export function setActive(id, active) {
  const d = db();
  d.prepare('UPDATE retailer_accounts SET active=? WHERE id=?').run(active ? 1 : 0, Number(id));
  if (!active) d.prepare('DELETE FROM retailer_sessions WHERE account_id = ?').run(Number(id));
  return { ok: true };
}

function login({ loginId, password, userAgent }) {
  const d = db();
  const acc = d.prepare('SELECT * FROM retailer_accounts WHERE login = ?').get(String(loginId || '').trim().toLowerCase());
  if (!acc || !acc.active || !verifyPassword(password, acc.password_hash)) return { ok: false, status: 401, error: 'Login id or password is wrong.' };
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  d.prepare('INSERT INTO retailer_sessions (token_hash, account_id, created_at, expires_at, user_agent) VALUES (?,?,?,?,?)')
    .run(sha256(token), acc.id, nowIso(), expires, String(userAgent || '').slice(0, 200));
  d.prepare('UPDATE retailer_accounts SET last_login_at=? WHERE id=?').run(nowIso(), acc.id);
  return { ok: true, token, expiresAt: expires };
}
function accountFor(req) {
  const h = String(req.headers.authorization || '');
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) return null;
  const d = db();
  const row = d.prepare(`SELECT s.token_hash, s.expires_at, a.* FROM retailer_sessions s JOIN retailer_accounts a ON a.id = s.account_id WHERE s.token_hash = ?`).get(sha256(token));
  if (!row || !row.active || row.expires_at < nowIso()) return null;
  const fresh = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
  if (fresh.slice(0, 10) > row.expires_at.slice(0, 10)) d.prepare('UPDATE retailer_sessions SET expires_at=? WHERE token_hash=?').run(fresh, row.token_hash);
  return { ...shopOf(row), tokenHash: row.token_hash };
}
const followCache = new Map();
function currentFirmFor(firm, ledger) {
  const key = `${firm}\u0000${ledger}`;
  const hit = followCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.firm;
  let to = firm;
  let next = null;
  try {
    next = Succession.successorOf(firm);
    if (next) { const wh = getWarehouse(next); if (wh?.ledgers?.get(normName(ledger))) to = next; }
  } catch (e) {
    if (e?.code === 'BOOKS_LOADING' && next) return next;
    to = firm;
  }
  followCache.set(key, { at: Date.now(), firm: to });
  return to;
}
const sharedLogged = new Set();
function shopOf(row) {
  const firm = currentFirmFor(row.firm, row.ledger_name);
  let ledger = row.ledger_name;
  if (!nameShared(firm, ledger)) ledger = todayShop(firm, ledger);
  else if (!sharedLogged.has(row.id)) { sharedLogged.add(row.id); console.warn(`[retailer] login ${row.id}: two Tally IDs have had its shop name; it opens that name as saved`); }
  return { id: row.id, login: row.login, firm, ledger };
}
export function accountsOf(firm, ledger) {
  let names; try { names = new Map([...Succession.succession().values()].map((c) => [c.key, c.name])); } catch { names = new Map(); }
  const name = (f) => names.get(f) || f;
  const now = (f) => { try { return Succession.successorOf(name(f)) || name(f); } catch { return name(f); } };
  const same = new Map(); const sameIn = (f) => same.get(f) || same.set(f, isShop(f, ledger)).get(f);
  const out = [];
  for (const a of listAccounts()) {
    if (!a.active || (firm && normName(name(a.firm)) !== normName(name(firm)) && normName(now(a.firm)) !== normName(now(firm)))) continue;
    const at = [now(a.firm), a.firm, firm].find((f) => f && sameIn(f)(a.ledger_name));
    if (at) { const s = shopOf(a); out.push({ ...a, opens: s.firm, ledger: s.ledger }); }
  }
  return out;
}

const istYmd = (d = new Date()) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 10).replace(/-/g, '');
function fyRange() {
  const t = istYmd(); const y = Number(t.slice(0, 4)); const m = Number(t.slice(4, 6));
  const start = m >= 4 ? y : y - 1;
  return { from: `${start}0401`, to: t };
}
const rangeFrom = (q) => (/^\d{8}$/.test(q?.from || '') && /^\d{8}$/.test(q?.to || '') ? { from: q.from, to: q.to } : fyRange());
const companyName = (firm) => { try { return (listCompanies().companies || []).find((c) => c.key === firm)?.name || firm; } catch { return firm; } };

function detail(acc, range = fyRange()) {
  const d = Retailer.getRetailerLight({ id: encodeRetailerId(acc.firm, acc.ledger), range });
  return d?.ok ? d : null;
}

const taxShare = (firm, name) => (Number(itemGstRate(name, { firm })?.rate) || 0) / 100;
/** Orders the shop sent that are not on a bill yet, with GST. They use up its credit too. */
function notBilledYet(acc) {
  try { return openOrdersOf(acc.firm, acc.ledger, { taxOf: (it) => taxShare(acc.firm, it.stock_item_name) }); } catch { return { count: 0, value: 0 }; }
}
function account(acc) {
  const d = detail(acc);
  const r = d?.retailer || {};
  const owes = owedPerStatement(acc) ?? round2(Number(r.outstanding) || 0);
  const limit = r.creditLimit != null ? round2(Number(r.creditLimit) || 0) : null;
  const waiting = limit != null ? notBilledYet(acc) : { count: 0, value: 0 };
  return {
    shop: acc.ledger, company: companyName(acc.firm), firm: acc.firm,
    address: r.address || '', gstin: r.gstin || '', mobile: r.mobile || '',
    balance: owes, creditLimit: limit, availableCredit: limit != null ? round2(Math.max(0, limit - Math.max(0, owes) - waiting.value)) : null, notBilled: waiting,
    paymentHold: (() => { try { return shopHoldView(OrderHolds.holdForParty(acc.firm, acc.ledger, null)); } catch { return null; } })(),
    lastBillDate: r.lastSaleDate || '', billedThisYear: round2(Number(r.totalSales) || 0), avatarThisYear: round2(Number(r.avatarSales) || 0),
    categoriesBought: Number(r.activeCategories) || 0, avatarCategoriesBought: Number(r.avatarCategories) || 0,
    orderWhatsApp: (() => { try { return Extras.officeWhatsApp(acc, loadSettings().retailerOrderWhatsApp); } catch { return ''; } })(),
    asOf: (() => { try { return booksAsOn(resolveWarehouses(acc.firm)).syncedAt || nowIso(); } catch { return nowIso(); } })(),
  };
}

const ORDER_STAGE = (status) => {
  const s = String(status || '');
  if (/draft/i.test(s)) return 'Draft';
  if (/reject|cancel/i.test(s)) return 'Cancelled';
  if (/deliver/i.test(s)) return 'Delivered';
  if (/approved|sent to dispatch|tally|packed|packing/i.test(s)) return 'Confirmed';
  if (/dispatch|transport/i.test(s)) return 'Dispatched';
  return 'Under review';
};
function shopHoldView(h) {
  return h ? { reason: shopHoldReason({ told: CreditStore.holdShopReason(h.holdId), reason: h.reason }), amount: h.amount, since: h.since, kind: h.kind } : null;
}

export const orderStageOf = ORDER_STAGE; 
export function stageWithBill(status, progress) {
  const base = ORDER_STAGE(status);
  if (!progress || base === 'Cancelled' || base === 'Draft') return base;
  if (progress.key === 'delivered') return 'Delivered';
  if (progress.key === 'sent') return 'Dispatched';
  return base;
}
function shopProgress(p) {
  if (!p) return null;
  const probably = p.sure === 'likely' ? 'probably ' : '';
  const bill = p.bill ? `${probably}bill ${p.bill.no}` : '';
  const words = {
    approved: 'Confirmed', sending: 'Confirmed', in_tally: 'Confirmed, entered in our books',
    billed: `Bill made (${bill})`, packed: `Packed (${bill})`, not_sent: `Bill made (${bill}), not sent yet`,
    sent: `Sent (${bill})${p.transporter ? ` by ${p.transporter}` : ''}${p.lr ? `, LR ${p.lr}` : ''}`,
    delivered: `Delivered (${bill})`,
  };
  return { key: p.key, text: words[p.key] || p.label, billNo: p.bill?.no || '', billDate: p.bill?.date || '', sure: p.sure || '', transporter: p.transporter || '', lr: p.lr || '' };
}
// An order the staff saved but did not send yet is not the shop's order, nor is one cancelled before it was sent.
const officeDraft = (o) => o.status === 'Draft' || (o.status === 'Cancelled' && OrderStore.listStatusHistory(o.id).some((h) => h.from_status === 'Draft' && h.to_status === 'Cancelled'));
function orders(acc) {
  const rows = OrderStore.listOrders({ firm: acc.firm, retailerLedgerName: acc.ledger }) || [];
  let sent = new Map();
  try { sent = DispatchEngine.appDispatchIndex(acc.firm); } catch { sent = new Map(); }
  let idx = null;
  try { idx = OrderHolds.holdIndex(acc.firm); } catch { idx = null; }
  const own = isShop(acc.firm, acc.ledger);
  const mine = rows.filter((o) => own(o.retailer_ledger_name) && !officeDraft(o)).slice(0, 100);
  let prog = new Map();
  try { prog = progressForOrders(mine); } catch {  }
  return mine.map((o) => {
    const d = shopDispatchOf(o, sent.get(`${o.firm}::${o.order_number}`));
    const stage0 = ORDER_STAGE(o.status);
    let hold = null;
    if (idx && (stage0 === 'Under review' || stage0 === 'Confirmed' || o.status === 'Payment Hold')) { try { hold = shopHoldView(OrderHolds.holdForOrder(o, idx)); } catch { hold = null; } }
    const p = prog.get(o.id);
    const lineOf = (name) => (d?.items || []).find((x) => x.name === name);
    const lines = OrderStore.getOrderItems(o.id) || [];
    // Once the office has confirmed it, the order is worth what was confirmed, not what was asked.
    const confirmed = isApproved(o) || !['Under review', 'Cancelled', 'Draft'].includes(stage0);
    const got = (i) => (confirmed && i.approved_qty != null ? Number(i.approved_qty) || 0 : Number(i.ordered_qty) || 0);
    const partly = confirmed && lines.some((i) => got(i) < (Number(i.ordered_qty) || 0));
    const worth = (i) => (partly ? round2(got(i) * (Number(i.rate) || 0)) : round2(Number(i.amount) || 0));
    return {
      id: o.id, number: o.order_number, date: o.order_date, status: o.status, stage: hold ? 'On payment hold' : d ? d.stage : stageWithBill(o.status, p), orderStage: stage0, ...(hold ? { hold } : {}),
      total: partly ? round2(lines.reduce((a, i) => a + worth(i), 0)) : round2(Number(o.total_amount) || 0), qty: round2(partly ? lines.reduce((a, i) => a + got(i), 0) : Number(o.total_qty) || 0),
      ...(partly ? { partConfirmed: { got: round2(lines.reduce((a, i) => a + got(i), 0)), asked: round2(lines.reduce((a, i) => a + (Number(i.ordered_qty) || 0), 0)) } } : {}),
      plusGst: lines.some((i) => taxShare(o.firm, i.stock_item_name) > 0),
      dispatch: d,
      progress: hold ? null : shopProgress(p),
      items: lines.map((i) => {
        const line = lineOf(i.stock_item_name || i.display_product_name || '(unnamed item)');
        return {
          name: i.display_product_name || i.stock_item_name, ordered: Number(i.ordered_qty) || 0, approved: Number(i.approved_qty) || 0,
          unit: i.unit || '', rate: round2(Number(i.rate) || 0), amount: worth(i), status: i.item_status, ...(partly ? { confirmed: got(i) } : {}),
          ...(line ? { sent: line.sentQty, short: line.leftQty } : {}),
        };
      }),
    };
  });
}
function shopDispatchOf(o, d) {
  if (!d || /draft|reject|cancel/i.test(String(o.status || ''))) return null;
  const owed = (d.items || []).filter((x) => x.leftQty > 0);
  const toCome = d.sentQty > 0 && d.leftQty > 0 ? owed.map((x) => `${x.leftQty}${x.unit ? ` ${x.unit}` : ''} ${x.name}`).join(', ') : '';
  const leftOn = String(d.dispatchedAt || '').slice(0, 10).replace(/-/g, '') ? istYmd(new Date(d.dispatchedAt)) : '';
  const expected = String(d.expectedDeliveryDate || '').replace(/-/g, '');
  return {
    status: d.status, stage: d.stage, statusLine: shopStatusLine(d.status, d.statusLine), toCome,
    orderedQty: d.orderedQty, sentQty: d.sentQty, leftQty: d.leftQty,
    transporterName: d.transporterName || '', lrNumber: d.lrNumber || '', vehicleNumber: d.vehicleNumber || '',
    expectedDeliveryDate: expected && (!leftOn || expected >= leftOn) ? d.expectedDeliveryDate : '',
    dispatchedAt: d.dispatchedAt || '', deliveredAt: d.deliveredAt || '',
    items: d.items || [],
  };
}

function shortages(acc) {
  const mine = isShop(acc.firm, acc.ledger);
  const rows = (Shortage.listShortages({ firm: acc.firm }).rows || []).filter((r) => r.firm === acc.firm && mine(r.retailer));
  return rows.map((r) => ({
    bill: r.orderVoucherNo || r.orderNumber, billKey: r.orderNumber, date: r.orderDate, item: r.itemName,
    ordered: r.orderedQty, sent: r.billedQty, short: r.shortageQty, value: round2(r.shortageValue), status: r.recoveryStatus,
  }));
}

function schemes(acc) {
  const today = istYmd();
  const ymd = (s) => String(s || '').replace(/-/g, '');
  return (SchemeStore.listSchemes({ firm: acc.firm, status: 'Active' }) || [])
    .filter((s) => ymd(s.end_date) >= today && !s.applicable_retailer_group)
    .map((s) => ({ id: s.id, name: s.name, on: s.product_filter_value, onType: s.product_filter_type, target: s.quantity_target || 0, gift: s.retailer_gift_condition || '', from: s.start_date, to: s.end_date }));
}

const SHOPS_KEPT = 500; 
const priceCache = new Map(); 
function priceFor(acc, name, matches = Competitor.activeMatches(acc.id)) {
  const matched = matches.get(name);
  if (matched) return matched.rate;
  const key = `${acc.firm}\u0000${acc.ledger}`;
  let m = priceCache.get(key);
  if (!m) { m = new Map(); priceCache.set(key, m); while (priceCache.size > SHOPS_KEPT) priceCache.delete(priceCache.keys().next().value); }
  const hit = m.get(name);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.rate;
  const rate = round2(retailerRate(acc.firm, acc.ledger, name) || 0);
  m.set(name, { rate, at: Date.now() });
  return rate;
}
function prices(acc, names) {
  const known = new Set((catalogue(acc).items || []).map((i) => i.n));
  const out = {}; const gst = {};
  const matches = Competitor.activeMatches(acc.id);
  const matched = {};
  for (const n of (Array.isArray(names) ? names : []).slice(0, 200)) {
    if (!known.has(n)) continue;
    out[n] = priceFor(acc, n, matches);
    const g = itemGstRate(n, { firm: acc.firm });
    if (g && !g.assumed && Number(g.rate) > 0) gst[n] = Number(g.rate);
    if (matches.has(n)) matched[n] = { until: matches.get(n).until, reference: matches.get(n).reference };
  }
  return { ok: true, prices: out, gst, matched };
}

/** What an order costs with GST, and whether that is more than the credit the shop has left. */
function overCredit(acc, items) {
  const left = account(acc).availableCredit;
  if (left == null) return null;
  let total = 0;
  for (const i of items) total += (Number(i.qty) || 0) * priceFor(acc, i.name) * (1 + taxShare(acc.firm, i.name));
  return total > left ? { total: round2(total), left, by: round2(total - left) } : null;
}
const MANY = 1000;
/** Things to ask "Are you sure?" about before an order is saved. */
function orderDoubt(acc, items) {
  const rs = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;
  const usual = new Map((catalogue(acc).usual || []).map((u) => [u.n, Number(u.q) || 0]));
  const many = items.find((i) => Number(i.qty) > Math.max(MANY, 5 * (usual.get(i.name) || 0)));
  if (many) return { needConfirm: 'quantity', error: `${Number(many.qty).toLocaleString('en-IN')} of ${many.name} is a very large quantity. Please check it before sending.` };
  const over = overCredit(acc, items);
  return over ? { needConfirm: 'credit', error: `This order is about ${rs(over.total)} with GST and your credit left is ${rs(over.left)}. You can still send it; the office may ask for a payment first.` } : null;
}

const catalogueCache = new Map();
const listCache = new Map(); 
let listsFor = -1;
function catalogue(acc) {
  if (listsFor !== profileVersion()) { catalogueCache.clear(); listCache.clear(); listsFor = profileVersion(); }
  const onlyOwn = profile().brand.shopsSeeOnlyOwn && hasOwnBrand();
  const key = `${acc.firm}\u0000${acc.ledger}`;
  const hit = catalogueCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.body;
  const base = catalogueFor({ firm: acc.firm, ledger: acc.ledger });
  if (!base?.ok) return { ok: false, error: base?.error || 'Catalogue unavailable.' };
  const kept = listCache.get(acc.firm);
  const shared = kept && kept.size === base.items.length && Date.now() - kept.at < 10 * 60_000 ? kept.items : null;
  const stock = shared ? null : new Map(catalogRows(acc.firm).map((r) => [normName(r.name), r.closingQty]));
  const media = shared ? null : productMedia();
  const items = shared || base.items.map((i) => {
    const qty = stock.get(normName(i.n));
    const avatar = !!i.o;
    const photo = avatar ? Extras.livePhoto(photoFor(i.n, i.c)) : null;
    const fam = avatar ? Growth.familyOfItem(i.n) : null;
    const line = fam ? Growth.seriesOfItem(i.n) : null;
    const page = avatar ? pickMedia(media, (/^\s*0*(\d{5})\b/.exec(i.n) || [])[1] || '', i.n) : null;
    const look = page?.web && !page.size ? (/look\/(\w+)/.exec(page.web) || [])[1] : null;
    return { n: i.n, b: i.b, c: i.c, ...(avatar && i.k ? { k: i.k } : {}), u: i.u, s: avatar || !onlyOwn ? 1 : 0, o: avatar ? 1 : 0, a: qty == null || Number(qty) > 0 ? 1 : 0, ...(photo ? { p: photo } : {}), ...(fam ? { f: fam } : {}), ...(line ? { g: line } : {}), ...(look ? { w: look } : {}) };
  });
  if (!shared) listCache.set(acc.firm, { at: Date.now(), size: base.items.length, items });
  const avatarOnly = onlyOwn;
  const shown = avatarOnly ? items.filter((i) => i.s) : items;
  const keep = new Set(shown.map((i) => i.n));
  const matches = Competitor.activeMatches(acc.id);
  const usual = (base.usual || []).filter((u) => !avatarOnly || keep.has(u.n)).map((u) => ({ ...u, p: priceFor(acc, u.n, matches) }));
  const body = {
    ok: true, shop: base.shop, company: base.company, items: shown, usual,
    brands: avatarOnly ? [...new Set(shown.map((i) => i.b))] : base.brands,
    ...(avatarOnly ? { avatarOnly: true, otherBrandWords: otherBrandWords([...new Set(base.items.filter((i) => !i.o).map((i) => i.b))], shown) } : {}),
    asOf: nowIso(),
  };
  catalogueCache.set(key, { at: Date.now(), body });
  while (catalogueCache.size > SHOPS_KEPT) catalogueCache.delete(catalogueCache.keys().next().value);
  return body;
}

function avatarRange(acc, cat) {
  const d = detail(acc);
  const catOf = new Map((cat.items || []).filter((i) => i.s).map((i) => [normName(i.n), i.c]));
  const bought = new Map();
  for (const p of d?.products || []) {
    const c = catOf.get(normName(p.name));
    if (c) bought.set(c, (bought.get(c) || 0) + (Number(p.value) || 0));
  }
  const all = new Map();
  for (const i of cat.items || []) if (i.s) all.set(i.c, (all.get(i.c) || 0) + 1);
  const categories = [...all.entries()].map(([c, n]) => ({ category: c, items: n, buys: bought.has(c), value: round2(bought.get(c) || 0) }))
    .sort((a, b) => Number(b.buys) - Number(a.buys) || b.value - a.value || b.items - a.items);
  return { categories, buying: categories.filter((c) => c.buys).length, total: categories.length };
}

function statement(acc, range) {
  const whs = resolveWarehouses(acc.firm);
  return Extras.markStatement(R.ledgerStatement(whs, { ledger: acc.ledger, range }), whs);
}
const owedCache = new Map();
function owedPerStatement(acc) {
  const key = `${acc.firm}\u0000${acc.ledger}`;
  const hit = owedCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.owed;
  let owed = null;
  try { const st = R.ledgerStatement(resolveWarehouses(acc.firm), { ledger: acc.ledger, range: fyRange() }); if (Number.isFinite(st?.closing)) owed = round2(-st.closing); } catch { owed = null; }
  owedCache.set(key, { at: Date.now(), owed });
  while (owedCache.size > 200) owedCache.delete(owedCache.keys().next().value);
  return owed;
}
function bills(acc, range) {
  const d = detail(acc, range);
  let stateOf = null, byId = new Map();
  try { const wh = getWarehouse(acc.firm); stateOf = dispatchStateFor(wh); byId = new Map((wh.vouchers || []).map((v) => [v.id, v])); } catch { stateOf = null; }
  return (d?.salesHistory || []).map((b) => {
    const v = byId.get(b.voucherId);
    const st = v && stateOf ? stateOf(v) : null;
    return {
      id: b.voucherId, no: b.no, type: b.type, date: b.date, amount: b.amount,
      ...(st ? { dispatch: st.status, transporter: st.transporterName || '', lr: st.lrNumber || '', vehicle: st.vehicleNumber || '', heldFor: st.heldFor } : {}),
    };
  });
}
function updates(acc) {
  const since = istYmd(new Date(Date.now() - 120 * 864e5));
  const range = { from: since, to: istYmd() };
  const mine = isShop(acc.firm, acc.ledger);
  let dispatch = [];
  try { dispatch = (DispatchEngine.listOrders({ firm: acc.firm, withItems: true }).rows || []).filter((r) => mine(r.retailer)); } catch { dispatch = []; }
  let receipts = [];
  try { receipts = shopReceipts(getWarehouse(acc.firm), acc.ledger, since); } catch { receipts = []; }
  let replacements = [];
  try { replacements = keepCompany((CustomerOps.listReplacementCases(SERVICE_COMMON_FIRM).rows || []).filter((c) => mine(c.retailer_ledger_name || '')), acc.firm, 'case'); } catch { replacements = []; }
  const firms = new Set([acc.firm, companyName(acc.firm)]);
  let complaints = [];
  try { complaints = supportList(acc); } catch { complaints = []; }
  const feed = Updates.buildFeed({ orders: shopOrders(acc), bills: bills(acc, range), dispatch, receipts, replacements, complaints, posted: Updates.postedFor(firms, acc.ledger) }, { sinceYmd: since });
  return { ok: true, rows: feed };
}

function bill(acc, voucherId) {
  let wh = null;
  try { wh = getWarehouse(acc.firm); } catch { return null; }
  return shopVoucher(wh, acc.ledger, voucherId);
}

const salesByShop = new WeakMap();
function salesOf(wh, ledger) {
  let by = salesByShop.get(wh);
  if (!by) {
    by = new Map();
    for (const i of wh.items || []) if (i.cls === 'SALES') { const k = normName(i.party || ''); const l = by.get(k); if (l) l.push(i); else by.set(k, [i]); }
    salesByShop.set(wh, by);
  }
  return by.get(normName(ledger)) || [];
}
function itemHistory(acc, text) {
  let wh = null;
  try { wh = getWarehouse(acc.firm); } catch { return { ok: false, error: 'Bills unavailable.' }; }
  const sales = salesOf(wh, acc.ledger);
  let lines = paidLines(sales, text); 
  if (!lines) return { ok: false, error: 'Which item?' };
  if (!lines.length) {
    const bought = [...new Map(sales.map((i) => [i.name, { n: i.name, k: i.group || '' }])).values()];
    const hit = shopSearch(shopIndex(bought), text);
    const names = new Set(hit.kind === 'all' ? hit.hits.map((i) => i.n) : []);
    if (names.size) lines = [...names].flatMap((n) => paidLines(sales.filter((i) => i.name === n), n) || []).sort((x, y) => String(y.date).localeCompare(String(x.date))).slice(0, 25);
  }
  return { ok: true, found: lines.length, lines, since: sales.reduce((m, i) => (!m || String(i.date) < m ? String(i.date) : m), '') };
}

function promise(acc, body) {
  const amount = Number(body?.amount);
  const date = String(body?.date || '');
  if (!(amount > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: 'Amount and date are needed.' };
  const mine = isShop(acc.firm, acc.ledger);
  const same = CreditStore.listPromises(acc.firm, 'Open').find((p) => p.approval_status !== 'Rejected' && mine(p.retailer_ledger_name) && String(p.promise_date).slice(0, 10) === date && Math.abs(Number(p.promise_amount) - amount) < 0.01);
  if (same) return { ok: true, id: same.id, alreadySaved: true };
  const a = account(acc);
  const bal = Number(a.balance);
  return CreditStore.createPromise({ firm: acc.firm, retailerLedgerName: acc.ledger, salesman: shopSalesman(acc) || null, promiseAmount: amount, promiseDate: date, promiseNote: `From the retailer app${body?.note ? `: ${String(body.note).slice(0, 300)}` : ''}`, outstandingAmount: a.balance, balance: Number.isFinite(bal) && bal > 0 ? bal : null, confirmOver: body?.confirmOver === true, overReason: body?.overReason ? String(body.overReason).slice(0, 300) : '', requestedBy: `retailer:${acc.login}` });
}

const SUPPORT_PHOTO_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const SUPPORT_STAGE = {
  New: 'Received', 'Verification Pending': 'Received',
  Assigned: 'Being worked on', 'Technician Assigned': 'Being worked on', 'Visit scheduled': 'Visit planned', 'In progress': 'Being worked on', Escalated: 'Being worked on',
  'Spare Required': 'Waiting for a part', 'Awaiting spare': 'Waiting for a part',
  'Replacement recommended': 'Replacement being arranged',
  Resolved: 'Resolved', 'Customer Confirmation Pending': 'Resolved', Closed: 'Resolved',
  Rejected: 'Not accepted', Cancelled: 'Cancelled',
};
function supportRequest(acc, body) {
  const warranty = body?.kind === 'warranty';
  const product = String(body?.product || '').trim().slice(0, 200);
  const problem = String(body?.problem || '').trim().slice(0, 2000);
  const billNo = String(body?.billNo || '').trim().slice(0, 60);
  if (!product || !problem) return { ok: false, error: 'Write the product and what is wrong with it.' };
  const photos = Array.isArray(body?.photos) ? body.photos.slice(0, 3) : [];
  const decoded = [];
  for (const p of photos) {
    const ext = SUPPORT_PHOTO_TYPES[String(p?.mime || '').toLowerCase()];
    const bytes = ext ? Buffer.from(String(p?.base64 || ''), 'base64') : null;
    if (!ext || !bytes?.length) return { ok: false, error: 'Photos must be JPEG, PNG or WebP.' };
    if (bytes.length > 6 * 1024 * 1024) return { ok: false, error: 'Each photo must be under 6 MB.' };
    if (sniffType(bytes) !== String(p.mime).toLowerCase()) return { ok: false, error: `Photo ${decoded.length + 1} is not a real picture. Take it again, or send without it.` };
    decoded.push({ ext, bytes, mime: String(p.mime).toLowerCase() });
  }
  const a = account(acc);
  const place = (() => { try { return placeOf({ address: a.address, name: acc.ledger }); } catch { return {}; } })();
  const created = CustomerOps.createComplaint({
    firm: SERVICE_COMMON_FIRM, company: acc.firm, retailerLedgerName: acc.ledger, customerName: acc.ledger, phone: a.mobile || null,
    address: a.address || null, city: place.city || place.district || null,
    productName: product, invoiceNumber: billNo || null,
    issueText: warranty ? `Warranty claim: ${problem}` : problem,
    warrantyStatus: warranty ? 'Claimed by retailer' : undefined,
    priority: warranty ? 'High' : undefined,
    sourceChannel: 'retailer_app', author: `Retailer app: ${acc.login}`,
  });
  if (!created?.ok) return { ok: false, error: created?.error || 'Could not send it. Try again.' };
  try { rememberShopCode(created.id, created.happyCode); } catch (e) { console.error(`  Retailer app: Happy Code for ${created.reference} not kept: ${e?.message || e}`); }
  try { tellSalesmanOfComplaint({ firm: acc.firm, salesman: shopSalesman(acc), ledger: acc.ledger, reference: created.reference, product, problem, warranty, complaintId: created.id }); } catch {  }
  const dir = path.join(DATA_ROOT, 'uploads', 'service-complaints');
  let saved = 0;
  for (const [i, p] of decoded.entries()) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const stored = `${crypto.randomUUID()}${p.ext}`;
      fs.writeFileSync(path.join(dir, stored), p.bytes, { flag: 'wx' });
      const linked = CustomerOps.addComplaintAttachment({ firm: SERVICE_COMMON_FIRM, complaintId: created.id, filename: `retailer-photo-${i + 1}${p.ext}`, mimeType: p.mime, storagePath: stored, sourceChannel: 'retailer_app', author: `Retailer app: ${acc.login}` });
      if (linked?.ok) saved++; else fs.rmSync(path.join(dir, stored), { force: true });
    } catch (e) { console.error(`  Retailer app: photo for ${created.reference} not saved: ${e?.message || e}`); }
  }
  console.log(`  Retailer app: ${warranty ? 'warranty claim' : 'complaint'} ${created.reference} from ${acc.login} (${acc.ledger})`);
  try {
    Iam.notify({ roleTarget: 'Admin', firm: acc.firm, module: 'Complaints', title: `${warranty ? 'Warranty claim' : 'Complaint'} from ${acc.ledger}`, message: `${created.reference}: ${product}: ${problem.slice(0, 160)}`, entityType: 'complaint', entityId: created.id, priority: warranty ? 'High' : 'Normal' });
  } catch {  }
  return { ok: true, reference: created.reference, photos: saved };
}
const supportStage = (status) => SUPPORT_STAGE[status] || 'Being worked on';
function supportList(acc) {
  const OPEN_FOR_CODE = new Set(['New', 'Verification Pending', 'Assigned', 'Technician Assigned', 'Visit scheduled', 'In progress', 'Spare Required', 'Awaiting spare', 'Replacement recommended', 'Escalated']);
  return Extras.shopComplaints(acc, supportStage, (rows) => {
    let codes = new Map(); try { codes = shopCodes(rows.filter((c) => OPEN_FOR_CODE.has(c.status) && !c.happy_code_verified_at).map((c) => c.id)); } catch {  }
    return (c) => (codes.get(Number(c.id)) ? { happyCode: codes.get(Number(c.id)) } : {});
  }, allBooks(acc.firm));
}
const shopOrders = (acc) => orders(acc).map((o) => ({ ...o, ...Extras.orderExtras(o.id) }));
export function shopProgressRows(acc, ids) {
  const want = new Set(ids);
  if (!want.size) return [];
  const own = isShop(acc.firm, acc.ledger);
  const mine = (OrderStore.listOrders({ firm: acc.firm, retailerLedgerName: acc.ledger }) || []).filter((o) => want.has(Number(o.id)) && own(o.retailer_ledger_name) && !officeDraft(o));
  return progressRows(mine).map((r) => ({ id: r.id, status: r.status, stage: stageWithBill(r.status, r.progress), progress: shopProgress(r.progress) }));
}

let usageReady = false;
function usageDb() {
  const d = db();
  if (!usageReady) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS retailer_activity (
        account_id INTEGER NOT NULL,
        day TEXT NOT NULL,
        area TEXT NOT NULL,
        hits INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (account_id, day, area)
      );
      CREATE TABLE IF NOT EXISTS retailer_notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm TEXT,
        account_id INTEGER,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        link TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_retailer_notifications_target ON retailer_notifications(account_id, firm);
    `);
    const cols = d.prepare('PRAGMA table_info(retailer_accounts)').all().map((c) => c.name);
    if (!cols.includes('last_seen_at')) d.exec('ALTER TABLE retailer_accounts ADD COLUMN last_seen_at TEXT');
    if (!cols.includes('last_client')) d.exec('ALTER TABLE retailer_accounts ADD COLUMN last_client TEXT');
    if (!cols.includes('first_app_at')) d.exec('ALTER TABLE retailer_accounts ADD COLUMN first_app_at TEXT');
    usageReady = true;
  }
  return d;
}
const AREA = { better: 'better elsewhere', me: 'home', home: 'home', catalogue: 'products', prices: 'products', orders: 'orders', shortages: 'orders', bills: 'account', statement: 'account', promise: 'account', promises: 'account', pay: 'account', avatar: 'products', schemes: 'products', support: 'help', notifications: 'notifications', learn: 'learn', promos: 'home', profile: 'profile', 'search-log': 'products', assistant: 'assistant' };
function clientOf(ua) {
  const app = String(ua || '').match(/AvatarRetailerApp\/([\w.-]+)/);
  if (app) return `Avatar Retailer app ${app[1]}`;
  return /Android|iPhone|iPad/i.test(String(ua || '')) ? 'Phone browser' : 'Computer browser';
}
function recordUse(acc, req, out) {
  try {
    const seg = String(req.path || '').replace(RETAILER_API_PREFIX, '').split('/').filter(Boolean)[0] || 'home';
    const saved = req.method === 'POST' && out && out.ok !== false && !out.repeated; // refused and repeated tries are not orders
    const area = saved && seg === 'orders' ? 'order placed' : saved && seg === 'support' ? 'complaint sent' : (AREA[seg] || seg);
    const d = usageDb();
    const t = nowIso();
    d.prepare('INSERT INTO retailer_activity (account_id, day, area, hits) VALUES (?,?,?,1) ON CONFLICT(account_id, day, area) DO UPDATE SET hits = hits + 1').run(acc.id, istYmd(), area);
    if (req.headers['x-avatar-agent']) return; 
    const client = clientOf(req.headers['user-agent']);
    d.prepare("UPDATE retailer_accounts SET last_seen_at = ?, last_client = ?, first_app_at = CASE WHEN first_app_at IS NULL AND ? LIKE 'Avatar Retailer app%' THEN ? ELSE first_app_at END WHERE id = ?").run(t, client, client, t, acc.id);
  } catch (e) { console.error(`  Retailer app: usage not recorded: ${e?.message || e}`); }
}

function notificationsFor(acc, after) {
  try { Extras.refreshShopNews(acc, { orders: () => shopOrders(acc), complaints: () => supportList(acc), notify: (title, body, link) => notifyShop(acc.id, title, body, link) }); }
  catch (e) { console.warn(`  Retailer app: news not refreshed: ${e?.message || e}`); }
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  return usageDb().prepare(`SELECT id, title, body, link, created_at FROM retailer_notifications
    WHERE id > ? AND created_at >= ? AND (account_id = ? OR (account_id IS NULL AND (firm IS NULL OR firm = ?)))
    ORDER BY id DESC LIMIT 30`).all(Number(after) || 0, since, acc.id, acc.firm);
}

export function notesSentSince({ accountId, createdBy, sinceIso }) {
  return usageDb().prepare('SELECT count(*) n FROM retailer_notifications WHERE account_id = ? AND created_by = ? AND created_at >= ?')
    .get(Number(accountId), String(createdBy), String(sinceIso)).n;
}
export function notesSentToday(createdBy) {
  const since = new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) + 'T00:00:00+05:30').toISOString();
  return usageDb().prepare('SELECT count(*) n FROM retailer_notifications WHERE created_by = ? AND created_at >= ?').get(String(createdBy), since).n;
}

export function notifyShop(accountId, title, body, link) {
  usageDb().prepare('INSERT INTO retailer_notifications (firm, account_id, title, body, link, created_by, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(null, Number(accountId), String(title).slice(0, 80), String(body || title).slice(0, 500), link || null, ownBrandName(), nowIso());
}
export function notifyShopByLedger(firm, ledger, title, body, link) {
  if (!firm || !ledger) return 0;
  const want = normName(ledger);
  let n = 0;
  for (const a of accountsDb().prepare('SELECT id, ledger_name FROM retailer_accounts WHERE firm = ? AND active = 1').all(firm)) {
    if (normName(a.ledger_name) !== want) continue;
    try { notifyShop(a.id, title, body, link); n++; } catch {  }
  }
  return n;
}
export function knownItem(firm, name) {
  const want = normName(name);
  return !!want && catalogRows(firm).some((r) => normName(r.name) === want);
}

export function sendNotification({ title, body, link, accountIds, firm, createdBy, audienceLabel }) {
  const t = String(title || '').trim().slice(0, 80);
  const b = String(body || '').trim().slice(0, 500);
  if (!t || !b) return { ok: false, error: 'Write a title and a message.' };
  const l = String(link || '').trim();
  if (l && !/^\/r(\/|$)/.test(l)) return { ok: false, error: 'A link must be a page of the retailer app (/r/...).' };
  const d = usageDb();
  const at = nowIso();
  const ins = d.prepare('INSERT INTO retailer_notifications (firm, account_id, title, body, link, created_by, created_at) VALUES (?,?,?,?,?,?,?)');
  const ids = Array.isArray(accountIds) ? [...new Set(accountIds.map(Number).filter((n) => n > 0))] : [];
  if (ids.length) {
    const known = new Set(d.prepare(`SELECT id FROM retailer_accounts WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids).map((r) => r.id));
    d.transaction(() => { for (const id of ids) if (known.has(id)) ins.run(null, id, t, b, l || null, createdBy || null, at); })();
    logBroadcast({ title: t, body: b, link: l, audience: audienceLabel || `${known.size} chosen shop${known.size === 1 ? '' : 's'}`, reach: known.size, by: createdBy, at });
    return { ok: true, sent: known.size };
  }
  ins.run(firm ? String(firm) : null, null, t, b, l || null, createdBy || null, at);
  const reach = d.prepare(`SELECT count(*) n FROM retailer_accounts WHERE active = 1 ${firm ? 'AND firm = ?' : ''}`).get(...(firm ? [String(firm)] : [])).n;
  logBroadcast({ title: t, body: b, link: l, audience: audienceLabel || (firm ? `Every shop in ${companyName(firm)}` : 'Every shop'), reach, by: createdBy, at });
  return { ok: true, sent: reach };
}
function logBroadcast({ title, body, link, audience, reach, by, at }) {
  const d = usageDb();
  d.exec('CREATE TABLE IF NOT EXISTS retailer_broadcasts (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, body TEXT, link TEXT, audience TEXT, reach INTEGER, created_by TEXT, created_at TEXT)');
  d.prepare('INSERT INTO retailer_broadcasts (title, body, link, audience, reach, created_by, created_at) VALUES (?,?,?,?,?,?,?)').run(title, body, link || null, String(audience).slice(0, 200), reach, by || null, at);
}
export function listBroadcasts() {
  const d = usageDb();
  d.exec('CREATE TABLE IF NOT EXISTS retailer_broadcasts (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, body TEXT, link TEXT, audience TEXT, reach INTEGER, created_by TEXT, created_at TEXT)');
  return d.prepare('SELECT * FROM retailer_broadcasts ORDER BY id DESC LIMIT 100').all();
}
export function listSentNotifications() {
  return usageDb().prepare(`SELECT n.id, COALESCE(n.firm, a.firm) AS firm, n.account_id, a.ledger_name, n.title, n.body, n.link, n.created_by, n.created_at
    FROM retailer_notifications n LEFT JOIN retailer_accounts a ON a.id = n.account_id ORDER BY n.id DESC LIMIT 200`).all();
}

let audienceCache = { at: 0, body: null };
let audienceBuilding = false;
export function audience({ fresh = false } = {}) {
  const age = Date.now() - audienceCache.at;
  if (!fresh && audienceCache.body && age < 180_000) return audienceCache.body;
  if (!fresh && audienceCache.body && age < 6 * 3600_000) {
    if (!audienceBuilding) {
      audienceBuilding = true;
      setTimeout(() => { try { buildAudience(); } catch {  } finally { audienceBuilding = false; } }, 50);
    }
    return { ...audienceCache.body, stale: true, builtAt: new Date(audienceCache.at).toISOString() };
  }
  return buildAudience();
}

const NO_LOGIN_DAYS = 90;
function buildAudience() {
  const usage = usageStats();
  const byFirm = new Map();
  let companies = [];
  try { companies = (listCompanies().companies || []).map((c) => ({ key: c.key, name: c.name || c.key })); } catch {  }
  const real = companies.filter((c) => !/testing/i.test(c.name));
  const firms = new Set([...usage.rows.map((r) => r.firm), ...(real.length ? real : companies).map((c) => c.key)].filter(Boolean));
  let incomplete = false; 
  for (const firm of firms) {
    const geo = new Map(); const ret = new Map();
    try { for (const g of getGeoResolvedRetailers(resolveWarehouses(firm)).rows) geo.set(normName(g.retailer), { town: g.overrideCity || g.city || '', district: g.overrideDistrict || g.district || '' }); } catch {  }
    try { for (const r of Retailer.listRetailers({ firm, shopsOnly: true, limit: 100000 }).rows) ret.set(normName(r.ledgerName), r); } catch { incomplete = true;  }
    byFirm.set(firm, { geo, ret });
  }
  const opens = new Map(db().prepare('SELECT * FROM retailer_accounts').all().map((r) => [r.id, shopOf(r)]));
  const keyOf = (u) => normName(opens.get(u.id)?.ledger);
  const byCompany = new Map([...byFirm].map(([k, f]) => [companyName(k), f]));
  const withLogin = new Set(usage.rows.map(keyOf));
  let newest = '';
  for (const f of byFirm.values()) for (const r of f.ret.values()) { const d = String(r.lastSaleDate || '').replace(/-/g, ''); if (d > newest) newest = d; }
  const refMs = newest ? Date.UTC(+newest.slice(0, 4), +newest.slice(4, 6) - 1, +newest.slice(6, 8)) : Date.now();
  const cutoff = new Date(refMs - NO_LOGIN_DAYS * 86400_000).toISOString().slice(0, 10).replace(/-/g, '');
  const noLoginAll = [];
  const seenNoLogin = new Set();
  for (const [firm, f] of byFirm) {
    const cname = companyName(firm);
    for (const [key, r] of f.ret) {
      if (withLogin.has(key) || seenNoLogin.has(key)) continue;
      const last = String(r.lastSaleDate || '').replace(/-/g, '');
      if (!last || last < cutoff) continue;
      seenNoLogin.add(key);
      const g = f.geo.get(key) || {};
      noLoginAll.push({
        firm, company: cname, shop: r.ledgerName, town: g.town || '', district: g.district || '',
        salesman: r.salesman || '', lastBill: last, yearSales: round2(Number(r.totalSales) || 0),
        outstanding: round2(Number(r.outstanding) || 0), mobile: r.mobile || '',
      });
    }
  }
  noLoginAll.sort((a, b) => b.yearSales - a.yearSales);
  const notRead = new Set([...byFirm].filter(([, f]) => incomplete && !f.ret.size).map(([firm]) => firm));
  const profiles = new Map(Growth.allProfiles().map((p) => [p.accountId, p]));
  const rows = usage.rows.map((u) => {
    const f = byCompany.get(companyName(opens.get(u.id)?.firm)) || { geo: new Map(), ret: new Map() };
    const g = f.geo.get(keyOf(u)) || {}; const r = f.ret.get(keyOf(u)) || {};
    const p = profiles.get(u.id);
    return {
      ...u, town: g.town || '', district: g.district || '', salesman: r.salesman || '', outstanding: notRead.has(u.firm) ? null : round2(Number(r.outstanding) || 0),
      lastBill: r.lastSaleDate || '', yearSales: round2(Number(r.totalSales) || 0), mobile: r.mobile || '',
      profileAt: p?.updatedAt || null, ownerName: p?.profile?.ownerName || '',
    };
  });
  const totals = { ...usage.totals, noLogin: noLoginAll.length, noLoginDays: NO_LOGIN_DAYS };
  audienceCache = { at: incomplete ? Date.now() - 170_000 : Date.now(), body: { ok: true, totals, rows, noLogin: noLoginAll.slice(0, 500), booksLoading: [...notRead].map(companyName).filter((name) => !Succession.isRetired(name)), builtAt: new Date().toISOString() } };
  return audienceCache.body;
}

export function usageStats() {
  const d = usageDb();
  const since = istYmd(new Date(Date.now() - 29 * 86400_000));
  const accounts = d.prepare('SELECT id, login, firm, ledger_name, active, created_at, last_login_at, last_seen_at, last_client, first_app_at FROM retailer_accounts ORDER BY coalesce(last_seen_at, created_at) DESC').all();
  const acts = d.prepare('SELECT account_id, day, area, hits FROM retailer_activity WHERE day >= ?').all(since);
  const byAcc = new Map();
  for (const a of acts) {
    const s = byAcc.get(a.account_id) || { days: new Set(), areas: {}, hits: 0 };
    s.days.add(a.day); s.areas[a.area] = (s.areas[a.area] || 0) + a.hits; s.hits += a.hits;
    byAcc.set(a.account_id, s);
  }
  const today = istYmd();
  const rows = accounts.map((a) => {
    const s = byAcc.get(a.id) || { days: new Set(), areas: {}, hits: 0 };
    return {
      id: a.id, login: a.login, firm: a.firm, company: companyName(a.firm), shop: a.ledger_name, active: !!a.active,
      createdAt: a.created_at, lastLoginAt: a.last_login_at, lastSeenAt: a.last_seen_at, client: a.last_client || null,
      hasApp: !!a.first_app_at, appSince: a.first_app_at, daysActive30: s.days.size, hits30: s.hits, areas30: s.areas,
      ordersPlaced30: s.areas['order placed'] || 0, complaints30: s.areas['complaint sent'] || 0, activeToday: s.days.has(today),
    };
  });
  return {
    ok: true,
    totals: {
      logins: rows.length, active: rows.filter((r) => r.active).length, withApp: rows.filter((r) => r.hasApp).length,
      usedToday: rows.filter((r) => r.activeToday).length, used7: rows.filter((r) => r.lastSeenAt && Date.now() - Date.parse(r.lastSeenAt) < 7 * 86400_000).length,
      ordersPlaced30: rows.reduce((n, r) => n + r.ordersPlaced30, 0),
    },
    rows,
  };
}

let chatReady = false;
function chatDb() {
  const d = db();
  if (!chatReady) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS retailer_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        firm TEXT NOT NULL,
        ledger TEXT NOT NULL,
        salesman TEXT,
        side TEXT NOT NULL,
        author TEXT,
        author_user_id INTEGER,
        body TEXT NOT NULL,
        ad_request_id INTEGER,
        created_at TEXT NOT NULL,
        seen_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_retailer_messages_account ON retailer_messages(account_id, id);
    `);
    chatReady = true;
  }
  return d;
}
function shopSalesman(acc) {
  try { return String(detail(acc)?.retailer?.salesman || '').trim(); } catch { return ''; }
}
function tellStaff(acc, salesman, title, message) {
  let owners = [];
  try { owners = salesmanUserIdsFor(acc.firm, acc.ledger, salesman); } catch { owners = []; }
  if (!owners.length && salesman) {
    for (const p of Iam.listSalesmanProfiles()) {
      if (p.active && p.userId && normName(p.linkedLedgerGroup || p.salesmanName || '') === normName(salesman)) owners.push(p.userId);
    }
  }
  try {
    ringBell({ roles: ['Admin'], userIds: [...owners, ...seniorsOf(owners)], note: { firm: acc.firm, title, message, module: 'Shop chat', entityType: 'retailer_account', entityId: acc.id, priority: 'Normal', party: acc.ledger } });
  } catch {  }
}
const messageOut = (m) => ({ id: m.id, side: m.side, author: m.author || (m.side === 'shop' ? 'You' : profile().app.name), body: m.body, adRequestId: m.ad_request_id || null, at: m.created_at });

function shopMessages(acc) {
  const d = chatDb();
  d.prepare("UPDATE retailer_messages SET seen_at = ? WHERE account_id = ? AND side = 'staff' AND seen_at IS NULL").run(nowIso(), acc.id);
  return d.prepare('SELECT * FROM retailer_messages WHERE account_id = ? ORDER BY id DESC LIMIT 200').all(acc.id).reverse().map(messageOut);
}
function shopSend(acc, body) {
  const text = String(body?.body || '').trim().slice(0, 2000);
  if (!text) return { ok: false, error: 'Write a message.' };
  const salesman = shopSalesman(acc);
  const at = nowIso();
  const r = chatDb().prepare('INSERT INTO retailer_messages (account_id, firm, ledger, salesman, side, author, body, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(acc.id, acc.firm, acc.ledger, salesman || null, 'shop', acc.ledger, text, at);
  tellStaff(acc, salesman, `Message from ${acc.ledger}`, text.slice(0, 140));
  return { ok: true, message: messageOut({ id: Number(r.lastInsertRowid), side: 'shop', author: acc.ledger, body: text, created_at: at }) };
}
function shopAdRequests(acc) {
  return Ads.listRequests({ firm: acc.firm, retailer: acc.ledger }).map((r) => ({
    id: r.id, itemType: r.item_type, note: shopBoardNote(r), status: r.status, answer: shopBoardAnswer(r), at: r.created_at, issuedOn: r.date_issued || '',
  }));
}
function shopAdRequest(acc, body) {
  const itemType = String(body?.itemType || '').trim().slice(0, 80);
  const note = String(body?.note || '').trim().slice(0, 1000);
  const known = Ads.listItemTypes().map((t) => t.name);
  if (!itemType || !known.includes(itemType)) return { ok: false, error: 'Pick what you need.' };
  const open = Ads.listRequests({ firm: acc.firm, retailer: acc.ledger }).find((r) => r.item_type === itemType && ['Requested', 'Approved', 'Hold'].includes(r.status));
  if (open) return { ok: false, error: `You already asked for a ${itemType}; it is ${open.status.toLowerCase()}.` };
  const salesman = shopSalesman(acc);
  const row = Ads.createRequest({ firm: acc.firm, retailerLedgerName: acc.ledger, salesman: salesman || null, requestedByName: `Shop app: ${acc.ledger}`, itemType, reason: note || null });
  chatDb().prepare('INSERT INTO retailer_messages (account_id, firm, ledger, salesman, side, author, body, ad_request_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(acc.id, acc.firm, acc.ledger, salesman || null, 'shop', acc.ledger, `Asked for: ${itemType}${note ? ` (${note})` : ''}`, row.id, nowIso());
  tellStaff(acc, salesman, `${acc.ledger} asked for a ${itemType}`, note || 'From the retailer app');
  return { ok: true, request: shopAdRequests(acc).find((r) => r.id === row.id) };
}

export function staffThreads({ firm } = {}) {
  const d = chatDb();
  const rows = d.prepare(`SELECT m.account_id, m.firm, m.ledger, m.salesman, m.body, m.side, m.created_at,
      (SELECT count(*) FROM retailer_messages u WHERE u.account_id = m.account_id AND u.side = 'shop' AND u.seen_at IS NULL) AS unread
    FROM retailer_messages m
    WHERE m.id IN (SELECT max(id) FROM retailer_messages GROUP BY account_id)
    ORDER BY m.id DESC LIMIT 500`).all();
  return { ok: true, rows: rows.filter((r) => !firm || firm === '__combined__' || r.firm === firm).map((r) => ({
    accountId: r.account_id, firm: r.firm, company: companyName(r.firm), shop: r.ledger, salesman: r.salesman || '', last: r.body, lastSide: r.side, at: r.created_at, unread: r.unread,
  })) };
}
export function staffThreadMeta(accountId) {
  const a = db().prepare('SELECT id, firm, ledger_name FROM retailer_accounts WHERE id = ?').get(Number(accountId));
  if (!a) return null;
  const last = chatDb().prepare('SELECT salesman FROM retailer_messages WHERE account_id = ? ORDER BY id DESC LIMIT 1').get(a.id);
  let salesman = last?.salesman || '';
  if (!salesman) { try { salesman = audience({}).rows.find((r) => r.id === a.id)?.salesman || ''; } catch {  } }
  return { accountId: a.id, firm: a.firm, shop: a.ledger_name, salesman };
}
export function staffThread(accountId) {
  const meta = staffThreadMeta(accountId);
  if (!meta) return { ok: false, error: 'No such shop login.' };
  const d = chatDb();
  d.prepare("UPDATE retailer_messages SET seen_at = ? WHERE account_id = ? AND side = 'shop' AND seen_at IS NULL").run(nowIso(), meta.accountId);
  const rows = d.prepare('SELECT * FROM retailer_messages WHERE account_id = ? ORDER BY id DESC LIMIT 300').all(meta.accountId).reverse()
    .map((m) => ({ ...messageOut(m), author: m.side === 'shop' ? meta.shop : (m.author || profile().app.name) }));
  return { ok: true, ...meta, company: companyName(meta.firm), rows };
}
export function staffReply(accountId, { body, user }) {
  const meta = staffThreadMeta(accountId);
  if (!meta) return { ok: false, error: 'No such shop login.' };
  const text = String(body || '').trim().slice(0, 2000);
  if (!text) return { ok: false, error: 'Write a message.' };
  chatDb().prepare('INSERT INTO retailer_messages (account_id, firm, ledger, salesman, side, author, author_user_id, body, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(meta.accountId, meta.firm, meta.shop, meta.salesman || null, 'staff', user?.name || profile().app.name, user?.id || null, text, nowIso());
  usageDb().prepare('INSERT INTO retailer_notifications (firm, account_id, title, body, link, created_by, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(null, meta.accountId, `Reply from ${profile().app.name}`, text.slice(0, 300), '/r/chat', user?.name || null, nowIso());
  return staffThread(meta.accountId);
}
export function staffShops() {
  return { ok: true, rows: audience({}).rows.filter((r) => r.active).map((r) => ({ accountId: r.id, shop: r.shop, firm: r.firm, company: companyName(r.firm), town: r.town || '', salesman: r.salesman || '' })) };
}

export function mountRetailerPortal(app, { rateStore } = {}) {
  const store = rateStore || RateLimit.createStore();
  const send = (res, status, body) => { res.setHeader('Cache-Control', 'no-store'); return res.status(status).json(body); };
  let readBodyImpl = null;
  const readBody = (req) => readBodyImpl(req);
  const wrapAuth = (fn) => async (req, res) => {
    try {
      const acc = accountFor(req);
      if (!acc) return send(res, 401, { ok: false, error: 'Please sign in again.' });
      let out;
      try { out = await fn(req, acc); } finally { recordUse(acc, req, out); }
      if (out == null) return send(res, 404, { ok: false, error: 'Not found.' });
      return send(res, out.ok === false ? (out.status || 400) : 200, out);
    } catch (e) {
      console.error(`  Retailer API ${req.method} ${req.path} failed: ${e?.message || e}`);
      return send(res, 500, { ok: false, error: 'Something went wrong. Please try again.' });
    }
  };
  const json = (req) => (req.body && typeof req.body === 'object' ? req.body : {});

  app.use(RETAILER_API_PREFIX, reviewShop({ store }));

  app.post(`${RETAILER_API_PREFIX}/login`, (req, res, next) => (req._body ? next() : require_json(req, res, next)), (req, res) => {
    const ip = RateLimit.clientIp(req);
    const body = json(req);
    if (typeof body.login !== 'string' || typeof body.password !== 'string') return send(res, 400, { ok: false, error: 'Type your login id and password.' });
    const tries = RateLimit.loginTries(store, { name: body.login, ip, prefix: 'rlogin' });
    const wait = tries.wait();
    if (wait) return send(res, 429, { ok: false, error: RateLimit.waitText(wait) });
    const out = login({ loginId: body.login, password: body.password, userAgent: req.headers['user-agent'] });
    if (out.ok) tries.passed(); else tries.failed();
    return send(res, out.ok ? 200 : out.status || 400, out.ok ? { ok: true, token: out.token, expiresAt: out.expiresAt } : { ok: false, error: out.error });
  });
  app.post(`${RETAILER_API_PREFIX}/logout`, wrapAuth((req, acc) => { db().prepare('DELETE FROM retailer_sessions WHERE token_hash=?').run(acc.tokenHash); return { ok: true }; }));
  app.get(`${RETAILER_API_PREFIX}/me`, wrapAuth((req, acc) => ({ ok: true, login: acc.login, account: account(acc), language: (() => { try { return String(Growth.getProfile(acc.id).profile?.language || ''); } catch { return ''; } })() })));
  app.get(`${RETAILER_API_PREFIX}/scan-sso`, wrapAuth((req, acc) => {
    let mobile = ''; let town = '';
    try { const r = detail(acc)?.retailer || {}; mobile = r.mobile || ''; town = r.town || r.city || ''; } catch {  }
    return retailerSsoUrl({ ledger: acc.ledger, firm: companyName(acc.firm), name: acc.ledger, mobile, town });
  }));
  function* warmShopData() {
    const t0 = Date.now();
    try {
      const since = new Date(Date.now() - 30 * 60_000).toISOString();
      const inUse = (() => { try { return !!usageDb().prepare('SELECT 1 FROM retailer_accounts WHERE active = 1 AND last_seen_at >= ? LIMIT 1').get(since); } catch { return false; } })();
      if (!inUse) return;
      const shops = db().prepare('SELECT id, login, firm, ledger_name FROM retailer_accounts WHERE active = 1 AND last_seen_at >= ? GROUP BY firm').all(since);
      for (const r of shops) {
        const acc = shopOf(r);
        try { for (const piece of [orders, shortages, account, (a) => bills(a, fyRange())]) { piece(acc); yield; } } catch {  }
      }
      const ms = Date.now() - t0;
      if (ms > 2000) console.log(`  Retailer app: shop data built in ${ms} ms`);
    } catch (e) { console.warn('  Retailer app: warm-up failed:', e?.message || e); }
  }
  let warming = false;
  const warm = async () => { 
    if (warming) return;
    warming = true;
    try { await inTurns('shop app data', warmShopData(), { turnMs: 0 }); } catch (e) { console.warn('  Retailer app: warm-up failed:', e?.message || e); } finally { warming = false; }
  };
  setTimeout(() => { warm(); setInterval(warm, 100_000).unref(); }, 60_000).unref();

  const homeFor = (acc) => {
    const o = shopOrders(acc);
    const s = shortages(acc).filter((x) => x.status === 'Shortage Pending' || x.status === 'Follow-up Required');
    const a = account(acc);
    return {
      ok: true, account: a,
      openOrders: o.filter((x) => !['Delivered', 'Cancelled'].includes(x.stage)).slice(0, 5),
      shortages: { count: s.length, value: round2(s.reduce((a, x) => a + x.value, 0)) },
      recentBills: Extras.withPaidState(acc, bills(acc, fyRange()).slice(0, 3), a.balance),
      schemes: schemes(acc).slice(0, 3),
    };
  };
  app.get(`${RETAILER_API_PREFIX}/home`, wrapAuth((req, acc) => homeFor(acc)));
  app.get(`${RETAILER_API_PREFIX}/catalogue`, wrapAuth((req, acc) => catalogue(acc)));
  app.post(`${RETAILER_API_PREFIX}/prices`, wrapAuth((req, acc) => prices(acc, json(req).names)));
  app.get(`${RETAILER_API_PREFIX}/avatar`, wrapAuth((req, acc) => {
    const cat = catalogue(acc);
    if (!cat.ok) return cat;
    return { ok: true, range: avatarRange(acc, cat), schemes: schemes(acc), items: cat.items.filter((i) => i.s) };
  }));
  app.post(`${RETAILER_API_PREFIX}/orders`, wrapAuth((req, acc) => {
    const body = json(req);
    const requestId = String(body.requestId || '').trim();
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(requestId)) return { ok: false, error: 'Please refresh and try again.' };
    if (!Array.isArray(body.items) || !body.items.length || body.items.length > 200) return { ok: false, error: 'Add at least one item.' };
    const items = body.items.map((r) => ({ name: String(r?.name || ''), qty: r?.qty }));
    const shown = new Map((catalogue(acc).items || []).map((i) => [i.n, i.u]));
    const other = items.filter((i) => !shown.has(i.name)).map((i) => i.name);
    if (other.length) return { ok: false, error: `Not on your product list: ${other.slice(0, 3).join(', ')}${other.length > 3 ? ' and more' : ''}. Remove ${other.length === 1 ? 'it' : 'them'} and send again.` };
    const part = items.find((i) => !Number.isInteger(Number(i.qty)) && wholeOnly(shown.get(i.name)));
    if (part) return { ok: false, error: `Write a whole number for ${part.name}.` };
    const scoped = `ra${sha256(`retailer|${acc.id}|${requestId}`).slice(0, 40)}`;
    const again = !!sentOrder(scoped); // the same send once more: the order is already there, so nothing is asked
    const doubt = body.confirm === true || again ? null : orderDoubt(acc, items);
    if (doubt) return { ok: false, status: 409, ...doubt };
    const over = body.confirm === true && !again && overCredit(acc, items);
    const matches = Competitor.activeMatches(acc.id);
    const matchedRate = (name) => { const m = matches.get(name); return m ? { rate: m.rate, note: `Price matched for this shop (${m.reference}, until ${m.until}).` } : null; };
    const out = placeOrder({ firm: acc.firm, ledger: acc.ledger, requestId: scoped, items, matchedRate, note: `Retailer app (${acc.login})${body.note || over ? `: ${[over ? `Over the credit limit by Rs ${Math.round(over.by).toLocaleString('en-IN')}.` : '', String(body.note || '').slice(0, 300)].filter(Boolean).join(' ')}` : ''}` });
    if (out?.ok && !out.repeated) console.log(`  Retailer app: order ${out.orderNumber} placed by ${acc.login} (${acc.ledger})`);
    return out?.ok ? { ok: true, orderNumber: out.orderNumber, repeated: !!out.repeated } : { ok: false, error: out?.error || 'Could not place the order.', ...(out?.earlierOrder ? { earlierOrder: out.earlierOrder } : {}) };
  }));
  const ordersFor = (acc) => ({ ok: true, rows: shopOrders(acc) });
  app.get(`${RETAILER_API_PREFIX}/orders`, wrapAuth((req, acc) => ordersFor(acc)));
  app.get(`${RETAILER_API_PREFIX}/orders/progress`, wrapAuth((req, acc) => ({ ok: true, rows: shopProgressRows(acc, idsFrom(req.query.ids)) })));
  const shortagesFor = (acc) => ({ ok: true, rows: shortages(acc) });
  app.get(`${RETAILER_API_PREFIX}/shortages`, wrapAuth((req, acc) => shortagesFor(acc)));
  const billsFor = (acc, query) => { const range = rangeFrom(query); return { ok: true, range, rows: Extras.withPaidState(acc, bills(acc, range), account(acc).balance) }; };
  app.get(`${RETAILER_API_PREFIX}/bills`, wrapAuth((req, acc) => billsFor(acc, req.query)));
  app.get(`${RETAILER_API_PREFIX}/bills/:id/invoice.pdf`, async (req, res) => {
    try {
      const acc = accountFor(req);
      if (!acc) return send(res, 401, { ok: false, error: 'Please sign in again.' });
      const wh = getWarehouse(acc.firm);
      const v = wh?.voucherById?.get(Number(req.params.id));
      if (!v || normName(v.party || '') !== normName(acc.ledger)) return send(res, 404, { ok: false, error: 'Not found.' });
      const out = await TaxInvoice.voucherPdf(wh, v, { letterhead: letterheadFor, forShop: true });
      if (!out.pdf) return send(res, out.status, { ok: false, error: out.error });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${{ credit: 'Credit note', debit: 'Debit note' }[out.kind] || 'Bill'} ${String(v.no || '').replace(/[^A-Za-z0-9_.-]+/g, '-')}.pdf"`);
      return res.send(out.pdf);
    } catch (e) {
      console.error(`  Retailer invoice failed: ${e?.message || e}`);
      return send(res, 500, { ok: false, error: 'Something went wrong. Please try again.' });
    }
  });
  app.get(`${RETAILER_API_PREFIX}/bills/:id`, wrapAuth((req, acc) => { const b = bill(acc, req.params.id); return b ? { ok: true, ...b } : null; }));
  const statementFor = (acc, query) => { const range = rangeFrom(query); return { ok: true, range, shop: acc.ledger, company: companyName(acc.firm), statement: statement(acc, range) }; };
  app.get(`${RETAILER_API_PREFIX}/statement`, wrapAuth((req, acc) => statementFor(acc, req.query)));
  app.get(`${RETAILER_API_PREFIX}/balance-confirm`, wrapAuth((req, acc) => { const owed = owedPerStatement(acc); return owed == null ? { ok: false, status: 503, error: 'The balance cannot be read just now.' } : confirmState(acc, owed); }));
  app.post(`${RETAILER_API_PREFIX}/balance-confirm`, wrapAuth(async (req, acc) => {
    const body = await readBody(req);
    owedCache.delete(`${acc.firm}\u0000${acc.ledger}`); 
    const tell = (title, message) => { let owners = []; try { owners = salesmanUserIdsFor(acc.firm, acc.ledger, shopSalesman(acc)); } catch { owners = []; } if (owners.length) ringBell({ roles: [], userIds: owners, note: { firm: acc.firm, title, message, module: 'Account Confirmation', entityType: 'retailer_account', entityId: acc.id, priority: 'Normal', party: acc.ledger } }); };
    return answerBalance(acc, body, { owed: owedPerStatement(acc), meta: { ipAddress: RateLimit.clientIp(req), userAgent: String(req.headers['user-agent'] || '').slice(0, 300) }, tellStaff: tell });
  }));
  app.post(`${RETAILER_API_PREFIX}/promise`, wrapAuth((req, acc) => promise(acc, json(req))));
  app.get(`${RETAILER_API_PREFIX}/pay`, wrapAuth((req, acc) => { const a = account(acc); return Extras.payInfo(acc, { company: a.company, shop: acc.ledger, balance: a.balance, amount: req.query.amount, asOf: a.asOf }); }));
  app.get(`${RETAILER_API_PREFIX}/promises`, wrapAuth((req, acc) => ({ ok: true, rows: Extras.shopPromises(acc) })));
  app.get(`${RETAILER_API_PREFIX}/schemes`, wrapAuth((req, acc) => ({ ok: true, rows: schemes(acc) })));
  app.get(`${RETAILER_API_PREFIX}/updates`, wrapAuth((req, acc) => updates(acc)));
  app.get(`${RETAILER_API_PREFIX}/notifications`, wrapAuth((req, acc) => ({ ok: true, rows: notificationsFor(acc, req.query.after) })));
  app.get(`${RETAILER_API_PREFIX}/support`, wrapAuth((req, acc) => ({ ok: true, rows: supportList(acc) })));
  app.post(`${RETAILER_API_PREFIX}/support`, wrapAuth((req, acc) => supportRequest(acc, json(req))));
  app.get(`${RETAILER_API_PREFIX}/messages`, wrapAuth((req, acc) => ({ ok: true, rows: shopMessages(acc) })));
  app.post(`${RETAILER_API_PREFIX}/messages`, wrapAuth((req, acc) => shopSend(acc, json(req))));
  app.get(`${RETAILER_API_PREFIX}/ad-requests`, wrapAuth((req, acc) => ({ ok: true, rows: shopAdRequests(acc), types: Ads.listItemTypes().map((t) => t.name) })));
  app.post(`${RETAILER_API_PREFIX}/ad-requests`, wrapAuth((req, acc) => shopAdRequest(acc, json(req))));
  app.get(`${RETAILER_API_PREFIX}/item-history`, wrapAuth((req, acc) => itemHistory(acc, req.query.q)));
  app.get(`${RETAILER_API_PREFIX}/learn`, wrapAuth(() => { const p = Extras.learnForShop(Growth.learnPack()); return p ? { ok: true, ...p, codeFamily: undefined, codeSeries: undefined } : { ok: true, topics: [], answers: [], families: [], divisions: [] }; }));
  app.get(`${RETAILER_API_PREFIX}/promos`, wrapAuth((req, acc) => ({ ok: true, rows: Growth.listPromos({ firm: acc.firm }) })));
  app.get(`${RETAILER_API_PREFIX}/profile`, wrapAuth((req, acc) => ({ ok: true, ...Growth.getProfile(acc.id) })));
  app.post(`${RETAILER_API_PREFIX}/profile`, wrapAuth(async (req, acc) => Growth.saveProfile(acc.id, await readBody(req))));
  app.post(`${RETAILER_API_PREFIX}/search-log`, wrapAuth(async (req, acc) => Growth.logSearch(acc, await readBody(req))));
  readBodyImpl = (req) => (req._body || (req.body && typeof req.body === 'object' && Object.keys(req.body).length) ? Promise.resolve(json(req)) : new Promise((resolve) => {
    let raw = ''; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 65536) { req.destroy(); return; } raw += c; });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  }));
  const agentCall = (req, acc) => {
    const http = Agent.loopback(PORT, req.headers.authorization);
    const here = (fn) => { try { return fn(); } catch (e) { console.error(`  Retailer API assistant look-up failed: ${e?.message || e}`); return { ok: false, error: 'Something went wrong. Please try again.' }; } };
    return async (method, p, body) => {
      const u = new URL(p, 'http://shop');
      if (method === 'GET' && u.pathname === `${RETAILER_API_PREFIX}/catalogue`) return here(() => catalogue(acc));
      if (method === 'POST' && u.pathname === `${RETAILER_API_PREFIX}/prices`) return here(() => prices(acc, body?.names));
      if (method === 'GET' && u.pathname === `${RETAILER_API_PREFIX}/item-history`) return here(() => itemHistory(acc, u.searchParams.get('q')));
      // The shop's own balance, orders and bills are read here, so Ask answers them even when a web call cannot be made.
      const own = method === 'GET' && { home: homeFor, orders: ordersFor, shortages: shortagesFor, bills: billsFor, statement: statementFor }[u.pathname.slice(RETAILER_API_PREFIX.length + 1)];
      if (own && u.pathname.startsWith(`${RETAILER_API_PREFIX}/`)) return here(() => own(acc, Object.fromEntries(u.searchParams)));
      return http(method, p, body);
    };
  };
  const agentCtx = (req, acc) => ({ role: 'retailer', who: { shop: acc.ledger }, call: agentCall(req, acc) });
  const agentLimit = (acc) => RateLimit.consume(store, `ragent:${acc.id}`, { max: 30, windowMs: 10 * 60_000 }, Date.now()).allowed;
  app.post(`${RETAILER_API_PREFIX}/assistant`, wrapAuth(async (req, acc) => {
    if (!agentLimit(acc)) return { ok: false, status: 429, error: 'Too many questions at once. Please wait a few minutes.' };
    const body = await readBody(req);
    return Agent.runAgent({ messages: body.messages, ctx: agentCtx(req, acc) });
  }));
  app.post(`${RETAILER_API_PREFIX}/assistant/confirm`, wrapAuth(async (req, acc) => {
    const body = await readBody(req);
    return Agent.confirmAction({ action: body.action, ctx: agentCtx(req, acc) });
  }));
  const shopStaff = (acc) => { const salesman = shopSalesman(acc); return { salesman, send: (title, message) => tellStaff(acc, salesman, title, message) }; };
  const shopKnows = (acc) => { const names = new Set((catalogue(acc).items || []).map((i) => i.n)); return (n) => names.has(n); };
  app.get(`${RETAILER_API_PREFIX}/better`, wrapAuth((req, acc) => ({ ok: true, rows: Competitor.shopList(acc) })));
  app.post(`${RETAILER_API_PREFIX}/better`, wrapAuth((req, acc) => {
    const body = { ...json(req) };
    const our = Extras.resolveOurItem(body.ourItem, new Set((catalogue(acc).items || []).map((i) => i.n)));
    body.ourItem = our.item;
    if (our.words) body.note = `Our product (shop's words): ${our.words}${body.note ? `\n${String(body.note)}` : ''}`;
    return Competitor.shopCreate(acc, body, { knownItem: shopKnows(acc), ourRateFor: (n) => priceFor(acc, n) });
  }));
  app.post(`${RETAILER_API_PREFIX}/better/:id/media`, wrapAuth(async (req, acc) => {
    const bytes = await readRaw(req, 41 * 1024 * 1024);
    if (!bytes) return { ok: false, status: 413, error: 'The file is too big.' };
    return Competitor.shopAddMedia(acc, req.params.id, String(req.query.kind || ''), bytes);
  }));
  app.post(`${RETAILER_API_PREFIX}/better/:id/media/:mediaId/remove`, wrapAuth((req, acc) => Competitor.shopRemoveMedia(acc, req.params.id, req.params.mediaId)));
  app.post(`${RETAILER_API_PREFIX}/better/:id/send`, wrapAuth((req, acc) => Competitor.shopSend(acc, req.params.id, { tellStaff: shopStaff(acc) })));
  app.post(`${RETAILER_API_PREFIX}/better/:id/product-sent`, wrapAuth((req, acc) => Competitor.shopProductSent(acc, req.params.id, json(req).note, { tellStaff: shopStaff(acc) })));
  app.post(`${RETAILER_API_PREFIX}/better/:id/withdraw`, wrapAuth((req, acc) => Competitor.shopWithdraw(acc, req.params.id)));
  const payErr = (e) => { if (!e?.status) throw e; return { ok: false, status: e.status, error: e.message }; };
  app.get(`${RETAILER_API_PREFIX}/pay-online`, wrapAuth((req, acc) => {
    const offer = OnlinePay.offeredTo({ accountId: acc.id });
    if (!offer) return { ok: true, on: false, rows: [] };
    return { ok: true, on: true, test: offer.mode === 'test', max: OnlinePay.MAX_RUPEES, rows: OnlinePay.forShop(acc.firm, acc.ledger, { mode: offer.mode }).filter((r) => r.status !== 'failed').map(OnlinePay.view) };
  }));
  app.post(`${RETAILER_API_PREFIX}/pay-online`, wrapAuth(async (req, acc) => {
    if (!RateLimit.consume(store, `payonline:${acc.id}`, { max: 20, windowMs: 60 * 60_000 }, Date.now()).allowed) return { ok: false, status: 429, error: 'Too many tries. Wait a few minutes and try again.' };
    try { return await OnlinePay.makeLink({ firm: acc.firm, ledger: acc.ledger, accountId: acc.id, source: 'shop', byName: acc.login, seen: json(req).seen }, json(req).amount); } catch (e) { return payErr(e); }
  }));
  app.post(`${RETAILER_API_PREFIX}/pay-online/:id/check`, wrapAuth(async (req, acc) => {
    const r = OnlinePay.offeredTo({ accountId: acc.id }) ? OnlinePay.oneOfShop(req.params.id, acc.firm, acc.ledger) : null;
    if (!r) return null;
    try { return { ok: true, payment: OnlinePay.view(await OnlinePay.refresh(r.id)) }; } catch (e) { return payErr(e); }
  }));
  app.post(OnlinePay.HOOK_PATH, (req, res) => {
    if (!RateLimit.consume(store, `rzphook:${RateLimit.clientIp(req)}`, { max: 600, windowMs: 60_000 }, Date.now()).allowed) return send(res, 429, { ok: false });
    if (!OnlinePay.hookAllowed(req.rawBody, req.headers['x-razorpay-signature'])) return send(res, 401, { ok: false });
    return send(res, 200, OnlinePay.hook(req.body));
  });
  app.use(RETAILER_API_PREFIX, (req, res) => send(res, 404, { ok: false, error: 'Not found.' }));
}

function readRaw(req, max) {
  return new Promise((resolve) => {
    const parts = []; let size = 0; let over = false;
    req.on('data', (c) => { if (over) return; size += c.length; if (size > max) { over = true; parts.length = 0; return; } parts.push(c); });
    req.on('end', () => resolve(over ? null : Buffer.concat(parts)));
    req.on('error', () => resolve(null));
  });
}

function require_json(req, res, next) {
  let raw = ''; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 8192) { req.destroy(); return; } raw += c; });
  req.on('end', () => { try { req.body = JSON.parse(raw || '{}'); } catch { req.body = {}; } req._body = true; next(); });
}
