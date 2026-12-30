import { planLifecycle } from './lifecyclePolicy.mjs';

const DATE = /^\d{8}$/;
const MONTH = /^\d{6}$/;
const MAX_PERIOD_ROWS = 240;
export const PLAN_ONLY_LIFECYCLE_SCHEMA = 'avatar-plan-only-lifecycle-v1';
export const APPROVED_ARCHIVE_LIFECYCLE_SCHEMA = 'avatar-approved-archive-lifecycle-v1';
export const PLAN_ONLY_REVIEW_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
export const APPROVED_ARCHIVE_MAX_R2_OPERATIONS = Object.freeze({
  classA: 4,
  classB: 12,
  list: 0,
  delete: 0,
  scope: 'one closed month across report-vouchers and report-items',
});

function fail(message) { throw new Error(message); }
function integer(value, label, { minimum = 0, maximum = Number.MAX_SAFE_INTEGER } = {}) {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < minimum || result > maximum) fail(`Invalid ${label}`);
  return result;
}
function currentDate(value) {
  const result = String(value || '').trim();
  if (!DATE.test(result)) fail('Lifecycle current date must use YYYYMMDD');
  return result;
}
function period(value) {
  const result = String(value || '').trim();
  if (!MONTH.test(result) || Number(result.slice(4, 6)) < 1 || Number(result.slice(4, 6)) > 12) fail('Lifecycle period must use YYYYMM');
  return result;
}
function groupedRows(rows, dataFamily) {
  if (!Array.isArray(rows) || rows.length > MAX_PERIOD_ROWS) fail('Invalid lifecycle period summary');
  const totals = new Map();
  for (const row of rows) {
    const month = period(row?.period);
    const rowCount = integer(row?.rowCount, 'lifecycle row count');
    totals.set(month, (totals.get(month) || 0) + rowCount);
  }
  return [...totals.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([month, rowCount]) => Object.freeze({ dataFamily, period: month, rowCount }));
}
function proportionalEstimate(totalBytes, rowCount, totalRows) {
  if (!rowCount || !totalRows || !totalBytes) return 0;
  return Math.max(1, Math.floor((totalBytes * rowCount) / totalRows));
}

export function utcLifecycleDate(now = Date.now()) {
  const date = new Date(Number(now));
  if (Number.isNaN(date.getTime())) fail('Lifecycle clock is invalid');
  return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}${String(date.getUTCDate()).padStart(2, '0')}`;
}

export function nextPlanOnlyReviewAt(now = Date.now()) {
  const instant = Number(now);
  if (!Number.isSafeInteger(instant) || instant < 0) fail('Lifecycle review time is invalid');
  return instant + PLAN_ONLY_REVIEW_INTERVAL_MS;
}

export function buildPlanOnlyLifecyclePlan({ companyId, currentDate: suppliedCurrentDate, estimatedDoBytes, voucherPeriods, itemPeriods }) {
  const date = currentDate(suppliedCurrentDate);
  const bytes = integer(estimatedDoBytes, 'estimated Durable Object bytes');
  const summaries = [
    ...groupedRows(voucherPeriods, 'report-vouchers'),
    ...groupedRows(itemPeriods, 'report-items'),
  ];
  const totalRows = summaries.reduce((total, entry) => total + entry.rowCount, 0);
  const plan = planLifecycle({
    companyId,
    currentDate: date,
    estimatedDoBytes: bytes,
    periods: summaries.map((entry) => ({ ...entry, closed: false, estimatedBytes: proportionalEstimate(bytes, entry.rowCount, totalRows) })),
  });
  return Object.freeze({
    schema: PLAN_ONLY_LIFECYCLE_SCHEMA,
    mode: 'plan-only',
    closurePolicy: 'no-period-is-closed-by-this-planner',
    r2Operations: 0,
    automaticArchiveEnabled: false,
    hotDeletionEnabled: false,
    ...plan,
    partitions: Object.freeze(plan.partitions.map((entry) => Object.freeze({ ...entry, closureState: 'not-confirmed' }))),
  });
}
export function buildApprovedArchiveLifecyclePlan({ companyId, currentDate: suppliedCurrentDate, estimatedDoBytes, voucherPeriods, itemPeriods, closedPeriods, archiveEnabled }) {
  const date = currentDate(suppliedCurrentDate);
  const bytes = integer(estimatedDoBytes, 'estimated Durable Object bytes');
  if (!Array.isArray(closedPeriods) || closedPeriods.length > MAX_PERIOD_ROWS) fail('Invalid approved closed-period summary');
  const confirmed = new Set(closedPeriods.map((entry) => period(entry)));
  const summaries = [
    ...groupedRows(voucherPeriods, 'report-vouchers'),
    ...groupedRows(itemPeriods, 'report-items'),
  ];
  const totalRows = summaries.reduce((total, entry) => total + entry.rowCount, 0);
  const plan = planLifecycle({
    companyId,
    currentDate: date,
    estimatedDoBytes: bytes,
    periods: summaries.map((entry) => ({ ...entry, closed: confirmed.has(entry.period), estimatedBytes: proportionalEstimate(bytes, entry.rowCount, totalRows) })),
  });
  const enabled = archiveEnabled === true;
  return Object.freeze({
    ...plan,
    schema: APPROVED_ARCHIVE_LIFECYCLE_SCHEMA,
    mode: enabled ? 'owner-approved-automatic' : 'plan-only',
    closurePolicy: 'signed-local-closed-period-confirmation',
    r2Operations: enabled ? APPROVED_ARCHIVE_MAX_R2_OPERATIONS : 0,
    automaticArchiveEnabled: enabled,
    hotDeletionEnabled: false,
    partitions: Object.freeze(plan.partitions.map((entry) => Object.freeze({ ...entry, closureState: entry.closed ? 'confirmed' : 'not-confirmed' }))),
  });
}
