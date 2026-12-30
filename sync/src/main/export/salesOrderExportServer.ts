import fs from "node:fs";
import { tallyState } from "../tally/tallyGuard";
import http from "node:http";
import { URL } from "node:url";
import type { AppLogger } from "../logs/logger";
import {
  dryRunSalesOrderExport,
  getSalesOrderExportCapabilities,
  getSalesOrderExportLogs,
  getSalesOrderExportStatus,
  pushSalesOrderExport
} from "./salesOrderExport";
import {
  discardBridgeCandidate,
  getActiveBridgeSyncJob,
  getBridgeAutoSync,
  getBridgeCompanies,
  getBridgeMirrorTotals,
  getBridgeSyncJob,
  getBridgeSyncRuns,
  getLatestBridgeSyncRun,
  listBridgeCandidates,
  setBridgeAutoSync,
  startBridgeHandover,
  startBridgeSync,
  stopBridgeSync,
  syncControlCapabilities,
  testBridgeTally,
  type BridgeHttpResult
} from "./localSyncControl";

let server: http.Server | null = null;

// One chosen port. A busy port is an error, never a reason to try the next one:
// Avatar would not know where to look. AVATAR_SYNC_BRIDGE_PORT changes it.
const DEFAULT_BRIDGE_PORT = 5175;
function bridgePortForThisInstance(): number {
  const wanted = Number(process.env.AVATAR_SYNC_BRIDGE_PORT);
  return Number.isInteger(wanted) && wanted > 0 && wanted < 65536 ? wanted : DEFAULT_BRIDGE_PORT;
}
let activePort = bridgePortForThisInstance();

const LOCAL_NAME = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
function allowedOrigin(req?: http.IncomingMessage): string {
  const origin = String(req?.headers.origin || "");
  return LOCAL_NAME.test(origin.replace(/^https?:\/\//i, "")) ? origin : "null";
}

// A web page open in the browser on this PC can reach this port too. Only this
// PC's own pages and programs may ask, and a command must be real JSON, which a
// strange page cannot send without asking first.
function refused(req: http.IncomingMessage): string {
  if (!LOCAL_NAME.test(String(req.headers.host || ""))) return "This address is only for this PC.";
  if (req.headers.origin && allowedOrigin(req) === "null") return "Only pages from this PC may use this address.";
  if (req.method === "POST" && Number(req.headers["content-length"] || 0) > 0 && !/^application\/json\b/i.test(String(req.headers["content-type"] || ""))) return "Send JSON.";
  return "";
}

// From dist/main/export/ up to package.json, in a source build and in the packaged folder alike.
function appVersion(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { app } = require("electron");
    const version = app?.getVersion?.();
    if (version) return String(version);
  } catch { /* not running inside Electron (a test, or the bridge started bare) */ }
  try {
    const path = require("node:path") as typeof import("node:path");
    const manifestPath = path.join(__dirname, "..", "..", "..", "package.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (manifest?.version) return String(manifest.version);
  } catch { /* fall through */ }
  return "unknown";
}

function bridgeManifest(): unknown {
  const baseUrl = `http://127.0.0.1:${activePort}`;
  return {
    ok: true,
    app: "Avatar Sync",
    version: appVersion(),
    role: "local-tally-bridge",
    activePort,
    baseUrl,
    endpoints: {
      health: `GET ${baseUrl}/api/avatar-sync/health`,
      manifest: `GET ${baseUrl}/api/avatar-sync/manifest`,
      companies: `GET ${baseUrl}/api/avatar-sync/companies`,
      autoSync: `GET|POST ${baseUrl}/api/avatar-sync/auto-sync`,
      tallyTest: `POST ${baseUrl}/api/avatar-sync/tally/test`,
      syncStart: `POST ${baseUrl}/api/avatar-sync/sync`,
      syncActive: `GET ${baseUrl}/api/avatar-sync/sync/active`,
      syncStatus: `GET ${baseUrl}/api/avatar-sync/sync/status/{jobId}`,
      syncLatest: `GET ${baseUrl}/api/avatar-sync/sync/latest?company={companyName}`,
      syncRuns: `GET ${baseUrl}/api/avatar-sync/sync/runs?company={companyName}`,
      mirrorTotals: `GET ${baseUrl}/api/avatar-sync/mirror/totals?company={companyName}`,
      syncStop: `POST ${baseUrl}/api/avatar-sync/sync/stop`,
      candidates: `GET ${baseUrl}/api/avatar-sync/candidates?company={companyName}`,
      candidateHandOver: `POST ${baseUrl}/api/avatar-sync/candidates/hand-over`,
      candidateDiscard: `POST ${baseUrl}/api/avatar-sync/candidates/discard`,
      capabilities: `GET ${baseUrl}/api/tally-export/capabilities`,
      salesOrderDryRun: `POST ${baseUrl}/api/tally-export/sales-order/dry-run`,
      salesOrderPush: `POST ${baseUrl}/api/tally-export/sales-order/push`,
      salesOrderLogs: `GET ${baseUrl}/api/tally-export/sales-order/logs?company={companyName}`
    },
    safety: {
      tallyWrites: "Sales Order push only, gated by local settings and approval fields.",
      syncWritesToTally: false,
      bindsTo: "127.0.0.1 only"
    },
    syncControl: syncControlCapabilities(),
    tally: tallyState(),
    frontendDiscoveryPorts: [activePort]
  };
}

function sendBridgeResult(res: http.ServerResponse, result: BridgeHttpResult, req: http.IncomingMessage): void {
  sendJson(res, result.statusCode, result.payload, req);
}

function sendJson(res: http.ServerResponse, statusCode: number, payload: unknown, req?: http.IncomingMessage): void {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": allowedOrigin(req),
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(JSON.stringify(payload, null, 2));
}

function readJson(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 5_000_000) {
        reject(new Error("Request body too large."));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

export function startSalesOrderExportServer(logger: AppLogger): void {
  if (server) return;
  activePort = bridgePortForThisInstance();
  server = http.createServer(async (req, res) => {
    try {
      const no = refused(req);
      if (no) {
        sendJson(res, 403, { ok: false, error: no }, req);
        return;
      }
      if (req.method === "OPTIONS") {
        sendJson(res, 200, { ok: true }, req);
        return;
      }
      const url = new URL(req.url || "/", `http://127.0.0.1:${activePort}`);
      if (req.method === "GET" && (url.pathname === "/api/avatar-sync/health" || url.pathname === "/health")) {
        sendJson(res, 200, bridgeManifest(), req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/avatar-sync/manifest") {
        sendJson(res, 200, bridgeManifest(), req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/avatar-sync/companies") {
        sendBridgeResult(res, await getBridgeCompanies(), req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/avatar-sync/auto-sync") {
        sendBridgeResult(res, getBridgeAutoSync(), req);
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/avatar-sync/auto-sync") {
        sendBridgeResult(res, setBridgeAutoSync(await readJson(req)), req);
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/avatar-sync/tally/test") {
        sendBridgeResult(res, await testBridgeTally(await readJson(req)), req);
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/avatar-sync/sync") {
        sendBridgeResult(res, startBridgeSync(await readJson(req), logger), req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/avatar-sync/sync/active") {
        sendBridgeResult(res, getActiveBridgeSyncJob(), req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/avatar-sync/scheduler-status") {
        const { automaticSyncStatus } = await import("../sync/automaticSyncScheduler");
        sendJson(res, 200, { ok: true, ...automaticSyncStatus() }, req);
        return;
      }
      if (req.method === "GET" && url.pathname.startsWith("/api/avatar-sync/sync/status/")) {
        const jobId = decodeURIComponent(url.pathname.split("/").pop() || "");
        sendBridgeResult(res, getBridgeSyncJob(jobId), req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/avatar-sync/sync/latest") {
        sendBridgeResult(res, await getLatestBridgeSyncRun(url.searchParams.get("company") || ""), req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/avatar-sync/sync/runs") {
        sendBridgeResult(res, await getBridgeSyncRuns(url.searchParams.get("company") || "", url.searchParams.get("limit")), req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/avatar-sync/mirror/totals") {
        sendBridgeResult(res, await getBridgeMirrorTotals(url.searchParams.get("company") || ""), req);
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/avatar-sync/sync/stop") {
        sendBridgeResult(res, stopBridgeSync(), req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/avatar-sync/candidates") {
        sendBridgeResult(res, listBridgeCandidates(url.searchParams.get("company") || ""), req);
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/avatar-sync/candidates/hand-over") {
        sendBridgeResult(res, startBridgeHandover(await readJson(req), logger), req);
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/avatar-sync/candidates/discard") {
        sendBridgeResult(res, discardBridgeCandidate(await readJson(req)), req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/tally-export/capabilities") {
        sendJson(res, 200, { ...(bridgeManifest() as Record<string, unknown>), tallyExport: getSalesOrderExportCapabilities(activePort) }, req);
        return;
      }
      if (req.method === "GET" && url.pathname === "/api/tally-export/sales-order/logs") {
        sendJson(res, 200, { ok: true, logs: getSalesOrderExportLogs(url.searchParams.get("company") || undefined) }, req);
        return;
      }
      if (req.method === "GET" && url.pathname.startsWith("/api/tally-export/sales-order/status/")) {
        const sourceOrderId = decodeURIComponent(url.pathname.split("/").pop() || "");
        sendJson(res, 200, getSalesOrderExportStatus(sourceOrderId, url.searchParams.get("company") || undefined), req);
        return;
      }
      // The same answer by query string: ?sourceOrderId=&firm= (firm = the
      // Tally company name, as in the push payload's tallyCompanyName).
      if (req.method === "GET" && url.pathname === "/api/avatar-sync/sales-order-export-status") {
        const sourceOrderId = url.searchParams.get("sourceOrderId") || "";
        if (!sourceOrderId) {
          sendJson(res, 400, { ok: false, error: "sourceOrderId is required." }, req);
          return;
        }
        sendJson(res, 200, getSalesOrderExportStatus(sourceOrderId, url.searchParams.get("firm") || url.searchParams.get("company") || undefined), req);
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/tally-export/sales-order/dry-run") {
        const payload = await readJson(req);
        sendJson(res, 200, dryRunSalesOrderExport(payload), req);
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/tally-export/sales-order/push") {
        const payload = await readJson(req);
        const result = await pushSalesOrderExport(payload);
        sendJson(res, result.ok ? 200 : 422, result, req);
        return;
      }
      sendJson(res, 404, { ok: false, error: "Unknown Avatar Sync export endpoint." }, req);
    } catch (error) {
      logger.error(`Sales order export API failed: ${error instanceof Error ? error.message : String(error)}`);
      sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) }, req);
    }
  });
  server.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      // Deliberately NOT a retry on the next port. The data-root lock has
      // already established that no other Sync owns this mirror, so a busy
      // port means some other program holds it -- and moving to a port
      // nobody is looking on would only hide that.
      logger.error(
        `Avatar Sync bridge port ${activePort} is already in use by another program, so the bridge is not running. ` +
        `Nothing that reaches Tally through this app will work until that port is free. ` +
        `Set AVATAR_SYNC_BRIDGE_PORT to use another one.`
      );
      server = null;
      return;
    }
    logger.error(`Sales Order Export API failed to start: ${error.message}`);
    server = null;
  });
  server.listen(activePort, "127.0.0.1", () => {
    logger.info(`Sales Order Export API listening on http://127.0.0.1:${activePort}`);
  });
}

export function stopSalesOrderExportServer(): void {
  server?.close();
  server = null;
}
