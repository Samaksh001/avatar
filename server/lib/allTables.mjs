import * as AccountConfirmation from './account-confirmation/accountConfirmationStore.mjs';
import * as Advertisement from './advertisement.mjs';
import * as CommandCentre from './aiCommandCentreCore.mjs';
import * as OrderWriter from './aiOrderWriterCore.mjs';
import * as ReportBuilder from './aiReportBuilder.mjs';
import * as BillLifecycle from './billLifecycleStore.mjs';
import * as Chat from './chatStore.mjs';
import * as CreditControl from './creditControlStore.mjs';
import * as DispatchShortage from './dispatchShortageStore.mjs';
import * as FieldForce from './fieldForce.mjs';
import * as FormulaHistory from './formulaHistory.mjs';
import { openGeo } from './geoMarket/geoStore.mjs';
import * as Iam from './iamDirectory.mjs';
import * as MarketIntelligence from './marketIntelligence.mjs';
import * as Settings from './orchestrator.mjs';
import * as Orders from './orderManagementStore.mjs';
import * as ProductIntelligence from './productIntelligence.mjs';
import * as ProductStrategy from './productStrategy.mjs';
import * as Prestige from './retailer-prestige/prestigeStore.mjs';
import * as Retailers from './retailerStore.mjs';
import * as SalesTargets from './salesTargetsStore.mjs';
import * as Schemes from './schemeStore.mjs';
import * as SyncHistory from './syncHistory.mjs';
import * as SyncQueue from './syncQueueCore.mjs';
import * as Tasks from './taskEngine.mjs';
import { createUsageGuard } from './usageGuard.mjs';
import * as Whatsapp from './whatsappStore.mjs';

// Each store makes its own tables the first time it is read. On new books most were never read,
// so other code met "no such table" and the health check called a new install broken.
const FIRST_READS = {
  accountConfirmation: () => AccountConfirmation.listTerms(),
  advertisement: () => Advertisement.listItemTypes(),
  aiCommandCentre: () => CommandCentre.listLog(1),
  aiOrderWriter: () => OrderWriter.getManualTrainingContext({ firm: '' }),
  aiReportBuilder: () => ReportBuilder.listReportLog(1),
  billLifecycle: () => BillLifecycle.listAudit(1),
  chat: () => Chat.getConversation(0),
  creditControl: () => CreditControl.getSettings(),
  dispatchShortage: () => DispatchShortage.listAudit(1),
  fieldForce: () => FieldForce.getSettings(),
  formulaHistory: () => FormulaHistory.getVersion(0),
  geoMarket: () => openGeo().close(),
  iam: () => Iam.listUsers(),
  marketIntelligence: () => MarketIntelligence.miListOverrides(''),
  settings: () => Settings.getSetting(''),
  orders: () => Orders.metaDb(),
  productIntelligence: () => ProductIntelligence.piGetRules(),
  productStrategy: () => ProductStrategy.getSettings(),
  prestige: () => Prestige.listBenefits(),
  retailers: () => Retailers.getScoreWeights(),
  salesTargets: () => SalesTargets.getTarget(0),
  schemes: () => Schemes.getScheme(0),
  syncHistory: () => SyncHistory.getSyncHistory('', 1),
  syncQueue: () => SyncQueue.getItem(0),
  tasks: () => Tasks.getTask(0),
  usageGuard: () => { const guard = createUsageGuard(); guard.summary(); guard.close(); },
  whatsapp: () => Whatsapp.listTemplates(),
};

/** Makes every table the app uses. Safe to run again: it only reads what is already there. */
export function makeAllTables() {
  const failed = [];
  for (const [store, read] of Object.entries(FIRST_READS)) {
    try { read(); } catch (e) { failed.push({ store, error: String(e.message || e) }); }
  }
  return { ok: failed.length === 0, failed };
}
