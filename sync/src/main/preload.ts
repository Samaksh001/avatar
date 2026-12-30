import { contextBridge, ipcRenderer } from "electron";
import type { FetchBasicDataInput, Settings, TallyConnectionInput } from "./tally/tallyTypes";

contextBridge.exposeInMainWorld("avatarSync", {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (settings: Partial<Settings>) => ipcRenderer.invoke("settings:save", settings),
  testConnection: (input: TallyConnectionInput) => ipcRenderer.invoke("tally:testConnection", input),
  fetchCompanies: (input: TallyConnectionInput) => ipcRenderer.invoke("tally:fetchCompanies", input),
  fetchBasicData: (input: FetchBasicDataInput) => ipcRenderer.invoke("tally:fetchBasicData", input),
  runFullSync: (input: unknown) => ipcRenderer.invoke("sync:full", input),
  runIncrementalSync: (input: unknown) => ipcRenderer.invoke("sync:incremental", input),
  onSyncProgress: (callback: (progress: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: unknown) => callback(progress);
    ipcRenderer.on("sync:progress", listener);
    return () => ipcRenderer.removeListener("sync:progress", listener);
  },
  getDashboard: (companyName?: string) => ipcRenderer.invoke("db:dashboard", companyName),
  queryDb: (input: unknown) => ipcRenderer.invoke("db:query", input),
  getRow: (input: unknown) => ipcRenderer.invoke("db:getRow", input),
  getLedgerGroups: (input: unknown) => ipcRenderer.invoke("db:ledgerGroups", input),
  getLedgerBalances: (input: unknown) => ipcRenderer.invoke("db:ledgerBalances", input),
  getDiagnostics: () => ipcRenderer.invoke("db:diagnostics"),
  exportJson: (input: unknown) => ipcRenderer.invoke("db:export", input),
  cleanupGeneratedFiles: (input: unknown) => ipcRenderer.invoke("db:cleanupGeneratedFiles", input),
  cleanSelectedCompanySlate: (input: unknown) => ipcRenderer.invoke("db:cleanSelectedCompanySlate", input),
  runTallyDebug: (input: unknown) => ipcRenderer.invoke("debug:tally", input),
  openDebugFolder: (debugDir: string) => ipcRenderer.invoke("diagnostics:openDebugFolder", debugDir),
  syncStagedMaster: (input: unknown) => ipcRenderer.invoke("staged:syncMaster", input),
  syncStagedTransactions: (input: unknown) => ipcRenderer.invoke("staged:syncTransactions", input),
  syncStagedReports: (input: unknown) => ipcRenderer.invoke("staged:syncReports", input),
  syncStagedFull: (input: unknown) => ipcRenderer.invoke("staged:syncFull", input),
  syncStagedIncremental: (input: unknown) => ipcRenderer.invoke("staged:syncIncremental", input),
  syncVoucherDateRange: (input: unknown) => ipcRenderer.invoke("staged:syncVoucherDateRange", input),
  listSyncCandidates: (companyName: string) => ipcRenderer.invoke("staged:listCandidates", companyName),
  handOverSyncCandidate: (input: unknown) => ipcRenderer.invoke("staged:handOverCandidate", input),
  discardSyncCandidate: (input: unknown) => ipcRenderer.invoke("staged:discardCandidate", input),
  salesOrderExportCapabilities: () => ipcRenderer.invoke("salesOrderExport:capabilities"),
  salesOrderExportLogs: (companyName?: string) => ipcRenderer.invoke("salesOrderExport:logs", companyName),
  salesOrderExportDryRun: (input: unknown) => ipcRenderer.invoke("salesOrderExport:dryRun", input),
  salesOrderExportPush: (input: unknown) => ipcRenderer.invoke("salesOrderExport:push", input),
  stopSync: () => ipcRenderer.invoke("sync:stop"),
  getStartAtLogin: () => ipcRenderer.invoke("setup:getStartAtLogin"),
  setStartAtLogin: (enabled: boolean) => ipcRenderer.invoke("setup:setStartAtLogin", enabled),
  findTally: (input: unknown) => ipcRenderer.invoke("setup:findTally", input),
  startFirstCopy: (input: unknown) => ipcRenderer.invoke("setup:startFirstCopy", input),
  firstCopyStatus: () => ipcRenderer.invoke("setup:firstCopyStatus"),
  homeStatus: () => ipcRenderer.invoke("home:status"),
  homeSyncNow: (companyName: string) => ipcRenderer.invoke("home:syncNow", companyName)
});
