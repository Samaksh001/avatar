import { getSetting, setSetting } from './orchestrator.mjs';
import { readRawVoucher, sellerGstin } from './taxInvoicePdf.mjs';
import { profile } from './companyProfileCore.mjs';
import { checkSettings } from './settingsCheck.mjs';

const KEY = 'invoice.letterheads';
const BUILT_IN = {};
const FIELDS = ['phone', 'mobile', 'email'];
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
const gstinOf = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function saved() {
  try { const v = JSON.parse(getSetting(KEY, '{}') || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}

export function letterheadFor(gstin) {
  const g = gstinOf(gstin);
  if (!g) return {};
  const own = saved()[g];
  if (own) return Object.fromEntries(FIELDS.map((f) => [f, clean(own[f])]).filter(([, v]) => v));
  // Nothing saved for this GSTIN yet: use the phone and email from Company settings.
  const { phone, email } = profile().company;
  return { ...(phone ? { phone } : {}), ...(email ? { email } : {}), ...(BUILT_IN[g] || {}) };
}
const LETTERHEAD_RULES = {
  phone: { label: 'Phone', type: 'phone' }, mobile: { label: 'Mobile', type: 'phone' }, email: { label: 'Email', type: 'email', max: 120 },
};

export function saveLetterhead(gstin, fields) {
  const g = gstinOf(gstin);
  if (g.length !== 15) return { ok: false, status: 400, error: 'That is not a 15-character GSTIN.' };
  checkSettings(fields, LETTERHEAD_RULES);
  const all = saved();
  const pay = {};
  for (const f of PAY_FIELDS) pay[f] = fields && f in fields ? payClean(f, fields[f]) : clean(all[g]?.[f]);
  const bad = payProblem(pay);
  if (bad) return { ok: false, status: 400, error: bad };
  all[g] = { ...Object.fromEntries(FIELDS.map((f) => [f, clean(fields?.[f])])), ...pay };
  setSetting(KEY, JSON.stringify(all));
  return { ok: true, gstin: g, ...letterheadFor(g), ...payDetailsFor(g) };
}

const PAY_FIELDS = ['upi', 'payee', 'bankName', 'account', 'ifsc', 'whatsapp'];
function payClean(f, v) {
  const s = clean(v);
  if (f === 'upi') return s.replace(/\s+/g, '').toLowerCase();
  if (f === 'ifsc') return s.replace(/\s+/g, '').toUpperCase();
  if (f === 'account') return s.replace(/[\s-]+/g, '');
  if (f === 'whatsapp') return s.replace(/[^\d+]/g, '');
  return s;
}
function payProblem(p) {
  if (p.upi && !/^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,64}$/.test(p.upi)) return 'The UPI ID looks wrong. It is like name@bank.';
  if (p.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(p.ifsc)) return 'The IFSC looks wrong. It has 11 letters and numbers, like SBIN0001234.';
  if (p.account && !/^\d{6,18}$/.test(p.account)) return 'The account number should be 6 to 18 digits.';
  if (p.account && !p.ifsc) return 'Add the IFSC with the account number.';
  if (p.whatsapp && p.whatsapp.replace(/\D/g, '').length < 10) return 'The WhatsApp number needs at least 10 digits.';
  return '';
}
export function payDetailsFor(gstin) {
  const own = saved()[gstinOf(gstin)] || {};
  return Object.fromEntries(PAY_FIELDS.map((f) => [f, payClean(f, own[f])]));
}
export function businessDetailsFor(wh) {
  const gstin = wh ? gstinOfWarehouse(wh) : '';
  if (!gstin) return { gstin: '', ...Object.fromEntries(PAY_FIELDS.map((f) => [f, ''])) };
  return { gstin, ...letterheadFor(gstin), ...payDetailsFor(gstin) };
}

const gstinCache = new WeakMap();
function gstinOfWarehouse(wh) {
  if (gstinCache.has(wh)) return gstinCache.get(wh);
  let found = '';
  try {
    const bills = (wh.vouchers || []).filter((v) => v.cls === 'SALES' && v.externalKey);
    for (const v of bills.slice(-3).reverse()) {
      const raw = readRawVoucher(wh.dbPath, v.externalKey);
      found = gstinOf(sellerGstin(raw));
      if (found) break;
    }
  } catch { found = ''; }
  gstinCache.set(wh, found);
  return found;
}

export function listLetterheads(warehouses) {
  const byGstin = new Map();
  for (const wh of warehouses || []) {
    const g = gstinOfWarehouse(wh);
    if (!g) continue;
    if (!byGstin.has(g)) byGstin.set(g, { gstin: g, companies: [], phone: '', mobile: '', email: '', ...letterheadFor(g), ...payDetailsFor(g) });
    byGstin.get(g).companies.push(wh.name);
  }
  return [...byGstin.values()];
}
