import * as CustomerOps from '../../../server/lib/customerOperationsStore.mjs';
import { ensureCentreVisitSchema, setCentreVisitSettings } from '../../../server/lib/centreVisits.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { serviceCentreScope } from './serviceMobileAdapter.mjs';

const clean = (value) => String(value ?? '').trim();
const iso = (ms) => (Number(ms) > 0 ? new Date(Number(ms)).toISOString() : new Date().toISOString());
const shownName = (value) => clean(value).replace(/\s*\[legacy [^\]]+\]$/, '');

export const PHONE_RECORD_COLLECTIONS = {
  spareTransferLogs: (row) => row.fromServiceCentreId ?? row.toServiceCentreId,
  stockShipments: (row) => row.receiverServiceCentreId,
  stockAdjustmentLogs: (row) => row.serviceCentreId,
  complaintCorrectionLogs: null, 
};
const MASTER_KIND = { products: 'service_product', spares: 'service_spare', serviceCentres: 'service_centre' };

const ready = new WeakSet();
export function ensureServiceOfficeSchema(database) {
  if (ready.has(database)) return;
  database.exec(`
    CREATE TABLE IF NOT EXISTS service_phone_records (firm TEXT NOT NULL, collection TEXT NOT NULL, phone_id INTEGER NOT NULL, service_centre_id INTEGER, payload_json TEXT NOT NULL, updated_by TEXT, updated_at TEXT NOT NULL, PRIMARY KEY(firm, collection, phone_id));
    CREATE INDEX IF NOT EXISTS service_phone_records_centre ON service_phone_records(firm, collection, service_centre_id);
    CREATE TABLE IF NOT EXISTS service_removed_records (firm TEXT NOT NULL, kind TEXT NOT NULL, canonical_id INTEGER NOT NULL, row_json TEXT NOT NULL, removed_by TEXT, removed_at TEXT NOT NULL, PRIMARY KEY(firm, kind, canonical_id));
  `);
  const has = (table, column) => database.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (!has('service_warehouse_stock', 'used_quantity')) database.exec('ALTER TABLE service_warehouse_stock ADD COLUMN used_quantity REAL NOT NULL DEFAULT 0');
  if (!has('service_centres', 'opening_balance')) database.exec('ALTER TABLE service_centres ADD COLUMN opening_balance REAL');
  ready.add(database);
}

export function removedIds(database, firm, kind) {
  ensureServiceOfficeSchema(database);
  return new Set(database.prepare('SELECT canonical_id FROM service_removed_records WHERE firm=? AND kind=?').all(firm, kind).map((r) => Number(r.canonical_id)));
}

export function readPhoneRecords(database, firm, inScope) {
  ensureServiceOfficeSchema(database);
  const out = {};
  for (const collection of Object.keys(PHONE_RECORD_COLLECTIONS)) {
    out[collection] = [];
    for (const row of database.prepare('SELECT service_centre_id, payload_json FROM service_phone_records WHERE firm=? AND collection=? ORDER BY updated_at DESC LIMIT 5000').all(firm, collection)) {
      if (!inScope(row.service_centre_id)) continue;
      try { out[collection].push(JSON.parse(row.payload_json)); } catch {  }
    }
  }
  return out;
}

function mapPhoneId(database, firm, kind, phoneId, canonicalId) {
  if (!(Number(phoneId) > 0)) return;
  database.prepare('INSERT OR REPLACE INTO service_legacy_identity_map (firm, entity_type, legacy_id, canonical_id, created_at) VALUES (?,?,?,?,?)').run(firm, kind, String(phoneId), Number(canonicalId), new Date().toISOString());
}

const TABLE = { service_centre: 'service_centres', service_spare: 'service_spares', service_product: 'service_products', service_complaint: 'service_complaints', service_ledger_entry: 'service_centre_ledger_entries' };
function resolvePhoneId(database, firm, kind, phoneId) {
  const value = Number(phoneId);
  if (phoneId === null || phoneId === undefined || !Number.isFinite(value) || value === 0) return null;
  if (value < 0) return database.prepare(`SELECT id FROM ${TABLE[kind]} WHERE id=? AND firm=?`).get(-value, firm)?.id ?? null;
  const mapped = database.prepare('SELECT canonical_id FROM service_legacy_identity_map WHERE firm=? AND entity_type=? AND legacy_id=?').get(firm, kind, String(value))?.canonical_id;
  if (mapped) return Number(mapped);
  if (kind === 'service_complaint') {
    const ref = database.prepare("SELECT canonical_ref FROM native_mobile_sync_ledger WHERE entity_type='service_ticket_create' AND idempotency_key=?").get(`service-ticket:${value}`)?.canonical_ref;
    return ref ? Number(ref) : null;
  }
  return null;
}
const ledgerEntryId = (database, firm, phoneId) => resolvePhoneId(database, firm, 'service_ledger_entry', phoneId);

class Refused extends Error {}
const refuse = (message) => { throw new Refused(message); };

/** A centre's own stock changes only when it takes in a parcel the office sent, or sends used spares back. */
function checkCentreStock(database, firm, ownCentre, stock, upserts, resolve) {
  const expected = new Map();
  const add = (spareId, bucket, delta) => expected.set(`${spareId}|${bucket}`, (expected.get(`${spareId}|${bucket}`) || 0) + delta);
  const stored = (collection, id) => {
    const row = database.prepare('SELECT service_centre_id, payload_json FROM service_phone_records WHERE firm=? AND collection=? AND phone_id=?').get(firm, collection, Number(id));
    if (!row || Number(row.service_centre_id) !== ownCentre) return null;
    try { return JSON.parse(row.payload_json); } catch { return null; }
  };
  let received = 0;
  upserts.stockShipments = (upserts.stockShipments || []).map((row) => {
    const sent = stored('stockShipments', row?.id);
    if (!sent) refuse('The office has not sent this parcel. Ask the office.');
    if (clean(sent.status).toUpperCase() !== 'SENT') refuse('This parcel is already received. Pull down to refresh.');
    if (clean(row.status).toUpperCase() !== 'RECEIVED') refuse('A centre can only mark a parcel as received.');
    received++;
    add(resolve('service_spare', sent.spareId), 'fresh', Math.round(Number(sent.quantity) || 0));
    return { ...sent, status: 'RECEIVED', receivedAt: Number(row.receivedAt) || Date.now(), receivedByUserId: row.receivedByUserId ?? null };
  });
  for (const row of upserts.spareTransferLogs || []) {
    if (clean(row?.transferType).toUpperCase() !== 'CENTRE_USED_RETURN') { if (!received) refuse('A centre can only receive parcels and send used spares back.'); continue; }
    if (clean(row.status).toUpperCase() !== 'PENDING') refuse('Only the office can accept or refuse used spares sent back.');
    const quantity = Number(row.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) refuse('Write how many used spares you send back, as a whole number.');
    const old = stored('spareTransferLogs', row.id);
    if (old) {
      if (clean(old.status).toUpperCase() !== 'PENDING') refuse('The office has already checked these returned spares.');
      if (Number(old.quantity) !== quantity || Number(old.spareId) !== Number(row.spareId)) refuse('This return is already sent. Send a new one for more spares.');
      continue;
    }
    add(resolve('service_spare', row.spareId), 'used', -quantity);
  }
  const asked = new Map();
  for (const change of stock) {
    const delta = Math.round(Number(change.delta) || 0);
    if (!delta) continue;
    if (clean(change.locationType).toUpperCase() === 'ADMIN') refuse('Only the office can change the office stock.');
    const k = `${resolve('service_spare', change.spareId)}|${clean(change.stockType).toUpperCase() === 'USED' ? 'used' : 'fresh'}`;
    asked.set(k, (asked.get(k) || 0) + delta);
  }
  for (const k of new Set([...expected.keys(), ...asked.keys()])) {
    if ((expected.get(k) || 0) !== (asked.get(k) || 0)) refuse('Only the office can change a centre’s stock. Receive a parcel from the office, or send used spares back.');
    const [spareId, bucket] = k.split('|');
    if (bucket !== 'used') continue;
    const held = Number(database.prepare('SELECT used_quantity FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(ownCentre, Number(spareId))?.used_quantity || 0);
    if (-(asked.get(k) || 0) > held) refuse(`You have only ${Math.max(0, held)} used of this spare to send back.`);
  }
}

export function applyServiceOfficeAction({ database, firm, actor, author, payload }) {
  return withScopedMetaDb(database, () => {
    CustomerOps.initialize();
    ensureServiceOfficeSchema(database);
    ensureCentreVisitSchema(database);
    const p = payload || {};
    const ownCentre = serviceCentreScope({ database, firm, actor }); 
    const office = ownCentre === null;
    const resolve = (kind, phoneId) => resolvePhoneId(database, firm, kind, phoneId);
    const centreOf = (phoneId, what) => {
      const id = resolve('service_centre', phoneId);
      if (!id) refuse(`The service centre for ${what} is not on the server yet. Pull down to refresh.`);
      if (!office && id !== ownCentre) refuse('A centre can change only its own stock and account.');
      return id;
    };
    const upserts = p.upserts && typeof p.upserts === 'object' ? { ...p.upserts } : {};
    const deletes = p.deletes && typeof p.deletes === 'object' ? p.deletes : {};
    const stock = Array.isArray(p.stock) ? p.stock : [];
    const usage = Array.isArray(p.usageReplacements) ? p.usageReplacements : [];
    if (!office && (Object.keys(MASTER_KIND).some((k) => upserts[k]?.length || deletes[k]?.length) || deletes.ledgerEntries?.length || usage.length)) {
      return { ok: false, error: 'Only the office can change the product, spare and centre lists, delete account entries or correct spares used.' };
    }
    if (!office && upserts.ledgerEntries?.length) {
      return { ok: false, error: 'Only the office can add entries to a centre’s account.' };
    }
    const t = new Date().toISOString();
    const counts = { stock: 0, ledger: 0, records: 0, masters: 0, removed: 0 };
    try {
      database.transaction(() => {
        if (!office) checkCentreStock(database, firm, ownCentre, stock, upserts, resolve);
        for (const row of upserts.serviceCentres || []) { upsertCentre(database, firm, row, t); counts.masters++; }
        for (const row of upserts.products || []) { upsertProduct(database, firm, row, t); counts.masters++; }
        for (const row of upserts.spares || []) { upsertSpare(database, firm, row, t, resolve); counts.masters++; }

        for (const change of stock) {
          const delta = Math.round(Number(change.delta) || 0);
          if (!delta) continue;
          const spareId = resolve('service_spare', change.spareId);
          if (!spareId) refuse('A spare in this change is not on the server yet. Pull down to refresh.');
          const bucket = clean(change.stockType).toUpperCase() === 'USED' ? 'used' : 'fresh';
          const reason = clean(change.reason).slice(0, 500) || 'Changed on the Service app';
          if (clean(change.locationType).toUpperCase() === 'ADMIN') {
            if (!office) refuse('Only the office can change the office stock.');
            moveOfficeStock(database, firm, spareId, bucket, delta, reason, author, t);
          } else {
            moveCentreStock(database, centreOf(change.serviceCentreId, 'this stock'), spareId, bucket, delta, reason, author, t);
          }
          counts.stock++;
        }

        for (const row of upserts.ledgerEntries || []) {
          const centreId = centreOf(row.serviceCentreId, 'this account entry');
          const amount = Number(row.amount);
          if (!Number.isFinite(amount) || amount < 0) refuse('An account entry has no amount.');
          const type = clean(row.entryType).toUpperCase() === 'CREDIT' ? 'credit' : 'debit';
          const existing = ledgerEntryId(database, firm, row.id);
          if (existing) {
            if (!office) refuse('Only the office can change an account entry.');
            database.prepare('UPDATE service_centre_ledger_entries SET service_centre_id=?, entry_type=?, amount=?, reason=?, source_type=?, source_id=? WHERE id=?')
              .run(centreId, type, amount, clean(row.remarks) || clean(row.sourceType) || 'Account entry', clean(row.sourceType) || null, row.sourceId == null ? null : String(row.sourceId), existing);
          } else {
            const r = database.prepare('INSERT INTO service_centre_ledger_entries (firm, service_centre_id, entry_type, amount, reason, reference, actor_name, created_at, source_type, source_id, idempotency_key) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
              .run(firm, centreId, type, amount, clean(row.remarks) || clean(row.sourceType) || 'Account entry', null, author, iso(row.createdAt), clean(row.sourceType) || null, row.sourceId == null ? null : String(row.sourceId), `phone-ledger:${row.id}`);
            mapPhoneId(database, firm, 'service_ledger_entry', row.id, r.lastInsertRowid);
          }
          counts.ledger++;
        }

        for (const [collection, centreField] of Object.entries(PHONE_RECORD_COLLECTIONS)) {
          for (const row of upserts[collection] || []) {
            const phoneId = Number(row?.id);
            if (!Number.isFinite(phoneId) || phoneId === 0) refuse(`A ${collection} row has no id.`);
            let centreId;
            if (centreField) {
              const phoneCentre = centreField(row);
              centreId = phoneCentre == null ? null : centreOf(phoneCentre, 'this record');
              if (!office && centreId === null) refuse('A centre can change only its own records.');
            } else {
              const complaintId = resolve('service_complaint', row.complaintId);
              centreId = complaintId ? database.prepare('SELECT service_centre_id FROM service_complaints WHERE id=?').get(complaintId)?.service_centre_id ?? null : null;
            }
            const before = database.prepare('SELECT service_centre_id, payload_json FROM service_phone_records WHERE firm=? AND collection=? AND phone_id=?').get(firm, collection, phoneId);
            if (before && !office && Number(before.service_centre_id) !== ownCentre) refuse('A centre can change only its own records.');
            if (!office && collection === 'spareTransferLogs') {
              const returnLog = (r) => clean(r?.transferType).toUpperCase() === 'CENTRE_USED_RETURN';
              let old = null;
              try { old = before ? JSON.parse(before.payload_json) : null; } catch { old = null; }
              if (returnLog(row) && clean(row.status).toUpperCase() !== 'PENDING') refuse('Only the office can accept or refuse used spares sent back.');
              if (old && returnLog(old) && clean(old.status).toUpperCase() !== 'PENDING') refuse('The office has already checked these returned spares.');
            }
            database.prepare('INSERT OR REPLACE INTO service_phone_records (firm, collection, phone_id, service_centre_id, payload_json, updated_by, updated_at) VALUES (?,?,?,?,?,?,?)')
              .run(firm, collection, phoneId, centreId, JSON.stringify(row), author, t);
            counts.records++;
            if (collection === 'stockShipments' && clean(row.status).toUpperCase() === 'RECEIVED' && centreId) {
              const spareId = resolve('service_spare', row.spareId);
              const spare = spareId ? database.prepare('SELECT * FROM service_spares WHERE id=? AND firm=?').get(spareId, firm) : null;
              const quantity = Math.round(Number(row.quantity) || 0);
              if (spare && quantity > 0) {
                const bill = clean(row.billNumber);
                if (CustomerOps.chargeCentreForSpares(database, firm, centreId, spare, quantity, `shipment-receipt:${phoneId}`, `Spares received: ${quantity} × ${spare.item_name}${bill ? ` (bill ${bill})` : ''}`, 'SPARE_RECEIPT', String(phoneId), author, t)) counts.ledger++;
              }
            }
          }
        }

        for (const fix of usage) {
          const complaintId = resolve('service_complaint', fix.complaintId);
          if (!complaintId) refuse('The complaint for this correction is not on the server yet.');
          const complaint = database.prepare('SELECT * FROM service_complaints WHERE id=? AND firm=?').get(complaintId, firm);
          if (!complaint?.service_centre_id) refuse('This complaint has no service centre.');
          database.prepare("UPDATE service_spare_reservations SET status='Corrected', updated_at=? WHERE firm=? AND complaint_id=? AND status='Consumed'").run(t, firm, complaintId);
          for (const s of Array.isArray(fix.spares) ? fix.spares : []) {
            const quantity = Math.round(Number(s.quantity) || 0);
            if (quantity <= 0) continue;
            const spareId = resolve('service_spare', s.spareId);
            if (!spareId) refuse('A spare in this correction is not on the server yet.');
            const bucket = clean(s.bucket).toLowerCase() === 'used' ? 'used' : 'fresh';
            database.prepare("INSERT INTO service_spare_reservations (firm, service_centre_id, spare_id, complaint_id, quantity, status, note, created_by, created_at, updated_at, stock_bucket) VALUES (?,?,?,?,?,'Consumed',?,?,?,?,?)")
              .run(firm, complaint.service_centre_id, spareId, complaintId, quantity, bucket === 'used' ? 'Used spare (corrected)' : 'Corrected on the Service app', author, t, t, bucket);
          }
          database.prepare("INSERT INTO complaint_events (complaint_id, event_type, note, actor_name, source_channel, created_at) VALUES (?, 'spares_corrected', ?, ?, 'mobile-service-app', ?)")
            .run(complaintId, clean(fix.reason) ? `Spares used corrected: ${clean(fix.reason)}` : 'Spares used corrected', author, t);
        }

        for (const phoneId of deletes.ledgerEntries || []) {
          const id = ledgerEntryId(database, firm, phoneId);
          const row = id ? database.prepare('SELECT * FROM service_centre_ledger_entries WHERE id=?').get(id) : null;
          if (!row) continue; 
          database.prepare('INSERT OR REPLACE INTO service_removed_records (firm, kind, canonical_id, row_json, removed_by, removed_at) VALUES (?,?,?,?,?,?)').run(firm, 'service_ledger_entry', id, JSON.stringify(row), author, t);
          database.prepare('DELETE FROM service_centre_ledger_entries WHERE id=?').run(id);
          counts.removed++;
        }
        for (const [collection, kind] of Object.entries(MASTER_KIND)) {
          const table = { service_product: 'service_products', service_spare: 'service_spares', service_centre: 'service_centres' }[kind];
          for (const phoneId of deletes[collection] || []) {
            const id = resolve(kind, phoneId);
            const row = id ? database.prepare(`SELECT * FROM ${table} WHERE id=? AND firm=?`).get(id, firm) : null;
            if (!row) continue;
            database.prepare('INSERT OR REPLACE INTO service_removed_records (firm, kind, canonical_id, row_json, removed_by, removed_at) VALUES (?,?,?,?,?,?)').run(firm, kind, id, JSON.stringify(row), author, t);
            database.prepare(`UPDATE ${table} SET active=0, updated_at=? WHERE id=?`).run(t, id);
            counts.removed++;
          }
        }
      })();
    } catch (error) {
      if (error instanceof Refused) return { ok: false, error: error.message };
      throw error;
    }
    return { ok: true, ...counts };
  });
}

function moveCentreStock(database, centreId, spareId, bucket, delta, reason, author, t) {
  const column = bucket === 'used' ? 'used_quantity' : 'quantity';
  let row = database.prepare('SELECT * FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(centreId, spareId);
  if (!row) {
    database.prepare('INSERT INTO service_centre_stock (service_centre_id, spare_id, quantity, reserved_quantity, defective_quantity, used_quantity, updated_at) VALUES (?,?,0,0,0,0,?)').run(centreId, spareId, t);
    row = database.prepare('SELECT * FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(centreId, spareId);
  }
  const next = Number(row[column] || 0) + delta;
  database.prepare(`UPDATE service_centre_stock SET ${column}=?, updated_at=? WHERE id=?`).run(next, t, row.id);
  database.prepare("INSERT INTO service_stock_movements (service_centre_id, spare_id, quantity_delta, resulting_quantity, reason, reference_type, created_by, created_at, movement_type, stock_bucket) VALUES (?,?,?,?,?,'service_app',?,?,'phone',?)")
    .run(centreId, spareId, next - Number(row[column] || 0), next, reason, author, t, bucket);
}

function moveOfficeStock(database, firm, spareId, bucket, delta, reason, author, t) {
  const column = bucket === 'used' ? 'used_quantity' : 'quantity';
  const log = (godown, change, resulting) => database.prepare("INSERT INTO service_warehouse_movements (firm, spare_id, godown_name, quantity_delta, resulting_quantity, reason, reference_type, created_by, created_at) VALUES (?,?,?,?,?,?,'service_app',?,?)")
    .run(firm, spareId, godown, change, resulting, bucket === 'used' ? `[used] ${reason}` : reason, author, t);
  if (delta > 0) {
    const godown = 'Central godown';
    let row = database.prepare('SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? AND godown_name=?').get(firm, spareId, godown);
    if (!row) {
      database.prepare('INSERT INTO service_warehouse_stock (firm, spare_id, godown_name, quantity, updated_at) VALUES (?,?,?,0,?)').run(firm, spareId, godown, t);
      row = database.prepare('SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? AND godown_name=?').get(firm, spareId, godown);
    }
    const next = Number(row[column] || 0) + delta;
    database.prepare(`UPDATE service_warehouse_stock SET ${column}=?, updated_at=? WHERE id=?`).run(next, t, row.id);
    log(godown, delta, next);
    return;
  }
  let left = -delta;
  for (const row of database.prepare(`SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? AND ${column}>0 ORDER BY ${column} DESC, id`).all(firm, spareId)) {
    if (left <= 0) break;
    const take = Math.min(left, Number(row[column]));
    const next = Number(row[column]) - take;
    database.prepare(`UPDATE service_warehouse_stock SET ${column}=?, updated_at=? WHERE id=?`).run(next, t, row.id);
    log(row.godown_name, -take, next);
    left -= take;
  }
}

function visitSettings(database, firm, id, row) {
  const settings = {};
  if (row.company !== undefined) settings.company = row.company;
  if (row.tallyLedger !== undefined) settings.tallyLedger = row.tallyLedger;
  if (row.tallyFirm !== undefined) settings.tallyFirm = row.tallyFirm;
  if (row.visitEveryDays !== undefined) settings.visitEveryDays = row.visitEveryDays;
  if (!Object.keys(settings).length) return;
  const r = setCentreVisitSettings(database, firm, { centreId: id, ...settings });
  if (!r.ok) refuse(r.error);
}

function upsertCentre(database, firm, row, t) {
  const name = clean(row.centreName);
  if (!name) refuse('A service centre needs a name.');
  const fields = [clean(row.ownerName) || null, clean(row.mobile) || null, clean(row.address) || null, clean(row.city) || null, row.active === false ? 0 : 1, Number.isFinite(Number(row.openingBalance)) ? Number(row.openingBalance) : null];
  let id = resolvePhoneId(database, firm, 'service_centre', row.id);
  if (!id) {
    id = database.prepare('SELECT id FROM service_centres WHERE firm=? AND ledger_name=?').get(firm, name)?.id ?? null;
    if (!id) {
      id = Number(database.prepare("INSERT INTO service_centres (firm, ledger_name, ledger_key, contact_name, phone, address, city, active, opening_balance, area_coverage_json, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,'[]','service-app',?,?)")
        .run(firm, name, `phone-${row.id}`, ...fields, t, t).lastInsertRowid);
      mapPhoneId(database, firm, 'service_centre', row.id, id);
      visitSettings(database, firm, id, row);
      return;
    }
    mapPhoneId(database, firm, 'service_centre', row.id, id);
  }
  database.prepare('UPDATE service_centres SET contact_name=?, phone=?, address=?, city=?, active=?, opening_balance=?, updated_at=? WHERE id=?').run(...fields, t, id);
  visitSettings(database, firm, id, row);
  const current = database.prepare('SELECT ledger_name FROM service_centres WHERE id=?').get(id);
  if (current && shownName(current.ledger_name) !== name && !database.prepare('SELECT 1 FROM service_centres WHERE firm=? AND ledger_name=? AND id<>?').get(firm, name, id)) {
    database.prepare('UPDATE service_centres SET ledger_name=? WHERE id=?').run(name, id);
  }
}

function upsertProduct(database, firm, row, t) {
  const name = clean(row.productName);
  if (!name) refuse('A product needs a name.');
  const fields = [name, clean(row.category) || null, clean(row.model) || null, Math.max(0, Math.round(Number(row.warrantyPeriodMonths) || 0)), clean(row.warrantyExclusions) || null, row.active === false ? 0 : 1];
  const id = resolvePhoneId(database, firm, 'service_product', row.id);
  if (id) {
    database.prepare('UPDATE service_products SET item_name=?, category=?, model=?, warranty_months=?, warranty_exclusions=?, active=?, updated_at=? WHERE id=?').run(...fields, t, id);
    return;
  }
  const created = database.prepare('INSERT INTO service_products (firm, tally_item_code, item_name, category, model, warranty_months, warranty_exclusions, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(firm, `phone-${row.id}`, ...fields, t, t);
  mapPhoneId(database, firm, 'service_product', row.id, created.lastInsertRowid);
}

function upsertSpare(database, firm, row, t, resolve) {
  const name = clean(row.spareName);
  if (!name) refuse('A spare needs a name.');
  const fields = [clean(row.spareCode) || null, clean(row.category) || null, Math.max(0, Number(row.minimumStockLevel) || 0), Math.max(0, Number(row.unitValue) || 0), row.active === false ? 0 : 1];
  let id = resolvePhoneId(database, firm, 'service_spare', row.id);
  if (!id) {
    id = database.prepare('SELECT id FROM service_spares WHERE firm=? AND item_name=?').get(firm, name)?.id ?? null;
    if (!id) id = Number(database.prepare('INSERT INTO service_spares (firm, item_name, item_code, category, min_level, unit_value, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(firm, name, ...fields, t, t).lastInsertRowid);
    mapPhoneId(database, firm, 'service_spare', row.id, id);
  }
  database.prepare('UPDATE service_spares SET item_code=?, category=?, min_level=?, unit_value=?, active=?, updated_at=? WHERE id=?').run(...fields, t, id);
  const current = database.prepare('SELECT item_name FROM service_spares WHERE id=?').get(id);
  if (current && shownName(current.item_name) !== name && !database.prepare('SELECT 1 FROM service_spares WHERE firm=? AND item_name=? AND id<>?').get(firm, name, id)) {
    database.prepare('UPDATE service_spares SET item_name=? WHERE id=?').run(name, id);
  }
  const productId = row.compatibleProductId == null ? null : resolve('service_product', row.compatibleProductId);
  if (productId) {
    database.prepare('INSERT OR IGNORE INTO service_product_spares (product_id, spare_id, created_at) VALUES (?,?,?)').run(productId, id, t);
    database.prepare('UPDATE service_product_spares SET created_at=? WHERE product_id=? AND spare_id=?').run(t, productId, id);
  }
}

function spareRequestRow(database, firm, phoneId) {
  const value = Number(phoneId);
  if (!Number.isFinite(value) || value === 0) return null;
  return value < 0 ? database.prepare('SELECT * FROM service_spare_requests WHERE firm=? AND id=?').get(firm, -value)
    : database.prepare('SELECT * FROM service_spare_requests WHERE firm=? AND legacy_id=?').get(firm, String(value));
}

export function decideSpareRequestFromPhone({ database, firm, actor, author, payload }) {
  return withScopedMetaDb(database, () => {
    CustomerOps.initialize();
    if (serviceCentreScope({ database, firm, actor }) !== null) return { ok: false, error: 'Only the office answers a spare request.' };
    const p = payload || {};
    const row = spareRequestRow(database, firm, p.localId);
    if (!row) return { ok: false, error: 'This spare request is not on the server yet. Pull down to refresh.' };
    const note = clean(p.remarks) || null;
    if (!p.approve) {
      if (['Rejected', 'Cancelled'].includes(row.status)) return { ok: true, id: Number(row.id) };
      return CustomerOps.transitionSpareRequest({ firm, requestId: row.id, status: 'Rejected', note, author });
    }
    if (['Dispatched', 'Received'].includes(row.status)) return { ok: true, id: Number(row.id) };
    const enough = database.prepare('SELECT max(quantity) q FROM service_warehouse_stock WHERE firm=? AND spare_id=?').get(firm, row.spare_id)?.q || 0;
    if (Number(enough) < Number(row.quantity)) return { ok: false, error: `The office stock has only ${Number(enough)} of this spare in one godown; ${Number(row.quantity)} were asked for.` };
    if (row.status === 'Requested') {
      const approved = CustomerOps.transitionSpareRequest({ firm, requestId: row.id, status: 'Approved', note, author });
      if (!approved?.ok) return approved;
    }
    return CustomerOps.transitionSpareRequest({ firm, requestId: row.id, status: 'Dispatched', note, dispatchReference: clean(p.dispatchReference) || null, author });
  });
}

export function cancelSpareRequestFromPhone({ database, firm, actor, author, payload }) {
  return withScopedMetaDb(database, () => {
    CustomerOps.initialize();
    const p = payload || {};
    const row = spareRequestRow(database, firm, p.localId);
    if (!row) return { ok: true }; 
    const ownCentre = serviceCentreScope({ database, firm, actor });
    if (ownCentre !== null && Number(row.service_centre_id) !== ownCentre) return { ok: false, error: 'You can delete only your own centre\'s spare requests.' };
    if (row.status === 'Cancelled') return { ok: true, id: Number(row.id) };
    if (!['Requested', 'Approved'].includes(row.status)) return { ok: false, error: `This request is already ${row.status.toLowerCase()} and cannot be deleted.` };
    return CustomerOps.transitionSpareRequest({ firm, requestId: row.id, status: 'Cancelled', note: 'Deleted on the Service app', author });
  });
}
