import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Settings } from "../tally/tallyTypes";
import { avatarDataRoot } from "../storage/companyStorage";

const settingsSchema = z.object({
  ip: z.string().default("localhost"),
  port: z.coerce.number().int().positive().default(9000),
  selectedCompany: z.string().default(""),
  syncType: z.enum(["manual", "automatic"]).default("manual"),
  syncFrequency: z.enum(["5m", "10m", "15m", "30m", "1h", "6h", "24h"]).default("30m"),
  // False until a human saves the sync settings themselves. It is the ONLY
  // thing that lets the scheduler switch automatic syncing on by itself,
  // and the only thing that stops it overriding a deliberate choice of
  // manual. Old settings files simply parse as false, which is correct --
  // they predate the choice being offered.
  syncTypeChosen: z.boolean().default(false),
  // When the whole coverage range was last swept, as opposed to the recent
  // window an ordinary cycle reads. Empty on an existing settings file, which
  // correctly means "sweep on the next cycle".
  lastFullSweepAt: z.string().default(""),
  lastSyncByCompany: z.record(z.string()).default({}),
  lastFullSweepByCompany: z.record(z.string()).default({}),
  changeNumbersByCompany: z.record(z.object({
    quick: z.string().default(""),
    wide: z.string().default(""),
    wideAt: z.string().default(""),
    sweep: z.string().default("")
  })).default({}),
  lastSyncTime: z.string().default(""),
  fastBills: z.boolean().default(true),
  // Hours in which people work in Tally; it is asked for less then.
  officeFrom: z.coerce.number().int().min(0).max(23).default(8),
  officeTo: z.coerce.number().int().min(0).max(24).default(21).transform((h) => h % 24),
  // How long a Tally that has just started is left alone, so people can log in.
  tallyStartWaitMinutes: z.coerce.number().int().min(0).max(60).default(5),
  allowSalesOrderExport: z.boolean().default(false),
  tallyPushMode: z.enum(["dryRunOnly", "enabled"]).default("dryRunOnly"),
  defaultVoucherType: z.literal("Sales Order").default("Sales Order"),
  createAsOptional: z.boolean().default(true),
  preventDuplicateSourceOrderId: z.boolean().default(true),
  saveXmlLogs: z.boolean().default(true),
  requireApprovalBeforePush: z.boolean().default(true),
  // Filled as companies are synced (saveSettings): a fresh install names no
  // company of its own, so a new set of Tally books is never left out.
  allowedCompanies: z.array(z.string()).default([])
});

export function settingsPath(): string {
  return path.join(avatarDataRoot(), "settings.json");
}

function defaultSettings(): Settings {
  return settingsSchema.parse({});
}

export function parseSettings(text: string): Settings {
  return settingsSchema.parse(JSON.parse(text.replace(/^\uFEFF/, "")));
}

export function getSettings(): Settings {
  try {
    return parseSettings(fs.readFileSync(settingsPath(), "utf8"));
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(settings: unknown): Settings {
  const current = getSettings();
  const next = settingsSchema.parse({
    ...current,
    ...(typeof settings === "object" && settings ? settings : {})
  });
  const patch = (typeof settings === "object" && settings ? settings : {}) as Partial<Settings>;
  const synced = String(patch.selectedCompany || "").trim();
  if (synced && patch.lastSyncTime && !next.allowedCompanies.some((name) => name.trim().toLowerCase() === synced.toLowerCase())) {
    next.allowedCompanies = [...next.allowedCompanies, synced];
  }

  const filePath = settingsPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2), "utf8");
  return next;
}
