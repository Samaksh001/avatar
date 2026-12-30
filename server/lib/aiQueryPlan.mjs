export * from './aiQueryPlanCore.mjs';
import { executeQueryRows } from './aiQueryPlanCore.mjs';
import ExcelJS from 'exceljs';
import { brandText } from './companyProfileCore.mjs';

function fmtDateLabel(ymd) {
  if (!ymd || ymd.length < 8) return '';
  return `${ymd.slice(6, 8)}-${ymd.slice(4, 6)}-${ymd.slice(0, 4)}`;
}
function planTitle(plan) {
  const dimLabel = plan.dimensions.map((d) => d.label).join(' → ');
  if (plan.geography) return `${plan.geography.raw} — Retailer & Product Report`;
  return `${dimLabel}-wise ${plan.measure.label} Report`;
}
function addSummarySheet(wb, { plan, user, result, generatedAt }) {
  const ws = wb.addWorksheet('Summary');
  ws.columns = [{ key: 'label', width: 26 }, { key: 'value', width: 70 }];
  const rows = [
    ['Original question', plan.question || '(structured plan, no free-text question)'],
    ['Measure', plan.measure.label],
    ['Grouped by', plan.dimensions.map((d) => d.label).join(' → ')],
    ['Filters', plan.filters.length ? plan.filters.map((f) => `${f.label || f.field}: ${f.values.join(', ')}`).join('; ') : '(none)'],
    ['Geography', plan.geography ? `${plan.geography.raw} (${plan.geography.level})${result.market && result.market !== plan.geography.raw ? ` — resolved to "${result.market}"` : ''}` : '(none — whole firm)'],
    ['Firm', plan.firm === '__combined__' ? 'All Firms (Combined)' : plan.firm],
    ['Date range', plan.dateRange ? `${fmtDateLabel(plan.dateRange.from)} to ${fmtDateLabel(plan.dateRange.to)}` : 'All available data'],
    ['Sort', plan.sort === 'amount_asc' ? 'Ascending' : plan.sort === 'name_asc' ? 'Name (A-Z)' : 'Descending'],
    ['Row limit requested', plan.limit || 'All matching rows'],
    ['Requested by', user?.name || '(unknown)'],
    ['Scope', result.scopeNarrowed ? 'Narrowed to your own visible data (role-restricted)' : 'Full access for your role'],
    ['Generated at', generatedAt.toLocaleString('en-IN')],
    ['Data freshness', 'Live — computed from the currently synced Tally data at generation time.'],
    ['Row count (this export)', result.rows.length + (result.secondaryRows ? ` retailers + ${result.secondaryRows.length} products` : '')],
    ['Total (before any row limit)', result.total],
    ['Truncated', result.truncated ? `Yes — showing top ${result.rows.length} of ${result.totalRows}` : 'No — every matching row is included'],
  ];
  for (const [label, value] of rows) ws.addRow({ label, value });
  ws.getColumn('label').font = { bold: true, name: 'Arial' };
  ws.getColumn('value').font = { name: 'Arial' };
  ws.getColumn('value').alignment = { wrapText: true };
}
function addDataSheet(wb, name, dimensionLabel, rows, { hasQty = true } = {}) {
  const ws = wb.addWorksheet(name.slice(0, 31));
  const columns = [{ header: dimensionLabel, key: 'name', width: 34 }, { header: 'Amount (₹)', key: 'amount', width: 16 }];
  if (hasQty) columns.push({ key: 'qty', header: 'Quantity', width: 12 });
  columns.push({ key: 'voucherCount', header: 'Vouchers', width: 10 });
  ws.columns = columns;
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, name: 'Arial' };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8ECFB' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  for (const r of rows) ws.addRow(r);
  ws.getColumn('name').font = { name: 'Arial' };
  ws.getColumn('amount').font = { name: 'Arial' };
  ws.getColumn('amount').numFmt = '₹#,##0.00;(₹#,##0.00);"—"';
  if (hasQty) { ws.getColumn('qty').font = { name: 'Arial' }; ws.getColumn('qty').numFmt = '#,##0.00;(#,##0.00);"—"'; }
}

export function buildWorkbookSyncFromPlan(plan, { user } = {}) {
  const result = executeQueryRows(plan, { user });
  if (!result.ok) return result;
  const wb = new ExcelJS.Workbook();
  wb.creator = brandText('Avatar Sales OS — AI Command Centre');
  wb.created = new Date();
  const generatedAt = new Date();
  addSummarySheet(wb, { plan, user, result, generatedAt });
  if (plan.geography && !result.filtered) {
    addDataSheet(wb, 'Retailers', result.dimensionLabel, result.rows, { hasQty: false });
    addDataSheet(wb, 'Products Sold', result.secondaryLabel, result.secondaryRows, { hasQty: true });
  } else {
    addDataSheet(wb, result.dimensionLabel, result.dimensionLabel, result.rows, { hasQty: true });
  }
  const title = planTitle(plan);
  const filename = `${title.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 80)}.xlsx`;
  return { ok: true, wb, filename, title, rowCount: result.rows.length + (result.secondaryRows?.length || 0), total: result.total };
}

export async function buildWorkbookFromPlan(plan, { user } = {}) {
  const result = buildWorkbookSyncFromPlan(plan, { user });
  if (!result.ok) return result;
  const { wb, ...rest } = result;
  const buffer = await wb.xlsx.writeBuffer();
  return { ...rest, buffer };
}
