// The first copy of each company the user ticked, one after the other.
import { getBridgeSyncJob, startBridgeSync } from "../export/localSyncControl";
import { getSettings, saveSettings } from "../config/settingsStore";
import type { AppLogger } from "../logs/logger";
import { companyPeriodXmlRequest } from "../tally/tallyXmlRequests";
import { postTallyXml, QUICK_CHECK } from "../tally/tallyClient";
import { runExclusiveMainProcessTallyTask } from "../workers/runWorker";

export type FirstCopyItem = { companyName: string; state: "waiting" | "copying" | "done" | "failed"; message: string; percent: number };
export type FirstCopyInput = { ip: string; port: number; companies: string[]; allYears: boolean };

let items: FirstCopyItem[] = [];
let running = false;

export function firstCopyStatus(): { running: boolean; items: FirstCopyItem[] } {
  return { running, items: items.map((item) => ({ ...item })) };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// Tally writes a date as 20240401 or as 1-Apr-24 / 1-Apr-2024. Anything else is "".
export function tallyDay(value: unknown): string {
  const text = String(value && typeof value === "object" ? (value as Record<string, unknown>)["#text"] ?? "" : value ?? "").trim();
  if (/^\d{8}$/.test(text)) return text;
  const parts = text.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s](\d{4}|\d{2})$/);
  const month = parts ? MONTHS.indexOf(parts[2].toLowerCase()) + 1 : 0;
  if (!parts || !month) return "";
  const year = parts[3].length === 2 ? `20${parts[3]}` : parts[3];
  return `${year}${String(month).padStart(2, "0")}${parts[1].padStart(2, "0")}`;
}

function dayText(date: Date): string {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

// This year's copy starts on the first day of the company's own financial year,
// never before its books begin.
export function firstDayToCopy(period: { booksFrom: string; yearStart: string }, allYears: boolean, today = new Date()): string {
  if (allYears && period.booksFrom) return period.booksFrom;
  const now = dayText(today);
  const monthDay = (period.yearStart || "20000401").slice(4);
  const year = now.slice(4) >= monthDay ? today.getFullYear() : today.getFullYear() - 1;
  const yearStart = `${year}${monthDay}`;
  return period.booksFrom > yearStart && period.booksFrom <= now ? period.booksFrom : yearStart;
}

function findText(node: unknown, key: string): string {
  if (Array.isArray(node)) return node.map((child) => findText(child, key)).find(Boolean) || "";
  if (!node || typeof node !== "object") return "";
  for (const [name, value] of Object.entries(node)) {
    const found = (name.toUpperCase() === key ? tallyDay(value) : "") || findText(value, key);
    if (found) return found;
  }
  return "";
}

async function companyPeriod(input: FirstCopyInput, companyName: string): Promise<{ booksFrom: string; yearStart: string }> {
  const { parsedXml } = await runExclusiveMainProcessTallyTask("reading when the books begin", () =>
    postTallyXml(input.ip, input.port, companyPeriodXmlRequest(companyName), QUICK_CHECK));
  return { booksFrom: findText(parsedXml, "BOOKSFROM"), yearStart: findText(parsedXml, "STARTINGFROM") };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function copyOne(item: FirstCopyItem, input: FirstCopyInput, logger: AppLogger): Promise<void> {
  const period = await companyPeriod(input, item.companyName);
  if (input.allYears && !period.booksFrom) throw new Error("Tally did not say when these books begin. Choose \"This financial year\" and try again.");
  const started = startBridgeSync({
    mode: "full",
    companyName: item.companyName,
    fromDate: firstDayToCopy(period, input.allYears),
    toDate: dayText(new Date()),
    confirmFullReplacement: true,
    ip: input.ip,
    port: input.port
  }, logger);
  const payload = started.payload as { error?: string; job?: { jobId: string } };
  if (!payload.job) throw new Error(payload.error || "The copy could not start.");
  for (;;) {
    await wait(700);
    const { job } = getBridgeSyncJob(payload.job.jobId).payload as { job?: { status: string; error?: string; progress: { percent: number; message: string } } };
    if (!job) throw new Error("The copy stopped unexpectedly. Try again.");
    item.percent = Math.round(job.progress.percent || 0);
    item.message = job.progress.message;
    if (job.status === "success") return;
    if (job.status === "cancelled") throw new Error("Stopped. Press Start to go on from here.");
    if (job.status === "failed" || job.status === "partial") throw new Error(job.error || job.progress.message || "Some of the books could not be read. Try again.");
  }
}

export function startFirstCopy(input: FirstCopyInput, logger: AppLogger): void {
  if (running) return;
  running = true;
  items = [...new Set(input.companies)].map((companyName) => ({ companyName, state: "waiting", message: "Waiting its turn.", percent: 0 }));
  void (async () => {
    for (const item of items) {
      item.state = "copying";
      item.message = "Starting.";
      try {
        await copyOne(item, input, logger);
        item.state = "done";
        // The screen says it stays up to date by itself, so it does from here.
        if (!getSettings().syncTypeChosen) saveSettings({ syncType: "automatic", syncFrequency: "5m", syncTypeChosen: true });
        item.message = "Copied. It now stays up to date by itself.";
        item.percent = 100;
      } catch (error) {
        item.state = "failed";
        item.message = error instanceof Error ? error.message : String(error);
        logger.error(`First copy of ${item.companyName} failed: ${item.message}`);
      }
    }
    running = false;
  })();
}
