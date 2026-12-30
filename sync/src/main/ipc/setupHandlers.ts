import { app, ipcMain } from "electron";
import { z } from "zod";
import { saveSettings } from "../config/settingsStore";
import type { AppLogger } from "../logs/logger";
import { firstCopyStatus, startFirstCopy } from "../sync/firstSync";
import { avatarDataRoot } from "../storage/dataRoot";
import { fetchCompanies, QUICK_CHECK } from "../tally/tallyClient";
import { mayAskTally, tallyState } from "../tally/tallyGuard";
import { runExclusiveMainProcessTallyTask } from "../workers/runWorker";

const address = z.object({
  ip: z.string().trim().min(1).default("localhost"),
  port: z.coerce.number().int().min(1).max(65535).default(9000)
});
const find = address.extend({ automatic: z.boolean().default(false) });
const firstCopy = address.extend({
  companies: z.array(z.string().trim().min(1)).min(1, "Tick at least one company."),
  allYears: z.boolean().default(false)
});

// The portable copy is Electron plus this app's folder, so the app folder has
// to be named again when Windows starts it.
// The data folder too: Windows starts it without this copy's own settings.
function loginArgs(): string[] {
  const own = process.argv.filter((each) => each.startsWith("--user-data-dir="));
  return [...(app.isPackaged ? [] : [app.getAppPath()]), "--background", `--data-folder=${avatarDataRoot()}`, ...own].map((each) => (/\s/.test(each) ? `"${each}"` : each));
}

function startsAtLogin(): boolean {
  return app.getLoginItemSettings({ args: loginArgs() }).openAtLogin === true;
}

export function registerSetupHandlers(logger: AppLogger): void {
  // Avatar starts this copy itself, so the tick box is not shown (null).
  ipcMain.handle("setup:getStartAtLogin", () => (process.env.AVATAR_SYNC_MANAGED === "1" ? null : startsAtLogin()));
  ipcMain.handle("setup:setStartAtLogin", (_event, enabled: unknown) => {
    if (process.env.AVATAR_SYNC_MANAGED === "1") return null;
    app.setLoginItemSettings({ openAtLogin: enabled === true, args: loginArgs() });
    return startsAtLogin();
  });

  // state: "closed" = nothing answers there, "empty" = Tally answers but no
  // company is open, "ready" = these companies are open, "waiting" = Tally has
  // just started and nobody pressed the button yet.
  ipcMain.handle("setup:findTally", async (_event, input: unknown) => {
    const { ip, port, automatic } = find.parse(input);
    if (automatic) {
      const wait = await mayAskTally();
      if (tallyState().open === false) return { state: "closed", companies: [], message: "" };
      if (wait) return { state: "waiting", companies: [], message: wait.message.replace("Check Tally", "Look again") };
    }
    const found = await runExclusiveMainProcessTallyTask("looking for Tally", () => fetchCompanies(ip, port, QUICK_CHECK));
    logger.info(`Looked for Tally at ${ip}:${port}: ${found.ok ? `${found.data.length} open` : found.message}`);
    if (!found.ok) return { state: "closed", companies: [], message: found.message };
    saveSettings({ ip, port });
    return { state: found.data.length ? "ready" : "empty", companies: found.data.map((company) => company.name), message: "" };
  });

  ipcMain.handle("setup:startFirstCopy", (_event, input: unknown) => {
    startFirstCopy(firstCopy.parse(input), logger);
    return firstCopyStatus();
  });
  ipcMain.handle("setup:firstCopyStatus", () => firstCopyStatus());
}
