import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { loadSettings } from '../config.mjs';
import { configureLocalFirmDbs } from './sourceDbRuntime.mjs';

const DB_FILE = 'avatar-sync.db';
const connections = new Map(); 

export function discoverCompanies(dataPath) {
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dataPath, { withFileTypes: true });
  } catch {
    return { ok: false, companies: [], error: `Cannot read data folder: ${dataPath}` };
  }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const dbPath = path.join(dataPath, e.name, DB_FILE);
    if (!fs.existsSync(dbPath)) continue;
    let companyName = e.name;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(dataPath, e.name, 'company.json'), 'utf-8'));
      if (meta.companyName) companyName = meta.companyName;
    } catch {  }
    const stat = fs.statSync(dbPath);
    out.push({
      key: e.name,
      name: companyName,
      dbPath,
      sizeBytes: stat.size,
      mtime: stat.mtimeMs,
    });
  }
  return { ok: true, companies: out };
}

export function getDb(dbPath) {
  const stat = fs.statSync(dbPath);
  const existing = connections.get(dbPath);
  if (existing && existing.mtime === stat.mtimeMs) return existing.db;
  if (existing) existing.db.close();
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  db.pragma('journal_mode = OFF');
  connections.set(dbPath, { db, mtime: stat.mtimeMs, dbPath });
  return db;
}

export function mtimeOf(dbPath) {
  return fs.statSync(dbPath).mtimeMs;
}

configureLocalFirmDbs((firm) => {
  const { companies } = discoverCompanies(loadSettings().dataPath);
  const selected = (!firm || firm === '__combined__') ? companies : companies.filter((company) => company.key === firm || company.name === firm);
  return selected.map((company) => ({ key: company.key, firm: company.name, db: getDb(company.dbPath) }));
});
