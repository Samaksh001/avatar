import type Database from "better-sqlite3";
import { masterExternalKey, normalizeName, nowIso } from "./repoUtils";

export type CompanyRow = {
  id: number;
  company_name: string;
  normalized_name: string;
  external_key: string;
  is_connected: number;
  last_synced_at?: string;
};

export function upsertCompany(db: Database.Database, companyName: string, isConnected = true): CompanyRow {
  const now = nowIso();
  const normalized = normalizeName(companyName);
  const externalKey = masterExternalKey(companyName, companyName);
  db.prepare(`
    INSERT INTO companies (company_name, normalized_name, external_key, is_connected, last_synced_at, created_at, updated_at)
    VALUES (@companyName, @normalized, @externalKey, @isConnected, @now, @now, @now)
    ON CONFLICT(external_key) DO UPDATE SET
      company_name = excluded.company_name,
      normalized_name = excluded.normalized_name,
      is_connected = excluded.is_connected,
      last_synced_at = excluded.last_synced_at,
      updated_at = excluded.updated_at
  `).run({ companyName, normalized, externalKey, isConnected: isConnected ? 1 : 0, now });

  return db.prepare("SELECT * FROM companies WHERE external_key = ?").get(externalKey) as CompanyRow;
}

export function listCompanies(db: Database.Database): CompanyRow[] {
  return db.prepare("SELECT * FROM companies ORDER BY company_name").all() as CompanyRow[];
}
