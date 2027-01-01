import { trackRequests, quietFor, startHeldLog, labelled, runLabelled } from './lib/heldLog.mjs';
import * as TransportExpenses from './lib/transportExpenses.mjs';
import * as Company from './lib/companyProfile.mjs';
import { brandPages, logoFile } from './lib/brandPages.mjs';
import express from 'express';
import { stayUp } from './lib/stayUp.mjs';
import cors from 'cors';
import crypto from 'node:crypto';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { Worker } from 'node:worker_threads';
import path from 'path';
import { existsSync, mkdirSync, readdirSync, unlinkSync, readFileSync as readFileSyncFs } from 'fs';
import multer from 'multer'; // files are kept with multer.diskStorage; every upload itself goes through uploader()
import { openSync, readSync, closeSync, renameSync } from 'fs';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
import { PORT, loadSettings, saveSettings, DEFAULT_DATA_PATH } from './config.mjs';
import { DATA_ROOT } from './appPaths.mjs';
import { createBooksWarm } from './lib/booksWarm.mjs';
import './lib/metaDb.mjs';
import { listCompanies, getWarehouse, resolveWarehouses, periodBooks } from './lib/warehouse.mjs';
import * as R from './lib/reports.mjs';
import { booksBeforeGst } from './lib/purchaseValue.mjs';
import * as RequestInput from './lib/requestInput.mjs';
import { asOnFields } from './lib/booksAsOn.mjs';
import { ownFirmTest } from './lib/ownParties.mjs';
import * as PI from './lib/productIntelligence.mjs';
import * as MI from './lib/marketIntelligence.mjs';
import * as GEO from './lib/geoMarket/engine.mjs';
import * as GeoStore from './lib/geoMarket/geoStore.mjs';
import { saveResolutionSnapshot } from './lib/geoMarket/geoStore.mjs';
import { getShopsToVisit } from './lib/geoShopsToVisit.mjs';
import { getGoneQuietShops } from './lib/marketIntelligenceGoneQuiet.mjs';
import * as SH from './lib/syncHistory.mjs';
import * as DataQuality from './lib/dataQuality.mjs';
import { checkSetupPublicUrl } from './lib/setupPublicUrlCheck.mjs';
import { daysSinceYMD, fuzzyIncludes, normName, num as toNum, ownBrandItems, searchRank } from './lib/util.mjs';
import { isShopAccount } from './lib/shopLedger.mjs';
import * as Pricing from './lib/pricing/engine.mjs';
import * as PricingImport from './lib/pricing/importActions.mjs';
import { registerPriceBookRoutes } from './lib/priceBook/routes.mjs';
import { registerExpenseRoutes } from './lib/expenses/routes.mjs';
import { registerAttendanceRoutes } from './lib/attendance/routes.mjs';
import { registerMeetRoutes } from './lib/meet/routes.mjs';
import { registerOnlinePayRoutes } from './lib/onlinePay/routes.mjs';
import { registerPurchasePlanRoutes, startPurchasePlanAlerts } from './lib/purchasePlan/routes.mjs';
import { registerSparesRoutes, startSparesJobs } from './lib/spares/routes.mjs';
import { registerDistributionSchemeRoutes } from './lib/distributionScheme/routes.mjs';
import * as PriceBookStore from './lib/priceBook/store.mjs';
import * as PriceBookEngine from './lib/priceBook/engine.mjs';
import * as ReplacementRatio from './lib/replacementRatio.mjs';
import * as ProductHealthStore from './lib/productHealthStore.mjs';
import * as ComplaintSheetLink from './lib/complaintSheetLink.mjs';
import { registerOwnerSendRoutes } from './lib/ownerSend/routes.mjs';
import * as FieldCompetitor from './lib/fieldCompetitor.mjs';
import * as ProductLink from './lib/productLink.mjs';
import * as PriceLevels from './lib/pricing/priceLevels.mjs';
import * as LevelAccess from './lib/pricing/priceLevelAccess.mjs';
import * as Retailer from './lib/retailer360.mjs';
import * as FormulaLifecycle from './lib/formulaLifecycle.mjs';
import * as BulkFormula from './lib/bulkFormulaEditor.mjs';
import * as FormulaImportExport from './lib/formulaImportExport.mjs';
import * as Prestige from './lib/retailer-prestige/prestigeEngine.mjs';
import * as PrestigeOverrides from './lib/retailer-prestige/prestigeOverrideService.mjs';
import * as AcctConfirm from './lib/account-confirmation/accountConfirmationStore.mjs';
import * as AcctSnapshot from './lib/account-confirmation/statementSnapshotService.mjs';
import * as AcctPortal from './lib/account-confirmation/publicPortal.mjs';
import * as AcctDashboard from './lib/account-confirmation/dashboardService.mjs';
import * as OtpService from './lib/account-confirmation/otpService.mjs';
import * as ConfirmationService from './lib/account-confirmation/confirmationService.mjs';
import * as DisputeAttachments from './lib/account-confirmation/disputeAttachmentService.mjs';
import * as Reconciliation from './lib/account-confirmation/reconciliationService.mjs';
import * as EvidenceVault from './lib/account-confirmation/evidenceVaultService.mjs';
import * as CampaignEngine from './lib/account-confirmation/campaignEngine.mjs';
import * as PublicUrlValidation from './lib/account-confirmation/publicAppUrlValidation.mjs';
import { resolveRetailerPhone } from './lib/account-confirmation/phoneResolver.mjs';
import { getPrivacyNotice } from './lib/account-confirmation/privacyNotice.mjs';
import * as Credit from './lib/creditControl.mjs';
import * as CreditSettings from './lib/creditControlStore.mjs';
import { setHoldShopReason } from './lib/creditControlStore.mjs';
import { shopHoldReason } from './lib/shopReads.mjs';
import * as HomeNeedsYou from './lib/homeNeedsYou.mjs';
import * as Dispatch from './lib/dispatchEngine.mjs';
import * as Shortage from './lib/shortageEngine.mjs';
import * as BillLifecycle from './lib/billLifecycle.mjs';
import * as BillFlow from './lib/billFlow.mjs';
import * as BillDelivered from './lib/dispatchShortageDelivered.mjs';
import * as BillHolds from './lib/billLifecycleStore.mjs';
import * as SalesTargets from './lib/salesTargets.mjs';
import * as SalesTargetsExcel from './lib/salesTargetsExcel.mjs';
import * as SalesTargetEvents from './lib/salesTargetEvents.mjs';
import * as ProductTasks from './lib/productTaskEngine.mjs';
import * as Points from './lib/pointsLedger.mjs';
import * as Gifts from './lib/giftStore.mjs';
import * as Auth from './lib/auth.mjs';
import * as PhoneEvidence from './lib/phoneEvidenceUploads.mjs';
import * as Iam from './lib/iamStore.mjs';
import * as FirmScope from './lib/firmScope.mjs';
import * as Assignment from './lib/retailerAssignment.mjs';
import * as ShopComplaints from './lib/shopComplaints.mjs';
import * as RepTrash from './lib/replacementTrash.mjs';
import * as Perm from './lib/permissions.mjs';
import { godownStockKnown } from './lib/godownStock.mjs';
import { missedBooksMiddleware } from './lib/periodBooks.mjs';
import { receivableFor, dashboardFor, cardsFor } from './lib/accountsOnly.mjs';
import * as SecRules from './lib/securityRules.mjs';
import * as Policy from './lib/apiPolicy.mjs';
import * as RateLimit from './lib/rateLimit.mjs';
import { applySecurityHeaders } from './lib/securityHeaders.mjs';
import * as UsageGuard from './lib/usageGuard.mjs';
import { expressTrustProxySetting } from './lib/proxyTrust.mjs';
import * as Orders from './lib/orderManagement.mjs';
import { brandGate, brandList } from './lib/brandAccess.mjs';
import { mountBrandRoutes } from './lib/brandRoutes.mjs';
import * as OrderQueues from './lib/orderQueues.mjs';
import * as OrderStore from './lib/orderManagementStore.mjs';
import * as OrderDrafts from './lib/orderDraftEngine.mjs';
import * as OrderDraftStoreForDetail from './lib/orderDraftStore.mjs';
import * as TallyOrderList from './lib/tallyOrderList.mjs';
import * as FieldForce from './lib/fieldForce.mjs';
import * as VisitScope from './lib/visitScope.mjs';
import * as VisitAccess from './lib/visitAccess.mjs';
import { mountOfflineBundle } from './lib/offlineBundle.mjs';
import * as TodayShops from './lib/todayShops.mjs';
import * as TeamSummary from './lib/teamSummary.mjs';
import * as ShopExtras from './lib/shopFieldExtras.mjs';
import { shopAccountFor } from './lib/shopBillAgeing.mjs';
import { productSales } from './lib/productSales.mjs';
import { shopTownsFor } from './lib/marketIntelligence.mjs';
import * as SpeedLog from './lib/speedLog.mjs';
import { createLocalVisitPhotoStorage } from './lib/fieldForcePhotoStorage.mjs';
import * as SchemeStore from './lib/schemeStore.mjs';
import * as Scheme from './lib/scheme.mjs';
import * as SchemesNotBuying from './lib/schemesNotBuying.mjs';
import * as Chat from './lib/chat.mjs';
import * as SyncControl from './lib/syncControl.mjs';
import * as TallyExport from './lib/tallyExport.mjs';
import * as OrderCatalog from './lib/orderCatalog.mjs';
import * as Tasks from './lib/taskEngine.mjs';
import * as People from './lib/peoplePicker.mjs';
import { shopOwnerResolver, salesmanUserIdsFor } from './lib/partyNotify.mjs';
import { billSnapshotJob } from './lib/billSnapshotJob.mjs';
import * as Ads from './lib/advertisement.mjs';
import * as AiWriter from './lib/aiOrderWriter.mjs';
import * as AiCommand from './lib/aiCommandCentre.mjs';
import * as AiReportBuilder from './lib/aiReportBuilder.mjs';
import * as AiQueryPlan from './lib/aiQueryPlan.mjs';
import * as AiInsights from './lib/aiStrategyInsights.mjs';
import * as AiSettings from './lib/aiSettings.mjs';
import * as AiAgent from './lib/aiAgent.mjs';
import * as LlmGateway from './lib/llmGateway.mjs';
import { startWatch as startAiWatch } from './lib/aiAlwaysOn.mjs';
import { photoFor } from './lib/retailerPhotos.mjs';

function withPhotos(result) {
  if (!result || !Array.isArray(result.rows)) return result;
  return { ...result, rows: result.rows.map((r) => {
    const text = `${r.name || ''} ${r.group || ''} ${r.brand || ''}`;
    if (!/avatar/i.test(text)) return r;
    const photo = photoFor(r.name, r.group || `${r.brand || ''} ${r.category || ''}`);
    return photo ? { ...r, photo } : r;
  }) };
}
import * as Ollama from './lib/ollamaAdapter.mjs';
import * as TallyExportWatcher from './lib/tallyExportWatcher.mjs';
import * as TallySendLine from './lib/tallySendLine.mjs';
import * as OrderBillLink from './lib/orderBillLink.mjs';
import * as VisitHistory from './lib/visitHistory.mjs';
import * as WhatsAppWatchdog from './lib/whatsappWatchdog.mjs';
import * as SyncWatchdog from './lib/syncWatchdog.mjs';
import * as DriveBackupWatchdog from './lib/driveBackupWatchdog.mjs';
import { notificationsMuted as syncWatchMuted } from './lib/notificationScope.mjs';
import * as LocalActionPoller from './lib/localActionPoller.mjs';
import * as AiDailyDigest from './lib/aiDailyDigest.mjs';
import * as Orchestrator from './lib/orchestrator.mjs';
import * as SyncQueue from './lib/syncQueue.mjs';
import * as NotificationKinds from './lib/notificationKinds.mjs';
import * as UnifiedAudit from './lib/unifiedAuditLog.mjs';
import * as ProductStrategy from './lib/productStrategy.mjs';
import * as AdvancedAnalytics from './lib/advancedAnalytics.mjs';
import * as HierarchyBuilder from './lib/hierarchyBuilder.mjs';
import * as WhatsApp from './lib/whatsappConnect.mjs';
import * as WhatsAppSecrets from './lib/whatsappSecrets.mjs';
import * as WhatsAppWebhook from './lib/whatsappWebhookSecurity.mjs';
import { pushInboundEventToCloud, drainCloudIngestOutbox } from './lib/whatsappCloudIngest.mjs';
import * as Search from './lib/globalSearch.mjs';
import * as ReadAccess from './lib/readAccess.mjs';
import * as PageFilters from './lib/pageFilters.mjs';
import * as DispatcherMoney from './lib/dispatcherMoney.mjs';
import * as FieldOrders from './lib/fieldOrders.mjs';
import { withDispatchPoints } from './lib/dispatchLedger.mjs';
import * as CustomerOps from './lib/customerOperationsStore.mjs';
import * as ServiceAccess from './lib/serviceAccess.mjs';
import * as ComplaintCompany from './lib/complaintCompany.mjs';
import { finishedReplacements } from './lib/serviceCounts.mjs';
import * as RepCompany from './lib/replacementCompany.mjs';
import * as ReplacementImport from './lib/replacementImport.mjs';
import * as PhoneApps from './lib/phoneAppRoles.mjs';
import * as PasswordRules from './lib/passwordRules.mjs';
import { fileHeader } from './lib/fileHeader.mjs';
import * as TaxInvoice from './lib/taxInvoicePdf.mjs';
import * as Succession from './lib/companySuccession.mjs';
import * as ScanBridge from './lib/scanBridge.mjs';
import { startLoyalty } from './lib/loyaltyRunner.mjs';
import * as SuccessionCarry from './lib/successionCarry.mjs';
import * as BillAccess from './lib/billAccess.mjs';
import { createCompanyBoundary } from './lib/companyBoundary.mjs';
import { uploader, fileHead, realKind, noticeFileType, NOTICE_REFUSED } from './lib/uploads.mjs';
import * as PlainErrors from './lib/plainErrors.mjs';
import { userSaveRefusal, loginRefusal, realCompanies } from './lib/userSaveRules.mjs';
import * as ServiceCompany from './lib/serviceCompany.mjs';
import { statusFor } from './lib/systemStatusView.mjs';
import { textFields } from './lib/textFields.mjs';
import { runServiceNotifier } from './lib/serviceNotifier.mjs';
import { maintainMetaDb } from './lib/dbMaintenance.mjs';
import { makeAllTables } from './lib/allTables.mjs';
import * as Backup from './lib/backup.mjs';
import { SET_ADDRESS_FIRST, whatsappWebhookUrl } from './lib/webAddress.mjs';
import * as Letterhead from './lib/invoiceLetterhead.mjs';
import { deleteUser } from './lib/userDelete.mjs';
import { audit as iamAudit } from './lib/iamDirectory.mjs';
import * as IamDirectory from './lib/iamDirectory.mjs';
import { setRetiredCompanyCheck } from './lib/notificationScope.mjs';
import { setLinkedSalesmanGroups } from './lib/hierarchy.mjs';
import { builtFiles } from './lib/builtFiles.mjs';
import { voucherPreview, voucherTypeRows } from './lib/voucherTypes.mjs';
import { booksReloading, markWarehousesStale, reloadBooks, setBackgroundFirstLoad, loadCompanyInBackground, isCompanyLoaded, getBookProblems, bookSources } from './lib/warehouse.mjs';
startHeldLog(); setBackgroundFirstLoad(true);
setRetiredCompanyCheck((name) => Succession.isRetired(name));
function refreshLinkedSalesmanGroups() {
  try {
    const names = Iam.listSalesmanProfiles().filter((p) => p.active !== false).map((p) => p.linkedLedgerGroup).filter(Boolean);
    if (setLinkedSalesmanGroups(names)) markWarehousesStale();
  } catch (e) { console.warn(`  Salesman groups not read: ${e.message}`); }
}
refreshLinkedSalesmanGroups();
setInterval(labelled('salesman groups', refreshLinkedSalesmanGroups), 60_000).unref();
function carryCompanyAccess() {
  try {
    for (const c of Succession.carryAccessToSuccessors({ listUsers: () => Iam.listUsers(), updateUser: (id, patch) => Iam.updateUser(id, patch), once: SuccessionCarry.accessCarriedOnce() })) console.log(`  ${c.username}: now also opens ${c.added.join(', ')}`);
    const byPair = new Map();
    for (const c of SuccessionCarry.carrySetupToSuccessors(Succession.retiredPairs())) {
      const k = `${c.from}\u001f${c.to}`;
      if (!byPair.has(k)) byPair.set(k, { from: c.from, to: c.to, parts: [] });
      byPair.get(k).parts.push(`${c.rows} ${c.kind}`);
    }
    for (const p of byPair.values()) {
      console.log(`  ${p.to}: copied from ${p.from}: ${p.parts.join(', ')}`);
      Iam.notify({ roleTarget: 'Admin', firm: p.to, module: 'Companies', title: `${p.to} took over from ${p.from}`, message: `Copied to the new books: ${p.parts.join(', ')}.` });
    }
  } catch (e) { console.warn(`  New-company access not carried: ${e.message}`); }
}
function serviceNotices() {
  let books;
  const companyOf = (row) => { if (books === undefined) books = ServiceAccess.allBooks(); return ComplaintCompany.companyNameOf(row, books); };
  try { runServiceNotifier({ notify: (n) => Iam.notify(n), companyOf }); }
  catch (e) { console.warn(`  Service notices not sent: ${e.message}`); }
}
startAiWatch((n) => Iam.notify({ roleTarget: 'Admin', module: 'AI', ...n })); 
setTimeout(labelled('service notices', serviceNotices), 90_000).unref();
setInterval(labelled('service notices', serviceNotices), 60_000).unref();
try { ComplaintSheetLink.startSheetLinkWatcher(); } catch (e) { console.warn(`  Complaint sheet link watcher not started: ${e.message}`); }
setTimeout(labelled('company access', carryCompanyAccess), 60_000).unref();
try {
  if (!Orchestrator.getSetting('once.seniorNoTasks.20261112')) {
    const before = IamDirectory.getPermissionsForRole('Senior Salesman')?.createTasks;
    IamDirectory.updateRolePermissions('Senior Salesman', { createTasks: false });
    iamAudit({ userName: 'System', module: 'User Management', action: 'Role permissions changed', entityType: 'role', entityId: 'Senior Salesman', before: { createTasks: before }, after: { createTasks: false } });
    Orchestrator.setSetting('once.seniorNoTasks.20261112', new Date().toISOString());
    console.log(`  Senior Salesman may no longer create tasks (was ${before})`);
  }
} catch (e) { console.warn(`  Senior task switch not applied: ${e.message}`); }
setInterval(labelled('company access', carryCompanyAccess), 10 * 60_000).unref();
import { SERVICE_COMMON_FIRM, codeFirm } from './lib/serviceFirm.mjs';
import * as NativePhoneLogins from './lib/nativePhoneApi.mjs';
import { smsComplaintCustomer } from './lib/complaintSms.mjs';
import * as CentreVisits from './lib/centreVisits.mjs';
import { openMetaDb } from './lib/metaDbRuntime.mjs';
import * as CustomerDocuments from './lib/customerDocuments.mjs';
import * as VoiceCalls from './lib/voiceCallEngine.mjs';
import * as Collections from './lib/collectionsCommandCentre.mjs';
import * as OutstandingAgeing from './lib/outstandingAgeing.mjs';
import * as InactiveLost from './lib/inactiveCustomersLost.mjs';
import * as OrderHolds from './lib/orderHolds.mjs';
import { withSalesmanLabels } from './lib/orderSalesmanNames.mjs';
import './lib/shopCreditCheck.mjs';
import { offlineKeyFor } from './lib/offlineKeyStore.mjs';

FieldForce.configureVisitPhotoStorage(createLocalVisitPhotoStorage(DATA_ROOT));
Collections.configureCollectionVoiceStarter(VoiceCalls.start);

const app = express();
const booksWarm = createBooksWarm({ file: path.join(DATA_ROOT, "books-warm.json") });
app.use(trackRequests); 
applySecurityHeaders(app, { distPath: path.join(__dirname, '..', 'dist') });
app.use('/api', PlainErrors.plainAnswers);
app.get('/api/books-status', (req, res) => { res.set('Cache-Control', 'no-store'); res.json(booksWarm.status()); });
SpeedLog.installSpeedLog(app, { dataRoot: DATA_ROOT });
app.set('trust proxy', expressTrustProxySetting());
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
app.use(cors({ origin: (origin, cb) => cb(null, !origin || LOCAL_ORIGIN.test(origin)), credentials: true }));
const jsonVerify = (req, _res, buffer) => WhatsAppWebhook.captureRawBody(req, buffer);
const bigJson = express.json({ limit: '20mb', verify: jsonVerify });
const smallJson = express.json({ limit: '1mb', verify: jsonVerify });
app.use((req, res, next) => {
  const known = req.headers.authorization || req.headers['x-scan-secret'] || req.headers['x-hub-signature-256'];
  return (known ? bigJson : smallJson)(req, res, next);
});

app.use((req, res, next) => {
  const secrets = WhatsAppSecrets.loadSecrets();
  let publicHost = '';
  try {
    publicHost = secrets.publicWebhookUrl ? new URL(secrets.publicWebhookUrl).host.toLowerCase().replace(/:\d+$/, '') : '';
  } catch {
    publicHost = '';
  }
  if (SecRules.tunnelLockBlocks({ host: req.headers.host, forwardedHost: req.headers['x-forwarded-host'], publicHost, path: req.path })) {
    return res.sendStatus(404);
  }
  return next();
});
const rateStore = RateLimit.createStore();
const usageGuard = UsageGuard.createUsageGuard();
try { const saved = Orchestrator.getSetting('usageBudgets', ''); if (saved) usageGuard.setBudgets(UsageGuard.checkBudgets(JSON.parse(saved))); } catch (e) { console.warn(`  Usage limits: ${e.message}`); }
let phoneApiOn = false;
let phoneFirmFor = (firm) => firm;
// Also while the phone apps are switched off: a service centre's login must never open the office app.
const serviceOnlyLogin = (userId) => NativePhoneLogins.isServiceOnlyLogin(userId);
let phoneApps = null;
/** Turns the phone apps API on or off. Settings can do it while the server runs. */
async function switchPhoneApps(on) {
  if (on && !phoneApps) {
    const NativePhone = await import('./lib/nativePhoneApi.mjs');
    const router = express.Router();
    NativePhone.mountNativePhoneApi(router, { listCompanies, getWarehouse, isCompanyLoaded, loadCompanyInBackground });
    Auth.setPhoneBearerResolver((token) => (phoneApiOn ? NativePhone.resolvePhoneBearer(token) : null));
    phoneFirmFor = (firm) => (phoneApiOn && NativePhone.officeFirmFor(firm)) || firm;
    phoneApps = router;
  }
  phoneApiOn = !!on;
}
app.use((req, res, next) => {
  if (phoneApiOn) return phoneApps(req, res, next);
  if (/^\/api\/native\/(auth|mobile|iam)\//i.test(req.path)) return res.status(503).json({ error: 'Phone apps are switched off. Ask your admin.' });
  return next();
});
let shopAppOn = false;
let shopApp = null;
/** Turns the shops' app on or off. The Retailer App page can do it while the server runs. On unless somebody switched it off. */
async function switchShopApp(on) {
  if (on && !shopApp) {
    const { mountRetailerPortal, listAccounts, notifyShop } = await import('./lib/retailerPortal.mjs');
    const router = express.Router();
    mountRetailerPortal(router, { rateStore });
    try { (await import('./lib/orderBells.mjs')).setShopNotifier({ listAccounts, notifyShop }); } catch {  }
    shopApp = router;
  }
  shopAppOn = !!on;
}
app.use((req, res, next) => {
  if (shopAppOn) return shopApp(req, res, next);
  if (/^\/api\/retailer(\/|$)/i.test(req.path)) return res.status(503).json({ ok: false, error: 'The shop app is switched off just now. Please ask our office.' });
  return next();
});
{
  const startupSettings = loadSettings();
  if (startupSettings.nativePhoneApiEnabled === true) {
    await switchPhoneApps(true);
    console.log('  Phone apps API (/api/native) is ON');
  }
  if (startupSettings.retailerPortalEnabled !== false) {
    await switchShopApp(true);
    console.log('  Retailer app API (/api/retailer) is ON');
  }
  if (startupSettings.officeBridgeEnabled === true) {
    const { mountOfficeBridge } = await import('./lib/officeBridge.mjs');
    mountOfficeBridge(app);
    console.log('  Office bridge (/api/office) is ON');
  }
  if (startupSettings.orderLinkPublicApiEnabled === true) {
    const { mountOrderLinkPublicApi } = await import('./lib/orderLinkPublicApi.mjs');
    mountOrderLinkPublicApi(app, { rateStore });
    console.log('  Retailer order page API (/api/public/order-link) is ON');
  }
}
app.use(Auth.attachUser);
app.use('/api', (req, res, next) => {
  if (!req.user) return next();
  const canViewAll = Policy.viewsAllFirms(req.user, Perm.can(req.user, 'viewAllFirms'));
  for (const firm of Policy.askedFirms(req)) {
    const bad = Policy.firmBoundaryViolation(req.user, firm, canViewAll);
    if (bad) return res.status(bad.status).json({ error: bad.error });
  }
  return next();
});
app.use('/api', (req, res, next) => {
  if (req.user) return next();
  if (Policy.isPublicApiPath(req.path)) return next();
  return res.status(401).json({ error: 'Authentication required' });
});
app.use('/api', textFields);
// The first password that comes with the app is known to everybody, so nothing else opens until it is changed.
const FIRST_PASSWORD_OPEN = new Set(['/auth/me', '/auth/logout', '/auth/login', '/auth/change-password']);
const mustChangePassword = (user) => !!user && Iam.mustChangePassword(user.id);
app.use('/api', (req, res, next) => {
  if (!req.user || FIRST_PASSWORD_OPEN.has(Policy.normalizeApiPath(req.path)) || !mustChangePassword(req.user)) return next();
  return res.status(403).json({ ok: false, mustChangePassword: true, error: 'Set your own password first. The first password is known to everybody.' });
});
app.use('/api', brandGate);

function pageOpenForRole(role) {
  return (pages) => {
    try { const access = Iam.getPageAccessForRole(role) || {}; return pages.some((p) => access[p] === true); } catch { return false; }
  };
}
app.use('/api', (req, res, next) => {
  const user = req.user;
  if (!user || user.role === 'Admin') return next();
  const can = (cap) => Perm.can(user, cap);
  const ask = { user, method: req.method, path: req.path, query: req.query || {}, body: req.body || {} };
  const refused = ReadAccess.readRefusal({ ...ask, can, pageOpen: pageOpenForRole(user.role) });
  if (refused) return res.status(refused.status).json({ error: refused.error });
  const missing = ReadAccess.missingFirm({ ...ask, viewsAllFirms: Policy.viewsAllFirms(user, can('viewAllFirms')), namedFirms: Policy.namedFirms(user) });
  if (missing && missing.fill) {
    if (ReadAccess.normalPath(req.path) === '/comparative') req.body = { ...(req.body || {}), firm: missing.fill };
    else req.query.firm = missing.fill;
  } else if (missing) return res.status(missing.status).json({ error: missing.error });
  return next();
});
Policy.companiesFrom(() => listCompanies()?.companies || []);
/** The login as the screen gets it, with `seesAllFirms` when every company there is has been ticked for it. */
const loginForScreen = (user) => (user ? { ...user, seesAllFirms: Policy.viewsAllFirms(user, Perm.can(user, 'viewAllFirms')) } : user);
const companyBoundary = createCompanyBoundary({
  companies: () => listCompanies()?.companies || [],
  companyOpen: BillAccess.companyOpen,
  viewsAll: (user) => Policy.viewsAllFirms(user, Perm.can(user, 'viewAllFirms')),
  named: Policy.namedFirms,
  orderInScope: (user, id) => orderInUserScope(user, OrderStore.getOrder(id)),
  draftInScope: (user, id) => VisitScope.draftInScope(user, OrderDrafts.getDraft(id)),
});
app.use('/api', companyBoundary.middleware);
app.use('/api', (req, res, next) => {
  if (!DispatcherMoney.hidesMoneyOn(req.user, req.path)) return next();
  const json = res.json.bind(res);
  res.json = (body) => json(DispatcherMoney.withoutMoney(body));
  return next();
});
app.use('/api/settings', (req, res, next) => {
  if (req.user && (req.user.role === 'Admin' || Perm.can(req.user, 'changeSettings'))) return next();
  return res.status(403).json({ error: 'Only the owner can open Settings.' });
});
app.use('/api/whatsapp', (req, res, next) => {
  const user = req.user;
  if (!user || req.path.startsWith('/webhook')) return next();
  if (!['Salesman', 'Senior Salesman', 'Dispatcher'].includes(user.role)) return next();
  if (pageOpenForRole(user.role)(['/whatsapp-connect'])) return next();
  return res.status(403).json({ error: 'The WhatsApp inbox is for the office. Ask the owner if you need it.' });
});

app.use('/api', usageGuard.middleware);

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const aiLimiter = RateLimit.limiter('ai', rateStore);
const messagingLimiter = RateLimit.limiter('messaging', rateStore);
const exportLimiter = RateLimit.limiter('export', rateStore);
const writeLimiter = RateLimit.limiter('write', rateStore);
const otpLimiter = RateLimit.limiter('otp', rateStore);

app.use(['/api/ai-order-writer', '/api/ai-command-centre', '/api/ai'], (req, res, next) => (
  MUTATING.has(req.method) ? aiLimiter(req, res, next) : next()
));
app.use(['/api/chat', '/api/whatsapp'], (req, res, next) => {
  if (!MUTATING.has(req.method)) return next();
  if (req.path.startsWith('/webhook')) return next();
  return messagingLimiter(req, res, next);
});
app.use('/api', (req, res, next) => (
  /\/(export|download|pdf|attachment)(\/|$)/i.test(req.path) ? exportLimiter(req, res, next) : next()
));
app.use('/api/public/account-confirmation', otpLimiter);
app.use('/api', (req, res, next) => {
  if (!MUTATING.has(req.method)) return next();
  if (req.path === '/auth/login' || req.path.startsWith('/whatsapp/webhook') || req.path.startsWith('/public/account-confirmation')) return next();
  return writeLimiter(req, res, next);
});

app.use((req, res, next) => {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  const named = req.body && typeof req.body === 'object' ? req.body.firm : undefined;
  const queried = req.query ? req.query.firm : undefined;
  const asked = String(named ?? queried ?? '').trim();
  if (asked !== FirmScope.COMBINED) return next();
  if (FirmScope.combinedWriteAllowed(req.path)) return next();
  // With one company in the books, "all firms" is that company.
  const only = req.user ? FirmScope.onlyCompany(listCompanies()?.companies) : '';
  if (only) {
    if (named !== undefined) req.body.firm = only;
    if (queried !== undefined) req.query.firm = only;
    return next();
  }
  return res.status(400).json(FirmScope.combinedWriteRefusal(req.path));
});

app.use('/api', missedBooksMiddleware);

const errorStatus = (e) => PlainErrors.statusOf(e);
const refuse = (status, error) => { throw Object.assign(new Error(error), { status }); };
/** A refusal that carries its own code ({ ok: false, status, error }) is answered with that code. */
const orStatus = (r) => (r?.ok === false && Number(r.status) >= 400 && Number(r.status) < 500 ? refuse(Number(r.status), r.error) : r);
const wrap = (fn) => (req, res) => {
  try { res.json(fn(req)); }
  catch (e) { if (errorStatus(e) === 500) console.error(e); res.status(errorStatus(e)).json({ ok: false, error: String(e.message || e) }); }
};
const wrapScoped = (fn, rowsPath = 'rows', keepOf = keepOwnRows) => (req, res) => {
  try {
    const result = fn(req);
    const keep = keepOf(req);
    if (keep && result && Array.isArray(result[rowsPath])) result[rowsPath] = keep(result[rowsPath]);
    res.json(result);
  } catch (e) { if (errorStatus(e) === 500) console.error(e); res.status(errorStatus(e)).json({ ok: false, error: String(e.message || e) }); }
};
function keepOwnRows(req) {
  const u = req.user;
  if (!u || (u.role !== 'Salesman' && u.role !== 'Senior Salesman')) return null;
  return (rows) => VisitAccess.ownShopRows(u, rows);
}
/** The same for orders: also those he made himself for another man's shop. */
function keepOwnOrders(req) {
  return keepOwnRows(req) && ((rows) => VisitAccess.ownOrderRows(req.user, rows));
}
const shopOpensFor = (req) => ({ mayOpenShop: (firm, ledger) => !!VisitAccess.accessTo(req.user, firm, ledger) });
function shopPapersGate(req, res, next) {
  let allowed = false;
  try { allowed = VisitScope.mayReadStatement({ user: req.user, firm: req.query.firm || '__combined__', ledger: req.query.ledger }); } catch (e) {
    if (e?.status === 503 || e?.code === 'BOOKS_LOADING') return res.status(503).json({ ok: false, code: 'BOOKS_LOADING', error: 'The books are still loading. Try again in a minute.' });
    allowed = false;
  }
  if (!allowed) return res.status(403).json({ ok: false, notYourParty: true, error: VisitAccess.NOT_YOUR_SHOP });
  return next();
}
function readsBooks(req) {
  return ReadAccess.seesBooks(req.user, (cap) => Perm.can(req.user, cap));
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  next();
}
function requirePerm(capability) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
    if (req.user.role !== 'Admin' && !Perm.can(req.user, capability)) return res.status(403).json({ error: 'Not permitted' });
    next();
  };
}
function requireAnyPerm(...capabilities) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
    if (req.user.role !== 'Admin' && !capabilities.some((capability) => Perm.can(req.user, capability))) {
      return res.status(403).json({ error: 'Not permitted' });
    }
    next();
  };
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  if (req.user.role !== 'Admin') return res.status(403).json({ error: 'Not permitted' });
  next();
}

const sendRefusal = (res, bad) => res.status(bad.status).json({ ok: false, ...(bad.code ? { code: bad.code } : {}), error: bad.error });
function moduleWriteRefusal(req, capability, pages = []) {
  const user = req.user;
  let pageOpen = false;
  if (user && user.role !== 'Admin' && pages.length) {
    try { const access = Iam.getPageAccessForRole(user.role) || {}; pageOpen = pages.some((p) => access[p] === true); } catch { pageOpen = false; }
  }
  return SecRules.moduleWriteRefusal({ user, method: req.method, hasCapability: !!user && Perm.can(user, capability), pageOpen });
}
function orderInUserScope(user, order) {
  if (!order) return true;
  if (!BillAccess.companyOpen(user, [order.firm, order.tally_company_name])) return false;
  const visibleIds = Perm.visibleSalesmanUserIds(user);
  if (visibleIds === null) return true;
  return Assignment.filterRowsBySalesmanScope([order], visibleIds).length > 0 || VisitAccess.ownOrderRows(user, [order]).length > 0;
}
function requireOrderAction(req, res, next) {
  const user = req.user;
  let order = null;
  try { const d = Orders.getOrderDetail(req.params.id); order = d?.ok ? d.order : null; } catch { order = null; }
  const hasPerm = !!user && (Perm.can(user, 'createOrders') || Perm.can(user, 'approveOrders'));
  const bad = SecRules.refusalWithScope((inScope) => SecRules.orderActionRefusal({ user, order, hasPerm, inScope }),
    () => !!user && orderInUserScope(user, order), (e) => console.error(e));
  if (bad) return sendRefusal(res, bad);
  return next();
}
function requireRetailerWrite({ needScope }) {
  return (req, res, next) => {
    const user = req.user;
    const decoded = Retailer.decodeRetailerId(req.params.id);
    const firmOpen = !!user && !!decoded && (Perm.canViewFirm(user, decoded.firm) || BillAccess.companyOpen(user, [decoded.firm]));
    const bad = SecRules.refusalWithScope((inScope) => SecRules.retailerWriteRefusal({ user, decoded, needScope, inScope, firmOpen }), () => {
      const visibleIds = user ? Perm.visibleSalesmanUserIds(user) : null;
      if (!(user && user.role !== 'Admin' && needScope && decoded && visibleIds !== null)) return true;
      const detail = Retailer.getRetailer({ id: req.params.id, range: null });
      return !!(detail?.ok && Assignment.filterRowsBySalesmanScope([detail.retailer], visibleIds).length);
    }, (e) => console.error(e));
    if (bad) return sendRefusal(res, bad);
    return next();
  };
}

ScanBridge.mountScanBridge(app, { listCompanies, getWarehouse, isCompanyLoaded, combinedCompanyNames: () => Succession.combinedCompanyNames(), requireAuth });

function range(req) { return RequestInput.readRange(req.query); }
function firmWhs(req) {
  return resolveWarehouses(req.query.firm || '__combined__');
}
function periodWhs(req) {
  return periodBooks(req.query.firm || '__combined__');
}
function filters(req) { return RequestInput.readFilters(req.query); } 
const onlyFilters = (page, allowed) => (req, res, next) => {
  let bad;
  try { bad = PageFilters.unsupportedFilters(filters(req), typeof allowed === 'function' ? allowed(req) : allowed); }
  catch (e) { if (e.status === 400) return res.status(400).json({ ok: false, error: e.message }); throw e; }
  if (bad.length) return res.status(400).json({ ok: false, error: PageFilters.filterRefusal(page, bad) });
  next();
};
const SALES = ['SALES'], PURCHASE = ['PURCHASE'], RECEIPT = ['RECEIPT'], PAYMENT = ['PAYMENT'];
function salesmanGroupsOf(req) {
  const u = req.user;
  if (!u || (u.role !== 'Salesman' && u.role !== 'Senior Salesman')) return null;
  const ids = Perm.visibleSalesmanUserIds(u);
  if (ids === null) return null;
  const wanted = new Set(ids.map(Number));
  const names = new Set();
  for (const p of Iam.listSalesmanProfiles()) {
    if (!wanted.has(Number(p.userId)) || !p.active) continue;
    for (const n of Assignment.ownerKeysOfProfile(p)) names.add(String(n));
  }
  return [...names];
}
function reportFilters(req) {
  const list = filters(req);
  const groups = salesmanGroupsOf(req);
  if (groups === null) return list;
  const allowed = new Set(groups.map((g) => String(g).trim().toLowerCase()));
  const asked = list.find((f) => f.field === 'salesmen');
  const values = asked ? asked.values.filter((v) => allowed.has(String(v).trim().toLowerCase())) : [...new Set(groups.map(String))];
  let names = null;
  try { names = Assignment.shopNamesInScope(Perm.visibleSalesmanUserIds(req.user), req.query.firm || '__combined__'); } catch { names = null; }
  if (names) {
    const askedShops = list.find((f) => f.field === 'ledger');
    const firmQ = req.query.firm;
    if (askedShops && firmQ && firmQ !== '__combined__' && VisitAccess.isFieldUser(req.user)) {
      for (const n of askedShops.values.slice(0, 5)) {
        try { if (!names.includes(n) && VisitAccess.accessTo(req.user, firmQ, n)) names.push(n); } catch {  }
      }
    }
    const own = { field: 'ledger', values: names.length ? names : ['(not your party)'] };
    return asked ? [...list.filter((f) => f.field !== 'salesmen'), own, { field: 'salesmen', values: values.length ? values : ['(not your salesman group)'] }]
      : [...list.filter((f) => f.field !== 'salesmen'), own];
  }
  return [...list.filter((f) => f.field !== 'salesmen'), { field: 'salesmen', values: values.length ? values : ['(not your salesman group)'] }];
}

app.get('/api/health', (req, res) => res.json({ ok: true, ts: Date.now() }));

const requireCustomerOperationsFirm = (req, res, next) => {
  const firm = req.query.firm || req.body?.firm;
  if (!firm || firm === '__combined__') return res.status(400).json({ error: 'A single firm is required.' });
  if (!req.serviceSourceFirm && !Perm.canViewFirm(req.user, firm)) return res.status(403).json({ error: 'Firm access denied.' });
  next();
};
const OWN_COMPANY_OPERATIONS_PATH = /^\/(ledger-candidates|avatar-product-candidates|documents\/|voice-calls)/;
app.use('/api/customer-operations', (req, res, next) => {
  if (OWN_COMPANY_OPERATIONS_PATH.test(ReadAccess.normalPath(req.path))) return next();
  const firm = String(req.query?.firm || req.body?.firm || '');
  if (!firm || !req.user || !Perm.canViewFirm(req.user, firm)) return next();
  req.serviceSourceFirm = firm;
  if (req.query?.firm) req.query.firm = SERVICE_COMMON_FIRM;
  if (req.body && typeof req.body === 'object' && req.body.firm) req.body.firm = SERVICE_COMMON_FIRM;
  next();
});
/** The businesses whose service records this login may open; null means all of them. */
const serviceFamilies = (req) => (req.serviceFamilies !== undefined ? req.serviceFamilies : (req.serviceFamilies = req.user?.role === 'Admin' ? null
  : ServiceCompany.openFamilies(listCompanies().companies || [], (name) => Perm.canViewFirm(req.user, name))));
/** The Replacement app sends its photos here. It may do so for every company its role was given in People. */
function attachFamilies(req) {
  const families = serviceFamilies(req);
  if (!families || req.method !== 'POST' || !/^\/replacements\/[^/]+\/attachments\/?$/.test(req.path)) return families;
  return new Set([...families, ...(PhoneApps.phoneAppsOf(req.user.id)?.replacementCompanies || [])]);
}
app.use('/api/customer-operations', (req, res, next) => {
  const user = req.user;
  if (!user || user.role === 'Admin') return next();
  try {
    const ask = { user, method: req.method, path: req.path, body: req.body || {} };
    const refused = ServiceAccess.readRefusal({ ...ask, access: Iam.getPageAccessForRole(user.role) })
      || ServiceCompany.companyRefusal({ path: req.path, body: req.body, query: req.query }, attachFamilies(req))
      || ServiceAccess.caseRefusal(user, ServiceAccess.caseAsked(ask), { pageFirm: req.serviceSourceFirm || String(req.query?.firm || req.body?.firm || '') });
    return refused ? res.status(refused.status).json({ error: refused.error }) : next();
  } catch (e) {
    if (e?.code !== 'BOOKS_LOADING') console.error(e);
    return res.status(errorStatus(e)).json({ error: String(e.message || e) });
  }
});
// Who may do what in service. Field staff write a complaint and add a note. The office does the rest.
const runsService = (user) => user?.role === 'Admin' || Perm.can(user, 'manageDispatch');
const named = (body, keys) => Object.fromEntries(keys.filter((k) => body?.[k] !== undefined).map((k) => [k, body[k]]));
const COMPLAINT_KEYS = ['retailerLedgerName', 'customerName', 'phone', 'address', 'city', 'area', 'pincode', 'productName', 'productCategory', 'model', 'serialNumber', 'invoiceNumber', 'purchaseDate', 'warrantyStatus', 'warrantyCardNumber', 'dealerName', 'issueText', 'suspectedIssue', 'diagnosisConfidence', 'suggestedParts', 'troubleshooting', 'priority', 'idempotencyKey'];
const OFFICE_COMPLAINT_KEYS = ['serviceCentreId', 'serviceFee', 'slaHours'];
const ASSESSMENT_KEYS = ['address', 'city', 'area', 'productCategory', 'model', 'invoiceNumber', 'purchaseDate', 'warrantyStatus', 'suspectedIssue', 'diagnosisConfidence', 'suggestedParts', 'troubleshooting', 'note'];
const badMoney = (v, name) => (v === undefined || v === null || v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100000) ? null : { ok: false, error: `${name} must be 0 or more, and not over ₹1,00,000.` });
function newComplaint(req) {
  const office = runsService(req.user);
  const input = named(req.body, office ? [...COMPLAINT_KEYS, ...OFFICE_COMPLAINT_KEYS] : COMPLAINT_KEYS);
  const bad = CustomerOps.complaintInputError(input);
  return bad ? { ok: false, error: bad } : badMoney(input.serviceFee, 'The payout')
    || CustomerOps.createComplaint({ ...input, firm: req.body.firm, company: complaintFiledUnder(req), author: req.user.name, authorId: req.user.id, shopReadsProblem: req.body?.shopReadsProblem === true });
}
function moveComplaint(req) {
  const status = String(req.body?.status || '');
  if (['Closed', 'Cancelled', 'Rejected', 'Escalated'].includes(status) && !String(req.body?.note || '').trim()) return { ok: false, error: 'Write a reason first.' };
  const bad = CustomerOps.complaintInputError(named(req.body, ['note', 'shopMessage']));
  return bad ? { ok: false, error: bad } : CustomerOps.transitionComplaint({ ...named(req.body, ['status', 'note', 'shopMessage', 'technicianId', 'scheduledAt']), firm: req.body.firm, complaintId: req.params.id, author: req.user.name, byAdmin: req.user.role === 'Admin' });
}
async function sendCodeAgain(req) {
  const c = CustomerOps.complaintCode({ firm: req.body.firm, complaintId: req.params.id, author: req.user.name, action: 'Happy Code sent again' });
  if (!c.ok) return c;
  const sms = await smsComplaintCustomer({ complaintId: c.id, phone: c.phone, reference: c.reference, happyCode: c.happyCode, again: true });
  return sms.status === 'queued' || sms.status === 'sent' ? { ok: true, status: sms.status }
    : { ok: false, error: sms.status === 'skipped' ? `The message was not sent: ${sms.why}.` : `The message was not sent. ${sms.error || ''}`.trim() };
}
/** Our own products: the company's own-brand groups, or every product when no own brand is set. */
const isServiceItem = (item) => { const b = Company.profile().brand; return b.mode !== 'match' || !b.groups.length || Company.isOwnBrandGroup(item?.rootStockGroup); };
const openRows = (req, result, kind, idOf) => (Array.isArray(result?.rows) && serviceFamilies(req) ? { ...result, rows: ServiceCompany.keepOpen(result.rows, serviceFamilies(req), kind, idOf) } : result);
const ownCases = (req, result, kind) => (Array.isArray(result?.rows) ? { ...result, rows: ServiceAccess.keepOwn(req.user, openRows(req, result, kind).rows, { pageFirm: req.serviceSourceFirm }) } : result);
const ownComplaintRows = (req, all, result = openRows(req, all, 'complaint', (r) => r.complaint_id)) => (ServiceAccess.isCutToShops(req.user) ? { ...result, rows: ServiceAccess.keepWhereOwn(req.user, result.rows, 'complaint_id', CustomerOps.listComplaints(req.query.firm).rows, { pageFirm: req.serviceSourceFirm }) } : result);
const ownParcelRows = (req, all, result = openRows(req, all, 'bundle', (r) => r.bundle_id)) => (ServiceAccess.isCutToShops(req.user) ? { ...result, rows: ServiceAccess.keepWhereOwn(req.user, result.rows, 'bundle_id', CustomerOps.listReplacementBundles(req.query.firm).rows, { pageFirm: req.serviceSourceFirm }) } : result);
const withCompany = (req, result) => {
  let books = null;
  try { books = ServiceAccess.booksFor(req.user, req.serviceSourceFirm); } catch (e) { if (e?.code !== 'BOOKS_LOADING') throw e; }
  return { ...result, rows: ComplaintCompany.tagCompany(result.rows, books) };
};
const complaintFiledUnder = (req) => {
  const c = String(req.body?.company ?? req.serviceSourceFirm ?? '').trim();
  return c && c !== '__combined__' && Perm.canViewFirm(req.user, c) ? c : '';
};
function customerOperationsWarehouse(firm) {
  const warehouse = getWarehouse(firm);
  if (!warehouse) throw new Error('Firm warehouse is unavailable.');
  return warehouse;
}
function customerOperationsLedgerCandidate(firm, ledgerKey) {
  const key = String(ledgerKey || '').trim().toLowerCase();
  return customerOperationsWarehouse(firm).ledgersArr.find((ledger) => ledger.norm === key) || null;
}
// A suggestion's key is "firm::item"; the books and the saved rows use the item part only.
const serviceItemCode = (itemCode) => String(itemCode || '').split('::').pop().trim().toLowerCase();
function customerOperationsAvatarItem(firm, itemCode) {
  const item = customerOperationsWarehouse(firm).itemMeta.get(serviceItemCode(itemCode));
  return item && isServiceItem(item) ? item : null;
}
const SERVICE_COMPLAINT_UPLOAD_DIR = path.join(DATA_ROOT, 'uploads', 'service-complaints');
mkdirSync(SERVICE_COMPLAINT_UPLOAD_DIR, { recursive: true });
const serviceComplaintUpload = uploader({ storage: multer.diskStorage({ destination: (_req, _file, cb) => cb(null, SERVICE_COMPLAINT_UPLOAD_DIR), filename: (_req, file, cb) => cb(null, crypto.randomUUID() + ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' }[file.mimetype] || '')) }), limits: { fileSize: 10 * 1024 * 1024 }, fileFilter: (_req, file, cb) => cb(null, ['image/jpeg','image/png','image/webp','application/pdf'].includes(file.mimetype)) });
const REPLACEMENT_ATTACHMENT_UPLOAD_DIR = path.join(DATA_ROOT, 'uploads', 'replacement-cases');
mkdirSync(REPLACEMENT_ATTACHMENT_UPLOAD_DIR, { recursive: true });
const REPLACEMENT_ATTACHMENT_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };
const PHONE_ONLY_ATTACHMENT_TYPES = { 'image/heic': '.heic', 'image/heif': '.heif' };
function replacementAttachmentExtension(file) {
  if (REPLACEMENT_ATTACHMENT_TYPES[file.mimetype]) return REPLACEMENT_ATTACHMENT_TYPES[file.mimetype];
  if (!phoneApiOn) return '';
  if (PHONE_ONLY_ATTACHMENT_TYPES[file.mimetype]) return PHONE_ONLY_ATTACHMENT_TYPES[file.mimetype];
  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  return file.mimetype === 'application/octet-stream' && ['.jpg', '.jpeg', '.png', '.webp', '.pdf', '.heic', '.heif'].includes(ext) ? ext : '';
}
const replacementAttachmentUpload = uploader({ storage: multer.diskStorage({ destination: (_req, _file, cb) => cb(null, REPLACEMENT_ATTACHMENT_UPLOAD_DIR), filename: (_req, file, cb) => cb(null, crypto.randomUUID() + replacementAttachmentExtension(file)) }), limits: { fileSize: 10 * 1024 * 1024 }, fileFilter: (_req, file, cb) => cb(null, !!replacementAttachmentExtension(file)) });
app.post('/api/customer-operations/complaints/delete-finished', requireAdmin, requireCustomerOperationsFirm, wrap((req) => (req.body?.dryRun || bulkConfirmed(req)
  ? CustomerOps.archiveFinishedComplaints({ firm: req.body.firm, dryRun: !!req.body?.dryRun, author: req.user.name })
  : { ok: false, error: 'Type DELETE to confirm.' })));
app.get('/api/customer-operations/complaint-trash', requireAdmin, requireCustomerOperationsFirm, wrap((req) => CustomerOps.listArchivedComplaints({ firm: req.query.firm })));
app.post('/api/customer-operations/complaint-trash/:batch/restore', requireAdmin, requireCustomerOperationsFirm, wrap((req) => CustomerOps.restoreArchivedComplaints({ firm: req.body.firm, batch: req.params.batch, author: req.user.name })));
app.get('/api/customer-operations/product-health', requirePerm('manageDispatch'), requireCustomerOperationsFirm, async (req, res) => {
  try {
    const every = PriceBookEngine.booksInUse(), open = (n) => Perm.canViewFirm(req.user, n);
    const used = every.used.filter((b) => open(b.name)), loading = every.loading.filter((b) => open(b?.name || b));
    const focus = ['family', 'model', 'town', 'shop', 'centre', 'serviceProduct'].includes(req.query.focusKind) && req.query.focusKey ? { kind: req.query.focusKind, key: String(req.query.focusKey) } : null;
    const out = await ProductHealthStore.report({ families: serviceFamilies(req), books: used, until: PriceBookEngine.bookUntil(used), firm: req.query.firm, from: req.query.from, to: req.query.to, company: req.query.company, fee: req.query.fee, focus });
    res.json({ ...out, loading });
  } catch (e) { console.error(e); res.status(e?.status || 500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/customer-operations/product-health/product-links', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => ProductHealthStore.saveProductLinks({ firm: req.body.firm, productId: req.body.productId, items: req.body.items, author: req.user?.name || '' })));
const productHealthUpload = uploader({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 }, fileFilter: (_req, file, cb) => cb(null, /\.xlsx$/i.test(file.originalname || '')) });
app.post('/api/customer-operations/product-health/complaint-sheet', requirePerm('manageDispatch'), requireCustomerOperationsFirm, productHealthUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, error: 'Choose the complaint sheet (.xlsx, up to 15 MB).' });
    const best = await ProductHealthStore.readComplaintWorkbook(req.file.buffer);
    res.json(ProductHealthStore.saveComplaintHistory({ firm: req.query.firm, best, filename: req.file.originalname, author: req.user?.name || '' }));
  } catch (e) { if (!e?.status) console.error(e); res.status(e?.status || 500).json({ ok: false, error: String(e.message || e) }); }
});
const sheetLinkError = (res, e) => { if (!e?.status) console.error(e); res.status(e?.status || 500).json({ ok: false, error: String(e.message || e) }); };
app.get('/api/customer-operations/product-health/sheet-link', requirePerm('manageDispatch'), requireCustomerOperationsFirm, (req, res) => {
  try { res.json({ ok: true, link: ComplaintSheetLink.linkStatus(req.query.firm) }); } catch (e) { sheetLinkError(res, e); }
});
app.put('/api/customer-operations/product-health/sheet-link', requirePerm('manageDispatch'), requireCustomerOperationsFirm, async (req, res) => {
  try {
    ComplaintSheetLink.saveLink({ firm: req.query.firm, url: req.body?.url, author: req.user?.name || '' });
    let loaded = null; let error = null;
    try { loaded = await ComplaintSheetLink.syncSheetLink(req.query.firm, { force: true, author: req.user?.name || 'Google link' }); } catch (e) { error = String(e.message || e); }
    res.json({ ok: true, link: ComplaintSheetLink.linkStatus(req.query.firm), loaded, error });
  } catch (e) { sheetLinkError(res, e); }
});
app.post('/api/customer-operations/product-health/sheet-link/sync', requirePerm('manageDispatch'), requireCustomerOperationsFirm, async (req, res) => {
  try { const loaded = await ComplaintSheetLink.syncSheetLink(req.query.firm, { force: true, author: req.user?.name || 'Google link' }); res.json({ ok: true, loaded, link: ComplaintSheetLink.linkStatus(req.query.firm) }); } catch (e) { sheetLinkError(res, e); }
});
app.delete('/api/customer-operations/product-health/sheet-link', requirePerm('manageDispatch'), requireCustomerOperationsFirm, (req, res) => {
  try { res.json(ComplaintSheetLink.removeLink(req.query.firm)); } catch (e) { sheetLinkError(res, e); }
});
app.get('/api/customer-operations/overview', requireAuth, requireCustomerOperationsFirm, wrap((req) => {
  const cut = ServiceAccess.isCutToShops(req.user) || !!serviceFamilies(req);
  const cases = ownCases(req, CustomerOps.listReplacementCases(req.query.firm), 'case').rows || [];
  const idsOf = (rows) => new Set(rows.map((r) => Number(r.id)));
  const o = CustomerOps.overview(req.query.firm, cut ? { complaintIds: idsOf(ownCases(req, CustomerOps.listComplaints(req.query.firm), 'complaint').rows), replacementIds: idsOf(cases) } : {});
  if (o && RepCompany.pageFamily(repScope(req))) {
    const mine = RepCompany.keepCompany(cases, repScope(req), 'case');
    o.replacements = mine.length - finishedReplacements(mine, CustomerOps.listReplacementBundles(req.query.firm).rows).size;
  }
  return o;
}));
app.post('/api/customer-operations/documents/generate', requireAnyPerm('createOrders', 'manageDispatch'), requireCustomerOperationsFirm, async (req,res)=>{try{const result=await CustomerDocuments.generateOperationalPdf({...req.body,caseFirm:SERVICE_COMMON_FIRM,author:req.user.name});return res.status(result.ok?200:400).json(result);}catch(error){return res.status(500).json({ok:false,error:String(error.message||error)});}});
app.get('/api/customer-operations/documents/:id/download', requireAuth, requireCustomerOperationsFirm, (req,res)=>{const document=CustomerDocuments.getOperationalDocument({firm:req.query.firm,id:req.params.id});if(!document)return res.status(404).json({error:'Document not found.'});return res.download(document.file_path,document.filename);});
const requireCustomerOperationsScope = (req, res, next) => {
  const firm = req.query.firm || req.body?.firm;
  if (!firm) return res.status(400).json({ error: 'A firm scope is required.' });
  if (firm !== '__combined__' && !Perm.canViewFirm(req.user, firm)) return res.status(403).json({ error: 'Firm access denied.' });
  next();
};
function customerOperationScopes(req, firm) {
  const choices = firm === '__combined__' ? listCompanies().companies : listCompanies().companies.filter((company) => company.key === firm);
  return choices.filter((company) => Perm.canViewFirm(req.user, company.key));
}
app.get('/api/customer-operations/ledger-candidates', requireAuth, requireCustomerOperationsScope, wrap((req) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const ledgersOf = (company) => {
    const wh = customerOperationsWarehouse(company.key);
    if (!ServiceAccess.isCutToShops(req.user)) return wh.ledgersArr;
    const mine = new Set(ServiceAccess.keepOwn(req.user, wh.ledgersArr.map((l) => ({ retailer_ledger_name: l.name })), { books: [wh] }).map((r) => r.retailer_ledger_name));
    return wh.ledgersArr.filter((l) => mine.has(l.name));
  };
  const rows = customerOperationScopes(req, req.query.firm).flatMap((company) => ledgersOf(company)
    .filter((ledger) => !q || [ledger.name, ledger.mobile, ledger.phone, ledger.address].some((value) => String(value || '').toLowerCase().includes(q)))
    .map((ledger) => ({ name: ledger.name, key: `${company.key}::${ledger.norm}`, sourceKey: ledger.norm, sourceFirm: company.key, mobile: ledger.mobile || '', phone: ledger.phone || '', address: ledger.address || '' })));
  return { rows: rows.sort((a, b) => a.name.localeCompare(b.name)) };
}));
app.get('/api/customer-operations/avatar-product-candidates', requireAuth, requireCustomerOperationsScope, wrap((req) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const rows = customerOperationScopes(req, req.query.firm).flatMap((company) => [...customerOperationsWarehouse(company.key).itemMeta.entries()]
    .filter(([, item]) => isServiceItem(item))
    .filter(([key, item]) => !q || String(item.name || '').toLowerCase().includes(q) || String(item.group || '').toLowerCase().includes(q) || key.includes(q))
    .map(([key, item]) => ({ key: `${company.key}::${key}`, sourceKey: key, sourceFirm: company.key, name: item.name, group: item.group || '', unit: item.unit || '' })));
  return { rows: rows.sort((a, b) => a.name.localeCompare(b.name)) };
}));
app.get('/api/customer-operations/service-centres', requireAuth, requireCustomerOperationsFirm, wrap((req) => CustomerOps.listServiceCentres(req.query.firm)));
app.get('/api/customer-operations/technicians', requireAuth, requireCustomerOperationsFirm, wrap((req) => CustomerOps.listTechnicians(req.query.firm)));
app.post('/api/customer-operations/technicians', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.createTechnician({ ...req.body, author: req.user.name }))));
app.post('/api/customer-operations/complaints/:id/technician', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.assignComplaintTechnician({ ...req.body, complaintId:req.params.id, author:req.user.name }))));
app.get('/api/customer-operations/service-centres/:id/ledger', requireAnyPerm('manageDispatch', 'manageCreditControl'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.listServiceCentreLedger(req.query.firm, req.params.id)));
app.post('/api/customer-operations/service-centres/:id/ledger', requireAnyPerm('manageDispatch', 'manageCreditControl'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.postServiceCentreLedgerEntry({ ...named(req.body, ['firm', 'entryType', 'amount', 'reason', 'reference', 'idempotencyKey']), serviceCentreId:req.params.id, author:req.user.name }))));
app.post('/api/customer-operations/service-centres/:id/ledger/:entryId/reverse', requireAnyPerm('manageDispatch', 'manageCreditControl'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.reverseServiceCentreLedgerEntry({ firm: req.body.firm, reason: req.body.reason, serviceCentreId: req.params.id, entryId: req.params.entryId, author: req.user.name }))));
app.get('/api/customer-operations/service-centre-ledger-summary', requireAnyPerm('manageDispatch', 'manageCreditControl'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.listServiceCentreLedgerSummary(req.query.firm)));
app.get('/api/customer-operations/warranty-outreach', requireAuth, requireCustomerOperationsFirm, wrap((req) => ownComplaintRows(req, CustomerOps.listWarrantyExpiryOutreach(req.query.firm))));
app.post('/api/customer-operations/complaints/:id/warranty-outreach', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.recordWarrantyOutreach({ ...req.body, complaintId:req.params.id, author:req.user.name })));
app.get('/api/customer-operations/complaints/:id/warranty-outreach', requireAuth, requireCustomerOperationsFirm, wrap((req) => CustomerOps.listWarrantyOutreachLog(req.query.firm, req.params.id)));
app.get('/api/customer-operations/warranty-outreach-log', requireAuth, requireCustomerOperationsFirm, wrap((req) => ownComplaintRows(req, CustomerOps.listWarrantyOutreachLog(req.query.firm))));
app.get('/api/customer-operations/service-visits', requireAuth, requireCustomerOperationsFirm, wrap((req) => ownComplaintRows(req, CustomerOps.listServiceVisits(req.query.firm))));
app.post('/api/customer-operations/service-visits', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.createServiceVisit({ ...named(req.body, ['firm', 'complaintId', 'technicianId', 'scheduledAt', 'note']), author:req.user.name }))));
app.post('/api/customer-operations/service-visits/:id/status', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.updateServiceVisit({ ...req.body, anyPastTime: false, visitId:req.params.id, author:req.user.name }))));
app.post('/api/customer-operations/service-visits/:id/confirmation', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.confirmServiceVisit({ ...req.body, visitId:req.params.id, author:req.user.name, byAdmin: req.user.role === 'Admin' && !String(req.body?.happyCode || '').trim() }))));
app.post('/api/customer-operations/service-centres', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => {
  const ledger = customerOperationsLedgerCandidate(req.serviceSourceFirm || req.body.firm, req.body.ledgerKey);
  if (!ledger) refuse(400, 'Choose the Tally ledger from the suggestions.');
  const made = orRefuse(req, CustomerOps.createServiceCentre({ ...req.body, ledgerName: ledger.name, ledgerKey: ledger.norm, author: req.user.name }));
  if (made?.ok && made.id) {
    const source = req.serviceSourceFirm || req.body.firm;
    CentreVisits.setCentreVisitSettings(openMetaDb(), SERVICE_COMMON_FIRM, { centreId: made.id, tallyLedger: ledger.name, tallyFirm: source, company: CentreVisits.companyKey(source) || undefined });
  }
  return made;
}));
app.post('/api/customer-operations/service-centres/:id/products', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => {
  const item = customerOperationsAvatarItem(req.serviceSourceFirm || req.body.firm, req.body.itemCode);
  if (!item) refuse(400, 'Choose a product from the suggestions.');
  return CustomerOps.addServiceCentreProduct({ ...req.body, itemName: item.name, itemCode: serviceItemCode(req.body.itemCode), serviceCentreId: req.params.id, author: req.user.name });
}));
app.post('/api/customer-operations/service-centres/:id/edit', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.updateServiceCentre({ ...req.body, serviceCentreId: req.params.id, author: req.user.name }))));
app.get('/api/customer-operations/service-centre-visits', requireAuth, requireCustomerOperationsFirm, wrap((req) => {
  const db = openMetaDb();
  CustomerOps.initialize();
  const companies = CentreVisits.centreCompanies((f) => Perm.canViewFirm(req.user, f.name)), closed = new Set(CentreVisits.centreCompanies((f) => !Perm.canViewFirm(req.user, f.name)).map((c) => c.id));
  const centres = CentreVisits.centreHealth(db, SERVICE_COMMON_FIRM, {}).filter((c) => !closed.has(c.company)).map((c) => (!c.tallyFirm || Perm.canViewFirm(req.user, c.tallyFirm) ? c : { ...c, tallyFirm: '' }));
  return { ok: true, companies, centres, shortages: CentreVisits.centreShortages(db, SERVICE_COMMON_FIRM, {}) };
}));
app.post('/api/customer-operations/service-centres/:id/visit-settings', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => {
  const body = req.body || {};
  const settings = {};
  if (body.company !== undefined) settings.company = body.company;
  if (body.visitEveryDays !== undefined) settings.visitEveryDays = body.visitEveryDays;
  if (body.ledgerKey) {
    const source = req.serviceSourceFirm || body.firm;
    const ledger = customerOperationsLedgerCandidate(source, body.ledgerKey);
    if (!ledger) throw new Error('Choose the centre\'s Tally ledger from the suggestions.');
    settings.tallyLedger = ledger.name; settings.tallyFirm = source;
    if (settings.company === undefined && CentreVisits.companyKey(source)) settings.company = CentreVisits.companyKey(source);
  } else if (body.clearLedger) { settings.tallyLedger = ''; settings.tallyFirm = ''; }
  return CentreVisits.setCentreVisitSettings(openMetaDb(), SERVICE_COMMON_FIRM, { centreId: req.params.id, ...settings });
}));
app.get('/api/customer-operations/service-centres/:id/tally', requireAuth, requireCustomerOperationsFirm, wrap((req) => {
  const db = openMetaDb();
  const centre = CentreVisits.centreHealth(db, SERVICE_COMMON_FIRM, { centreId: req.params.id, withSpares: false })[0];
  if (!centre) throw new Error('Service centre not found.');
  const keys = CentreVisits.tallyCompaniesFor(listCompanies()?.companies || [], centre).filter((k) => Perm.canViewFirm(req.user, k));
  if (!keys.length) refuse(403, 'This centre\'s Tally account is in a company your login does not open.');
  const loaded = keys.filter((k) => isCompanyLoaded(k));
  for (const k of keys.filter((x) => !loaded.includes(x))) { try { loadCompanyInBackground(k)?.catch?.(() => {}); } catch {  } }
  if (!loaded.length) throw Object.assign(new Error('The Tally books are still loading. Try again in a minute.'), { status: 503 });
  const books = loaded.map((k) => { try { return getWarehouse(k); } catch { return null; } }).filter(Boolean);
  const spares = db.prepare('SELECT id, item_name, item_code FROM service_spares WHERE firm=? AND active=1').all(SERVICE_COMMON_FIRM);
  return { ...CentreVisits.tallyGivenToCentre(books, centre.tallyLedger, spares), companies: loaded };
}));
app.get('/api/customer-operations/service-centres/:id/visits', requireAuth, requireCustomerOperationsFirm, wrap((req) => ({ ok: true, rows: CentreVisits.listCentreVisits(openMetaDb(), SERVICE_COMMON_FIRM, req.params.id) })));
app.get('/api/customer-operations/service-centres/:id/products', requireAuth, requireCustomerOperationsFirm, wrap((req) => CustomerOps.listServiceCentreProducts(req.query.firm, req.params.id)));
app.post('/api/customer-operations/service-centres/:id/products/:linkId/remove', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.removeServiceCentreProduct({ ...req.body, serviceCentreId: req.params.id, productLinkId: req.params.linkId, author: req.user.name })));
app.get('/api/customer-operations/service-products', requireAuth, requireCustomerOperationsFirm, wrap((req)=>CustomerOps.listServiceProducts(req.query.firm)));
app.post('/api/customer-operations/service-products', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => {
  const item = customerOperationsAvatarItem(req.serviceSourceFirm || req.body.firm, req.body.itemCode);
  if (!item) refuse(400, 'Choose a product from the suggestions.');
  return orRefuse(req, CustomerOps.upsertServiceProduct({ ...req.body, itemName:item.name, itemCode:serviceItemCode(req.body.itemCode), category:item.group || '', author:req.user.name }));
}));
app.get('/api/customer-operations/service-products/:id/spares', requireAuth, requireCustomerOperationsFirm, wrap((req)=>CustomerOps.listServiceProductSpares(req.query.firm,req.params.id)));
app.post('/api/customer-operations/service-products/:id/spares', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req)=>CustomerOps.linkServiceProductSpare({ ...req.body, productId:req.params.id, author:req.user.name })));
app.get('/api/customer-operations/warehouse-stock', requireAuth, requireCustomerOperationsFirm, wrap((req)=>CustomerOps.listWarehouseStock(req.query.firm)));
app.post('/api/customer-operations/warehouse-stock/adjustments', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req)=>CustomerOps.adjustWarehouseStock({ ...req.body, author:req.user.name })));
app.post('/api/customer-operations/warehouse-stock/dispatch', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req)=>CustomerOps.dispatchWarehouseStock({ ...req.body, author:req.user.name })));
app.get('/api/customer-operations/spares', requireAuth, requireCustomerOperationsFirm, wrap((req)=>CustomerOps.listSpares(req.query.firm)));
app.get('/api/customer-operations/spare-stock', requireAuth, requireCustomerOperationsFirm, wrap((req)=>CustomerOps.listSpareStock(req.query.firm)));
app.post('/api/customer-operations/spares', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.upsertSpare({ ...req.body, author: req.user.name }))));
app.post('/api/customer-operations/stock/count', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.setStockCount({ ...req.body, author: req.user.name })));
app.post('/api/customer-operations/stock/adjustments', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.adjustSpareStock({ ...req.body, author: req.user.name })));
app.get('/api/customer-operations/spare-intelligence', requireAuth, requireCustomerOperationsFirm, wrap((req) => CustomerOps.spareIntelligence(req.query.firm)));
app.get('/api/customer-operations/spare-reservations', requireAuth, requireCustomerOperationsFirm, wrap((req) => ownComplaintRows(req, CustomerOps.listSpareReservations(req.query.firm))));
app.post('/api/customer-operations/stock/transfers', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.transferSpareStock({ ...req.body, author: req.user.name })));
app.post('/api/customer-operations/stock/defective', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.markDefectiveSpare({ ...req.body, author: req.user.name })));
app.post('/api/customer-operations/spare-reservations', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.reserveSpareForComplaint({ ...req.body, author: req.user.name }))));
app.post('/api/customer-operations/spare-reservations/:id/finish', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.finishSpareReservation({ ...req.body, reservationId:req.params.id, author:req.user.name })));
app.get('/api/customer-operations/complaints', requireAuth, requireCustomerOperationsFirm, wrap((req) => withCompany(req, ownCases(req, CustomerOps.listComplaints(req.query.firm), 'complaint'))));
app.post('/api/customer-operations/complaints', requireAnyPerm('createOrders', 'manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, newComplaint(req))));
app.post('/api/customer-operations/complaints/:id/remark', requireAnyPerm('createOrders', 'manageDispatch'), requireCustomerOperationsFirm, wrap((req) => {
  const note = String(req.body?.note || '').trim();
  return orRefuse(req, !note ? { ok: false, error: 'Write a note first.' } : note.length > 1000 ? { ok: false, error: 'The note is too long. Keep it under 1000 letters.' } : CustomerOps.addComplaintRemark({ firm: req.body.firm, complaintId: req.params.id, note, author: req.user.name }));
}));
app.post('/api/customer-operations/complaints/:id/status', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, moveComplaint(req))));
app.post('/api/customer-operations/complaints/:id/complete', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.completeComplaint({ ...named(req.body, ['firm', 'happyCode', 'idempotencyKey', 'spares', 'note', 'shopMessage']), allowMinus: req.body?.allowMinus === true, complaintId: req.params.id, author: req.user.name, sourceChannel: 'staff' }))));
app.post('/api/customer-operations/complaints/:id/payout', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.setComplaintPayout({ firm: req.body.firm, amount: req.body.amount, complaintId: req.params.id, author: req.user.name }))));
app.get('/api/customer-operations/complaints/:id/happy-code', requireAdmin, requireCustomerOperationsFirm, wrap((req) => { const c = orRefuse(req, CustomerOps.complaintCode({ firm: req.query.firm, complaintId: req.params.id, author: req.user.name, action: 'Happy Code shown' })); return c.ok ? { ok: true, happyCode: c.happyCode, phone: c.phone } : c; }));
app.post('/api/customer-operations/complaints/:id/happy-code/send', requirePerm('manageDispatch'), requireCustomerOperationsFirm, (req, res) => sendCodeAgain(req).then((r) => res.status(r.ok ? 200 : 400).json(r)).catch((e) => { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }));
app.post('/api/customer-operations/complaints/:id/happy-code', requirePerm('manageDispatch'), requireCustomerOperationsFirm, async (req, res) => {
  try {
    const made = CustomerOps.resetComplaintHappyCode({ firm: req.body.firm, complaintId: req.params.id, author: req.user.name });
    if (!made.ok) return res.status(400).json(made);
    if (req.user.role === 'Admin') return res.json(made);
    // Others do not see the code: it goes to the customer, so it still proves that the customer agreed.
    const sent = await sendCodeAgain(req);
    return res.json({ ok: true, sent: sent.ok, message: sent.ok ? 'A new code was sent to the customer.' : 'A new code was made, but no message went out. Ask an admin to read it to the customer.' });
  } catch (e) { console.error(e); return res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/customer-operations/complaints/:id/centre', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.assignComplaintServiceCentre({ firm: req.body?.firm, complaintId: req.params.id, serviceCentreId: req.body?.serviceCentreId, author: req.user.name, sourceChannel: 'staff' })));
app.get('/api/customer-operations/spare-requests', requireAuth, requireCustomerOperationsFirm, wrap((req) => ownComplaintRows(req, CustomerOps.listSpareRequests(req.query.firm, { status: req.query.status, serviceCentreId: req.query.serviceCentreId, complaintId: req.query.complaintId }))));
app.get('/api/customer-operations/spare-requests/:id/events', requireAuth, requireCustomerOperationsFirm, wrap((req) => CustomerOps.listSpareRequestEvents(req.query.firm, req.params.id)));
app.post('/api/customer-operations/spare-requests', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.createSpareRequest({ ...req.body, author: req.user.name }))));
app.post('/api/customer-operations/spare-requests/:id/status', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => CustomerOps.transitionSpareRequest({ ...req.body, requestId: req.params.id, author: req.user.name })));
app.post('/api/customer-operations/complaints/:id/assessment', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.updateComplaintAssessment({ ...named(req.body, ASSESSMENT_KEYS), firm: req.body.firm, complaintId:req.params.id, author:req.user.name, byAdmin: req.user.role === 'Admin' }))));
app.post('/api/customer-operations/complaints/:id/attachments', requireAnyPerm('createOrders', 'manageDispatch'), serviceComplaintUpload.single('file'), (req, res) => {
  const firm = req.body?.firm;
  if (!firm || firm === '__combined__' || !Perm.canViewFirm(req.user, firm)) {
    try { if (req.file) unlinkSync(req.file.path); } catch {}
    return res.status(firm ? 403 : 400).json({ ok: false, error: firm ? 'Firm access denied.' : 'A single firm is required.' });
  }
  if (!req.file) return res.status(400).json({ ok:false, error:'A JPEG, PNG, WebP, or PDF up to 10 MB is required.' });
  const result=CustomerOps.addComplaintAttachment({firm: SERVICE_COMMON_FIRM, complaintId:req.params.id, filename:req.file.originalname, mimeType:req.file.mimetype, storagePath:req.file.filename, sourceChannel:'staff', author:req.user.name});
  if(!result.ok){ try{unlinkSync(req.file.path)}catch{} return res.status(400).json(result); }
  return res.json(result);
});
app.get('/api/customer-operations/complaints/:id/attachments', requireAuth, requireCustomerOperationsFirm, wrap((req)=>CustomerOps.listComplaintAttachments(req.query.firm,req.params.id)));
app.get('/api/customer-operations/attachments/:id/download', requireAuth, requireCustomerOperationsFirm, (req,res)=>{ const attachment=CustomerOps.complaintAttachment(req.query.firm,req.params.id); if(!attachment)return res.status(404).json({error:'Attachment not found.'}); return res.download(path.join(SERVICE_COMPLAINT_UPLOAD_DIR,attachment.storage_path),attachment.filename); });
app.post('/api/customer-operations/replacements/:id/attachments', requireAnyPerm('createOrders', 'manageDispatch'), replacementAttachmentUpload.single('file'), (req, res) => {
  const firm = codeFirm(phoneFirmFor(req.body?.firm));
  if (!firm || firm === '__combined__' || !Perm.canViewFirm(req.user, firm)) {
    try { if (req.file) unlinkSync(req.file.path); } catch {}
    return res.status(firm ? 403 : 400).json({ ok: false, error: firm ? 'Firm access denied.' : 'A single firm is required.' });
  }
  if (!req.file) return res.status(400).json({ ok:false, error:'A JPEG, PNG, WebP, or PDF up to 10 MB is required.' });
  const idempotencyKey = phoneApiOn ? String(req.body?.idempotencyKey || '').trim() : '';
  if (idempotencyKey) {
    const earlier = PhoneEvidence.findUpload(idempotencyKey, req.params.id);
    if (earlier) { try { unlinkSync(req.file.path); } catch {} return res.json({ ok: true, id: earlier }); }
  }
  const result=CustomerOps.addReplacementAttachment({firm: SERVICE_COMMON_FIRM, replacementId:req.params.id, filename:req.file.originalname, mimeType:req.file.mimetype, storagePath:req.file.filename, sourceChannel:idempotencyKey ? 'phone' : 'staff', author:req.user.name});
  if(!result.ok){ try{unlinkSync(req.file.path)}catch{} return res.status(400).json(result); }
  if (idempotencyKey) PhoneEvidence.recordUpload(idempotencyKey, req.params.id, result.id);
  return res.json(result);
});
app.get('/api/customer-operations/replacements/:id/attachments', requireAuth, requireCustomerOperationsFirm, wrap((req)=>CustomerOps.listReplacementAttachments(req.query.firm,req.params.id)));
app.get('/api/customer-operations/replacement-attachments/:id/download', requireAuth, requireCustomerOperationsFirm, (req,res)=>{ const attachment=CustomerOps.replacementAttachment(req.query.firm,req.params.id); if(!attachment)return res.status(404).json({error:'Attachment not found.'}); return res.download(path.join(REPLACEMENT_ATTACHMENT_UPLOAD_DIR,attachment.storage_path),attachment.filename); });
app.get('/api/customer-operations/complaints/:id/events', requireAuth, requireCustomerOperationsFirm, wrap((req) => CustomerOps.listComplaintEvents(req.query.firm, req.params.id)));
app.get('/api/customer-operations/replacements/:id/events', requireAuth, requireCustomerOperationsFirm, wrap((req) => { const out = CustomerOps.listReplacementEvents(req.query.firm, req.params.id); return { ...out, rows: hideParcelCodes(req, (out.rows || []).map((r) => ({ ...r, eventId: r.id, id: Number(req.params.id) })), 'case').map(({ eventId, ...r }) => ({ ...r, id: eventId })) }; }));
/** Turns a refused save into a clear 400, instead of a 200 that says it failed. */
const orRefuse = (req, result) => { if (result?.ok === false && !req.res.headersSent) req.res.status(400); return result; };
const repPageOnly = (pages) => (req, res, next) => (req.user?.role === 'Admin' || pageOpenForRole(req.user?.role)(pages) ? next() : res.status(403).json({ error: 'This page is not open for you. Ask the owner if you need it.' }));
/** The same save sent twice (a double click, a slow line) is done once: the second gets the first answer. */
const recentSaves = new Map();
const once = (fn) => (req) => {
  const { requestId, ...body } = req.body || {}, t = Date.now();
  const key = JSON.stringify([req.user.id, req.originalUrl, req.serviceSourceFirm, requestId ? String(requestId).slice(0, 80) : body]);
  for (const [k, v] of recentSaves) if (v.until < t) recentSaves.delete(k);
  const before = recentSaves.get(key);
  if (before) return { ...before.result, repeated: true };
  const result = fn(req);
  if (result?.ok !== false) recentSaves.set(key, { result, until: t + (requestId ? 600_000 : 5_000) });
  return result;
};
/** The office login of the Replacement app proves it holds a parcel by its code, so it never gets the code here either. */
const codesHidden = (req) => req.user?.role !== 'Admin' && NativePhoneLogins.phoneProfileOf(req.user?.id)?.replacement_role === 'OFFICE';
const hideParcelCodes = (req, rows, kind) => {
  if (!Array.isArray(rows) || !rows.length || !codesHidden(req)) return rows;
  const waiting = new Map(CustomerOps.listReplacementBundles(SERVICE_COMMON_FIRM).rows.filter((b) => b.status !== 'Received').map((b) => [Number(b.id), b]));
  const byCase = new Map(); for (const b of waiting.values()) byCase.set(Number(b.replacement_id), [...(byCase.get(Number(b.replacement_id)) || []), b.code]);
  return rows.map((r) => {
    const codes = kind === 'case' ? byCase.get(Number(r.id)) : waiting.has(Number(r.bundle_id ?? r.id)) ? [waiting.get(Number(r.bundle_id ?? r.id)).code] : null;
    return codes?.length ? ReplacementImport.withoutCodes(r, codes) : r;
  });
};
const repScope = (req) => (String(req.query?.allCompanies || '') === '1' ? null : req.serviceSourceFirm);
const repRows = (req, result, kind) => (result && Array.isArray(result.rows) ? { ...result, rows: hideParcelCodes(req, RepCompany.keepCompany(result.rows, repScope(req), kind), kind) } : result);
app.get('/api/customer-operations/replacements', requireAuth, requireCustomerOperationsFirm, wrap((req) => repRows(req, ownCases(req, CustomerOps.listReplacementCases(req.query.firm), 'case'), 'case')));
app.get('/api/customer-operations/replacement-stock', requireAuth, repPageOnly(['/replacement-management', '/customer-operations']), requireCustomerOperationsFirm, wrap((req) => CustomerOps.listReplacementInventory(req.query.firm)));
app.post('/api/customer-operations/replacement-stock/adjust', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.adjustReplacementInventory({ ...req.body, author:req.user.name }))));
app.post('/api/customer-operations/replacements/:id/stock', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.allocateReplacementInventory({ ...req.body, replacementId:req.params.id, author:req.user.name }))));
app.get('/api/customer-operations/replacement-bundles', requireAuth, requireCustomerOperationsFirm, wrap((req) => repRows(req, ownCases(req, CustomerOps.listReplacementBundles(req.query.firm), 'bundle'), 'bundle')));
app.post('/api/customer-operations/replacement-bundles', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap(once((req) => {
  const place = String(req.body.holdingLocation || '').trim();
  if (place && !CustomerOps.parcelPlace(place)) return orRefuse(req, { ok: false, error: 'Pick the place from the list.' });
  return orRefuse(req, ownedBy(req, CustomerOps.createReplacementBundle({ ...req.body, statusFromPlace: true, holdingLocation: CustomerOps.parcelPlace(place) || undefined, author: req.user.name, otherCompany: RepCompany.notInCompany(req.serviceSourceFirm) }), RepCompany.setBundleCompany));
})));
app.post('/api/customer-operations/replacement-bundles/:id/status', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.moveReplacementBundle({ ...req.body, bundleId:req.params.id, author:req.user.name, byAdmin: req.user.role === 'Admin' }))));
app.get('/api/customer-operations/replacement-bundles/:id/items', requireAuth, requireCustomerOperationsFirm, wrap((req) => CustomerOps.listReplacementBundleItems(req.query.firm, req.params.id)));
app.post('/api/customer-operations/replacement-bundles/:id/items', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap(once((req) => orRefuse(req, CustomerOps.addReplacementBundleItems({ ...req.body, bundleId:req.params.id, author:req.user.name })))));
app.get('/api/customer-operations/replacement-bundles/:id/follow-ups', requireAuth, requireCustomerOperationsFirm, wrap((req) => { const out = CustomerOps.listReplacementBundleFollowUps(req.query.firm, req.params.id); return { ...out, rows: hideParcelCodes(req, out.rows, 'followUp') }; }));
app.get('/api/customer-operations/replacement-bundles/:id/events', requireAuth, requireCustomerOperationsFirm, wrap((req) => { const out = CustomerOps.listReplacementBundleEvents(req.query.firm, req.params.id); return { ...out, rows: hideParcelCodes(req, (out.rows || []).map((r) => ({ ...r, bundle_id: Number(req.params.id) })), 'event') }; }));
app.post('/api/customer-operations/replacement-bundles/:id/follow-ups', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap(once((req) => orRefuse(req, CustomerOps.addReplacementBundleFollowUp({ ...req.body, bundleId:req.params.id, author:req.user.name })))));
app.get('/api/customer-operations/replacement-follow-ups', requireAuth, requireCustomerOperationsFirm, wrap((req) => repRows(req, ownParcelRows(req, CustomerOps.listReplacementBundleFollowUps(req.query.firm)), 'followUp')));
app.get('/api/customer-operations/failure-analytics', requireAuth, repPageOnly(['/customer-operations', '/service-centres']), requireCustomerOperationsFirm, wrap((req)=>CustomerOps.failureAnalytics(req.query.firm)));
const ownedBy = (req, result, set) => { if (result?.ok && result.id && RepCompany.pageFamily(req.serviceSourceFirm)) set(result.id, req.serviceSourceFirm); return result; };
app.post('/api/customer-operations/replacements', requireAnyPerm('createOrders', 'manageDispatch'), requireCustomerOperationsFirm, wrap(once((req) => {
  if (VisitAccess.isFieldUser(req.user)) {
    // From a complaint: the complaint must be his. Otherwise the shop must be his.
    const b = req.body;
    const refused = b.complaintId ? ServiceAccess.caseRefusal(req.user, { kind: 'complaint', id: Number(b.complaintId) }, { pageFirm: req.serviceSourceFirm }) : null;
    const shop = String(b.retailerLedgerName || (b.complaintId ? '' : b.customerName) || '').trim();
    const mine = shop || !b.complaintId ? VisitAccess.mayActOnShop(req.user, req.serviceSourceFirm, shop) : { ok: true };
    if (refused || !mine.ok) throw Object.assign(new Error(refused?.error || mine.error), { status: refused?.status || 403 });
  }
  return orRefuse(req, ownedBy(req, CustomerOps.createReplacementCase({ ...req.body, author: req.user.name }), RepCompany.setCaseCompany));
})));
const REGISTER_ROWS_MAX = 5000;
app.post('/api/customer-operations/replacement-import', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length) return orRefuse(req, { ok: false, error: 'That file has no rows. Use the first sheet: date, party, CN no, status, place.' });
  if (rows.length > REGISTER_ROWS_MAX) return orRefuse(req, { ok: false, error: `That file has too many rows. Import up to ${REGISTER_ROWS_MAX} at a time.` });
  const { entries, skipped } = ReplacementImport.mapRegisterRows(rows);
  const badRows = skipped.filter((s) => s.bad).map(({ line, code, party, reason }) => ({ line, code, party, error: reason }));
  if (!entries.length && badRows.length) return orRefuse(req, { ok: false, error: `Nothing was imported. ${badRows.slice(0, 5).map((b) => `Row ${b.line}: ${b.error}`).join('. ')}.` });
  if (!entries.length) return orRefuse(req, { ok: false, error: 'No entries found. The columns must be: date, party, CN no, status, place.' });
  const own = RepCompany.pageFamily(req.serviceSourceFirm) ? req.serviceSourceFirm : null;
  const out = ReplacementImport.importRegisterEntries({ entries, firm: req.body.firm, author: req.user.name, CustomerOps, mine: (all) => RepCompany.keepCompany(all, own, 'bundle'), onCreated: (caseId) => { if (own) RepCompany.setCaseCompany(caseId, own); } });
  return { ...out, badRows, skippedRows: skipped.length - badRows.length };
}));
app.post('/api/customer-operations/replacements/:id/status', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.transitionReplacementCase({ ...req.body, replacementId: req.params.id, author: req.user.name }))));
const deleteReplacementFiles = (result) => { for (const storedPath of result?.deletedAttachmentPaths || []) { try { unlinkSync(path.join(REPLACEMENT_ATTACHMENT_UPLOAD_DIR, path.basename(String(storedPath)))); } catch {} } if (result) delete result.deletedAttachmentPaths; return result; };
app.post('/api/customer-operations/replacements/:id/edit', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => orRefuse(req, CustomerOps.editReplacementEntry({ ...req.body, replacementId: req.params.id, author: req.user.name }))));
app.post('/api/customer-operations/replacements/:id/company', requirePerm('manageDispatch'), requireCustomerOperationsFirm, wrap((req) => {
  const to = String(req.body?.company || '').trim();
  if (!RepCompany.pageFamily(to)) return { ok: false, error: 'Choose the company.' };
  if (!Perm.canViewFirm(req.user, to)) return { ok: false, error: 'You cannot open that company.' };
  const found = CustomerOps.listReplacementCases(req.query.firm || req.body.firm).rows.some((r) => Number(r.id) === Number(req.params.id));
  if (!found) return { ok: false, error: 'Replacement case not found.' };
  const clash = RepCompany.codeUsedIn(req.params.id, to);
  if (clash) return orRefuse(req, { ok: false, error: `Parcel code ${clash} is already used in that company.` });
  return { ok: true, company: RepCompany.setCaseCompany(req.params.id, to) };
}));
function finishedReplacementIds(req) {
  const firm = req.body.firm;
  const cases = RepCompany.keepCompany(CustomerOps.listReplacementCases(firm).rows || [], req.serviceSourceFirm, 'case');
  return [...finishedReplacements(cases, CustomerOps.listReplacementBundles(firm).rows)];
}
const bulkConfirmed = (req) => String(req.body?.confirm || '').trim().toUpperCase() === 'DELETE';
app.post('/api/customer-operations/replacements/delete-finished', requireAdmin, requireCustomerOperationsFirm, wrap((req) => {
  const ids = finishedReplacementIds(req);
  if (req.body?.dryRun) return { ok: true, count: ids.length };
  if (!bulkConfirmed(req)) return { ok: false, error: 'Type DELETE to confirm.' };
  const batch = RepTrash.keepBeforeDelete(ids, { by: req.user.name, why: 'Delete received' });
  let deleted = 0;
  for (const id of ids) { const r = CustomerOps.deleteReplacementCase({ firm: req.body.firm, replacementId: id, author: req.user.name }); if (r?.ok) deleted++; }
  return { ok: true, deleted, batch };
}));
app.post('/api/customer-operations/replacements/:id/delete', requireAdmin, requireCustomerOperationsFirm, wrap((req) => {
  const batch = RepTrash.keepBeforeDelete([req.params.id], { by: req.user.name, why: 'Delete one' });
  return { ...CustomerOps.deleteReplacementCase({ ...req.body, replacementId: req.params.id, author: req.user.name }), deletedAttachmentPaths: undefined, batch };
}));
app.post('/api/customer-operations/replacements/delete-all', requireAdmin, requireCustomerOperationsFirm, wrap((req) => {
  if (!bulkConfirmed(req)) return { ok: false, error: 'Type DELETE to confirm.' };
  const all = CustomerOps.listReplacementCases(req.body.firm).rows || [];
  if (!RepCompany.pageFamily(req.serviceSourceFirm)) {
    const batch = RepTrash.keepBeforeDelete(all.map((c) => Number(c.id)), { by: req.user.name, why: 'Delete all' });
    return { ...CustomerOps.deleteAllReplacementCases({ ...req.body, author: req.user.name }), deletedAttachmentPaths: undefined, batch };
  }
  const ids = RepCompany.keepCompany(all, req.serviceSourceFirm, 'case').map((c) => Number(c.id));
  const batch = RepTrash.keepBeforeDelete(ids, { by: req.user.name, why: 'Delete all' });
  let deleted = 0;
  for (const id of ids) { const r = CustomerOps.deleteReplacementCase({ firm: req.body.firm, replacementId: id, author: req.user.name }); if (r?.ok) deleted++; }
  return { ok: true, deleted, batch };
}));
app.get('/api/customer-operations/replacement-trash', requireAdmin, requireCustomerOperationsFirm, wrap(() => RepTrash.listTrash({ limit: 20 })));
app.post('/api/customer-operations/replacement-trash/:batch/restore', requireAdmin, requireCustomerOperationsFirm, wrap((req) => RepTrash.restoreBatch({ batch: req.params.batch, by: req.user.name })));
app.get('/api/customer-operations/voice-calls', requireAnyPerm('manageCreditControl', 'manageDispatch'), requireCustomerOperationsFirm, wrap((req) => VoiceCalls.list({ firm: req.query.firm, q: req.query.q })));
app.get('/api/customer-operations/voice-calls/:id', requireAnyPerm('manageCreditControl', 'manageDispatch'), requireCustomerOperationsFirm, wrap((req) => ({ ok:true, call: VoiceCalls.get({ firm:req.query.firm, id:req.params.id }) })));
app.post('/api/customer-operations/voice-calls', requireAnyPerm('manageCreditControl', 'manageDispatch'), requireCustomerOperationsFirm, async (req, res) => { try { const result = await VoiceCalls.start({ ...req.body, author: req.user.name }); return res.status(result.ok ? 200 : 400).json(result); } catch (e) { return res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/customer-operations/voice-calls/:id/speak', requireAnyPerm('manageCreditControl', 'manageDispatch'), requireCustomerOperationsFirm, async (req, res) => { try { const result = await VoiceCalls.speak({ firm:req.body.firm, id: req.params.id, text: req.body?.text, author: req.user.name }); return res.status(result.ok ? 200 : 400).json(result); } catch (e) { return res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/customer-operations/voice-calls/:id/speech', requireAnyPerm('manageCreditControl', 'manageDispatch'), requireCustomerOperationsFirm, async (req, res) => { try { const result = await VoiceCalls.captureSpeech({ firm:req.body.firm, id: req.params.id, text: req.body?.text, author: req.user.name }); return res.status(result.ok ? 200 : 400).json(result); } catch (e) { return res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/customer-operations/voice-calls/:id/finish', requireAnyPerm('manageCreditControl', 'manageDispatch'), requireCustomerOperationsFirm, async (req, res) => { try { const result = await VoiceCalls.finish({ firm:req.body.firm, id: req.params.id, outcome: req.body?.outcome || {}, author: req.user.name }); return res.status(result.ok ? 200 : 400).json(result); } catch (e) { return res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.get('/api/collections/dashboard', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, wrap((req) => Collections.dashboard({ firm: req.query.firm })));
app.get('/api/collections/queue', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, wrap((req) => Collections.listQueue({ firm: req.query.firm, status: req.query.status })));
app.post('/api/collections/queue', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, wrap((req) => needsShop(req.body.firm, req.body.retailerLedgerName) || Collections.schedule({ ...req.body, author: req.user.name })));
app.post('/api/collections/queue/:id/call-now', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, async (req,res)=>{ try { const result=await Collections.callNow({firm:req.body.firm,id:req.params.id,author:req.user.name,dialled:req.body.dialled===true}); return res.status(result.ok?200:400).json(result); } catch(e){return res.status(500).json({error:String(e.message||e)})} });
app.post('/api/collections/queue/:id/pause', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, wrap((req)=>Collections.pauseQueue({firm:req.body.firm,id:req.params.id,reason:req.body?.reason,author:req.user.name})));
app.post('/api/collections/queue/:id/disposition', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, wrap((req)=>Collections.recordDisposition({firm:req.body.firm,queueId:req.params.id,disposition:req.body?.disposition,note:req.body?.note,promise:req.body?.promise})));
app.get('/api/collections/campaigns', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, wrap((req)=>Collections.listCampaigns({firm:req.query.firm})));
app.get('/api/collections/contact-preferences', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, wrap((req)=>Collections.listContactPreferences({firm:req.query.firm})));
app.post('/api/collections/contact-preferences', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, wrap((req)=>needsShop(req.body.firm, req.body.retailerLedgerName) || Collections.upsertContactPreference({...req.body,author:req.user.name})));
const creditOrFieldRead = (req, res, next) => (req.user && (req.user.role === 'Salesman' || req.user.role === 'Senior Salesman') ? next() : requirePerm('manageCreditControl')(req, res, next));
app.get('/api/collections/who-to-call', creditOrFieldRead, requireCustomerOperationsScope, wrapScoped((req) => Collections.whoToCall({ firm: req.query.firm, retailer: req.query.retailer })));
app.get('/api/outstanding/ageing', wrap((req) => { const whs = firmWhs(req); const o = R.computeOutstanding(whs, { leaveOutProjects: true }); const keep = keepOwnRows(req); return { ...OutstandingAgeing.withAgeing(ReadAccess.scopedMoneyRows({ rows: o.receivable, total: keep ? {} : outstandingTotal(o, req), ...(seesAccounts(req) ? { ownFirms: o.ownFirms } : {}) }, keep), req.query.firm, whs), ...asOnFields(whs, req.query) }; }));
app.get('/api/inactive-customers/lost', wrapScoped((req) => { const whs = firmWhs(req), sinceDays = +req.query.sinceDays || Company.profile().money.inactiveDays; return InactiveLost.withLostSales(R.inactiveCustomers(whs, { sinceDays, filters: filters(req) }), whs, { getWarehouse, isCompanyLoaded }, { sinceDays }); }));
app.post('/api/collections/campaigns', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, wrap((req)=>Collections.createCampaign({...req.body,author:req.user.name})));
app.post('/api/collections/campaigns/:id/launch', requirePerm('manageCreditControl'), requireCustomerOperationsFirm, wrap((req)=>Collections.launchCampaign({id:req.params.id,scheduledAt:req.body?.scheduledAt,maxTargets:req.body?.maxTargets,author:req.user.name}))); 

/** Real names from the books and of the staff that carry the word "Avatar", so the fixed-text swap leaves them alone. Only from companies this login may open. */
function realNames(user) {
  const mine = [], all = [];
  const add = (open, names) => { const found = Company.bookNamesWithWord(names); all.push(...found); if (open) mine.push(...found); };
  try { add(true, Iam.listUsers().map((u) => u.name)); } catch { /* the list of people is not needed to show the settings */ }
  try {
    for (const wh of resolveWarehouses('__combined__')) {
      const metas = [...wh.itemMeta.values()];
      add(Perm.canViewFirm(user, wh.name), [wh.name, ...wh.ledgersArr.flatMap((l) => [l.name, l.group, l.salesmen]), ...metas.flatMap((m) => [m.name, m.rootStockGroup, m.directStockGroup, m.parentStockGroup, m.category])]);
    }
  } catch { /* the books are still being read */ }
  Company.setBookNames(all);
  return [...new Set(mine)];
}
/** The settings, with only the companies this login may open. */
function companyView(user) {
  const names = (listCompanies().companies || []).map((c) => c.name);
  Company.setFirmNames(names);
  const every = Company.firmList(), firms = every.filter((f) => Perm.canViewFirm(user, f.name)), profile = withOwnRules(Company.profile());
  const bookNames = realNames(user);
  if (firms.length === every.length) return { ok: true, profile, firms, bookNames };
  const open = new Set(firms.map((f) => f.key));
  return { ok: true, bookNames, profile: { ...profile, firms: Object.fromEntries(Object.entries(profile.firms || {}).filter(([k]) => open.has(k))) }, firms };
}
// Credit days and visit distance are also on the Credit Control and Field Force pages. Those pages keep the value, so both places always show the same one.
function withOwnRules(p) {
  try {
    const days = CreditSettings.getSettings()?.default_overdue_days, metres = FieldForce.getSettings()?.max_distance_m;
    return { ...p, money: { ...p.money, creditDays: days ?? 30 }, field: { ...p.field, visitRadiusMetres: Math.round(Math.max(20, Math.min(20000, metres ?? 300))) } };
  } catch { return p; }
}
function saveOwnRules(patch, saved, author) {
  if (patch?.money && 'creditDays' in patch.money) CreditSettings.saveSettings({ default_overdue_days: saved.money.creditDays, author });
  if (patch?.field && 'visitRadiusMetres' in patch.field) FieldForce.saveSettings({ max_distance_m: saved.field.visitRadiusMetres, author });
}
app.get('/api/public/brand', wrap(() => ({ ok: true, profile: Company.publicProfile() })));
app.get('/api/public/brand/logo', (_req, res) => { const logo = logoFile(); return res.set('Cache-Control', 'public, max-age=86400').type(logo.type).send(logo.body); });
app.get('/api/company-profile', requireAuth, wrap((req) => companyView(req.user)));
app.post('/api/company-profile', requireAuth, express.json({ limit: '1mb' }), (req, res) => {
  if (req.user.role !== 'Admin') return res.status(403).json({ ok: false, error: 'Only an Admin can change the company settings.' });
  const saved = Company.saveProfile(req.body?.profile, req.body?.was, withOwnRules(Company.profile()));
  if (!saved.ok) return res.status(saved.status || 400).json(saved);
  saveOwnRules(req.body.profile, saved.profile, req.user.name);
  if (saved.changed.length) Iam.audit({ userId: req.user.id, userName: req.user.name, role: req.user.role, module: 'Company settings', action: 'Saved', after: { changed: saved.changed } });
  if (saved.changed.includes('brand')) { try { PI.followBrand(); } catch (e) { console.warn(`  Products not sorted again after a brand change: ${e.message}`); } }
  const reloading = saved.changed.some((k) => k === 'voucherClasses' || k === 'brand');
  if (reloading) reloadBooks().catch((e) => console.warn(`  Books not read again after a settings change: ${e.message}`));
  return res.json({ ...companyView(req.user), changed: saved.changed, reloading });
});
const ownerOnly = (req, res, next) => (req.user?.role === 'Admin' ? next() : res.status(req.user ? 403 : 401).json({ error: req.user ? 'Only an Admin can do this.' : 'Please sign in again.' }));
const adminOnly = (req, res, next) => (req.user?.role === 'Admin' ? next() : res.status(403).json({ ok: false, error: 'Only an Admin can open the company settings.' }));
const openBooks = () => resolveWarehouses('__combined__').filter((wh) => !wh.isPeriodView);
app.get('/api/company-profile/tally-names', requireAuth, adminOnly, wrap(() => {
  const whs = openBooks(), few = (names) => [...new Set(names.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return {
    ok: true, reloading: booksReloading(), brandItems: ownBrandItems(whs), voucherTypes: voucherTypeRows(whs), godowns: few(whs.flatMap((wh) => wh.godowns || [])),
    salesLedgers: few(whs.flatMap((wh) => wh.ledgersArr.filter((l) => /^sales accounts$/i.test(l.rootLedgerGroup || '')).map((l) => l.name))),
    stockGroups: few(whs.flatMap((wh) => [...wh.itemMeta.values()].map((m) => m.rootStockGroup))),
  };
}));
app.post('/api/company-profile/voucher-preview', requireAuth, adminOnly, express.json({ limit: '1mb' }), wrap((req) => voucherPreview(openBooks(), req.body?.voucherClasses)));

/** The companies a login may open. Folder paths are only for the owner. */
function companiesFor(user) {
  const disc = listCompanies();
  if (user?.role === 'Admin') return disc;
  const all = Policy.viewsAllFirms(user, Perm.can(user, 'viewAllFirms'));
  const companies = (disc?.companies || []).filter((c) => all || BillAccess.companyOpen(user, [c.name, c.key]))
    .map((c) => ({ key: c.key, name: c.name, ...(c.oldBooks !== undefined ? { oldBooks: c.oldBooks } : {}) }));
  return { ok: disc?.ok !== false, companies, ...(disc?.ok === false ? { error: 'The company books are not ready. Tell the office.' } : {}) };
}
app.get('/api/companies', requireAuth, wrap((req) => ({
  ...(req.user.role === 'Admin' ? { dataPath: loadSettings().dataPath, defaultPath: DEFAULT_DATA_PATH } : {}), sampleBooks: sampleOpen(), ...companiesFor(req.user),
})));

app.get('/api/settings', wrap(() => loadSettings()));
/** null when the folder holds company books, otherwise what is wrong with it. Never makes a folder. */
function dataFolderProblem(folder) {
  const target = String(folder || '').trim();
  if (!target) return { missing: true, error: 'Type the folder first.' };
  let names;
  try { names = readdirSync(target); } catch { return { missing: true, error: 'This folder does not exist, or the app cannot open it.' }; }
  if (names.includes('avatar-sync.db') || names.some((n) => existsSync(path.join(target, n, 'avatar-sync.db')))) return null;
  return { missing: false, error: 'There are no company books in this folder.' };
}
app.post('/api/settings', express.json(), async (req, res, next) => {
  const on = req.body?.nativePhoneApiEnabled;
  if (on === undefined) return next();
  if (typeof on !== 'boolean') return res.status(400).json({ error: 'Phone apps can only be on or off.' });
  try { await switchPhoneApps(on); return next(); }
  catch (e) { console.error(e); return res.status(500).json({ error: 'The phone apps could not be switched on.' }); }
});
app.post('/api/settings', express.json(), async (req, res, next) => {
  const on = req.body?.retailerPortalEnabled;
  if (on === undefined) return next();
  if (typeof on !== 'boolean') return res.status(400).json({ error: 'The shop app can only be on or off.' });
  try { await switchShopApp(on); return next(); }
  catch (e) { console.error(e); return res.status(500).json({ error: 'The shop app could not be switched on.' }); }
});
const SETTINGS_FROM_SCREEN = new Set(['dataPath', 'publicAppUrl', 'orderPageBaseUrl', 'nativePhoneApiEnabled', 'retailerPortalEnabled']);
app.post('/api/settings', express.json(), wrap((req) => {
  const { confirmDataPath, ...patch } = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const unknown = Object.keys(patch).find((k) => !SETTINGS_FROM_SCREEN.has(k));
  if (unknown) refuse(400, `There is no setting called "${String(unknown).slice(0, 40)}".`);
  for (const key of ['publicAppUrl', 'orderPageBaseUrl']) {
    if (patch[key] === undefined || patch[key] === '') continue;
    const check = PublicUrlValidation.validatePublicAppUrl(patch[key], { allowPath: key === 'orderPageBaseUrl' });
    if (!check.ok) refuse(400, check.errors[0]);
    patch[key] = check.value;
  }
  if (patch.dataPath !== undefined && patch.dataPath !== loadSettings().dataPath) {
    if (typeof patch.dataPath !== 'string') refuse(400, 'Type the folder first.');
    const problem = dataFolderProblem(patch.dataPath);
    if (problem?.missing) refuse(400, problem.error);
    if (problem && confirmDataPath !== true) refuse(409, `${problem.error} Use it anyway?`);
  }
  return saveSettings(patch);
}));

// A newcomer can look round in made-up books first. They sit in their own folder, apart from the real ones.
const SAMPLE_ROOT = path.join(DATA_ROOT, 'sample');
const SAMPLE_BOOKS = path.join(SAMPLE_ROOT, 'companies');
const sampleOpen = () => path.resolve(loadSettings().dataPath) === path.resolve(SAMPLE_BOOKS);
let sampleBeingMade = null;
let sampleUsed = false;
async function sampleBooks(req) {
  if (typeof req.body?.on !== 'boolean') refuse(400, 'Say whether to open or leave the sample.');
  if (!req.body.on) {
    if (sampleOpen()) { sampleUsed = true; saveSettings({ dataPath: loadSettings().booksBeforeSample || DEFAULT_DATA_PATH, booksBeforeSample: '' }); }
    return { ok: true, sample: false };
  }
  if (sampleOpen()) return { ok: true, sample: true };
  if (listCompanies()?.companies?.length) refuse(409, 'Your own books are already here, so the sample stays closed.');
  const maker = fileURLToPath(new URL('../demo/make-demo.mjs', import.meta.url));
  if (!existsSync(maker)) refuse(404, 'The sample books did not come with this copy of the app.');
  if (sampleUsed && existsSync(SAMPLE_BOOKS)) return openSample(); // already made and still open here: Windows cannot make it again
  sampleBeingMade ||= new Promise((done) => {
    const work = new Worker(maker, { argv: ['--again'], env: { ...process.env, AVATAR_DATA_ROOT: SAMPLE_ROOT }, stdout: true });
    work.stdout.resume();
    work.on('error', (e) => console.error('  Sample books:', String(e?.message || e).slice(0, 400)));
    work.on('exit', (code) => { sampleBeingMade = null; done(code === 0); });
  });
  if (!await sampleBeingMade) refuse(500, 'The sample books could not be made. Try again.');
  return openSample();
}
async function openSample() {
  sampleUsed = true;
  // Pressed twice: the second time must not note the sample itself as the folder to go back to.
  if (!sampleOpen()) saveSettings({ dataPath: SAMPLE_BOOKS, booksBeforeSample: loadSettings().dataPath });
  for (const c of listCompanies()?.companies || []) await loadCompanyInBackground(c.key); // so the first page is not empty
  return { ok: true, sample: true };
}
app.post('/api/setup/sample', requireAuth, ownerOnly, express.json(), async (req, res) => {
  try { const out = await sampleBooks(req); wrap(() => out)(req, res); }
  catch (err) { wrap(() => { throw err; })(req, res); }
});

app.get('/api/refresh', requireAuth, wrap((req) => ({ ok: true, ...companiesFor(req.user) })));

app.get('/api/dashboard', onlyFilters('The Dashboard', []), wrap((req) => dashboardFor(seesAccounts(req), R.dashboard(periodWhs(req), range(req)))));

const ALL_CLASSES = Object.keys(R.CLASS_LABELS);
const SALES_NET = [...SALES, 'CREDIT_NOTE'];
const CLASS_MAP = {
  sales: SALES_NET, salesGross: SALES, purchase: PURCHASE, receipt: RECEIPT, payment: PAYMENT,
  creditNote: ['CREDIT_NOTE'], debitNote: ['DEBIT_NOTE'], all: ALL_CLASSES,
  salesNet: SALES_NET, purchaseGross: PURCHASE, expense: PAYMENT,
};
// Purchases are counted before GST, like Sales and Profit & Loss. `purchaseGross` is the full bill value.
const factOf = (fact) => ({ purchase: 'purchase', purchaseGross: 'gross', expense: 'expense' })[fact] || '';
const hierBooks = (req) => (req.query.fact === 'purchase' ? booksBeforeGst(periodWhs(req)) : periodWhs(req));
app.get('/api/report', wrap((req) => {
  const classes = CLASS_MAP[req.query.fact] || SALES_NET;
  return R.groupedReport(periodWhs(req), {
    classes, groupBy: RequestInput.readGroupBy(req.query), range: range(req),
    search: req.query.search || '', valueMode: req.query.valueMode || 'amount', filters: reportFilters(req),
    compareWith: req.query.compareWith || 'prev_period',
    skipParty: req.query.ownFirms === '1' ? null : ownFirmTest(), facts: factOf(req.query.fact),
  });
}));

app.get('/api/product-sales', wrap((req) => {
  const item = String(req.query.item || '').trim();
  if (!item) throw Object.assign(new Error('Pick a product.'), { status: 400 });
  return productSales(periodWhs(req), {
    item, range: range(req), keep: R.factFilter(reportFilters(req)), isOwnFirm: ownFirmTest(),
    only: { shop: String(req.query.shop || ''), town: String(req.query.town || ''), salesman: String(req.query.salesman || '') },
    billLimit: Math.min(1000, Math.max(40, Number(req.query.bills) || 40)),
    townsFor: (wh) => { const town = shopTownsFor(wh); return (l) => { const t = town(l); return t.city || t.district || ''; }; },
  });
}));

function hierType(req) { return req.query.type === 'stockGroup' ? 'stockGroup' : 'ledgerGroup'; }
const hierFor = (req, level) => (readsBooks(req) ? level : ReadAccess.namesOnlyHierarchy(level));
app.get('/api/hierarchy/roots', wrap((req) => hierFor(req, HierarchyBuilder.getHierarchyRoots(hierBooks(req), {
  type: hierType(req), classes: CLASS_MAP[req.query.fact] || SALES_NET, range: range(req),
}))));
app.get('/api/hierarchy/children', wrap((req) => hierFor(req, HierarchyBuilder.getHierarchyChildren(hierBooks(req), {
  type: hierType(req), groupName: req.query.group || '', classes: CLASS_MAP[req.query.fact] || SALES_NET, range: range(req),
}))));

app.get('/api/salesman-distribution/overview', wrap((req) => HierarchyBuilder.getSalesmanDistributionOverview(periodWhs(req), {
  classes: CLASS_MAP[req.query.fact] || SALES_NET, range: range(req),
})));
app.get('/api/salesman-distribution/node', wrap((req) => HierarchyBuilder.getSalesmanDistributionNode(periodWhs(req), {
  groupName: req.query.group || '', salesman: req.query.salesman || '', classes: CLASS_MAP[req.query.fact] || SALES_NET, range: range(req),
})));

app.post('/api/comparative', wrap((req) => {
  const b = req.body || {};
  const classes = CLASS_MAP[b.fact] || SALES_NET;
  return R.comparativeReport(periodBooks(b.firm || '__combined__'), {
    classes, groupBy: b.groupBy || 'ledger', periods: b.periods || [],
    metric: b.metric || 'amount', display: b.display || 'amount', baseIndex: b.baseIndex || 0,
    filters: reportFilters({ user: req.user, query: { filters: JSON.stringify(Array.isArray(b.filters) ? b.filters : []) } }),
    skipParty: ownFirmTest(), facts: factOf(b.fact),
  });
}));

const seesAccounts = (req) => !!req.user && (req.user.role === 'Admin' || Perm.can(req.user, 'manageAccountConfirmation'));
const outstandingTotal = (o, req) => receivableFor(seesAccounts(req), o);
app.get('/api/outstanding', onlyFilters('Outstanding', (req) => (req.query.type === 'payable' ? [] : ['salesmen'])), wrap((req) => {
  const whs = firmWhs(req), asOn = asOnFields(whs, req.query);
  const o = R.computeOutstanding(whs, { leaveOutProjects: true });
  const apart = seesAccounts(req) ? { ownFirms: o.ownFirms, advances: { amount: o.advanceTotal, count: o.advanceCount, rows: o.advances.slice(0, 50) }, loans: { amount: o.loanTotal, count: o.loanCount, rows: o.loans } } : {};
  if (req.query.type === 'payable') return { rows: o.payable, total: { amount: o.payableTotal, count: o.payableCount }, ...apart, ...asOn };
  const own = keepOwnRows(req), bySalesman = PageFilters.salesmanRows(filters(req));
  const keep = own && bySalesman ? (rows) => bySalesman(own(rows)) : own || bySalesman;
  return { ...ReadAccess.scopedMoneyRows({ rows: o.receivable, total: keep ? {} : outstandingTotal(o, req), ...apart }, keep), ...asOn };
}));

app.get('/api/cashbank', wrap((req) => {
  const whs = firmWhs(req);
  const rows = [];
  for (const wh of whs) for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
    if (!wh.isCashBank(l.name)) continue;
    rows.push({ name: l.name, group: l.group, balance: Math.round(-l.closing * 100) / 100, firm: wh.name });
  }
  rows.sort((a, b) => b.balance - a.balance);
  return { rows, total: { amount: Math.round(rows.reduce((a, r) => a + r.balance, 0) * 100) / 100, count: rows.length }, ...asOnFields(whs, req.query) };
}));

app.get('/api/ledgers', wrap((req) => {
  const whs = firmWhs(req);
  const q = (req.query.q || '').toLowerCase();
  const customersOnly = !readsBooks(req);
  const keepOwn = keepOwnRows(req);
  let out = [];
  for (const wh of whs) for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
    if (q && !l.name.toLowerCase().includes(q)) continue;
    if (customersOnly && !isShopAccount(l)) continue;
    out.push({ name: l.name, group: l.group, ...(keepOwn ? { ledgerName: l.name, directLedgerGroup: l.group } : {}), firm: wh.name, mobile: l.mobile || l.phone || '', balance: Math.round(-R.ledgerBalance(wh, l) * 100) / 100, salesman: l.salesmen || '', kind: l.isCustomer ? 'customer' : l.isSupplier ? 'supplier' : '' });
    if (!q && !keepOwn && out.length >= 50) break;
  }
  if (keepOwn) out = keepOwn(out).map(({ ledgerName, directLedgerGroup, ...r }) => r);
  if (q) {
    const rank = new Map(out.map((r) => [r, searchRank(q, r.name)]));
    out.sort((a, b) => rank.get(a) - rank.get(b) || a.name.length - b.name.length || a.name.localeCompare(b.name));
  }
  return { rows: out.slice(0, 50) };
}));

app.get('/api/voucher-types', wrap((req) => {
  const whs = firmWhs(req);
  const set = new Set();
  for (const wh of whs) for (const v of wh.vouchers) set.add(v.type);
  return { rows: [...set].sort() };
}));

app.get('/api/warehouse/godowns', wrap((req) => {
  const whs = firmWhs(req);
  const rows = [];
  for (const wh of whs) for (const name of (wh.godowns || [])) rows.push({ name, firm: wh.name, stockKnown: godownStockKnown(wh) });
  return { rows };
}));

app.get('/api/stock', wrap((req) => {
  const whs = firmWhs(req);
  let out = R.stockReport(whs, { groupBy: req.query.groupBy || 'stockItem', search: req.query.search || '', filters: filters(req), godown: req.query.godown || '', limit: Math.max(0, Math.min(5000, +req.query.limit || 0)), range: null });
  out = { ...out, ...asOnFields(whs, req.query) };
  if (/salesman/i.test(String(req.user?.role || '')) || DispatcherMoney.seesNoMoney(req.user) || (req.user && !readsBooks(req) && !pageOpenForRole(req.user.role)(['/stock']))) out = ReadAccess.stockWithoutValue(out);
  if ((req.query.groupBy || 'stockItem') !== 'stockItem') return out;
  const pricesOf = new Map(whs.map((wh) => [wh.name, PriceLevels.itemPricesReader(wh.key)]));
  for (const r of out.rows || []) {
    const top = pricesOf.get(r.firm)?.(r.name)[0];
    if (top) r.tallyRate = top;
  }
  return withPhotos(out);
}));
app.get('/api/stock/item-prices', wrap((req) => {
  const want = normName(String(req.query.name || ''));
  if (!want) return { ok: true, rows: [] };
  const rows = [];
  for (const wh of firmWhs(req)) {
    const s = (wh.stockSummary || []).find((x) => normName(x.name) === want);
    const prices = PriceLevels.itemPrices({ firm: wh.key, itemName: s?.name || req.query.name });
    const split = s && wh.godownSource === 'tally' ? wh.godownStock?.get(normName(s.name)) : null;
    if (!s && !prices.length) continue;
    rows.push({ firm: wh.name, name: s?.name || String(req.query.name), qty: s ? Math.round((Number(s.closingQty) || 0) * 100) / 100 : null, prices, ...(split ? { godowns: Object.fromEntries(split), godownsAt: wh.godownStockAt } : {}) });
  }
  return { ok: true, rows };
}));
app.get('/api/stock/by-code', wrap((req) => {
  const codes = {};
  for (const wh of firmWhs(req)) {
    for (const s of wh.stockSummary || []) {
      const m = String(s.name || '').trim().match(/^0*(\d{4,6})(?=[A-Za-z\s]|$)/);
      if (!m) continue;
      const split = wh.godownSource === 'tally' ? wh.godownStock?.get(normName(s.name)) : null;
      const godowns = split ? Object.fromEntries([...split].filter(([g]) => !Orders.isReplacementGodown(g))) : null;
      (codes[m[1]] = codes[m[1]] || []).push({ name: s.name, qty: Orders.sellableQty(wh, s.name, s.closingQty), firm: wh.name, ...(godowns ? { godowns, godownsAt: wh.godownStockAt } : {}) });
    }
  }
  return { ok: true, at: new Date().toISOString(), codes };
}));
app.get('/api/item-movement', wrap((req) => R.itemMovement(periodWhs(req), { range: range(req), search: req.query.search || '', filters: filters(req) })));
app.get('/api/ledger-statement', shopPapersGate, wrap((req) => R.ledgerStatementPage(firmWhs(req), { ledger: req.query.ledger, range: range(req), filters: filters(req), notes: true })));
app.get('/api/daybook', wrap((req) => R.dayBook(firmWhs(req), { range: range(req), voucherType: req.query.voucherType || '', search: req.query.search || '' })));
app.get('/api/top', wrap((req) => {
  const limit = +req.query.limit || 10;
  const out = R.topReport(periodWhs(req), { range: range(req), limit, filters: reportFilters(req) });
  const keep = keepOwnRows(req);
  if (keep) out.topReceivables = keep(R.computeOutstanding(firmWhs(req), { leaveOutProjects: true }).receivable).slice(0, limit);
  if (!readsBooks(req)) out.topPayables = [];
  return out;
}));
app.get('/api/inactive-customers', wrap((req) => {
  const out = R.inactiveCustomers(firmWhs(req), { sinceDays: +req.query.sinceDays || Company.profile().money.inactiveDays, filters: filters(req) });
  const keep = keepOwnRows(req);
  if (keep) { out.rows = keep(out.rows); out.total = { ...(out.total || {}), count: out.rows.length }; }
  return out;
}));
app.get('/api/replacement-ratio', requireAuth, repPageOnly(['/replacement-ratio']), wrap((req) => {
  const { used: every, loading } = PriceBookEngine.booksInUse(); const avatar = req.query.brand === 'avatar';
  const used = Policy.viewsAllFirms(req.user, Perm.can(req.user, 'viewAllFirms')) ? every : every.filter((w) => BillAccess.companyOpen(req.user, [w.name, w.key]));
  const same = { until: PriceBookEngine.bookUntil(used), linked: avatar ? PriceBookEngine.itemCoster(used, req.query.to || null).linked : null };
  return { ...ReplacementRatio.replacementRatio(used, { firm: req.query.firm, from: req.query.from || null, to: req.query.to || null, avatar, withLast: true, ...same }), loading };
}));
app.get('/api/inactive-items', wrap((req) => R.inactiveItems(firmWhs(req), { sinceDays: +req.query.sinceDays || Company.profile().money.inactiveDays, filters: filters(req) })));
app.get('/api/sales-orders', wrap((req) => scopeSalesOrdersForUser(R.pendingSalesOrders(firmWhs(req), { range: range(req), search: req.query.search || '', waitingDays: req.query.waitingFrom ? { from: String(req.query.waitingFrom), to: String(req.query.waitingTo || '') } : null }), req)));
function scopeSalesOrdersForUser(out, req) {
  const ids = req.user && req.user.role !== 'Admin' ? Perm.visibleSalesmanUserIds(req.user) : null;
  if (ids === null || !out) return out;
  const names = new Set((Assignment.shopNamesInScope(ids, req.query.firm) || []).map((n) => normName(n)));
  const mine = (r) => names.has(normName(r.party));
  const rows = (out.rows || []).filter(mine);
  const salesOrders = (out.salesOrders || []).filter(mine);
  const r2 = (n) => Math.round(n * 100) / 100;
  const byType = {};
  for (const r of rows) { const t = byType[r.type] || (byType[r.type] = { count: 0, amount: 0 }); t.count += 1; t.amount = r2(t.amount + r.amount); }
  const sum = (list) => r2(list.reduce((a, r) => a + (Number(r.amount) || 0), 0));
  return { ...out, rows, byType, total: { count: rows.length, amount: sum(rows) }, salesOrders, salesOrderTotal: { count: salesOrders.length, amount: sum(salesOrders) }, ownShopsOnly: true };
}
app.get('/api/sales-order-lines', wrap((req) => {
  const wh = getWarehouse(req.query.firm);
  const key = String(req.query.key || ''); const no = String(req.query.no || '');
  if (!key && !no) return { ok: false, error: 'Which order?' };
  const got = FieldOrders.orderLinesOf(req.user, wh, { key, no });
  if (got.refused) return got.refused;
  return { ok: true, rows: got.items.map((si) => ({ name: si.item_name, qty: Math.abs(toNum(si.quantity)), unit: si.unit || '', rate: Math.abs(toNum(si.rate)), amount: Math.abs(toNum(si.amount)) })) };
}));
app.get('/api/purchase-orders', wrap((req) => {
  const whs = firmWhs(req);
  const total = whs.reduce((a, wh) => a + (wh.counts.purchase_orders || 0), 0);
  return { rows: [], total: { amount: 0, count: 0 }, unavailable: true, warning: total > 0 ? 'Purchase orders table is empty.' : 'No purchase order data is available in the synced Tally export (purchase_orders / purchase_order_items synced 0 rows).' };
}));
app.get('/api/reconciliation', shopPapersGate, wrap((req) => R.reconcileRetailer(periodWhs(req), {
  ledger: req.query.ledger || '', rootStockGroup: req.query.rootStockGroup || '', range: range(req),
})));
app.get('/api/trial-balance', wrap((req) => R.trialBalance(firmWhs(req))));
app.get('/api/pnl', wrap((req) => R.profitAndLoss(firmWhs(req), range(req))));
app.get('/api/balance-sheet', wrap((req) => R.balanceSheet(firmWhs(req))));

app.get('/api/vouchers', wrap((req) => {
  const classes = req.query.fact ? CLASS_MAP[req.query.fact] : null;
  const isOwnFirm = ownFirmTest();
  const keepOwn = !classes || req.query.ownFirms === '1' || (req.query.dim === 'ledger' && isOwnFirm(req.query.value));
  return R.listVouchers(periodWhs(req), {
    classes, range: range(req), dim: req.query.dim, value: req.query.value, search: req.query.search || '', filters: reportFilters(req),
    skipParty: keepOwn ? null : isOwnFirm, facts: factOf(req.query.fact),
    limit: Math.min(20000, Math.max(1, Math.floor(+req.query.limit) || 1000)),
  });
}));

app.get('/api/filter-options', wrap((req) => {
  const whs = firmWhs(req);
  const field = req.query.field;
  const q = (req.query.q || '').toLowerCase();
  const limit = Math.min(+req.query.limit || 200, 1000);
  const counts = new Map();
  const stock = R.isStockField(field) && field !== 'salesmen';
  for (const wh of whs) {
    if (field === 'firm') { counts.set(wh.name, (counts.get(wh.name) || 0) + 1); continue; }
    if (stock) {
      for (const im of wh.itemMeta.values()) {
        const v = R.fieldValue(field, { name: im.name, directStockGroup: im.directStockGroup, parentStockGroup: im.parentStockGroup, rootStockGroup: im.rootStockGroup, stockGroupPath: im.stockGroupPath, category: im.category }, wh);
        if (v) counts.set(v, (counts.get(v) || 0) + 1);
      }
    } else if (field === 'voucherType') {
      for (const v of wh.vouchers) counts.set(v.type, (counts.get(v.type) || 0) + 1);
    } else if (field === 'bills' || field === 'voucherNumber') {
      for (const v of wh.vouchers) if (v.no) counts.set(v.no, (counts.get(v.no) || 0) + 1);
    } else {
      for (const l of wh.isPeriodView ? [] : wh.ledgersArr) {
        const v = R.fieldValue(field, { party: l.name }, wh);
        if (v && !(field === 'salesmen' && v === '(No salesman)')) counts.set(v, (counts.get(v) || 0) + 1);
      }
    }
  }
  let rows = [...counts.entries()].map(([value, count]) => ({ value, count }));
  if (q) {
    rows = rows
      .filter((r) => r.value.toLowerCase().includes(q) || fuzzyIncludes(req.query.q, r.value))
      .sort((a, b) => {
        const ea = a.value.toLowerCase().includes(q), eb = b.value.toLowerCase().includes(q);
        if (ea !== eb) return ea ? -1 : 1;
        return b.count - a.count || (a.value < b.value ? -1 : 1);
      });
  } else {
    rows.sort((a, b) => b.count - a.count || (a.value < b.value ? -1 : 1));
  }
  return { field, label: R.FIELD_LABELS[field] || field, total: rows.length, rows: rows.slice(0, limit) };
}));

app.get('/api/hierarchy-diagnostics', wrap((req) => {
  const whs = firmWhs(req);
  return { companies: whs.map((wh) => ({ company: wh.name, key: wh.key, ...wh.hierarchyDiagnostics() })) };
}));

app.get('/api/voucher/:firm/:id/invoice.pdf', async (req, res) => {
    try {
      if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
      const wh = getWarehouse(req.params.firm);
      const v = wh?.voucherById?.get(Number(req.params.id));
      if (!v) return res.status(404).json({ error: 'Bill not found.' });
      const refused = BillAccess.billRefusal(req.user, wh, v, req.params.firm, { mappings: (name) => (Iam.listRetailerMappings ? Iam.listRetailerMappings(name) : []), ...shopOpensFor(req) });
      if (refused) return res.status(refused.status).json({ error: refused.error });
      const out = await TaxInvoice.voucherPdf(wh, v, { letterhead: Letterhead.letterheadFor });
      if (!out.pdf) return res.status(out.status).json({ error: out.error });
      const name = `${String(v.party || '').trim() || 'Bill'} - ${String(v.no || '').replace(/[\\/:*?"<>|\s]+/g, '-')}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', fileHeader(name, 'inline'));
      res.send(out.pdf);
    } catch (e) { console.error('[invoice]', e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.get('/api/admin/speed', requireAdmin, wrap((req) => SpeedLog.speedSummary({ hours: Math.min(24 * 14, Number(req.query.hours) || 24) })));
app.get('/api/invoice-letterheads', requirePerm('manageUsers'), wrap(() => ({ ok: true, rows: Letterhead.listLetterheads(resolveWarehouses('__combined__')) })));
app.post('/api/invoice-letterheads', requirePerm('manageUsers'), wrap((req) => {
  const gstin = String(req.body?.gstin || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!Letterhead.listLetterheads(resolveWarehouses('__combined__')).some((r) => r.gstin === gstin)) refuse(400, 'This GSTIN is not on any bill of your companies.');
  return orStatus(Letterhead.saveLetterhead(gstin, req.body || {}));
}));
app.get('/api/voucher/:firm/:id', (req, res) => {
  try {
    const wh = getWarehouse(req.params.firm);
    const v = wh?.voucherById?.get(Number(req.params.id));
    if (!v) return res.json({ error: 'Voucher not found' });
    const refused = BillAccess.billRefusal(req.user, wh, v, req.params.firm, { mappings: (name) => (Iam.listRetailerMappings ? Iam.listRetailerMappings(name) : []), ...shopOpensFor(req) });
    if (refused) return res.status(refused.status).json({ error: refused.error });
    return res.json(R.voucherDetail(wh, req.params.id, filters(req)) || { error: 'Voucher not found' });
  } catch (e) { console.error(e); return res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});

app.get('/api/data-quality', wrap((req) => {
  const report = req.query.summary === '1' ? DataQuality.getDataQualitySummary(firmWhs(req)) : DataQuality.getDataQualityReport(firmWhs(req));
  const checks = SyncControl.syncCheckTimes();
  let succ = null; try { succ = Succession.succession(); } catch { succ = null; }
  for (const c of report.companies || []) {
    const checked = checks.get(c.company);
    if (checked) c.lastCheckedAt = checked;
    if (succ?.get(c.company)?.retired) c.retired = true;
  }
  const acts = req.user?.role === 'Admin' || (req.user && pageOpenForRole(req.user.role)(['/data-quality']));
  if (req.query.summary === '1') {
    return {
      companies: (report.companies || []).map((c) => ({ company: c.company, key: c.key, lastSyncedAt: c.lastSyncedAt, lastCheckedAt: c.lastCheckedAt, retired: !!c.retired, ...(acts ? { verdict: c.verdict } : {}) })),
      ...(acts ? {} : { limited: true }),
    };
  }
  return acts ? report : ReadAccess.syncTimesOnly(report);
}));

const pi = (fn) => (req, res) => {
  const bad = moduleWriteRefusal(req, 'manageProductIntelligence', ['/product-intelligence']);
  if (bad) return sendRefusal(res, bad);
  try { res.json(fn(req)); }
  catch (e) { console.error('[PI]', e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
};

app.get('/api/product-intelligence/overview', pi((req) =>
  PI.piOverview(req.query.firm || '__combined__', req.query.from, req.query.to)
));

app.get('/api/product-intelligence/avatar-dashboard', pi((req) =>
  PI.piAvatarDashboard(req.query.firm || '__combined__', req.query.from, req.query.to)
));

app.get('/api/product-intelligence/products', pi((req) => {
  const { firm, classification, stockGroup, parentStockGroup, rootStockGroup, salesmen, search, page, limit, godown } = req.query;
  const statuses = req.query.statuses ? JSON.parse(req.query.statuses) : undefined;
  return PI.piProducts(firm || '__combined__', {
    classification, statuses, stockGroup, parentStockGroup, rootStockGroup, salesmen,
    search, page: +page || 1, limit: +limit || 100, godown,
  });
}));

app.get('/api/product-intelligence/products/:key', pi((req) =>
  PI.piProductDetail(req.query.firm || '__combined__', req.params.key)
));

app.post('/api/product-intelligence/products/:key/update', pi((req) =>
  PI.piUpdateProduct(req.params.key, req.body)
));

app.post('/api/product-intelligence/bulk-update', pi((req) =>
  PI.piBulkUpdate(req.body)
));

app.get('/api/product-intelligence/rules', pi(() => PI.piGetRules()));

app.post('/api/product-intelligence/rules', pi((req) => PI.piCreateRule(req.body)));

app.post('/api/product-intelligence/rules/:id/preview', pi((req) =>
  PI.piPreviewRule(+req.params.id)
));

app.post('/api/product-intelligence/rules/:id/apply', pi((req) =>
  PI.piApplyRule(+req.params.id)
));

app.get('/api/product-intelligence/status-history', pi((req) => {
  const { productKey, firm, status, from, to, page, limit } = req.query;
  return PI.piStatusHistory({ productKey, firm, status, from, to, page: +page || 1, limit: +limit || 100 });
}));

app.post('/api/product-intelligence/auto-classify', pi((req) => {
  const force = req.body && req.body.force === true;
  return PI.piAutoClassify(force);
}));

app.post('/api/product-intelligence/seed-brand-rules', pi(() => PI.piSeedBrandRules()));

app.post('/api/product-intelligence/apply-all-rules', pi(() => PI.piApplyAllRules()));

app.get('/api/product-intelligence/brand-groups', pi((req) =>
  PI.piBrandGroups(req.query.firm || '__combined__')
));

app.get('/api/product-intelligence/avatar-groups', pi((req) =>
  PI.piAvatarGroups(req.query.firm || '__combined__')
));

app.get('/api/product-intelligence/weekly-actions', pi((req) =>
  PI.piWeeklyActions(req.query.firm || '__combined__', req.query.from, req.query.to)
));

app.post('/api/product-intelligence/manual-reviews/:key', pi((req) =>
  PI.piSetManualReview(req.params.key, req.body)
));

app.get('/api/product-intelligence/orphan-check', pi((req) =>
  PI.piOrphanCheck(req.query.firm || '__combined__')
));

const mi = (fn) => (req, res) => {
  const bad = moduleWriteRefusal(req, 'manageProductIntelligence', ['/market-intelligence']);
  if (bad) return sendRefusal(res, bad);
  try { res.json(fn(req)); }
  catch (e) { console.error('[MI]', e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
};
function shopScopeRows(req, rows) {
  if (!req.user || (req.user.role !== 'Salesman' && req.user.role !== 'Senior Salesman')) return rows;
  const visibleIds = Perm.visibleSalesmanUserIds(req.user);
  return visibleIds === null ? rows : Assignment.filterRowsBySalesmanScope(rows, visibleIds);
}
function miRootGroup(req) {
  const v = req.query.rootStockGroup;
  return !v || v === 'all' ? null : v;
}

app.get('/api/market-intelligence/overview', mi((req) =>
  MI.getMarketOverview(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req) })
));

app.get('/api/market-intelligence/market-performance', mi((req) =>
  MI.getMarketPerformance(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req), marketLevel: req.query.marketLevel || 'marketLabel' })
));

app.get('/api/market-intelligence/product-performance', mi((req) =>
  MI.getProductMarketPerformance(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req), product: req.query.product, status: req.query.status, market: req.query.market })
));

app.get('/api/market-intelligence/category-performance', mi((req) =>
  MI.getCategoryMarketPerformance(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req), level: req.query.level || 'direct', market: req.query.market })
));

app.get('/api/market-intelligence/strong-markets', mi((req) =>
  MI.getStrongMarkets(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req) })
));

app.get('/api/market-intelligence/weak-markets', mi((req) =>
  MI.getWeakMarkets(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req) })
));

app.get('/api/market-intelligence/market-gap', mi((req) =>
  MI.getMarketGapReport(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req), scope: req.query.scope || 'category', value: req.query.value || undefined })
));

app.get('/api/market-intelligence/market-opportunity', mi((req) =>
  MI.getMarketOpportunityReport(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req) })
));

app.get('/api/market-intelligence/market-risk', mi((req) =>
  MI.getMarketRiskReport(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req) })
));

app.get('/api/market-intelligence/range-keeper-presence', mi((req) =>
  MI.getRangeKeeperMarketPresence(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req) })
));

app.get('/api/market-intelligence/diagnostics', mi((req) =>
  MI.getMarketDiagnostics(firmWhs(req), { range: range(req), rootStockGroup: miRootGroup(req) })
));

app.get('/api/market-intelligence/drilldown', mi((req) =>
  MI.getMarketDrilldown(periodWhs(req), { range: range(req), rootStockGroup: miRootGroup(req), level: req.query.level, market: req.query.market, retailer: req.query.retailer })
));

app.get('/api/market-intelligence/resolved-retailers', mi((req) =>
  MI.getResolvedRetailers(firmWhs(req), { search: req.query.search || '' })
));
app.get('/api/market-intelligence/gone-quiet', mi((req) =>
  getGoneQuietShops({ firm: req.query.firm || '__combined__', scopeRows: (rows) => shopScopeRows(req, rows) })
));

app.get('/api/market-intelligence/overrides', mi((req) =>
  MI.miListOverrides(req.query.firm || '__combined__')
));

app.post('/api/market-intelligence/overrides', mi((req) => MI.miSetOverride(req.body)));

app.post('/api/market-intelligence/overrides/delete', mi((req) =>
  MI.miDeleteOverride(req.body.firm, req.body.ledgerName)
));

const geo = (fn) => (req, res) => {
  const bad = moduleWriteRefusal(req, 'manageProductIntelligence', ['/geo-distribution', '/geo-market']);
  if (bad) return sendRefusal(res, bad);
  try { res.json(fn(req)); }
  catch (e) { console.error('[GEO]', e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
};
const geoLevel = (req) => (req.query.level === 'district' ? 'district' : req.query.level === 'state' ? 'state' : 'city');

app.get('/api/geo-market/overview', geo((req) => GEO.getGeoOverview(periodWhs(req), { range: range(req), filters: reportFilters(req) })));
app.get('/api/geo-market/map-data', geo((req) => GEO.getMapData(periodWhs(req), { range: range(req), level: geoLevel(req), metric: req.query.metric || 'sales', filters: reportFilters(req) })));
app.get('/api/geo-market/cities', geo((req) => GEO.getCityIntelligence(periodWhs(req), { range: range(req) })));
app.get('/api/geo-market/districts', geo((req) => GEO.getDistrictIntelligence(periodWhs(req), { range: range(req) })));
app.get('/api/geo-market/market/summary', geo((req) => GEO.getMarketSummary(periodWhs(req), { range: range(req), market: req.query.market, level: geoLevel(req) })));
app.get('/api/geo-market/market/ledgers', geo((req) => GEO.getMarketLedgers(periodWhs(req), { range: range(req), market: req.query.market, level: geoLevel(req) })));
app.get('/api/geo-market/market/products', geo((req) => GEO.getMarketProducts(periodWhs(req), { range: range(req), market: req.query.market, level: geoLevel(req), classification: req.query.classification })));
app.get('/api/geo-market/market/avatar-products', geo((req) => GEO.getMarketAvatarProducts(periodWhs(req), { range: range(req), market: req.query.market, level: geoLevel(req) })));
app.get('/api/geo-market/market/wholesale-products', geo((req) => GEO.getMarketWholesaleProducts(periodWhs(req), { range: range(req), market: req.query.market, level: geoLevel(req) })));
app.get('/api/geo-market/opportunities', geo((req) => GEO.getGeoOpportunities(periodWhs(req), { range: range(req) })));
app.get('/api/geo-market/range-keeper-presence', geo((req) => GEO.getGeoRangeKeeperPresence(periodWhs(req), { range: range(req), level: geoLevel(req) })));
app.get('/api/geo-market/suggestions', geo((req) => GEO.getGeoSuggestions(periodWhs(req), { range: range(req), market: req.query.market || undefined, level: geoLevel(req) })));
app.get('/api/geo-market/diagnostics', geo((req) => GEO.getGeoDiagnostics(firmWhs(req), { range: range(req) })));
app.get('/api/geo-market/resolved-retailers', geo((req) => GEO.getGeoResolvedRetailers(firmWhs(req), { search: req.query.search || '' })));

app.get('/api/geo-market/overrides', geo((req) => GeoStore.listOverrides(req.query.firm || '__combined__')));
app.post('/api/geo-market/overrides', geo((req) => GeoStore.setOverride(req.body)));
app.post('/api/geo-market/overrides/delete', geo((req) => GeoStore.deleteOverride(req.body.firm, req.body.ledgerName)));
app.get('/api/geo-market/aliases', geo(() => GeoStore.listAliases()));
app.post('/api/geo-market/aliases', geo((req) => orStatus(GeoStore.addAlias(req.body))));
app.post('/api/geo-market/aliases/delete', geo((req) => GeoStore.deleteAlias(req.body.id)));

app.post('/api/geo-market/refresh', geo((req) => {
  const snapshot = GEO.buildResolutionSnapshot(firmWhs(req));
  const results = [];
  for (const [firm, rows] of snapshot) results.push({ firm, ...saveResolutionSnapshot(firm, rows) });
  return { ok: true, results };
}));

const distLevel = (req) => {
  const l = req.query.level;
  return ['city', 'district', 'state', 'salesmen', 'marketLabel'].includes(l) ? l : 'city';
};
app.get('/api/geo-distribution/overview', geo((req) => GEO.getDistributionOverview(periodWhs(req), { range: range(req) })));
app.get('/api/geo-distribution/map-data', geo((req) => GEO.getMapData(periodWhs(req), { range: range(req), level: geoLevel(req), metric: req.query.metric || 'sales', filters: reportFilters(req) })));
app.get('/api/geo-distribution/territories', geo((req) => GEO.getTerritories(periodWhs(req), { range: range(req), level: distLevel(req) })));
app.get('/api/geo-distribution/address-check', geo((req) => GEO.getAddressCheck(firmWhs(req))));
app.get('/api/geo-distribution/expansion-frontier', geo((req) => GEO.getExpansionFrontier(periodWhs(req), { range: range(req), level: geoLevel(req), radiusKm: req.query.radiusKm ? Number(req.query.radiusKm) : 35, filters: reportFilters(req) })));
app.get('/api/geo-distribution/cities', geo((req) => GEO.getCityIntelligence(periodWhs(req), { range: range(req) })));
app.get('/api/geo-distribution/districts', geo((req) => GEO.getDistrictIntelligence(periodWhs(req), { range: range(req) })));
app.get('/api/geo-distribution/market/summary', geo((req) => GEO.getMarketSummary(periodWhs(req), { range: range(req), market: req.query.market, level: geoLevel(req) })));
app.get('/api/geo-distribution/market/ledgers', geo((req) => GEO.getMarketLedgers(periodWhs(req), { range: range(req), market: req.query.market, level: geoLevel(req) })));
app.get('/api/geo-distribution/market/products', geo((req) => GEO.getMarketProducts(periodWhs(req), { range: range(req), market: req.query.market, level: geoLevel(req), classification: req.query.classification })));
app.get('/api/geo-distribution/market/avatar-products', geo((req) => GEO.getMarketAvatarProducts(periodWhs(req), { range: range(req), market: req.query.market, level: geoLevel(req) })));
app.get('/api/geo-distribution/market/wholesale-products', geo((req) => GEO.getMarketWholesaleProducts(periodWhs(req), { range: range(req), market: req.query.market, level: geoLevel(req) })));
app.get('/api/geo-distribution/retailer-depth', geo((req) => GEO.getRetailerDepth(periodWhs(req), { range: range(req), market: req.query.market || undefined, level: geoLevel(req) })));
app.get('/api/geo-distribution/product-distribution', geo((req) => GEO.getProductDistribution(periodWhs(req), {
  range: range(req), status: req.query.status || undefined, search: req.query.search || undefined,
  ledgerGroups: req.query.ledgerGroups ? JSON.parse(req.query.ledgerGroups) : undefined,
})));
app.get('/api/geo-distribution/product-city-distribution', geo((req) => GEO.getProductCityDistribution(periodWhs(req), { range: range(req), product: req.query.product })));
app.get('/api/geo-distribution/cross-sell', geo((req) => GEO.getCrossSell(periodWhs(req), { range: range(req), xType: req.query.xType, x: req.query.x, yType: req.query.yType, y: req.query.y, market: req.query.market || undefined, level: geoLevel(req) })));
app.get('/api/geo-distribution/wholesale-to-avatar', geo((req) => GEO.getWholesaleToAvatar(periodWhs(req), { range: range(req) })));
app.get('/api/geo-distribution/range-keeper-presence', geo((req) => GEO.getGeoRangeKeeperPresence(periodWhs(req), { range: range(req), level: geoLevel(req) })));
app.get('/api/geo-distribution/opportunities', geo((req) => GEO.getGeoOpportunities(periodWhs(req), { range: range(req) })));
app.get('/api/geo-distribution/suggestions', geo((req) => GEO.getGeoSuggestions(periodWhs(req), { range: range(req), market: req.query.market || undefined, level: geoLevel(req) })));
app.get('/api/geo-distribution/salesperson-territory', geo((req) => GEO.getSalespersonTerritory(periodWhs(req), { range: range(req) })));
app.get('/api/geo-distribution/shops-to-visit', geo((req) => getShopsToVisit(firmWhs(req), { range: range(req), scopeRows: (rows) => shopScopeRows(req, rows) })));
app.get('/api/geo-distribution/my-area', geo((req) => {
  const own = salesmanGroupsOf(req);
  let ledgers = null;
  if (own !== null) { try { ledgers = Assignment.shopNamesInScope(Perm.visibleSalesmanUserIds(req.user), req.query.firm || '__combined__'); } catch { ledgers = null; } }
  return GEO.getSalesmanArea(periodWhs(req), { range: range(req), salesmen: own !== null ? own : req.query.salesman ? [String(req.query.salesman)] : null, ledgers, brand: String(req.query.brand || '') });
}));
app.get('/api/geo-distribution/diagnostics', geo((req) => GEO.getGeoDiagnostics(firmWhs(req), { range: range(req) })));
app.get('/api/geo-distribution/resolved-retailers', geo((req) => GEO.getGeoResolvedRetailers(firmWhs(req), { search: req.query.search || '' })));

app.get('/api/geo-distribution/overrides', geo((req) => GeoStore.listOverrides(req.query.firm || '__combined__')));
app.post('/api/geo-distribution/overrides', geo((req) => GeoStore.setOverride(req.body)));
app.post('/api/geo-distribution/overrides/delete', geo((req) => GeoStore.deleteOverride(req.body.firm, req.body.ledgerName)));
app.get('/api/geo-distribution/aliases', geo(() => GeoStore.listAliases()));
app.post('/api/geo-distribution/aliases', geo((req) => orStatus(GeoStore.addAlias(req.body))));
app.post('/api/geo-distribution/aliases/delete', geo((req) => GeoStore.deleteAlias(req.body.id)));

app.get('/api/geo-distribution/wholesale-category-map', geo(() => GeoStore.listWholesaleCategoryMap()));
app.post('/api/geo-distribution/wholesale-category-map', geo((req) => GeoStore.setWholesaleCategoryMap(req.body)));
app.post('/api/geo-distribution/wholesale-category-map/bulk', geo((req) => GeoStore.bulkSetWholesaleCategoryMap(req.body.pairs)));
app.post('/api/geo-distribution/wholesale-category-map/delete', geo((req) => GeoStore.deleteWholesaleCategoryMap(req.body.id)));

app.get('/api/geo-distribution/product-rollup-map', geo(() => GeoStore.listProductRollupMap()));
app.get('/api/geo-distribution/product-rollup-candidates', geo((req) => GEO.getProductRollupCandidates(firmWhs(req))));
app.post('/api/geo-distribution/product-rollup-map', geo((req) => GeoStore.setProductRollupMap({ ...req.body, author: req.user?.name })));
app.post('/api/geo-distribution/product-rollup-map/bulk', geo((req) => GeoStore.bulkSetProductRollupMap(req.body.pairs, req.user?.name)));
app.post('/api/geo-distribution/product-rollup-map/delete', geo((req) => GeoStore.deleteProductRollupMap(req.body.id)));

app.get('/api/geo-distribution/market-meta', geo((req) => GeoStore.listMarketMeta(req.query.firm || '__combined__', req.query.market)));
app.post('/api/geo-distribution/market-notes', geo((req) => GeoStore.addMarketNote(req.body)));
app.post('/api/geo-distribution/market-notes/delete', geo((req) => GeoStore.deleteMarketNote(req.body.id)));
app.post('/api/geo-distribution/market-tags', geo((req) => GeoStore.addMarketTag(req.body)));
app.post('/api/geo-distribution/market-tags/delete', geo((req) => GeoStore.deleteMarketTag(req.body.id)));

app.post('/api/geo-distribution/refresh', geo((req) => {
  const snapshot = GEO.buildResolutionSnapshot(firmWhs(req));
  const results = [];
  for (const [firm, rows] of snapshot) results.push({ firm, ...saveResolutionSnapshot(firm, rows) });
  return { ok: true, results };
}));

const pricing = (fn) => (req, res) => {
  const bad = moduleWriteRefusal(req, 'managePricing');
  if (bad) return sendRefusal(res, bad);
  if (!Perm.can(req.user, 'managePricing')) return res.status(403).json({ error: 'Only the owner, or a login that manages pricing, can open the price lists.' });
  if (req.query) req.query.firm = '__combined__';
  if (req.body && typeof req.body === 'object') req.body.firm = '__combined__';
  try { res.json(fn(req)); }
  catch (e) { console.error('[PRICING]', e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
};
app.get('/api/pricing/firms', pricing((req) => Pricing.getFirms().filter((f) => Perm.canViewFirm(req.user, f.key) || Perm.canViewFirm(req.user, f.name))));
app.get('/api/pricing/overview', pricing((req) => Pricing.getOverview({ firm: req.query.firm })));

app.get('/api/price-levels', wrap((req) => LevelAccess.levelsFor(req.user, PriceLevels.listPriceLevels(req.query.firm), { firm: req.query.firm, retailer: req.query.retailer })));
app.post('/api/price-levels/rates', (req, res, next) => {
  const refused = LevelAccess.levelRefusal(req.user, { firm: req.body?.firm, retailer: req.body?.retailer, level: req.body?.priceLevel });
  return refused ? res.status(403).json({ error: refused }) : next();
}, wrap((req) => {
  const { firm, priceLevel, itemNames } = req.body || {};
  const names = Array.isArray(itemNames) ? itemNames.slice(0, 500) : [];
  const rates = {};
  for (const name of names) rates[name] = PriceLevels.getItemPriceAtLevel({ firm, itemName: name, priceLevel }) || null;
  return { rates };
}));

app.post('/api/pricing/import/sheets', pricing((req) =>
  PricingImport.listImportSheets(req.body.base64, req.body.filename || '', req.body.mimeType || '')
));
app.post('/api/pricing/import/sheet', pricing((req) => PricingImport.parseImportSheet(req.body)));
registerPriceBookRoutes(app, { wrap, requirePerm });
registerExpenseRoutes(app, { requirePerm });
registerAttendanceRoutes(app);
registerMeetRoutes(app); 
registerOnlinePayRoutes(app); 
registerSparesRoutes(app); startSparesJobs(); 
registerPurchasePlanRoutes(app);
startPurchasePlanAlerts();
app.get('/api/transport-expenses', requireAnyPerm('managePricing', 'manageDispatch'), wrap((req) => DispatcherMoney.transportForDispatcher(req.user, TransportExpenses.listTransport(TransportExpenses.booksFor(req.user, resolveWarehouses('__combined__')), { kind: req.query.kind, from: req.query.from, to: req.query.to, company: req.query.company, show: req.query.show, fill: true }))));
app.get('/api/transport-rates', requirePerm('manageDispatch'), wrap((req) => TransportExpenses.ratesForUser(req.user, String(req.query.firm || ''))));
app.get('/api/transport-rates/parties', requirePerm('managePricing'), wrap((req) => TransportExpenses.rateParties(TransportExpenses.booksFor(req.user, resolveWarehouses('__combined__')), String(req.query.company || ''))));
app.post('/api/transport-rates/save', requirePerm('managePricing'), wrap((req) => TransportExpenses.saveRates({ rates: req.body?.rates, company: req.body?.company, author: req.user.name })));
const hidePurchaseMoney = (req, out) => DispatcherMoney.transportForDispatcher(req.user, out);
app.get('/api/transport-expenses/purchase-register', requireAnyPerm('managePricing', 'manageDispatch'), wrap((req) => hidePurchaseMoney(req, TransportExpenses.purchaseRegister(TransportExpenses.booksFor(req.user, resolveWarehouses('__combined__')), { company: req.query.company, month: req.query.month }))));
app.get('/api/dispatch/purchase-bills', requirePerm('manageDispatch'), wrap((req) => hidePurchaseMoney(req, TransportExpenses.listTransport(TransportExpenses.booksFor(req.user, resolveWarehouses('__combined__')), { kind: 'purchase', from: req.query.from, to: req.query.to, company: req.query.company, show: req.query.show }))));
app.post('/api/dispatch/purchase-bills/save', requirePerm('manageDispatch'), wrap((req) => hidePurchaseMoney(req, TransportExpenses.saveTransport(TransportExpenses.booksFor(req.user, resolveWarehouses('__combined__')), { ...(req.body || {}), kind: 'purchase', author: req.user.name }))));
app.post('/api/transport-expenses/save', requireAnyPerm('managePricing', 'manageDispatch'), wrap((req) => hidePurchaseMoney(req, TransportExpenses.saveTransport(TransportExpenses.booksFor(req.user, resolveWarehouses('__combined__')), { ...(req.body || {}), author: req.user.name }))));
registerDistributionSchemeRoutes(app, { requirePerm });
registerOwnerSendRoutes(app, { wrap });
app.post('/api/pricing/column-map', pricing((req) => PricingImport.applyMapping(req.body)));
app.post('/api/pricing/matching', pricing((req) => Pricing.runMatching(req.body)));
app.get('/api/pricing/matching/candidates', pricing((req) => Pricing.manualMatchCandidates({ firm: req.query.firm, search: req.query.search })));
app.post('/api/pricing/matching/save', pricing((req) => Pricing.saveManualMatch(req.body)));
app.get('/api/pricing/coverage-gaps', pricing((req) => Pricing.getCoverageGaps({ firm: req.query.firm })));

app.get('/api/pricing/versions', pricing((req) => Pricing.listVersions(req.query.firm)));
app.get('/api/pricing/versions/detail', pricing((req) => Pricing.getVersionDetail(Number(req.query.id))));
app.post('/api/pricing/versions', pricing((req) => Pricing.createVersionFromImport(req.body)));
app.post('/api/pricing/versions/activate', pricing((req) => Pricing.activateVersion(req.body.id)));
app.post('/api/pricing/versions/archive', pricing((req) => Pricing.archiveVersion(req.body.id)));
app.post('/api/pricing/versions/duplicate', pricing((req) => Pricing.duplicateVersion(req.body.id, req.body)));
app.get('/api/pricing/versions/compare', pricing((req) => Pricing.compareVersions(Number(req.query.oldId), Number(req.query.newId))));

app.get('/api/pricing/price-lists', pricing((req) => Pricing.listPriceLists(req.query.firm)));
app.get('/api/pricing/price-list', pricing((req) => Pricing.getPriceList({ firm: req.query.firm, category: req.query.category })));
app.post('/api/pricing/price-list/import', pricing((req) => Pricing.importIntoPriceList(req.body)));
app.get('/api/pricing/profitability-all', pricing((req) => Pricing.getProfitabilityAll({ firm: req.query.firm })));

app.get('/api/pricing/workbook', pricing((req) => Pricing.getWorkbook({ firm: req.query.firm, versionId: req.query.versionId ? Number(req.query.versionId) : undefined, from: req.query.from, to: req.query.to })));
app.post('/api/pricing/workbook/save', pricing((req) => Pricing.saveWorkbookEdits(req.body)));
app.get('/api/pricing/workbook/columns', pricing((req) => Pricing.listWorkbookColumns(Number(req.query.versionId))));
app.post('/api/pricing/workbook/columns/add', pricing((req) => Pricing.addWorkbookColumn(req.body)));
app.post('/api/pricing/workbook/columns/rename', pricing((req) => Pricing.renameWorkbookColumn(req.body)));
app.post('/api/pricing/workbook/columns/delete', pricing((req) => Pricing.deleteWorkbookColumn(req.body)));
app.post('/api/pricing/workbook/columns/reorder', pricing((req) => Pricing.reorderWorkbookColumns(req.body)));
app.post('/api/pricing/workbook/rows/add', pricing((req) => Pricing.addWorkbookRow(req.body)));
app.post('/api/pricing/workbook/rows/delete', pricing((req) => Pricing.deleteWorkbookRow(req.body.rowId)));
app.post('/api/pricing/workbook/rows/duplicate', pricing((req) => Pricing.duplicateWorkbookRow(req.body.rowId)));
app.post('/api/pricing/workbook/bulk-apply', pricing((req) => Pricing.bulkApplyExpenses(req.body)));
app.post('/api/pricing/rows/lock', pricing((req) => Pricing.lockRow(req.body.rowId, req.body.lockedCost, req.body.changedBy)));
app.post('/api/pricing/rows/unlock', pricing((req) => Pricing.unlockRow(req.body.rowId, req.body.changedBy)));
app.get('/api/pricing/locks', pricing((req) => Pricing.listLockedRows(Number(req.query.versionId))));
app.get('/api/pricing/audit-log', pricing((req) => Pricing.getAuditLog({ versionId: req.query.versionId ? Number(req.query.versionId) : undefined, rowId: req.query.rowId ? Number(req.query.rowId) : undefined })));

app.get('/api/pricing/costs', pricing((req) => Pricing.getCosts({ firm: req.query.firm, versionId: req.query.versionId ? Number(req.query.versionId) : undefined })));
app.post('/api/pricing/cost-settings', pricing((req) => Pricing.updateCostSettings(req.body)));
app.get('/api/pricing/margins', pricing((req) => Pricing.getMargins({ firm: req.query.firm, versionId: req.query.versionId ? Number(req.query.versionId) : undefined })));
app.get('/api/pricing/profitability', pricing((req) => Pricing.getProfitability({ firm: req.query.firm, versionId: req.query.versionId ? Number(req.query.versionId) : undefined, from: req.query.from, to: req.query.to })));

app.post('/api/pricing/simulate', pricing((req) => Pricing.simulate(req.body)));

app.get('/api/pricing/suggestions', pricing((req) => Pricing.getSuggestions({ firm: req.query.firm, versionId: req.query.versionId ? Number(req.query.versionId) : undefined })));
app.post('/api/pricing/suggestions', pricing((req) => Pricing.createSuggestion(req.body)));
app.get('/api/pricing/approval', pricing((req) => Pricing.getApprovalQueue({ firm: req.query.firm, versionId: req.query.versionId ? Number(req.query.versionId) : undefined, status: req.query.status })));
app.post('/api/pricing/approval', pricing((req) => Pricing.decide(req.body)));

app.get('/api/pricing/competitors', pricing((req) => Pricing.listCompetitors({ itemKey: req.query.itemKey, firm: req.query.firm })));
app.post('/api/pricing/competitors', pricing((req) => Pricing.addCompetitor(req.body)));
app.post('/api/pricing/competitors/delete', pricing((req) => Pricing.deleteCompetitor(req.body.id)));
app.get('/api/pricing/competitors/comparison', pricing((req) => Pricing.getCompetitorComparison({ firm: req.query.firm, versionId: req.query.versionId ? Number(req.query.versionId) : undefined })));

app.get('/api/pricing/diagnostics', pricing((req) => Pricing.getDiagnostics({ firm: req.query.firm, versionId: req.query.versionId ? Number(req.query.versionId) : undefined })));
app.get('/api/pricing/help', pricing(() => Pricing.getHelp()));

app.get('/api/retailers/overview', wrap((req) => cardsFor(seesAccounts(req), Retailer.getOverview({ firm: req.query.firm, range: range(req), withOldBooks: true, keepRows: keepOwnRows(req) }))));
app.get('/api/retailers', wrap((req) => {
  const full = Retailer.listRetailers({
    withOldBooks: !!range(req) || req.query.oldBooks === '1',
    shopsOnly: !req.query.search, 
    firm: req.query.firm, range: range(req), search: req.query.search, salesman: req.query.salesman,
    riskLevel: req.query.riskLevel, activity: req.query.activity, penetration: req.query.penetration,
    minOutstanding: req.query.minOutstanding, maxOutstanding: req.query.maxOutstanding, sort: req.query.sort, limit: 100000, offset: 0,
  });
  let rows = full.rows;
  let seeAll = null;
  let salesmen = full.salesmen;
  if (req.user && (req.user.role === 'Salesman' || req.user.role === 'Senior Salesman')) {
    const visibleIds = Perm.visibleSalesmanUserIds(req.user);
    if (visibleIds !== null) {
      const scoped = VisitAccess.scopeShopRows(req.user, rows, { scope: req.query.scope === 'all' ? 'all' : 'mine' });
      rows = scoped.rows;
      seeAll = { canSeeAll: VisitAccess.seesAllShops(req.user), scope: scoped.all ? 'all' : 'mine' };
    }
    if (visibleIds !== null && visibleIds.length > 1) {
      const ctx = Assignment.scopeContext();
      rows = rows.map((r) => (r.notMine ? r : { ...r, teamOwnerId: Assignment.teamOwnerOf(r, visibleIds, ctx, req.user.id) }));
    }
    if (visibleIds !== null) salesmen = [...new Set(rows.filter((r) => !r.notMine).map((r) => r.salesman).filter(Boolean))].sort();
  }
  const total = rows.length;
  const parsedOff = Math.trunc(Number(req.query.offset));
  const off = Number.isFinite(parsedOff) && parsedOff > 0 ? parsedOff : 0;
  const parsedLim = Math.trunc(Number(req.query.limit));
  const lim = Number.isFinite(parsedLim) && parsedLim > 0 ? parsedLim : 200;
  return { total, rows: rows.slice(off, off + lim), salesmen, ...(seeAll || {}) };
}));
app.get('/api/retailers/celebrations', wrapScoped((req) => ({ rows: Retailer.getUpcomingCelebrations({ firm: req.query.firm, withinDays: req.query.withinDays ? Number(req.query.withinDays) : undefined }) })));
app.get('/api/retailers/score-weights', requirePerm('manageCreditControl'), wrap(() => Retailer.getScoreWeights()));
app.get('/api/retailers/formula-history', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl'), wrap((req) => Retailer.listFormulaHistory({
  firm: req.query.firm, ledgerName: req.query.ledgerName, field: req.query.field,
  dateFrom: req.query.dateFrom, dateTo: req.query.dateTo, limit: req.query.limit ? Number(req.query.limit) : undefined,
})));
app.post('/api/retailers/formula-recalculate', requireAnyPerm('publishFormulas', 'manageCreditControl'), wrap((req) => {
  const result = Retailer.snapshotAllFormulaValues({ firm: req.body?.firm, trigger: 'manual_recalculate', author: req.user?.name, reason: req.body?.reason || 'Manual recalculate' });
  if (result.ok) Iam.audit({ userId: req.user?.id, userName: req.user?.name, role: req.user?.role, module: 'Formula History', action: 'Manual recalculate & snapshot', after: { firm: req.body?.firm, retailerCount: result.retailerCount } });
  return result;
}));
app.get('/api/retailers/formula-snapshots', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl'), wrap((req) => Retailer.listFormulaSnapshots({
  firm: req.query.firm, ledgerName: req.query.ledgerName, field: req.query.field,
  dateFrom: req.query.dateFrom, dateTo: req.query.dateTo, limit: req.query.limit ? Number(req.query.limit) : undefined,
})));
app.get('/api/retailers/formula-snapshots/as-of', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl'), wrap((req) => {
  const { firm, ledgerName, field, asOf } = req.query;
  if (!firm || !ledgerName || !field || !asOf) return { ok: false, error: 'firm, ledgerName, field, and asOf are all required.' };
  return Retailer.getFormulaSnapshotAsOf({ firm, ledgerName, field, asOf });
}));
app.get('/api/retailers/formula-history/export', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl'), (req, res) => {
  try {
    const result = Retailer.listFormulaHistory({
      firm: req.query.firm, ledgerName: req.query.ledgerName, field: req.query.field,
      dateFrom: req.query.dateFrom, dateTo: req.query.dateTo, limit: req.query.limit ? Number(req.query.limit) : 5000,
    });
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="formula-history.csv"`);
      res.send(FormulaImportExport.historyToCsv(result.rows));
    } else {
      FormulaImportExport.buildHistoryWorkbook(result.rows).then((wb) => {
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="formula-history.xlsx"`);
        return wb.xlsx.write(res);
      }).then(() => res.end()).catch((err) => res.status(500).json({ ok: false, error: err.message }));
    }
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
app.get('/api/retailers/:id', wrap((req) => {
  const detail = Retailer.getRetailer({ id: req.params.id, range: range(req), withOldBooks: true });
  if (!detail.ok) throw Object.assign(new Error('This shop was not found.'), { status: 404 });
  if (req.user && detail.ok) {
    const visibleIds = Perm.visibleSalesmanUserIds(req.user);
    if (visibleIds !== null) {
      if (!BillAccess.companyOpen(req.user, [detail.retailer?.firm])) return { ok: false, error: 'Not permitted to view this retailer' };
      const [scoped] = Assignment.filterRowsBySalesmanScope([detail.retailer], visibleIds);
      if (!scoped) {
        const access = VisitAccess.isFieldUser(req.user) ? VisitAccess.accessTo(req.user, detail.retailer?.firm, detail.retailer?.ledgerName) : 'office';
        if (!access) return { ok: false, notYourParty: true, error: VisitAccess.NOT_YOUR_SHOP };
        return { ...detail, outsideList: true, outsideAccess: access, underSalesman: detail.retailer?.salesman || null };
      }
    }
  }
  return detail;
}));
app.get('/api/retailers/:id/unpaid-bills', requireAuth, wrap((req) => ShopExtras.unpaidBills({ user: req.user, id: req.params.id })));
app.get('/api/retailers/:id/account', requireAuth, wrap((req) => shopAccountFor({ user: req.user, id: req.params.id, asOf: req.query.asOf })));
app.get('/api/retailers/:id/sell-these', requireAuth, wrap((req) => ShopExtras.sellThese({ user: req.user, id: req.params.id })));
/** What is written on a shop's page (note, profile, tag, score) is only for a shop in that company's books. A shop of an older year still counts. */
app.post(['/api/retailers/:id/:part(profile|notes|tags|score-override)', '/api/retailers/:id/tags/delete'], requireAuth, (req, res, next) => {
  const d = Retailer.decodeRetailerId(req.params.id);
  const bad = d && VisitScope.unknownShopRefusal(d.firm, d.ledgerName);
  try { if (bad && !Retailer.getRetailer({ id: req.params.id, range: null })?.ok) return res.status(bad.status).json(bad); } catch { /* the books are loading: nothing is refused */ }
  return next();
});
app.post('/api/retailers/:id/profile', requireRetailerWrite({ needScope: true }), wrap((req) => orStatus(Retailer.updateProfile(req.params.id, req.body || {}))));
app.post('/api/retailers/:id/notes', requireRetailerWrite({ needScope: false }), wrap((req) => Retailer.addNote(req.params.id, req.body?.note, req.user?.name || req.body?.author)));
app.get('/api/retailers/:id/complaints', requireAuth, wrap((req) => {
  const decoded = Retailer.decodeRetailerId(req.params.id);
  if (!decoded) return { ok: false, error: 'bad retailer id' };
  if (!(Perm.canViewFirm(req.user, decoded.firm) || BillAccess.companyOpen(req.user, [decoded.firm]))) return { ok: false, error: 'Not permitted to view this retailer' };
  const visibleIds = Perm.visibleSalesmanUserIds(req.user);
  if (visibleIds !== null) {
    const detail = Retailer.getRetailer({ id: req.params.id, range: null });
    const opens = detail?.ok && (Assignment.filterRowsBySalesmanScope([detail.retailer], visibleIds).length
      || (VisitAccess.seesAllShops(req.user) && VisitAccess.accessTo(req.user, detail.retailer?.firm, detail.retailer?.ledgerName) === 'all'));
    if (!opens) return { ok: true, complaints: [], replacements: [], open: 0, outsideList: true };
  }
  return ShopComplaints.shopComplaints(decoded.ledgerName);
}));
app.post('/api/retailers/:id/tags', requireRetailerWrite({ needScope: true }), wrap((req) => Retailer.addTag(req.params.id, req.body?.tag)));
app.post('/api/retailers/:id/tags/delete', requireRetailerWrite({ needScope: true }), wrap((req) => Retailer.removeTag(req.params.id, req.body?.tag)));

app.get('/api/home/needs-you', wrap((req) => {
  const ids = req.user && (req.user.role === 'Salesman' || req.user.role === 'Senior Salesman') ? Perm.visibleSalesmanUserIds(req.user) : null;
  return HomeNeedsYou.needsYouToday({ firm: req.query.firm, scope: ids === null ? null : (rows) => Assignment.filterRowsBySalesmanScope(rows, ids) });
}));

app.use('/api/credit-control', (req, res, next) => {
  const u = req.user;
  // A promise names what the shop owes, so it needs the same right as reading the page.
  if (!u || !ReadAccess.asksCreditRight(req.method, req.path)) return next();
  if (u.role === 'Admin' || readsBooks(req) || Perm.can(u, 'manageCreditControl') || keepOwnRows(req) || pageOpenForRole(u.role)(['/credit-control', '/payment-reminders'])) return next();
  return sendRefusal(res, ReadAccess.NOT_OPEN);
});
app.get('/api/credit-control/overview', wrap((req) => cardsFor(seesAccounts(req), Credit.getOverview({ firm: req.query.firm, keepRows: keepOwnRows(req) }))));
app.get('/api/credit-control/outstanding-risk', wrapScoped((req) => {
  const out = Credit.getOutstandingRisk({ firm: req.query.firm });
  try {
    const key = (firm, name) => `${firm}::${String(name || '').trim().toLowerCase().replace(/\s+/g, ' ')}`;
    const byKey = new Map(Retailer.listRetailers({ firm: req.query.firm, sort: 'totalSales', limit: 100000 }).rows.map((r) => [key(r.firm, r.ledgerName), r]));
    out.rows = out.rows.map((r) => {
      const x = byKey.get(key(r.firm, r.retailer));
      return { ...r, retailerId: x?.id || null, creditLimit: x?.creditLimit ?? null, creditLimitManual: !!x?.creditLimitManual, creditLimitComputed: x?.creditLimitComputed ?? null };
    });
  } catch (e) { console.warn('credit limits for outstanding risk:', e?.message || e); }
  const keep = keepOwnRows(req);
  const { advanceRows = [], ...rest } = out;
  rest.advances = Credit.advancesApart(keep ? keep(advanceRows) : advanceRows);
  return rest;
}, 'rows'));
app.get('/api/credit-control/payment-holds', wrapScoped((req) => Credit.getHolds({ firm: req.query.firm, status: req.query.status })));
const byCreditUser = (req) => { const { author: _a, released_by: _r, approved_by: _p, requestedBy: _q, ...rest } = req.body || {}; return { ...rest, author: req.user.name }; };
function tellShopOfHold(firm, ledger, { reason, amount, orderNumber, holdId, shopReads } = {}) {
  if (shopReads === true) setHoldShopReason(holdId, reason);
  const why = shopHoldReason({ told: shopReads === true ? reason : '', reason });
  const owed = Number(amount) > 0 ? ` Please pay ₹${Math.round(Number(amount)).toLocaleString('en-IN')} to release it.` : ' Please call us to release it.';
  const what = orderNumber ? `Your order ${orderNumber} is on payment hold` : 'Your orders are on payment hold';
  import('./lib/retailerPortal.mjs')
    .then((P) => P.notifyShopByLedger(firm, ledger, 'On payment hold', `${what}: ${why.slice(0, 200)}.${owed}`, '/r/orders'))
    .catch((e) => console.warn('shop hold notice:', e?.message || e));
}
/** A plain 400 that names the first field left out. */
function needsFields(req, fields) {
  for (const [key, name] of Object.entries(fields)) if (typeof req.body?.[key] !== 'string' || !req.body[key].trim()) refuse(400, `Give ${name} first.`);
  return true;
}
/** Money notes are only for a shop in that company's books. Nothing is refused while the books load. */
function needsShop(firm, shop, find) {
  if (find) { let hit; try { resolveWarehouses(firm || '__combined__'); hit = find(firm || '__combined__', shop); } catch { return; } if (hit) return; refuse(400, `"${String(shop).slice(0, 80)}" is not a shop in the books${firm && firm !== '__combined__' ? ' of this company' : ''}. Check the name, or leave the shop empty and write it in the note.`); }
  orStatus(VisitScope.unknownShopRefusal(firm, shop));
}
app.post('/api/credit-control/payment-holds', requirePerm('manageCreditControl'), wrap((req) => {
  needsShop(req.body?.firm, req.body?.retailerLedgerName);
  const r = Credit.createHold(byCreditUser(req));
  if (r?.ok !== false && !r?.alreadyActive && req.body?.firm && req.body?.retailerLedgerName) {
    tellShopOfHold(req.body.firm, req.body.retailerLedgerName, { holdId: r.id, shopReads: req.body.shopReads, reason: req.body.holdReason, amount: Number(req.body.requiredPromiseAmount) > 0 ? req.body.requiredPromiseAmount : req.body.outstandingAmount, orderNumber: req.body.orderRef });
  }
  return r;
}));
app.post('/api/credit-control/payment-holds/:id/release', requirePerm('manageCreditControl'), wrap((req) => Credit.releaseHold(req.params.id, { ...byCreditUser(req), role: req.user.role })));
app.post('/api/credit-control/payment-holds/:id/status', requirePerm('manageCreditControl'), wrap((req) => Credit.updateHold(req.params.id, byCreditUser(req))));
app.get('/api/credit-control/promises', wrapScoped((req) => Credit.getPromises({ firm: req.query.firm, status: req.query.status })));
app.post('/api/credit-control/promises/check', requirePerm('manageCreditControl'), wrap((req) => Credit.checkAndProcessPromises({ firm: req.body?.firm })));
const companyBooksLoaded = (firm) => { const c = (listCompanies().companies || []).find((x) => x.name === firm || x.key === firm); return !!c && isCompanyLoaded(c.key); };
function startPromiseCheckJob() {
  const run = labelled('promise check', () => {
    try { Credit.checkAndProcessPromises({ booksReady: companyBooksLoaded }); }
    catch (e) { if (e?.code !== 'BOOKS_LOADING') console.warn(`  Promise check waits: ${e?.message || e}`); }
  });
  setTimeout(run, 3 * 60_000).unref();
  setInterval(run, 30 * 60_000).unref();
}
startPromiseCheckJob();
app.post('/api/credit-control/promises', VisitAccess.shopAccessMiddleware((req) => ({ firm: req.body?.firm, ledger: req.body?.retailerLedgerName })), wrap((req) => {
  const out = Credit.createPromise({ ...VisitAccess.promiseTakenBy(req.user, req.body || {}), requestedBy: req.user.name, requestedByUserId: req.user.id || null });
  if (out?.ok === false) throw Object.assign(new Error(/promiseAmount/.test(out.error) ? 'Give the company, the shop, the amount and the date of the promise.' : out.error), { status: out.status || 400 });
  return out;
}));
app.post('/api/credit-control/promises/:id/status', (req, res, next) => {
  const user = req.user;
  let promise = null;
  try { promise = Credit.getPromise(req.params.id); } catch { promise = null; }
  const canManageCredit = !!user && Perm.can(user, 'manageCreditControl');
  const bad = SecRules.refusalWithScope((inScope) => SecRules.promiseStatusRefusal({ user, promise, patch: req.body, canManageCredit, inScope }), () => {
    if (!(user && promise)) return true;
    const visibleIds = Perm.visibleSalesmanUserIds(user);
    return BillAccess.companyOpen(user, [promise.firm])
      && (visibleIds === null || Assignment.filterRowsBySalesmanScope([promise], visibleIds).length > 0);
  }, (e) => console.error(e));
  return bad ? sendRefusal(res, bad) : next();
}, wrap((req) => Credit.updatePromiseStatus(req.params.id, SecRules.promiseStatusPatch(req.user, req.body || {}))));
app.get('/api/credit-control/reliability', wrap((req) => Credit.getReliability({ firm: req.query.firm, keepRows: keepOwnRows(req) })));
app.get('/api/credit-control/collection-target', wrap((req) => ({ target: Credit.getCollectionTarget({ firm: req.query.firm, yearMonth: req.query.month }) })));
app.post('/api/credit-control/collection-target', requirePerm('manageCreditControl'), wrap((req) => Credit.setCollectionTarget({ firm: req.body.firm, yearMonth: req.body.month, targetAmount: req.body.targetAmount, author: req.user.name })));
app.get('/api/credit-control/settings', wrap(() => Credit.getSettings()));
app.post('/api/credit-control/settings', requirePerm('manageCreditControl'), wrap((req) => Credit.saveSettings(byCreditUser(req))));
app.get('/api/credit-control/audit-log', wrap((req) => {
  const out = Credit.getAudit();
  const asked = String(req.query.firm || '');
  const all = Policy.viewsAllFirms(req.user, Perm.can(req.user, 'viewAllFirms'));
  const mine = new Set(Policy.namedFirms(req.user));
  const keep = (r) => !r.firm || (asked && asked !== '__combined__' ? r.firm === asked : (all || !mine.size || mine.has(r.firm)));
  const own = keepOwnRows(req) ? (r) => String(r.author || '') === String(req.user.name || '') : () => true;
  return { ...out, rows: (out.rows || []).filter((r) => keep(r) && own(r)) };
}));

app.get('/api/dispatch/overview', wrap((req) => Dispatch.getOverview({ firm: req.query.firm, source: req.query.source, keepRows: keepOwnRows(req) })));
app.get('/api/dispatch/orders', wrapScoped((req) => OrderHolds.withDispatchHolds(Dispatch.listOrders({ firm: req.query.firm, status: req.query.status, search: req.query.search, source: req.query.source }), req.query.firm)));
app.get('/api/dispatch/orders/:orderNumber', wrap((req) => {
  const detail = OrderHolds.withDispatchHold(Dispatch.getOrderDetail({ firm: req.query.firm, orderNumber: req.params.orderNumber, party: req.query.party || '', date: req.query.date || '', key: req.query.key || '' }), req.query.firm);
  return FieldOrders.ownOrderOnly(req.user, detail);
}));
const requireDispatchWriter = requireAnyPerm('manageDispatch', 'manageCreditControl');
const orBad = (r) => { if (r?.ok === false && r.badInput) throw Object.assign(new Error(r.error), { status: 400 }); return r; };
const dispatchWho = (req) => ({ author: req.user.name, role: req.user.role, overrideReason: req.body.overrideReason });
app.post('/api/dispatch/:orderNumber/status', requireDispatchWriter, wrap((req) => withDispatchPoints(orBad(Dispatch.updateStatus({ firm: req.body.firm, orderNumber: req.params.orderNumber, status: req.body.status, baseUpdatedAt: req.body.baseUpdatedAt, party: req.body.party, ...dispatchWho(req) })))));
app.post('/api/dispatch/:orderNumber/transport', requireDispatchWriter, wrap((req) => withDispatchPoints(orBad(Dispatch.updateTransport({ firm: req.body.firm, orderNumber: req.params.orderNumber, patch: req.body.patch || {}, baseUpdatedAt: req.body.baseUpdatedAt, party: req.body.party, ...dispatchWho(req) })))));
app.post('/api/dispatch/:orderNumber/packing', requireDispatchWriter, wrap((req) => withDispatchPoints(orBad(Dispatch.updatePacking({ firm: req.body.firm, orderNumber: req.params.orderNumber, packedQty: req.body.packedQty, dispatchedQty: req.body.dispatchedQty, baseUpdatedAt: req.body.baseUpdatedAt, party: req.body.party, ...dispatchWho(req) })))));
app.post('/api/dispatch/:orderNumber/save', requireDispatchWriter, wrap((req) => {
  const b = req.body || {};
  return withDispatchPoints(orBad(Dispatch.saveOrder({ firm: b.firm, orderNumber: req.params.orderNumber, party: b.party, baseUpdatedAt: b.baseUpdatedAt, author: req.user.name, role: req.user.role, overrideReason: b.overrideReason,
    status: b.status, items: b.items, sendAll: b.sendAll === true, dispatchedQty: b.dispatchedQty, transport: b.transport, issueReason: b.issueReason, note: b.note })));
}));
app.post('/api/dispatch/:orderNumber/undo', requireDispatchWriter, wrap((req) => withDispatchPoints(Dispatch.undoLast({ firm: req.body.firm, orderNumber: req.params.orderNumber, party: req.body.party, baseUpdatedAt: req.body.baseUpdatedAt, author: req.user.name }))));
const DISPATCH_PHOTO_DIR = path.join(DATA_ROOT, 'uploads', 'dispatch-bilty');
mkdirSync(DISPATCH_PHOTO_DIR, { recursive: true });
const DISPATCH_PHOTO_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'image/heif': '.heif' };
/** A file is not kept when the save that brought it is refused. */
function dropRefusedFile(req, res, next) {
  res.on('finish', () => { if (res.statusCode >= 400 && req.file?.path) { try { unlinkSync(req.file.path); } catch { /* already gone */ } } });
  next();
}
const dispatchPhotoUpload = uploader({ storage: multer.diskStorage({ destination: (_req, _file, cb) => cb(null, DISPATCH_PHOTO_DIR), filename: (_req, file, cb) => cb(null, crypto.randomUUID() + (DISPATCH_PHOTO_TYPES[file.mimetype] || '.jpg')) }), limits: { fileSize: 10 * 1024 * 1024 }, fileFilter: (_req, file, cb) => cb(null, !!DISPATCH_PHOTO_TYPES[file.mimetype]) });
app.post('/api/dispatch/:orderNumber/bilty-photo', requireDispatchWriter, dropRefusedFile, (req, res, next) => dispatchPhotoUpload.single('photo')(req, res, (e) => {
  if (!e) return next();
  return res.status(400).json({ ok: false, error: e.code === 'LIMIT_FILE_SIZE' || e.status === 413 ? 'The photo is too big. Use one under 10 MB.' : 'The photo could not be read. Take it again.' });
}), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ ok: false, error: 'Take or pick a photo of the bilty (JPG or PNG, up to 10 MB).' });
    if (!['jpg', 'png', 'webp', 'heic'].includes(realKind(fileHead(req.file.path)))) return res.status(400).json({ ok: false, error: 'That file is not a photo. Use a JPG or PNG.' });
    const firm = req.query.firm || req.body?.firm;
    if (!firm || !BillAccess.companyOpen(req.user, [firm])) return res.status(403).json({ ok: false, error: 'Firm access denied' });
    const saved = Dispatch.setBiltyPhoto({ firm, orderNumber: req.params.orderNumber, party: req.query.party || req.body?.party || '', file: req.file.filename });
    res.status(saved?.ok === false ? 400 : 200).json(saved);
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: 'The photo did not save. Try again.' }); }
});
app.get('/api/dispatch/bilty-photo/:file', (req, res) => {
  const name = path.basename(String(req.params.file || ''));
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp|heic|heif)$/i.test(name)) return res.status(404).json({ error: 'No photo.' });
  const full = path.join(DISPATCH_PHOTO_DIR, name);
  if (!existsSync(full)) return res.status(404).json({ error: 'No photo.' });
  res.setHeader('Cache-Control', 'private, max-age=86400'); res.sendFile(full);
});
app.get('/api/dispatch/transport-report', wrap((req) => Dispatch.getTransportReport({ firm: req.query.firm, keepRows: keepOwnRows(req), bills: BillFlow.transportBills(firmWhs(req)) })));
app.get('/api/dispatch/dispatcher-performance', wrap((req) => Dispatch.getDispatcherPerformance({ firm: req.query.firm, keepRows: keepOwnRows(req) })));
app.get('/api/dispatch/retailer-wise', wrap((req) => Dispatch.getRetailerWiseDispatch({ firm: req.query.firm, keepRows: keepOwnRows(req) })));
app.get('/api/dispatch/firm-wise', wrap((req) => Dispatch.getFirmWiseDispatch({ firm: req.query.firm, keepRows: keepOwnRows(req) })));
BillLifecycle.setReadsRefresh(false);
app.get('/api/dispatch/pending-bills', wrapScoped((req) => ({ rows: BillLifecycle.listPendingBills(req.query.firm) })));
const salesmanScopeIds = (req) => (req.user && (req.user.role === 'Salesman' || req.user.role === 'Senior Salesman') ? Perm.visibleSalesmanUserIds(req.user) : null);
app.get('/api/dispatch/bills', wrap((req) => {
  const all = BillFlow.listBills(firmWhs(req), { search: req.query.search || '', from: req.query.from || '', to: req.query.to || '' });
  const ids = salesmanScopeIds(req);
  const rows = ids === null ? all.rows : Assignment.filterRowsBySalesmanScope(all.rows, ids);
  const { rows: _all, counts: _counts, ...base } = all;
  return hideMoneyFromDispatcher(req, BillFlow.withRows(base, rows, req.query.status || ''));
}));
app.get('/api/dispatch/cities', requirePerm('manageDispatch'), wrap((req) => BillFlow.cityHints(firmWhs(req), { party: String(req.query.party || '') })));
app.get('/api/dispatch/bills/detail', wrap((req) => {
  const detail = BillFlow.billDetail(firmWhs(req), { key: req.query.key || '' });
  const ids = salesmanScopeIds(req);
  if (ids !== null && detail?.ok && !Assignment.filterRowsBySalesmanScope([detail], ids).length
    && !(VisitAccess.seesAllShops(req.user) && VisitAccess.accessTo(req.user, detail.firm, detail.party) === 'all')) return { ok: false, error: 'This bill is not one of your parties.' };
  return hideMoneyFromDispatcher(req, detail);
}));
function hideMoneyFromDispatcher(req, out) {
  if (!DispatcherMoney.seesNoMoney(req.user) || !out || typeof out !== 'object') return out;
  const bill = (b) => (b && typeof b === 'object' ? { ...b, salesman: '' } : b);
  const res = bill(out);
  if (Array.isArray(out.rows)) res.rows = out.rows.map(bill);
  return res;
}

app.get('/api/shortages/overview', wrap((req) => Shortage.getOverview({ firm: req.query.firm, keepRows: keepOwnRows(req) })));
app.get('/api/shortages', wrapScoped((req) => Shortage.listShortages({ firm: req.query.firm, status: req.query.status })));
app.post('/api/shortages/status', requireDispatchWriter, wrap((req) => orBad(Shortage.updateShortageStatus({ firm: req.body.firm, orderNumber: req.body.orderNumber, itemName: req.body.itemName, patch: { ...(req.body.patch || {}), author: req.user.name } }))));
app.get('/api/shortages/lost-revenue', wrap((req) => Shortage.getLostRevenue({ firm: req.query.firm, keepRows: keepOwnRows(req) })));
app.get('/api/shortages/recovered', wrap((req) => Shortage.getRecovered({ firm: req.query.firm, keepRows: keepOwnRows(req) })));
app.get('/api/shortages/breakdown', wrap((req) => Shortage.getShortageBreakdown({ firm: req.query.firm, dimension: req.query.dimension, status: req.query.status, keepRows: keepOwnRows(req) })));

app.get('/api/sales-targets', wrapScoped((req) => SalesTargets.listWithProgress({ firm: req.query.firm, scopeType: req.query.scopeType, metric: req.query.metric })));
app.get('/api/sales-targets/salesmen', wrap((req) => { const rows = SalesTargets.listSalesmen(req.query.firm); return { rows, people: SalesTargets.listSalesmanPeople(req.query.firm, rows) }; }));
app.get('/api/sales-targets/cities', wrap((req) => ({ rows: SalesTargets.listCities(req.query.firm) })));
app.get('/api/sales-targets/brands', wrap((req) => ({ rows: SalesTargets.listBrands(req.query.firm) })));


function scopeAssignmentsToUser(rows, firm, req) {
  if (!req.user || !(req.user.role === 'Salesman' || req.user.role === 'Senior Salesman')) return rows;
  const visibleIds = Perm.visibleSalesmanUserIds(req.user);
  if (visibleIds === null) return rows;
  const byKey = new Map(Assignment.resolveAssignments({ firm }).map((a) => [a.firm + '::' + a.retailerLedgerName.toLowerCase(), a.assignedSalesmanUserId]));
  return rows.filter((r) => {
    const uid = byKey.get(r.firm + '::' + r.retailer_ledger_name.toLowerCase());
    return uid != null && visibleIds.includes(Number(uid));
  });
}

app.get('/api/retailer-prestige/tiers', wrap((req) => ({ rows: Prestige.getTierDirectory(req.query.firm) })));
app.get('/api/retailer-prestige/assignments', wrap((req) => {
  const firm = req.query.firm || '__combined__';
  const rows = scopeAssignmentsToUser(Prestige.listAssignments(firm), firm, req);
  return { rows };
}));
app.get('/api/retailer-prestige/retailers/:id', wrap((req) => {
  const dec = Retailer.decodeRetailerId(req.params.id);
  if (!dec) return { ok: false, error: 'bad retailer id' };
  if (req.user && (req.user.role === 'Salesman' || req.user.role === 'Senior Salesman')) {
    const visibleIds = Perm.visibleSalesmanUserIds(req.user);
    if (visibleIds !== null) {
      const a = Assignment.resolveAssignments({ firm: dec.firm }).find((x) => x.retailerLedgerName === dec.ledgerName);
      if (!a || a.assignedSalesmanUserId == null || !visibleIds.includes(Number(a.assignedSalesmanUserId))) return { ok: false, error: 'Not permitted to view this retailer' };
    }
  }
  return Prestige.getRetailerPrestige({ firm: dec.firm, retailerLedgerName: dec.ledgerName, ruleScope: req.query.ruleScope });
}));
const prestigeDone = new Map();
function prestigeNightly() {
  const ist = new Date(Date.now() + 5.5 * 3600e3); const h = ist.getUTCHours(); const day = ist.toISOString().slice(0, 10);
  if (h < 1 || h >= 6) return;
  let names = []; try { names = Succession.combinedCompanyNames(); } catch { names = []; }
  for (const firm of names) {
    if (prestigeDone.get(firm) === day) continue;
    try { const r = Prestige.recalculateAll({ firm, author: 'Nightly prestige' }); if (r?.ok !== false) prestigeDone.set(firm, day); console.log('  Prestige recalculated for ' + firm + ': ' + (r?.retailerCount ?? '?') + ' shops'); }
    catch (e) { console.warn('  Prestige nightly run for ' + firm + ' waits: ' + (e?.message || e)); }
    return; 
  }
}
setInterval(labelled('prestige', prestigeNightly), 10 * 60 * 1000).unref();
app.post('/api/retailer-prestige/recalculate', requirePerm('manageTierRules'), wrap((req) => Prestige.recalculateAll({ firm: req.body?.firm, author: req.user?.name })));
app.post('/api/retailer-prestige/retailers/:id/recalculate', requirePerm('manageTierRules'), wrap((req) => {
  const dec = Retailer.decodeRetailerId(req.params.id);
  if (!dec) return { ok: false, error: 'bad retailer id' };
  return Prestige.recalculateOne({ firm: dec.firm, retailerLedgerName: dec.ledgerName, author: req.user?.name });
}));
app.get('/api/retailer-prestige/overrides', requirePerm('manageTierRules'), wrap((req) => ({ rows: PrestigeOverrides.listOverrides(req.query.firm, { status: req.query.status }) })));
app.post('/api/retailer-prestige/retailers/:id/override', requirePerm('manageTierRules'), wrap((req) => {
  const dec = Retailer.decodeRetailerId(req.params.id);
  if (!dec) return { ok: false, error: 'bad retailer id' };
  return PrestigeOverrides.createOverride({
    firm: dec.firm, ruleScope: req.body?.ruleScope || dec.firm, retailerLedgerName: dec.ledgerName, overrideTierKey: req.body?.overrideTierKey,
    reason: req.body?.reason, note: req.body?.note, startDate: req.body?.startDate, expiryDate: req.body?.expiryDate, approvedBy: req.user?.name,
  });
}));
app.post('/api/retailer-prestige/overrides/:overrideId/revoke', requirePerm('manageTierRules'), wrap((req) => PrestigeOverrides.revokeOverride(Number(req.params.overrideId), { revokedBy: req.user?.name, reason: req.body?.reason })));
app.get('/api/retailer-prestige/dashboard', wrap((req) => Prestige.getDashboard(req.query.firm)));
app.get('/api/retailer-prestige/movement', wrap((req) => ({ rows: Prestige.listMovementHistory(req.query.firm, req.query.ruleScope, req.query.retailerLedgerName, req.query.limit ? Number(req.query.limit) : undefined) })));
app.post('/api/retailer-prestige/tiers', requirePerm('manageTierRules'), wrap((req) => Prestige.upsertTierDefinition({ ...req.body, createdBy: req.user?.name, author: req.user?.name })));
app.get('/api/retailer-prestige/tiers/history', requireAnyPerm('viewFormulaCalculationDetails', 'manageTierRules'), wrap((req) => Prestige.listTierDefinitionsHistory(req.query.firm, req.query.limit ? Number(req.query.limit) : undefined)));
app.post('/api/retailer-prestige/tiers/rollback', requireAnyPerm('rollbackFormulaVersions', 'manageTierRules'), wrap((req) => Prestige.rollbackTierDefinitions(req.body.firm, Number(req.body.versionId), req.user?.name)));
app.post('/api/retailer-prestige/tiers/preview', requireAnyPerm('viewFormulaCalculationDetails', 'manageTierRules'), wrap((req) => Prestige.previewTierDefinitions({ firm: req.body.firm, draftTiers: req.body.draftTiers || [], limit: req.body.limit })));
app.get('/api/retailer-prestige/score-components', requireAnyPerm('viewFormulaScores', 'manageTierRules'), wrap((req) => ({ rows: Prestige.listScoreComponents(req.query.firm) })));
app.post('/api/retailer-prestige/score-components', requireAnyPerm('publishFormulas', 'manageTierRules'), wrap((req) => Prestige.upsertScoreComponent({ ...req.body, author: req.user?.name })));
app.get('/api/retailer-prestige/score-components/history', requireAnyPerm('viewFormulaCalculationDetails', 'manageTierRules'), wrap((req) => Prestige.listScoreComponentsHistory(req.query.firm, req.query.limit ? Number(req.query.limit) : undefined)));
app.post('/api/retailer-prestige/score-components/rollback', requireAnyPerm('rollbackFormulaVersions', 'manageTierRules'), wrap((req) => Prestige.rollbackScoreComponents(req.body.firm, Number(req.body.versionId), req.user?.name)));
app.post('/api/retailer-prestige/score-components/preview', requireAnyPerm('viewFormulaCalculationDetails', 'manageTierRules'), wrap((req) => Prestige.previewScoreComponents({ firm: req.body.firm, draftComponents: req.body.draftComponents || [], limit: req.body.limit })));
app.get('/api/retailer-prestige/benefits', wrap(() => ({ rows: Prestige.listBenefits() })));
app.post('/api/retailer-prestige/benefits', requirePerm('manageTierRules'), wrap((req) => Prestige.upsertBenefit(req.body)));

app.get('/api/formulas/:system/active', requireAnyPerm('viewFormulaScores', 'manageCreditControl', 'manageTierRules'), wrap((req) => FormulaLifecycle.getActive({ system: req.params.system, scope: req.query.scope })));
app.get('/api/formulas/:system/draft', requireAnyPerm('editDraftFormulas', 'manageCreditControl', 'manageTierRules'), wrap((req) => FormulaLifecycle.getDraft({ system: req.params.system, scope: req.query.scope })));
app.post('/api/formulas/:system/draft', requireAnyPerm('editDraftFormulas', 'manageCreditControl', 'manageTierRules'), wrap((req) => FormulaLifecycle.saveDraft({ system: req.params.system, scope: req.body?.scope, payload: req.body?.payload, author: req.user?.name, note: req.body?.note })));
app.delete('/api/formulas/:system/draft', requireAnyPerm('editDraftFormulas', 'manageCreditControl', 'manageTierRules'), wrap((req) => FormulaLifecycle.discardDraft({ system: req.params.system, scope: req.query.scope, author: req.user?.name })));
app.post('/api/formulas/:system/preview', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl', 'manageTierRules'), wrap((req) => FormulaLifecycle.preview({ system: req.params.system, scope: req.body?.scope, payload: req.body?.payload })));
app.post('/api/formulas/:system/publish', requireAnyPerm('publishFormulas', 'manageCreditControl', 'manageTierRules'), wrap((req) => FormulaLifecycle.publish({ system: req.params.system, scope: req.body?.scope, payload: req.body?.payload, author: req.user?.name, note: req.body?.note })));
app.post('/api/formulas/:system/rollback', requireAnyPerm('rollbackFormulaVersions', 'manageCreditControl', 'manageTierRules'), wrap((req) => FormulaLifecycle.rollback({ system: req.params.system, scope: req.body?.scope, versionId: req.body?.versionId, author: req.user?.name, part: req.body?.part })));
app.get('/api/formulas/:system/history', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl', 'manageTierRules'), wrap((req) => FormulaLifecycle.listHistory({ system: req.params.system, scope: req.query.scope, limit: req.query.limit ? Number(req.query.limit) : undefined, part: req.query.part })));

const DISPUTE_UPLOAD_DIR = path.join(DATA_ROOT, 'uploads/account-confirmation-disputes');
mkdirSync(DISPUTE_UPLOAD_DIR, { recursive: true });
const disputeUpload = uploader({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, DISPUTE_UPLOAD_DIR),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${path.extname(file.originalname).slice(0, 10)}`),
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];
    cb(null, allowed.includes(file.mimetype));
  },
});

app.get('/api/account-confirmation/settings', requirePerm('manageAccountConfirmation'), wrap(() => AcctConfirm.getSettings()));
app.post('/api/account-confirmation/settings', requirePerm('manageAccountConfirmation'), wrap((req) => AcctConfirm.saveSettings(req.body || {})));
app.post('/api/account-confirmation/otp/provider-test', requirePerm('manageAccountConfirmation'), async (req, res) => {
  try {
    const phone = String(req.body?.phone || '').trim();
    if (!phone) return res.status(400).json({ ok: false, error: 'phone is required' });
    const result = await OtpService.testOtpProvider(phone);
    Iam.audit({ userId: req.user?.id, userName: req.user?.name, role: req.user?.role, module: 'Account Confirmation', action: 'OTP provider test', after: { channel: result.channel, status: result.status } });
    res.json(result);
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/account-confirmation/public-url/test', requirePerm('manageAccountConfirmation'), async (req, res) => {
  try {
    const result = await PublicUrlValidation.testPublicAppUrlReachability(req.body?.url);
    res.json(result);
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/account-confirmation/snapshots', requirePerm('manageAccountConfirmation'), wrap((req) => ({
  rows: AcctSnapshot.listSnapshotsForRetailer(req.query.firm, req.query.retailerLedgerName),
})));
app.get('/api/account-confirmation/retailers/:id/snapshots', requirePerm('viewAccountConfirmation'), wrap((req) => {
  const decoded = Retailer.decodeRetailerId(req.params.id);
  if (!decoded) return { rows: [] };
  return { rows: AcctSnapshot.listSnapshotsForRetailer(decoded.firm, decoded.ledgerName) };
}));
app.get('/api/account-confirmation/snapshots/:id', requirePerm('manageAccountConfirmation'), wrap((req) => {
  const snap = AcctSnapshot.getSnapshotWithEntries(Number(req.params.id));
  if (!snap) return { ok: false, error: 'Snapshot not found' };
  return snap;
}));
app.get('/api/account-confirmation/snapshots/:id/pdf', requirePerm('manageAccountConfirmation'), (req, res) => {
  try {
    const snap = AcctConfirm.getSnapshot(Number(req.params.id));
    if (!snap || !snap.pdf_path) return res.status(404).json({ error: 'Statement PDF not found' });
    return res.download(snap.pdf_path, `${snap.statement_number}.pdf`);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: String(error.message || error) });
  }
});
app.post('/api/account-confirmation/snapshots/generate', requirePerm('manageAccountConfirmation'), async (req, res) => {
  try {
    const result = await AcctSnapshot.generateSnapshot({ ...req.body, generatedBy: req.user?.name });
    if (!result.ok) return res.status(400).json(result);
    return res.json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: String(error.message || error) });
  }
});
app.get('/api/account-confirmation/retailers/:id/phone', requirePerm('manageAccountConfirmation'), wrap((req) => {
  const decoded = Retailer.decodeRetailerId(req.params.id);
  if (!decoded) return { ok: false, error: 'Invalid retailer id' };
  return resolveRetailerPhone(decoded.firm, decoded.ledgerName);
}));
app.get('/api/account-confirmation/requests', requirePerm('viewAccountConfirmation'), wrap((req) => ({
  rows: AcctPortal.listRequestsForRetailer(req.query.firm, req.query.retailerLedgerName),
})));
app.get('/api/account-confirmation/requests/latest-per-retailer', requirePerm('viewAccountConfirmation'), wrap((req) => ({
  rows: AcctDashboard.listDashboardRequests({ firm: req.query.firm, user: req.user }),
})));
app.get('/api/account-confirmation/salesmen', requirePerm('viewAccountConfirmation'), wrap((req) => ({
  rows: AcctDashboard.listSalesmenForFirm(req.query.firm, req.user),
})));
app.get('/api/account-confirmation/requests/:id/relay-code', requirePerm('manageAccountConfirmation'), wrap((req) => {
  const request = AcctConfirm.getRequest(Number(req.params.id));
  if (!request) return { ok: false, error: 'Request not found' };
  const relay = OtpService.getManualRelayCode(request.id, request.phone_normalized);
  return { ok: true, relay };
}));
app.get('/api/account-confirmation/requests/:id', requirePerm('manageAccountConfirmation'), wrap((req) => {
  const request = AcctConfirm.getRequest(Number(req.params.id));
  if (!request) return { ok: false, error: 'Request not found' };
  const acceptances = AcctConfirm.listAcceptancesForRequest(request.id);
  const disputes = AcctConfirm.listDisputes({}).filter((d) => d.request_id === request.id)
    .map((d) => ({ ...d, items: AcctConfirm.listDisputeItems(d.id) }));
  return { ok: true, request, acceptances, disputes };
}));
app.get('/api/account-confirmation/terms', requirePerm('manageAccountConfirmation'), wrap(() => ({ rows: AcctConfirm.listTerms() })));
app.post('/api/account-confirmation/terms', requirePerm('manageAccountConfirmation'), wrap((req) => {
  const content = String(req.body?.content || '');
  if (!content.trim()) return { ok: false, error: 'Terms content is required.' };
  const contentHash = crypto.createHash('sha256').update(content, 'utf-8').digest('hex');
  const id = AcctConfirm.createTerms({
    title: req.body.title || 'Account Balance Confirmation — Terms of Confirmation',
    version: req.body.version, language: req.body.language || 'en', content, contentHash,
    effectiveDate: req.body.effectiveDate, expiryDate: req.body.expiryDate,
    approvedBy: req.body.approvedBy, legalReviewStatus: req.body.legalReviewStatus || 'unreviewed', active: req.body.active !== false,
  });
  return { ok: true, id };
}));

app.get('/api/account-confirmation/disputes', requirePerm('manageAccountConfirmation'), wrap((req) => ({
  rows: AcctConfirm.listDisputes({ firm: req.query.firm, status: req.query.status }),
})));
app.get('/api/account-confirmation/disputes/:id', requirePerm('manageAccountConfirmation'), wrap((req) => {
  const dispute = AcctConfirm.getDispute(Number(req.params.id));
  if (!dispute) return { ok: false, error: 'Dispute not found' };
  const items = AcctConfirm.listDisputeItems(dispute.id);
  const attachments = AcctConfirm.listAttachments(dispute.id);
  const request = AcctConfirm.getRequest(dispute.request_id);
  return { ok: true, dispute, items, attachments, request };
}));
app.post('/api/account-confirmation/disputes/:id/attachments', requirePerm('manageAccountConfirmation'), disputeUpload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, error: 'A file (JPEG/PNG/WebP/HEIC/PDF, max 20MB) is required.' });
  const result = DisputeAttachments.attachAsStaff({ disputeId: req.params.id, disputeItemId: req.body?.disputeItemId, file: req.file, uploadedBy: req.user?.name });
  return res.status(result.ok ? 200 : 400).json(result);
});
app.get('/api/account-confirmation/attachments/:id/download', requirePerm('manageAccountConfirmation'), (req, res) => {
  const result = DisputeAttachments.getAttachmentForStaffDownload(req.params.id);
  if (!result.ok) return res.status(404).json({ error: result.error });
  return res.download(result.attachment.stored_path, result.attachment.original_file_name || 'attachment');
});

app.post('/api/account-confirmation/disputes/:id/resolve', requirePerm('manageAccountConfirmation'), wrap((req) => Reconciliation.resolveDispute({
  disputeId: req.params.id, decision: req.body?.decision, note: req.body?.note, performedBy: req.user?.name,
})));
app.get('/api/account-confirmation/reconciliation/queue', requirePerm('manageAccountConfirmation'), wrap((req) => ({
  rows: Reconciliation.getDisputeQueue({ firm: req.query.firm, status: req.query.status }),
})));

app.get('/api/account-confirmation/evidence/chain', requirePerm('manageAccountConfirmation'), wrap((req) => EvidenceVault.verifyChain(req.query.requestId || undefined)));
app.get('/api/account-confirmation/evidence/snapshot/:id', requirePerm('manageAccountConfirmation'), wrap((req) => EvidenceVault.verifySnapshot(req.params.id)));
app.get('/api/account-confirmation/evidence/bundle/:requestId', requirePerm('manageAccountConfirmation'), wrap((req) => EvidenceVault.getEvidenceBundle(req.params.requestId)));

app.post('/api/account-confirmation/campaigns/preview', requirePerm('manageAccountConfirmation'), wrap((req) => CampaignEngine.previewCampaign({ firm: req.body?.firm, filter: req.body?.filter || {} })));
app.post('/api/account-confirmation/campaigns', requirePerm('manageAccountConfirmation'), wrap((req) => CampaignEngine.createCampaign({
  name: req.body?.name, firm: req.body?.firm, cutoffDate: req.body?.cutoffDate, filter: req.body?.filter || {},
  channel: req.body?.channel, reminderSchedule: req.body?.reminderSchedule, expiryDate: req.body?.expiryDate, owner: req.body?.owner, createdBy: req.user?.name,
})));
app.get('/api/account-confirmation/campaigns', requirePerm('manageAccountConfirmation'), wrap((req) => ({ rows: CampaignEngine.listCampaigns(req.query.firm) })));
app.get('/api/account-confirmation/campaigns/:id', requirePerm('manageAccountConfirmation'), wrap((req) => CampaignEngine.getCampaignDetail(Number(req.params.id))));
app.post('/api/account-confirmation/campaigns/:id/launch', requirePerm('manageAccountConfirmation'), async (req, res) => {
  try {
    const result = await CampaignEngine.launchCampaign({ campaignId: Number(req.params.id), performedBy: req.user?.name });
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ ok: false, error: String(error.message || error) });
  }
});
app.post('/api/account-confirmation/campaigns/:id/reminders/run', requirePerm('manageAccountConfirmation'), async (req, res) => {
  try {
    const result = await CampaignEngine.runDueReminders({ campaignId: Number(req.params.id), performedBy: req.user?.name });
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ ok: false, error: String(error.message || error) });
  }
});
app.post('/api/account-confirmation/reminders/run', requirePerm('manageAccountConfirmation'), async (req, res) => {
  try {
    const result = await CampaignEngine.runDueReminders({ firm: req.body?.firm, performedBy: req.user?.name });
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ ok: false, error: String(error.message || error) });
  }
});
app.post('/api/account-confirmation/snapshots/:id/invite', requirePerm('manageAccountConfirmation'), wrap((req) => {
  const snapshot = AcctConfirm.getSnapshot(Number(req.params.id));
  if (!snapshot) return { ok: false, error: 'Snapshot not found' };
  return AcctPortal.createInvitation({
    firm: snapshot.firm, retailerLedgerName: snapshot.retailer_ledger_name, snapshotId: snapshot.id,
    createdBy: req.user?.name, channel: req.body?.channel || 'manual',
  });
}));
app.post('/api/account-confirmation/requests/:id/reissue', requirePerm('manageAccountConfirmation'), wrap((req) => AcctPortal.reissueInvitationToken(Number(req.params.id), req.user?.name)));
app.post('/api/account-confirmation/requests/:id/expire', requirePerm('manageAccountConfirmation'), wrap((req) => AcctPortal.expireInvitation(Number(req.params.id), req.user?.name)));

app.get('/api/public/account-confirmation/invitation', (req, res) => {
  const result = AcctPortal.getInvitationSummary(String(req.query.token || ''));
  return res.status(result.ok ? 200 : 404).json(result);
});
app.get('/api/public/account-confirmation/privacy-notice', (req, res) => {
  return res.json({ ok: true, ...getPrivacyNotice() });
});
app.post('/api/public/account-confirmation/otp/request', async (req, res) => {
  try {
    const result = await AcctPortal.startOtp(String(req.body?.token || ''), RateLimit.clientIp(req));
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: String(error.message || error) });
  }
});
app.post('/api/public/account-confirmation/otp/verify', async (req, res) => {
  const { token, challengeId, code } = req.body || {};
  const result = await AcctPortal.verifyOtpAndCreateSession(String(token || ''), Number(challengeId), String(code || ''), RateLimit.clientIp(req), req.headers['user-agent'] || null);
  return res.status(result.ok ? 200 : 400).json(result);
});
app.get('/api/public/account-confirmation/statement', (req, res) => {
  const header = req.headers.authorization || '';
  const sessionToken = header.startsWith('Bearer ') ? header.slice(7) : '';
  const result = AcctPortal.getStatementForSession(sessionToken);
  return res.status(result.ok ? 200 : 401).json(result);
});
function bearerToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}
app.get('/api/public/account-confirmation/terms', (req, res) => {
  const result = ConfirmationService.getTermsForSession(bearerToken(req));
  return res.status(result.ok ? 200 : 401).json(result);
});
app.post('/api/public/account-confirmation/confirm/full', (req, res) => {
  const result = ConfirmationService.submitFullConfirmation(bearerToken(req), req.body || {}, { ipAddress: RateLimit.clientIp(req), userAgent: req.headers['user-agent'] || null });
  return res.status(result.ok ? 200 : 400).json(result);
});
app.post('/api/public/account-confirmation/confirm/partial', (req, res) => {
  const result = ConfirmationService.submitPartialConfirmation(bearerToken(req), req.body || {}, { ipAddress: RateLimit.clientIp(req), userAgent: req.headers['user-agent'] || null });
  return res.status(result.ok ? 200 : 400).json(result);
});
app.post('/api/public/account-confirmation/disputes/:disputeId/attachments', disputeUpload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, error: 'A file (JPEG/PNG/WebP/HEIC/PDF, max 20MB) is required.' });
  const result = DisputeAttachments.attachAsRetailer({ sessionToken: bearerToken(req), disputeId: req.params.disputeId, disputeItemId: req.body?.disputeItemId, file: req.file });
  return res.status(result.ok ? 200 : 400).json(result);
});
app.get('/api/public/account-confirmation/attachments/:id', (req, res) => {
  const result = DisputeAttachments.getAttachmentForRetailerDownload(bearerToken(req), req.params.id);
  if (!result.ok) return res.status(404).json({ error: result.error });
  return res.download(result.attachment.stored_path, result.attachment.original_file_name || 'attachment');
});
app.post('/api/public/account-confirmation/phone/otp/request', async (req, res) => {
  try {
    const result = await AcctPortal.startPhoneOtp(String(req.body?.phone || ''), RateLimit.clientIp(req));
    return res.status(result.ok ? 200 : 400).json(result);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: String(error.message || error) });
  }
});
app.post('/api/public/account-confirmation/phone/otp/verify', async (req, res) => {
  const { phone, challengeId, code } = req.body || {};
  const result = await AcctPortal.verifyPhoneOtp(String(phone || ''), Number(challengeId), String(code || ''));
  return res.status(result.ok ? 200 : 400).json(result);
});
app.get('/api/public/account-confirmation/phone/requests', (req, res) => {
  const result = AcctPortal.listRequestsForVerifiedPhone(String(req.query.phone || ''), Number(req.query.challengeId));
  return res.status(result.ok ? 200 : 401).json(result);
});
app.post('/api/public/account-confirmation/phone/select', (req, res) => {
  const { phone, challengeId, requestId } = req.body || {};
  const result = AcctPortal.selectPhoneRequest(String(phone || ''), Number(challengeId), Number(requestId), RateLimit.clientIp(req), req.headers['user-agent'] || null);
  return res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/dispatch/pending-bills/hold', requirePerm('manageCreditControl'), wrap((req) => needsFields(req, { firm: 'the company', externalKey: 'the bill', reason: 'a reason' }) && BillHolds.holdBill({ firm: req.body.firm, externalKey: req.body.externalKey, voucherNumber: req.body.voucherNumber, party: req.body.party, reason: req.body.reason, author: req.user.name })));
app.post('/api/dispatch/bills/mark', requirePerm('manageDispatch'), wrap((req) => hideMoneyFromDispatcher(req, orBad(BillFlow.markBill(resolveWarehouses(req.body.firm || '__combined__'), { key: String(req.body.key || '').trim(), sent: req.body.sent === true, packed: req.body.packed === true, reasonCode: req.body.reasonCode, note: req.body.note, vehicleNumber: req.body.vehicleNumber, transporterName: req.body.transporterName, station: req.body.station, city: req.body.city, lrNumber: req.body.lrNumber, nag: req.body.nag, freightAmount: req.body.freightAmount, freightPayer: req.body.freightPayer, overrideReason: req.body.overrideReason, role: req.user.role, author: req.user.name })))));
app.post('/api/dispatch/bills/mark/undo', requirePerm('manageDispatch'), wrap((req) => hideMoneyFromDispatcher(req, orBad(BillFlow.undoMark(resolveWarehouses(req.body.firm || '__combined__'), { key: String(req.body.key || '').trim(), author: req.user.name })))));
app.post('/api/dispatch/pending-bills/release', requirePerm('manageCreditControl'), wrap((req) => needsFields(req, { firm: 'the company', externalKey: 'the bill' }) && BillHolds.releaseBill({ firm: req.body.firm, externalKey: req.body.externalKey, author: req.user.name, note: req.body.note })));
app.get('/api/dispatch/bills/delivered', wrap((req) => BillDelivered.deliveredKeys(firmWhs(req))));
app.post('/api/dispatch/bills/delivered', requirePerm('manageDispatch'), wrap((req) => BillDelivered.markBillDelivered(resolveWarehouses(req.body.firm || '__combined__'), { key: req.body.key, overrideReason: req.body.overrideReason, role: req.user.role, author: req.user.name })));
app.post('/api/sales-targets', requirePerm('manageTargets'), wrap((req) => { const wrong = SalesTargets.targetNameProblem(req.body || {}); if (wrong) refuse(400, wrong); return SalesTargets.createTarget({ firm: req.body.firm, scopeType: req.body.scopeType, scopeValue: req.body.scopeValue, metric: req.body.metric, periodStart: req.body.periodStart, periodEnd: req.body.periodEnd, targetAmount: req.body.targetAmount, countStage: req.body.countStage, note: req.body.note, setBy: req.user.name }); }));
app.get('/api/sales-targets/excel', requirePerm('manageTargets'), async (req, res, next) => {
  try { const { buffer, filename } = await SalesTargetsExcel.exportMonthly({ fy: Number(req.query.fy) || undefined }); res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); res.setHeader('Content-Disposition', `attachment; filename="${filename}"`); res.end(buffer); } catch (e) { next(e); }
});
app.post('/api/sales-targets/excel/import', requirePerm('manageTargets'), async (req, res, next) => {
  try { const b64 = String(req.body?.fileBase64 || ''); if (!b64) return res.status(400).json({ ok: false, error: 'Choose the Excel file.' }); res.json(await SalesTargetsExcel.importMonthly({ buffer: Buffer.from(b64, 'base64'), fy: Number(req.body?.fy) || undefined, apply: req.body?.apply === true, keys: Array.isArray(req.body?.keys) ? req.body.keys : null, author: req.user.name })); } catch (e) { res.status(400).json({ ok: false, error: String(e?.message || e) }); }
});
app.post('/api/sales-targets/sync-tally-ledger', requirePerm('manageTargets'), wrap((req) => SalesTargets.syncTallyLedgerEvents({ firm: req.body?.firm })));
app.post('/api/sales-targets/ledger-events/:eventId/replacement-link', requirePerm('manageTargets'), wrap((req) => SalesTargets.linkReplacementReference(Number(req.params.eventId), { replacementReference: req.body?.replacementReference, author: req.user.name })));
app.post('/api/sales-targets/:id', requirePerm('manageTargets'), wrap((req) => { const wrong = SalesTargets.targetEditProblem(Number(req.params.id), req.body || {}); if (wrong) refuse(400, wrong); return SalesTargets.updateTarget(Number(req.params.id), { ...req.body, author: req.user.name }); }));
app.post('/api/sales-targets/:id/delete', requirePerm('manageTargets'), wrap((req) => SalesTargets.deleteTarget(Number(req.params.id), { author: req.user.name })));
function ownTargetGate(req, res, next) {
  const keep = keepOwnRows(req);
  if (!keep) return next();
  let row = null;
  try { row = SalesTargets.targetScopeRow(Number(req.params.id)); } catch { row = null; }
  if (!row || !keep([row]).length) return res.status(404).json({ ok: false, error: 'target not found' });
  return next();
}
app.get('/api/sales-targets/:id/drilldown', ownTargetGate, wrap((req) => SalesTargets.getTargetDrilldown(Number(req.params.id))));
app.get('/api/sales-targets/:id/reconcile', requirePerm('manageTargets'), wrap((req) => SalesTargets.reconcileTargetLedger(Number(req.params.id), { apply: false })));
app.post('/api/sales-targets/:id/reconcile', requirePerm('manageTargets'), wrap((req) => SalesTargets.reconcileTargetLedger(Number(req.params.id), { apply: true, author: req.user.name })));
app.get('/api/sales-targets/:id/ledger-drilldown', ownTargetGate, wrap((req) => SalesTargets.getTargetLedgerDrilldown(Number(req.params.id), {
  eventType: req.query.eventType, dateFrom: req.query.dateFrom, dateTo: req.query.dateTo,
  party: req.query.party, product: req.query.product, city: req.query.city, salesman: req.query.salesman,
})));
app.get('/api/sales-targets/closed-periods', requirePerm('manageTargets'), wrap((req) => SalesTargets.listClosedPeriods(req.query.firm)));
app.post('/api/sales-targets/periods/close', requirePerm('manageTargets'), wrap((req) => SalesTargets.closeTargetPeriod({ firm: req.body.firm, scopeType: req.body.scopeType, scopeValue: req.body.scopeValue, periodStart: req.body.periodStart, periodEnd: req.body.periodEnd, closedBy: req.user.name, reason: req.body.reason })));
app.post('/api/sales-targets/periods/reopen', requirePerm('manageTargets'), wrap((req) => SalesTargets.reopenTargetPeriod({ firm: req.body.firm, scopeType: req.body.scopeType, scopeValue: req.body.scopeValue, periodStart: req.body.periodStart, periodEnd: req.body.periodEnd })));

function scopeProductTasksToUser(rows, user) {
  if (!user || user.role === 'Admin') return rows;
  const visibleIds = Perm.visibleSalesmanUserIds(user);
  if (visibleIds === null) return rows;
  return rows.filter((t) => t.assigned_to_user_id && visibleIds.includes(t.assigned_to_user_id));
}
app.get('/api/product-tasks', wrap((req) => {
  ProductTasks.refreshActiveTasks(req.query.firm);
  let rows = ProductTasks.listProductTasks({ firm: req.query.firm, status: req.query.status, assignedToUserId: req.query.assignedToUserId ? Number(req.query.assignedToUserId) : undefined });
  rows = scopeProductTasksToUser(rows, req.user);
  return { rows };
}));
app.get('/api/product-tasks/categories', wrap((req) => ({ rows: ProductTasks.listCategories(req.query.firm) })));
function taskTeamOf(user) { const ids = user && user.role !== 'Admin' ? Perm.visibleSalesmanUserIds(user) : null; return ids === null ? null : new Set(ids.map(Number)); }
app.get('/api/product-tasks/assignees', requirePerm('manageProductTasks'), wrap((req) => { const team = taskTeamOf(req.user); const users = Iam.listUsers().filter((u) => u.active && (u.role === 'Salesman' || u.role === 'Senior Salesman') && (!team || team.has(Number(u.id)))); const login = new Map(users.map((u) => [Number(u.id), u.username || u.login || ''])); return { rows: People.pickerRows(users).map((row) => ({ ...row, login: login.get(Number(row.id)) || '' })) }; }));
app.get('/api/product-tasks/:id', wrap((req) => {
  const task = ProductTasks.getProductTask(Number(req.params.id));
  if (!task) return { error: 'task not found' };
  return { task, progress: ProductTasks.computeProgress(task) };
}));
const FIELD_ROLES = ['Admin', 'Salesman', 'Senior Salesman'];
const fieldRole = (req, res, next) => (req.user && FIELD_ROLES.includes(req.user.role) ? next() : res.status(403).json({ error: 'Not permitted' }));
app.post('/api/field-competitor', requireAuth, fieldRole, wrap((req) => FieldCompetitor.createReport(req.body || {}, { id: req.user.id, name: req.user.name })));
app.get('/api/field-competitor', requireAuth, fieldRole, wrap((req) => ({ rows: FieldCompetitor.listReports({ since: req.query.since, salesmanUserId: req.user.role === 'Admin' ? req.query.salesmanUserId : req.user.id }) })));
app.get('/api/field-competitor/:id/photo', requireAuth, fieldRole, (req, res) => {
  const p = FieldCompetitor.photo(req.params.id);
  if (!p || (req.user.role !== 'Admin' && p.salesmanUserId !== req.user.id)) return res.status(404).json({ error: 'No photo.' });
  res.setHeader('Content-Type', p.mime); res.setHeader('Cache-Control', 'private, max-age=86400'); res.sendFile(p.file);
});
app.get('/api/product-link', requirePerm('managePricing'), async (req, res) => { try { res.json(await ProductLink.buildLinks()); } catch (e) { res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/product-link/sources', requirePerm('managePricing'), wrap((req) => ProductLink.saveSources(req.body)));
app.get('/api/review-card/link', requireAuth, wrap(() => ({ url: loadSettings().googleReviewUrl || '' })));
app.post('/api/review-card/link', requirePerm('manageUsers'), wrap((req) => {
  const url = String(req.body?.url || '').trim();
  if (url && !/^https:\/\/[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(url)) return { ok: false, error: 'Paste the https:// review link from Google Business.' };
  saveSettings({ googleReviewUrl: url });
  return { ok: true, url };
}));
app.get('/api/product-tasks-goals', wrap(() => ({ goals: ProductTasks.GOALS })));
app.get('/api/product-tasks-ranges', requirePerm('manageProductTasks'), wrap((req) => {
  const seen = new Map();
  const linked = req.query.firm ? ProductTasks.priceBookIdsForFirm(PriceBookStore.listLinks(), req.query.firm) : null;
  for (const p of PriceBookStore.listProducts()) { if (linked && !linked.has(p.id)) continue; const k = `${p.sheet}\u001f${p.section}`; seen.set(k, (seen.get(k) || 0) + 1); }
  return { rows: [...seen.entries()].map(([k, n]) => { const [sheet, section] = k.split('\u001f'); return { sheet, section, products: n }; }) };
}));
app.get('/api/product-tasks-items', requirePerm('manageProductTasks'), wrap((req) => ({ rows: PriceBookEngine.searchTallyItems(String(req.query.q || ''), 30) })));
app.get('/api/product-tasks/:id/suggestions', wrap((req) => {
  const task = ProductTasks.getProductTask(Number(req.params.id));
  if (!task || !scopeProductTasksToUser([task], req.user).length) return { error: 'task not found' };
  return ProductTasks.taskSuggestions(task.id);
}));
const canConfirmRetailers = (req, res, next) => (req.user && (req.user.role === 'Admin' || req.user.role === 'Accountant') ? next() : res.status(403).json({ error: 'Only an accountant or the owner confirms new retailers.' }));
app.get('/api/product-tasks-confirmations', canConfirmRetailers, wrap((req) => ({ rows: ProductTasks.listConfirmations({ status: req.query.status || undefined, taskId: req.query.taskId ? Number(req.query.taskId) : undefined }) })));
app.post('/api/product-tasks/:id/confirm', canConfirmRetailers, wrap((req) => ProductTasks.decideConfirmation({ taskId: Number(req.params.id), party: req.body.party, status: req.body.status, note: req.body.note, author: req.user.name })));
app.post('/api/product-tasks', requirePerm('manageProductTasks'), wrap((req) => {
  const team = taskTeamOf(req.user);
  if (team) {
    const asked = Array.isArray(req.body.assignees) ? req.body.assignees.map((a) => Number(a?.id ?? a)) : [Number(req.body.assignedToUserId)];
    if (asked.some((id) => !team.has(id))) return { ok: false, error: 'You can give tasks only to your own team.' };
  }
  return Array.isArray(req.body.assignees)
    ? ProductTasks.createTaskForMany({ ...req.body, createdBy: req.user.name })
    : ProductTasks.createProductTask({ ...req.body, createdBy: req.user.name });
}));
app.post('/api/product-tasks/:id/cancel', requirePerm('manageProductTasks'), wrap((req) => {
  const team = taskTeamOf(req.user), task = team ? ProductTasks.getProductTask(Number(req.params.id)) : null;
  if (task && !team.has(Number(task.assigned_to_user_id ?? task.assignedToUserId))) refuse(403, 'This task belongs to another team.');
  return ProductTasks.cancelProductTask(Number(req.params.id), { author: req.user.name, reason: req.body.reason });
}));
app.get('/api/product-tasks-audit-log', requirePerm('manageProductTasks'), wrap(() => ({ rows: ProductTasks.listAudit() })));

function resolvePointsUserId(req) {
  const requested = req.query.userId ? Number(req.query.userId) : null;
  if (!requested || requested === req.user.id) return req.user.id;
  const visibleIds = Perm.visibleSalesmanUserIds(req.user);
  if (visibleIds === null || visibleIds.includes(requested)) return requested;
  return req.user.id;
}
app.get('/api/points/balance', wrap((req) => ({ userId: resolvePointsUserId(req), balance: Points.balanceWithFreshPoints(resolvePointsUserId(req), { firm: req.query.firm }) })));
app.get('/api/points/ledger', wrap((req) => ({ rows: Points.ledgerWithFreshPoints({ userId: resolvePointsUserId(req), firm: req.query.firm }) })));
app.get('/api/points/balances', requirePerm('manageProductTasks'), wrap((req) => {
  const board = new Map(Points.getLeaderboard({ limit: 500 }).map((r) => [r.userId, r]));
  return { rows: Iam.listUsers().filter((u) => u.active && (u.role === 'Salesman' || u.role === 'Senior Salesman')).map((u) => ({ userId: u.id, name: u.name, role: u.role, balance: board.get(u.id)?.pointsBalance || 0, earned: board.get(u.id)?.pointsEarned || 0 })).sort((a, b) => b.balance - a.balance) };
}));
app.post('/api/points/adjust', requirePerm('manageProductTasks'), wrap((req) => {
  const userId = Number(req.body?.userId), team = taskTeamOf(req.user);
  if (req.user.role !== 'Admin' && userId === Number(req.user.id)) refuse(403, 'You cannot change your own points.');
  if (team && !team.has(userId)) refuse(403, 'You can change points only for your own team.');
  return orStatus(Points.adjustPoints({ userId, points: req.body?.points, reason: req.body?.reason, firm: req.body?.firm && req.body.firm !== '__combined__' ? req.body.firm : null, sourceId: crypto.randomUUID(), author: req.user?.name }));
}));
app.post('/api/points/:entryId/undo', requirePerm('manageProductTasks'), wrap((req) => {
  const team = taskTeamOf(req.user), entry = Points.getEntry(Number(req.params.entryId));
  if (entry && req.user.role !== 'Admin' && (Number(entry.user_id) === Number(req.user.id) || (team && !team.has(Number(entry.user_id))))) refuse(403, 'You can undo points only for your own team, not for yourself.');
  return orStatus(Points.undoEntry(Number(req.params.entryId), { reason: String(req.body?.reason || 'Undone by the office'), author: req.user?.name }));
}));
app.get('/api/points/leaderboard', wrap((req) => ({ rows: Points.leaderboardWithFreshPoints({ firm: req.query.firm, periodStart: req.query.periodStart, periodEnd: req.query.periodEnd }) })));

app.get('/api/gifts', wrap((req) => {
  const privileged = req.user.role === 'Admin' || Perm.can(req.user, 'manageGifts');
  return { rows: Gifts.listGifts({ firm: req.query.firm, activeOnly: !privileged || req.query.activeOnly !== '0' }) };
}));
app.post('/api/gifts', requirePerm('manageGifts'), wrap((req) => orStatus(Gifts.createGift({ ...req.body, createdBy: req.user.name }))));
app.post('/api/gifts/:id', requirePerm('manageGifts'), wrap((req) => orStatus(Gifts.updateGift(Number(req.params.id), req.body || {}))));
app.post('/api/gifts/:id/redeem', wrap((req) => orStatus(Gifts.requestRedemption({ giftId: Number(req.params.id), userId: req.user.id, firm: req.body.firm, chosenItemName: req.body.chosenItemName, note: req.body.note }))));
app.get('/api/gift-redemptions', wrap((req) => {
  const privileged = req.user.role === 'Admin' || Perm.can(req.user, 'manageGifts');
  const userId = privileged && req.query.userId ? Number(req.query.userId) : (privileged && req.query.all === '1' ? undefined : req.user.id);
  return { rows: Gifts.listRedemptions({ userId, firm: req.query.firm, status: req.query.status }) };
}));
app.post('/api/gift-redemptions/:id/decide', requirePerm('manageGifts'), wrap((req) => Gifts.decideRedemption({ redemptionId: Number(req.params.id), decision: req.body.decision, decidedBy: req.user.name, note: req.body.note })));
app.post('/api/gift-redemptions/:id/fulfill', requirePerm('manageGifts'), wrap((req) => Gifts.markFulfilled({ redemptionId: Number(req.params.id), fulfilledBy: req.user.name })));

app.get('/api/retailers/:id/score-override', requireAnyPerm('viewFormulaScores', 'manageCreditControl'), wrap((req) => Retailer.getScoreOverride(req.params.id)));
app.post('/api/retailers/:id/score-override', requireAnyPerm('applyIndividualOverride', 'manageCreditControl'), wrap((req) => Retailer.setScoreOverride(req.params.id, req.body || {}, req.user?.name)));
app.post('/api/retailers/:id/score-override/clear', requireAnyPerm('applyIndividualOverride', 'manageCreditControl'), wrap((req) => Retailer.clearScoreOverride(req.params.id, req.body?.fields, req.user?.name)));
app.post('/api/retailers/score-override/bulk', requireAnyPerm('applyBulkOverride', 'manageCreditControl'), wrap((req) => Retailer.bulkSetScoreOverride(req.body?.ids || [], req.body?.patch || {}, req.user?.name)));
app.post('/api/retailers/score-weights', requireAnyPerm('publishFormulas', 'manageCreditControl'), wrap((req) => Retailer.setScoreWeights(req.body || {}, req.user?.name, req.body?.note)));
app.get('/api/retailers/score-weights/history', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl'), wrap((req) => Retailer.listScoreWeightsHistory(req.query.limit ? Number(req.query.limit) : undefined)));
app.post('/api/retailers/score-weights/rollback', requireAnyPerm('rollbackFormulaVersions', 'manageCreditControl'), wrap((req) => Retailer.rollbackScoreWeights(Number(req.body.versionId), req.user?.name)));
app.post('/api/retailers/score-weights/preview', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl'), wrap((req) => Retailer.previewScoreWeights({ firm: req.body.firm, weights: req.body.weights || {}, limit: req.body.limit })));

function decodeRetailerIds(ids) { return (ids || []).map((id) => Retailer.decodeRetailerId(id)).filter(Boolean); }
app.post('/api/retailers/bulk-formula/preview', requireAnyPerm('applyBulkOverride', 'manageCreditControl'), wrap((req) =>
  BulkFormula.previewBulkAdjustment({ items: decodeRetailerIds(req.body?.ids), field: req.body?.field, operation: req.body?.operation, amount: req.body?.amount })));
app.post('/api/retailers/bulk-formula/apply', requireAnyPerm('applyBulkOverride', 'manageCreditControl'), wrap((req) => {
  const result = BulkFormula.applyBulkAdjustment({ items: decodeRetailerIds(req.body?.ids), field: req.body?.field, operation: req.body?.operation, amount: req.body?.amount, note: req.body?.note, author: req.user?.name });
  if (result.ok) Iam.audit({ userId: req.user?.id, userName: req.user?.name, role: req.user?.role, module: 'Formula Bulk Editor', action: `Bulk ${req.body?.operation} on ${req.body?.field}`, entityType: 'score_override_batch', entityId: result.batchId, after: { field: result.field, operation: result.operation, count: result.count } });
  return result;
}));
app.post('/api/retailers/bulk-formula/rollback/:batchId', requireAnyPerm('rollbackFormulaVersions', 'manageCreditControl'), wrap((req) => {
  const result = BulkFormula.rollbackBatch(req.params.batchId, req.user?.name);
  if (result.ok) Iam.audit({ userId: req.user?.id, userName: req.user?.name, role: req.user?.role, module: 'Formula Bulk Editor', action: 'Rollback bulk batch', entityType: 'score_override_batch', entityId: req.params.batchId, after: { count: result.count } });
  return result;
}));
app.get('/api/retailers/bulk-formula/batches', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl'), wrap((req) => ({ ok: true, batches: BulkFormula.listBatches(req.query.limit ? Number(req.query.limit) : undefined), fields: BulkFormula.BULK_FIELDS, operations: BulkFormula.BULK_OPERATIONS })));

const formulaImportUpload = uploader({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const okExt = /\.(csv|xlsx)$/i.test(file.originalname || '');
    cb(null, okExt);
  },
});
app.get('/api/retailers/formula-export/:field', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl'), (req, res) => {
  try {
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const result = FormulaImportExport.buildExportRows({ field: req.params.field, firm: req.query.firm });
    if (!result.ok) { res.status(422).json({ error: result.error }); return; }
    const named = (ext) => fileHeader(`${result.label} - ${new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' })}.${ext}`);
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', named('csv'));
      res.send(FormulaImportExport.toCsv(result.rows));
    } else {
      FormulaImportExport.buildExportWorkbook({ field: req.params.field, rows: result.rows, label: result.label }).then((wb) => {
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', named('xlsx'));
        return wb.xlsx.write(res);
      }).catch((e) => { console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); });
    }
  } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.get('/api/retailers/formula-export/:field/template', requireAnyPerm('applyBulkOverride', 'manageCreditControl'), async (req, res) => {
  try {
    const wb = await FormulaImportExport.buildTemplateWorkbook({ field: req.params.field });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', fileHeader('Empty sheet to fill - ' + (FormulaImportExport.fieldLabel?.(req.params.field) || req.params.field) + '.xlsx'));
    await wb.xlsx.write(res);
  } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.post('/api/retailers/formula-import/:field/validate', requireAnyPerm('applyBulkOverride', 'manageCreditControl'), formulaImportUpload.single('file'), async (req, res) => {
  try {
    if (!req.file) { res.json({ ok: false, error: 'No file uploaded (.csv or .xlsx only).' }); return; }
    const rawRows = await FormulaImportExport.parseImportBuffer(req.file.buffer, req.file.originalname);
    res.json(FormulaImportExport.validateImportRows({ field: req.params.field, rawRows }));
  } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.post('/api/retailers/formula-import/:field/apply', requireAnyPerm('applyBulkOverride', 'manageCreditControl'), wrap((req) => {
  const revalidated = FormulaImportExport.validateImportRows({ field: req.params.field, rawRows: req.body?.rows || [] });
  if (!revalidated.ok) return revalidated;
  const result = FormulaImportExport.applyImportBatch({ field: req.params.field, validatedRows: revalidated.rows, author: req.user?.name });
  if (result.ok) Iam.audit({ userId: req.user?.id, userName: req.user?.name, role: req.user?.role, module: 'Formula Import', action: `Import applied for ${req.params.field}`, entityType: 'score_override_batch', entityId: result.batchId, after: { field: result.field, count: result.count } });
  return result;
}));
app.get('/api/retailers/formula-import-export/log', requireAnyPerm('viewFormulaCalculationDetails', 'manageCreditControl'), wrap((req) => ({ ok: true, rows: FormulaImportExport.listImportExportLog(req.query.limit ? Number(req.query.limit) : undefined) })));

const loginTriesOf = (req, name) => RateLimit.loginTries(rateStore, { name, ip: RateLimit.clientIp(req) });
app.post('/api/auth/login',
  wrap((req) => {
    // Only wrong passwords count, so a whole office behind one address can sign in.
    const tries = loginTriesOf(req, typeof req.body?.username === 'string' ? req.body.username : '');
    const wait = tries.wait();
    if (wait) refuse(429, RateLimit.waitText(wait));
    const result = orStatus(Auth.login({ username: req.body?.username, password: req.body?.password, device: req.headers['user-agent'] }));
    if (!result?.ok) { tries.failed(); refuse(401, result?.error || 'Invalid username or password'); }
    tries.passed();
    if (result?.ok && serviceOnlyLogin(result.user?.id)) {
      Auth.logout(result.token);
      refuse(403, 'This login is for the Avatar Service app. Sign in there on your phone.');
    }
    if (!result?.ok) return result;
    const out = { ...result, user: loginForScreen(result.user) };
    return mustChangePassword(result.user) ? { ...out, mustChangePassword: true } : out;
  }));
app.post('/api/auth/change-password', requireAuth, wrap((req) => {
  const { current, next } = req.body || {};
  if (typeof current !== 'string' || typeof next !== 'string') refuse(400, 'Type your password now and the new one.');
  const tries = loginTriesOf(req, req.user.username);
  const wait = tries.wait();
  if (wait) refuse(429, RateLimit.waitText(wait));
  if (!Iam.passwordIs(req.user.id, current)) { tries.failed(); refuse(400, 'The password you use now is not right.'); }
  if (next === current) refuse(400, 'Choose a new password, not the same one.');
  const weak = weakPassword(next, req.user);
  if (weak) refuse(400, weak);
  const saved = Iam.updateUser(req.user.id, { password: next, author: req.user.name });
  if (!saved.ok) refuse(400, saved.error);
  tries.passed();
  return { ok: true, ...Iam.createSession(req.user.id, req.user.username, req.headers['user-agent']) };
}));
app.post('/api/auth/logout', wrap((req) => Auth.logout((req.headers.authorization || '').replace('Bearer ', ''))));
app.get('/api/auth/me', wrap((req) => req.user ? { ok: true, user: loginForScreen(req.user), permissions: Iam.getPermissionsForRole(req.user.role), ...(mustChangePassword(req.user) ? { mustChangePassword: true } : {}) } : { ok: false, error: 'not authenticated' }));
app.get('/api/auth/offline-key', wrap((req) => (req.user?.id ? { ok: true, userId: req.user.id, key: offlineKeyFor(req.user.id) } : { ok: false, error: 'not authenticated' })));

app.get('/api/iam/users', requirePerm('manageUsers'), wrap(() => PhoneApps.withPhoneApps(Iam.listUsers())));
app.get('/api/iam/service-centres', requirePerm('manageUsers'), wrap(() => PhoneApps.listCentresForLogins()));
const serviceLoginRoute = (fn) => async (req, res) => {
  if (!phoneApiOn) return res.status(400).json({ ok: false, error: 'The phone apps connection is switched off on this server.' });
  try { const S = await import('./lib/serviceLogins.mjs'); res.json(fn(S, req)); } catch (e) { res.status(e?.status || 500).json({ ok: false, error: String(e.message || e) }); }
};
app.get('/api/service-logins', requirePerm('manageUsers'), serviceLoginRoute((S) => S.listServiceLogins()));
app.post('/api/service-logins', requirePerm('manageUsers'), serviceLoginRoute((S, req) => { phoneAppsMore(req, null, { serviceRole: 'SERVICE' }); return S.createServiceLogin({ name: req.body?.name, login: req.body?.login, password: req.body?.password, role: req.body?.role, centreId: req.body?.centreId, mobile: req.body?.mobile, author: req.user?.name }); }));
app.post('/api/service-logins/:id', requirePerm('manageUsers'), serviceLoginRoute((S, req) => { mayChangeLogins(req, req.params.id); return S.updateServiceLogin(req.params.id, { name: req.body?.name, mobile: req.body?.mobile, role: req.body?.role, centreId: req.body?.centreId, active: req.body?.active, password: req.body?.password }, req.user?.name); }));
app.get('/api/retailer-accounts', requirePerm('manageUsers'), async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); res.json({ ok: true, rows: P.listAccounts() }); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/retailer-accounts/free-login', requirePerm('manageUsers'), async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); res.json({ ok: true, login: P.freeLogin(req.query.login) }); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/retailer-accounts', requirePerm('manageUsers'), async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); const out = P.createAccount({ login: req.body?.login, password: req.body?.password, firm: req.body?.firm, ledgerName: req.body?.ledgerName, createdBy: req.user?.name }); res.status(out.ok ? 200 : out.status || 400).json(out); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/retailer-accounts/stats', requirePerm('manageUsers'), async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); res.json(P.usageStats()); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/retailer-notifications', requirePerm('manageUsers'), async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); res.json({ ok: true, rows: P.listSentNotifications() }); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
/** A shop login is changed only by someone who may open its company. */
const shopLoginOpen = async (req, res, next) => {
  const ids = [...(req.params.id ? [req.params.id] : []), ...(Array.isArray(req.body?.accountIds) ? req.body.accountIds : [])].map(Number);
  if (!ids.length || req.user?.role === 'Admin') return next();
  try { const P = await import('./lib/retailerPortal.mjs'); const bad = P.listAccounts().some((a) => ids.includes(Number(a.id)) && !BillAccess.companyOpen(req.user, [a.firm])); return bad ? res.status(403).json({ ok: false, error: 'This shop belongs to a company your login does not open.' }) : next(); } catch (e) { return res.status(500).json({ ok: false, error: String(e.message || e) }); }
};
app.post('/api/retailer-notifications', requirePerm('manageUsers'), shopLoginOpen, async (req, res) => {
  // No shops and no company chosen means every shop of every company: only for a login that opens them all.
  if (!(req.body?.accountIds || []).length && (!req.body?.firm || req.body.firm === '__combined__') && !Policy.viewsAllFirms(req.user, Perm.can(req.user, 'viewAllFirms'))) return res.status(400).json({ ok: false, error: 'Pick a company or shops first.' });
  try { const P = await import('./lib/retailerPortal.mjs'); res.json(P.sendNotification({ title: req.body?.title, body: req.body?.body, link: req.body?.link, accountIds: req.body?.accountIds, firm: req.body?.firm, createdBy: req.user?.name, audienceLabel: req.body?.audienceLabel })); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/retailer-accounts/:id/edit', requirePerm('manageUsers'), shopLoginOpen, async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); const out = P.updateAccount(req.params.id, { login: req.body?.login, password: req.body?.password }); res.status(out.ok ? 200 : out.status || 400).json(out); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/retailer-audience', requirePerm('manageUsers'), async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); res.json(P.audience({ fresh: req.query.fresh === '1' })); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/retailer-broadcasts', requirePerm('manageUsers'), async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); const all = Policy.viewsAllFirms(req.user, Perm.can(req.user, 'viewAllFirms')); res.json({ ok: true, rows: P.listBroadcasts().filter((b) => all || b.created_by === req.user.name) }); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/competitor-reports', requirePerm('manageUsers'), async (req, res) => {
  try { const C = await import('./lib/competitorReports.mjs'); res.json(C.staffList({ status: req.query.status })); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/competitor-reports/:id', requirePerm('manageUsers'), async (req, res) => {
  try { const C = await import('./lib/competitorReports.mjs'); const out = C.staffDetail(req.params.id); out ? res.json(out) : res.status(404).json({ ok: false, error: 'Not found.' }); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/competitor-reports/:id/media/:mediaId', requirePerm('manageUsers'), async (req, res) => {
  try {
    const C = await import('./lib/competitorReports.mjs');
    const m = C.staffMedia(req.params.id, req.params.mediaId);
    if (!m) return res.status(404).json({ ok: false, error: 'Not found.' });
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(m.mime);
    if (req.query.download === '1') res.attachment(m.name);
    res.sendFile(m.file);
  } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/competitor-reports/:id/move', requirePerm('manageUsers'), async (req, res) => {
  try {
    const C = await import('./lib/competitorReports.mjs');
    const P = await import('./lib/retailerPortal.mjs');
    const out = C.staffMove(req.params.id, req.body || {}, { user: req.user, knownItem: P.knownItem, notifyShop: P.notifyShop });
    if (!out) return res.status(404).json({ ok: false, error: 'Not found.' });
    res.status(out.ok ? 200 : 400).json(out);
  } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/retailer-promos', requirePerm('manageUsers'), async (req, res) => {
  try { const G = await import('./lib/retailerGrowth.mjs'); res.json({ ok: true, rows: G.listPromos({ all: true }), families: (G.learnPack()?.families || []).map((f) => ({ slug: f.slug, name: f.name, image: f.image, line: f.line })) }); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/retailer-promos', requirePerm('manageUsers'), async (req, res) => {
  try { const G = await import('./lib/retailerGrowth.mjs'); res.json(G.savePromo(req.body || {}, req.user?.name)); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/retailer-promos/:id/delete', requirePerm('manageUsers'), async (req, res) => {
  try { const G = await import('./lib/retailerGrowth.mjs'); res.json(G.deletePromo(req.params.id)); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/retailer-insights', requirePerm('manageUsers'), async (req, res) => {
  try { const G = await import('./lib/retailerGrowth.mjs'); res.json({ ok: true, profiles: G.allProfiles(), searches: G.searchDemand(Number(req.query.days) || 30) }); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/retailer-insights/not-found-shops', requirePerm('manageUsers'), async (req, res) => {
  try { const W = await import('./lib/retailerAppWants.mjs'); res.json(W.notFoundShops({ days: req.query.days, query: req.query.query })); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/retailer-accounts/:id/active', requirePerm('manageUsers'), shopLoginOpen, async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); res.json(P.setActive(req.params.id, !!req.body?.active)); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
const shopChatScoped = (req, rows) => {
  if (!req.user || (req.user.role !== 'Salesman' && req.user.role !== 'Senior Salesman')) return rows;
  const visibleIds = Perm.visibleSalesmanUserIds(req.user);
  if (visibleIds === null) return rows;
  const ids = new Set(visibleIds.map(Number));
  const resolvers = new Map();
  const owners = (firm, shop, group) => {
    if (!resolvers.has(firm)) { let r = () => []; try { r = shopOwnerResolver(firm); } catch {  } resolvers.set(firm, r); }
    try { return resolvers.get(firm)(shop, group) || []; } catch { return []; }
  };
  return rows.filter((r) => Assignment.filterRowsBySalesmanScope([r], visibleIds).length > 0 || owners(r.firm, r.shop, r.salesman).some((id) => ids.has(Number(id))));
};
const shopChatAllowed = (req, meta) => !!meta && Perm.canViewFirm(req.user, meta.firm) && shopChatScoped(req, [meta]).length > 0;
app.get('/api/shop-chat/threads', requireAuth, async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); const out = P.staffThreads({ firm: req.query.firm }); out.rows = shopChatScoped(req, out.rows.filter((r) => Perm.canViewFirm(req.user, r.firm))); res.json(out); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/shop-chat/shops', requireAuth, async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); const out = P.staffShops(); out.rows = shopChatScoped(req, out.rows.filter((r) => Perm.canViewFirm(req.user, r.firm))); res.json(out); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/shop-chat/threads/:accountId', requireAuth, async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); if (!shopChatAllowed(req, P.staffThreadMeta(req.params.accountId))) return res.status(403).json({ ok: false, error: 'Not your shop.' }); res.json(P.staffThread(req.params.accountId)); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/shop-chat/threads/:accountId', requireAuth, async (req, res) => {
  try { const P = await import('./lib/retailerPortal.mjs'); if (!shopChatAllowed(req, P.staffThreadMeta(req.params.accountId))) return res.status(403).json({ ok: false, error: 'Not your shop.' }); res.json(P.staffReply(req.params.accountId, { body: req.body?.body, user: req.user })); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
const withPhoneRoles = (req, result, id) => { if (!result?.ok || !req.body?.phoneApps) return result; const saved = PhoneApps.savePhoneApps(id ?? result.id, req.body.phoneApps, req.user.name); return saved.ok ? result : { ...result, ok: false, error: `Saved, but the app roles were not: ${saved.error}` }; };
app.post('/api/iam/users', requirePerm('manageUsers'), wrap((req) => { checkUserSave(req, null); return withPhoneRoles(req, orStatus(Iam.createUser({ ...req.body, author: req.user.name }))); }));
app.post('/api/iam/users/:id', requirePerm('manageUsers'), wrap((req) => { const target = Iam.listUsers().find((u) => Number(u.id) === Number(req.params.id)); if (!target) refuse(404, 'This login was not found.'); checkUserSave(req, target); return withPhoneRoles(req, orStatus(Iam.updateUser(Number(req.params.id), { ...req.body, author: req.user.name })), Number(req.params.id)); }));
app.post('/api/iam/users/:id/delete', requireAdmin, wrap((req) => {
  const r = deleteUser(Number(req.params.id), { by: req.user, tasksTo: req.body?.tasksTo, canTakeTasks: (id) => !serviceOnlyLogin(id), audit: iamAudit });
  if (r.ok && r.openTasks && r.tasksTo) try { Iam.notify({ userId: r.tasksTo.id, title: 'Tasks given to you', message: `${r.openTasks} open task${r.openTasks === 1 ? '' : 's'} of ${r.name}`, module: 'Task', entityType: 'task', priority: 'Normal' }); } catch { /* the tasks moved; only the message is missing */ }
  return r;
}));
const weakPassword = (password, { username, mobile } = {}) => PasswordRules.weakPasswordError(password, { username, mobile, min: Iam.getSecuritySettings()?.min_password_length });
const loginRules = { permissionsOf: Iam.getPermissionsForRole, viewsAll: (u) => Policy.viewsAllFirms(u, Perm.can(u, 'viewAllFirms')), opens: (u, firm) => Perm.canViewFirm(u, firm) };
/** Changing anything about a login needs a login that opens as much. */
function mayChangeLogins(req, ...ids) {
  for (const id of ids) { const target = Iam.getUser(Number(id)), bad = target && loginRefusal({ by: req.user, target, ...loginRules }); if (bad) refuse(bad.status, bad.error); phoneAppsMore(req, id); }
}
/** The phone apps open books too: nobody hands out, or changes a login with, more companies there than his own login opens. */
function phoneAppsMore(req, targetId, asked = null) {
  const mine = serviceFamilies(req), now = targetId ? PhoneApps.phoneAppsOf(Number(targetId)) : null;
  if (!mine || Number(targetId) === Number(req.user.id) && !asked) return;
  if (now?.replacementCompanies?.some((f) => !mine.has(f)) || now?.serviceRole) refuse(403, 'This login opens more in the phone apps than yours. Ask an Admin.');
  if (!asked) return;
  if (asked.serviceRole) refuse(403, 'The Service app opens the complaints of every company. Ask an Admin to give it.');
  if (asked.replacementRole && PhoneApps.askedFamilies(asked).some((f) => !mine.has(f))) refuse(403, 'You can give only the companies your own login opens.');
}
function checkUserSave(req, target) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const companies = listCompanies().companies || [];
  if (Array.isArray(body.firmAccess)) body.firmAccess = realCompanies(body.firmAccess, companies);
  const bad = userSaveRefusal({ by: req.user, target, body, users: Iam.listUsers(), companies: companies.flatMap((c) => [c.key, c.name]), serviceNow: target ? PhoneApps.phoneAppsOf(target.id)?.serviceRole : null, ...loginRules });
  if (bad) refuse(bad.status, bad.error);
  const apps = body.phoneApps ? PhoneApps.checkPhoneApps(body.phoneApps) : null;
  if (apps) refuse(400, apps);
  phoneAppsMore(req, target?.id, body.phoneApps || null);
  if (!target || body.password) {
    if (body.password != null && typeof body.password !== 'string') refuse(400, 'Type the password as text.');
    const weak = weakPassword(body.password, { username: target?.username ?? body.username, mobile: body.mobile ?? target?.mobile });
    if (weak) refuse(400, weak);
  }
}
app.get('/api/iam/roles', wrap(() => Iam.ROLES));
app.get('/api/iam/brands', requirePerm('manageUsers'), wrap(() => brandList(resolveWarehouses('__combined__'))));
app.get('/api/iam/permission-matrix', requireAuth, wrap(() => Iam.getPermissionMatrix()));
app.get('/api/iam/page-access', requireAuth, wrap(() => ({ ok: true, rows: Iam.getPageAccess() })));
app.post('/api/iam/page-access/:role', requireAdmin, wrap((req) => {
  const result = orStatus(Iam.updateRolePageAccess(req.params.role, req.body || {}));
  if (result.ok) Iam.audit({ userId: req.user?.id, userName: req.user?.name, role: req.user?.role, module: 'Users & Roles', action: 'page_access_updated', entityType: 'role', entityId: req.params.role, before: result.before, after: result.after });
  return result;
}));
app.post('/api/iam/permission-matrix/:role', requireAdmin, wrap((req) => {
  const r = orStatus(Iam.updateRolePermissions(req.params.role, req.body || {}));
  if (r.ok) Iam.audit({ userName: req.user.name, module: 'User Management', action: 'Permission changed', entityType: 'role', entityId: req.params.role, before: r.before, after: r.after });
  return r;
}));

app.get('/api/iam/salesman-profiles', requirePerm('manageUsers'), wrap(() => Iam.listSalesmanProfiles()));
app.post('/api/iam/salesman-profiles', requirePerm('manageUsers'), wrap((req) => { mayChangeLogins(req, req.body?.userId); return Iam.upsertSalesmanProfile({ ...req.body, author: req.user.name }); }));
app.get('/api/iam/senior-mappings', requirePerm('manageUsers'), wrap(() => Iam.listSeniorMappings()));
app.post('/api/iam/senior-mappings', requirePerm('manageUsers'), wrap((req) => {
  mayChangeLogins(req, req.body?.seniorUserId, req.body?.juniorUserId);
  const r = orStatus(Iam.setSeniorMapping(req.body?.seniorUserId, req.body?.juniorUserId));
  if (r.ok) Iam.audit({ userName: req.user.name, module: 'User Management', action: 'Senior/junior mapping changed', entityType: 'user', entityId: req.body.juniorUserId, after: req.body });
  return r;
}));
app.post('/api/iam/senior-mappings/delete', requirePerm('manageUsers'), wrap((req) => { mayChangeLogins(req, req.body?.seniorUserId, req.body?.juniorUserId); return Iam.removeSeniorMapping(req.body.seniorUserId, req.body.juniorUserId); }));

app.get('/api/iam/retailer-assignments', requirePerm('manageUsers'), wrap((req) => Assignment.listAssignments({ firm: req.query.firm, source: req.query.source, search: req.query.search })));
app.get('/api/iam/retailer-assignments/diagnostics', requirePerm('manageUsers'), wrap((req) => Assignment.getDiagnostics({ firm: req.query.firm })));
app.post('/api/iam/retailer-assignments/assign', requirePerm('assignRetailers'), wrap((req) => (req.body?.retailerLedgerName && needsShop(req.body.firm, req.body.retailerLedgerName)) || Assignment.setManualAssignment({ ...req.body, author: req.user.name })));
app.post('/api/iam/retailer-assignments/bulk-assign', requirePerm('assignRetailers'), wrap((req) => Assignment.bulkSetManualAssignment({ ...req.body, author: req.user.name })));
app.post('/api/iam/retailer-assignments/refresh', requirePerm('manageUsers'), wrap((req) => Assignment.refreshFromTally({ firm: req.body.firm, author: req.user.name })));

app.get('/api/iam/audit-logs', requirePerm('viewAuditLogs'), wrap((req) => Iam.listAuditLogs({
  from: req.query.from, to: req.query.to, userId: req.query.userId, role: req.query.role, module: req.query.module,
  action: req.query.action, entityType: req.query.entityType, firm: req.query.firm, search: req.query.search,
})));
app.get('/api/audit/unified', requirePerm('viewAuditLogs'), wrap((req) => ({ rows: UnifiedAudit.listUnifiedAudit({ firm: req.query.firm, source: req.query.source, module: req.query.module, search: req.query.search, from: req.query.from, to: req.query.to, limit: req.query.limit ? Number(req.query.limit) : undefined }) })));
app.get('/api/audit/unified/sources', requirePerm('viewAuditLogs'), wrap(() => ({ sources: UnifiedAudit.listSources() })));

app.get('/api/product-strategy/report', requirePerm('manageProductIntelligence'), wrap((req) => ProductStrategy.getProductStrategyReport({ firm: req.query.firm })));
app.get('/api/product-strategy/stock-risk', requirePerm('manageProductIntelligence'), wrap((req) => ProductStrategy.getStockRiskSummary({ firm: req.query.firm })));
app.get('/api/product-strategy/retailer-depth', requirePerm('manageProductIntelligence'), wrap((req) => ({ rows: ProductStrategy.getRetailerDepthImpact({ firm: req.query.firm }) })));
app.get('/api/product-strategy/salesman-execution', requirePerm('manageProductIntelligence'), wrap((req) => ({ rows: ProductStrategy.getSalesmanExecution({ firm: req.query.firm, from: req.query.from, to: req.query.to }) })));
app.get('/api/product-strategy/settings', requirePerm('manageProductIntelligence'), wrap(() => ProductStrategy.getSettings()));
app.post('/api/product-strategy/settings', requirePerm('manageProductIntelligence'), wrap((req) => ProductStrategy.saveSettings(req.body, req.user.name)));
app.post('/api/product-strategy/override/:itemKey', requirePerm('manageProductIntelligence'), wrap((req) => ProductStrategy.setOverride(decodeURIComponent(req.params.itemKey), { ...req.body, author: req.user.name })));
app.get('/api/product-strategy/audit-log', requirePerm('manageProductIntelligence'), wrap((req) => ({ rows: ProductStrategy.listAudit(req.query.limit ? Number(req.query.limit) : undefined) })));

app.get('/api/advanced-analytics/meta', wrap(() => ({ dimensions: AdvancedAnalytics.DIMENSIONS, modes: AdvancedAnalytics.VIEW_MODES, retailerOnlyModes: [...AdvancedAnalytics.RETAILER_ONLY_MODES], timeModes: AdvancedAnalytics.TIME_MODES, timeModeLabels: AdvancedAnalytics.TIME_MODE_LABELS })));
app.get('/api/advanced-analytics/view', wrap((req) => AdvancedAnalytics.getAnalyticsView({ firm: req.query.firm, dimension: req.query.dimension, mode: req.query.mode, timeMode: req.query.timeMode, customFrom: req.query.customFrom, customTo: req.query.customTo })));
app.get('/api/advanced-analytics/monthly-trend', wrap((req) => AdvancedAnalytics.getMonthlyTrend({ firm: req.query.firm, dimension: req.query.dimension, months: req.query.months ? Number(req.query.months) : undefined, valueMode: req.query.valueMode })));
app.get('/api/advanced-analytics/compare', wrap((req) => AdvancedAnalytics.compareEntities({ firm: req.query.firm, dimension: req.query.dimension, valueA: req.query.valueA, valueB: req.query.valueB, timeMode: req.query.timeMode, customFrom: req.query.customFrom, customTo: req.query.customTo })));
app.get('/api/advanced-analytics/avatar-vs-wholesale', wrap((req) => AdvancedAnalytics.compareAvatarVsWholesale({ firm: req.query.firm, timeMode: req.query.timeMode, customFrom: req.query.customFrom, customTo: req.query.customTo })));
app.get('/api/iam/session-logs', requirePerm('manageUsers'), wrap(() => Iam.listSessions()));
app.get('/api/iam/security-settings', requirePerm('manageUsers'), wrap(() => Iam.getSecuritySettings()));
app.post('/api/iam/security-settings', requireAdmin, wrap((req) => {
  const before = Iam.getSecuritySettings(), r = orStatus(Iam.saveSecuritySettings(req.body));
  Iam.audit({ userId: req.user.id, userName: req.user.name, role: req.user.role, module: 'User Management', action: 'Sign-in rules changed', entityType: 'security_settings', before, after: r.settings });
  return r;
}));

app.get('/api/notifications', requireAuth, wrap((req) => NotificationKinds.listForUser(req.user.id, req.user.role, { all: req.query.all === '1', firm: req.query.firm ? String(req.query.firm) : null })));
app.get('/api/notifications/kinds', requireAuth, wrap((req) => NotificationKinds.kindSummary(req.user.id, req.user.role, { firm: req.query.firm ? String(req.query.firm) : null })));
app.post('/api/notifications/kinds/:kind', requireAuth, wrap((req) => {
  const r = NotificationKinds.setKindMuted(req.user.id, req.params.kind, req.body?.muted === true);
  return r.ok ? NotificationKinds.kindSummary(req.user.id, req.user.role) : r;
}));
const PHONE_LINK = { Tasks: '/m/tasks', 'Task Machine': '/m/tasks', Orders: '/m/orders', 'Order Management': '/m/orders', Complaints: '/m/notifications', Credit: '/m/credit', Dispatch: '/m/dispatch', Schemes: '/m/schemes' };
app.get('/api/notifications/phone', requireAuth, wrap((req) => {
  const after = Number(req.query.after) || 0;
  const since = new Date(Date.now() - 3 * 86400_000).toISOString();
  const rows = NotificationKinds.listForUser(req.user.id, req.user.role)
    // The company is not in the answer, so another company's notice is left out here.
    .filter((n) => n.id > after && n.status !== 'Read' && String(n.createdAt || '') >= since && (!n.firm || BillAccess.companyOpen(req.user, [n.firm])))
    .slice(0, 20)
    .map((n) => ({ id: n.id, title: n.title, body: n.message || '', link: PHONE_LINK[n.module] || '/m/notifications', created_at: n.createdAt }));
  return { ok: true, rows };
}));
app.post('/api/notifications/:id/read', requireAuth, wrap((req) => NotificationKinds.markRead(Number(req.params.id), req.user.id, req.user.role)));

app.get('/api/orders/stock-items', wrap((req) => withPhotos(Orders.stockItemSearch({ firm: req.query.firm, search: req.query.search || '', elsewhere: req.query.elsewhere === '1' ? (f) => !!req.user && BillAccess.companyOpen(req.user, [f]) : null }))));
app.get('/api/orders/catalog/tree', wrap((req) => OrderCatalog.getCatalogTree(req.query.firm)));
app.get('/api/orders/catalog/items', wrap((req) => withPhotos(OrderCatalog.getCatalogItems(req.query.firm, { brand: req.query.brand, category: req.query.category, sub: req.query.sub, search: req.query.search }))));
app.get('/api/orders/price-lookup', wrap((req) => Orders.priceLookup({ firm: req.query.firm, itemName: req.query.itemName })));
app.get('/api/orders/product-status', wrap((req) => Orders.productStatusLookup({ firm: req.query.firm, itemName: req.query.itemName })));
app.post('/api/orders/price-lookup-batch', wrap((req) => Orders.priceLookupBatch({ firm: req.body?.firm, itemNames: req.body?.itemNames, retailerLedgerName: req.body?.retailerLedgerName || undefined })));
app.get('/api/orders/pick-catalogue', wrap((req) => Orders.pickCatalogue({ firm: req.query.firm })));

app.get('/api/orders/overview', wrap((req) => Orders.getOverview({ firm: req.query.firm, keepRows: keepOwnOrders(req) })));
app.get('/api/orders', wrapScoped((req) => {
  const out = Orders.listOrders({ firm: req.query.firm, status: req.query.status, salesman: req.query.salesman, retailerLedgerName: req.query.retailer, search: req.query.search });
  const ch = OrderDraftStoreForDetail.sourcesForOrders((out.rows || []).map((r) => r.id));
  const phoneIds = SyncQueue.phoneOrderIds();
  for (const r of out.rows || []) {
    const c = ch.get(Number(r.id)) || r.source_channel || (phoneIds.has(Number(r.id)) ? 'mobile' : null);
    r.source = OrderQueues.orderSourceOf(r, c); 
  }
  if (req.query.firm && req.query.firm !== '__combined__' && !keepOwnRows(req)) {
    try {
      out.shopOrdersElsewhere = OrderQueues.shopOrdersElsewhere(Orders.listOrders({ firm: '__combined__' }).rows, req.query.firm, (f) => !!req.user && BillAccess.companyOpen(req.user, [f]));
    } catch (e) { console.error(`shop orders elsewhere: ${e?.message || e}`); }
  }
  Dispatch.attachDispatch(out.rows || [], req.query.firm);
  Orders.withHolds(out.rows, req.query.firm);
  withSalesmanLabels(out.rows);
  Orders.withApprovedValue(out.rows);
  out.tallyOff = tallyLineOff();
  try { Orders.withLineChecks(out.rows); } catch (e) { console.error(`order line checks: ${e?.message || e}`); }
  try {
    const prog = OrderBillLink.progressForOrders(out.rows || []);
    for (const r of out.rows || []) r.progress = prog.get(r.id) || null;
  } catch (e) { console.error(`order progress: ${e?.message || e}`); }
  if (req.query.withTally === '1' || req.query.withTally === 'true') {
    const firm = req.query.firm || '__combined__';
    try {
      const appAll = (req.query.status || req.query.salesman || req.query.retailer || req.query.search) ? Orders.listOrders({ firm }).rows : out.rows;
      const t = TallyOrderList.tallyOrderRows(resolveWarehouses(firm), appAll, { search: req.query.search || '', combined: firm === '__combined__' });
      const tallyRows = t.rows.filter((r) => (!req.query.salesman || r.salesman === req.query.salesman) && (!req.query.retailer || r.retailer_ledger_name === req.query.retailer));
      withSalesmanLabels(tallyRows);
      out.rows = [...(out.rows || []), ...tallyRows];
      out.tally = { count: tallyRows.length, from: t.from, duplicates: t.duplicates, truncated: t.truncated };
    } catch (e) {
      out.tally = { count: 0, error: e?.code === 'BOOKS_LOADING' ? 'The Tally books are still loading.' : String(e?.message || e) };
    }
  }
  return out;
}, 'rows', keepOwnOrders));
app.get('/api/orders/tally-order', wrap((req) => {
  const firm = req.query.firm || '__combined__';
  const out = TallyOrderList.tallyOrderDetail(resolveWarehouses(firm), req.query.key);
  if (out.ok && req.user) {
    const visibleIds = Perm.visibleSalesmanUserIds(req.user);
    if (visibleIds !== null && (req.user.role === 'Salesman' || req.user.role === 'Senior Salesman')) {
      const [scoped] = Assignment.filterRowsBySalesmanScope([{ salesman: out.order.salesman }], visibleIds);
      if (!scoped) refuse(403, 'Not permitted to view this order');
    }
  }
  return out;
}));
app.get('/api/orders/audit-log', requirePerm('viewAuditLogs'), wrap((req) => Orders.getAudit({ limit: req.query.limit ? Number(req.query.limit) : undefined })));
app.get('/api/orders/progress', wrap((req) => {
  const firm = String(req.query.firm || '');
  const canViewAll = Policy.viewsAllFirms(req.user, Perm.can(req.user, 'viewAllFirms'));
  let rows = OrderBillLink.idsFrom(req.query.ids).map((id) => OrderStore.getOrder(id)).filter(Boolean)
    .filter((o) => !firm || firm === '__combined__' || o.firm === firm)
    .filter((o) => !Policy.firmBoundaryViolation(req.user, o.firm, canViewAll));
  rows = rows.filter((o) => orderInUserScope(req.user, o));
  return { ok: true, rows: OrderBillLink.progressRows(rows) };
}));
app.get('/api/orders/credit-ahead', requirePerm('createOrders'), VisitAccess.shopAccessMiddleware((req) => ({ firm: req.query.firm, ledger: req.query.retailer })), wrap((req) => {
  if (!req.query.firm || !req.query.retailer) return { ok: false, error: 'Choose the shop first.' };
  return { ok: true, check: Orders.creditAhead({ firm: String(req.query.firm), retailer: String(req.query.retailer), amount: Math.max(0, Number(req.query.amount) || 0) }) };
}));
app.get('/api/orders/:id', wrap((req) => {
  const detail = Orders.getOrderDetail(req.params.id, { withShop: req.query.shop === '1' });
  if (!detail.ok) refuse(404, 'This order was not found.');
  if (req.user && detail.ok) {
    const visibleIds = Perm.visibleSalesmanUserIds(req.user);
    if (visibleIds !== null) {
      if (!orderInUserScope(req.user, detail.order)) return { ok: false, error: 'Not permitted to view this order' };
      // His own order for another man's shop: the order is his to follow, what that shop owes is not.
      if (!VisitAccess.accessTo(req.user, detail.order.firm, detail.order.retailer_ledger_name)) { delete detail.paymentCheck; delete detail.shop; detail.order.outstanding_amount = null; if (detail.hold) detail.hold = { ...detail.hold, amount: 0 }; }
    }
    // The packing login works without money: what the shop owes, and rupees written in the notes, stay with the office.
    if (DispatcherMoney.seesNoMoney(req.user)) {
      delete detail.paymentCheck; delete detail.shop;
      detail.statusHistory = (detail.statusHistory || []).map((h) => ({ ...h, note: h.note ? DispatcherMoney.withoutFigures(h.note) : h.note }));
    }
    // Stock of another company is shown only to people who can open that company.
    for (const it of detail.items || []) if (it.stock_elsewhere) it.stock_elsewhere = it.stock_elsewhere.filter((x) => x.own || BillAccess.companyOpen(req.user, [x.firm]));
  }
  if (detail.ok) {
    const src = OrderDraftStoreForDetail.findByOrderId(req.params.id);
    detail.salesmanMessage = src ? { text: src.raw_input || '', note: src.note || null, channel: src.source_channel || null, by: src.created_by || null, at: src.created_at || null } : null;
    detail.paymentHoldThreshold = Orders.paymentHoldThreshold();
    detail.dispatch = Dispatch.dispatchForOrder(detail.order); 
    detail.order.source = OrderQueues.orderSourceOf(detail.order, detail.salesmanMessage?.channel || detail.order.source_channel || (SyncQueue.phoneOrderIds().has(Number(detail.order.id)) ? 'mobile' : null));
    withSalesmanLabels([detail.order]);
    detail.tallyOff = tallyLineOff();
  }
  return detail;
}));
app.post('/api/orders/:id/note', requirePerm('createOrders'), requireOrderAction, wrap((req) => Orders.addOrderNote(req.params.id, { author: req.user.name, role: req.user.role, note: req.body?.note })));
function recordLedgerEventSafely(fn) {
  try { fn(); } catch (e) { console.error('[sales-target-ledger]', e); }
}
app.post('/api/orders', requirePerm('createOrders'), VisitAccess.shopAccessMiddleware((req) => ({ firm: req.body?.firm, ledger: req.body?.retailerLedgerName })), wrap((req) => {
  const credited = FirmScope.resolveOrderSalesman({
    user: req.user,
    requestedSalesman: req.body?.salesman,
    profileFor: (userId) => Iam.getSalesmanProfileByUserId(userId),
  });
  if (!credited.ok) return { ok: false, error: credited.error };
  const items = LevelAccess.orderLinesFor(req.user, req.body || {}, Orders.priceItemsForRetailer);
  const result = Orders.createOrder({ ...req.body, items, salesman: credited.salesman, createdBy: req.user.name, role: req.user.role });
  if (result.ok) {
    recordLedgerEventSafely(() => {
      const detail = Orders.getOrderDetail(result.id);
      if (detail.ok) SalesTargetEvents.recordOrderCreated(detail.order);
    });
  }
  return result;
}));
mountBrandRoutes(app, wrap, {
  books: (user) => {
    const named = (user.firmAccess || []).filter((f) => f && f !== '__combined__');
    const all = [...resolveWarehouses('__combined__'), ...named.filter((f) => /testing/i.test(f)).flatMap((f) => resolveWarehouses(f))];
    return [...new Map(all.map((w) => [w.key, w])).values()].filter((w) => !named.length || Perm.canViewFirm(user, w.name) || Perm.canViewFirm(user, w.key));
  },
  withOlder: (wh) => periodBooks(wh.key),
  priceItems: Orders.priceItemsForRetailer, createOrder: Orders.createOrder, submitOrder: Orders.submitOrder,
  getOrder: OrderStore.getOrder, orderItems: OrderStore.getOrderItems, sellable: Orders.sellableQty, db: openMetaDb,
  afterOrder: (id) => recordLedgerEventSafely(() => { const detail = Orders.getOrderDetail(id); if (detail.ok) SalesTargetEvents.recordOrderCreated(detail.order); }),
});
app.post('/api/orders/:id/submit', requireOrderAction, wrap((req) => Orders.submitOrder(req.params.id, { author: req.user?.name || req.body.author, role: req.user?.role })));
/** The approver's open questions as one answer, or null. body.confirmed lists the kinds he already said yes to. */
function askFirst(asks) {
  if (!asks.length) return null;
  const stock = asks.find((a) => a.kind === 'stock');
  return { ok: false, needsConfirm: stock ? 'negative-stock' : asks[0].kind, asks, lines: stock?.short || [], error: asks.map((a) => `${a.title}: ${a.lines.slice(0, 3).join('; ')}`).join('. ') };
}
const saidYes = (body) => [...(Array.isArray(body?.confirmed) ? body.confirmed.map(String) : []), ...(body?.confirmNegative ? ['stock'] : [])];
/** The send line tried and could not reach the office PC or Tally. { since, last } or null. */
function tallyLineOff() {
  const s = TallySendLine.sendLineState();
  return s.running && s.officeDown ? { since: s.offSince || null, last: s.at || null } : null;
}
const mayExport = (user) => user.role === 'Admin' || Perm.can(user, 'exportToTally');
/** This approver may not send to Tally: say so, and tell the owner that it waits for him. */
function waitsForTally(id, user) {
  const order = OrderStore.getOrder(id);
  if (!order || !['Approved', 'Partially Approved'].includes(order.status) || order.tally_export_status === 'Exported') return {};
  try {
    Iam.notify({ roleTarget: 'Admin', firm: order.firm, module: 'Orders', entityType: 'order', entityId: order.id, priority: 'High', party: order.retailer_ledger_name,
      title: 'Approved order waits to go into Tally', message: `${order.order_number} · ${order.retailer_ledger_name} · approved by ${user.name}. Open it and press "Send to Tally".` });
  } catch {  }
  return { tallyWaits: `${order.order_number} approved. It is not in Tally yet: your login cannot send to Tally, so the owner has been told to send it.` };
}
app.post('/api/orders/:id/approve', requirePerm('approveOrders'), async (req, res) => {
  try {
    const id = req.params.id;
    const changed = Orders.approvable(id) ? Orders.changedAnswer(id, req.body?.seen) : null;
    if (changed) return res.json(changed);
    const ask = askFirst(Orders.approvable(id) ? Orders.approvalAsks(id, { said: saidYes(req.body) }) : []);
    if (ask) return res.json(ask);
    const r = Orders.approveOrder(id, { author: req.user.name, role: req.user.role, note: req.body?.note, overrideReason: req.body?.overrideReason });
    if (r?.ok !== false && !mayExport(req.user)) return res.json({ ...r, ...waitsForTally(id, req.user) });
    if (r?.ok === false || req.body?.sendToTally === false) return res.json(r);
    let tally = null;
    try {
      const p = TallySendLine.sendLineState().running
        ? TallySendLine.enqueue(id, { author: req.user?.name })
        : await TallyExport.pushOrderWithin(id, { author: req.user?.name });
      tally = { status: p.status, ...(p.body || {}) };
    } catch (e) { tally = { ok: false, error: String(e.message || e) }; }
    res.json({ ...(r || {}), tally });
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/orders/:id/partial-approve', requirePerm('approveOrders'), wrap((req) => {
  const changed = Orders.approvable(req.params.id) ? Orders.changedAnswer(req.params.id, req.body?.seen) : null;
  if (changed) return changed;
  const wanted = new Map((req.body?.items || []).map((p) => [Number(p.orderItemId), p]));
  const ask = askFirst(Orders.approvable(req.params.id) ? Orders.approvalAsks(req.params.id, { said: saidYes(req.body), qtyOf: (it) => Orders.patchedQty(it, wanted.get(it.id)) }) : []);
  if (ask) return ask;
  const r = Orders.partialApproveOrder(req.params.id, { author: req.user.name, role: req.user.role, items: req.body?.items || [], note: req.body?.note, overrideReason: req.body?.overrideReason });
  if (r?.ok !== false && !mayExport(req.user)) return { ...r, ...waitsForTally(req.params.id, req.user) };
  if (r?.ok === false || req.body?.sendToTally === false || !TallySendLine.sendLineState().running) return r;
  const now = Orders.getOrderDetail(req.params.id)?.order;
  if (!['Approved', 'Partially Approved'].includes(now?.status) || now.tally_export_status === 'Exported') return r;
  return { ...r, tally: { status: 202, ...(TallySendLine.enqueue(req.params.id, { author: req.user?.name }).body || {}) } };
}));
app.post('/api/orders/:id/reject', requirePerm('approveOrders'), wrap((req) => {
  const result = Orders.rejectOrder(req.params.id, { author: req.user.name, role: req.user.role, reason: req.body?.reason, shopMessage: req.body?.shopMessage });
  if (result.ok) {
    recordLedgerEventSafely(() => {
      const detail = Orders.getOrderDetail(req.params.id);
      if (detail.ok) SalesTargetEvents.recordOrderCancelled(detail.order, { reason: req.body?.reason || 'Order rejected', author: req.user.name });
    });
  }
  return result;
}));
app.post('/api/orders/:id/hold', requirePerm('approveOrders'), wrap((req) => {
  const r = Orders.holdOrder(req.params.id, { author: req.user.name, role: req.user.role, reason: req.body?.reason });
  if (r?.ok !== false && r?.order) tellShopOfHold(r.order.firm, r.order.retailer_ledger_name, { holdId: r.order.linked_hold_id, shopReads: req.body?.shopReads, reason: req.body?.reason, amount: r.order.outstanding_amount, orderNumber: r.order.order_number });
  return r;
}));
app.post('/api/orders/:id/release-hold', requirePerm('approveOrders'), wrap((req) => askFirst(saidYes(req.body).includes('stock') ? [] : Orders.releaseAsks(req.params.id)) || Orders.releaseHold(req.params.id, { author: req.user.name, role: req.user.role, note: req.body?.note })));
app.post('/api/orders/:id/cancel', requireOrderAction, wrap((req) => {
  const result = Orders.cancelOrder(req.params.id, { author: req.user?.name || req.body.author, role: req.user?.role, reason: req.body?.reason, shopMessage: req.body?.shopMessage });
  if (result.ok) {
    recordLedgerEventSafely(() => {
      const detail = Orders.getOrderDetail(req.params.id);
      if (detail.ok) SalesTargetEvents.recordOrderCancelled(detail.order, { reason: req.body?.reason || 'Order cancelled', author: req.user?.name || req.body.author });
    });
  }
  return result;
}));
const APPROVED_STATES = ['Approved', 'Partially Approved', 'Sent to Dispatch', 'Dispatched', 'Partially Dispatched', 'Delivered'];
/** Once the office has approved an order, its lines are changed only by people who may approve. */
const alreadyApproved = (o) => !!o && (APPROVED_STATES.includes(o.status) || (o.status === 'Payment Hold' && APPROVED_STATES.includes(o.pre_hold_status)) || (o.status === 'Shortage Pending' && !!o.approved_at));
app.post('/api/orders/:id/items/:itemId', requireOrderAction, wrap((req) => {
  if (req.user.role !== 'Admin' && !Perm.can(req.user, 'approveOrders') && alreadyApproved(OrderStore.getOrder(req.params.id))) refuse(403, 'This order is approved. Ask the office to change it.');
  const line = req.body?.rate == null ? null : Orders.getOrderDetail(req.params.id)?.items?.find((it) => it.id === Number(req.params.itemId));
  const rateBad = line && LevelAccess.lineRateRefusal(req.user, { rate: req.body.rate, currentRate: line.rate });
  if (rateBad) return { ok: false, error: rateBad };
  const ask = askFirst(Orders.editAsks(req.params.id, req.params.itemId, { quantity: req.body?.quantity, rate: req.body?.rate, stockItemName: req.body?.stockItemName }, { said: saidYes(req.body) }));
  if (ask) return ask;
  const result = Orders.editOrderItem(req.params.id, req.params.itemId, { quantity: req.body?.quantity, rate: req.body?.rate, stockItemName: req.body?.stockItemName }, { author: req.user.name, role: req.user.role });
  if (result.ok) {
    recordLedgerEventSafely(() => {
      const detail = Orders.getOrderDetail(req.params.id);
      if (detail.ok) {
        SalesTargetEvents.recordOrderEdited(detail.order, {
          before: { item: result.item?.stock_item_name, ...result.itemBefore, orderTotal: result.orderTotalBefore },
          after: { item: result.item?.stock_item_name, quantity: result.item?.ordered_qty, rate: result.item?.rate, amount: result.item?.amount, orderTotal: result.totalAmount },
          editSource: 'item_edit', author: req.user.name,
        });
      }
    });
  }
  return result;
}));
app.post('/api/orders/:id/send-to-dispatch', requirePerm('approveOrders'), wrap((req) => Orders.markSentToDispatch(req.params.id, { author: req.user.name, role: req.user.role, overrideReason: req.body?.overrideReason })));
app.post('/api/orders/:id/reopen', requirePerm('approveOrders'), wrap((req) => {
  const result = Orders.reopenOrder(req.params.id, { author: req.user.name, role: req.user.role, reason: req.body?.reason });
  if (result.ok) {
    recordLedgerEventSafely(() => {
      const detail = Orders.getOrderDetail(req.params.id);
      if (detail.ok) SalesTargetEvents.recordOrderEdited(detail.order, { editSource: 'reopened', author: req.user.name, reason: req.body?.reason || 'Order reopened' });
    });
  }
  return result;
}));
app.post('/api/orders/:id/tally-export-status', requirePerm('exportToTally'), wrap((req) => Orders.recordTallyExport(req.params.id, { status: req.body.status, voucherNumber: req.body.voucherNumber, author: req.user.name })));

const SYNC_KIT_DIR = path.join(DATA_ROOT, 'downloads');
function syncKitRelease() {
  try { return JSON.parse(readFileSyncFs(path.join(SYNC_KIT_DIR, 'sync-client.json'), 'utf8')); } catch { return null; }
}
app.get('/api/native/sync-client/latest', requireAuth, requireAdmin, (req, res) => {
  const release = syncKitRelease();
  if (!release || !existsSync(path.join(SYNC_KIT_DIR, path.basename(release.filename || '')))) return res.status(404).json({ error: 'No build published' });
  res.json({ release });
});
app.get('/api/native/sync-client/download', requireAuth, requireAdmin, (req, res) => {
  const release = syncKitRelease();
  const file = release && path.join(SYNC_KIT_DIR, path.basename(release.filename || ''));
  if (!file || !existsSync(file)) return res.status(404).json({ error: 'No build published' });
  try { IamDirectory.audit({ userName: req.user?.name, module: 'Avatar Sync', action: 'Office PC kit downloaded', entityType: 'sync_kit', entityId: release.version }); } catch {  }
  res.download(file, release.filename);
});

/** Drafts hold rates, so only people who make or approve orders open them. A salesman sees his own and his juniors'. */
function requireDraftReader(req, res, next) {
  if (req.user && (req.user.role === 'Admin' || Perm.can(req.user, 'createOrders') || Perm.can(req.user, 'approveOrders'))) return next();
  return res.status(req.user ? 403 : 401).json({ ok: false, error: 'Order drafts are not open for your login.' });
}
app.get('/api/order-drafts', requireDraftReader, wrap((req) => ({ rows: OrderDrafts.listDrafts({ firm: req.query.firm, status: req.query.status, createdBy: req.query.mine === '1' ? req.user?.name : undefined, sourceChannel: req.query.sourceChannel }).filter((d) => VisitScope.draftInScope(req.user, d)) })));
app.get('/api/order-drafts/:id', requireDraftReader, wrap((req) => {
  const draft = OrderDrafts.getDraft(req.params.id);
  return draft ? { ok: true, draft } : refuse(404, 'This order draft was not found.');
}));
app.get('/api/order-drafts/:id/audit', requirePerm('viewAuditLogs'), wrap((req) => ({ rows: OrderDrafts.listAudit(req.params.id) })));
app.post('/api/order-drafts', requirePerm('createOrders'), VisitAccess.shopAccessMiddleware((req) => ({ firm: req.body?.firm, ledger: req.body?.retailerLedgerName })), wrap((req) => {
  const credited = FirmScope.resolveOrderSalesman({
    user: req.user,
    requestedSalesman: req.body.salesman,
    profileFor: (userId) => Iam.getSalesmanProfileByUserId(userId),
  });
  if (!credited.ok) return { ok: false, error: credited.error };
  return OrderDrafts.createDraftFromText({
    firm: req.body.firm, retailerLedgerName: req.body.retailerLedgerName, retailerLedgerId: req.body.retailerLedgerId,
    salesman: credited.salesman, text: req.body.text, author: req.user?.name,
    sourceChannel: req.body.sourceChannel || 'desktop_manual', sourceReference: req.body.sourceReference, salesmanNote: req.body.note || null,
  });
}));
app.post('/api/order-drafts/paste-chat', requirePerm('createOrders'), wrap((req) => OrderDrafts.createDraftsFromPastedChat({
  firm: req.body.firm, text: req.body.text, author: req.user?.name, sourceChannel: req.body.sourceChannel || 'desktop_paste', sourceReference: req.body.sourceReference,
})));
app.post('/api/order-drafts/preview', requirePerm('createOrders'), wrap((req) => OrderDrafts.previewText({
  firm: req.body.firm, retailerLedgerName: req.body.retailerLedgerName || null, text: String(req.body.text || '').slice(0, 5000), salesman: req.user?.name, author: req.user?.name,
  mayActOn: (firm, ledger) => !VisitAccess.isFieldUser(req.user) || VisitAccess.mayActOnShop(req.user, firm, ledger).ok,
})));
app.post('/api/order-drafts/:id/lines/:lineId/correct', requirePerm('createOrders'), wrap((req) => OrderDrafts.correctLine({
  draftId: req.params.id, lineId: Number(req.params.lineId), chosenItemName: req.body.chosenItemName, quantity: req.body.quantity,
  unit: req.body.unit, remove: !!req.body.remove, restore: !!req.body.restore, author: req.user?.name, remember: req.body.remember,
})));
app.post('/api/order-drafts/:id/retailer', requirePerm('createOrders'), VisitAccess.shopAccessMiddleware((req) => { const d = OrderDrafts.getDraft(req.params.id); return { firm: d?.firm, ledger: req.body?.retailerLedgerName }; }), wrap((req) => OrderDrafts.setDraftRetailer({
  draftId: req.params.id, retailerLedgerName: req.body.retailerLedgerName, retailerLedgerId: req.body.retailerLedgerId, author: req.user?.name,
})));
app.post('/api/order-drafts/:id/submit', requirePerm('createOrders'), VisitAccess.shopAccessMiddleware((req) => { const d = OrderDrafts.getDraft(req.params.id); return d ? { firm: d.firm, ledger: d.retailer_ledger_name ?? d.retailerLedgerName } : null; }), wrap((req) => OrderDrafts.submitDraft({
  draftId: req.params.id, author: req.user?.name, role: req.user?.role, acknowledgeWarnings: !!req.body.acknowledgeWarnings, quick: req.body.quick === true,
})));
app.post('/api/order-drafts/:id/discard', requirePerm('createOrders'), wrap((req) => OrderDrafts.discardDraft({ draftId: req.params.id, author: req.user?.name, note: req.body.note })));

app.get('/api/field-force/overview', wrap((req) => FieldForce.getOverview({ firm: req.query.firm, userIds: VisitAccess.isFieldUser(req.user) ? Perm.visibleSalesmanUserIds(req.user) : null })));
app.get('/api/field-force/attendance/today', requireAuth, wrap((req) => ({ ok: true, attendance: FieldForce.myAttendanceToday(req.user.id) })));
const ownTeamOnly = (req, rows) => {
  if (!req.user || (req.user.role !== 'Salesman' && req.user.role !== 'Senior Salesman')) return rows;
  const ids = Perm.visibleSalesmanUserIds(req.user);
  if (ids === null) return rows;
  const allowed = new Set(ids.map(Number));
  return rows.filter((r) => allowed.has(Number(r.user_id)));
};
app.get('/api/field-force/attendance', wrap((req) => ({ rows: FieldForce.withPersonNames(ownTeamOnly(req, FieldForce.listAttendance({ month: req.query.month, date: req.query.date, salesman: req.query.salesman }))) })));
app.post('/api/field-force/check-in', requireAuth, wrap((req) => orStatus(FieldForce.checkIn({ userId: req.user.id, userName: req.user.name, firm: req.body.firm, lat: req.body.lat, lng: req.body.lng, note: req.body.note, noGpsReason: req.body.noGpsReason }))));
app.post('/api/field-force/check-out', requireAuth, wrap((req) => orStatus(FieldForce.checkOut({ userId: req.user.id, lat: req.body.lat, lng: req.body.lng }))));
app.get('/api/field-force/visits', wrap((req) => {
  const oneShopOpen = !!req.query.retailer && !!req.query.firm && req.query.firm !== '__combined__'
    && VisitAccess.seesAllShops(req.user) && VisitAccess.accessTo(req.user, req.query.firm, req.query.retailer) === 'all';
  const rows = FieldForce.withPersonNames((oneShopOpen ? (_req, r) => r : ownTeamOnly)(req, FieldForce.listVisits({ firm: req.query.firm, flagOnly: req.query.flagOnly === '1', retailer: req.query.retailer, salesman: req.query.salesman, month: req.query.month, from: VisitHistory.ymdParam(req.query.from), to: VisitHistory.ymdParam(req.query.to) })));
  return { rows: req.query.withTown === '1' ? VisitHistory.withShopTown(rows) : rows };
}));
app.post('/api/field-force/visits/start', requireAuth, wrap((req) => {
  if (VisitAccess.isFieldUser(req.user) && req.body?.firm && !Perm.canViewFirm(req.user, req.body.firm)) return { ok: false, error: 'Your login does not open this company.' };
  orStatus(VisitScope.unknownShopRefusal(req.body?.firm, req.body?.retailerLedgerName));
  const started = orStatus(FieldForce.startVisit({ firm: req.body.firm, retailerLedgerName: req.body.retailerLedgerName, userId: req.user.id, userName: req.user.name, lat: req.body.lat, lng: req.body.lng, accuracy: req.body.accuracy, note: req.body.note }));
  if (started?.ok && !started.alreadyRunning) Object.assign(started, VisitScope.noticeOutOfScopeVisit({ user: req.user, firm: req.body.firm, retailerLedgerName: req.body.retailerLedgerName, visitId: started.id }));
  return started;
}));
app.get('/api/field-force/visit-retailers', requireAuth, wrap((req) => VisitScope.visitRetailerSearch({ user: req.user, firm: req.query.firm, search: req.query.search || '', limit: Math.min(200, Number(req.query.limit) || 60) })));
app.post('/api/field-force/visit-party', requireAuth, wrap((req) => VisitAccess.grantFromSearch({ user: req.user, firm: req.body?.firm, ledger: req.body?.retailerLedgerName, source: req.body?.source === 'search' ? 'search' : 'visit-search' })));
app.get('/api/field-force/my-companies', requireAuth, wrap((req) => VisitScope.myCompanies({ user: req.user, companies: (listCompanies().companies || []) })));
app.get('/api/field-force/visits/open', requireAuth, wrap((req) => { const visits = FieldForce.runningVisitsFor(req.user.id, req.query.firm); return { ok: true, visit: visits[0] || null, visits }; }));
app.get('/api/team/summary', requireAuth, wrap((req) => TeamSummary.teamSummary({ user: req.user, firm: req.query.firm })));
app.get('/api/field-force/today-shops', requireAuth, wrap((req) => TodayShops.todayShops({ user: req.user, firm: req.query.firm, limit: req.query.limit })));
function requireOwnVisit(req, res, next) {
  const visit = FieldForce.getVisit(Number(req.params.id));
  const bad = visit ? VisitScope.endVisitRefusal(req.user, visit) : { status: 404, error: 'This visit was not found.' };
  return bad ? res.status(bad.status).json({ ok: false, error: bad.error }) : next();
}
app.post('/api/field-force/visits/:id/end', requireAuth, requireOwnVisit, wrap((req) => FieldForce.endVisit(Number(req.params.id), { orderCreated: req.body.orderCreated, orderRef: req.body.orderRef, noOrderReason: req.body.noOrderReason, longVisitReason: req.body.longVisitReason, locationMismatchReason: req.body.locationMismatchReason, endAccuracy: req.body.endAccuracy, photoDataUrl: req.body.photoDataUrl, note: req.body.note, author: req.user.name })));
app.post('/api/field-force/visits/:id/review', requirePerm('manageUsers'), wrap((req) => {
  if (!FieldForce.REVIEW_STATUSES.includes(req.body?.status)) return { ok: false, error: 'Pick OK or Not OK.' };
  return orStatus(FieldForce.reviewVisit(Number(req.params.id), { status: req.body.status, note: req.body.note, moveShopHere: req.body.moveShopHere === true, author: req.user.name }));
}));
app.get('/api/field-force/visits/:id/photo', requireAuth, (req, res) => {
  const visit = FieldForce.getVisit(Number(req.params.id));
  if (!visit || !visit.photo_path) return res.status(404).json({ error: 'No photo for this visit' });
  const canViewAll = Policy.viewsAllFirms(req.user, Perm.can(req.user, 'viewAllFirms'));
  const bad = Policy.firmBoundaryViolation(req.user, visit.firm, canViewAll);
  if (bad) return res.status(bad.status).json({ error: bad.error });
  const absolutePath = FieldForce.resolveVisitPhotoPath(visit.photo_path);
  if (!absolutePath) return res.status(404).json({ error: 'Photo file not found' });
  res.type('image/jpeg').sendFile(absolutePath);
});
app.get('/api/field-force/visit-reasons', wrap(() => FieldForce.VISIT_REASONS));
app.get('/api/field-force/settings', wrap(() => FieldForce.getSettings()));
app.post('/api/field-force/settings', requirePerm('manageUsers'), wrap((req) => orStatus(FieldForce.saveSettings({ ...req.body, author: req.user?.name }))));
app.get('/api/field-force/audit-log', requirePerm('viewAuditLogs'), wrap(() => ({ rows: FieldForce.listAudit() })));

const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  if (req.user.role !== 'Admin' && !roles.includes(req.user.role)) return res.status(403).json({ error: 'Not permitted' });
  next();
};
(await import('./lib/accountsRoutes.mjs')).mountAccountsRoutes(app, { requireRole, resolveWarehouses });
const NOTICE_UPLOAD_DIR = path.join(DATA_ROOT, 'uploads/schemes');
mkdirSync(NOTICE_UPLOAD_DIR, { recursive: true });
const noticeUpload = uploader({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, NOTICE_UPLOAD_DIR),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${path.extname(file.originalname).slice(0, 10)}`),
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const CHAT_UPLOAD_DIR = path.join(DATA_ROOT, 'uploads/chat');
mkdirSync(CHAT_UPLOAD_DIR, { recursive: true });
const chatUpload = uploader({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, CHAT_UPLOAD_DIR),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.upload`),
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
});
const readFileHead = (full, size = 16) => {
  try {
    const fd = openSync(full, 'r');
    try { const b = Buffer.alloc(size); const n = readSync(fd, b, 0, size, 0); return b.subarray(0, n); } finally { closeSync(fd); }
  } catch { return Buffer.alloc(0); }
};
function checkChatPhoto(req, res, next) {
  if (!req.file) return next();
  const full = path.join(CHAT_UPLOAD_DIR, req.file.filename);
  const type = SecRules.chatImageType(readFileHead(full));
  if (!type) {
    try { unlinkSync(full); } catch {  }
    return res.status(400).json({ ok: false, error: 'Send a photo (JPEG, PNG or WebP).' });
  }
  const finalName = req.file.filename.replace(/.upload$/, '') + type.ext;
  try { renameSync(full, path.join(CHAT_UPLOAD_DIR, finalName)); } catch (e) {
    try { unlinkSync(full); } catch {  }
    return res.status(500).json({ ok: false, error: String(e.message || e) });
  }
  req.file.filename = finalName;
  req.file.mimetype = type.mime;
  return next();
}

const chatAttachment = (req) => (req.file
  ? { path: req.file.filename, name: req.file.originalname, mime: req.file.mimetype, size: req.file.size }
  : null);

app.get('/api/chat/conversations', wrap((req) => Chat.listConversations({ user: req.user })));
app.post('/api/chat/direct', wrap((req) => Chat.openDirect({ user: req.user, otherUserId: req.body?.userId })));
app.post('/api/chat/groups', wrap((req) => Chat.createGroup({ user: req.user, title: req.body?.title, memberIds: req.body?.memberIds })));
app.post('/api/chat/groups/:id/members', wrap((req) => Chat.addToGroup({ user: req.user, conversationId: req.params.id, userIds: req.body?.userIds })));
app.post('/api/chat/groups/:id/leave', wrap((req) => Chat.leaveGroup({ user: req.user, conversationId: req.params.id })));
app.post('/api/chat/groups/:id/delete', wrap((req) => Chat.deleteGroup({ user: req.user, conversationId: req.params.id })));
app.get('/api/chat/conversations/:id/messages', wrap((req) => Chat.listMessages({
  user: req.user, conversationId: req.params.id, limit: req.query.limit, beforeId: req.query.beforeId,
})));
app.post('/api/chat/conversations/:id/messages', chatUpload.single('photo'), checkChatPhoto, wrap((req) => Chat.sendMessage({
  user: req.user, conversationId: req.params.id, body: req.body?.body, replyToId: req.body?.replyToId,
  attachment: chatAttachment(req),
})));
app.get('/api/chat/unread', wrap((req) => Chat.unreadCount({ user: req.user })));
app.post('/api/chat/conversations/:id/payment', chatUpload.single('photo'), checkChatPhoto, companyBoundary.formFields, wrap((req) => { if (String(req.body?.retailer || '').trim()) needsShop(req.body.firm, req.body.retailer, (firm, name) => Chat.resolveRetailer(firm, name)); return Chat.reportPayment({
  user: req.user, conversationId: req.params.id, body: req.body?.body, firm: req.body?.firm,
  retailer: req.body?.retailer, amount: req.body?.amount, mode: req.body?.mode,
  reference: req.body?.reference, collectedOn: req.body?.collectedOn, attachment: chatAttachment(req),
}); }));
app.post('/api/chat/payments/:messageId/status', wrap((req) => Chat.settlePayment({
  user: req.user, messageId: req.params.messageId, status: req.body?.status, note: req.body?.note,
})));
app.get('/api/chat/payments', wrap((req) => Chat.paymentInbox({ user: req.user, status: req.query.status, firm: req.query.firm })));
app.get('/api/chat/attachments/:messageId', (req, res) => {
  const found = Chat.attachmentFor({ user: req.user, messageId: req.params.messageId });
  if (!found) return res.status(404).json({ error: 'Not found' });
  const full = path.join(CHAT_UPLOAD_DIR, found.path);
  for (const [name, value] of Object.entries(SecRules.chatServeHeaders(readFileHead(full), found.name))) res.setHeader(name, value);
  return res.sendFile(full);
});
app.get('/api/chat/people', wrap((req) => ({
  rows: People.pickerRows(Iam.listUsers().filter((u) => u.active && u.id !== req.user?.id), { showLogin: false })
    .map((p) => ({ id: p.id, name: p.name, role: p.role, hint: p.hint, lookAlike: p.lookAlike })),
})));

app.get('/api/schemes/overview', wrap((req) => Scheme.getSchemeOverview({ firm: req.query.firm })));
const schemeAudience = (req) => ({ user: req.user ? { id: req.user.id, role: req.user.role } : null, canSeeAll: Perm.can(req.user, 'createSchemes') });
app.get('/api/schemes', wrap((req) => ({ rows: SchemeStore.listSchemes({ firm: req.query.firm, status: req.query.status, ...schemeAudience(req) }) })));
app.get('/api/schemes/audit-log', requirePerm('viewAuditLogs'), wrap((req) => ({ rows: SchemeStore.listAudit(req.query.limit ? Number(req.query.limit) : undefined) })));

app.get('/api/schemes/notices', wrap((req) => ({ rows: SchemeStore.listNotices({ firm: req.query.firm, userName: req.user?.name, ...schemeAudience(req) }) })));
function checkNoticeFile(req, res, next) {
  if (!req.file) return next();
  const type = noticeFileType(req.file.originalname, fileHead(req.file.path));
  if (!type) return res.status(400).json({ ok: false, error: NOTICE_REFUSED });
  req.file.mimetype = type.mime;
  return next();
}
/** The notice when this login may read it: its company is checked for every record number, here its readers are. */
function noticeFor(req) {
  const notice = SchemeStore.getNotice(Number(req.params.id));
  return notice && SchemeStore.audienceIncludes(notice.for_users, req.user, Perm.can(req.user, 'createSchemes')) ? notice : null;
}
app.post('/api/schemes/notices', requirePerm('createSchemes'), dropRefusedFile, noticeUpload.single('file'), checkNoticeFile, companyBoundary.formFields, wrap((req) => SchemeStore.createNotice({
  schemeId: req.body.schemeId ? Number(req.body.schemeId) : null, firm: req.body.firm || null,
  title: req.body.title, description: req.body.description || null,
  fileName: req.file?.originalname || null, filePath: req.file?.filename || null,
  fileMime: req.file?.mimetype || null, fileSize: req.file?.size || null,
  postedBy: req.user.name, forUsers: req.body.forUsers || null,
})));
app.get('/api/schemes/notices/:id/file', (req, res) => {
  const notice = noticeFor(req);
  const full = notice?.file_path ? path.join(NOTICE_UPLOAD_DIR, path.basename(notice.file_path)) : '';
  if (!full || !existsSync(full)) return res.status(404).json({ ok: false, error: 'No file on this notice' });
  return res.download(full, notice.file_name || notice.file_path);
});
app.post('/api/schemes/notices/:id/ack', requireAuth, wrap((req) => (!noticeFor(req) ? refuse(404, 'This notice was not found.') : SchemeStore.acknowledgeNotice(Number(req.params.id), req.user.name, req.user.role))));
app.get('/api/schemes/notices/:id/acks', requirePerm('createSchemes'), wrap((req) => ({ rows: SchemeStore.listAcks(Number(req.params.id)) })));
app.post('/api/schemes/notices/:id/delete', requirePerm('createSchemes'), wrap((req) => {
  const r = SchemeStore.deleteNotice(Number(req.params.id), req.user.name);
  if (r.filePath) { try { unlinkSync(path.join(NOTICE_UPLOAD_DIR, r.filePath)); } catch {} }
  return { ok: r.ok };
}));

app.get('/api/schemes/retailer-items', wrapScoped((req) => Scheme.getRetailerSchemeHistory({ firm: req.query.firm, retailer: req.query.retailer }), 'rows'));

app.get('/api/schemes/:id', wrap((req) => ({ ok: true, scheme: SchemeStore.getScheme(Number(req.params.id)) })));
app.get('/api/schemes/:id/progress', wrapScoped((req) => Scheme.getSchemeProgress(Number(req.params.id)), 'bySalesman'));
app.get('/api/schemes/:id/reports', wrap((req) => Scheme.getSchemeReports(Number(req.params.id))));
app.get('/api/schemes/:id/items', wrapScoped((req) => ({ items: SchemeStore.listSchemeItems({ schemeId: Number(req.params.id), salesman: req.query.salesman, status: req.query.status }) }), 'items'));
app.get('/api/schemes/:id/not-buying', wrapScoped((req) => SchemesNotBuying.shopsNotBuyingYet(Number(req.params.id), { user: req.user, refresh: req.query.refresh === '1' }), 'rows'));
const schemeSalesNow = (row) => { if (row?.id) { try { Scheme.syncSchemeItems(row.id); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.warn(`  Scheme ${row.id} sales check: ${e?.message || e}`); } } return row; };
app.post('/api/schemes', requirePerm('createSchemes'), wrap((req) => needsFields(req, { name: 'a name', firm: 'the company', productFilterValue: 'the item', startDate: 'the start date', endDate: 'the end date' }) && schemeSalesNow(SchemeStore.createScheme({ ...req.body, createdBy: req.user.name }))));
app.post('/api/schemes/:id', requirePerm('createSchemes'), wrap((req) => schemeSalesNow(SchemeStore.updateScheme(Number(req.params.id), req.body, req.user.name))));
{
  const run = labelled('scheme sales', () => {
    try { Scheme.syncActiveSchemes({ booksReady: (firm) => (firm === '__combined__' ? (listCompanies().companies || []).filter((c) => !/testing/i.test(c.name || c.key)).every((c) => isCompanyLoaded(c.key)) : isCompanyLoaded(firm)) }); }
    catch (e) { if (e?.code !== 'BOOKS_LOADING') console.warn(`  Scheme sales check waits: ${e?.message || e}`); }
  });
  setTimeout(run, 4 * 60_000).unref();
  setInterval(run, 30 * 60_000).unref();
}
app.post('/api/schemes/:id/sync', requirePerm('createSchemes'), wrap((req) => Scheme.syncSchemeItems(Number(req.params.id))));
app.post('/api/schemes/items/:id/accountant-verify', requireRole('Accountant'), wrap((req) => Scheme.accountantVerify(Number(req.params.id), { ...req.body, author: req.user.name })));
app.post('/api/schemes/items/:id/salesman-verify', requireRole('Salesman', 'Senior Salesman'), wrap((req) => Scheme.salesmanVerify(Number(req.params.id), { ...req.body, author: req.user.name })));
app.post('/api/schemes/items/:id/return', requirePerm('manageDispatch'), wrap((req) => Scheme.markReturned(Number(req.params.id), { reason: req.body.reason, author: req.user.name })));
app.post('/api/schemes/items/:id/reject', requirePerm('approveOrders'), wrap((req) => Scheme.markRejected(Number(req.params.id), { reason: req.body.reason, author: req.user.name })));

app.get('/api/tasks/overview', wrap((req) => Tasks.getOverview({ firm: req.query.firm, only: (rows) => tasksSeenBy(req, rows) })));
app.get('/api/tasks/types', wrap(() => ({ types: Tasks.TASK_TYPES, autoTrackable: Tasks.TASK_TYPES.filter((t) => Tasks.isAutoTrackable(t)) })));
app.get('/api/tasks/assignees', requirePerm('createTasks'), wrap((req) => { const team = taskTeamOf(req.user); return { rows: People.taskAssignees(req.user).filter((row) => (!team || team.has(Number(row.id))) && !serviceOnlyLogin(row.id)) }; }));
function seesEveryTask(req) {
  const u = req.user;
  return !!u && (u.role === 'Admin' || readsBooks(req) || Perm.can(u, 'createTasks'));
}
function taskOpenTo(req, task) {
  const u = req.user;
  if (!u || !task) return !!u;
  if (seesEveryTask(req) || Number(task.assigned_to_user_id) === Number(u.id)) return true;
  const keep = keepOwnRows(req);
  return keep ? keep([{ ...task, salesman: task.assigned_to_name, salesman_user_id: task.assigned_to_user_id }]).length > 0 : false;
}
function tasksSeenBy(req, tasks) {
  const rows = tasks.map((t) => ({ ...t, salesman: t.assigned_to_name, salesman_user_id: t.assigned_to_user_id }));
  const keep = keepOwnRows(req);
  if (keep) return keep(rows);
  return seesEveryTask(req) ? rows : rows.filter((t) => Number(t.assigned_to_user_id) === Number(req.user?.id));
}
app.get('/api/tasks', wrapScoped((req) => { Tasks.refreshAllOpenTasks(req.query.firm); return { rows: tasksSeenBy(req, Tasks.listTasks({ firm: req.query.firm, status: req.query.status, assignedToUserId: req.query.assignedToUserId, taskType: req.query.taskType })) }; }, 'rows'));
app.get('/api/tasks/audit-log', requirePerm('viewAuditLogs'), wrap((req) => ({ rows: Tasks.listAudit(req.query.limit ? Number(req.query.limit) : undefined) })));
app.get('/api/tasks/:id', (req, res, next) => {
  let task = null;
  try { task = Tasks.getTask(Number(req.params.id)); } catch { task = null; }
  return taskOpenTo(req, task) ? next() : res.status(403).json({ error: 'This task is not given to you.' });
}, wrap((req) => ({ ok: true, task: Tasks.refreshTaskProgress(Number(req.params.id)) })));
const NO_TASKS_HERE = 'This login opens only the Service app, where tasks are not shown. Pick someone else.';
app.post('/api/tasks', requirePerm('createTasks'), (req, res, next) => {
  const team = taskTeamOf(req.user);
  const to = req.body?.assignedToUserId;
  if (to && serviceOnlyLogin(to)) return res.status(400).json({ ok: false, error: NO_TASKS_HERE });
  if (to && ((team && !team.has(Number(to))) || (req.user.role === 'Senior Salesman' && !Perm.canViewSalesman(req.user, to)))) return res.status(403).json({ error: 'You can give tasks to your own salesmen only.' });
  return next();
}, wrap((req) => orStatus(Tasks.createTask({ ...(req.body || {}), createdBy: req.user.name }))));
const taskOwnerOrOffice = (req, res, next) => {
  let task = null;
  try { task = Tasks.getTask(Number(req.params.id)); } catch { task = null; }
  const bad = SecRules.taskStatusRefusal({ user: req.user, task, canCreateTasks: !!req.user && Perm.can(req.user, 'createTasks'), team: taskTeamOf(req.user) });
  return bad ? sendRefusal(res, bad) : next();
};
/** Changing a task: his team's tasks only, never his own points, and a new person must be in his team too. */
const taskChangeAllowed = (req, res, next) => {
  if (req.body?.assignedToUserId && serviceOnlyLogin(req.body.assignedToUserId)) return res.status(400).json({ ok: false, error: NO_TASKS_HERE });
  if (req.user.role === 'Admin') return next();
  const team = taskTeamOf(req.user);
  let task = null;
  try { task = Tasks.getTask(Number(req.params.id)); } catch { task = null; }
  const to = Number(req.body?.assignedToUserId || 0);
  if (to && team && !team.has(to)) return res.status(403).json({ error: 'You can give tasks to your own salesmen only.' });
  if (task && Number(task.assigned_to_user_id) === Number(req.user.id)) {
    const asked = req.body?.points;
    if (/\/delete$/.test(req.path)) return res.status(403).json({ error: 'Ask the owner to delete your own task.' });
    if (asked !== undefined && Number(asked) !== Number(task.points)) return res.status(403).json({ error: 'You cannot change the points of your own task.' });
  }
  return next();
};
app.post('/api/tasks/:id/status', taskOwnerOrOffice, wrap((req) => orStatus(Tasks.markManualStatus(Number(req.params.id), {
  status: req.body.status, note: req.body.note, author: req.user?.name || req.body.author, role: req.user?.role,
  userId: req.user?.id, byOffice: !!req.user && (req.user.role === 'Admin' || Perm.can(req.user, 'createTasks')),
}))));
app.post('/api/tasks/:id/note', taskOwnerOrOffice, wrap((req) => Tasks.addProgressNote(Number(req.params.id), { note: req.body?.note, author: req.user?.name })));
app.post('/api/tasks/:id/review', (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  if (req.user.role === 'Admin') return next();
  let task = null;
  try { task = Tasks.getTask(Number(req.params.id)); } catch { task = null; }
  if (Perm.can(req.user, 'createTasks')) {
    const bad = SecRules.taskStatusRefusal({ user: req.user, task, canCreateTasks: true, team: taskTeamOf(req.user) });
    return bad ? sendRefusal(res, bad) : next();
  }
  if (req.user.role === 'Senior Salesman' && task && Number(task.assigned_to_user_id) !== Number(req.user.id) && Perm.canViewSalesman(req.user, task.assigned_to_user_id)) return next();
  return res.status(403).json({ error: 'Only the owner or the salesman\'s senior checks a task.' });
}, wrap((req) => orStatus(Tasks.reviewTask(Number(req.params.id), { decision: req.body?.decision, note: req.body?.note, author: req.user?.name, userId: req.user?.id, role: req.user?.role }))));
app.post('/api/tasks/:id/edit', requirePerm('createTasks'), taskOwnerOrOffice, taskChangeAllowed, wrap((req) => orStatus(Tasks.editTask(Number(req.params.id), req.body || {}, req.user?.name))));
app.post('/api/tasks/:id/delete', requirePerm('createTasks'), taskOwnerOrOffice, taskChangeAllowed, wrap((req) => Tasks.deleteTask(Number(req.params.id), req.user?.name)));

app.get('/api/advertisement/overview', wrap((req) => Ads.getOverview({ firm: req.query.firm, keepRows: keepOwnRows(req) })));
app.get('/api/advertisement/item-types', wrap(() => ({ rows: Ads.listItemTypes() })));
app.post('/api/advertisement/item-types', requirePerm('approveAdvertisement'), wrap((req) => ({ rows: Ads.addItemType(req.body.name, req.user.name) })));
app.get('/api/advertisement/requests', wrapScoped((req) => ({ rows: Ads.listRequests({ firm: req.query.firm, status: req.query.status, salesman: req.query.salesman, retailer: req.query.retailer }) }), 'rows'));
app.get('/api/advertisement/reports', wrap((req) => Ads.getReports({ firm: req.query.firm, keepRows: keepOwnRows(req) })));
app.get('/api/advertisement/requests/:id', wrap((req) => {
  const request = Ads.getRequest(Number(req.params.id));
  const keep = keepOwnRows(req);
  if (!request || (keep && !keep([request]).length) || !BillAccess.companyOpen(req.user, [request.firm])) throw Object.assign(new Error('This request was not found.'), { status: 404 });
  return { ok: true, request };
}));
app.get('/api/advertisement/requests/:id/context', requirePerm('approveAdvertisement'), wrap((req) => Ads.getDecisionContext(Number(req.params.id))));
app.post('/api/advertisement/requests', requireAuth, wrap((req) => {
  const profile = Iam.listSalesmanProfiles().find((p) => p.userId === req.user.id && p.active);
  const salesman = profile ? (profile.linkedLedgerGroup || profile.salesmanName) : null;
  if (req.body?.firm && req.body.firm !== '__combined__' && !BillAccess.companyOpen(req.user, [String(req.body.firm)])) throw Object.assign(new Error('Your login does not open this company.'), { status: 403 });
  return Ads.createRequest({ ...req.body, salesman, requestedByUserId: req.user.id, requestedByName: req.user.name });
}));
app.post('/api/advertisement/requests/:id/decide', requirePerm('approveAdvertisement'), wrap((req) => Ads.decide(Number(req.params.id), { ...req.body, author: req.user.name })));
app.post('/api/advertisement/requests/:id/issue', requirePerm('approveAdvertisement'), wrap((req) => Ads.markIssued(Number(req.params.id), { ...req.body, author: req.user.name })));
app.post('/api/advertisement/requests/:id/complete', requirePerm('approveAdvertisement'), wrap((req) => Ads.markCompleted(Number(req.params.id), { author: req.user.name })));
app.get('/api/advertisement/for-retailer', requirePerm('manageDispatch'), wrap((req) => ({ rows: Ads.pendingForRetailer({ firm: req.query.firm, retailerLedgerName: req.query.retailer }) })));
app.post('/api/advertisement/requests/:id/dispatch-decision', requirePerm('manageDispatch'), wrap((req) => Ads.dispatchDecision(Number(req.params.id), { packed: req.body.packed, reason: req.body.reason, orderNumber: req.body.orderNumber, author: req.user.name })));
app.get('/api/advertisement/audit-log', requirePerm('viewAuditLogs'), wrap((req) => ({ rows: Ads.listAudit(req.query.limit ? Number(req.query.limit) : undefined) })));

/** Nothing typed or pasted: say so, instead of an empty answer that looks like a read order. */
const needsOrderText = (req, res, next) => (String(req.body?.text || '').trim() ? next() : res.status(400).json({ ok: false, error: 'Type or paste the order first.' }));
app.post('/api/ai-order-writer/parse', requireAuth, needsOrderText, async (req, res) => {
  try { res.json(await AiWriter.parseAndMatchOrderAsync({ firm: req.body.firm, text: req.body.text, retailerLedgerName: req.body.retailerLedgerName, salesman: req.body.salesman, author: req.user?.name })); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.post('/api/ai-order-writer/parse-chat', requireAuth, needsOrderText, async (req, res) => {
  try { res.json(await AiWriter.parseWhatsAppChatAsync({ firm: req.body.firm, text: req.body.text, author: req.user?.name })); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.post('/api/ai-order-writer/log/:id/correct', requireAuth, wrap((req) => AiWriter.logCorrection(Number(req.params.id), { chosenItemName: req.body.chosenItemName, author: req.user.name, remember: req.body.remember })));
app.get('/api/ai-order-writer/reports', requirePerm('viewAuditLogs'), wrap((req) => AiWriter.getReports({ firm: req.query.firm })));
app.get('/api/ai-training/products', requirePerm('manageUsers'), wrap((req) => AiWriter.listTrainingProductCandidates({ firm: req.query.firm, query: req.query.q })));
app.get('/api/ai-training', requirePerm('manageUsers'), wrap((req) => AiWriter.listManualTraining({ firm: req.query.firm, query: req.query.q })));
app.post('/api/ai-training/alias', requireAnyPerm('manageUsers', 'approveOrders'), wrap((req) => AiWriter.addManualAlias({ firm: req.body.firm, alias: req.body.alias, itemName: req.body.itemName, author: req.user?.name, orderLine: req.body.orderLine === true })));
app.post('/api/ai-training/note', requirePerm('manageUsers'), wrap((req) => AiWriter.addManualTrainingNote({ firm: req.body.firm, scope: req.body.scope, instruction: req.body.instruction, author: req.user?.name })));
app.delete('/api/ai-training/:type/:id', requirePerm('manageUsers'), wrap((req) => AiWriter.deleteManualTraining({ type: req.params.type, id: req.params.id })));

app.get('/api/search/global', requireAuth, wrap((req) => {
  const opensFirm = VisitAccess.isFieldUser(req.user) ? (firm) => BillAccess.companyOpen(req.user, [firm]) : null;
  const found = Search.globalSearch({ firm: req.query.firm, query: req.query.q, keepRows: keepOwnRows(req), shopsOnly: !readsBooks(req), opensFirm });
  VisitAccess.recordOffered(req.user, found.retailers.map((r) => ({ firm: r.firm, ledgerName: r.title })));
  return found;
}));

app.get('/api/me/preferences', requireAuth, wrap((req) => ({ ok: true, preferences: Iam.getPreferences(req.user.id) })));
app.post('/api/me/preferences', requireAuth, wrap((req) => ({ ok: true, preferences: Iam.setPreferences(req.user.id, req.body || {}) })));


app.get('/api/whatsapp/webhook', (req, res) => {
  const secrets = WhatsAppSecrets.loadSecrets();
  const result = WhatsAppWebhook.verifySubscription(req.query, secrets.verifyToken);
  return result.ok ? res.status(200).send(result.challenge) : res.sendStatus(403);
});

const whatsappMessageQueues = new Map();
function enqueueWhatsAppMessage(message) {
  const key = message.from || '';
  const prior = whatsappMessageQueues.get(key) || Promise.resolve();
  const next = prior
    .catch((error) => console.error('[whatsapp webhook queue]', error))
    .then(() => WhatsApp.ingestInbound(message))
    .catch((error) => console.error('[whatsapp webhook message]', error))
    .then(() => pushInboundEventToCloud({ phoneNormalized: message.from, eventId: message.waMessageId }))
    .catch((error) => console.error('[whatsapp cloud ingest]', error));
  whatsappMessageQueues.set(key, next);
  next.finally(() => { if (whatsappMessageQueues.get(key) === next) whatsappMessageQueues.delete(key); });
}
let whatsappTemplateSyncWork = Promise.resolve();
function enqueueWhatsAppWebhook({ messages, statuses, fields }) {
  if (statuses.length) {
    try { WhatsApp.applyDeliveryStatuses(statuses); }
    catch (error) { console.error('[whatsapp webhook statuses]', error); }
  }
  for (const message of messages) enqueueWhatsAppMessage(message);
  if (fields.some((field) => field === 'message_template_status_update' || field === 'message_template_quality_update')) {
    whatsappTemplateSyncWork = whatsappTemplateSyncWork
      .catch((error) => console.error('[whatsapp webhook queue]', error))
      .then(() => WhatsApp.syncMetaTemplates({ author: 'meta-webhook' }))
      .catch((error) => console.error('[whatsapp webhook template sync]', error));
  }
}

app.post('/api/whatsapp/webhook', async (req, res) => {
  const secrets = WhatsAppSecrets.loadSecrets();
  if (!secrets.appSecret) return res.status(503).json({ error: 'WhatsApp webhook is not configured' });
  const signature = req.get('x-hub-signature-256') || '';
  if (!WhatsAppWebhook.verifySignature(req.rawBody, signature, secrets.appSecret)) return res.sendStatus(401);

  const messages = WhatsAppWebhook.extractInboundMessages(req.body);
  const statuses = WhatsAppWebhook.extractDeliveryStatuses(req.body);
  const fields = WhatsAppWebhook.extractWebhookFields(req.body);
  enqueueWhatsAppWebhook({ messages, statuses, fields });
  return res.sendStatus(200);
});

app.get('/api/whatsapp/status', requireAuth, async (req, res) => { try { res.json(await WhatsApp.moduleStatus({ force: req.query.force === '1' || req.query.force === 'true' })); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
const whatsappKeyForm = () => { const s = WhatsAppSecrets.loadSecrets(); const url = whatsappWebhookUrl(s); return { ok: true, ...WhatsAppSecrets.keyForm(s), webhookUrl: url, ...(url ? {} : { webhookNote: SET_ADDRESS_FIRST }) }; };
app.get('/api/whatsapp/keys', ownerOnly, wrap(() => whatsappKeyForm()));
app.post('/api/whatsapp/keys', ownerOnly, wrap((req) => {
  const out = orStatus(WhatsAppSecrets.saveKeys(req.body));
  WhatsApp.invalidateModuleStatusCache({ keys: true });
  if (out.changed.length) Iam.audit({ userId: req.user.id, userName: req.user.name, role: req.user.role, module: 'WhatsApp Connect', action: 'Keys saved', after: { changed: out.changed } });
  return { ...whatsappKeyForm(), changed: out.changed };
}));
app.get('/api/whatsapp/link-check', requirePerm('manageUsers'), async (req, res) => { try { res.json(req.query.now === '1' ? await WhatsAppWatchdog.checkWhatsAppLink() : WhatsAppWatchdog.status()); } catch (e) { res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.get('/api/whatsapp/meta-health', requireAuth, async (req, res) => { try { res.json(await WhatsApp.getMetaHealth({ force: req.query.force === '1' || req.query.force === 'true' })); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/whatsapp/repair-subscription', requirePerm('manageUsers'), async (req, res) => { try { res.json(await WhatsApp.repairMetaSubscription({ author: req.user?.name })); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.get('/api/whatsapp/inbox', requireAuth, wrap((req) => WhatsApp.listInbox({ filter: req.query.filter, search: req.query.search, folder: req.query.folder })));
app.get('/api/whatsapp/staff', requireAuth, wrap(() => WhatsApp.staffDirectory()));
app.get('/api/whatsapp/conversations/:id/order-paste', requireAuth, wrap((req) => WhatsApp.orderPasteText({ conversationId: Number(req.params.id) })));
app.post('/api/whatsapp/conversations/:id/folder', requireAuth, async (req, res) => { try { res.json(await WhatsApp.setFolder({ conversationId: Number(req.params.id), category: req.body?.category ?? null, author: req.user?.name })); } catch (e) { console.error(e); res.status(500).json({ error: String(e.message || e) }); } });
app.post('/api/whatsapp/conversations/:id/service-handoff', requireAnyPerm('createOrders', 'manageDispatch'), wrap((req) => WhatsApp.serviceHandoff({ conversationId: Number(req.params.id), kind: req.body?.kind, issueText: req.body?.issueText, productName: req.body?.productName, author: req.user?.name })));
app.post('/api/whatsapp/customer-leads/:id/assign', requireAuth, wrap((req) => WhatsApp.assignLead({ id: Number(req.params.id), staff: req.body?.staff, author: req.user?.name })));
app.get('/api/whatsapp/conversations/:id', requireAuth, wrap((req) => WhatsApp.getConversationDetail(Number(req.params.id))));
app.get('/api/whatsapp/conversations/:id/statement-preview', requirePerm('manageCreditControl'), wrap((req) => WhatsApp.previewStatement({
  conversationId: Number(req.params.id),
  from: req.query.from,
  to: req.query.to,
})));
app.get('/api/whatsapp/conversations/:id/reminder-preview', requirePerm('manageCreditControl'), wrap((req) => WhatsApp.previewPaymentReminder({
  conversationId: Number(req.params.id),
})));
app.get('/api/whatsapp/documents/:id/download', requireAuth, (req, res) => {
  try {
    const document = WhatsApp.getDocumentForDownload(Number(req.params.id));
    if (!document) return res.status(404).json({ error: 'Document not found' });
    return res.download(document.file_path, document.filename);
  } catch (error) {
    console.error(error);
    return res.status(500).json({ error: String(error.message || error) });
  }
});
app.get('/api/whatsapp/reminders', requirePerm('manageCreditControl'), wrap((req) => WhatsApp.listPaymentReminders({
  limit: req.query.limit ? Number(req.query.limit) : undefined,
})));
app.get('/api/whatsapp/unknown', requireAuth, wrap(() => WhatsApp.listUnknownNumbers()));
app.get('/api/whatsapp/customer-leads', requireAuth, async (req, res) => {
  try { const C = await import('./lib/whatsappCustomer.mjs'); res.json({ ok: true, rows: C.listLeads() }); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/whatsapp/customer-leads/:id/status', requireAuth, async (req, res) => {
  try { const C = await import('./lib/whatsappCustomer.mjs'); res.json(C.setLeadStatus(req.params.id, req.body?.status || 'contacted')); } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/whatsapp/handovers', requireAuth, wrap((req) => WhatsApp.listHandovers({ status: req.query.status })));
app.get('/api/whatsapp/intents', requireAuth, wrap((req) => WhatsApp.listIntents({ lowOnly: req.query.lowOnly === '1' || req.query.lowOnly === 'true' })));
app.get('/api/whatsapp/drafts', requireAuth, wrap((req) => WhatsApp.listOrderDrafts({ status: req.query.status, search: req.query.search, limit: req.query.limit, offset: req.query.offset })));
app.get('/api/whatsapp/templates', requireAuth, wrap(() => WhatsApp.listTemplates()));
app.get('/api/whatsapp/send-log', requireAuth, wrap((req) => WhatsApp.listSendLog({ limit: req.query.limit ? Number(req.query.limit) : undefined })));
app.get('/api/whatsapp/settings', requirePerm('manageUsers'), wrap(() => ({ ok: true, settings: WhatsApp.getSettings() })));
app.get('/api/whatsapp/phone-index-audit', requireAuth, wrap(() => WhatsApp.getPhoneIndexAudit()));
app.get('/api/whatsapp/messages/:id/trace', requireAuth, wrap((req) => WhatsApp.getMessageTrace(Number(req.params.id))));
app.post('/api/whatsapp/retry-failed-sends', requirePerm('manageUsers'), async (req, res) => { try { res.json(await WhatsApp.retryFailedSends()); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });

app.post('/api/whatsapp/conversations/:id/reply', requireAuth, async (req, res) => { try { res.json(await WhatsApp.sendManualReply({ conversationId: Number(req.params.id), text: req.body.text, author: req.user?.name })); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/whatsapp/conversations/:id/send-menu', requireAuth, async (req, res) => {
  try {
    res.json(await WhatsApp.sendSelfServiceMenu({ conversationId: Number(req.params.id), author: req.user?.name }));
  } catch (e) {
    console.error(e);
    res.status(errorStatus(e)).json({ error: String(e.message || e) });
  }
});
app.post('/api/whatsapp/conversations/:id/statement-send', requirePerm('manageCreditControl'), async (req, res) => {
  try {
    res.json(await WhatsApp.sendStatement({
      conversationId: Number(req.params.id),
      from: req.body.from,
      to: req.body.to,
      author: req.user?.name,
    }));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: String(error.message || error) });
  }
});
app.post('/api/whatsapp/conversations/:id/reminder-send', requirePerm('manageCreditControl'), async (req, res) => {
  try {
    res.json(await WhatsApp.sendPaymentReminder({
      conversationId: Number(req.params.id),
      templateName: req.body.templateName,
      language: req.body.language,
      force: req.body.force === true,
      author: req.user?.name,
    }));
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: String(error.message || error) });
  }
});
app.post('/api/whatsapp/conversations/:id/assign', requireAuth, wrap((req) => WhatsApp.assignConversation({ conversationId: Number(req.params.id), staff: req.body.staff, author: req.user?.name })));
app.post('/api/whatsapp/conversations/:id/auto-answer', requireAuth, wrap((req) => WhatsApp.setAutoAnswerOff({ conversationId: Number(req.params.id), off: req.body?.off === true, author: req.user?.name })));
app.post('/api/whatsapp/conversations/:id/mode', requireAuth, wrap((req) => WhatsApp.setMode({ conversationId: Number(req.params.id), mode: req.body.mode, author: req.user?.name })));
app.post('/api/whatsapp/conversations/:id/resolve', requireAuth, wrap((req) => WhatsApp.resolveConversation({ conversationId: Number(req.params.id), author: req.user?.name })));
app.post('/api/whatsapp/conversations/:id/link', requireAuth, wrap((req) => (req.body?.firm && req.body?.retailerLedgerName && needsShop(req.body.firm, req.body.retailerLedgerName)) || WhatsApp.linkRetailer({ conversationId: Number(req.params.id), retailerLedgerId: req.body.retailerLedgerId, firm: req.body.firm, retailerLedgerName: req.body.retailerLedgerName, author: req.user?.name })));
app.post('/api/whatsapp/conversations/:id/block', requireAuth, wrap((req) => WhatsApp.blockContact({ conversationId: Number(req.params.id), author: req.user?.name })));
app.post('/api/whatsapp/handovers/:id/resolve', requireAuth, wrap((req) => WhatsApp.resolveHandover({ id: Number(req.params.id), author: req.user?.name })));
app.post('/api/whatsapp/intents/:id/review', requireAuth, wrap((req) => WhatsApp.reviewIntent({ id: Number(req.params.id), author: req.user?.name })));
app.post('/api/whatsapp/drafts/:id/approve', requireAnyPerm('createOrders', 'approveOrders'), async (req, res) => { try { res.json(await WhatsApp.approveOrderDraft({ id: Number(req.params.id), author: req.user?.name, priceLevel: req.body?.priceLevel || null })); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/whatsapp/drafts/:id/reject', requireAnyPerm('createOrders', 'approveOrders'), async (req, res) => { try { res.json(await WhatsApp.rejectOrderDraft({ id: Number(req.params.id), author: req.user?.name, note: req.body.note })); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/whatsapp/drafts/:id/correct-line', requireAnyPerm('createOrders', 'approveOrders'), wrap((req) => WhatsApp.correctOrderDraftLine({ draftId: Number(req.params.id), logId: Number(req.body.logId), chosenItemName: req.body.chosenItemName, quantity: req.body.quantity, author: req.user?.name, remember: req.body.remember })));
app.post('/api/whatsapp/templates', requirePerm('manageUsers'), wrap((req) => WhatsApp.addTemplate({ ...req.body, author: req.user?.name })));
app.post('/api/whatsapp/templates/sync-meta', requirePerm('manageUsers'), async (req, res) => { try { res.json(await WhatsApp.syncMetaTemplates({ author: req.user?.name })); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/whatsapp/templates/:id/delete', requirePerm('manageUsers'), wrap((req) => WhatsApp.deleteTemplate({ id: Number(req.params.id) })));
app.post('/api/whatsapp/templates/:id/send-test', requirePerm('manageUsers'), async (req, res) => { try { res.json(await WhatsApp.sendTemplateTest({ conversationId: Number(req.body.conversationId), templateName: req.body.templateName, language: req.body.language, components: req.body.components, author: req.user?.name })); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/whatsapp/settings', requirePerm('manageUsers'), wrap((req) => WhatsApp.saveSettings(req.body, req.user?.name)));
app.post('/api/whatsapp/test-bot', requireAuth, async (req, res) => { try { res.json(await WhatsApp.testBot({ text: req.body.text, phone: req.body.phone })); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/whatsapp/rebuild-index', requireAuth, async (req, res) => { try { res.json(WhatsApp.rebuildPhoneIndex({ author: req.user?.name })); } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); } });
app.post('/api/whatsapp/rebuild-index-after-sync', requirePerm('manageUsers'), async (req, res) => {
  try {
    res.json(await WhatsApp.rebuildPhoneIndexAfterSync({
      author: req.user?.name,
      company: req.body?.company,
      fetchLatest: (company) => SyncControl.getLatest(company),
    }));
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});

function askableCompanies(user) {
  try { return listCompanies().companies.filter((company) => Perm.canViewFirm(user, company.key)).map((company) => ({ id: company.key, name: company.name })); }
  catch { return []; }
}
app.post('/api/ai-command-centre/ask', requirePerm('useAiCommandCentre'), async (req, res) => {
  try { res.json(await AiCommand.askAsync({ firm: req.body.firm, question: req.body.question, prev: req.body.prev, history: req.body.history, author: req.user?.name, companies: askableCompanies(req.user) })); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.get('/api/ai-command-centre/status', requirePerm('useAiCommandCentre'), async (req, res) => {
  try { res.json(await AiCommand.aiStatus()); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});

app.get('/api/ai-command-centre/plan-registries', requirePerm('useAiCommandCentre'), wrap(() => ({
  measures: AiQueryPlan.MEASURES.map((m) => ({ id: m.id, label: m.label })),
  dimensions: AiQueryPlan.DIMENSIONS.map((d) => ({ id: d.id, label: d.label })),
})));
app.post('/api/ai-command-centre/interpret', requirePerm('useAiCommandCentre'), wrap((req) => {
  const plan = AiQueryPlan.interpretQuery(req.body?.question, { firm: req.body?.firm, range: req.body?.range, companies: askableCompanies(req.user) });
  AiQueryPlan.auditEvent({ user: req.user, action: 'interpreted', plan });
  return plan;
}));
app.post('/api/ai-command-centre/plan-preview', requirePerm('useAiCommandCentre'), wrap((req) => {
  const plan = req.body?.plan;
  if (!plan) return { ok: false, error: 'A structured plan is required.' };
  const r = AiQueryPlan.previewQuery(plan, { user: req.user });
  AiQueryPlan.auditEvent({ user: req.user, action: r.ok ? 'previewed' : (r.denied ? 'permission_denied' : 'preview_failed'), plan, rowCount: r.rowCount, error: r.ok ? undefined : r.error });
  return r;
}));
app.post('/api/ai-command-centre/plan-report', requirePerm('useAiCommandCentre'), async (req, res) => {
  const startedAt = Date.now();
  const originalPlan = req.body?.originalPlan || req.body?.plan;
  const finalPlan = req.body?.plan;
  try {
    if (!finalPlan) { res.status(422).json({ error: 'A structured plan is required.' }); return; }
    const r = await AiQueryPlan.buildWorkbookFromPlan(finalPlan, { user: req.user });
    const executionMs = Date.now() - startedAt;
    if (!r.ok) {
      AiQueryPlan.auditEvent({ user: req.user, action: r.denied ? 'permission_denied' : 'export_failed', plan: finalPlan, error: r.error });
      AiQueryPlan.recordHistory({ userId: req.user.id, userName: req.user.name, question: finalPlan.question, originalPlan, finalPlan, firm: finalPlan.firm, status: r.denied ? 'denied' : 'failed', error: r.error, executionMs });
      res.status(r.denied ? 403 : 422).json({ error: r.error });
      return;
    }
    AiQueryPlan.auditEvent({ user: req.user, action: 'exported', plan: finalPlan, rowCount: r.rowCount });
    AiQueryPlan.recordHistory({ userId: req.user.id, userName: req.user.name, question: finalPlan.question, originalPlan, finalPlan, firm: finalPlan.firm, rowCount: r.rowCount, status: 'success', exportFilename: r.filename, executionMs });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${r.filename}"`);
    res.send(Buffer.from(r.buffer));
  } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.get('/api/ai-command-centre/history', requirePerm('useAiCommandCentre'), wrap((req) => ({
  rows: AiQueryPlan.listHistory({ userId: req.user.id, isAdmin: req.user.role === 'Admin', limit: req.query.limit ? Number(req.query.limit) : undefined }),
})));
app.post('/api/ai-command-centre/history/:id/rerun', requirePerm('useAiCommandCentre'), wrap((req) => {
  const entry = AiQueryPlan.getHistoryEntry(Number(req.params.id));
  if (!entry) return { ok: false, error: 'History entry not found.' };
  if (req.user.role !== 'Admin' && entry.user_id !== req.user.id) return { ok: false, error: 'You can only rerun your own past queries.' };
  const r = AiQueryPlan.previewQuery(entry.final_plan, { user: req.user });
  AiQueryPlan.auditEvent({ user: req.user, action: r.ok ? 'rerun' : (r.denied ? 'permission_denied' : 'rerun_failed'), plan: entry.final_plan, rowCount: r.rowCount, error: r.ok ? undefined : r.error });
  return r;
}));

const agentCtx = (req) => ({ role: 'staff', who: { name: req.user?.name, role: req.user?.role }, call: AiAgent.loopback(PORT, req.headers.authorization) });
app.post('/api/ai/agent', requireAuth, async (req, res) => {
  try { res.json(await AiAgent.runAgent({ messages: req.body?.messages, ctx: agentCtx(req) })); }
  catch (e) { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/ai/agent/confirm', requireAuth, async (req, res) => {
  try { res.json(await AiAgent.confirmAction({ action: req.body?.action, ctx: agentCtx(req) })); }
  catch (e) { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/ai/providers', requirePerm('manageUsers'), wrap(() => ({ ok: true, providers: LlmGateway.status() })));
app.get('/api/ai/usage', requirePerm('manageUsers'), wrap((req) => AiAgent.usageReport({ days: Math.min(60, Number(req.query.days) || 7) })));
app.post('/api/ai/providers/keys', requirePerm('manageUsers'), wrap((req) => orStatus(LlmGateway.saveKeys(req.body || {}))));
app.post('/api/ai/providers/test', requirePerm('manageUsers'), async (req, res) => {
  try {
    const only = req.body?.provider ? [String(req.body.provider)] : null;
    const r = await LlmGateway.chat({ messages: [{ role: 'user', content: 'Reply with just: OK' }], private: false, maxTokens: 20, only });
    res.json({ ok: r.ok, provider: r.provider, model: r.model, ms: r.ms, reply: r.ok ? String(r.message?.content || '').slice(0, 80) : undefined, tried: r.tried });
  } catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/ai/settings', requirePerm('manageUsers'), async (req, res) => {
  try { res.json({ settings: AiSettings.getAiSettings(), status: await Ollama.gatewayStatus(), installed: Orchestrator.ollamaInstalled() }); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.post('/api/ai/settings', requirePerm('manageUsers'), async (req, res) => {
  try { const settings = AiSettings.setAiSettings(req.body || {}); res.json({ settings, status: await Ollama.gatewayStatus(), installed: Orchestrator.ollamaInstalled() }); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.post('/api/ai/model-lab/test', requirePerm('manageUsers'), async (req, res) => {
  try { res.json(await Ollama.testGenerate({ prompt: req.body?.prompt, model: req.body?.model, timeoutMs: req.body?.timeoutMs })); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});

app.get('/api/system/status', requireAuth, async (req, res) => {
  try { res.json(statusFor(req.user, await Orchestrator.getSystemStatus())); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.get('/api/system/usage-budget', requirePerm('manageUsers'), (req, res) => {
  try {
    const overview = usageGuard.summary();
    const names = new Map(Iam.listUsers().map((user) => [String(user.id), user.name]));
    overview.topUsers = overview.topUsers.map((row) => ({ ...row, userId: row.subjectKey, subjectKey: names.get(row.subjectKey) || row.subjectKey }));
    res.json(overview);
  } catch (e) {
    console.error(e);
    res.status(errorStatus(e)).json({ error: String(e.message || e) });
  }
});
app.post('/api/system/usage-budget', requirePerm('manageUsers'), wrap((req) => {
  const budgets = UsageGuard.checkNewBudgets(req.body?.budgets, usageGuard.used('write'));
  Orchestrator.setSetting('usageBudgets', JSON.stringify(budgets));
  usageGuard.setBudgets(budgets);
  Iam.audit({ userId: req.user.id, userName: req.user.name, role: req.user.role, module: 'API usage', action: 'Limits changed', after: budgets });
  return { ok: true, budgets };
}));
app.post('/api/system/usage-budget/reset', requirePerm('manageUsers'), wrap((req) => {
  const user = Iam.listUsers().find((u) => String(u.id) === String(req.body?.userId));
  if (!user) refuse(400, 'Pick the person first.');
  usageGuard.resetUser(user.id);
  Iam.audit({ userId: req.user.id, userName: req.user.name, role: req.user.role, module: 'API usage', action: `Today's count reset for ${user.name}` });
  return { ok: true };
}));
app.get('/api/system/backups', ownerOnly, wrap(() => ({ ok: true, ...Backup.status() })));
app.post('/api/system/backups', ownerOnly, async (req, res) => {
  const out = await Backup.backUp();
  Iam.audit({ userId: req.user.id, userName: req.user.name, role: req.user.role, module: 'Backup', action: out.ok ? 'Backup made' : 'Backup failed', after: { file: out.name || null } });
  res.status(out.ok ? 200 : 500).json(out.ok ? { ok: true, name: out.name, ...Backup.status() } : { ok: false, error: out.error });
});
app.post('/api/system/backups/folder', ownerOnly, wrap((req) => {
  const out = Backup.setFolder(req.body?.folder);
  if (!out.ok) refuse(400, out.error);
  return out;
}));
app.get('/api/system/backups/:name/download', ownerOnly, (req, res) => {
  const file = Backup.fileOf(req.params.name);
  if (!file) return res.status(404).json({ ok: false, error: 'This backup is not there any more.' });
  Iam.audit({ userId: req.user.id, userName: req.user.name, role: req.user.role, module: 'Backup', action: 'Backup downloaded', after: { file: req.params.name } });
  res.setHeader('Cache-Control', 'no-store');
  return res.download(file, req.params.name);
});
app.post('/api/system/start-bridge', requireAnyPerm('manageUsers', 'exportToTally'), async (req, res) => {
  try { res.json(await Orchestrator.ensureBridge()); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.post('/api/system/start-ai', requirePerm('manageUsers'), async (req, res) => {
  try { res.json(await Orchestrator.ensureOllama()); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.post('/api/system/bridge-path', requirePerm('manageUsers'), wrap((req) => Orchestrator.setBridgePath(req.body?.path)));
app.post('/api/orchestrator/ensure', requirePerm('manageUsers'), async (req, res) => {
  try {
    const fail = (e) => ({ ok: false, started: false, reason: String((e && e.message) || e) });
    const [bridge, ollama, whatsapp] = await Promise.all([
      Orchestrator.ensureBridge().catch(fail),
      Orchestrator.ensureOllama().catch(fail),
      Orchestrator.ensureWhatsAppBridge().catch(fail),
    ]);
    res.json({ ok: true, bridge, ollama, whatsapp, status: await Orchestrator.getSystemStatus() });
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.post('/api/system/start-whatsapp-bridge', requirePerm('manageUsers'), async (req, res) => {
  try {
    const r = await Orchestrator.ensureWhatsAppBridge();
    Iam.audit({ userName: req.user?.name, module: 'System', action: 'Start WhatsApp bridge', entityType: 'whatsapp_bridge', after: { started: r.started, tunnelRunning: r.tunnelRunning, ok: r.ok } });
    res.json(r);
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/system/health-overview', requireAuth, async (req, res) => {
  try {
    if (req.user.role !== 'Admin') return res.json(statusFor(req.user, await Orchestrator.getSystemStatus()));
    const [status, wa] = await Promise.all([Orchestrator.getSystemStatus(), WhatsApp.moduleStatus().catch(() => null)]);
    let ngrok = { running: false, publicUrl: null };
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 800);
      const r = await fetch('http://127.0.0.1:4040/api/tunnels', { signal: ctrl.signal });
      clearTimeout(t);
      if (r.ok) { const d = await r.json(); const tun = (d.tunnels || [])[0]; ngrok = { running: true, publicUrl: tun?.public_url || null }; }
    } catch {  }
    let frontendBuild = null;
    try { const st = await import('fs').then((f) => f.statSync(path.join(distPath, 'index.html'))); frontendBuild = { builtAt: st.mtime.toISOString(), ageHours: Math.round((Date.now() - st.mtimeMs) / 3600000) }; } catch {  }
    const mirrors = [];
    try {
      const fsMod = await import('fs');
      let root = status.syncDataDir;
      if (root && fsMod.existsSync(path.join(root, 'companies'))) root = path.join(root, 'companies');
      if (root && fsMod.existsSync(root)) {
        for (const name of fsMod.readdirSync(root)) {
          const dbPath = path.join(root, name, 'avatar-sync.db');
          if (fsMod.existsSync(dbPath)) { const st = fsMod.statSync(dbPath); mirrors.push({ company: name, dbPath, sizeMb: Math.round(st.size / 1048576), modifiedAt: st.mtime.toISOString() }); }
        }
      }
    } catch {  }
    res.json({
      ok: true, checkedAt: new Date().toISOString(),
      bi: status.bi, tally: status.tally, bridge: status.bridge, localAi: status.localAi,
      syncDataDir: status.syncDataDir, mirrors, frontendBuild, ngrok,
      bookProblems: getBookProblems(),
      credentials: status.credentials,
      whatsappBridge: status.whatsappBridge || null,
      whatsapp: wa ? { provider: wa.provider, phoneIndex: wa.phoneIndex, meta: WhatsApp.metaState() } : null,
      outsideAi: status.outsideAi || [],
      backup: Backup.status(),
      driveBackup: { staleHours: DriveBackupWatchdog.STALE_HOURS, sources: DriveBackupWatchdog.readStatus() },
    });
  } catch (e) { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});

app.get('/api/setup/status', requireAuth, wrap(() => ({
  completed: Orchestrator.getSetting('setupWizardCompleted', '') === 'true',
})));
app.post('/api/setup/complete', requirePerm('manageUsers'), wrap((req) => {
  Orchestrator.setSetting('setupWizardCompleted', 'true');
  Iam.audit({ userId: req.user?.id, userName: req.user?.name, module: 'Setup', action: 'Complete first-run wizard' });
  return { ok: true };
}));
app.post('/api/setup/data-path-check', requirePerm('manageUsers'), express.json(), async (req, res) => {
  const target = String(req.body?.path || '').trim();
  if (!target) { res.json({ ok: false, error: 'No path given.' }); return; }
  if (req.user.role !== 'Admin' && !Perm.can(req.user, 'changeSettings')) { res.status(403).json({ ok: false, error: 'Only the owner can open Settings.' }); return; }
  const fsMod = await import('fs');
  const result = { ok: false, exists: false, writable: false, hasBooks: false, freeSpaceGb: null, error: null };
  try {
    if (target === DEFAULT_DATA_PATH) fsMod.mkdirSync(target, { recursive: true }); // the app's own folder
    if (!fsMod.existsSync(target) || !fsMod.statSync(target).isDirectory()) { res.json({ ...result, error: 'This folder does not exist. Make it first, or pick another one.' }); return; }
    result.exists = true;
    result.hasBooks = !dataFolderProblem(target);
    const probe = path.join(target, `.avatar-write-test-${Date.now()}`);
    fsMod.writeFileSync(probe, 'ok');
    fsMod.unlinkSync(probe);
    result.writable = true;
    try {
      const stats = fsMod.statfsSync(target);
      result.freeSpaceGb = Math.round((stats.bavail * stats.bsize) / (1024 ** 3) * 10) / 10;
    } catch {  }
    result.ok = true;
  } catch (e) { console.error('[setup] data folder', e); result.error = 'The app cannot write in this folder. Pick another folder, or allow the app to write there.'; }
  res.json(result);
});
app.post('/api/setup/public-url-check', requirePerm('manageUsers'), express.json(), async (req, res) => {
  res.json(await checkSetupPublicUrl(req.body?.url));
});

const relayBridge = (fn) => async (req, res) => {
  try { const r = await fn(req); res.status(r.status).json(r.body); }
  catch (e) { console.error('[sync-control]', e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
};
app.get('/api/sync-control/status', async (req, res) => {
  try { res.json(await SyncControl.getStatus()); }
  catch (e) { console.error('[sync-control]', e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/sync-control/auto-sync', requireAuth, relayBridge(() => SyncControl.getAutoSyncSettings()));
app.post('/api/sync-control/auto-sync', requirePerm('manageUsers'), relayBridge((req) => SyncControl.updateAutoSyncSettings({ enabled: req.body?.enabled, frequency: req.body?.frequency, companyName: req.body?.companyName })));app.get('/api/sync-control/companies', relayBridge(() => SyncControl.getCompanies()));
function maybeIngestTallyLedgerAfterSync(jobBody) {
  const job = jobBody?.job;
  if (!job || !['success', 'partial'].includes(job.status)) return;
  recordLedgerEventSafely(() => { SalesTargets.syncTallyLedgerEvents({ firm: job.companyName || '__combined__' }); });
}
app.get('/api/sync-control/active', async (req, res) => {
  try {
    const r = await SyncControl.getActiveJob();
    maybeIngestTallyLedgerAfterSync(r.body);
    res.status(r.status).json(r.body);
  } catch (e) { console.error('[sync-control]', e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/sync-control/job/:jobId', async (req, res) => {
  try {
    const r = await SyncControl.getJob(req.params.jobId);
    maybeIngestTallyLedgerAfterSync(r.body);
    res.status(r.status).json(r.body);
  } catch (e) { console.error('[sync-control]', e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/sync-control/latest', relayBridge((req) => SyncControl.getLatest(req.query.company)));
app.get('/api/sync-control/runs', relayBridge((req) => SyncControl.getRuns(req.query.company, req.query.limit)));
app.get('/api/sync-control/mirror-totals', relayBridge((req) => SyncControl.getMirrorTotals(req.query.company)));
app.post('/api/sync-control/tally-test', relayBridge((req) => SyncControl.testTally(SecRules.syncTallyTarget(req.user, req.body))));
app.post('/api/sync-control/sync', requireAnyPerm('manageUsers', 'changeSettings'), async (req, res) => {
  try {
    const target = SecRules.syncTallyTarget(req.user, req.body);
    const r = await SyncControl.startSync({
      user: req.user, mode: req.body?.mode, companyName: req.body?.companyName,
      fromDate: req.body?.fromDate, toDate: req.body?.toDate, batchSize: req.body?.batchSize,
      ip: target.ip, port: target.port, confirmFullReplacement: req.body?.confirmFullReplacement,
    });
    if (r.status === 202 && r.body?.job) {
      try {
        Iam.audit({
          userId: req.user?.id, userName: req.user?.name, role: req.user?.role,
          firm: req.body?.companyName || null, module: 'Sync Control', action: `start-${req.body?.mode}-sync`,
          entityType: 'sync_job', entityId: r.body.job.jobId,
          after: { company: req.body?.companyName, mode: req.body?.mode, from: req.body?.fromDate, to: req.body?.toDate },
          note: `Started ${req.body?.mode} sync for ${req.body?.companyName}`,
        });
      } catch (e) { console.error('[sync-control audit]', e); }
    }
    res.status(r.status).json(r.body);
  } catch (e) { console.error('[sync-control]', e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});

app.get('/api/sync-control/candidates', requireAuth, relayBridge((req) => SyncControl.getCandidates(req.query.company)));
app.post('/api/sync-control/stop', requirePerm('manageUsers'), async (req, res) => {
  try {
    const r = await SyncControl.stopSync();
    try {
      Iam.audit({ userId: req.user?.id, userName: req.user?.name, role: req.user?.role, module: 'Sync Control', action: 'stop-sync', entityType: 'sync_job', entityId: r.body?.job?.jobId || null, note: r.body?.reason || 'Stop requested' });
    } catch (e) { console.error('[sync-control audit]', e); }
    res.status(r.status).json(r.body);
  } catch (e) { console.error('[sync-control]', e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
for (const [route, action, run] of [
  ['/api/sync-control/candidates/hand-over', 'hand-over-candidate', (args) => SyncControl.handOverCandidate(args)],
  ['/api/sync-control/candidates/discard', 'discard-candidate', (args) => SyncControl.discardCandidate(args)],
]) {
  app.post(route, requirePerm('manageUsers'), async (req, res) => {
    try {
      const r = await run({ user: req.user, companyName: req.body?.companyName, candidateId: req.body?.candidateId, confirm: req.body?.confirm === true });
      if (r.status >= 200 && r.status < 300) {
        try {
          Iam.audit({ userId: req.user?.id, userName: req.user?.name, role: req.user?.role, firm: req.body?.companyName || null, module: 'Sync Control', action, entityType: 'sync_candidate', entityId: req.body?.candidateId || null, note: `${action} for ${req.body?.companyName}` });
        } catch (e) { console.error('[sync-control audit]', e); }
      }
      res.status(r.status).json(r.body);
    } catch (e) { console.error('[sync-control]', e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
  });
}

app.get('/api/tally-export/capabilities', relayBridge(() => TallyExport.exportCapabilities()));
app.get('/api/tally-export/logs', requirePerm('exportToTally'), relayBridge(() => TallyExport.exportLogs()));
app.get('/api/tally-export/tally-readiness', requirePerm('exportToTally'), async (req, res) => {
  try { res.json(await TallyExport.checkTallyReadiness()); }
  catch (e) { console.error(e); res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/api/tally-export/attempts', requirePerm('exportToTally'), wrap((req) => TallyExport.allAttemptHistory({ limit: req.query.limit ? Number(req.query.limit) : undefined, status: req.query.status })));
app.get('/api/orders/:id/tally-export-attempts', requirePerm('exportToTally'), wrap((req) => TallyExport.orderAttemptHistory(req.params.id)));
app.get('/api/orders/:id/tally-export-info', relayBridge((req) => TallyExport.orderExportStatus(req.params.id)));
app.post('/api/orders/:id/tally-dry-run', requirePerm('exportToTally'), relayBridge((req) => TallyExport.dryRunOrder(req.params.id, { author: req.user?.name })));
// "Put it in the line": used when Tally cannot be reached now. The send line keeps trying.
app.post('/api/orders/:id/tally-send', requirePerm('exportToTally'), wrap((req) => {
  if (!TallySendLine.sendLineState().running) return { ok: false, error: 'Sending to Tally is switched off on this server.' };
  const order = OrderStore.getOrder(req.params.id);
  if (!['Approved', 'Partially Approved', 'Sent to Dispatch'].includes(order?.status)) return { ok: false, error: 'Only an approved order can go to Tally.' };
  return { queued: true, ...TallySendLine.enqueue(order.id, { author: req.user?.name }).body };
}));
app.post('/api/orders/:id/tally-push', requirePerm('exportToTally'), relayBridge(async (req) => {
  const r = await TallyExport.pushOrderWithin(req.params.id, { author: req.user?.name, forceReExport: !!req.body?.forceReExport, forceReason: req.body?.forceReason });
  try {
    Iam.audit({
      userId: req.user?.id, userName: req.user?.name, role: req.user?.role,
      module: 'Tally Export', action: `push-sales-order (${r.body?.recorded || 'not attempted'})`,
      entityType: 'order', entityId: req.params.id,
      after: { status: r.status, voucherNumber: r.body?.voucherNumber || r.body?.result?.voucherNumber || null },
    });
  } catch {  }
  return r;
}));

app.get('/api/ai-command-centre/questions', requirePerm('useAiCommandCentre'), wrap(() => ({ questions: AiCommand.SUPPORTED_QUESTIONS })));
app.get('/api/ai-command-centre/insights', requirePerm('useAiCommandCentre'), wrap((req) => AiInsights.getTopInsights({ firm: req.query.firm, range: range(req), limit: req.query.limit ? Number(req.query.limit) : undefined })));
app.post('/api/ai-command-centre/insights/explain', requirePerm('useAiCommandCentre'), async (req, res) => {
  try { res.json(await AiCommand.explainInsight({ id: req.body.id, firm: req.body.firm, range: RequestInput.readRange(req.body || {}), author: req.user?.name })); }
  catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});
app.get('/api/ai-command-centre/guided-queries', requirePerm('useAiCommandCentre'), wrap(() => ({ queries: AiCommand.GUIDED_QUERIES })));
app.get('/api/ai-command-centre/log', requirePerm('useAiCommandCentre'), wrap((req) => ({ rows: AiCommand.listLog(req.query.limit ? Number(req.query.limit) : undefined) })));
app.post('/api/ai-command-centre/report', requirePerm('useAiCommandCentre'), async (req, res) => {
  try {
    const r = await AiReportBuilder.buildReportWorkbook({ firm: req.body.firm, question: req.body.question, author: req.user?.name, companies: askableCompanies(req.user) });
    if (!r.ok) { res.status(422).json({ error: r.error }); return; }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${r.filename}"`);
    res.send(Buffer.from(r.buffer));
  } catch (e) { if (e?.code !== 'BOOKS_LOADING') console.error(e); res.status(errorStatus(e)).json({ error: String(e.message || e) }); }
});

mountOfflineBundle(app, {
  requireAuth, port: PORT, quietFor,
  enabled: () => process.env.AVATAR_OFFLINE_BUNDLE !== '0' && loadSettings()?.offlineBundleEnabled !== false,
  mayOpenShop: (user, firm, ledger) => !!VisitAccess.accessTo(user, firm, ledger),
  shopRates: Orders.offlineShopRates, levelRates: Orders.offlineLevelRates,
});
app.post('/api/sync/batch', requireAuth, wrap((req) => SyncQueue.syncBatch({ clientId: req.body.clientId, items: req.body.items, userId: req.user.id, userName: req.user.name, role: req.user.role, firm: req.body.firm })));
app.get('/api/sync/queue', requirePerm('viewAuditLogs'), wrap((req) => ({ rows: SyncQueue.listQueue({ firm: req.query.firm, status: req.query.status, entityType: req.query.entityType }) })));
app.get('/api/sync/reports', requirePerm('viewAuditLogs'), wrap((req) => SyncQueue.getReports({ firm: req.query.firm })));
app.get('/api/sync/needs-action', requirePerm('viewAuditLogs'), wrap((req) => SyncQueue.needsActionCount({ firm: req.query.firm })));
app.post('/api/sync/queue/:id/retry', requirePerm('viewAuditLogs'), wrap((req) => {
  const row = SyncQueue.getItem(Number(req.params.id));
  if (!row) return { ok: false, error: 'Not found.' };
  const sender = row.user_id ? Iam.getUser(row.user_id) : null;
  return SyncQueue.retryItem(row.id, { by: req.user.name, role: sender?.role || null });
}));
app.post('/api/sync/queue/:id/discard', requirePerm('viewAuditLogs'), wrap((req) => SyncQueue.discardItem(Number(req.params.id), { by: req.user.name, note: req.body?.note })));

app.post('/api/shared-files', requireAuth, async (req, res) => {
  try { const S = await import('./lib/sharedFiles.mjs'); res.json(S.saveFile({ name: req.body?.name, mime: req.body?.mime, base64: req.body?.base64, createdBy: req.user?.name })); }
  catch (e) { res.status(500).json({ ok: false, error: String(e.message || e) }); }
});
app.get('/f/:token', async (req, res) => {
  try {
    const S = await import('./lib/sharedFiles.mjs');
    const file = S.readFile(req.params.token);
    if (!file) { res.status(404).type('text/plain').send(`This link has expired. Ask ${Company.profile().app.name} to send it again.`); return; }
    res.set('Content-Type', file.mime);
    res.set('Content-Disposition', `inline; filename="${file.name.replace(/[^\x20-\x7E]/g, '').replace(/"/g, '')}"`);
    res.set('Cache-Control', 'private, max-age=3600');
    res.set('X-Robots-Tag', 'noindex');
    res.send(file.bytes);
  } catch (e) { res.status(500).type('text/plain').send('Could not open the file.'); }
});

app.use('/rp', express.static(path.join(DATA_ROOT, 'retailer-photos', 'files'), { maxAge: '7d', index: false }));
app.use('/pbp', express.static(path.join(DATA_ROOT, 'price-book-photos'), { maxAge: '30d', index: false }));
app.use(['/rp', '/pbp'], (_req, res) => res.status(404).type('text/plain').send('Not found'));

app.get('/.well-known/assetlinks.json', (_req, res) => {
  try {
    const body = readFileSyncFs(path.join(__dirname, 'twa', 'assetlinks.json'), 'utf8');
    JSON.parse(body);
    res.set('Cache-Control', 'public, max-age=300');
    res.type('application/json').send(body);
  } catch { res.status(404).json([]); }
});

const distPath = process.env.AVATAR_DIST || path.join(__dirname, '..', 'dist');
if (existsSync(distPath)) {
  const pages = brandPages(distPath);
  pages.attach(app);
  app.use(builtFiles(distPath));
  app.use(express.static(distPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) { next(); return; }
    pages.sendIndex(res);
  });
}

app.use('/api', (req, res) => { res.status(404).json({ error: `No route: ${req.method} ${req.originalUrl}` }); });

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.code === 'BOOKS_LOADING') return res.status(503).json({ ok: false, code: 'BOOKS_LOADING', error: 'The books are still loading. Try again in a minute.' });
  const status = err.status || err.statusCode || PlainErrors.statusOf(err);
  const known = { 'entity.parse.failed': 'Malformed JSON in request body.', 'entity.too.large': 'This is too large to send.' }[err.type];
  if (status >= 500) console.error('Unhandled error:', err);
  const raw = !known && (status >= 500 || PlainErrors.isRaw(err));
  res.status(status).json({ ok: false, error: known || (raw ? PlainErrors.plainFailure(console.error, `${req.method} ${req.path}: ${err?.message || err}`) : String(err.message || err)) });
});

for (const f of makeAllTables().failed) console.warn(`  Could not make the tables of ${f.store}: ${f.error}`);
maintainMetaDb();
// AVATAR_LISTEN=0.0.0.0 lets phones in the office open the app, but never while a login still has the first password everybody knows.
const openToPhones = process.env.AVATAR_LISTEN === '0.0.0.0' && !Iam.listUsers().some((u) => Iam.mustChangePassword(u.id));
app.listen(PORT, openToPhones ? '0.0.0.0' : '127.0.0.1', () => {
  stayUp();
  console.log(`\n  Avatar BI data server  ->  http://127.0.0.1:${PORT}`);
  const { dataPath } = loadSettings();
  console.log(`  Data path: ${dataPath}`);
  try { if (Iam.listUsers().some((u) => u.username === 'admin' && Iam.usesFirstPassword(u.id))) console.log('  First login: user name admin, password admin123. You choose your own password right after it.'); } catch {  }
  const disc = listCompanies();
  if (disc.ok) console.log(`  Companies: ${disc.companies.map((c) => c.name).join(', ') || '(none found)'}\n`);
  else console.log(`  WARNING: ${disc.error}\n`);

  const runScheduledCollectionCampaigns = () => { try { const result = Collections.runScheduledCampaigns(); if (result.launched) console.log(`  Collections: launched ${result.launched} scheduled campaign(s)`); } catch (e) { console.warn(`  Collections scheduler warning: ${e.message}`); } };
  setTimeout(runScheduledCollectionCampaigns, 1000).unref();
  setInterval(runScheduledCollectionCampaigns, 60 * 1000).unref();

  const drainWhatsAppCloudOutbox = () => { drainCloudIngestOutbox().catch((e) => console.warn(`  WhatsApp cloud ingest outbox warning: ${e.message}`)); };
  setTimeout(drainWhatsAppCloudOutbox, 5000).unref();
  setInterval(drainWhatsAppCloudOutbox, 5 * 60 * 1000).unref();

  const seedProductIntelligence = () => {
    try {
      const r = PI.piSeedBrandRules();
      console.log(`  PI: ${r.brands} brands | ${r.rulesCreated} new rules | ${r.classified} products classified`);
    } catch (e) {
      console.warn(`  PI seed warning: ${e.message}`);
    }
  };
  if (disc.ok && disc.companies.length > 0) {
  }

  try { startLoyalty(); } catch (e) { console.warn(`  Loyalty warning: ${e.message}`); }

  try { Orchestrator.startup(); } catch (e) { console.warn(`  Orchestrator warning: ${e.message}`); }

  try { Ollama.startKeepWarm(); } catch (e) { console.warn(`  Ollama keep-warm warning: ${e.message}`); }

  try { TallyExportWatcher.startWatcher(); } catch (e) { console.warn(`  Tally export watcher warning: ${e.message}`); }
  try { if (process.env.AVATAR_SYNC_BRIDGE_URL) TallySendLine.startSendLine(); } catch (e) { console.warn(`  Tally send line warning: ${e.message}`); }
  try { if (process.env.AVATAR_SYNC_BRIDGE_URL) OrderBillLink.startLinker(); } catch (e) { console.warn(`  order bill links warning: ${e.message}`); }

  try { WhatsAppWatchdog.startWhatsAppWatchdog(); } catch (e) { console.warn(`  WhatsApp watchdog warning: ${e.message}`); }
  if (process.env.AVATAR_UNDER_TEST !== '1') Backup.startNightly({ warn: (message) => Iam.notify({ roleTarget: 'Admin', title: 'Backup needs a look', message: `${message} Open System Health to back up now.`, module: 'Backup', entityType: 'local_backup', entityId: 'late', priority: 'High' }) });
  try { DriveBackupWatchdog.startDriveBackupWatchdog(); } catch (e) { console.warn(`  Drive backup watchdog warning: ${e.message}`); }

  try {
    SyncWatchdog.startSyncWatchdog(() => (listCompanies().companies || [])
      .filter((c) => !syncWatchMuted(c.name || c.key))
      .map((c) => { try { const wh = getWarehouse(c.key); return { name: c.name || c.key, lastSyncedAt: wh.lastSyncedAt || null }; } catch { return null; } })
      .filter(Boolean));
  } catch (e) { console.warn(`  Sync watchdog warning: ${e.message}`); }

  const snapshotOptionalBills = billSnapshotJob({
    companies: () => (listCompanies().companies || []).filter((c) => {
      let retired = false; try { retired = !!Succession.succession().get(c.name)?.retired; } catch { retired = false; }
      return !/testing/i.test(c.name || c.key) && !retired && isCompanyLoaded(c.key);
    }),
    restock: (key) => ({ warehouse: getWarehouse(key), shortages: Shortage.listShortages({ firm: key }).rows, sellable: Orders.sellableQty, usersFor: (f, party, sm) => salesmanUserIdsFor(f, party, sm), notify: (n) => Iam.notify(n) }),
  });
  setTimeout(snapshotOptionalBills, 90_000).unref();
  setInterval(snapshotOptionalBills, 5 * 60_000).unref();

  LocalActionPoller.loop().catch((e) => console.warn(`  Avatar Cloud companion warning: ${e.message}`));

  try { WhatsApp.startSendRetryWatcher(); } catch (e) { console.warn(`  WhatsApp send-retry watcher warning: ${e.message}`); }
  try { WhatsApp.startStaffSilentWatcher(); } catch (e) { console.warn(`  WhatsApp staff-silent watcher warning: ${e.message}`); }

  try { AiDailyDigest.startDailyDigest(); } catch (e) { console.warn(`  AI daily digest warning: ${e.message}`); }

  if (disc.ok && disc.companies.length > 0) {
    setImmediate(async () => {
      const startedAt = Date.now();
      let current = [];
      try { current = Succession.combinedCompanyNames(); } catch { current = []; }
      const real = disc.companies.filter((c) => !/testing/i.test(c.name));
      const toLoad = [...real.filter((c) => !current.length || current.includes(c.name)), ...real.filter((c) => current.length && !current.includes(c.name))];
      booksWarm.start(toLoad.length);
      for (const c of toLoad) {
        try { await loadCompanyInBackground(c.key); } catch (e) { console.warn(`  Warehouse warm-up failed for ${c.name}: ${e.message}`); }
        booksWarm.oneDone();
      }
      booksWarm.finish();
      console.log(`  Warehouse cache warmed for ${toLoad.length} compan${toLoad.length === 1 ? 'y' : 'ies'} in ${Date.now() - startedAt}ms (in the background, this year's books first, then the old ones; Testing copies load when opened)`);
      try { const fromCopy = bookSources().filter((b) => b.fromCopy).map((b) => b.name || b.key); console.log(`  Old books read from their copy: ${fromCopy.length ? fromCopy.join(', ') : 'none yet (copies are made after this start)'}`); } catch {  }
      seedProductIntelligence();
      if (process.env.AVATAR_BOOT_WARMUP !== '0') {
        try { await AiInsights.warmTopInsights({ firm: '__combined__', label: runLabelled }); } catch {  }
      }

      try {
        const insightsStartedAt = Date.now();
        AiInsights.getTopInsights({ firm: '__combined__', limit: 4 });
        console.log(`  AI insights digest warmed in ${Date.now() - insightsStartedAt}ms`);
      } catch (e) { console.warn(`  AI insights warm-up failed: ${e.message}`); }
    });
  }
});


