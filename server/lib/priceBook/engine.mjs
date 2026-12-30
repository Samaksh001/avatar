import * as Store from './store.mjs';
import { readWorkbook, productsFromWorkbook } from './workbookReader.mjs';
import { listSheets, parseSheetGrid } from '../pricing/xlsxParser.mjs';
import { resolveWarehouses, listCompanies, getWarehouse } from '../warehouseRuntime.mjs';
import { normName, isAvatarItem } from '../util.mjs';

const r2 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);
const clean = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const nameKey = (s) => normName(String(s || '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' '));

import { totalCost, costExGst, makePricer, ruleText } from './prices.mjs';
import { gstRateOf, withoutGst } from '../gstRate.mjs';
import { itemGstRate } from '../itemGst.mjs';

const gstOf = (p, wh, itemName) => gstRateOf(wh?.itemMeta?.get?.(normName(itemName || '')), { sheetPct: p?.gst_pct });
import { firmCore, firmLabel, priceFirm, allWarehouses, interCompanyTest } from './firms.mjs';
import { hasOwnBrand, mentionsOwnBrand, ownBrandName, profile } from '../companyProfileCore.mjs';
import { ownMarks } from '../purchasePlan/planned.mjs';
import { bookWindows } from '../companyFamily.mjs';
import { saleQty } from '../salesValue.mjs';
import { effectivePack, sellsByMetre, bookPricesPerMetre, metrePack } from './packs.mjs';
import { bookIndirect } from '../expenses/tallyHeads.mjs';
import { findDuplicates, flagIncomingDuplicates } from './duplicates.mjs';
export { firmCore, firmLabel, interCompanyTest };
export { totalCost, makePricer, ruleText };

export function getBook() {
  const lists = Store.listLists();
  const columns = Store.listColumns();
  const products = Store.listProducts();
  const pricer = makePricer(lists, Store.listPrices());
  const cells = new Map();
  for (const c of Store.listCells()) {
    if (!cells.has(c.product_id)) cells.set(c.product_id, {});
    cells.get(c.product_id)[c.column_id] = c.value;
  }
  const links = new Map();
  for (const l of Store.listLinks()) {
    if (!links.has(l.product_id)) links.set(l.product_id, []);
    links.get(l.product_id).push({ firm: l.firm, tallyName: l.tally_name, pack: l.pack, method: l.method, confirmed: !!l.confirmed });
  }
  const rows = products.map((p) => {
    const tc = totalCost(p);
    const prices = {};
    for (const l of lists) {
      const { price, typed } = pricer(p, l.id);
      prices[l.id] = { price, typed, markup: price != null && tc > 0 ? r2((price / tc - 1) * 100) : null };
    }
    return {
      ...p, totalCost: r2(tc),
      plannedMarkup: p.planned != null && tc > 0 ? r2((p.planned / tc - 1) * 100) : null,
      prices, cells: cells.get(p.id) || {}, links: links.get(p.id) || [],
      gst: (() => { const l = (links.get(p.id) || [])[0]; const g = itemGstRate(l?.tallyName, { firm: l?.firm, sheetPct: p.gst_pct }); return { rate: g.rate, source: g.source, assumed: g.assumed }; })(),
    };
  });
  const firstId = new Map();
  for (const r of rows) if (!firstId.has(r.sheet) || r.id < firstId.get(r.sheet)) firstId.set(r.sheet, r.id);
  const sheets = [...firstId.keys()].sort((x, y) => firstId.get(x) - firstId.get(y));
  return {
    lists: lists.map((l) => ({ ...l, rule: ruleText(l, lists) })),
    columns, products: rows, sheets,
    settings: { ordersUseList: Store.getSetting('ordersUseList', null) },
    duplicates: findDuplicates(products, new Set(links.keys())),
  };
}


const FLAT = {
  id: ['ID'], sheet: ['SHEET'], section: ['SECTION'], code: ['CODE'], name: ['PRODUCT', 'PRODUCT NAME'], unit: ['UNIT'],
  gst_pct: ['GST %', 'GST%', 'GST % (SHEET)'], cost: ['PURCHASE COST', 'COST', 'PURCHASE COST WITHOUT GST'], landing: ['LANDING', 'LANDING WITH GST'], fixed: ['FIXED COST'],
  rlp: ['RLP', 'RLP WITH GST'], discount_pct: ['DEALER DISCOUNT %', 'DISCOUNT %'], planned: ['PLANNED SELLING', 'SELLING PRICE', 'PLANNED SELLING WITH GST'], notes: ['NOTES'],
};
function readFlat(grid) {
  const header = (grid[0] || []).map((c) => clean(c).toUpperCase());
  if (!(header.includes('PRODUCT') && (header.includes('RLP') || header.includes('RLP WITH GST')) && header.includes('SHEET'))) return null;
  const at = {};
  for (const [k, names] of Object.entries(FLAT)) at[k] = header.findIndex((h) => names.includes(h));
  const listCols = header.map((h, i) => ({ h, i })).filter((x) => x.h.startsWith('LIST: ') || x.h.startsWith('LIST:')).map((x) => ({ i: x.i, name: clean((grid[0] || [])[x.i]).replace(/^list:\s*/i, '') }));
  const colCols = header.map((h, i) => ({ h, i })).filter((x) => x.h.startsWith('COLUMN: ') || x.h.startsWith('COLUMN:')).map((x) => ({ i: x.i, label: clean((grid[0] || [])[x.i]).replace(/^column:\s*/i, '') }));
  const rows = [];
  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r] || [];
    const get = (k) => (at[k] >= 0 ? cells[at[k]] : undefined);
    const name = clean(get('name'));
    if (!name) continue;
    const n = (v) => { const s = clean(v).replace(/[,₹]/g, ''); return s === '' ? null : (Number.isFinite(Number(s)) ? Number(s) : null); };
    rows.push({
      id: n(get('id')), sheet: clean(get('sheet')) || 'General', section: clean(get('section')), code: clean(get('code')), name,
      unit: clean(get('unit')), gst_pct: n(get('gst_pct')), cost: n(get('cost')), landing: n(get('landing')), fixed: n(get('fixed')),
      rlp: n(get('rlp')), discount_pct: n(get('discount_pct')), planned: n(get('planned')), notes: clean(get('notes')),
      listPrices: Object.fromEntries(listCols.map((c) => [c.name, n(cells[c.i])])),
      columnValues: Object.fromEntries(colCols.map((c) => [c.label, clean(cells[c.i])])),
      sourceRow: r + 1, issues: [],
    });
  }
  return rows;
}

export function readImportFile(buffer, overrides = {}) {
  const sheets = listSheets(buffer);
  const flat = [];
  let isFlat = true;
  for (const s of sheets) {
    const rows = readFlat(parseSheetGrid(buffer, s.file || s.sheetFile || s.path));
    if (rows == null) { isFlat = false; break; }
    flat.push(...rows);
  }
  if (isFlat && flat.length) return { format: 'flat', sheets: [...new Set(flat.map((r) => r.sheet))].map((name) => ({ name, isPriceSheet: true, blocks: [] })), rows: flat };
  const book = readWorkbook(buffer, overrides || {});
  return { format: 'workbook', sheets: book, rows: null };
}

export const DIST_COLUMN = 'Distribution %';
export const SCHEME_COLUMN = 'Scheme in landing %';
const NUMBER_COLUMNS = new Set([DIST_COLUMN, SCHEME_COLUMN]);
export function productsForCost() {
  const list = Store.listProducts();
  const col = Store.listColumns().find((c) => c.label === SCHEME_COLUMN);
  if (!col) return list;
  const share = new Map();
  for (const c of Store.listCells()) {
    if (c.column_id !== col.id) continue;
    const n = Number(String(c.value).replace(/[%\s,]/g, ''));
    if (n > 0 && n < 30) share.set(c.product_id, n);
  }
  return list.map((p) => (share.has(p.id) ? { ...p, scheme_share: share.get(p.id) } : p));
}

function pickRows(file, { sheets, skipBlocks } = {}) {
  if (file.format === 'flat') return file.rows.filter((r) => !sheets || sheets.includes(r.sheet));
  return flagIncomingDuplicates(productsFromWorkbook(file.sheets, { onlySheets: sheets, skipBlocks }).map((r) => ({
    sheet: r.sheet, section: r.section, code: r.code, name: r.name, cost: r.cost, landing: r.landing, fixed: r.fixed,
    rlp: r.rlp, discount_pct: r.discount, planned: r.selling, sourceRow: r.sourceRow, issues: r.issues,
    source: `${r.sheet}!${r.sourceRow}`,
    ...((r.distPct != null || r.schemePct > 0) ? { columnValues: { ...(r.distPct != null ? { [DIST_COLUMN]: String(r.distPct) } : {}), ...(r.schemePct > 0 ? { [SCHEME_COLUMN]: String(r.schemePct) } : {}) } } : {}),
  })));
}

const IMPORT_FIELDS = ['sheet', 'section', 'code', 'name', 'unit', 'gst_pct', 'cost', 'landing', 'fixed', 'rlp', 'discount_pct', 'planned', 'notes'];
const MONEY = ['cost', 'landing', 'fixed', 'rlp', 'planned'];

function pairRows(incoming, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  const byCodeName = new Map(); const bySheetName = new Map(); const byCode = new Map(); const byName = new Map();
  const push = (m, k, p) => { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(p); };
  for (const p of products) {
    push(byCodeName, p.code ? `${p.code.toUpperCase()}|${nameKey(p.name)}` : '', p);
    push(bySheetName, `${nameKey(p.sheet)}|${nameKey(p.section)}|${nameKey(p.name)}`, p);
    push(byCode, p.code ? p.code.toUpperCase() : '', p);
    push(byName, nameKey(p.name), p);
  }
  const incomingCodes = new Map();
  for (const r of incoming) if (r.code) incomingCodes.set(r.code.toUpperCase(), (incomingCodes.get(r.code.toUpperCase()) || 0) + 1);
  const taken = new Set();
  const free = (list) => (list || []).filter((p) => !taken.has(p.id));
  return incoming.map((r) => {
    let hit = null;
    if (r.id && byId.has(r.id) && !taken.has(r.id)) hit = byId.get(r.id);
    const code = (r.code || '').toUpperCase();
    if (!hit && code) { const c = free(byCodeName.get(`${code}|${nameKey(r.name)}`)); if (c.length) hit = c[0]; }
    if (!hit) {
      const c = free(bySheetName.get(`${nameKey(r.sheet)}|${nameKey(r.section)}|${nameKey(r.name)}`));
      const sameCode = c.filter((p) => (p.code || '').toUpperCase() === code);
      if (sameCode.length) hit = sameCode[0];
      else if (c.length === 1 && !code) hit = c[0];
    }
    if (!hit && code && incomingCodes.get(code) === 1) { const c = free(byCode.get(code)); if (c.length === 1) hit = c[0]; }
    if (!hit && !code) { const c = free(byName.get(nameKey(r.name))); if (c.length === 1 && c[0].sheet === r.sheet) hit = c[0]; }
    if (hit) taken.add(hit.id);
    return { row: r, product: hit };
  });
}

function diffFields(row, product) {
  const changes = [];
  for (const f of IMPORT_FIELDS) {
    if (row[f] === undefined || row[f] === null || row[f] === '') {
      continue;
    }
    const a = product[f]; const b = row[f];
    const same = MONEY.includes(f) || f === 'gst_pct' || f === 'discount_pct' ? Math.abs((Number(a) || 0) - Number(b)) < 0.005 && a != null : String(a ?? '') === String(b);
    if (!same) changes.push({ field: f, old: a, new: b });
  }
  return changes;
}

export function previewImport(buffer, { mode = 'update', sheets, skipBlocks, overrides } = {}) {
  const file = readImportFile(buffer, overrides);
  return previewRows(pickRows(file, { sheets, skipBlocks }), file, { mode, sheets });
}

export function previewRows(incoming, file, { mode = 'update', sheets } = {}) {
  const products = Store.listProducts();
  const pairs = pairRows(incoming, products);
  const added = []; const updated = []; let unchanged = 0; const bigMoves = [];
  for (const { row, product } of pairs) {
    if (!product) { added.push(row); continue; }
    const changes = diffFields(row, product);
    if (!changes.length) { unchanged++; continue; }
    updated.push({ id: product.id, name: product.name, sheet: product.sheet, code: product.code, changes });
    const rlp = changes.find((c) => c.field === 'rlp');
    if (rlp && rlp.old > 0 && Math.abs(rlp.new / rlp.old - 1) >= 0.15) bigMoves.push({ id: product.id, name: product.name, code: product.code, old: rlp.old, new: rlp.new });
  }
  const pairedIds = new Set(pairs.filter((x) => x.product).map((x) => x.product.id));
  const notInFile = products.filter((p) => !pairedIds.has(p.id) && (!sheets || sheets.includes(p.sheet) || mode === 'replace'));
  const issues = incoming.filter((r) => r.issues?.length).map((r) => ({ sheet: r.sheet, row: r.sourceRow, code: r.code, name: r.name, issues: r.issues }));
  return {
    format: file.format,
    sheets: file.sheets.map((s) => ({
      name: s.name, isPriceSheet: s.isPriceSheet,
      products: file.format === 'flat' ? file.rows.filter((r) => r.sheet === s.name).length : s.blocks.reduce((n, b) => n + b.rows.length, 0),
      blocks: (s.blocks || []).map((b) => ({ id: b.id, title: b.title, headerRow: b.headerRow, rows: b.rows.length, skipped: b.skipped, columns: b.columns, options: b.options, chosen: b.chosen,
        sample: b.rows.slice(0, 3).map((r) => ({ code: r.code, name: r.name, cost: r.cost, landing: r.landing, fixed: r.fixed, rlp: r.rlp, discount: r.discount, dealer: r.dealer, selling: r.selling, used: r.used, issues: r.issues })) })),
    })),
    counts: { incoming: incoming.length, added: added.length, updated: updated.length, unchanged, removed: mode === 'replace' ? notInFile.length : 0, notInFile: notInFile.length },
    added: added.slice(0, 300).map((r) => ({ sheet: r.sheet, section: r.section, code: r.code, name: r.name, rlp: r.rlp, landing: r.landing })),
    updated: updated.slice(0, 300),
    removed: mode === 'replace' ? notInFile.slice(0, 300).map((p) => ({ id: p.id, sheet: p.sheet, code: p.code, name: p.name })) : [],
    notInFile: notInFile.length,
    bigMoves: bigMoves.slice(0, 100),
    issues: issues.slice(0, 400),
    issueCount: issues.length,
  };
}

export function applyImport(buffer, { mode = 'update', sheets, skipBlocks, overrides, filename, by } = {}) {
  const file = readImportFile(buffer, overrides);
  return applyRows(pickRows(file, { sheets, skipBlocks }), { mode, filename, by });
}

export function applyRows(incoming, { mode = 'update', filename, by } = {}) {
  if (!['update', 'replace'].includes(mode)) throw new Error('Pick Update or Replace.');
  if (!incoming.length) throw new Error('Nothing to import: no product rows were found in the chosen sheets.');
  const batch = Store.newBatch();
  const backup = Store.snapshot();
  const label = `${mode === 'replace' ? 'Replaced the book from' : 'Updated from'} ${filename || 'a file'}`;
  const lists = Store.listLists();
  const listByName = new Map(lists.map((l) => [nameKey(l.name), l]));
  const columns = Store.listColumns();
  const colByLabel = new Map(columns.map((c) => [nameKey(c.label), c]));
  const summary = { added: 0, updated: 0, unchanged: 0, removed: 0, listPrices: 0 };
  Store.runInTransaction(() => {
    const products = Store.listProducts();
    const pairs = pairRows(incoming, products);
    const lastSort = new Map();
    let order = 0;
    for (const { row, product } of pairs) {
      order++;
      let id = product?.id;
      const sheet = row.sheet || 'General';
      if (!product) {
        const after = lastSort.get(sheet);
        const sort = mode === 'replace' ? order : (after != null ? after + 0.001 : Store.nextSort(sheet));
        id = Store.insertProduct({ ...row, sort_no: sort, source: row.source || '' }, { by, batch, label });
        lastSort.set(sheet, sort);
        summary.added++;
      } else {
        if (mode === 'replace') Store.setSort(product.id, order);
        const moved = mode === 'update' && row.sheet && row.sheet !== product.sheet;
        if (moved) { // it joins this sheet in the order of the file
          const after = lastSort.get(sheet);
          const sort = after != null ? after + 0.001 : Store.nextSort(sheet);
          Store.setSort(product.id, sort);
          lastSort.set(sheet, sort);
        } else lastSort.set(sheet, mode === 'replace' ? order : product.sort_no);
        const changes = diffFields(row, product);
        const real = changes.map((c) => ({ productId: product.id, field: c.field, value: c.new }));
        if (real.length) {
          Store.applyEdits(real, { by, label, batch });
          summary.updated++;
        } else summary.unchanged++;
      }
      for (const [listName, price] of Object.entries(row.listPrices || {})) {
        const l = listByName.get(nameKey(listName));
        if (!l || price == null) continue;
        const key = (t) => !(t.product_id === id && t.list_id === l.id);
        const ruled = makePricer(lists, Store.listPrices().filter(key))(Store.getProduct(id), l.id).price;
        const isTyped = Store.listPrices().some((t) => !key(t));
        if (ruled != null && Math.abs(ruled - price) < 0.006) {
          if (isTyped) Store.applyEdits([{ productId: id, field: `list:${l.id}`, value: '' }], { by, label, batch });
          continue;
        }
        Store.applyEdits([{ productId: id, field: `list:${l.id}`, value: price }], { by, label, batch });
        summary.listPrices++;
      }
      for (const [colLabel, value] of Object.entries(row.columnValues || {})) {
        let c = colByLabel.get(nameKey(colLabel));
        if (!c && value) { const cid = Store.addColumn({ label: colLabel, kind: NUMBER_COLUMNS.has(colLabel) ? 'number' : 'text' }, { by }); c = { id: cid, label: colLabel }; colByLabel.set(nameKey(colLabel), c); }
        if (c) Store.applyEdits([{ productId: id, field: `col:${c.id}`, value }], { by, label, batch });
      }
    }
    if (mode === 'replace') {
      const pairedIds = new Set(pairs.filter((x) => x.product).map((x) => x.product.id));
      const gone = products.filter((p) => !pairedIds.has(p.id));
      if (gone.length) { Store.removeProducts(gone.map((p) => p.id), { by, batch, label }); summary.removed = gone.length; }
    }
  });
  Store.logHistory({ by, batch, label, field: '__import', old: null, new: JSON.stringify(summary) });
  Store.recordImport({ by, filename, mode, batch, summary, backup });
  return { ok: true, batch, summary };
}


function mainLinkIndex() {
  const exact = new Map(); const byFirm = new Map();
  for (const l of Store.listMainLinks()) {
    exact.set(`${l.firm}\u001f${l.tally_name}`, l);
    const k = `${firmCore(l.firm)}\u001f${l.tally_name}`;
    if (!byFirm.has(k)) byFirm.set(k, l);
  }
  return { get: (book, item) => exact.get(`${book}\u001f${item}`) || byFirm.get(`${firmCore(book)}\u001f${item}`) || null };
}

export function bookUntil(used) {
  const windows = bookWindows(used.map((wh) => ({ name: wh.name, first: wh.voucherMinDate })));
  return new Map(used.map((wh) => [wh.name, windows.get(wh.name)?.to || '99991231']));
}

export function booksInUse() {
  const all = allWarehouses();
  const chosen = Store.getSetting('companies', null);
  const chosenCores = new Set((Array.isArray(chosen) ? chosen : []).map((n) => firmCore(n)));
  const wanted = (name) => (/testing/i.test(name)
    ? Array.isArray(chosen) && chosen.includes(name)
    : (!Array.isArray(chosen) || !chosen.length || chosen.includes(name) || chosenCores.has(firmCore(name))));
  const use = all.filter((w) => wanted(w.name));
  const loading = [];
  let companies = [];
  try { companies = listCompanies()?.companies || []; } catch { companies = []; }
  for (const c of companies) {
    if (use.some((w) => w.name === c.name) || !wanted(c.name)) continue;
    try { use.push(getWarehouse(c.key)); } catch { loading.push(c.name); }
  }
  return { all: use.map((w) => ({ name: w.name, core: firmCore(w.name), used: true, from: w.voucherMinDate, to: w.voucherMaxDate })), used: use, loading };
}


const leadingCode = (name) => { const m = /^\s*([A-Z]{2,5}-?\d{2,6}|\d{4,6})\b/i.exec(String(name || '')); return m ? m[1].toUpperCase() : ''; };
const tokens = (s) => new Set(nameKey(s).split(' ').filter((t) => t && t.length > 1 && !['led', 'watt', 'w'].includes(t) && !(profile().brand.mode === 'match' && mentionsOwnBrand(t))));
function similarity(a, b) {
  const A = tokens(a); const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let hit = 0; for (const t of A) if (B.has(t)) hit++;
  return hit / Math.min(A.size, B.size);
}
const packOf = (tallyName) => { const m = /\((\d{1,4})\)\s*$/.exec(String(tallyName || '')); const n = m ? Number(m[1]) : 1; return n >= 2 ? n : 1; };

const metres = (name) => { const m = /(\d{2,4})\s*(?:mtr|mtrs|metre|meter|m)\b/i.exec(String(name || '')); return m ? Number(m[1]) : null; };
const PACKS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 24, 25, 30, 36, 40, 48, 50, 60, 90, 100, 120, 180, 200, 250, 270, 300, 500, 1000];
const snap = (x) => PACKS.reduce((best, p) => (Math.abs(Math.log(p / x)) < Math.abs(Math.log(best / x)) ? p : best), PACKS[0]);
function packFromRates(billedRate, dealerEx) {
  if (!(billedRate > 0) || !(dealerEx > 0)) return null;
  const ratio = billedRate / dealerEx;
  if (ratio >= 0.45 && ratio <= 2.2) return 1;
  if (ratio > 1.6) { const p = snap(ratio); return Math.abs(Math.log(p / ratio)) < 0.35 ? p : null; }
  const k = snap(1 / ratio);
  return Math.abs(Math.log(k * ratio)) < 0.35 ? 1 / k : null;
}
function medianSaleRates(used, isOwn) {
  const since = ymdDaysAgo(365);
  const rates = new Map();
  for (const wh of used) for (const it of wh.items) {
    if (it.cls !== 'SALES' || it.date < since || isOwn(it.party)) continue;
    const q = Math.abs(it.qty || 0); if (!(q > 0) || !(it.mag > 0)) continue;
    const k = `${wh.name}\u001f${it.name}`;
    if (!rates.has(k)) rates.set(k, []);
    rates.get(k).push(it.mag / q);
  }
  const out = new Map();
  for (const [k, v] of rates) { v.sort((a, b) => a - b); out.set(k, v[Math.floor(v.length / 2)]); }
  return out;
}

export function autoLink() {
  const products = Store.listProducts();
  const byCode = new Map();
  for (const p of products) if (p.code) { const k = p.code.toUpperCase(); if (!byCode.has(k)) byCode.set(k, []); byCode.get(k).push(p); }
  const links = [];
  const { used } = booksInUse();
  const billed = medianSaleRates(used, interCompanyTest());
  const lists = Store.listLists();
  const dealerList = lists.find((l) => l.base === 'rlp' && l.use_product_discount);
  const pricer = makePricer(lists, Store.listPrices());
  for (const wh of used) {
    for (const meta of wh.itemMeta.values()) {
      const tallyName = meta.name;
      const code = leadingCode(tallyName);
      const cands = code ? byCode.get(code) : null;
      if (!cands?.length) continue;
      let pick = cands[0]; let method = 'code';
      if (cands.length > 1) {
        const ranked = cands.map((p) => ({ p, s: similarity(`${p.section} ${p.name}`, tallyName) })).sort((a, b) => b.s - a.s);
        if (ranked[0].s === ranked[1].s) continue; 
        pick = ranked[0].p; method = 'code+name';
      }
      let pack = packOf(tallyName);
      const lenT = metres(tallyName); const lenB = metres(pick.name);
      const ratePack = () => {
        if (!dealerList) return null;
        const dealer = pricer(pick, dealerList.id).price;
        return packFromRates(billed.get(`${wh.name}\u001f${tallyName}`), dealer != null ? withoutGst(dealer, gstOf(pick, wh, tallyName)) : null);
      };
      if (pack > 1) method += '+pack';
      else if (sellsByMetre({ unit: meta.unit, name: tallyName }) && !bookPricesPerMetre(pick)) { pack = metrePack(pick, ratePack()); method += '+metre-pack'; }
      else if (lenT && lenB && lenT !== lenB) { pack = Math.round((lenT / lenB) * 1e6) / 1e6; method += '+length-pack'; }
      else {
        const fromRates = ratePack();
        if (fromRates != null && fromRates !== 1) { pack = Math.round(fromRates * 1e6) / 1e6; method += '+rate-pack'; }
      }
      links.push({ firm: wh.name, tallyName, productId: pick.id, pack, method });
    }
  }
  const saved = Store.saveAutoLinks(links);
  return { ok: true, found: links.length, saved };
}

/** Our own goods: the brand in Settings, or a product marked as ours by hand in Product Intelligence. */
const isOurs = (wh, it, marks) => isAvatarItem(it) || marks.has(wh.firm || wh.name, { name: it.name, brand: it.rootStockGroup });

function salesByItem(used, since) {
  const out = new Map();
  const marks = ownMarks();
  for (const wh of used) for (const it of wh.items) {
    if (it.cls !== 'SALES' || it.date < since) continue;
    const k = `${wh.name}\u001f${it.name}`;
    const prev = out.get(k) || { firm: wh.name, tallyName: it.name, value: 0, qty: 0, group: it.directStockGroup,
      avatar: isOurs(wh, it, marks) };
    prev.value += it.mag; prev.qty += saleQty(it);
    out.set(k, prev);
  }
  return out;
}

const ymdDaysAgo = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10).replace(/-/g, '');

export function linkReport() {
  const { used, all } = booksInUse();
  const products = Store.listProducts();
  const links = Store.listLiveLinks();
  const linked = new Set(links.map((l) => `${l.firm}\u001f${l.tally_name}`));
  const productLinks = new Map();
  for (const l of links) productLinks.set(l.product_id, (productLinks.get(l.product_id) || 0) + 1);
  const sales = salesByItem(used, ymdDaysAgo(365));
  const missing = [...sales.values()].filter((s) => !linked.has(`${s.firm}\u001f${s.tallyName}`) && s.value > 0).sort((a, b) => b.value - a.value);
  const notInBook = [...missing.filter((s) => s.avatar).slice(0, 600), ...missing.filter((s) => !s.avatar).slice(0, 200)]
    .map((s) => ({ ...s, value: r2(s.value), qty: r2(s.qty), code: leadingCode(s.tallyName) }));
  const unlinked = products.filter((p) => !productLinks.get(p.id)).map((p) => ({ id: p.id, sheet: p.sheet, section: p.section, code: p.code, name: p.name }));
  const billed = medianSaleRates(used, interCompanyTest());
  const lists = Store.listLists();
  const dealerList = lists.find((l) => l.base === 'rlp' && l.use_product_discount);
  const pricer = makePricer(lists, Store.listPrices());
  const byId = new Map(products.map((p) => [p.id, p]));
  const unitOf = new Map();
  for (const wh of used) for (const meta of wh.itemMeta.values()) unitOf.set(`${wh.name}\u001f${meta.name}`, meta.unit);
  const packNow = (l) => effectivePack(l, { unit: unitOf.get(`${l.firm}\u001f${l.tally_name}`), name: l.tally_name }, byId.get(l.product_id));
  const toCheck = links.filter((l) => !l.confirmed && (l.method.includes('pack') || l.method.includes('name') || packNow(l) !== (Number(l.pack) || 1))).map((l) => {
    const p = byId.get(l.product_id);
    const s = sales.get(`${l.firm}\u001f${l.tally_name}`);
    const dealer = p && dealerList ? pricer(p, dealerList.id).price : null;
    return {
      firm: l.firm, tallyName: l.tally_name, pack: packNow(l), method: l.method, productId: l.product_id,
      productName: p ? `${p.code} ${p.name}`.trim() : '?', sheet: p?.sheet, value: r2(s?.value || 0),
      billedRate: r2(billed.get(`${l.firm}\u001f${l.tally_name}`) ?? null),
      bookDealerEx: dealer != null ? r2(withoutGst(dealer, itemGstRate(l.tally_name, { firm: l.firm, sheetPct: p.gst_pct }))) : null,
    };
  }).sort((a, b) => b.value - a.value);
  const tallyItems = [];
  for (const wh of used) for (const meta of wh.itemMeta.values()) tallyItems.push({ firm: wh.name, tallyName: meta.name, group: meta.directStockGroup });
  return {
    books: all,
    counts: { products: products.length, linkedProducts: productLinks.size, unlinked: unlinked.length, links: links.length, toCheck: toCheck.length, notInBook: notInBook.length },
    unlinked: unlinked.slice(0, 500), toCheck: toCheck.slice(0, 300), notInBook,
    tallyItemCount: tallyItems.length,
  };
}

/** Puts the items already in Tally into the book: our own brand, or every item when no own brand is set. Prices stay for the user to fill. */
export function addFromTally({ by } = {}) {
  const { used } = booksInUse();
  const isOwn = interCompanyTest();
  const marks = ownMarks();
  const have = new Set(Store.listLiveLinks().map((l) => `${firmCore(l.firm)}\u001f${normName(l.tally_name)}`));
  const known = new Set(Store.listProducts().map((p) => normName(`${p.code} ${p.name}`)));
  const boughtAt = purchaseCosts(used, isOwn, ymdDaysAgo(0));
  const rows = new Map();
  for (const wh of used) for (const meta of wh.itemMeta.values()) {
    const k = normName(meta.name);
    if (!k || rows.has(k) || known.has(k) || have.has(`${firmCore(wh.name)}\u001f${k}`)) continue;
    if (hasOwnBrand() && !isOurs(wh, meta, marks)) continue;
    const code = leadingCode(meta.name);
    const plain = code ? meta.name.replace(/^\s*\S+\s+/, '').trim() || meta.name : meta.name;
    rows.set(k, { sheet: meta.rootStockGroup && meta.rootStockGroup !== '(Ungrouped)' ? meta.rootStockGroup : 'General', section: meta.directStockGroup || '', code, name: plain, unit: meta.unit || '',
      gst_pct: itemGstRate(meta.name, { firm: wh.name, sheetPct: 18 }).rate, cost: r2(boughtAt(meta.name)) || undefined, source: 'Tally' });
  }
  if (!rows.size) throw new Error(!used.length ? 'No Tally books could be read yet.'
    : known.size ? 'Every Tally item is already in the price book, or none is of your own brand (Settings > Company).'
      : hasOwnBrand() ? `No Tally item is of your own brand (${ownBrandName()}). Check the own brand in Settings > Company.` : 'There are no items in Tally yet.');
  const out = Store.addProducts([...rows.values()], { by });
  return { ...out, added: rows.size, links: autoLink() };
}

export function searchTallyItems(q, limit = 40) {
  const { used } = booksInUse();
  const terms = nameKey(q).split(' ').filter(Boolean);
  if (!terms.length) return [];
  const out = [];
  for (const wh of used) for (const meta of wh.itemMeta.values()) {
    const n = nameKey(meta.name);
    if (terms.every((t) => n.includes(t))) out.push({ firm: wh.name, tallyName: meta.name, group: meta.directStockGroup });
    if (out.length >= limit) return out;
  }
  return out;
}


function ym(d) { return `${d.slice(0, 4)}-${d.slice(4, 6)}`; }

function purchaseCosts(used, isOwn, toD) {
  const since = String(Number(toD.slice(0, 4)) - 1) + toD.slice(4);
  const byName = new Map(); const byCode = new Map();
  for (const wh of used) {
    const sold = new Map(); const bought = new Map();
    for (const it of wh.items) { const m = it.cls === 'SALES' ? sold : it.cls === 'PURCHASE' ? bought : null; if (m) m.set(it.party, (m.get(it.party) || 0) + Math.abs(it.mag || 0)); }
    const ledgerOf = ledgerFinder(wh);
    for (const it of wh.items) {
    if (it.cls !== 'PURCHASE' || it.date > toD || isOwn(it.party)) continue;
    if (isCustomerParty(it.party, sold.get(it.party) || 0, bought.get(it.party) || 0, ledgerOf(it.party))) continue;
    const qty = Math.abs(it.qty || 0); const amt = Math.abs(it.mag || 0);
    if (!(qty > 0) || !(amt > 0)) continue;
    const k = normName(it.name);
    const x = byName.get(k) || { amt: 0, qty: 0, lastDate: '', lastRate: 0, bills: [] };
    x.bills.push([it.date, amt, qty, it.party, wh.name]);
    if (it.date >= since) { x.amt += amt; x.qty += qty; }
    if (it.date >= x.lastDate) { x.lastDate = it.date; x.lastRate = amt / qty; }
    byName.set(k, x);
    const code = leadingCode(it.name);
    if (code && code.length >= 5) { if (!byCode.has(code)) byCode.set(code, new Set()); byCode.get(code).add(k); }
    }
  }
  for (const x of byName.values()) x.bills.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const rateOn = (x, date) => {
    const b = x.bills;
    let i = -1; for (let j = 0; j < b.length && b[j][0] <= date; j++) i = j;
    const day = i >= 0 ? b[i][0] : b[0][0];
    let a = 0; let q = 0; for (const r of b) if (r[0] === day) { a += r[1]; q += r[2]; }
    return q > 0 ? a / q : x.lastRate;
  };
  const rate = (x, date) => (date && x.bills.length ? rateOn(x, String(date)) : x.lastRate || (x.qty > 0 ? x.amt / x.qty : 0));
  const find = (itemName) => {
    const x = byName.get(normName(itemName));
    if (x) return x;
    const code = leadingCode(itemName);
    const names = code ? byCode.get(code) : null;
    return names?.size === 1 ? byName.get([...names][0]) : null;
  };
  const at = (itemName, date = null) => { const x = find(itemName); return x ? rate(x, date) : null; };
  at.bills = (itemName) => find(itemName)?.bills || [];
  return at;
}

const FREIGHT_WORD = /freight|cartage|carriage|hamali/i;
const INWARD = /purchase|inward/i; const OUTWARD = /sales|outward|office|tempo|local/i;
const ymdDash = (d) => (d && d.length === 8 ? d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) : d);
export function inwardCosts(used, { fromD, toD, untilOf = bookUntil(used) } = {}) {
  const isOwn = interCompanyTest();
  const firms = new Map();
  const firmOf = (core) => { let f = firms.get(core); if (!f) firms.set(core, f = { core, label: firmLabel(core), purchases: 0, freight: 0, byBrand: new Map(), ledgers: new Map(), mixed: new Map(), credits: new Map(), creditTotal: 0 }); return f; };
  const seenBill = new Set(); const seenFreight = new Set();
  for (const wh of used) {
    const core = firmCore(wh.name); const f = firmOf(core);
    const until = untilOf.get(wh.name) || '99991231';
    const sold = new Map(); const bought = new Map();
    for (const it of wh.items) { const m = it.cls === 'SALES' ? sold : it.cls === 'PURCHASE' ? bought : null; if (m) m.set(it.party, (m.get(it.party) || 0) + Math.abs(it.mag || 0)); }
    const ledgerOf = ledgerFinder(wh);
    for (const it of wh.items) {
      if (it.cls !== 'PURCHASE' || it.date < fromD || it.date > toD || it.date > until || isOwn(it.party)) continue;
      if (isCustomerParty(it.party, sold.get(it.party) || 0, bought.get(it.party) || 0, ledgerOf(it.party))) continue;
      const k = [core, it.date, it.voucherNo, normName(it.party), normName(it.name), it.mag].join('|');
      if (seenBill.has(k)) continue; seenBill.add(k);
      const v = Math.abs(it.mag || 0); const b = brandOf(it);
      f.purchases += v; f.byBrand.set(b, (f.byBrand.get(b) || 0) + v);
    }
    const vById = new Map(); for (const v of wh.vouchers || []) vById.set(v.id, v);
    const indirect = bookIndirect(wh).groups;
    for (const e of wh.ledgerEntries || []) {
      if (e.postsToLedger === false || !FREIGHT_WORD.test(e.ledger || '')) continue;
      const v = vById.get(e.voucherId);
      if (!v || v.date < fromD || v.date > toD || v.date > until || e.ledger === v.party) continue;
      const l = ledgerOf(e.ledger); if (l && (l.isSupplier || l.isCustomer)) continue; 
      const onBill = v.cls === 'PURCHASE';
      const named = INWARD.test(e.ledger) && !OUTWARD.test(e.ledger);
      const amt = -(Number(e.amount) || 0); 
      if (!onBill && !named) { if (INWARD.test(e.ledger)) f.mixed.set(e.ledger, (f.mixed.get(e.ledger) || 0) + amt); continue; }
      const k = [core, v.date, v.no || v.voucherNo || v.id, normName(e.ledger), e.amount].join('|');
      if (seenFreight.has(k)) continue; seenFreight.add(k);
      f.freight += amt;
      const row = f.ledgers.get(e.ledger) || { ledger: e.ledger, amount: 0, inRunningCosts: indirect.has(e.ledger) };
      row.amount += amt; f.ledgers.set(e.ledger, row);
    }
  }
  for (const f of firms.values()) {
    const sc = schemeCredits(used, { fromD, toD, firm: f.core });
    for (const b of sc.byBrand) f.credits.set(b.brand, b.amount);
    f.creditTotal = sc.total;
  }
  const pctOf = (a, b) => (b > 0 ? a / b : 0);
  return {
    firms,
    freightPct: (core) => { const f = firms.get(core); return f ? Math.min(Math.max(pctOf(f.freight, f.purchases), 0), 0.15) : 0; },
    creditPct: (core, brand) => { const f = firms.get(core); if (!f) return 0; return Math.min(Math.max(pctOf(f.credits.get(brand) || 0, f.byBrand.get(brand) || 0), 0), 0.3); },
    summary: () => [...firms.values()].map((f) => ({
      firm: f.core, label: f.label, purchases: r2(f.purchases), freight: r2(f.freight), freightPct: f.purchases > 0 ? r2((f.freight / f.purchases) * 100) : null,
      freightLedgers: [...f.ledgers.values()].map((x) => ({ ...x, amount: r2(x.amount) })).sort((a, b) => b.amount - a.amount),
      mixedLedgers: [...f.mixed].map(([ledger, amount]) => ({ ledger, amount: r2(amount) })).filter((x) => Math.abs(x.amount) >= 1),
      credits: r2(f.creditTotal),
      creditByBrand: [...f.credits].map(([brand, amount]) => ({ brand, amount: r2(amount), bought: r2(f.byBrand.get(brand) || 0), pct: f.byBrand.get(brand) > 0 ? r2((amount / f.byBrand.get(brand)) * 100) : null })).sort((a, b) => b.amount - a.amount),
    })),
  };
}

export function itemCoster(used, toD) {
  const isOwn = interCompanyTest();
  const products = new Map(productsForCost().map((p) => [p.id, p]));
  const links = mainLinkIndex();
  let bought = null; 
  const productOf = (book, name) => { const link = links.get(book, name); return link ? { link, p: products.get(link.product_id) || null } : null; };
  const gstSeen = new Map();
  const gstMemo = (book, name, p) => { const k = `${book}|${name}`; if (!gstSeen.has(k)) gstSeen.set(k, itemGstRate(name, { firm: book, sheetPct: p.gst_pct })); return gstSeen.get(k); };
  const cost = (book, it) => {
    const hit = productOf(book, it.name);
    const tc = hit?.p ? totalCost(hit.p) : null;
    if (hit?.p && tc > 0) return { unit: costExGst(hit.p, gstMemo(book, it.name, hit.p)) * effectivePack(hit.link, it, hit.p), source: 'book', linked: true };
    bought ||= purchaseCosts(used, isOwn, String(toD || '99991231'));
    const unit = bought(it.name, it.date);
    return unit != null && unit > 0 ? { unit, source: 'purchase', linked: !!hit?.p } : null;
  };
  cost.linked = (book, name) => !!productOf(book, name)?.p;
  return cost;
}

export function margins(opts) {
  const steps = marginSteps(opts);
  for (;;) { const s = steps.next(); if (s.done) return s.value; }
}
export async function marginsInTurns(opts, { holdMs = 60 } = {}) {
  const steps = marginSteps(opts);
  let since = performance.now();
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
    if (performance.now() - since >= holdMs) { await new Promise((r) => setImmediate(r)); since = performance.now(); }
  }
}
function* marginSteps({ from, to, firm = 'all', listId, traded = false, brand = null, onLine = null, drill = null } = {}) {
  firm = priceFirm(firm);
  const fromD = String(from || ymdDaysAgo(90)).replace(/-/g, '');
  const toD = String(to || ymdDaysAgo(0)).replace(/-/g, '');
  const { used, loading } = booksInUse();
  const untilOf = bookUntil(used);
  const isOwn = interCompanyTest();
  const products = new Map(productsForCost().map((p) => [p.id, p]));
  const links = mainLinkIndex();
  const lists = Store.listLists();
  const dealerList = lists.find((l) => l.id === Number(listId)) || lists.find((l) => l.base === 'rlp' && l.use_product_discount) || lists[0];
  const pricer = makePricer(lists, Store.listPrices());
  yield;
  const boughtAt = purchaseCosts(used, isOwn, toD);
  yield;
  const rateFrom = (() => { const d = new Date(Date.UTC(+toD.slice(0, 4) - 1, +toD.slice(4, 6) - 1, +toD.slice(6, 8) + 1)); const y = d.toISOString().slice(0, 10).replace(/-/g, ''); return y < fromD ? y : fromD; })();
  const extra = inwardCosts(used, { fromD: rateFrom, toD, untilOf });
  yield;
  const drillMonths = new Map(); const drillItems = new Set();

  const seen = new Map();
  const blank = () => ({ sales: 0, cost: 0, qty: 0, lines: 0, coveredSales: 0, uncoveredSales: 0, unitMismatchSales: 0, listValue: 0, listSales: 0, cmpSales: 0, cmpBill: 0, cmpSheet: 0, cmpList: 0, billSales: 0, baseCost: 0, freight: 0, credit: 0 });
  const total = blank(); const otherBrands = blank();
  const ownSet = hasOwnBrand();
  const marks = ownMarks();
  const byFirm = new Map(); const bySheet = new Map(); const bySection = new Map(); const byProduct = new Map();
  const bySalesman = new Map(); const byMonth = new Map(); const byParty = new Map();
  const excluded = new Map(); const uncovered = new Map(); const bySource = new Map();
  const add = (map, key, extra, fn) => { if (!map.has(key)) map.set(key, { key, ...extra, ...blank() }); fn(map.get(key)); };

  for (const wh of used) {
    const core = firmCore(wh.name);
    if (firm !== 'all' && core !== firm) continue;
    const isSupplier = supplierTest(wh);
    let line = 0;
    for (const it of wh.items) {
      if (++line % 500 === 0) yield;
      if (it.cls !== 'SALES' && it.cls !== 'CREDIT_NOTE') continue;
      if (isSupplier(it.party)) continue;
      if (it.date < fromD || it.date > toD) continue;
      if (brand && brandOf(it) !== brand) continue;
      if (it.date > (untilOf.get(wh.name) || '99991231')) continue;
      const dedupe = `${core}|${it.date}|${it.voucherNo}|${normName(it.party)}|${normName(it.name)}|${it.mag}`;
      const firstBook = seen.get(dedupe);
      if (firstBook && firstBook !== wh.name) continue;
      seen.set(dedupe, wh.name);
      const sign = it.cls === 'CREDIT_NOTE' ? -1 : 1;
      const value = sign * it.mag;
      const qty = saleQty(it);
      if (isOwn(it.party)) {
        add(excluded, it.party, { firm: firmLabel(core) }, (x) => { x.sales += value; x.lines++; });
        continue;
      }
      const link = links.get(wh.name, it.name);
      const p = link ? products.get(link.product_id) : null;
      const tc = p ? totalCost(p) : null;
      const avatar = ownSet ? isOurs(wh, it, marks) : !!p; // no own brand set: what is in the price book is ours
      if (!traded && !avatar) continue;
      total.sales += value; total.lines++;
      const salesman = wh.ledgerGroupOf(it.party)?.salesmen || '(No salesman)';
      let unitCost = null; let listValue = 0; let source = null; let sheetUnit = null;
      const pack = p ? effectivePack(link, it, p) : 1;
      const unitQty = p && pack > 0 ? qty * pack : qty;
      if (p && tc > 0) {
        const gst = gstOf(p, wh, it.name);
        sheetUnit = costExGst(p, gst) * pack;
        const dealer = pricer(p, dealerList?.id).price;
        listValue = dealer != null ? withoutGst(dealer, gst) * pack * qty : 0;
      }
      const billUnit = boughtAt(it.name, it.date);
      const billOk = billUnit != null && billUnit > 0 && !(sheetUnit > 0 && (billUnit / sheetUnit > 2.5 || billUnit / sheetUnit < 0.4));
      if (billOk) { unitCost = billUnit; source = 'purchase'; }
      else if (sheetUnit != null) { unitCost = sheetUnit; source = 'book'; }
      let reason = null;
      if (unitCost == null) reason = p ? 'no supplier bill and no cost in the price book' : avatar ? `${ownBrandName()} item that is not in the price book` : 'not in the price book and never bought from outside';
      else if (qty !== 0 && value !== 0) {
        const ratio = unitCost / (value / qty);
        if (ratio > 2.5 || ratio < 0.25) {
          reason = source === 'book'
            ? `units differ: the book’s cost is ₹${r2(unitCost)} a Tally unit, billed at ₹${r2(value / qty)}. Set the pack size on Tally links`
            : `units differ: bought at ₹${r2(unitCost)}, sold at ₹${r2(value / qty)}`;
        }
      }
      if (reason) {
        total.uncoveredSales += value;
        if (reason.startsWith('units differ')) total.unitMismatchSales += value;
        add(uncovered, `${wh.name}\u001f${it.name}`, { firm: wh.name, tallyName: it.name, group: it.directStockGroup, productId: p?.id ?? null, reason }, (x) => { x.sales += value; x.qty += qty; x.lines++; });
        if (onLine) onLine({ book: wh.name, party: it.party, item: it.name, brand: brandOf(it), salesman, path: wh.ledgerGroupOf(it.party)?.path || '', firm: core, date: it.date, value, cost: null, avatar, productId: p?.id ?? null, qty });
        continue;
      }
      const base = unitCost * qty;
      const freight = source === 'purchase' ? base * extra.freightPct(core) : 0;
      const credit = base * extra.creditPct(core, brandOf(it));
      const cost = base + freight - credit;
      if (onLine) onLine({ book: wh.name, party: it.party, item: it.name, brand: brandOf(it), salesman, path: wh.ledgerGroupOf(it.party)?.path || '', firm: core, date: it.date, value, cost, avatar, productId: p?.id ?? null, qty });
      const listSales = listValue ? value : 0;
      const both = source === 'purchase' && sheetUnit != null;
      const cs = both ? value : 0; const cb = both ? cost : 0; const csh = both ? sheetUnit * qty : 0; const cl = both ? listValue : 0;
      const bs = source === 'purchase' ? value : 0;
      const apply = (x) => { x.sales += value; x.cost += cost; x.qty += unitQty; x.lines++; x.coveredSales += value; x.listValue += listValue; x.listSales += listSales; x.cmpSales += cs; x.cmpBill += cb; x.cmpSheet += csh; x.cmpList += cl; x.billSales += bs; x.baseCost += base; x.freight += freight; x.credit += credit; };
      apply(total); total.sales -= value; total.lines--;
      if (!avatar) apply(otherBrands);
      add(bySource, source, { label: source === 'book' ? 'No supplier bill found: the price sheet’s cost used' : 'Cost from the supplier’s bill on or before the sale' }, apply);
      add(byFirm, core, { label: firmLabel(core) }, apply);
      const group = brandOf(it);
      const inBook = p && avatar;
      const sheet = inBook ? p.sheet : `Traded · ${group}`;
      add(bySheet, sheet, { label: sheet, source, own: avatar }, apply);
      if (inBook) add(bySection, `${p.sheet}\u001f${p.section}`, { label: p.section || p.sheet, sheet: p.sheet }, apply);
      else add(bySection, `traded\u001f${it.directStockGroup}`, { label: it.directStockGroup, sheet }, apply);
      if (p) add(byProduct, p.id, { label: `${p.code ? `${p.code} ` : ''}${p.name}`, sheet: p.sheet, section: p.section, productId: p.id, source, unit: p.unit || null }, apply);
      else add(byProduct, `t:${normName(it.name)}`, { label: it.name, sheet, section: it.directStockGroup, source, unitCost: r2(unitCost) }, apply);
      add(bySalesman, salesman, { label: salesman }, apply);
      add(byMonth, ym(it.date), { label: ym(it.date) }, apply);
      add(byParty, it.party, { label: it.party }, apply);
      if (drill) {
        const keyBy = { bySheet: sheet, bySection: inBook ? p.sheet + '\u001f' + p.section : 'traded\u001f' + it.directStockGroup, byProduct: p ? p.id : 't:' + normName(it.name), bySalesman: salesman, byParty: it.party, byFirm: core, byMonth: ym(it.date) };
        if (String(keyBy[drill.by]) === String(drill.key)) {
          add(drillMonths, ym(it.date), { label: ym(it.date) }, apply);
          drillItems.add(it.name);
        }
      }
    }
  }

  yield;
  const finish = (x) => {
    const profit = x.coveredSales - x.cost;
    return {
      ...x, sales: r2(x.sales), cost: r2(x.cost), qty: r2(x.qty), coveredSales: r2(x.coveredSales), uncoveredSales: r2(x.uncoveredSales), unitMismatchSales: r2(x.unitMismatchSales), listValue: r2(x.listValue), listSales: r2(x.listSales),
      profit: r2(profit),
      marginPct: x.coveredSales > 0 ? r2((profit / x.coveredSales) * 100) : null,
      sheetMarginPct: x.cmpList > 0 && x.cmpSheet > 0 ? r2((1 - x.cmpSheet / x.cmpList) * 100) : null,
      billVsSheetPct: x.cmpSheet > 0 ? r2((x.cmpBill / x.cmpSheet - 1) * 100) : null,
      underListPct: x.cmpList > 0 ? r2((1 - x.cmpSales / x.cmpList) * 100) : null,
      billCostPct: x.coveredSales > 0 ? r2((x.billSales / x.coveredSales) * 100) : null,
      cmpSales: r2(x.cmpSales), cmpBill: r2(x.cmpBill), cmpSheet: r2(x.cmpSheet), cmpList: r2(x.cmpList), billSales: r2(x.billSales),
      markupPct: x.cost > 0 ? r2((profit / x.cost) * 100) : null,
      baseCost: r2(x.baseCost), freight: r2(x.freight), credit: r2(x.credit),
      billMarginPct: x.coveredSales > 0 ? r2(((x.coveredSales - x.baseCost) / x.coveredSales) * 100) : null,
      saleRate: x.qty > 0 ? r2(x.coveredSales / x.qty) : null, costRate: x.qty > 0 ? r2(x.cost / x.qty) : null, billRate: x.qty > 0 ? r2(x.baseCost / x.qty) : null,
      listRate: x.qty > 0 && x.listValue > 0 ? r2(x.listValue / x.qty) : null,
      belowListPct: x.listValue > 0 ? r2((1 - x.listSales / x.listValue) * 100) : null,
    };
  };
  const rows = (m, sort = (a, b) => b.coveredSales - a.coveredSales) => [...m.values()].map(finish).sort(sort);
  return {
    period: { from: fromD, to: toD },
    books: used.map((w) => w.name), loading,
    dealerList: dealerList ? { id: dealerList.id, name: dealerList.name } : null,
    total: { ...finish(total), coveragePct: total.sales > 0 ? r2((total.coveredSales / total.sales) * 100) : null },
    otherBrands: traded ? finish(otherBrands) : null,
    bySource: rows(bySource), byFirm: rows(byFirm), bySheet: rows(bySheet), bySection: rows(bySection).slice(0, 200),
    byProduct: rows(byProduct).slice(0, 1000), bySalesman: rows(bySalesman), byParty: rows(byParty).slice(0, 300),
    byMonth: rows(byMonth, (a, b) => a.key.localeCompare(b.key)),
    brand: brand || null,
    schemes: traded ? schemeCredits(used, { fromD, toD, firm, brand }) : null,
    inward: extra.summary().filter((f) => firm === 'all' || f.firm === firm),
    inwardPeriod: { from: ymdDash(rateFrom), to: ymdDash(toD) },
    drill: drill ? {
      by: drill.by, key: drill.key,
      months: rows(drillMonths, (a, b) => a.key.localeCompare(b.key)),
      bills: drill.by === 'byProduct' ? [...drillItems].flatMap((n) => boughtAt.bills(n).map(([date, amount, q, supplier, book]) => ({ item: n, date, supplier, firm: firmLabel(firmCore(book)), qty: r2(q), rate: q > 0 ? r2(amount / q) : null, amount: r2(amount) })))
        .filter((b, i, a) => a.findIndex((c) => c.date === b.date && c.supplier === b.supplier && c.amount === b.amount && c.qty === b.qty && c.firm === b.firm) === i)
        .sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 120) : [],
    } : null,
    excluded: rows(excluded, (a, b) => Math.abs(b.sales) - Math.abs(a.sales)).slice(0, 50),
    uncovered: rows(uncovered).slice(0, 300),
    lossMakers: rows(byProduct).filter((x) => x.profit < 0).sort((a, b) => a.profit - b.profit).slice(0, 100),
    odd: rows(byProduct).filter((x) => x.marginPct != null && (x.marginPct < -25 || x.marginPct > 70)).slice(0, 100),
  };
}

export const brandOf = (it) => (it.rootStockGroup && it.rootStockGroup !== '(Ungrouped)' ? it.rootStockGroup : it.directStockGroup);

const SCHEME_LEDGER = /credit\s*note\s*(of|from)\b/i;
export function schemeCredits(used, { fromD, toD, firm = 'all', brand = null } = {}) {
  const isOwn = interCompanyTest();
  const byBrand = new Map(); const bySupplier = new Map();
  let total = 0;
  for (const wh of used) {
    if (firm !== 'all' && firmCore(wh.name) !== firm) continue;
    const isSup = supplierTest(wh);
    const byV = new Map();
    for (const e of wh.ledgerEntries || []) { if (!byV.has(e.voucherId)) byV.set(e.voucherId, []); byV.get(e.voucherId).push(e); }
    const mix = new Map();
    for (const it of wh.items) {
      if (it.cls !== 'PURCHASE') continue;
      const k = normName(it.party); const inRange = it.date >= fromD && it.date <= toD;
      const m = mix.get(k) || { range: new Map(), ever: new Map() };
      const b = brandOf(it); const v = Math.abs(it.mag || 0);
      m.ever.set(b, (m.ever.get(b) || 0) + v);
      if (inRange) m.range.set(b, (m.range.get(b) || 0) + v);
      mix.set(k, m);
    }
    for (const v of wh.vouchers || []) {
      if (v.date < fromD || v.date > toD || !['JOURNAL', 'DEBIT_NOTE', 'CREDIT_NOTE', 'OTHER'].includes(v.cls)) continue;
      const es = byV.get(v.id) || [];
      const scheme = es.find((e) => SCHEME_LEDGER.test(e.ledger) && !isSup(e.ledger));
      if (!scheme) continue;
      for (const s of es) {
        if (!s.deemedPositive || !isSup(s.ledger) || isOwn(s.ledger)) continue; 
        const amt = Math.abs(s.amount);
        if (!(amt > 0)) continue;
        const m = mix.get(normName(s.ledger));
        const shares = m && [...m.range.values()].some((x) => x > 0) ? m.range : m?.ever;
        const sum = shares ? [...shares.values()].reduce((a, b) => a + b, 0) : 0;
        const split = sum > 0 ? [...shares].map(([b, x]) => [b, (amt * x) / sum]) : [[`(${String(scheme.ledger).replace(SCHEME_LEDGER, '').trim() || 'not known'})`, amt]];
        let mine = 0;
        for (const [b, x] of split) { if (brand && b !== brand) continue; byBrand.set(b, (byBrand.get(b) || 0) + x); mine += x; }
        if (!(mine > 0)) continue;
        total += mine;
        const sk = s.ledger;
        const row = bySupplier.get(sk) || { supplier: sk, ledger: scheme.ledger, amount: 0, vouchers: 0 };
        row.amount += mine; row.vouchers++; bySupplier.set(sk, row);
      }
    }
  }
  return {
    total: r2(total),
    byBrand: [...byBrand].map(([b, amount]) => ({ brand: b, amount: r2(amount) })).filter((x) => x.amount >= 1).sort((a, b) => b.amount - a.amount),
    bySupplier: [...bySupplier.values()].map((x) => ({ ...x, amount: r2(x.amount) })).sort((a, b) => b.amount - a.amount).slice(0, 40),
    note: 'Journals debiting a supplier against a "Credit Note of <brand>" ledger, split across brands by what we bought from that supplier. As booked, before GST.',
  };
}


export const PURCHASE_TOLERANCE_PCT = 2;
export function purchaseStatus(paid, book, tolerancePct = PURCHASE_TOLERANCE_PCT) {
  const diffPct = ((paid - book) / book) * 100;
  if (diffPct > tolerancePct) return { status: 'dearer', diffPct };
  if (diffPct < -tolerancePct) return { status: 'cheaper', diffPct };
  return { status: 'match', diffPct };
}
export function isCustomerParty(party, soldToThem, boughtFromThem, ledger = null) {
  if (/^\s*\d{5}\b/.test(String(party || ''))) return true;
  if (ledger?.isSupplier && !ledger?.isCustomer) return false;
  if (ledger?.isCustomer && !ledger?.isSupplier) return true;
  return soldToThem > boughtFromThem;
}
export function supplierTest(wh) {
  const byName = new Map();
  for (const l of wh.ledgersArr || []) byName.set(normName(l.name), l);
  return (party) => {
    if (/^\s*\d{5}\b/.test(String(party || ''))) return false;
    const l = byName.get(normName(party));
    return !!(l && l.isSupplier && !l.isCustomer);
  };
}
const ledgerFinder = (wh) => { const m = new Map(); for (const l of wh.ledgersArr || []) m.set(normName(l.name), l); return (party) => m.get(normName(party)) || null; };
export function purchaseCheck({ from, to, firm = 'all' } = {}) {
  firm = priceFirm(firm);
  const fromD = String(from || ymdDaysAgo(90)).replace(/-/g, '');
  const toD = String(to || ymdDaysAgo(0)).replace(/-/g, '');
  const { used, loading } = booksInUse();
  const untilOf = bookUntil(used);
  const isOwn = interCompanyTest();
  const products = new Map(productsForCost().map((p) => [p.id, p]));
  const links = mainLinkIndex();
  const seen = new Set();
  const lines = []; const latest = new Map(); const notInBook = new Map(); const unitIssues = [];
  const sum = { lines: 0, paid: 0, book: 0, dearer: 0, cheaper: 0, match: 0, overpaid: 0, saved: 0, notInBookValue: 0, ownLines: 0, customerLines: 0 };
  for (const wh of used) {
    const core = firmCore(wh.name);
    if (firm !== 'all' && core !== firm) continue;
    const sold = new Map(); const bought = new Map();
    for (const it of wh.items) {
      const m = it.cls === 'SALES' ? sold : it.cls === 'PURCHASE' ? bought : null;
      if (m) m.set(it.party, (m.get(it.party) || 0) + Math.abs(it.mag || 0));
    }
    const ledgerOf = ledgerFinder(wh);
    const isCustomer = (party) => isCustomerParty(party, sold.get(party) || 0, bought.get(party) || 0, ledgerOf(party));
    for (const it of wh.items) {
      if (it.cls !== 'PURCHASE' || it.date < fromD || it.date > toD) continue;
      if (it.date > (untilOf.get(wh.name) || '99991231')) continue;
      const key = `${core}|${it.date}|${it.voucherNo}|${normName(it.party)}|${normName(it.name)}|${it.mag}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (isOwn(it.party)) { sum.ownLines++; continue; }
      if (isCustomer(it.party)) { sum.customerLines++; continue; }
      const qty = Math.abs(it.qty || 0); const amt = Math.abs(it.mag || 0);
      if (!(qty > 0) || !(amt > 0)) continue;
      const link = links.get(wh.name, it.name);
      const p = link ? products.get(link.product_id) : null;
      const tc = p ? totalCost(p) : null;
      if (!p || !(tc > 0 || Number(p.cost) > 0)) {
        const x = notInBook.get(it.name) || { name: it.name, group: it.directStockGroup, value: 0, lines: 0 };
        x.value += amt; x.lines++; notInBook.set(it.name, x); sum.notInBookValue += amt;
        continue;
      }
      const pack = effectivePack(link, it, p);
      const bookRate = Number(p.cost) > 0 ? Number(p.cost) * pack : withoutGst(tc, gstOf(p, wh, it.name)) * pack;
      const paidRate = amt / qty;
      const billNo = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(String(it.voucherNo || '')) ? '' : String(it.voucherNo || '');
      const base = { firm: firmLabel(core), date: it.date, voucherNo: billNo, supplier: it.party, item: it.name, product: `${p.code ? `${p.code} ` : ''}${p.name}`, sheet: p.sheet, qty: r2(qty), paidRate: r2(paidRate), bookRate: r2(bookRate) };
      base.productId = p.id; base.pack = Math.round(pack * 10000) / 10000; base.bookCost = Number(p.cost) > 0 ? Number(p.cost) : null;
      const ratio = paidRate / bookRate;
      if (ratio > 2.5 || ratio < 0.25) { unitIssues.push(base); continue; }
      const { status, diffPct } = purchaseStatus(paidRate, bookRate);
      const gap = (paidRate - bookRate) * qty;
      const k = `${core}${normName(it.name)}`;
      const prev = latest.get(k);
      if (!prev || it.date > prev.date || (it.date === prev.date && String(it.voucherNo) > String(prev.voucherNo))) {
        latest.set(k, { ...base, status, diffPct: r2(diffPct), gap: r2(gap), paid: r2(amt), _amt: amt, _book: bookRate * qty, _olderBills: (prev?._olderBills ?? -1) + 1 });
      } else prev._olderBills++;
    }
  }
  for (const l of latest.values()) {
    const { _amt, _book, _olderBills, ...line } = l;
    lines.push({ ...line, olderBills: _olderBills });
    sum.lines++; sum.paid += _amt; sum.book += _book; sum[l.status]++;
    if (l.gap > 0 && l.status === 'dearer') sum.overpaid += l.gap;
    if (l.gap < 0 && l.status === 'cheaper') sum.saved += -l.gap;
  }
  lines.sort((a, b) => b.gap - a.gap);
  return {
    period: { from: fromD, to: toD }, tolerancePct: PURCHASE_TOLERANCE_PCT, books: used.map((w) => w.name), loading,
    total: { ...sum, paid: r2(sum.paid), book: r2(sum.book), overpaid: r2(sum.overpaid), saved: r2(sum.saved), notInBookValue: r2(sum.notInBookValue) },
    lines: lines.slice(0, 2000),
    notInBook: [...notInBook.values()].sort((a, b) => b.value - a.value).slice(0, 200).map((x) => ({ ...x, value: r2(x.value) })),
    unitIssues: unitIssues.slice(0, 200),
  };
}


export function marginLevers({ from, to, firm = 'all', targetMargin } = {}) {
  firm = priceFirm(firm);
  const fromD = String(from || ymdDaysAgo(90)).replace(/-/g, '');
  const toD = String(to || ymdDaysAgo(0)).replace(/-/g, '');
  const asDate = (y) => Date.parse(`${y.slice(0, 4)}-${y.slice(4, 6)}-${y.slice(6, 8)}`);
  const days = Math.max(1, Math.round((asDate(toD) - asDate(fromD)) / 864e5) + 1);
  const yearly = (n) => r2((n * 365) / days);
  const target = Number(targetMargin ?? Store.getSetting('targetMargin', 15)) || 15;
  const { used } = booksInUse();
  const untilOf = bookUntil(used);
  const isOwn = interCompanyTest();
  const products = new Map(productsForCost().map((p) => [p.id, p]));
  const allLinks = Store.listLinks();
  const links = mainLinkIndex();
  const lists = Store.listLists();
  const dealerList = lists.find((l) => l.base === 'rlp' && l.use_product_discount) || lists[0];
  const pricer = makePricer(lists, Store.listPrices());
  const boughtAt = purchaseCosts(used, isOwn, toD);

  const leakBy = { salesman: new Map(), party: new Map(), product: new Map() };
  const perProduct = new Map();
  const freebies = new Map();
  const sectionBuyers = new Map(); const sheetBuyers = new Map();
  const seen = new Map();
  let leakTotal = 0; let freeTotal = 0;
  const add = (map, key, extra, v) => { const x = map.get(key) || { key, ...extra, amount: 0, lines: 0 }; x.amount += v; x.lines++; map.set(key, x); };
  const label = (p) => `${p.code ? `${p.code} ` : ''}${p.name}`;

  for (const wh of used) {
    if (firm !== 'all' && firmCore(wh.name) !== firm) continue;
    const isSupplier = supplierTest(wh);
    for (const it of wh.items) {
      if (it.cls !== 'SALES' || it.date < fromD || it.date > toD || isOwn(it.party) || isSupplier(it.party)) continue;
      if (it.date > (untilOf.get(wh.name) || '99991231')) continue;
      const dk = `${firmCore(wh.name)}|${it.date}|${it.voucherNo}|${normName(it.party)}|${normName(it.name)}|${it.mag}`;
      const first = seen.get(dk); if (first && first !== wh.name) continue; seen.set(dk, wh.name);
      const link = links.get(wh.name, it.name);
      const p = link ? products.get(link.product_id) : null;
      if (!p) continue;
      const tc = totalCost(p); const gst = gstOf(p, wh, it.name); const g = 1 + gst.rate / 100; const pack = effectivePack(link, it, p);
      const qty = saleQty(it) * pack; 
      if (!qty || !(tc > 0)) continue;
      const value = it.mag;
      const realized = value / qty; 
      const sheetUnit = costExGst(p, gst);
      const billUnit = boughtAt(it.name, it.date); 
      const billPerBook = billUnit > 0 ? billUnit / pack : null;
      const unitCost = billPerBook && billPerBook / sheetUnit <= 2.5 && billPerBook / sheetUnit >= 0.4 ? billPerBook : sheetUnit;
      if (realized > 2.5 * unitCost || (realized * 4 < unitCost && value)) continue; 
      const dealer = dealerList ? pricer(p, dealerList.id).price : null;
      const listEx = dealer != null ? dealer / g : null;
      if (listEx && realized < listEx * 0.05) { if (unitCost > listEx) continue; const c = unitCost * qty; freeTotal += c; add(freebies, p.id, { label: label(p), productId: p.id }, c); continue; }
      if (listEx && realized < listEx * 0.995) {
        const leak = (listEx - realized) * qty;
        leakTotal += leak;
        const salesman = wh.ledgerGroupOf(it.party)?.salesmen || '(No salesman)';
        add(leakBy.salesman, salesman, { label: salesman }, leak);
        add(leakBy.party, it.party, { label: it.party, salesman }, leak);
        add(leakBy.product, p.id, { label: label(p), productId: p.id }, leak);
      }
      const x = perProduct.get(p.id) || { p, qty: 0, value: 0, cost: 0, g, listEx };
      x.qty += qty; x.value += value; x.cost += unitCost * qty; perProduct.set(p.id, x);
      const sk = `${p.sheet}\u001f${p.section}`;
      if (!sectionBuyers.has(sk)) sectionBuyers.set(sk, { sheet: p.sheet, section: p.section, buyers: new Set(), value: 0, cost: 0 });
      const sb = sectionBuyers.get(sk); sb.buyers.add(normName(it.party)); sb.value += value; sb.cost += unitCost * qty;
      if (!sheetBuyers.has(p.sheet)) sheetBuyers.set(p.sheet, new Set());
      sheetBuyers.get(p.sheet).add(normName(it.party));
    }
  }

  const top = (map, n = 15) => [...map.values()].map((x) => ({ ...x, amount: r2(x.amount), yearly: yearly(x.amount) })).sort((a, b) => b.amount - a.amount).slice(0, n);
  const levers = [];
  const listName = dealerList?.name || 'Dealer';

  if (leakTotal > 0) levers.push({
    key: 'discounts', title: `Bills went out under the ${listName} list`,
    gain: r2(leakTotal), yearly: yearly(leakTotal),
    how: `Products were billed below the ${listName} price (RLP less the dealer discount). Hold salesmen and the billing desk to the list, or give anything extra as a scheme you choose.`,
    bySalesman: top(leakBy.salesman), byParty: top(leakBy.party), rows: top(leakBy.product),
  });

  const thin = []; let thinGain = 0;
  const thinIds = new Set();
  for (const x of perProduct.values()) {
    const margin = x.value > 0 ? (1 - x.cost / x.value) * 100 : null;
    if (margin == null || margin >= target || x.value < 1000) continue;
    const unitCost = x.cost / x.qty;
    const neededEx = unitCost / (1 - target / 100);
    const atLeast = Math.max(x.value / x.qty, x.listEx || 0);
    if (neededEx <= atLeast * 1.001) continue;
    thinIds.add(x.p.id);
    const gain = (neededEx - atLeast) * x.qty;
    const disc = Number(x.p.discount_pct ?? 39) / 100;
    thinGain += gain;
    const newRlp = r2((neededEx * x.g) / (1 - disc));
    const listOk = x.p.rlp != null && newRlp <= x.p.rlp * 1.005;
    thin.push({ productId: x.p.id, label: label(x.p), sheet: x.p.sheet, section: x.p.section, marginPct: r2(margin), sales: r2(x.value), rlp: x.p.rlp, newRlp: listOk ? null : newRlp, action: listOk ? 'Hold to the list: it already gives the target' : null, amount: r2(gain), yearly: yearly(gain) });
  }
  if (thin.length) levers.push({
    key: 'thin', title: `${thin.length} products make less than ${target}% margin`,
    gain: r2(thinGain), yearly: yearly(thinGain),
    how: `Even billed at the list, these make under ${target}% at what they cost now. The RLP each would need, keeping the dealer discount (the gain counts only what the list itself leaves short). Raise the ones the market allows; for the rest, look at why cost sits so close to price.`,
    rows: thin.sort((a, b) => b.amount - a.amount).slice(0, 40),
  });

  const under = []; let underGain = 0;
  for (const x of perProduct.values()) {
    const dealer = dealerList ? pricer(x.p, dealerList.id).price : null;
    if (thinIds.has(x.p.id)) continue; 
    if (!(x.p.planned > 0) || dealer == null || dealer >= x.p.planned * 0.98 || x.p.planned > dealer * 2) continue;
    const gain = ((x.p.planned - dealer) / x.g) * x.qty;
    underGain += gain;
    under.push({ productId: x.p.id, label: label(x.p), sheet: x.p.sheet, dealer: r2(dealer), planned: x.p.planned, rlp: x.p.rlp, newRlp: r2(x.p.planned / (1 - Number(x.p.discount_pct ?? 39) / 100)), amount: r2(gain), yearly: yearly(gain) });
  }
  if (under.length) levers.push({
    key: 'belowPlan', title: `${under.length} RLPs give the dealer less than your sheet planned`,
    gain: r2(underGain), yearly: yearly(underGain),
    how: 'Your sheet worked out a selling price, but the RLP set gives the dealer price below it. An RLP at the planned price brings the planned margin back.',
    rows: under.sort((a, b) => b.amount - a.amount).slice(0, 40),
  });

  const costUp = []; let costUpLoss = 0;
  for (const x of perProduct.values()) {
    let latest = null;
    for (const l of allLinks) {
      if (l.product_id !== x.p.id) continue;
      if (String(l.method).includes('rate-pack') && !l.confirmed) continue; 
      const r = boughtAt(l.tally_name);
      if (r != null) { const perUnit = r / (Number(l.pack) || 1); if (latest == null || perUnit > latest) latest = perUnit; } 
    }
    if (latest == null || !(x.p.cost > 0) || latest < x.p.cost * 1.05 || latest > x.p.cost * 3) continue;
    const loss = (latest - x.p.cost) * x.qty;
    costUpLoss += loss;
    costUp.push({ productId: x.p.id, label: label(x.p), sheet: x.p.sheet, bookCost: x.p.cost, boughtAt: r2(latest), upPct: r2((latest / x.p.cost - 1) * 100), amount: r2(loss), yearly: yearly(loss) });
  }
  if (costUp.length) levers.push({
    key: 'costUp', title: `${costUp.length} products now cost more than the book says`,
    gain: r2(costUpLoss), yearly: yearly(costUpLoss),
    how: 'Recent purchases from outside suppliers (never bills between our own companies) came in dearer than the purchase cost in the book, so the real margin is lower than it shows. Update the cost, then the price, or buy at the old rate.',
    rows: costUp.sort((a, b) => b.amount - a.amount).slice(0, 40),
  });

  let v = 0; let c = 0; for (const x of perProduct.values()) { v += x.value; c += x.cost; }
  const avgMargin = v > 0 ? (1 - c / v) * 100 : 0;
  const strong = [...sectionBuyers.values()]
    .map((s) => ({ sheet: s.sheet, section: s.section, marginPct: s.value > 0 ? r2((1 - s.cost / s.value) * 100) : null, sales: r2(s.value), buyers: s.buyers.size, sheetBuyers: sheetBuyers.get(s.sheet)?.size || 0 }))
    .filter((s) => s.marginPct != null && s.marginPct >= avgMargin + 5 && s.sales >= 5000 && s.sheetBuyers > s.buyers)
    .map((s) => {
      const notYet = s.sheetBuyers - s.buyers;
      const amount = r2((s.sales / Math.max(1, s.buyers)) * Math.ceil(notYet * 0.1) * (s.marginPct / 100));
      return { ...s, notYet, amount, yearly: yearly(amount) };
    })
    .sort((a, b) => b.amount - a.amount).slice(0, 15);
  if (strong.length) levers.push({
    key: 'mix', title: `${strong.length} ranges earn more than your average ${r2(avgMargin)}%`,
    gain: r2(strong.reduce((n, s) => n + s.amount, 0)), yearly: yearly(strong.reduce((n, s) => n + s.amount, 0)),
    how: 'Shops that buy from the same sheet but not these ranges. The figure assumes one in ten of them start buying the usual amount -- give a "new buyers" task for the range in Task Machine.',
    rows: strong,
  });

  if (freeTotal > 0) levers.push({
    key: 'free', title: 'Free goods given in schemes', cost: true,
    gain: r2(freeTotal), yearly: yearly(freeTotal),
    how: 'Pieces billed at nothing, at what they cost you. Check each scheme brings back more than this.',
    rows: top(freebies, 25),
  });

  levers.sort((a, b) => (b.cost ? -1 : b.yearly) - (a.cost ? -1 : a.yearly));
  return { period: { from: fromD, to: toD, days }, target, dealerList: listName, levers };
}
