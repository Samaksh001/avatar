const DATE = /^\d{8}$/;
const MONTH = /^\d{6}$/;
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const DATA_FAMILY = /^[a-z][a-z0-9_-]{1,63}$/;
const GIB = 1024 ** 3;

export const HISTORICAL_SCHEMA_VERSION = 'history-parquet-v1';
export const DO_SQLITE_CAPACITY_BYTES = 10 * GIB;
export const DEFAULT_LIFECYCLE_POLICY = Object.freeze({
  version: 'lifecycle-policy-v1',
  financialYearStartMonth: 4,
  hotFinancialYears: 1,
  requireClosedPeriod: true,
  warningPercent: 70,
  actionPercent: 80,
  urgentPercent: 90,
  archiveMode: 'plan-only',
  maximumDoBytes: DO_SQLITE_CAPACITY_BYTES,
});

function fail(message) { throw new Error(message); }
function integer(value, label, { minimum, maximum }) {
  const result = Number(value);
  if (!Number.isInteger(result) || result < minimum || result > maximum) fail(`Invalid ${label}`);
  return result;
}
function segment(value, label) {
  const result = String(value || '').trim();
  if (!SAFE_SEGMENT.test(result)) fail(`Invalid ${label}`);
  return result;
}
function family(value) {
  const result = String(value || '').trim();
  if (!DATA_FAMILY.test(result)) fail('Invalid data family');
  return result;
}
function month(value) {
  const result = String(value || '').trim();
  if (!MONTH.test(result)) fail('Period must use YYYYMM');
  const numericMonth = Number(result.slice(4, 6));
  if (numericMonth < 1 || numericMonth > 12) fail('Period month is invalid');
  return result;
}
function day(value, label = 'date') {
  const result = String(value || '').trim();
  if (!DATE.test(result)) fail(`${label} must use YYYYMMDD`);
  const numericMonth = Number(result.slice(4, 6));
  const numericDay = Number(result.slice(6, 8));
  if (numericMonth < 1 || numericMonth > 12 || numericDay < 1 || numericDay > 31) fail(`${label} is invalid`);
  return result;
}
function hash(value, label = 'hash') {
  const result = String(value || '').toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(result)) fail(`Invalid ${label}`);
  return result;
}
function timestamp(value, label) {
  const result = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(result) || Number.isNaN(Date.parse(result))) fail(`Invalid ${label}`);
  return result;
}

export function normalizeLifecyclePolicy(input = {}) {
  const policy = { ...DEFAULT_LIFECYCLE_POLICY, ...(input || {}) };
  const financialYearStartMonth = integer(policy.financialYearStartMonth, 'financial year start month', { minimum: 1, maximum: 12 });
  const hotFinancialYears = integer(policy.hotFinancialYears, 'hot financial years', { minimum: 1, maximum: 8 });
  const warningPercent = integer(policy.warningPercent, 'warning percentage', { minimum: 1, maximum: 98 });
  const actionPercent = integer(policy.actionPercent, 'action percentage', { minimum: warningPercent + 1, maximum: 99 });
  const urgentPercent = integer(policy.urgentPercent, 'urgent percentage', { minimum: actionPercent + 1, maximum: 100 });
  const maximumDoBytes = integer(policy.maximumDoBytes, 'maximum Durable Object bytes', { minimum: GIB, maximum: DO_SQLITE_CAPACITY_BYTES });
  if (policy.archiveMode !== 'plan-only') fail('Automatic archival is deliberately disabled until the separate real-data owner approval gate is satisfied');
  if (typeof policy.requireClosedPeriod !== 'boolean') fail('requireClosedPeriod must be boolean');
  return Object.freeze({ version: String(policy.version || DEFAULT_LIFECYCLE_POLICY.version), financialYearStartMonth, hotFinancialYears, requireClosedPeriod: policy.requireClosedPeriod, warningPercent, actionPercent, urgentPercent, archiveMode: 'plan-only', maximumDoBytes });
}

export function fiscalYearFor(value, policyInput = {}) {
  const policy = normalizeLifecyclePolicy(policyInput);
  const result = String(value || '').trim();
  const normalizedMonth = result.length === 6 ? month(result) : day(result).slice(0, 6);
  const year = Number(normalizedMonth.slice(0, 4));
  const numericMonth = Number(normalizedMonth.slice(4, 6));
  const startYear = numericMonth >= policy.financialYearStartMonth ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
}

export function capacityStatus(estimatedBytes, policyInput = {}) {
  const policy = normalizeLifecyclePolicy(policyInput);
  const bytes = integer(estimatedBytes, 'estimated Durable Object bytes', { minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
  const percent = (bytes / policy.maximumDoBytes) * 100;
  const level = percent >= 100 ? 'full' : percent >= policy.urgentPercent ? 'urgent' : percent >= policy.actionPercent ? 'action' : percent >= policy.warningPercent ? 'warning' : 'normal';
  return Object.freeze({ estimatedBytes: bytes, maximumBytes: policy.maximumDoBytes, percent, level, writesMustFailClosed: percent >= 100, archivePlanningRequired: percent >= policy.actionPercent });
}

export function evaluateArchiveEligibility({ companyId, dataFamily, period, closed = false, currentDate }, policyInput = {}) {
  const policy = normalizeLifecyclePolicy(policyInput);
  segment(companyId, 'company id');
  family(dataFamily);
  const normalizedPeriod = month(period);
  const current = day(currentDate, 'current date');
  const candidateFy = fiscalYearFor(normalizedPeriod, policy);
  const currentFy = fiscalYearFor(current, policy);
  const candidateStart = Number(candidateFy.slice(0, 4));
  const currentStart = Number(currentFy.slice(0, 4));
  const fiscalYearsBehind = currentStart - candidateStart;
  const withinHotWindow = fiscalYearsBehind < policy.hotFinancialYears;
  if (policy.requireClosedPeriod && !closed) return Object.freeze({ eligible: false, reason: 'period-not-closed', fiscalYear: candidateFy, fiscalYearsBehind });
  if (withinHotWindow) return Object.freeze({ eligible: false, reason: 'inside-configured-hot-financial-year-window', fiscalYear: candidateFy, fiscalYearsBehind });
  return Object.freeze({ eligible: true, reason: 'closed-period-outside-configured-hot-window', fiscalYear: candidateFy, fiscalYearsBehind });
}

export function partitionObjectKey({ companyId, dataFamily, period, schemaVersion = HISTORICAL_SCHEMA_VERSION, version }) {
  const company = segment(companyId, 'company id');
  const data = family(dataFamily);
  const normalizedPeriod = month(period);
  const schema = segment(schemaVersion, 'historical schema version');
  const revision = integer(version, 'partition version', { minimum: 1, maximum: 1_000_000 });
  return `history/company=${company}/family=${data}/fy=${fiscalYearFor(normalizedPeriod)}/month=${normalizedPeriod}/schema=${schema}/version=${revision}/data.parquet`;
}

export function planLifecycle({ companyId, currentDate, estimatedDoBytes, periods }, policyInput = {}) {
  const policy = normalizeLifecyclePolicy(policyInput);
  const company = segment(companyId, 'company id');
  const current = day(currentDate, 'current date');
  if (!Array.isArray(periods) || periods.length > 10_000) fail('Invalid lifecycle period collection');
  const planned = periods.map((entry) => {
    const dataFamily = family(entry?.dataFamily);
    const period = month(entry?.period);
    const rowCount = integer(entry?.rowCount, 'partition row count', { minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
    const estimatedBytes = integer(entry?.estimatedBytes, 'partition bytes', { minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
    const eligibility = evaluateArchiveEligibility({ companyId: company, dataFamily, period, closed: !!entry?.closed, currentDate: current }, policy);
    return Object.freeze({ companyId: company, dataFamily, period, rowCount, estimatedBytes, closed: !!entry?.closed, ...eligibility, plannedAction: eligibility.eligible ? 'stage-immutable-r2-partition' : 'keep-hot', hotDeletionAllowed: false });
  });
  const capacity = capacityStatus(estimatedDoBytes, policy);
  return Object.freeze({ policy, companyId: company, currentDate: current, capacity, partitions: planned, archiveWritesEnabled: false, hotDeletionEnabled: false });
}

export function nextPartitionVersion(manifests, { companyId, dataFamily, period }) {
  const company = segment(companyId, 'company id');
  const data = family(dataFamily);
  const normalizedPeriod = month(period);
  const versions = (Array.isArray(manifests) ? manifests : []).filter((manifest) => manifest?.companyId === company && manifest?.dataFamily === data && manifest?.period === normalizedPeriod).map((manifest) => Number(manifest.version) || 0);
  return Math.max(0, ...versions) + 1;
}

export function stagePartition({ companyId, dataFamily, period, version, sourceSyncId, rowCount, contentHash, schemaVersion = HISTORICAL_SCHEMA_VERSION, createdAt }) {
  const company = segment(companyId, 'company id');
  const data = family(dataFamily);
  const normalizedPeriod = month(period);
  const revision = integer(version, 'partition version', { minimum: 1, maximum: 1_000_000 });
  const rows = integer(rowCount, 'partition row count', { minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
  const syncId = segment(sourceSyncId, 'source sync id');
  return Object.freeze({ companyId: company, dataFamily: data, period: normalizedPeriod, fiscalYear: fiscalYearFor(normalizedPeriod), schemaVersion: segment(schemaVersion, 'historical schema version'), version: revision, sourceSyncId: syncId, rowCount: rows, contentHash: hash(contentHash, 'partition content hash'), objectKey: partitionObjectKey({ companyId: company, dataFamily: data, period: normalizedPeriod, schemaVersion, version: revision }), status: 'staged', createdAt: timestamp(createdAt, 'manifest timestamp') });
}

export function verifyStagedPartition(manifest, { objectKey, contentHash, rowCount, schemaVersion, verifiedAt }) {
  if (!manifest || manifest.status !== 'staged') fail('Only a staged partition can be verified');
  if (String(objectKey || '') !== manifest.objectKey || hash(contentHash, 'verified content hash') !== manifest.contentHash || integer(rowCount, 'verified row count', { minimum: 0, maximum: Number.MAX_SAFE_INTEGER }) !== manifest.rowCount || String(schemaVersion || '') !== manifest.schemaVersion) fail('Historical partition verification mismatch');
  return Object.freeze({ ...manifest, status: 'verified', verifiedAt: timestamp(verifiedAt, 'verification timestamp') });
}

export function activateVerifiedPartition(manifest, { activatedAt, priorActiveVersion = null } = {}) {
  if (!manifest || manifest.status !== 'verified') fail('Only a verified partition can be activated');
  if (priorActiveVersion !== null) integer(priorActiveVersion, 'prior active version', { minimum: 1, maximum: 1_000_000 });
  return Object.freeze({ ...manifest, status: 'active', activatedAt: timestamp(activatedAt, 'activation timestamp'), priorActiveVersion, hotDeletionAllowed: false });
}
