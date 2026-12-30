import { firmTag, firmKeys, firmChoice } from './companyProfileCore.mjs';
import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import * as Dispatch from './dispatchShortageStore.mjs';
import { can } from './permissions.mjs';
import { round2, num, todayIndiaYmd } from './util.mjs';

export const PAYERS = { we: 'We pay', party: 'Party pays (to pay)', own: 'Own vehicle' };
const PURCHASE_PAYERS = { we: 'We pay', party: 'Supplier paid', own: 'Own vehicle' };
const FREIGHT_LEDGER = /freight|cartage|carriage|transport|bhada|bhara|tempo|courier|hamali|loading/i;

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS purchase_transport (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      bill_key TEXT NOT NULL,
      voucher_no TEXT,
      party TEXT,
      bill_date TEXT,
      transporter_name TEXT,
      lr_number TEXT,
      vehicle_number TEXT,
      nag INTEGER,
      freight_amount REAL,
      freight_payer TEXT,
      note TEXT,
      updated_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, bill_key)
    );
    CREATE TABLE IF NOT EXISTS transport_rates (
      name_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      per_nag REAL NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );
  `);
  const cols = new Set(db.prepare('PRAGMA table_info(purchase_transport)').all().map((c) => c.name));
  if (!cols.has('freight_rate')) db.exec('ALTER TABLE purchase_transport ADD COLUMN freight_rate REAL');
  if (!cols.has('freight_station')) db.exec('ALTER TABLE purchase_transport ADD COLUMN freight_station TEXT');
  if (!cols.has('freight_bilty')) db.exec('ALTER TABLE purchase_transport ADD COLUMN freight_bilty REAL');
  if (!cols.has('received_date')) db.exec('ALTER TABLE purchase_transport ADD COLUMN received_date TEXT');
  if (!cols.has('pur_no')) db.exec('ALTER TABLE purchase_transport ADD COLUMN pur_no TEXT');
  if (!cols.has('shared_with')) db.exec('ALTER TABLE purchase_transport ADD COLUMN shared_with TEXT');
  const rc = new Set(db.prepare('PRAGMA table_info(transport_rates)').all().map((c) => c.name));
  if (!rc.has('station')) db.exec("ALTER TABLE transport_rates ADD COLUMN station TEXT NOT NULL DEFAULT ''");
  if (!rc.has('bilty')) db.exec('ALTER TABLE transport_rates ADD COLUMN bilty REAL NOT NULL DEFAULT 0');
  if (!rc.has('confirmed')) db.exec('ALTER TABLE transport_rates ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 1');
  db.exec("UPDATE transport_rates SET name_key = name_key || '|' WHERE instr(name_key, '|') = 0");
  if (!rc.has('company')) db.exec("ALTER TABLE transport_rates ADD COLUMN company TEXT NOT NULL DEFAULT 'Alpha'");
  if (!rc.has('party')) db.exec("ALTER TABLE transport_rates ADD COLUMN party TEXT NOT NULL DEFAULT ''");
}

// Letters and digits of every language, so a name in Hindi keeps its own key.
const nameKey = (s) => String(s || '').normalize('NFC').trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
/** One firm key, or '' when the caller must choose. With a single firm there is nothing to choose. */
const oneFirm = (company) => { const c = firmChoice(company); if (c) return c; const all = firmKeys(); return all.length === 1 ? all[0] : ''; };
export const rateCompany = (firm) => firmTag(firm) || null;
// The first demo firm's cards were saved without a firm in front; its key stays as it was.
const rateKey = (name, station, company, party = '') => `${company === 'Alpha' ? '' : `${company}:`}${nameKey(name)}|${nameKey(station)}${nameKey(party) ? `|${nameKey(party)}` : ''}`;
const rateKeysFor = (name, station, company, party) => [...new Set([rateKey(name, station, company, party), rateKey(name, '', company, party), rateKey(name, station, company), rateKey(name, '', company)])];
export function listRates({ all = false, company = null } = {}) {
  const rows = db().prepare(`SELECT name, station, per_nag AS perNag, bilty, confirmed, active, company, party, updated_by AS by, updated_at AS at FROM transport_rates ${all ? '' : 'WHERE active = 1'} ORDER BY name COLLATE NOCASE, party COLLATE NOCASE, station COLLATE NOCASE`).all();
  return { ok: true, rates: rows.filter((r) => !company || r.company === company).map((r) => ({ company: r.company, party: r.party || '', name: r.name, station: r.station || '', perNag: round2(r.perNag), bilty: round2(r.bilty || 0), confirmed: !!r.confirmed, active: !!r.active, by: r.by || '', at: r.at || '' })) };
}
export function rateFor(name, station = '', company = '', party = '') {
  if (!nameKey(name) || !company) return null;
  const q = db().prepare('SELECT per_nag, bilty FROM transport_rates WHERE name_key = ? AND active = 1');
  let r = null;
  for (const k of rateKeysFor(name, station, company, party)) if ((r = q.get(k))) break;
  return r ? { perNag: round2(r.per_nag), bilty: round2(r.bilty || 0) } : null;
}
// "1,250", "Rs 60" and 60 are amounts; a minus is not (NaN, so the caller refuses it).
const amount = (v) => { if (/^\D*[-−]\s*[\d.]/.test(String(v ?? ''))) return NaN; const s = String(v ?? '').replace(/^\s*(rs\.?|₹)/i, '').replace(/[^0-9.]/g, ''); return s === '' ? 0 : Number(s); };
export function booksFor(user, whs) {
  if (!user || user.role === 'Admin') return whs;
  const mine = new Set((user.firmAccess || []).filter((f) => f && f !== '__combined__').map(companyOf));
  // No company ticked: every book only when the role opens every company.
  return mine.size ? (whs || []).filter((wh) => mine.has(companyOf(wh.name))) : can(user, 'viewAllFirms') ? whs : [];
}

export function ratesForUser(user, firm = '') {
  const named = [...new Set((user?.role === 'Admin' ? [] : user?.firmAccess || []).filter((f) => f && f !== '__combined__').map(rateCompany).filter(Boolean))];
  const asked = firm && firm !== '__combined__' ? rateCompany(firm) : null;
  const r = listRates({ company: asked });
  return { ...r, rates: r.rates.filter((x) => (named.length ? named.includes(x.company) : !user || can(user, 'viewAllFirms'))) };
}
export function saveRates({ rates, author, company: asked } = {}) {
  if (!Array.isArray(rates)) return { ok: false, error: 'Send the list of transporters.' };
  const company = oneFirm(asked);
  if (!company) return { ok: false, error: 'Choose the company of this rate card.' };
  const seen = new Map();
  for (const r of rates) {
    const name = clean(r?.name, 120); const station = clean(r?.station, 80); const party = clean(r?.party, 160);
    const p = amount(r?.perNag); const b = amount(r?.bilty);
    if (!name && !station && !party && !p && !b) continue;
    if (!nameKey(name)) return { ok: false, error: name ? `"${name}" cannot be a transporter's name. Use letters or numbers.` : 'One row has no transporter name.' };
    const where = `"${name}"${station ? ` to ${station}` : ''}${party ? ` for ${party}` : ''}`;
    if (!(Number.isFinite(p) && p >= 0 && p < 1e6 && Number.isFinite(b) && b >= 0 && b < 1e6)) return { ok: false, error: `Rates for ${where} must be amounts in rupees.` };
    if (!(p > 0)) return { ok: false, error: `Per nag cost for ${where} is missing.` };
    seen.set(rateKey(name, station, company, party), { name, station, party, perNag: round2(p), bilty: round2(b), confirmed: r?.confirmed === false ? 0 : 1 });
  }
  const now = new Date().toISOString(); const by = clean(author, 160);
  const up = db().prepare(`INSERT INTO transport_rates (name_key, name, station, per_nag, bilty, confirmed, active, updated_by, updated_at, company, party) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    ON CONFLICT(name_key) DO UPDATE SET party = excluded.party, name = excluded.name, station = excluded.station, per_nag = excluded.per_nag, bilty = excluded.bilty, confirmed = excluded.confirmed, active = 1, updated_by = excluded.updated_by, updated_at = excluded.updated_at`);
  const off = db().prepare('UPDATE transport_rates SET active = 0, updated_by = ?, updated_at = ? WHERE name_key = ? AND active = 1');
  db().transaction(() => {
    for (const [k, r] of seen) up.run(k, r.name, r.station, r.perNag, r.bilty, r.confirmed, by, now, company, r.party);
    for (const r of db().prepare('SELECT name_key FROM transport_rates WHERE active = 1 AND company = ?').all(company)) if (!seen.has(r.name_key)) off.run(by, now, r.name_key);
  })();
  return listRates({ company });
}
export function rateAndFreight(transporter, nag, freight, payer, station = '', firm = '', party = '') {
  const card = rateFor(transporter, station, rateCompany(firm), party);
  const n = Number(nag);
  const auto = card && n > 0 && payer !== 'own' ? round2(card.perNag * n + card.bilty) : null;
  return { rate: card ? card.perNag : null, bilty: card ? card.bilty : null, freight: freight == null ? auto : freight };
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }

const companyOf = (name) => firmTag(name) || 'Other';
const ymd = (v) => (/^\d{8}$/.test(String(v || '')) ? String(v) : null);
const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const books = (whs, company) => (whs || []).filter((wh) => !/testing/i.test(wh.name || '') && (company === 'all' || companyOf(wh.name) === company));
const isBill = (kind) => (v) => v.cls === (kind === 'purchase' ? 'PURCHASE' : 'SALES') && !!v.externalKey && !!v.date && num(v.mag) > 0;

function recordsFor(kind, wh) {
  if (kind === 'sales') return new Map(Dispatch.listDispatches(wh.name).map((d) => [d.order_number, d]));
  return new Map(db().prepare('SELECT * FROM purchase_transport WHERE firm = ?').all(wh.name).map((d) => [d.bill_key, d]));
}

const SENT_MARKS = new Set(['Dispatched', 'In Transport', 'Delivered', 'Partially Dispatched']);
const NOT_SENT_MARKS = new Set(['Not Sent', 'Delivery Issue', 'Returned']);
function dispatchOf(v, rec, today) {
  const s = rec?.status || '';
  if (SENT_MARKS.has(s)) return { dispatch: 'sent', dispatchLabel: s === 'Dispatched' ? 'Sent' : s };
  if (NOT_SENT_MARKS.has(s)) return { dispatch: 'not_sent', dispatchLabel: 'Not sent' + (rec?.issue_reason ? ': ' + rec.issue_reason : '') };
  if (s === 'Packed') return { dispatch: 'packed', dispatchLabel: 'Packed' };
  const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(4, 6) - 1, +today.slice(6, 8) - 2)).toISOString().slice(0, 10).replace(/-/g, '');
  return v.date >= d ? { dispatch: 'to_send', dispatchLabel: 'To send' } : { dispatch: 'assumed', dispatchLabel: 'Counted as sent' };
}

export function rateParties(whs, company) {
  company = oneFirm(company);
  if (!company) return { ok: false, error: 'Choose the company.' };
  const names = new Set();
  for (const wh of books(whs, company)) for (const v of wh.vouchers || []) if (v.cls === 'SALES' && clean(v.party, 160)) names.add(clean(v.party, 160));
  return { ok: true, parties: [...names].sort((a, b) => a.localeCompare(b)) };
}

function rowOf(kind, wh, v, rec, goodsQty, tallyFreight, card = new Map(), today = todayIndiaYmd()) {
  const freight = rec?.freight_amount != null ? round2(rec.freight_amount) : null;
  const payer = rec?.freight_payer || '';
  const entered = freight != null || (!!payer && !(kind === 'purchase' && payer === 'we'));
  const fromTally = !entered && kind === 'purchase' && tallyFreight > 0;
  const cost = entered ? (freight || 0) : fromTally ? tallyFreight : null;
  const value = round2(num(v.mag));
  const nag = rec?.nag ?? null;
  const station = rec?.freight_station || '';
  const co = companyOf(wh.name);
  const live = rec?.transporter_name ? rateKeysFor(rec.transporter_name, station, co, v.party).map((k) => card.get(k)).find(Boolean) || null : null;
  const rate = rec?.freight_rate ?? live?.perNag ?? null;
  const bilty = rate == null ? null : (rec?.freight_rate != null ? rec?.freight_bilty ?? 0 : live?.bilty ?? 0);
  const expected = rate != null && nag > 0 ? round2(rate * nag + (bilty || 0)) : null;
  return {
    station, city: rec?.city || '', rate, bilty, expected, extra: expected != null && cost != null && payer !== 'own' ? round2(cost - expected) : null,
    firm: wh.name, company: companyOf(wh.name), key: v.externalKey, no: v.no, type: v.type, date: v.date, party: v.party, value,
    transporter: rec?.transporter_name || '', lr: rec?.lr_number || '', vehicle: rec?.vehicle_number || '',
    nag, freight: cost, payer: fromTally ? 'we' : payer, payerLabel: (kind === 'purchase' ? PURCHASE_PAYERS : PAYERS)[fromTally ? 'we' : payer] || '',
    source: entered ? 'Entered' : fromTally ? 'Tally bill' : '',
    tallyFreight: tallyFreight || null, goodsQty: round2(goodsQty),
    pct: cost != null && value > 0 ? round2((cost / value) * 100) : null,
    perNag: cost != null && nag > 0 ? round2(cost / nag) : null,
    status: entered || fromTally ? 'done' : 'pending',
    dispatchStatus: kind === 'sales' ? (rec?.status || '') : undefined,
    ...(kind === 'sales' ? dispatchOf(v, rec, today) : {}),
    note: kind === 'purchase' ? rec?.note || '' : rec?.delivery_note || '',
    ...(kind === 'purchase' ? { ref: v.ref || '', receivedDate: rec?.received_date || '', purNo: rec?.pur_no || '', sharedWith: rec?.shared_with || '' } : {}),
    by: kind === 'purchase' ? rec?.updated_by || '' : rec?.dispatcher || '', at: rec?.updated_at || '',
  };
}

function latestOf(whs, kind, firm) {
  let bill = '';
  for (const wh of books(whs, firm)) for (const v of wh.vouchers || []) if (v.date > bill && isBill(kind)(v)) bill = v.date;
  const syncs = books(whs, firm).map((wh) => ({ name: wh.name, company: companyOf(wh.name), syncedAt: wh.lastSyncedAt || null }));
  return { bill: bill || null, syncs };
}
const daysBefore = (d, n) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8) - n)).toISOString().slice(0, 10).replace(/-/g, '');

export function listTransport(whs, { kind = 'sales', from, to, company = 'all', show = 'all', fill = false } = {}) {
  if (!['sales', 'purchase'].includes(kind)) return { ok: false, error: 'kind must be sales or purchase' };
  const today = todayIndiaYmd();
  const t = ymd(to) || today;
  const f = ymd(from) || `${t.slice(0, 6)}01`;
  if (f > t) return { ok: false, error: 'From must be before To.' };
  const firm = firmChoice(company) || 'all';
  const latest = latestOf(whs, kind, firm);
  const rows = [];
  const card = new Map(listRates().rates.map((r) => [rateKey(r.name, r.station, r.company, r.party), r]));
  for (const wh of books(whs, firm)) {
    const picked = wh.vouchers.filter((v) => isBill(kind)(v) && v.date >= f && v.date <= t);
    if (!picked.length) continue;
    const ids = new Set(picked.map((v) => v.id));
    const qty = new Map(); const tf = new Map();
    for (const it of wh.items || []) if (ids.has(it.voucherId)) qty.set(it.voucherId, (qty.get(it.voucherId) || 0) + Math.abs(num(it.qty)));
    const partyOf = new Map(picked.map((v) => [v.id, (v.party || '').trim().toLowerCase()]));
    for (const e of wh.ledgerEntries || []) {
      if (!ids.has(e.voucherId) || !FREIGHT_LEDGER.test(e.ledger) || e.ledger.trim().toLowerCase() === partyOf.get(e.voucherId)) continue;
      tf.set(e.voucherId, (tf.get(e.voucherId) || 0) + Math.abs(num(e.amount)));
    }
    const recs = recordsFor(kind, wh);
    for (const v of picked) rows.push(rowOf(kind, wh, v, recs.get(v.externalKey), qty.get(v.id) || 0, round2(tf.get(v.id) || 0), card, today));
  }
  rows.sort((a, b) => (a.status === b.status ? (b.date.localeCompare(a.date) || String(b.no).localeCompare(String(a.no))) : a.status === 'pending' ? -1 : 1));
  const done = rows.filter((r) => r.status === 'done');
  const sum = (list, k) => round2(list.reduce((s, r) => s + (Number(r[k]) || 0), 0));
  const doneValue = sum(done, 'value');
  const freight = sum(done, 'freight');
  const ours = round2(done.filter((r) => r.payer !== 'party').reduce((s, r) => s + (r.freight || 0), 0));
  const nag = done.reduce((s, r) => s + (r.nag || 0), 0);
  const nagFreight = round2(done.filter((r) => r.nag > 0).reduce((s, r) => s + (r.freight || 0), 0));
  const rated = done.filter((r) => r.extra != null);
  const totals = {
    bills: rows.length, pending: rows.length - done.length, done: done.length,
    value: sum(rows, 'value'), pendingValue: round2(sum(rows, 'value') - doneValue), doneValue,
    freight, ourFreight: ours, partyFreight: round2(freight - ours),
    pct: doneValue > 0 ? round2((freight / doneValue) * 100) : null,
    ourPct: doneValue > 0 ? round2((ours / doneValue) * 100) : null,
    nag, perNag: nag > 0 ? round2(nagFreight / nag) : null, goodsQty: sum(rows, 'goodsQty'),
    ratedBills: rated.length, expected: sum(rated, 'expected'), ratedActual: sum(rated, 'freight'), extra: sum(rated, 'extra'),
    dispatch: kind === 'sales' ? rows.reduce((m, r) => { m[r.dispatch] = (m[r.dispatch] || 0) + 1; return m; }, {}) : null,
    marked: kind === 'sales' ? rows.filter((r) => r.dispatchStatus).length : null,
  };
  if (!rows.length && fill && latest.bill && latest.bill < f) {
    const back = listTransport(whs, { kind, from: daysBefore(latest.bill, 6), to: latest.bill, company, show });
    return { ...back, fallback: true, asked: { from: f, to: t } };
  }
  const shown = show === 'pending' ? rows.filter((r) => r.status === 'pending') : show === 'done' ? done : rows;
  return { ok: true, kind, from: f, to: t, company: firm, payers: kind === 'purchase' ? PURCHASE_PAYERS : PAYERS, ...(kind === 'purchase' ? { hints: purchaseHints() } : {}), totals, split: splitByPayer(rows), rows: shown, latest };
}

export const NO_TRANSPORTER = '(no transporter entered)';
export const NO_CITY = '(no city entered)';
export function bucketOf(r) {
  if (r.status !== 'done') return 'pending';
  return r.payer === 'party' ? 'party' : r.payer === 'own' ? 'own' : 'we';
}
const spelling = (m) => [...m.entries()].sort((a, b) => b[1] - a[1] || Number(/[A-Z]/.test(b[0])) - Number(/[A-Z]/.test(a[0])) || a[0].localeCompare(b[0]))[0][0];
export function splitByPayer(rows) {
  const add = (g, r) => {
    g.bills += 1; g.nag += Number(r.nag) || 0; g.total = round2(g.total + (Number(r.freight) || 0)); g.bilty = round2(g.bilty + (Number(r.bilty) || 0));
    if (r.extra != null) { g.ratedBills += 1; g.expected = round2(g.expected + (Number(r.expected) || 0)); g.extra = round2(g.extra + (Number(r.extra) || 0)); }
  };
  const blank = (more = {}) => ({ bills: 0, nag: 0, total: 0, bilty: 0, ratedBills: 0, expected: 0, extra: 0, ...more });
  const out = { we: blank({ unmarked: 0, transporters: [] }), party: blank({ transporters: [] }), own: blank({ transporters: [] }), pending: { bills: 0 } };
  const maps = { we: new Map(), party: new Map(), own: new Map() };
  for (const r of rows) {
    const b = bucketOf(r);
    if (b === 'pending') { out.pending.bills += 1; continue; }
    const g = out[b]; add(g, r);
    if (b === 'we' && r.payer !== 'we') g.unmarked += 1;
    const tName = String(r.transporter || '').trim() || NO_TRANSPORTER;
    const tKey = nameKey(tName) || tName;
    let tr = maps[b].get(tKey);
    if (!tr) { tr = blank({ name: tName, spell: new Map(), stations: new Map() }); maps[b].set(tKey, tr); }
    add(tr, r); tr.spell.set(tName, (tr.spell.get(tName) || 0) + 1);
    const cName = String(r.station || r.city || '').trim() || NO_CITY;
    const cKey = nameKey(cName) || cName;
    let st = tr.stations.get(cKey);
    if (!st) { st = blank({ name: cName, spell: new Map(), rates: new Set(), keys: [] }); tr.stations.set(cKey, st); }
    add(st, r); st.spell.set(cName, (st.spell.get(cName) || 0) + 1);
    if (r.rate != null) st.rates.add(Number(r.rate));
    st.keys.push(`${r.firm}|${r.key}`);
  }
  for (const b of ['we', 'party', 'own']) {
    out[b].transporters = [...maps[b].values()].map((tr) => {
      const stations = [...tr.stations.values()].map(({ spell, ...st }) => {
        const rates = [...st.rates].sort((x, y) => x - y);
        return { ...st, name: spelling(spell), rates, rate: rates.length === 1 ? rates[0] : null };
      }).sort((x, y) => y.total - x.total || x.name.localeCompare(y.name));
      const { spell, ...rest } = tr;
      return { ...rest, name: spelling(spell), stations, cities: stations.length };
    }).sort((x, y) => y.total - x.total || x.name.localeCompare(y.name));
  }
  return out;
}

function findBill(whs, kind, key, firm) {
  for (const wh of books(whs, 'all')) {
    if (firm && wh.name !== firm) continue;
    const v = wh.vouchers.find((x) => x.externalKey === key && isBill(kind)(x));
    if (v) return { wh, v };
  }
  return null;
}

const isoYmd = (v) => ymd(String(v || '').replace(/-/g, ''));
const realDate = (y) => { const d = new Date(Date.UTC(+y.slice(0, 4), +y.slice(4, 6) - 1, +y.slice(6, 8))); return d.toISOString().slice(0, 10).replace(/-/g, '') === y; };

function savePurchase(wh, v, fields, { receivedDate, purNo, shared, note, author }) {
  const get = db().prepare('SELECT * FROM purchase_transport WHERE firm = ? AND bill_key = ?');
  const old = get.get(wh.name, v.externalKey);
  let came = old?.received_date || null;
  if (receivedDate !== undefined) {
    came = receivedDate ? isoYmd(receivedDate) : null;
    if (receivedDate && !(came && realDate(came))) return { ok: false, error: 'The received date is not a date.' };
    if (came && came > todayIndiaYmd()) return { ok: false, error: 'The received date is after today.' };
    if (came && v.date && came < v.date) return { ok: false, error: 'The goods cannot come before the bill date. Check the received date.' };
  }
  const pur = purNo !== undefined ? clean(purNo, 20) : old?.pur_no || '';
  const childrenOf = (key) => db().prepare('SELECT bill_key FROM purchase_transport WHERE firm = ? AND shared_with = ?').all(wh.name, key).map((r) => r.bill_key);
  const had = childrenOf(v.externalKey);
  const keys = [...new Set((Array.isArray(shared) ? shared.map(String) : had).filter((k) => k && k !== v.externalKey))];
  const others = [];
  for (const k of keys) {
    const o = (wh.vouchers || []).find((x) => x.externalKey === k && isBill('purchase')(x));
    if (!o) return { ok: false, error: 'One of the bills on this bilty was not found in the books.' };
    const r = get.get(wh.name, k);
    if (r && r.shared_with !== v.externalKey && (r.nag || r.freight_amount || r.shared_with || childrenOf(k).length)) return { ok: false, error: `Bill ${o.no} already has its own transport. Clear it first.` };
    others.push(o);
  }
  const now = new Date().toISOString(); const by = clean(author, 160);
  const put = db().prepare(`INSERT INTO purchase_transport (firm, bill_key, voucher_no, party, bill_date, transporter_name, lr_number, vehicle_number, nag, freight_amount, freight_payer, note, updated_by, created_at, updated_at, freight_rate, freight_station, freight_bilty, received_date, pur_no, shared_with)
      VALUES (@firm, @key, @no, @party, @date, @transporter_name, @lr_number, @vehicle_number, @nag, @freight_amount, @freight_payer, @note, @by, @now, @now, @freight_rate, @freight_station, @freight_bilty, @came, @pur, @main)
      ON CONFLICT(firm, bill_key) DO UPDATE SET transporter_name = excluded.transporter_name, lr_number = excluded.lr_number, vehicle_number = excluded.vehicle_number,
        nag = excluded.nag, freight_amount = excluded.freight_amount, freight_payer = excluded.freight_payer, freight_rate = excluded.freight_rate, freight_station = excluded.freight_station, freight_bilty = excluded.freight_bilty, note = excluded.note, updated_by = excluded.updated_by, updated_at = excluded.updated_at,
        received_date = excluded.received_date, pur_no = excluded.pur_no, shared_with = excluded.shared_with`);
  const row = (o, f, more) => put.run({ firm: wh.name, key: o.externalKey, no: o.no, party: o.party, date: o.date, ...f, by, now, ...more });
  const blank = { transporter_name: '', lr_number: '', vehicle_number: '', nag: null, freight_amount: null, freight_payer: null, freight_rate: null, freight_station: null, freight_bilty: null };
  db().transaction(() => {
    row(v, fields, { note: clean(note, 500), came, pur, main: null });
    const rest = { ...fields, nag: null, freight_rate: null, freight_bilty: null, freight_amount: fields.freight_amount != null ? 0 : null };
    for (const o of others) row(o, rest, { note: '', came, pur, main: v.externalKey });
    for (const k of had) if (!keys.includes(k)) {
      const r = get.get(wh.name, k);
      row({ externalKey: k, no: r.voucher_no, party: r.party, date: r.bill_date }, blank, { note: '', came: null, pur: '', main: null });
    }
  })();
  return { ok: true };
}

export function purchaseHints() {
  const out = {};
  const all = db().prepare("SELECT firm, transporter_name, freight_payer, pur_no, shared_with FROM purchase_transport ORDER BY COALESCE(received_date, bill_date), id").all();
  for (const co of firmKeys()) {
    const payerOf = {}; const names = new Map(); let last = null;
    for (const r of all) {
      if (companyOf(r.firm) !== co) continue;
      if (/^\d+$/.test(r.pur_no || '')) last = Number(r.pur_no);
      const k = nameKey(r.transporter_name);
      if (!k || r.shared_with) continue;
      if (r.freight_payer) payerOf[k] = r.freight_payer;
      if (!names.has(k)) names.set(k, new Map());
      const m = names.get(k); const n = r.transporter_name.trim(); m.set(n, (m.get(n) || 0) + 1);
    }
    const uses = (m) => [...m.values()].reduce((a, b) => a + b, 0);
    out[co] = { payerOf, nextPurNo: last == null ? '' : String(last >= 1000 ? 1 : last + 1), transporters: [...names.values()].sort((a, b) => uses(b) - uses(a)).map(spelling) };
  }
  return out;
}

export function purchaseRegister(whs, { company: asked, month } = {}) {
  const company = oneFirm(asked);
  if (!company) return { ok: false, error: 'Choose the company.' };
  const m = /^\d{4}(0[1-9]|1[0-2])$/.test(String(month || '')) ? String(month) : todayIndiaYmd().slice(0, 6);
  const start = `${m}01`; const back = daysBefore(start, 20); const today = todayIndiaYmd();
  const rows = [];
  for (const wh of books(whs, company)) {
    const recs = recordsFor('purchase', wh);
    const picked = [];
    for (const v of wh.vouchers || []) {
      if (!isBill('purchase')(v) || v.date.slice(0, 6) > m) continue;
      const rec = recs.get(v.externalKey);
      const r = rowOf('purchase', wh, v, rec, 0, 0, new Map(), today);
      const waiting = r.status !== 'done';
      const day = r.receivedDate || v.date;
      const older = day.slice(0, 6) < m;
      if (day.slice(0, 6) > m || (older && !(waiting && day >= back))) continue;
      picked.push({ ...r, day, waiting, older, seq: rec?.id ?? Infinity, statusLabel: r.payer === 'party' ? 'Paid' : r.payer === 'we' ? 'To pay' : r.payer === 'own' ? 'Own vehicle' : '' });
    }
    rows.push(...picked);
  }
  rows.sort((a, b) => Number(a.older) - Number(b.older) || a.day.localeCompare(b.day) || (a.seq === b.seq ? String(a.no).localeCompare(String(b.no)) : a.seq - b.seq));
  const kids = new Map(); const here = new Set(rows.map((r) => r.firm + r.key));
  for (const r of rows) if (r.sharedWith && here.has(r.firm + r.sharedWith)) { const k = r.firm + r.sharedWith; if (!kids.has(k)) kids.set(k, []); kids.get(k).push(r); }
  const ordered = [];
  for (const r of rows) {
    if (r.sharedWith && here.has(r.firm + r.sharedWith)) continue;
    const mine = kids.get(r.firm + r.key) || [];
    const worth = round2([r, ...mine].reduce((s, x) => s + x.value, 0));
    ordered.push({ ...r, shared: mine.map((x) => x.key), pct: r.freight != null && r.payer === 'we' && worth > 0 ? round2((r.freight / worth) * 100) : null });
    for (const x of mine) ordered.push({ ...x, pct: null, freight: null });
  }
  let s = 0; for (const r of ordered) { delete r.seq; r.sNo = r.older ? null : ++s; }
  const mineNow = ordered.filter((r) => !r.older);
  const sum = (k, list = mineNow) => round2(list.reduce((t, r) => t + (Number(r[k]) || 0), 0));
  return { ok: true, company, month: m, rows: ordered, hints: purchaseHints()[company] || null, latest: latestOf(whs, 'purchase', company),
    totals: { bills: mineNow.length, pending: ordered.filter((r) => r.waiting).length, done: mineNow.filter((r) => !r.waiting).length, nag: sum('nag'), freight: sum('freight', mineNow.filter((r) => r.payer === 'we')), value: sum('value') } };
}

export function saveTransport(whs, { kind, key, firm, transporter, station, lr, vehicle, nag, freight, payer, note, receivedDate, purNo, shared, author, baseAt } = {}) {
  if (!['sales', 'purchase'].includes(kind)) return { ok: false, error: 'kind must be sales or purchase' };
  const found = findBill(whs, kind, String(key || ''), firm);
  if (!found) return { ok: false, error: 'That bill was not found in the books.' };
  const { wh, v } = found;
  if (baseAt !== undefined && baseAt !== null) {
    const rec = recordsFor(kind, wh).get(v.externalKey);
    if (String(rec?.updated_at || '') !== String(baseAt)) {
      const who = (kind === 'purchase' ? rec?.updated_by : rec?.last_by || rec?.dispatcher) || 'Somebody';
      return { ok: false, conflict: true, error: `${who} saved this bill after you opened it. Nothing was saved now. Note what you typed, then open the page again to see the saved details.` };
    }
  }
  for (const [value, word, max] of [[transporter, 'Transporter', 120], [lr, 'LR number', 60], [vehicle, 'Vehicle number', 40], [station, 'Station', 80], [note, 'Note', 500], [purNo, 'Pur. No.', 20], [nag, 'Nag', 20], [freight, 'Freight', 20]]) {
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string' && typeof value !== 'number') return { ok: false, error: `${word} must be plain text or a number.` };
    if (String(value).trim().length > max) return { ok: false, error: `${word} is too long. Use ${max} letters or less.` };
  }
  const nagText = String(nag ?? '').replace(/[,\s]/g, '');
  const nagN = nagText === '' ? null : Number(nagText);
  if (nagN != null && !(Number.isInteger(nagN) && nagN >= 0 && nagN < 100000)) return { ok: false, error: 'Nag must be a whole number.' };
  const fr = freight === '' || freight == null ? null : Number(String(freight).replace(/[,\s₹]/g, '') || NaN);
  if (fr != null && !(Number.isFinite(fr) && fr >= 0 && fr < 1e7)) return { ok: false, error: 'Freight must be an amount in rupees.' };
  if (payer && !Object.hasOwn(PAYERS, payer)) return { ok: false, error: 'Who pays must be We pay, Party pays or Own vehicle.' };
  const who = payer || '';
  const rf = kind === 'purchase' && who === 'party' ? { rate: null, bilty: null, freight: fr == null ? null : round2(fr) }
    : rateAndFreight(transporter, nagN, fr == null ? null : round2(fr), who, station, wh.name, v.party);
  const fields = {
    transporter_name: clean(transporter, 120), lr_number: clean(lr, 60), vehicle_number: clean(vehicle, 40).toUpperCase(),
    nag: nagN || null, freight_amount: rf.freight, freight_payer: who || null, freight_rate: rf.rate,
    freight_station: clean(station, 80) || null, freight_bilty: rf.bilty,
  };
  if (kind === 'sales') {
    const r = Dispatch.updateDispatch(wh.name, v.externalKey, { ...fields, delivery_note: clean(note, 500), author }, { orderVoucherNo: v.no, retailer: v.party, source: 'tally' });
    if (!r?.ok) return r || { ok: false, error: 'That did not save. Try again.' };
  } else {
    const r = savePurchase(wh, v, fields, { receivedDate, purNo, shared, note, author });
    if (!r.ok) return r;
  }
  const one = listTransport([wh], { kind, from: v.date, to: v.date, company: 'all' });
  return { ok: true, row: (one.rows || []).find((r) => r.key === v.externalKey) || null };
}
