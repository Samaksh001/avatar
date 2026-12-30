import { num, ymd, classifyType, magnitude, CLASS_LABELS, round2, normName, cleanItemName, postsToLedger, tallyTypeClass } from './util.mjs';
import { isCashBankLedger } from './ledgerKinds.mjs';
import { GroupHierarchy, ledgerSalesman } from './hierarchy.mjs';
import { brandByItemCode } from './itemBrand.mjs';
import { makeTopGroupOf, isRevenuePrimary } from './tallyGroups.mjs';
import { billGstRates, tallyColumnRate } from './gstRate.mjs';
import { LedgerMap, markClosingOnly, readItemIdentity, readLedgerIdentity, sharedNames } from './ledgerIdentity.mjs';

export class MixedBookError extends Error {
  constructor(message) { super(message); this.code = 'MIXED_BOOK'; }
}
export function mixedBookProblem(db) {
  let names;
  try { names = db.prepare('SELECT DISTINCT company_name FROM companies').all().map((r) => String(r.company_name || '').trim()).filter(Boolean); }
  catch { return null; } 
  return names.length > 1 ? `this book's file holds ${names.length} companies (${names.join(', ')}). It must hold one.` : null;
}

/** Walks up from a voucher type to Tally's own type it was made under ("Shop Bill" under "Counter" under "Sales"). */
export function tallyParentOf(typeParent, typeName) {
  const first = typeParent.get((typeName || '').trim());
  let up = first;
  for (let i = 0; i < 8 && up; i += 1) {
    if (tallyTypeClass(up)) return up;
    const next = typeParent.get(String(up).trim());
    if (!next || next === up) break;
    up = next;
  }
  return first;
}
const makeClassOf = (typeParent) => (typeName) => classifyType(typeName, tallyParentOf(typeParent, typeName));
const UNGROUPED = { direct: '(Ungrouped)', parent: '(Ungrouped)', root: '(Ungrouped)', path: '(Ungrouped)' };
const makeLedgerGroupOf = (ledgers) => (party) => {
  const led = ledgers.get(normName(party));
  if (!led) return UNGROUPED;
  return { direct: led.directLedgerGroup, parent: led.parentLedgerGroup, salesmen: led.salesmen, root: led.rootLedgerGroup, path: led.ledgerGroupPath };
};
function attachHelpers(wh) {
  wh.classOf = makeClassOf(wh.typeParent);
  wh.CLASS_LABELS = CLASS_LABELS;
  wh.isCashBank = (ledger) => isCashBankLedger(wh, ledger);
  wh.ledgerGroupOf = makeLedgerGroupOf(wh.ledgers);
  wh.hierarchyDiagnostics = () => buildHierarchyDiagnostics(wh.ledgerHier, wh.stockHier, wh.ledgersArr, wh.itemMeta);
  return wh;
}
export function warehouseData(wh) {
  const out = {};
  for (const [k, v] of Object.entries(wh)) if (typeof v !== 'function' && k !== 'CLASS_LABELS') out[k] = v;
  return out;
}
export function reviveWarehouse(data) {
  Object.setPrototypeOf(data.ledgerHier, GroupHierarchy.prototype);
  Object.setPrototypeOf(data.stockHier, GroupHierarchy.prototype);
  data.ledgers = new LedgerMap(data.ledgers, data.ledgerAliases);
  data.ledgerByName = new LedgerMap(data.ledgerByName, data.ledgerAliases);
  return attachHelpers(data);
}

export function buildWarehouseFromDb({ meta, db, getFailedBatchDetail = () => [], recordSyncSnapshot = null }) {
  const firm = meta.name;
  const mixed = mixedBookProblem(db);
  if (mixed) throw new MixedBookError(`${firm}: ${mixed}`);

  const typeRows = db.prepare('SELECT voucher_type_name, parent_group FROM voucher_types').all();
  const typeParent = new Map();
  for (const t of typeRows) typeParent.set((t.voucher_type_name || '').trim(), (t.parent_group || '').trim());
  const classOf = makeClassOf(typeParent);

  const ledgerGroupRows = db.prepare('SELECT group_name, parent_group FROM ledger_groups').all()
    .map((g) => ({ name: g.group_name, parent: g.parent_group }));
  const stockGroupRows = db.prepare('SELECT group_name, parent_group FROM stock_groups').all()
    .map((g) => ({ name: g.group_name, parent: g.parent_group }));
  const ledgerHier = new GroupHierarchy(ledgerGroupRows, { skipPrimaries: true });
  const itemIds = readItemIdentity(db);
  const listed = new Set(itemIds?.groups.map((g) => normName(g.name)));
  const stockHier = new GroupHierarchy(itemIds ? [...itemIds.groups, ...stockGroupRows.filter((g) => !listed.has(normName(g.name)))] : stockGroupRows, { skipPrimaries: false });
  const itemOldNames = itemIds?.oldNames || new Map();
  const itemNow = (name) => { const k = normName(name); return itemIds?.now.get(k) || itemIds?.now.get(itemOldNames.get(k)); };
  let revenueGroups = null;
  try { revenueGroups = new Set(db.prepare("SELECT group_name FROM ledger_groups WHERE lower(is_revenue) = 'yes'").all().map((g) => normName(g.group_name))); }
  catch { revenueGroups = null; }
  const REVENUE_PRIMARIES = new Set(['sales accounts', 'purchase accounts', 'direct incomes', 'direct expenses', 'indirect incomes', 'indirect expenses']);
  const isRevenueGroup = (direct, root) => (revenueGroups?.size ? revenueGroups.has(normName(direct)) : REVENUE_PRIMARIES.has(normName(root || direct)));
  let balanceGroupRows = [];
  try { balanceGroupRows = db.prepare('SELECT DISTINCT group_name, parent_group FROM ledger_group_balances').all().map((g) => ({ name: g.group_name, parent: g.parent_group })); }
  catch { balanceGroupRows = []; }
  const topGroupOf = makeTopGroupOf([...ledgerGroupRows, ...balanceGroupRows]);

  const itemMeta = new Map(); 
  for (const s of db.prepare(
    'SELECT normalized_name,item_name,parent_group,stock_category,base_unit,closing_balance_qty,last_sales_rate,aliases,hsn_code,gst_rate,standard_rate,last_purchase_rate FROM stock_items'
  ).iterate()) {
    const now = itemNow(s.item_name);
    if (now && normName(now.name) !== normName(s.item_name)) { const k = normName(now.name); itemOldNames.set(normName(s.normalized_name || s.item_name), k); if (!itemMeta.has(k)) addItem(k, { ...s, item_name: now.name }); continue; }
    addItem(normName(s.normalized_name || s.item_name), s);
  }
  for (const [k, x] of itemIds?.now || []) if (!itemMeta.has(k)) addItem(k, { item_name: x.name, parent_group: x.parent });
  function addItem(key, s) {
    const now = itemNow(s.item_name);
    const direct = now?.parent || s.parent_group || '';
    const h = stockHier.resolve(direct);
    itemMeta.set(key, {
      guid: now?.guid || '',
      name: cleanItemName(s.item_name),
      group: direct || '(Ungrouped)',
      category: s.stock_category || '(Uncategorised)',
      unit: s.base_unit || '',
      directStockGroup: direct || '(Ungrouped)',
      parentStockGroup: h.parent || (direct || '(Ungrouped)'),
      salesmen: h.salesmen || (direct || '(Ungrouped)'),
      rootStockGroup: h.root || (direct || '(Ungrouped)'),
      stockGroupPath: h.path || (direct || '(Ungrouped)'),
      stockGroupLevel: h.level,
      aliases: s.aliases || '',
      hsnCode: s.hsn_code || '',
      gstRate: num(s.gst_rate),
      standardRate: num(s.standard_rate),
      lastPurchaseRateHint: num(s.last_purchase_rate),
    });
  }
  const itemOf = (name) => { const k = normName(name); return itemMeta.get(k) || itemMeta.get(itemOldNames.get(k)); };

  const ledgerDirectory = (table) => {
    try { return new Set(db.prepare(`SELECT ledger_name FROM ${table}`).all().map((row) => normName(row.ledger_name))); }
    catch { return null; }
  };
  const receivableLedgerNames = ledgerDirectory('receivables');
  const payableLedgerNames = ledgerDirectory('payables');

  const identity = readLedgerIdentity(db);
  const ledgerAliases = new Map([...identity.aliases].map(([k, name]) => [k, normName(name)]));
  const shared = sharedNames(db, identity.shared);
  const named = (name, voucherId, key) => (ledgerAliases.size && identity.aliases.get(normName(name))) || (voucherId && identity.shared.size ? shared.nameOn(name || '', voucherId, key) : name) || '';
  for (const list of [receivableLedgerNames, payableLedgerNames]) for (const [was, now] of ledgerAliases) if (list?.has(was)) list.add(now);

  const ledgers = new LedgerMap([], ledgerAliases); 
  const ledgersArr = [];
  let hasDeletedMark = false;
  try { hasDeletedMark = !!db.prepare("SELECT 1 FROM pragma_table_info('ledgers') WHERE name = 'is_deleted'").get(); } catch { hasDeletedMark = false; }
  let hasRaw = false;
  try { hasRaw = !!db.prepare("SELECT 1 FROM pragma_table_info('ledgers') WHERE name = 'raw_json'").get() && !!db.prepare("SELECT json_extract('{\"a\":1}', '$.a') AS x").get(); } catch { hasRaw = false; }
  for (const l of db.prepare(
    `SELECT ledger_name,tally_guid,normalized_name,parent_group,opening_balance,closing_balance,gstin,mobile,phone,company_name,state,address,mailing_name,price_level${hasDeletedMark ? ',is_deleted' : ''}${hasRaw ? ",CASE WHEN json_valid(raw_json) THEN json_extract(raw_json,'$.PINCODE') END AS pincode_raw" : ''} FROM ledgers`
  ).iterate()) {
    if (identity.gone(l)) continue; 
    const now = identity.ledger(l);
    if (now) l.ledger_name = now.name;
    const given = now?.parent && (ledgerHier.hasGroup(now.parent) || !ledgerHier.hasGroup(l.parent_group)) ? now.parent : l.parent_group || '';
    const h = ledgerHier.resolve(given);
    const direct = h.direct || given;
    const obj = {
      name: l.ledger_name,
      guid: now?.guid || '',
      norm: normName(l.ledger_name || l.normalized_name),
      group: direct || '(Ungrouped)',
      directLedgerGroup: direct || '(Ungrouped)',
      parentLedgerGroup: h.parent || (direct || '(Ungrouped)'),
      salesmen: ledgerSalesman(h, direct),
      rootLedgerGroup: h.root || (direct || '(Ungrouped)'),
      ledgerGroupPath: h.path || (direct || '(Ungrouped)'),
      ledgerGroupLevel: h.level,
      opening: num(l.opening_balance),
      closing: num(l.closing_balance),
      isRevenue: isRevenueGroup(direct, h.root) || (!!direct && !ledgerHier.hasGroup(direct) && isRevenuePrimary(topGroupOf(direct))),
      primaryGroup: topGroupOf(direct),
      gstin: l.gstin || '',
      mobile: cleanItemName(String(l.mobile || '')),
      phone: cleanItemName(String(l.phone || '')),
      companyName: l.company_name || '',
      state: l.state || '',
      address: l.address || '',
      pincode: (String(l.pincode_raw ?? '').match(/\b\d{6}\b/) || [''])[0],
      mailingName: l.mailing_name || '',
      priceLevel: l.price_level || '',
      isCustomer: receivableLedgerNames ? receivableLedgerNames.has(normName(l.ledger_name || l.normalized_name)) : false,
      isSupplier: payableLedgerNames ? payableLedgerNames.has(normName(l.ledger_name || l.normalized_name)) : false,
      lastSaleDate: '',
      lastSaleAmt: 0,
      totalSales: 0,
      isDeleted: hasDeletedMark && (l.is_deleted === 1 || l.is_deleted === '1' || l.is_deleted === true || String(l.is_deleted).toLowerCase() === 'yes'),
    };
    ledgers.set(obj.norm, obj);
    ledgersArr.push(obj);
  }
  const ledgerByName = new LedgerMap([], ledgerAliases);
  for (const l of ledgersArr) ledgerByName.set(normName(l.name), l);


  const vouchers = [];
  const voucherById = new Map();
  const optionalBills = [];
  const optionalById = new Map();
  for (const v of db.prepare(
    'SELECT id,voucher_number,voucher_type,voucher_date,party_ledger_name,amount,is_cancelled,is_optional,narration,reference_number,external_key FROM vouchers'
  ).iterate()) {
    v.party_ledger_name = named(v.party_ledger_name, v.id, v.external_key);
    if (String(v.is_cancelled).toLowerCase() === 'yes') continue;
    if (String(v.is_optional).toLowerCase() === 'yes') {
      if (classOf(v.voucher_type) === 'SALES') {
        const bill = {
          id: v.id, no: v.voucher_number || '', type: v.voucher_type || '', date: ymd(v.voucher_date),
          party: v.party_ledger_name || '', partyNorm: normName(v.party_ledger_name), amount: round2(Math.abs(num(v.amount))),
          narration: v.narration || '', externalKey: v.external_key || null, firm, items: [],
        };
        optionalBills.push(bill);
        optionalById.set(v.id, bill);
      }
      continue;
    }
    const cls = classOf(v.voucher_type);
    const signed = num(v.amount);
    const f = {
      id: v.id,
      no: v.voucher_number || '',
      type: v.voucher_type || '',
      cls,
      clsLabel: CLASS_LABELS[cls] || cls,
      date: ymd(v.voucher_date),
      party: v.party_ledger_name || '',
      partyNorm: normName(v.party_ledger_name),
      signed,
      mag: magnitude(cls, signed),
      narration: v.narration || '',
      ref: v.reference_number || '',
      externalKey: v.external_key || null,
      firm,
    };
    vouchers.push(f);
    voucherById.set(v.id, f);
    const led = ledgers.get(f.partyNorm);
    if (led) {
      if (cls === 'SALES') {
        if (!receivableLedgerNames?.size) led.isCustomer = true;
        led.totalSales += f.mag;
        if (f.date > led.lastSaleDate) { led.lastSaleDate = f.date; led.lastSaleAmt = f.mag; }
      } else if (cls === 'PURCHASE') {
        if (!payableLedgerNames?.size) led.isSupplier = true;
      }
    }
  }

  const items = [];
  const itemKeys = new Map();
  try { for (const k of db.prepare('SELECT id, external_key FROM voucher_items').iterate()) itemKeys.set(k.id, k.external_key); }
  catch {  }
  for (const it of db.prepare(
    'SELECT id,voucher_id,voucher_number,item_name,normalized_item_name,quantity,unit,rate,amount FROM voucher_items'
  ).iterate()) {
    const v = voucherById.get(it.voucher_id);
    if (!v) {
      const order = optionalById.get(it.voucher_id);
      if (order) order.items.push({ name: cleanItemName(it.item_name), qty: round2(Math.abs(num(it.quantity))), unit: itemOf(it.normalized_item_name || it.item_name)?.unit || it.unit || '', amount: round2(Math.abs(num(it.amount))) });
      continue;
    }
    const meta2 = itemOf(it.normalized_item_name || it.item_name);
    const brand = meta2 ? null : brandByItemCode(itemMeta, it.item_name);
    const signed = num(it.amount);
    items.push({
      externalKey: itemKeys.get(it.id) || `row:${it.id}`,
      voucherId: it.voucher_id,
      voucherNo: it.voucher_number || v.no,
      voucherType: v.type,
      name: meta2 && !itemMeta.has(normName(it.normalized_item_name || it.item_name)) ? meta2.name : cleanItemName(it.item_name),
      group: meta2 ? meta2.group : '(Ungrouped)',
      directStockGroup: meta2 ? meta2.directStockGroup : '(Ungrouped)',
      parentStockGroup: meta2 ? meta2.parentStockGroup : '(Ungrouped)',
      rootStockGroup: meta2 ? meta2.rootStockGroup : brand || '(Ungrouped)',
      stockGroupPath: meta2 ? meta2.stockGroupPath : brand || '(Ungrouped)',
      stockSalesmen: meta2 ? meta2.salesmen : '(Ungrouped)', 
      category: meta2 ? meta2.category : '(Uncategorised)',
      qty: num(it.quantity),
      unit: meta2 ? meta2.unit : '',
      lineUnit: it.unit || '', 
      rate: num(it.rate),
      signed,
      mag: v.cls === 'SALES' && signed < 0 && num(it.quantity) < 0 ? signed : Math.abs(signed),
      cls: v.cls,
      clsLabel: v.clsLabel,
      date: v.date,
      party: v.party,
      firm,
    });
    const im = meta2;
    if (im) {
      if (v.cls === 'SALES') {
        im.lastSaleDate = v.date > (im.lastSaleDate || '') ? v.date : im.lastSaleDate;
        im.lastSaleQty = Math.abs(num(it.quantity));
        im.soldQty = (im.soldQty || 0) + num(it.quantity);
      }
    }
  }

  const ledgerEntries = [];
  const entryIds = []; 
  for (const e of db.prepare(
    'SELECT id,voucher_id,ledger_name,amount,is_deemed_positive FROM voucher_ledger_entries'
  ).iterate()) {
    const v = voucherById.get(e.voucher_id);
    if (!v) continue;
    entryIds.push(e.id);
    ledgerEntries.push({
      voucherId: e.voucher_id,
      ledger: named(e.ledger_name, e.voucher_id, v.externalKey),
      amount: num(e.amount),
      deemedPositive: String(e.is_deemed_positive).toLowerCase() === 'yes',
      cls: v.cls,
      postsToLedger: postsToLedger({ cls: v.cls }),
      date: v.date,
      firm,
    });
  }

  const unmatchedLedgerNames = markClosingOnly({ db, ledgers, ledgersArr, ledgerEntries, vouchers, identity, unsure: shared.unsure, entryIds });

  const TAX_RE = /\b(cgst|sgst|igst|gst|cess)\b/i;
  const ROUNDOFF_RE = /round\s*-?\s*off|r\/off/i;
  const voucherTax = new Map();
  const voucherRoundoff = new Map();
  for (const e of ledgerEntries) {
    if (TAX_RE.test(e.ledger)) voucherTax.set(e.voucherId, (voucherTax.get(e.voucherId) || 0) + Math.abs(e.amount));
    else if (ROUNDOFF_RE.test(e.ledger)) voucherRoundoff.set(e.voucherId, (voucherRoundoff.get(e.voucherId) || 0) + e.amount);
  }
  const voucherItemAbsSum = new Map();
  for (const it of items) voucherItemAbsSum.set(it.voucherId, (voucherItemAbsSum.get(it.voucherId) || 0) + it.mag);
  const grossRatioWarnings = [];
  const warnedVouchers = new Set();
  for (const it of items) {
    const v = voucherById.get(it.voucherId);
    const itemSum = voucherItemAbsSum.get(it.voucherId) || 0;
    let ratio = 1;
    if (v && itemSum > 0) {
      if (v.mag === 0) {
        ratio = 1;
      } else {
        const candidate = v.mag / itemSum;
        if (candidate >= 0.8 && candidate <= 1.5) {
          ratio = candidate;
        } else {
          ratio = 1;
          if (!warnedVouchers.has(it.voucherId)) {
            warnedVouchers.add(it.voucherId);
            grossRatioWarnings.push({ voucherId: it.voucherId, voucherNo: v.no, voucherType: v.type, headerMag: v.mag, itemSum: round2(itemSum), candidateRatio: round2(candidate) });
          }
        }
      }
    }
    it.grossAllocationRatio = ratio;
    it.amountGross = it.mag * ratio;
    it.signedGross = it.signed * ratio;
    const taxTotal = voucherTax.get(it.voucherId) || 0;
    const roundoffTotal = voucherRoundoff.get(it.voucherId) || 0;
    const share = itemSum > 0 ? it.mag / itemSum : 0;
    it.allocatedTax = taxTotal * share;
    it.allocatedRoundoff = roundoffTotal * share;
  }

  try {
    const gstLines = [];
    for (const it of items) if ((it.cls === 'SALES' || it.cls === 'PURCHASE') && it.mag > 0) gstLines.push({ name: normName(it.name), voucherId: it.voucherId, date: it.date });
    const billRates = billGstRates(gstLines, (vid) => voucherTax.get(vid) || 0, (vid) => voucherItemAbsSum.get(vid) || 0);
    for (const [key, m] of itemMeta) {
      const b = billRates.get(key) || billRates.get(normName(m.name));
      if (b?.rate != null) { m.gstRateBills = b.rate; m.gstRateBillCount = b.bills; }
    }
  } catch (e) { console.warn(`[warehouse] GST rates from bills not worked out for ${firm}: ${e.message}`); }

  const salesOrders = Array.from(db.prepare(
    'SELECT id,order_number,order_date,party_ledger_name,amount,narration,external_key FROM sales_orders'
  ).iterate(), (o) => ({
    no: o.order_number || '',
    key: o.external_key || '',
    date: ymd(o.order_date),
    party: named(o.party_ledger_name),
    amount: Math.abs(num(o.amount)),
    narration: o.narration || '',
    firm,
  }));
  const soItems = db.prepare(
    'SELECT order_number,sales_order_external_key,item_name,quantity,unit,rate,amount FROM sales_order_items'
  ).all();
  const soItemCount = new Map();
  const soItemCountByNumber = new Map();
  for (const si of soItems) {
    const key = si.sales_order_external_key || '';
    if (key) soItemCount.set(key, (soItemCount.get(key) || 0) + 1);
    soItemCountByNumber.set(si.order_number, (soItemCountByNumber.get(si.order_number) || 0) + 1);
  }
  for (const o of salesOrders) {
    o.itemCount = o.key ? (soItemCount.get(o.key) || 0) : (soItemCountByNumber.get(o.no) || 0);
  }

  const stockSummary = Array.from(db.prepare(
    'SELECT item_name,parent_group,opening_qty,opening_value,inward_qty,inward_value,outward_qty,outward_value,closing_qty,closing_value,rate FROM stock_summary_lines'
  ).iterate(), (s) => {
    const im = itemOf(s.item_name);
    return {
      name: cleanItemName(s.item_name),
      group: (im && im.group) || s.parent_group || '(Ungrouped)',
      category: (im && im.category) || '(Uncategorised)',
      openingQty: num(s.opening_qty), openingVal: -num(s.opening_value),
      inwardQty: num(s.inward_qty), inwardVal: -num(s.inward_value),
      outwardQty: num(s.outward_qty), outwardVal: -num(s.outward_value),
      closingQty: num(s.closing_qty), closingVal: -num(s.closing_value),
      rate: Math.abs(num(s.rate)),
      firm,
    };
  });

  const godownStock = new Map(); 
  for (const b of db.prepare(
    'SELECT item_name, normalized_item_name, godown_name, voucher_type, quantity, amount FROM stock_batches'
  ).iterate()) {
    const godownName = (b.godown_name || '').trim();
    if (!godownName) continue;
    const cls = classOf(b.voucher_type);
    if (cls === 'SALES_ORDER' || cls === 'PURCHASE_ORDER') continue;
    const qtyMag = Math.abs(num(b.quantity));
    if (qtyMag === 0) continue;
    const signedQty = num(b.amount) < 0 ? qtyMag : -qtyMag;
    const key = normName(b.normalized_item_name || b.item_name);
    let perGodown = godownStock.get(key);
    if (!perGodown) { perGodown = new Map(); godownStock.set(key, perGodown); }
    perGodown.set(godownName, round2((perGodown.get(godownName) || 0) + signedQty));
  }

  let godownSource = 'bill-lines';
  let godownStockAt = null;
  try {
    const row = db.prepare("SELECT value FROM mirror_meta WHERE key = 'godown_stock_v1'").get();
    const snap = row?.value ? JSON.parse(row.value) : null;
    if (snap && snap.basis === 'stock-summary' && snap.items && typeof snap.items === 'object') {
      godownStock.clear();
      for (const [item, split] of Object.entries(snap.items)) {
        const per = new Map();
        for (const [g, q] of Object.entries(split || {})) per.set(g, round2(Number(q) || 0));
        godownStock.set(normName(item), per);
      }
      godownSource = 'tally';
      godownStockAt = snap.checkedAt || null;
    }
  } catch {  }

  const godowns = db.prepare('SELECT godown_name FROM godowns ORDER BY godown_name').all()
    .map((g) => g.godown_name).filter(Boolean);

  const trialBalance = db.prepare(
    'SELECT ledger_name,parent_group,debit_amount,credit_amount,closing_balance FROM trial_balance_lines'
  ).all().map((t) => ({
    ledger: named(t.ledger_name), group: t.parent_group || '',
    debit: num(t.debit_amount), credit: num(t.credit_amount), closing: num(t.closing_balance),
    firm,
  }));

  const billRefs = Array.from(db.prepare(
    'SELECT party_name,ledger_name,bill_name,bill_type,amount,voucher_date,voucher_number,voucher_type,due_date,credit_period FROM bill_references'
  ).iterate(), (b) => ({
    party: named(b.party_name || b.ledger_name),
    bill: b.bill_name || '',
    billType: b.bill_type || '',
    amount: num(b.amount),
    date: ymd(b.voucher_date),
    voucherNo: b.voucher_number || '',
    voucherType: b.voucher_type || '',
    dueDate: ymd(b.due_date),
    creditPeriod: b.credit_period || '',
    firm,
  }));

  const syncRun = db.prepare('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 1').get() || null;
  const syncState = db.prepare('SELECT * FROM sync_state').all();
  let syncCoverage = [];
  try {
    syncCoverage = db.prepare(`
      SELECT entity_type, status, from_date, to_date, record_count, error_message, updated_at
        FROM sync_coverage
       WHERE last_run_id = (SELECT MAX(last_run_id) FROM sync_coverage)
       ORDER BY entity_type
    `).all();
  } catch { syncCoverage = []; }
  const latestVoucherDate = (db.prepare('SELECT MAX(voucher_date) d FROM vouchers').get() || {}).d || null;
  const balancesCoverTo = (() => {
    const fromCoverage = syncCoverage.find((c) => /ledger_period_reports|trial_balance/.test(c.entity_type))?.to_date;
    if (fromCoverage) return fromCoverage;
    try {
      return (db.prepare('SELECT balance_to_date t, COUNT(*) n FROM ledgers GROUP BY 1 ORDER BY n DESC LIMIT 1').get() || {}).t || null;
    } catch { return null; }
  })();
  const batchAgg = db.prepare(
    'SELECT entity_type, SUM(raw_count) raw, SUM(parsed_count) parsed, SUM(normalized_count) normalized, SUM(saved_count) saved, SUM(failed_count) failed, SUM(split_count) splits, COUNT(*) batches FROM sync_batches GROUP BY entity_type'
  ).all();
  const counts = {};
  const countTables = [
    'ledger_groups', 'voucher_types', 'ledgers', 'ledger_report_balances', 'receivables', 'payables',
    'stock_groups', 'stock_categories', 'units', 'godowns', 'stock_items', 'price_levels', 'item_price_levels', 'vouchers',
    'sales_orders', 'voucher_items', 'bill_references', 'stock_batches', 'voucher_ledger_entries',
    'sales_order_items', 'trial_balance_lines', 'stock_summary_lines', 'cost_centres', 'cost_categories',
    'purchase_orders', 'purchase_order_items', 'budgets',
  ];
  for (const t of countTables) {
    try { counts[t] = db.prepare(`SELECT COUNT(*) c FROM "${t}"`).get().c; } catch { counts[t] = null; }
  }

  const voucherSyncs = syncState.filter((s) => /^vouchers/.test(String(s.entity_type || '')))
    .map((s) => s.last_successful_sync_at).filter(Boolean).sort();
  const lastSyncedAt = voucherSyncs[voucherSyncs.length - 1]
    || (db.prepare('SELECT MAX(last_synced_at) m FROM vouchers').get() || {}).m
    || (syncRun && syncRun.finished_at) || null;

  const voucherDateRange = db.prepare('SELECT MIN(voucher_date) mn, MAX(voucher_date) mx FROM vouchers').get() || {};
  const failedBatches = getFailedBatchDetail(db);
  const mirrorRow = db.prepare("SELECT error_message, failed_count FROM sync_batches WHERE entity_type = 'mirror_reconciliation' ORDER BY id DESC LIMIT 1").get();
  if (recordSyncSnapshot && syncRun?.status !== 'running') {
    try {
      recordSyncSnapshot({
        firm,
        syncStatus: syncRun?.status,
        syncStartedAt: syncRun?.started_at,
        syncFinishedAt: syncRun?.finished_at,
        syncError: syncRun?.error_message,
        voucherMinDate: ymd(voucherDateRange.mn),
        voucherMaxDate: ymd(voucherDateRange.mx),
        counts,
        failedBatches,
        reconciliation: mirrorRow ? { error: mirrorRow.error_message, failedCount: mirrorRow.failed_count } : null,
      });
    } catch (e) {
      console.error('[syncHistory] failed to record snapshot:', e.message);
    }
  }


  let priceLevelNames = [];
  try {
    priceLevelNames = db.prepare('SELECT price_level_name FROM price_levels ORDER BY price_level_name').all().map((r) => r.price_level_name);
  } catch { priceLevelNames = []; }
  const itemPriceLevelRate = new Map(); 
  try {
    for (const r of db.prepare('SELECT normalized_item_name, price_level_name, normalized_price_level_name, rate, as_of_date FROM item_price_levels').iterate()) {
      itemPriceLevelRate.set(`${r.normalized_item_name}::${r.normalized_price_level_name}`, { level: r.price_level_name, rate: r.rate, asOfDate: r.as_of_date });
    }
  } catch {  }

  return attachHelpers({
    key: meta.key, firm, name: firm, dbPath: meta.dbPath, sizeBytes: meta.sizeBytes, typeParent,
    ledgers, ledgersArr, ledgerByName, ledgerAliases, ledgerOldNames: identity.oldNames, ledgerShared: identity.shared, ledgerMoved: shared.moved, unmatchedLedgerNames, itemMeta, itemOldNames, itemGuids: itemIds?.guids || new Map(),
    vouchers, voucherById, items, ledgerEntries, grossRatioWarnings, optionalBills,
    salesOrders, soItems, stockSummary, trialBalance, billRefs,
    godowns, godownStock, godownSource, godownStockAt,
    syncRun, syncState, batchAgg, counts, lastSyncedAt, syncCoverage, latestVoucherDate, balancesCoverTo,
    voucherMinDate: ymd(voucherDateRange.mn), voucherMaxDate: ymd(voucherDateRange.mx),
    failedBatches, reconciliation: mirrorRow ? { error: mirrorRow.error_message, failedCount: mirrorRow.failed_count } : null,
    ledgerHier, stockHier,
    priceLevelNames, itemPriceLevelRate,
  });
}

function buildHierarchyDiagnostics(ledgerHier, stockHier, ledgersArr, itemMeta) {
  const ledgerSamples = ledgersArr.slice(0, 200).map((l) => l.directLedgerGroup).filter(Boolean);
  const itemArr = [...itemMeta.values()];
  const stockSamples = itemArr.slice(0, 200).map((i) => i.directStockGroup).filter(Boolean);
  const ledgersWithDirect = ledgersArr.filter((l) => l.directLedgerGroup && l.directLedgerGroup !== '(Ungrouped)').length;
  const ledgersWithRoot = ledgersArr.filter((l) => l.rootLedgerGroup && l.rootLedgerGroup !== '(Ungrouped)' && l.rootLedgerGroup !== l.directLedgerGroup).length;
  const itemsWithDirect = itemArr.filter((i) => i.directStockGroup && i.directStockGroup !== '(Ungrouped)').length;
  const itemsWithRoot = itemArr.filter((i) => i.rootStockGroup && i.rootStockGroup !== '(Ungrouped)' && i.rootStockGroup !== i.directStockGroup).length;
  return {
    ledgerGroups: ledgerHier.diagnostics(ledgerSamples),
    stockGroups: stockHier.diagnostics(stockSamples),
    ledgers: { total: ledgersArr.length, withDirect: ledgersWithDirect, withParentOrRoot: ledgersWithRoot },
    stockItems: { total: itemArr.length, withDirect: itemsWithDirect, withParentOrRoot: itemsWithRoot },
  };
}
