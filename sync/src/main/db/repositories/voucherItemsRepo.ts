import type Database from "better-sqlite3";

export function clearVoucherItemsForCompany(db: Database.Database, companyId: number): void {
  db.prepare("DELETE FROM voucher_items WHERE company_id = ?").run(companyId);
}

export function countVoucherItems(db: Database.Database, companyName: string): number {
  const row = db.prepare("SELECT COUNT(*) AS count FROM voucher_items WHERE company_name = ?").get(companyName) as { count: number };
  return row.count;
}
