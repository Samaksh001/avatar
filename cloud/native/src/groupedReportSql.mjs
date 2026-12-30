import { GroupHierarchy, ledgerSalesman } from '../../../server/lib/hierarchy.mjs';
import { classesCanHaveItems, filtersUseStock, groupedReport, isItemDim } from '../../../server/lib/reports.mjs';
import { CLASS_LABELS, classifyType, cleanItemName, magnitude, normName, num, ymd } from '../../../server/lib/util.mjs';

const activeVoucherSql = (alias = 'v') =>
  `lower(coalesce(${alias}.is_cancelled, '')) <> 'yes' AND lower(coalesce(${alias}.is_optional, '')) <> 'yes'`;

function previousPeriod(range) {
  if (!range?.from || !range?.to) return null;
  const from = new Date(+range.from.slice(0, 4), +range.from.slice(4, 6) - 1, +range.from.slice(6, 8));
  const to = new Date(+range.to.slice(0, 4), +range.to.slice(4, 6) - 1, +range.to.slice(6, 8));
  const days = (to - from) / 86400000 + 1;
  const previousTo = new Date(from);
  previousTo.setDate(previousTo.getDate() - 1);
  const previousFrom = new Date(previousTo);
  previousFrom.setDate(previousFrom.getDate() - days + 1);
  const format = (date) => `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  return { from: format(previousFrom), to: format(previousTo) };
}

function previousYear(range) {
  if (!range?.from || !range?.to) return null;
  const shift = (value) => `${Number(value.slice(0, 4)) - 1}${value.slice(4)}`;
  return { from: shift(range.from), to: shift(range.to) };
}

function comparisonRange(options) {
  if (options.compareWith === 'none') return null;
  return options.compareWith === 'prev_year' ? previousYear(options.range) : previousPeriod(options.range);
}

export function groupedReportComparisonRange(options) {
  return comparisonRange(options);
}

function rangeSql(column, range, params) {
  if (!range) return '1 = 1';
  const parts = [];
  if (range.from) { parts.push(`${column} >= ?`); params.push(range.from); }
  if (range.to) { parts.push(`${column} <= ?`); params.push(range.to); }
  return parts.length ? parts.join(' AND ') : '1 = 1';
}

function coverageSql(column, main, comparison, params) {
  if (!comparison) return rangeSql(column, main, params);
  const left = rangeSql(column, main, params);
  const right = rangeSql(column, comparison, params);
  return `((${left}) OR (${right}))`;
}

function placeholders(values) {
  return values.map(() => '?').join(', ');
}

function dimensions(db) {
  const ledgerGroups = db.prepare('SELECT group_name, parent_group FROM ledger_groups').all()
    .map((row) => ({ name: row.group_name, parent: row.parent_group }));
  const stockGroups = db.prepare('SELECT group_name, parent_group FROM stock_groups').all()
    .map((row) => ({ name: row.group_name, parent: row.parent_group }));
  const ledgerHierarchy = new GroupHierarchy(ledgerGroups, { skipPrimaries: true });
  const stockHierarchy = new GroupHierarchy(stockGroups, { skipPrimaries: false });
  const ledgers = new Map();
  for (const row of db.prepare('SELECT ledger_name, normalized_name, parent_group, address, state, price_level FROM ledgers').iterate()) {
    const direct = row.parent_group || '';
    const hierarchy = ledgerHierarchy.resolve(direct);
    ledgers.set(normName(row.ledger_name || row.normalized_name), {
      address: row.address || '',
      state: row.state || '',
      priceLevel: row.price_level || '',
      direct: direct || '(Ungrouped)',
      parent: hierarchy.parent || direct || '(Ungrouped)',
      salesmen: ledgerSalesman(hierarchy, direct),
      root: hierarchy.root || direct || '(Ungrouped)',
      path: hierarchy.path || direct || '(Ungrouped)',
    });
  }
  const items = new Map();
  for (const row of db.prepare('SELECT normalized_name, item_name, parent_group, stock_category FROM stock_items').iterate()) {
    const direct = row.parent_group || '';
    const hierarchy = stockHierarchy.resolve(direct);
    items.set(normName(row.normalized_name || row.item_name), {
      direct: direct || '(Ungrouped)',
      parent: hierarchy.parent || direct || '(Ungrouped)',
      root: hierarchy.root || direct || '(Ungrouped)',
      path: hierarchy.path || direct || '(Ungrouped)',
      category: row.stock_category || '(Uncategorised)',
    });
  }
  return { ledgers, items };
}

function voucherClassifier(db) {
  const parents = new Map();
  for (const row of db.prepare('SELECT voucher_type_name, parent_group FROM voucher_types').iterate()) {
    parents.set(String(row.voucher_type_name || '').trim(), String(row.parent_group || '').trim());
  }
  const classOf = (type) => classifyType(type, parents.get(String(type || '').trim()));
  const types = db.prepare('SELECT voucher_type, min(id) AS first_id FROM vouchers GROUP BY voucher_type ORDER BY first_id').all()
    .map((row) => row.voucher_type || '');
  return { classOf, types };
}

function voucherFacts({ db, companyName, companyKey, classOf, selectedTypes, options, comparison }) {
  return {
    *[Symbol.iterator]() {
      if (!selectedTypes.length) return;
      const params = [];
      const coverage = coverageSql('v.voucher_date', options.range, comparison, params);
      params.push(...selectedTypes);
      const rows = db.prepare(`
        SELECT v.id, v.voucher_number, v.voucher_type, v.voucher_date,
               v.party_ledger_name, v.amount, v.external_key, v.narration
          FROM vouchers AS v
         WHERE ${activeVoucherSql()} AND ${coverage}
           AND v.voucher_type IN (${placeholders(selectedTypes)})
         ORDER BY v.id
      `).iterate(...params);
      for (const row of rows) {
        const cls = classOf(row.voucher_type);
        yield {
          id: row.id,
          externalKey: row.external_key || null,
          no: row.voucher_number || '',
          type: row.voucher_type || '',
          cls,
          clsLabel: CLASS_LABELS[cls] || cls,
          date: ymd(row.voucher_date),
          party: row.party_ledger_name || '',
          mag: magnitude(cls, row.amount),
          narration: row.narration || '',
          firm: companyName,
          companyKey,
        };
      }
    },
  };
}

function itemFacts({ db, companyName, classOf, selectedTypes, options, comparison, itemDimensions }) {
  return {
    *[Symbol.iterator]() {
      if (!selectedTypes.length) return;
      const params = [];
      const coverage = coverageSql('v.voucher_date', options.range, comparison, params);
      params.push(...selectedTypes);
      const rows = db.prepare(`
        SELECT i.id, i.voucher_id, i.voucher_number, i.item_name,
               i.normalized_item_name, i.quantity, i.rate, i.amount,
               v.voucher_type, v.voucher_date, v.party_ledger_name, v.narration
          FROM vouchers AS v
          CROSS JOIN voucher_items AS i
         WHERE i.voucher_id = v.id AND ${activeVoucherSql()} AND ${coverage}
           AND v.voucher_type IN (${placeholders(selectedTypes)})
         ORDER BY i.id
      `).iterate(...params);
      for (const row of rows) {
        const cls = classOf(row.voucher_type);
        const meta = itemDimensions.get(normName(row.normalized_item_name || row.item_name));
        yield {
          voucherId: row.voucher_id,
          voucherNo: row.voucher_number || '',
          voucherType: row.voucher_type || '',
          name: cleanItemName(row.item_name),
          group: meta?.direct || '(Ungrouped)',
          directStockGroup: meta?.direct || '(Ungrouped)',
          parentStockGroup: meta?.parent || '(Ungrouped)',
          rootStockGroup: meta?.root || '(Ungrouped)',
          stockGroupPath: meta?.path || '(Ungrouped)',
          category: meta?.category || '(Uncategorised)',
          qty: num(row.quantity),
          rate: num(row.rate),
          mag: Math.abs(num(row.amount)),
          cls,
          clsLabel: CLASS_LABELS[cls] || cls,
          narration: row.narration || '',
          date: ymd(row.voucher_date),
          party: row.party_ledger_name || '',
          firm: companyName,
        };
      }
    },
  };
}

const lookupCache = new WeakMap(); 
function lookups(db, version) {
  if (version == null) return { dims: dimensions(db), classifier: voucherClassifier(db) };
  const hit = lookupCache.get(db);
  if (hit && hit.version === version) return hit;
  const built = { version, dims: dimensions(db), classifier: voucherClassifier(db) };
  lookupCache.set(db, built);
  return built;
}

export function createGroupedReportWarehouseFromDb({ db, companyId, companyName, options, dataVersion = null }) {
  const { dims, classifier } = lookups(db, dataVersion);
  const { classOf, types } = classifier;
  const selectedTypes = types.filter((type) => options.classes.includes(classOf(type)));
  const comparison = comparisonRange(options);
  const { ledgers, items } = dims;
  const warehouse = {
    key: companyId,
    name: companyName,
    firm: companyName,
    ledgers,
    ledgerGroupOf(party) {
      return ledgers.get(normName(party)) || {
        direct: '(Ungrouped)',
        parent: '(Ungrouped)',
        salesmen: '(Ungrouped)',
        root: '(Ungrouped)',
        path: '(Ungrouped)',
      };
    },
  };
  warehouse.vouchers = voucherFacts({ db, companyName, companyKey: companyId, classOf, selectedTypes, options, comparison });
  warehouse.items = itemFacts({ db, companyName, classOf, selectedTypes, options, comparison, itemDimensions: items });

  return warehouse;
}

export function queryGroupedReportFromDb({ db, companyId, companyName, options, dataVersion = null }) {
  const warehouse = createGroupedReportWarehouseFromDb({ db, companyId, companyName, options, dataVersion });

  const itemMode = (isItemDim(options.groupBy) || filtersUseStock(options.filters)) && classesCanHaveItems(options.classes);
  if (itemMode) warehouse.vouchers = [];
  else warehouse.items = [];
  return groupedReport([warehouse], options);
}
