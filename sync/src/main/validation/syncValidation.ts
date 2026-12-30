import fs from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";
import { companyStorage } from "../storage/companyStorage";

type CountRow = { count: number; min_date?: string | null; max_date?: string | null };

function tableCount(db: Database.Database, table: string, companyName: string): number {
  return Number((db.prepare(`SELECT COUNT(*) count FROM ${table} WHERE company_name = ?`).get(companyName) as CountRow | undefined)?.count || 0);
}

function dateGaps(db: Database.Database, companyName: string, fromDate: string, toDate: string): string[] {
  const present = new Set((db.prepare("SELECT DISTINCT voucher_date value FROM vouchers WHERE company_name = ? AND voucher_date BETWEEN ? AND ?").all(companyName, fromDate, toDate) as Array<{ value: string }>).map((row) => row.value));
  const gaps: string[] = [];
  const cursor = new Date(Number(fromDate.slice(0, 4)), Number(fromDate.slice(4, 6)) - 1, Number(fromDate.slice(6, 8)));
  const end = new Date(Number(toDate.slice(0, 4)), Number(toDate.slice(4, 6)) - 1, Number(toDate.slice(6, 8)));
  while (cursor <= end) {
    const value = `${cursor.getFullYear()}${String(cursor.getMonth() + 1).padStart(2, "0")}${String(cursor.getDate()).padStart(2, "0")}`;
    if (!present.has(value)) gaps.push(value);
    cursor.setDate(cursor.getDate() + 1);
  }
  return gaps;
}

export function writeSyncValidationReport(
  db: Database.Database,
  companyName: string,
  fromDate: string,
  toDate: string,
  runId?: number
): string {
  const voucher = db.prepare("SELECT COUNT(*) count, MIN(voucher_date) min_date, MAX(voucher_date) max_date FROM vouchers WHERE company_name = ?").get(companyName) as CountRow;
  const statuses = (runId === undefined
    ? db.prepare("SELECT status, COUNT(*) count FROM sync_batches WHERE company_name = ? GROUP BY status").all(companyName)
    : db.prepare("SELECT status, COUNT(*) count FROM sync_batches WHERE company_name = ? AND run_id = ? GROUP BY status").all(companyName, runId)) as Array<{ status: string; count: number }>;
  const statusCount = (status: string) => Number(statuses.find((row) => row.status === status)?.count || 0);
  const gaps = dateGaps(db, companyName, fromDate, toDate);
  const warnings = [
    voucher.max_date && voucher.max_date < toDate ? `Latest voucher date ${voucher.max_date} is before requested end ${toDate}.` : "",
    statusCount("failed") ? `${statusCount("failed")} failed batch rows exist.` : "",
    statusCount("running") ? `${statusCount("running")} unfinished batch rows exist.` : ""
  ].filter(Boolean);
  const generatedAt = new Date().toISOString();
  const markdown = `# Avatar Sync Validation - ${generatedAt}\n\n` +
    `- Company: ${companyName}\n- Run ID: ${runId ?? "not scoped"}\n- Requested range: ${fromDate} to ${toDate}\n- Voucher range: ${voucher.min_date || "none"} to ${voucher.max_date || "none"}\n` +
    `- Vouchers: ${voucher.count}\n- Voucher items: ${tableCount(db, "voucher_items", companyName)}\n- Sales orders: ${tableCount(db, "sales_orders", companyName)}\n` +
    `- Stock items: ${tableCount(db, "stock_items", companyName)}\n- Ledgers: ${tableCount(db, "ledgers", companyName)}\n` +
    `- Failed batches: ${statusCount("failed")}\n- Skipped batches: ${statusCount("skipped")}\n- Running batches: ${statusCount("running")}\n` +
    `- Dates with no voucher rows: ${gaps.length ? gaps.join(", ") : "none"}\n\n## Warnings\n${warnings.length ? warnings.map((warning) => `- ${warning}`).join("\n") : "- None"}\n`;
  const outputDir = companyStorage(companyName).reportsDir;
  fs.mkdirSync(outputDir, { recursive: true });
  const safeCompany = companyName.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "company";
  const stamp = generatedAt.replace(/[:.]/g, "-");
  const outputPath = path.join(outputDir, `sync-validation-${safeCompany}-run-${runId ?? "unscoped"}-${stamp}.md`);
  fs.writeFileSync(outputPath, markdown, "utf8");
  return outputPath;
}
