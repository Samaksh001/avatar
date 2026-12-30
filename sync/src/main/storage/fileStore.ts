import fs from "node:fs/promises";
import path from "node:path";
import type { BasicDataResult } from "../tally/tallyTypes";

function projectRoot(): string {
  return process.cwd();
}

function safePathName(value: string): string {
  return value.replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").trim() || "unknown-company";
}

async function writeJson(filePath: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), "utf8");
}

export async function saveBasicDataExport(result: BasicDataResult): Promise<void> {
  const companyDir = path.join(projectRoot(), "exports", safePathName(result.companyName));
  const rawDir = path.join(companyDir, "raw");

  await Promise.all([
    writeJson(path.join(companyDir, "companies.json"), result.companies.data),
    writeJson(path.join(companyDir, "ledgers.json"), result.ledgers.data),
    writeJson(path.join(companyDir, "stock_items.json"), result.stockItems.data),
    writeJson(path.join(companyDir, "vouchers.json"), result.vouchers.data),
    writeJson(path.join(rawDir, "companies.raw.json"), {
      rawXml: result.companies.rawXml,
      parsedXml: result.companies.parsedXml
    }),
    writeJson(path.join(rawDir, "ledgers.raw.json"), {
      rawXml: result.ledgers.rawXml,
      parsedXml: result.ledgers.parsedXml
    }),
    writeJson(path.join(rawDir, "stock_items.raw.json"), {
      rawXml: result.stockItems.rawXml,
      parsedXml: result.stockItems.parsedXml
    }),
    writeJson(path.join(rawDir, "vouchers.raw.json"), {
      rawXml: result.vouchers.rawXml,
      parsedXml: result.vouchers.parsedXml
    })
  ]);
}
