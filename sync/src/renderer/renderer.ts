import { startHome } from "./home";
import { startSetup, type SetupApi } from "./setup";
type Company = { name: string };
type Settings = {
  ip: string;
  port: number;
  selectedCompany: string;
  syncType: "manual" | "automatic";
  syncFrequency: "5m" | "10m" | "15m" | "30m" | "1h" | "6h" | "24h";
  syncTypeChosen?: boolean;
  lastSyncTime: string;
  tallyStartWaitMinutes: number;
  officeFrom: number;
  officeTo: number;
  allowSalesOrderExport?: boolean;
  tallyPushMode?: "dryRunOnly" | "enabled";
};
type DbQueryResult = { rows: Record<string, unknown>[]; total: number };
type SyncInput = { ip: string; port: number; companyName: string; fromDate: string; toDate: string; batchSize: number };
type SyncProgress = {
  stage: string;
  entityType: string;
  step: number;
  totalSteps: number;
  percent: number;
  status: "pending" | "running" | "success" | "partial" | "failed" | "skipped";
  message: string;
  fetched?: number;
  inserted?: number;
  updated?: number;
  unchanged?: number;
  failed?: number;
};
type SyncResult = {
  companyName: string;
  syncType: "full" | "incremental";
  startedAt: string;
  finishedAt: string;
  dbPath: string;
  results: Array<{
    entityType: string;
    fetched: number;
    inserted: number;
    updated: number;
    unchanged?: number;
    failed: number;
    status: string;
    message: string;
    details?: unknown;
  }>;
};
type StagedSyncResult = {
  runId: number;
  companyName: string;
  status: "success" | "partial" | "failed";
  batches: Array<Record<string, unknown>>;
  stopped?: boolean;
  phaseTimings?: Record<string, number>;
  candidate?: { candidateId: string; state: string; resumed: boolean; promotionMs?: number; handedOverWithoutFetch?: boolean };
};
type SyncCandidate = {
  candidateId: string;
  state: string;
  fromDate: string;
  toDate: string;
  createdAt: string;
  updatedAt: string;
  lastError: string;
  validatedCounts: Record<string, number> | null;
  handoverAttempts: number;
  canHandOver: boolean;
};
type TableKind = "query" | "ledgerGroups" | "ledgerBalances";
type TableDefinition = {
  key: string;
  label: string;
  group: string;
  kind?: TableKind;
  description?: string;
};
type SalesOrderLine = {
  id: number;
  itemName: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
  godown: string;
};
type AvatarApi = SetupApi & {
  getSettings: () => Promise<Settings>;
  saveSettings: (settings: Partial<Settings>) => Promise<Settings>;
  testConnection: (input: { ip: string; port: number }) => Promise<{ connected: boolean; message: string; companies: Company[] }>;
  fetchCompanies: (input: { ip: string; port: number }) => Promise<{ ok: boolean; message: string; data: Company[] }>;
  runIncrementalSync: (input: SyncInput) => Promise<SyncResult>;
  onSyncProgress: (callback: (progress: SyncProgress) => void) => () => void;
  getDashboard: (companyName?: string) => Promise<Record<string, unknown>>;
  queryDb: (input: { table: string; companyName?: string; search?: string; limit?: number; offset?: number }) => Promise<DbQueryResult>;
  getRow: (input: { table: string; companyName?: string; id: number }) => Promise<Record<string, unknown> | null>;
  getLedgerGroups: (input: { companyName: string; search?: string; limit?: number; offset?: number }) => Promise<DbQueryResult>;
  getLedgerBalances: (input: { companyName: string; fromDate: string; toDate: string; search?: string; limit?: number; offset?: number }) => Promise<DbQueryResult>;
  getDiagnostics: () => Promise<Record<string, unknown>>;
  exportJson: (input: { companyName: string; table: "ledgers" | "stockItems" | "vouchers" | "all" }) => Promise<string>;
  cleanupGeneratedFiles: (input: { target: "debug" | "exports" | "all"; companyName?: string }) => Promise<{ deleted: string[]; skipped: string[] }>;
  cleanSelectedCompanySlate: (input: { companyName: string }) => Promise<{ companyName: string; deletedRows: number; deletedFiles: string[]; skipped: string[]; vacuumed: boolean }>;
  syncStagedFull: (input: SyncInput) => Promise<StagedSyncResult>;
  syncStagedIncremental: (input: SyncInput) => Promise<StagedSyncResult>;
  syncVoucherDateRange: (input: SyncInput & { voucherTypes: string[]; forceResync: boolean }) => Promise<StagedSyncResult>;
  listSyncCandidates: (companyName: string) => Promise<{ ok: boolean; candidates?: SyncCandidate[]; error?: string }>;
  handOverSyncCandidate: (input: { companyName: string; candidateId: string }) => Promise<{ state: string; promotionMs: number }>;
  discardSyncCandidate: (input: { companyName: string; candidateId: string }) => Promise<{ ok: boolean; discarded?: string; error?: string }>;
  salesOrderExportCapabilities: () => Promise<Record<string, unknown>>;
  salesOrderExportLogs: (companyName?: string) => Promise<Record<string, unknown>[]>;
  salesOrderExportDryRun: (input: unknown) => Promise<Record<string, unknown>>;
  salesOrderExportPush: (input: unknown) => Promise<Record<string, unknown>>;
  stopSync: () => Promise<{ stopping: boolean; reason: string }>;
  getStartAtLogin: () => Promise<boolean | null>;
  setStartAtLogin: (enabled: boolean) => Promise<boolean | null>;
  homeStatus: Parameters<typeof startHome>[0]["homeStatus"];
  homeSyncNow: Parameters<typeof startHome>[0]["homeSyncNow"];
};

const api = (window as unknown as Window & { avatarSync: AvatarApi }).avatarSync;
const $ = <T extends HTMLElement>(selector: string): T => document.querySelector<T>(selector)!;

const tables: TableDefinition[] = [
  { key: "companies", label: "Companies", group: "Core" },
  { key: "ledgerGroups", label: "Ledger Groups View", group: "Ledgers", kind: "ledgerGroups", description: "Grouped ledger browser from saved ledgers" },
  { key: "ledgerGroupMasters", label: "Ledger Group Masters", group: "Ledgers" },
  { key: "ledgerGroupBalances", label: "Ledger Group Balances", group: "Ledgers", description: "Recursive period totals with Tally Trial Balance reconciliation" },
  { key: "ledgers", label: "Ledgers", group: "Ledgers" },
  { key: "ledgerBalances", label: "Ledger Balance Check", group: "Ledgers", kind: "ledgerBalances", description: "Computed from saved voucher ledger entries" },
  { key: "ledgerReportBalances", label: "Tally Ledger Report Balances", group: "Ledgers" },
  { key: "ledgerIndex", label: "Ledger Index", group: "Ledgers" },
  { key: "ledgerGroupIndex", label: "Ledger Group Index", group: "Ledgers" },
  { key: "stockGroups", label: "Stock Groups", group: "Inventory" },
  { key: "stockGroupIndex", label: "Stock Group Index", group: "Inventory" },
  { key: "stockCategories", label: "Stock Categories", group: "Inventory" },
  { key: "units", label: "Units", group: "Inventory" },
  { key: "godowns", label: "Godowns", group: "Inventory" },
  { key: "stockItems", label: "Stock Items", group: "Inventory" },
  { key: "stockItemIndex", label: "Stock Item Index", group: "Inventory" },
  { key: "stockBatches", label: "Stock Batches", group: "Inventory" },
  { key: "stockSummary", label: "Stock Summary", group: "Inventory" },
  { key: "priceLevels", label: "Price Levels", group: "Inventory" },
  { key: "voucherTypes", label: "Voucher Types", group: "Transactions" },
  { key: "vouchers", label: "Vouchers", group: "Transactions" },
  { key: "voucherIndex", label: "Voucher Index", group: "Transactions" },
  { key: "voucherLedgerEntries", label: "Voucher Ledger Entries", group: "Transactions" },
  { key: "voucherItems", label: "Voucher Inventory Items", group: "Transactions" },
  { key: "billReferences", label: "Bill References", group: "Transactions" },
  { key: "salesOrders", label: "Sales Orders", group: "Orders" },
  { key: "salesOrderIndex", label: "Sales Order Index", group: "Orders" },
  { key: "salesOrderItems", label: "Sales Order Items", group: "Orders" },
  { key: "purchaseOrders", label: "Purchase Orders", group: "Orders" },
  { key: "purchaseOrderItems", label: "Purchase Order Items", group: "Orders" },
  { key: "receivables", label: "Receivables", group: "Financial" },
  { key: "payables", label: "Payables", group: "Financial" },
  { key: "trialBalance", label: "Trial Balance", group: "Financial" },
  { key: "costCategories", label: "Cost Categories", group: "Financial" },
  { key: "costCentres", label: "Cost Centres", group: "Financial" },
  { key: "currencies", label: "Currencies", group: "Financial" },
  { key: "budgets", label: "Budgets", group: "Financial" },
  { key: "syncBatches", label: "Sync Batches", group: "System" },
  { key: "syncRuns", label: "Sync Runs", group: "System" },
  { key: "syncLogs", label: "Sync Logs", group: "System" },
  { key: "syncState", label: "Sync State", group: "System" },
  { key: "syncErrors", label: "Sync Errors", group: "System" },
  { key: "rawTallyResponses", label: "Raw Tally Responses", group: "System" },
  { key: "rawTallyObjects", label: "Raw Tally Objects", group: "System" }
];

const overviewTableKeys = [
  "ledgers",
  "ledgerGroupMasters",
  "stockItems",
  "stockGroups",
  "stockCategories",
  "units",
  "godowns",
  "priceLevels",
  "voucherTypes",
  "vouchers",
  "voucherLedgerEntries",
  "voucherItems",
  "billReferences",
  "stockBatches",
  "salesOrders",
  "salesOrderItems",
  "purchaseOrders",
  "purchaseOrderItems",
  "receivables",
  "payables",
  "trialBalance",
  "stockSummary"
];

const syncEntityOverviewKeys: Record<string, string> = {
  ledger_groups: "ledgerGroupMasters",
  ledgers: "ledgers",
  stock_groups: "stockGroups",
  stock_categories: "stockCategories",
  units: "units",
  godowns: "godowns",
  price_levels: "priceLevels",
  voucher_types: "voucherTypes",
  stock_items: "stockItems",
  vouchers: "vouchers",
  voucher_ledger_entries: "voucherLedgerEntries",
  voucher_items: "voucherItems",
  bill_references: "billReferences",
  stock_batches: "stockBatches",
  sales_orders: "salesOrders",
  sales_order_items: "salesOrderItems",
  purchase_orders: "purchaseOrders",
  purchase_order_items: "purchaseOrderItems",
  receivables: "receivables",
  payables: "payables",
  trial_balance: "trialBalance",
  stock_summary: "stockSummary"
};

const elements = {
  connectionBadge: $("#connectionBadge"),
  dataModeBadge: $("#dataModeBadge"),
  statusText: $("#statusText"),
  ipInput: $("#ipInput") as HTMLInputElement,
  portInput: $("#portInput") as HTMLInputElement,
  companySelect: $("#companySelect") as HTMLSelectElement,
  displayCompanySelect: $("#displayCompanySelect") as HTMLSelectElement,
  companyCount: $("#companyCount"),
  frequencySelect: $("#frequencySelect") as HTMLSelectElement,
  automaticSyncToggle: $("#automaticSyncToggle") as HTMLInputElement,
  lastSyncText: $("#lastSyncText"),
  overviewCards: $("#overviewCards"),
  overviewCompany: $("#overviewCompany"),
  overviewDbPath: $("#overviewDbPath"),
  overviewLastSync: $("#overviewLastSync"),
  lastStatusText: $("#lastStatusText"),
  allSyncContainer: $("#allSyncContainer"),
  entityList: $("#entityList"),
  dataTitle: $("#dataTitle"),
  dataSubtitle: $("#dataSubtitle"),
  searchInput: $("#searchInput") as HTMLInputElement,
  limitSelect: $("#limitSelect") as HTMLSelectElement,
  pageStatus: $("#pageStatus"),
  dataTableContainer: $("#dataTableContainer"),
  rowDetail: $("#rowDetail"),
  firstPageButton: $("#firstPageButton") as HTMLButtonElement,
  prevPageButton: $("#prevPageButton") as HTMLButtonElement,
  nextPageButton: $("#nextPageButton") as HTMLButtonElement,
  lastPageButton: $("#lastPageButton") as HTMLButtonElement,
  fromDateInput: $("#fromDateInput") as HTMLInputElement,
  toDateInput: $("#toDateInput") as HTMLInputElement,
  batchSizeSelect: $("#batchSizeSelect") as HTMLSelectElement,
  syncSummary: $("#syncSummary"),
  syncModeLabel: $("#syncModeLabel"),
  progressStage: $("#progressStage"),
  progressPercent: $("#progressPercent"),
  progressFill: $("#progressFill"),
  progressMessage: $("#progressMessage"),
  syncHealthReport: $("#syncHealthReport"),
  syncLogContainer: $("#syncLogContainer"),
  diagTallyUrl: $("#diagTallyUrl"),
  diagDbPath: $("#diagDbPath"),
  diagExportFolder: $("#diagExportFolder"),
  diagLastSync: $("#diagLastSync"),
  exportStatus: $("#exportStatus"),
  cleanupStatus: $("#cleanupStatus"),
  batchReportContainer: $("#batchReportContainer"),
  salesOrderExportApi: $("#salesOrderExportApi"),
  salesOrderExportPushEnabled: $("#salesOrderExportPushEnabled"),
  salesOrderExportVoucherType: $("#salesOrderExportVoucherType"),
  salesOrderExportOptionalField: $("#salesOrderExportOptionalField"),
  salesOrderExportStatus: $("#salesOrderExportStatus"),
  salesOrderSourceIdInput: $("#salesOrderSourceIdInput") as HTMLInputElement,
  salesOrderDateInput: $("#salesOrderDateInput") as HTMLInputElement,
  salesOrderReferenceInput: $("#salesOrderReferenceInput") as HTMLInputElement,
  salesOrderVoucherNumberInput: $("#salesOrderVoucherNumberInput") as HTMLInputElement,
  salesOrderVoucherTypeInput: $("#salesOrderVoucherTypeInput") as HTMLInputElement,
  salesOrderVoucherTypeOptions: $("#salesOrderVoucherTypeOptions") as HTMLDataListElement,
  salesOrderLedgerInput: $("#salesOrderLedgerInput") as HTMLInputElement,
  salesOrderSalesLedgerInput: $("#salesOrderSalesLedgerInput") as HTMLInputElement,
  salesOrderLedgerOptions: $("#salesOrderLedgerOptions") as HTMLDataListElement,
  salesOrderBuyerInput: $("#salesOrderBuyerInput") as HTMLInputElement,
  salesOrderPriceLevelInput: $("#salesOrderPriceLevelInput") as HTMLInputElement,
  salesOrderNarrationInput: $("#salesOrderNarrationInput") as HTMLInputElement,
  salesOrderStockItemOptions: $("#salesOrderStockItemOptions") as HTMLDataListElement,
  salesOrderItemsContainer: $("#salesOrderItemsContainer"),
  salesOrderPayloadInput: $("#salesOrderPayloadInput") as HTMLTextAreaElement,
  salesOrderDryRunResult: $("#salesOrderDryRunResult"),
  salesOrderExportLogs: $("#salesOrderExportLogs")
};

let activeTable = "vouchers";
let currentPage = 1;
let lastTotalRows = 0;
let lastRows: Record<string, unknown>[] = [];
let liveSyncTimer: number | null = null;
let liveSyncStartedAt = 0;
let liveWorkerProgress = false;
let searchTimer: number | null = null;
let salesOrderLines: SalesOrderLine[] = [];
let salesOrderLineId = 1;
let ledgerSearchTimer: number | null = null;
let stockSearchTimer: number | null = null;
let voucherTypeSearchTimer: number | null = null;
let lastOverviewCounts: Record<string, number> = {};
let overviewRetryTimer: number | null = null;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" })[char] || char);
}

function labelize(value: string): string {
  return value.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (first) => first.toUpperCase());
}

function formatNumber(value: unknown): string {
  const num = Number(value || 0);
  return Number.isFinite(num) ? num.toLocaleString("en-IN") : "0";
}

function tableDef(key = activeTable): TableDefinition {
  return tables.find((table) => table.key === key) || tables[0];
}

function selectedCompany(): string {
  return elements.companySelect.value;
}

function displayCompany(): string {
  return elements.displayCompanySelect.value;
}

function connectionInput(): { ip: string; port: number } {
  return { ip: elements.ipInput.value.trim() || "localhost", port: Number(elements.portInput.value || 9000) };
}

function toYyyyMmDd(value: string): string {
  return value.replace(/-/g, "");
}

function todayInput(): string {
  return new Date().toISOString().slice(0, 10);
}

function defaultFinancialYearStart(): string {
  const today = new Date();
  const year = today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
  return `${year}-04-01`;
}

function syncInput(): SyncInput {
  const companyName = selectedCompany();
  if (!companyName) throw new Error("Select a company first.");
  const fromDate = toYyyyMmDd(elements.fromDateInput.value);
  const toDate = toYyyyMmDd(elements.toDateInput.value);
  if (!fromDate || !toDate) throw new Error("Voucher requests require a date range.");
  return {
    ...connectionInput(),
    companyName,
    fromDate,
    toDate,
    batchSize: Number(elements.batchSizeSelect.value || 500)
  };
}

function sampleSalesOrderPayload(): Record<string, unknown> {
  const companyName = selectedCompany() || elements.companySelect.options[1]?.value || "";
  const date = toYyyyMmDd(elements.salesOrderDateInput.value || elements.toDateInput.value || todayInput());
  const sourceOrderId = elements.salesOrderSourceIdInput.value.trim() || `AVATAR-ORDER-DRY-RUN-${Date.now()}`;
  const lines = salesOrderLines.length ? salesOrderLines : [{ id: 1, itemName: "", quantity: 1, unit: "PCS", rate: 1, amount: 1, godown: "Main Location" }];
  return {
    sourceOrderId,
    firm: companyName,
    tallyCompanyName: companyName,
    voucherType: elements.salesOrderVoucherTypeInput.value.trim() || "Sales Order",
    voucherNumber: elements.salesOrderVoucherNumberInput.value.trim(),
    optional: true,
    orderDate: date,
    effectiveDate: date,
    partyLedgerName: elements.salesOrderLedgerInput.value.trim(),
    buyerName: elements.salesOrderBuyerInput.value.trim(),
    salesLedgerName: elements.salesOrderSalesLedgerInput.value.trim(),
    buyerAddress: [],
    placeOfSupply: "",
    stateName: "",
    gstNumber: "",
    priceLevel: elements.salesOrderPriceLevelInput.value.trim(),
    reference: elements.salesOrderReferenceInput.value.trim() || sourceOrderId,
    narration: elements.salesOrderNarrationInput.value.trim() || "Dry-run from Avatar Sync optional sales order bridge",
    items: lines.map((line, index) => ({
      stockItemName: line.itemName,
      tallyStockItemName: line.itemName,
      description: "",
      quantity: Number(line.quantity || 0),
      unit: line.unit,
      rate: Number(line.rate || 0),
      amount: Number(line.amount || 0),
      godown: line.godown,
      dueDate: date,
      orderLineId: String(index + 1)
    })),
    terms: "",
    createdBy: "Avatar Sync",
    approvedBy: "Manual Avatar Sync test",
    approved: true,
    metadata: {}
  };
}

function loadSalesOrderSample(): void {
  const stamp = Date.now();
  elements.salesOrderSourceIdInput.value = `AVATAR-ORDER-DRY-RUN-${stamp}`;
  elements.salesOrderDateInput.value = elements.toDateInput.value || todayInput();
  elements.salesOrderReferenceInput.value = "";
  elements.salesOrderVoucherNumberInput.value = "";
  elements.salesOrderVoucherTypeInput.value = "Sales Order";
  elements.salesOrderLedgerInput.value = "";
  elements.salesOrderSalesLedgerInput.value = "";
  elements.salesOrderBuyerInput.value = "";
  elements.salesOrderPriceLevelInput.value = "";
  elements.salesOrderNarrationInput.value = "Dry-run optional sales order from Avatar Sync";
  salesOrderLines = [{ id: salesOrderLineId++, itemName: "", quantity: 1, unit: "PCS", rate: 1, amount: 1, godown: "Main Location" }];
  renderSalesOrderLines();
  updateSalesOrderPayloadPreview();
  elements.salesOrderDryRunResult.classList.add("hidden");
  elements.salesOrderDryRunResult.textContent = "";
  elements.salesOrderExportStatus.textContent = "Sample loaded. Search/select a ledger and item from synced Tally data before dry-run.";
}

function updateSalesOrderPayloadPreview(): Record<string, unknown> {
  const payload = sampleSalesOrderPayload();
  elements.salesOrderPayloadInput.value = JSON.stringify(payload, null, 2);
  return payload;
}

function updateSalesOrderLineFromInput(lineId: number, patch: Partial<SalesOrderLine>): void {
  salesOrderLines = salesOrderLines.map((line) => {
    if (line.id !== lineId) return line;
    const next = { ...line, ...patch };
    next.amount = Math.round((Number(next.quantity || 0) * Number(next.rate || 0) + Number.EPSILON) * 100) / 100;
    return next;
  });
  updateSalesOrderPayloadPreview();
}

function addSalesOrderLine(): void {
  salesOrderLines.push({ id: salesOrderLineId++, itemName: "", quantity: 1, unit: "PCS", rate: 0, amount: 0, godown: "Main Location" });
  renderSalesOrderLines();
  updateSalesOrderPayloadPreview();
}

function removeSalesOrderLine(lineId: number): void {
  salesOrderLines = salesOrderLines.filter((line) => line.id !== lineId);
  if (!salesOrderLines.length) addSalesOrderLine();
  renderSalesOrderLines();
  updateSalesOrderPayloadPreview();
}

function renderSalesOrderLines(): void {
  elements.salesOrderItemsContainer.innerHTML = salesOrderLines
    .map(
      (line, index) => `
        <div class="line-item" data-line-id="${line.id}">
          <label class="line-item-name">Item ${index + 1}
            <input data-field="itemName" list="salesOrderStockItemOptions" value="${escapeHtml(line.itemName)}" placeholder="Search exact Tally stock item" />
          </label>
          <label>Qty
            <input data-field="quantity" type="number" min="0.0001" step="0.0001" value="${escapeHtml(String(line.quantity))}" />
          </label>
          <label>Unit
            <input data-field="unit" value="${escapeHtml(line.unit)}" />
          </label>
          <label>Rate
            <input data-field="rate" type="number" step="0.01" value="${escapeHtml(String(line.rate))}" />
          </label>
          <label>Amount
            <input data-field="amount" type="number" step="0.01" value="${escapeHtml(String(line.amount))}" readonly />
          </label>
          <label>Godown
            <input data-field="godown" value="${escapeHtml(line.godown)}" />
          </label>
          <button class="danger-button remove-line-button" type="button">Remove</button>
        </div>`
    )
    .join("");
  elements.salesOrderItemsContainer.querySelectorAll<HTMLElement>(".line-item").forEach((row) => {
    const lineId = Number(row.dataset.lineId || 0);
    row.querySelectorAll<HTMLInputElement>("input").forEach((input) => {
      input.addEventListener("input", () => {
        const field = input.dataset.field as keyof SalesOrderLine;
        const value = field === "quantity" || field === "rate" || field === "amount" ? Number(input.value || 0) : input.value;
        updateSalesOrderLineFromInput(lineId, { [field]: value } as Partial<SalesOrderLine>);
        const current = salesOrderLines.find((line) => line.id === lineId);
        const amountInput = row.querySelector<HTMLInputElement>('input[data-field="amount"]');
        if (current && amountInput) amountInput.value = String(current.amount);
        if (field === "itemName") scheduleStockItemSearch(input.value);
      });
    });
    row.querySelector<HTMLButtonElement>(".remove-line-button")?.addEventListener("click", () => removeSalesOrderLine(lineId));
  });
}

function renderDatalist(list: HTMLDataListElement, rows: Record<string, unknown>[], nameKey: string, noteKeys: string[] = []): void {
  list.innerHTML = rows
    .map((row) => {
      const name = String(row[nameKey] || "");
      const note = noteKeys.map((key) => String(row[key] || "")).filter(Boolean).join(" | ");
      return `<option value="${escapeHtml(name)}" label="${escapeHtml(note)}"></option>`;
    })
    .join("");
}

async function searchSalesOrderLedgers(search: string): Promise<void> {
  const companyName = selectedCompany();
  if (!companyName || search.trim().length < 2) return;
  try {
    const result = await api.queryDb({ table: "ledgers", companyName, search, limit: 25, offset: 0 });
    renderDatalist(elements.salesOrderLedgerOptions, result.rows, "ledger_name", ["parent_group", "mobile", "gstin"]);
  } catch (error) {
    elements.salesOrderExportStatus.textContent = error instanceof Error ? error.message : "Ledger search failed.";
  }
}

async function searchSalesOrderVoucherTypes(search: string): Promise<void> {
  const companyName = selectedCompany();
  if (!companyName) return;
  try {
    const result = await api.queryDb({ table: "voucherTypes", companyName, search: search || "sales order", limit: 50, offset: 0 });
    renderDatalist(elements.salesOrderVoucherTypeOptions, result.rows, "voucher_type_name", ["parent_group", "numbering_method"]);
    const exactSalesOrder = result.rows.find((row) => /sales/i.test(String(row.voucher_type_name || "")) && /order/i.test(String(row.voucher_type_name || "")));
    if (exactSalesOrder && (!elements.salesOrderVoucherTypeInput.value.trim() || normalizeSimple(elements.salesOrderVoucherTypeInput.value) === "sales order")) {
      elements.salesOrderVoucherTypeInput.value = String(exactSalesOrder.voucher_type_name || "Sales Order");
      updateSalesOrderPayloadPreview();
    }
  } catch (error) {
    elements.salesOrderExportStatus.textContent = error instanceof Error ? error.message : "Voucher type search failed.";
  }
}

async function searchSalesOrderStockItems(search: string): Promise<void> {
  const companyName = selectedCompany();
  if (!companyName || search.trim().length < 2) return;
  try {
    const result = await api.queryDb({ table: "stockItems", companyName, search, limit: 30, offset: 0 });
    renderDatalist(elements.salesOrderStockItemOptions, result.rows, "item_name", ["parent_group", "base_unit"]);
  } catch (error) {
    elements.salesOrderExportStatus.textContent = error instanceof Error ? error.message : "Stock item search failed.";
  }
}

function normalizeSimple(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function scheduleLedgerSearch(search: string): void {
  if (ledgerSearchTimer !== null) window.clearTimeout(ledgerSearchTimer);
  ledgerSearchTimer = window.setTimeout(() => void searchSalesOrderLedgers(search), 220);
}

function scheduleVoucherTypeSearch(search: string): void {
  if (voucherTypeSearchTimer !== null) window.clearTimeout(voucherTypeSearchTimer);
  voucherTypeSearchTimer = window.setTimeout(() => void searchSalesOrderVoucherTypes(search), 220);
}

function scheduleStockItemSearch(search: string): void {
  if (stockSearchTimer !== null) window.clearTimeout(stockSearchTimer);
  stockSearchTimer = window.setTimeout(() => void searchSalesOrderStockItems(search), 220);
}

function setConnectionStatus(connected: boolean, message: string): void {
  elements.connectionBadge.textContent = connected ? "Tally Connected" : "Not Connected";
  elements.connectionBadge.className = connected ? "status-pill ok" : "status-pill muted";
  elements.statusText.textContent = message;
}

function setCompanies(companies: Company[], selected = ""): void {
  const names = [...new Set(companies.map((company) => company.name).filter(Boolean))];
  const previousDisplay = elements.displayCompanySelect.value;
  elements.companySelect.innerHTML = "";
  elements.displayCompanySelect.innerHTML = "";
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = names.length ? "Select company" : "No company selected";
  elements.companySelect.appendChild(placeholder);
  const allDisplay = document.createElement("option");
  allDisplay.value = "";
  allDisplay.textContent = "All companies";
  elements.displayCompanySelect.appendChild(allDisplay);
  for (const name of names) {
    const option = document.createElement("option");
    option.value = name;
    option.textContent = name;
    elements.companySelect.appendChild(option);
    const displayOption = document.createElement("option");
    displayOption.value = name;
    displayOption.textContent = name;
    elements.displayCompanySelect.appendChild(displayOption);
  }
  elements.companySelect.value = selected && names.includes(selected) ? selected : names[0] || "";
  elements.displayCompanySelect.value = previousDisplay && names.includes(previousDisplay) ? previousDisplay : elements.companySelect.value;
  elements.companyCount.textContent = `${formatNumber(names.length)} detected`;
}

async function loadCompaniesFromDb(preferred = selectedCompany()): Promise<void> {
  try {
    const result = await api.queryDb({ table: "companies", limit: 1000, offset: 0 });
    const companies = result.rows
      .map((row) => String(row.company_name || row.name || ""))
      .filter(Boolean)
      .map((name) => ({ name }));
    if (preferred && !companies.some((company) => company.name === preferred)) {
      companies.unshift({ name: preferred });
    }
    setCompanies(companies, preferred);
  } catch {
    if (preferred) setCompanies([{ name: preferred }], preferred);
  }
}

function renderEntityList(counts: Record<string, number> = {}): void {
  const groups = [...new Set(tables.map((table) => table.group))];
  elements.entityList.innerHTML = groups
    .map((group) => {
      const buttons = tables
        .filter((table) => table.group === group)
        .map((table) => {
          const count = counts[table.key];
          const countText = typeof count === "number" ? `<span>${formatNumber(count)}</span>` : "";
          return `<button class="entity-button ${table.key === activeTable ? "active" : ""}" data-table="${table.key}">
            <strong>${escapeHtml(table.label)}</strong>${countText}
          </button>`;
        })
        .join("");
      return `<div class="entity-group"><h3>${escapeHtml(group)}</h3>${buttons}</div>`;
    })
    .join("");

  elements.entityList.querySelectorAll<HTMLButtonElement>(".entity-button").forEach((button) => {
    button.addEventListener("click", async () => {
      activeTable = button.dataset.table || "vouchers";
      currentPage = 1;
      renderEntityList(counts);
      await refreshData();
    });
  });
}

async function refreshOverview(): Promise<void> {
  const companyName = displayCompany();
  try {
    const dashboard = await api.getDashboard(companyName || undefined);
    elements.overviewCompany.textContent = companyName ? String(dashboard.selectedCompany || companyName) : "All companies";
    elements.overviewDbPath.textContent = String(dashboard.dbPath || "-");
    elements.overviewLastSync.textContent = String(dashboard.lastSyncTime || "-");
    elements.lastStatusText.textContent = `Last sync status: ${String(dashboard.lastSyncStatus || "none")}`;
    elements.diagDbPath.textContent = String(dashboard.dbPath || "-");
    elements.diagLastSync.textContent = String(dashboard.lastSyncTime || "-");

    const dashboardTotals = (dashboard.tableTotals || {}) as Record<string, unknown>;
    const counts = Object.fromEntries(
      overviewTableKeys.map((key) => [key, Number(dashboardTotals[key] || 0)])
    ) as Record<string, number>;
    lastOverviewCounts = counts;

    const cards = [
      ["Ledger Masters", counts.ledgers],
      ["Ledger Aliases", dashboard.ledgerAliases],
      ["Ledger Selectable Names", dashboard.ledgerSelectableNames],
      ["Deleted Ledgers", dashboard.deletedLedgers],
      ["Ledger Groups", counts.ledgerGroupMasters],
      ["Stock Item Masters", counts.stockItems],
      ["Stock Item Aliases", dashboard.stockItemAliases],
      ["Stock Selectable Names", dashboard.stockItemSelectableNames],
      ["Deleted Stock Items", dashboard.deletedStockItems],
      ["Stock Groups", counts.stockGroups],
      ["Stock Categories", counts.stockCategories],
      ["Units", counts.units],
      ["Godowns", counts.godowns],
      ["Price Levels", counts.priceLevels],
      ["Voucher Types", counts.voucherTypes],
      ["Vouchers", counts.vouchers],
      ["Deleted Vouchers", dashboard.deletedVouchers],
      ["Voucher Ledger Entries", counts.voucherLedgerEntries],
      ["Voucher Item Rows", counts.voucherItems],
      ["Bill References", counts.billReferences],
      ["Stock Batches", counts.stockBatches],
      ["Sales Orders", counts.salesOrders],
      ["Sales Order Items", counts.salesOrderItems],
      ["Purchase Orders", counts.purchaseOrders],
      ["Purchase Order Items", counts.purchaseOrderItems],
      ["Receivables", counts.receivables],
      ["Payables", counts.payables],
      ["Trial Balance Rows", counts.trialBalance],
      ["Stock Summary Rows", counts.stockSummary]
    ];

    elements.overviewCards.innerHTML = cards
      .map(([label, count]) => `<div class="metric"><span>${escapeHtml(String(label))}</span><strong>${formatNumber(count)}</strong></div>`)
      .join("");
    renderEntityList(counts);
    if (overviewRetryTimer !== null) {
      window.clearTimeout(overviewRetryTimer);
      overviewRetryTimer = null;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Saved totals are temporarily unavailable.";
    elements.lastStatusText.textContent = `Saved totals temporarily unavailable; keeping the last confirmed values. ${message}`;
    if (Object.keys(lastOverviewCounts).length) renderEntityList(lastOverviewCounts);
    if (overviewRetryTimer === null) {
      overviewRetryTimer = window.setTimeout(() => {
        overviewRetryTimer = null;
        void refreshOverview();
      }, 1000);
    }
  }
}

async function refreshDiagnostics(): Promise<void> {
  const diagnostics = await api.getDiagnostics();
  const { ip, port } = connectionInput();
  elements.diagTallyUrl.textContent = `http://${ip}:${port}`;
  elements.diagDbPath.textContent = String(diagnostics.dbPath || "-");
  elements.diagExportFolder.textContent = String(diagnostics.exportFolder || "-");
}

async function refreshAllSync(): Promise<void> {
  elements.allSyncContainer.innerHTML = `<div class="empty-state">Loading synced company folders...</div>`;
  try {
    const companies = await api.queryDb({ table: "companies", limit: 1000, offset: 0 });
    if (!companies.rows.length) {
      elements.allSyncContainer.innerHTML = `<div class="empty-state">No synced company folders yet.</div>`;
      return;
    }
    const cards = await Promise.all(
      companies.rows.map(async (company) => {
        const companyName = String(company.company_name || "");
        const dashboard = await api.getDashboard(companyName);
        return { company, dashboard };
      })
    );
    elements.allSyncContainer.innerHTML = cards
      .map(({ company, dashboard }) => {
        const companyName = String(company.company_name || "");
        return `<details class="company-sync-card" open>
          <summary><strong>${escapeHtml(companyName)}</strong><span>${escapeHtml(String(company.db_path || dashboard.dbPath || ""))}</span></summary>
          <div class="metric-grid compact-grid">
            <div class="metric"><span>Ledgers</span><strong>${formatNumber(dashboard.ledgers)}</strong></div>
            <div class="metric"><span>Stock Items</span><strong>${formatNumber(dashboard.stockItems)}</strong></div>
            <div class="metric"><span>Vouchers</span><strong>${formatNumber(dashboard.vouchers)}</strong></div>
            <div class="metric"><span>Voucher Items</span><strong>${formatNumber(dashboard.voucherItems)}</strong></div>
            <div class="metric"><span>Sales Orders</span><strong>${formatNumber(dashboard.salesOrders)}</strong></div>
            <div class="metric"><span>Last Sync</span><strong>${escapeHtml(String(dashboard.lastSyncTime || "-"))}</strong></div>
          </div>
          <dl class="info-grid">
            <dt>Data Folder</dt><dd>${escapeHtml(String(company.data_folder || ""))}</dd>
            <dt>Reports Folder</dt><dd>${escapeHtml(String(company.reports_folder || ""))}</dd>
          </dl>
        </details>`;
      })
      .join("");
  } catch (error) {
    elements.allSyncContainer.innerHTML = `<div class="empty-state">${escapeHtml(error instanceof Error ? error.message : "Could not load all sync data.")}</div>`;
  }
}

function pageSize(): number {
  return Number(elements.limitSelect.value || 50);
}

function maxPage(total = lastTotalRows): number {
  return Math.max(1, Math.ceil(total / pageSize()));
}

function updatePager(total: number, shown: number): void {
  lastTotalRows = total;
  currentPage = Math.min(Math.max(1, currentPage), maxPage(total));
  const start = total === 0 ? 0 : (currentPage - 1) * pageSize() + 1;
  const end = total === 0 ? 0 : start + shown - 1;
  elements.pageStatus.textContent = `Page ${currentPage} / ${maxPage(total)} | showing ${formatNumber(start)}-${formatNumber(end)} of ${formatNumber(total)} saved rows`;
  elements.firstPageButton.disabled = currentPage <= 1;
  elements.prevPageButton.disabled = currentPage <= 1;
  elements.nextPageButton.disabled = currentPage >= maxPage(total);
  elements.lastPageButton.disabled = currentPage >= maxPage(total);
}

function renderTable(container: HTMLElement, rows: Record<string, unknown>[], allowDetail = false): void {
  if (!rows.length) {
    container.innerHTML = `<div class="empty-state">No saved rows found.</div>`;
    return;
  }
  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const header = columns.map((column) => `<th>${escapeHtml(labelize(column))}</th>`).join("");
  const body = rows
    .map((row, index) => {
      const cells = columns
        .map((column) => {
          const value = String(row[column] ?? "");
          const preview = value.length > 300 ? `${value.slice(0, 300)}...` : value;
          return `<td title="${escapeHtml(value.slice(0, 1000))}">${escapeHtml(preview)}</td>`;
        })
        .join("");
      return `<tr ${allowDetail ? `data-index="${index}"` : ""}>${cells}</tr>`;
    })
    .join("");
  container.innerHTML = `<table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`;
  if (!allowDetail) return;
  container.querySelectorAll<HTMLTableRowElement>("tbody tr").forEach((rowElement) => {
    rowElement.addEventListener("click", async () => {
      const row = rows[Number(rowElement.dataset.index || 0)];
      await showRowDetail(row);
    });
  });
}

async function showRowDetail(row: Record<string, unknown>): Promise<void> {
  elements.rowDetail.classList.remove("hidden");
  elements.rowDetail.innerHTML = `<div class="row-detail-heading">Loading full saved row...</div>`;
  let fullRow = row;
  const id = Number(row.id);
  const def = tableDef();
  if (Number.isFinite(id) && def.kind !== "ledgerGroups" && def.kind !== "ledgerBalances") {
    try {
      const companyName = String(row.source_company || displayCompany() || "");
      fullRow = (await api.getRow({ table: activeTable, companyName: companyName || undefined, id })) || row;
    } catch {
      fullRow = row;
    }
  }
  elements.rowDetail.innerHTML = `
    <div class="row-detail-heading">Selected row full SQLite data</div>
    <pre>${escapeHtml(JSON.stringify(fullRow, null, 2))}</pre>
  `;
}

function renderLedgerGroups(result: DbQueryResult): void {
  elements.rowDetail.classList.add("hidden");
  if (!result.rows.length) {
    elements.dataTableContainer.innerHTML = `<div class="empty-state">No ledger groups found. Try searching Sundry Debtors, Sundry Creditors, or a party name.</div>`;
    return;
  }
  const html = result.rows
    .map((group) => {
      const ledgers = (group.ledgers as Record<string, unknown>[] | undefined) || [];
      const columns = Array.from(new Set(ledgers.flatMap((ledger) => Object.keys(ledger))));
      const head = columns.map((column) => `<th>${escapeHtml(labelize(column))}</th>`).join("");
      const body = ledgers
        .map((ledger) => `<tr>${columns.map((column) => `<td>${escapeHtml(String(ledger[column] ?? ""))}</td>`).join("")}</tr>`)
        .join("");
      const isImportant = /sundry|debtor|creditor/i.test(String(group.group_name || ""));
      return `
        <details class="ledger-group" ${isImportant ? "open" : ""}>
          <summary><strong>${escapeHtml(String(group.group_name || "(No parent group)"))}</strong><span>${formatNumber(group.ledger_count)} direct / ${formatNumber(group.descendant_ledger_count)} incl. descendants; ${formatNumber(group.shown_ledger_count)} shown</span></summary>
          <div class="table-container nested"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>
        </details>`;
    })
    .join("");
  elements.dataTableContainer.innerHTML = `<div class="ledger-groups">${html}</div>`;
}

async function refreshData(): Promise<void> {
  const def = tableDef();
  elements.dataTitle.textContent = def.label;
  elements.dataSubtitle.textContent = def.description || "Loading saved SQLite rows...";
  elements.dataTableContainer.innerHTML = `<div class="empty-state">Loading ${escapeHtml(def.label)}...</div>`;
  elements.rowDetail.classList.add("hidden");
  const offset = (currentPage - 1) * pageSize();
  const companyName = displayCompany();

  try {
    let result: DbQueryResult;
    if (def.kind === "ledgerGroups") {
      if (!companyName) throw new Error("Choose one company in Display Scope for this grouped view.");
      result = await api.getLedgerGroups({ companyName, search: elements.searchInput.value, limit: pageSize(), offset });
      renderLedgerGroups(result);
    } else if (def.kind === "ledgerBalances") {
      if (!companyName) throw new Error("Choose one company in Display Scope for ledger balance checks.");
      result = await api.getLedgerBalances({
        companyName,
        fromDate: toYyyyMmDd(elements.fromDateInput.value),
        toDate: toYyyyMmDd(elements.toDateInput.value),
        search: elements.searchInput.value,
        limit: pageSize(),
        offset
      });
      lastRows = result.rows;
      renderTable(elements.dataTableContainer, result.rows, true);
    } else {
      result = await api.queryDb({
        table: activeTable,
        companyName: companyName || undefined,
        search: elements.searchInput.value,
        limit: pageSize(),
        offset
      });
      lastRows = result.rows;
      renderTable(elements.dataTableContainer, result.rows, true);
    }
    updatePager(result.total, result.rows.length);
    elements.dataSubtitle.textContent = `${formatNumber(result.total)} total saved rows. Showing a paged view so the 1.39 GB mirror does not freeze the app.`;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load table.";
    elements.dataSubtitle.textContent = message;
    elements.dataTableContainer.innerHTML = `<div class="empty-state">${escapeHtml(message)}</div>`;
    updatePager(0, 0);
  }
}

function showScreen(screenName: string): void {
  document.querySelectorAll<HTMLButtonElement>(".nav-button").forEach((button) => {
    button.classList.toggle("active", button.dataset.screen === screenName);
  });
  document.querySelectorAll<HTMLElement>(".screen").forEach((screen) => screen.classList.add("hidden"));
  $(`#screen-${screenName}`).classList.remove("hidden");
}

function updateProgress(progress: SyncProgress): void {
  elements.progressStage.textContent = `${progress.stage || progress.entityType || "Running"} (${progress.step || 0}/${progress.totalSteps || 0})`;
  elements.progressPercent.textContent = `${Math.max(0, Math.min(100, Math.round(progress.percent || 0)))}%`;
  elements.progressFill.style.width = `${Math.max(0, Math.min(100, progress.percent || 0))}%`;
  elements.progressFill.dataset.status = progress.status;
  elements.progressMessage.textContent = progress.message || "";
  elements.syncModeLabel.textContent = progress.status;
  elements.syncModeLabel.className = progress.status === "success" ? "status-pill ok" : progress.status === "failed" ? "status-pill bad" : "status-pill";
}

function stopLiveSyncMonitor(): void {
  if (liveSyncTimer !== null) {
    window.clearInterval(liveSyncTimer);
    liveSyncTimer = null;
  }
}

function batchEntity(batch: Record<string, unknown>): string {
  return String(batch.entity_type || batch.entityType || "");
}

function batchStatus(batch: Record<string, unknown>): string {
  return String(batch.status || "").toLowerCase();
}

async function refreshLiveSyncMonitor(): Promise<void> {
  const elapsed = Math.floor((Date.now() - liveSyncStartedAt) / 1000);
  elements.syncSummary.textContent = `Sync is running. Elapsed ${Math.floor(elapsed / 60)}m ${elapsed % 60}s. Detailed batch rows load after the run finishes.`;
  if (!liveWorkerProgress) {
    updateProgress({
      stage: "Background sync starting",
      entityType: "worker",
      step: 0,
      totalSteps: 4,
      percent: 0,
      status: "running",
      message: "Waiting for the sync worker to report its first real stage."
    });
  }
  if (!elements.syncLogContainer.dataset.running) {
    elements.syncLogContainer.dataset.running = "true";
    elements.syncLogContainer.innerHTML = `<div class="empty-state">Sync is running in the worker. You can leave this screen open; batch details will appear when sync finishes.</div>`;
  }
}

function startLiveSyncMonitor(): void {
  stopLiveSyncMonitor();
  liveSyncStartedAt = Date.now();
  liveWorkerProgress = false;
  // Fresh sync first closes and replaces the selected company's database. Waiting
  // for the regular poll avoids opening a read handle during that reset window.
  liveSyncTimer = window.setInterval(() => void refreshLiveSyncMonitor(), 5000);
  elements.syncLogContainer.dataset.running = "";
  void refreshLiveSyncMonitor();
}

function renderStagedResult(result: StagedSyncResult): void {
  const failed = result.batches.filter((batch) => batchStatus(batch) === "failed").length;
  const partial = result.batches.filter((batch) => batchStatus(batch) === "partial").length;
  const skipped = result.batches.filter((batch) => batchStatus(batch) === "skipped").length;
  const byEntity = new Map<string, { entity: string; batches: number; raw: number; parsed: number; normalized: number; saved: number; failed: number; status: string }>();
  for (const batch of result.batches) {
    const entity = batchEntity(batch);
    const current = byEntity.get(entity) || { entity, batches: 0, raw: 0, parsed: 0, normalized: 0, saved: 0, failed: 0, status: "ok" };
    current.batches += 1;
    current.raw += Number(batch.rawCount || 0);
    current.parsed += Number(batch.parsedCount || 0);
    current.normalized += Number(batch.normalizedCount || 0);
    current.saved += Number(batch.savedCount || 0);
    current.failed += Number(batch.failedCount || 0);
    if (batchStatus(batch) === "failed") current.status = "failed";
    if (batchStatus(batch) === "partial" && current.status !== "failed") current.status = "review";
    byEntity.set(entity, current);
  }
  elements.syncHealthReport.classList.remove("hidden");
  elements.syncHealthReport.innerHTML = `
    <div class="audit-banner ${result.status === "success" && !failed && !partial && !skipped ? "success" : failed ? "failed" : "review"}">
      <div>
        <h2>${result.stopped ? "SYNC STOPPED" : result.status === "success" && !failed && !partial && !skipped ? "SYNC FINISHED" : "SYNC FINISHED WITH ITEMS TO REVIEW"}</h2>
        <p>This is last-run write activity, not the size of your database. A zero write count means unchanged existing rows were kept.</p>
        ${candidateNote(result)}
        ${phaseTimingLine(result.phaseTimings)}
      </div>
      <span>Run #${result.runId}</span>
    </div>
    <div class="audit-grid">
      <span>Batches <strong>${formatNumber(result.batches.length)}</strong></span>
      <span>Failed <strong>${formatNumber(failed)}</strong></span>
      <span>Partial <strong>${formatNumber(partial)}</strong></span>
      <span>Skipped <strong>${formatNumber(skipped)}</strong></span>
      <span>Saved Rows In Batches <strong>${formatNumber([...byEntity.values()].reduce((sum, row) => sum + row.saved, 0))}</strong></span>
    </div>
    <div class="table-container compact">
      <table>
        <thead><tr><th>Entity</th><th>Batches</th><th>Tally Raw</th><th>Parsed</th><th>Mapped</th><th>Writes This Run</th><th>Current Mirror Total</th><th>Failed</th><th>Status</th></tr></thead>
        <tbody>${[...byEntity.values()]
          .map(
            (row) => {
              const overviewKey = syncEntityOverviewKeys[row.entity];
              const mirrorTotal = overviewKey && Object.prototype.hasOwnProperty.call(lastOverviewCounts, overviewKey)
                ? formatNumber(lastOverviewCounts[overviewKey])
                : "-";
              const writeActivity = row.saved === 0 ? "0 (existing kept)" : formatNumber(row.saved);
              return `<tr><td>${escapeHtml(row.entity)}</td><td>${row.batches}</td><td>${formatNumber(row.raw)}</td><td>${formatNumber(row.parsed)}</td><td>${formatNumber(row.normalized)}</td><td>${escapeHtml(writeActivity)}</td><td>${mirrorTotal}</td><td>${formatNumber(row.failed)}</td><td>${escapeHtml(row.status)}</td></tr>`;
            }
          )
          .join("")}</tbody>
      </table>
    </div>`;
  renderTable(elements.syncLogContainer, result.batches.slice().reverse());
  elements.syncLogContainer.dataset.running = "";
  updateProgress({
    stage: result.stopped ? "Sync stopped" : "Sync finished",
    entityType: "done",
    step: 4,
    totalSteps: 4,
    percent: 100,
    status: result.status === "failed" ? "failed" : result.status === "partial" ? "partial" : "success",
    // A stopped run reports status "partial" on purpose -- that is what makes
    // a fresh sync discard its candidate database and leave the live mirror
    // untouched. Saying "partial" to the person who pressed Stop reads as
    // something having gone wrong, so the two are worded apart here.
    message: result.stopped
      ? `Stopped. Nothing was changed; ${formatNumber(result.batches.length)} batches had already finished and are kept. Run it again whenever you like.`
      : `Staged sync ${result.status}; ${formatNumber(result.batches.length)} batches logged.`
  });
}

function renderIncrementalResult(result: SyncResult): void {
  const fetched = result.results.reduce((sum, row) => sum + row.fetched, 0);
  const inserted = result.results.reduce((sum, row) => sum + row.inserted, 0);
  const updated = result.results.reduce((sum, row) => sum + row.updated, 0);
  const unchanged = result.results.reduce((sum, row) => sum + (row.unchanged || 0), 0);
  const failed = result.results.reduce((sum, row) => sum + row.failed, 0);
  elements.syncHealthReport.classList.remove("hidden");
  elements.syncHealthReport.innerHTML = `
    <div class="audit-banner ${failed ? "failed" : "success"}">
      <div>
        <h2>INCREMENTAL SYNC FINISHED</h2>
        <p>Inserted/updated are last-run changes only. Data Explorer shows actual saved totals.</p>
      </div>
      <span>${escapeHtml(result.finishedAt)}</span>
    </div>
    <div class="audit-grid">
      <span>Fetched <strong>${formatNumber(fetched)}</strong></span>
      <span>Inserted <strong>${formatNumber(inserted)}</strong></span>
      <span>Actually Updated <strong>${formatNumber(updated)}</strong></span>
      <span>Unchanged <strong>${formatNumber(unchanged)}</strong></span>
      <span>Failed <strong>${formatNumber(failed)}</strong></span>
    </div>`;
  renderTable(elements.syncLogContainer, result.results as unknown as Record<string, unknown>[]);
  updateProgress({
    stage: "Incremental sync finished",
    entityType: "done",
    step: 4,
    totalSteps: 4,
    percent: 100,
    status: failed ? "failed" : "success",
    message: `${formatNumber(inserted)} inserted, ${formatNumber(updated)} changed, ${formatNumber(unchanged)} unchanged.`
  });
}

async function runFreshFullSync(): Promise<void> {
  elements.syncHealthReport.classList.add("hidden");
  elements.syncSummary.textContent = "Running fresh full sync. Existing SQLite rows are replaced only by the sync engine.";
  updateProgress({ stage: "Starting fresh sync", entityType: "start", step: 0, totalSteps: 4, percent: 0, status: "running", message: "Preparing full local mirror sync." });
  startLiveSyncMonitor();
  try {
    const result = await api.syncStagedFull(syncInput());
    stopLiveSyncMonitor();
    await refreshOverview();
    renderStagedResult(result);
    await refreshData();
    await refreshDiagnostics();
  } catch (error) {
    stopLiveSyncMonitor();
    const message = error instanceof Error ? error.message : "Fresh sync failed.";
    elements.syncSummary.textContent = message;
    updateProgress({ stage: "Fresh sync failed", entityType: "error", step: 0, totalSteps: 4, percent: 0, status: "failed", message });
  } finally {
    showStopButton(false);
    await refreshCandidates();
  }
}

const PHASE_LABELS: Record<string, string> = {
  masters: "Masters",
  voucherIndexScan: "Voucher index",
  voucherFetch: "Vouchers",
  voucherReconciliation: "Reconciliation",
  balances: "Balances",
  validation: "Validation",
  promotion: "Handover"
};

function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function phaseTimingLine(timings?: Record<string, number>): string {
  if (!timings) return "";
  const parts = Object.entries(timings)
    .filter(([, ms]) => Number.isFinite(ms) && ms > 0)
    .map(([phase, ms]) => `${escapeHtml(PHASE_LABELS[phase] || phase)} ${formatDuration(ms)}`);
  return parts.length ? `<p>Time by phase: ${parts.join(" · ")}</p>` : "";
}

function candidateNote(result: StagedSyncResult): string {
  const candidate = result.candidate;
  if (!candidate) return "";
  if (candidate.handedOverWithoutFetch) return "<p>Handed over an earlier validated sync without asking Tally again.</p>";
  if (candidate.resumed) return "<p>Continued from work an earlier full sync had already saved.</p>";
  return "";
}

function tallyDateLabel(value: string): string {
  return /^\d{8}$/.test(value) ? `${value.slice(6, 8)}-${value.slice(4, 6)}-${value.slice(0, 4)}` : value;
}

const CANDIDATE_STATE_TEXT: Record<string, string> = {
  fetching: "Stopped while fetching. The next full sync of this range continues from it.",
  fetched: "Fetched, not yet validated. The next full sync of this range validates it without fetching again.",
  validating: "Stopped while validating. The next full sync of this range validates it again.",
  validated: "Validated and ready to hand over.",
  promoting: "The handover was interrupted. It can be handed over again.",
  promotion_failed: "The handover did not finish. The live mirror was left as it was; hand it over again when ready."
};

async function refreshCandidates(): Promise<void> {
  const panel = syncEl<HTMLElement>("candidatePanel");
  const list = syncEl<HTMLElement>("candidateList");
  if (!panel || !list) return;
  const company = selectedCompany();
  if (!company) {
    panel.hidden = true;
    return;
  }
  try {
    const outcome = await api.listSyncCandidates(company);
    const candidates = outcome.candidates || [];
    panel.hidden = candidates.length === 0;
    list.innerHTML = candidates.map((candidate) => {
      const vouchers = candidate.validatedCounts?.vouchers;
      return `
        <div class="candidate-row" data-candidate-id="${escapeHtml(candidate.candidateId)}">
          <div>
            <strong>${escapeHtml(tallyDateLabel(candidate.fromDate))} to ${escapeHtml(tallyDateLabel(candidate.toDate))}</strong>
            <p>${escapeHtml(CANDIDATE_STATE_TEXT[candidate.state] || candidate.state)}</p>
            <p class="hint">Last changed ${escapeHtml(new Date(candidate.updatedAt).toLocaleString())}${vouchers !== undefined ? ` · ${formatNumber(vouchers)} vouchers validated` : ""}${candidate.handoverAttempts ? ` · ${candidate.handoverAttempts} handover attempt(s)` : ""}</p>
            ${candidate.lastError ? `<p class="hint">${escapeHtml(candidate.lastError)}</p>` : ""}
          </div>
          <div class="button-row">
            ${candidate.canHandOver ? `<button class="primary-button" data-candidate-action="hand-over">Hand over now</button>` : ""}
            <button class="secondary-button" data-candidate-action="discard">Discard</button>
          </div>
        </div>`;
    }).join("");
  } catch {
    panel.hidden = true;
  }
}

function bindCandidates(): void {
  const list = syncEl<HTMLElement>("candidateList");
  const status = syncEl<HTMLParagraphElement>("candidateStatus");
  list?.addEventListener("click", async (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-candidate-action]");
    const row = button?.closest<HTMLElement>("[data-candidate-id]");
    if (!button || !row) return;
    const input = { companyName: selectedCompany(), candidateId: row.dataset.candidateId || "" };
    const setStatus = (text: string) => { if (status) status.textContent = text; };
    if (button.dataset.candidateAction === "discard") {
      if (!window.confirm("Discard this kept full sync? Its data is deleted and a new full sync would have to fetch everything from Tally again.")) return;
      button.disabled = true;
      try {
        const outcome = await api.discardSyncCandidate(input);
        setStatus(outcome.ok ? "Discarded." : outcome.error || "It could not be discarded.");
      } catch (error) {
        setStatus(error instanceof Error ? error.message : "It could not be discarded.");
      }
      await refreshCandidates();
      return;
    }
    button.disabled = true;
    setStatus("Finishing safe handover…");
    try {
      const outcome = await api.handOverSyncCandidate(input);
      setStatus(`Handed over in ${formatDuration(outcome.promotionMs)}. The live mirror is verified.`);
      await refreshOverview();
      await refreshData();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "The handover did not finish. The live mirror was left as it was.");
    } finally {
      showStopButton(false);
      await refreshCandidates();
    }
  });
}

async function runIncrementalSync(): Promise<void> {
  elements.syncHealthReport.classList.add("hidden");
  elements.syncSummary.textContent = "Running incremental sync. Existing rows are preserved; changed rows are replaced/upserted for the selected company only.";
  updateProgress({ stage: "Starting incremental sync", entityType: "start", step: 0, totalSteps: 4, percent: 0, status: "running", message: "Preparing staged incremental mirror sync." });
  startLiveSyncMonitor();
  try {
    const result = await api.syncStagedIncremental(syncInput());
    stopLiveSyncMonitor();
    await refreshOverview();
    renderStagedResult(result);
    await refreshData();
    await refreshDiagnostics();
    await refreshAllSync();
  } catch (error) {
    stopLiveSyncMonitor();
    const message = error instanceof Error ? error.message : "Incremental sync failed.";
    elements.syncSummary.textContent = message;
    updateProgress({ stage: "Incremental sync failed", entityType: "error", step: 0, totalSteps: 4, percent: 0, status: "failed", message });
  }
}

async function runVoucherDateRangeSync(): Promise<void> {
  const voucherTypes = (($<HTMLInputElement>("#voucherTypesInput").value || "").split(",").map((value) => value.trim()).filter(Boolean));
  const forceResync = $<HTMLInputElement>("#forceVoucherResyncToggle").checked;
  elements.syncHealthReport.classList.add("hidden");
  elements.syncSummary.textContent = "Running serial voucher date-range sync.";
  updateProgress({ stage: "Voucher date-range sync", entityType: "vouchers", step: 0, totalSteps: 1, percent: 0, status: "running", message: "Processing one date batch at a time." });
  startLiveSyncMonitor();
  try {
    const result = await api.syncVoucherDateRange({ ...syncInput(), voucherTypes, forceResync });
    stopLiveSyncMonitor();
    await refreshOverview();
    renderStagedResult(result);
    await refreshData();
  } catch (error) {
    stopLiveSyncMonitor();
    const message = error instanceof Error ? error.message : "Voucher date-range sync failed.";
    elements.syncSummary.textContent = message;
    updateProgress({ stage: "Voucher date-range sync failed", entityType: "vouchers", step: 0, totalSteps: 1, percent: 0, status: "failed", message });
  }
}

async function persistSettings(): Promise<void> {
  await api.saveSettings({
    ...connectionInput(),
    selectedCompany: selectedCompany(),
    syncType: elements.automaticSyncToggle.checked ? "automatic" : "manual",
    syncFrequency: elements.frequencySelect.value as Settings["syncFrequency"],
    // Saving from this screen IS the choice. From here on the scheduler
    // never changes syncType on its own.
    syncTypeChosen: true
  });
}

async function loadSettings(): Promise<void> {
  const settings = await api.getSettings();
  elements.ipInput.value = settings.ip || "localhost";
  elements.portInput.value = String(settings.port || 9000);
  elements.frequencySelect.value = settings.syncFrequency || "30m";
  elements.automaticSyncToggle.checked = settings.syncType === "automatic";
  elements.lastSyncText.textContent = settings.lastSyncTime ? `Last sync ${new Date(settings.lastSyncTime).toLocaleString()}` : "Never synced";
  await loadCompaniesFromDb(settings.selectedCompany);
}

async function refreshBatchReport(): Promise<void> {
  try {
    const result = await api.queryDb({ table: "syncBatches", companyName: selectedCompany() || undefined, limit: 100, offset: 0 });
    renderTable(elements.batchReportContainer, result.rows);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load sync batches.";
    elements.batchReportContainer.innerHTML = `<div class="empty-state">${escapeHtml(message)}</div>`;
  }
}

async function refreshSalesOrderExport(): Promise<void> {
  try {
    const capabilities = await api.salesOrderExportCapabilities();
    const apiPort = Number(capabilities.apiPort || 5174);
    elements.salesOrderExportApi.textContent = `http://127.0.0.1:${apiPort}`;
    elements.salesOrderExportPushEnabled.textContent = String(capabilities.writesAllowed || false);
    elements.salesOrderExportVoucherType.textContent = String(capabilities.supportedVoucherType || "Sales Order");
    elements.salesOrderExportOptionalField.textContent = String(capabilities.optionalVoucherField || "<ISOPTIONAL>Yes</ISOPTIONAL>");
    const logs = await api.salesOrderExportLogs(selectedCompany() || undefined);
    renderTable(elements.salesOrderExportLogs, logs);
    if (!elements.salesOrderPayloadInput.value.trim()) loadSalesOrderSample();
    await searchSalesOrderVoucherTypes(elements.salesOrderVoucherTypeInput.value);
    elements.salesOrderExportStatus.textContent = `Ready. Dry-run endpoint: POST http://127.0.0.1:${apiPort}/api/tally-export/sales-order/dry-run`;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load sales order export status.";
    elements.salesOrderExportStatus.textContent = message;
    elements.salesOrderExportLogs.innerHTML = `<div class="empty-state">${escapeHtml(message)}</div>`;
  }
}

async function runSalesOrderDryRun(): Promise<void> {
  elements.salesOrderExportStatus.textContent = "Generating dry-run XML...";
  elements.salesOrderDryRunResult.classList.add("hidden");
  try {
    const payload = updateSalesOrderPayloadPreview();
    const result = await api.salesOrderExportDryRun(payload);
    elements.salesOrderDryRunResult.textContent = JSON.stringify(result, null, 2);
    elements.salesOrderDryRunResult.classList.remove("hidden");
    elements.salesOrderExportStatus.textContent = Boolean(result.ok)
      ? "Dry-run OK. XML was generated locally; no Tally write was performed."
      : "Dry-run completed with validation errors. Fix exact ledger/item names and try again.";
    await refreshSalesOrderExport();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Dry-run failed.";
    elements.salesOrderExportStatus.textContent = message;
    elements.salesOrderDryRunResult.textContent = JSON.stringify({ ok: false, error: message }, null, 2);
    elements.salesOrderDryRunResult.classList.remove("hidden");
  }
}

async function pushSalesOrderToTally(): Promise<void> {
  const confirmed = window.confirm("This will create an OPTIONAL Sales Order in Tally for the selected company. Continue?");
  if (!confirmed) return;
  elements.salesOrderExportStatus.textContent = "Pushing optional Sales Order to Tally...";
  elements.salesOrderDryRunResult.classList.add("hidden");
  try {
    const payload = updateSalesOrderPayloadPreview();
    const result = await api.salesOrderExportPush(payload);
    elements.salesOrderDryRunResult.textContent = JSON.stringify(result, null, 2);
    elements.salesOrderDryRunResult.classList.remove("hidden");
    elements.salesOrderExportStatus.textContent = Boolean(result.ok)
      ? "Optional Sales Order pushed to Tally. Check Tally Optional Vouchers / Sales Order."
      : "Push failed. See result errors and saved request/response XML paths.";
    await refreshSalesOrderExport();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Push failed.";
    elements.salesOrderExportStatus.textContent = message;
    elements.salesOrderDryRunResult.textContent = JSON.stringify({ ok: false, error: message }, null, 2);
    elements.salesOrderDryRunResult.classList.remove("hidden");
  }
}

function bindEvents(): void {
  document.querySelectorAll<HTMLButtonElement>(".nav-button").forEach((button) => {
    button.addEventListener("click", async () => {
      showScreen(button.dataset.screen || "overview");
      if (button.dataset.screen === "data") await refreshData();
      if (button.dataset.screen === "all-sync") await refreshAllSync();
      if (button.dataset.screen === "reports") await refreshBatchReport();
      if (button.dataset.screen === "sales-order-export") await refreshSalesOrderExport();
    });
  });

  $("#openExistingDataButton").addEventListener("click", async () => {
    await loadCompaniesFromDb();
    showScreen("data");
    await refreshOverview();
    await refreshData();
  });

  $("#startSyncButton").addEventListener("click", () => {
    showScreen("sync");
    elements.syncSummary.textContent = "Ready. Check Tally connection and company, then press Run Fresh Full Sync when you are ready.";
    updateProgress({
      stage: "Ready to start",
      entityType: "ready",
      step: 0,
      totalSteps: 4,
      percent: 0,
      status: "pending",
      message: "Fresh full sync will replace the selected company's Avatar mirror only after you press the run button."
    });
  });
  $("#refreshOverviewButton").addEventListener("click", refreshOverview);
  $("#refreshAllSyncButton").addEventListener("click", refreshAllSync);
  $("#refreshActiveTableButton").addEventListener("click", refreshData);
  $("#refreshBatchesButton").addEventListener("click", refreshBatchReport);
  $("#refreshSalesOrderExportButton").addEventListener("click", refreshSalesOrderExport);
  $("#loadSalesOrderSampleButton").addEventListener("click", loadSalesOrderSample);
  $("#addSalesOrderItemButton").addEventListener("click", addSalesOrderLine);
  $("#runSalesOrderDryRunButton").addEventListener("click", () => void runSalesOrderDryRun());
  $("#pushSalesOrderButton").addEventListener("click", () => void pushSalesOrderToTally());

  [
    elements.salesOrderSourceIdInput,
    elements.salesOrderDateInput,
    elements.salesOrderReferenceInput,
    elements.salesOrderVoucherNumberInput,
    elements.salesOrderVoucherTypeInput,
    elements.salesOrderSalesLedgerInput,
    elements.salesOrderBuyerInput,
    elements.salesOrderPriceLevelInput,
    elements.salesOrderNarrationInput
  ].forEach((input) => input.addEventListener("input", () => updateSalesOrderPayloadPreview()));
  elements.salesOrderVoucherTypeInput.addEventListener("input", () => {
    scheduleVoucherTypeSearch(elements.salesOrderVoucherTypeInput.value);
    updateSalesOrderPayloadPreview();
  });
  elements.salesOrderLedgerInput.addEventListener("input", () => {
    scheduleLedgerSearch(elements.salesOrderLedgerInput.value);
    updateSalesOrderPayloadPreview();
  });
  elements.salesOrderSalesLedgerInput.addEventListener("input", () => {
    scheduleLedgerSearch(elements.salesOrderSalesLedgerInput.value);
    updateSalesOrderPayloadPreview();
  });

  $("#testConnectionButton").addEventListener("click", async () => {
    setConnectionStatus(false, "Testing connection...");
    try {
      const result = await api.testConnection(connectionInput());
      setConnectionStatus(result.connected, result.message);
      setCompanies(result.companies, selectedCompany() || result.companies[0]?.name || "");
      await persistSettings();
      await refreshOverview();
    } catch (error) {
      setConnectionStatus(false, error instanceof Error ? error.message : "Connection failed.");
    }
  });

  $("#fetchCompaniesButton").addEventListener("click", async () => {
    const result = await api.fetchCompanies(connectionInput());
    setConnectionStatus(result.ok, result.message);
    setCompanies(result.data, selectedCompany() || result.data[0]?.name || "");
    await persistSettings();
  });

  $("#runFullSyncButton").addEventListener("click", () => void runFreshFullSync());
  $("#runVoucherDateRangeButton").addEventListener("click", () => void runVoucherDateRangeSync());
  $("#runIncrementalSyncButton").addEventListener("click", () => void runIncrementalSync());

  elements.companySelect.addEventListener("change", async () => {
    await persistSettings();
    if (elements.salesOrderPayloadInput.value.trim()) updateSalesOrderPayloadPreview();
    else loadSalesOrderSample();
    currentPage = 1;
    await refreshOverview();
    await refreshData();
    await refreshCandidates();
  });
  elements.displayCompanySelect.addEventListener("change", async () => {
    currentPage = 1;
    await refreshOverview();
    await refreshData();
  });
  elements.frequencySelect.addEventListener("change", persistSettings);
  elements.automaticSyncToggle.addEventListener("change", persistSettings);
  elements.ipInput.addEventListener("change", persistSettings);
  elements.portInput.addEventListener("change", persistSettings);

  elements.searchInput.addEventListener("input", () => {
    if (searchTimer !== null) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      currentPage = 1;
      void refreshData();
    }, 250);
  });
  elements.limitSelect.addEventListener("change", async () => {
    currentPage = 1;
    await refreshData();
  });
  elements.firstPageButton.addEventListener("click", async () => {
    currentPage = 1;
    await refreshData();
  });
  elements.prevPageButton.addEventListener("click", async () => {
    currentPage = Math.max(1, currentPage - 1);
    await refreshData();
  });
  elements.nextPageButton.addEventListener("click", async () => {
    currentPage = Math.min(maxPage(), currentPage + 1);
    await refreshData();
  });
  elements.lastPageButton.addEventListener("click", async () => {
    currentPage = maxPage();
    await refreshData();
  });

  function bindExport(id: string, table: "ledgers" | "stockItems" | "vouchers" | "all"): void {
    $(id).addEventListener("click", async () => {
      if (!selectedCompany()) {
        elements.exportStatus.textContent = "Select a company first.";
        return;
      }
      elements.exportStatus.textContent = "Exporting from local SQLite...";
      const output = await api.exportJson({ companyName: selectedCompany(), table });
      elements.exportStatus.textContent = `Export saved to ${output}`;
    });
  }
  bindExport("#exportLedgersButton", "ledgers");
  bindExport("#exportStockItemsButton", "stockItems");
  bindExport("#exportVouchersButton", "vouchers");
  bindExport("#exportAllButton", "all");

  $("#cleanSelectedCompanySlateButton").addEventListener("click", async () => {
    if (!selectedCompany()) {
      elements.cleanupStatus.textContent = "Select a sync company first.";
      return;
    }
    const companyName = selectedCompany();
    elements.cleanupStatus.textContent = `Cleaning local mirror and generated files for ${companyName}...`;
    const result = await api.cleanSelectedCompanySlate({ companyName });
    elements.cleanupStatus.textContent = `Cleaned ${companyName}: ${formatNumber(result.deletedRows)} SQLite rows deleted, files deleted: ${result.deletedFiles.join(", ") || "none"}, SQLite compacted: ${result.vacuumed ? "yes" : "no"}.`;
    currentPage = 1;
    await refreshDiagnostics();
    await refreshOverview();
    await refreshData();
  });

  $("#cleanupDebugButton").addEventListener("click", async () => {
    elements.cleanupStatus.textContent = "Deleting debug files...";
    const result = await api.cleanupGeneratedFiles({ target: "debug" });
    elements.cleanupStatus.textContent = `Deleted: ${result.deleted.join(", ") || "none"}. Skipped: ${result.skipped.join(", ") || "none"}.`;
    await refreshDiagnostics();
  });

  $("#cleanupSelectedExportsButton").addEventListener("click", async () => {
    if (!selectedCompany()) {
      elements.cleanupStatus.textContent = "Select a sync company first.";
      return;
    }
    elements.cleanupStatus.textContent = `Deleting exports for ${selectedCompany()}...`;
    const result = await api.cleanupGeneratedFiles({ target: "exports", companyName: selectedCompany() });
    elements.cleanupStatus.textContent = `Deleted: ${result.deleted.join(", ") || "none"}. Skipped: ${result.skipped.join(", ") || "none"}.`;
    await refreshDiagnostics();
  });

  $("#cleanupAllExportsButton").addEventListener("click", async () => {
    elements.cleanupStatus.textContent = "Deleting all export files...";
    const result = await api.cleanupGeneratedFiles({ target: "exports" });
    elements.cleanupStatus.textContent = `Deleted: ${result.deleted.join(", ") || "none"}. Skipped: ${result.skipped.join(", ") || "none"}.`;
    await refreshDiagnostics();
  });

  api.onSyncProgress((progress) => {
    showStopButton(progress.status === "running" || progress.status === "pending", /handover|handing .*over/i.test(progress.stage || ""));
    liveWorkerProgress = true;
    updateProgress(progress);
  });
}



// ---- Stopping a running sync ---------------------------------------------
//
// The button only exists while something is running, and says what it is
// doing afterwards: pressing Stop does not halt the sync on the spot, it
// stops it after the batch already in flight, because a request Tally has
// begun cannot be taken back.
function syncEl<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

// Progress keeps arriving after Stop is pressed, so the pressed state is
// remembered rather than re-enabled by the next progress message. Once the
// handover has begun it runs to the end: stopping half-way would be the one
// thing that can damage the live mirror.
let stopRequested = false;

function showStopButton(running: boolean, handingOver = false): void {
  const button = syncEl<HTMLButtonElement>("stopSyncButton");
  if (!button) return;
  button.hidden = !running;
  if (!running) {
    stopRequested = false;
    button.disabled = false;
    button.textContent = "Stop Sync";
  } else if (handingOver) {
    button.disabled = true;
    button.textContent = "Finishing safe handover…";
  } else if (stopRequested) {
    button.disabled = true;
    button.textContent = "Stopping after this batch…";
  } else {
    button.disabled = false;
    button.textContent = "Stop Sync";
  }
}

function bindStopSync(): void {
  const button = syncEl<HTMLButtonElement>("stopSyncButton");
  button?.addEventListener("click", async () => {
    stopRequested = true;
    button.disabled = true;
    // Not an open-ended "Stopping...". A sync stops at its next checkpoint,
    // and if it is inside a Tally request that request has to come back first,
    // which can be half a minute. Saying so is the difference between waiting
    // and wondering whether the button worked.
    button.textContent = "Stopping after this batch…";
    try {
      const outcome = await api.stopSync();
      const message = syncEl<HTMLParagraphElement>("progressMessage");
      if (message) message.textContent = outcome.reason;
      if (!outcome.stopping) {
        button.disabled = false;
        button.textContent = "Stop Sync";
      }
    } catch (error) {
      button.disabled = false;
      button.textContent = "Stop Sync";
      const message = syncEl<HTMLParagraphElement>("progressMessage");
      if (message) message.textContent = error instanceof Error ? error.message : "The stop request failed.";
    }
  });
}

// Settings that save as soon as they are changed.
async function bindHomeSettings(settings: Settings): Promise<void> {
  const atLogin = $<HTMLInputElement>("#startAtLoginToggle");
  const starts = await api.getStartAtLogin();
  atLogin.closest("label")!.hidden = starts === null;
  atLogin.checked = starts === true;
  atLogin.addEventListener("change", async () => {
    atLogin.checked = (await api.setStartAtLogin(atLogin.checked)) === true;
  });

  const orders = $<HTMLInputElement>("#sendOrdersToggle");
  orders.checked = settings.allowSalesOrderExport === true && settings.tallyPushMode === "enabled";
  orders.addEventListener("change", async () => {
    await api.saveSettings({ allowSalesOrderExport: orders.checked, tallyPushMode: orders.checked ? "enabled" : "dryRunOnly" });
  });

  const startWait = $<HTMLInputElement>("#startWaitInput");
  startWait.value = String(settings.tallyStartWaitMinutes);
  startWait.addEventListener("change", async () => {
    startWait.value = String(Math.min(60, Math.max(0, Math.round(Number(startWait.value)) || 0)));
    await api.saveSettings({ tallyStartWaitMinutes: Number(startWait.value) });
  });

  for (const [selector, key] of [["#officeFromSelect", "officeFrom"], ["#officeToSelect", "officeTo"]] as const) {
    const select = $<HTMLSelectElement>(selector);
    for (let hour = 0; hour < 24; hour += 1) select.add(new Option(`${String(hour).padStart(2, "0")}:00`, String(hour)));
    select.value = String(settings[key]);
    select.addEventListener("change", () => void api.saveSettings({ [key]: Number(select.value) }));
  }
}

async function boot(): Promise<void> {
  elements.fromDateInput.value = defaultFinancialYearStart();
  elements.toDateInput.value = todayInput();
  renderEntityList();
  bindEvents();
  bindStopSync();
  bindCandidates();
  const settings = await api.getSettings();
  await loadSettings();
  await bindHomeSettings(settings);
  startHome(api, { list: $("#homeCompanies"), alert: $("#homeAlert"), summary: $("#homeSummary"), badge: $("#connectionBadge") });
  bindAdvancedToggle();
  startSetup(api, { ip: settings.ip, port: settings.port, copied: (await api.homeStatus()).companies.filter((company) => company.lastSuccessAt).map((company) => company.name) }, loadSettings);
}

// Advanced tools hold every screen this app had before the Home screen. Their
// data -- mirror totals, the data table, kept syncs -- loads the first time
// they are opened, not at start-up: those reads go to the disk-heavy mirrors.
let advancedLoaded = false;
async function showAdvanced(open: boolean): Promise<void> {
  $("#advancedView").hidden = !open;
  $("#advancedToggle").textContent = open ? "Hide advanced tools ▾" : "Advanced tools ▸";
  try { window.localStorage.setItem("avatar-sync-advanced", open ? "1" : ""); } catch { /* not kept */ }
  if (!open || advancedLoaded) return;
  advancedLoaded = true;
  await refreshDiagnostics();
  await refreshOverview();
  await refreshData();
  await refreshCandidates();
}
function bindAdvancedToggle(): void {
  $("#advancedToggle").addEventListener("click", () => void showAdvanced($("#advancedView").hidden));
  let remembered = false;
  try { remembered = window.localStorage.getItem("avatar-sync-advanced") === "1"; } catch { remembered = false; }
  if (remembered) void showAdvanced(true);
}

boot().catch((error) => {
  const message = error instanceof Error ? error.message : "Display app failed to start.";
  setConnectionStatus(false, message);
  elements.dataTableContainer.innerHTML = `<div class="empty-state">${escapeHtml(message)}</div>`;
});
