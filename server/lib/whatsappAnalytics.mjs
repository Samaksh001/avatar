import { fuzzyIncludes, normName, round2, ymd } from './util.mjs';
import { saleQty, saleValue } from './salesValue.mjs';
import { todayNorm } from './ledgerIdentity.mjs';

const RELEVANT_CLASSES = new Set(['SALES', 'CREDIT_NOTE']);
const EMPTY_GROUPS = new Set(['', '(ungrouped)', '(uncategorised)']);

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function splitPath(path) {
  return String(path || '').split(' / ').map((part) => part.trim()).filter(Boolean);
}

function latestDate(warehouses, rows) {
  return rows.reduce((latest, item) => {
    const date = ymd(item.date);
    return date > latest ? date : latest;
  }, warehouses.reduce((latest, wh) => {
    const date = ymd(wh.latestVoucherDate || wh.voucherMaxDate);
    return date > latest ? date : latest;
  }, ''));
}

function fiscalYearStart(date) {
  const value = ymd(date);
  if (!/^\d{8}$/.test(value)) return '';
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(4, 6));
  return `${month >= 4 ? year : year - 1}0401`;
}

export function resolveRootGroup(items, candidate) {
  const roots = unique(items.map((item) => String(item.rootStockGroup || '').trim()))
    .filter((root) => !EMPTY_GROUPS.has(normName(root)))
    .sort((a, b) => a.localeCompare(b));
  const wanted = normName(String(candidate || '').replace(/\*+$/g, '').trim());
  if (!wanted) return { ok: false, roots, reason: 'missing' };

  const exact = roots.find((root) => normName(root) === wanted);
  if (exact) return { ok: true, value: exact, roots, match: 'exact' };

  const fuzzy = roots.filter((root) => fuzzyIncludes(wanted, root));
  if (fuzzy.length === 1) return { ok: true, value: fuzzy[0], roots, match: 'fuzzy' };
  return {
    ok: false,
    roots,
    reason: fuzzy.length > 1 ? 'ambiguous' : 'not_found',
    suggestions: fuzzy.length ? fuzzy.slice(0, 5) : roots.filter((root) => {
      const first = normName(root)[0];
      return first && first === wanted[0];
    }).slice(0, 5),
  };
}

function immediateChild(item, resolvedRoot) {
  const target = normName(resolvedRoot);
  const path = splitPath(item.stockGroupPath);
  const rootIndex = path.findIndex((part) => normName(part) === target);
  if (rootIndex >= 0 && path[rootIndex + 1]) return path[rootIndex + 1];

  const direct = String(item.directStockGroup || '').trim();
  if (direct && !EMPTY_GROUPS.has(normName(direct)) && normName(direct) !== target) return direct;
  return `Direct under ${resolvedRoot}`;
}

function rowKey(item) {
  return [
    item.firm || '',
    item.externalKey || '',
    item.voucherId || '',
    item.voucherNo || '',
    item.name || '',
    item.date || '',
    item.signed || '',
  ].join('::');
}

export function analyzeRetailerSales({
  warehouses,
  retailerName,
  dimension = 'brand',
  rootGroup = '',
  fromDate = '',
  toDate = '',
}) {
  const whs = Array.isArray(warehouses) ? warehouses : [];
  const retailerKey = normName(retailerName);
  if (!retailerKey) return { ok: false, reason: 'missing_retailer', rows: [] };

  const seen = new Set();
  const scoped = [];
  for (const wh of whs) {
    const shop = todayNorm(wh, retailerName);
    for (const item of wh.items || []) {
      if (!RELEVANT_CLASSES.has(item.cls)) continue;
      if (normName(item.party) !== shop) continue;
      const key = rowKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      scoped.push(item);
    }
  }

  const latest = latestDate(whs, scoped);
  const start = ymd(fromDate) || fiscalYearStart(latest);
  const end = ymd(toDate) || latest;
  const periodRows = scoped.filter((item) => {
    const date = ymd(item.date);
    return date && (!start || date >= start) && (!end || date <= end);
  });

  let resolvedRoot = '';
  let rootMatch = null;
  if (dimension === 'subcategory') {
    rootMatch = resolveRootGroup(periodRows, rootGroup);
    if (!rootMatch.ok) {
      return {
        ok: false,
        reason: `root_${rootMatch.reason}`,
        rows: [],
        period: { from: start, to: end },
        latestDate: latest,
        suggestions: rootMatch.suggestions || rootMatch.roots.slice(0, 5),
      };
    }
    resolvedRoot = rootMatch.value;
  }

  const totals = new Map();
  let excludedWithoutGroup = 0;
  for (const item of periodRows) {
    let label = '';
    if (dimension === 'subcategory') {
      if (!splitPath(item.stockGroupPath).some((part) => normName(part) === normName(resolvedRoot))) continue;
      label = immediateChild(item, resolvedRoot);
    } else {
      label = String(item.rootStockGroup || '').trim();
    }
    if (EMPTY_GROUPS.has(normName(label))) {
      excludedWithoutGroup++;
      continue;
    }

    const direction = item.cls === 'CREDIT_NOTE' ? -1 : 1;
    const current = totals.get(label) || { name: label, amount: 0, quantity: 0, voucherIds: new Set(), itemRows: 0 };
    current.amount += item.mag == null ? direction * Math.abs(Number(item.signed) || 0) : saleValue(item);
    current.quantity += saleQty(item);
    current.itemRows++;
    current.voucherIds.add(String(item.voucherId || item.voucherNo || ''));
    totals.set(label, current);
  }

  const rows = [...totals.values()].map((row) => ({
    name: row.name,
    amount: round2(row.amount),
    quantity: round2(row.quantity),
    voucherCount: [...row.voucherIds].filter(Boolean).length,
    itemRows: row.itemRows,
  })).sort((a, b) => b.amount - a.amount || b.quantity - a.quantity || a.name.localeCompare(b.name));

  return {
    ok: true,
    dimension,
    rootGroup: resolvedRoot || null,
    rootMatch: rootMatch?.match || null,
    retailerName,
    period: { from: start, to: end },
    latestDate: latest,
    rows,
    sourceRows: periodRows.length,
    excludedWithoutGroup,
    metric: 'Net pre-tax item value: Sales less Credit Notes',
  };
}

