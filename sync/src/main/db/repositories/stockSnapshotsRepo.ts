import type Database from "better-sqlite3";

export function countStockSnapshots(db: Database.Database, companyName: string): number {
  const row = db.prepare("SELECT COUNT(*) AS count FROM stock_snapshots WHERE company_name = ?").get(companyName) as { count: number };
  return row.count;
}
