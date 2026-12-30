import {openMetaDb, ensureSchemaOnce, inOneSave} from './metaDbRuntime.mjs';
import * as Iam from './iamDirectory.mjs';
import { notifyPartySalesman } from './partyNotify.mjs';

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS bill_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      external_key TEXT NOT NULL,
      voucher_number TEXT,
      voucher_type TEXT,
      voucher_date TEXT,
      party_ledger_name TEXT,
      alter_id TEXT,
      items_json TEXT NOT NULL DEFAULT '[]',
      captured_at TEXT NOT NULL,
      UNIQUE(firm, external_key)
    );
    CREATE INDEX IF NOT EXISTS idx_billsnap_firm ON bill_snapshots(firm);

    CREATE TABLE IF NOT EXISTS bill_confirmations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      external_key TEXT NOT NULL,
      voucher_number TEXT,
      voucher_date TEXT,
      party_ledger_name TEXT,
      original_items_json TEXT NOT NULL DEFAULT '[]',
      final_items_json TEXT NOT NULL DEFAULT '[]',
      confirmed_at TEXT NOT NULL,
      UNIQUE(firm, external_key)
    );
    CREATE INDEX IF NOT EXISTS idx_billconf_firm ON bill_confirmations(firm);

    CREATE TABLE IF NOT EXISTS bill_holds (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      external_key TEXT NOT NULL,
      voucher_number TEXT,
      party_ledger_name TEXT,
      status TEXT NOT NULL DEFAULT 'Held',
      reason TEXT,
      held_by TEXT,
      held_at TEXT,
      released_by TEXT,
      released_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, external_key)
    );
    CREATE INDEX IF NOT EXISTS idx_billhold_firm ON bill_holds(firm);

    CREATE TABLE IF NOT EXISTS bill_lifecycle_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      action TEXT NOT NULL,
      external_key TEXT,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
  `);
}

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export const connection = () => db();
export function _useDb(d) { _db = d; ensureSchema(_db); }
const now = () => new Date().toISOString();

function audit(entry) {
  db().prepare('INSERT INTO bill_lifecycle_audit_log (firm, action, external_key, note, author, created_at) VALUES (?,?,?,?,?,?)')
    .run(entry.firm || null, entry.action, entry.externalKey || null, entry.note || null, entry.author || 'admin', now());
}
export function listAudit(limit = 300) { return db().prepare('SELECT * FROM bill_lifecycle_audit_log ORDER BY created_at DESC LIMIT ?').all(limit); }

export function upsertSnapshot({ firm, externalKey, voucherNumber, voucherType, voucherDate, party, alterId, items }) {
  const ts = now();
  db().prepare(`INSERT INTO bill_snapshots (firm, external_key, voucher_number, voucher_type, voucher_date, party_ledger_name, alter_id, items_json, captured_at)
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(firm, external_key) DO UPDATE SET
      voucher_number=excluded.voucher_number, voucher_type=excluded.voucher_type, voucher_date=excluded.voucher_date,
      party_ledger_name=excluded.party_ledger_name, alter_id=excluded.alter_id, items_json=excluded.items_json, captured_at=excluded.captured_at`)
    .run(firm, externalKey, voucherNumber || '', voucherType || '', voucherDate || '', party || '', String(alterId || ''), JSON.stringify(items || []), ts);
}
export function snapshotStamps(firm) {
  return new Map(db().prepare('SELECT external_key, alter_id, voucher_number, voucher_type, voucher_date, party_ledger_name, items_json FROM bill_snapshots WHERE firm = ?').all(firm).map((r) => [r.external_key, r]));
}
export function getSnapshot(firm, externalKey) {
  const row = db().prepare('SELECT * FROM bill_snapshots WHERE firm = ? AND external_key = ?').get(firm, externalKey);
  return row ? { ...row, items: JSON.parse(row.items_json) } : null;
}
export function listSnapshots(firm) {
  const rows = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM bill_snapshots WHERE firm = ?').all(firm)
    : db().prepare('SELECT * FROM bill_snapshots').all();
  return rows.map((r) => ({ ...r, items: JSON.parse(r.items_json) }));
}
export function listUnconfirmedSnapshots(firm) {
  const rows = firm && firm !== '__combined__'
    ? db().prepare(`SELECT s.* FROM bill_snapshots s WHERE s.firm = ? AND NOT EXISTS (SELECT 1 FROM bill_confirmations c WHERE c.firm = s.firm AND c.external_key = s.external_key)`).all(firm)
    : db().prepare(`SELECT s.* FROM bill_snapshots s WHERE NOT EXISTS (SELECT 1 FROM bill_confirmations c WHERE c.firm = s.firm AND c.external_key = s.external_key)`).all();
  return rows.map((r) => ({ ...r, items: JSON.parse(r.items_json) }));
}
export function pruneSnapshotsNotIn(firm, liveExternalKeys) {
  const all = firm && firm !== '__combined__'
    ? db().prepare('SELECT external_key FROM bill_snapshots WHERE firm = ?').all(firm)
    : db().prepare('SELECT firm, external_key FROM bill_snapshots').all();
  const live = new Set(liveExternalKeys);
  const stmt = db().prepare('DELETE FROM bill_snapshots WHERE firm = ? AND external_key = ?');
  const gone = all.filter((row) => !live.has(row.external_key));
  if (!gone.length) return 0;
  let n = 0;
  inOneSave(db(), () => {
    for (const row of gone) {
      const alreadyConfirmed = db().prepare('SELECT 1 FROM bill_confirmations WHERE firm = ? AND external_key = ?').get(firm && firm !== '__combined__' ? firm : row.firm, row.external_key);
      if (alreadyConfirmed) continue;
      stmt.run(firm && firm !== '__combined__' ? firm : row.firm, row.external_key);
      n++;
    }
  });
  return n;
}

export function isConfirmed(firm, externalKey) {
  return !!db().prepare('SELECT 1 FROM bill_confirmations WHERE firm = ? AND external_key = ?').get(firm, externalKey);
}
export function insertConfirmation({ firm, externalKey, voucherNumber, voucherDate, party, originalItems, finalItems }) {
  notifyPartySalesman({ firm, party, title: 'Bill confirmed & dispatched', message: `${voucherNumber} · ${party}`, module: 'Dispatch', entityType: 'bill_confirmation', entityId: externalKey, priority: 'Normal', once: true });
  const ts = now();
  inOneSave(db(), () => {
    db().prepare(`INSERT OR IGNORE INTO bill_confirmations (firm, external_key, voucher_number, voucher_date, party_ledger_name, original_items_json, final_items_json, confirmed_at)
      VALUES (?,?,?,?,?,?,?,?)`)
      .run(firm, externalKey, voucherNumber || '', voucherDate || '', party || '', JSON.stringify(originalItems || []), JSON.stringify(finalItems || []), ts);
    audit({ firm, action: `Confirmed: ${voucherNumber} for ${party}`, externalKey, author: 'system' });
  });
}
export function getConfirmation(firm, externalKey) {
  const row = db().prepare('SELECT * FROM bill_confirmations WHERE firm = ? AND external_key = ?').get(firm, externalKey);
  return row ? { ...row, originalItems: JSON.parse(row.original_items_json), finalItems: JSON.parse(row.final_items_json) } : null;
}
export function listConfirmations(firm, onlyRetailer = null) {
  const all = firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM bill_confirmations WHERE firm = ?').all(firm)
    : db().prepare('SELECT * FROM bill_confirmations').all();
  const rows = onlyRetailer ? all.filter((r) => onlyRetailer(r.party_ledger_name)) : all;
  return rows.map((r) => ({ ...r, originalItems: JSON.parse(r.original_items_json), finalItems: JSON.parse(r.final_items_json) }));
}

export function getHold(firm, externalKey) {
  return db().prepare('SELECT * FROM bill_holds WHERE firm = ? AND external_key = ?').get(firm, externalKey) || null;
}
export function listHolds(firm) {
  return firm && firm !== '__combined__'
    ? db().prepare('SELECT * FROM bill_holds WHERE firm = ?').all(firm)
    : db().prepare('SELECT * FROM bill_holds').all();
}
export function holdBill({ firm, externalKey, voucherNumber, party, reason, author }) {
  const why = String(reason || '').trim();
  if (!why) return { ok: false, error: 'a reason is required to hold a bill' };
  const ts = now();
  const cur = getHold(firm, externalKey);
  if (cur) {
    db().prepare(`UPDATE bill_holds SET status='Held', voucher_number=?, party_ledger_name=?, reason=?, held_by=?, held_at=?, released_by=NULL, released_at=NULL, updated_at=? WHERE id=?`)
      .run(voucherNumber || cur.voucher_number, party || cur.party_ledger_name, why, author || null, ts, ts, cur.id);
  } else {
    db().prepare(`INSERT INTO bill_holds (firm, external_key, voucher_number, party_ledger_name, status, reason, held_by, held_at, created_at, updated_at)
      VALUES (?,?,?,?,'Held',?,?,?,?,?)`)
      .run(firm, externalKey, voucherNumber || '', party || '', why, author || null, ts, ts, ts);
  }
  audit({ firm, action: `Held: ${voucherNumber || externalKey} for ${party || ''}`, externalKey, note: why, author });
  notifyPartySalesman({ firm, party, title: 'Bill held for payment risk', message: `${voucherNumber || externalKey} · ${party || ''}: ${why}`, module: 'Dispatch', entityType: 'bill_hold', entityId: externalKey, priority: 'High' });
  return { ok: true, hold: getHold(firm, externalKey) };
}
export function releaseBill({ firm, externalKey, author, note }) {
  const cur = getHold(firm, externalKey);
  if (!cur || cur.status !== 'Held') return { ok: false, error: 'bill is not currently on hold' };
  const ts = now();
  db().prepare(`UPDATE bill_holds SET status='Released', released_by=?, released_at=?, updated_at=? WHERE id=?`).run(author || null, ts, ts, cur.id);
  audit({ firm, action: `Released: ${cur.voucher_number || externalKey} for ${cur.party_ledger_name || ''}`, externalKey, note, author });
  notifyPartySalesman({ firm, party: cur.party_ledger_name, title: 'Bill hold released', message: `${cur.voucher_number || externalKey} · ${cur.party_ledger_name || ''}`, module: 'Dispatch', entityType: 'bill_hold', entityId: externalKey, priority: 'Normal' });
  return { ok: true, hold: getHold(firm, externalKey) };
}
