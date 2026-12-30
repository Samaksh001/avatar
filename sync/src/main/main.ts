import { app, BrowserWindow, dialog } from "electron";
import fs from "node:fs";
import path from "node:path";
import { closeDb } from "./db/database";
import { startSalesOrderExportServer, stopSalesOrderExportServer } from "./export/salesOrderExportServer";
import { createLogger, flushLog } from "./logs/logger";
import { startAutomaticSyncScheduler, stopAutomaticSyncScheduler } from "./sync/automaticSyncScheduler";
import { acquireDataRootLock, releaseDataRootLock } from "./storage/dataRootLock";
import { notePause, startSignOfLife } from "./keeper";
import { startHeartbeat, stopHeartbeat } from "./tally/tallyDiagnostic";
import { recoverInBackground } from "./workers/readWorkerClient";
import { runExclusiveMainProcessTallyTask } from "./workers/runWorker";

let mainWindow: BrowserWindow | null = null;

startHeartbeat();

const logger = createLogger();
const hasSingleInstanceLock = app.requestSingleInstanceLock();
const runInBackground = process.argv.includes("--background") || process.env.AVATAR_SYNC_BACKGROUND === "1";

function writeStartupError(error: unknown): void {
  const message = error instanceof Error ? `${error.stack || error.message}` : String(error);
  try {
    const logDir = path.join(process.cwd(), "logs");
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, "startup-error.log"), `${new Date().toISOString()} ${message}\n`, "utf8");
  } catch {
    // Last-resort startup logging must never create a second crash.
  }
}

process.on("uncaughtException", (error) => {
  writeStartupError(error);
  flushLog();
  throw error;
});

process.on("unhandledRejection", (reason) => {
  writeStartupError(reason);
});

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 980,
    minHeight: 700,
    title: "Avatar Sync",
    backgroundColor: "#f5f6f2",
    icon: path.join(app.getAppPath(), "build", "avatar-sync.ico"),
    show: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.setTitle("Avatar Sync");
  mainWindow.center();
  mainWindow.moveTop();
  mainWindow.focus();

  mainWindow.once("ready-to-show", () => {
    mainWindow?.setTitle("Avatar Sync");
    mainWindow?.center();
    mainWindow?.moveTop();
    mainWindow?.show();
    mainWindow?.focus();
  });

  setTimeout(() => {
    mainWindow?.setTitle("Avatar Sync");
    mainWindow?.center();
    mainWindow?.moveTop();
    mainWindow?.show();
    mainWindow?.focus();
  }, 1500);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL) => {
    const message = `Renderer failed to load ${validatedURL}: ${errorCode} ${errorDescription}`;
    logger.error(message);
    writeStartupError(message);
  });

  mainWindow.loadFile(path.join(__dirname, "../renderer/index.html")).catch((error) => {
    logger.error(`Renderer load failed: ${error instanceof Error ? error.message : String(error)}`);
    writeStartupError(error);
  });
}

// Two locks. Electron's own lock keeps one copy per Windows session, so a
// second click on the shortcut only shows the window again. The lock file in
// the data folder also covers copies started from other sessions (a service,
// another login): two copies on one data folder would mix up the saved books
// and ask Tally two things at once.
// A second copy ends HERE, before it touches the lock file or anything else.
if (!hasSingleInstanceLock) {
  app.exit(0);
}

const dataRootLock = acquireDataRootLock();

if (!dataRootLock.acquired) {
  logger.error(dataRootLock.reason);
  writeStartupError(dataRootLock.reason);
  // Said out loud, not only to a log file. showErrorBox is the one dialog
  // Electron will display before the app is ready, which is exactly where
  // this refusal happens.
  try {
    dialog.showErrorBox(
      "Avatar Sync is already running",
      `${dataRootLock.reason}\n\nOnly one copy of Avatar Sync may use a data folder at a time. Switch to the copy that is already running, or close it first.`
    );
  } catch {
    // A machine with no display must still exit cleanly rather than crash on
    // the way out.
  }
  app.quit();
} else {
  startSignOfLife();
  app.on("second-instance", (_event, argv) => {
    // Two keeper starts at the same moment: nobody asked for a window.
    if (argv.includes("--keep-running")) return;
    if (!mainWindow) {
      createWindow();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.moveTop();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    try {
      logger.info("Avatar Sync starting");
      void runExclusiveMainProcessTallyTask("the startup check", recoverInBackground).then((recovery) => {
        if (recovery.runsRecovered || recovery.batchesRecovered) {
          logger.info(`Recovered ${recovery.runsRecovered} interrupted sync run(s) and ${recovery.batchesRecovered} batch(es).`);
        }
        if (recovery.orphanFilesRemoved || recovery.lastGoodDatabasesRestored) {
          logger.info(
            `Fresh-sync file recovery restored ${recovery.lastGoodDatabasesRestored} last-good database(s) and removed ` +
            `${recovery.orphanFilesRemoved} orphan file(s) (${recovery.orphanBytesRemoved} bytes).`
          );
        }
        for (const error of recovery.errors) {
          logger.error(`Interrupted-sync recovery skipped one company: ${error}`);
        }
        logger.info(`Startup check finished: ${recovery.companiesChecked} companies.`);
      }).catch((error) => logger.error(`Startup check: ${error instanceof Error ? error.message : String(error)}`));
      if (!runInBackground) {
        createWindow();
        logger.info("Avatar Sync window created");
      } else {
        logger.info("Avatar Sync running in background bridge mode");
      }
      const { registerIpcHandlers } = require("./ipcHandlers") as typeof import("./ipcHandlers");
      registerIpcHandlers(logger);
      startSalesOrderExportServer(logger);
      const { onBridgeJobProgress } = require("./export/localSyncControl") as typeof import("./export/localSyncControl");
      onBridgeJobProgress((job) => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("sync:progress", job.progress);
      });
      startAutomaticSyncScheduler(logger);
      logger.info("Avatar Sync IPC handlers registered");
    } catch (error) {
      writeStartupError(error);
      throw error;
    }

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on("before-quit", () => {
  logger.info("Avatar Sync is closing.");
  // Closed with File > Exit (Windows shutting down does not come through here):
  // the keeper leaves it off for an hour.
  if (dataRootLock.acquired) notePause();
  try {
    closeDb();
    stopAutomaticSyncScheduler();
    stopSalesOrderExportServer();
  } catch (error) {
    writeStartupError(error);
  } finally {
    // Released last, and only if this process is the one holding it, so a
    // crash leaves a lock naming a dead pid -- which the next start treats
    // as stale -- rather than a lock nobody can clear.
    stopHeartbeat();
    releaseDataRootLock();
    flushLog();
  }
});

app.on("window-all-closed", () => {
  logger.info("Window closed. Avatar Sync keeps syncing in the background; open it again from its shortcut, or use File > Exit to stop it for an hour.");
});
