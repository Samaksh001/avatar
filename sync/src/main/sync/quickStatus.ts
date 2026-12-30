// The files are read in the background; a caller gets the last answer at once.
// For showing and scheduling only: anything that decides whether an order may
// go into Tally still reads settings.json itself (getSettings()).
import fs from "node:fs";
import path from "node:path";
import { getSettings, parseSettings, settingsPath } from "../config/settingsStore";
import type { Settings } from "../tally/tallyTypes";
import { listCompanyStorages } from "../storage/companyStorage";
import { avatarDataRoot } from "../storage/dataRoot";

const FRESH_MS = 3000;
let settings: Settings | null = null;
let names: string[] | null = null;
let readAt = 0;
let reading: Promise<void> | null = null;

async function companyNames(): Promise<string[]> {
  const dir = path.join(avatarDataRoot(), "companies");
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  return Promise.all(entries.filter((entry) => entry.isDirectory()).map(async (entry) => {
    try {
      return String(JSON.parse(await fs.promises.readFile(path.join(dir, entry.name, "company.json"), "utf8")).companyName || entry.name);
    } catch {
      return entry.name; // Folder name is a safe fallback for older company folders.
    }
  }));
}

// Reads both files again without blocking. One read at a time, however many ask.
export function refreshQuickStatus(): Promise<void> {
  if (!reading) {
    reading = (async () => {
      try {
        const [text, found] = await Promise.all([fs.promises.readFile(settingsPath(), "utf8").catch(() => null), companyNames()]);
        // A file caught half-written keeps the last good answer.
        if (text !== null) { try { settings = parseSettings(text); } catch { /* next read */ } }
        names = found;
      } catch {
        // The disk did not answer: the last known answer stays.
      } finally {
        readAt = Date.now();
        reading = null;
      }
    })();
  }
  return reading;
}

function keepFresh(): void {
  if (Date.now() - readAt > FRESH_MS) void refreshQuickStatus();
}

export function quickSettings(): Settings {
  if (!settings) settings = getSettings();
  keepFresh();
  return settings;
}

export function quickCompanyNames(): string[] {
  if (!names) names = listCompanyStorages().map((storage) => storage.companyName);
  keepFresh();
  return names;
}
