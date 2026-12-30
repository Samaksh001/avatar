import { GroupHierarchy } from '../../../server/lib/hierarchy.mjs';
import { CLASS_LABELS, classifyType, cleanItemName, normName, num, round2 } from '../../../server/lib/util.mjs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KPI_CLASSES = Object.freeze(['SALES', 'PURCHASE', 'RECEIPT', 'PAYMENT', 'CREDIT_NOTE', 'DEBIT_NOTE', 'DELIVERY_NOTE', 'RECEIPT_NOTE']);
const CASH_BANK = /\b(cash|bank|hdfc|sbi|icici|axis|kotak|union|pnb|canara|paytm|phonepe)\b/i;

function monthLabel(date) {
  if (!date || date.length < 6) return 'Unknown';
  return MONTHS[Number(date.slice(4, 6)) - 1] + ' ' + date.slice(0, 4);
}

function inRange(date, range) {
  if (!range) return true;
  if (range.from && date < range.from) return false;
  if (range.to && date > range.to) return false;
  return true;
}

export function dashboardComparisonRange(range) {
  const comparison = previousPeriod(range);
  return comparison ? { from: comparison.from, to: range.to } : range;
}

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

function directory(db, table) {
  try { return new Set(Array.from(db.prepare('SELECT ledger_name FROM ' + table).iterate(), (row) => normName(row.ledger_name))); }
  catch { return null; }
}

function topValues(values, limit) {
  return [...values.entries()]
    .map(([name, value]) => ({ name, value: round2(value) }))
    .sort((left, right) => right.value - left.value)
    .slice(0, limit);
}

const activeVoucherSql = (alias = 'v') =>
  `lower(coalesce(${alias}.is_cancelled, '')) <> 'yes' AND lower(coalesce(${alias}.is_optional, '')) <> 'yes'`;

function rangeSql(column, range, params) {
  if (!range) return '1 = 1';
  const parts = [];
  if (range.from) { parts.push(`${column} >= ?`); params.push(range.from); }
  if (range.to) { parts.push(`${column} <= ?`); params.push(range.to); }
  return parts.length ? parts.join(' AND ') : '1 = 1';
}

function placeholders(values) {
  return values.map(() => '?').join(', ');
}

function coldWhere(range, before, params) {
  const parts = ['voucher_date < ?'];
  params.push(before);
  if (range?.from) { parts.push('voucher_date >= ?'); params.push(range.from); }
  if (range?.to) { parts.push('voucher_date <= ?'); params.push(range.to); }
  return parts.join(' AND ');
}

export function queryDashboardFromDb({ db, range, historical = null }) {
  const before = historical?.before || null;
  const typeParent = new Map();
  for (const row of db.prepare('SELECT voucher_type_name, parent_group FROM voucher_types').iterate()) {
    typeParent.set(String(row.voucher_type_name || '').trim(), String(row.parent_group || '').trim());
  }
  const classOf = (typeName) => classifyType(typeName, typeParent.get(String(typeName || '').trim()));
  const voucherTypes = db.prepare('SELECT voucher_type, min(id) AS first_id FROM vouchers GROUP BY voucher_type ORDER BY first_id').all();
  const salesTypes = voucherTypes.map((row) => row.voucher_type || '').filter((type) => classOf(type) === 'SALES');
  const purchaseTypes = voucherTypes.map((row) => row.voucher_type || '').filter((type) => classOf(type) === 'PURCHASE');

  const totals = Object.fromEntries(KPI_CLASSES.map((cls) => [cls, { amount: 0, count: 0 }]));
  const monthAgg = new Map();
  const topLedgerAgg = new Map();
  const voucherTypeAgg = new Map();
  const fallbackCustomers = new Set();
  const fallbackSuppliers = new Set();
  const receivableNames = directory(db, 'receivables');
  const payableNames = directory(db, 'payables');
  const comparisonRange = previousPeriod(range);
  let voucherCount = 0;

  const addMonth = (cls, month, amount) => {
    if (month.length !== 6 || !['SALES', 'PURCHASE', 'RECEIPT', 'PAYMENT'].includes(cls)) return;
    let aggregate = monthAgg.get(month);
    if (!aggregate) {
      aggregate = { key: month, label: monthLabel(month), sales: 0, purchase: 0, receipt: 0, payment: 0 };
      monthAgg.set(month, aggregate);
    }
    if (cls === 'SALES') aggregate.sales += amount;
    else if (cls === 'PURCHASE') aggregate.purchase += amount;
    else if (cls === 'RECEIPT') aggregate.receipt += amount;
    else if (cls === 'PAYMENT') aggregate.payment += amount;
  };

  if (before) {
    const coldParams = [];
    const where = coldWhere(range, before, coldParams);
    for (const row of db.prepare(`
      SELECT voucher_class, substr(voucher_date, 1, 6) AS month, count(*) AS row_count, sum(amount_magnitude) AS amount
        FROM _cold_report_vouchers
       WHERE ${where}
       GROUP BY voucher_class, substr(voucher_date, 1, 6)
    `).all(...coldParams)) {
      const cls = String(row.voucher_class || '');
      const amount = num(row.amount);
      const count = Number(row.row_count || 0);
      voucherCount += count;
      const total = totals[cls];
      if (total) { total.amount += amount; total.count += count; }
      addMonth(cls, String(row.month || ''), amount);
    }
  }

  const mainParams = [];
  const mainWhere = rangeSql('v.voucher_date', range, mainParams);
  const mainRows = db.prepare(`
    SELECT v.voucher_type, substr(v.voucher_date, 1, 6) AS month,
           count(*) AS row_count, sum(abs(coalesce(v.amount, 0))) AS amount
      FROM vouchers AS v
     WHERE ${activeVoucherSql()} AND ${mainWhere}
     GROUP BY v.voucher_type, substr(v.voucher_date, 1, 6)
     ORDER BY min(v.id)
  `).all(...mainParams);
  for (const row of mainRows) {
    const cls = classOf(row.voucher_type);
    const amount = num(row.amount);
    const count = Number(row.row_count || 0);
    voucherCount += count;
    const total = totals[cls];
    if (total) { total.amount += amount; total.count += count; }
    addMonth(cls, String(row.month || ''), amount);
  }

  const combinedRange = comparisonRange ? { from: comparisonRange.from, to: range.to } : range;

  const coldLists = (sql) => {
    const params = [];
    const main = [];
    if (range?.from) { main.push('voucher_date >= ?'); params.push(range.from); }
    if (range?.to) { main.push('voucher_date <= ?'); params.push(range.to); }
    const window = coldWhere(combinedRange, before, params);
    return db.prepare(sql(main.length ? main.join(' AND ') : '1 = 1', window)).all(...params);
  };
  if (before) {
    for (const row of coldLists((main, window) => `
      SELECT voucher_type, voucher_class, sum(CASE WHEN ${main} THEN amount_magnitude ELSE 0 END) AS amount
        FROM _cold_report_vouchers WHERE ${window}
       GROUP BY voucher_type, voucher_class ORDER BY min(voucher_date), min(source_order)`)) {
      const cls = String(row.voucher_class || '');
      if (!Object.hasOwn(CLASS_LABELS, cls)) continue;
      const amount = num(row.amount);
      const key = row.voucher_type || '(Unknown)';
      voucherTypeAgg.set(key, (voucherTypeAgg.get(key) || 0) + (cls === 'CREDIT_NOTE' ? -amount : amount));
    }
    for (const row of coldLists((main, window) => `
      SELECT party, sum(CASE WHEN ${main} THEN amount_magnitude ELSE 0 END) AS amount
        FROM _cold_report_vouchers WHERE voucher_class = 'SALES' AND ${window}
       GROUP BY party ORDER BY min(voucher_date), min(source_order)`)) {
      const key = row.party || '(No Party)';
      topLedgerAgg.set(key, (topLedgerAgg.get(key) || 0) + num(row.amount));
    }
  }
  const voucherTypeParams = [];
  const voucherTypeMain = rangeSql('v.voucher_date', range, voucherTypeParams);
  const voucherTypeWindow = rangeSql('v.voucher_date', combinedRange, voucherTypeParams);
  for (const row of db.prepare(`
    SELECT v.voucher_type,
           sum(CASE WHEN ${voucherTypeMain} THEN abs(coalesce(v.amount, 0)) ELSE 0 END) AS amount
      FROM vouchers AS v
     WHERE ${activeVoucherSql()} AND ${voucherTypeWindow}
     GROUP BY v.voucher_type
     ORDER BY min(v.id)
  `).all(...voucherTypeParams)) {
    const cls = classOf(row.voucher_type);
    if (!Object.hasOwn(CLASS_LABELS, cls)) continue;
    const amount = num(row.amount);
    const key = row.voucher_type || '(Unknown)';
    voucherTypeAgg.set(key, (voucherTypeAgg.get(key) || 0) + (cls === 'CREDIT_NOTE' ? -amount : amount));
  }

  if (salesTypes.length) {
    const ledgerParams = [];
    const ledgerMain = rangeSql('v.voucher_date', range, ledgerParams);
    const ledgerWindow = rangeSql('v.voucher_date', combinedRange, ledgerParams);
    ledgerParams.push(...salesTypes);
    for (const row of db.prepare(`
      SELECT v.party_ledger_name,
             sum(CASE WHEN ${ledgerMain} THEN abs(coalesce(v.amount, 0)) ELSE 0 END) AS amount
        FROM vouchers AS v
       WHERE ${activeVoucherSql()} AND ${ledgerWindow}
         AND v.voucher_type IN (${placeholders(salesTypes)})
       GROUP BY v.party_ledger_name
       ORDER BY min(v.id)
    `).all(...ledgerParams)) {
      const key = row.party_ledger_name || '(No Party)';
      topLedgerAgg.set(key, (topLedgerAgg.get(key) || 0) + num(row.amount));
    }
  }

  if (!receivableNames?.size || !payableNames?.size) {
    const roleTypes = [...new Set([
      ...(!receivableNames?.size ? salesTypes : []),
      ...(!payableNames?.size ? purchaseTypes : []),
    ])];
    if (roleTypes.length) {
      for (const row of db.prepare(`
        SELECT v.party_ledger_name, v.voucher_type
          FROM vouchers AS v
         WHERE ${activeVoucherSql()} AND v.voucher_type IN (${placeholders(roleTypes)})
         GROUP BY v.party_ledger_name, v.voucher_type
      `).all(...roleTypes)) {
        const normalized = normName(row.party_ledger_name);
        const cls = classOf(row.voucher_type);
        if (!receivableNames?.size && cls === 'SALES') fallbackCustomers.add(normalized);
        if (!payableNames?.size && cls === 'PURCHASE') fallbackSuppliers.add(normalized);
      }
    }
    if (before) {
      for (const row of db.prepare(`
        SELECT party, voucher_class FROM _cold_report_vouchers
         WHERE voucher_date < ? AND voucher_class IN ('SALES', 'PURCHASE')
         GROUP BY party, voucher_class
      `).all(before)) {
        const normalized = normName(row.party);
        if (!receivableNames?.size && row.voucher_class === 'SALES') fallbackCustomers.add(normalized);
        if (!payableNames?.size && row.voucher_class === 'PURCHASE') fallbackSuppliers.add(normalized);
      }
    }
  }

  const stockGroupRows = Array.from(db.prepare('SELECT group_name, parent_group FROM stock_groups').iterate(), (row) => ({ name: row.group_name, parent: row.parent_group }));
  const stockHierarchy = new GroupHierarchy(stockGroupRows, { skipPrimaries: false });
  const itemMeta = new Map();
  for (const row of db.prepare('SELECT normalized_name, item_name, parent_group FROM stock_items').iterate()) {
    const direct = row.parent_group || '';
    const hierarchy = stockHierarchy.resolve(direct);
    itemMeta.set(normName(row.normalized_name || row.item_name), {
      name: cleanItemName(row.item_name),
      root: hierarchy.root || direct || '(Ungrouped)',
    });
  }
  const topItemAgg = new Map();
  const topGroupAgg = new Map();
  if (before) {
    for (const row of coldLists((main, window) => `
      SELECT stock_item, root_stock_group, sum(CASE WHEN ${main} THEN amount_magnitude ELSE 0 END) AS amount
        FROM _cold_report_items WHERE voucher_class = 'SALES' AND ${window}
       GROUP BY stock_item, root_stock_group ORDER BY min(voucher_date), min(source_order)`)) {
      const item = row.stock_item || '(No Item)';
      const group = row.root_stock_group || '(Ungrouped)';
      const amount = num(row.amount);
      topItemAgg.set(item, (topItemAgg.get(item) || 0) + amount);
      topGroupAgg.set(group, (topGroupAgg.get(group) || 0) + amount);
    }
  }
  if (salesTypes.length) {
    const itemParams = [];
    const itemMain = rangeSql('i.voucher_date', range, itemParams);
    const itemWindow = rangeSql('i.voucher_date', combinedRange, itemParams);
    itemParams.push(...salesTypes);
    const itemRows = db.prepare(`
      SELECT i.item_name, i.normalized_item_name,
             sum(CASE WHEN ${itemMain} THEN abs(coalesce(i.amount, 0)) ELSE 0 END) AS amount
        FROM voucher_items AS i NOT INDEXED
       WHERE ${itemWindow}
         AND i.voucher_type IN (${placeholders(salesTypes)})
         AND i.voucher_id NOT IN (
           SELECT v.id FROM vouchers AS v
            WHERE lower(coalesce(v.is_cancelled, '')) = 'yes'
               OR lower(coalesce(v.is_optional, '')) = 'yes'
         )
       GROUP BY i.item_name, i.normalized_item_name
       ORDER BY min(i.id)
    `).all(...itemParams);
    for (const row of itemRows) {
    const meta = itemMeta.get(normName(row.normalized_item_name || row.item_name));
    const item = cleanItemName(row.item_name) || '(No Item)';
    const group = meta?.root || '(Ungrouped)';
    const amount = num(row.amount);
    topItemAgg.set(item, (topItemAgg.get(item) || 0) + amount);
    topGroupAgg.set(group, (topGroupAgg.get(group) || 0) + amount);
    }
  }

  let receivableAmount = 0;
  let receivableCount = 0;
  let payableAmount = 0;
  let payableCount = 0;
  let cashBank = 0;
  for (const row of db.prepare('SELECT ledger_name, normalized_name, closing_balance FROM ledgers').iterate()) {
    const name = row.ledger_name || '';
    const closing = num(row.closing_balance);
    if (CASH_BANK.test(name)) {
      cashBank += -closing;
      continue;
    }
    const normalized = normName(row.ledger_name || row.normalized_name);
    const isCustomer = receivableNames?.size ? receivableNames.has(normalized) : fallbackCustomers.has(normalized);
    const isSupplier = payableNames?.size ? payableNames.has(normalized) : fallbackSuppliers.has(normalized);
    const debit = -closing;
    if (isCustomer && debit > 0.5) { receivableAmount += debit; receivableCount += 1; }
    else if (isSupplier && closing > 0.5) { payableAmount += closing; payableCount += 1; }
  }

  const stock = db.prepare('SELECT -sum(coalesce(closing_value, 0)) AS amount, count(*) AS row_count FROM stock_summary_lines').get() || {};
  const stockValue = num(stock.amount);
  const stockCount = Number(stock.row_count || 0);

  const orderParams = [];
  const orderWhere = rangeSql('order_date', range, orderParams);
  const orders = db.prepare(`SELECT sum(abs(coalesce(amount, 0))) AS amount, count(*) AS row_count FROM sales_orders WHERE ${orderWhere}`).get(...orderParams) || {};
  const salesOrderAmount = num(orders.amount);
  const salesOrderCount = Number(orders.row_count || 0);

  const metric = (cls) => ({ amount: round2(totals[cls].amount), count: totals[cls].count });
  const trend = [...monthAgg.values()].sort((left, right) => left.key > right.key ? 1 : -1).map((row) => ({
    name: row.label,
    sales: round2(row.sales),
    purchase: round2(row.purchase),
    receipt: round2(row.receipt),
    payment: round2(row.payment),
  }));

  return {
    kpis: {
      sales: metric('SALES'),
      purchase: metric('PURCHASE'),
      receipt: metric('RECEIPT'),
      payment: metric('PAYMENT'),
      creditNote: metric('CREDIT_NOTE'),
      debitNote: metric('DEBIT_NOTE'),
      deliveryNote: metric('DELIVERY_NOTE'),
      receiptNote: metric('RECEIPT_NOTE'),
      salesOrder: { amount: round2(salesOrderAmount), count: salesOrderCount },
      voucherCount: { amount: 0, count: voucherCount },
      receivable: { amount: round2(receivableAmount), count: receivableCount },
      payable: { amount: round2(payableAmount), count: payableCount },
      cashBank: { amount: round2(cashBank), count: 0 },
      stockValue: { amount: round2(stockValue), count: stockCount },
    },
    trend,
    topLedgers: topValues(topLedgerAgg, 10),
    topItems: topValues(topItemAgg, 10),
    topGroups: topValues(topGroupAgg, 8),
    vtypeDist: topValues(voucherTypeAgg, 10),
    ...(before ? { coverage: { archivedBefore: before } } : {}),
  };
}
