import { constantTimeEqual, safeSegment, verifyBridgeSignature } from '../../shared/bridgeProtocol.mjs';
import { openOrderLink } from '../../shared/orderLink.mjs';
import { dashboardOptions, reportOptions } from './analyticsContract.mjs';
import { isCustomerOperationsReadPath, isCustomerOperationsWritePath } from './customerOperationsAdapter.mjs';
import { isDispatchShortageReadPath } from './dispatchShortageAdapter.mjs';
import { readManifest, readBuild } from './syncClientRelease.mjs';
import { isCreditControlProcessingPath, isCreditControlReadPath, isCreditControlWritePath } from './creditControlAdapter.mjs';
import { isCollectionsReadPath, isCollectionsWritePath } from './collectionsAdapter.mjs';
import { isSchemeReadPath } from './schemeAdapter.mjs';
import { isGeoReadPath } from './geoReadAdapter.mjs';
import { isMarketIntelligenceReadPath } from './marketIntelligenceReadAdapter.mjs';
import { isSalesTargetReadPath, isSalesTargetWritePath } from './salesTargetsAdapter.mjs';
import { isAdvertisementReadPath, isAdvertisementWritePath } from './advertisementAdapter.mjs';
import { isOrderReadPath, isOrderWritePath } from './orderManagementAdapter.mjs';
import { isFieldForceReadPath, isFieldForceWritePath } from './fieldForceAdapter.mjs';
import { isTaskReadPath, isTaskWritePath } from './taskAdapter.mjs';
import { isPrestigeReadPath, isPrestigeWritePath } from './prestigeAdapter.mjs';
import { isFormulaReadPath, isFormulaWritePath } from './formulaAdapter.mjs';
import { isProductTaskReadPath, isProductTaskWritePath } from './productTaskAdapter.mjs';
import { isPointsReadPath } from './pointsAdapter.mjs';
import { isGiftReadPath, isGiftWritePath } from './giftsAdapter.mjs';
import { isAuditReadPath } from './auditAdapter.mjs';
import { isGeoStoreReadPath, isGeoStoreWritePath } from './geoReadAdapter.mjs';
import { isProductStrategyReadPath, isProductStrategyWritePath } from './productStrategyAdapter.mjs';
import { isAdvancedAnalyticsReadPath } from './advancedAnalyticsAdapter.mjs';
import { isSelfServiceReadPath, isSelfServiceWritePath } from './selfServiceAdapter.mjs';
import { isSearchReadPath } from './searchAdapter.mjs';
import { isComparativeWritePath } from './comparativeAdapter.mjs';
import { isDispatchShortageWritePath } from './dispatchShortageAdapter.mjs';
import { isMarketIntelligenceOverridesReadPath, isMarketIntelligenceOverridesWritePath } from './marketIntelligenceReadAdapter.mjs';
import { isSchemeWritePath } from './schemeAdapter.mjs';
import { isRetailersReadPath, isRetailersWritePath, IDENTITY_OWNED_RETAILERS_READ_PATHS, isFormulaExportReportPath, isFormulaExportTemplateReportPath, isFormulaHistoryExportReportPath } from './retailersAdapter.mjs';
import { buildTemplateWorkbook, parseImportBufferCore } from '../../../server/lib/formulaExportWorkbook.mjs';
import { resolvePublicId } from './publicIdRegistry.mjs';
import { decodeShardId, companyForShard } from './shardIdCodec.mjs';
import { sha256Hex } from '../../shared/syncSha256.mjs';
import { isChatReadPath, isChatWritePath } from './chatAdapter.mjs';
import { isRetailerAssignmentReadPath, isRetailerAssignmentWritePath } from './retailerAssignmentAdapter.mjs';
import { isSalesmanMobileReadPath } from './salesmanMobileAdapter.mjs';
import { isSalesmanScopedRead } from './salesmanScope.mjs';
import { isProductIntelligenceWriteReadPath, isProductIntelligenceWritePath, isProductIntelligenceCombinedPath } from './productIntelligenceWriteAdapter.mjs';
import { fanOutCompanyRequest, fanOutCombined, identityAuthorizeCombined, mergeCombinedDashboardResults } from './combinedFanout.mjs';
import { mergeStockSearchResults } from '../../../server/lib/stockSearch.mjs';
import { decodeRetailerId, encodeRetailerId } from '../../../server/lib/retailer360FactsCore.mjs';
import * as WhatsAppMetaAdmin from '../../../server/lib/whatsappMetaAdmin.mjs';
import { callIdentityRaw } from './iamCrossDoBridge.mjs';
import { isAccountConfirmationPublicPath, isAccountConfirmationReadPath, isAccountConfirmationWritePath, queryAccountConfirmationPublic } from './accountConfirmationAdapter.mjs';
import { isAiQueryPlanReadPath, isAiQueryPlanWritePath, isAiQueryPlanReportPath } from './aiQueryPlanAdapter.mjs';
import { isAiCommandCentreReadPath, isAiCommandCentreReportPath } from './aiCommandCentreAdapter.mjs';
import { SUPPORTED_QUESTIONS, GUIDED_QUERIES } from '../../../server/lib/aiCommandCentreCore.mjs';
import { synthesizeAnswer, synthesizeFromSnapshot } from '../../../server/lib/aiAnswerSynthesizer.mjs';
import { chooseCompanyForQuestion, companyNote, whichCompanyAnswer, withCompanyNote } from '../../../server/lib/aiCompanyMention.mjs';
import { makeOllamaLocalActionClient } from './ollamaLocalActionClient.mjs';
import { LAUNCH_BATCH_SIZE, REMINDER_BATCH_SIZE } from './campaignLaunchAdapter.mjs';
import { isSyncQueueReadPath, isSyncQueueWritePath } from './syncQueueAdapter.mjs';
import { testPublicAppUrlReachability } from '../../../server/lib/account-confirmation/publicAppUrlValidation.mjs';
import { checkSetupPublicUrl } from '../../../server/lib/setupPublicUrlCheck.mjs';
import { isAiOrderWriterReadPath, isAiOrderWriterWritePath } from './aiOrderWriterAdapter.mjs';
import { runLocalActionAndAwait, resolveTargetDevice, resolveCompanion, queueActor } from './localActionSyncBridge.mjs';
import { isWhatsAppReadPath, isWhatsAppWritePath } from './whatsappAdapter.mjs';
import { isOrderDraftReadPath } from './orderDraftsAdapter.mjs';
import { isDataQualityReadPath } from './dataQualityAdapter.mjs';
export { AvatarCompanyHotStore } from './hotStore.mjs';
export { AvatarIdentityStore } from './identityStore.mjs';
export { AvatarCompanyLocalActionStore } from './localActionStore.mjs';
export { createWorkerHistoricalParquetCodec } from './parquetWorkerCodec.mjs';

const MAX_SYNC_BODY_BYTES = 1_500_000;
const MAX_IDENTITY_BODY_BYTES = 64 * 1024;
const MAX_LOCAL_ACTION_BODY_BYTES = 64 * 1024;
const MAX_COMPANION_ACTION_BODY_BYTES = 24 * 1024;
const MAX_COMPANION_COMPLETE_BODY_BYTES = 1.9 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 1.25 * 1024 * 1024;
const MAX_NOTICE_FILE_BYTES = 15 * 1024 * 1024;
function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  return btoa(binary);
}
const PRICING_METADATA_PATHS = new Set([
  '/api/pricing/versions', '/api/pricing/versions/detail', '/api/pricing/versions/activate', '/api/pricing/versions/archive', '/api/pricing/versions/duplicate', '/api/pricing/versions/compare',
  '/api/pricing/price-lists', '/api/pricing/price-list/import',
  '/api/pricing/workbook/save', '/api/pricing/workbook/columns', '/api/pricing/workbook/columns/add', '/api/pricing/workbook/columns/rename', '/api/pricing/workbook/columns/delete', '/api/pricing/workbook/columns/reorder',
  '/api/pricing/workbook/rows/add', '/api/pricing/workbook/rows/delete', '/api/pricing/workbook/rows/duplicate', '/api/pricing/workbook/bulk-apply',
  '/api/pricing/rows/lock', '/api/pricing/rows/unlock', '/api/pricing/locks', '/api/pricing/audit-log',
  '/api/pricing/suggestions', '/api/pricing/approval',
  '/api/pricing/competitors', '/api/pricing/competitors/delete',
  '/api/pricing/cost-settings', '/api/pricing/help',
]);
const PRICING_WAREHOUSE_PATHS = new Set([
  '/api/pricing/firms', '/api/pricing/overview', '/api/pricing/matching', '/api/pricing/matching/candidates', '/api/pricing/matching/save',
  '/api/pricing/coverage-gaps', '/api/pricing/price-list', '/api/pricing/profitability-all', '/api/pricing/workbook',
  '/api/pricing/costs', '/api/pricing/margins', '/api/pricing/profitability', '/api/pricing/simulate',
  '/api/pricing/competitors/comparison', '/api/pricing/diagnostics',
]);
const PRICING_IMPORT_PATHS = new Set(['/api/pricing/import/sheets', '/api/pricing/import/sheet']);
const MAX_PRICING_IMPORT_BODY_BYTES = 2 * 1024 * 1024;
const ACCOUNT_CONFIRMATION_METADATA_PATHS = new Set(['/api/account-confirmation/settings', '/api/account-confirmation/terms']);
const isIamWritePath = (pathname) =>
  pathname === '/api/iam/users' || /^\/api\/iam\/users\/\d+$/.test(pathname) || /^\/api\/iam\/permission-matrix\/[^/]+$/.test(pathname)
  || /^\/api\/iam\/page-access\/[^/]+$/.test(pathname)
  || pathname === '/api/iam/salesman-profiles' || pathname === '/api/iam/senior-mappings' || pathname === '/api/iam/senior-mappings/delete' || pathname === '/api/iam/security-settings';
const IAM_GLOBAL_READ_ROUTES = {
  '/api/auth/me': { kind: 'me', capability: null },
  '/api/iam/users': { kind: 'users', capability: 'manageUsers' },
  '/api/iam/roles': { kind: 'roles', capability: null },
  '/api/iam/permission-matrix': { kind: 'permissionMatrix', capability: null },
  '/api/iam/page-access': { kind: 'pageAccess', capability: null },
  '/api/iam/salesman-profiles': { kind: 'salesmanProfiles', capability: 'manageUsers' },
  '/api/iam/senior-mappings': { kind: 'seniorMappings', capability: 'manageUsers' },
  '/api/iam/audit-logs': { kind: 'auditLogs', capability: 'viewAuditLogs' },
  '/api/iam/session-logs': { kind: 'sessionLogs', capability: 'manageUsers' },
  '/api/iam/security-settings': { kind: 'securitySettings', capability: 'manageUsers' },
};
const SECURITY_CSP = "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'; img-src 'self'; script-src 'self'; style-src 'self'; upgrade-insecure-requests";
const CANONICAL_READ_PATHS = new Set([
  '/api/retailers', '/api/retailers/overview', '/api/retailers/celebrations',
  '/api/product-intelligence/overview', '/api/product-intelligence/avatar-dashboard', '/api/product-intelligence/products', '/api/product-intelligence/rules', '/api/product-intelligence/status-history', '/api/product-intelligence/brand-groups', '/api/product-intelligence/avatar-groups', '/api/product-intelligence/orphan-check',
  '/api/orders/stock-items', '/api/orders/product-status',
  '/api/hierarchy/roots', '/api/hierarchy/children',
  '/api/salesman-distribution/overview', '/api/salesman-distribution/node',
  '/api/outstanding', '/api/cashbank', '/api/ledgers', '/api/voucher-types', '/api/warehouse/godowns',
  '/api/stock', '/api/item-movement', '/api/ledger-statement', '/api/daybook', '/api/top',
  '/api/inactive-customers', '/api/inactive-items', '/api/sales-orders', '/api/purchase-orders',
  '/api/reconciliation', '/api/trial-balance', '/api/pnl', '/api/balance-sheet', '/api/vouchers',
  '/api/filter-options', '/api/hierarchy-diagnostics',
]);

function isCanonicalReadQueryPath(url) {
  return CANONICAL_READ_PATHS.has(url.pathname) || isCustomerOperationsReadPath(url.pathname) || isDispatchShortageReadPath(url.pathname) || isGeoReadPath(url.pathname) || isMarketIntelligenceReadPath(url.pathname) || isMarketIntelligenceOverridesReadPath(url.pathname) || isSalesTargetReadPath(url.pathname) || isAdvertisementReadPath(url.pathname) || isFieldForceReadPath(url.pathname) || isTaskReadPath(url.pathname) || isCollectionsReadPath(url.pathname) || isPrestigeReadPath(url.pathname) || isFormulaReadPath(url.pathname) || isProductTaskReadPath(url.pathname) || isGeoStoreReadPath(url.pathname) || isAdvancedAnalyticsReadPath(url.pathname) || isSearchReadPath(url.pathname) || isProductIntelligenceWriteReadPath(url.pathname);
}

function canonicalReadCompany(url) {
  if (isCanonicalReadQueryPath(url)) {
    const firm = url.searchParams.get('firm');
    if (firm === '__combined__') return firm;
    return safeSegment(firm, 'firm');
  }
  const voucher = url.pathname.match(/^\/api\/voucher\/([^/]+)\/[^/]+$/);
  if (voucher) return safeSegment(decodeURIComponent(voucher[1]), 'firm');
  const product = url.pathname.match(/^\/api\/product-intelligence\/products\/[^/]+$/);
  return product ? safeSegment(url.searchParams.get('firm'), 'firm') : null;
}

function requiresSingleCompanyRead(pathname) {
  return isRetailerAssignmentReadPath(pathname)
    || isSalesmanMobileReadPath(pathname)
    || isDataQualityReadPath(pathname)
    || pathname === '/api/ai-command-centre/insights'
    || pathname === '/api/product-intelligence/weekly-actions';
}

const RETAILER_STATIC_SINGLE_SEGMENTS = new Set([
  'overview', 'celebrations', 'score-weights', 'formula-history', 'formula-snapshots',
]);
const RETAILER_DETAIL_ID_ROUTES = [
  /^\/api\/retailers\/([^/]+)$/,
  /^\/api\/retailer-prestige\/retailers\/([^/]+)$/,
  /^\/api\/account-confirmation\/retailers\/([^/]+)\/snapshots$/,
  /^\/api\/account-confirmation\/retailers\/([^/]+)\/phone$/,
];
function matchRetailerDetailId(pathname) {
  for (const re of RETAILER_DETAIL_ID_ROUTES) {
    const m = pathname.match(re);
    if (m) {
      const id = decodeURIComponent(m[1]);
      if (re === RETAILER_DETAIL_ID_ROUTES[0] && RETAILER_STATIC_SINGLE_SEGMENTS.has(id)) return null;
      return id;
    }
  }
  return null;
}
const RETAILER_FIRM_LEDGER_PARAM_ROUTES = new Set(['/api/account-confirmation/snapshots', '/api/account-confirmation/requests']);
function matchRetailerFirmLedgerParams(pathname, searchParams) {
  if (!RETAILER_FIRM_LEDGER_PARAM_ROUTES.has(pathname)) return null;
  const firm = searchParams.get('firm');
  const ledgerName = searchParams.get('retailerLedgerName');
  return firm && ledgerName ? { firm, ledgerName } : null;
}
async function askableCloudCompanies(env, request, current) {
  const authorization = await identityAuthorizeCombined(env, request);
  const { companies: hotCompanies } = await callIdentityRaw(env, '/identity/hot-companies/list', {});
  const reach = authorization.openable || authorization.companies;
  const reachable = hotCompanies.filter((c) => reach.includes(c.companyId) && c.companyName);
  reachable.sort((a, b) => Number(b.companyId === current) - Number(a.companyId === current) || reach.indexOf(a.companyId) - reach.indexOf(b.companyId));
  const byName = new Map();
  for (const c of reachable) if (!byName.has(c.companyName)) byName.set(c.companyName, { id: c.companyId, name: c.companyName });
  return [...byName.values()];
}
async function companyForQuestion(env, request, { question, current }) {
  if (!question) return { companyId: current, named: null };
  let companies = [];
  try { companies = await askableCloudCompanies(env, request, current); } catch { return { companyId: current, named: null }; }
  return chooseCompanyForQuestion(String(question), { current: current || '__combined__', companies });
}

async function resolveRetailerDetailCompany(env, request, retailerId, companyName) {
  const authorization = await identityAuthorizeCombined(env, request);
  const { companies: hotCompanies } = await callIdentityRaw(env, '/identity/hot-companies/list', {});
  const accessible = hotCompanies.filter((c) => (authorization.openable || authorization.companies).includes(c.companyId));
  let candidates = accessible.filter((c) => c.companyName === companyName || c.companyId === companyName);
  if (!candidates.length) candidates = accessible;
  if (!candidates.length) failure('Retailer not found', 404);
  if (candidates.length === 1) return { companyId: candidates[0].companyId, actor: authorization.actor };
  const probePath = `/api/retailers/${encodeURIComponent(retailerId)}?firm=${encodeURIComponent(companyName)}`;
  for (const candidate of candidates) {
    const response = await forward(stubFor(env, candidate.companyId), probePath, { env, actor: authorization.actor });
    const payload = await response.json().catch(() => null);
    if (response.ok && payload?.ok && payload.retailer) return { companyId: candidate.companyId, actor: authorization.actor };
  }
  failure('Retailer not found', 404);
}

const SLUG_SHAPED = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
function slugShaped(value) {
  return typeof value === 'string' && SLUG_SHAPED.test(value.trim());
}

async function companyIdForDisplayName(env, request, companyName) {
  const authorization = await identityAuthorizeCombined(env, request);
  const { companies: hotCompanies } = await callIdentityRaw(env, '/identity/hot-companies/list', {});
  const match = hotCompanies.find((c) => c.companyName === companyName && (authorization.openable || authorization.companies).includes(c.companyId));
  if (!match) failure('That firm is not available for this account', 404);
  return match.companyId;
}

async function resolveCanonicalReadDisplayName(env, request, url) {
  if (isCanonicalReadQueryPath(url)) {
    const named = url.searchParams.get('firm');
    if (!named || named === '__combined__' || slugShaped(named)) return url;
    const resolved = new URL(url);
    resolved.searchParams.set('firm', await companyIdForDisplayName(env, request, named.trim()));
    return resolved;
  }
  const voucher = url.pathname.match(/^\/api\/voucher\/([^/]+)\/([^/]+)$/);
  if (!voucher) return url;
  const named = decodeURIComponent(voucher[1]);
  if (slugShaped(named)) return url;
  const resolved = new URL(url);
  resolved.pathname = `/api/voucher/${encodeURIComponent(await companyIdForDisplayName(env, request, named.trim()))}/${voucher[2]}`;
  return resolved;
}

async function companyDisplayName(env, companyId) {
  const { companies } = await callIdentityRaw(env, '/identity/hot-companies/list', {});
  return companies.find((company) => company.companyId === companyId)?.companyName || companyId;
}

const MAX_TALLY_ORDER_LINES = 200;

async function orderSnapshotForTally(env, companyId, orderId, actor) {
  const response = await forward(stubFor(env, companyId), `/api/orders/${orderId}?firm=${encodeURIComponent(companyId)}`, { env, actor });
  const detail = await response.json().catch(() => null);
  if (!response.ok || !detail?.ok || !detail.order) failure('Order not found', 404);
  const rows = Array.isArray(detail.items) ? detail.items : [];
  if (rows.length > MAX_TALLY_ORDER_LINES) failure(`This order has ${rows.length} lines; Tally export handles up to ${MAX_TALLY_ORDER_LINES} at a time.`, 413);
  const order = detail.order;
  const text = (value) => (value === null || value === undefined ? null : String(value).slice(0, 400));
  const amount = (value) => (value === null || value === undefined || value === '' ? null : Number(value));
  const named = text(order.tally_company_name);
  const tallyCompanyName = named && named !== companyId && named !== text(order.firm) ? named : await companyDisplayName(env, companyId);
  return {
    stored: order,
    order: {
      id: Number(order.id),
      order_number: text(order.order_number),
      firm: text(order.firm) || companyId,
      tally_company_name: tallyCompanyName,
      source_order_id: `${companyId}-${order.order_number || `BI-${order.id}`}`,
      order_date: text(order.order_date),
      retailer_ledger_name: text(order.retailer_ledger_name),
      salesman: text(order.salesman),
      status: text(order.status),
      tally_export_status: text(order.tally_export_status),
      created_by: text(order.created_by),
      approved_by: text(order.approved_by),
    },
    items: rows.map((item) => ({
      id: Number(item.id),
      stock_item_name: text(item.stock_item_name),
      display_product_name: text(item.display_product_name),
      ordered_qty: amount(item.ordered_qty),
      approved_qty: amount(item.approved_qty),
      unit: text(item.unit),
      rate: amount(item.rate),
      amount: amount(item.amount),
    })),
  };
}

async function recordTallyAttemptOnOrder(env, companyId, orderId, { stage, sourceOrderId, job, result, actor, forceReExport, forceReason, requestSummary }) {
  const succeeded = job?.status === 'succeeded' && result?.ok !== false;
  const uncertain = !!result?.uncertain;
  try {
    await forward(stubFor(env, companyId), '/compat/orders/write', {
      method: 'POST', env,
      rawBody: JSON.stringify({
        pathname: `/api/orders/${orderId}/tally-attempt`,
        body: {
          firm: companyId, stage, sourceOrderId,
          status: succeeded ? 'success' : (uncertain ? 'uncertain' : 'failed'),
          tallyOpen: !!result?.tallyReadiness?.open,
          requestSummary: requestSummary || null,
          voucherNumber: result?.tallyVoucherNumber || result?.voucherNumber || null,
          errorMessage: succeeded ? null : String(job?.error || result?.error || 'The attempt did not succeed').slice(0, 2000),
          ...(forceReExport ? { forceReExport: true, forceReason: forceReason || null } : {}),
        },
        actor,
      }),
    });
  } catch {  }
}

async function recordTallyExportOnOrder(env, companyId, orderId, result, actor) {
  const voucherNumber = result?.tallyVoucherNumber || result?.voucherNumber || result?.result?.voucherNumber || null;
  const status = (result?.ok === false || result?.recorded === 'Failed') ? 'Failed' : (result?.recorded === 'Exported' || voucherNumber ? 'Exported' : null);
  if (!status) return;
  try {
    await forward(stubFor(env, companyId), '/compat/orders/write', {
      method: 'POST', env,
      rawBody: JSON.stringify({ pathname: `/api/orders/${orderId}/tally-export-status`, body: { firm: companyId, status, ...(voucherNumber ? { voucherNumber } : {}) }, actor }),
    });
  } catch {  }
}

const TALLY_SEND_PREFIX = (companyId, orderId) => `tally-send:${companyId}:${orderId}:`;

async function setOrderTallyStatus(env, companyId, orderId, status, actor, extra = {}) {
  await forward(stubFor(env, companyId), '/compat/orders/write', {
    method: 'POST', env,
    rawBody: JSON.stringify({ pathname: `/api/orders/${orderId}/tally-export-status`, body: { firm: companyId, status, ...extra }, actor }),
  });
}

function tallyBlocker({ order, items }) {
  if (!['Approved', 'Partially Approved', 'Sent to Dispatch'].includes(order.status)) return `the order is ${order.status}`;
  if (!items.length) return 'the order has no lines';
  const unmatched = items.filter((item) => String(item.stock_item_name || '').startsWith('To match: ')).length;
  if (unmatched) return `${unmatched} line${unmatched === 1 ? ' has' : 's have'} no product yet`;
  const unpriced = items.filter((item) => !(Number(item.rate) > 0)).length;
  if (unpriced) return `${unpriced} line${unpriced === 1 ? ' has' : 's have'} no rate`;
  return null;
}

async function queueTallySend(env, companyId, orderId, actor, { forceReExport = false, forceReason, again = false } = {}) {
  const snapshot = await orderSnapshotForTally(env, companyId, orderId, actor);
  if (snapshot.stored?.tally_export_status === 'Exported' && !forceReExport) {
    return { ok: true, alreadyExported: true, voucherNumber: snapshot.stored?.tally_voucher_number || null };
  }
  if (snapshot.stored?.tally_export_status === 'Queued' && !again && !forceReExport) return { ok: true, queued: true, alreadyQueued: true };
  const blocker = tallyBlocker(snapshot);
  if (blocker) return { ok: false, blocked: true, error: `Not sent to Tally: ${blocker}.` };
  const payload = { orderId, order: snapshot.order, items: snapshot.items, ...(forceReExport ? { forceReExport: true, forceReason: String(forceReason || 'Sent again from the order').slice(0, 500) } : {}) };
  const outcome = await runLocalActionAndAwait(env, { companyId, actor, type: 'TALLY_SALES_ORDER_PUSH', payload, idempotencyKey: `${TALLY_SEND_PREFIX(companyId, orderId)}${crypto.randomUUID()}`, timeoutMs: 0 });
  await setOrderTallyStatus(env, companyId, orderId, 'Queued', actor);
  return { ok: true, queued: true, jobId: outcome.jobId || outcome.job?.id || null };
}

function tallyRefusal(job) {
  const raw = String(job?.error || job?.result?.error || '');
  const at = raw.indexOf('{');
  if (/^Pre-push dry-run/.test(raw) && at > 0) {
    try {
      const body = JSON.parse(raw.slice(at));
      const said = [...(body.errors || []), ...(body.validationErrors || []), ...(body.warnings || [])]
        .map((entry) => (typeof entry === 'string' ? entry : entry?.message || entry?.error || JSON.stringify(entry))).filter(Boolean);
      if (said.length) return `Tally check: ${said.slice(0, 4).join('; ')}`.slice(0, 600);
    } catch {  }
  }
  if (job?.status === 'expired') return 'The office PC did not pick this up in time -- check that it is on, then send again.';
  return (raw || 'Tally did not confirm the voucher').slice(0, 600);
}

async function reconcileTallySend(env, companyId, orderId, actor) {
  const { queueCompanyId } = await resolveCompanion(env, companyId);
  const scopedActor = queueCompanyId === companyId ? { ...actor, authorizedCompanyId: companyId } : queueActor(actor, queueCompanyId);
  const res = await forwardLocalAction(localActionStub(env, queueCompanyId), `/actions/list?limit=1&keyPrefix=${encodeURIComponent(TALLY_SEND_PREFIX(companyId, orderId))}`, { env, actor: scopedActor });
  const listed = await res.json().catch(() => null);
  const job = listed?.ok ? listed.jobs?.[0] : null;
  if (!job) return { ok: true, state: 'none' };
  if (job.status === 'queued' || job.status === 'leased') return { ok: true, state: 'sending', since: job.createdAt, pickedUp: job.status === 'leased' };
  const result = job.result || {};
  const succeeded = job.status === 'succeeded' && result.ok !== false && !result.uncertain;
  const voucherNumber = result.tallyVoucherNumber || result.voucherNumber || result.result?.voucherNumber || null;
  const reason = succeeded ? null : (result.uncertain ? 'Tally did not confirm the voucher -- send again; it is checked before a second voucher is made.' : tallyRefusal(job));
  const snapshot = await orderSnapshotForTally(env, companyId, orderId, actor);
  if (snapshot.stored?.tally_export_status === 'Queued') {
    await recordTallyAttemptOnOrder(env, companyId, orderId, { stage: 'push', sourceOrderId: snapshot.order.source_order_id, job, result, actor, requestSummary: { items: snapshot.items.length, party: snapshot.order.retailer_ledger_name, firm: companyId } });
    await setOrderTallyStatus(env, companyId, orderId, succeeded ? 'Exported' : 'Failed', actor, succeeded ? (voucherNumber ? { voucherNumber } : {}) : { reason });
  }
  return { ok: true, state: succeeded ? 'exported' : 'failed', voucherNumber, error: reason, at: job.completedAt || null };
}

const RETAILER_ID_WRITE_PATH = /^\/api\/retailers\/([^/]+)\/(?:profile|notes|tags|tags\/delete|score-override|score-override\/clear)$/;
async function retailersWriteCompanyId(env, request, url, body) {
  const explicit = typeof body?.firm === 'string' ? body.firm.trim() : '';
  if (explicit && explicit !== '__combined__' && slugShaped(explicit)) return explicit;
  const pathMatch = url.pathname.match(RETAILER_ID_WRITE_PATH);
  const bodyId = Array.isArray(body?.ids) && body.ids.length ? String(body.ids[0]) : '';
  const rawId = pathMatch ? decodeURIComponent(pathMatch[1]) : bodyId;
  const decodedName = rawId ? (decodeRetailerId(rawId)?.firm || '') : '';
  const companyName = decodedName || (explicit && explicit !== '__combined__' ? explicit : '');
  if (!companyName) failure('A firm is required for this action', 400);
  return await companyIdForDisplayName(env, request, companyName);
}

function pageFirm(request) {
  const value = String(request.headers.get('x-avatar-firm') || '').trim();
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value) ? value : '';
}
function applyPageFirm(request, url) {
  if (!url.pathname.startsWith('/api/') || url.pathname.startsWith('/api/native/') || url.searchParams.get('firm')) return;
  const firm = pageFirm(request);
  if (firm) url.searchParams.set('firm', firm);
}

async function writeCompanyId(env, request, body) {
  const explicit = typeof body?.firm === 'string' && body.firm.trim() ? body.firm.trim() : pageFirm(request);
  if (!explicit) failure('A firm is required for this action', 400);
  if (explicit === '__combined__') failure('A single firm is required for this action (Combined cannot be used here)', 400);
  if (slugShaped(explicit)) return explicit;
  return await companyIdForDisplayName(env, request, explicit);
}

function whatsappSecretsFromEnv(env) {
  return {
    providerMode: (env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_ID) ? 'cloud' : 'off',
    phoneNumberId: env.WHATSAPP_PHONE_ID || '',
    accessToken: env.WHATSAPP_TOKEN || '',
    verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',
    appSecret: env.WHATSAPP_APP_SECRET || '',
    businessId: env.WHATSAPP_BUSINESS_ID || '',
    wabaId: env.WHATSAPP_WABA_ID || '',
    appId: env.WHATSAPP_APP_ID || '',
    graphBase: env.WHATSAPP_GRAPH_BASE || 'https://graph.facebook.com/v25.0',
  };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': SECURITY_CSP,
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
      'strict-transport-security': 'max-age=31536000; includeSubDomains',
    },
  });
}

function failure(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function secure(response) {
  const headers = new Headers(response.headers);
  headers.set('content-security-policy', SECURITY_CSP);
  headers.set('x-content-type-options', 'nosniff');
  headers.set('x-frame-options', 'DENY');
  headers.set('referrer-policy', 'no-referrer');
  headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  headers.set('strict-transport-security', 'max-age=31536000; includeSubDomains');
  headers.set('cache-control', 'no-store');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function privatePreviewEnabled(env) { return env.NATIVE_ROLLOUT === 'private-preview'; }
function identityPreviewEnabled(env) { return env.NATIVE_ROLLOUT === 'identity-preview'; }
function previewEnabled(env) { return privatePreviewEnabled(env) || identityPreviewEnabled(env); }

function requirePreview(request, env, url) {
  if (!privatePreviewEnabled(env)) failure('Cloud-native private preview is not enabled', 503);
  if (!env.NATIVE_PREVIEW_ACCESS_TOKEN || !constantTimeEqual(request.headers.get('x-avatar-preview-token'), env.NATIVE_PREVIEW_ACCESS_TOKEN)) {
    failure('Authentication required', 401);
  }
  const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
  if (!constantTimeEqual(request.headers.get('x-avatar-company-id'), companyId)) failure('Company scope mismatch', 403);
  return companyId;
}

async function signedSync(request, env, url) {
  if (!previewEnabled(env)) failure('Cloud-native preview is not enabled', 503);
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > MAX_SYNC_BODY_BYTES) failure('Sync request is too large', 413);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_SYNC_BODY_BYTES) failure('Sync request is too large', 413);
  if (!env.NATIVE_PREVIEW_SYNC_SECRET) failure('Preview sync is not configured', 503);
  const verified = await verifyBridgeSignature({
    secret: env.NATIVE_PREVIEW_SYNC_SECRET,
    method: request.method,
    path: url.pathname,
    timestamp: request.headers.get('x-avatar-timestamp') || '',
    nonce: request.headers.get('x-avatar-nonce') || '',
    rawBody,
    suppliedSignature: request.headers.get('x-avatar-signature') || '',
  });
  if (!verified) failure('Invalid Avatar Sync signature', 401);
  let body;
  try { body = JSON.parse(rawBody || '{}'); } catch { failure('Invalid sync JSON'); }
  const companyId = safeSegment(body.companyId, 'company id');
  return { companyId, rawBody };
}

function stubFor(env, companyId) {
  if (!env.NATIVE_EDGE_SHARED_SECRET) failure('Internal cloud authorization is not configured', 503);
  return env.AVATAR_COMPANY_HOT.get(env.AVATAR_COMPANY_HOT.idFromName(companyId));
}

export function identityStub(env) {
  if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
  return env.AVATAR_IDENTITY.get(env.AVATAR_IDENTITY.idFromName('avatar-identity-v1'));
}


export function localActionStub(env, companyId) {
  if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_COMPANY_LOCAL_ACTIONS) failure('Local action service is not configured', 503);
  return env.AVATAR_COMPANY_LOCAL_ACTIONS.get(env.AVATAR_COMPANY_LOCAL_ACTIONS.idFromName(companyId));
}

async function readBoundedRawBody(request, maximum, label) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (Number.isFinite(declared) && declared > maximum) failure(`${label} is too large`, 413);
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > maximum) failure(`${label} is too large`, 413);
  return rawBody;
}

function parseActionBody(rawBody) {
  try {
    const body = JSON.parse(rawBody || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) failure('Invalid local action JSON');
    return body;
  } catch (error) {
    if (error?.status) throw error;
    failure('Invalid local action JSON');
  }
}
async function forwardIdentity(request, env, url) {
  if (!previewEnabled(env)) failure('Cloud-native preview is not enabled', 503);
  const isBootstrap = url.pathname === '/api/native/auth/bootstrap-owner';
  const isOwnerReset = url.pathname === '/api/native/auth/reset-owner-password';
  const isClearLockouts = url.pathname === '/api/native/auth/clear-login-lockouts';
  if (isBootstrap || isOwnerReset || isClearLockouts) {
    if (!env.NATIVE_OWNER_BOOTSTRAP_SECRET || !constantTimeEqual(request.headers.get('x-avatar-owner-bootstrap'), env.NATIVE_OWNER_BOOTSTRAP_SECRET)) {
      failure(isBootstrap ? 'Owner bootstrap authorization failed' : isOwnerReset ? 'Owner password reset authorization failed' : 'Lockout clear authorization failed', 401);
    }
  }
  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.delete('x-avatar-owner-bootstrap');
  headers.set('x-avatar-edge-authorization', env.NATIVE_EDGE_SHARED_SECRET);
  headers.set('x-avatar-public-origin', url.origin);
  if (isBootstrap || isOwnerReset || isClearLockouts) headers.set('x-avatar-bootstrap-authorized', 'yes');
  let rawBody;
  if (!['GET', 'HEAD'].includes(request.method)) {
    const declared = Number(request.headers.get('content-length') || 0);
    if (Number.isFinite(declared) && declared > MAX_IDENTITY_BODY_BYTES) failure('Identity request is too large', 413);
    rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_IDENTITY_BODY_BYTES) failure('Identity request is too large', 413);
  }
  const suffix = url.pathname.slice('/api/native/auth'.length);
  const path = suffix === '/bootstrap-owner' ? '/identity/bootstrap' : suffix === '/reset-owner-password' ? '/identity/reset-owner-password' : suffix === '/clear-login-lockouts' ? '/identity/clear-login-lockouts' : `/identity${suffix}`;
  const query = suffix === '/users' ? url.search : '';
  return identityStub(env).fetch(new Request(`https://avatar.internal${path}${query}`, { method: request.method, headers, body: rawBody }));
}
async function identityAuthorizePayload(request, env, url) {
  if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
  const rawFirm = url.searchParams.get('firm');
  const companyId = rawFirm === '__combined__' ? rawFirm : safeSegment(rawFirm, 'firm');
  const headers = new Headers({
    'content-type': 'application/json',
    'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET,
  });
  const sessionCookie = request.headers.get('cookie');
  if (sessionCookie) headers.set('cookie', sessionCookie);
  const bearer = request.headers.get('authorization');
  if (bearer) headers.set('authorization', bearer);
  const authorization = await identityStub(env).fetch(new Request('https://avatar.internal/identity/authorize', {
    method: 'POST',
    headers,
    body: JSON.stringify({ companyId }),
  }));
  const payload = await authorization.json().catch(() => null);
  if (!authorization.ok || !payload?.ok) failure(String(payload?.error || 'Authentication required'), authorization.status || 401);
  if (!constantTimeEqual(payload.companyId, companyId)) failure('Company scope mismatch', 403);
  return payload;
}
async function homeCompanyOf(request, env) {
  const headers = new Headers({ 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET });
  const cookie = request.headers.get('cookie'); if (cookie) headers.set('cookie', cookie);
  const bearer = request.headers.get('authorization'); if (bearer) headers.set('authorization', bearer);
  const response = await identityStub(env).fetch(new Request('https://avatar.internal/identity/session', { headers }));
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok || !payload.user?.companyId) failure(String(payload?.error || 'Authentication required'), response.status === 200 ? 401 : response.status || 401);
  return newestBooksOf(env, safeSegment(payload.user.companyId, 'firm'));
}
let newestBooksCache = null;
async function newestBooksOf(env, companyId) {
  if (!newestBooksCache || Date.now() - newestBooksCache.at > 60_000) {
    const listed = await callIdentityRaw(env, '/identity/hot-companies/list', {}).catch(() => null);
    newestBooksCache = { at: Date.now(), map: listed?.newerBooks || {} };
  }
  return newestBooksCache.map[companyId] || companyId;
}
async function authorizeIdentityAnalyticsRead(request, env, url) {
  return (await identityAuthorizePayload(request, env, url)).companyId;
}
async function authorizeReadWithActor(request, env, url) {
  if (privatePreviewEnabled(env) || !identityPreviewEnabled(env)) return { companyId: await authorizeAnalyticsRead(request, env, url), actor: undefined };
  return authorizeAnalyticsReadWithActor(request, env, url);
}
async function authorizeAnalyticsReadWithActor(request, env, url) {
  if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
  const payload = await identityAuthorizePayload(request, env, url);
  return { companyId: payload.companyId, actor: payload.user };
}
async function authorizeAnalyticsReadWithActorForCompany(request, env, companyId) {
  if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
  const headers = new Headers({ 'content-type': 'application/json', 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET });
  const sessionCookie = request.headers.get('cookie');
  if (sessionCookie) headers.set('cookie', sessionCookie);
  const authorization = await identityStub(env).fetch(new Request('https://avatar.internal/identity/authorize', { method: 'POST', headers, body: JSON.stringify({ companyId }) }));
  const payload = await authorization.json().catch(() => null);
  if (!authorization.ok || !payload?.ok) failure(String(payload?.error || 'Authentication required'), authorization.status || 401);
  if (!constantTimeEqual(payload.companyId, companyId)) failure('Company scope mismatch', 403);
  return { companyId: payload.companyId, actor: payload.user };
}

async function decodeShardBareId(env, externalId) {
  const decoded = decodeShardId(externalId);
  if (!decoded) return { companyId: null, localId: null };
  const companyId = await companyForShard(env, decoded.shardId);
  return { companyId, localId: decoded.localId };
}

async function authorizeCompanyMember(request, env, url, { mutate = false } = {}) {
  if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
  const rawFirm = url.searchParams.get('firm');
  const companyId = rawFirm === '__combined__' ? rawFirm : safeSegment(rawFirm, 'firm');
  const headers = new Headers({ 'content-type': 'application/json', 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET });
  const sessionCookie = request.headers.get('cookie'); if (sessionCookie) headers.set('cookie', sessionCookie);
  const bearer = request.headers.get('authorization'); if (bearer) headers.set('authorization', bearer);
  if (mutate) { const origin = request.headers.get('origin'); const csrf = request.headers.get('x-avatar-csrf'); if (origin) headers.set('origin', origin); if (csrf) headers.set('x-avatar-csrf', csrf); headers.set('x-avatar-public-origin', url.origin); }
  const path = mutate ? '/identity/authorize-mutation' : '/identity/authorize';
  const authorization = await identityStub(env).fetch(new Request(`https://avatar.internal${path}`, { method: 'POST', headers, body: JSON.stringify({ companyId }) }));
  const payload = await authorization.json().catch(() => null);
  if (!authorization.ok || !payload?.ok) failure(String(payload?.error || 'Authentication required'), authorization.status || 401);
  if (!constantTimeEqual(payload.companyId, companyId)) failure('Company scope mismatch', 403);
  return payload;
}
async function authorizeCompanyMemberForCompany(request, env, url, companyId, { mutate = false } = {}) {
  if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
  const headers = new Headers({ 'content-type': 'application/json', 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET });
  const sessionCookie = request.headers.get('cookie'); if (sessionCookie) headers.set('cookie', sessionCookie);
  if (mutate) { const origin = request.headers.get('origin'); const csrf = request.headers.get('x-avatar-csrf'); if (origin) headers.set('origin', origin); if (csrf) headers.set('x-avatar-csrf', csrf); headers.set('x-avatar-public-origin', url.origin); }
  const path = mutate ? '/identity/authorize-mutation' : '/identity/authorize';
  const authorization = await identityStub(env).fetch(new Request(`https://avatar.internal${path}`, { method: 'POST', headers, body: JSON.stringify({ companyId }) }));
  const payload = await authorization.json().catch(() => null);
  if (!authorization.ok || !payload?.ok) failure(String(payload?.error || 'Authentication required'), authorization.status || 401);
  if (!constantTimeEqual(payload.companyId, companyId)) failure('Company scope mismatch', 403);
  return payload;
}
async function authorizeOwnerAdminCompany(request, env, url, opts = {}) {
  const payload = await authorizeCompanyMember(request, env, url, opts);
  if (!['owner', 'admin'].includes(payload.user?.role)) failure('Not permitted', 403);
  return payload;
}
async function authorizeAnalyticsRead(request, env, url) {
  if (privatePreviewEnabled(env)) return requirePreview(request, env, url);
  if (identityPreviewEnabled(env)) return authorizeIdentityAnalyticsRead(request, env, url);
  failure('Cloud-native preview is not enabled', 503);
}
async function authorizeBrowserLocalAction(request, env, url, { companyId, targetDeviceId = null, mutate = false }) {
  if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
  const headers = new Headers({
    'content-type': 'application/json',
    'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET,
    'x-avatar-public-origin': url.origin,
  });
  const sessionCookie = request.headers.get('cookie');
  const origin = request.headers.get('origin');
  const csrf = request.headers.get('x-avatar-csrf');
  if (sessionCookie) headers.set('cookie', sessionCookie);
  if (origin) headers.set('origin', origin);
  if (csrf) headers.set('x-avatar-csrf', csrf);
  const authorization = await identityStub(env).fetch(new Request(`https://avatar.internal/identity/${mutate ? 'authorize-action' : 'authorize'}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ companyId, ...(targetDeviceId ? { targetDeviceId } : {}) }),
  }));
  const payload = await authorization.json().catch(() => null);
  if (!authorization.ok || !payload?.ok) failure(String(payload?.error || 'Authentication required'), authorization.status || 401);
  if (!constantTimeEqual(payload.companyId, companyId)) failure('Company scope mismatch', 403);
  if (targetDeviceId && !constantTimeEqual(payload.targetDeviceId, targetDeviceId)) failure('Target device scope mismatch', 403);
  return payload;
}

async function authorizeCompanionDevice(request, env, url, rawBody) {
  if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
  const headers = new Headers({
    'content-type': 'application/json',
    'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET,
    'x-avatar-original-method': request.method,
    'x-avatar-original-path': url.pathname,
  });
  for (const name of ['x-avatar-timestamp', 'x-avatar-nonce', 'x-avatar-signature']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const authorization = await identityStub(env).fetch(new Request('https://avatar.internal/identity/authorize-device', {
    method: 'POST', headers, body: rawBody,
  }));
  const payload = await authorization.json().catch(() => null);
  if (!authorization.ok || !payload?.ok) failure(String(payload?.error || 'Enrolled device authentication failed'), authorization.status || 401);
  return payload;
}

export async function forwardLocalAction(stub, path, { method = 'GET', rawBody, env, actor = null, device = null } = {}) {
  const headers = new Headers({ 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET });
  if (rawBody !== undefined) headers.set('content-type', 'application/json');
  if (actor) {
    headers.set('x-avatar-user-id', actor.id);
    headers.set('x-avatar-company-id', actor.companyId);
    if (actor.authorizedCompanyId) headers.set('x-avatar-authorized-company-id', actor.authorizedCompanyId);
    headers.set('x-avatar-user-name', actor.name);
    headers.set('x-avatar-user-role', actor.role);
  }
  if (device) {
    headers.set('x-avatar-device-company-id', device.companyId);
    headers.set('x-avatar-device-id', device.id);
  }
  return stub.fetch(new Request(`https://avatar.internal${path}`, { method, headers, body: rawBody }));
}
async function processCampaignLaunchBatch(env, { companyId, actor, campaignId }) {
  const prepRes = await forward(stubFor(env, companyId), '/compat/account-confirmation/campaign-launch-prepare', { method: 'POST', rawBody: JSON.stringify({ campaignId, actor }), env });
  const prep = await prepRes.json().catch(() => null);
  if (!prepRes.ok || !prep?.ok) return { ok: false, error: prep?.error || 'Could not prepare campaign launch', status: prepRes.status || 400 };
  const canAutoSend = !!prep.campaignWhatsappEnabled && !!env.NATIVE_PUBLIC_APP_URL;
  const batch = prep.toProcess.slice(0, LAUNCH_BATCH_SIZE);
  const remaining = prep.toProcess.length - batch.length;
  const results = prep.skipped.map((s) => ({ retailer: s.retailer, ok: false, skipped: true, reason: s.reason }));
  for (const item of batch) {
    const genOutcome = await runLocalActionAndAwait(env, {
      companyId, actor, type: 'LOCAL_EXPORT',
      payload: { exportId: crypto.randomUUID(), reportKey: 'account-confirmation-snapshot-generate', parameters: { firm: companyId, retailerLedgerName: item.retailer, cutoffDate: prep.cutoffDate, generatedBy: actor?.name } },
      idempotencyKey: `campaign-snapshot-${campaignId}-${companyId}-${crypto.randomUUID()}`,
    });
    if (!genOutcome.completed) { results.push({ retailer: item.retailer, ok: false, skipped: false, reason: 'Snapshot generation is still pending -- launch again shortly to pick this retailer up.' }); continue; }
    if (genOutcome.job.status !== 'succeeded') { results.push({ retailer: item.retailer, ok: false, skipped: false, reason: genOutcome.job.error || `Local action ${genOutcome.job.status}` }); continue; }
    const writeRes = await forward(stubFor(env, companyId), '/compat/account-confirmation/snapshot-write', { method: 'POST', rawBody: JSON.stringify({ snapshot: genOutcome.job.result.snapshot, entries: genOutcome.job.result.entries, filename: genOutcome.job.result.filename, contentType: genOutcome.job.result.contentType, contentBase64: genOutcome.job.result.contentBase64, actor }), env });
    const written = await writeRes.json().catch(() => null);
    if (!writeRes.ok || !written?.ok) { results.push({ retailer: item.retailer, ok: false, skipped: false, reason: written?.error || 'Could not persist the generated snapshot' }); continue; }
    const inviteRes = await forward(stubFor(env, companyId), '/compat/account-confirmation/campaign-launch-invite', { method: 'POST', rawBody: JSON.stringify({ firm: companyId, retailerLedgerName: item.retailer, snapshotId: written.snapshotId, campaignId, channel: prep.channel, actor }), env });
    const invite = await inviteRes.json().catch(() => null);
    if (!inviteRes.ok || !invite?.ok) { results.push({ retailer: item.retailer, ok: false, skipped: false, reason: invite?.error || 'Could not create invitation', ambiguous: invite?.ambiguous || false }); continue; }
    let delivery = { status: 'ready_for_manual_send', channel: 'manual', providerMessageId: null };
    if (canAutoSend && invite.link) {
      const sendOutcome = await runLocalActionAndAwait(env, { companyId, actor, type: 'WHATSAPP_ADMIN', payload: { op: 'campaign-invitation-send', phone: invite.phone, link: invite.link, statementNumber: invite.statementNumber, closingBalancePaise: invite.closingBalancePaise }, idempotencyKey: `campaign-send-${invite.requestId}-${crypto.randomUUID()}` });
      if (sendOutcome.completed && sendOutcome.job.status === 'succeeded') {
        const d = sendOutcome.job.result?.data || sendOutcome.job.result || {};
        if (d.status) delivery = { status: d.status, channel: d.channel || 'manual', providerMessageId: d.providerMessageId || null };
      }
    }
    await forward(stubFor(env, companyId), '/compat/account-confirmation/campaign-log-communication', { method: 'POST', rawBody: JSON.stringify({ requestId: invite.requestId, channel: delivery.channel, template: 'campaign_invitation', recipient: invite.phone, status: delivery.status, providerMessageId: delivery.providerMessageId, actor }), env });
    results.push({ retailer: item.retailer, ok: true, skipped: false, requestId: invite.requestId, statementNumber: invite.statementNumber, deliveryStatus: delivery.status, deliveryChannel: delivery.channel });
  }
  const anySucceeded = results.some((r) => r.ok);
  if (anySucceeded) await forward(stubFor(env, companyId), '/compat/account-confirmation/campaign-launch-finalize', { method: 'POST', rawBody: JSON.stringify({ campaignId, actor }), env });
  return {
    ok: true, campaignId, total: prep.total, campaignStatus: anySucceeded ? 'Active' : 'Draft',
    sent: results.filter((r) => r.ok && r.deliveryStatus === 'sent').length,
    readyForManualSend: results.filter((r) => r.ok && r.deliveryStatus === 'ready_for_manual_send').length,
    skipped: results.filter((r) => r.skipped).length,
    failed: results.filter((r) => !r.ok && !r.skipped).length,
    autoSendWasEnabled: canAutoSend, results, remaining, pending: remaining > 0,
  };
}
async function processDueRemindersBatch(env, { companyId, actor, campaignId, firm }) {
  const prepRes = await forward(stubFor(env, companyId), '/compat/account-confirmation/reminder-prepare', { method: 'POST', rawBody: JSON.stringify({ campaignId, firm, actor }), env });
  const prep = await prepRes.json().catch(() => null);
  if (!prepRes.ok || !prep?.ok) return { ok: false, error: prep?.error || 'Could not prepare reminders', status: prepRes.status || 400 };
  const canAutoSend = !!prep.campaignWhatsappEnabled && !!env.NATIVE_PUBLIC_APP_URL;
  const batch = prep.due.slice(0, REMINDER_BATCH_SIZE);
  const remaining = prep.due.length - batch.length;
  const results = [...prep.preResults];
  for (const item of batch) {
    const reissueRes = await forward(stubFor(env, companyId), '/compat/account-confirmation/reminder-reissue', { method: 'POST', rawBody: JSON.stringify({ requestId: item.requestId, actor, companyId }), env });
    const reissue = await reissueRes.json().catch(() => null);
    if (!reissueRes.ok || !reissue?.ok) { results.push({ requestId: item.requestId, retailer: item.retailer, action: 'failed', reason: reissue?.error || 'Could not reissue link' }); continue; }
    let delivery = { status: 'ready_for_manual_send', channel: 'manual', providerMessageId: null };
    if (canAutoSend && reissue.link) {
      const sendOutcome = await runLocalActionAndAwait(env, { companyId, actor, type: 'WHATSAPP_ADMIN', payload: { op: 'campaign-reminder-send', phone: reissue.phone, link: reissue.link, statementNumber: reissue.statementNumber, daysSinceSent: item.daysSinceSent }, idempotencyKey: `reminder-send-${item.requestId}-${crypto.randomUUID()}` });
      if (sendOutcome.completed && sendOutcome.job.status === 'succeeded') {
        const d = sendOutcome.job.result?.data || sendOutcome.job.result || {};
        if (d.status) delivery = { status: d.status, channel: d.channel || 'manual', providerMessageId: d.providerMessageId || null };
      }
    }
    await forward(stubFor(env, companyId), '/compat/account-confirmation/reminder-log', { method: 'POST', rawBody: JSON.stringify({ requestId: item.requestId, channel: delivery.channel, template: 'campaign_reminder', recipient: reissue.phone, status: delivery.status, providerMessageId: delivery.providerMessageId, reminderCount: item.reminderCount + 1, actor }), env });
    results.push({ requestId: item.requestId, retailer: item.retailer, action: 'reminded', reminderNumber: item.reminderCount + 1, deliveryStatus: delivery.status, deliveryChannel: delivery.channel });
  }
  return {
    ok: true, total: prep.total, autoSendWasEnabled: canAutoSend,
    reminded: results.filter((r) => r.action === 'reminded').length,
    expired: results.filter((r) => r.action === 'expired').length,
    notDue: results.filter((r) => r.action === 'not_due').length,
    skippedOrFailed: results.filter((r) => r.action === 'skipped_no_phone' || r.action === 'failed').length,
    results, remaining, pending: remaining > 0,
  };
}
const COMMON_OPERATIONS_COMPANY_ID = 'alphademo2';
const PER_COMPANY_OPERATIONS_PATHS = new Set(['/api/customer-operations/ledger-candidates', '/api/customer-operations/avatar-product-candidates']);
export function isCommonOperationsPath(path) {
  const pathname = String(path || '').split('?')[0];
  if (PER_COMPANY_OPERATIONS_PATHS.has(pathname) || pathname.startsWith('/api/customer-operations/documents/') || pathname.startsWith('/api/customer-operations/voice-calls')) return false;
  return pathname.startsWith('/api/customer-operations/') || pathname.startsWith('/compat/mobile-sync/');
}
function operationsStub(env) {
  return stubFor(env, COMMON_OPERATIONS_COMPANY_ID);
}

async function forward(stub, path, { method = 'GET', rawBody, env, syncNonce, actor } = {}) {
  if (env && isCommonOperationsPath(path)) stub = operationsStub(env);
  const headers = new Headers({ 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET });
  if (rawBody !== undefined) headers.set('content-type', 'application/json');
  if (syncNonce) headers.set('x-avatar-nonce', syncNonce);
  if (actor) {
    headers.set('x-avatar-user-id', actor.id);
    headers.set('x-avatar-user-name', actor.name || '');
    headers.set('x-avatar-user-role', actor.role || '');
    if (actor.email) headers.set('x-avatar-user-email', actor.email);
    if (actor.replacementCompany) headers.set('x-avatar-replacement-company', actor.replacementCompany);
    if (actor.serviceRole) headers.set('x-avatar-service-role', actor.serviceRole);
    if (actor.serviceCentreId) headers.set('x-avatar-service-centre', String(actor.serviceCentreId));
  }
  return stub.fetch(new Request(`https://avatar.internal${path}`, { method, headers, body: rawBody }));
}

async function syncReplacementAccount(env, response) {
  try {
    const payload = await response.json();
    if (!payload?.ok || !payload.replacementAccountChanged || !payload.user?.id) return;
    const result = await forward(operationsStub(env), '/compat/replacement/account-changed', {
      method: 'POST', env,
      rawBody: JSON.stringify({ userId: payload.user.id, name: payload.user.name, replacementCompany: payload.user.replacementCompany || null }),
    });
    if (!result.ok) console.warn(JSON.stringify({ replacementAccountSync: 'failed', status: result.status }));
  } catch (error) {
    console.warn(JSON.stringify({ replacementAccountSync: 'failed', error: String(error?.message || error).slice(0, 200) }));
  }
}

export default {
  async fetch(request, env, ctx) {
    try {
      const url = new URL(request.url);
      applyPageFirm(request, url);
      if (request.method === 'GET' && url.pathname === '/health') return json({ ok: true, service: 'avatar-cloud-native', rollout: env.NATIVE_ROLLOUT || 'disabled' });
      if (request.method === 'GET' && url.pathname === '/api/health') return json({ ok: true, ts: Date.now() });
      if (request.method === 'GET' && url.pathname === '/api/native/health') return json({ ok: true, service: 'avatar-cloud-native', ts: Date.now() });

      if (request.method === 'GET' && (url.pathname === '/api/native/sync-client/latest' || url.pathname === '/api/native/sync-client/download')) {
        const { actor } = await authorizeAnalyticsReadWithActor(request, env, url);
        const manifest = await readManifest(env.AVATAR_FILES);
        if (!manifest) return json({ ok: false, error: 'No Avatar Sync build has been published yet.' }, 404);
        if (url.pathname === '/api/native/sync-client/latest') return json({ ok: true, release: manifest });
        const object = await readBuild(env.AVATAR_FILES, manifest.filename);
        if (!object) return json({ ok: false, error: 'The published build is missing from storage.' }, 404);
        console.log(`[sync-client-download] ${actor?.email || actor?.user_id || 'unknown'} took ${manifest.filename} (${manifest.version})`);
        return new Response(object.body, {
          status: 200,
          headers: {
            'content-type': 'application/zip',
            'content-length': String(object.size ?? manifest.sizeBytes ?? 0),
            'content-disposition': `attachment; filename="${manifest.filename}"`,
            'x-avatar-sha256': manifest.sha256,
            'x-avatar-version': manifest.version,
            'cache-control': 'private, no-store',
          },
        });
      }
      if (request.method === 'GET' && isAccountConfirmationPublicPath(url.pathname)) return json(queryAccountConfirmationPublic(url.pathname));
      if (url.pathname === '/api/public/order-link/catalogue' || url.pathname === '/api/public/order-link/place') {
        const placing = url.pathname.endsWith('/place');
        if (request.method !== (placing ? 'POST' : 'GET')) failure('Method not allowed', 405);
        const link = await openOrderLink(request.headers.get('x-avatar-order-link') || '', env.NATIVE_PREVIEW_SYNC_SECRET);
        if (!link.ok) return secure(json({ ok: false, expired: !!link.expired, error: link.error }, 401));
        let extra = {};
        if (placing) {
          try { extra = JSON.parse(await readBoundedRawBody(request, 64 * 1024, 'Order')); } catch (error) { if (error?.status) throw error; failure('The order could not be read', 400); }
        }
        const rawBody = JSON.stringify({ items: extra.items, note: extra.note, requestId: extra.requestId, firm: link.companyId, ledger: link.ledger });
        return secure(await forward(stubFor(env, safeSegment(link.companyId, 'company')), placing ? '/order-link/place' : '/order-link/catalogue', { method: 'POST', rawBody, env }));
      }
      const PHONE_PORTAL_PATHS = new Set([
        '/api/public/account-confirmation/phone/otp/request', '/api/public/account-confirmation/phone/otp/verify',
        '/api/public/account-confirmation/phone/requests', '/api/public/account-confirmation/phone/select',
      ]);
      if (PHONE_PORTAL_PATHS.has(url.pathname)) {
        if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const headers = { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET };
        const clientIp = request.headers.get('cf-connecting-ip'); if (clientIp) headers['x-avatar-client-ip'] = clientIp;
        const userAgent = request.headers.get('user-agent'); if (userAgent) headers['x-avatar-client-user-agent'] = userAgent.slice(0, 500);
        let rawBody;
        if (request.method === 'POST') {
          rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Phone portal request');
          headers['content-type'] = 'application/json';
        }
        const response = await identityStub(env).fetch(new Request(`https://avatar.internal${url.pathname}${url.search}`, { method: request.method, headers, body: rawBody }));
        return secure(new Response(response.body, { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
      }
      if ((url.pathname === '/api/auth/login' || url.pathname === '/api/auth/logout') && request.method === 'POST') {
        if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const headers = new Headers(request.headers);
        headers.delete('host');
        headers.set('x-avatar-edge-authorization', env.NATIVE_EDGE_SHARED_SECRET);
        const declared = Number(request.headers.get('content-length') || 0);
        if (Number.isFinite(declared) && declared > MAX_IDENTITY_BODY_BYTES) failure('Identity request is too large', 413);
        const rawBody = await request.text();
        if (new TextEncoder().encode(rawBody).byteLength > MAX_IDENTITY_BODY_BYTES) failure('Identity request is too large', 413);
        return secure(await identityStub(env).fetch(new Request(`https://avatar.internal${url.pathname}`, { method: 'POST', headers, body: rawBody })));
      }
      if (url.pathname === '/api/public/account-confirmation/invitation') {
        if (request.method !== 'GET') failure('Method not allowed', 405);
        const token = url.searchParams.get('token') || '';
        const companyId = token ? await resolvePublicId(env, { kind: 'acct-confirm-token', id: sha256Hex(token) }) : null;
        if (!companyId) return secure(json({ ok: false, error: 'This confirmation link is invalid.' }, 404));
        return secure(await forward(stubFor(env, companyId), `/compat/public-account-confirmation/invitation?token=${encodeURIComponent(token)}`, { env }));
      }
      if (url.pathname === '/api/public/account-confirmation/otp/request' && request.method === 'POST') {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'OTP request');
        const body = parseActionBody(rawBody);
        const token = String(body?.token || '');
        const companyId = token ? await resolvePublicId(env, { kind: 'acct-confirm-token', id: sha256Hex(token) }) : null;
        if (!companyId) return secure(json({ ok: false, error: 'This confirmation link is invalid.' }, 400));
        return secure(await forward(stubFor(env, companyId), '/compat/public-account-confirmation/otp-request', { method: 'POST', rawBody: JSON.stringify({ token }), env }));
      }
      if (url.pathname === '/api/public/account-confirmation/otp/verify' && request.method === 'POST') {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'OTP verify');
        const body = parseActionBody(rawBody);
        const token = String(body?.token || '');
        const companyId = token ? await resolvePublicId(env, { kind: 'acct-confirm-token', id: sha256Hex(token) }) : null;
        if (!companyId) return secure(json({ ok: false, error: 'This confirmation link is invalid.' }, 400));
        const headers = { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET, 'content-type': 'application/json' };
        const clientIp = request.headers.get('cf-connecting-ip'); if (clientIp) headers['x-avatar-client-ip'] = clientIp;
        const userAgent = request.headers.get('user-agent'); if (userAgent) headers['x-avatar-client-user-agent'] = userAgent.slice(0, 500);
        const internalUrl = new URL(`https://avatar.internal/compat/public-account-confirmation/otp-verify`);
        internalUrl.searchParams.set('companyId', companyId);
        const response = await stubFor(env, companyId).fetch(new Request(internalUrl, { method: 'POST', headers, body: JSON.stringify({ token, challengeId: body?.challengeId, code: body?.code }) }));
        return secure(new Response(response.body, { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
      }
      const PORTAL_SESSION_ROUTES = new Set(['/api/public/account-confirmation/statement', '/api/public/account-confirmation/terms', '/api/public/account-confirmation/confirm/full', '/api/public/account-confirmation/confirm/partial']);
      if (PORTAL_SESSION_ROUTES.has(url.pathname)) {
        const authHeader = request.headers.get('authorization') || '';
        const sessionToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
        const companyId = sessionToken ? await resolvePublicId(env, { kind: 'acct-confirm-session', id: sha256Hex(sessionToken) }) : null;
        if (!companyId) return secure(json({ ok: false, error: 'Your session has expired. Please verify your phone number again.' }, 401));
        const headers = { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET, 'x-avatar-portal-session': sessionToken };
        const compatPath = url.pathname === '/api/public/account-confirmation/statement' ? 'statement'
          : url.pathname === '/api/public/account-confirmation/terms' ? 'terms'
          : url.pathname === '/api/public/account-confirmation/confirm/full' ? 'confirm-full' : 'confirm-partial';
        let body;
        if (request.method === 'POST') {
          const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Account confirmation submit');
          body = parseActionBody(rawBody);
          headers['content-type'] = 'application/json';
          const clientIp = request.headers.get('cf-connecting-ip'); if (clientIp) headers['x-avatar-client-ip'] = clientIp;
          const userAgent = request.headers.get('user-agent'); if (userAgent) headers['x-avatar-client-user-agent'] = userAgent.slice(0, 500);
        }
        const response = await stubFor(env, companyId).fetch(new Request(`https://avatar.internal/compat/public-account-confirmation/${compatPath}?companyId=${encodeURIComponent(companyId)}`, { method: request.method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
        return secure(new Response(response.body, { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
      }
      const publicDisputeAttachmentUploadMatch = url.pathname.match(/^\/api\/public\/account-confirmation\/disputes\/(\d+)\/attachments$/);
      if (request.method === 'POST' && publicDisputeAttachmentUploadMatch) {
        const authHeader = request.headers.get('authorization') || '';
        const sessionToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
        const companyId = sessionToken ? await resolvePublicId(env, { kind: 'acct-confirm-session', id: sha256Hex(sessionToken) }) : null;
        if (!companyId) return secure(json({ ok: false, error: 'Your session has expired. Please verify your phone number again.' }, 401));
        const contentType = request.headers.get('content-type') || '';
        if (!contentType.startsWith('multipart/form-data')) return secure(json({ ok: false, error: 'Expected multipart/form-data.' }, 400));
        const declared = Number(request.headers.get('content-length') || 0);
        const MAX_PUBLIC_DISPUTE_ATTACHMENT_BYTES = 20 * 1024 * 1024;
        if (Number.isFinite(declared) && declared > MAX_PUBLIC_DISPUTE_ATTACHMENT_BYTES + 8 * 1024) return secure(json({ ok: false, error: 'File is larger than the 20MB limit.' }, 413));
        const formData = await request.formData();
        const file = formData.get('file');
        if (!(file instanceof File) || file.size === 0) return secure(json({ ok: false, error: 'A file (JPEG/PNG/WebP/HEIC/PDF, max 20MB) is required.' }, 400));
        const disputeItemId = formData.get('disputeItemId');
        const bytes = new Uint8Array(await file.arrayBuffer());
        const { localId: publicDisputeLocalId } = await decodeShardBareId(env, publicDisputeAttachmentUploadMatch[1]);
        const internalUrl = new URL('https://avatar.internal/compat/public-account-confirmation/dispute-attachment');
        internalUrl.searchParams.set('companyId', companyId);
        internalUrl.searchParams.set('disputeId', publicDisputeLocalId);
        internalUrl.searchParams.set('filename', file.name || 'attachment');
        if (disputeItemId) internalUrl.searchParams.set('disputeItemId', String(disputeItemId));
        const response = await stubFor(env, companyId).fetch(new Request(internalUrl, { method: 'POST', headers: { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET, 'x-avatar-portal-session': sessionToken, 'content-type': file.type || 'application/octet-stream' }, body: bytes }));
        return secure(new Response(response.body, { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
      }
      const publicAttachmentDownloadMatch = url.pathname.match(/^\/api\/public\/account-confirmation\/attachments\/(\d+)$/);
      if (request.method === 'GET' && publicAttachmentDownloadMatch) {
        const authHeader = request.headers.get('authorization') || '';
        const sessionToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
        const { companyId, localId: attachmentLocalId } = await decodeShardBareId(env, publicAttachmentDownloadMatch[1]);
        if (!companyId) return secure(json({ error: 'Attachment not found.' }, 404));
        const internalUrl = new URL('https://avatar.internal/compat/public-account-confirmation/dispute-attachment');
        internalUrl.searchParams.set('id', attachmentLocalId);
        const response = await stubFor(env, companyId).fetch(new Request(internalUrl, { method: 'GET', headers: { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET, 'x-avatar-portal-session': sessionToken } }));
        if (!response.ok) return secure(new Response(await response.text(), { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
        return secure(new Response(response.body, { status: 200, headers: { 'content-type': response.headers.get('content-type') || 'application/octet-stream', 'content-disposition': response.headers.get('content-disposition') || 'attachment' } }));
      }
      if (request.method === 'GET' && (url.pathname === '/api/ai-command-centre/questions' || url.pathname === '/api/ai-command-centre/guided-queries')) {
        await identityAuthorizeCombined(env, request, { requireCapability: 'useAiCommandCentre' });
        return secure(json(url.pathname === '/api/ai-command-centre/questions' ? { questions: SUPPORTED_QUESTIONS } : { queries: GUIDED_QUERIES }));
      }
      if (request.method === 'GET' && url.pathname === '/api/ai-command-centre/status') {
        const statusFirm = url.searchParams.get('firm') || '';
        await identityAuthorizeCombined(env, request, { requireCapability: 'useAiCommandCentre' });
        if (!statusFirm || statusFirm === '__combined__') {
          return secure(json({
            available: false, localModel: null, transport: 'companion',
            reason: 'Pick one company in the top bar. Ask AI answers one company at a time.',
          }));
        }
        try {
          const deviceId = await resolveTargetDevice(env, safeSegment(statusFirm, 'firm'));
          return secure(json({ available: !!deviceId, localModel: null, transport: 'companion', deviceId: deviceId || null }));
        } catch (error) {
          return secure(json({
            available: false, localModel: null, transport: 'companion',
            reason: String(error?.message || 'No companion PC is connected for this company.'),
          }));
        }
      }
      if (request.method === 'GET' && isFormulaExportTemplateReportPath(url.pathname)) {
        await identityAuthorizeCombined(env, request, { requireCapability: ['applyBulkOverride', 'manageCreditControl'] });
        const field = url.pathname.match(/^\/api\/retailers\/formula-export\/([^/]+)\/template$/)[1];
        const wb = await buildTemplateWorkbook({ field });
        const buffer = await wb.xlsx.writeBuffer();
        return secure(new Response(buffer, { status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${field}-import-template.xlsx"` } }));
      }
      if (request.method === 'POST' && url.pathname === '/api/account-confirmation/public-url/test') {
        await identityAuthorizeCombined(env, request, { requireCapability: 'manageAccountConfirmation' });
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Public URL test');
        const body = parseActionBody(rawBody);
        return secure(json(await testPublicAppUrlReachability(body?.url)));
      }
      if (request.method === 'POST' && url.pathname === '/api/setup/public-url-check') {
        await identityAuthorizeCombined(env, request, { requireCapability: 'manageUsers' });
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Setup public URL check');
        const body = parseActionBody(rawBody);
        return secure(json(await checkSetupPublicUrl(body?.url)));
      }
      if (request.method === 'GET' && isCreditControlReadPath(url.pathname)) {
        const queryFirm = url.searchParams.get('firm');
        const companyId = queryFirm === '__combined__' ? queryFirm : safeSegment(queryFirm, 'firm');
        if (!constantTimeEqual(queryFirm, companyId)) failure('Company scope mismatch', 403);
        const { user: actor } = await authorizeCompanyMember(request, env, url, { mutate: isCreditControlProcessingPath(url.pathname) });
        if (companyId === '__combined__') {
          const fanned = await fanOutCombined(env, request, async (perCompanyId) => {
            const perCompanyUrl = new URL(url); perCompanyUrl.searchParams.set('firm', perCompanyId);
            const response = await forward(stubFor(env, perCompanyId), `${perCompanyUrl.pathname}${perCompanyUrl.search}`, { env, actor });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(String(payload?.error || `${url.pathname} failed for ${perCompanyId}`));
            return payload;
          });
          const okResults = fanned.settled.filter((entry) => entry.ok).map((entry) => entry.result);
          if (!okResults.length) failure(fanned.settled[0]?.error || 'Combined view has no data yet', 502);
          const merged = mergeCombinedDashboardResults(okResults);
          if (merged?.cards && 'promiseFulfillmentPct' in merged.cards) {
            const decided = (merged.cards.fulfilledPromises || 0) + (merged.cards.brokenPromises || 0);
            merged.cards.promiseFulfillmentPct = decided ? Math.round((merged.cards.fulfilledPromises / decided) * 100) : null;
          }
          return secure(json(merged));
        }
        return secure(await forward(stubFor(env, companyId), `${url.pathname}${url.search}`, { env, actor }));
      }
      if (request.method === 'GET' && url.pathname === '/api/dashboard') {
        const companyId = await authorizeAnalyticsRead(request, env, url);
        dashboardOptions(url.searchParams);
        if (companyId === '__combined__') {
          const fanned = await fanOutCombined(env, request, async (perCompanyId) => {
            const perCompanyUrl = new URL(url); perCompanyUrl.searchParams.set('firm', perCompanyId);
            const response = await forward(stubFor(env, perCompanyId), `/analytics/dashboard?${perCompanyUrl.searchParams.toString()}`, { env });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(String(payload?.error || `/api/dashboard failed for ${perCompanyId}`));
            return payload;
          });
          const okResults = fanned.settled.filter((entry) => entry.ok).map((entry) => entry.result);
          if (!okResults.length) failure(fanned.settled[0]?.error || 'Combined view has no data yet', 502);
          return secure(json(mergeCombinedDashboardResults(okResults)));
        }
        return secure(await forward(stubFor(env, companyId), `/analytics/dashboard?${url.searchParams.toString()}`, { env }));
      }
      if (request.method === 'GET' && url.pathname === '/api/report') {
        const { companyId, actor } = await authorizeReadWithActor(request, env, url);
        reportOptions(url.searchParams);
        if (companyId === '__combined__') {
          const fanned = await fanOutCombined(env, request, async (perCompanyId) => {
            const perCompanyUrl = new URL(url); perCompanyUrl.searchParams.set('firm', perCompanyId);
            const response = await forward(stubFor(env, perCompanyId), `/analytics/report?${perCompanyUrl.searchParams.toString()}`, { env, actor });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(String(payload?.error || `/api/report failed for ${perCompanyId}`));
            return payload;
          });
          const okResults = fanned.settled.filter((entry) => entry.ok).map((entry) => entry.result);
          if (!okResults.length) failure(fanned.settled[0]?.error || 'Combined view has no data yet', 502);
          const merged = mergeCombinedDashboardResults(okResults);
          if (Array.isArray(merged?.rows)) {
            const groupBy = url.searchParams.get('groupBy') || 'ledger';
            const byQty = url.searchParams.get('valueMode') === 'quantity';
            if (groupBy === 'month' || groupBy === 'date') merged.rows.sort((a, b) => String(a.sortKey ?? a.name).localeCompare(String(b.sortKey ?? b.name)));
            else merged.rows.sort((a, b) => (byQty ? (Number(b.qty) || 0) - (Number(a.qty) || 0) : (Number(b.amount) || 0) - (Number(a.amount) || 0)));
            if (Array.isArray(merged.chart) && merged.chart.every((point) => point && 'name' in point)) {
              const position = new Map(merged.rows.map((row, index) => [row.name, index]));
              merged.chart.sort((a, b) => (position.get(a.name) ?? 1e9) - (position.get(b.name) ?? 1e9));
            }
            const totalAmount = merged.rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
            for (const row of merged.rows) {
              row.contribution = totalAmount ? Math.round((Number(row.amount) / totalAmount) * 10000) / 100 : null;
              row.growth = row.prev ? Math.round(((Number(row.amount) - Number(row.prev)) / Number(row.prev)) * 10000) / 100 : null;
            }
          }
          return secure(json(merged));
        }
        return secure(await forward(stubFor(env, companyId), `/analytics/report?${url.searchParams.toString()}`, { env, actor }));
      }
      if (request.method === 'GET' && url.pathname === '/api/vouchers') {
        const { companyId, actor } = await authorizeReadWithActor(request, env, url);
        if (companyId === '__combined__') {
          const fanned = await fanOutCombined(env, request, async (perCompanyId) => {
            const perCompanyUrl = new URL(url); perCompanyUrl.searchParams.set('firm', perCompanyId);
            const response = await forward(stubFor(env, perCompanyId), `/analytics/vouchers?${perCompanyUrl.searchParams.toString()}`, { env, actor });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(String(payload?.error || `/api/vouchers failed for ${perCompanyId}`));
            return payload;
          });
          const okResults = fanned.settled.filter((entry) => entry.ok).map((entry) => entry.result);
          if (!okResults.length) failure(fanned.settled[0]?.error || 'Combined view has no data yet', 502);
          return secure(json(mergeCombinedDashboardResults(okResults)));
        }
        return secure(await forward(stubFor(env, companyId), `/analytics/vouchers?${url.searchParams.toString()}`, { env, actor }));
      }
      const campaignDetailMatch = url.pathname.match(/^\/api\/account-confirmation\/campaigns\/(\d+)$/);
      if (request.method === 'GET' && campaignDetailMatch) {
        const { companyId, localId: campaignLocalId } = await decodeShardBareId(env, campaignDetailMatch[1]);
        if (!companyId) failure('Not found', 404);
        const { actor } = await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        const resolvedPathname = url.pathname.replace(campaignDetailMatch[1], String(campaignLocalId));
        const resolvedUrl = new URL(url); resolvedUrl.pathname = resolvedPathname; resolvedUrl.searchParams.set('companyId', companyId);
        return secure(await forward(stubFor(env, companyId), `${resolvedUrl.pathname}${resolvedUrl.search}`, { env, actor }));
      }
      const relayCodeMatch = url.pathname.match(/^\/api\/account-confirmation\/requests\/(\d+)\/relay-code$/);
      if (request.method === 'GET' && relayCodeMatch) {
        const { companyId, localId: relayCodeLocalId } = await decodeShardBareId(env, relayCodeMatch[1]);
        if (!companyId) failure('Not found', 404);
        const { actor } = await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        const resolvedPathname = url.pathname.replace(relayCodeMatch[1], String(relayCodeLocalId));
        return secure(await forward(stubFor(env, companyId), `${resolvedPathname}${url.search}`, { env, actor }));
      }
      const requestDetailMatch = url.pathname.match(/^\/api\/account-confirmation\/requests\/(\d+)$/);
      if (request.method === 'GET' && requestDetailMatch) {
        const { companyId, localId: requestDetailLocalId } = await decodeShardBareId(env, requestDetailMatch[1]);
        if (!companyId) failure('Not found', 404);
        const { actor } = await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        const resolvedUrl = new URL(url); resolvedUrl.pathname = url.pathname.replace(requestDetailMatch[1], String(requestDetailLocalId)); resolvedUrl.searchParams.set('companyId', companyId);
        return secure(await forward(stubFor(env, companyId), `${resolvedUrl.pathname}${resolvedUrl.search}`, { env, actor }));
      }
      if (request.method === 'GET' && url.pathname === '/api/account-confirmation/evidence/chain') {
        const requestId = url.searchParams.get('requestId');
        if (!requestId) return secure(json({ ok: false, error: 'requestId is required (verifying the chain across every company at once is not supported in the cloud edition).' }, 400));
        const { companyId, localId: evidenceChainLocalId } = await decodeShardBareId(env, requestId);
        if (!companyId) failure('Not found', 404);
        const { actor } = await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        const resolvedSearch = new URL(url); resolvedSearch.searchParams.set('requestId', String(evidenceChainLocalId));
        return secure(await forward(stubFor(env, companyId), `${url.pathname}${resolvedSearch.search}`, { env, actor }));
      }
      const evidenceSnapshotMatch = url.pathname.match(/^\/api\/account-confirmation\/evidence\/snapshot\/(\d+)$/);
      if (request.method === 'GET' && evidenceSnapshotMatch) {
        const { companyId, localId: evidenceSnapshotLocalId } = await decodeShardBareId(env, evidenceSnapshotMatch[1]);
        if (!companyId) return secure(json({ ok: false, error: 'Snapshot not found.' }, 404));
        const { actor } = await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        return secure(await forward(stubFor(env, companyId), `/compat/account-confirmation/evidence-snapshot?id=${encodeURIComponent(evidenceSnapshotLocalId)}&companyId=${encodeURIComponent(companyId)}`, { env, actor }));
      }
      const evidenceBundleMatch = url.pathname.match(/^\/api\/account-confirmation\/evidence\/bundle\/(\d+)$/);
      if (request.method === 'GET' && evidenceBundleMatch) {
        const { companyId, localId: evidenceBundleLocalId } = await decodeShardBareId(env, evidenceBundleMatch[1]);
        if (!companyId) return secure(json({ ok: false, error: 'Request not found.' }, 404));
        const { actor } = await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        return secure(await forward(stubFor(env, companyId), `/compat/account-confirmation/evidence-bundle?requestId=${encodeURIComponent(evidenceBundleLocalId)}&companyId=${encodeURIComponent(companyId)}`, { env, actor }));
      }
      const requestReissueMatch = url.pathname.match(/^\/api\/account-confirmation\/requests\/(\d+)\/reissue$/);
      const requestExpireMatch = url.pathname.match(/^\/api\/account-confirmation\/requests\/(\d+)\/expire$/);
      if (request.method === 'POST' && (requestReissueMatch || requestExpireMatch)) {
        const idMatch = requestReissueMatch || requestExpireMatch;
        const { companyId, localId: reissueLocalId } = await decodeShardBareId(env, idMatch[1]);
        if (!companyId) return secure(json({ ok: false, error: 'Request not found' }, 404));
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMemberForCompany(request, env, scopedUrl, companyId, { mutate: true });
        const resolvedPathname = url.pathname.replace(idMatch[1], String(reissueLocalId));
        return secure(await forward(stubFor(env, companyId), '/compat/account-confirmation/write', { method: 'POST', rawBody: JSON.stringify({ pathname: resolvedPathname, body: {}, actor: authorization.user, companyId }), env }));
      }
      const disputeResolveMatch = url.pathname.match(/^\/api\/account-confirmation\/disputes\/(\d+)\/resolve$/);
      if (request.method === 'POST' && disputeResolveMatch) {
        const { companyId, localId: disputeResolveLocalId } = await decodeShardBareId(env, disputeResolveMatch[1]);
        if (!companyId) failure('Not found', 404);
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Dispute resolve');
        const body = parseActionBody(rawBody);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMemberForCompany(request, env, scopedUrl, companyId, { mutate: true });
        const resolvedPathname = url.pathname.replace(disputeResolveMatch[1], String(disputeResolveLocalId));
        return secure(await forward(stubFor(env, companyId), '/compat/account-confirmation/write', { method: 'POST', rawBody: JSON.stringify({ pathname: resolvedPathname, body, actor: authorization.user }), env }));
      }
      const disputeDetailMatch = url.pathname.match(/^\/api\/account-confirmation\/disputes\/(\d+)$/);
      if (request.method === 'GET' && disputeDetailMatch) {
        const { companyId, localId: disputeDetailLocalId } = await decodeShardBareId(env, disputeDetailMatch[1]);
        if (!companyId) failure('Not found', 404);
        const { actor } = await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        const resolvedUrl = new URL(url); resolvedUrl.pathname = url.pathname.replace(disputeDetailMatch[1], String(disputeDetailLocalId)); resolvedUrl.searchParams.set('companyId', companyId);
        return secure(await forward(stubFor(env, companyId), `${resolvedUrl.pathname}${resolvedUrl.search}`, { env, actor }));
      }
      const disputeAttachmentUploadMatch = url.pathname.match(/^\/api\/account-confirmation\/disputes\/(\d+)\/attachments$/);
      if (request.method === 'POST' && disputeAttachmentUploadMatch) {
        const { companyId, localId: disputeUploadLocalId } = await decodeShardBareId(env, disputeAttachmentUploadMatch[1]);
        if (!companyId) failure('Not found', 404);
        const contentType = request.headers.get('content-type') || '';
        if (!contentType.startsWith('multipart/form-data')) return secure(json({ ok: false, error: 'Expected multipart/form-data.' }, 400));
        const MAX_DISPUTE_ATTACHMENT_BODY_BYTES = 21 * 1024 * 1024;
        const declared = Number(request.headers.get('content-length') || 0);
        if (Number.isFinite(declared) && declared > MAX_DISPUTE_ATTACHMENT_BODY_BYTES) return secure(json({ ok: false, error: 'File is larger than the 20MB limit.' }, 413));
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMemberForCompany(request, env, scopedUrl, companyId, { mutate: true });
        const formData = await request.formData();
        const file = formData.get('file');
        const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
        if (bytes.length > MAX_DISPUTE_ATTACHMENT_BODY_BYTES) return secure(json({ ok: false, error: 'File is larger than the 20MB limit.' }, 413));
        const internalUrl = new URL('https://avatar.internal/compat/account-confirmation/dispute-attachment');
        internalUrl.searchParams.set('companyId', companyId);
        internalUrl.searchParams.set('disputeId', disputeUploadLocalId);
        internalUrl.searchParams.set('disputeItemId', String(formData.get('disputeItemId') || ''));
        internalUrl.searchParams.set('filename', file instanceof File ? (file.name || 'attachment') : '');
        const headers = new Headers({ 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET, 'content-type': file instanceof File ? (file.type || 'application/octet-stream') : 'application/octet-stream' });
        if (authorization.user) { headers.set('x-avatar-user-id', authorization.user.id); headers.set('x-avatar-user-name', authorization.user.name || ''); headers.set('x-avatar-user-role', authorization.user.role || ''); if (authorization.user.email) headers.set('x-avatar-user-email', authorization.user.email); }
        const response = await stubFor(env, companyId).fetch(new Request(internalUrl, { method: 'POST', headers, body: bytes }));
        const payload = await response.text();
        return secure(new Response(payload, { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } }));
      }
      const disputeAttachmentDownloadMatch = url.pathname.match(/^\/api\/account-confirmation\/attachments\/(\d+)\/download$/);
      if (request.method === 'GET' && disputeAttachmentDownloadMatch) {
        const { companyId, localId: disputeAttachmentLocalId } = await decodeShardBareId(env, disputeAttachmentDownloadMatch[1]);
        if (!companyId) return secure(json({ error: 'Attachment not found.' }, 404));
        await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        const internalUrl = new URL('https://avatar.internal/compat/account-confirmation/dispute-attachment');
        internalUrl.searchParams.set('id', disputeAttachmentLocalId);
        const response = await stubFor(env, companyId).fetch(new Request(internalUrl, { method: 'GET', headers: { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET } }));
        if (!response.ok) return secure(new Response(await response.text(), { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
        return secure(new Response(response.body, { status: 200, headers: { 'content-type': response.headers.get('content-type') || 'application/octet-stream', 'content-disposition': response.headers.get('content-disposition') || 'attachment' } }));
      }
      if (request.method === 'POST' && url.pathname === '/api/account-confirmation/snapshots/generate') {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Account Confirmation snapshot generate');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true });
        const genRes = await forward(stubFor(env, companyId), '/compat/account-confirmation/snapshot-generate-direct', {
          method: 'POST', env, actor: authorization.user,
          rawBody: JSON.stringify({
            firm: companyId, retailerLedgerName: body.retailerLedgerName, cutoffDate: body.cutoffDate, periodStart: body.periodStart,
            forceStale: body.forceStale, staleOverrideReason: body.staleOverrideReason, supersedesId: body.supersedesId,
            actor: authorization.user,
          }),
        });
        const result = await genRes.json().catch(() => null);
        if (!genRes.ok || !result?.ok) return secure(json(result || { ok: false, error: 'Could not generate the statement' }, genRes.status || 502));
        return secure(json({ ok: true, snapshotId: result.snapshotId, statementNumber: result.statementNumber, contentHash: result.contentHash, staleSyncHours: result.staleSyncHours }));
      }
      const snapshotPdfMatch = url.pathname.match(/^\/api\/account-confirmation\/snapshots\/(\d+)\/pdf$/);
      if (request.method === 'GET' && snapshotPdfMatch) {
        const { companyId, localId: snapshotPdfLocalId } = await decodeShardBareId(env, snapshotPdfMatch[1]);
        if (!companyId) return secure(json({ error: 'Statement PDF not found' }, 404));
        await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        const internalUrl = new URL('https://avatar.internal/compat/account-confirmation/snapshot-pdf');
        internalUrl.searchParams.set('id', snapshotPdfLocalId);
        const response = await stubFor(env, companyId).fetch(new Request(internalUrl, { method: 'GET', headers: { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET } }));
        if (!response.ok) return secure(new Response(await response.text(), { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
        return secure(new Response(response.body, { status: 200, headers: { 'content-type': response.headers.get('content-type') || 'application/pdf', 'content-disposition': response.headers.get('content-disposition') || 'attachment' } }));
      }
      const campaignLaunchMatch = url.pathname.match(/^\/api\/account-confirmation\/campaigns\/(\d+)\/launch$/);
      if (request.method === 'POST' && campaignLaunchMatch) {
        const { companyId, localId: campaignLaunchLocalId } = await decodeShardBareId(env, campaignLaunchMatch[1]);
        if (!companyId) return secure(json({ ok: false, error: 'Campaign not found' }, 404));
        const campaignId = Number(campaignLaunchLocalId);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true });
        const result = await processCampaignLaunchBatch(env, { companyId, actor: authorization.user, campaignId });
        return secure(json(result, result.ok === false ? (result.status || 400) : 200));
      }
      const campaignRemindersRunMatch = url.pathname.match(/^\/api\/account-confirmation\/campaigns\/(\d+)\/reminders\/run$/);
      if (request.method === 'POST' && campaignRemindersRunMatch) {
        const { companyId, localId: campaignRemindersLocalId } = await decodeShardBareId(env, campaignRemindersRunMatch[1]);
        if (!companyId) return secure(json({ ok: false, error: 'Campaign not found' }, 404));
        const campaignId = Number(campaignRemindersLocalId);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true });
        const result = await processDueRemindersBatch(env, { companyId, actor: authorization.user, campaignId });
        return secure(json(result, result.ok === false ? (result.status || 400) : 200));
      }
      if (request.method === 'POST' && url.pathname === '/api/account-confirmation/reminders/run') {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Account Confirmation reminders run');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true });
        const result = await processDueRemindersBatch(env, { companyId, actor: authorization.user, campaignId: undefined, firm: companyId });
        return secure(json(result, result.ok === false ? (result.status || 400) : 200));
      }
      const snapshotInviteMatch = url.pathname.match(/^\/api\/account-confirmation\/snapshots\/(\d+)\/invite$/);
      if (request.method === 'POST' && snapshotInviteMatch) {
        const { companyId, localId: snapshotInviteLocalId } = await decodeShardBareId(env, snapshotInviteMatch[1]);
        if (!companyId) return secure(json({ ok: false, error: 'Snapshot not found' }, 404));
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Snapshot invite');
        const body = parseActionBody(rawBody);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMemberForCompany(request, env, scopedUrl, companyId, { mutate: true });
        const resolvedPathname = url.pathname.replace(snapshotInviteMatch[1], String(snapshotInviteLocalId));
        return secure(await forward(stubFor(env, companyId), '/compat/account-confirmation/write', { method: 'POST', rawBody: JSON.stringify({ pathname: resolvedPathname, body, actor: authorization.user, companyId }), env }));
      }
      const snapshotDetailReadMatch = url.pathname.match(/^\/api\/account-confirmation\/snapshots\/(\d+)$/);
      if (request.method === 'GET' && snapshotDetailReadMatch) {
        const { companyId, localId: snapshotDetailLocalId } = await decodeShardBareId(env, snapshotDetailReadMatch[1]);
        if (!companyId) failure('Not found', 404);
        const { actor } = await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        const resolvedUrl = new URL(url); resolvedUrl.pathname = url.pathname.replace(snapshotDetailReadMatch[1], String(snapshotDetailLocalId)); resolvedUrl.searchParams.set('companyId', companyId);
        return secure(await forward(stubFor(env, companyId), `${resolvedUrl.pathname}${resolvedUrl.search}`, { env, actor }));
      }
      if (request.method === 'GET') {
        const retailerDetailId = matchRetailerDetailId(url.pathname);
        const firmLedgerParams = retailerDetailId ? null : matchRetailerFirmLedgerParams(url.pathname, url.searchParams);
        if (retailerDetailId || firmLedgerParams) {
          const decoded = retailerDetailId ? decodeRetailerId(retailerDetailId) : firmLedgerParams;
          if (!decoded) failure('Invalid retailer id', 400);
          const probeId = retailerDetailId || encodeRetailerId(decoded.firm, decoded.ledgerName);
          const explicitCompanyId = url.searchParams.get('companyId');
          const requestedFirm = url.searchParams.get('firm');
          const requestedCompanyId = explicitCompanyId || requestedFirm;
          let scopedAuthorization;
          if (requestedCompanyId && requestedCompanyId !== '__combined__' && slugShaped(requestedCompanyId)) {
            try {
              scopedAuthorization = await authorizeAnalyticsReadWithActorForCompany(request, env, safeSegment(requestedCompanyId, 'firm'));
            } catch (error) {
              if (explicitCompanyId || requestedFirm !== decoded.firm || Number(error?.status) !== 403) throw error;
              scopedAuthorization = await resolveRetailerDetailCompany(env, request, probeId, decoded.firm);
            }
          } else {
            scopedAuthorization = await resolveRetailerDetailCompany(env, request, probeId, decoded.firm);
          }
          const { companyId: retailerCompanyId, actor: retailerActor } = scopedAuthorization;
          const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', decoded.firm);
          scopedUrl.searchParams.delete('companyId');
          return secure(await forward(stubFor(env, retailerCompanyId), `${scopedUrl.pathname}${scopedUrl.search}`, { env, actor: retailerActor }));
        }
      }
      const actorAwareRead = url.pathname === '/api/field-force/attendance/today' || url.pathname === '/api/product-tasks/assignees' || url.pathname === '/api/tasks/assignees' || isAuditReadPath(url.pathname) || isPointsReadPath(url.pathname) || isGiftReadPath(url.pathname) || isProductStrategyReadPath(url.pathname) || isSelfServiceReadPath(url.pathname) || isOrderReadPath(url.pathname) || isSchemeReadPath(url.pathname) || isRetailersReadPath(url.pathname) || isFormulaExportReportPath(url.pathname) || isFormulaHistoryExportReportPath(url.pathname) || isRetailerAssignmentReadPath(url.pathname) || isSalesmanMobileReadPath(url.pathname) || IDENTITY_OWNED_RETAILERS_READ_PATHS.has(url.pathname) || isAccountConfirmationReadPath(url.pathname) || isAiQueryPlanReadPath(url.pathname) || isAiCommandCentreReadPath(url.pathname) || isAiOrderWriterReadPath(url.pathname) || isWhatsAppReadPath(url.pathname) || isOrderDraftReadPath(url.pathname) || isDataQualityReadPath(url.pathname) || isSyncQueueReadPath(url.pathname) || url.pathname === '/api/price-levels';
      if (request.method === 'GET' && actorAwareRead) {
        if (url.pathname === '/api/field-force/attendance/today') url.searchParams.set('firm', await homeCompanyOf(request, env));
        let rawFirm = url.searchParams.get('firm');
        const draftIdOnlyMatch = !rawFirm && url.pathname.match(/^\/api\/order-drafts\/(\d+)(?:\/audit)?$/);
        if (draftIdOnlyMatch) {
          const { companyId: draftCompanyId } = await decodeShardBareId(env, draftIdOnlyMatch[1]);
          if (!draftCompanyId) failure('Not found', 404);
          url.searchParams.set('firm', draftCompanyId);
          rawFirm = draftCompanyId;
        }
        if (rawFirm === '__combined__' && requiresSingleCompanyRead(url.pathname)) {
          failure('Choose a single firm for this view', 400);
        }
        if (rawFirm && rawFirm !== '__combined__' && !slugShaped(rawFirm)) {
          const resolved = await companyIdForDisplayName(env, request, rawFirm.trim());
          url.searchParams.set('firm', resolved);
          rawFirm = resolved;
        }
        if (rawFirm !== '__combined__') safeSegment(rawFirm, 'firm');
        const { companyId, actor } = await authorizeAnalyticsReadWithActor(request, env, url);
        if (companyId === '__combined__') {
          const fanned = await fanOutCombined(env, request, async (perCompanyId) => {
            const perCompanyUrl = new URL(url); perCompanyUrl.searchParams.set('firm', perCompanyId);
            const response = await forward(stubFor(env, perCompanyId), `${perCompanyUrl.pathname}${perCompanyUrl.search}`, { env, actor });
            const payload = await response.json().catch(() => null);
            if (!response.ok) throw new Error(String(payload?.error || `${url.pathname} failed for ${perCompanyId}`));
            return payload;
          });
          const okResults = fanned.settled.filter((entry) => entry.ok).map((entry) => entry.result);
          if (!okResults.length) failure(fanned.settled[0]?.error || 'Combined view has no data yet', 502);
          return secure(json(mergeCombinedDashboardResults(okResults)));
        }
        return secure(await forward(stubFor(env, companyId), `${url.pathname}${url.search}`, { env, actor }));
      }
      if (request.method === 'GET') {
        const readUrl = await resolveCanonicalReadDisplayName(env, request, url);
        const companyId = canonicalReadCompany(readUrl);
        if (companyId) {
          if (companyId === '__combined__' && requiresSingleCompanyRead(readUrl.pathname)) {
            failure('Choose a single firm for this view', 400);
          }
          const queryFirm = readUrl.searchParams.get('firm');
          if (queryFirm && !constantTimeEqual(queryFirm, companyId)) failure('Company scope mismatch', 403);
          const authorizeUrl = new URL(`${readUrl.origin}${readUrl.pathname}?firm=${encodeURIComponent(companyId)}`);
          const { companyId: authorizedCompanyId, actor } = isSalesmanScopedRead(readUrl.pathname) && identityPreviewEnabled(env)
            ? await authorizeAnalyticsReadWithActor(request, env, authorizeUrl)
            : { companyId: await authorizeAnalyticsRead(request, env, authorizeUrl), actor: undefined };
          if (authorizedCompanyId === '__combined__') {
            const fanned = await fanOutCombined(env, request, async (perCompanyId) => {
              const perCompanyUrl = new URL(readUrl); perCompanyUrl.searchParams.set('firm', perCompanyId);
              const response = await forward(stubFor(env, perCompanyId), `${perCompanyUrl.pathname}${perCompanyUrl.search}`, { env, actor });
              const payload = await response.json().catch(() => null);
              if (!response.ok) throw new Error(String(payload?.error || `${readUrl.pathname} failed for ${perCompanyId}`));
              return payload;
            });
            const okResults = fanned.settled.filter((entry) => entry.ok).map((entry) => entry.result);
            if (!okResults.length) failure(fanned.settled[0]?.error || 'Combined view has no data yet', 502);
            if (readUrl.pathname === '/api/orders/stock-items') return secure(json(mergeStockSearchResults(okResults, readUrl.searchParams.get('search') || '')));
            return secure(json(mergeCombinedDashboardResults(okResults)));
          }
          return secure(await forward(stubFor(env, authorizedCompanyId), `${readUrl.pathname}${readUrl.search}`, { env, actor }));
        }
      }
      if (request.method === 'POST' && isSyncQueueWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Sync queue batch');
        const body = parseActionBody(rawBody);
        const personOnly = Array.isArray(body.items) && body.items.length > 0 && body.items.every((item) => /^attendance_check_(in|out)$/.test(String(item?.entityType || '')));
        const companyId = personOnly ? await homeCompanyOf(request, env) : safeSegment(body.firm || pageFirm(request), 'firm');
        if (personOnly) {
          body.firm = companyId;
          body.items = body.items.map((item) => ({ ...item, payload: { ...(item.payload || {}), firm: companyId } }));
        }
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/sync-queue/write', { method: 'POST', rawBody: JSON.stringify({ body, actor: authorization.user }), env }));
      }
      if (request.method === 'POST' && isProductTaskWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Product Task write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/product-tasks/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isFormulaWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Formula write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/formulas/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user, method: 'POST' }), env }));
      }
      if (request.method === 'DELETE' && isFormulaWritePath(url.pathname)) {
        const body = { firm: url.searchParams.get('scope') };
        const companyId = safeSegment(body.firm, 'scope');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/formulas/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user, method: 'DELETE' }), env }));
      }
      const prestigeRetailerWrite = request.method === 'POST'
        ? url.pathname.match(/^\/api\/retailer-prestige\/retailers\/([^/]+)\/(recalculate|override)$/)
        : null;
      if (prestigeRetailerWrite) {
        const retailerId = decodeURIComponent(prestigeRetailerWrite[1]);
        const decoded = decodeRetailerId(retailerId);
        if (!decoded) failure('Invalid retailer id', 400);
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Retailer Prestige write');
        const body = parseActionBody(rawBody);
        const { companyId } = await resolveRetailerDetailCompany(env, request, retailerId, decoded.firm);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/retailer-prestige/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body: { ...body, firm: decoded.firm }, actor: authorization.user }), env }));
      }
      if (request.method === 'POST' && isPrestigeWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Retailer Prestige write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/retailer-prestige/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && (isCreditControlWritePath(url.pathname) || isCollectionsWritePath(url.pathname))) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Financial operations write');
        const body = parseActionBody(rawBody); const companyId = await writeCompanyId(env, request, body);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const target = isCreditControlWritePath(url.pathname) ? '/compat/credit-control/write' : '/compat/collections/write';
        return secure(await forward(stubFor(env, companyId), target, { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }
      const visitEndMatch = url.pathname.match(/^\/api\/field-force\/visits\/(\d+)\/end$/);
      if (request.method === 'POST' && visitEndMatch) {
        const MAX_VISIT_PHOTO_BODY_BYTES = 3 * 1024 * 1024;
        const rawBody = await readBoundedRawBody(request, MAX_VISIT_PHOTO_BODY_BYTES, 'Visit end');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const { localId: visitEndLocalId } = await decodeShardBareId(env, visitEndMatch[1]);
        const resolvedPathname = url.pathname.replace(visitEndMatch[1], String(visitEndLocalId));
        return secure(await forward(stubFor(env, companyId), '/compat/field-force/write', { method: 'POST', rawBody: JSON.stringify({ pathname: resolvedPathname, body, actor: authorization.user }), env }));
      }
      const visitReviewMatch = url.pathname.match(/^\/api\/field-force\/visits\/(\d+)\/review$/);
      if (request.method === 'POST' && visitReviewMatch) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Visit review');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const { localId: visitReviewLocalId } = await decodeShardBareId(env, visitReviewMatch[1]);
        const resolvedPathname = url.pathname.replace(visitReviewMatch[1], String(visitReviewLocalId));
        return secure(await forward(stubFor(env, companyId), '/compat/field-force/write', { method: 'POST', rawBody: JSON.stringify({ pathname: resolvedPathname, body, actor: authorization.user }), env }));
      }
      const visitPhotoMatch = url.pathname.match(/^\/api\/field-force\/visits\/(\d+)\/photo$/);
      if (request.method === 'GET' && visitPhotoMatch) {
        const { companyId, localId: visitPhotoLocalId } = await decodeShardBareId(env, visitPhotoMatch[1]);
        if (!companyId) return secure(json({ error: 'No photo for this visit' }, 404));
        await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        const internalUrl = new URL('https://avatar.internal/compat/field-force/visit-photo');
        internalUrl.searchParams.set('id', visitPhotoLocalId);
        internalUrl.searchParams.set('companyId', companyId);
        const response = await stubFor(env, companyId).fetch(new Request(internalUrl, { method: 'GET', headers: { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET } }));
        if (!response.ok) return secure(new Response(await response.text(), { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
        return secure(new Response(response.body, { status: 200, headers: { 'content-type': response.headers.get('content-type') || 'image/jpeg' } }));
      }
      if (request.method === 'POST' && (isFieldForceWritePath(url.pathname) || isTaskWritePath(url.pathname))) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Operational write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const target = isFieldForceWritePath(url.pathname) ? '/compat/field-force/write' : '/compat/tasks/write';
        return secure(await forward(stubFor(env, companyId), target, { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      {
        const tallyMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/(tally-dry-run|tally-push)$/);
        if (request.method === 'POST' && tallyMatch) {
          const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Tally export');
          const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
          const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
          const authorization = await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true });
          const orderId = Number(tallyMatch[1]);
          const isPush = tallyMatch[2] === 'tally-push';
          const type = isPush ? 'TALLY_SALES_ORDER_PUSH' : 'TALLY_SALES_ORDER_DRY_RUN';
          const snapshot = await orderSnapshotForTally(env, companyId, orderId, authorization.user);
          const payload = {
            orderId, order: snapshot.order, items: snapshot.items,
            ...(isPush && body.forceReExport !== undefined ? { forceReExport: !!body.forceReExport } : {}),
            ...(isPush && body.forceReason !== undefined ? { forceReason: body.forceReason } : {}),
          };
          const outcome = await runLocalActionAndAwait(env, { companyId, actor: authorization.user, type, payload, idempotencyKey: `${tallyMatch[2]}-order-${orderId}-${crypto.randomUUID()}` });
          if (!outcome.completed) return secure(json({ ok: true, pending: true, jobId: outcome.jobId, message: 'Queued for the local companion -- check /api/local-actions for the result.' }, 202));
          const job = outcome.job;
          await recordTallyAttemptOnOrder(env, companyId, orderId, {
            stage: isPush ? 'push' : 'dry_run', sourceOrderId: snapshot.order.source_order_id, job, result: job.result, actor: authorization.user,
            forceReExport: !!body.forceReExport, forceReason: body.forceReason,
            requestSummary: { items: snapshot.items.length, party: snapshot.order.retailer_ledger_name, firm: companyId },
          });
          if (job.status !== 'succeeded') return secure(json({ ok: false, error: job.error || `Local action ${job.status}`, job }, 502));
          if (isPush) await recordTallyExportOnOrder(env, companyId, orderId, job.result, authorization.user);
          return secure(json({ ...job.result, orderId }));
        }
        const infoMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/tally-export-info$/);
        if (request.method === 'GET' && infoMatch) {
          const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
          const authorization = await authorizeCompanyMember(request, env, url, { mutate: false });
          const orderId = Number(infoMatch[1]);
          const snapshot = await orderSnapshotForTally(env, companyId, orderId, authorization.user);
          const outcome = await runLocalActionAndAwait(env, { companyId, actor: authorization.user, type: 'TALLY_READBACK', payload: { orderId, sourceOrderId: snapshot.order.source_order_id }, idempotencyKey: `tally-readback-order-${orderId}-${crypto.randomUUID()}` });
          if (!outcome.completed) return secure(json({ ok: true, pending: true, jobId: outcome.jobId }, 202));
          const job = outcome.job;
          if (job.status !== 'succeeded') return secure(json({ ok: false, error: job.error || `Local action ${job.status}` }, 502));
          const logged = Array.isArray(job.result?.logs) ? job.result.logs.find((entry) => entry?.status === 'exported' && entry?.tallyVoucherNumber) : null;
          const readVoucher = job.result?.mirrorVoucherNumber || job.result?.voucherNumber || logged?.tallyVoucherNumber || null;
          const heldVoucher = snapshot.stored?.tally_voucher_number || null;
          const corrects = !!job.result?.mirrorVoucherNumber && heldVoucher && heldVoucher !== readVoucher;
          if (readVoucher && (!heldVoucher || corrects)) {
            await recordTallyExportOnOrder(env, companyId, orderId, { ok: true, recorded: 'Exported', tallyVoucherNumber: readVoucher }, authorization.user);
          }
          return secure(json(job.result));
        }
      }      {
        const READ_OPS = {
          '/api/sync-control/status': 'status', '/api/sync-control/auto-sync': 'auto-sync', '/api/sync-control/companies': 'companies',
          '/api/sync-control/active': 'active', '/api/sync-control/latest': 'latest', '/api/sync-control/runs': 'runs',
          '/api/sync-control/mirror-totals': 'mirror-totals', '/api/tally-export/capabilities': 'tally-export-capabilities',
          '/api/tally-export/logs': 'tally-export-logs', '/api/tally-export/tally-readiness': 'tally-readiness',
          '/api/sync-control/candidates': 'candidates',
        };
        const jobMatch = url.pathname.match(/^\/api\/sync-control\/job\/([A-Za-z0-9._-]{1,128})$/);
        const op = READ_OPS[url.pathname] || (jobMatch ? 'job' : null);
        if (request.method === 'GET' && op) {
          const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
          const authorization = await authorizeCompanyMember(request, env, url, { mutate: false });
          const payload = { op, ...(jobMatch ? { jobId: jobMatch[1] } : {}), ...(url.searchParams.get('company') ? { company: url.searchParams.get('company') } : {}), ...(url.searchParams.get('limit') ? { limit: Number(url.searchParams.get('limit')) } : {}) };
          const outcome = await runLocalActionAndAwait(env, { companyId, actor: authorization.user, type: 'SYNC_STATUS_READ', payload, idempotencyKey: `sync-status-${op}-${crypto.randomUUID()}` });
          if (!outcome.completed) return secure(json({ ok: true, pending: true, jobId: outcome.jobId }, 202));
          const job = outcome.job;
          if (job.status !== 'succeeded') return secure(json({ ok: false, error: job.error || `Local action ${job.status}` }, 502));
          return secure(json(job.result.data ?? job.result));
        }
        const controlOps = { '/api/sync-control/stop': 'stop', '/api/sync-control/candidates/hand-over': 'hand-over', '/api/sync-control/candidates/discard': 'discard' };
        if (request.method === 'POST' && (url.pathname === '/api/sync-control/auto-sync' || url.pathname === '/api/sync-control/tally-test' || url.pathname === '/api/sync-control/sync' || controlOps[url.pathname])) {
          const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Sync control');
          const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
          const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
          const authorization = await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true });
          const type = url.pathname === '/api/sync-control/auto-sync' ? 'SYNC_SETTINGS_WRITE' : url.pathname === '/api/sync-control/tally-test' ? 'TALLY_TEST' : controlOps[url.pathname] ? 'SYNC_CONTROL_WRITE' : 'TALLY_SYNC';
          const payload = type === 'SYNC_SETTINGS_WRITE' ? { enabled: body.enabled, frequency: body.frequency, companyName: body.companyName }
            : type === 'TALLY_TEST' ? { ip: body.ip, port: body.port }
            : type === 'SYNC_CONTROL_WRITE' ? { op: controlOps[url.pathname], ...(body.companyName === undefined ? {} : { companyName: body.companyName }), ...(body.candidateId === undefined ? {} : { candidateId: body.candidateId }), ...(body.confirm === undefined ? {} : { confirm: body.confirm === true }) }
            : { companyName: body.companyName, mode: body.mode, fromDate: body.fromDate, toDate: body.toDate, batchSize: body.batchSize, ip: body.ip, port: body.port, confirmFullReplacement: body.confirmFullReplacement };
          const outcome = await runLocalActionAndAwait(env, { companyId, actor: authorization.user, type, payload, idempotencyKey: `${type}-${companyId}-${crypto.randomUUID()}` });
          if (!outcome.completed) return secure(json({ ok: true, pending: true, jobId: outcome.jobId }, 202));
          const job = outcome.job;
          if (job.status !== 'succeeded') return secure(json({ ok: false, error: job.error || `Local action ${job.status}` }, 502));
          return secure(json(job.result));
        }
      }      {
        if (request.method === 'POST' && url.pathname === '/api/customer-operations/documents/generate') {
          const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Document generation');
          const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
          const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
          const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
          const outcome = await runLocalActionAndAwait(env, { companyId, actor: authorization.user, type: 'LOCAL_EXPORT', payload: { exportId: crypto.randomUUID(), reportKey: 'customer-operations-document-generate', parameters: { firm: companyId, kind: body.kind, entityId: body.entityId, author: authorization.user?.name } }, idempotencyKey: `doc-generate-${companyId}-${crypto.randomUUID()}` });
          if (!outcome.completed) return secure(json({ ok: true, pending: true, jobId: outcome.jobId }, 202));
          const job = outcome.job;
          if (job.status !== 'succeeded') return secure(json({ ok: false, error: job.error || `Local action ${job.status}` }, job.status === 'failed' ? 400 : 502));
          return secure(json(job.result));
        }
        const docDownload = url.pathname.match(/^\/api\/customer-operations\/documents\/(\d+)\/download$/);
        if (request.method === 'GET' && docDownload) {
          const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
          const authorization = await authorizeCompanyMember(request, env, url, { mutate: false });
          const outcome = await runLocalActionAndAwait(env, { companyId, actor: authorization.user, type: 'LOCAL_EXPORT', payload: { exportId: crypto.randomUUID(), reportKey: 'customer-operations-document-download', parameters: { firm: companyId, id: Number(docDownload[1]) } }, idempotencyKey: `doc-download-${companyId}-${docDownload[1]}-${crypto.randomUUID()}` });
          if (!outcome.completed) return secure(json({ ok: true, pending: true, jobId: outcome.jobId }, 202));
          const job = outcome.job;
          if (job.status !== 'succeeded') return secure(json({ error: job.error || `Local action ${job.status}` }, 404));
          const bytes = Uint8Array.from(atob(job.result.contentBase64), (c) => c.charCodeAt(0));
          return secure(new Response(bytes, { status: 200, headers: { 'content-type': job.result.contentType || 'application/octet-stream', 'content-disposition': `attachment; filename="${job.result.filename.replace(/"/g, '')}"` } }));
        }
        const MAX_EVIDENCE_UPLOAD_BYTES = 10 * 1024 * 1024;
        const complaintAttachmentDownload = url.pathname.match(/^\/api\/customer-operations\/attachments\/(\d+)\/download$/);
        if (request.method === 'GET' && complaintAttachmentDownload) {
          const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
          await authorizeCompanyMember(request, env, url, { mutate: false });
          const internalUrl = new URL('https://avatar.internal/compat/customer-operations/complaint-attachment');
          internalUrl.searchParams.set('firm', companyId);
          internalUrl.searchParams.set('id', complaintAttachmentDownload[1]);
          const response = await operationsStub(env).fetch(new Request(internalUrl, { method: 'GET', headers: { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET } }));
          if (!response.ok) return secure(new Response(await response.text(), { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
          return secure(new Response(response.body, { status: 200, headers: { 'content-type': response.headers.get('content-type') || 'application/octet-stream', 'content-disposition': response.headers.get('content-disposition') || 'attachment' } }));
        }
        const complaintAttachmentUpload = url.pathname.match(/^\/api\/customer-operations\/complaints\/(\d+)\/attachments$/);
        if (request.method === 'POST' && complaintAttachmentUpload) {
          const contentType = request.headers.get('content-type') || '';
          if (!contentType.startsWith('multipart/form-data')) return secure(json({ ok: false, error: 'Expected multipart/form-data.' }, 400));
          const declared = Number(request.headers.get('content-length') || 0);
          if (Number.isFinite(declared) && declared > MAX_EVIDENCE_UPLOAD_BYTES + 8 * 1024) return secure(json({ ok: false, error: 'File is larger than the 10MB limit.' }, 413));
          const formData = await request.formData();
          const companyId = safeSegment(String(formData.get('firm') || ''), 'firm');
          const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
          const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
          const file = formData.get('file');
          const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
          if (bytes.length > MAX_EVIDENCE_UPLOAD_BYTES) return secure(json({ ok: false, error: 'File is larger than the 10MB limit.' }, 413));
          const complaintId = Number(complaintAttachmentUpload[1]);
          const internalUrl = new URL('https://avatar.internal/compat/customer-operations/complaint-attachment');
          internalUrl.searchParams.set('companyId', companyId);
          internalUrl.searchParams.set('complaintId', String(complaintId));
          internalUrl.searchParams.set('filename', file instanceof File ? (file.name || 'attachment') : '');
          const complaintIdempotencyKey = String(formData.get('idempotencyKey') || '').slice(0, 200);
          if (complaintIdempotencyKey) internalUrl.searchParams.set('idempotencyKey', complaintIdempotencyKey);
          const headers = new Headers({ 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET, 'content-type': file instanceof File ? (file.type || 'application/octet-stream') : 'application/octet-stream' });
          if (authorization.user) { headers.set('x-avatar-user-id', authorization.user.id); headers.set('x-avatar-user-name', authorization.user.name || ''); headers.set('x-avatar-user-role', authorization.user.role || ''); if (authorization.user.email) headers.set('x-avatar-user-email', authorization.user.email); }
          const response = await operationsStub(env).fetch(new Request(internalUrl, { method: 'POST', headers, body: bytes }));
          const payload = await response.text();
          return secure(new Response(payload, { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } }));
        }
        const replacementAttachmentDownload = url.pathname.match(/^\/api\/customer-operations\/replacement-attachments\/(\d+)\/download$/);
        if (request.method === 'GET' && replacementAttachmentDownload) {
          const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
          await authorizeCompanyMember(request, env, url, { mutate: false });
          const internalUrl = new URL('https://avatar.internal/compat/customer-operations/replacement-attachment');
          internalUrl.searchParams.set('firm', companyId);
          internalUrl.searchParams.set('id', replacementAttachmentDownload[1]);
          const response = await operationsStub(env).fetch(new Request(internalUrl, { method: 'GET', headers: { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET } }));
          if (!response.ok) return secure(new Response(await response.text(), { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
          return secure(new Response(response.body, { status: 200, headers: { 'content-type': response.headers.get('content-type') || 'application/octet-stream', 'content-disposition': response.headers.get('content-disposition') || 'attachment' } }));
        }
        const replacementAttachmentUpload = url.pathname.match(/^\/api\/customer-operations\/replacements\/(\d+)\/attachments$/);
        if (request.method === 'POST' && replacementAttachmentUpload) {
          const contentType = request.headers.get('content-type') || '';
          if (!contentType.startsWith('multipart/form-data')) return secure(json({ ok: false, error: 'Expected multipart/form-data.' }, 400));
          const declared = Number(request.headers.get('content-length') || 0);
          if (Number.isFinite(declared) && declared > MAX_EVIDENCE_UPLOAD_BYTES + 8 * 1024) return secure(json({ ok: false, error: 'File is larger than the 10MB limit.' }, 413));
          const formData = await request.formData();
          const companyId = safeSegment(String(formData.get('firm') || ''), 'firm');
          const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
          const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
          const file = formData.get('file');
          const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
          if (bytes.length > MAX_EVIDENCE_UPLOAD_BYTES) return secure(json({ ok: false, error: 'File is larger than the 10MB limit.' }, 413));
          const replacementId = Number(replacementAttachmentUpload[1]);
          const internalUrl = new URL('https://avatar.internal/compat/customer-operations/replacement-attachment');
          internalUrl.searchParams.set('companyId', companyId);
          internalUrl.searchParams.set('replacementId', String(replacementId));
          internalUrl.searchParams.set('filename', file instanceof File ? (file.name || 'attachment') : '');
          const replacementIdempotencyKey = String(formData.get('idempotencyKey') || '').slice(0, 200);
          if (replacementIdempotencyKey) internalUrl.searchParams.set('idempotencyKey', replacementIdempotencyKey);
          const headers = new Headers({ 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET, 'content-type': file instanceof File ? (file.type || 'application/octet-stream') : 'application/octet-stream' });
          if (authorization.user) { headers.set('x-avatar-user-id', authorization.user.id); headers.set('x-avatar-user-name', authorization.user.name || ''); headers.set('x-avatar-user-role', authorization.user.role || ''); if (authorization.user.email) headers.set('x-avatar-user-email', authorization.user.email); }
          const response = await operationsStub(env).fetch(new Request(internalUrl, { method: 'POST', headers, body: bytes }));
          const payload = await response.text();
          return secure(new Response(payload, { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } }));
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/schemes/notices') {
        const contentType = request.headers.get('content-type') || '';
        if (!contentType.startsWith('multipart/form-data')) return secure(json({ ok: false, error: 'Expected multipart/form-data.' }, 400));
        const declared = Number(request.headers.get('content-length') || 0);
        if (Number.isFinite(declared) && declared > MAX_NOTICE_FILE_BYTES + 8 * 1024) return secure(json({ ok: false, error: `File is larger than the ${(MAX_NOTICE_FILE_BYTES / 1024 / 1024).toFixed(0)}MB limit.` }, 413));
        const formData = await request.formData();
        const firmValue = String(formData.get('firm') || '');
        const companyId = safeSegment(firmValue, 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const title = String(formData.get('title') || '').trim();
        if (!title) return secure(json({ ok: false, error: 'A title is required.' }, 400));
        const file = formData.get('file');
        const bytes = file instanceof File ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array(0);
        if (bytes.length > MAX_NOTICE_FILE_BYTES) return secure(json({ ok: false, error: `File is ${(bytes.length / 1024 / 1024).toFixed(2)}MB, larger than the ${(MAX_NOTICE_FILE_BYTES / 1024 / 1024).toFixed(0)}MB limit.` }, 413));
        const internalUrl = new URL('https://avatar.internal/compat/schemes/notice-file');
        internalUrl.searchParams.set('companyId', companyId);
        internalUrl.searchParams.set('firm', String(formData.get('firm') || ''));
        internalUrl.searchParams.set('title', title);
        internalUrl.searchParams.set('description', String(formData.get('description') || ''));
        internalUrl.searchParams.set('schemeId', String(formData.get('schemeId') || ''));
        internalUrl.searchParams.set('filename', file instanceof File ? (file.name || 'notice') : '');
        const headers = new Headers({ 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET, 'content-type': file instanceof File ? (file.type || 'application/octet-stream') : 'application/octet-stream' });
        if (authorization.user) { headers.set('x-avatar-user-id', authorization.user.id); headers.set('x-avatar-user-name', authorization.user.name || ''); headers.set('x-avatar-user-role', authorization.user.role || ''); if (authorization.user.email) headers.set('x-avatar-user-email', authorization.user.email); }
        const response = await stubFor(env, companyId).fetch(new Request(internalUrl, { method: 'POST', headers, body: bytes }));
        const payload = await response.text();
        return secure(new Response(payload, { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } }));
      }
      const noticeFileMatch = url.pathname.match(/^\/api\/schemes\/notices\/(\d+)\/file$/);
      if (request.method === 'GET' && noticeFileMatch) {
        const { companyId, localId: noticeFileLocalId } = await decodeShardBareId(env, noticeFileMatch[1]);
        if (!companyId) return secure(json({ error: 'No file on this notice' }, 404));
        await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        const internalUrl = new URL('https://avatar.internal/compat/schemes/notice-file');
        internalUrl.searchParams.set('id', noticeFileLocalId);
        const response = await stubFor(env, companyId).fetch(new Request(internalUrl, { method: 'GET', headers: { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET } }));
        if (!response.ok) return secure(new Response(await response.text(), { status: response.status, headers: { 'content-type': 'application/json; charset=utf-8' } }));
        return secure(new Response(response.body, { status: 200, headers: { 'content-type': response.headers.get('content-type') || 'application/octet-stream', 'content-disposition': response.headers.get('content-disposition') || 'attachment' } }));
      }
      if (request.method === 'POST' && url.pathname === '/api/price-levels/rates') {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Price level rates');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const { actor } = await authorizeAnalyticsReadWithActorForCompany(request, env, companyId);
        return secure(await forward(stubFor(env, companyId), '/compat/price-levels/rates', { method: 'POST', rawBody: JSON.stringify({ body, actor }), env }));
      }
      const tallyProgressMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/tally-progress$/);
      if (request.method === 'GET' && tallyProgressMatch) {
        const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
        const authorization = await authorizeOwnerAdminCompany(request, env, url, { mutate: false });
        return secure(json(await reconcileTallySend(env, companyId, Number(tallyProgressMatch[1]), authorization.user)));
      }
      const tallySendMatch = url.pathname.match(/^\/api\/orders\/(\d+)\/tally-send$/);
      if (request.method === 'POST' && tallySendMatch) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Send to Tally');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true });
        const sent = await queueTallySend(env, companyId, Number(tallySendMatch[1]), authorization.user, { forceReExport: !!body.forceReExport, forceReason: body.forceReason, again: !!body.again });
        return secure(json(sent, sent.ok ? 200 : 409));
      }
      if (request.method === 'POST' && isOrderWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Order Management write');
        const body = parseActionBody(rawBody); const companyId = await writeCompanyId(env, request, body);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const response = await forward(stubFor(env, companyId), '/compat/orders/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env });
        const approved = url.pathname.match(/^\/api\/orders\/(\d+)\/(approve|partial-approve|items\/\d+)$/);
        if (approved && response.ok && ['owner', 'admin'].includes(authorization.user?.role) && env.NATIVE_TALLY_GATE3_APPROVED === 'true') {
          const result = await response.clone().json().catch(() => null);
          if (result && result.ok !== false) {
            const sending = queueTallySend(env, companyId, Number(approved[1]), authorization.user).catch(() => null);
            if (ctx?.waitUntil) ctx.waitUntil(sending); else await sending;
          }
        }
        return secure(response);
      }      if (request.method === 'POST' && isAdvertisementWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Advertisement write');
        const body = parseActionBody(rawBody); const companyId = await writeCompanyId(env, request, body);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/advertisement/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isSalesTargetWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Sales Targets write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/sales-targets/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      
      if (request.method === 'POST' && isCustomerOperationsWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Customer Operations write');
        const body = parseActionBody(rawBody);
        const companyId = await writeCompanyId(env, request, body);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const store = isCommonOperationsPath(url.pathname) ? operationsStub(env) : stubFor(env, companyId);
        return secure(await forward(store, '/compat/customer-operations/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user, companyId }), env }));
      }      if (request.method === 'POST' && url.pathname === '/api/native/mobile/sync/batch') {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Mobile sync batch');
        const body = parseActionBody(rawBody);
        const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/mobile-sync/batch', { method: 'POST', rawBody: JSON.stringify({ body, actor: authorization.user }), env }));
      }      if (request.method === 'GET' && url.pathname === '/api/native/mobile/service/legacy-users') {
        const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
        const authorization = await authorizeOwnerAdminCompany(request, env, url);
        const internalUrl = new URL('https://avatar.internal/compat/mobile-sync/service-legacy-users'); internalUrl.searchParams.set('firm', companyId);
        return secure(await forward(stubFor(env, companyId), `${internalUrl.pathname}${internalUrl.search}`, { env, actor: authorization.user }));
      }      if (request.method === 'GET' && (url.pathname === '/api/native/mobile/service/me' || url.pathname === '/api/native/mobile/service/state')) {
        const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
        const authorization = await authorizeCompanyMember(request, env, url, { mutate: false });
        const internalUrl = new URL(`https://avatar.internal/compat/mobile-sync/service-${url.pathname.endsWith('/me') ? 'me' : 'state'}`); internalUrl.searchParams.set('firm', companyId);
        return secure(await forward(stubFor(env, companyId), `${internalUrl.pathname}${internalUrl.search}`, { env, actor: authorization.user }));
      }      if (request.method === 'GET' && url.pathname === '/api/native/mobile/replacement/bundles') {
        const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
        const authorization = await authorizeCompanyMember(request, env, url, { mutate: false });
        const internalUrl = new URL('https://avatar.internal/compat/mobile-sync/replacement-bundles'); internalUrl.searchParams.set('firm', companyId);
        return secure(await forward(stubFor(env, companyId), `${internalUrl.pathname}${internalUrl.search}`, { env, actor: authorization.user }));
      }      if (request.method === 'POST' && isGiftWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Gifts write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/gifts/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isGeoStoreWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Geo metadata write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/geo/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isRetailerAssignmentWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Retailer assignment write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/retailer-assignments/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && (url.pathname === '/api/order-drafts' || url.pathname === '/api/order-drafts/paste-chat')) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Order Draft write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const result = await forward(stubFor(env, companyId), '/compat/order-drafts/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env });
        return secure(result);
      }
      const orderDraftIdMatch = url.pathname.match(/^\/api\/order-drafts\/(\d+)(?:\/lines\/[^/]+\/correct|\/retailer|\/submit|\/discard)$/);
      if (request.method === 'POST' && orderDraftIdMatch) {
        const { companyId, localId: orderDraftLocalId } = await decodeShardBareId(env, orderDraftIdMatch[1]);
        if (!companyId) failure('Not found', 404);
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Order Draft write');
        const body = parseActionBody(rawBody);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMemberForCompany(request, env, scopedUrl, companyId, { mutate: true });
        const resolvedPathname = url.pathname.replace(orderDraftIdMatch[1], String(orderDraftLocalId));
        return secure(await forward(stubFor(env, companyId), '/compat/order-drafts/write', { method: 'POST', rawBody: JSON.stringify({ pathname: resolvedPathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isProductStrategyWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Product Strategy write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/product-strategy/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isSelfServiceWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Self-service write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/self-service/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isComparativeWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Comparative report request');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        await authorizeCompanyMember(request, env, scopedUrl, { mutate: false });
        return secure(await forward(stubFor(env, companyId), '/compat/comparative/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body }), env }));
      }      if (request.method === 'POST' && isDispatchShortageWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Dispatch/Shortage write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/dispatch-shortage/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isMarketIntelligenceOverridesWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Market Intelligence overrides write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/market-intelligence-overrides/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body }), env }));
      }      if (request.method === 'POST' && isSchemeWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Scheme write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/schemes/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      
      const formulaImportValidateUpload = request.method === 'POST' && /^\/api\/retailers\/formula-import\/[^/]+\/validate$/.test(url.pathname);
      if (formulaImportValidateUpload) {
        const contentType = request.headers.get('content-type') || '';
        if (!contentType.startsWith('multipart/form-data')) return secure(json({ ok: false, error: 'Expected multipart/form-data.' }, 400));
        const declared = Number(request.headers.get('content-length') || 0);
        if (Number.isFinite(declared) && declared > MAX_UPLOAD_BYTES + 8 * 1024) return secure(json({ ok: false, error: `File is larger than the ${(MAX_UPLOAD_BYTES / 1024 / 1024).toFixed(2)}MB limit.` }, 413));
        const formData = await request.formData();
        const companyId = safeSegment(formData.get('firm'), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const file = formData.get('file');
        if (!(file instanceof File) || file.size === 0) return secure(json({ ok: false, error: 'No file uploaded (.csv or .xlsx only).' }, 400));
        if (file.size > MAX_UPLOAD_BYTES) return secure(json({ ok: false, error: `File is ${(file.size / 1024 / 1024).toFixed(2)}MB, larger than the ${(MAX_UPLOAD_BYTES / 1024 / 1024).toFixed(2)}MB limit.` }, 413));
        const rawRows = await parseImportBufferCore(new Uint8Array(await file.arrayBuffer()), file.name || '');
        return secure(await forward(stubFor(env, companyId), '/compat/retailers/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body: { rows: rawRows }, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isRetailersWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Retailers write');
        const body = parseActionBody(rawBody); const companyId = await retailersWriteCompanyId(env, request, url, body);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/retailers/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isProductIntelligenceWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Product Intelligence write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/product-intelligence/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isProductIntelligenceCombinedPath(url.pathname)) {
        if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Product Intelligence combined action');
        const body = parseActionBody(rawBody);
        const { settled } = await fanOutCompanyRequest(env, request, { compatPath: '/compat/product-intelligence/combined', buildBody: () => ({ pathname: url.pathname, body }) });
        const failed = settled.filter((row) => !row.ok);
        const merged = { ok: failed.length === 0 };
        if (url.pathname === '/api/product-intelligence/apply-all-rules') { merged.rulesRun = settled.find((row) => row.ok)?.result?.rulesRun ?? 0; merged.totalApplied = settled.reduce((sum, row) => sum + (row.result?.totalApplied || 0), 0); }
        else if (url.pathname === '/api/product-intelligence/auto-classify') { merged.avatar = settled.reduce((sum, row) => sum + (row.result?.avatar || 0), 0); merged.wholesale = settled.reduce((sum, row) => sum + (row.result?.wholesale || 0), 0); }
        else if (/\/apply$/.test(url.pathname)) { merged.applied = settled.reduce((sum, row) => sum + (row.result?.applied || 0), 0); }
        else { merged.count = settled.reduce((sum, row) => sum + (row.result?.count || 0), 0); merged.examples = settled.flatMap((row) => row.result?.examples || []).slice(0, 5); merged.rule = settled.find((row) => row.ok)?.result?.rule; }
        if (failed.length) merged.companyErrors = failed.map((row) => ({ companyId: row.companyId, error: row.error }));
        return secure(json(merged));
      }      if (request.method === 'POST' && url.pathname === '/api/account-confirmation/otp/provider-test') {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'OTP provider test');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true });
        const outcome = await runLocalActionAndAwait(env, { companyId, actor: authorization.user, type: 'ACCOUNT_CONFIRMATION_ADMIN', payload: { op: 'otp-provider-test', phone: body.phone }, idempotencyKey: `otp-provider-test-${companyId}-${crypto.randomUUID()}` });
        if (!outcome.completed) return secure(json({ ok: true, pending: true, jobId: outcome.jobId }, 202));
        const job = outcome.job;
        if (job.status !== 'succeeded') return secure(json({ ok: false, error: job.error || `Local action ${job.status}` }, 502));
        return secure(json(job.result.data ?? job.result));
      }      if (request.method === 'POST' && isAccountConfirmationWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Account Confirmation write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/account-confirmation/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isAiQueryPlanWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'AI Query Plan write');
        const body = parseActionBody(rawBody);
        const pick = url.pathname === '/api/ai-command-centre/interpret' && body.question
          ? await companyForQuestion(env, request, { question: body.question, current: body.firm }) : null;
        if (pick?.companyId && !pick.needsChoice) body.firm = pick.companyId;
        const companyId = safeSegment(body.firm || body.plan?.firm, 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const planned = await forward(stubFor(env, companyId), '/compat/ai-query-plan/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env });
        if (!pick?.named?.company || !planned.ok) return secure(planned);
        const plan = await planned.json();
        return secure(json({ ...plan, companyNote: companyNote(pick.named, { switched: pick.switched }) }));
      }      if (request.method === 'POST' && isAiQueryPlanReportPath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'AI Query Plan report');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.plan?.firm, 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/ai-query-plan/report', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && isAiCommandCentreReportPath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'AI Command Centre report');
        const body = parseActionBody(rawBody);
        const pick = await companyForQuestion(env, request, { question: body.question, current: body.firm });
        if (pick.needsChoice) failure(`"${pick.named.phrase}" could be ${pick.named.ambiguous.map((c) => c.name).join(' or ')}. Pick the company at the top, or name it in full.`, 422);
        if (pick.companyId) body.firm = pick.companyId;
        const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/ai-command-centre/report', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && (url.pathname === '/api/ai-command-centre/ask' || url.pathname === '/api/ai-command-centre/insights/explain')) {
        const isExplain = url.pathname === '/api/ai-command-centre/insights/explain';
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'AI Command Centre ask');
        const body = parseActionBody(rawBody);
        const current = typeof body.firm === 'string' ? body.firm.trim() : body.firm;
        const pick = isExplain ? { companyId: current, named: null } : await companyForQuestion(env, request, { question: body.question, current });
        if (pick.needsChoice) return secure(json(whichCompanyAnswer(pick.named)));
        const chosenFirm = pick.companyId || current;
        if (chosenFirm === '__combined__') {
          failure('Ask AI needs one company selected. Switch from All Firms (Combined) to a specific firm in the top bar, or name the company in your question, then ask again.', 400);
        }
        const companyId = safeSegment(chosenFirm, 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const detPath = isExplain ? '/compat/ai-command-centre/explain-deterministic' : '/compat/ai-command-centre/ask-deterministic';
        const detBody = isExplain
          ? { firm: companyId, id: body.id, author: authorization.user?.name }
          : { firm: companyId, question: body.question, prev: body.prev, history: body.history, author: authorization.user?.name };
        const detRes = await forward(stubFor(env, companyId), detPath, { method: 'POST', rawBody: JSON.stringify({ body: detBody, actor: authorization.user }), env });
        const det = await detRes.json().catch(() => null);
        if (!detRes.ok || !det || det.ok === false) return secure(json(det || { ok: false, error: 'Could not process this question' }, detRes.status || 422));
        if (isExplain) {
          const ollama = makeOllamaLocalActionClient(env, { companyId, actor: authorization.user });
          const prose = await synthesizeAnswer({ question: det.question, result: det.result, history: [], ollama });
          return secure(json({
            ok: true, id: det.id, category: det.category, label: det.label,
            insight: prose || det.result.insight, factLine: prose ? det.result.insight : (det.result.factLine || det.result.insight),
            suggestedAction: det.result.suggestedAction, dataSource: det.result.dataSource,
            supportingData: det.result.supportingData || [], synthesized: !!prose,
          }));
        }
        if (det.final) return secure(json(withCompanyNote(det.response, pick)));
        const ollama = makeOllamaLocalActionClient(env, { companyId, actor: authorization.user });
        if (det.mode === 'snapshot') {
          const freeform = await synthesizeFromSnapshot({ question: det.question, snapshot: det.snapshot, history: body.history, ollama }).catch(() => null);
          if (!freeform?.insight) return secure(json(det.fallback));
          return secure(json(withCompanyNote({ ok: true, matchedIntent: 'freeform_snapshot', llmAssisted: true, synthesized: true, confidence: 'Medium', dataSource: 'Live business snapshot (real Tally figures)', suggestedAction: null, supportingData: [], ...freeform }, pick)));
        }
        const prose = await synthesizeAnswer({ question: det.question, result: det.result, history: body.history, range: det.range, periodLabel: det.periodLabel, ollama });
        const final = prose ? { ...det.result, insight: prose, factLine: det.result.insight, llmAssisted: true, synthesized: true } : det.result;
        return secure(json(withCompanyNote({ ok: true, matchedIntent: det.matchedIntent, contextUsed: det.contextUsed, ...final }, pick)));
      }      if (request.method === 'POST' && isAiOrderWriterWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'AI Order Writer write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/ai-order-writer/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }
      const aiTrainingDeleteMatch = url.pathname.match(/^\/api\/ai-training\/(alias|note)\/(\d+)$/);
      if (request.method === 'DELETE' && aiTrainingDeleteMatch) {
        const { companyId, localId: aiTrainingLocalId } = await decodeShardBareId(env, aiTrainingDeleteMatch[2]);
        if (!companyId) failure('Not found', 404);
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMemberForCompany(request, env, scopedUrl, companyId, { mutate: true });
        const resolvedPathname = url.pathname.replace(aiTrainingDeleteMatch[2], String(aiTrainingLocalId));
        return secure(await forward(stubFor(env, companyId), '/compat/ai-order-writer/write', { method: 'POST', rawBody: JSON.stringify({ pathname: resolvedPathname, body: {}, actor: authorization.user }), env }));
      }
      if (request.method === 'GET' && url.pathname === '/api/whatsapp/meta-health') {
        const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        await authorizeCompanyMember(request, env, scopedUrl, { mutate: false });
        const secrets = whatsappSecretsFromEnv(env);
        try {
          const raw = await WhatsAppMetaAdmin.getMetaHealth({ secrets });
          return secure(json(WhatsAppMetaAdmin.redactHealth(raw)));
        } catch (error) {
          return secure(json({ ok: false, error: String(error?.message || error) }, 502));
        }
      }
      if (request.method === 'POST' && url.pathname === '/api/whatsapp/repair-subscription') {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'WhatsApp repair subscription');
        const body = parseActionBody(rawBody);
        const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true });
        const secrets = whatsappSecretsFromEnv(env);
        try {
          const result = await WhatsAppMetaAdmin.ensureWabaSubscription({ secrets });
          return secure(json({ ok: result.ok, repaired: !!result.repaired, alreadySubscribed: !!result.alreadySubscribed, health: result.health, error: result.error || '' }));
        } catch (error) {
          return secure(json({ ok: false, error: String(error?.message || error) }, 502));
        }
      }
      {
        const metaHealth = false;
        const replyMatch = url.pathname.match(/^\/api\/whatsapp\/conversations\/(\d+)\/reply$/);
        const sendMenuMatch = url.pathname.match(/^\/api\/whatsapp\/conversations\/(\d+)\/send-menu$/);
        const statementSendMatch = url.pathname.match(/^\/api\/whatsapp\/conversations\/(\d+)\/statement-send$/);
        const reminderSendMatch = url.pathname.match(/^\/api\/whatsapp\/conversations\/(\d+)\/reminder-send$/);
        const adminOp = request.method === 'POST' && (
          url.pathname === '/api/whatsapp/retry-failed-sends' ? 'retry-failed-sends'
          : url.pathname === '/api/whatsapp/templates/sync-meta' ? 'templates-sync-meta'
          : /^\/api\/whatsapp\/templates\/\d+\/send-test$/.test(url.pathname) ? 'templates-send-test'
          : url.pathname === '/api/whatsapp/rebuild-index-after-sync' ? 'rebuild-index-after-sync'
          : null
        );
        const testBotOp = request.method === 'POST' && url.pathname === '/api/whatsapp/test-bot';
        if (metaHealth || replyMatch || sendMenuMatch || statementSendMatch || reminderSendMatch || adminOp || testBotOp) {
          const isAdmin = !!adminOp;
          const rawBody = metaHealth ? '{}' : await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'WhatsApp send');
          const body = parseActionBody(rawBody);
          const op = metaHealth ? 'meta-health' : replyMatch ? 'reply' : sendMenuMatch ? 'send-menu' : statementSendMatch ? 'statement-send' : reminderSendMatch ? 'reminder-send' : testBotOp ? 'test-bot' : adminOp;
          const companyId = safeSegment(metaHealth ? url.searchParams.get('firm') : (op === 'rebuild-index-after-sync' ? body.company : body.firm), 'firm');
          const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
          const authorization = isAdmin
            ? await authorizeOwnerAdminCompany(request, env, scopedUrl, { mutate: true })
            : await authorizeCompanyMember(request, env, scopedUrl, { mutate: !metaHealth });
          const conversationId = replyMatch ? Number(replyMatch[1]) : sendMenuMatch ? Number(sendMenuMatch[1]) : statementSendMatch ? Number(statementSendMatch[1]) : reminderSendMatch ? Number(reminderSendMatch[1]) : (op === 'templates-send-test' ? Number(body.conversationId) : undefined);
          const payload = {
            op,
            ...(conversationId === undefined ? {} : { conversationId }),
            ...(op === 'reply' ? { text: body.text } : {}),
            ...(op === 'statement-send' ? { from: body.from, to: body.to } : {}),
            ...(op === 'reminder-send' ? { templateName: body.templateName, language: body.language, force: !!body.force } : {}),
            ...(op === 'templates-send-test' ? { templateName: body.templateName, language: body.language, components: body.components } : {}),
            ...(op === 'test-bot' ? { text: body.text, phone: body.phone } : {}),
            ...(op === 'rebuild-index-after-sync' ? { company: companyId } : {}),
          };
          const outcome = await runLocalActionAndAwait(env, { companyId, actor: authorization.user, type: isAdmin ? 'WHATSAPP_ADMIN' : 'WHATSAPP_SEND', payload, idempotencyKey: `whatsapp-${op}-${companyId}-${crypto.randomUUID()}` });
          if (!outcome.completed) return secure(json({ ok: true, pending: true, jobId: outcome.jobId }, 202));
          const job = outcome.job;
          if (job.status !== 'succeeded') return secure(json({ ok: false, error: job.error || `Local action ${job.status}` }, 502));
          return secure(json(job.result.data ?? job.result));
        }
      }
      const waDraftAction = url.pathname.match(/^\/api\/whatsapp\/drafts\/(\d+)\/(approve|reject|correct-line)$/);
      if (request.method === 'POST' && waDraftAction) {
        const draftId = Number(waDraftAction[1]);
        const action = waDraftAction[2];
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'WhatsApp draft action');
        const body = parseActionBody(rawBody);
        const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        const syncResponse = await forward(stubFor(env, companyId), `/compat/whatsapp/drafts/${draftId}/${action}`, { method: 'POST', rawBody: JSON.stringify({ ...body, actor: authorization.user }), env });
        const syncPayload = await syncResponse.json().catch(() => null);
        if (!syncResponse.ok || syncPayload?.ok === false) return secure(json(syncPayload || { ok: false, error: 'Draft action failed' }, syncResponse.status || 400));
        if (syncPayload?.notify?.conversationId) {
          const text = syncPayload.notify.purpose === 'order_draft_rejected'
            ? `Your recent order request could not be processed${syncPayload.notify.note ? `: ${syncPayload.notify.note}` : ''}. The Avatar team will contact you if anything further is needed.`
            : `Your order${syncPayload.notify.orderNumber ? ` (${syncPayload.notify.orderNumber})` : ''} has been received by our team and submitted for accountant approval. We will let you know once it is approved.`;
          try {
            const outcome = await runLocalActionAndAwait(env, { companyId, actor: authorization.user, type: 'WHATSAPP_SEND', payload: { op: 'reply', conversationId: syncPayload.notify.conversationId, text }, idempotencyKey: `whatsapp-draft-${action}-notify-${draftId}-${crypto.randomUUID()}` });
            syncPayload.notifySent = !!(outcome.completed && outcome.job?.status === 'succeeded');
          } catch { syncPayload.notifySent = false; }
        }
        delete syncPayload.notify;
        return secure(json(syncPayload));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/whatsapp/ingest-event') {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), `/whatsapp/ingest-event?companyId=${encodeURIComponent(companyId)}`, { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && isWhatsAppWritePath(url.pathname)) {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'WhatsApp Connect write');
        const body = parseActionBody(rawBody); const companyId = safeSegment(body.firm || pageFirm(request), 'firm');
        const scopedUrl = new URL(url); scopedUrl.searchParams.set('firm', companyId);
        const authorization = await authorizeCompanyMember(request, env, scopedUrl, { mutate: true });
        return secure(await forward(stubFor(env, companyId), '/compat/whatsapp/write', { method: 'POST', rawBody: JSON.stringify({ pathname: url.pathname, body, actor: authorization.user }), env }));
      }      if (request.method === 'POST' && url.pathname === '/api/local-actions') {
        const rawBody = await readBoundedRawBody(request, MAX_LOCAL_ACTION_BODY_BYTES, 'Local action request');
        const body = parseActionBody(rawBody);
        const companyId = safeSegment(body.companyId, 'company id');
        const targetDeviceId = safeSegment(body.targetDeviceId, 'target device id');
        const authorization = await authorizeBrowserLocalAction(request, env, url, { companyId, targetDeviceId, mutate: true });
        return secure(await forwardLocalAction(localActionStub(env, companyId), '/actions/create', { method: 'POST', rawBody, env, actor: authorization.user }));
      }
      if (request.method === 'GET' && url.pathname === '/api/local-actions') {
        const companyId = safeSegment(url.searchParams.get('firm'), 'firm');
        const authorization = await authorizeBrowserLocalAction(request, env, url, { companyId });
        const filter = new URLSearchParams();
        for (const key of ['status', 'limit']) if (url.searchParams.has(key)) filter.set(key, url.searchParams.get(key));
        return secure(await forwardLocalAction(localActionStub(env, companyId), `/actions/list?${filter.toString()}`, { env, actor: authorization.user }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/companion/poll') {
        const rawBody = await readBoundedRawBody(request, MAX_COMPANION_ACTION_BODY_BYTES, 'Companion poll request');
        const authorization = await authorizeCompanionDevice(request, env, url, rawBody);
        return secure(await forwardLocalAction(localActionStub(env, authorization.companyId), '/actions/poll', { method: 'POST', rawBody, env, device: { ...authorization.device, companyId: authorization.companyId } }));
      }
      const companionComplete = url.pathname.match(/^\/api\/native\/companion\/jobs\/([A-Za-z0-9._-]{1,128})\/complete$/);
      if (request.method === 'POST' && companionComplete) {
        const rawBody = await readBoundedRawBody(request, MAX_COMPANION_COMPLETE_BODY_BYTES, 'Companion completion request');
        const authorization = await authorizeCompanionDevice(request, env, url, rawBody);
        return secure(await forwardLocalAction(localActionStub(env, authorization.companyId), `/actions/jobs/${companionComplete[1]}/complete`, { method: 'POST', rawBody, env, device: { ...authorization.device, companyId: authorization.companyId } }));
      }
      const action = url.pathname.match(/^\/api\/native\/bridge\/sync\/(begin|chunk|commit)$/);
      if (request.method === 'POST' && action) {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), `/sync/${action[1]}`, { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      const identitySyncAction = url.pathname.match(/^\/api\/native\/bridge\/identity-sync\/(begin|chunk|commit)$/);
      if (request.method === 'POST' && identitySyncAction) {
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const { rawBody } = await signedSync(request, env, url);
        return secure(await forward(identityStub(env), `/identity/legacy-sync/${identitySyncAction[1]}`, { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/company-lineage') {
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const { rawBody } = await signedSync(request, env, url);
        newestBooksCache = null;
        return secure(await forward(identityStub(env), '/identity/company-lineage', { method: 'POST', rawBody, env }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/lifecycle/plan') {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), '/maintenance/lifecycle-plan', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      const operationsCopy = url.pathname.match(/^\/api\/native\/bridge\/operations\/(export|import)$/);
      if (request.method === 'POST' && operationsCopy) {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), `/maintenance/operations-${operationsCopy[1]}`, { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/service/legacy-import') {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), '/maintenance/service-legacy-import', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/diagnostics/replacements') {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), '/maintenance/replacement-summary', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/read-model/prepare') {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), '/maintenance/prepare-read-model', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/lifecycle/close-periods') {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), '/maintenance/lifecycle/close-periods', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/lifecycle/run-once') {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), '/maintenance/lifecycle/run-once', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/purge-preview') {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), '/maintenance/purge-preview', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/application-metadata/seed') {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), '/maintenance/seed-application-metadata', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/identity-application-metadata/seed') {
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const { rawBody } = await signedSync(request, env, url);
        return secure(await forward(identityStub(env), '/identity/application-metadata/seed', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/public-registry/register') {
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const { rawBody } = await signedSync(request, env, url);
        return secure(await forward(identityStub(env), '/identity/public-registry/register', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/application-metadata/dump') {
        const { companyId, rawBody } = await signedSync(request, env, url);
        return secure(await forward(stubFor(env, companyId), '/maintenance/dump-application-metadata', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      if (request.method === 'POST' && url.pathname === '/api/native/bridge/identity-application-metadata/dump') {
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const { rawBody } = await signedSync(request, env, url);
        return secure(await forward(identityStub(env), '/identity/application-metadata/dump', { method: 'POST', rawBody, env, syncNonce: request.headers.get('x-avatar-nonce') || '' }));
      }
      const identityRoute = url.pathname.match(/^\/api\/native\/auth\/(?:bootstrap-owner|reset-owner-password|clear-login-lockouts|login|logout|refresh|mfa\/(?:setup|confirm|verify)|session|authorize(?:-mutation)?|users|native-users|native-users\/[A-Za-z0-9_-]{1,160}|native-users\/[A-Za-z0-9_-]{1,160}\/delete|change-password|invitations|accept-invite|devices|device-enrollments|device-enroll|audit-events|devices\/[A-Za-z0-9_-]{1,160}\/revoke|users\/[A-Za-z0-9_-]{1,160}\/sessions\/revoke)$/);
      if (identityRoute && ['GET', 'POST'].includes(request.method)) {
        const response = await forwardIdentity(request, env, url);
        if (request.method === 'POST' && response.ok && /^\/api\/native\/auth\/native-users\/[A-Za-z0-9_-]{1,160}$/.test(url.pathname)) await syncReplacementAccount(env, response.clone());
        return secure(response);
      }
      const iamUsersCreate = url.pathname === '/api/native/iam/users';
      const iamResetPassword = url.pathname.match(/^\/api\/native\/iam\/users\/([A-Za-z0-9_-]{1,160})\/reset-password$/);
      if (request.method === 'POST' && (iamUsersCreate || iamResetPassword)) {
        if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const declared = Number(request.headers.get('content-length') || 0);
        if (Number.isFinite(declared) && declared > MAX_IDENTITY_BODY_BYTES) failure('Identity request is too large', 413);
        const rawBody = await request.text();
        if (new TextEncoder().encode(rawBody).byteLength > MAX_IDENTITY_BODY_BYTES) failure('Identity request is too large', 413);
        const headers = new Headers(request.headers);
        headers.delete('host');
        headers.set('x-avatar-edge-authorization', env.NATIVE_EDGE_SHARED_SECRET);
        headers.set('x-avatar-public-origin', url.origin);
        const doPath = iamUsersCreate ? '/identity/native-users' : `/identity/native-users/${iamResetPassword[1]}/reset-password`;
        return secure(await identityStub(env).fetch(new Request(`https://avatar.internal${doPath}`, { method: 'POST', headers, body: rawBody })));
      }
      if (request.method === 'GET' && IAM_GLOBAL_READ_ROUTES[url.pathname]) {
        if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const { kind, capability } = IAM_GLOBAL_READ_ROUTES[url.pathname];
        const headers = new Headers({ 'content-type': 'application/json', 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET });
        const sessionCookie = request.headers.get('cookie');
        if (sessionCookie) headers.set('cookie', sessionCookie);
        const query = kind === 'auditLogs' ? Object.fromEntries(url.searchParams) : undefined;
        const response = await identityStub(env).fetch(new Request('https://avatar.internal/identity/iam/read', { method: 'POST', headers, body: JSON.stringify({ kind, capability, query }) }));
        return secure(response);
      }
      const chatAttachmentDownloadPath = /^\/api\/chat\/attachments\/\d+$/.test(url.pathname);
      const isChatMultipartWrite = request.method === 'POST' && (request.headers.get('content-type') || '').startsWith('multipart/form-data') && (/^\/api\/chat\/conversations\/\d+\/messages$/.test(url.pathname) || /^\/api\/chat\/conversations\/\d+\/payment$/.test(url.pathname));
      if (isChatMultipartWrite || (request.method === 'GET' && chatAttachmentDownloadPath)) {
        if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const headers = new Headers(request.headers);
        headers.delete('host');
        headers.set('x-avatar-edge-authorization', env.NATIVE_EDGE_SHARED_SECRET);
        headers.set('x-avatar-public-origin', url.origin);
        let rawBody;
        if (isChatMultipartWrite) {
          const MAX_CHAT_PHOTO_BODY_BYTES = 16 * 1024 * 1024;
          const declared = Number(request.headers.get('content-length') || 0);
          if (Number.isFinite(declared) && declared > MAX_CHAT_PHOTO_BODY_BYTES) failure('Chat attachment is too large', 413);
          rawBody = await request.arrayBuffer();
          if (rawBody.byteLength > MAX_CHAT_PHOTO_BODY_BYTES) failure('Chat attachment is too large', 413);
        }
        const response = await identityStub(env).fetch(new Request(`https://avatar.internal${url.pathname}${url.search}`, { method: request.method, headers, body: rawBody }));
        return secure(response);
      }
      if (request.method === 'POST' && PRICING_IMPORT_PATHS.has(url.pathname)) {
        if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const headers = new Headers(request.headers);
        headers.delete('host');
        headers.set('x-avatar-edge-authorization', env.NATIVE_EDGE_SHARED_SECRET);
        headers.set('x-avatar-public-origin', url.origin);
        const declared = Number(request.headers.get('content-length') || 0);
        if (Number.isFinite(declared) && declared > MAX_PRICING_IMPORT_BODY_BYTES) failure(`Import request is larger than the ${(MAX_PRICING_IMPORT_BODY_BYTES / 1024 / 1024).toFixed(2)}MB limit.`, 413);
        const rawBody = await request.text();
        if (new TextEncoder().encode(rawBody).byteLength > MAX_PRICING_IMPORT_BODY_BYTES) failure(`Import request is larger than the ${(MAX_PRICING_IMPORT_BODY_BYTES / 1024 / 1024).toFixed(2)}MB limit.`, 413);
        const response = await identityStub(env).fetch(new Request(`https://avatar.internal${url.pathname}${url.search}`, { method: request.method, headers, body: rawBody }));
        return secure(response);
      }
      if ((request.method === 'GET' && (isChatReadPath(url.pathname) || PRICING_METADATA_PATHS.has(url.pathname) || PRICING_WAREHOUSE_PATHS.has(url.pathname) || ACCOUNT_CONFIRMATION_METADATA_PATHS.has(url.pathname))) || (request.method === 'POST' && (isChatWritePath(url.pathname) || isIamWritePath(url.pathname) || PRICING_METADATA_PATHS.has(url.pathname) || PRICING_WAREHOUSE_PATHS.has(url.pathname) || ACCOUNT_CONFIRMATION_METADATA_PATHS.has(url.pathname) || url.pathname === '/api/product-intelligence/seed-brand-rules'))) {
        if (!identityPreviewEnabled(env)) failure('Cloud-native identity preview is not enabled', 503);
        if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) failure('Identity service is not configured', 503);
        const headers = new Headers(request.headers);
        headers.delete('host');
        headers.set('x-avatar-edge-authorization', env.NATIVE_EDGE_SHARED_SECRET);
        headers.set('x-avatar-public-origin', url.origin);
        let rawBody;
        if (request.method === 'POST') {
          const declared = Number(request.headers.get('content-length') || 0);
          if (Number.isFinite(declared) && declared > MAX_IDENTITY_BODY_BYTES) failure('Chat request is too large', 413);
          rawBody = await request.text();
          if (new TextEncoder().encode(rawBody).byteLength > MAX_IDENTITY_BODY_BYTES) failure('Chat request is too large', 413);
        }
        const response = await identityStub(env).fetch(new Request(`https://avatar.internal${url.pathname}${url.search}`, { method: request.method, headers, body: rawBody }));
        return secure(response);
      }
      if (['GET', 'HEAD'].includes(request.method) && !url.pathname.startsWith('/api/')) {
        if (!env.ASSETS) failure('Cloud app assets are not configured', 503);
        return secure(await env.ASSETS.fetch(request));
      }
      return json({ ok: false, error: 'Not found' }, 404);
    } catch (error) {
      return json({ ok: false, error: String(error?.message || error) }, Number(error?.status) || 400);
    }
  },
};
