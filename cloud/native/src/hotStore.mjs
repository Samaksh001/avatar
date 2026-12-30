import { DurableObject } from 'cloudflare:workers';
import { buildWarehouseFromDb } from '../../../server/lib/warehouseCore.mjs';
import * as Reports from '../../../server/lib/reports.mjs';
import * as HierarchyBuilder from '../../../server/lib/hierarchyBuilder.mjs';
import { fuzzyIncludes, normName, round2 } from '../../../server/lib/util.mjs';
import { isSaleLine } from '../../../server/lib/salesValue.mjs';
import { rankStockSearch } from '../../../server/lib/stockSearch.mjs';
import { DEFAULT_RETAILER_SCORE_WEIGHTS, HIGH_OUTSTANDING, INACTIVE_RISK_DAYS, buildRetailerIndex, publicRetailerRow, withRetailerScores } from '../../../server/lib/retailer360FactsCore.mjs';
import * as RetailerStore from '../../../server/lib/retailerStore.mjs';
import { constantTimeEqual, safeSegment } from '../../shared/bridgeProtocol.mjs';
import { createDoSqliteCompat } from '../../shared/doSqliteCompat.mjs';
import { HOT_SCHEMA_FINGERPRINT, HOT_SCHEMA_VERSION, HOT_TABLE_COLUMNS, HOT_TABLES } from './hotSchema.mjs';
import { APPLICATION_METADATA_TABLE_COLUMNS, COMPANY_SCOPED_APPLICATION_METADATA_TABLES } from './applicationMetadataSchema.mjs';
import { sha256Hex } from '../../shared/syncSha256.mjs';
import * as ProductIntelligence from './productIntelligenceAdapter.mjs';
import { CLASS_MAP, dashboardOptions, parseFilters, parseRange, reportOptions } from './analyticsContract.mjs';
import { buildApprovedArchiveLifecyclePlan, buildPlanOnlyLifecyclePlan, nextPlanOnlyReviewAt, utcLifecycleDate } from './lifecyclePlanner.mjs';
import { stableSha256 } from './canonicalJson.mjs';
import { createWorkerHistoricalParquetCodec } from './parquetWorkerCodec.mjs';
import { dashboardComparisonRange, queryDashboardFromDb } from './dashboardSql.mjs';
import { createGroupedReportWarehouseFromDb, groupedReportComparisonRange, queryGroupedReportFromDb } from './groupedReportSql.mjs';
import { activateHistoricalPartition, readActiveHistoricalPartition, readActiveHistoricalPointer, uploadAndVerifyHistoricalPartition } from './historicalArchiveStore.mjs';
import { assertColdReadModelComplete, coldBoundaryDate, coldItemFacts, coldLatestItemSales, coldLatestSaleDates, coldReadModelNeedsSync, coldReportWarehouse, coldVoucherFacts, ensureColdReadModelSchema, syncColdReadModel } from './historicalReadModel.mjs';
import { HISTORICAL_REPORT_ITEM_FIELDS, HISTORICAL_REPORT_ITEMS_FAMILY, HISTORICAL_REPORT_SCHEMA_VERSION, HISTORICAL_REPORT_VOUCHER_FIELDS, HISTORICAL_REPORT_VOUCHERS_FAMILY, projectHistoricalGroupedReportPeriod, readHistoricalGroupedReportWarehouse } from './historicalGroupedReport.mjs';
import { stagePartition } from './lifecyclePolicy.mjs';
import { queryCustomerOperationsRead, queryCustomerOperationsWrite, createComplaintAttachmentWithFile, getComplaintAttachmentForDownload, createReplacementAttachmentWithFile, getReplacementAttachmentForDownload } from './customerOperationsAdapter.mjs';
import { readServiceMe, readServiceState, importServiceLegacy, listServiceLegacyUsers } from './serviceMobileAdapter.mjs';
import { ensureMobileSyncSchema, processMobileSyncBatch, ledgerGet, ledgerPutOnce, readReplacementBundles, applyReplacementAccountChange, ensureBundleOwnerSchema, replacementOwnerLookups } from './mobileSyncAdapter.mjs';
import { queryDispatchShortageRead, queryDispatchShortageWrite } from './dispatchShortageAdapter.mjs';
import { queryCreditControlRead, queryCreditControlWrite } from './creditControlAdapter.mjs';
import { withIamCrossDoBridge, callIdentity, callIdentityRaw } from './iamCrossDoBridge.mjs';
import { registerPublicId } from './publicIdRegistry.mjs';
import { encodeShardId, shardIdForCompany } from './shardIdCodec.mjs';
import { actorHasAnyCapability, actorHasCapability, actorSalesmanGroups, resolveLegacyActor } from './legacyPermissionBridge.mjs';
import { queryCollectionsRead, queryCollectionsWrite } from './collectionsAdapter.mjs';
import { querySchemeRead, querySchemeWrite, createNoticeWithFile, getNoticeForFileDownload } from './schemeAdapter.mjs';
import { putFile, getFile, deleteFile } from './fileStore.mjs';
import { queryDataQualityRead } from './dataQualityAdapter.mjs';
import { getItemPriceAtLevelFromWarehouse } from '../../../server/lib/pricing/retailerPricingCore.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import * as OrderLink from '../../../server/lib/orderLink.mjs';
import * as Perm from '../../../server/lib/permissions.mjs';
import * as Assignment from '../../../server/lib/retailerAssignment.mjs';
import { isSalesmanScopedRead } from './salesmanScope.mjs';
import { companyAliases, currentCompany } from './companyAliases.mjs';
import { initialize as initializeCustomerOperations, nextReference as nextOperationsReference } from '../../../server/lib/customerOperationsStore.mjs';
import { computeStatementSync, generateSnapshotPdf } from '../../../server/lib/account-confirmation/statementSnapshotCore.mjs';
import { queryAiQueryPlanRead, queryAiQueryPlanWrite, queryAiQueryPlanReportSync } from './aiQueryPlanAdapter.mjs';
import { queryAiCommandCentreRead, queryAiCommandCentreReportSync, queryAiCommandCentreAskDeterministicSync, queryAiCommandCentreExplainDeterministicSync } from './aiCommandCentreAdapter.mjs';
import { queryAiOrderWriterRead, queryAiOrderWriterWrite } from './aiOrderWriterAdapter.mjs';
import { queryWhatsAppRead, queryWhatsAppWrite } from './whatsappAdapter.mjs';
import { ingestWhatsAppEvent, approveOrderDraftCore as approveWaOrderDraftCore, rejectOrderDraftCore as rejectWaOrderDraftCore, correctOrderDraftLineCore as correctWaOrderDraftLineCore } from './whatsappIngestAdapter.mjs';
import { queryOrderDraftRead, queryOrderDraftWrite } from './orderDraftsAdapter.mjs';
import { ensureOrderDraftSchema } from '../../../server/lib/orderDraftCore.mjs';
import { ensureSchema as ensureWhatsAppSchema } from '../../../server/lib/whatsappStore.mjs';
import { queryGeoRead, queryGeoStoreRead, queryGeoStoreWrite } from './geoReadAdapter.mjs';
import { queryMarketIntelligenceRead, queryMarketIntelligenceOverridesRead, queryMarketIntelligenceOverridesWrite } from './marketIntelligenceReadAdapter.mjs';
import { queryProductStrategyRead, queryProductStrategyWrite } from './productStrategyAdapter.mjs';
import { queryAdvancedAnalyticsRead } from './advancedAnalyticsAdapter.mjs';
import { querySelfServiceRead, querySelfServiceWrite } from './selfServiceAdapter.mjs';
import { querySearchRead } from './searchAdapter.mjs';
import { queryComparativeWrite } from './comparativeAdapter.mjs';
import { querySalesTargetRead, querySalesTargetWrite } from './salesTargetsAdapter.mjs';
import { queryAdvertisementRead, queryAdvertisementWrite } from './advertisementAdapter.mjs';
import { queryOrderRead, queryOrderWrite } from './orderManagementAdapter.mjs';
import { queryRetailersRead, queryRetailersWrite, IDENTITY_OWNED_RETAILERS_WRITE_PATHS, IDENTITY_OWNED_RETAILERS_READ_PATHS, isFormulaExportReportPath, queryFormulaExportReportSync, isFormulaHistoryExportReportPath, queryFormulaHistoryExportReportSync } from './retailersAdapter.mjs';
import { buildExportWorkbook, buildHistoryWorkbook } from '../../../server/lib/formulaExportWorkbook.mjs';
import { queryRetailerAssignmentRead, queryRetailerAssignmentWrite } from './retailerAssignmentAdapter.mjs';
import { querySalesmanMobileBootstrap } from './salesmanMobileAdapter.mjs';
import { queryAccountConfirmationRead, queryAccountConfirmationWrite, looksLikeAllowedAttachmentBytes, BAD_ATTACHMENT_FILE_TYPE_ERROR, createDisputeAttachmentWithFile, getAttachmentForStaffDownloadRecord, createAccountConfirmationSnapshot, getSnapshotForPdfDownload, gatherSnapshotForVerify, finishSnapshotVerify, gatherEvidenceBundle, finishEvidenceBundle } from './accountConfirmationAdapter.mjs';
import { prepareCampaignLaunch, campaignLaunchInviteStep, campaignLogCommunication as campaignLogCommunicationStep, finalizeCampaignLaunchBatch, prepareDueReminders, reminderReissueStep, reminderLogStep } from './campaignLaunchAdapter.mjs';
import {
  invitationSummaryCloud, gatherOtpRequest, finalizeOtpRequest, gatherOtpVerify, finalizeOtpVerify,
  getStatementForSessionCloud, getTermsForSessionCloud, submitFullConfirmationCloud, submitPartialConfirmationCloud,
  createDisputeAttachmentAsRetailer, getAttachmentForRetailerDownloadRecord,
  phoneLookupCloud, phoneSelectCloud,
  TOKEN_KIND as PUBLIC_TOKEN_KIND, SESSION_KIND as PUBLIC_SESSION_KIND,
} from './publicPortalAdapter.mjs';
import { querySyncQueueRead, querySyncQueueWrite } from './syncQueueAdapter.mjs';
import { queryProductIntelligenceWriteRead, queryProductIntelligenceWrite, isProductIntelligenceIdentityWritePath, queryProductIntelligenceCombined, applyBrandRulesToUnknown } from './productIntelligenceWriteAdapter.mjs';
import { queryFieldForceRead, queryFieldForceWrite, getVisitPhotoRecord } from './fieldForceAdapter.mjs';
import { queryTaskRead, queryTaskWrite } from './taskAdapter.mjs';
import { queryPrestigeRead, queryPrestigeWrite } from './prestigeAdapter.mjs';
import { queryFormulaRead, queryFormulaWrite } from './formulaAdapter.mjs';
import { queryProductTaskRead, queryProductTaskWrite } from './productTaskAdapter.mjs';
import { queryPointsRead } from './pointsAdapter.mjs';
import { queryGiftRead, queryGiftWrite } from './giftsAdapter.mjs';
import { queryAuditRead } from './auditAdapter.mjs';

const DEFAULT_TERMS_CONTENT = `By submitting this confirmation, I confirm the balance shown in the statement referenced above, as of the date shown, except for any disputes I have expressly identified in this same submission.

I confirm that:
1. I have reviewed the transaction details listed in this statement.
2. I am authorized to confirm this statement on behalf of the business named in it, in the capacity I have declared below.
3. Where I have identified specific disputed items in this submission, my confirmation applies only to the remaining, undisputed balance -- it does not extend to the disputed items, which remain open for review.
4. This confirmation is a record of the balance as understood by both parties as of the statement date. It does not itself constitute a payment, a waiver of any other right, or an admission beyond the amount expressly confirmed here.
5. I understand that Avatar will retain a record of this confirmation -- including the statement, my response, and technical details of this submission such as the time and device used -- for accounting and dispute-resolution purposes, consistent with applicable data protection law.

This confirmation does not affect any statutory rights either party may have under applicable law.`;
const MAX_CHUNK_ROWS = 5_000;
const MAX_MANIFEST_CHUNKS = 20_000;
const PLAN_ONLY_MINIMUM_CAPACITY_BYTES = 1024 * 1024;
const PLAN_ONLY_CONSERVATIVE_BYTES_PER_STORED_ROW = 4096;
const HASH = /^[a-f0-9]{64}$/i;
const ARCHIVE_RUNTIME_MODE = 'owner-approved-automatic';
const CLOSED_PERIOD_CONFIRMATION = 'confirm-closed-periods-for-r2-archive';
const RUN_ARCHIVE_CONFIRMATION = 'run-one-approved-r2-archive';
const MAX_CLOSED_PERIODS_PER_REQUEST = 24;
const MONTH = /^\d{6}$/;
const quote = (identifier) => `"${String(identifier).replaceAll('"', '""')}"`;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

const REPLACEMENT_SCOPED_READS = Object.freeze({
  '/api/customer-operations/replacements': 'case',
  '/api/customer-operations/replacement-bundles': 'bundle',
  '/api/customer-operations/replacement-follow-ups': 'bundle',
});
const OPERATIONS_COPY_TABLES = ['replacement_cases', 'replacement_events', 'replacement_attachments', 'replacement_bundles', 'replacement_bundle_events', 'replacement_bundle_items', 'replacement_bundle_follow_ups'];
const KEEP_WARM_MS = 30 * 60 * 1000;
const KEEP_WARM_TICK_MS = 50 * 1000;
const LIFECYCLE_REVIEW_KEY = 'lifecycle-review-at';
const READ_CACHE_TTL_MS = 30 * 60 * 1000;
const READ_CACHE_MAX_BODY_CHARS = 2_500_000;
const READ_CACHE_MAX_TOTAL_CHARS = 6_000_000;
const READ_CACHE_PATHS = new Set([
  '/api/retailers/overview',
  '/api/retailers',
  '/api/sales-targets',
  '/api/product-strategy/salesman-execution',
  '/api/product-strategy/report',
  '/api/credit-control/overview',
  '/api/dispatch/overview',
  '/api/customer-operations/overview',
  '/api/geo-distribution/territories',
  '/api/salesman-distribution/overview',
  '/api/notifications',
  '/analytics/report',
  '/analytics/dashboard',
]);

function readCacheKey(request, url) {
  if (request.method !== 'GET' || !READ_CACHE_PATHS.has(url.pathname)) return null;
  const params = [...url.searchParams.entries()].sort(([a, b], [c, d]) => a.localeCompare(c) || b.localeCompare(d));
  const who = ['x-avatar-user-id', 'x-avatar-user-role', 'x-avatar-user-email'].map((header) => request.headers.get(header) || '');
  return JSON.stringify([...who, url.pathname, params]);
}
const COMPANY_DATA_OPERATIONS_PATHS = new Set(['/api/customer-operations/ledger-candidates', '/api/customer-operations/avatar-product-candidates']);
const isUserTraffic = (url) => (url.pathname.startsWith('/api/') && !(url.pathname.startsWith('/api/customer-operations/') && !COMPANY_DATA_OPERATIONS_PATHS.has(url.pathname))) || url.pathname.startsWith('/analytics/');
const nowIso = () => new Date().toISOString();

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function bounded(value, label, maximum) {
  const text = String(value || '').trim();
  if (!text || text.length > maximum) fail(`Invalid ${label}`);
  return text;
}

function tableName(value) {
  const table = String(value || '');
  if (!HOT_TABLES.includes(table)) fail('Table is not eligible for hot sync');
  return table;
}

function syncId(value) {
  return safeSegment(value, 'sync id');
}

const AUTOMATIC_SYNC_PREFIX = 'auto-';
const STALE_AUTOMATIC_RECEIVING_MS = 30 * 60 * 1000;

function scalar(value, label) {
  if (value === null || typeof value === 'string' || typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 1 : 0;
  fail(`Invalid scalar value in ${label}`);
}

function dataTable(table) { return `_hot_data_${table}`; }
function archiveRuntimeEnabled(env) { return env.NATIVE_ARCHIVE_MODE === ARCHIVE_RUNTIME_MODE; }
function archivePeriod(value) {
  const result = String(value || '').trim();
  const month = Number(result.slice(4, 6));
  if (!MONTH.test(result) || month < 1 || month > 12) fail('Archive period must use YYYYMM');
  return result;
}
function archiveActor(value) { return bounded(value, 'closed-period confirmer', 160); }
function archiveReason(value) { return bounded(value, 'closed-period reason', 500); }
function zeroR2Operations() { return { classA: 0, classB: 0, list: 0, delete: 0 }; }
function priorDay(dateValue) {
  const value = String(dateValue || '');
  const date = new Date(Date.UTC(Number(value.slice(0, 4)), Number(value.slice(4, 6)) - 1, Number(value.slice(6, 8))));
  date.setUTCDate(date.getUTCDate() - 1);
  return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, '0')}${String(date.getUTCDate()).padStart(2, '0')}`;
}
function periodsInRange(range) {
  const periods = [];
  let year = Number(range.from.slice(0, 4));
  let month = Number(range.from.slice(4, 6));
  const end = range.to.slice(0, 6);
  while (true) {
    const period = `${year}${String(month).padStart(2, '0')}`;
    periods.push(period);
    if (period === end) return periods;
    month += 1;
    if (month === 13) { month = 1; year += 1; }
    if (periods.length > 24) fail('Historical report exceeds 24 monthly partitions', 413);
  }
}

function queryPriceLevelsRead({ warehouse, url }) {
  if (url.pathname !== '/api/price-levels') return undefined;
  if (!warehouse) return { rows: [] };
  return { rows: (warehouse.priceLevelNames || []).map((name) => ({ name, firm: warehouse.firm })) };
}
function queryPriceLevelsRatesWrite({ warehouse, body }) {
  const { itemNames, priceLevel } = body || {};
  const names = Array.isArray(itemNames) ? itemNames.slice(0, 500) : [];
  const rates = {};
  if (!warehouse) { for (const name of names) rates[name] = null; return { rates }; }
  withScopedWarehouse(warehouse, () => {
    for (const name of names) {
      const entry = getItemPriceAtLevelFromWarehouse(warehouse.firm, { itemName: name, priceLevel });
      rates[name] = entry ? entry.rate : null;
    }
  });
  return { rates };
}

export class AvatarCompanyHotStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.db = createDoSqliteCompat(ctx.storage);
    this.warehouseCache = null;
    this.metadata = null;
    this.readCache = new Map();
    this.readCacheChars = 0;
    this.lastUserRequestAt = 0;
    this.keepWarmArmed = false;
  }

  recentlyUsed(now = Date.now()) {
    return this.lastUserRequestAt > 0 && now - this.lastUserRequestAt < KEEP_WARM_MS;
  }

  noteUserActivity() {
    this.lastUserRequestAt = Date.now();
    if (!this.keepWarmArmed) {
      this.keepWarmArmed = true;
      this.ctx.waitUntil(this.armAlarm().catch((error) => { this.keepWarmArmed = false; console.error('Keep-warm alarm failed', error); }));
    }
  }

  async armAlarm() {
    const now = Date.now();
    let reviewAt = await this.ctx.storage.get(LIFECYCLE_REVIEW_KEY);
    if (!reviewAt) {
      const existing = await this.ctx.storage.getAlarm();
      reviewAt = existing && existing > now + KEEP_WARM_TICK_MS ? existing : nextPlanOnlyReviewAt(now);
      await this.ctx.storage.put(LIFECYCLE_REVIEW_KEY, reviewAt);
    }
    await this.ctx.storage.setAlarm(this.recentlyUsed(now) ? Math.min(reviewAt, now + KEEP_WARM_TICK_MS) : reviewAt);
  }

  clearReadCache() {
    this.readCache.clear();
    this.readCacheChars = 0;
    this.retailerStateCache = null;
  }

  rememberRead(key, response, body) {
    if (response.status !== 200 || body.length > READ_CACHE_MAX_BODY_CHARS) return;
    const previous = this.readCache.get(key);
    if (previous) { this.readCacheChars -= previous.body.length; this.readCache.delete(key); }
    while (this.readCache.size && this.readCacheChars + body.length > READ_CACHE_MAX_TOTAL_CHARS) {
      const [oldestKey, oldest] = this.readCache.entries().next().value;
      this.readCache.delete(oldestKey);
      this.readCacheChars -= oldest.body.length;
    }
    this.readCache.set(key, { body, status: response.status, contentType: response.headers.get('content-type') || 'application/json; charset=utf-8', syncId: this.getMetadata()?.activeSyncId || null, expiresAt: Date.now() + READ_CACHE_TTL_MS });
    this.readCacheChars += body.length;
  }

  cachedRead(key) {
    const hit = this.readCache.get(key);
    if (!hit) return null;
    if (hit.expiresAt <= Date.now() || hit.syncId !== (this.getMetadata()?.activeSyncId || null)) {
      this.readCache.delete(key);
      this.readCacheChars -= hit.body.length;
      return null;
    }
    return new Response(hit.body, { status: hit.status, headers: { 'content-type': hit.contentType, 'cache-control': 'no-store', 'x-avatar-read-cache': 'hit' } });
  }

  assertEdge(request) {
    if (!this.env.NATIVE_EDGE_SHARED_SECRET || !constantTimeEqual(request.headers.get('x-avatar-edge-authorization'), this.env.NATIVE_EDGE_SHARED_SECRET)) {
      fail('Internal authorization failed', 401);
    }
  }

  ensureSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS _hot_metadata (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        company_id TEXT NOT NULL,
        company_name TEXT NOT NULL,
        active_sync_id TEXT,
        schema_version TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS _hot_sync_runs (
        sync_id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        requested_company_name TEXT,
        source_schema_fingerprint TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        completed_at TEXT,
        manifest_hash TEXT
      );
      CREATE TABLE IF NOT EXISTS _hot_sync_chunks (
        sync_id TEXT NOT NULL,
        table_name TEXT NOT NULL,
        chunk_index INTEGER NOT NULL,
        row_count INTEGER NOT NULL,
        chunk_hash TEXT NOT NULL,
        PRIMARY KEY (sync_id, table_name, chunk_index)
      );
      CREATE TABLE IF NOT EXISTS _hot_period_counts (
        sync_id TEXT NOT NULL,
        data_family TEXT NOT NULL,
        period TEXT NOT NULL,
        row_count INTEGER NOT NULL,
        PRIMARY KEY (sync_id, data_family, period)
      );
      CREATE TABLE IF NOT EXISTS _hot_replay_nonces (
        nonce TEXT PRIMARY KEY,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS _hot_lifecycle_plans (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        plan_hash TEXT NOT NULL,
        plan_json TEXT NOT NULL,
        source TEXT NOT NULL,
        planned_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS _hot_closed_periods (
        period TEXT PRIMARY KEY,
        confirmed_by TEXT NOT NULL,
        confirmation_reason TEXT NOT NULL,
        confirmed_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS _hot_historical_archives (
        data_family TEXT NOT NULL,
        period TEXT NOT NULL,
        source_sync_id TEXT NOT NULL,
        status TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        object_key TEXT NOT NULL,
        version INTEGER NOT NULL,
        row_count INTEGER NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (data_family, period)
      );
    `);
    ensureColdReadModelSchema(this.db);
    const syncRunColumns = new Set(this.db.prepare('PRAGMA table_info(_hot_sync_runs)').all().map((column) => column.name));
    if (!syncRunColumns.has('requested_company_name')) this.db.exec('ALTER TABLE _hot_sync_runs ADD COLUMN requested_company_name TEXT');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS retailer_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm TEXT NOT NULL,
        ledger_name TEXT NOT NULL,
        owner_name TEXT,
        secondary_mobile TEXT,
        email TEXT,
        importance_level TEXT DEFAULT 'Normal',
        credit_behavior TEXT DEFAULT 'Unknown',
        birthday TEXT,
        anniversary TEXT,
        shop_opening_date TEXT,
        competitor_brands TEXT,
        gps_latitude REAL,
        gps_longitude REAL,
        gps_source TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(firm, ledger_name)
      );
      CREATE INDEX IF NOT EXISTS idx_rp_firm ON retailer_profiles(firm, ledger_name);
      CREATE TABLE IF NOT EXISTS retailer_notes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm TEXT NOT NULL,
        ledger_name TEXT NOT NULL,
        note TEXT NOT NULL,
        author TEXT DEFAULT 'admin',
        pinned INTEGER DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_rn_led ON retailer_notes(firm, ledger_name);
      CREATE TABLE IF NOT EXISTS retailer_tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm TEXT NOT NULL,
        ledger_name TEXT NOT NULL,
        tag TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(firm, ledger_name, tag)
      );
      CREATE INDEX IF NOT EXISTS idx_rt_led ON retailer_tags(firm, ledger_name);
      CREATE TABLE IF NOT EXISTS retailer_activity_timeline (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm TEXT NOT NULL,
        ledger_name TEXT NOT NULL,
        event_date TEXT NOT NULL,
        module TEXT NOT NULL,
        action TEXT NOT NULL,
        amount REAL,
        quantity REAL,
        status TEXT,
        note TEXT,
        author TEXT DEFAULT 'admin',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_rat_led ON retailer_activity_timeline(firm, ledger_name);
      CREATE TABLE IF NOT EXISTS retailer_score_overrides (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm TEXT NOT NULL,
        ledger_name TEXT NOT NULL,
        risk_score_override REAL,
        opportunity_score_override REAL,
        credit_limit REAL,
        prestige_score_override REAL,
        note TEXT,
        author TEXT DEFAULT 'admin',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(firm, ledger_name)
      );
      CREATE INDEX IF NOT EXISTS idx_rso_led ON retailer_score_overrides(firm, ledger_name);
      CREATE TABLE IF NOT EXISTS product_intelligence (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_key TEXT NOT NULL,
        firm TEXT NOT NULL,
        tally_name TEXT NOT NULL,
        display_name TEXT,
        sku TEXT,
        classification TEXT NOT NULL DEFAULT 'Unknown',
        push_priority TEXT DEFAULT 'Normal',
        complaint_risk INTEGER DEFAULT 0,
        cost_issue_reason TEXT,
        product_issue_reason TEXT,
        complaint_reason TEXT,
        selling_markets TEXT DEFAULT '[]',
        weak_markets TEXT DEFAULT '[]',
        avoid_markets TEXT DEFAULT '[]',
        admin_notes TEXT,
        updated_by TEXT DEFAULT 'admin',
        updated_at TEXT,
        UNIQUE(item_key, firm)
      );
      CREATE INDEX IF NOT EXISTS idx_pi_firm ON product_intelligence(firm);
      CREATE INDEX IF NOT EXISTS idx_pi_class ON product_intelligence(classification);
      CREATE TABLE IF NOT EXISTS product_statuses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_key TEXT NOT NULL,
        firm TEXT NOT NULL,
        status TEXT NOT NULL,
        UNIQUE(item_key, firm, status)
      );
      CREATE INDEX IF NOT EXISTS idx_ps_item ON product_statuses(item_key, firm);
      CREATE TABLE IF NOT EXISTS product_aliases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_key TEXT NOT NULL,
        firm TEXT NOT NULL,
        alias TEXT NOT NULL,
        UNIQUE(item_key, firm, alias)
      );
      CREATE TABLE IF NOT EXISTS product_status_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_key TEXT NOT NULL,
        firm TEXT NOT NULL,
        change_type TEXT NOT NULL,
        old_value TEXT,
        new_value TEXT,
        changed_by TEXT DEFAULT 'admin',
        changed_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ph_item ON product_status_history(item_key, firm);
      CREATE TABLE IF NOT EXISTS manual_reviews (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        item_key TEXT NOT NULL UNIQUE,
        firm TEXT NOT NULL,
        problem TEXT,
        suggested_action TEXT,
        manual_decision TEXT,
        decision_notes TEXT,
        reviewed_by TEXT DEFAULT 'admin',
        reviewed_at TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS retailer_salesman_mappings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm TEXT NOT NULL,
        retailer_ledger_name TEXT NOT NULL,
        assigned_salesman_user_id INTEGER,
        assigned_senior_salesman_user_id INTEGER,
        source TEXT NOT NULL DEFAULT 'unknown',
        confidence TEXT,
        updated_at TEXT NOT NULL,
        UNIQUE(firm, retailer_ledger_name)
      );
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS account_confirmation_terms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        version TEXT NOT NULL,
        language TEXT NOT NULL DEFAULT 'en',
        content TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        effective_date TEXT,
        expiry_date TEXT,
        approved_by TEXT,
        legal_review_status TEXT NOT NULL DEFAULT 'unreviewed',
        active INTEGER DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS account_statement_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        statement_number TEXT NOT NULL UNIQUE,
        firm TEXT NOT NULL,
        retailer_ledger_name TEXT NOT NULL,
        retailer_id TEXT NOT NULL,
        period_start TEXT,
        period_end TEXT,
        cutoff_date TEXT NOT NULL,
        cutoff_time TEXT NOT NULL,
        source_sync_captured_at TEXT,
        source_sync_age_hours REAL,
        opening_balance_paise INTEGER NOT NULL,
        closing_balance_paise INTEGER NOT NULL,
        total_debit_paise INTEGER NOT NULL DEFAULT 0,
        total_credit_paise INTEGER NOT NULL DEFAULT 0,
        entry_count INTEGER NOT NULL DEFAULT 0,
        content_hash TEXT NOT NULL,
        pdf_path TEXT,
        pdf_hash TEXT,
        pdf_r2_key TEXT,
        generated_by TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        supersedes_id INTEGER,
        stale_override_reason TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_ass_retailer ON account_statement_snapshots(firm, retailer_ledger_name, generated_at);
      CREATE TABLE IF NOT EXISTS account_statement_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        snapshot_id INTEGER NOT NULL,
        seq INTEGER NOT NULL,
        entry_date TEXT NOT NULL,
        voucher_type TEXT,
        voucher_number TEXT,
        description TEXT,
        debit_paise INTEGER NOT NULL DEFAULT 0,
        credit_paise INTEGER NOT NULL DEFAULT 0,
        running_balance_paise INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ase_snapshot ON account_statement_entries(snapshot_id, seq);
      CREATE TABLE IF NOT EXISTS account_confirmation_campaigns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        firm TEXT NOT NULL,
        cutoff_date TEXT NOT NULL,
        filter_json TEXT,
        channel TEXT NOT NULL DEFAULT 'whatsapp',
        reminder_schedule_json TEXT,
        expiry_date TEXT,
        owner TEXT,
        status TEXT NOT NULL DEFAULT 'Draft',
        created_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS account_confirmation_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campaign_id INTEGER,
        firm TEXT NOT NULL,
        retailer_ledger_name TEXT NOT NULL,
        retailer_id TEXT NOT NULL,
        snapshot_id INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'Draft',
        invitation_token_hash TEXT,
        invitation_expires_at TEXT,
        phone_normalized TEXT,
        channel TEXT,
        sent_at TEXT,
        delivered_at TEXT,
        viewed_at TEXT,
        otp_verified_at TEXT,
        resolved_at TEXT,
        last_reminder_at TEXT,
        reminder_count INTEGER DEFAULT 0,
        assigned_accountant TEXT,
        priority TEXT DEFAULT 'Normal',
        created_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_acr_firm_status ON account_confirmation_requests(firm, status);
      CREATE INDEX IF NOT EXISTS idx_acr_retailer ON account_confirmation_requests(firm, retailer_ledger_name);
      CREATE TABLE IF NOT EXISTS account_otp_challenges (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER,
        phone_normalized TEXT NOT NULL,
        purpose TEXT NOT NULL,
        otp_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        resend_count INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL,
        verified_at TEXT,
        consumed INTEGER NOT NULL DEFAULT 0,
        provider_status TEXT,
        dev_mode_code TEXT,
        created_at TEXT NOT NULL,
        ip_address TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_aoc_phone ON account_otp_challenges(phone_normalized, created_at);
      CREATE TABLE IF NOT EXISTS account_portal_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL,
        session_token_hash TEXT NOT NULL UNIQUE,
        phone_normalized TEXT NOT NULL,
        retailer_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        ip_address TEXT,
        user_agent TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_aps_request ON account_portal_sessions(request_id);
      CREATE TABLE IF NOT EXISTS account_confirmation_acceptances (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL,
        snapshot_id INTEGER NOT NULL,
        response_type TEXT NOT NULL,
        confirmed_amount_paise INTEGER,
        disputed_amount_paise INTEGER,
        terms_id INTEGER NOT NULL,
        terms_content_hash TEXT NOT NULL,
        authorized_name TEXT NOT NULL,
        authorized_designation TEXT NOT NULL,
        authority_declaration TEXT,
        authorized_mobile TEXT,
        authorized_email TEXT,
        gstin_confirmation TEXT,
        ip_address TEXT,
        user_agent TEXT,
        device_id TEXT,
        accepted_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_aca_request ON account_confirmation_acceptances(request_id);
      CREATE TABLE IF NOT EXISTS account_confirmation_disputes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL,
        acceptance_id INTEGER,
        scope TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Open',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_acd_request ON account_confirmation_disputes(request_id);
      CREATE TABLE IF NOT EXISTS account_dispute_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        dispute_id INTEGER NOT NULL,
        entry_id INTEGER,
        category TEXT NOT NULL,
        disputed_amount_paise INTEGER,
        expected_amount_paise INTEGER,
        explanation TEXT,
        payment_date TEXT,
        payment_mode TEXT,
        reference TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_adi_dispute ON account_dispute_items(dispute_id);
      CREATE TABLE IF NOT EXISTS account_dispute_attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        dispute_id INTEGER NOT NULL,
        dispute_item_id INTEGER,
        original_file_name TEXT,
        stored_path TEXT NOT NULL,
        mime_type TEXT,
        size_bytes INTEGER,
        uploaded_by_type TEXT NOT NULL,
        uploaded_by TEXT,
        uploaded_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ada_dispute ON account_dispute_attachments(dispute_id);
      CREATE TABLE IF NOT EXISTS account_reconciliation_actions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER NOT NULL,
        dispute_id INTEGER,
        action TEXT NOT NULL,
        note TEXT,
        assigned_to TEXT,
        performed_by TEXT NOT NULL,
        performed_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_ara_request ON account_reconciliation_actions(request_id, performed_at);
      CREATE TABLE IF NOT EXISTS account_communication_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id INTEGER,
        channel TEXT NOT NULL,
        template TEXT,
        recipient TEXT,
        status TEXT NOT NULL,
        provider_message_id TEXT,
        error TEXT,
        sent_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_acl_request ON account_communication_logs(request_id);
      CREATE TABLE IF NOT EXISTS account_confirmation_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        stale_sync_threshold_hours INTEGER NOT NULL DEFAULT 72,
        otp_expiry_minutes INTEGER NOT NULL DEFAULT 5,
        otp_max_attempts INTEGER NOT NULL DEFAULT 5,
        otp_resend_cooldown_seconds INTEGER NOT NULL DEFAULT 60,
        otp_daily_phone_limit INTEGER NOT NULL DEFAULT 10,
        session_ttl_minutes INTEGER NOT NULL DEFAULT 30,
        invitation_ttl_days INTEGER NOT NULL DEFAULT 14,
        max_attachment_mb INTEGER NOT NULL DEFAULT 10,
        reminder_schedule_days TEXT NOT NULL DEFAULT '[3,7,14]',
        otp_whatsapp_enabled INTEGER NOT NULL DEFAULT 0,
        campaign_whatsapp_enabled INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT
      );
      CREATE TABLE IF NOT EXISTS account_confirmation_audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        prev_event_hash TEXT,
        event_hash TEXT NOT NULL,
        statement_id TEXT,
        actor_type TEXT NOT NULL,
        actor_id TEXT,
        action TEXT NOT NULL,
        metadata_json TEXT,
        source_ip TEXT,
        request_id TEXT,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_acae_statement ON account_confirmation_audit_events(statement_id, created_at);
    `);
    {
      const settingsRow = this.db.prepare('SELECT id FROM account_confirmation_settings WHERE id = 1').get();
      if (!settingsRow) this.db.prepare('INSERT INTO account_confirmation_settings (id, updated_at) VALUES (1, ?)').run(nowIso());
      const termsCount = this.db.prepare('SELECT COUNT(*) c FROM account_confirmation_terms').get().c;
      if (!termsCount) {
        const ts = nowIso();
        const contentHash = sha256Hex(DEFAULT_TERMS_CONTENT);
        this.db.prepare(`INSERT INTO account_confirmation_terms (title, version, language, content, content_hash, effective_date, expiry_date, approved_by, legal_review_status, active, created_at, updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run('Account Balance Confirmation -- Terms of Confirmation', 'v1-draft', 'en', DEFAULT_TERMS_CONTENT, contentHash, ts.slice(0, 10), null, null, 'unreviewed', 1, ts, ts);
      }
    }
    for (const table of HOT_TABLES) {
      const columns = HOT_TABLE_COLUMNS[table];
      const columnDefinitions = columns.map((column) => `${quote(column.name)} ${column.type}`).join(', ');
      const names = columns.map((column) => quote(column.name)).join(', ');
      this.db.exec(`CREATE TABLE IF NOT EXISTS ${quote(dataTable(table))} (sync_id TEXT NOT NULL, ${columnDefinitions});`);
      this.db.exec(`CREATE INDEX IF NOT EXISTS ${quote(`idx_${dataTable(table)}_sync`)} ON ${quote(dataTable(table))} (sync_id);`);
      this.db.exec(`CREATE VIEW IF NOT EXISTS ${quote(table)} AS SELECT ${names} FROM ${quote(dataTable(table))} WHERE sync_id = (SELECT active_sync_id FROM _hot_metadata WHERE singleton = 1);`);
    }
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_hot_vouchers_sync_date ON ${quote(dataTable('vouchers'))} (sync_id, voucher_date);`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_hot_vouchers_sync_type_date ON ${quote(dataTable('vouchers'))} (sync_id, voucher_type, voucher_date);`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_hot_items_sync_voucher ON ${quote(dataTable('voucher_items'))} (sync_id, voucher_id);`);
    this.db.exec(`CREATE INDEX IF NOT EXISTS idx_hot_items_sync_type_date ON ${quote(dataTable('voucher_items'))} (sync_id, voucher_type, voucher_date);`);
    ensureOrderDraftSchema(this.db);
    ensureWhatsAppSchema(this.db);
  }

  claimNonce(request) {
    const nonce = bounded(request.headers.get('x-avatar-nonce'), 'sync nonce', 160);
    const inserted = this.db.prepare('INSERT INTO _hot_replay_nonces (nonce, created_at) VALUES (?, ?) ON CONFLICT(nonce) DO NOTHING').run(nonce, nowIso());
    if (!inserted.changes) fail('Sync request replay detected', 409);
  }

  getMetadata() {
    if (!this.metadata) this.metadata = this.db.prepare('SELECT company_id AS companyId, company_name AS companyName, active_sync_id AS activeSyncId, schema_version AS schemaVersion FROM _hot_metadata WHERE singleton = 1').get() || null;
    return this.metadata;
  }

  ensureCompany({ companyId, companyName }) {
    const existing = this.getMetadata();
    if (existing && existing.companyId !== companyId) fail('Company Durable Object identity mismatch', 409);
    if (!existing) {
      this.db.prepare('INSERT INTO _hot_metadata (singleton, company_id, company_name, active_sync_id, schema_version, updated_at) VALUES (1, ?, ?, NULL, ?, ?)')
        .run(companyId, companyName, HOT_SCHEMA_VERSION, nowIso());
      this.metadata = { companyId, companyName, activeSyncId: null, schemaVersion: HOT_SCHEMA_VERSION };
    }
  }

  recordPeriodCounts(id, table, rows) {
    if (table !== 'vouchers' && table !== 'voucher_items') return;
    const dataFamily = table === 'vouchers' ? HISTORICAL_REPORT_VOUCHERS_FAMILY : HISTORICAL_REPORT_ITEMS_FAMILY;
    const counts = new Map();
    let parentDate;
    if (table === 'voucher_items') parentDate = this.db.prepare(`SELECT voucher_date AS voucherDate FROM ${quote(dataTable('vouchers'))} WHERE sync_id = ? AND id = ? LIMIT 1`);
    for (const row of rows) {
      if (table === 'vouchers' && (String(row.is_cancelled || '').toLowerCase() === 'yes' || String(row.is_optional || '').toLowerCase() === 'yes')) continue;
      let date = String(row.voucher_date || '');
      if (table === 'voucher_items' && !/^\d{8}$/.test(date) && row.voucher_id !== null && row.voucher_id !== undefined) {
        date = String(parentDate.get(id, row.voucher_id)?.voucherDate || '');
      }
      const period = date.slice(0, 6);
      if (!/^\d{8}$/.test(date) || !MONTH.test(period) || Number(period.slice(4, 6)) < 1 || Number(period.slice(4, 6)) > 12) continue;
      counts.set(period, (counts.get(period) || 0) + 1);
    }
    const upsert = this.db.prepare('INSERT INTO _hot_period_counts (sync_id, data_family, period, row_count) VALUES (?, ?, ?, ?) ON CONFLICT(sync_id, data_family, period) DO UPDATE SET row_count = row_count + excluded.row_count');
    for (const [period, count] of counts) upsert.run(id, dataFamily, period, count);
  }

  rekeyCreditControlFirmAliases({ aliases, canonicalFirm }) {
    const sources = [...new Set((aliases || []).map((value) => String(value || '').trim()))].filter((value) => value && value !== canonicalFirm);
    if (!sources.length) return;
    const tableExists = (table) => Boolean(this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
    const ordinaryTables = ['payment_holds', 'collection_promises', 'credit_audit_log', 'retailer_activity_timeline'];
    for (const source of sources) {
      for (const table of ordinaryTables) {
        if (tableExists(table)) this.db.prepare(`UPDATE ${quote(table)} SET firm = ? WHERE firm = ?`).run(canonicalFirm, source);
      }
      if (tableExists('collection_targets')) {
        const sourceTargets = this.db.prepare('SELECT year_month AS yearMonth, target_amount AS targetAmount, set_by AS setBy, updated_at AS updatedAt FROM collection_targets WHERE firm = ?').all(source);
        const targetForMonth = this.db.prepare('SELECT updated_at AS updatedAt FROM collection_targets WHERE firm = ? AND year_month = ?');
        const upsertTarget = this.db.prepare('INSERT INTO collection_targets (firm, year_month, target_amount, set_by, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(firm, year_month) DO UPDATE SET target_amount = excluded.target_amount, set_by = excluded.set_by, updated_at = excluded.updated_at');
        for (const row of sourceTargets) {
          const existing = targetForMonth.get(canonicalFirm, row.yearMonth);
          if (!existing || String(row.updatedAt || '') >= String(existing.updatedAt || '')) upsertTarget.run(canonicalFirm, row.yearMonth, row.targetAmount, row.setBy, row.updatedAt);
        }
        this.db.prepare('DELETE FROM collection_targets WHERE firm = ?').run(source);
      }
    }
  }

  async begin(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    const companyName = bounded(body.companyName, 'company name', 160);
    const id = syncId(body.syncId);
    const sourceSchemaFingerprint = String(body.sourceSchemaFingerprint || '');
    if (body.schemaVersion !== HOT_SCHEMA_VERSION || !HASH.test(sourceSchemaFingerprint)) fail('Unsupported normalized hot-sync schema');
    this.claimNonce(request);
    this.ensureCompany({ companyId, companyName });
    const existing = this.db.prepare('SELECT status, source_schema_fingerprint AS sourceSchemaFingerprint, requested_company_name AS requestedCompanyName FROM _hot_sync_runs WHERE sync_id = ?').get(id);
    if (existing) {
      if (existing.sourceSchemaFingerprint !== sourceSchemaFingerprint) fail('Sync id conflicts with a different schema fingerprint', 409);
      if (existing.requestedCompanyName && existing.requestedCompanyName !== companyName) fail('Sync id conflicts with a different company name', 409);
      return json({ ok: true, syncId: id, status: existing.status, idempotent: true, hotSchemaFingerprint: HOT_SCHEMA_FINGERPRINT });
    }
    this.abandonStaleAutomaticRuns();
    const receiving = this.db.prepare("SELECT sync_id AS syncId FROM _hot_sync_runs WHERE status = 'receiving' LIMIT 1").get();
    if (receiving) fail(`Another hot sync is already receiving: ${receiving.syncId}`, 409);
    this.db.prepare('INSERT INTO _hot_sync_runs (sync_id, company_id, requested_company_name, source_schema_fingerprint, status, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, companyId, companyName, sourceSchemaFingerprint.toLowerCase(), 'receiving', nowIso());
    return json({ ok: true, syncId: id, status: 'receiving', hotSchemaFingerprint: HOT_SCHEMA_FINGERPRINT });
  }

  async chunk(request) {
    const body = await request.json();
    const id = syncId(body.syncId);
    const table = tableName(body.table);
    const chunkIndex = Number(body.chunkIndex);
    const rows = body.rows;
    const chunkHash = String(body.chunkHash || '').toLowerCase();
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || !Array.isArray(rows) || rows.length < 1 || rows.length > MAX_CHUNK_ROWS || !HASH.test(chunkHash)) {
      fail('Invalid hot-sync chunk');
    }
    if (await stableSha256(rows) !== chunkHash) fail('Hot-sync chunk hash mismatch');
    this.claimNonce(request);
    const run = this.db.prepare('SELECT status FROM _hot_sync_runs WHERE sync_id = ?').get(id);
    if (!run) fail('Unknown hot sync', 404);
    if (run.status !== 'receiving') fail('Hot sync is not receiving chunks', 409);
    const existing = this.db.prepare('SELECT row_count AS rowCount, chunk_hash AS chunkHash FROM _hot_sync_chunks WHERE sync_id = ? AND table_name = ? AND chunk_index = ?').get(id, table, chunkIndex);
    if (existing) {
      if (existing.rowCount !== rows.length || existing.chunkHash !== chunkHash) fail('Hot-sync retry conflicts with stored chunk', 409);
      return json({ ok: true, syncId: id, table, chunkIndex, imported: 0, skipped: true, chunkHash });
    }
    const allowedColumns = new Set(HOT_TABLE_COLUMNS[table].map((column) => column.name));
    const columns = Object.keys(rows[0]);
    if (!columns.length || columns.some((column) => !allowedColumns.has(column))) fail('Hot-sync chunk has unsupported columns');
    if (rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== columns.length || columns.some((column) => !(column in row)))) {
      fail('Hot-sync chunk rows have inconsistent columns');
    }
    const statement = this.db.prepare(`INSERT INTO ${quote(dataTable(table))} (sync_id, ${columns.map(quote).join(', ')}) VALUES (${['?'].concat(columns.map(() => '?')).join(', ')})`);
    this.db.transaction(() => {
      for (const row of rows) statement.run(id, ...columns.map((column) => scalar(row[column], `${table}.${column}`)));
      this.recordPeriodCounts(id, table, rows);
      this.db.prepare('INSERT INTO _hot_sync_chunks (sync_id, table_name, chunk_index, row_count, chunk_hash) VALUES (?, ?, ?, ?, ?)')
        .run(id, table, chunkIndex, rows.length, chunkHash);
    })();
    return json({ ok: true, syncId: id, table, chunkIndex, imported: rows.length, chunkHash });
  }

  async commit(request) {
    const body = await request.json();
    const id = syncId(body.syncId);
    const manifest = body.manifest;
    if (!Array.isArray(manifest) || manifest.length !== HOT_TABLES.length) fail('Hot-sync completion manifest is incomplete');
    this.claimNonce(request);
    const run = this.db.prepare('SELECT status, manifest_hash AS manifestHash, requested_company_name AS requestedCompanyName FROM _hot_sync_runs WHERE sync_id = ?').get(id);
    if (!run) fail('Unknown hot sync', 404);
    const manifestHash = await stableSha256(manifest);
    if (run.status === 'complete') {
      if (run.manifestHash !== manifestHash) fail('Hot-sync completion conflicts with the active manifest', 409);
      return json({ ok: true, syncId: id, status: 'complete', idempotent: true });
    }
    if (run.status !== 'receiving') fail('Hot sync cannot be completed from its current state', 409);
    const expectedByTable = new Map();
    for (const entry of manifest) {
      const table = tableName(entry?.table);
      if (expectedByTable.has(table) || !Array.isArray(entry?.chunks) || entry.chunks.length > MAX_MANIFEST_CHUNKS) fail('Invalid hot-sync completion manifest');
      expectedByTable.set(table, entry.chunks);
    }
    if (expectedByTable.size !== HOT_TABLES.length) fail('Hot-sync completion manifest does not cover every hot table');
    for (const table of HOT_TABLES) {
      const expected = expectedByTable.get(table);
      const actual = this.db.prepare('SELECT chunk_index AS chunkIndex, row_count AS rowCount, chunk_hash AS chunkHash FROM _hot_sync_chunks WHERE sync_id = ? AND table_name = ? ORDER BY chunk_index').all(id, table);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`Hot-sync completion mismatch for ${table}`, 409);
    }
    const beforeCommitMetadata = this.getMetadata();
    const committedCompanyName = run.requestedCompanyName || beforeCommitMetadata.companyName;
    this.db.transaction(() => {
      this.rekeyCreditControlFirmAliases({ aliases: [beforeCommitMetadata.companyId, beforeCommitMetadata.companyName], canonicalFirm: committedCompanyName });
      this.db.prepare('UPDATE _hot_sync_runs SET status = ?, completed_at = ?, manifest_hash = ? WHERE sync_id = ? AND status = ?')
        .run('complete', nowIso(), manifestHash, id, 'receiving');
      this.db.prepare('UPDATE _hot_metadata SET active_sync_id = ?, company_name = ?, updated_at = ? WHERE singleton = 1').run(id, committedCompanyName, nowIso());
    })();
    this.metadata = null;
    this.warehouseCache = null;
    if (this.recentlyUsed()) this.ctx.waitUntil(this.ctx.storage.setAlarm(Date.now() + 1000).catch((error) => console.error('Post-publish warm-up alarm failed', error)));
    const pruned = this.pruneSupersededAutomaticGenerations([id, beforeCommitMetadata.activeSyncId]);
    const registeredMetadata = this.getMetadata();
    if (registeredMetadata) {
      this.ctx.waitUntil(callIdentityRaw(this.env, '/identity/hot-companies/register', { companyId: registeredMetadata.companyId, companyName: registeredMetadata.companyName }).catch((error) => console.error('Hot-company registration failed', error)));
    }
    return json({ ok: true, syncId: id, status: 'complete', prunedGenerations: pruned });
  }

  deleteGeneration(generationId, status) {
    if (generationId === this.getMetadata()?.activeSyncId) fail('The active hot snapshot cannot be removed', 409);
    this.db.transaction(() => {
      for (const table of HOT_TABLES) this.db.prepare(`DELETE FROM ${quote(dataTable(table))} WHERE sync_id = ?`).run(generationId);
      this.db.prepare('DELETE FROM _hot_sync_chunks WHERE sync_id = ?').run(generationId);
      this.db.prepare('DELETE FROM _hot_period_counts WHERE sync_id = ?').run(generationId);
      this.db.prepare('UPDATE _hot_sync_runs SET status = ? WHERE sync_id = ?').run(status, generationId);
    })();
  }

  pruneSupersededAutomaticGenerations(keep) {
    const kept = new Set(keep.filter(Boolean));
    const superseded = this.db.prepare("SELECT sync_id AS syncId FROM _hot_sync_runs WHERE status = 'complete' AND substr(sync_id, 1, ?) = ? ORDER BY created_at")
      .all(AUTOMATIC_SYNC_PREFIX.length, AUTOMATIC_SYNC_PREFIX)
      .map((row) => row.syncId)
      .filter((generationId) => !kept.has(generationId));
    for (const generationId of superseded) this.deleteGeneration(generationId, 'pruned');
    return superseded;
  }

  abandonStaleAutomaticRuns(now = Date.now()) {
    const stale = this.db.prepare("SELECT sync_id AS syncId, created_at AS createdAt FROM _hot_sync_runs WHERE status = 'receiving' AND substr(sync_id, 1, ?) = ?")
      .all(AUTOMATIC_SYNC_PREFIX.length, AUTOMATIC_SYNC_PREFIX)
      .filter((row) => now - (Date.parse(row.createdAt) || 0) > STALE_AUTOMATIC_RECEIVING_MS);
    for (const row of stale) this.deleteGeneration(row.syncId, 'abandoned');
    return stale.map((row) => row.syncId);
  }

  lifecycleMeasurements() {
    const metadata = this.getMetadata();
    if (!metadata?.activeSyncId) fail('No completed hot snapshot is available', 409);
    const totalStoredRows = Number(this.db.prepare('SELECT coalesce(sum(row_count), 0) AS rowCount FROM _hot_sync_chunks').get()?.rowCount);
    if (!Number.isSafeInteger(totalStoredRows) || totalStoredRows < 0 || totalStoredRows > Math.floor(Number.MAX_SAFE_INTEGER / PLAN_ONLY_CONSERVATIVE_BYTES_PER_STORED_ROW)) fail('Unable to estimate Durable Object lifecycle capacity');
    let periodCounts = this.db.prepare('SELECT data_family AS dataFamily, period, row_count AS rowCount FROM _hot_period_counts WHERE sync_id = ? ORDER BY data_family, period').all(metadata.activeSyncId);
    if (!periodCounts.length) {
      const activeVoucher = "length(voucher_date) = 8 AND voucher_date NOT GLOB '*[^0-9]*' AND lower(coalesce(is_cancelled, '')) != 'yes' AND lower(coalesce(is_optional, '')) != 'yes'";
      const voucherPeriods = this.db.prepare(`SELECT substr(voucher_date, 1, 6) AS period, count(*) AS rowCount FROM ${quote(dataTable('vouchers'))} WHERE sync_id = ? AND ${activeVoucher} GROUP BY substr(voucher_date, 1, 6) ORDER BY period`).all(metadata.activeSyncId);
      const itemPeriods = this.db.prepare(`SELECT substr(voucher_date, 1, 6) AS period, count(*) AS rowCount FROM ${quote(dataTable('voucher_items'))} WHERE sync_id = ? AND length(voucher_date) = 8 AND voucher_date NOT GLOB '*[^0-9]*' GROUP BY substr(voucher_date, 1, 6) ORDER BY period`).all(metadata.activeSyncId);
      const insert = this.db.prepare('INSERT INTO _hot_period_counts (sync_id, data_family, period, row_count) VALUES (?, ?, ?, ?) ON CONFLICT(sync_id, data_family, period) DO UPDATE SET row_count = excluded.row_count');
      this.db.transaction(() => {
        for (const row of voucherPeriods) insert.run(metadata.activeSyncId, HISTORICAL_REPORT_VOUCHERS_FAMILY, row.period, row.rowCount);
        for (const row of itemPeriods) insert.run(metadata.activeSyncId, HISTORICAL_REPORT_ITEMS_FAMILY, row.period, row.rowCount);
      })();
      periodCounts = [
        ...voucherPeriods.map((row) => ({ ...row, dataFamily: HISTORICAL_REPORT_VOUCHERS_FAMILY })),
        ...itemPeriods.map((row) => ({ ...row, dataFamily: HISTORICAL_REPORT_ITEMS_FAMILY })),
      ];
    }
    const voucherPeriods = periodCounts.filter((row) => row.dataFamily === HISTORICAL_REPORT_VOUCHERS_FAMILY).map(({ period, rowCount }) => ({ period, rowCount }));
    const itemPeriods = periodCounts.filter((row) => row.dataFamily === HISTORICAL_REPORT_ITEMS_FAMILY).map(({ period, rowCount }) => ({ period, rowCount }));
    return Object.freeze({
      companyId: metadata.companyId,
      estimatedDoBytes: Math.max(PLAN_ONLY_MINIMUM_CAPACITY_BYTES, totalStoredRows * PLAN_ONLY_CONSERVATIVE_BYTES_PER_STORED_ROW),
      totalStoredRows,
      capacityEstimateMethod: 'conservative-approved-row-count-estimate',
      voucherPeriods,
      itemPeriods,
    });
  }

  confirmedPeriods() {
    return this.db.prepare('SELECT period, confirmed_by AS confirmedBy, confirmation_reason AS confirmationReason, confirmed_at AS confirmedAt FROM _hot_closed_periods ORDER BY period').all();
  }

  async refreshLifecyclePlan({ source, now = Date.now() }) {
    const measurement = this.lifecycleMeasurements();
    const runtimeEnabled = archiveRuntimeEnabled(this.env);
    const confirmedPeriods = this.confirmedPeriods().map((entry) => entry.period);
    const basePlan = runtimeEnabled
      ? buildApprovedArchiveLifecyclePlan({ ...measurement, currentDate: utcLifecycleDate(now), closedPeriods: confirmedPeriods, archiveEnabled: true })
      : buildPlanOnlyLifecyclePlan({ ...measurement, currentDate: utcLifecycleDate(now) });
    const plan = Object.freeze({ ...basePlan, totalStoredRows: measurement.totalStoredRows, capacityEstimateMethod: measurement.capacityEstimateMethod });
    const planHash = await stableSha256(plan);
    const existing = this.db.prepare('SELECT plan_hash AS planHash FROM _hot_lifecycle_plans WHERE singleton = 1').get();
    const persisted = !existing || existing.planHash !== planHash;
    if (persisted) {
      this.db.prepare('INSERT INTO _hot_lifecycle_plans (singleton, plan_hash, plan_json, source, planned_at) VALUES (1, ?, ?, ?, ?) ON CONFLICT(singleton) DO UPDATE SET plan_hash = excluded.plan_hash, plan_json = excluded.plan_json, source = excluded.source, planned_at = excluded.planned_at')
        .run(planHash, JSON.stringify(plan), bounded(source, 'lifecycle plan source', 80), nowIso());
    }
    const nextReviewAt = nextPlanOnlyReviewAt(now);
    await this.ctx.storage.put(LIFECYCLE_REVIEW_KEY, nextReviewAt);
    await this.armAlarm();
    return Object.freeze({ ...plan, planHash, persisted, nextReviewAt: new Date(nextReviewAt).toISOString() });
  }
  async prepareReadModel(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    this.claimNonce(request);
    const metadata = this.getMetadata();
    if (!metadata || metadata.companyId !== companyId) fail('Company Durable Object identity mismatch', 409);
    const started = Date.now();
    const before = await this.ensureColdReadModel();
    const warmed = this.recentlyUsed() && !this.warehouseCache;
    if (warmed) this.warehouse();
    return json({ ok: true, archivedBefore: before, warmed, seconds: Math.round((Date.now() - started) / 100) / 10 });
  }

  async replacementSummary(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    this.claimNonce(request);
    const tableExists = (name) => !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
    const count = (sql) => { try { return this.db.prepare(sql).all(); } catch (error) { return [{ error: String(error?.message || error) }]; } };
    const summary = { ok: true, companyId, companyName: this.getMetadata()?.companyName || null };
    if (tableExists('replacement_bundles')) {
      summary.bundlesByFirm = count('SELECT firm, count(*) AS n, min(created_at) AS firstAt, max(updated_at) AS lastAt FROM replacement_bundles GROUP BY firm');
      summary.bundlesByStatus = count('SELECT firm, status, count(*) AS n FROM replacement_bundles GROUP BY firm, status');
      summary.bundleItems = count('SELECT count(*) AS n FROM replacement_bundle_items');
    }
    if (tableExists('replacement_cases')) summary.casesByFirm = count('SELECT firm, count(*) AS n, max(updated_at) AS lastAt FROM replacement_cases GROUP BY firm');
    if (tableExists('service_complaints')) summary.complaintsByFirm = count('SELECT firm, count(*) AS n FROM service_complaints GROUP BY firm');
    if (tableExists('native_mobile_sync_ledger')) summary.mobileLedger = count('SELECT company_id AS firm, entity_type AS entityType, count(*) AS n, max(created_at) AS lastAt FROM native_mobile_sync_ledger GROUP BY company_id, entity_type');
    return json(summary);
  }

  async operationsExport(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    this.claimNonce(request);
    withScopedMetaDb(this.db, () => initializeCustomerOperations());
    const rows = {};
    for (const table of OPERATIONS_COPY_TABLES) rows[table] = this.db.prepare(`SELECT * FROM ${quote(table)} ORDER BY id`).all();
    return json({ ok: true, companyId, rows });
  }

  async operationsImport(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    const sourceCompanyId = safeSegment(body.sourceCompanyId, 'source company id');
    this.claimNonce(request);
    const own = this.getMetadata()?.companyId;
    if (!own || own !== companyId) fail('Company Durable Object identity mismatch', 409);
    if (sourceCompanyId === own) fail('A company cannot be copied into itself');
    const source = body.rows && typeof body.rows === 'object' ? body.rows : {};
    withScopedMetaDb(this.db, () => initializeCustomerOperations());
    this.db.exec('CREATE TABLE IF NOT EXISTS _operations_merges (source_company_id TEXT NOT NULL, source_table TEXT NOT NULL, source_id INTEGER NOT NULL, target_id INTEGER NOT NULL, merged_at TEXT NOT NULL, PRIMARY KEY (source_company_id, source_table, source_id))');
    const at = nowIso();
    const report = { copied: {}, alreadyCopied: {}, skippedCodeConflicts: [], skippedOrphans: 0 };
    const bump = (bucket, table) => { report[bucket][table] = (report[bucket][table] || 0) + 1; };
    const mapped = (table, sourceId) => this.db.prepare('SELECT target_id AS id FROM _operations_merges WHERE source_company_id = ? AND source_table = ? AND source_id = ?').get(sourceCompanyId, table, sourceId)?.id ?? null;
    const remember = (table, sourceId, targetId) => this.db.prepare('INSERT INTO _operations_merges (source_company_id, source_table, source_id, target_id, merged_at) VALUES (?, ?, ?, ?, ?)').run(sourceCompanyId, table, sourceId, targetId, at);
    const columnsOf = (table) => this.db.prepare(`PRAGMA table_info(${quote(table)})`).all().map((column) => column.name);
    const insert = (table, row) => {
      const columns = columnsOf(table).filter((name) => name !== 'id' && Object.hasOwn(row, name));
      return Number(this.db.prepare(`INSERT INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(...columns.map((name) => row[name])).lastInsertRowid);
    };
    const copy = (table, row, transform) => {
      if (mapped(table, row.id) != null) { bump('alreadyCopied', table); return; }
      const next = transform({ ...row });
      if (!next) return;
      remember(table, row.id, insert(table, next));
      bump('copied', table);
    };
    this.db.transaction(() => {
      withScopedMetaDb(this.db, () => {
        for (const row of source.replacement_cases || []) {
          copy('replacement_cases', row, (next) => {
            next.firm = own;
            next.reference = nextOperationsReference('RC', 'replacement_cases');
            next.complaint_id = null;
            next.stock_inventory_id = null;
            next.stock_reserved_quantity = 0;
            return next;
          });
          const target = mapped('replacement_cases', row.id);
          if (target != null && report.copied.replacement_cases && !this.db.prepare("SELECT 1 FROM replacement_events WHERE replacement_id = ? AND event_type = 'copied_to_common_list'").get(target)) {
            this.db.prepare('INSERT INTO replacement_events (replacement_id, event_type, to_status, note, actor_name, created_at) VALUES (?, ?, ?, ?, ?, ?)')
              .run(target, 'copied_to_common_list', row.status || null, `Copied from ${sourceCompanyId} into the common Service/Replacement list; original reference ${row.reference}.`, 'system', at);
          }
        }
        const caseId = (sourceId) => mapped('replacement_cases', sourceId);
        for (const row of source.replacement_events || []) {
          const target = caseId(row.replacement_id);
          if (target == null) { report.skippedOrphans += 1; continue; }
          copy('replacement_events', row, (next) => ({ ...next, replacement_id: target }));
        }
        for (const row of source.replacement_attachments || []) {
          const target = caseId(row.replacement_id);
          if (target == null) { report.skippedOrphans += 1; continue; }
          copy('replacement_attachments', row, (next) => ({ ...next, replacement_id: target }));
        }
        for (const row of source.replacement_bundles || []) {
          const target = caseId(row.replacement_id);
          if (target == null) { report.skippedOrphans += 1; continue; }
          if (mapped('replacement_bundles', row.id) == null && this.db.prepare('SELECT 1 FROM replacement_bundles WHERE firm = ? AND upper(code) = upper(?)').get(own, row.code)) {
            report.skippedCodeConflicts.push({ sourceId: row.id, code: row.code });
            continue;
          }
          copy('replacement_bundles', row, (next) => ({ ...next, firm: own, replacement_id: target, reference: nextOperationsReference('RB', 'replacement_bundles') }));
        }
        const bundleId = (sourceId) => mapped('replacement_bundles', sourceId);
        for (const table of ['replacement_bundle_events', 'replacement_bundle_items', 'replacement_bundle_follow_ups']) {
          for (const row of source[table] || []) {
            const target = bundleId(row.bundle_id);
            if (target == null) { report.skippedOrphans += 1; continue; }
            copy(table, row, (next) => ({ ...next, bundle_id: target }));
          }
        }
      });
    })();
    this.clearReadCache();
    return json({ ok: true, companyId: own, sourceCompanyId, ...report });
  }

  async lifecyclePlan(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    this.claimNonce(request);
    const metadata = this.getMetadata();
    if (!metadata || metadata.companyId !== companyId) fail('Company Durable Object identity mismatch', 409);
    return json({ ok: true, plan: await this.refreshLifecyclePlan({ source: 'signed-local-plan-request' }) });
  }

  async confirmClosedPeriods(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    if (body.confirm !== CLOSED_PERIOD_CONFIRMATION) fail('Closed-period confirmation is required', 400);
    if (!Array.isArray(body.periods) || body.periods.length < 1 || body.periods.length > MAX_CLOSED_PERIODS_PER_REQUEST) fail('A bounded closed-period list is required', 400);
    const periods = [...new Set(body.periods.map(archivePeriod))].sort();
    const confirmedBy = archiveActor(body.confirmedBy);
    const confirmationReason = archiveReason(body.reason);
    this.claimNonce(request);
    const metadata = this.getMetadata();
    if (!metadata || metadata.companyId !== companyId) fail('Company Durable Object identity mismatch', 409);
    const recordedAt = nowIso();
    const statement = this.db.prepare('INSERT INTO _hot_closed_periods (period, confirmed_by, confirmation_reason, confirmed_at) VALUES (?, ?, ?, ?) ON CONFLICT(period) DO UPDATE SET confirmed_by = excluded.confirmed_by, confirmation_reason = excluded.confirmation_reason, confirmed_at = excluded.confirmed_at');
    this.db.transaction(() => { for (const period of periods) statement.run(period, confirmedBy, confirmationReason, recordedAt); })();
    return json({ ok: true, companyId, closedPeriods: this.confirmedPeriods(), plan: await this.refreshLifecyclePlan({ source: 'signed-local-closed-period-confirmation' }) });
  }

  alreadyVerifiedForActiveSync(period, activeSyncId) {
    const result = this.db.prepare("SELECT count(*) AS count FROM _hot_historical_archives WHERE period = ? AND source_sync_id = ? AND status IN ('active', 'unchanged')").get(period, activeSyncId);
    return Number(result?.count || 0) === 2;
  }

  nextApprovedArchivePeriod(plan, activeSyncId) {
    if (!plan.automaticArchiveEnabled) return null;
    const periods = plan.partitions
      .filter((entry) => entry.dataFamily === HISTORICAL_REPORT_VOUCHERS_FAMILY && entry.eligible && entry.rowCount > 0)
      .map((entry) => entry.period)
      .sort();
    return periods.find((period) => !this.alreadyVerifiedForActiveSync(period, activeSyncId)) || null;
  }

  async archiveOneApprovedPeriod({ source, plan = null }) {
    const lifecycle = plan || await this.refreshLifecyclePlan({ source });
    if (!lifecycle.automaticArchiveEnabled) return Object.freeze({ ok: true, status: 'disabled', reason: 'archive-runtime-not-enabled', r2Operations: zeroR2Operations(), hotDeletion: false });
    if (!this.env.HISTORY_ARCHIVE) fail('Historical R2 archive binding is unavailable', 503);
    const metadata = this.getMetadata();
    const period = this.nextApprovedArchivePeriod(lifecycle, metadata.activeSyncId);
    if (!period) return Object.freeze({ ok: true, status: 'no-eligible-closed-period', r2Operations: zeroR2Operations(), hotDeletion: false });
    const periodYear = Number(period.slice(0, 4));
    const periodMonth = Number(period.slice(4, 6));
    const finalDay = new Date(Date.UTC(periodYear, periodMonth, 0)).getUTCDate();
    const archiveWarehouse = createGroupedReportWarehouseFromDb({
      db: this.db,
      companyId: metadata.companyId,
      companyName: metadata.companyName,
      options: {
        classes: CLASS_MAP.all,
        groupBy: 'stockItem',
        range: { from: `${period}01`, to: `${period}${String(finalDay).padStart(2, '0')}` },
        search: '',
        valueMode: 'amount',
        filters: [],
        compareWith: 'none',
      },
    });
    const projection = projectHistoricalGroupedReportPeriod(archiveWarehouse, period);
    const codec = await createWorkerHistoricalParquetCodec();
    const operations = zeroR2Operations();
    const results = [];
    const entries = [
      { dataFamily: HISTORICAL_REPORT_VOUCHERS_FAMILY, fields: HISTORICAL_REPORT_VOUCHER_FIELDS, rows: projection.vouchers },
      { dataFamily: HISTORICAL_REPORT_ITEMS_FAMILY, fields: HISTORICAL_REPORT_ITEM_FIELDS, rows: projection.items },
    ];
    for (const entry of entries) {
      const encoded = await codec.encode({ fields: entry.fields, rows: entry.rows });
      const active = await readActiveHistoricalPointer({ bucket: this.env.HISTORY_ARCHIVE, companyId: metadata.companyId, dataFamily: entry.dataFamily, period, schemaVersion: HISTORICAL_REPORT_SCHEMA_VERSION });
      operations.classB += 1;
      if (active && active.contentHash === encoded.contentHash && active.rowCount === encoded.rowCount) {
        results.push({ ...entry, status: 'unchanged', contentHash: active.contentHash, objectKey: active.objectKey, version: active.version, rowCount: active.rowCount });
        continue;
      }
      const staged = stagePartition({ companyId: metadata.companyId, dataFamily: entry.dataFamily, period, schemaVersion: HISTORICAL_REPORT_SCHEMA_VERSION, version: active ? active.version + 1 : 1, sourceSyncId: metadata.activeSyncId, rowCount: encoded.rowCount, contentHash: encoded.contentHash, createdAt: nowIso() });
      const verified = await uploadAndVerifyHistoricalPartition({ bucket: this.env.HISTORY_ARCHIVE, codec, manifest: staged, fields: entry.fields, rows: entry.rows, encoded, allowExistingExact: true });
      operations.classA += 1;
      operations.classB += 2;
      const activated = await activateHistoricalPartition({ bucket: this.env.HISTORY_ARCHIVE, verifiedManifest: verified });
      operations.classA += 1;
      operations.classB += active ? 3 : 2;
      results.push({ ...entry, status: 'active', contentHash: activated.active.contentHash, objectKey: activated.active.objectKey, version: activated.active.version, rowCount: activated.active.rowCount });
    }
    const updatedAt = nowIso();
    const statement = this.db.prepare('INSERT INTO _hot_historical_archives (data_family, period, source_sync_id, status, content_hash, object_key, version, row_count, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(data_family, period) DO UPDATE SET source_sync_id = excluded.source_sync_id, status = excluded.status, content_hash = excluded.content_hash, object_key = excluded.object_key, version = excluded.version, row_count = excluded.row_count, updated_at = excluded.updated_at');
    this.db.transaction(() => { for (const result of results) statement.run(result.dataFamily, period, metadata.activeSyncId, result.status, result.contentHash, result.objectKey, result.version, result.rowCount, updatedAt); })();
    return Object.freeze({ ok: true, status: results.every((result) => result.status === 'unchanged') ? 'unchanged' : 'archived', period, source, sourceSyncId: metadata.activeSyncId, r2Operations: operations, hotDeletion: false, partitions: results.map(({ dataFamily, status, contentHash, objectKey, version, rowCount }) => ({ dataFamily, status, contentHash, objectKey, version, rowCount })) });
  }

  async runApprovedArchive(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    if (body.confirm !== RUN_ARCHIVE_CONFIRMATION) fail('Approved archive run confirmation is required', 400);
    this.claimNonce(request);
    const metadata = this.getMetadata();
    if (!metadata || metadata.companyId !== companyId) fail('Company Durable Object identity mismatch', 409);
    if (!archiveRuntimeEnabled(this.env)) fail('Approved archive runtime is not enabled', 409);
    return json(await this.archiveOneApprovedPeriod({ source: 'signed-local-approved-archive-run' }));
  }
  async alarm() {
    this.keepWarmArmed = false;
    try {
      this.ensureSchema();
      const reviewAt = await this.ctx.storage.get(LIFECYCLE_REVIEW_KEY);
      if (!reviewAt || Date.now() >= reviewAt) {
        if (this.getMetadata()?.activeSyncId) {
          this.clearReadCache();
          const plan = await this.refreshLifecyclePlan({ source: 'weekly-alarm' });
          if (plan.automaticArchiveEnabled) await this.archiveOneApprovedPeriod({ source: 'weekly-approved-archive', plan });
        }
      }
      if (this.recentlyUsed() && this.getMetadata()?.activeSyncId) {
        if (!this.warehouseCache) await this.applyHistoricalRetailerRecency();
        this.warehouse();
      }
    } catch (error) {
      console.error('Lifecycle alarm failed', error);
    } finally {
      try { await this.armAlarm(); } catch (error) { console.error('Alarm re-arm failed', error); }
    }
  }

  async seedApplicationMetadata(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    const table = String(body.table || '');
    if (!COMPANY_SCOPED_APPLICATION_METADATA_TABLES.includes(table)) fail('Table is not eligible for application-metadata seeding');
    const rows = body.rows;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_CHUNK_ROWS) fail('Invalid application-metadata seed rows');
    this.claimNonce(request);
    const metadata = this.getMetadata();
    if (metadata && metadata.companyId !== companyId) fail('Company Durable Object identity mismatch', 409);
    const allowedColumns = new Set(APPLICATION_METADATA_TABLE_COLUMNS[table].map((column) => column.name));
    const columns = Object.keys(rows[0]);
    if (!columns.length || columns.some((column) => !allowedColumns.has(column))) fail('Application-metadata seed row has unsupported columns');
    if (rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).length !== columns.length || columns.some((column) => !(column in row)))) {
      fail('Application-metadata seed rows have inconsistent columns');
    }
    const statement = this.db.prepare(`INSERT OR IGNORE INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`);
    let imported = 0;
    this.db.transaction(() => { for (const row of rows) imported += statement.run(...columns.map((column) => scalar(row[column], `${table}.${column}`))).changes; })();
    return json({ ok: true, companyId, table, receivedRows: rows.length, imported });
  }

  async dumpApplicationMetadata(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    const table = String(body.table || '');
    if (!COMPANY_SCOPED_APPLICATION_METADATA_TABLES.includes(table)) fail('Table is not eligible for application-metadata dump');
    this.claimNonce(request);
    const metadata = this.getMetadata();
    if (metadata && metadata.companyId !== companyId) fail('Company Durable Object identity mismatch', 409);
    return json({ ok: true, companyId, table, rows: this.metadataRows(table) });
  }

  async purgePreview(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    if (body.confirm !== 'delete-private-preview-data') fail('Preview purge confirmation is required', 400);
    this.claimNonce(request);
    const metadata = this.getMetadata();
    if (metadata && metadata.companyId !== companyId) fail('Company Durable Object identity mismatch', 409);
    await this.ctx.storage.deleteAll();
    this.metadata = null;
    this.warehouseCache = null;
    return json({ ok: true, companyId, purged: true });
  }

  warehouse() {
    const metadata = this.getMetadata();
    if (!metadata?.activeSyncId) fail('No completed hot snapshot is available', 409);
    if (!this.warehouseCache) {
      this.warehouseCache = buildWarehouseFromDb({
        meta: { key: metadata.companyId, name: metadata.companyName, sizeBytes: 0, dbPath: 'durable-object://private' },
        db: this.db,
      });
      this.warehouseCache.historicalFacts = {
        vouchers: (_wh, range) => this.loadedColdFacts(coldVoucherFacts, range),
        items: (_wh, range) => this.loadedColdFacts(coldItemFacts, range),
      };
      try {
        const archiveRows = this.historicalArchiveRowsWithHash();
        const before = coldBoundaryDate(this.db, archiveRows);
        if (before) { assertColdReadModelComplete(this.db, archiveRows, before); this.applyColdRecency(this.warehouseCache, before); }
      } catch {  }
    }
    return this.warehouseCache;
  }

  loadedColdFacts(read, range) {
    const archiveRows = this.historicalArchiveRowsWithHash();
    const before = coldBoundaryDate(this.db, archiveRows);
    if (!before || (range?.from && range.from >= before)) return [];
    try { assertColdReadModelComplete(this.db, archiveRows, before); } catch { return []; }
    return read(this.db, { before, range });
  }

  warehouseOrUndefined() { try { return this.warehouse(); } catch { return undefined; } }

  async pricingFacts(request) {
    void request;
    const wh = this.warehouse();
    const items = wh.items.filter((it) => it.cls === 'PURCHASE' || isSaleLine(it)).map((it) => ({
      name: it.name, cls: it.cls, party: it.party, qty: it.qty, mag: it.mag, rate: it.rate,
      voucherId: it.voucherId, voucherNo: it.voucherNo, date: it.date,
    }));
    return json({
      ok: true, key: wh.key, name: wh.name, firm: wh.firm,
      items, stockSummary: wh.stockSummary, itemMeta: [...wh.itemMeta.entries()],
    });
  }

  async queryDashboard(url) {
    const { range } = dashboardOptions(url.searchParams);
    const metadata = this.getMetadata();
    if (!metadata?.activeSyncId) fail('No completed hot snapshot is available', 409);
    const before = await this.coldReadModelFor(dashboardComparisonRange(range));
    return json(queryDashboardFromDb({ db: this.db, range, historical: before ? { before } : null }));
  }

  historicalArchiveRowsWithHash() {
    return this.db.prepare("SELECT data_family, period, content_hash FROM _hot_historical_archives WHERE status IN ('active', 'unchanged') ORDER BY period, data_family").all();
  }

  async ensureColdReadModel() {
    const archiveRows = this.historicalArchiveRowsWithHash();
    const before = coldBoundaryDate(this.db, archiveRows);
    if (!before) return null;
    if (!this.coldReadModelLoad && coldReadModelNeedsSync(this.db, archiveRows)) {
      this.warehouseCache = null;
      const companyId = this.getMetadata().companyId;
      let codec = null;
      this.coldReadModelLoad = syncColdReadModel({
        db: this.db,
        archiveRows,
        readPartition: async ({ dataFamily, period, fields, schemaVersion }) => {
          if (!this.env.HISTORY_ARCHIVE) fail('Historical R2 archive binding is unavailable', 503);
          codec ||= await createWorkerHistoricalParquetCodec();
          return readActiveHistoricalPartition({ bucket: this.env.HISTORY_ARCHIVE, codec, companyId, dataFamily, period, schemaVersion, fields });
        },
      }).finally(() => { this.coldReadModelLoad = null; });
    }
    await this.coldReadModelLoad;
    assertColdReadModelComplete(this.db, archiveRows, before);
    return before;
  }

  async coldReadModelFor(window) {
    const before = coldBoundaryDate(this.db, this.historicalArchiveRowsWithHash());
    if (!before) return null;
    if (window?.from && window.from >= before) return null;
    return this.ensureColdReadModel();
  }

  coldReadModelReadyBefore() {
    const archiveRows = this.historicalArchiveRowsWithHash();
    const before = coldBoundaryDate(this.db, archiveRows);
    if (before) assertColdReadModelComplete(this.db, archiveRows, before);
    return before;
  }

  historicalArchiveRows() {
    return this.db.prepare("SELECT data_family, period, status FROM _hot_historical_archives WHERE status IN ('active', 'unchanged') ORDER BY period, data_family").all();
  }

  historicalColdRange(options, archiveRows) {
    const hot = this.db.prepare(`SELECT min(voucher_date) AS minDate, max(voucher_date) AS maxDate FROM vouchers WHERE lower(coalesce(is_cancelled, '')) <> 'yes' AND lower(coalesce(is_optional, '')) <> 'yes'`).get();
    if (!hot?.minDate || !hot?.maxDate) fail('No completed hot voucher range is available', 409);
    if (!archiveRows.length) return null;
    const hotMonthStart = `${String(hot.minDate).slice(0, 6)}01`;
    const comparison = groupedReportComparisonRange(options);
    const requested = [options.range, comparison].filter(Boolean);
    if (!requested.length) {
      const periods = [...new Set(archiveRows.map((row) => row.period))].sort();
      if (!periods.length) return null;
      const to = priorDay(hotMonthStart);
      const from = `${periods[0]}01`;
      return from <= to ? { from, to } : null;
    }
    const from = requested.map((range) => range.from).sort()[0];
    const requestedTo = requested.map((range) => range.to).sort().at(-1);
    if (from >= hotMonthStart) return null;
    const to = requestedTo < hotMonthStart ? requestedTo : priorDay(hotMonthStart);
    return from <= to ? { from, to } : null;
  }

  async historicalWarehouse(options) {
    const itemMode = (Reports.isItemDim(options.groupBy) || Reports.filtersUseStock(options.filters)) && Reports.classesCanHaveItems(options.classes);
    const requiredFamilies = itemMode
      ? [HISTORICAL_REPORT_VOUCHERS_FAMILY, HISTORICAL_REPORT_ITEMS_FAMILY]
      : [HISTORICAL_REPORT_VOUCHERS_FAMILY];
    const archiveRows = this.historicalArchiveRows();
    const range = this.historicalColdRange(options, archiveRows);
    if (!range) return null;
    const available = new Set(archiveRows.map((row) => `${row.period}\u0000${row.data_family}`));
    for (const period of periodsInRange(range)) {
      for (const family of requiredFamilies) {
        if (!available.has(`${period}\u0000${family}`)) fail(`Historical report data is unavailable for ${period}`, 409);
      }
    }
    const before = await this.coldReadModelFor(range);
    if (before) {
      return coldReportWarehouse(this.db, { before, range, includeItems: itemMode, companyId: this.getMetadata().companyId });
    }
    if (!this.env.HISTORY_ARCHIVE) fail('Historical R2 archive binding is unavailable', 503);
    const codec = await createWorkerHistoricalParquetCodec();
    return await readHistoricalGroupedReportWarehouse({
      bucket: this.env.HISTORY_ARCHIVE,
      codec,
      companyId: this.getMetadata().companyId,
      options: { ...options, range },
      requireComplete: true,
    });
  }

  async applyHistoricalRetailerRecency() {
    const before = await this.ensureColdReadModel();
    if (!before) return 0;
    const warehouse = this.warehouse();
    return warehouse.coldRecencyBefore === before ? 0 : this.applyColdRecency(warehouse, before);
  }

  applyColdRecency(warehouse, before) {
    let updated = 0;
    const latest = coldLatestSaleDates(this.db, { before });
    for (const ledger of warehouse.ledgersArr) {
      const historicalDate = latest.get(ledger.norm || normName(ledger.name));
      if (historicalDate && historicalDate > (ledger.lastSaleDate || '')) { ledger.lastSaleDate = historicalDate; updated += 1; }
    }
    const items = coldLatestItemSales(this.db, { before });
    for (const meta of warehouse.itemMeta.values()) {
      const last = items.get(normName(meta.name));
      if (last && last.date > (meta.lastSaleDate || '')) { meta.lastSaleDate = last.date; meta.lastSaleQty = last.qty; updated += 1; }
    }
    warehouse.coldRecencyBefore = before;
    return updated;
  }

  async restrictReportToSalesman(url, actor) {
    if (!actor || actor.role === 'owner' || actor.role === 'admin') return url;
    this.salesmanGroupsCache ||= new Map();
    const cached = this.salesmanGroupsCache.get(actor.id);
    let groups;
    if (cached && Date.now() - cached.at < 60_000) groups = cached.groups;
    else {
      groups = await withIamCrossDoBridge(this.env, this.ctx, {
        need: ['users', 'permissionsByRole', 'salesmanProfiles', 'seniorMappings'],
        run: () => withScopedMetaDb(this.db, () => actorSalesmanGroups(actor)),
      });
      this.salesmanGroupsCache.set(actor.id, { groups, at: Date.now() });
    }
    if (groups === null) return url;
    let filters = [];
    try { filters = JSON.parse(url.searchParams.get('filters') || '[]'); } catch { filters = []; }
    if (!Array.isArray(filters)) filters = [];
    const allowed = new Set(groups.map((name) => normName(name)));
    const asked = filters.find((filter) => filter && filter.field === 'salesmen');
    const values = asked ? (Array.isArray(asked.values) ? asked.values : []).filter((value) => allowed.has(normName(value))) : [...new Set(groups.map(String))];
    const next = filters.filter((filter) => !(filter && filter.field === 'salesmen'));
    next.push({ field: 'salesmen', values: values.length ? values.slice(0, 50) : ['(not your salesman group)'] });
    const out = new URL(url);
    out.searchParams.set('filters', JSON.stringify(next));
    return out;
  }

  async queryReport(url) {
    const metadata = this.getMetadata();
    if (!metadata?.activeSyncId) fail('No completed hot snapshot is available', 409);
    const options = reportOptions(url.searchParams);
    const historical = await this.historicalWarehouse(options);
    if (!historical) return json(queryGroupedReportFromDb({
      db: this.db,
      companyId: metadata.companyId,
      companyName: metadata.companyName,
      options,
      dataVersion: metadata.activeSyncId,
    }));
    const hot = createGroupedReportWarehouseFromDb({ db: this.db, companyId: metadata.companyId, companyName: metadata.companyName, options, dataVersion: metadata.activeSyncId });
    return json(Reports.groupedReport([hot, historical], options));
  }

  async queryVouchers(url) {
    const metadata = this.getMetadata();
    if (!metadata?.activeSyncId) fail('No completed hot snapshot is available', 409);
    const search = url.searchParams;
    const fact = String(search.get('fact') || '');
    const classes = fact ? (CLASS_MAP[fact] || CLASS_MAP.sales) : CLASS_MAP.all;
    const range = parseRange(search);
    const dim = String(search.get('dim') || '');
    const filters = parseFilters(search);
    const options = { classes, groupBy: dim || 'ledger', range, search: String(search.get('search') || ''), valueMode: 'amount', filters, compareWith: 'none' };
    const hot = createGroupedReportWarehouseFromDb({ db: this.db, companyId: metadata.companyId, companyName: metadata.companyName, options, dataVersion: metadata.activeSyncId });
    const historical = await this.historicalWarehouse(options);
    return json(Reports.listVouchers(historical ? [hot, historical] : [hot], {
      classes,
      range,
      dim,
      value: search.get('value'),
      search: String(search.get('search') || ''),
      filters,
    }));
  }

  metadataRows(table) {
    return this.db.prepare(`SELECT * FROM ${quote(table)}`).all();
  }

  productIntelligenceMetadata() {
    return {
      product_intelligence: this.metadataRows('product_intelligence'),
      product_statuses: this.metadataRows('product_statuses'),
      product_status_history: this.metadataRows('product_status_history'),
    };
  }
  retailerState(range) {
    const warehouse = this.warehouse();
    const weights = RetailerStore.getScoreWeights();
    const key = `${range?.from || ''}|${range?.to || ''}|${JSON.stringify(weights)}`;
    if (this.retailerStateCache?.warehouse !== warehouse) this.retailerStateCache = { warehouse, entries: new Map() };
    const hit = this.retailerStateCache.entries.get(key);
    if (hit) return hit;
    const state = this.buildRetailerState(range, weights);
    const { entries } = this.retailerStateCache;
    entries.clear();
    entries.set(key, state);
    return state;
  }

  buildRetailerState(range, weights) {
    const statusByKey = new Map();
    for (const row of this.metadataRows('product_statuses')) {
      if (!statusByKey.has(row.item_key)) statusByKey.set(row.item_key, []);
      statusByKey.get(row.item_key).push(row.status);
    }
    const overrides = new Map(this.metadataRows('retailer_score_overrides').map((row) => [`${row.firm}::${row.ledger_name}`, row]));
    const profiles = new Map(this.metadataRows('retailer_profiles').map((row) => [`${row.firm}::${row.ledger_name}`, row]));
    const before = this.coldReadModelReadyBefore();
    const historicalFacts = before && !(range?.from && range.from >= before) ? {
      vouchers: (_wh, factRange) => coldVoucherFacts(this.db, { before, range: factRange }),
      items: (_wh, factRange) => coldItemFacts(this.db, { before, range: factRange }),
    } : null;
    const facts = buildRetailerIndex([this.warehouse()], range, { loadProductIntel: () => ({ statusByKey }), now: () => new Date(), historicalFacts });
    const scored = facts.map((row) => withRetailerScores(row, weights, overrides.get(`${row.firm}::${row.ledgerName}`), () => ({ ...DEFAULT_RETAILER_SCORE_WEIGHTS })));
    return { scored, profiles, weights };
  }

  retailerOverview(range) {
    const { scored } = this.retailerState(range);
    const dataLag = scored.reduce((min, row) => (row.inactiveDays != null && row.inactiveDays < min ? row.inactiveDays : min), Infinity);
    const lag = Number.isFinite(dataLag) ? dataLag : 0;
    const active = scored.filter((row) => row.inactiveDays != null && row.inactiveDays - lag <= INACTIVE_RISK_DAYS);
    const buyingAvatar = scored.filter((row) => row.avatarSales > 0);
    const sum = (field) => round2(scored.reduce((total, row) => total + (row[field] || 0), 0));
    const topBy = (field, count = 10) => [...scored].sort((left, right) => (right[field] || 0) - (left[field] || 0)).slice(0, count).map(publicRetailerRow);
    return {
      cards: {
        totalRetailers: scored.length, activeRetailers: active.length, inactiveRetailers: scored.length - active.length, dataLagDays: lag,
        buyingAvatar: buyingAvatar.length, notBuyingAvatar: scored.length - buyingAvatar.length,
        wholesaleHeavy: scored.filter((row) => row.wholesaleDependency >= 70).length,
        highOutstanding: scored.filter((row) => row.outstanding >= HIGH_OUTSTANDING).length,
        riskyRetailers: scored.filter((row) => row.riskScore >= 50).length,
        keyRetailers: scored.filter((row) => row.totalSales >= 100000).length,
        opportunityRetailers: scored.filter((row) => row.opportunityScore >= 50).length,
        totalSales: sum('totalSales'), totalOutstanding: sum('outstanding'), totalAvatarSales: sum('avatarSales'),
      },
      distributions: {
        activitySplit: [{ label: 'Active', value: active.length }, { label: 'Inactive', value: scored.length - active.length }],
        outstandingRisk: [
          { label: 'No outstanding', value: scored.filter((row) => row.outstanding <= 0).length },
          { label: 'Under \u20b925k', value: scored.filter((row) => row.outstanding > 0 && row.outstanding < 25000).length },
          { label: '\u20b925k\u2013\u20b91L', value: scored.filter((row) => row.outstanding >= 25000 && row.outstanding < HIGH_OUTSTANDING).length },
          { label: 'Over \u20b91L', value: scored.filter((row) => row.outstanding >= HIGH_OUTSTANDING).length },
        ],
        penetrationBands: [
          { label: '0% Avatar', value: scored.filter((row) => row.avatarPenetration <= 0).length },
          { label: '1\u201325%', value: scored.filter((row) => row.avatarPenetration > 0 && row.avatarPenetration <= 25).length },
          { label: '26\u201360%', value: scored.filter((row) => row.avatarPenetration > 25 && row.avatarPenetration <= 60).length },
          { label: '60%+', value: scored.filter((row) => row.avatarPenetration > 60).length },
        ],
      },
      topBySales: topBy('totalSales'), topByOutstanding: topBy('outstanding'), topByOpportunity: topBy('opportunityScore'),
    };
  }

  retailerList(search, range, actor = null) {
    const { scored, profiles } = this.retailerState(range);
    let rows = scored.map(publicRetailerRow).map((row) => {
      const profile = profiles.get(`${row.firm}::${row.ledgerName}`);
      return profile ? { ...row, importanceLevel: profile.importance_level, creditBehavior: profile.credit_behavior, ownerName: profile.owner_name } : row;
    });
    if (actor) {
      const visibleIds = withScopedMetaDb(this.db, () => {
        const legacy = resolveLegacyActor(actor);
        return legacy && (legacy.role === 'Salesman' || legacy.role === 'Senior Salesman') ? Perm.visibleSalesmanUserIds(legacy) : null;
      });
      if (visibleIds !== null) rows = Assignment.filterRowsBySalesmanScope(rows, visibleIds);
    }
    const text = String(search.get('search') || '');
    const salesman = String(search.get('salesman') || '');
    const riskLevel = String(search.get('riskLevel') || '');
    const activity = String(search.get('activity') || '');
    const penetration = String(search.get('penetration') || '');
    if (text) {
      const query = text.toLowerCase();
      rows = rows.filter((row) => fuzzyIncludes(text, row.ledgerName) || (row.mobile || '').includes(query) || (row.gstin || '').toLowerCase().includes(query));
    }
    if (salesman) rows = rows.filter((row) => (row.salesman || '').toLowerCase() === salesman.toLowerCase());
    if (activity === 'active') rows = rows.filter((row) => row.inactiveDays != null && row.inactiveDays <= INACTIVE_RISK_DAYS);
    else if (activity === 'inactive') rows = rows.filter((row) => !(row.inactiveDays != null && row.inactiveDays <= INACTIVE_RISK_DAYS));
    if (riskLevel === 'risky') rows = rows.filter((row) => row.riskScore >= 50);
    else if (riskLevel === 'opportunity') rows = rows.filter((row) => row.opportunityScore >= 50);
    if (penetration === 'none') rows = rows.filter((row) => row.avatarPenetration <= 0);
    else if (penetration === 'low') rows = rows.filter((row) => row.avatarPenetration > 0 && row.avatarPenetration <= 25);
    else if (penetration === 'mid') rows = rows.filter((row) => row.avatarPenetration > 25 && row.avatarPenetration <= 60);
    else if (penetration === 'high') rows = rows.filter((row) => row.avatarPenetration > 60);
    const outstandingCounts = {
      all: rows.length,
      open: rows.filter((row) => row.outstanding >= 0.01).length,
      settled: rows.filter((row) => row.outstanding <= 0).length,
    };
    const minOutstanding = search.get('minOutstanding');
    const maxOutstanding = search.get('maxOutstanding');
    if (minOutstanding) rows = rows.filter((row) => row.outstanding >= Number(minOutstanding));
    if (maxOutstanding != null && maxOutstanding !== '') rows = rows.filter((row) => row.outstanding <= Number(maxOutstanding));
    const sort = String(search.get('sort') || 'totalSales');
    rows.sort((left, right) => (right[sort] || 0) - (left[sort] || 0) || String(left.ledgerName).localeCompare(right.ledgerName));
    const total = rows.length;
    const offValue = Math.trunc(Number(search.get('offset')));
    const limitValue = Math.trunc(Number(search.get('limit')));
    const offset = Number.isFinite(offValue) && offValue > 0 ? offValue : 0;
    const limit = Number.isFinite(limitValue) && limitValue > 0 ? Math.min(limitValue, 1000) : 200;
    return { total, outstandingCounts, rows: rows.slice(offset, offset + limit), salesmen: [...new Set(rows.map((row) => row.salesman).filter(Boolean))].sort() };
  }

  retailerCelebrations(search) {
    const profiles = this.metadataRows('retailer_profiles');
    const withinDays = search.get('withinDays') ? Number(search.get('withinDays')) : 30;
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const cutoff = withinDays ? new Date(Date.now() + withinDays * 86400000).toISOString().slice(0, 10).replace(/-/g, '') : null;
    const nextOccurrence = (value) => {
      const [, , month, day] = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/) || [];
      if (!month) return null;
      const year = Number(today.slice(0, 4));
      const occurrence = `${year}${month}${day}`;
      return occurrence < today ? `${year + 1}${month}${day}` : occurrence;
    };
    const rows = [];
    for (const profile of profiles) for (const [field, type] of [['birthday', 'Birthday'], ['anniversary', 'Anniversary']]) {
      if (!profile[field]) continue;
      const occurrence = nextOccurrence(profile[field]);
      if (!occurrence || occurrence < today || (cutoff && occurrence > cutoff)) continue;
      rows.push({ firm: profile.firm, retailerLedgerName: profile.ledger_name, type, date: profile[field], nextOccurrence: occurrence, daysAway: Math.round((new Date(`${occurrence.slice(0, 4)}-${occurrence.slice(4, 6)}-${occurrence.slice(6, 8)}`) - new Date(`${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6, 8)}`)) / 86400000) });
    }
    return rows.sort((left, right) => left.daysAway - right.daysAway);
  }
  stockItemSearch(search) {
    const wh = this.warehouse();
    const matches = rankStockSearch(wh.stockSummary, String(search || ''), { metaOf: (row) => wh.itemMeta?.get(normName(row.name)) });
    return { rows: matches.map((row) => ({ name: row.name, group: row.group, closingQty: round2(row.closingQty), rate: row.rate })) };
  }

  productStatus(itemName) {
    if (!itemName) return { status: null };
    const key = ProductIntelligence.itemKey(this.warehouse().firm, itemName);
    const pi = this.metadataRows('product_intelligence').find((row) => row.item_key === key);
    const statuses = this.metadataRows('product_statuses').filter((row) => row.item_key === key).map((row) => row.status);
    return { status: !pi && !statuses.length ? null : { classification: pi ? pi.classification : null, statuses } };
  }
  async queryCanonicalRead(url, actor = null) {
    const wh = this.warehouse();
    const whs = [wh];
    const search = url.searchParams;
    const range = parseRange(search);
    const filters = parseFilters(search);
    const classes = CLASS_MAP[String(search.get('fact') || '')] || CLASS_MAP.sales;
    const text = (key, maximum = 180) => {
      const value = String(search.get(key) || '');
      if (value.length > maximum) fail(`${key} is too long`);
      return value;
    };
    const number = (key, fallback, maximum) => {
      const raw = search.get(key);
      if (raw == null || raw === '') return fallback;
      const value = Math.trunc(Number(raw));
      if (!Number.isFinite(value)) fail(`Invalid ${key}`);
      return Math.max(0, Math.min(value, maximum));
    };
    const path = url.pathname;

    if (path === '/api/orders/stock-items') return json(this.stockItemSearch(search.get('search') || ''));
    if (path === '/api/orders/product-status') return json(this.productStatus(search.get('itemName')));
    const productMetadata = this.productIntelligenceMetadata();
    if (path === '/api/product-intelligence/overview') return json(ProductIntelligence.piOverview(wh, productMetadata, search.get('from'), search.get('to')));
    if (path === '/api/product-intelligence/avatar-dashboard') return json(ProductIntelligence.piAvatarDashboard(wh, productMetadata, search.get('from'), search.get('to')));
    const productDetail = path.match(/^\/api\/product-intelligence\/products\/([^/]+)$/);    if (productDetail) return json(ProductIntelligence.piProductDetail(wh, productMetadata, productDetail[1]));
    if (path === '/api/product-intelligence/products') {
      const statusesValue = search.get('statuses');
      return json(ProductIntelligence.piProducts(wh, productMetadata, { classification: search.get('classification'), statuses: statusesValue ? JSON.parse(statusesValue) : undefined, stockGroup: search.get('stockGroup'), parentStockGroup: search.get('parentStockGroup'), rootStockGroup: search.get('rootStockGroup'), salesmen: search.get('salesmen'), search: search.get('search'), page: +(search.get('page') || 1), limit: +(search.get('limit') || 100), godown: search.get('godown') }));
    }
    if (path === '/api/product-intelligence/brand-groups') return json(ProductIntelligence.piBrandGroups(wh));
    if (path === '/api/product-intelligence/avatar-groups') return json(ProductIntelligence.piAvatarGroups(wh));
    if (path === '/api/product-intelligence/orphan-check') return json(ProductIntelligence.piOrphanCheck(wh, productMetadata));
    if (path === '/api/retailers/overview') return json(await withIamCrossDoBridge(this.env, this.ctx, { need: ['scoreWeights'], run: () => this.retailerOverview(range) }));
    if (path === '/api/retailers') return json(await withIamCrossDoBridge(this.env, this.ctx, { need: ['scoreWeights', 'users', 'permissionsByRole', 'salesmanProfileIndex', 'seniorMappings'], run: () => this.retailerList(search, range, actor) }));
    if (path === '/api/retailers/celebrations') return json({ rows: this.retailerCelebrations(search) });
    if (path === '/api/retailers/score-weights') {
      const { weights } = await withIamCrossDoBridge(this.env, this.ctx, { need: ['scoreWeights'], run: () => this.retailerState(range) });
      return json({ ok: true, weights, defaults: { ...DEFAULT_RETAILER_SCORE_WEIGHTS } });
    }
    if (path === '/api/hierarchy/roots') return json(HierarchyBuilder.getHierarchyRoots(whs, { type: search.get('type') === 'stockGroup' ? 'stockGroup' : 'ledgerGroup', classes, range }));
    if (path === '/api/hierarchy/children') return json(HierarchyBuilder.getHierarchyChildren(whs, { type: search.get('type') === 'stockGroup' ? 'stockGroup' : 'ledgerGroup', groupName: text('group'), classes, range }));
    if (path === '/api/salesman-distribution/overview') return json(HierarchyBuilder.getSalesmanDistributionOverview(whs, { classes, range }));
    if (path === '/api/salesman-distribution/node') return json(HierarchyBuilder.getSalesmanDistributionNode(whs, { groupName: text('group'), salesman: text('salesman'), classes, range }));
    if (path === '/api/outstanding') {
      const outstanding = Reports.computeOutstanding(whs);
      return json(search.get('type') === 'payable'
        ? { rows: outstanding.payable, total: { amount: outstanding.payableTotal, count: outstanding.payableCount } }
        : { rows: outstanding.receivable, total: { amount: outstanding.receivableTotal, count: outstanding.receivableCount } });
    }
    if (path === '/api/cashbank') {
      const rows = wh.ledgersArr.filter((ledger) => wh.isCashBank(ledger.name))
        .map((ledger) => ({ name: ledger.name, group: ledger.group, balance: Math.round(-ledger.closing * 100) / 100, firm: wh.name }))
        .sort((left, right) => right.balance - left.balance);
      return json({ rows, total: { amount: Math.round(rows.reduce((sum, row) => sum + row.balance, 0) * 100) / 100, count: rows.length } });
    }
    if (path === '/api/ledgers') {
      const query = text('q').toLowerCase();
      const rows = wh.ledgersArr.filter((ledger) => !query || ledger.name.toLowerCase().includes(query))
        .slice(0, 50).map((ledger) => ({ name: ledger.name, group: ledger.group, firm: wh.name, mobile: ledger.mobile || ledger.phone || '', balance: Math.round(-ledger.closing * 100) / 100, salesman: ledger.salesmen || '', kind: ledger.isCustomer ? 'customer' : ledger.isSupplier ? 'supplier' : '' }));
      return json({ rows });
    }
    if (path === '/api/voucher-types') return json({ rows: [...new Set(wh.vouchers.map((voucher) => voucher.type))].sort() });
    if (path === '/api/warehouse/godowns') return json({ rows: (wh.godowns || []).map((name) => ({ name, firm: wh.name })) });
    if (path === '/api/stock') return json(Reports.stockReport(whs, { groupBy: text('groupBy') || 'stockItem', search: text('search'), filters, godown: text('godown'), limit: number('limit', 0, 5000) }));
    if (path === '/api/item-movement') return json(Reports.itemMovement(whs, { range, search: text('search'), filters }));
    if (path === '/api/ledger-statement') return json(Reports.ledgerStatement(whs, { ledger: text('ledger'), range, filters }));
    if (path === '/api/daybook') return json(Reports.dayBook(whs, { range, voucherType: text('voucherType'), search: text('search') }));
    if (path === '/api/top') return json(Reports.topReport(whs, { range, limit: number('limit', 10, 500), filters }));
    if (path === '/api/inactive-customers') return json(Reports.inactiveCustomers(whs, { sinceDays: number('sinceDays', 90, 3650), filters }));
    if (path === '/api/inactive-items') return json(Reports.inactiveItems(whs, { sinceDays: number('sinceDays', 90, 3650), filters }));
    if (path === '/api/sales-orders') return json(Reports.pendingSalesOrders(whs, { range, search: text('search') }));
    if (path === '/api/purchase-orders') {
      const total = Number(wh.counts.purchase_orders || 0);
      return json({ rows: [], total: { amount: 0, count: 0 }, unavailable: true, warning: total > 0 ? 'Purchase orders table is empty.' : 'No purchase order data is available in the synced Tally export (purchase_orders / purchase_order_items synced 0 rows).' });
    }
    if (path === '/api/reconciliation') return json(Reports.reconcileRetailer(whs, { ledger: text('ledger'), rootStockGroup: text('rootStockGroup'), range }));
    if (path === '/api/trial-balance') return json(Reports.trialBalance(whs));
    if (path === '/api/pnl') return json(Reports.profitAndLoss(whs, range));
    if (path === '/api/balance-sheet') return json(Reports.balanceSheet(whs));
    if (path === '/api/vouchers') {
      const fact = String(search.get('fact') || '');
      return json(Reports.listVouchers(whs, { classes: fact ? CLASS_MAP[fact] : null, range, dim: text('dim'), value: text('value'), search: text('search'), filters }));
    }
    if (path === '/api/filter-options') {
      const field = text('field', 80);
      const query = text('q').toLowerCase();
      const limit = Math.min(number('limit', 200, 1000), 1000);
      const counts = new Map();
      const stock = Reports.isStockField(field);
      if (field === 'firm') counts.set(wh.name, 1);
      else if (stock) {
        for (const item of wh.itemMeta.values()) {
          const value = Reports.fieldValue(field, { name: item.name, directStockGroup: item.directStockGroup, parentStockGroup: item.parentStockGroup, rootStockGroup: item.rootStockGroup, stockGroupPath: item.stockGroupPath, category: item.category }, wh);
          if (value) counts.set(value, (counts.get(value) || 0) + 1);
        }
      } else if (field === 'voucherType') {
        for (const voucher of wh.vouchers) counts.set(voucher.type, (counts.get(voucher.type) || 0) + 1);
      } else if (field === 'bills' || field === 'voucherNumber') {
        for (const voucher of wh.vouchers) if (voucher.no) counts.set(voucher.no, (counts.get(voucher.no) || 0) + 1);
      } else {
        for (const ledger of wh.ledgersArr) {
          const value = Reports.fieldValue(field, { party: ledger.name }, wh);
          if (value) counts.set(value, (counts.get(value) || 0) + 1);
        }
      }
      let rows = [...counts.entries()].map(([value, count]) => ({ value, count }));
      if (query) {
        rows = rows.filter((row) => row.value.toLowerCase().includes(query) || fuzzyIncludes(query, row.value))
          .sort((left, right) => {
            const leftExact = left.value.toLowerCase().includes(query);
            const rightExact = right.value.toLowerCase().includes(query);
            return leftExact !== rightExact ? (leftExact ? -1 : 1) : right.count - left.count || (left.value < right.value ? -1 : 1);
          });
      } else rows.sort((left, right) => right.count - left.count || (left.value < right.value ? -1 : 1));
      return json({ field, label: Reports.FIELD_LABELS[field] || field, total: rows.length, rows: rows.slice(0, limit) });
    }
    if (path === '/api/hierarchy-diagnostics') return json({ companies: [{ company: wh.name, key: wh.key, ...wh.hierarchyDiagnostics() }] });
    const voucherMatch = path.match(/^\/api\/voucher\/([^/]+)\/([^/]+)$/);
    if (voucherMatch) {
      const metadata = this.getMetadata();
      if (!metadata || decodeURIComponent(voucherMatch[1]) !== metadata.companyId) fail('Company scope mismatch', 403);
      const detail = Reports.voucherDetail(wh, decodeURIComponent(voucherMatch[2]), filters);
      return json(detail || { error: 'Voucher not found' });
    }
    return null;
  }

  scopeReplacementRows(url, answer) {
    const kind = REPLACEMENT_SCOPED_READS[url.pathname];
    const requested = url.searchParams.get('firm');
    const own = this.getMetadata()?.companyId;
    if (!kind || !answer || !Array.isArray(answer.rows) || !requested || requested === '__combined__' || !own) return answer;
    const owners = replacementOwnerLookups(this.db, own);
    const aliases = companyAliases(this.env);
    const ownedHere = (owner) => currentCompany(aliases, owner) === requested;
    const keep = kind === 'case' ? (row) => ownedHere(owners.caseOf(row.id)) : (row) => ownedHere(owners.bundle(row.bundle_id ?? row.id));
    return { ...answer, rows: answer.rows.filter(keep) };
  }

  queryCompatibilityRead(url, actor, shardId) {
    if (url.pathname.startsWith('/api/customer-operations/') && !COMPANY_DATA_OPERATIONS_PATHS.has(url.pathname)) {
      const answer = this.scopeReplacementRows(url, queryCustomerOperationsRead({ database: this.db, warehouse: undefined, url: this.ownFirmUrl(url) }));
      if (answer !== undefined) return answer;
    }
    let warehouse;
    try { warehouse = this.warehouse(); } catch { warehouse = undefined; }
    const answer = queryCustomerOperationsRead({ database: this.db, warehouse, url: this.ownFirmUrl(url) }) ?? queryDispatchShortageRead({ database: this.db, warehouse, url }) ?? queryCreditControlRead({ database: this.db, warehouse, url, actor }) ?? querySchemeRead({ database: this.db, warehouse, url, actor, shardId }) ?? queryGeoRead({ database: this.db, warehouse, url, actor }) ?? queryMarketIntelligenceRead({ database: this.db, warehouse, url }) ?? querySalesTargetRead({ database: this.db, warehouse, url }) ?? queryAdvertisementRead({ database: this.db, warehouse, url }) ?? queryOrderRead({ database: this.db, warehouse, url, actor }) ?? queryFieldForceRead({ database: this.db, url, actor, shardId }) ?? queryTaskRead({ database: this.db, warehouse, url, actor }) ?? queryCollectionsRead({ database: this.db, warehouse, url }) ?? queryPrestigeRead({ database: this.db, warehouse, url }) ?? queryFormulaRead({ database: this.db, warehouse, url }) ?? queryProductTaskRead({ database: this.db, warehouse, url, actor }) ?? queryPointsRead({ database: this.db, warehouse, url, actor }) ?? queryGiftRead({ database: this.db, url, actor }) ?? queryAuditRead({ database: this.db, url, actor }) ?? queryGeoStoreRead({ database: this.db, url }) ?? queryProductStrategyRead({ database: this.db, warehouse, url, actor }) ?? queryAdvancedAnalyticsRead({ database: this.db, warehouse, url }) ?? querySelfServiceRead({ database: this.db, url, actor }) ?? querySearchRead({ database: this.db, warehouse, url }) ?? queryMarketIntelligenceOverridesRead({ database: this.db, url }) ?? queryRetailersRead({ database: this.db, warehouse, url, actor }) ?? queryRetailerAssignmentRead({ database: this.db, warehouse, url, actor }) ?? querySalesmanMobileBootstrap({ database: this.db, warehouse, url, actor }) ?? queryProductIntelligenceWriteRead({ database: this.db, warehouse, url }) ??queryAccountConfirmationRead({ database: this.db, warehouse, url, actor, shardId }) ?? queryAiQueryPlanRead({ database: this.db, warehouse, url, actor }) ?? queryAiCommandCentreRead({ database: this.db, warehouse, url, actor }) ?? queryAiOrderWriterRead({ database: this.db, warehouse, url, actor, shardId }) ?? queryWhatsAppRead({ database: this.db, url, actor }) ?? queryOrderDraftRead({ database: this.db, url, actor, shardId }) ?? queryDataQualityRead({ database: this.db, warehouse, url }) ?? querySyncQueueRead({ database: this.db, url, actor }) ?? queryPriceLevelsRead({ warehouse, url });
    return this.scopeSalesmanRows(url, actor, answer);
  }

  scopeSalesmanRows(url, actor, answer) {
    if (!answer || !Array.isArray(answer.rows) || !isSalesmanScopedRead(url.pathname)) return answer;
    return withScopedMetaDb(this.db, () => {
      const legacy = resolveLegacyActor(actor);
      if (!legacy || (legacy.role !== 'Salesman' && legacy.role !== 'Senior Salesman')) return answer;
      const visibleIds = Perm.visibleSalesmanUserIds(legacy);
      if (visibleIds === null) return answer;
      const kept = new Set(Assignment.filterRowsBySalesmanScope(answer.rows, visibleIds));
      const ids = new Set(visibleIds.map(Number));
      return { ...answer, rows: answer.rows.filter((row) => kept.has(row) || (row.assigned_to_user_id != null && ids.has(Number(row.assigned_to_user_id)))) };
    });
  }

  async aiOrderWriterWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryAiOrderWriterWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported AI Order Writer write path', 404);
    if ((payload?.pathname === '/api/ai-training/alias' || payload?.pathname === '/api/ai-training/note') && result?.ok && result?.id) {
      const shardId = await shardIdForCompany(this.env, payload?.body?.firm);
      result.id = encodeShardId(shardId, result.id);
    }
    return json(result, result?.ok === false ? 400 : 200); }

  async whatsappWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryWhatsAppWrite({ database: this.db, pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor, warehouse: this.warehouseOrUndefined() }) }); if (result === undefined) fail('Unsupported WhatsApp write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  async productTaskWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryProductTaskWrite({ database: this.db, pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Product Task write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  async formulaWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryFormulaWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor, method: payload?.method }) }); if (result === undefined) fail('Unsupported Formula write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  async prestigeWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryPrestigeWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Retailer Prestige write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  async creditControlWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryCreditControlWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Credit Control write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  async collectionsWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryCollectionsWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Collections write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  async fieldForceWrite(request) {
    const payload = await request.json();
    const body = { ...(payload?.body || {}) };
    if (body.photoDataUrl) {
      const match = /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/.exec(body.photoDataUrl);
      if (!match) fail('Unrecognized photo format');
      const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
      const MAX_VISIT_PHOTO_BYTES = 2_000_000;
      if (bytes.length > MAX_VISIT_PHOTO_BYTES) fail('Photo exceeds the server size limit');
      const companyId = String(body.firm || '');
      const visitIdMatch = String(payload?.pathname || '').match(/^\/api\/field-force\/visits\/(\d+)\/end$/);
      const file = await putFile(this.env.AVATAR_FILES, { companyId, category: 'field-force-visits', objectId: crypto.randomUUID(), filename: `visit-${visitIdMatch?.[1] || 'x'}.${match[1] === 'jpg' ? 'jpeg' : match[1]}`, mimeType: `image/${match[1] === 'jpg' ? 'jpeg' : match[1]}`, bytes });
      delete body.photoDataUrl;
      body.photoPath = file.key;
    }
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryFieldForceWrite({ database: this.db, pathname: String(payload?.pathname || ''), body, actor: payload?.actor }) });
    if (result === undefined) fail('Unsupported Field Force write path', 404);
    if (payload?.pathname === '/api/field-force/visits/start' && result?.ok && result?.id) {
      const shardId = await shardIdForCompany(this.env, body.firm);
      result.id = encodeShardId(shardId, result.id);
    }
    return json(result, result?.ok === false ? 400 : 200);
  }
  async fieldForceVisitPhotoDownload(request) {
    const url = new URL(request.url);
    const visitId = Number(url.searchParams.get('id'));
    const companyId = url.searchParams.get('companyId') || '';
    if (!Number.isFinite(visitId) || visitId <= 0) fail('A valid visit id is required.');
    const visit = getVisitPhotoRecord({ database: this.db, visitId, company: companyId });
    if (!visit || !visit.photo_path) return json({ error: 'No photo for this visit' }, 404);
    const stored = await getFile(this.env.AVATAR_FILES, visit.photo_path);
    if (!stored) return json({ error: 'Photo file not found' }, 404);
    return new Response(stored.bytes, { status: 200, headers: { 'content-type': stored.mimeType || 'image/jpeg', 'cache-control': 'private, no-store' } });
  }

  async taskWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryTaskWrite({ database: this.db, pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Task write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  async priceLevelsRatesRead(request) { const payload = await request.json(); return json(queryPriceLevelsRatesWrite({ warehouse: this.warehouseOrUndefined(), body: payload?.body })); }

  async orderWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryOrderWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Order Management write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  async advertisementWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryAdvertisementWrite({ database: this.db, pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Advertisement write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  async salesTargetWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => querySalesTargetWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Sales Targets write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  ownFirm(firm) {
    const own = this.getMetadata()?.companyId;
    return own && firm !== '__combined__' ? own : firm;
  }
  ownFirmUrl(url) {
    if (!url.pathname.startsWith('/api/customer-operations/') || !url.searchParams.get('firm')) return url;
    const scoped = new URL(url);
    scoped.searchParams.set('firm', this.ownFirm(url.searchParams.get('firm')));
    return scoped;
  }
  ownFirmBody(body) {
    return body && typeof body === 'object' && typeof body.firm === 'string' && body.firm.trim() ? { ...body, firm: this.ownFirm(body.firm.trim()) } : body;
  }

  async customerOperationsWrite(request) { const payload = await request.json();
    let ownerCompany = typeof payload?.companyId === 'string' && payload.companyId && payload.companyId !== '__combined__' && /^\/api\/customer-operations\/replacement/.test(String(payload?.pathname || '')) ? payload.companyId : null;
    let lastBundleId = 0; let lastCaseId = 0;
    if (ownerCompany) { try { lastBundleId = Number(this.db.prepare('SELECT coalesce(max(id), 0) AS id FROM replacement_bundles').get()?.id || 0); lastCaseId = Number(this.db.prepare('SELECT coalesce(max(id), 0) AS id FROM replacement_cases').get()?.id || 0); } catch { ownerCompany = null;  } }
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryCustomerOperationsWrite({ database: this.db, pathname: String(payload?.pathname || ''), body: this.ownFirmBody(payload?.body), actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Customer Operations write path', 404);
    if (ownerCompany && result?.ok !== false) { ensureBundleOwnerSchema(this.db); this.db.prepare('INSERT OR IGNORE INTO _replacement_bundle_owners (bundle_id, company_id, set_at) SELECT id, ?, ? FROM replacement_bundles WHERE id > ?').run(ownerCompany, nowIso(), lastBundleId); this.db.prepare('INSERT OR IGNORE INTO _replacement_case_owners (case_id, company_id, set_at) SELECT id, ?, ? FROM replacement_cases WHERE id > ?').run(ownerCompany, nowIso(), lastCaseId); } if (Array.isArray(result?.deletedAttachmentPaths)) { for (const key of result.deletedAttachmentPaths) { try { await deleteFile(this.env.AVATAR_FILES, key); } catch {  } } delete result.deletedAttachmentPaths; } return json(result, result?.ok === false ? 400 : 200); }
  async mobileSyncBatchWrite(request) { const payload = await request.json(); const result = processMobileSyncBatch({ database: this.db, body: this.ownFirmBody(payload?.body), actor: payload?.actor }); return json(result, 200); }
  async mobileReplacementBundlesRead(request) { const url = new URL(request.url); const firm = this.ownFirm(url.searchParams.get('firm')); const replacementCompany = request.headers.get('x-avatar-replacement-company') || null; const result = readReplacementBundles({ database: this.db, firm, replacementCompany, aliases: companyAliases(this.env) }); return json(result, 200); }
  mobileServiceRead(request, reader) {
    const url = new URL(request.url);
    const actor = { id: request.headers.get('x-avatar-user-id') || '', name: request.headers.get('x-avatar-user-name') || '', role: request.headers.get('x-avatar-user-role') || '', email: request.headers.get('x-avatar-user-email') || '', serviceRole: request.headers.get('x-avatar-service-role') || '', serviceCentreId: request.headers.get('x-avatar-service-centre') || '' };
    const result = reader({ database: this.db, firm: this.ownFirm(url.searchParams.get('firm')), actor });
    return json(result, result?.ok === false ? 403 : 200);
  }
  async serviceLegacyImport(request) {
    const body = await request.json();
    const companyId = safeSegment(body.companyId, 'company id');
    this.claimNonce(request);
    const own = this.getMetadata()?.companyId;
    if (!own || own !== companyId) fail('Company Durable Object identity mismatch', 409);
    const result = importServiceLegacy({ database: this.db, firm: own, snapshotText: body.snapshotText, expectedSha256: body.expectedSha256, dryRun: body.dryRun !== false, author: 'legacy-migration' });
    this.clearReadCache();
    return json(result, result?.ok === false ? 400 : 200);
  }
  async replacementAccountChanged(request) { const body = await request.json(); const result = applyReplacementAccountChange({ database: this.db, userId: body?.userId, name: body?.name, replacementCompany: body?.replacementCompany || null }); this.clearReadCache(); return json({ ok: true, ...result }, 200); }

  async giftsWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryGiftWrite({ database: this.db, pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Gifts write path', 404); return json(result, result?.ok === false ? 400 : 200); }

  async geoStoreWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryGeoStoreWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Geo write path', 404); return json(result, result?.ok === false ? 400 : 200); }
  async retailerAssignmentWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryRetailerAssignmentWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported retailer-assignment write path', 404); return json(result, result?.ok === false ? 400 : 200); }
  async orderDraftWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryOrderDraftWrite({ database: this.db, warehouse: this.warehouse(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Order Draft write path', 404);
    if (payload?.pathname === '/api/order-drafts' && result?.ok && result?.draftId) { const shardId = await shardIdForCompany(this.env, payload?.body?.firm); result.draftId = encodeShardId(shardId, result.draftId); }
    if (payload?.pathname === '/api/order-drafts/paste-chat' && result?.ok && Array.isArray(result?.drafts)) { const shardId = await shardIdForCompany(this.env, payload?.body?.firm); for (const d of result.drafts) d.id = encodeShardId(shardId, d.id); }
    return json(result, result?.ok === false ? 400 : 200); }
  async productStrategyWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryProductStrategyWrite({ database: this.db, pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported Product Strategy write path', 404); return json(result, result?.ok === false ? 400 : 200); }
  async selfServiceWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => querySelfServiceWrite({ database: this.db, pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported self-service write path', 404); return json(result, result?.ok === false ? 400 : 200); }
  async comparativeWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryComparativeWrite({ database: this.db, warehouse: this.warehouse(), pathname: String(payload?.pathname || ''), body: payload?.body }) }); if (result === undefined) fail('Unsupported comparative write path', 404); return json(result); }
  async dispatchShortageWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryDispatchShortageWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported dispatch/shortage write path', 404); return json(result, result?.ok === false ? 400 : 200); }
  async marketIntelligenceOverridesWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryMarketIntelligenceOverridesWrite({ database: this.db, pathname: String(payload?.pathname || ''), body: payload?.body }) }); if (result === undefined) fail('Unsupported market intelligence overrides write path', 404); return json(result); }
  async schemeWrite(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => querySchemeWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) });
    if (result === undefined) fail('Unsupported scheme write path', 404);
    if (result?.filePath) { try { await deleteFile(this.env.AVATAR_FILES, result.filePath); } catch {  } }
    const { filePath: _filePath, ...clientResult } = result || {};
    return json(clientResult, result?.ok === false ? 400 : 200);
  }
  async schemeNoticeFileUpload(request) {
    const url = new URL(request.url);
    const actorId = request.headers.get('x-avatar-user-id');
    const actor = actorId ? { id: actorId, name: request.headers.get('x-avatar-user-name') || '', role: request.headers.get('x-avatar-user-role') || '', email: request.headers.get('x-avatar-user-email') || '' } : null;
    const companyId = url.searchParams.get('companyId') || '';
    const title = (url.searchParams.get('title') || '').trim();
    if (!title) fail('A title is required.');
    const filename = url.searchParams.get('filename') || 'notice';
    const mimeType = request.headers.get('content-type') || 'application/octet-stream';
    const bytes = new Uint8Array(await request.arrayBuffer());
    const MAX_NOTICE_FILE_BYTES = 15 * 1024 * 1024;
    if (bytes.length === 0) fail('A file is required.');
    if (bytes.length > MAX_NOTICE_FILE_BYTES) fail(`File is ${(bytes.length / 1024 / 1024).toFixed(2)}MB, larger than the ${(MAX_NOTICE_FILE_BYTES / 1024 / 1024).toFixed(0)}MB limit.`, 413);
    const permitted = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => actorHasCapability(actor, 'createSchemes') });
    if (!permitted) fail('Not permitted', 403);
    const file = await putFile(this.env.AVATAR_FILES, { companyId, category: 'scheme-notices', objectId: crypto.randomUUID(), filename, mimeType, bytes });
    const body = { schemeId: url.searchParams.get('schemeId') || null, firm: url.searchParams.get('firm') || null, title, description: url.searchParams.get('description') || null };
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => createNoticeWithFile({ database: this.db, body, actor, file }) });
    if (result?.id) { const shardId = await shardIdForCompany(this.env, companyId); result.id = encodeShardId(shardId, result.id); }
    return json(result);
  }
  async schemeNoticeFileDownload(request) {
    const url = new URL(request.url);
    const id = Number(url.searchParams.get('id'));
    if (!Number.isFinite(id) || id <= 0) fail('A valid notice id is required.');
    const notice = getNoticeForFileDownload({ database: this.db, id });
    if (!notice || !notice.file_path) return json({ error: 'No file on this notice' }, 404);
    const stored = await getFile(this.env.AVATAR_FILES, notice.file_path);
    if (!stored) return json({ error: 'No file on this notice' }, 404);
    return new Response(stored.bytes, { status: 200, headers: { 'content-type': notice.file_mime || stored.mimeType, 'content-disposition': `attachment; filename="${(notice.file_name || stored.filename || 'notice').replace(/"/g, '')}"` } });
  }
  async accountConfirmationWrite(request) {
    const payload = await request.json();
    const pathname = String(payload?.pathname || '');
    const needsSettings = /\/(invite|reissue)$/.test(pathname);
    const need = needsSettings ? ['users', 'salesmanProfileIndex', 'permissionsByRole', 'accountConfirmationSettings'] : ['users', 'salesmanProfileIndex', 'permissionsByRole'];
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need, run: () => queryAccountConfirmationWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname, body: payload?.body, actor: payload?.actor, publicAppUrl: this.env.NATIVE_PUBLIC_APP_URL || null }) });
    if (result === undefined) fail('Unsupported Account Confirmation write path', 404);
    if (payload?.pathname === '/api/account-confirmation/campaigns' && result?.ok && result?.campaignId) { const shardId = await shardIdForCompany(this.env, payload?.body?.firm); result.campaignId = encodeShardId(shardId, result.campaignId); }
    if (result?.ok && result?.token && payload?.companyId) registerPublicId(this.env, this.ctx, { kind: PUBLIC_TOKEN_KIND, id: sha256Hex(result.token), companyId: payload.companyId });
    if (result?.ok && result?.requestId && payload?.companyId && /^\/api\/account-confirmation\/snapshots\/\d+\/invite$/.test(String(payload?.pathname || ''))) {
      const shardId = await shardIdForCompany(this.env, payload.companyId);
      result.requestId = encodeShardId(shardId, result.requestId);
    }
    return json(result, result?.ok === false ? 400 : 200); }
  async accountConfirmationGenerateSnapshotDirect(request) {
    const body = await request.json();
    const warehouseFirm = this.warehouse().name;
    const gathered = withScopedWarehouse(this.warehouse(), () => withScopedMetaDb(this.db, () => computeStatementSync({
      firm: warehouseFirm, retailerLedgerName: body?.retailerLedgerName, cutoffDate: body?.cutoffDate, periodStart: body?.periodStart,
      generatedBy: body?.actor?.name, forceStale: body?.forceStale, staleOverrideReason: body?.staleOverrideReason, supersedesId: body?.supersedesId,
    })));
    if (!gathered.ok) return json(gathered, 400);
    const pdf = await generateSnapshotPdf(gathered.pdfInput);
    gathered.snapshot.pdfHash = sha256Hex(pdf.pdfBytes);
    const file = await putFile(this.env.AVATAR_FILES, { companyId: body?.firm, category: 'account-confirmation-snapshots', objectId: crypto.randomUUID(), filename: pdf.filename, mimeType: pdf.contentType, bytes: pdf.pdfBytes });
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => createAccountConfirmationSnapshot({ database: this.db, actor: body?.actor, snapshot: gathered.snapshot, entries: gathered.entries, pdfR2Key: file.key }) });
    if (result?.ok && result?.snapshotId) { const shardId = await shardIdForCompany(this.env, body?.firm); result.snapshotId = encodeShardId(shardId, result.snapshotId); }
    if (result?.ok) {
      result.statementNumber = gathered.snapshot.statementNumber;
      result.contentHash = gathered.snapshot.contentHash;
      result.pdfHash = gathered.snapshot.pdfHash;
      result.staleSyncHours = gathered.staleSyncHours;
    }
    return json(result, result?.ok === false ? 400 : 200);
  }
  async accountConfirmationSnapshotWrite(request) {
    const payload = await request.json();
    const bytes = Uint8Array.from(atob(payload?.contentBase64 || ''), (c) => c.charCodeAt(0));
    const file = await putFile(this.env.AVATAR_FILES, { companyId: payload?.snapshot?.firm, category: 'account-confirmation-snapshots', objectId: crypto.randomUUID(), filename: payload?.filename, mimeType: payload?.contentType, bytes });
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => createAccountConfirmationSnapshot({ database: this.db, actor: payload?.actor, snapshot: payload?.snapshot, entries: payload?.entries || [], pdfR2Key: file.key }) });
    if (result?.ok && result?.snapshotId) { const shardId = await shardIdForCompany(this.env, payload?.snapshot?.firm); result.snapshotId = encodeShardId(shardId, result.snapshotId); }
    return json(result, result?.ok === false ? 400 : 200);
  }
  async accountConfirmationSnapshotPdfDownload(request) {
    const url = new URL(request.url);
    const id = Number(url.searchParams.get('id'));
    if (!Number.isFinite(id) || id <= 0) fail('A valid snapshot id is required.');
    const snapshot = getSnapshotForPdfDownload({ database: this.db, id });
    if (!snapshot || !snapshot.pdf_r2_key) return json({ error: 'Statement PDF not found' }, 404);
    const stored = await getFile(this.env.AVATAR_FILES, snapshot.pdf_r2_key);
    if (!stored) return json({ error: 'Statement PDF not found' }, 404);
    return new Response(stored.bytes, { status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${snapshot.statement_number.replace(/"/g, '')}.pdf"` } });
  }
  async evidenceSnapshotVerify(request) {
    const url = new URL(request.url);
    const actorId = request.headers.get('x-avatar-user-id');
    const actor = actorId ? { id: actorId, name: request.headers.get('x-avatar-user-name') || '', role: request.headers.get('x-avatar-user-role') || '', email: request.headers.get('x-avatar-user-email') || '' } : null;
    const id = Number(url.searchParams.get('id'));
    if (!Number.isFinite(id) || id <= 0) fail('A valid snapshot id is required.');
    const gathered = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => gatherSnapshotForVerify({ database: this.db, id, actor }) });
    if (!gathered.ok) return json(gathered, 404);
    const result = await finishSnapshotVerify({ env: this.env, snapshot: gathered.snapshot, entries: gathered.entries });
    if (result.ok && result.snapshotId != null) { const shardId = await shardIdForCompany(this.env, url.searchParams.get('companyId') || ''); result.snapshotId = encodeShardId(shardId, result.snapshotId); }
    return json(result, result.ok === false ? 404 : 200);
  }
  async evidenceBundle(request) {
    const url = new URL(request.url);
    const actorId = request.headers.get('x-avatar-user-id');
    const actor = actorId ? { id: actorId, name: request.headers.get('x-avatar-user-name') || '', role: request.headers.get('x-avatar-user-role') || '', email: request.headers.get('x-avatar-user-email') || '' } : null;
    const requestId = Number(url.searchParams.get('requestId'));
    if (!Number.isFinite(requestId) || requestId <= 0) fail('A valid request id is required.');
    const gathered = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => gatherEvidenceBundle({ database: this.db, requestId, actor }) });
    if (!gathered.ok) return json(gathered, 404);
    const result = await finishEvidenceBundle({ env: this.env, gathered });
    if (result.ok) {
      const shardId = await shardIdForCompany(this.env, url.searchParams.get('companyId') || '');
      if (result.request?.id != null) result.request.id = encodeShardId(shardId, result.request.id);
      if (result.request?.snapshot_id != null) result.request.snapshot_id = encodeShardId(shardId, result.request.snapshot_id);
      if (result.snapshot?.id != null) result.snapshot.id = encodeShardId(shardId, result.snapshot.id);
      if (result.snapshotIntegrity?.snapshotId != null) result.snapshotIntegrity.snapshotId = encodeShardId(shardId, result.snapshotIntegrity.snapshotId);
      if (Array.isArray(result.disputes)) for (const d of result.disputes) {
        if (d?.id != null) d.id = encodeShardId(shardId, d.id);
        if (Array.isArray(d?.attachments)) for (const a of d.attachments) if (a?.id != null) a.id = encodeShardId(shardId, a.id);
      }
    }
    return json(result, result.ok === false ? 404 : 200);
  }
  async publicInvitationSummary(request) {
    const url = new URL(request.url);
    const token = url.searchParams.get('token') || '';
    if (!token) return json({ ok: false, error: 'This confirmation link is invalid.' }, 400);
    const result = invitationSummaryCloud({ database: this.db, token });
    return json(result, result.ok === false ? 404 : 200);
  }
  async publicOtpRequest(request) {
    const body = await request.json();
    const gathered = await withIamCrossDoBridge(this.env, this.ctx, { need: ['accountConfirmationSettings'], run: () => gatherOtpRequest({ database: this.db, token: String(body?.token || '') }) });
    if (!gathered.ok) return json(gathered, 400);
    const result = await finalizeOtpRequest({
      database: this.db, requestId: gathered.requestId, phone: gathered.phone, code: gathered.code,
      maxAttempts: gathered.maxAttempts, expiryMinutes: gathered.expiryMinutes,
    });
    return json(result, result.ok === false ? 400 : 200);
  }
  async publicOtpVerify(request) {
    const url = new URL(request.url);
    const companyId = url.searchParams.get('companyId') || '';
    const body = await request.json();
    const gathered = gatherOtpVerify({ database: this.db, token: String(body?.token || ''), challengeId: body?.challengeId });
    if (!gathered.ok) return json(gathered, 400);
    const ipAddress = request.headers.get('x-avatar-client-ip') || null;
    const userAgent = request.headers.get('x-avatar-client-user-agent') || null;
    const { lookups: verifyLookups } = await callIdentity(this.env, '/identity/lookups', { need: ['accountConfirmationSettings'] });
    const result = await finalizeOtpVerify({
      database: this.db, challenge: gathered.challenge, requestId: gathered.requestId, retailerId: gathered.retailerId,
      phone: gathered.phone, code: String(body?.code || ''), ipAddress, userAgent,
      accountConfirmationSettings: verifyLookups.accountConfirmationSettings,
    });
    if (result.ok && result.sessionToken) registerPublicId(this.env, this.ctx, { kind: PUBLIC_SESSION_KIND, id: sha256Hex(result.sessionToken), companyId });
    return json(result, result.ok === false ? 400 : 200);
  }
  async publicStatement(request) {
    const sessionToken = request.headers.get('x-avatar-portal-session') || '';
    const result = getStatementForSessionCloud({ database: this.db, sessionToken });
    return json(result, result.ok === false ? 401 : 200);
  }
  async publicTerms(request) {
    const sessionToken = request.headers.get('x-avatar-portal-session') || '';
    const result = getTermsForSessionCloud({ database: this.db, sessionToken });
    return json(result, result.ok === false ? 401 : 200);
  }
  async publicConfirmFull(request) {
    const sessionToken = request.headers.get('x-avatar-portal-session') || '';
    const body = await request.json();
    const ipAddress = request.headers.get('x-avatar-client-ip') || null;
    const userAgent = request.headers.get('x-avatar-client-user-agent') || null;
    const result = submitFullConfirmationCloud({ database: this.db, sessionToken, body, meta: { ipAddress, userAgent } });
    return json(result, result.ok === false ? 400 : 200);
  }
  async publicConfirmPartial(request) {
    const url = new URL(request.url);
    const companyId = url.searchParams.get('companyId') || '';
    const sessionToken = request.headers.get('x-avatar-portal-session') || '';
    const body = await request.json();
    const ipAddress = request.headers.get('x-avatar-client-ip') || null;
    const userAgent = request.headers.get('x-avatar-client-user-agent') || null;
    const result = submitPartialConfirmationCloud({ database: this.db, sessionToken, body, meta: { ipAddress, userAgent } });
    if (result?.ok && result?.disputeId && companyId) { const shardId = await shardIdForCompany(this.env, companyId); result.disputeId = encodeShardId(shardId, result.disputeId); }
    return json(result, result.ok === false ? 400 : 200);
  }
  async publicDisputeAttachmentUpload(request) {
    const url = new URL(request.url);
    const companyId = url.searchParams.get('companyId') || '';
    const disputeId = Number(url.searchParams.get('disputeId'));
    if (!Number.isFinite(disputeId) || disputeId <= 0) fail('A valid dispute id is required.');
    const sessionToken = request.headers.get('x-avatar-portal-session') || '';
    const filename = url.searchParams.get('filename') || 'attachment';
    const mimeType = request.headers.get('content-type') || 'application/octet-stream';
    const bytes = new Uint8Array(await request.arrayBuffer());
    const MAX_DISPUTE_ATTACHMENT_BYTES = 20 * 1024 * 1024;
    if (bytes.length === 0) return json({ ok: false, error: 'A file (JPEG/PNG/WebP/HEIC/PDF, max 20MB) is required.' }, 400);
    if (bytes.length > MAX_DISPUTE_ATTACHMENT_BYTES) return json({ ok: false, error: `File is ${(bytes.length / 1024 / 1024).toFixed(2)}MB, larger than the 20MB limit.` }, 400);
    if (!looksLikeAllowedAttachmentBytes(bytes)) return json({ ok: false, error: BAD_ATTACHMENT_FILE_TYPE_ERROR }, 400);
    const disputeItemId = url.searchParams.get('disputeItemId') || undefined;
    const file = await putFile(this.env.AVATAR_FILES, { companyId, category: 'account-confirmation-disputes', objectId: crypto.randomUUID(), filename, mimeType, bytes });
    const result = createDisputeAttachmentAsRetailer({ database: this.db, sessionToken, disputeId, disputeItemId, file });
    if (result?.ok && result?.id) { const shardId = await shardIdForCompany(this.env, companyId); result.id = encodeShardId(shardId, result.id); }
    return json(result, result?.ok === false ? 400 : 200);
  }
  async publicDisputeAttachmentDownload(request) {
    const url = new URL(request.url);
    const attachmentId = Number(url.searchParams.get('id'));
    if (!Number.isFinite(attachmentId) || attachmentId <= 0) fail('A valid attachment id is required.');
    const sessionToken = request.headers.get('x-avatar-portal-session') || '';
    const gathered = getAttachmentForRetailerDownloadRecord({ database: this.db, sessionToken, attachmentId });
    if (!gathered.ok) return json(gathered, 404);
    const attachment = gathered.attachment;
    const stored = await getFile(this.env.AVATAR_FILES, attachment.stored_path);
    if (!stored) return json({ ok: false, error: 'File is no longer available.' }, 404);
    return new Response(stored.bytes, { status: 200, headers: { 'content-type': attachment.mime_type || stored.mimeType, 'content-disposition': `attachment; filename="${(attachment.original_file_name || stored.filename || 'attachment').replace(/"/g, '')}"` } });
  }
  async publicPhoneLookup(request) {
    const body = await request.json();
    const result = phoneLookupCloud({ database: this.db, phone: String(body?.phone || '') });
    return json(result);
  }
  async publicPhoneSelect(request) {
    const url = new URL(request.url);
    const companyId = url.searchParams.get('companyId') || '';
    const body = await request.json();
    const ipAddress = request.headers.get('x-avatar-client-ip') || null;
    const userAgent = request.headers.get('x-avatar-client-user-agent') || null;
    const { lookups: selectLookups } = await callIdentity(this.env, '/identity/lookups', { need: ['accountConfirmationSettings'] });
    const result = phoneSelectCloud({ database: this.db, phone: String(body?.phone || ''), requestId: Number(body?.requestId), ipAddress, userAgent, accountConfirmationSettings: selectLookups.accountConfirmationSettings });
    if (result.ok && result.sessionToken) registerPublicId(this.env, this.ctx, { kind: PUBLIC_SESSION_KIND, id: sha256Hex(result.sessionToken), companyId });
    return json(result, result.ok === false ? 400 : 200);
  }
  async orderLinkCatalogue(request) {
    const body = await request.json();
    const own = this.getMetadata()?.companyId;
    if (!own || body?.firm !== own) fail('This order link is for another company', 400);
    const result = withScopedMetaDb(this.db, () => withScopedWarehouse(this.warehouse(), () => OrderLink.catalogueFor({ firm: own, ledger: String(body?.ledger || '') })));
    return json(result, result.ok === false ? 404 : 200);
  }
  async orderLinkPlace(request) {
    const body = await request.json();
    const own = this.getMetadata()?.companyId;
    if (!own || body?.firm !== own) fail('This order link is for another company', 400);
    const result = await withIamCrossDoBridge(this.env, this.ctx, {
      need: ['users', 'salesmanProfileIndex', 'permissionsByRole'],
      run: () => withScopedMetaDb(this.db, () => withScopedWarehouse(this.warehouse(), () => OrderLink.placeOrder({
        firm: own, ledger: String(body?.ledger || ''), requestId: body?.requestId, items: body?.items, note: body?.note,
      }))),
    });
    return json(result, result.ok === false ? 400 : 200);
  }

  async whatsappIngestEvent(request) {
    this.claimNonce(request);
    const url = new URL(request.url);
    const body = await request.json();
    const event = { ...(body?.event || {}) };
    const own = this.getMetadata()?.companyId;
    if (own && event.identity?.authorizedFirm) event.identity = { ...event.identity, authorizedFirm: own };
    const result = ingestWhatsAppEvent({ database: this.db, warehouse: this.warehouse(), payload: event });
    if (result.ok && result.canonicalDraftId != null) { const shardId = await shardIdForCompany(this.env, url.searchParams.get('companyId') || ''); result.canonicalDraftId = encodeShardId(shardId, result.canonicalDraftId); }
    return json(result, result.ok === false ? 400 : 200);
  }
  async whatsappDraftApprove(request, id) {
    const payload = await request.json();
    const actor = payload?.actor;
    const result = await withIamCrossDoBridge(this.env, this.ctx, {
      need: ['users', 'salesmanProfileIndex', 'permissionsByRole'],
      run: () => {
        if (!actorHasAnyCapability(actor, ['createOrders', 'approveOrders'])) throw new Error('Not permitted');
        const author = resolveLegacyActor(actor)?.name || actor?.name || 'cloud-user';
        return approveWaOrderDraftCore({ database: this.db, warehouse: this.warehouse(), id, author, priceLevel: payload?.priceLevel || null });
      },
    });
    return json(result, result.ok === false ? 400 : 200);
  }
  async whatsappDraftReject(request, id) {
    const payload = await request.json();
    const actor = payload?.actor;
    const result = await withIamCrossDoBridge(this.env, this.ctx, {
      need: ['users', 'salesmanProfileIndex', 'permissionsByRole'],
      run: () => {
        if (!actorHasAnyCapability(actor, ['createOrders', 'approveOrders'])) throw new Error('Not permitted');
        const author = resolveLegacyActor(actor)?.name || actor?.name || 'cloud-user';
        return rejectWaOrderDraftCore({ database: this.db, warehouse: this.warehouse(), id, author, note: payload?.note });
      },
    });
    return json(result, result.ok === false ? 400 : 200);
  }
  async whatsappDraftCorrectLine(request, id) {
    const payload = await request.json();
    const actor = payload?.actor;
    const result = await withIamCrossDoBridge(this.env, this.ctx, {
      need: ['users', 'salesmanProfileIndex', 'permissionsByRole'],
      run: () => {
        if (!actorHasAnyCapability(actor, ['createOrders', 'approveOrders'])) throw new Error('Not permitted');
        const author = resolveLegacyActor(actor)?.name || actor?.name || 'cloud-user';
        return correctWaOrderDraftLineCore({ database: this.db, warehouse: this.warehouse(), draftId: id, logId: Number(payload?.logId), chosenItemName: payload?.chosenItemName, quantity: payload?.quantity, author, remember: payload?.remember });
      },
    });
    return json(result, result.ok === false ? 400 : 200);
  }
  async campaignLaunchPrepare(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => prepareCampaignLaunch({ database: this.db, warehouse: this.warehouse(), campaignId: Number(payload?.campaignId), actor: payload?.actor }) });
    return json(result, result?.ok === false ? 400 : 200);
  }
  async campaignLaunchInvite(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole', 'accountConfirmationSettings'], run: () => campaignLaunchInviteStep({ database: this.db, actor: payload?.actor, firm: payload?.firm, retailerLedgerName: payload?.retailerLedgerName, snapshotId: Number(payload?.snapshotId), campaignId: Number(payload?.campaignId), channel: payload?.channel, publicAppUrl: this.env.NATIVE_PUBLIC_APP_URL || null }) });
    if (result?.ok && result?.token) registerPublicId(this.env, this.ctx, { kind: PUBLIC_TOKEN_KIND, id: sha256Hex(result.token), companyId: payload?.firm });
    return json(result, result?.ok === false ? 400 : 200);
  }
  async campaignLogCommunication(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => campaignLogCommunicationStep({ database: this.db, actor: payload?.actor, requestId: Number(payload?.requestId), channel: payload?.channel, template: payload?.template, recipient: payload?.recipient, status: payload?.status, providerMessageId: payload?.providerMessageId }) });
    return json(result, result?.ok === false ? 400 : 200);
  }
  async campaignLaunchFinalize(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => finalizeCampaignLaunchBatch({ database: this.db, actor: payload?.actor, campaignId: Number(payload?.campaignId) }) });
    return json(result, result?.ok === false ? 400 : 200);
  }
  async reminderPrepare(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => prepareDueReminders({ database: this.db, actor: payload?.actor, campaignId: payload?.campaignId, firm: payload?.firm }) });
    return json(result, result?.ok === false ? 400 : 200);
  }
  async reminderReissue(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole', 'accountConfirmationSettings'], run: () => reminderReissueStep({ database: this.db, actor: payload?.actor, requestId: Number(payload?.requestId), publicAppUrl: this.env.NATIVE_PUBLIC_APP_URL || null }) });
    if (result?.ok && result?.token) registerPublicId(this.env, this.ctx, { kind: PUBLIC_TOKEN_KIND, id: sha256Hex(result.token), companyId: payload?.companyId });
    return json(result, result?.ok === false ? 400 : 200);
  }
  async reminderLog(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => reminderLogStep({ database: this.db, actor: payload?.actor, requestId: Number(payload?.requestId), channel: payload?.channel, template: payload?.template, recipient: payload?.recipient, status: payload?.status, providerMessageId: payload?.providerMessageId, reminderCount: Number(payload?.reminderCount) }) });
    return json(result, result?.ok === false ? 400 : 200);
  }
  async syncQueueWrite(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => querySyncQueueWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), body: payload?.body, actor: payload?.actor }) });
    return json(result, result?.ok === false ? 400 : 200);
  }
  async disputeAttachmentUpload(request) {
    const url = new URL(request.url);
    const actorId = request.headers.get('x-avatar-user-id');
    const actor = actorId ? { id: actorId, name: request.headers.get('x-avatar-user-name') || '', role: request.headers.get('x-avatar-user-role') || '', email: request.headers.get('x-avatar-user-email') || '' } : null;
    const companyId = url.searchParams.get('companyId') || '';
    const disputeId = Number(url.searchParams.get('disputeId'));
    if (!Number.isFinite(disputeId) || disputeId <= 0) fail('A valid dispute id is required.');
    const filename = url.searchParams.get('filename') || 'attachment';
    const mimeType = request.headers.get('content-type') || 'application/octet-stream';
    const bytes = new Uint8Array(await request.arrayBuffer());
    const MAX_DISPUTE_ATTACHMENT_BYTES = 20 * 1024 * 1024;
    if (bytes.length === 0) return json({ ok: false, error: 'A file (JPEG/PNG/WebP/HEIC/PDF, max 20MB) is required.' }, 400);
    if (bytes.length > MAX_DISPUTE_ATTACHMENT_BYTES) return json({ ok: false, error: `File is ${(bytes.length / 1024 / 1024).toFixed(2)}MB, larger than the 20MB limit.` }, 400);
    if (!looksLikeAllowedAttachmentBytes(bytes)) return json({ ok: false, error: BAD_ATTACHMENT_FILE_TYPE_ERROR }, 400);
    const disputeItemId = url.searchParams.get('disputeItemId') || undefined;
    const file = await putFile(this.env.AVATAR_FILES, { companyId, category: 'account-confirmation-disputes', objectId: crypto.randomUUID(), filename, mimeType, bytes });
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => createDisputeAttachmentWithFile({ database: this.db, disputeId, disputeItemId, actor, file }) });
    if (result?.ok && result?.id) { const shardId = await shardIdForCompany(this.env, companyId); result.id = encodeShardId(shardId, result.id); }
    return json(result, result?.ok === false ? 400 : 200);
  }
  async disputeAttachmentDownload(request) {
    const url = new URL(request.url);
    const attachmentId = Number(url.searchParams.get('id'));
    if (!Number.isFinite(attachmentId) || attachmentId <= 0) fail('A valid attachment id is required.');
    const attachment = getAttachmentForStaffDownloadRecord({ database: this.db, attachmentId });
    if (!attachment) return json({ error: 'Attachment not found.' }, 404);
    const stored = await getFile(this.env.AVATAR_FILES, attachment.stored_path);
    if (!stored) return json({ error: 'File is no longer available.' }, 404);
    return new Response(stored.bytes, { status: 200, headers: { 'content-type': attachment.mime_type || stored.mimeType, 'content-disposition': `attachment; filename="${(attachment.original_file_name || stored.filename || 'attachment').replace(/"/g, '')}"` } });
  }
  async complaintAttachmentUpload(request) {
    const url = new URL(request.url);
    const actorId = request.headers.get('x-avatar-user-id');
    const actor = actorId ? { id: actorId, name: request.headers.get('x-avatar-user-name') || '', role: request.headers.get('x-avatar-user-role') || '', email: request.headers.get('x-avatar-user-email') || '' } : null;
    const companyId = this.ownFirm(url.searchParams.get('companyId') || '');
    const complaintId = Number(url.searchParams.get('complaintId'));
    if (!Number.isFinite(complaintId) || complaintId <= 0) fail('A valid complaint id is required.');
    const idempotencyKey = url.searchParams.get('idempotencyKey') || '';
    if (idempotencyKey) {
      ensureMobileSyncSchema(this.db);
      const existing = ledgerGet(this.db, companyId, idempotencyKey);
      if (existing) {
        const attachment = getComplaintAttachmentForDownload({ database: this.db, firm: companyId, id: Number(existing.canonical_ref) });
        if (attachment) return json({ ok: true, id: Number(existing.canonical_ref) }, 200);
      }
    }
    const filename = url.searchParams.get('filename') || 'attachment';
    const mimeType = request.headers.get('content-type') || 'application/octet-stream';
    const bytes = new Uint8Array(await request.arrayBuffer());
    const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;
    if (bytes.length === 0) return json({ ok: false, error: 'A file (JPEG/PNG/WebP/HEIC/PDF, max 10MB) is required.' }, 400);
    if (bytes.length > MAX_EVIDENCE_BYTES) return json({ ok: false, error: `File is ${(bytes.length / 1024 / 1024).toFixed(2)}MB, larger than the 10MB limit.` }, 400);
    if (!looksLikeAllowedAttachmentBytes(bytes)) return json({ ok: false, error: BAD_ATTACHMENT_FILE_TYPE_ERROR }, 400);
    const file = await putFile(this.env.AVATAR_FILES, { companyId, category: 'service-complaint-evidence', objectId: crypto.randomUUID(), filename, mimeType, bytes });
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => createComplaintAttachmentWithFile({ database: this.db, complaintId, actor, file, firm: companyId }) });
    if (result?.ok && idempotencyKey) ledgerPutOnce(this.db, companyId, idempotencyKey, 'complaint_attachment', result.id);
    return json(result, result?.ok === false ? 400 : 200);
  }
  async complaintAttachmentDownload(request) {
    const url = new URL(request.url);
    const firm = this.ownFirm(url.searchParams.get('firm') || '');
    const id = Number(url.searchParams.get('id'));
    if (!Number.isFinite(id) || id <= 0) fail('A valid attachment id is required.');
    const attachment = getComplaintAttachmentForDownload({ database: this.db, firm, id });
    if (!attachment) return json({ error: 'Attachment not found.' }, 404);
    const stored = await getFile(this.env.AVATAR_FILES, attachment.storage_path);
    if (!stored) return json({ error: 'File is no longer available.' }, 404);
    return new Response(stored.bytes, { status: 200, headers: { 'content-type': attachment.mime_type || stored.mimeType, 'content-disposition': `attachment; filename="${(attachment.filename || stored.filename || 'attachment').replace(/"/g, '')}"` } });
  }
  async replacementAttachmentUpload(request) {
    const url = new URL(request.url);
    const actorId = request.headers.get('x-avatar-user-id');
    const actor = actorId ? { id: actorId, name: request.headers.get('x-avatar-user-name') || '', role: request.headers.get('x-avatar-user-role') || '', email: request.headers.get('x-avatar-user-email') || '' } : null;
    const companyId = this.ownFirm(url.searchParams.get('companyId') || '');
    const replacementId = Number(url.searchParams.get('replacementId'));
    if (!Number.isFinite(replacementId) || replacementId <= 0) fail('A valid replacement case id is required.');
    const idempotencyKey = url.searchParams.get('idempotencyKey') || '';
    if (idempotencyKey) {
      ensureMobileSyncSchema(this.db);
      const existing = ledgerGet(this.db, companyId, idempotencyKey);
      if (existing) {
        const attachment = getReplacementAttachmentForDownload({ database: this.db, firm: companyId, id: Number(existing.canonical_ref) });
        if (attachment) return json({ ok: true, id: Number(existing.canonical_ref) }, 200);
      }
    }
    const filename = url.searchParams.get('filename') || 'attachment';
    const mimeType = request.headers.get('content-type') || 'application/octet-stream';
    const bytes = new Uint8Array(await request.arrayBuffer());
    const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;
    if (bytes.length === 0) return json({ ok: false, error: 'A file (JPEG/PNG/WebP/HEIC/PDF, max 10MB) is required.' }, 400);
    if (bytes.length > MAX_EVIDENCE_BYTES) return json({ ok: false, error: `File is ${(bytes.length / 1024 / 1024).toFixed(2)}MB, larger than the 10MB limit.` }, 400);
    if (!looksLikeAllowedAttachmentBytes(bytes)) return json({ ok: false, error: BAD_ATTACHMENT_FILE_TYPE_ERROR }, 400);
    const file = await putFile(this.env.AVATAR_FILES, { companyId, category: 'replacement-case-evidence', objectId: crypto.randomUUID(), filename, mimeType, bytes });
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => createReplacementAttachmentWithFile({ database: this.db, replacementId, actor, file, firm: companyId }) });
    if (result?.ok && idempotencyKey) ledgerPutOnce(this.db, companyId, idempotencyKey, 'replacement_attachment', result.id);
    return json(result, result?.ok === false ? 400 : 200);
  }
  async replacementAttachmentDownload(request) {
    const url = new URL(request.url);
    const firm = this.ownFirm(url.searchParams.get('firm') || '');
    const id = Number(url.searchParams.get('id'));
    if (!Number.isFinite(id) || id <= 0) fail('A valid attachment id is required.');
    const attachment = getReplacementAttachmentForDownload({ database: this.db, firm, id });
    if (!attachment) return json({ error: 'Attachment not found.' }, 404);
    const stored = await getFile(this.env.AVATAR_FILES, attachment.storage_path);
    if (!stored) return json({ error: 'File is no longer available.' }, 404);
    return new Response(stored.bytes, { status: 200, headers: { 'content-type': attachment.mime_type || stored.mimeType, 'content-disposition': `attachment; filename="${(attachment.filename || stored.filename || 'attachment').replace(/"/g, '')}"` } });
  }
  async aiQueryPlanWrite(request) { const payload = await request.json(); const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryAiQueryPlanWrite({ database: this.db, warehouse: this.warehouse(), pathname: String(payload?.pathname || ''), body: payload?.body, actor: payload?.actor }) }); if (result === undefined) fail('Unsupported AI Query Plan write path', 404); return json(result, result?.ok === false ? 400 : 200); }
  async aiQueryPlanReport(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryAiQueryPlanReportSync({ database: this.db, warehouse: this.warehouse(), body: payload?.body, actor: payload?.actor }) });
    if (!result.ok) return json({ error: result.error }, result.status || 422);
    const buffer = await result.wb.xlsx.writeBuffer();
    return new Response(buffer, { status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${result.filename.replace(/"/g, '')}"` } });
  }

  async formulaExportReport(url, actor) {
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryFormulaExportReportSync({ database: this.db, warehouse: this.warehouseOrUndefined(), url, actor }) });
    if (!result.ok) return json({ error: result.error }, result.status || 422);
    if (result.format === 'csv') return new Response(result.text, { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${result.filename.replace(/"/g, '')}"` } });
    const wb = await buildExportWorkbook({ field: result.field, rows: result.rows, label: result.label });
    const buffer = await wb.xlsx.writeBuffer();
    return new Response(buffer, { status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${result.filename.replace(/"/g, '')}"` } });
  }
  async formulaHistoryExportReport(url, actor) {
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryFormulaHistoryExportReportSync({ database: this.db, url, actor }) });
    if (!result.ok) return json({ error: result.error }, result.status || 422);
    if (result.format === 'csv') return new Response(result.text, { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${result.filename}"` } });
    const wb = await buildHistoryWorkbook(result.rows);
    const buffer = await wb.xlsx.writeBuffer();
    return new Response(buffer, { status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${result.filename}"` } });
  }
  async aiCommandCentreReport(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryAiCommandCentreReportSync({ database: this.db, warehouse: this.warehouse(), body: payload?.body, actor: payload?.actor }) });
    if (!result.ok) return json({ error: result.error }, 422);
    const buffer = await result.wb.xlsx.writeBuffer();
    return new Response(buffer, { status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${result.filename.replace(/"/g, '')}"` } });
  }
  async aiCommandCentreAskDeterministic(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryAiCommandCentreAskDeterministicSync({ database: this.db, warehouse: this.warehouse(), body: payload?.body, actor: payload?.actor }) });
    if (result.ok === false) return json(result, 422);
    return json(result);
  }
  async aiCommandCentreExplainDeterministic(request) {
    const payload = await request.json();
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryAiCommandCentreExplainDeterministicSync({ database: this.db, warehouse: this.warehouse(), body: payload?.body, actor: payload?.actor }) });
    if (result.ok === false) return json(result, 422);
    return json(result);
  }
  async retailersWrite(request) {
    const payload = await request.json();
    const pathname = String(payload?.pathname || '');
    if (IDENTITY_OWNED_RETAILERS_WRITE_PATHS.has(pathname)) {
      const actor = payload?.actor;
      const caps = pathname === '/api/retailers/score-weights' ? ['publishFormulas', 'manageCreditControl'] : ['rollbackFormulaVersions', 'manageCreditControl'];
      const { permitted, author } = await withIamCrossDoBridge(this.env, this.ctx, {
        need: ['users', 'permissionsByRole'],
        run: () => {
          const legacy = resolveLegacyActor(actor);
          return { permitted: actorHasAnyCapability(actor, caps), author: legacy?.name || String(actor?.name || actor?.email || 'cloud-user').slice(0, 160) };
        },
      });
      if (!permitted) return json({ ok: false, error: 'Not permitted' }, 403);
      const { firm: _firm, ...body } = payload?.body || {};
      const identityBody = pathname === '/api/retailers/score-weights'
        ? { op: 'setScoreWeights', patch: body, author, note: body?.note }
        : { op: 'rollbackScoreWeights', versionId: body?.versionId, author };
      const result = await callIdentityRaw(this.env, '/identity/application-metadata/write', identityBody);
      return json(result, result?.ok === false ? 400 : 200);
    }
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'salesmanProfileIndex', 'permissionsByRole'], run: () => queryRetailersWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname, body: payload?.body, actor: payload?.actor }) });
    if (result === undefined) fail('Unsupported retailers write path', 404);
    return json(result, result?.ok === false ? 400 : 200);
  }

  async productIntelligenceWrite(request) {
    const payload = await request.json();
    const pathname = String(payload?.pathname || '');
    if (isProductIntelligenceIdentityWritePath(pathname)) {
      const result = await callIdentityRaw(this.env, '/identity/application-metadata/write', { op: 'piCreateRule', payload: payload?.body || {} });
      return json(result, result?.ok === false ? 400 : 200);
    }
    const result = queryProductIntelligenceWrite({ database: this.db, warehouse: this.warehouseOrUndefined(), pathname, body: payload?.body });
    if (result === undefined) fail('Unsupported Product Intelligence write path', 404);
    return json(result, result?.ok === false ? 400 : 200);
  }
  async productIntelligenceCombined(request) {
    const payload = await request.json();
    const pathname = String(payload?.pathname || '');
    const result = await withIamCrossDoBridge(this.env, this.ctx, { need: ['classificationRules'], run: () => queryProductIntelligenceCombined({ database: this.db, warehouse: this.warehouse(), pathname, body: payload?.body }) });
    if (result === undefined) fail('Unsupported Product Intelligence combined path', 404);
    return json(result, result?.ok === false ? 400 : 200);
  }
  async productIntelligenceApplyBrandRulesToUnknown(request) {
    const payload = await request.json();
    const result = applyBrandRulesToUnknown({ database: this.db, warehouse: this.warehouse(), ruleEntries: payload?.ruleEntries || [] });
    return json({ ok: true, ...result });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') this.clearReadCache();
    const key = readCacheKey(request, url);
    if (key) {
      try {
        this.assertEdge(request);
        this.ensureSchema();
        if (this.coldReadModelLoad) await this.coldReadModelLoad.catch(() => {});
        const hit = this.cachedRead(key);
        if (hit) { this.noteUserActivity(); return hit; }
      } catch (error) {
        return json({ ok: false, error: String(error?.message || error) }, Number(error?.status) || 400);
      }
    }
    const response = await this.route(request);
    if (isUserTraffic(url) && response.status !== 401) this.noteUserActivity();
    if (!key || response.status !== 200) return response;
    const body = await response.text();
    this.rememberRead(key, response, body);
    const headers = new Headers(response.headers);
    headers.set('x-avatar-read-cache', 'miss');
    return new Response(body, { status: response.status, headers });
  }

  async route(request) {
    try {
      this.assertEdge(request);
      this.ensureSchema();
      if (this.coldReadModelLoad) await this.coldReadModelLoad.catch(() => {});
      const url = new URL(request.url);
      if (request.method === 'POST' && url.pathname === '/compat/product-tasks/write') return await this.productTaskWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/formulas/write') return await this.formulaWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/retailer-prestige/write') return await this.prestigeWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/credit-control/write') return await this.creditControlWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/collections/write') return await this.collectionsWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/field-force/write') return await this.fieldForceWrite(request);
      if (request.method === 'GET' && url.pathname === '/compat/field-force/visit-photo') return await this.fieldForceVisitPhotoDownload(request);
      if (request.method === 'POST' && url.pathname === '/compat/tasks/write') return await this.taskWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/orders/write') return await this.orderWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/advertisement/write') return await this.advertisementWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/customer-operations/write') return await this.customerOperationsWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/customer-operations/complaint-attachment') return await this.complaintAttachmentUpload(request);
      if (request.method === 'GET' && url.pathname === '/compat/customer-operations/complaint-attachment') return await this.complaintAttachmentDownload(request);
      if (request.method === 'POST' && url.pathname === '/compat/customer-operations/replacement-attachment') return await this.replacementAttachmentUpload(request);
      if (request.method === 'GET' && url.pathname === '/compat/customer-operations/replacement-attachment') return await this.replacementAttachmentDownload(request);
      if (request.method === 'POST' && url.pathname === '/compat/mobile-sync/batch') return await this.mobileSyncBatchWrite(request);
      if (request.method === 'GET' && url.pathname === '/compat/mobile-sync/replacement-bundles') return await this.mobileReplacementBundlesRead(request);
      if (request.method === 'GET' && url.pathname === '/compat/mobile-sync/service-me') return this.mobileServiceRead(request, readServiceMe);
      if (request.method === 'GET' && url.pathname === '/compat/mobile-sync/service-state') return this.mobileServiceRead(request, readServiceState);
      if (request.method === 'GET' && url.pathname === '/compat/mobile-sync/service-legacy-users') return this.mobileServiceRead(request, listServiceLegacyUsers);
      if (request.method === 'POST' && url.pathname === '/compat/replacement/account-changed') return await this.replacementAccountChanged(request);
      if (request.method === 'POST' && url.pathname === '/compat/gifts/write') return await this.giftsWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/geo/write') return await this.geoStoreWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/retailer-assignments/write') return await this.retailerAssignmentWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/order-drafts/write') return await this.orderDraftWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/price-levels/rates') return await this.priceLevelsRatesRead(request);
      if (request.method === 'POST' && url.pathname === '/compat/pricing/facts') return await this.pricingFacts(request);
      if (request.method === 'POST' && url.pathname === '/compat/product-strategy/write') return await this.productStrategyWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/self-service/write') return await this.selfServiceWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/comparative/write') return await this.comparativeWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/dispatch-shortage/write') return await this.dispatchShortageWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/market-intelligence-overrides/write') return await this.marketIntelligenceOverridesWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/schemes/write') return await this.schemeWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/schemes/notice-file') return await this.schemeNoticeFileUpload(request);
      if (request.method === 'GET' && url.pathname === '/compat/schemes/notice-file') return await this.schemeNoticeFileDownload(request);
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/write') return await this.accountConfirmationWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/snapshot-write') return await this.accountConfirmationSnapshotWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/snapshot-generate-direct') return await this.accountConfirmationGenerateSnapshotDirect(request);
      if (request.method === 'GET' && url.pathname === '/compat/account-confirmation/snapshot-pdf') return await this.accountConfirmationSnapshotPdfDownload(request);
      if (request.method === 'GET' && url.pathname === '/compat/account-confirmation/evidence-snapshot') return await this.evidenceSnapshotVerify(request);
      if (request.method === 'GET' && url.pathname === '/compat/account-confirmation/evidence-bundle') return await this.evidenceBundle(request);
      if (request.method === 'GET' && url.pathname === '/compat/public-account-confirmation/invitation') return await this.publicInvitationSummary(request);
      if (request.method === 'POST' && url.pathname === '/compat/public-account-confirmation/otp-request') return await this.publicOtpRequest(request);
      if (request.method === 'POST' && url.pathname === '/compat/public-account-confirmation/otp-verify') return await this.publicOtpVerify(request);
      if (request.method === 'GET' && url.pathname === '/compat/public-account-confirmation/statement') return await this.publicStatement(request);
      if (request.method === 'GET' && url.pathname === '/compat/public-account-confirmation/terms') return await this.publicTerms(request);
      if (request.method === 'POST' && url.pathname === '/compat/public-account-confirmation/confirm-full') return await this.publicConfirmFull(request);
      if (request.method === 'POST' && url.pathname === '/compat/public-account-confirmation/confirm-partial') return await this.publicConfirmPartial(request);
      if (request.method === 'POST' && url.pathname === '/compat/public-account-confirmation/dispute-attachment') return await this.publicDisputeAttachmentUpload(request);
      if (request.method === 'GET' && url.pathname === '/compat/public-account-confirmation/dispute-attachment') return await this.publicDisputeAttachmentDownload(request);
      if (request.method === 'POST' && url.pathname === '/compat/public-account-confirmation/phone-lookup') return await this.publicPhoneLookup(request);
      if (request.method === 'POST' && url.pathname === '/compat/public-account-confirmation/phone-select') return await this.publicPhoneSelect(request);
      if (request.method === 'POST' && url.pathname === '/whatsapp/ingest-event') return await this.whatsappIngestEvent(request);
      if (request.method === 'POST' && url.pathname === '/order-link/catalogue') return await this.orderLinkCatalogue(request);
      if (request.method === 'POST' && url.pathname === '/order-link/place') return await this.orderLinkPlace(request);
      const waDraftApprove = url.pathname.match(/^\/compat\/whatsapp\/drafts\/(\d+)\/approve$/);
      if (request.method === 'POST' && waDraftApprove) return await this.whatsappDraftApprove(request, Number(waDraftApprove[1]));
      const waDraftReject = url.pathname.match(/^\/compat\/whatsapp\/drafts\/(\d+)\/reject$/);
      if (request.method === 'POST' && waDraftReject) return await this.whatsappDraftReject(request, Number(waDraftReject[1]));
      const waDraftCorrect = url.pathname.match(/^\/compat\/whatsapp\/drafts\/(\d+)\/correct-line$/);
      if (request.method === 'POST' && waDraftCorrect) return await this.whatsappDraftCorrectLine(request, Number(waDraftCorrect[1]));
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/campaign-launch-prepare') return await this.campaignLaunchPrepare(request);
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/campaign-launch-invite') return await this.campaignLaunchInvite(request);
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/campaign-log-communication') return await this.campaignLogCommunication(request);
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/campaign-launch-finalize') return await this.campaignLaunchFinalize(request);
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/reminder-prepare') return await this.reminderPrepare(request);
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/reminder-reissue') return await this.reminderReissue(request);
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/reminder-log') return await this.reminderLog(request);
      if (request.method === 'POST' && url.pathname === '/compat/sync-queue/write') return await this.syncQueueWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/account-confirmation/dispute-attachment') return await this.disputeAttachmentUpload(request);
      if (request.method === 'GET' && url.pathname === '/compat/account-confirmation/dispute-attachment') return await this.disputeAttachmentDownload(request);
      if (request.method === 'POST' && url.pathname === '/compat/ai-query-plan/write') return await this.aiQueryPlanWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/ai-order-writer/write') return await this.aiOrderWriterWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/ai-query-plan/report') return await this.aiQueryPlanReport(request);
      if (request.method === 'POST' && url.pathname === '/compat/ai-command-centre/report') return await this.aiCommandCentreReport(request);
      if (request.method === 'POST' && url.pathname === '/compat/ai-command-centre/ask-deterministic') return await this.aiCommandCentreAskDeterministic(request);
      if (request.method === 'POST' && url.pathname === '/compat/ai-command-centre/explain-deterministic') return await this.aiCommandCentreExplainDeterministic(request);
      if (request.method === 'POST' && url.pathname === '/compat/whatsapp/write') return await this.whatsappWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/retailers/write') return await this.retailersWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/product-intelligence/write') return await this.productIntelligenceWrite(request);
      if (request.method === 'POST' && url.pathname === '/compat/product-intelligence/combined') return await this.productIntelligenceCombined(request);
      if (request.method === 'POST' && url.pathname === '/compat/product-intelligence/apply-brand-rules-to-unknown') return await this.productIntelligenceApplyBrandRulesToUnknown(request);
      if (request.method === 'POST' && url.pathname === '/compat/sales-targets/write') return await this.salesTargetWrite(request);
      if (request.method === 'POST' && url.pathname === '/sync/begin') return await this.begin(request);
      if (request.method === 'POST' && url.pathname === '/sync/chunk') return await this.chunk(request);
      if (request.method === 'POST' && url.pathname === '/sync/commit') return await this.commit(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/lifecycle-plan') return await this.lifecyclePlan(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/prepare-read-model') return await this.prepareReadModel(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/replacement-summary') return await this.replacementSummary(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/operations-export') return await this.operationsExport(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/operations-import') return await this.operationsImport(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/service-legacy-import') return await this.serviceLegacyImport(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/lifecycle/close-periods') return await this.confirmClosedPeriods(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/lifecycle/run-once') return await this.runApprovedArchive(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/purge-preview') return await this.purgePreview(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/seed-application-metadata') return await this.seedApplicationMetadata(request);
      if (request.method === 'POST' && url.pathname === '/maintenance/dump-application-metadata') return await this.dumpApplicationMetadata(request);
      if (request.method === 'GET' && url.pathname === '/analytics/dashboard') return await this.queryDashboard(url);
      if (request.method === 'GET' && (url.pathname === '/analytics/report' || url.pathname === '/analytics/vouchers')) {
        const actorId = request.headers.get('x-avatar-user-id');
        const actor = actorId ? { id: actorId, name: request.headers.get('x-avatar-user-name') || '', role: request.headers.get('x-avatar-user-role') || '', email: request.headers.get('x-avatar-user-email') || '' } : null;
        const scoped = await this.restrictReportToSalesman(url, actor);
        return url.pathname === '/analytics/report' ? await this.queryReport(scoped) : await this.queryVouchers(scoped);
      }
      if (request.method === 'GET') {
        const actorId = request.headers.get('x-avatar-user-id');
        const actor = actorId ? { id: actorId, name: request.headers.get('x-avatar-user-name') || '', role: request.headers.get('x-avatar-user-role') || '', email: request.headers.get('x-avatar-user-email') || '' } : null;
        if (url.pathname === '/api/retailers' || url.pathname === '/api/retailers/overview' || /^\/api\/retailers\/[^/]+$/.test(url.pathname) || url.pathname === '/api/inactive-items' || url.pathname === '/api/inactive-customers') {
          await this.applyHistoricalRetailerRecency();
        }
        if (isFormulaExportReportPath(url.pathname)) return await this.formulaExportReport(url, actor);
        if (isFormulaHistoryExportReportPath(url.pathname)) return await this.formulaHistoryExportReport(url, actor);
        if (IDENTITY_OWNED_RETAILERS_READ_PATHS.has(url.pathname)) {
          const permitted = await withIamCrossDoBridge(this.env, this.ctx, { need: ['users', 'permissionsByRole'], run: () => actorHasAnyCapability(actor, ['viewFormulaCalculationDetails', 'manageCreditControl']) });
          if (!permitted) fail('Not permitted', 403);
          const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined;
          return json(await callIdentityRaw(this.env, '/identity/application-metadata/read', { op: 'listScoreWeightsHistory', limit }));
        }
        const shardCompanyId = url.searchParams.get('firm') || url.searchParams.get('companyId') || '';
        const shardId = shardCompanyId ? await shardIdForCompany(this.env, shardCompanyId) : null;
        const compatibility = await withIamCrossDoBridge(this.env, this.ctx, {
          need: ['users', 'salesmanProfileIndex', 'permissionsByRole', 'scoreWeights', 'classificationRules', 'salesmanProfiles', 'seniorMappings'],
          run: () => this.queryCompatibilityRead(url, actor, shardId),
        });
        if (compatibility !== undefined) return json(compatibility);
        const canonical = await this.queryCanonicalRead(url, actor);
        if (canonical) return canonical;
      }
      return json({ ok: false, error: 'Not found' }, 404);
    } catch (error) {
      return json({ ok: false, error: String(error?.message || error) }, Number(error?.status) || 400);
    }
  }
}
