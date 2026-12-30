import { CLASS_LABELS, FIELD_LABELS } from '../../../server/lib/reports.mjs';

const DATE = /^\d{8}$/;
const MAX_FILTERS = 12;
const MAX_FILTER_VALUES = 50;
const ALL_CLASSES = Object.freeze(Object.keys(CLASS_LABELS));
export const CLASS_MAP = Object.freeze({
  sales: ['SALES'],
  purchase: ['PURCHASE'],
  receipt: ['RECEIPT'],
  payment: ['PAYMENT'],
  creditNote: ['CREDIT_NOTE'],
  debitNote: ['DEBIT_NOTE'],
  all: ALL_CLASSES,
  salesNet: ['SALES', 'CREDIT_NOTE'],
});
const REPORT_FIELDS = new Set(Object.keys(FIELD_LABELS));

function boundedText(value, label, maximum) {
  const text = String(value || '');
  if (text.length > maximum) throw new Error(`${label} is too long`);
  return text;
}

export function parseRange(search) {
  const from = search.get('from') || '';
  const to = search.get('to') || '';
  if (!from && !to) return null;
  if ((from && !DATE.test(from)) || (to && !DATE.test(to))) throw new Error('Date range must use YYYYMMDD');
  const range = { from: from || '00000000', to: to || '99999999' };
  if (range.from > range.to) throw new Error('Date range start cannot be after end');
  return range;
}

export function parseFilters(search) {
  const raw = search.get('filters');
  if (!raw) return [];
  let values;
  try { values = JSON.parse(raw); } catch { throw new Error('Filters must be valid JSON'); }
  if (!Array.isArray(values) || values.length > MAX_FILTERS) throw new Error('Invalid number of filters');
  return values.map((filter) => {
    const field = String(filter?.field || '');
    const selected = Array.isArray(filter?.values) ? filter.values : null;
    if (!REPORT_FIELDS.has(field) || !selected || !selected.length || selected.length > MAX_FILTER_VALUES) throw new Error('Invalid report filter');
    return { field, values: selected.map((value) => boundedText(value, 'Filter value', 180)) };
  });
}

export function dashboardOptions(search) {
  return { range: parseRange(search) };
}

export function reportOptions(search) {
  const fact = String(search.get('fact') || 'sales');
  const groupBy = String(search.get('groupBy') || 'ledger');
  const valueMode = String(search.get('valueMode') || 'amount');
  const compareWith = String(search.get('compareWith') || 'prev_period');
  if (!REPORT_FIELDS.has(groupBy)) throw new Error('Invalid report grouping');
  if (!['amount', 'quantity'].includes(valueMode)) throw new Error('Invalid report value mode');
  if (!['prev_period', 'prev_year', 'none'].includes(compareWith)) throw new Error('Invalid report comparison');
  return {
    classes: CLASS_MAP[fact] || CLASS_MAP.sales,
    groupBy,
    range: parseRange(search),
    search: boundedText(search.get('search') || '', 'Report search', 180),
    valueMode,
    filters: parseFilters(search),
    compareWith,
  };
}