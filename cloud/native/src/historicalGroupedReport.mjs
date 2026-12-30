import { CLASS_LABELS, normName } from '../../../server/lib/util.mjs';
import { filtersUseStock, isItemDim } from '../../../server/lib/reports.mjs';
import { readActiveHistoricalPartition } from './historicalArchiveStore.mjs';
import { NO_SALESMAN } from '../../../server/lib/hierarchy.mjs';

const DATE = /^\d{8}$/;
const MAX_HISTORICAL_MONTHS_PER_REPORT = 24;
const UNKNOWN_GROUP = '(Ungrouped)';
const UNKNOWN_ADDRESS = '(No Address)';
const UNKNOWN_STATE = '(No State)';
const UNKNOWN_PRICE_LEVEL = '(No Price Level)';

export const HISTORICAL_REPORT_SCHEMA_VERSION = 'history-report-facts-v1';
export const HISTORICAL_REPORT_VOUCHERS_FAMILY = 'report-vouchers';
export const HISTORICAL_REPORT_ITEMS_FAMILY = 'report-items';
export const HISTORICAL_REPORT_VOUCHER_FIELDS = Object.freeze([
  { name: 'report_voucher_key', type: 'TEXT' },
  { name: 'source_order', type: 'INTEGER' },
  { name: 'voucher_number', type: 'TEXT' },
  { name: 'voucher_type', type: 'TEXT' },
  { name: 'voucher_class', type: 'TEXT' },
  { name: 'voucher_date', type: 'TEXT' },
  { name: 'party', type: 'TEXT' },
  { name: 'amount_magnitude', type: 'TEXT' },
  { name: 'firm', type: 'TEXT' },
  { name: 'ledger_address', type: 'TEXT' },
  { name: 'ledger_state', type: 'TEXT' },
  { name: 'price_level', type: 'TEXT' },
  { name: 'direct_ledger_group', type: 'TEXT' },
  { name: 'parent_ledger_group', type: 'TEXT' },
  { name: 'salesmen', type: 'TEXT' },
  { name: 'root_ledger_group', type: 'TEXT' },
  { name: 'ledger_group_path', type: 'TEXT' },
]);
export const HISTORICAL_REPORT_ITEM_FIELDS = Object.freeze([
  { name: 'report_voucher_key', type: 'TEXT' },
  { name: 'source_order', type: 'INTEGER' },
  { name: 'voucher_number', type: 'TEXT' },
  { name: 'voucher_type', type: 'TEXT' },
  { name: 'stock_item', type: 'TEXT' },
  { name: 'direct_stock_group', type: 'TEXT' },
  { name: 'parent_stock_group', type: 'TEXT' },
  { name: 'root_stock_group', type: 'TEXT' },
  { name: 'stock_group_path', type: 'TEXT' },
  { name: 'stock_category', type: 'TEXT' },
  { name: 'quantity', type: 'TEXT' },
  { name: 'amount_magnitude', type: 'TEXT' },
  { name: 'voucher_class', type: 'TEXT' },
  { name: 'voucher_date', type: 'TEXT' },
  { name: 'party', type: 'TEXT' },
  { name: 'firm', type: 'TEXT' },
  { name: 'ledger_address', type: 'TEXT' },
  { name: 'ledger_state', type: 'TEXT' },
  { name: 'price_level', type: 'TEXT' },
  { name: 'direct_ledger_group', type: 'TEXT' },
  { name: 'parent_ledger_group', type: 'TEXT' },
  { name: 'salesmen', type: 'TEXT' },
  { name: 'root_ledger_group', type: 'TEXT' },
  { name: 'ledger_group_path', type: 'TEXT' },
]);

function fail(message) { throw new Error(message); }
function text(value, label) {
  if (value === undefined || value === null) return '';
  const result = String(value);
  if (result.length > 4_000) fail(`Historical report ${label} is too long`);
  return result;
}
function requiredText(value, label) {
  const result = text(value, label);
  if (!result) fail(`Historical report ${label} is required`);
  return result;
}
function decimal(value, label) {
  const result = Number(value);
  if (!Number.isFinite(result)) fail(`Historical report ${label} must be finite`);
  return String(result);
}
function readDecimal(value, label) {
  const result = Number(value);
  if (!Number.isFinite(result)) fail(`Historical report ${label} is invalid`);
  return result;
}
function date(value, label) {
  const result = requiredText(value, label);
  if (!DATE.test(result)) fail(`Historical report ${label} must use YYYYMMDD`);
  return result;
}
function periodFor(dateValue) { return dateValue.slice(0, 6); }
function ledgerDimensions(warehouse, party) {
  const ledger = warehouse.ledgers?.get(normName(party)) || {};
  const hierarchy = warehouse.ledgerGroupOf?.(party) || {};
  return Object.freeze({
    ledgerAddress: text(ledger.address || UNKNOWN_ADDRESS, 'ledger address'),
    ledgerState: text(ledger.state || UNKNOWN_STATE, 'ledger state'),
    priceLevel: text(ledger.priceLevel || UNKNOWN_PRICE_LEVEL, 'price level'),
    directLedgerGroup: text(hierarchy.direct || UNKNOWN_GROUP, 'direct ledger group'),
    parentLedgerGroup: text(hierarchy.parent || hierarchy.direct || UNKNOWN_GROUP, 'parent ledger group'),
    salesmen: text(hierarchy.salesmen || hierarchy.direct || UNKNOWN_GROUP, 'salesmen'),
    rootLedgerGroup: text(hierarchy.root || hierarchy.direct || UNKNOWN_GROUP, 'root ledger group'),
    ledgerGroupPath: text(hierarchy.path || hierarchy.direct || UNKNOWN_GROUP, 'ledger group path'),
  });
}
function voucherKey(fact) {
  const firm = requiredText(fact.firm, 'voucher firm');
  const stableKey = fact.externalKey || `local-voucher:${requiredText(fact.id, 'voucher id')}`;
  return JSON.stringify([firm, text(stableKey, 'voucher stable key')]);
}
function voucherProjection(fact, dimensions, sourceOrder) {
  return Object.freeze({
    report_voucher_key: voucherKey(fact),
    source_order: sourceOrder,
    voucher_number: text(fact.no, 'voucher number'),
    voucher_type: text(fact.type, 'voucher type'),
    voucher_class: requiredText(fact.cls, 'voucher class'),
    voucher_date: date(fact.date, 'voucher date'),
    party: text(fact.party, 'voucher party'),
    amount_magnitude: decimal(fact.mag, 'voucher magnitude'),
    firm: requiredText(fact.firm, 'voucher firm'),
    ledger_address: dimensions.ledgerAddress,
    ledger_state: dimensions.ledgerState,
    price_level: dimensions.priceLevel,
    direct_ledger_group: dimensions.directLedgerGroup,
    parent_ledger_group: dimensions.parentLedgerGroup,
    salesmen: dimensions.salesmen,
    root_ledger_group: dimensions.rootLedgerGroup,
    ledger_group_path: dimensions.ledgerGroupPath,
  });
}
function itemProjection(fact, reportVoucherKey, dimensions, sourceOrder) {
  return Object.freeze({
    report_voucher_key: reportVoucherKey,
    source_order: sourceOrder,
    voucher_number: text(fact.voucherNo, 'item voucher number'),
    voucher_type: text(fact.voucherType, 'item voucher type'),
    stock_item: text(fact.name, 'stock item'),
    direct_stock_group: text(fact.directStockGroup || fact.group || UNKNOWN_GROUP, 'direct stock group'),
    parent_stock_group: text(fact.parentStockGroup || fact.group || UNKNOWN_GROUP, 'parent stock group'),
    root_stock_group: text(fact.rootStockGroup || fact.group || UNKNOWN_GROUP, 'root stock group'),
    stock_group_path: text(fact.stockGroupPath || fact.group || UNKNOWN_GROUP, 'stock group path'),
    stock_category: text(fact.category || '(Uncategorised)', 'stock category'),
    quantity: decimal(fact.qty, 'item quantity'),
    amount_magnitude: decimal(fact.mag, 'item magnitude'),
    voucher_class: requiredText(fact.cls, 'item voucher class'),
    voucher_date: date(fact.date, 'item voucher date'),
    party: text(fact.party, 'item party'),
    firm: requiredText(fact.firm, 'item firm'),
    ledger_address: dimensions.ledgerAddress,
    ledger_state: dimensions.ledgerState,
    price_level: dimensions.priceLevel,
    direct_ledger_group: dimensions.directLedgerGroup,
    parent_ledger_group: dimensions.parentLedgerGroup,
    salesmen: dimensions.salesmen,
    root_ledger_group: dimensions.rootLedgerGroup,
    ledger_group_path: dimensions.ledgerGroupPath,
  });
}
function isIterable(value) {
  return value !== null && value !== undefined && typeof value[Symbol.iterator] === 'function';
}
function *factEntries(source) {
  if (Array.isArray(source)) {
    yield* source.entries();
    return;
  }
  let sourceOrder = 0;
  for (const fact of source) {
    yield [sourceOrder, fact];
    sourceOrder += 1;
  }
}
function rowsForPeriod(warehouse, period) {
  if (!warehouse || !isIterable(warehouse.vouchers) || !isIterable(warehouse.items)) fail('Canonical warehouse facts are required');
  if (!/^\d{6}$/.test(String(period || ''))) fail('Historical report period must use YYYYMM');
  const voucherKeys = new Map();
  const vouchers = [];
  for (const [sourceOrder, fact] of factEntries(warehouse.vouchers)) {
    if (periodFor(date(fact.date, 'voucher date')) !== period) continue;
    const key = voucherKey(fact);
    if (voucherKeys.has(fact.id)) fail('Canonical warehouse contains duplicate voucher ids');
    voucherKeys.set(fact.id, key);
    vouchers.push(voucherProjection(fact, ledgerDimensions(warehouse, fact.party), sourceOrder));
  }
  const items = [];
  for (const [sourceOrder, fact] of factEntries(warehouse.items)) {
    if (periodFor(date(fact.date, 'item voucher date')) !== period) continue;
    const key = voucherKeys.get(fact.voucherId);
    if (!key) fail('Historical item has no same-period canonical voucher');
    items.push(itemProjection(fact, key, ledgerDimensions(warehouse, fact.party), sourceOrder));
  }
  return Object.freeze({ vouchers: Object.freeze(vouchers), items: Object.freeze(items) });
}

export function historicalReportPeriods(warehouse) {
  if (!warehouse || !isIterable(warehouse.vouchers) || !isIterable(warehouse.items)) fail('Canonical warehouse facts are required');
  const periods = new Set();
  for (const fact of warehouse.vouchers) periods.add(periodFor(date(fact.date, 'voucher date')));
  for (const fact of warehouse.items) periods.add(periodFor(date(fact.date, 'item voucher date')));
  return Object.freeze([...periods].sort());
}

export function projectHistoricalGroupedReportPeriod(warehouse, period) {
  return rowsForPeriod(warehouse, String(period || ''));
}

function requiredRowText(row, field) { return requiredText(row?.[field], field); }
function optionalRowText(row, field) { return text(row?.[field], field); }
function sourceOrder(row) {
  const result = Number(row?.source_order);
  if (!Number.isSafeInteger(result) || result < 0) fail('Historical report source order is invalid');
  return result;
}
function ledgerFactDimensions(row) {
  const root = requiredRowText(row, 'root_ledger_group');
  return Object.freeze({
    ledgerAddress: requiredRowText(row, 'ledger_address'),
    ledgerState: requiredRowText(row, 'ledger_state'),
    priceLevel: requiredRowText(row, 'price_level'),
    directLedgerGroup: requiredRowText(row, 'direct_ledger_group'),
    parentLedgerGroup: requiredRowText(row, 'parent_ledger_group'),
    salesmen: normName(root) === 'sundry debtors' ? requiredRowText(row, 'salesmen') : NO_SALESMAN,
    rootLedgerGroup: requiredRowText(row, 'root_ledger_group'),
    ledgerGroupPath: requiredRowText(row, 'ledger_group_path'),
  });
}

export function historicalVoucherFact(row) {
  return Object.freeze({
    id: requiredRowText(row, 'report_voucher_key'),
    no: optionalRowText(row, 'voucher_number'),
    type: optionalRowText(row, 'voucher_type'),
    cls: requiredRowText(row, 'voucher_class'),
    clsLabel: CLASS_LABELS[requiredRowText(row, 'voucher_class')] || requiredRowText(row, 'voucher_class'),
    date: date(row?.voucher_date, 'voucher date'),
    party: optionalRowText(row, 'party'),
    mag: readDecimal(row?.amount_magnitude, 'voucher magnitude'),
    firm: requiredRowText(row, 'firm'),
    narration: '',
    ...ledgerFactDimensions(row),
  });
}

export function historicalItemFact(row) {
  const cls = requiredRowText(row, 'voucher_class');
  return Object.freeze({
    voucherId: requiredRowText(row, 'report_voucher_key'),
    voucherNo: optionalRowText(row, 'voucher_number'),
    voucherType: optionalRowText(row, 'voucher_type'),
    name: optionalRowText(row, 'stock_item'),
    group: optionalRowText(row, 'direct_stock_group') || UNKNOWN_GROUP,
    directStockGroup: optionalRowText(row, 'direct_stock_group') || UNKNOWN_GROUP,
    parentStockGroup: optionalRowText(row, 'parent_stock_group') || UNKNOWN_GROUP,
    rootStockGroup: optionalRowText(row, 'root_stock_group') || UNKNOWN_GROUP,
    stockGroupPath: optionalRowText(row, 'stock_group_path') || UNKNOWN_GROUP,
    category: optionalRowText(row, 'stock_category') || '(Uncategorised)',
    qty: readDecimal(row?.quantity, 'item quantity'),
    mag: readDecimal(row?.amount_magnitude, 'item magnitude'),
    cls,
    clsLabel: CLASS_LABELS[cls] || cls,
    narration: '',
    date: date(row?.voucher_date, 'item voucher date'),
    party: optionalRowText(row, 'party'),
    firm: requiredRowText(row, 'firm'),
    ...ledgerFactDimensions(row),
  });
}

export const HISTORICAL_LEDGER_GROUP = Object.freeze({ direct: UNKNOWN_GROUP, parent: UNKNOWN_GROUP, salesmen: UNKNOWN_GROUP, root: UNKNOWN_GROUP, path: UNKNOWN_GROUP });

export function hydrateHistoricalGroupedReportWarehouse({ voucherRows, itemRows, companyId = '' }) {
  if (!Array.isArray(voucherRows) || !Array.isArray(itemRows)) fail('Historical report rows are required');
  const vouchers = [];
  const voucherKeys = new Set();
  for (const row of [...voucherRows].sort((left, right) => sourceOrder(left) - sourceOrder(right))) {
    const voucher = historicalVoucherFact(row);
    if (voucherKeys.has(voucher.id)) fail('Historical report voucher key is duplicated');
    voucherKeys.add(voucher.id);
    vouchers.push(voucher);
  }
  const items = [];
  for (const row of [...itemRows].sort((left, right) => sourceOrder(left) - sourceOrder(right))) {
    if (!voucherKeys.has(requiredRowText(row, 'report_voucher_key'))) fail('Historical report item references a missing voucher');
    items.push(historicalItemFact(row));
  }
  const name = vouchers[0]?.firm || items[0]?.firm || 'Historical';
  return Object.freeze({
    key: companyId ? `historical:${companyId}` : `historical:${name}`,
    name,
    firm: name,
    vouchers: Object.freeze(vouchers),
    items: Object.freeze(items),
    voucherById: new Map(vouchers.map((voucher) => [voucher.id, voucher])),
    ledgers: new Map(),
    ledgerGroupOf: () => HISTORICAL_LEDGER_GROUP,
  });
}

export function applyHistoricalSalesRecency(warehouse, historicalWarehouse) {
  if (!warehouse || !Array.isArray(warehouse.ledgersArr) || !historicalWarehouse || !isIterable(historicalWarehouse.vouchers)) fail('Hot and historical warehouses are required');
  const latest = new Map();
  for (const voucher of historicalWarehouse.vouchers) {
    if (voucher.cls !== 'SALES' || !voucher.party || !voucher.date) continue;
    const key = normName(voucher.party);
    if (voucher.date > (latest.get(key) || '')) latest.set(key, voucher.date);
  }
  let updated = 0;
  for (const ledger of warehouse.ledgersArr) {
    const historicalDate = latest.get(normName(ledger.name));
    if (historicalDate && historicalDate > (ledger.lastSaleDate || '')) {
      ledger.lastSaleDate = historicalDate;
      updated += 1;
    }
  }
  return updated;
}

function monthRange(range) {
  if (!range || !DATE.test(String(range.from || '')) || !DATE.test(String(range.to || '')) || range.from > range.to) fail('Historical grouped reports require a complete valid date range');
  const year = Number(range.from.slice(0, 4));
  const month = Number(range.from.slice(4, 6));
  const end = range.to.slice(0, 6);
  const periods = [];
  let cursorYear = year;
  let cursorMonth = month;
  while (true) {
    const period = `${cursorYear}${String(cursorMonth).padStart(2, '0')}`;
    periods.push(period);
    if (period === end) break;
    cursorMonth += 1;
    if (cursorMonth === 13) { cursorMonth = 1; cursorYear += 1; }
    if (periods.length > MAX_HISTORICAL_MONTHS_PER_REPORT) fail(`Historical grouped report exceeds ${MAX_HISTORICAL_MONTHS_PER_REPORT} monthly partitions`);
  }
  return periods;
}

export async function readHistoricalGroupedReportWarehouse({ bucket, codec, companyId, options, requireComplete = false }) {
  const includeItems = isItemDim(options?.groupBy) || filtersUseStock(options?.filters);
  const voucherRows = [];
  const itemRows = [];
  for (const period of monthRange(options?.range)) {
    const vouchers = await readActiveHistoricalPartition({ bucket, codec, companyId, dataFamily: HISTORICAL_REPORT_VOUCHERS_FAMILY, period, schemaVersion: HISTORICAL_REPORT_SCHEMA_VERSION, fields: HISTORICAL_REPORT_VOUCHER_FIELDS });
    if (requireComplete && !vouchers) fail(`Historical grouped-report partition is unavailable for ${period}`);
    if (!includeItems) {
      if (vouchers) voucherRows.push(...vouchers.rows);
      continue;
    }
    const items = await readActiveHistoricalPartition({ bucket, codec, companyId, dataFamily: HISTORICAL_REPORT_ITEMS_FAMILY, period, schemaVersion: HISTORICAL_REPORT_SCHEMA_VERSION, fields: HISTORICAL_REPORT_ITEM_FIELDS });
    if ((vouchers === null) !== (items === null)) fail('Historical grouped-report partition family is incomplete');
    if (!vouchers) continue;
    voucherRows.push(...vouchers.rows);
    itemRows.push(...items.rows);
  }
  if (!voucherRows.length) return null;
  return hydrateHistoricalGroupedReportWarehouse({ voucherRows, itemRows, companyId });
}
