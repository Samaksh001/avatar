import { resolveWarehouses } from './warehouseRuntime.mjs';
import { encodeRetailerId } from './retailer360.mjs';
import { normName } from './util.mjs';
import { todayNorm } from './ledgerIdentity.mjs';
import * as Store from './whatsappStore.mjs';

const SAME_BOOKS_SHARE = 0.5;
const booksFacts = new WeakMap();

function todayYmd(now = new Date()) {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10).replaceAll('-', '');
}

function factsOf(wh, today) {
  const cached = booksFacts.get(wh);
  if (cached && cached.today === today) return cached;
  let latest = '', first = '';
  for (const v of wh.vouchers || []) {
    const d = String(v.date || '');
    if (!d || d > today) continue;
    if (d > latest) latest = d;
    if (!first || d < first) first = d;
  }
  const ledgers = new Map();
  for (const l of wh.ledgersArr || []) ledgers.set(normName(l.name), l.name);
  const facts = { today, latest, first, ledgers };
  booksFacts.set(wh, facts);
  return facts;
}

function sameBooks(a, b) {
  const [small, large] = a.ledgers.size <= b.ledgers.size ? [a.ledgers, b.ledgers] : [b.ledgers, a.ledgers];
  if (!small.size) return false;
  let shared = 0;
  for (const name of small.keys()) if (large.has(name)) shared += 1;
  return shared / small.size >= SAME_BOOKS_SHARE;
}

export function currentBooks(warehouses, now = new Date()) {
  const today = todayYmd(now);
  const ranked = [...(warehouses || [])].map((wh) => ({ wh, facts: factsOf(wh, today) }))
    .sort((x, y) => y.facts.latest.localeCompare(x.facts.latest) || y.facts.first.localeCompare(x.facts.first) || String(x.wh.firm).localeCompare(String(y.wh.firm)));
  const current = [];
  const newerCopy = new Map();
  for (const entry of ranked) {
    const newer = current.find((kept) => sameBooks(kept.facts, entry.facts));
    if (newer) newerCopy.set(entry.wh.firm, newer.wh);
    else current.push(entry);
  }
  return { current: current.map((entry) => entry.wh), newerCopy };
}

function currentWarehouses() {
  return currentBooks(resolveWarehouses('__combined__')).current;
}

function followToNewestBooks(link) {
  let books;
  try { books = currentBooks(resolveWarehouses('__combined__')); } catch { return link; }
  const newer = books.newerCopy.get(link.firm);
  if (!newer) return link;
  const ledgerName = factsOf(newer, todayYmd()).ledgers.get(todayNorm(newer, link.retailer_ledger_name));
  if (!ledgerName) return link;
  return { ...link, firm: newer.firm, retailer_ledger_name: ledgerName, retailer_ledger_id: encodeRetailerId(newer.firm, ledgerName) };
}

export function normalizePhone(raw) {
  if (raw == null) return { raw, normalized: null, valid: false, reason: 'empty' };
  const digits = String(raw).replace(/[^\d]/g, '');
  let sub = null;
  if (digits.length === 10) sub = digits;
  else if (digits.length === 11 && digits.startsWith('0')) sub = digits.slice(1);
  else if (digits.length === 12 && digits.startsWith('91')) sub = digits.slice(2);
  else if (digits.length === 13 && digits.startsWith('091')) sub = digits.slice(3);
  if (!sub || sub.length !== 10) return { raw, normalized: null, valid: false, reason: 'invalid_length' };
  return { raw, normalized: '+91' + sub, valid: true };
}


export function mineAddressNumbers(address, cap = 2) {
  const collapsed = String(address || '').replace(/(\d)[\s\-.]+(?=\d)/g, '$1');
  const out = [];
  for (const run of collapsed.match(/\d{10,}/g) || []) {
    const m = run.match(/[6-9]\d{9}/);
    if (!m) continue;
    const n = normalizePhone(m[0]);
    if (n.valid && !out.includes(n.normalized)) out.push(n.normalized);
    if (out.length >= cap) break;
  }
  return out;
}

export function rebuildPhoneIndex() {
  const whs = currentWarehouses();
  const built = [];
  const byNorm = new Map(); 
  for (const wh of whs) {
    const firm = wh.firm;
    for (const l of wh.ledgersArr || []) {
      const id = encodeRetailerId(firm, l.name);
      const ledgerNums = new Set(); 
      for (const [field, val] of [['mobile', l.mobile], ['phone', l.phone]]) {
        if (!val || !String(val).trim()) continue;
        const n = normalizePhone(val);
        if (!n.valid) {
          built.push({ firm, company_name: l.companyName || firm, retailer_ledger_id: id, retailer_ledger_name: l.name, phone_raw: String(val), phone_normalized: 'invalid:' + String(val).replace(/[^\d]/g, '').slice(0, 20), source_field: field, source_last_synced_at: null, status: 'invalid' });
          continue;
        }
        if (ledgerNums.has(n.normalized)) continue;
        ledgerNums.add(n.normalized);
        const key = firm + '::' + l.name;
        if (!byNorm.has(n.normalized)) byNorm.set(n.normalized, new Set());
        byNorm.get(n.normalized).add(key);
        built.push({ firm, company_name: l.companyName || firm, retailer_ledger_id: id, retailer_ledger_name: l.name, phone_raw: String(val), phone_normalized: n.normalized, source_field: field, source_last_synced_at: null, status: 'active' });
      }
      for (const norm of mineAddressNumbers(l.address)) {
        if (ledgerNums.has(norm)) continue;
        ledgerNums.add(norm);
        const key = firm + '::' + l.name;
        if (!byNorm.has(norm)) byNorm.set(norm, new Set());
        byNorm.get(norm).add(key);
        built.push({ firm, company_name: l.companyName || firm, retailer_ledger_id: id, retailer_ledger_name: l.name, phone_raw: norm, phone_normalized: norm, source_field: 'address', source_last_synced_at: null, status: 'active' });
      }
    }
  }
  for (const row of built) {
    if (row.status === 'active' && (byNorm.get(row.phone_normalized)?.size || 0) > 1) row.status = 'duplicate';
  }
  Store.replacePhoneIndex(built);
  return { ok: true, rows: built.length, ...Store.phoneIndexStats() };
}

export function resolveIdentity(rawPhone, { autoLink } = {}) {
  const n = normalizePhone(rawPhone);
  if (!n.valid) return { status: 'unknown', normalizedPhone: null, rawPhone, confidence: 0, reason: 'invalid_number', suggested: [] };
  const phone = n.normalized;

  if (Store.getBlock(phone)) return { status: 'blocked', normalizedPhone: phone, rawPhone, confidence: 0, suggested: [] };

  const links = dedupeByRetailer((Store.getActiveLink(phone) || []).map(followToNewestBooks)); 
  if (Array.isArray(links) && links.length === 1) {
    const lk = links[0];
    return { status: 'linked', authorizedRetailerLedgerId: lk.retailer_ledger_id, authorizedRetailerName: lk.retailer_ledger_name, authorizedFirm: lk.firm, normalizedPhone: phone, rawPhone, confidence: 1, authorizationSource: 'approved_link', suggested: [] };
  }
  if (Array.isArray(links) && links.length > 1) {
    return { status: 'multiple_matches', normalizedPhone: phone, rawPhone, confidence: 0, suggested: links.map((l) => ({ firm: l.firm, retailerLedgerId: l.retailer_ledger_id, retailerLedgerName: l.retailer_ledger_name, via: 'link' })) };
  }

  const matches = Store.phoneIndexMatches(phone);
  const distinct = dedupeByRetailer(matches);
  if (distinct.length === 1 && distinct[0].status !== 'duplicate') {
    const m = distinct[0];
    if (autoLink) {
      Store.upsertLink({ phoneNormalized: phone, firm: m.firm, retailerLedgerId: m.retailer_ledger_id, retailerLedgerName: m.retailer_ledger_name, status: 'active', source: 'unique_tally_mobile_match', approvedBy: 'auto' });
      return { status: 'linked', authorizedRetailerLedgerId: m.retailer_ledger_id, authorizedRetailerName: m.retailer_ledger_name, authorizedFirm: m.firm, normalizedPhone: phone, rawPhone, confidence: 1, authorizationSource: 'unique_tally_mobile_match', suggested: [] };
    }
    return { status: 'needs_review', normalizedPhone: phone, rawPhone, confidence: 0.9, suggested: [{ firm: m.firm, retailerLedgerId: m.retailer_ledger_id, retailerLedgerName: m.retailer_ledger_name, via: 'unique_tally_mobile_match' }] };
  }
  if (distinct.length >= 1) {
    return { status: 'multiple_matches', normalizedPhone: phone, rawPhone, confidence: 0, suggested: distinct.map((m) => ({ firm: m.firm, retailerLedgerId: m.retailer_ledger_id, retailerLedgerName: m.retailer_ledger_name, via: 'tally_phone_index' })) };
  }
  return { status: 'unknown', normalizedPhone: phone, rawPhone, confidence: 0, suggested: [] };
}

function dedupeByRetailer(rows) {
  const seen = new Map();
  for (const r of rows) {
    const key = r.firm + '::' + r.retailer_ledger_name;
    if (!seen.has(key)) seen.set(key, r);
  }
  return [...seen.values()];
}

export function getPhoneIndexAudit() {
  const whs = currentWarehouses();
  let totalLedgers = 0, withMobile = 0, withPhone = 0, withAddressNumber = 0, withAnyNumber = 0;
  for (const wh of whs) for (const l of wh.ledgersArr || []) {
    totalLedgers++;
    const hasMobile = !!(l.mobile && String(l.mobile).trim());
    const hasPhone = !!(l.phone && String(l.phone).trim());
    const hasAddr = mineAddressNumbers(l.address, 1).length > 0;
    if (hasMobile) withMobile++;
    if (hasPhone) withPhone++;
    if (hasAddr && !hasMobile && !hasPhone) withAddressNumber++;
    if (hasMobile || hasPhone || hasAddr) withAnyNumber++;
  }
  const stats = Store.phoneIndexStats();
  const conv = Store.listConversations();
  const unlinkedContacts = conv.filter((c) => c.identity_status === 'unknown' || c.identity_status === 'multiple_matches').length;
  return {
    totalLedgers, withMobile, withPhone,
    withAddressNumber, withAnyNumber,
    indexedRows: stats.indexedRows,
    uniqueNormalizedMatches: stats.uniqueNormalized,
    duplicateNormalizedMatches: stats.duplicateNormalized,
    invalidPhoneValues: stats.invalid,
    unlinkedWhatsappContacts: unlinkedContacts,
  };
}
