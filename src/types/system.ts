export interface SystemStatus {
  bi: { running: boolean; port: number };
  tally: {
    open: boolean; host: string; port: number;
    lastSyncTime: string | null; syncFrequency: string | null; selectedCompany: string | null;
    reason: string | null;
  };
  bridge: { running: boolean; port: number | null; version: string | null; launcherConfigured: boolean };
  localAi: { running: boolean; installed: boolean; model: string | null };
  syncDataDir: string | null;
  checkedAt: string;
}
