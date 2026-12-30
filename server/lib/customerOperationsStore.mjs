import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import { addActivity } from './retailerStore.mjs';
import { shopNamesJson } from './warehouseRuntime.mjs';
import { sha256Hex } from '../../cloud/shared/syncSha256.mjs';
import { indiaIsoDate } from './util.mjs';
import { routeToCentre, placeOf } from './serviceRouting.mjs';
import { replaceShopCode } from './shopHappyCode.mjs';
import { keepOfficeCode, officeCodes } from './serviceOfficeCode.mjs';
import { smsComplaintCustomer } from './complaintSms.mjs';
import { stageOf, isLateComplaint, finishedReplacements } from './serviceCounts.mjs';
import { profile, ownBrandName, hasOwnBrand } from './companyProfile.mjs';
import { moveServiceFirm, codeFirm } from './serviceFirm.mjs';

let cached;
const now = () => new Date().toISOString();
const clean = (v) => String(v ?? '').trim();
export function replacementRecordFirm(kind, id) {
  const table = { case: 'replacement_cases', bundle: 'replacement_bundles' }[kind];
  if (kind === 'attachment') { const a = db().prepare('SELECT replacement_id FROM replacement_attachments WHERE id=?').get(Number(id)); return a ? replacementRecordFirm('case', a.replacement_id) : null; }
  if (!table) return null;
  const row = db().prepare(`SELECT firm FROM ${table} WHERE id=?`).get(Number(id));
  return row?.firm || null;
}
// Replacement checks shared by the PC screens and the phone app.
export const MAX_PIECES = 9999;
const PIECES_ERROR = `Quantity must be a whole number from 1 to ${MAX_PIECES}.`;
export const RECEIVED_LOCKED = 'This parcel is already received and locked. Ask an Admin to reopen it.';
/** Blank means 1. Returns null when the number cannot be a count of pieces. */
export function wholePieces(v) {
  if (v === undefined || v === null || v === '') return 1;
  const n = typeof v === 'boolean' ? NaN : Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_PIECES ? n : null;
}
export const PARCEL_PLACES = ['WITH_PICKUP', 'AT_RETAILER', 'AT_TRANSPORT', 'AT_OFFICE', 'AT_GODOWN', 'AT_HOME', 'OTHER'];
/** 'At office' and 'AT_OFFICE' are the same place. Returns null when it is not on the list. */
export function parcelPlace(v) {
  const key = clean(v).toUpperCase().replace(/\s+/g, '_');
  return PARCEL_PLACES.includes(key) ? key : null;
}
/** A real time that has already happened (one day of room for time zones), or null. */
function pastTime(v) {
  const text = clean(v), at = new Date(text);
  if (!/^\d{4}-\d{2}-\d{2}/.test(text) || Number.isNaN(at.getTime()) || at.getUTCFullYear() < 2000 || at.getTime() > Date.now() + 86400000) return null;
  const day = text.slice(0, 10), real = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(real.getTime()) && real.toISOString().slice(0, 10) === day ? text : null;
}
const realTime = (v) => { const at = new Date(clean(v)); return Number.isNaN(at.getTime()) || at.getUTCFullYear() < 2000 || at.getUTCFullYear() > 2100 ? null : at.toISOString(); };
const tooLong = (i, limits) => { for (const [key, label, max] of limits) if (clean(i[key]).length > max) return `${label} is too long. Keep it under ${max} letters.`; return null; };
const CASE_TEXT = [['customerName', 'The shop name', 120], ['requestedItemName', 'The product name', 200], ['reason', 'The reason', 1000], ['serialNumber', 'The serial number', 80], ['invoiceNumber', 'The bill number', 80]];
const PARCEL_TEXT = [['partyName', 'The shop name', 120], ['code', 'The parcel code', 40], ['phone', 'The phone number', 40], ['transportName', 'The transport name', 120], ['lrNumber', 'The LR number', 60], ['locationDetails', 'The place details', 300], ['area', 'The area', 120], ['notes', 'The note', 1000]];
/** Bundle items as clean rows, or the reason they cannot be saved. */
function bundleItems(list) {
  const items = [];
  for (const x of Array.isArray(list) ? list : []) {
    const name = clean(x?.itemName); if (!name) continue;
    const qty = wholePieces(x.quantity);
    if (qty === null) return { error: PIECES_ERROR };
    if (name.length > 200) return { error: 'The item name is too long. Keep it under 200 letters.' };
    items.push({ name, qty, remark: clean(x.remark) || null });
  }
  return { items };
}
const firmOf = (v) => { const firm = clean(v); if (!firm || firm === '__combined__') throw new Error('A single firm is required.'); return firm; };
export const happyCodeHash = (firm, reference, code) => sha256Hex(`service-happy-code:${codeFirm(firm)}:${reference}:${clean(code)}`);
const FINAL = ['Closed', 'Rejected', 'Cancelled'];
export const MAX_SPARES_PER_JOB = 20;
const COMPLAINT_TEXT = [['customerName', 'The customer name', 120], ['retailerLedgerName', 'The shop name', 200], ['productName', 'The product name', 200], ['model', 'The model', 120], ['productCategory', 'The category', 120], ['serialNumber', 'The serial number', 80], ['invoiceNumber', 'The bill number', 80], ['warrantyCardNumber', 'The warranty card number', 80], ['dealerName', 'The dealer name', 120], ['address', 'The address', 300], ['city', 'The town', 120], ['area', 'The area', 120], ['pincode', 'The pincode', 12], ['issueText', 'The problem', 2000], ['suspectedIssue', 'The suspected problem', 1000], ['note', 'The note', 1000], ['shopMessage', 'The message for the shop', 600]];
/** A phone number has 10 digits, with or without 0 or 91 in front. */
export function badPhone(v) {
  const text = clean(v); if (!text) return false;
  return !/^[+\d\s()-]+$/.test(text) || !/^(?:91|0)?\d{10}$/.test(text.replace(/\D/g, ''));
}
/** What people type into a complaint. Returns the reason it cannot be saved, or null. */
export function complaintInputError(i) {
  const long = tooLong(i, COMPLAINT_TEXT); if (long) return long;
  if (badPhone(i.phone)) return 'The phone number must have 10 digits.';
  if (clean(i.purchaseDate) && !pastTime(i.purchaseDate)) return 'Pick a real purchase date that is not in the future.';
  return null;
}
const CENTRE_TEXT = [['contactName', 'The contact name', 120], ['email', 'The email', 120], ['address', 'The address', 300], ['city', 'The town', 120], ['notes', 'The note', 1000]];
const centreInputError = (i) => tooLong(i, CENTRE_TEXT) || (badPhone(i.phone) ? 'The phone number must have 10 digits.' : null);
/** Spares kept aside for a job go back to free stock when the job ends or leaves the centre. The ones held at the centre it goes to stay held. */
function releaseReservations(d, complaint, author, t, keepCentreId = 0) {
  let pieces = 0;
  for (const r of d.prepare("SELECT * FROM service_spare_reservations WHERE complaint_id=? AND status='Reserved' AND service_centre_id<>?").all(complaint.id, Number(keepCentreId) || 0)) {
    d.prepare('UPDATE service_centre_stock SET reserved_quantity=max(0,coalesce(reserved_quantity,0)-?),updated_at=? WHERE service_centre_id=? AND spare_id=?').run(r.quantity, t, r.service_centre_id, r.spare_id);
    d.prepare("UPDATE service_spare_reservations SET status='Released',updated_at=? WHERE id=?").run(t, r.id);
    d.prepare("INSERT INTO complaint_events (complaint_id,event_type,note,actor_name,source_channel,created_at) VALUES (?,'spare_released',?,?,'staff',?)").run(complaint.id, 'Reservation ' + r.id + ' released', clean(author) || null, t);
    pieces += Number(r.quantity) || 0;
  }
  return pieces;
}
const OPEN_VISIT = "('Scheduled','Started','Revisit Required')";
/** Open visits end with the job, or when it leaves the centre. On a finished job a visit that had started is done; the others did not happen. */
function endOpenVisits(d, complaint, author, t, finished = false) {
  const open = d.prepare(`SELECT id,status FROM service_visit_records WHERE complaint_id=? AND status IN ${OPEN_VISIT}`).all(complaint.id);
  for (const v of open) {
    const status = finished && v.status === 'Started' ? 'Completed' : 'Cancelled';
    d.prepare("UPDATE service_visit_records SET status=?,completed_at=CASE WHEN ?='Completed' THEN coalesce(completed_at,?) ELSE completed_at END,updated_at=? WHERE id=?").run(status, status, t, t, v.id);
    d.prepare("INSERT INTO complaint_events (complaint_id,event_type,note,actor_name,source_channel,created_at) VALUES (?,'visit_ended',?,?,'staff',?)").run(complaint.id, 'Visit ' + v.id + (status === 'Completed' ? ' completed with the job' : ' cancelled'), clean(author) || null, t);
  }
  return open.length;
}
/** The number people know: the one from the phone app when the complaint was written there. */
const shownNumber = (complaint) => clean(complaint.legacy_reference) || complaint.reference;
const makeHappyCode = () => { const value = new Uint32Array(1); crypto.getRandomValues(value); return String(1000 + (value[0] % 9000)); };
const complaintNext = { New:['Verification Pending','Assigned','Technician Assigned','Escalated','Rejected','Cancelled'], 'Verification Pending':['Assigned','Technician Assigned','Escalated','Rejected','Cancelled'], Assigned:['Technician Assigned','Visit scheduled','In progress','Spare Required','Escalated','Cancelled'], 'Technician Assigned':['Visit scheduled','In progress','Spare Required','Escalated','Cancelled'], 'Visit scheduled':['In progress','Escalated','Cancelled'], 'In progress':['Spare Required','Awaiting spare','Resolved','Customer Confirmation Pending','Replacement recommended','Escalated','Cancelled'], 'Spare Required':['Awaiting spare','In progress','Replacement recommended','Escalated','Cancelled'], 'Awaiting spare':['In progress','Replacement recommended','Escalated','Cancelled'], 'Replacement recommended':['Resolved','Customer Confirmation Pending','Escalated','Cancelled'], Resolved:['Customer Confirmation Pending','Closed','In progress','Escalated'], 'Customer Confirmation Pending':['Closed','In progress','Escalated'], Escalated:['Assigned','Technician Assigned','In progress','Resolved','Replacement recommended','Cancelled'], Closed:[], Rejected:[], Cancelled:[] };
const spareRequestNext = { Requested:['Approved','Rejected','Cancelled'], Approved:['Dispatched','Rejected','Cancelled'], Dispatched:['Received'], Received:[], Rejected:[], Cancelled:[] };
const replacementNext = { Requested:['Verification','Documents Pending','Service Verification Required','Under review','Cancelled'], Verification:['Documents Pending','Service Verification Required','Under review','Approved','Partially Approved','Rejected','Cancelled'], 'Documents Pending':['Verification','Under review','Cancelled'], 'Service Verification Required':['Verification','Under review','Cancelled'], 'Under review':['Approved','Partially Approved','Rejected','Cancelled'], Approved:['Awaiting stock','Dispatch Pending','Dispatched','Cancelled'], 'Partially Approved':['Awaiting stock','Dispatch Pending','Dispatched','Cancelled'], 'Awaiting stock':['Dispatch Pending','Dispatched','Cancelled'], 'Dispatch Pending':['Dispatched','Cancelled'], Dispatched:['Received','Cancelled'], Received:['Closed'], Rejected:[], Closed:[], Cancelled:[] };
const bundleNext = { Picked:['Packed','At retailer','With pickup','At transport','At office','Received','Partial','Missing','Cancelled'], Packed:['At retailer','With pickup','At transport','At office','Received','Partial','Missing','Cancelled'], 'At retailer':['With pickup','At transport','At office','Received','Partial','Missing','Cancelled'], 'With pickup':['At retailer','At transport','At office','Received','Partial','Missing','Cancelled'], 'At transport':['At retailer','With pickup','At office','Received','Partial','Missing','Cancelled'], 'At office':['At retailer','With pickup','At transport','Received','Partial','Missing','Cancelled'], Received:[], Partial:['Received','Missing','Cancelled'], Missing:['At office','Cancelled'], Cancelled:[] };
function addColumn(d, table, name, definition) { if (!d.prepare(`PRAGMA table_info(${table})`).all().some((x) => x.name === name)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`); }
function ensureSchema(d) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS service_centres (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, ledger_name TEXT NOT NULL, contact_name TEXT, phone TEXT, email TEXT, address TEXT, city TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(firm, ledger_name));
    CREATE TABLE IF NOT EXISTS service_centre_products (id INTEGER PRIMARY KEY AUTOINCREMENT, service_centre_id INTEGER NOT NULL, item_name TEXT NOT NULL, item_code TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(service_centre_id,item_name));
    CREATE TABLE IF NOT EXISTS service_products (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, tally_item_code TEXT NOT NULL, item_name TEXT NOT NULL, category TEXT, model TEXT, warranty_months INTEGER NOT NULL DEFAULT 0, warranty_exclusions TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(firm,tally_item_code));
    CREATE TABLE IF NOT EXISTS service_product_spares (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, spare_id INTEGER NOT NULL, created_at TEXT NOT NULL, UNIQUE(product_id,spare_id));
    CREATE TABLE IF NOT EXISTS service_warehouse_stock (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, spare_id INTEGER NOT NULL, godown_name TEXT NOT NULL DEFAULT 'Central godown', quantity REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, UNIQUE(firm,spare_id,godown_name));
    CREATE TABLE IF NOT EXISTS service_warehouse_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, spare_id INTEGER NOT NULL, godown_name TEXT NOT NULL, quantity_delta REAL NOT NULL, resulting_quantity REAL NOT NULL, reason TEXT NOT NULL, reference_type TEXT, reference_id TEXT, created_by TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS service_spares (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, item_name TEXT NOT NULL, item_code TEXT, category TEXT, min_level REAL NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(firm, item_name));
    CREATE TABLE IF NOT EXISTS service_centre_stock (id INTEGER PRIMARY KEY AUTOINCREMENT, service_centre_id INTEGER NOT NULL, spare_id INTEGER NOT NULL, quantity REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, UNIQUE(service_centre_id, spare_id));
    CREATE TABLE IF NOT EXISTS service_stock_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, service_centre_id INTEGER NOT NULL, spare_id INTEGER NOT NULL, quantity_delta REAL NOT NULL, resulting_quantity REAL NOT NULL, reason TEXT NOT NULL, reference_type TEXT, reference_id TEXT, created_by TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS service_complaints (id INTEGER PRIMARY KEY AUTOINCREMENT, reference TEXT NOT NULL UNIQUE, firm TEXT NOT NULL, retailer_ledger_name TEXT, customer_name TEXT, phone TEXT, product_name TEXT, serial_number TEXT, issue_text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'New', priority TEXT NOT NULL DEFAULT 'Normal', service_centre_id INTEGER, source_channel TEXT NOT NULL DEFAULT 'staff', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS complaint_events (id INTEGER PRIMARY KEY AUTOINCREMENT, complaint_id INTEGER NOT NULL, event_type TEXT NOT NULL, from_status TEXT, to_status TEXT, note TEXT, actor_name TEXT, source_channel TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS service_attachments (id INTEGER PRIMARY KEY AUTOINCREMENT, complaint_id INTEGER NOT NULL, filename TEXT NOT NULL, mime_type TEXT, storage_path TEXT NOT NULL, source_channel TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS replacement_attachments (id INTEGER PRIMARY KEY AUTOINCREMENT, replacement_id INTEGER NOT NULL, filename TEXT NOT NULL, mime_type TEXT, storage_path TEXT NOT NULL, source_channel TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS replacement_cases (id INTEGER PRIMARY KEY AUTOINCREMENT, reference TEXT NOT NULL UNIQUE, firm TEXT NOT NULL, complaint_id INTEGER, retailer_ledger_name TEXT, status TEXT NOT NULL DEFAULT 'Requested', priority TEXT NOT NULL DEFAULT 'Normal', reason TEXT NOT NULL, tally_credit_note_reference TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS replacement_events (id INTEGER PRIMARY KEY AUTOINCREMENT, replacement_id INTEGER NOT NULL, event_type TEXT NOT NULL, from_status TEXT, to_status TEXT, note TEXT, actor_name TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS replacement_inventory (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, item_name TEXT NOT NULL, item_code TEXT, on_hand REAL NOT NULL DEFAULT 0, reserved REAL NOT NULL DEFAULT 0, min_level REAL NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(firm,item_name));
    CREATE TABLE IF NOT EXISTS replacement_inventory_movements (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, inventory_id INTEGER NOT NULL, replacement_id INTEGER, on_hand_delta REAL NOT NULL DEFAULT 0, reserved_delta REAL NOT NULL DEFAULT 0, reason TEXT NOT NULL, actor_name TEXT, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_replacement_inventory_scope ON replacement_inventory(firm,item_name);
    CREATE TABLE IF NOT EXISTS service_technicians (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, service_centre_id INTEGER, name TEXT NOT NULL, phone TEXT, areas_json TEXT NOT NULL DEFAULT '[]', skills_json TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(firm,name));
    CREATE TABLE IF NOT EXISTS service_centre_ledger_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, service_centre_id INTEGER NOT NULL, entry_type TEXT NOT NULL, amount REAL NOT NULL, reason TEXT NOT NULL, reference TEXT, actor_name TEXT, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_service_centre_ledger_scope ON service_centre_ledger_entries(firm,service_centre_id);
    CREATE TABLE IF NOT EXISTS warranty_outreach_log (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, complaint_id INTEGER NOT NULL, channel TEXT NOT NULL, outcome TEXT, note TEXT, actor_name TEXT, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_warranty_outreach_scope ON warranty_outreach_log(firm,complaint_id);
    CREATE TABLE IF NOT EXISTS service_visit_records (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, complaint_id INTEGER NOT NULL, technician_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'Scheduled', scheduled_at TEXT, started_at TEXT, completed_at TEXT, diagnosis TEXT, resolution_notes TEXT, customer_confirmation TEXT NOT NULL DEFAULT 'Pending', customer_rating INTEGER, revisit_at TEXT, created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_service_visits_scope ON service_visit_records(firm,technician_id,status,scheduled_at);
    CREATE TABLE IF NOT EXISTS replacement_bundles (id INTEGER PRIMARY KEY AUTOINCREMENT, reference TEXT NOT NULL UNIQUE, firm TEXT NOT NULL, replacement_id INTEGER NOT NULL, code TEXT NOT NULL, party_name TEXT, phone TEXT, holding_location TEXT NOT NULL DEFAULT 'WITH_PICKUP', transport_name TEXT, lr_number TEXT, priority TEXT NOT NULL DEFAULT 'Normal', status TEXT NOT NULL DEFAULT 'Picked', picked_at TEXT NOT NULL, received_at TEXT, received_by TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS replacement_bundle_events (id INTEGER PRIMARY KEY AUTOINCREMENT, bundle_id INTEGER NOT NULL, from_status TEXT, to_status TEXT NOT NULL, location TEXT, note TEXT, actor_name TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS replacement_bundle_items (id INTEGER PRIMARY KEY AUTOINCREMENT, bundle_id INTEGER NOT NULL, item_name TEXT NOT NULL, quantity REAL NOT NULL DEFAULT 1, remark TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS replacement_bundle_follow_ups (id INTEGER PRIMARY KEY AUTOINCREMENT, bundle_id INTEGER NOT NULL, note TEXT NOT NULL, next_at TEXT, actor_name TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS customer_operations_audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, module TEXT NOT NULL, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, note TEXT, author TEXT, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS service_spare_reservations (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, service_centre_id INTEGER NOT NULL, spare_id INTEGER NOT NULL, complaint_id INTEGER NOT NULL, quantity REAL NOT NULL, status TEXT NOT NULL DEFAULT 'Reserved', note TEXT, created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_service_spare_reservations_scope ON service_spare_reservations(firm,status,service_centre_id);
    CREATE TABLE IF NOT EXISTS service_spare_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, service_centre_id INTEGER NOT NULL, spare_id INTEGER NOT NULL, complaint_id INTEGER, quantity REAL NOT NULL, urgency TEXT NOT NULL DEFAULT 'Normal', status TEXT NOT NULL DEFAULT 'Requested', note TEXT, admin_note TEXT, dispatch_reference TEXT, requested_by TEXT, approved_by TEXT, dispatched_by TEXT, received_by TEXT, requested_at TEXT NOT NULL, approved_at TEXT, dispatched_at TEXT, received_at TEXT, rejected_at TEXT, cancelled_at TEXT, updated_at TEXT NOT NULL, idempotency_key TEXT, legacy_id TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_service_spare_requests_idempotency ON service_spare_requests(firm,idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_service_spare_requests_legacy ON service_spare_requests(firm,legacy_id) WHERE legacy_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_service_spare_requests_scope ON service_spare_requests(firm,service_centre_id,status,updated_at);
    CREATE TABLE IF NOT EXISTS service_spare_request_events (id INTEGER PRIMARY KEY AUTOINCREMENT, request_id INTEGER NOT NULL, from_status TEXT, to_status TEXT NOT NULL, note TEXT, actor_name TEXT, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_service_spare_request_events_request ON service_spare_request_events(request_id,created_at,id);
    CREATE TABLE IF NOT EXISTS service_legacy_identity_map (firm TEXT NOT NULL, entity_type TEXT NOT NULL, legacy_id TEXT NOT NULL, canonical_id INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(firm,entity_type,legacy_id));
    CREATE UNIQUE INDEX IF NOT EXISTS idx_service_legacy_identity_canonical ON service_legacy_identity_map(firm,entity_type,canonical_id);
    CREATE TABLE IF NOT EXISTS service_legacy_tombstones (firm TEXT NOT NULL, legacy_key TEXT NOT NULL, deleted_at TEXT, imported_at TEXT NOT NULL, PRIMARY KEY(firm,legacy_key));
    CREATE TABLE IF NOT EXISTS service_tag_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, complaint_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'SUBMITTED', reason TEXT, admin_remarks TEXT, has_photos INTEGER NOT NULL DEFAULT 0, requested_by TEXT, resolved_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(firm, complaint_id));
    CREATE TABLE IF NOT EXISTS service_replacement_tags (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, complaint_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'Pending', quantity REAL NOT NULL DEFAULT 1, reason TEXT, tag_fy TEXT, tag_seq INTEGER, requested_by TEXT, requested_at TEXT, decided_by TEXT, decided_at TEXT, decision_note TEXT, replacement_case_id INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(firm, complaint_id));
    CREATE UNIQUE INDEX IF NOT EXISTS idx_service_replacement_tags_no ON service_replacement_tags(firm, tag_fy, tag_seq) WHERE tag_seq IS NOT NULL;
    CREATE TABLE IF NOT EXISTS service_legacy_records (firm TEXT NOT NULL, collection_name TEXT NOT NULL, legacy_id TEXT NOT NULL, payload_json TEXT NOT NULL, payload_sha256 TEXT NOT NULL, imported_at TEXT NOT NULL, PRIMARY KEY(firm,collection_name,legacy_id));
    CREATE INDEX IF NOT EXISTS idx_service_legacy_records_scope ON service_legacy_records(firm,collection_name,legacy_id);
    CREATE INDEX IF NOT EXISTS idx_service_complaints_scope ON service_complaints(firm,status,updated_at);
    CREATE INDEX IF NOT EXISTS idx_replacement_cases_scope ON replacement_cases(firm,status,updated_at);
  `);
  addColumn(d,'service_centres','ledger_key','ledger_key TEXT'); addColumn(d,'service_centres','area_coverage_json',"area_coverage_json TEXT NOT NULL DEFAULT '[]'"); addColumn(d,'service_centres','notes','notes TEXT'); addColumn(d,'service_centres','created_by','created_by TEXT');
  addColumn(d,'service_centre_stock','reserved_quantity','reserved_quantity REAL NOT NULL DEFAULT 0'); addColumn(d,'service_centre_stock','defective_quantity','defective_quantity REAL NOT NULL DEFAULT 0'); addColumn(d,'service_centre_stock','used_quantity','used_quantity REAL NOT NULL DEFAULT 0'); addColumn(d,'service_stock_movements','movement_type',"movement_type TEXT NOT NULL DEFAULT 'adjustment'"); addColumn(d,'service_stock_movements','stock_bucket',"stock_bucket TEXT NOT NULL DEFAULT 'fresh'");
  addColumn(d,'service_spares','unit_value','unit_value REAL NOT NULL DEFAULT 0');
  if(!d.prepare('PRAGMA table_info(service_spare_reservations)').all().some((x)=>x.name==='stock_bucket')){addColumn(d,'service_spare_reservations','stock_bucket',"stock_bucket TEXT NOT NULL DEFAULT 'fresh'");d.prepare("UPDATE service_spare_reservations SET stock_bucket='used' WHERE status='Consumed' AND note='Used spare'").run();}
  addColumn(d,'service_complaints','technician_id','technician_id INTEGER');
  addColumn(d,'service_complaints','archived_at','archived_at TEXT');
  addColumn(d,'service_complaints','service_fee','service_fee REAL');
  addColumn(d,'service_complaints','company','company TEXT'); 
  addColumn(d,'service_complaints','warranty_card_number','warranty_card_number TEXT'); addColumn(d,'service_complaints','dealer_name','dealer_name TEXT'); addColumn(d,'service_complaints','pincode','pincode TEXT');
  addColumn(d,'service_complaints','shop_message','shop_message TEXT'); addColumn(d,'service_complaints','shop_reads_problem','shop_reads_problem INTEGER NOT NULL DEFAULT 0');
  addColumn(d,'service_complaints','sla_due_at','sla_due_at TEXT'); addColumn(d,'service_complaints','assigned_technician','assigned_technician TEXT'); addColumn(d,'service_complaints','closed_at','closed_at TEXT');
  addColumn(d,'service_complaints','service_product_id','service_product_id INTEGER'); addColumn(d,'service_complaints','legacy_reference','legacy_reference TEXT'); addColumn(d,'service_complaints','happy_code_hash','happy_code_hash TEXT'); addColumn(d,'service_complaints','happy_code_attempts','happy_code_attempts INTEGER NOT NULL DEFAULT 0'); addColumn(d,'service_complaints','happy_code_locked_until','happy_code_locked_until TEXT'); addColumn(d,'service_complaints','happy_code_verified_at','happy_code_verified_at TEXT'); addColumn(d,'service_complaints','completion_idempotency_key','completion_idempotency_key TEXT'); addColumn(d,'service_complaints','completion_note','completion_note TEXT'); addColumn(d,'service_complaints','completed_at','completed_at TEXT'); addColumn(d,'service_complaints','completed_by','completed_by TEXT');
  d.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_service_complaints_completion_key ON service_complaints(firm,completion_idempotency_key) WHERE completion_idempotency_key IS NOT NULL');
  addColumn(d,'service_centre_ledger_entries','source_type','source_type TEXT'); addColumn(d,'service_centre_ledger_entries','source_id','source_id TEXT'); addColumn(d,'service_centre_ledger_entries','idempotency_key','idempotency_key TEXT');
  d.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_service_centre_ledger_idempotency ON service_centre_ledger_entries(firm,idempotency_key) WHERE idempotency_key IS NOT NULL');
  addColumn(d,'service_complaints','address','address TEXT'); addColumn(d,'service_complaints','city','city TEXT'); addColumn(d,'service_complaints','area','area TEXT'); addColumn(d,'service_complaints','product_category','product_category TEXT'); addColumn(d,'service_complaints','model','model TEXT'); addColumn(d,'service_complaints','invoice_number','invoice_number TEXT'); addColumn(d,'service_complaints','purchase_date','purchase_date TEXT'); addColumn(d,'service_complaints','warranty_status','warranty_status TEXT'); addColumn(d,'service_complaints','suspected_issue','suspected_issue TEXT'); addColumn(d,'service_complaints','diagnosis_confidence','diagnosis_confidence REAL'); addColumn(d,'service_complaints','suggested_parts_json',"suggested_parts_json TEXT NOT NULL DEFAULT '[]'"); addColumn(d,'service_complaints','troubleshooting_json',"troubleshooting_json TEXT NOT NULL DEFAULT '[]'"); addColumn(d,'service_complaints','first_response_at','first_response_at TEXT'); addColumn(d,'service_complaints','assigned_at','assigned_at TEXT'); addColumn(d,'service_complaints','visit_scheduled_at','visit_scheduled_at TEXT'); addColumn(d,'service_complaints','work_started_at','work_started_at TEXT'); addColumn(d,'service_complaints','resolved_at','resolved_at TEXT'); addColumn(d,'service_complaints','customer_confirmed_at','customer_confirmed_at TEXT'); addColumn(d,'service_complaints','escalated_at','escalated_at TEXT'); addColumn(d,'service_complaints','assessment_updated_at','assessment_updated_at TEXT');
  addColumn(d,'replacement_bundles','code_verified_at','code_verified_at TEXT'); addColumn(d,'replacement_bundles','code_verified_by','code_verified_by TEXT');
  addColumn(d,'replacement_bundles','picked_by_name','picked_by_name TEXT'); addColumn(d,'replacement_bundles','picked_by_uid','picked_by_uid TEXT'); addColumn(d,'replacement_bundles','location_details','location_details TEXT'); addColumn(d,'replacement_bundles','extra_parties','extra_parties TEXT'); addColumn(d,'replacement_bundles','area','area TEXT');
  addColumn(d,'replacement_cases','requested_item_name','requested_item_name TEXT'); addColumn(d,'replacement_cases','requested_item_code','requested_item_code TEXT'); addColumn(d,'replacement_cases','serial_number','serial_number TEXT'); addColumn(d,'replacement_cases','approved_by','approved_by TEXT'); addColumn(d,'replacement_cases','approved_at','approved_at TEXT');
  addColumn(d,'replacement_cases','customer_name','customer_name TEXT'); addColumn(d,'replacement_cases','phone','phone TEXT'); addColumn(d,'replacement_cases','invoice_number','invoice_number TEXT'); addColumn(d,'replacement_cases','invoice_date','invoice_date TEXT'); addColumn(d,'replacement_cases','purchase_date','purchase_date TEXT'); addColumn(d,'replacement_cases','warranty_status','warranty_status TEXT'); addColumn(d,'replacement_cases','requested_quantity','requested_quantity REAL NOT NULL DEFAULT 1'); addColumn(d,'replacement_cases','approved_quantity','approved_quantity REAL'); addColumn(d,'replacement_cases','replacement_item_name','replacement_item_name TEXT'); addColumn(d,'replacement_cases','replacement_item_code','replacement_item_code TEXT'); addColumn(d,'replacement_cases','dispatch_reference','dispatch_reference TEXT'); addColumn(d,'replacement_cases','dispatched_at','dispatched_at TEXT'); addColumn(d,'replacement_cases','received_at','received_at TEXT'); addColumn(d,'replacement_cases','closure_note','closure_note TEXT'); addColumn(d,'replacement_cases','risk_flags_json',"risk_flags_json TEXT NOT NULL DEFAULT '[]'"); addColumn(d,'replacement_cases','review_required','review_required INTEGER NOT NULL DEFAULT 0'); addColumn(d,'replacement_cases','stock_inventory_id','stock_inventory_id INTEGER'); addColumn(d,'replacement_cases','stock_reserved_quantity','stock_reserved_quantity REAL NOT NULL DEFAULT 0'); addColumn(d,'replacement_cases','stock_consumed_quantity','stock_consumed_quantity REAL NOT NULL DEFAULT 0');
  addColumn(d,'replacement_bundle_items','uid','uid TEXT'); addColumn(d,'replacement_bundle_items','deleted_at','deleted_at TEXT');
  d.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_replacement_bundle_items_uid ON replacement_bundle_items(bundle_id,uid)');
  addColumn(d,'service_complaints','create_key','create_key TEXT'); addColumn(d,'service_complaints','fee_hold','fee_hold INTEGER NOT NULL DEFAULT 0'); addColumn(d,'service_complaints','created_by_id','created_by_id INTEGER');
  d.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_service_complaints_create_key ON service_complaints(firm,create_key) WHERE create_key IS NOT NULL');
  sameCodeInTwoCompanies(d);
  moveServiceFirm(d);
}
// All companies share one parcel book, and two of them may use the same CN number. Older data files refused that.
function sameCodeInTwoCompanies(d) {
  const old = d.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='replacement_bundles'").get()?.sql || '';
  const rule = /,\s*UNIQUE\s*\(\s*firm\s*,\s*code\s*\)/i;
  if (rule.test(old)) d.transaction(() => {
    const extra = d.prepare("SELECT sql FROM sqlite_master WHERE tbl_name='replacement_bundles' AND type IN ('index','trigger') AND sql IS NOT NULL").all();
    const before = d.prepare('SELECT count(*) n FROM replacement_bundles').get().n;
    const last = d.prepare("SELECT seq FROM sqlite_sequence WHERE name='replacement_bundles'").get()?.seq || 0;
    d.exec(old.replace(rule, '').replace(/replacement_bundles["'\]]?/, (name) => name.replace('replacement_bundles', 'replacement_bundles_new')));
    d.exec('INSERT INTO replacement_bundles_new SELECT * FROM replacement_bundles');
    if (d.prepare('SELECT count(*) n FROM replacement_bundles_new').get().n !== before) throw new Error('The parcel list could not be copied.');
    d.exec('DROP TABLE replacement_bundles; ALTER TABLE replacement_bundles_new RENAME TO replacement_bundles');
    d.prepare("UPDATE sqlite_sequence SET seq=max(seq,?) WHERE name='replacement_bundles'").run(last);
    for (const x of extra) d.exec(x.sql);
  })();
  d.exec('CREATE INDEX IF NOT EXISTS idx_replacement_bundles_code ON replacement_bundles(firm,code)');
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }
function audit(firm,module,action,type,id,author,note=null){ db().prepare('INSERT INTO customer_operations_audit_log (firm,module,action,entity_type,entity_id,note,author,created_at) VALUES (?,?,?,?,?,?,?,?)').run(firm,module,action,type,String(id),note,clean(author)||null,now()); }
function find(table,id){ return db().prepare(`SELECT * FROM ${table} WHERE id=?`).get(Number(id)) || null; }
function recommendedCentres(firm,{productName='',city='',area=''}){const rows=db().prepare("SELECT c.*,count(DISTINCT CASE WHEN co.status NOT IN ('Closed','Cancelled','Rejected') THEN co.id END) open_jobs,group_concat(DISTINCT p.item_name) supported_products FROM service_centres c LEFT JOIN service_centre_products p ON p.service_centre_id=c.id AND p.active=1 LEFT JOIN service_complaints co ON co.service_centre_id=c.id WHERE c.firm=? AND c.active=1 GROUP BY c.id").all(firm);const product=clean(productName).toLowerCase(),place=(clean(area)+' '+clean(city)).toLowerCase();return rows.map((row)=>{const coverage=JSON.parse(row.area_coverage_json||'[]').map((value)=>clean(value).toLowerCase());const supports=String(row.supported_products||'').toLowerCase();const productScore=product&&(supports.includes(product)||product.includes(supports))?100:0;const coverageScore=coverage.some((value)=>value&&place.includes(value))?40:0;const cityScore=clean(city)&&clean(row.city).toLowerCase()===clean(city).toLowerCase()?20:0;return {...row,score:productScore+coverageScore+cityScore-Math.min(30,Number(row.open_jobs||0)*3)};}).filter((row)=>!product||row.score>0).sort((a,b)=>b.score-a.score);}
function ref(prefix,table){
  const d=db(),stem=`${prefix}-${new Date().getFullYear()}-`;
  const highest=Number(d.prepare(`SELECT max(CAST(substr(reference,?) AS INTEGER)) n FROM ${table} WHERE reference LIKE ?`).get(stem.length+1,stem+'%')?.n||0);
  const taken=d.prepare(`SELECT 1 FROM ${table} WHERE reference=?`);
  let next=Math.max(highest,Number(d.prepare(`SELECT count(*) count FROM ${table}`).get().count))+1;
  while(taken.get(stem+String(next).padStart(5,'0')))next+=1;
  return stem+String(next).padStart(5,'0');
}
export function initialize(){ db(); return {ok:true}; }
export function nextReference(prefix,table){ if(!['replacement_cases','replacement_bundles','service_complaints'].includes(table)) throw new Error('Unknown reference table'); return ref(prefix,table); }
export function complaintStageCounts(firm,{centreId=null}={}){const f=firmOf(firm),n={notSent:0,atCentre:0,toClose:0,closed:0,stopped:0,open:0,all:0};const rows=centreId==null?db().prepare('SELECT status,count(*) n FROM service_complaints WHERE firm=? AND archived_at IS NULL GROUP BY status').all(f):db().prepare('SELECT status,count(*) n FROM service_complaints WHERE firm=? AND archived_at IS NULL AND service_centre_id=? GROUP BY status').all(f,Number(centreId));for(const r of rows){n[stageOf(r.status)]+=r.n;n.all+=r.n;}n.open=n.notSent+n.atCentre+n.toClose;return n;}
export function overview(firm,{complaintIds=null,replacementIds=null}={}){
  const f=firmOf(firm),d=db(),dayStart=new Date(`${indiaIsoDate()}T00:00:00+05:30`).toISOString();
  const jobs=d.prepare('SELECT id,status,created_at,completed_at,closed_at,archived_at FROM service_complaints WHERE firm=?').all(f).filter((r)=>!complaintIds||complaintIds.has(Number(r.id)));
  const stages={notSent:0,atCentre:0,toClose:0,closed:0,stopped:0,open:0,all:0};
  for(const r of jobs)if(!r.archived_at){stages[stageOf(r.status)]+=1;stages.all+=1;}
  stages.open=stages.notSent+stages.atCentre+stages.toClose;
  const spares=d.prepare("SELECT complaint_id FROM service_spare_requests WHERE firm=? AND status IN ('Requested','Approved','Dispatched')").all(f);
  const cases=d.prepare('SELECT id,status FROM replacement_cases WHERE firm=?').all(f).filter((r)=>!replacementIds||replacementIds.has(Number(r.id)));
  const done=finishedReplacements(cases,d.prepare('SELECT replacement_id,status FROM replacement_bundles WHERE firm=?').all(f));
  return{
    serviceCentres:d.prepare('SELECT count(*) count FROM service_centres WHERE firm=? AND active=1').get(f).count,
    stages,openComplaints:stages.open,pendingComplaints:stages.atCentre,
    waitingForSpare:jobs.filter((r)=>['Spare Required','Awaiting spare'].includes(r.status)).length,
    late:jobs.filter((r)=>!r.archived_at&&isLateComplaint(r.status,r.created_at)).length,
    completedToday:jobs.filter((r)=>r.status==='Closed'&&(r.completed_at||r.closed_at||'')>=dayStart).length,
    openSpareRequests:spares.filter((r)=>!complaintIds||complaintIds.has(Number(r.complaint_id))).length,
    replacements:cases.length-done.size,
  };
}
export function createServiceCentre(i){ const firm=firmOf(i.firm),ledger=clean(i.ledgerName),key=clean(i.ledgerKey);if(!ledger||!key)return{ok:false,error:'Select an existing Tally ledger.'};const bad=centreInputError(i);if(bad)return{ok:false,error:bad};const t=now();try{const r=db().prepare('INSERT INTO service_centres (firm,ledger_name,ledger_key,contact_name,phone,email,address,city,area_coverage_json,notes,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(firm,ledger,key,clean(i.contactName)||null,clean(i.phone)||null,clean(i.email)||null,clean(i.address)||null,clean(i.city)||null,JSON.stringify(Array.isArray(i.areaCoverage)?i.areaCoverage.map(clean).filter(Boolean):[]),clean(i.notes)||null,clean(i.author)||null,t,t);audit(firm,'Service Centre','Created service centre','service_centre',r.lastInsertRowid,i.author,ledger);return{ok:true,id:Number(r.lastInsertRowid)}}catch{return{ok:false,error:'That ledger is already linked as a service centre.'}} }
export function listServiceCentres(firm){const f=firmOf(firm);return{rows:db().prepare(`SELECT c.*,count(DISTINCT p.id) product_count,count(DISTINCT CASE WHEN co.status NOT IN ('Closed','Cancelled','Rejected') THEN co.id END) open_complaint_count,count(DISTINCT CASE WHEN co.status IN ('Resolved','Customer Confirmation Pending') THEN co.id END) to_close_count,count(DISTINCT CASE WHEN co.status NOT IN ('New','Verification Pending','Resolved','Customer Confirmation Pending','Closed','Cancelled','Rejected') THEN co.id END) to_do_count,round(max(CASE WHEN co.status NOT IN ('Closed','Cancelled','Rejected') THEN (julianday('now')-julianday(co.created_at))*24 END),1) oldest_open_hours FROM service_centres c LEFT JOIN service_centre_products p ON p.service_centre_id=c.id AND p.active=1 LEFT JOIN service_complaints co ON co.service_centre_id=c.id WHERE c.firm=? GROUP BY c.id ORDER BY c.active DESC,c.ledger_name`).all(f).map(x=>({...x,area_coverage:JSON.parse(x.area_coverage_json||'[]')}))};}
export function recommendServiceCentres(firm,criteria={}){const f=firmOf(firm);return{rows:recommendedCentres(f,criteria).slice(0,10).map((row)=>({...row,area_coverage:JSON.parse(row.area_coverage_json||'[]')}))};}
export function listTechnicians(firm){const f=firmOf(firm);const sql="SELECT t.*,c.ledger_name service_centre_name,count(co.id) open_jobs FROM service_technicians t LEFT JOIN service_centres c ON c.id=t.service_centre_id LEFT JOIN service_complaints co ON co.technician_id=t.id AND co.status NOT IN ('Closed','Cancelled','Rejected') WHERE t.firm=? GROUP BY t.id ORDER BY t.active DESC,t.name";return{rows:db().prepare(sql).all(f).map((row)=>({...row,areas:JSON.parse(row.areas_json||'[]'),skills:JSON.parse(row.skills_json||'[]')}))};}
export function postServiceCentreLedgerEntry(i){const firm=firmOf(i.firm),centre=find('service_centres',i.serviceCentreId),type=clean(i.entryType).toLowerCase(),amount=Number(i.amount);if(!centre||centre.firm!==firm)return{ok:false,error:'Service centre not found.'};if(!['debit','credit'].includes(type))return{ok:false,error:'entryType must be debit or credit.'};if(!Number.isFinite(amount)||amount<=0)return{ok:false,error:'Provide a positive amount.'};if(amount>MAX_LEDGER_AMOUNT)return{ok:false,error:'The amount is too big. The most is ₹1,00,00,000.'};if(Math.abs(amount*100-Math.round(amount*100))>1e-6)return{ok:false,error:'Write the amount in rupees and paise.'};const reason=clean(i.reason);if(!reason)return{ok:false,error:'Provide a reason.'};const long=tooLong(i,[['reason','The reason',300],['reference','The reference',120]]);if(long)return{ok:false,error:long};const key=clean(i.idempotencyKey).slice(0,120)||null;if(key){const old=db().prepare('SELECT id FROM service_centre_ledger_entries WHERE firm=? AND idempotency_key=?').get(firm,'manual:'+key);if(old)return{ok:true,id:Number(old.id),duplicate:true};}const t=now(),r=db().prepare('INSERT INTO service_centre_ledger_entries (firm,service_centre_id,entry_type,amount,reason,reference,actor_name,created_at,idempotency_key) VALUES (?,?,?,?,?,?,?,?,?)').run(firm,centre.id,type,amount,reason,clean(i.reference)||null,clean(i.author)||null,t,key?'manual:'+key:null);audit(firm,'Service Centre Ledger',(type==='debit'?'Debit':'Credit')+' posted','service_centre_ledger_entry',r.lastInsertRowid,i.author,reason);return{ok:true,id:Number(r.lastInsertRowid)};}
export const MAX_LEDGER_AMOUNT=10000000;
/** Undo one entry with an opposite entry. Both stay in the account, and an entry can be undone once. */
export function reverseServiceCentreLedgerEntry(i){
  const firm=firmOf(i.firm),d=db(),entry=find('service_centre_ledger_entries',i.entryId),reason=clean(i.reason).slice(0,300);
  if(!entry||entry.firm!==firm||Number(entry.service_centre_id)!==Number(i.serviceCentreId))return{ok:false,error:'Account entry not found.'};
  if(entry.source_type==='reversal')return{ok:false,error:'This entry already undoes another one.'};
  if(!reason)return{ok:false,error:'Write why this entry is undone.'};
  const key='reverse:'+entry.id;
  if(d.prepare('SELECT 1 FROM service_centre_ledger_entries WHERE firm=? AND idempotency_key=?').get(firm,key))return{ok:false,error:'This entry is already undone.'};
  const r=d.prepare("INSERT INTO service_centre_ledger_entries (firm,service_centre_id,entry_type,amount,reason,reference,actor_name,created_at,source_type,source_id,idempotency_key) VALUES (?,?,?,?,?,?,?,?,'reversal',?,?)").run(firm,entry.service_centre_id,entry.entry_type==='credit'?'debit':'credit',entry.amount,'Undone: '+entry.reason+' ('+reason+')',entry.reference,clean(i.author)||null,now(),String(entry.id),key);
  audit(firm,'Service Centre Ledger','Entry undone','service_centre_ledger_entry',entry.id,i.author,reason);
  return{ok:true,id:Number(r.lastInsertRowid)};
}
export function listServiceCentreLedger(firm,serviceCentreId){const f=firmOf(firm),centre=find('service_centres',serviceCentreId);if(!centre||centre.firm!==f)return{rows:[],balance:0};const rows=db().prepare('SELECT * FROM service_centre_ledger_entries WHERE firm=? AND service_centre_id=? ORDER BY created_at DESC,id DESC').all(f,centre.id);const balance=db().prepare("SELECT COALESCE(SUM(CASE WHEN entry_type='credit' THEN amount ELSE -amount END),0) balance FROM service_centre_ledger_entries WHERE firm=? AND service_centre_id=?").get(f,centre.id).balance;return{rows,balance};}
export function listServiceCentreLedgerSummary(firm){const f=firmOf(firm);return{rows:db().prepare("SELECT c.id service_centre_id,c.ledger_name,COALESCE(SUM(CASE WHEN l.entry_type='credit' THEN l.amount ELSE -l.amount END),0) balance FROM service_centres c LEFT JOIN service_centre_ledger_entries l ON l.service_centre_id=c.id AND l.firm=c.firm WHERE c.firm=? GROUP BY c.id ORDER BY balance DESC").all(f)};}

const WARRANTY_BUCKET_DAYS = { critical: 30, approaching: 90, forward: 180 };
function warrantyBucket(daysToExpiry){if(daysToExpiry<0)return'expired';if(daysToExpiry<=WARRANTY_BUCKET_DAYS.critical)return'critical';if(daysToExpiry<=WARRANTY_BUCKET_DAYS.approaching)return'approaching';if(daysToExpiry<=WARRANTY_BUCKET_DAYS.forward)return'forward';return'safe';}
export function listWarrantyExpiryOutreach(firm){const f=firmOf(firm);const rows=db().prepare(`SELECT co.id complaint_id,coalesce(nullif(co.legacy_reference,''),co.reference) reference,co.customer_name,co.phone,co.product_name,co.model,co.purchase_date,sp.warranty_months,date(co.purchase_date,'+'||sp.warranty_months||' months') expiry_date,CAST(julianday(date(co.purchase_date,'+'||sp.warranty_months||' months'))-julianday('now') AS INTEGER) days_to_expiry FROM service_complaints co JOIN service_products sp ON sp.firm=co.firm AND lower(sp.item_name)=lower(co.product_name) AND sp.active=1 WHERE co.firm=? AND co.purchase_date IS NOT NULL AND co.purchase_date!='' AND sp.warranty_months>0 AND date(co.purchase_date,'+'||sp.warranty_months||' months') IS NOT NULL ORDER BY days_to_expiry ASC`).all(f);return{rows:rows.map((row)=>({...row,bucket:warrantyBucket(row.days_to_expiry)}))};}
export function recordWarrantyOutreach(i){const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId),channel=clean(i.channel).toLowerCase();if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};if(!['call','sms'].includes(channel))return{ok:false,error:'channel must be call or sms.'};const t=now(),r=db().prepare('INSERT INTO warranty_outreach_log (firm,complaint_id,channel,outcome,note,actor_name,created_at) VALUES (?,?,?,?,?,?,?)').run(firm,complaint.id,channel,clean(i.outcome)||null,clean(i.note)||null,clean(i.author)||null,t);audit(firm,'Warranty Outreach','Logged '+channel+' outreach','warranty_outreach',r.lastInsertRowid,i.author,complaint.reference);return{ok:true,id:Number(r.lastInsertRowid)};}
export function listWarrantyOutreachLog(firm,complaintId){const f=firmOf(firm);if(complaintId){const complaint=find('service_complaints',complaintId);if(!complaint||complaint.firm!==f)return{rows:[]};return{rows:db().prepare('SELECT * FROM warranty_outreach_log WHERE complaint_id=? ORDER BY created_at DESC').all(complaint.id)};}return{rows:db().prepare(`SELECT wl.*,coalesce(nullif(co.legacy_reference,''),co.reference) complaint_reference FROM warranty_outreach_log wl JOIN service_complaints co ON co.id=wl.complaint_id WHERE wl.firm=? ORDER BY wl.created_at DESC`).all(f)};}

export function createTechnician(i){const firm=firmOf(i.firm),name=clean(i.name),centre=i.serviceCentreId?find('service_centres',i.serviceCentreId):null;if(!name)return{ok:false,error:'Technician name is required.'};if(name.length>120)return{ok:false,error:'The name is too long. Keep it under 120 letters.'};if(badPhone(i.phone))return{ok:false,error:'The phone number must have 10 digits.'};if(centre&&centre.firm!==firm)return{ok:false,error:'Service centre is not in this firm.'};const t=now();try{const r=db().prepare('INSERT INTO service_technicians (firm,service_centre_id,name,phone,areas_json,skills_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').run(firm,centre?.id||null,name,clean(i.phone)||null,JSON.stringify(Array.isArray(i.areas)?i.areas.map(clean).filter(Boolean):[]),JSON.stringify(Array.isArray(i.skills)?i.skills.map(clean).filter(Boolean):[]),t,t);audit(firm,'Technicians','Created technician','service_technician',r.lastInsertRowid,i.author,name);return{ok:true,id:Number(r.lastInsertRowid)};}catch{return{ok:false,error:'That technician already exists in this firm.'};}}
export function assignComplaintTechnician(i){const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId),technician=find('service_technicians',i.technicianId);if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};if(!technician||technician.firm!==firm||!technician.active)return{ok:false,error:'Active technician not found.'};if(!complaintNext[complaint.status]?.includes('Technician Assigned')&&complaint.status!=='Technician Assigned')return{ok:false,error:'Complaint is not ready for technician assignment.'};if(!complaint.service_centre_id&&!technician.service_centre_id)return{ok:false,error:'Choose the service centre first (Send to a centre).'};if(complaint.service_centre_id&&technician.service_centre_id&&Number(complaint.service_centre_id)!==Number(technician.service_centre_id))return{ok:false,error:technician.name+' works for another service centre. Choose a technician of '+(find('service_centres',complaint.service_centre_id)?.ledger_name||'this centre')+'.'};const t=now(),d=db();d.transaction(()=>{if(!complaint.service_centre_id)releaseReservations(d,complaint,i.author,t,technician.service_centre_id);if(complaint.technician_id&&Number(complaint.technician_id)!==Number(technician.id))endOpenVisits(d,complaint,i.author,t);d.prepare('UPDATE service_complaints SET service_centre_id=coalesce(service_centre_id,?),technician_id=?,assigned_technician=?,status=?,first_response_at=coalesce(first_response_at,?),assigned_at=coalesce(assigned_at,?),updated_at=? WHERE id=?').run(technician.service_centre_id||null,technician.id,technician.name,'Technician Assigned',t,t,t,complaint.id);d.prepare('INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?,?)').run(complaint.id,'technician_assigned',complaint.status,'Technician Assigned',clean(i.note)||null,clean(i.author)||null,'staff',t);audit(firm,'Technicians','Assigned technician','complaint',complaint.id,i.author,technician.name);})();try{if(complaint.retailer_ledger_name)addActivity(firm,complaint.retailer_ledger_name,{module:'Service',action:'Technician assigned',status:'Technician Assigned',note:technician.name,author:i.author});}catch{}return{ok:true};}
export function listServiceVisits(firm){const f=firmOf(firm);return{rows:db().prepare("SELECT v.*,coalesce(nullif(c.legacy_reference,''),c.reference) complaint_reference,c.status complaint_status,c.customer_name,c.product_name,t.name technician_name,sc.ledger_name service_centre_name FROM service_visit_records v JOIN service_complaints c ON c.id=v.complaint_id JOIN service_technicians t ON t.id=v.technician_id LEFT JOIN service_centres sc ON sc.id=c.service_centre_id WHERE v.firm=? ORDER BY coalesce(v.scheduled_at,v.created_at) DESC").all(f)};}
export function createServiceVisit(i){const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId),technician=find('service_technicians',i.technicianId);if(!complaint||complaint.firm!==firm||!technician||technician.firm!==firm)return{ok:false,error:'Complaint or technician not found.'};if(Number(complaint.technician_id)!==Number(technician.id))return{ok:false,error:'Assign this technician to the complaint before scheduling a visit.'};if(['Closed','Rejected','Cancelled'].includes(complaint.status))return{ok:false,error:'Cannot schedule a visit for a final complaint.'};const scheduled=clean(i.scheduledAt),t=now();if(!scheduled)return{ok:false,error:'Visit schedule time is required.'};const badTime=visitTimeError(scheduled,i.anyPastTime)||sameTimeVisit(complaint.id,scheduled);if(badTime)return{ok:false,error:badTime};const d=db(),r=d.transaction(()=>{const x=d.prepare("INSERT INTO service_visit_records (firm,complaint_id,technician_id,status,scheduled_at,created_by,created_at,updated_at) VALUES (?,?,?,'Scheduled',?,?,?,?)").run(firm,complaint.id,technician.id,scheduled,clean(i.author)||null,t,t);if(complaintNext[complaint.status]?.includes('Visit scheduled')){d.prepare("UPDATE service_complaints SET status='Visit scheduled',visit_scheduled_at=?,first_response_at=coalesce(first_response_at,?),updated_at=? WHERE id=?").run(scheduled,t,t,complaint.id);d.prepare("INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,'status_changed',?,'Visit scheduled',?,?,'staff',?)").run(complaint.id,complaint.status,'Visit by '+technician.name+(clean(i.note)?': '+clean(i.note).slice(0,1000):''),clean(i.author)||null,t);}audit(firm,'Technicians','Scheduled service visit','service_visit',x.lastInsertRowid,i.author,complaint.reference);return x;})();return{ok:true,id:Number(r.lastInsertRowid)};}
/** One job does not get two visits at the same time. */
function sameTimeVisit(complaintId,v,exceptId=0){const at=Date.parse(realTime(v)||'');return db().prepare(`SELECT id,scheduled_at FROM service_visit_records WHERE complaint_id=? AND id<>? AND status IN ${OPEN_VISIT}`).all(complaintId,exceptId).some((x)=>Date.parse(x.scheduled_at)===at)?'This job already has a visit at that time.':null;}
/** A visit is planned for a real time: not more than a day ago and not more than a year away. */
function visitTimeError(v,anyPast=false){const at=realTime(v);if(!at)return'Pick a real date and time for the visit.';const ms=Date.parse(at);if(ms>Date.now()+366*86400000)return'The visit is more than a year away. Check the date.';if(!anyPast&&ms<Date.now()-86400000)return'The visit time is in the past. Check the date.';return null;}
export function updateServiceVisit(i){const firm=firmOf(i.firm),visit=find('service_visit_records',i.visitId),status=clean(i.status);if(!visit||visit.firm!==firm)return{ok:false,error:'Service visit not found.'};const allowed={Scheduled:['Started','Cancelled'],Started:['Completed','Revisit Required','Cancelled'],'Revisit Required':['Scheduled','Started','Cancelled'],Completed:[],Cancelled:[]};if(!allowed[visit.status]?.includes(status))return{ok:false,error:'Invalid service visit status change.'};const ended=find('service_complaints',visit.complaint_id)?.status;if(FINAL.includes(ended)&&status!=='Cancelled')return{ok:false,error:'This complaint is already '+ended.toLowerCase()+'. The visit can only be cancelled.'};if(status==='Scheduled'){const twice=sameTimeVisit(visit.complaint_id,clean(i.scheduledAt)||visit.revisit_at||visit.scheduled_at,visit.id);if(twice)return{ok:false,error:twice};}for(const v of [status==='Scheduled'?i.scheduledAt:null,status==='Revisit Required'?i.revisitAt:null]){const bad=clean(v)&&visitTimeError(v,i.anyPastTime);if(bad)return{ok:false,error:bad};}const complaint=find('service_complaints',visit.complaint_id),t=now(),scheduled=status==='Scheduled'?(clean(i.scheduledAt)||visit.revisit_at||visit.scheduled_at):visit.scheduled_at,started=status==='Started'?t:visit.started_at,completed=status==='Completed'?t:visit.completed_at,revisit=status==='Revisit Required'?clean(i.revisitAt)||null:visit.revisit_at,d=db();d.transaction(()=>{d.prepare('UPDATE service_visit_records SET status=?,scheduled_at=?,started_at=?,completed_at=?,diagnosis=?,resolution_notes=?,revisit_at=?,updated_at=? WHERE id=?').run(status,scheduled,started,completed,clean(i.diagnosis)||visit.diagnosis,clean(i.resolutionNotes)||visit.resolution_notes,revisit,t,visit.id);let complaintStatus=complaint.status;if(status==='Started'&&complaintNext[complaint.status]?.includes('In progress'))complaintStatus='In progress';if(status==='Completed'&&complaintNext[complaint.status]?.includes('Customer Confirmation Pending'))complaintStatus='Customer Confirmation Pending';if(status==='Revisit Required'&&complaint.status==='Customer Confirmation Pending')complaintStatus='In progress';if(complaintStatus!==complaint.status){d.prepare('UPDATE service_complaints SET status=?,first_response_at=coalesce(first_response_at,?),work_started_at=coalesce(work_started_at,?),resolved_at=?,updated_at=? WHERE id=?').run(complaintStatus,t,status==='Started'?t:complaint.work_started_at,status==='Completed'?t:complaint.resolved_at,t,complaint.id);d.prepare('INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?,?)').run(complaint.id,'visit_status',complaint.status,complaintStatus,clean(i.resolutionNotes)||clean(i.diagnosis)||status,clean(i.author)||null,'technician',t);}audit(firm,'Technicians','Visit status: '+status,'service_visit',visit.id,i.author,clean(i.resolutionNotes)||null);})();return{ok:true,status};}
export function confirmServiceVisit(i){const firm=firmOf(i.firm),visit=find('service_visit_records',i.visitId),confirmation=clean(i.confirmation);if(!visit||visit.firm!==firm)return{ok:false,error:'Service visit not found.'};if(visit.status!=='Completed')return{ok:false,error:'Only a completed visit can be confirmed.'};if(!['Confirmed','Issue remains'].includes(confirmation))return{ok:false,error:'Choose Confirmed or Issue remains.'};const rating=i.rating==null||i.rating===''?null:Math.max(1,Math.min(5,Number(i.rating))),complaint=find('service_complaints',visit.complaint_id),t=now(),next=confirmation==='Confirmed'?'Closed':'In progress',d=db();if(!complaintNext[complaint.status]?.includes(next))return{ok:false,error:'Complaint is not ready for customer confirmation.'};if(next==='Closed'&&i.byAdmin!==true){const code=checkHappyCode(d,firm,complaint,i.happyCode,i.author,'staff');if(!code.ok)return{...code,error:clean(i.happyCode)?code.error:'Type the customer’s Happy Code to close this job, or ask an admin to close it.'};}const noCode=next==='Closed'&&i.byAdmin===true;if(noCode&&!clean(i.note))return{ok:false,error:'Write why it is closed without the Happy Code.'};d.transaction(()=>{if(next==='Closed'){releaseReservations(d,complaint,i.author,t);endOpenVisits(d,complaint,i.author,t,true);payCentreServiceFee(d,firm,complaint,i.author,t);}d.prepare('UPDATE service_visit_records SET customer_confirmation=?,customer_rating=?,updated_at=? WHERE id=?').run(confirmation,Number.isFinite(rating)?rating:null,t,visit.id);d.prepare('UPDATE service_complaints SET status=?,customer_confirmed_at=?,closed_at=?,updated_at=? WHERE id=?').run(next,t,next==='Closed'?t:complaint.closed_at,t,complaint.id);d.prepare('INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?,?)').run(complaint.id,'customer_confirmation',complaint.status,next,noCode?'Closed without the Happy Code: '+clean(i.note).slice(0,1000):clean(i.note)||confirmation,clean(i.author)||null,'staff',t);audit(firm,'Technicians','Customer confirmation: '+confirmation,'service_visit',visit.id,i.author,clean(i.note)||null);})();try{if(complaint.retailer_ledger_name)addActivity(firm,complaint.retailer_ledger_name,{module:'Service',action:'Customer confirmation: '+confirmation,status:next,note:clean(i.note)||null,author:i.author});}catch{}return{ok:true,status:next};}
export function addServiceCentreProduct(i){const firm=firmOf(i.firm),centre=find('service_centres',i.serviceCentreId),name=clean(i.itemName);if(!centre||centre.firm!==firm)return{ok:false,error:'Service centre not found.'};if(!name)return{ok:false,error:'Choose a product.'};try{const t=now(),r=db().prepare('INSERT INTO service_centre_products (service_centre_id,item_name,item_code,created_at,updated_at) VALUES (?,?,?,?,?)').run(centre.id,name,clean(i.itemCode)||null,t,t);audit(firm,'Service Centre','Linked product','service_centre_product',r.lastInsertRowid,i.author,name);return{ok:true,id:Number(r.lastInsertRowid)}}catch{return{ok:false,error:'Product is already linked.'}}}
export function updateServiceCentre(i){const firm=firmOf(i.firm),centre=find('service_centres',i.serviceCentreId);if(!centre||centre.firm!==firm)return{ok:false,error:'Service centre not found.'};const bad=centreInputError(i);if(bad)return{ok:false,error:bad};
  const has=(k)=>Object.prototype.hasOwnProperty.call(i,k);const v=(k,old)=>has(k)?(clean(i[k])||null):old;
  const areas=has('areaCoverage')?JSON.stringify((Array.isArray(i.areaCoverage)?i.areaCoverage:String(i.areaCoverage||'').split(',')).map(clean).filter(Boolean)):centre.area_coverage_json;
  const active=has('active')?(i.active?1:0):centre.active;
  db().prepare('UPDATE service_centres SET contact_name=?,phone=?,email=?,address=?,city=?,area_coverage_json=?,notes=?,active=?,updated_at=? WHERE id=?').run(v('contactName',centre.contact_name),v('phone',centre.phone),v('email',centre.email),v('address',centre.address),v('city',centre.city),areas,v('notes',centre.notes),active,now(),centre.id);
  audit(firm,'Service Centre','Edited service centre','service_centre',centre.id,i.author,centre.ledger_name);return{ok:true};}
export function listServiceCentreProducts(firm,serviceCentreId){const f=firmOf(firm),centre=find('service_centres',serviceCentreId);if(!centre||centre.firm!==f)return{rows:[]};return{rows:db().prepare('SELECT id,item_name,item_code,created_at FROM service_centre_products WHERE service_centre_id=? AND active=1 ORDER BY item_name').all(centre.id)};}
export function removeServiceCentreProduct(i){const firm=firmOf(i.firm),centre=find('service_centres',i.serviceCentreId);if(!centre||centre.firm!==firm)return{ok:false,error:'Service centre not found.'};const r=db().prepare('UPDATE service_centre_products SET active=0,updated_at=? WHERE id=? AND service_centre_id=? AND active=1').run(now(),Number(i.productLinkId),centre.id);if(!r.changes)return{ok:false,error:'That product is not linked to this centre.'};audit(firm,'Service Centre','Removed service product','service_centre',centre.id,i.author,centre.ledger_name);return{ok:true};}
export function listServiceProducts(firm){const f=firmOf(firm);return{rows:db().prepare("SELECT p.*,count(DISTINCT ps.spare_id) spare_count,count(DISTINCT cp.service_centre_id) centre_count FROM service_products p LEFT JOIN service_product_spares ps ON ps.product_id=p.id LEFT JOIN service_centre_products cp ON cp.item_code=p.tally_item_code AND cp.active=1 WHERE p.firm=? GROUP BY p.id ORDER BY p.active DESC,p.item_name").all(f)};}
export function upsertServiceProduct(i){const firm=firmOf(i.firm),code=clean(i.itemCode).toLowerCase(),name=clean(i.itemName),months=Math.max(0,Math.round(Number(i.warrantyMonths)||0)),t=now();if(!code||!name)return{ok:false,error:hasOwnBrand()?'Choose a '+ownBrandName()+' product from Tally.':'Choose a product from Tally.'};if(months>240)return{ok:false,error:'The warranty is too long. The most is 240 months.'};const old=db().prepare('SELECT * FROM service_products WHERE firm=? AND tally_item_code=?').get(firm,code);if(old){db().prepare('UPDATE service_products SET item_name=?,category=?,model=?,warranty_months=?,warranty_exclusions=?,active=1,updated_at=? WHERE id=?').run(name,clean(i.category)||null,clean(i.model)||null,months,clean(i.warrantyExclusions)||null,t,old.id);return{ok:true,id:old.id};}const r=db().prepare('INSERT INTO service_products (firm,tally_item_code,item_name,category,model,warranty_months,warranty_exclusions,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(firm,code,name,clean(i.category)||null,clean(i.model)||null,months,clean(i.warrantyExclusions)||null,t,t);audit(firm,'Service catalogue','Created service product','service_product',r.lastInsertRowid,i.author,name);return{ok:true,id:Number(r.lastInsertRowid)};}
export function linkServiceProductSpare(i){const firm=firmOf(i.firm),product=find('service_products',i.productId),spare=find('service_spares',i.spareId);if(!product||product.firm!==firm||!spare||spare.firm!==firm)return{ok:false,error:'Product or spare does not belong to this firm.'};db().prepare('INSERT OR IGNORE INTO service_product_spares (product_id,spare_id,created_at) VALUES (?,?,?)').run(product.id,spare.id,now());audit(firm,'Service catalogue','Linked compatible spare','service_product',product.id,i.author,spare.item_name);return{ok:true};}
export function listServiceProductSpares(firm,productId){const f=firmOf(firm),product=find('service_products',productId);if(!product||product.firm!==f)return{ok:false,error:'Service product not found.',rows:[]};return{ok:true,rows:db().prepare('SELECT s.* FROM service_product_spares ps JOIN service_spares s ON s.id=ps.spare_id WHERE ps.product_id=? ORDER BY s.item_name').all(product.id)};}
export function listWarehouseStock(firm){const f=firmOf(firm);return{rows:db().prepare("SELECT w.*,s.item_name,s.item_code,s.category,s.min_level,coalesce(sum(cs.quantity),0) centre_quantity FROM service_warehouse_stock w JOIN service_spares s ON s.id=w.spare_id LEFT JOIN service_centre_stock cs ON cs.spare_id=s.id WHERE w.firm=? GROUP BY w.id ORDER BY w.godown_name,s.item_name").all(f)};}
export function adjustWarehouseStock(i){const firm=firmOf(i.firm),spare=find('service_spares',i.spareId),delta=Number(i.quantityDelta),godown=clean(i.godownName)||'Central godown';if(!spare||spare.firm!==firm)return{ok:false,error:'Spare not found.'};if(!Number.isFinite(delta)||!delta)return{ok:false,error:'Enter a non-zero quantity.'};const d=db(),old=d.prepare('SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? AND godown_name=?').get(firm,spare.id,godown),next=Number(old?.quantity||0)+delta;if(next<0)return{ok:false,error:'Godown stock cannot go below zero.'};const t=now();d.transaction(()=>{let id=old?.id;if(old)d.prepare('UPDATE service_warehouse_stock SET quantity=?,updated_at=? WHERE id=?').run(next,t,old.id);else{id=Number(d.prepare('INSERT INTO service_warehouse_stock (firm,spare_id,godown_name,quantity,updated_at) VALUES (?,?,?,?,?)').run(firm,spare.id,godown,next,t).lastInsertRowid);}d.prepare('INSERT INTO service_warehouse_movements (firm,spare_id,godown_name,quantity_delta,resulting_quantity,reason,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(firm,spare.id,godown,delta,next,clean(i.reason)||'Manual godown adjustment',clean(i.author)||null,t);audit(firm,'Service stock','Adjusted godown stock','service_warehouse_stock',id,i.author,spare.item_name+': '+delta);})();return{ok:true,quantity:next};}
export function dispatchWarehouseStock(i){const firm=firmOf(i.firm),spare=find('service_spares',i.spareId),centre=find('service_centres',i.serviceCentreId),quantity=Number(i.quantity),godown=clean(i.godownName)||'Central godown';if(!spare||spare.firm!==firm||!centre||centre.firm!==firm)return{ok:false,error:'Choose a spare and service centre in this firm.'};if(!Number.isFinite(quantity)||quantity<=0)return{ok:false,error:'Enter a positive quantity.'};const d=db(),warehouse=d.prepare('SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? AND godown_name=?').get(firm,spare.id,godown);if(!warehouse||Number(warehouse.quantity)<quantity)return{ok:false,error:'Insufficient godown stock.'};const stock=stockRow(d,centre.id,spare.id),t=now(),nextWarehouse=Number(warehouse.quantity)-quantity,nextCentre=Number(stock.quantity||0)+quantity;d.transaction(()=>{d.prepare('UPDATE service_warehouse_stock SET quantity=?,updated_at=? WHERE id=?').run(nextWarehouse,t,warehouse.id);d.prepare('INSERT INTO service_warehouse_movements (firm,spare_id,godown_name,quantity_delta,resulting_quantity,reason,reference_type,reference_id,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(firm,spare.id,godown,-quantity,nextWarehouse,clean(i.reason)||'Dispatched to service centre','service_centre',String(centre.id),clean(i.author)||null,t);if(stock.id)d.prepare('UPDATE service_centre_stock SET quantity=?,updated_at=? WHERE id=?').run(nextCentre,t,stock.id);else d.prepare('INSERT INTO service_centre_stock (service_centre_id,spare_id,quantity,reserved_quantity,defective_quantity,updated_at) VALUES (?,?,?,0,0,?)').run(centre.id,spare.id,quantity,t);d.prepare('INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,reference_type,reference_id,created_by,created_at,movement_type) VALUES (?,?,?,?,?,?,?,?,?,?)').run(centre.id,spare.id,quantity,nextCentre,clean(i.reason)||'Godown dispatch','warehouse',String(warehouse.id),clean(i.author)||null,t,'warehouse_dispatch');audit(firm,'Service stock','Dispatched godown spare','service_centre_stock',centre.id,i.author,spare.item_name+' x '+quantity);})();return{ok:true,godownQuantity:nextWarehouse,centreQuantity:nextCentre};}
export function upsertSpare(i){const firm=firmOf(i.firm),name=clean(i.itemName),t=now(),unitValue=Math.max(0,Number(i.unitValue)||0);if(!name)return{ok:false,error:'Select a spare.'};const long=tooLong(i,[['itemName','The spare name',200],['itemCode','The spare code',80],['category','The category',120]]);if(long)return{ok:false,error:long};for(const [k,label] of [['minLevel','The lowest stock level'],['unitValue','The price']]){const n=Number(i[k]||0);if(!Number.isFinite(n)||n<0||n>9999999)return{ok:false,error:label+' must be 0 or more.'};}const old=db().prepare('SELECT * FROM service_spares WHERE firm=? AND item_name=?').get(firm,name);if(old){db().prepare('UPDATE service_spares SET item_code=?,category=?,min_level=?,unit_value=?,active=1,updated_at=? WHERE id=?').run(clean(i.itemCode)||null,clean(i.category)||null,Number(i.minLevel)||0,unitValue,t,old.id);return{ok:true,id:old.id}}const r=db().prepare('INSERT INTO service_spares (firm,item_name,item_code,category,min_level,unit_value,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').run(firm,name,clean(i.itemCode)||null,clean(i.category)||null,Number(i.minLevel)||0,unitValue,t,t);audit(firm,'Spares','Created spare','service_spare',r.lastInsertRowid,i.author,name);return{ok:true,id:Number(r.lastInsertRowid)};}
export function listSpares(firm){const f=firmOf(firm);return{rows:db().prepare("SELECT s.*,coalesce(sum(st.quantity),0) total_quantity,coalesce(sum(st.used_quantity),0) total_used,(SELECT group_concat(p.item_name,' / ') FROM service_product_spares ps JOIN service_products p ON p.id=ps.product_id WHERE ps.spare_id=s.id) product_names,(SELECT min(ps.product_id) FROM service_product_spares ps WHERE ps.spare_id=s.id) product_id FROM service_spares s LEFT JOIN service_centre_stock st ON st.spare_id=s.id WHERE s.firm=? GROUP BY s.id ORDER BY s.active DESC,s.item_name").all(f)}}
export function setStockCount(i){
  const firm=firmOf(i.firm),spare=find('service_spares',i.spareId);if(!spare||spare.firm!==firm)return{ok:false,error:'Spare not found.'};
  const num=(v)=>v===undefined||v===null||v===''?null:Number(v),fresh=num(i.fresh),used=num(i.used),reason=clean(i.reason)||'Stock count',author=clean(i.author)||null;
  if([fresh,used].some((v)=>v!==null&&(!Number.isFinite(v)||v<0)))return{ok:false,error:'Counts must be zero or more.'};
  if(!i.serviceCentreId){
    if(fresh===null)return{ok:true,unchanged:true};
    const d=db(),rows=d.prepare('SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? ORDER BY quantity DESC').all(firm,spare.id),have=rows.reduce((a,r)=>a+Number(r.quantity||0),0),delta=fresh-have;
    if(!delta)return{ok:true,unchanged:true};
    return adjustWarehouseStock({firm,spareId:spare.id,quantityDelta:delta,godownName:rows[0]?.godown_name||'Central godown',reason,author});
  }
  const centre=find('service_centres',i.serviceCentreId);if(!centre||centre.firm!==firm)return{ok:false,error:'Service centre not found.'};
  const d=db(),old=d.prepare('SELECT * FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(centre.id,spare.id)||{quantity:0,used_quantity:0},t=now();
  const nextFresh=fresh===null?Number(old.quantity||0):fresh,nextUsed=used===null?Number(old.used_quantity||0):used;
  if(nextFresh<Number(old.reserved_quantity||0))return{ok:false,error:'Some of this spare is held for open jobs; fresh cannot go below '+Number(old.reserved_quantity||0)+'.'};
  const dFresh=nextFresh-Number(old.quantity||0),dUsed=nextUsed-Number(old.used_quantity||0);if(!dFresh&&!dUsed)return{ok:true,unchanged:true};
  d.transaction(()=>{
    if(old.id)d.prepare('UPDATE service_centre_stock SET quantity=?,used_quantity=?,updated_at=? WHERE id=?').run(nextFresh,nextUsed,t,old.id);
    else d.prepare('INSERT INTO service_centre_stock (service_centre_id,spare_id,quantity,used_quantity,updated_at) VALUES (?,?,?,?,?)').run(centre.id,spare.id,nextFresh,nextUsed,t);
    if(dFresh)d.prepare("INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,created_by,created_at,movement_type,stock_bucket) VALUES (?,?,?,?,?,?,?,'count','fresh')").run(centre.id,spare.id,dFresh,nextFresh,reason,author,t);
    if(dUsed)d.prepare("INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,created_by,created_at,movement_type,stock_bucket) VALUES (?,?,?,?,?,?,?,'count','used')").run(centre.id,spare.id,dUsed,nextUsed,reason,author,t);
    audit(firm,'Spare stock','Set stock count','service_centre_stock',centre.id+':'+spare.id,author,reason+' (fresh '+nextFresh+', used '+nextUsed+')');
  })();
  return{ok:true,fresh:nextFresh,used:nextUsed};
}
export function resolveLegacyServiceIdentity(firm,entityType,legacyId){const f=firmOf(firm),type=clean(entityType),legacy=clean(legacyId);if(!type||!legacy)return null;const row=db().prepare('SELECT canonical_id FROM service_legacy_identity_map WHERE firm=? AND entity_type=? AND legacy_id=?').get(f,type,legacy);return row?Number(row.canonical_id):null;}
export function listSpareStock(firm){const f=firmOf(firm);return{rows:db().prepare('SELECT st.*,s.item_name,s.item_code,s.min_level,c.ledger_name service_centre_name FROM service_centre_stock st JOIN service_spares s ON s.id=st.spare_id JOIN service_centres c ON c.id=st.service_centre_id WHERE s.firm=? ORDER BY c.ledger_name,s.item_name').all(f)}}
export function adjustSpareStock(i){const firm=firmOf(i.firm),centre=find('service_centres',i.serviceCentreId),spare=find('service_spares',i.spareId),delta=Number(i.quantityDelta);if(!centre||centre.firm!==firm||!spare||spare.firm!==firm)return{ok:false,error:'Service centre or spare not found.'};if(!Number.isFinite(delta)||!delta)return{ok:false,error:'Enter a non-zero quantity.'};const d=db(),old=d.prepare('SELECT * FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(centre.id,spare.id),quantity=(old?.quantity||0)+delta;if(quantity<0)return{ok:false,error:'Stock cannot go below zero.'};const t=now();d.transaction(()=>{if(old)d.prepare('UPDATE service_centre_stock SET quantity=?,updated_at=? WHERE id=?').run(quantity,t,old.id);else d.prepare('INSERT INTO service_centre_stock (service_centre_id,spare_id,quantity,updated_at) VALUES (?,?,?,?)').run(centre.id,spare.id,quantity,t);const r=d.prepare('INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,created_by,created_at) VALUES (?,?,?,?,?,?,?)').run(centre.id,spare.id,delta,quantity,clean(i.reason)||'Manual adjustment',clean(i.author)||null,t);audit(firm,'Spares','Adjusted stock','service_stock_movement',r.lastInsertRowid,i.author,`${spare.item_name}: ${delta}`);})();return{ok:true,quantity};}
function stockRow(d,centreId,spareId){return d.prepare('SELECT * FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(Number(centreId),Number(spareId))||{quantity:0,reserved_quantity:0,defective_quantity:0};}
function validateStockEntities(firm,centreId,spareId){const centre=find('service_centres',centreId),spare=find('service_spares',spareId);if(!centre||centre.firm!==firm||!spare||spare.firm!==firm)return null;return{centre,spare};}
export function transferSpareStock(i){const firm=firmOf(i.firm),source=validateStockEntities(firm,i.fromServiceCentreId,i.spareId),target=validateStockEntities(firm,i.toServiceCentreId,i.spareId),quantity=Number(i.quantity);if(!source||!target)return{ok:false,error:'Service centre or spare not found.'};if(source.centre.id===target.centre.id)return{ok:false,error:'Choose two different service centres.'};if(!Number.isFinite(quantity)||quantity<=0)return{ok:false,error:'Enter a positive transfer quantity.'};const d=db(),from=stockRow(d,source.centre.id,source.spare.id),available=Number(from.quantity||0)-Number(from.reserved_quantity||0)-Number(from.defective_quantity||0);if(available<quantity)return{ok:false,error:'Insufficient available stock for transfer.'};const to=stockRow(d,target.centre.id,target.spare.id),t=now();d.transaction(()=>{d.prepare('UPDATE service_centre_stock SET quantity=?,updated_at=? WHERE service_centre_id=? AND spare_id=?').run(Number(from.quantity)-quantity,t,source.centre.id,source.spare.id);if(to.id)d.prepare('UPDATE service_centre_stock SET quantity=?,updated_at=? WHERE id=?').run(Number(to.quantity)+quantity,t,to.id);else d.prepare('INSERT INTO service_centre_stock (service_centre_id,spare_id,quantity,reserved_quantity,defective_quantity,updated_at) VALUES (?,?,?,0,0,?)').run(target.centre.id,target.spare.id,quantity,t);d.prepare('INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,reference_type,reference_id,created_by,created_at,movement_type) VALUES (?,?,?,?,?,?,?,?,?,?)').run(source.centre.id,source.spare.id,-quantity,Number(from.quantity)-quantity,clean(i.reason)||'Centre transfer','service_centre',String(target.centre.id),clean(i.author)||null,t,'transfer_out');d.prepare('INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,reference_type,reference_id,created_by,created_at,movement_type) VALUES (?,?,?,?,?,?,?,?,?,?)').run(target.centre.id,target.spare.id,quantity,Number(to.quantity)+quantity,clean(i.reason)||'Centre transfer','service_centre',String(source.centre.id),clean(i.author)||null,t,'transfer_in');audit(firm,'Spares','Transferred stock','service_spare',source.spare.id,i.author,source.centre.ledger_name+' -> '+target.centre.ledger_name+': '+quantity);})();return{ok:true,fromQuantity:Number(from.quantity)-quantity,toQuantity:Number(to.quantity)+quantity};}
export function reserveSpareForComplaint(i){const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId),entities=validateStockEntities(firm,i.serviceCentreId,i.spareId),quantity=Number(i.quantity);if(!complaint||complaint.firm!==firm||!entities)return{ok:false,error:'Complaint, service centre or spare not found.'};if(FINAL.includes(complaint.status))return{ok:false,error:'This complaint is already '+complaint.status.toLowerCase()+'. No spare can be kept for it.'};if(complaint.service_centre_id&&Number(complaint.service_centre_id)!==Number(entities.centre.id))return{ok:false,error:'Complaint belongs to a different service centre.'};if(!Number.isInteger(quantity)||quantity<=0)return{ok:false,error:'Enter a whole number of spares, 1 or more.'};const d=db(),stock=stockRow(d,entities.centre.id,entities.spare.id),available=Number(stock.quantity||0)-Number(stock.reserved_quantity||0)-Number(stock.defective_quantity||0);if(available<quantity)return{ok:false,error:'Insufficient available stock to reserve.'};const t=now();const r=d.transaction(()=>{const result=d.prepare("INSERT INTO service_spare_reservations (firm,service_centre_id,spare_id,complaint_id,quantity,status,note,created_by,created_at,updated_at) VALUES (?,?,?,?,?,'Reserved',?,?,?,?)").run(firm,entities.centre.id,entities.spare.id,complaint.id,quantity,clean(i.note)||null,clean(i.author)||null,t,t);d.prepare('UPDATE service_centre_stock SET reserved_quantity=coalesce(reserved_quantity,0)+?,updated_at=? WHERE service_centre_id=? AND spare_id=?').run(quantity,t,entities.centre.id,entities.spare.id);d.prepare('INSERT INTO complaint_events (complaint_id,event_type,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?)').run(complaint.id,'spare_reserved',complaint.status,entities.spare.item_name+' x '+quantity,clean(i.author)||null,'staff',t);audit(firm,'Spares','Reserved spare','spare_reservation',result.lastInsertRowid,i.author,entities.spare.item_name+' x '+quantity);return result;})();return{ok:true,id:Number(r.lastInsertRowid),available:available-quantity};}
export function finishSpareReservation(i){const firm=firmOf(i.firm),reservation=db().prepare('SELECT * FROM service_spare_reservations WHERE id=?').get(Number(i.reservationId)),action=clean(i.action).toLowerCase();if(!reservation||reservation.firm!==firm)return{ok:false,error:'Spare reservation not found.'};if(reservation.status!=='Reserved')return{ok:false,error:'Reservation is already final.'};if(!['consume','release'].includes(action))return{ok:false,error:'Choose consume or release.'};const d=db(),stock=stockRow(d,reservation.service_centre_id,reservation.spare_id),quantity=Number(reservation.quantity),t=now();if(Number(stock.reserved_quantity||0)<quantity||Number(stock.quantity||0)<(action==='consume'?quantity:0))return{ok:false,error:'Stock balance is inconsistent; review before continuing.'};const finalStatus=action==='consume'?'Consumed':'Released',resulting=Number(stock.quantity||0)-(action==='consume'?quantity:0);d.transaction(()=>{d.prepare('UPDATE service_centre_stock SET quantity=?,reserved_quantity=max(0,coalesce(reserved_quantity,0)-?),updated_at=? WHERE service_centre_id=? AND spare_id=?').run(resulting,quantity,t,reservation.service_centre_id,reservation.spare_id);d.prepare('UPDATE service_spare_reservations SET status=?,updated_at=? WHERE id=?').run(finalStatus,t,reservation.id);if(action==='consume')d.prepare('INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,reference_type,reference_id,created_by,created_at,movement_type) VALUES (?,?,?,?,?,?,?,?,?,?)').run(reservation.service_centre_id,reservation.spare_id,-quantity,resulting,clean(i.note)||'Consumed for complaint','complaint',String(reservation.complaint_id),clean(i.author)||null,t,'consume');d.prepare('INSERT INTO complaint_events (complaint_id,event_type,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?)').run(reservation.complaint_id,action==='consume'?'spare_consumed':'spare_released',null,'Reservation '+reservation.id+' '+finalStatus.toLowerCase(),clean(i.author)||null,'staff',t);audit(firm,'Spares',finalStatus+' reservation','spare_reservation',reservation.id,i.author,clean(i.note)||null);})();return{ok:true,status:finalStatus,quantity:resulting};}
export function markDefectiveSpare(i){const firm=firmOf(i.firm),entities=validateStockEntities(firm,i.serviceCentreId,i.spareId),quantity=Number(i.quantity);if(!entities)return{ok:false,error:'Service centre or spare not found.'};if(!Number.isFinite(quantity)||quantity<=0)return{ok:false,error:'Enter a positive defective quantity.'};const d=db(),stock=stockRow(d,entities.centre.id,entities.spare.id),available=Number(stock.quantity||0)-Number(stock.reserved_quantity||0)-Number(stock.defective_quantity||0);if(available<quantity)return{ok:false,error:'Insufficient available stock.'};const t=now();d.transaction(()=>{d.prepare('UPDATE service_centre_stock SET defective_quantity=coalesce(defective_quantity,0)+?,updated_at=? WHERE service_centre_id=? AND spare_id=?').run(quantity,t,entities.centre.id,entities.spare.id);const movement=d.prepare('INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,created_by,created_at,movement_type) VALUES (?,?,?,?,?,?,?,?)').run(entities.centre.id,entities.spare.id,0,Number(stock.quantity),clean(i.reason)||'Marked defective',clean(i.author)||null,t,'defective');audit(firm,'Spares','Marked defective','service_stock_movement',movement.lastInsertRowid,i.author,entities.spare.item_name+' x '+quantity);})();return{ok:true,defective:Number(stock.defective_quantity||0)+quantity,available:available-quantity};}
export function listSpareReservations(firm){const f=firmOf(firm);return{rows:db().prepare('SELECT r.*,s.item_name,coalesce(c.legacy_reference,c.reference) complaint_reference,sc.ledger_name service_centre_name FROM service_spare_reservations r JOIN service_spares s ON s.id=r.spare_id JOIN service_complaints c ON c.id=r.complaint_id JOIN service_centres sc ON sc.id=r.service_centre_id WHERE r.firm=? ORDER BY r.updated_at DESC').all(f)};}
export function createSpareRequest(i){
  const firm=firmOf(i.firm),d=db(),idempotencyKey=clean(i.idempotencyKey),complaint=i.complaintId?find('service_complaints',i.complaintId):null;
  if(!idempotencyKey)return{ok:false,error:'An idempotency key is required.'};
  const existing=d.prepare('SELECT * FROM service_spare_requests WHERE firm=? AND idempotency_key=?').get(firm,idempotencyKey);
  if(existing)return{ok:true,id:Number(existing.id),status:existing.status,duplicate:true};
  if(i.complaintId&&(!complaint||complaint.firm!==firm))return{ok:false,error:'Complaint not found.'};
  const centre=find('service_centres',i.serviceCentreId||complaint?.service_centre_id),spare=find('service_spares',i.spareId),quantity=Number(i.quantity);
  if(!centre||centre.firm!==firm||!spare||spare.firm!==firm)return{ok:false,error:'Service centre or spare not found.'};
  if(complaint?.service_centre_id&&Number(complaint.service_centre_id)!==Number(centre.id))return{ok:false,error:'Complaint belongs to a different service centre.'};
  if(!Number.isInteger(quantity)||quantity<=0||quantity>MAX_PIECES)return{ok:false,error:PIECES_ERROR};
  if(complaint&&FINAL.includes(complaint.status))return{ok:false,error:'This complaint is already '+complaint.status.toLowerCase()+'.'};
  const long=tooLong(i,[['note','The note',1000]]);if(long)return{ok:false,error:long};
  const urgency=['Low','Normal','Urgent'].includes(clean(i.urgency))?clean(i.urgency):'Normal',t=now();
  try{
    const result=d.transaction(()=>{
      const r=d.prepare("INSERT INTO service_spare_requests (firm,service_centre_id,spare_id,complaint_id,quantity,urgency,status,note,requested_by,requested_at,updated_at,idempotency_key,legacy_id) VALUES (?,?,?,?,?,?,'Requested',?,?,?,?,?,?)").run(firm,centre.id,spare.id,complaint?.id||null,quantity,urgency,clean(i.note)||null,clean(i.author)||null,t,t,idempotencyKey,clean(i.legacyId)||null);
      d.prepare("INSERT INTO service_spare_request_events (request_id,to_status,note,actor_name,created_at) VALUES (?,'Requested',?,?,?)").run(r.lastInsertRowid,clean(i.note)||null,clean(i.author)||null,t);
      audit(firm,'Spare requests','Requested spare','service_spare_request',r.lastInsertRowid,i.author,spare.item_name+' x '+quantity);
      return r;
    })();
    return{ok:true,id:Number(result.lastInsertRowid),status:'Requested'};
  }catch(error){
    const duplicate=d.prepare('SELECT * FROM service_spare_requests WHERE firm=? AND idempotency_key=?').get(firm,idempotencyKey);
    if(duplicate)return{ok:true,id:Number(duplicate.id),status:duplicate.status,duplicate:true};
    return{ok:false,error:error?.message||'Unable to create spare request.'};
  }
}
export function listSpareRequests(firm,filters={}){
  const f=firmOf(firm),where=['r.firm=?'],params=[f],status=clean(filters.status),centreId=Number(filters.serviceCentreId),complaintId=Number(filters.complaintId);
  if(status){where.push('r.status=?');params.push(status);}
  if(Number.isFinite(centreId)&&centreId>0){where.push('r.service_centre_id=?');params.push(centreId);}
  if(Number.isFinite(complaintId)&&complaintId>0){where.push('r.complaint_id=?');params.push(complaintId);}
  const rows=db().prepare(`SELECT r.*,s.item_name,s.item_code,coalesce(c.legacy_reference,c.reference) complaint_reference,sc.ledger_name service_centre_name FROM service_spare_requests r JOIN service_spares s ON s.id=r.spare_id JOIN service_centres sc ON sc.id=r.service_centre_id LEFT JOIN service_complaints c ON c.id=r.complaint_id WHERE ${where.join(' AND ')} ORDER BY CASE r.urgency WHEN 'Urgent' THEN 0 WHEN 'Normal' THEN 1 ELSE 2 END,r.updated_at DESC,r.id DESC`).all(...params);
  return{rows};
}
export function listSpareRequestEvents(firm,requestId){const f=firmOf(firm),request=find('service_spare_requests',requestId);if(!request||request.firm!==f)return{rows:[]};return{rows:db().prepare('SELECT * FROM service_spare_request_events WHERE request_id=? ORDER BY created_at,id').all(request.id)};}
export function chargeCentreForSpares(d,firm,centreId,spare,quantity,key,reason,sourceType,sourceId,author,t){
  const amount=Number(spare?.unit_value||0)*Number(quantity||0);
  if(!(amount>0))return 0;
  const r=d.prepare("INSERT OR IGNORE INTO service_centre_ledger_entries (firm,service_centre_id,entry_type,amount,reason,reference,actor_name,created_at,source_type,source_id,idempotency_key) VALUES (?,?,'debit',?,?,?,?,?,?,?,?)").run(firm,centreId,amount,reason,null,author||null,t,sourceType,sourceId,key);
  return r.changes?amount:0;
}
export function transitionSpareRequest(i){
  const firm=firmOf(i.firm),request=find('service_spare_requests',i.requestId),next=clean(i.status),d=db();
  if(!request||request.firm!==firm)return{ok:false,error:'Spare request not found.'};
  if(request.status===next)return{ok:true,id:Number(request.id),status:next,duplicate:true};
  if(!spareRequestNext[request.status]?.includes(next))return{ok:false,error:'Cannot move '+request.status+' to '+next+'.'};
  const t=now(),author=clean(i.author)||null,namedGodown=clean(i.godownName),quantity=Number(request.quantity),spare=find('service_spares',request.spare_id),centre=find('service_centres',request.service_centre_id);
  let godown=namedGodown||'Central godown';
  if(!spare||spare.firm!==firm||!centre||centre.firm!==firm)return{ok:false,error:'Request stock relationship is invalid.'};
  let warehouse=null,stock=null;
  if(next==='Dispatched'){
    warehouse=d.prepare('SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? AND godown_name=?').get(firm,spare.id,godown);
    if(!namedGodown&&(!warehouse||Number(warehouse.quantity)<quantity)){const other=d.prepare('SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? AND quantity>=? ORDER BY quantity DESC,id LIMIT 1').get(firm,spare.id,quantity);if(other){warehouse=other;godown=other.godown_name;}}
    if(!warehouse||Number(warehouse.quantity)<quantity)return{ok:false,error:'Insufficient godown stock to dispatch this request.'};
  }
  if(next==='Received')stock=stockRow(d,centre.id,spare.id);
  d.transaction(()=>{
    if(next==='Dispatched'){
      const remaining=Number(warehouse.quantity)-quantity;
      d.prepare('UPDATE service_warehouse_stock SET quantity=?,updated_at=? WHERE id=?').run(remaining,t,warehouse.id);
      d.prepare("INSERT INTO service_warehouse_movements (firm,spare_id,godown_name,quantity_delta,resulting_quantity,reason,reference_type,reference_id,created_by,created_at) VALUES (?,?,?,?,?,'Spare request dispatched','service_spare_request',?,?,?)").run(firm,spare.id,godown,-quantity,remaining,String(request.id),author,t);
    }
    if(next==='Received'){
      const resulting=Number(stock.quantity||0)+quantity;
      if(stock.id)d.prepare('UPDATE service_centre_stock SET quantity=?,updated_at=? WHERE id=?').run(resulting,t,stock.id);
      else d.prepare('INSERT INTO service_centre_stock (service_centre_id,spare_id,quantity,reserved_quantity,defective_quantity,used_quantity,updated_at) VALUES (?,?,?,0,0,0,?)').run(centre.id,spare.id,quantity,t);
      d.prepare("INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,reference_type,reference_id,created_by,created_at,movement_type,stock_bucket) VALUES (?,?,?,?,?,'service_spare_request',?,?,?,'request_receipt','fresh')").run(centre.id,spare.id,quantity,resulting,'Spare request received',String(request.id),author,t);
      chargeCentreForSpares(d,firm,centre.id,spare,quantity,'spare-request-receipt:'+request.id,'Spares received: '+quantity+' × '+spare.item_name,'SPARE_RECEIPT',String(request.id),author,t);
    }
    d.prepare('UPDATE service_spare_requests SET status=?,admin_note=coalesce(?,admin_note),dispatch_reference=coalesce(?,dispatch_reference),approved_by=CASE WHEN ?=\'Approved\' THEN ? ELSE approved_by END,approved_at=CASE WHEN ?=\'Approved\' THEN ? ELSE approved_at END,dispatched_by=CASE WHEN ?=\'Dispatched\' THEN ? ELSE dispatched_by END,dispatched_at=CASE WHEN ?=\'Dispatched\' THEN ? ELSE dispatched_at END,received_by=CASE WHEN ?=\'Received\' THEN ? ELSE received_by END,received_at=CASE WHEN ?=\'Received\' THEN ? ELSE received_at END,rejected_at=CASE WHEN ?=\'Rejected\' THEN ? ELSE rejected_at END,cancelled_at=CASE WHEN ?=\'Cancelled\' THEN ? ELSE cancelled_at END,updated_at=? WHERE id=?').run(next,clean(i.note)||null,clean(i.dispatchReference)||null,next,author,next,t,next,author,next,t,next,author,next,t,next,t,next,t,t,request.id);
    d.prepare('INSERT INTO service_spare_request_events (request_id,from_status,to_status,note,actor_name,created_at) VALUES (?,?,?,?,?,?)').run(request.id,request.status,next,clean(i.note)||null,author,t);
    audit(firm,'Spare requests','Status changed to '+next,'service_spare_request',request.id,i.author,clean(i.note)||null);
  })();
  return{ok:true,id:Number(request.id),status:next};
}
export function spareIntelligence(firm){const f=firmOf(firm),d=db(),rows=d.prepare("SELECT st.*,s.item_name,s.item_code,s.min_level,c.ledger_name service_centre_name,coalesce((SELECT sum(-m.quantity_delta) FROM service_stock_movements m WHERE m.service_centre_id=st.service_centre_id AND m.spare_id=st.spare_id AND m.quantity_delta<0 AND m.movement_type IN ('consume','adjustment') AND m.created_at>=datetime('now','-90 days')),0) consumed_90d,coalesce((SELECT count(*) FROM service_complaints x WHERE x.service_centre_id=st.service_centre_id AND x.status NOT IN ('Closed','Cancelled','Rejected') AND (lower(x.issue_text) LIKE '%'||lower(s.item_name)||'%' OR lower(coalesce(x.product_name,'')) LIKE '%'||lower(coalesce(s.category,''))||'%')),0) likely_open_jobs FROM service_centre_stock st JOIN service_spares s ON s.id=st.spare_id JOIN service_centres c ON c.id=st.service_centre_id WHERE s.firm=? ORDER BY c.ledger_name,s.item_name").all(f).map((row)=>{const available=Math.max(0,Number(row.quantity||0)-Number(row.reserved_quantity||0)-Number(row.defective_quantity||0));const forecast14=Math.ceil(Number(row.consumed_90d||0)/90*14+Number(row.likely_open_jobs||0));const recommended=Math.max(0,Math.ceil(forecast14+Number(row.min_level||0)-available));return{...row,available,forecast_14d:forecast14,recommended_replenishment:recommended,risk:available<=0?'Critical':recommended>0?'High':'Healthy'};});return{rows,critical:rows.filter((row)=>row.risk==='Critical').length,high:rows.filter((row)=>row.risk==='High').length};}
export function createComplaint(i) {
  const firm=firmOf(i.firm),issue=clean(i.issueText);
  let centre=i.serviceCentreId?find('service_centres',i.serviceCentreId):null;
  if(!issue)return{ok:false,error:'Describe the complaint.'};
  const createKey=clean(i.idempotencyKey).slice(0,120)||null;
  if(createKey){const old=db().prepare('SELECT id,reference,sla_due_at,service_centre_id FROM service_complaints WHERE firm=? AND create_key=?').get(firm,createKey);if(old)return{ok:true,id:Number(old.id),reference:old.reference,slaDueAt:old.sla_due_at,serviceCentreId:old.service_centre_id||null,duplicate:true};}
  if(centre&&centre.firm!==firm)return{ok:false,error:'Service centre is not in this firm.'};
  let routed=null;if(!centre){routed=routeToCentre(recommendedCentres(firm,{}),placeOf({city:i.city,area:i.area,address:i.address,name:i.retailerLedgerName||i.customerName}));centre=routed?.centre||null;}
  const t=now(),due=new Date(Date.now()+Math.max(1,Math.min(720,Number(i.slaHours)||profile().service.slaHours))*3600000).toISOString(),reference=ref('SC','service_complaints'),d=db();
  const suggested=Array.isArray(i.suggestedParts)?i.suggestedParts.map(clean).filter(Boolean):[],troubleshooting=Array.isArray(i.troubleshooting)?i.troubleshooting.map(clean).filter(Boolean):[];
  const suppliedHappyCode=clean(i.happyCode),happyCode=suppliedHappyCode||makeHappyCode();
  const r=d.transaction(()=>{
    const x=d.prepare("INSERT INTO service_complaints (reference,firm,retailer_ledger_name,customer_name,phone,address,city,area,product_name,product_category,model,serial_number,invoice_number,purchase_date,warranty_status,issue_text,suspected_issue,diagnosis_confidence,suggested_parts_json,troubleshooting_json,priority,service_centre_id,source_channel,sla_due_at,assigned_technician,happy_code_hash,created_at,updated_at) VALUES (@reference,@firm,@retailer,@customer,@phone,@address,@city,@area,@product,@category,@model,@serial,@invoice,@purchase,@warranty,@issue,@suspected,@confidence,@suggested,@troubleshooting,@priority,@centre,@source,@due,@technician,@happyHash,@created,@updated)").run({reference,firm,retailer:clean(i.retailerLedgerName)||null,customer:clean(i.customerName)||null,phone:clean(i.phone)||null,address:clean(i.address)||null,city:clean(i.city)||null,area:clean(i.area)||null,product:clean(i.productName)||null,category:clean(i.productCategory)||null,model:clean(i.model)||null,serial:clean(i.serialNumber)||null,invoice:clean(i.invoiceNumber)||null,purchase:clean(i.purchaseDate)||null,warranty:clean(i.warrantyStatus)||'Needs Verification',issue,suspected:clean(i.suspectedIssue)||null,confidence:Number.isFinite(Number(i.diagnosisConfidence))?Math.max(0,Math.min(1,Number(i.diagnosisConfidence))):null,suggested:JSON.stringify(suggested),troubleshooting:JSON.stringify(troubleshooting),priority:clean(i.priority)||'Normal',centre:centre?.id||null,source:clean(i.sourceChannel)||'staff',due,technician:clean(i.assignedTechnician)||null,happyHash:happyCodeHash(firm,reference,happyCode),created:t,updated:t});
    d.prepare('INSERT INTO complaint_events (complaint_id,event_type,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?)').run(x.lastInsertRowid,'created','New',issue,clean(i.author)||null,clean(i.sourceChannel)||'staff',t);
    audit(firm,'Complaints','Created complaint','complaint',x.lastInsertRowid,i.author,reference);
    if(createKey)d.prepare('UPDATE service_complaints SET create_key=? WHERE id=?').run(createKey,x.lastInsertRowid);
    if(Number(i.authorId)>0)d.prepare('UPDATE service_complaints SET created_by_id=? WHERE id=?').run(Number(i.authorId),x.lastInsertRowid);
    if(i.feeHold===true)d.prepare('UPDATE service_complaints SET fee_hold=1 WHERE id=?').run(x.lastInsertRowid);
    if(i.shopReadsProblem===true)d.prepare('UPDATE service_complaints SET shop_reads_problem=1 WHERE id=?').run(x.lastInsertRowid);
    const fee=Number(i.serviceFee);if(i.serviceFee!==undefined&&i.serviceFee!==null&&i.serviceFee!==''&&Number.isFinite(fee)&&fee>=0)d.prepare('UPDATE service_complaints SET service_fee=? WHERE id=?').run(fee,x.lastInsertRowid);
    if(clean(i.warrantyCardNumber)||clean(i.dealerName)||clean(i.pincode))d.prepare('UPDATE service_complaints SET warranty_card_number=?,dealer_name=?,pincode=? WHERE id=?').run(clean(i.warrantyCardNumber).slice(0,80)||null,clean(i.dealerName).slice(0,160)||null,clean(i.pincode).slice(0,12)||null,x.lastInsertRowid);
    if(clean(i.legacyReference))d.prepare('UPDATE service_complaints SET legacy_reference=? WHERE id=?').run(clean(i.legacyReference).slice(0,60),x.lastInsertRowid);
    if(clean(i.company))d.prepare('UPDATE service_complaints SET company=? WHERE id=?').run(clean(i.company).slice(0,120),x.lastInsertRowid);
    return x;
  })();
  try{keepOfficeCode(Number(r.lastInsertRowid),happyCode);}catch{}
  try{smsComplaintCustomer({complaintId:Number(r.lastInsertRowid),phone:i.phone,reference:clean(i.legacyReference)||reference,happyCode}).catch(()=>{});}catch{}
  const result={ok:true,id:Number(r.lastInsertRowid),reference,slaDueAt:due,serviceCentreId:centre?.id||null,...(routed?{routedBy:routed.why}:{}),...(!suppliedHappyCode?{happyCode}:{})};
  try{if(clean(i.retailerLedgerName))addActivity(firm,clean(i.retailerLedgerName),{module:'Service',action:'Complaint registered',status:'New',note:reference,author:i.author});}catch{}
  return result;
}
export function listComplaintEvents(firm,complaintId){const f=firmOf(firm),complaint=find('service_complaints',complaintId);if(!complaint||complaint.firm!==f)return{rows:[]};return{rows:db().prepare('SELECT * FROM complaint_events WHERE complaint_id=? ORDER BY created_at ASC,id ASC').all(complaint.id)};}
export function listReplacementEvents(firm,replacementId){const f=firmOf(firm),replacement=find('replacement_cases',replacementId);if(!replacement||replacement.firm!==f)return{rows:[]};return{rows:db().prepare('SELECT * FROM replacement_events WHERE replacement_id=? ORDER BY created_at ASC,id ASC').all(replacement.id)};}
export function listComplaints(firm,{ofShop=null}={}){let ids=null;if(ofShop){ids=db().prepare('SELECT id,retailer_ledger_name,customer_name FROM service_complaints WHERE firm=? AND archived_at IS NULL').all(firmOf(firm)).filter(ofShop).map((r)=>r.id);if(!ids.length)return{rows:[]};}return{rows:db().prepare("SELECT c.*,s.ledger_name service_centre_name,count(DISTINCT a.id) attachment_count,(SELECT count(*) FROM service_complaints prior WHERE prior.firm=c.firm AND prior.id<>c.id AND ((coalesce(c.serial_number,'')<>'' AND lower(prior.serial_number)=lower(c.serial_number)) OR (coalesce(c.phone,'')<>'' AND lower(coalesce(prior.phone,''))=lower(c.phone) AND lower(coalesce(prior.product_name,''))=lower(coalesce(c.product_name,''))))) repeated_complaint_count,CASE WHEN c.service_centre_id IS NULL THEN (SELECT e.note FROM complaint_events e WHERE e.complaint_id=c.id AND e.event_type='centre_returned' ORDER BY e.id DESC LIMIT 1) END returned_note FROM service_complaints c LEFT JOIN service_centres s ON s.id=c.service_centre_id LEFT JOIN service_attachments a ON a.complaint_id=c.id WHERE c.firm=? AND c.archived_at IS NULL"+(ids?' AND c.id IN (SELECT value FROM json_each(?))':'')+" GROUP BY c.id ORDER BY c.updated_at DESC").all(firmOf(firm),...(ids?[JSON.stringify(ids)]:[])).map(({happy_code_hash:_hash,happy_code_attempts:_tries,completion_idempotency_key:_key,...row})=>({...row,suggested_parts:JSON.parse(row.suggested_parts_json||'[]'),troubleshooting:JSON.parse(row.troubleshooting_json||'[]')}))};}
/** The office copy of a customer's code. Every look is written in the log. */
export function complaintCode(i){
  const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(FINAL.includes(complaint.status))return{ok:false,error:'This complaint is already '+complaint.status.toLowerCase()+'.'};
  const code=officeCodes().get(Number(complaint.id));
  if(!code)return{ok:false,error:'The office has no copy of this code. Make a new code.'};
  audit(firm,'Complaints',clean(i.action)||'Happy Code shown','complaint',complaint.id,i.author,null);
  db().prepare("INSERT INTO complaint_events (complaint_id,event_type,to_status,note,actor_name,source_channel,created_at) VALUES (?,'happy_code_seen',?,?,?,'staff',?)").run(complaint.id,complaint.status,clean(i.action)||'Happy Code shown',clean(i.author)||null,now());
  return{ok:true,id:Number(complaint.id),reference:clean(complaint.legacy_reference)||complaint.reference,phone:complaint.phone||'',happyCode:code};
}
export function resetComplaintHappyCode(i){
  const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(['Closed','Rejected','Cancelled'].includes(complaint.status))return{ok:false,error:'A final complaint cannot receive a new Happy Code.'};
  const supplied=clean(i.happyCode),happyCode=supplied||makeHappyCode(),t=now(),d=db();
  d.transaction(()=>{
    d.prepare('UPDATE service_complaints SET happy_code_hash=?,happy_code_attempts=0,happy_code_locked_until=NULL,happy_code_verified_at=NULL,updated_at=? WHERE id=?').run(happyCodeHash(firm,complaint.reference,happyCode),t,complaint.id);
    d.prepare('INSERT INTO complaint_events (complaint_id,event_type,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?)').run(complaint.id,'happy_code_reset',complaint.status,'Happy Code reset',clean(i.author)||null,'staff',t);
    audit(firm,'Complaints','Reset Happy Code','complaint',complaint.id,i.author,null);
  })();
  try{replaceShopCode(complaint.id,happyCode);}catch{}
  try{keepOfficeCode(complaint.id,happyCode);}catch{}
  return{ok:true,...(!supplied?{happyCode}:{})};
}
/** Checks the customer's code. Five wrong tries lock it for 15 minutes. */
function checkHappyCode(d,firm,complaint,presented,actor,channel){
  const presentedCode=clean(presented);
  if(!complaint.happy_code_hash)return{ok:false,error:'Happy Code is not configured. Ask an administrator to reset it.'};
  const lockedUntil=Date.parse(complaint.happy_code_locked_until||'');
  if(Number.isFinite(lockedUntil)&&lockedUntil>Date.now())return{ok:false,error:'Happy Code entry is temporarily locked. Try again later.',lockedUntil:complaint.happy_code_locked_until};
  if(!presentedCode)return{ok:false,error:'Enter the customer’s Happy Code.'}; // an empty box is not a wrong try
  if(happyCodeHash(firm,complaint.reference,presentedCode)===complaint.happy_code_hash)return{ok:true};
  const attempts=(Number.isFinite(lockedUntil)&&lockedUntil<=Date.now()?0:Number(complaint.happy_code_attempts||0))+1,lock=attempts>=5?new Date(Date.now()+15*60*1000).toISOString():null,t=now();
  d.transaction(()=>{
    d.prepare('UPDATE service_complaints SET happy_code_attempts=?,happy_code_locked_until=?,updated_at=? WHERE id=?').run(attempts,lock,t,complaint.id);
    d.prepare('INSERT INTO complaint_events (complaint_id,event_type,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?)').run(complaint.id,'happy_code_failed',complaint.status,lock?'Happy Code locked after failed attempts':'Incorrect Happy Code',clean(actor)||null,channel,t);
    audit(firm,'Complaints','Happy Code verification failed','complaint',complaint.id,actor,lock?'temporarily locked':null);
  })();
  return{ok:false,error:lock?'Too many incorrect attempts. Happy Code entry is locked for 15 minutes.':'Incorrect Happy Code.',attemptsRemaining:Math.max(0,5-attempts),...(lock?{lockedUntil:lock}:{})};
}
const reservedFor=(d,firm,complaint,spareId)=>d.prepare("SELECT * FROM service_spare_reservations WHERE firm=? AND complaint_id=? AND service_centre_id=? AND spare_id=? AND status='Reserved' ORDER BY id").all(firm,complaint.id,complaint.service_centre_id,spareId);
/** Spares the job uses but the centre does not hold. */
function shortSpares(d,firm,complaint,fresh,used){
  const out=[],name=(id)=>find('service_spares',id)?.item_name||'this spare';
  for(const [spareId,asked] of fresh){
    const s=stockRow(d,complaint.service_centre_id,spareId),mine=reservedFor(d,firm,complaint,spareId).reduce((n,r)=>n+Number(r.quantity||0),0);
    const held=Math.max(0,Number(s.quantity||0)-Number(s.reserved_quantity||0)-Number(s.defective_quantity||0)+mine);
    if(asked>held)out.push({spareId,name:name(spareId),held,asked});
  }
  for(const [spareId,asked] of used){const held=Math.max(0,Number(stockRow(d,complaint.service_centre_id,spareId).used_quantity||0));if(asked>held)out.push({spareId,name:'used '+name(spareId),held,asked});}
  return out;
}
export function completeComplaint(i){
  const firm=firmOf(i.firm),d=db(),complaint=find('service_complaints',i.complaintId),idempotencyKey=clean(i.idempotencyKey),presentedCode=clean(i.happyCode);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(!idempotencyKey)return{ok:false,error:'An idempotency key is required.'};
  if(complaint.completion_idempotency_key===idempotencyKey&&complaint.status==='Closed')return{ok:true,id:Number(complaint.id),status:'Closed',duplicate:true};
  const keyOwner=d.prepare('SELECT id,status FROM service_complaints WHERE firm=? AND completion_idempotency_key=?').get(firm,idempotencyKey);
  if(keyOwner&&Number(keyOwner.id)!==Number(complaint.id))return{ok:false,error:'That completion key belongs to a different complaint.'};
  if(['Closed','Rejected','Cancelled'].includes(complaint.status))return{ok:false,error:'This complaint is already final.'};
  if(['New','Verification Pending'].includes(complaint.status))return{ok:false,error:'Assign the complaint before completing it.'};
  if(!complaint.service_centre_id)return{ok:false,error:'Assign a service centre before completing the complaint.'};
  const wantFresh=new Map(),wantUsed=new Map();
  for(const input of Array.isArray(i.spares)?i.spares:[]){
    const spareId=Number(input?.spareId),quantity=Number(input?.quantity);
    if(!Number.isFinite(spareId)||spareId<=0||!Number.isInteger(quantity)||quantity<=0)return{ok:false,error:'Each used spare needs a valid spare and a whole number, 1 or more.'};
    const into=String(input?.bucket||'').toLowerCase()==='used'?wantUsed:wantFresh;
    into.set(spareId,(into.get(spareId)||0)+quantity);
    if(into.get(spareId)>MAX_SPARES_PER_JOB)return{ok:false,error:'That is too many of one spare for one job. The most is '+MAX_SPARES_PER_JOB+'.'};
  }
  const short=i.allowMinus===true?[]:shortSpares(d,firm,complaint,wantFresh,wantUsed);
  if(short.length)return{ok:false,needsStockConfirm:true,shortSpares:short,error:short.map((s)=>'The centre has only '+s.held+' of '+s.name+', and this job uses '+s.asked+'.').join(' ')+' Check the count first.'};
  const code=checkHappyCode(d,firm,complaint,presentedCode,i.author,clean(i.sourceChannel)||'mobile');
  if(!code.ok)return code;
  const merged=wantFresh,usedMerged=wantUsed;
  const usedUsage=[];
  for(const [spareId,quantity] of usedMerged){
    const spare=find('service_spares',spareId),stock=stockRow(d,complaint.service_centre_id,spareId);
    if(!spare||spare.firm!==firm)return{ok:false,error:'A selected spare does not belong to this firm.'};
    usedUsage.push({spare,stock,quantity});
  }
  const usage=[];
  for(const [spareId,quantity] of merged){
    const spare=find('service_spares',spareId),stock=stockRow(d,complaint.service_centre_id,spareId);
    if(!spare||spare.firm!==firm)return{ok:false,error:'A selected spare does not belong to this firm.'};
    const reservations=reservedFor(d,firm,complaint,spareId),reservedForComplaint=reservations.reduce((sum,row)=>sum+Number(row.quantity||0),0),reservedToConsume=Math.min(quantity,reservedForComplaint);
    usage.push({spare,stock,quantity,reservations,reservedToConsume,unreservedNeeded:quantity-reservedToConsume});
  }
  const t=now(),note=clean(i.note)||null,author=clean(i.author)||null;
  const ensureStockRow=(spareId)=>d.prepare('INSERT OR IGNORE INTO service_centre_stock (service_centre_id,spare_id,quantity,reserved_quantity,defective_quantity,used_quantity,updated_at) VALUES (?,?,0,0,0,0,?)').run(complaint.service_centre_id,spareId,t);
  d.transaction(()=>{
    for(const row of [...usage,...usedUsage])ensureStockRow(row.spare.id);
    for(const row of usage){
      let remainingReserved=row.reservedToConsume;
      for(const reservation of row.reservations){
        if(remainingReserved<=0)break;
        const take=Math.min(remainingReserved,Number(reservation.quantity));
        if(take===Number(reservation.quantity))d.prepare("UPDATE service_spare_reservations SET status='Consumed',note=coalesce(?,note),updated_at=? WHERE id=?").run(note,t,reservation.id);
        else{
          d.prepare('UPDATE service_spare_reservations SET quantity=quantity-?,updated_at=? WHERE id=?').run(take,t,reservation.id);
          d.prepare("INSERT INTO service_spare_reservations (firm,service_centre_id,spare_id,complaint_id,quantity,status,note,created_by,created_at,updated_at) VALUES (?,?,?,?,?,'Consumed',?,?,?,?)").run(firm,complaint.service_centre_id,row.spare.id,complaint.id,take,note,author,t,t);
        }
        remainingReserved-=take;
      }
      if(row.unreservedNeeded>0)d.prepare("INSERT INTO service_spare_reservations (firm,service_centre_id,spare_id,complaint_id,quantity,status,note,created_by,created_at,updated_at) VALUES (?,?,?,?,?,'Consumed',?,?,?,?)").run(firm,complaint.service_centre_id,row.spare.id,complaint.id,row.unreservedNeeded,note,author,t,t);
      const resulting=Number(row.stock.quantity)-row.quantity;
      d.prepare('UPDATE service_centre_stock SET quantity=?,reserved_quantity=max(0,coalesce(reserved_quantity,0)-?),used_quantity=coalesce(used_quantity,0)+?,updated_at=? WHERE service_centre_id=? AND spare_id=?').run(resulting,row.reservedToConsume,row.quantity,t,complaint.service_centre_id,row.spare.id);
      d.prepare("INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,reference_type,reference_id,created_by,created_at,movement_type,stock_bucket) VALUES (?,?,?,?,?,'complaint',?,?,?,'consume','fresh')").run(complaint.service_centre_id,row.spare.id,-row.quantity,resulting,note||'Consumed on complaint completion',String(complaint.id),author,t);
      const usedNow=Number(d.prepare('SELECT used_quantity FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(complaint.service_centre_id,row.spare.id)?.used_quantity||0);
      d.prepare("INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,reference_type,reference_id,created_by,created_at,movement_type,stock_bucket) VALUES (?,?,?,?,?,'complaint',?,?,?,'collected','used')").run(complaint.service_centre_id,row.spare.id,row.quantity,usedNow,'Faulty part taken out on complaint '+shownNumber(complaint),String(complaint.id),author,t);
    }
    for(const row of usedUsage){
      d.prepare('UPDATE service_centre_stock SET used_quantity=coalesce(used_quantity,0)-?,updated_at=? WHERE service_centre_id=? AND spare_id=?').run(row.quantity,t,complaint.service_centre_id,row.spare.id);
      const left=Number(d.prepare('SELECT used_quantity FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(complaint.service_centre_id,row.spare.id)?.used_quantity||0);
      d.prepare("INSERT INTO service_stock_movements (service_centre_id,spare_id,quantity_delta,resulting_quantity,reason,reference_type,reference_id,created_by,created_at,movement_type,stock_bucket) VALUES (?,?,?,?,?,'complaint',?,?,?,'consume','used')").run(complaint.service_centre_id,row.spare.id,-row.quantity,left,note||'Used spare fitted on complaint completion',String(complaint.id),author,t);
      d.prepare("INSERT INTO service_spare_reservations (firm,service_centre_id,spare_id,complaint_id,quantity,status,note,created_by,created_at,updated_at,stock_bucket) VALUES (?,?,?,?,?,'Consumed',?,?,?,?,'used')").run(firm,complaint.service_centre_id,row.spare.id,complaint.id,row.quantity,'Used spare',author,t,t);
    }
    d.prepare("UPDATE service_complaints SET status='Closed',happy_code_attempts=0,happy_code_locked_until=NULL,happy_code_verified_at=?,completion_idempotency_key=?,completion_note=?,completed_at=?,completed_by=?,customer_confirmed_at=coalesce(customer_confirmed_at,?),closed_at=?,updated_at=? WHERE id=?").run(t,idempotencyKey,note,t,author,t,t,t,complaint.id);
    d.prepare("INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,'completed',?,'Closed',?,?,?,?)").run(complaint.id,complaint.status,note||('Completed with '+(usage.length+usedUsage.length)+' spare line(s)'),author,clean(i.sourceChannel)||'mobile',t);
    keepShopMessage(d,complaint,i.shopMessage);
    releaseReservations(d,complaint,author,t);
    endOpenVisits(d,complaint,author,t,true);
    payCentreServiceFee(d,firm,complaint,author,t);
    audit(firm,'Complaints','Completed complaint','complaint',complaint.id,i.author,note);
  })();
  try{if(complaint.retailer_ledger_name)addActivity(firm,complaint.retailer_ledger_name,{module:'Service',action:'Complaint completed',status:'Closed',note:complaint.reference,author:i.author});}catch{}
  return{ok:true,id:Number(complaint.id),status:'Closed',usedSpareLines:usage.length+usedUsage.length,ledgerDebit:0};
}
function keepShopMessage(d,complaint,text){
  const words=clean(text).slice(0,600);
  if(!words&&['Resolved','Customer Confirmation Pending'].includes(complaint.status))return;
  d.prepare('UPDATE service_complaints SET shop_message=? WHERE id=?').run(words||null,complaint.id);
}
export function updateComplaintAssessment(i){const firm=firmOf(i.firm),old=find('service_complaints',i.complaintId);if(!old||old.firm!==firm)return{ok:false,error:'Complaint not found.'};if(FINAL.includes(old.status)&&i.byAdmin!==true)return{ok:false,error:'This complaint is already '+old.status.toLowerCase()+'. Only an admin can change it.'};const bad=complaintInputError(i);if(bad)return{ok:false,error:bad};
  // A field that is sent empty is emptied. A field that is not sent stays as it was.
  const pick=(key,was)=>(Object.prototype.hasOwnProperty.call(i,key)&&i[key]!==undefined&&i[key]!==null?clean(i[key])||null:was);
  const confidence=i.diagnosisConfidence==null?old.diagnosis_confidence:i.diagnosisConfidence===''?NaN:Math.max(0,Math.min(1,Number(i.diagnosisConfidence))),suggested=Array.isArray(i.suggestedParts)?i.suggestedParts.map(clean).filter(Boolean):JSON.parse(old.suggested_parts_json||'[]'),troubleshooting=Array.isArray(i.troubleshooting)?i.troubleshooting.map(clean).filter(Boolean):JSON.parse(old.troubleshooting_json||'[]'),t=now(),d=db();d.transaction(()=>{d.prepare('UPDATE service_complaints SET address=?,city=?,area=?,product_category=?,model=?,invoice_number=?,purchase_date=?,warranty_status=?,suspected_issue=?,diagnosis_confidence=?,suggested_parts_json=?,troubleshooting_json=?,assessment_updated_at=?,updated_at=? WHERE id=?').run(pick('address',old.address),pick('city',old.city),pick('area',old.area),pick('productCategory',old.product_category),pick('model',old.model),pick('invoiceNumber',old.invoice_number),pick('purchaseDate',old.purchase_date),pick('warrantyStatus',old.warranty_status)||'Needs Verification',pick('suspectedIssue',old.suspected_issue),Number.isFinite(confidence)?confidence:null,JSON.stringify(suggested),JSON.stringify(troubleshooting),t,t,old.id);d.prepare('INSERT INTO complaint_events (complaint_id,event_type,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?)').run(old.id,'assessment_updated',old.status,clean(i.note)||clean(i.suspectedIssue)||'Assessment updated',clean(i.author)||null,clean(i.sourceChannel)||'staff',t);audit(firm,'Complaints','Updated assessment','complaint',old.id,i.author,clean(i.suspectedIssue)||null);})();return{ok:true};}
export function addComplaintAttachment(i){const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId);if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};const filename=clean(i.filename),storagePath=clean(i.storagePath);if(!filename||!storagePath)return{ok:false,error:'Attachment details are required.'};const r=db().prepare('INSERT INTO service_attachments (complaint_id,filename,mime_type,storage_path,source_channel,created_at) VALUES (?,?,?,?,?,?)').run(complaint.id,filename,clean(i.mimeType)||null,storagePath,clean(i.sourceChannel)||'staff',now());audit(firm,'Complaints','Attached media','complaint_attachment',r.lastInsertRowid,i.author,filename);try{if(complaint.retailer_ledger_name)addActivity(firm,complaint.retailer_ledger_name,{module:'Service',action:'Complaint media attached',note:filename,author:i.author});}catch{}return{ok:true,id:Number(r.lastInsertRowid)};}
export function complaintAttachment(firm,id){const f=firmOf(firm);return db().prepare('SELECT a.* FROM service_attachments a JOIN service_complaints c ON c.id=a.complaint_id WHERE a.id=? AND c.firm=?').get(Number(id),f)||null;}
export function listComplaintAttachments(firm,complaintId){const f=firmOf(firm);return{rows:db().prepare('SELECT a.id,a.filename,a.mime_type,a.source_channel,a.created_at FROM service_attachments a JOIN service_complaints c ON c.id=a.complaint_id WHERE a.complaint_id=? AND c.firm=? ORDER BY a.created_at DESC').all(Number(complaintId),f)}}
export function addReplacementAttachment(i){const firm=firmOf(i.firm),replacement=find('replacement_cases',i.replacementId);if(!replacement||replacement.firm!==firm)return{ok:false,error:'Replacement case not found.'};const filename=clean(i.filename),storagePath=clean(i.storagePath);if(!filename||!storagePath)return{ok:false,error:'Attachment details are required.'};const r=db().prepare('INSERT INTO replacement_attachments (replacement_id,filename,mime_type,storage_path,source_channel,created_at) VALUES (?,?,?,?,?,?)').run(replacement.id,filename,clean(i.mimeType)||null,storagePath,clean(i.sourceChannel)||'staff',now());audit(firm,'Replacements','Attached evidence','replacement_attachment',r.lastInsertRowid,i.author,filename);try{if(replacement.retailer_ledger_name)addActivity(firm,replacement.retailer_ledger_name,{module:'Replacement',action:'Replacement evidence attached',note:filename,author:i.author});}catch{}return{ok:true,id:Number(r.lastInsertRowid)};}
export function replacementAttachment(firm,id){const f=firmOf(firm);return db().prepare('SELECT a.* FROM replacement_attachments a JOIN replacement_cases r ON r.id=a.replacement_id WHERE a.id=? AND r.firm=?').get(Number(id),f)||null;}
export function listReplacementAttachments(firm,replacementId){const f=firmOf(firm);return{rows:db().prepare('SELECT a.id,a.filename,a.mime_type,a.source_channel,a.created_at FROM replacement_attachments a JOIN replacement_cases r ON r.id=a.replacement_id WHERE a.replacement_id=? AND r.firm=? ORDER BY a.created_at DESC').all(Number(replacementId),f)}}
function serviceFeeOf(d,complaint){
  if(complaint.service_fee!==null&&complaint.service_fee!==undefined)return Number(complaint.service_fee)||0;
  const legacy=d.prepare("SELECT r.payload_json FROM service_legacy_identity_map m JOIN service_legacy_records r ON r.firm=m.firm AND r.collection_name='complaints' AND r.legacy_id=m.legacy_id WHERE m.firm=? AND m.entity_type='service_complaint' AND m.canonical_id=?").get(complaint.firm,complaint.id);
  if(legacy){try{const fee=Number(JSON.parse(legacy.payload_json).serviceFee);if(Number.isFinite(fee)&&fee>=0)return fee;}catch{}}
  return Number(profile().service.feeTown)||0;
}
/** The payout row of a job that still counts, and how many it had. An undone row and its undo stay as they are. */
function payoutRows(d,firm,complaintId){
  const rows=d.prepare("SELECT e.*,EXISTS(SELECT 1 FROM service_centre_ledger_entries u WHERE u.firm=e.firm AND u.idempotency_key='reverse:'||e.id) undone FROM service_centre_ledger_entries e WHERE e.firm=? AND (e.idempotency_key=? OR e.idempotency_key LIKE ?) ORDER BY e.id").all(firm,'close-fee:'+complaintId,'close-fee:'+complaintId+':%');
  return{live:rows.filter((r)=>!r.undone).pop()||null,count:rows.length};
}
function payCentreServiceFee(d,firm,complaint,author,t,again=0){
  if(!complaint.service_centre_id)return;
  if(Number(complaint.fee_hold)===1)return; // The centre made this complaint itself. The office agrees to the payout first.
  const fee=serviceFeeOf(d,complaint);if(!(fee>0))return;
  d.prepare("INSERT OR IGNORE INTO service_centre_ledger_entries (firm,service_centre_id,entry_type,amount,reason,reference,actor_name,created_at,source_type,source_id,idempotency_key) VALUES (?,?,'credit',?,?,?,?,?,'complaint',?,?)").run(firm,complaint.service_centre_id,fee,'Payout: complaint '+shownNumber(complaint)+(complaint.customer_name?' ('+complaint.customer_name+')':''),shownNumber(complaint),clean(author)||null,t,String(complaint.id),'close-fee:'+complaint.id+(again?':'+again:''));
}
export function officeCloseComplaint(i){
  const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(complaint.status==='Closed')return{ok:true,id:Number(complaint.id),unchanged:true};
  if(['Rejected','Cancelled'].includes(complaint.status))return{ok:false,error:'This complaint is already '+complaint.status.toLowerCase()+'.'};
  if(i.payout!==undefined&&i.payout!==null&&i.payout!==''){const set=setComplaintPayout({firm,complaintId:complaint.id,amount:i.payout,author:i.author,sourceChannel:i.sourceChannel});if(!set.ok)return set;}
  const fresh=find('service_complaints',complaint.id),t=now(),d=db(),note=clean(i.note)||null,author=clean(i.author)||null;
  d.transaction(()=>{
    d.prepare("UPDATE service_complaints SET status='Closed',completion_note=coalesce(?,completion_note),resolved_at=coalesce(resolved_at,?),closed_at=?,updated_at=? WHERE id=?").run(note,t,t,t,complaint.id);
    d.prepare("INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,'closed_by_office',?,'Closed',?,?,?,?)").run(complaint.id,complaint.status,'Closed by the office (no Happy Code)'+(note?': '+note:''),author,clean(i.sourceChannel)||'staff',t);
    keepShopMessage(d,complaint,i.shopMessage??note);
    releaseReservations(d,complaint,author,t);
    endOpenVisits(d,complaint,author,t,true);
    payCentreServiceFee(d,firm,fresh,author,t);
    audit(firm,'Complaints','Closed by the office','complaint',complaint.id,i.author,note);
  })();
  try{if(complaint.retailer_ledger_name)addActivity(firm,complaint.retailer_ledger_name,{module:'Service',action:'Complaint status: Closed',status:'Closed',note:note,author:i.author});}catch{}
  return{ok:true,id:Number(complaint.id),status:'Closed'};
}
export function setComplaintPayout(i){
  const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId),amount=Number(i.amount);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(i.amount===''||i.amount===null||i.amount===undefined||!Number.isFinite(amount)||amount<0)return{ok:false,error:'The payout should be a number, 0 or more.'};
  if(amount>100000)return{ok:false,error:'The payout is too big. The most for one job is ₹1,00,000.'};
  const value=Math.round(amount*100)/100,old=complaint.service_fee==null?null:Number(complaint.service_fee),t=now(),d=db(),author=clean(i.author)||null;
  const {live:paid,count}=payoutRows(d,firm,complaint.id);
  if(old===value&&!Number(complaint.fee_hold)&&(paid?Number(paid.amount)===value:!count||!value))return{ok:true,id:Number(complaint.id),unchanged:true,payout:value};
  d.transaction(()=>{
    d.prepare('UPDATE service_complaints SET service_fee=?,fee_hold=0,updated_at=? WHERE id=?').run(value,t,complaint.id);
    if(paid)d.prepare('UPDATE service_centre_ledger_entries SET amount=? WHERE id=?').run(value,paid.id);
    else if(complaint.status==='Closed')payCentreServiceFee(d,firm,{...complaint,service_fee:value,fee_hold:0},author,t,count);
    d.prepare("INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,'payout_set',?,?,?,?,?,?)").run(complaint.id,complaint.status,complaint.status,'Payout set to ₹'+value+(old!=null&&old!==value?' (was ₹'+old+')':''),author,clean(i.sourceChannel)||'staff',t);
    audit(firm,'Complaints','Payout set','complaint',complaint.id,i.author,String(value));
  })();
  return{ok:true,id:Number(complaint.id),payout:value};
}
export function tagComplaintForReplacement(i){
  const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId),d=db();
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  const live=d.prepare("SELECT id,reference,status FROM replacement_cases WHERE firm=? AND complaint_id=? AND status NOT IN ('Rejected','Cancelled') ORDER BY id DESC LIMIT 1").get(firm,complaint.id);
  if(live)return{ok:true,id:Number(live.id),reference:live.reference,complaintId:Number(complaint.id),alreadyTagged:true};
  const product=clean(complaint.product_name)||(complaint.service_product_id?clean(d.prepare('SELECT item_name FROM service_products WHERE id=?').get(complaint.service_product_id)?.item_name):'')||clean(complaint.model);
  const note=clean(i.note),reason='Tagged for replacement from complaint '+(clean(complaint.legacy_reference)||complaint.reference)+(note?': '+note:'');
  const made=createReplacementCase({firm,complaintId:complaint.id,reason,requestedItemName:product||'Product',customerName:complaint.customer_name||undefined,phone:complaint.phone||undefined,warrantyStatus:complaint.warranty_status||undefined,purchaseDate:complaint.purchase_date||undefined,author:i.author});
  if(!made?.ok)return made;
  d.prepare("INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,'tagged_replacement',?,?,?,?,?,?)").run(complaint.id,complaint.status,complaint.status,'Tagged: Replacement. Sent for replacement as '+made.reference+(note?': '+note:''),clean(i.author)||null,clean(i.sourceChannel)||'staff',now());
  return{ok:true,id:made.id,reference:made.reference,complaintId:Number(complaint.id)};
}
export function replacementTagFy(at=new Date()){const y=at.getMonth()>=3?at.getFullYear():at.getFullYear()-1;return y+'-'+String((y+1)%100).padStart(2,'0');}
export const replacementTagLabel=(seq,fy)=>seq?String(seq).padStart(4,'0')+'/'+fy:'';
export function nextReplacementTagSeq(firm,fy=replacementTagFy()){return Number(db().prepare('SELECT max(tag_seq) n FROM service_replacement_tags WHERE firm=? AND tag_fy=?').get(firmOf(firm),fy)?.n||0)+1;}
export function requestReplacementTag(i){
  const firm=firmOf(i.firm),d=db(),complaint=find('service_complaints',i.complaintId);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(complaint.status==='Cancelled')return{ok:false,error:'This complaint was deleted.'};
  const old=d.prepare('SELECT * FROM service_replacement_tags WHERE firm=? AND complaint_id=?').get(firm,complaint.id);
  if(old&&(old.status==='Pending'||old.status==='Approved')){
    // The same request sent twice is fine. Another number, count or bill is not saved, so say it.
    const given=(v)=>v!==undefined&&v!==null&&clean(v)!=='';
    const other=(given(i.quantity)&&Number(i.quantity)!==Number(old.quantity||1))
      ||(old.status==='Approved'&&given(i.tagNumber)&&parseInt(clean(i.tagNumber),10)!==Number(old.tag_seq))
      ||(given(i.billNumber)&&clean(i.billNumber).slice(0,80)!==clean(complaint.invoice_number))||(given(i.warrantyCardNumber)&&clean(i.warrantyCardNumber).slice(0,80)!==clean(complaint.warranty_card_number));
    if(other){const n=Number(old.quantity)||1;return{ok:false,error:'This complaint already has a replacement tag'+(old.tag_seq?' '+replacementTagLabel(old.tag_seq,old.tag_fy):' waiting for approval')+' for '+n+(n===1?' piece':' pieces')+'. Nothing was changed.'};}
    return{ok:true,id:Number(old.id),status:old.status,already:true};
  }
  const qty=i.quantity===undefined||i.quantity===null||i.quantity===''?1:wholePieces(i.quantity);
  if(qty===null||qty>999)return{ok:false,error:'Pieces must be a whole number from 1 to 999.'};
  const bill=clean(i.billNumber).slice(0,80),card=clean(i.warrantyCardNumber).slice(0,80),t=now();
  if(bill||card)d.prepare('UPDATE service_complaints SET invoice_number=coalesce(?,invoice_number),warranty_card_number=coalesce(?,warranty_card_number),updated_at=? WHERE id=?').run(bill||null,card||null,t,complaint.id);
  const fresh=find('service_complaints',complaint.id);
  if(!clean(fresh.invoice_number)&&!clean(fresh.warranty_card_number))return{ok:false,error:'Write the bill number or the warranty card number first.'};
  const reason=clean(i.reason).slice(0,500)||null,author=clean(i.author)||null;
  if(old)d.prepare("UPDATE service_replacement_tags SET status='Pending',quantity=?,reason=?,requested_by=?,requested_at=?,decided_by=NULL,decided_at=NULL,decision_note=NULL,updated_at=? WHERE id=?").run(qty,reason,author,t,t,old.id);
  else d.prepare("INSERT INTO service_replacement_tags (firm,complaint_id,status,quantity,reason,requested_by,requested_at,created_at,updated_at) VALUES (?,?,'Pending',?,?,?,?,?,?)").run(firm,complaint.id,qty,reason,author,t,t,t);
  d.prepare("INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,'replacement_tag_requested',?,?,?,?,?,?)").run(complaint.id,complaint.status,complaint.status,'Replacement tag issued, waiting for admin approval'+(reason?': '+reason:''),author,clean(i.sourceChannel)||'staff',t);
  audit(firm,'Complaints','Issued replacement tag','complaint',complaint.id,i.author,reason);
  const row=d.prepare('SELECT id FROM service_replacement_tags WHERE firm=? AND complaint_id=?').get(firm,complaint.id);
  return{ok:true,id:Number(row.id),status:'Pending',complaintId:Number(complaint.id),reference:clean(complaint.legacy_reference)||complaint.reference};
}
/** Asking for a tag and approving it as one step: when the number is refused, nothing is kept. */
export function issueReplacementTag(i){
  let out=null;const undo=new Error('undo');
  try{db().transaction(()=>{
    out=requestReplacementTag(i);
    if(out.ok&&out.status==='Pending')out=decideReplacementTag({...i,decision:'APPROVED',note:null});
    if(!out.ok)throw undo;
  })();}catch(error){if(error!==undo)throw error;}
  return out;
}
export function decideReplacementTag(i){
  const firm=firmOf(i.firm),d=db(),complaint=find('service_complaints',i.complaintId);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  const tag=d.prepare('SELECT * FROM service_replacement_tags WHERE firm=? AND complaint_id=?').get(firm,complaint.id);
  if(!tag)return{ok:false,error:'No replacement tag was issued on this complaint.'};
  if(tag.status==='Approved')return{ok:true,status:'Approved',tagNumber:replacementTagLabel(tag.tag_seq,tag.tag_fy),already:true};
  if(tag.status!=='Pending')return{ok:false,error:'This tag was refused. Issue it again first.'};
  const t=now(),author=clean(i.author)||null,note=clean(i.note).slice(0,500)||null;
  if(!/^approv/i.test(clean(i.decision))){
    d.prepare("UPDATE service_replacement_tags SET status='Refused',decided_by=?,decided_at=?,decision_note=?,updated_at=? WHERE id=?").run(author,t,note,t,tag.id);
    d.prepare("INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,'replacement_tag_refused',?,?,?,?,?,?)").run(complaint.id,complaint.status,complaint.status,'Replacement tag refused'+(note?': '+note:''),author,clean(i.sourceChannel)||'staff',t);
    audit(firm,'Complaints','Refused replacement tag','complaint',complaint.id,i.author,note);
    return{ok:true,status:'Refused'};
  }
  const fy=replacementTagFy(),next=nextReplacementTagSeq(firm,fy),typed=clean(i.tagNumber),asked=Number(typed),seq=typed?asked:next;
  if(!Number.isInteger(seq)||seq<1)return{ok:false,error:'The tag number must be a whole number, 1 or more.'};
  if(seq>99999)return{ok:false,error:'That tag number is too big.'};
  if(d.prepare('SELECT 1 FROM service_replacement_tags WHERE firm=? AND tag_fy=? AND tag_seq=? AND id<>?').get(firm,fy,seq,tag.id))return{ok:false,error:'Tag number '+replacementTagLabel(seq,fy)+' is already used. The next free one is '+replacementTagLabel(next,fy)+'.'};
  const made=tagComplaintForReplacement({firm,complaintId:complaint.id,note:tag.reason,author:i.author,sourceChannel:i.sourceChannel});
  if(!made?.ok)return made;
  d.prepare('UPDATE replacement_cases SET approved_by=coalesce(approved_by,?),approved_at=coalesce(approved_at,?),requested_quantity=? WHERE id=?').run(author,t,Number(tag.quantity)||1,made.id);
  d.prepare("UPDATE service_replacement_tags SET status='Approved',tag_fy=?,tag_seq=?,decided_by=?,decided_at=?,decision_note=?,replacement_case_id=?,updated_at=? WHERE id=?").run(fy,seq,author,t,note,made.id,t,tag.id);
  const label=replacementTagLabel(seq,fy);
  d.prepare("INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,'replacement_tag_approved',?,?,?,?,?,?)").run(complaint.id,complaint.status,complaint.status,'Replacement tag '+label+' approved'+(note?': '+note:''),author,clean(i.sourceChannel)||'staff',t);
  audit(firm,'Complaints','Approved replacement tag','complaint',complaint.id,i.author,label);
  return{ok:true,status:'Approved',tagNumber:label,replacementId:made.id,replacementReference:made.reference};
}
export function assignComplaintServiceCentre(i){
  const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId),centre=find('service_centres',i.serviceCentreId);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(!centre||centre.firm!==firm||!centre.active)return{ok:false,error:'Active service centre not found.'};
  const fee=Number(i.serviceFee),feeGiven=i.serviceFee!==undefined&&i.serviceFee!==null&&i.serviceFee!==''&&Number.isFinite(fee)&&fee>=0,final=['Closed','Rejected','Cancelled'].includes(complaint.status);
  const waiting=['New','Verification Pending','Escalated'].includes(complaint.status);
  if(Number(complaint.service_centre_id)===centre.id&&!waiting&&(!feeGiven||final||Number(complaint.service_fee)===fee))return{ok:true,id:complaint.id,unchanged:true};
  if(final)return{ok:false,error:'This complaint is already '+complaint.status.toLowerCase()+'.'};
  // The held spares, the technician and the visits belong to the old centre, so they do not go along to the new one.
  const moved=Number(complaint.service_centre_id||0)!==centre.id,tech=complaint.technician_id?find('service_technicians',complaint.technician_id):null;
  const dropTech=moved&&!!complaint.technician_id&&(!!complaint.service_centre_id||(!!tech?.service_centre_id&&Number(tech.service_centre_id)!==centre.id));
  const t=now(),d=db(),status=waiting||(moved&&complaint.service_centre_id&&['Technician Assigned','Visit scheduled','In progress'].includes(complaint.status))?'Assigned':complaint.status;
  let freed=0,visitsEnded=0;
  d.transaction(()=>{
    if(moved){freed=releaseReservations(d,complaint,i.author,t,centre.id);if(complaint.service_centre_id||dropTech)visitsEnded=endOpenVisits(d,complaint,i.author,t);}
    if(dropTech)d.prepare('UPDATE service_complaints SET technician_id=NULL,assigned_technician=NULL,visit_scheduled_at=NULL WHERE id=?').run(complaint.id);
    d.prepare('UPDATE service_complaints SET service_centre_id=?,status=?,service_fee=CASE WHEN ? THEN ? ELSE service_fee END,assigned_at=coalesce(assigned_at,?),first_response_at=coalesce(first_response_at,?),updated_at=? WHERE id=?').run(centre.id,status,feeGiven?1:0,feeGiven?fee:null,t,t,t,complaint.id);
    if(Number(complaint.service_centre_id)!==centre.id||status!==complaint.status)d.prepare('INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?,?)').run(complaint.id,'centre_assigned',complaint.status,status,'Assigned to '+centre.ledger_name+(freed?'. '+freed+' held spare'+(freed===1?'':'s')+' went back to free stock at the old centre':'')+(dropTech?'. Technician '+(tech?.name||'')+' was taken off the job':''),clean(i.author)||null,clean(i.sourceChannel)||'staff',t);
    audit(firm,'Complaints','Assigned to service centre','complaint',complaint.id,i.author,centre.ledger_name);
  })();
  return{ok:true,id:complaint.id,sparesFreed:freed,visitsEnded,technicianCleared:dropTech};
}
export function addComplaintRemark(i){
  const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId),note=clean(i.note);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(!note)return{ok:true,id:complaint.id,unchanged:true};
  const last=db().prepare("SELECT note FROM complaint_events WHERE complaint_id=? AND note IS NOT NULL ORDER BY created_at DESC,id DESC LIMIT 1").get(complaint.id);
  if(last?.note===note)return{ok:true,id:complaint.id,unchanged:true};
  db().prepare("INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,'remark',?,?,?,?,?,?)").run(complaint.id,complaint.status,complaint.status,note,clean(i.author)||null,clean(i.sourceChannel)||'staff',now());
  return{ok:true,id:complaint.id};
}
export const FINISHED_COMPLAINT_STATUSES=['Resolved','Closed','Cancelled','Rejected'];
export function archiveFinishedComplaints(i){
  const firm=firmOf(i.firm),d=db(),t=now(),marks=FINISHED_COMPLAINT_STATUSES.map(()=>'?').join(',');
  const ids=d.prepare(`SELECT id FROM service_complaints WHERE firm=? AND archived_at IS NULL AND status IN (${marks})`).all(firm,...FINISHED_COMPLAINT_STATUSES).map((r)=>r.id);
  if(i.dryRun){
    const toClose=d.prepare("SELECT count(*) n FROM service_complaints WHERE firm=? AND archived_at IS NULL AND status='Resolved'").get(firm).n;
    return{ok:true,count:ids.length,toClose};
  }
  d.transaction(()=>{
    for(const id of ids)d.prepare('UPDATE service_complaints SET archived_at=? WHERE id=?').run(t,id);
    if(ids.length)d.prepare('INSERT INTO customer_operations_audit_log (firm,module,action,entity_type,entity_id,note,author,created_at) VALUES (?,?,?,?,?,?,?,?)').run(firm,'Service','Cleared finished complaints','service_complaint',String(ids.length),JSON.stringify(ids).slice(0,4000),clean(i.author)||null,t);
  })();
  return{ok:true,deleted:ids.length,batch:t};
}
export function listArchivedComplaints({firm:firmName,limit=20}){
  const firm=firmOf(firmName),d=db();
  const who=d.prepare("SELECT author FROM customer_operations_audit_log WHERE firm=? AND action='Cleared finished complaints' AND created_at=? LIMIT 1");
  const names=d.prepare('SELECT coalesce(legacy_reference,reference) ref FROM service_complaints WHERE firm=? AND archived_at=? ORDER BY id LIMIT 12');
  const rows=d.prepare('SELECT archived_at at,count(*) cases FROM service_complaints WHERE firm=? AND archived_at IS NOT NULL GROUP BY archived_at ORDER BY archived_at DESC LIMIT ?').all(firm,limit);
  return{ok:true,rows:rows.map((r)=>({batch:r.at,at:r.at,cases:r.cases,by:who.get(firm,r.at)?.author||null,references:names.all(firm,r.at).map((n)=>n.ref)}))};
}
export function restoreArchivedComplaints(i){
  const firm=firmOf(i.firm),batch=clean(i.batch),d=db(),t=now();
  const ids=batch?d.prepare('SELECT id FROM service_complaints WHERE firm=? AND archived_at=?').all(firm,batch).map((r)=>r.id):[];
  if(!ids.length)return{ok:false,error:'Nothing to put back in that deletion.'};
  d.transaction(()=>{
    d.prepare('UPDATE service_complaints SET archived_at=NULL WHERE firm=? AND archived_at=?').run(firm,batch);
    d.prepare('INSERT INTO customer_operations_audit_log (firm,module,action,entity_type,entity_id,note,author,created_at) VALUES (?,?,?,?,?,?,?,?)').run(firm,'Service','Put back finished complaints','service_complaint',String(ids.length),JSON.stringify(ids).slice(0,4000),clean(i.author)||null,t);
  })();
  return{ok:true,restored:ids.length};
}
export function deleteComplaintFromPhone(i){
  const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(complaint.status==='Cancelled')return{ok:true,id:complaint.id,unchanged:true};
  const t=now(),d=db(),note=clean(i.note);
  d.transaction(()=>{
    d.prepare("UPDATE service_complaints SET status='Cancelled',updated_at=? WHERE id=?").run(t,complaint.id);
    releaseReservations(d,complaint,i.author,t);
    endOpenVisits(d,complaint,i.author,t);
    d.prepare('INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?,?)').run(complaint.id,'deleted',complaint.status,'Cancelled','Deleted'+(note?': '+note:''),clean(i.author)||null,clean(i.sourceChannel)||'staff',t);
    audit(firm,'Complaints','Deleted from the Service app','complaint',complaint.id,i.author,note||null);
  })();
  return{ok:true,id:complaint.id};
}
const TAG_STATUSES=['SUBMITTED','APPROVED','REJECTED','CORRECTION_REQUIRED'];
export function upsertTagRequest(i){
  const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId),reason=clean(i.reason);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(!reason)return{ok:false,error:'Write why the tag is needed.'};
  const t=now(),d=db();
  d.prepare("INSERT INTO service_tag_requests (firm,complaint_id,status,reason,has_photos,requested_by,created_at,updated_at) VALUES (?,?,'SUBMITTED',?,?,?,?,?) ON CONFLICT(firm,complaint_id) DO UPDATE SET status='SUBMITTED',reason=excluded.reason,has_photos=max(has_photos,excluded.has_photos),requested_by=excluded.requested_by,updated_at=excluded.updated_at").run(firm,complaint.id,reason,i.hasPhotos?1:0,clean(i.author)||null,t,t);
  d.prepare('INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?,?)').run(complaint.id,'tag_requested',complaint.status,complaint.status,'Warranty claim tag asked for: '+reason,clean(i.author)||null,clean(i.sourceChannel)||'staff',t);
  return{ok:true,id:complaint.id};
}
export function resolveTagRequest(i){
  const firm=firmOf(i.firm),status=clean(i.status).toUpperCase(),row=db().prepare('SELECT * FROM service_tag_requests WHERE firm=? AND complaint_id=?').get(firm,Number(i.complaintId));
  if(!row)return{ok:false,error:'This tag request has not reached the server yet.'};
  if(!TAG_STATUSES.includes(status)||status==='SUBMITTED')return{ok:false,error:'Approve, refuse or ask for a correction.'};
  const t=now(),remarks=clean(i.remarks);
  db().prepare('UPDATE service_tag_requests SET status=?,admin_remarks=?,resolved_by=?,updated_at=? WHERE id=?').run(status,remarks||null,clean(i.author)||null,t,row.id);
  db().prepare('INSERT INTO complaint_events (complaint_id,event_type,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?)').run(row.complaint_id,'tag_'+status.toLowerCase(),'Warranty claim tag '+status.toLowerCase().replace('_',' ')+(remarks?': '+remarks:''),clean(i.author)||null,clean(i.sourceChannel)||'staff',t);
  return{ok:true,id:row.complaint_id};
}
export function listTagRequests(firm){return{rows:db().prepare('SELECT * FROM service_tag_requests WHERE firm=? ORDER BY updated_at DESC').all(firmOf(firm))};}
export function returnComplaintFromCentre(i){
  const firm=firmOf(i.firm),complaint=find('service_complaints',i.complaintId);
  if(!complaint||complaint.firm!==firm)return{ok:false,error:'Complaint not found.'};
  if(['Resolved','Customer Confirmation Pending','Closed','Rejected','Cancelled'].includes(complaint.status))return{ok:false,error:'This complaint is already '+complaint.status.toLowerCase()+'.'};
  const centre=complaint.service_centre_id?find('service_centres',complaint.service_centre_id):null,t=now(),d=db(),note=clean(i.note);
  d.transaction(()=>{
    d.prepare("UPDATE service_complaints SET service_centre_id=NULL,technician_id=NULL,assigned_technician=NULL,status='Verification Pending',updated_at=? WHERE id=?").run(t,complaint.id);
    releaseReservations(d,complaint,i.author,t);
    endOpenVisits(d,complaint,i.author,t);
    d.prepare('INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?,?)').run(complaint.id,'centre_returned',complaint.status,'Verification Pending',(centre?'Returned by '+centre.ledger_name:'Returned by the centre')+(note?': '+note:''),clean(i.author)||null,clean(i.sourceChannel)||'staff',t);
    audit(firm,'Complaints','Returned by service centre','complaint',complaint.id,i.author,note||null);
  })();
  return{ok:true,id:complaint.id};
}
export function transitionComplaint(i){const firm=firmOf(i.firm),old=find('service_complaints',i.complaintId),next=clean(i.status);if(!old||old.firm!==firm)return{ok:false,error:'Complaint not found.'};if(!complaintNext[old.status]?.includes(next))return{ok:false,error:'Cannot move '+old.status+' to '+next+'.'};if((['Assigned','Technician Assigned'].includes(next)||(old.status==='Escalated'&&next==='In progress'))&&!old.service_centre_id&&i.sourceChannel!=='mobile-service-app')return{ok:false,error:'Choose the service centre first (Send to a centre).'};if(next==='Closed')return i.byAdmin===true?(clean(i.note)?officeCloseComplaint({...i,shopMessage:clean(i.shopMessage)}):{ok:false,error:'Write why it is closed without the Happy Code.'}):{ok:false,error:'Finish the job with the customer’s Happy Code. Only an admin can close it without the code.'};if(i.sourceChannel!=='mobile-service-app'){if(next==='Technician Assigned'&&!old.technician_id)return i.technicianId?assignComplaintTechnician(i):{ok:false,error:'Choose the technician first.'};if(next==='Visit scheduled'){const technicianId=i.technicianId||old.technician_id;if(!technicianId)return{ok:false,error:'Choose the technician who will visit.'};if(!clean(i.scheduledAt))return{ok:false,error:'Choose the date and time of the visit.'};const badTime=visitTimeError(clean(i.scheduledAt),i.anyPastTime)||sameTimeVisit(old.id,clean(i.scheduledAt));if(badTime)return{ok:false,error:badTime};if(Number(technicianId)!==Number(old.technician_id)){const put=assignComplaintTechnician({...i,technicianId});if(!put.ok)return put;}return createServiceVisit({...i,technicianId});}}const t=now(),d=db(),first=old.first_response_at||t,assigned=old.assigned_at||(['Assigned','Technician Assigned'].includes(next)?t:null),visit=old.visit_scheduled_at||(next==='Visit scheduled'?t:null),started=old.work_started_at||(next==='In progress'?t:null),resolved=old.resolved_at||(next==='Resolved'?t:null),confirmed=old.customer_confirmed_at||(next==='Closed'?t:null),escalated=old.escalated_at||(next==='Escalated'?t:null),closed=next==='Closed'?t:old.closed_at;d.transaction(()=>{d.prepare('UPDATE service_complaints SET status=?,first_response_at=?,assigned_at=?,visit_scheduled_at=?,work_started_at=?,resolved_at=?,customer_confirmed_at=?,escalated_at=?,closed_at=?,updated_at=? WHERE id=?').run(next,first,assigned,visit,started,resolved,confirmed,escalated,closed,t,old.id);d.prepare('INSERT INTO complaint_events (complaint_id,event_type,from_status,to_status,note,actor_name,source_channel,created_at) VALUES (?,?,?,?,?,?,?,?)').run(old.id,'status_changed',old.status,next,clean(i.note)||null,clean(i.author)||null,clean(i.sourceChannel)||'staff',t);if(['Resolved','Closed','Rejected','Cancelled'].includes(next))keepShopMessage(d,old,i.shopMessage);audit(firm,'Complaints','Status changed to '+next,'complaint',old.id,i.author,clean(i.note)||null);if(FINAL.includes(next)){releaseReservations(d,old,i.author,t);endOpenVisits(d,old,i.author,t);}})();try{if(old.retailer_ledger_name)addActivity(firm,old.retailer_ledger_name,{module:'Service',action:'Complaint status: '+next,status:next,note:clean(i.note)||null,author:i.author});}catch{}return{ok:true};}
export function replacementRiskAssessment(firm,input={}){const f=firmOf(firm),d=db(),serial=clean(input.serialNumber),invoice=clean(input.invoiceNumber),retailer=clean(input.retailerLedgerName),product=clean(input.requestedItemName);const flags=[];if(!serial)flags.push({code:'MISSING_SERIAL',severity:'medium',label:'Serial/QR evidence missing'});if(!invoice)flags.push({code:'MISSING_INVOICE',severity:'medium',label:'Purchase invoice evidence missing'});if(serial){const match=d.prepare("SELECT reference,status FROM replacement_cases WHERE firm=? AND lower(coalesce(serial_number,''))=lower(?) ORDER BY created_at DESC LIMIT 1").get(f,serial);if(match)flags.push({code:'REPEATED_SERIAL',severity:/closed|rejected|cancelled/i.test(match.status)?'high':'critical',label:'Serial already appears in '+match.reference,reference:match.reference,status:match.status});}if(invoice&&retailer){const match=d.prepare("SELECT reference,status FROM replacement_cases WHERE firm=? AND lower(coalesce(invoice_number,''))=lower(?) AND lower(retailer_ledger_name) IN (SELECT lower(value) FROM json_each(?)) ORDER BY created_at DESC LIMIT 1").get(f,invoice,shopNamesJson(f,retailer));if(match)flags.push({code:'REUSED_INVOICE',severity:'high',label:'Invoice already used in '+match.reference,reference:match.reference,status:match.status});}if(retailer&&product){const recent=d.prepare("SELECT count(*) count FROM replacement_cases WHERE firm=? AND lower(retailer_ledger_name) IN (SELECT lower(value) FROM json_each(?)) AND lower(coalesce(requested_item_name,''))=lower(?) AND created_at>=datetime('now','-365 days')").get(f,shopNamesJson(f,retailer),product).count;if(recent>=2)flags.push({code:'REPEAT_CUSTOMER_PRODUCT',severity:'high',label:recent+' prior replacement requests for this customer/product',count:recent});}return{flags,reviewRequired:flags.some((flag)=>flag.severity==='high'||flag.severity==='critical')};}
export function createReplacementCase(i){const firm=firmOf(i.firm),d=db(),complaint=i.complaintId?find('service_complaints',i.complaintId):null,reason=clean(i.reason);if(i.complaintId&&(!complaint||complaint.firm!==firm))return{ok:false,error:'Complaint not found.'};if(!reason)return{ok:false,error:'Provide a replacement reason.'};const long=tooLong(i,CASE_TEXT);if(long)return{ok:false,error:long};if(wholePieces(i.requestedQuantity)===null)return{ok:false,error:PIECES_ERROR};if([i.invoiceDate,i.purchaseDate].some((v)=>clean(v)&&!pastTime(v)))return{ok:false,error:'Pick a real bill date that is not in the future.'};if(complaint){const active=d.prepare("SELECT reference FROM replacement_cases WHERE complaint_id=? AND status NOT IN ('Rejected','Cancelled','Closed')").get(complaint.id);if(active)return{ok:false,error:'Replacement '+active.reference+' is already active.'};}const retailer=clean(i.retailerLedgerName)||complaint?.retailer_ledger_name||'',customer=clean(i.customerName)||complaint?.customer_name||retailer,phone=clean(i.phone)||complaint?.phone||'',product=clean(i.requestedItemName)||complaint?.product_name||'',serial=clean(i.serialNumber)||complaint?.serial_number||'',invoice=clean(i.invoiceNumber)||complaint?.invoice_number||'',quantity=wholePieces(i.requestedQuantity);if(!complaint&&(!customer||!product))return{ok:false,error:'Direct replacement requests require customer and product.'};const risk=replacementRiskAssessment(firm,{serialNumber:serial,invoiceNumber:invoice,retailerLedgerName:retailer,requestedItemName:product});const activeSerial=risk.flags.find((flag)=>flag.code==='REPEATED_SERIAL'&&flag.severity==='critical');if(activeSerial)return{ok:false,error:'An active replacement already uses this serial: '+activeSerial.reference+'.'};const t=now(),reference=ref('RC','replacement_cases');const r=d.transaction(()=>{const x=d.prepare('INSERT INTO replacement_cases (reference,firm,complaint_id,retailer_ledger_name,customer_name,phone,status,priority,reason,requested_item_name,requested_item_code,serial_number,invoice_number,invoice_date,purchase_date,warranty_status,requested_quantity,risk_flags_json,review_required,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(reference,firm,complaint?.id||null,retailer||null,customer||null,phone||null,'Requested',clean(i.priority)||complaint?.priority||'Normal',reason,product||null,clean(i.requestedItemCode)||null,serial||null,invoice||null,clean(i.invoiceDate)||null,clean(i.purchaseDate)||null,clean(i.warrantyStatus)||'Needs Verification',quantity,JSON.stringify(risk.flags),risk.reviewRequired?1:0,t,t);d.prepare('INSERT INTO replacement_events (replacement_id,event_type,to_status,note,actor_name,created_at) VALUES (?,?,?,?,?,?)').run(x.lastInsertRowid,'created','Requested',reason,clean(i.author)||null,t);if(risk.flags.length)d.prepare('INSERT INTO replacement_events (replacement_id,event_type,to_status,note,actor_name,created_at) VALUES (?,?,?,?,?,?)').run(x.lastInsertRowid,'risk_assessed','Requested',risk.flags.map((flag)=>flag.label).join('; '),'system',t);audit(firm,'Replacements','Created replacement case','replacement_case',x.lastInsertRowid,i.author,reference);return x;})();try{if(retailer)addActivity(firm,retailer,{module:'Replacement',action:'Replacement requested',status:'Requested',note:reference+(risk.reviewRequired?' — review required':''),author:i.author});}catch{}return{ok:true,id:Number(r.lastInsertRowid),reference,riskFlags:risk.flags,reviewRequired:risk.reviewRequired};}
export function listReplacementCases(firm){return{rows:db().prepare('SELECT r.*,(SELECT sum(i.quantity) FROM replacement_bundle_items i JOIN replacement_bundles b ON b.id=i.bundle_id WHERE b.replacement_id=r.id AND b.firm=r.firm AND i.deleted_at IS NULL) parcel_pieces,coalesce(c.legacy_reference,c.reference) complaint_reference,c.product_name,c.customer_name complaint_customer_name,s.ledger_name service_centre_name FROM replacement_cases r LEFT JOIN service_complaints c ON c.id=r.complaint_id LEFT JOIN service_centres s ON s.id=c.service_centre_id WHERE r.firm=? ORDER BY r.updated_at DESC').all(firmOf(firm)).map((row)=>({...row,risk_flags:JSON.parse(row.risk_flags_json||'[]')}))};}
export function deleteReplacementCase(i){const firm=firmOf(i.firm),replacement=find('replacement_cases',i.replacementId),d=db(),t=now();if(!replacement||replacement.firm!==firm)return{ok:false,error:'Replacement case not found.'};const attachmentPaths=d.prepare('SELECT storage_path FROM replacement_attachments WHERE replacement_id=?').all(replacement.id).map((row)=>row.storage_path).filter(Boolean);const reserved=Math.max(0,Number(replacement.stock_reserved_quantity||0));d.transaction(()=>{if(replacement.stock_inventory_id&&reserved>0)d.prepare('UPDATE replacement_inventory SET reserved=max(0,reserved-?),updated_at=? WHERE id=? AND firm=?').run(reserved,t,replacement.stock_inventory_id,firm);d.prepare('DELETE FROM replacement_bundle_items WHERE bundle_id IN (SELECT id FROM replacement_bundles WHERE replacement_id=? AND firm=?)').run(replacement.id,firm);d.prepare('DELETE FROM replacement_bundle_follow_ups WHERE bundle_id IN (SELECT id FROM replacement_bundles WHERE replacement_id=? AND firm=?)').run(replacement.id,firm);d.prepare('DELETE FROM replacement_bundle_events WHERE bundle_id IN (SELECT id FROM replacement_bundles WHERE replacement_id=? AND firm=?)').run(replacement.id,firm);d.prepare('DELETE FROM replacement_bundles WHERE replacement_id=? AND firm=?').run(replacement.id,firm);d.prepare('DELETE FROM replacement_inventory_movements WHERE firm=? AND replacement_id=?').run(firm,replacement.id);d.prepare('DELETE FROM replacement_attachments WHERE replacement_id=?').run(replacement.id);d.prepare('DELETE FROM replacement_events WHERE replacement_id=?').run(replacement.id);d.prepare('DELETE FROM replacement_cases WHERE id=? AND firm=?').run(replacement.id,firm);audit(firm,'Replacements','Deleted replacement request','replacement_case',replacement.id,i.author,`${replacement.reference}; released reservation ${reserved}`);})();return{ok:true,deleted:1,reference:replacement.reference,releasedReservedQuantity:reserved,deletedAttachmentPaths:attachmentPaths};}
export function deleteAllReplacementCases(i){const firm=firmOf(i.firm),d=db(),t=now(),rows=d.prepare('SELECT id,stock_inventory_id,stock_reserved_quantity FROM replacement_cases WHERE firm=?').all(firm),count=rows.length;if(!count)return{ok:true,deleted:0,releasedReservedQuantity:0,deletedAttachmentPaths:[]};const attachmentPaths=d.prepare('SELECT a.storage_path FROM replacement_attachments a JOIN replacement_cases r ON r.id=a.replacement_id WHERE r.firm=?').all(firm).map((row)=>row.storage_path).filter(Boolean);const reservations=new Map();for(const row of rows){const quantity=Math.max(0,Number(row.stock_reserved_quantity||0));if(row.stock_inventory_id&&quantity>0)reservations.set(Number(row.stock_inventory_id),(reservations.get(Number(row.stock_inventory_id))||0)+quantity);}const released=[...reservations.values()].reduce((sum,value)=>sum+value,0);d.transaction(()=>{for(const [inventoryId,quantity] of reservations)d.prepare('UPDATE replacement_inventory SET reserved=max(0,reserved-?),updated_at=? WHERE id=? AND firm=?').run(quantity,t,inventoryId,firm);d.prepare('DELETE FROM replacement_bundle_items WHERE bundle_id IN (SELECT b.id FROM replacement_bundles b JOIN replacement_cases r ON r.id=b.replacement_id WHERE r.firm=?)').run(firm);d.prepare('DELETE FROM replacement_bundle_follow_ups WHERE bundle_id IN (SELECT b.id FROM replacement_bundles b JOIN replacement_cases r ON r.id=b.replacement_id WHERE r.firm=?)').run(firm);d.prepare('DELETE FROM replacement_bundle_events WHERE bundle_id IN (SELECT b.id FROM replacement_bundles b JOIN replacement_cases r ON r.id=b.replacement_id WHERE r.firm=?)').run(firm);d.prepare('DELETE FROM replacement_bundles WHERE replacement_id IN (SELECT id FROM replacement_cases WHERE firm=?)').run(firm);d.prepare('DELETE FROM replacement_inventory_movements WHERE firm=? AND replacement_id IN (SELECT id FROM replacement_cases WHERE firm=?)').run(firm,firm);d.prepare('DELETE FROM replacement_attachments WHERE replacement_id IN (SELECT id FROM replacement_cases WHERE firm=?)').run(firm);d.prepare('DELETE FROM replacement_events WHERE replacement_id IN (SELECT id FROM replacement_cases WHERE firm=?)').run(firm);d.prepare('DELETE FROM replacement_cases WHERE firm=?').run(firm);audit(firm,'Replacements','Deleted all replacement requests','replacement_case','all',i.author,`${count} request(s); released reservations ${released}`);})();return{ok:true,deleted:count,releasedReservedQuantity:released,deletedAttachmentPaths:attachmentPaths};}
export function listReplacementInventory(firm){const f=firmOf(firm),d=db();const rows=d.prepare("SELECT i.* FROM replacement_inventory i WHERE i.firm=? ORDER BY i.item_name").all(f).map((row)=>{const pending=Number(d.prepare("SELECT coalesce(sum(max(0,coalesce(approved_quantity,requested_quantity,1)-coalesce(stock_reserved_quantity,0)-coalesce(stock_consumed_quantity,0))),0) quantity FROM replacement_cases WHERE firm=? AND lower(coalesce(replacement_item_name,requested_item_name,''))=lower(?) AND status IN ('Approved','Partially Approved','Awaiting stock','Dispatch Pending')").get(f,row.item_name).quantity||0),available=Math.max(0,Number(row.on_hand||0)-Number(row.reserved||0)),shortage=Math.max(0,pending-available);return{...row,available,pending_approved:pending,shortage,risk:shortage>0?'Critical':available<=Number(row.min_level||0)?'Low':'Healthy'};});return{rows};}
export function adjustReplacementInventory(i){const firm=firmOf(i.firm),name=clean(i.itemName),delta=Number(i.quantityDelta),minimum=i.minLevel==null||i.minLevel===''?null:Math.max(0,Number(i.minLevel)),d=db(),t=now();if(!name||!Number.isInteger(delta)||delta===0||Math.abs(delta)>99999)return{ok:false,error:'Type the product and a whole number of pieces to add or take away.'};if(minimum!==null&&!(Number.isInteger(minimum)&&minimum<=99999))return{ok:false,error:'The lowest stock level must be a whole number.'};let row=d.prepare('SELECT * FROM replacement_inventory WHERE firm=? AND lower(item_name)=lower(?)').get(firm,name);if(!row&&delta<0)return{ok:false,error:'Cannot reduce replacement stock below zero.'};const current=Number(row?.on_hand||0),reserved=Number(row?.reserved||0),next=current+delta;if(next<reserved)return{ok:false,error:'Stock cannot be reduced below the reserved quantity.'};const result=d.transaction(()=>{if(row)d.prepare('UPDATE replacement_inventory SET on_hand=?,item_code=coalesce(?,item_code),min_level=?,updated_at=? WHERE id=?').run(next,clean(i.itemCode)||null,minimum==null?row.min_level:minimum,t,row.id);else{const inserted=d.prepare('INSERT INTO replacement_inventory (firm,item_name,item_code,on_hand,reserved,min_level,created_at,updated_at) VALUES (?,?,?,?,0,?,?,?)').run(firm,name,clean(i.itemCode)||null,next,minimum||0,t,t);row={id:Number(inserted.lastInsertRowid)};}d.prepare('INSERT INTO replacement_inventory_movements (firm,inventory_id,on_hand_delta,reserved_delta,reason,actor_name,created_at) VALUES (?,?,?,0,?,?,?)').run(firm,row.id,delta,clean(i.reason)||'Stock adjustment',clean(i.author)||null,t);audit(firm,'Replacement stock','Adjusted replacement inventory','replacement_inventory',row.id,i.author,(delta>0?'+':'')+delta+' '+name);return row.id;})();return{ok:true,id:Number(result),onHand:next};}
export function allocateReplacementInventory(i){const firm=firmOf(i.firm),replacement=find('replacement_cases',i.replacementId),action=clean(i.action).toLowerCase(),d=db(),t=now();if(!replacement||replacement.firm!==firm)return{ok:false,error:'Replacement case not found.'};if(!['reserve','release'].includes(action))return{ok:false,error:'Choose reserve or release.'};if(action==='reserve'&&!['Approved','Partially Approved','Awaiting stock','Dispatch Pending'].includes(replacement.status))return{ok:false,error:'Approve the replacement before reserving stock.'};if(action==='release'){const quantity=Number(replacement.stock_reserved_quantity||0),inventory=find('replacement_inventory',replacement.stock_inventory_id);if(!inventory||inventory.firm!==firm||quantity<=0)return{ok:false,error:'No replacement stock is reserved for this case.'};d.transaction(()=>{d.prepare('UPDATE replacement_inventory SET reserved=reserved-?,updated_at=? WHERE id=?').run(quantity,t,inventory.id);d.prepare('UPDATE replacement_cases SET stock_inventory_id=NULL,stock_reserved_quantity=0,updated_at=? WHERE id=?').run(t,replacement.id);d.prepare('INSERT INTO replacement_inventory_movements (firm,inventory_id,replacement_id,on_hand_delta,reserved_delta,reason,actor_name,created_at) VALUES (?,?,?,0,?,?,?,?)').run(firm,inventory.id,replacement.id,-quantity,clean(i.reason)||'Reservation released',clean(i.author)||null,t);audit(firm,'Replacement stock','Released replacement stock','replacement_case',replacement.id,i.author,String(quantity));})();return{ok:true,released:quantity};}if(Number(replacement.stock_reserved_quantity||0)>0)return{ok:false,error:'Replacement stock is already reserved for this case.'};const product=clean(replacement.replacement_item_name)||clean(replacement.requested_item_name),inventory=i.inventoryId?find('replacement_inventory',i.inventoryId):d.prepare('SELECT * FROM replacement_inventory WHERE firm=? AND lower(item_name)=lower(?)').get(firm,product);if(!inventory||inventory.firm!==firm)return{ok:false,error:'No replacement stock pool exists for this product.'};const most=Number(replacement.approved_quantity)||Number(replacement.requested_quantity)||1,quantity=i.quantity==null||i.quantity===''?most:wholePieces(i.quantity);if(quantity===null)return{ok:false,error:PIECES_ERROR};if(quantity>most)return{ok:false,error:'Only '+most+' piece(s) are approved for this case.'};const available=Number(inventory.on_hand||0)-Number(inventory.reserved||0);if(quantity>available)return{ok:false,error:'Only '+available+' replacement unit(s) are available.'};d.transaction(()=>{d.prepare('UPDATE replacement_inventory SET reserved=reserved+?,updated_at=? WHERE id=?').run(quantity,t,inventory.id);d.prepare('UPDATE replacement_cases SET stock_inventory_id=?,stock_reserved_quantity=?,updated_at=? WHERE id=?').run(inventory.id,quantity,t,replacement.id);d.prepare('INSERT INTO replacement_inventory_movements (firm,inventory_id,replacement_id,on_hand_delta,reserved_delta,reason,actor_name,created_at) VALUES (?,?,?,0,?,?,?,?)').run(firm,inventory.id,replacement.id,quantity,clean(i.reason)||'Reserved for '+replacement.reference,clean(i.author)||null,t);audit(firm,'Replacement stock','Reserved replacement stock','replacement_case',replacement.id,i.author,String(quantity));})();return{ok:true,reserved:quantity,available:available-quantity};}
export function failureAnalytics(firm){const f=firmOf(firm),d=db();return{products:d.prepare("SELECT coalesce(product_name,'Unspecified') product, count(*) complaints, sum(case when status='Closed' then 1 else 0 end) closed, sum(case when status='Replacement recommended' then 1 else 0 end) replacement_recommended, round(avg((julianday(coalesce(closed_at,updated_at))-julianday(created_at))*24),1) avg_resolution_hours FROM service_complaints WHERE firm=? GROUP BY coalesce(product_name,'Unspecified') ORDER BY complaints DESC").all(f),replacements:d.prepare("SELECT coalesce(requested_item_name,'Unspecified') product,count(*) replacements,sum(case when status in ('Closed','Received') then 1 else 0 end) completed FROM replacement_cases WHERE firm=? GROUP BY coalesce(requested_item_name,'Unspecified') ORDER BY replacements DESC").all(f)}}
export function transitionReplacementCase(i){const firm=firmOf(i.firm),old=find('replacement_cases',i.replacementId),next=clean(i.status);if(!old||old.firm!==firm)return{ok:false,error:'Replacement case not found.'};if(!replacementNext[old.status]?.includes(next))return{ok:false,error:'Cannot move '+old.status+' to '+next+'.'};const t=now(),d=db(),asked=Math.max(1,Number(old.requested_quantity)||1),approving=next==='Approved'||next==='Partially Approved',approvedQuantity=!approving?old.approved_quantity:i.approvedQuantity==null||i.approvedQuantity===''?asked:wholePieces(i.approvedQuantity);if(approving&&(approvedQuantity===null||approvedQuantity>asked))return{ok:false,error:'Approve a whole number from 1 to '+asked+', the quantity that was asked for.'};if(next==='Dispatched'&&!(Number(old.stock_reserved_quantity||0)>0)&&clean(i.note).length<10)return{ok:false,error:'No replacement stock is reserved for this case. Reserve stock first, or write why it is sent without stock (10 letters or more).'};d.transaction(()=>{if(['Cancelled','Rejected'].includes(next)&&Number(old.stock_reserved_quantity||0)>0&&old.stock_inventory_id){const back=Number(old.stock_reserved_quantity);d.prepare('UPDATE replacement_inventory SET reserved=max(0,reserved-?),updated_at=? WHERE id=? AND firm=?').run(back,t,old.stock_inventory_id,firm);d.prepare('UPDATE replacement_cases SET stock_inventory_id=NULL,stock_reserved_quantity=0 WHERE id=?').run(old.id);d.prepare('INSERT INTO replacement_inventory_movements (firm,inventory_id,replacement_id,on_hand_delta,reserved_delta,reason,actor_name,created_at) VALUES (?,?,?,0,?,?,?,?)').run(firm,old.stock_inventory_id,old.id,-back,'Released: case '+next.toLowerCase(),clean(i.author)||null,t);}d.prepare('UPDATE replacement_cases SET status=?,approved_by=?,approved_at=?,approved_quantity=?,replacement_item_name=?,replacement_item_code=?,dispatch_reference=?,dispatched_at=?,received_at=?,closure_note=?,updated_at=? WHERE id=?').run(next,['Approved','Partially Approved'].includes(next)?clean(i.author)||null:old.approved_by,['Approved','Partially Approved'].includes(next)?t:old.approved_at,approvedQuantity,clean(i.replacementItemName)||old.replacement_item_name,clean(i.replacementItemCode)||old.replacement_item_code,clean(i.dispatchReference)||old.dispatch_reference,next==='Dispatched'?t:old.dispatched_at,next==='Received'?t:old.received_at,next==='Closed'?clean(i.note)||old.closure_note:old.closure_note,t,old.id);if(next==='Dispatched'&&Number(old.stock_reserved_quantity||0)>0){const inventory=find('replacement_inventory',old.stock_inventory_id),quantity=Number(old.stock_reserved_quantity);if(!inventory||inventory.firm!==firm||Number(inventory.on_hand)<quantity||Number(inventory.reserved)<quantity)throw new Error('Reserved replacement stock is inconsistent.');d.prepare('UPDATE replacement_inventory SET on_hand=on_hand-?,reserved=reserved-?,updated_at=? WHERE id=?').run(quantity,quantity,t,inventory.id);d.prepare('UPDATE replacement_cases SET stock_reserved_quantity=0,stock_consumed_quantity=coalesce(stock_consumed_quantity,0)+? WHERE id=?').run(quantity,old.id);d.prepare('INSERT INTO replacement_inventory_movements (firm,inventory_id,replacement_id,on_hand_delta,reserved_delta,reason,actor_name,created_at) VALUES (?,?,?,?,?,?,?,?)').run(firm,inventory.id,old.id,-quantity,-quantity,'Consumed on dispatch',clean(i.author)||null,t);}d.prepare('INSERT INTO replacement_events (replacement_id,event_type,from_status,to_status,note,actor_name,created_at) VALUES (?,?,?,?,?,?,?)').run(old.id,'status_changed',old.status,next,clean(i.note)||null,clean(i.author)||null,t);audit(firm,'Replacements','Status changed to '+next,'replacement_case',old.id,i.author,clean(i.note)||null);})();try{if(old.retailer_ledger_name)addActivity(firm,old.retailer_ledger_name,{module:'Replacement',action:'Replacement status: '+next,status:next,note:clean(i.note)||null,author:i.author});}catch{}return{ok:true};}
export function listReplacementBundles(firm){const f=firmOf(firm);return{rows:db().prepare("SELECT b.*,r.reference replacement_reference,r.retailer_ledger_name,(SELECT group_concat(i.item_name, ', ') FROM replacement_bundle_items i WHERE i.bundle_id=b.id AND i.deleted_at IS NULL) item_names FROM replacement_bundles b JOIN replacement_cases r ON r.id=b.replacement_id WHERE b.firm=? ORDER BY b.updated_at DESC").all(f)};}
/** A new 4 digit code, as the Replacement app makes. It must not be guessed from the parcel number: with it the office proves that it holds the parcel. */
function freeParcelCode(d,firm){const used=new Set(d.prepare('SELECT code FROM replacement_bundles WHERE firm=?').all(firm).map((x)=>String(x.code))),free=[];for(let n=1000;n<=9999;n++)if(!used.has(String(n)))free.push(String(n));return free.length?free[crypto.getRandomValues(new Uint32Array(1))[0]%free.length]:'';}
export function createReplacementBundle(i){const firm=firmOf(i.firm),replacement=find('replacement_cases',i.replacementId);if(!replacement||replacement.firm!==firm)return{ok:false,error:'Replacement case not found.'};if(['Closed','Rejected','Cancelled'].includes(replacement.status))return{ok:false,error:'This case is '+replacement.status.toLowerCase()+'. A parcel cannot be added to it.'};const long=tooLong(i,PARCEL_TEXT);if(long)return{ok:false,error:long};const d=db(),t=now(),reference=ref('RB','replacement_bundles'),code=clean(i.code)||freeParcelCode(d,firm)||String(reference).replace(/[^A-Z0-9]/gi,'').slice(-8);const {items,error:badItems}=bundleItems(i.items);if(badItems)return{ok:false,error:badItems};const place=clean(i.holdingLocation)||'WITH_PICKUP',status=i.statusFromPlace&&place!=='WITH_PICKUP'&&STATUS_OF_PLACE[place]||'Picked';const otherCompany=typeof i.otherCompany==='function'?i.otherCompany:()=>false;if(d.prepare('SELECT id FROM replacement_bundles WHERE firm=? AND lower(code)=lower(?)').all(firm,code).some((b)=>!otherCompany(b.id)))return{ok:false,error:'Parcel code '+code+' is already used. Use another code.'};try{const r=d.transaction(()=>{const x=d.prepare('INSERT INTO replacement_bundles (reference,firm,replacement_id,code,party_name,phone,holding_location,transport_name,lr_number,priority,status,picked_at,notes,picked_by_name,picked_by_uid,location_details,extra_parties,area,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(reference,firm,replacement.id,code,clean(i.partyName)||replacement.retailer_ledger_name||clean(replacement.customer_name)||null,clean(i.phone)||null,place,clean(i.transportName)||null,clean(i.lrNumber)||null,clean(i.priority)||replacement.priority||'Normal',status,t,clean(i.notes)||null,clean(i.pickedByName)||null,clean(i.pickedByUid)||null,clean(i.locationDetails)||null,clean(i.extraParties)||null,clean(i.area)||null,t,t);d.prepare('INSERT INTO replacement_bundle_events (bundle_id,to_status,location,note,actor_name,created_at) VALUES (?,?,?,?,?,?)').run(x.lastInsertRowid,status,place,clean(i.notes)||null,clean(i.author)||null,t);for(const it of items)d.prepare('INSERT INTO replacement_bundle_items (bundle_id,item_name,quantity,remark,created_at) VALUES (?,?,?,?,?)').run(x.lastInsertRowid,it.name,it.qty,it.remark,t);audit(firm,'Replacement logistics','Created return bundle','replacement_bundle',x.lastInsertRowid,i.author,reference);return x;})();try{if(replacement.retailer_ledger_name)addActivity(firm,replacement.retailer_ledger_name,{module:'Replacement',action:'Return bundle created',status,note:reference,author:i.author});}catch{}try{followParcel({firm,bundleId:Number(r.lastInsertRowid),ledger:clean(i.partyLedger)||null,author:i.author});}catch{}return{ok:true,id:Number(r.lastInsertRowid),reference,code};}catch{return{ok:false,error:'The parcel could not be saved. Try again.'};}}
export function addReplacementBundleItems(i){const firm=firmOf(i.firm),bundle=find('replacement_bundles',i.bundleId);if(!bundle||bundle.firm!==firm)return{ok:false,error:'Return bundle not found.'};if(bundle.status==='Received')return{ok:false,error:RECEIVED_LOCKED};const {items,error:badItems}=bundleItems(i.items);if(badItems)return{ok:false,error:badItems};if(!items.length)return{ok:false,error:'Provide at least one item.'};const t=now(),d=db();d.transaction(()=>{for(const it of items)d.prepare('INSERT INTO replacement_bundle_items (bundle_id,item_name,quantity,remark,created_at) VALUES (?,?,?,?,?)').run(bundle.id,it.name,it.qty,it.remark,t);d.prepare('UPDATE replacement_bundles SET updated_at=? WHERE id=?').run(t,bundle.id);audit(firm,'Replacement logistics','Added bundle items','replacement_bundle',bundle.id,i.author,items.map((x)=>x.name).join(', '));})();try{followParcel({firm,bundleId:bundle.id,author:i.author});}catch{}return{ok:true,count:items.length};}
export function listReplacementBundleItems(firm,bundleId){const f=firmOf(firm),bundle=find('replacement_bundles',bundleId);if(!bundle||bundle.firm!==f)return{rows:[]};return{rows:db().prepare('SELECT * FROM replacement_bundle_items WHERE bundle_id=? AND deleted_at IS NULL ORDER BY id').all(bundle.id)};}
export function upsertReplacementBundleItem(i){const firm=firmOf(i.firm),bundle=find('replacement_bundles',i.bundleId);if(!bundle||bundle.firm!==firm)return{ok:false,error:'Return bundle not found.'};if(bundle.status==='Received')return{ok:false,error:RECEIVED_LOCKED};if(!i.deleted&&wholePieces(i.quantity)===null)return{ok:false,error:PIECES_ERROR};if(clean(i.itemName).length>200)return{ok:false,error:'The item name is too long. Keep it under 200 letters.'};const uid=clean(i.uid)||null,t=now(),d=db();const existing=uid?d.prepare('SELECT id FROM replacement_bundle_items WHERE bundle_id=? AND uid=?').get(bundle.id,uid):null;if(i.deleted){if(!existing)return{ok:true,id:null,deleted:true};d.prepare('UPDATE replacement_bundle_items SET deleted_at=? WHERE id=?').run(t,existing.id);d.prepare('UPDATE replacement_bundles SET updated_at=? WHERE id=?').run(t,bundle.id);audit(firm,'Replacement logistics','Removed bundle item','replacement_bundle',bundle.id,i.author,uid);try{followParcel({firm,bundleId:bundle.id,author:i.author});}catch{}return{ok:true,id:existing.id,deleted:true};}const name=clean(i.itemName);if(!name)return{ok:false,error:'Item name is required.'};const qty=wholePieces(i.quantity),remark=clean(i.remark)||null;let id;let what=null;if(existing){const old=d.prepare('SELECT item_name,quantity,remark FROM replacement_bundle_items WHERE id=?').get(existing.id)||{};const ch=[];if(clean(old.item_name)!==name)ch.push(`item ${old.item_name} -> ${name}`);if(Number(old.quantity)!==qty)ch.push(`qty ${old.quantity} -> ${qty}`);if((clean(old.remark)||null)!==remark)ch.push(`remark ${clean(old.remark)||'-'} -> ${remark||'-'}`);what=ch.length?`Edited ${name}: ${ch.join(', ')}`:null;d.prepare('UPDATE replacement_bundle_items SET item_name=?,quantity=?,remark=?,deleted_at=NULL WHERE id=?').run(name,qty,remark,existing.id);id=existing.id;if(what)d.prepare('INSERT INTO replacement_bundle_events (bundle_id,from_status,to_status,location,note,actor_name,created_at) VALUES (?,?,?,?,?,?,?)').run(bundle.id,bundle.status,bundle.status,bundle.holding_location,what,clean(i.author)||null,t);}else{const r=d.prepare('INSERT INTO replacement_bundle_items (bundle_id,item_name,quantity,remark,uid,created_at) VALUES (?,?,?,?,?,?)').run(bundle.id,name,qty,remark,uid,t);id=Number(r.lastInsertRowid);}d.prepare('UPDATE replacement_bundles SET updated_at=? WHERE id=?').run(t,bundle.id);audit(firm,'Replacement logistics',existing?'Updated bundle item':'Added bundle item','replacement_bundle',bundle.id,i.author,what||name);try{followParcel({firm,bundleId:bundle.id,author:i.author});}catch{}return{ok:true,id,updated:Boolean(existing),changed:what};}
export function addReplacementBundleFollowUp(i){const firm=firmOf(i.firm),bundle=find('replacement_bundles',i.bundleId),note=clean(i.note);if(!bundle||bundle.firm!==firm)return{ok:false,error:'Return bundle not found.'};if(!note)return{ok:false,error:'Provide a follow-up note.'};if(note.length>1000)return{ok:false,error:'The note is too long. Keep it under 1000 letters.'};if(clean(i.nextAt)&&!realTime(i.nextAt))return{ok:false,error:'Pick a real date for the next follow-up.'};const t=now(),r=db().prepare('INSERT INTO replacement_bundle_follow_ups (bundle_id,note,next_at,actor_name,created_at) VALUES (?,?,?,?,?)').run(bundle.id,note,clean(i.nextAt)||null,clean(i.author)||null,t);audit(firm,'Replacement logistics','Added follow-up note','replacement_bundle',bundle.id,i.author,note);return{ok:true,id:Number(r.lastInsertRowid)};}
export function listReplacementBundleFollowUps(firm,bundleId){const f=firmOf(firm);if(bundleId){const bundle=find('replacement_bundles',bundleId);if(!bundle||bundle.firm!==f)return{rows:[]};return{rows:db().prepare('SELECT * FROM replacement_bundle_follow_ups WHERE bundle_id=? ORDER BY created_at DESC').all(bundle.id)};}return{rows:db().prepare('SELECT fu.*,b.reference bundle_reference,b.status bundle_status FROM replacement_bundle_follow_ups fu JOIN replacement_bundles b ON b.id=fu.bundle_id WHERE b.firm=? ORDER BY (fu.next_at IS NULL),fu.next_at').all(f)};}
export function listReplacementBundleEvents(firm,bundleId){const f=firmOf(firm),bundle=find('replacement_bundles',bundleId);if(!bundle||bundle.firm!==f)return{rows:[]};return{rows:db().prepare('SELECT id,from_status,to_status,location,note,actor_name,created_at FROM replacement_bundle_events WHERE bundle_id=? ORDER BY created_at DESC,id DESC').all(bundle.id)};}
export function moveReplacementBundle(i){const firm=firmOf(i.firm),bundle=find('replacement_bundles',i.bundleId),next=clean(i.status);if(!bundle||bundle.firm!==firm)return{ok:false,error:'Return bundle not found.'};const reopen=bundle.status==='Received'&&next==='At office'&&i.byAdmin===true;if(bundle.status==='Received'&&!reopen)return{ok:false,error:RECEIVED_LOCKED};if(!reopen&&!bundleNext[bundle.status]?.includes(next))return{ok:false,error:'Invalid return-bundle status change.'};let codeVerifiedAt=bundle.code_verified_at,codeVerifiedBy=bundle.code_verified_by;const isReceipt=next==='Received'||next==='Partial';if(isReceipt){const presented=clean(i.presentedCode),override=clean(i.overrideReason),matches=presented&&presented.toUpperCase()===String(bundle.code).toUpperCase();if(!matches&&!override)return{ok:false,error:'Enter the code written on the parcel to confirm receipt, or provide an override reason.'};if(!matches&&(override.match(/\p{L}/gu)||[]).length<10)return{ok:false,error:'Write a real reason (10 letters or more) for receiving without the code.'};codeVerifiedAt=now();codeVerifiedBy=matches?(clean(i.author)||null):`OVERRIDE by ${clean(i.author)||'unknown'}: ${override}`;}const place=placeAfter(parcelPlace(i.holdingLocation)||bundle.holding_location,next),t=now(),d=db();d.transaction(()=>{d.prepare('UPDATE replacement_bundles SET status=?,holding_location=?,transport_name=?,lr_number=?,received_at=?,received_by=?,code_verified_at=?,code_verified_by=?,updated_at=? WHERE id=?').run(next,place,clean(i.transportName)||bundle.transport_name,clean(i.lrNumber)||bundle.lr_number,isReceipt?t:reopen?null:bundle.received_at,isReceipt?clean(i.author)||null:reopen?null:bundle.received_by,codeVerifiedAt,codeVerifiedBy,t,bundle.id);d.prepare('INSERT INTO replacement_bundle_events (bundle_id,from_status,to_status,location,note,actor_name,created_at) VALUES (?,?,?,?,?,?,?)').run(bundle.id,bundle.status,next,place,clean(i.note)||null,clean(i.author)||null,t);audit(firm,'Replacement logistics','Bundle status: '+next,'replacement_bundle',bundle.id,i.author,clean(i.note)||null);})();if(isReceipt){try{followParcel({firm,bundleId:bundle.id,author:i.author});}catch{}}return{ok:true};}
export const complaintTransitions=()=>({...complaintNext}); export const replacementTransitions=()=>({...replacementNext});

export function setReplacementBundlePickedAt({ firm, bundleId, pickedAt, received }) {
  const f = firmOf(firm), d = db(), t = now();
  const bundle = find('replacement_bundles', bundleId);
  if (!bundle || bundle.firm !== f) return { ok: false, error: 'Bundle not found.' };
  const at = clean(pickedAt) || bundle.picked_at;
  d.prepare('UPDATE replacement_bundles SET picked_at=?, received_at=?, status=?, updated_at=? WHERE id=? AND firm=?')
    .run(at, received ? at : bundle.received_at, received ? 'Received' : bundle.status, t, bundle.id, f);
  return { ok: true, id: bundle.id };
}

const PARCEL_PLACEHOLDER = /^(pending office review|replacement lot cn )/i;
const MADE_FROM_PARCEL = /^(Auto-created from a mobile Replacement app|Imported from the replacement register)/;
const CASE_STILL_CHECKED = new Set(['Requested', 'Verification', 'Documents Pending', 'Service Verification Required', 'Under review']);
export function followParcel({ firm, bundleId, ledger = null, author = null }) {
  const f = firmOf(firm), d = db();
  const bundle = find('replacement_bundles', bundleId);
  if (!bundle || bundle.firm !== f) return { ok: false };
  const rc = find('replacement_cases', bundle.replacement_id);
  if (!rc || rc.firm !== f) return { ok: false };
  const items = d.prepare('SELECT i.item_name, i.quantity FROM replacement_bundle_items i JOIN replacement_bundles b ON b.id = i.bundle_id WHERE b.replacement_id = ? AND b.firm = ? AND i.deleted_at IS NULL ORDER BY i.id').all(rc.id, f);
  const set = {};
  if (items.length && (!clean(rc.requested_item_name) || PARCEL_PLACEHOLDER.test(clean(rc.requested_item_name)))) set.requested_item_name = [...new Set(items.map((x) => clean(x.item_name)).filter(Boolean))].join(', ').slice(0, 200);
  const pieces = items.reduce((a, x) => a + (Number(x.quantity) || 0), 0);
  // A case somebody wrote keeps the quantity that was asked for. Only a case made from the parcel itself counts the parcel.
  if (pieces > 0 && MADE_FROM_PARCEL.test(clean(rc.reason)) && CASE_STILL_CHECKED.has(rc.status) && Number(rc.requested_quantity || 0) !== pieces) set.requested_quantity = pieces;
  if (!clean(rc.retailer_ledger_name) && clean(ledger)) set.retailer_ledger_name = clean(ledger);
  const t = now();
  const received = ['Received', 'Partial'].includes(bundle.status) && rc.status === 'Requested';
  if (!Object.keys(set).length && !received) return { ok: true, changed: false };
  d.transaction(() => {
    if (Object.keys(set).length) d.prepare(`UPDATE replacement_cases SET ${Object.keys(set).map((k) => `${k}=@${k}`).join(',')},updated_at=@t WHERE id=@id AND firm=@firm`).run({ ...set, t, id: rc.id, firm: f });
    if (received) {
      d.prepare('UPDATE replacement_cases SET status=?,updated_at=? WHERE id=?').run('Verification', t, rc.id);
      d.prepare('INSERT INTO replacement_events (replacement_id,event_type,from_status,to_status,note,actor_name,created_at) VALUES (?,?,?,?,?,?,?)').run(rc.id, 'status_changed', 'Requested', 'Verification', `Parcel ${bundle.code} ${bundle.status === 'Partial' ? 'partly ' : ''}received at the office: ready to verify`, clean(author) || null, t);
    }
    audit(f, 'Replacements', 'Case follows its parcel', 'replacement_case', rc.id, author, Object.keys(set).concat(received ? ['status Verification'] : []).join(', '));
  })();
  return { ok: true, changed: true };
}

const STATUS_OF_PLACE = { WITH_PICKUP: 'With pickup', AT_RETAILER: 'At retailer', AT_TRANSPORT: 'At transport', AT_OFFICE: 'At office', AT_GODOWN: 'At office', AT_HOME: 'At office' };
/** Where the parcel is after a new status that came without a place: a received parcel is no longer with the pickup person. */
function placeAfter(place, status) {
  const named = status === 'Received' ? 'At office' : status;
  if (STATUS_OF_PLACE[place] === named) return place;
  return Object.keys(STATUS_OF_PLACE).find((p) => STATUS_OF_PLACE[p] === named) || place;
}
const PLACE_STATUSES = new Set(['Picked', 'Packed', 'At retailer', 'With pickup', 'At transport', 'At office']);
/** The status after a move to a place. 'Other' has no status of its own, so a status that names the old place goes back to Picked. */
const statusAt = (place, status) => (!PLACE_STATUSES.has(status) ? status : STATUS_OF_PLACE[place] || (status === 'Packed' ? status : 'Picked'));
export function editReplacementEntry(i) {
  const firm = firmOf(i.firm), d = db(), t = now();
  const replacement = find('replacement_cases', i.replacementId);
  if (!replacement || replacement.firm !== firm) return { ok: false, error: 'Replacement case not found.' };
  const long = tooLong(i, [...CASE_TEXT, ...PARCEL_TEXT]);
  if (long) return { ok: false, error: long };
  if (clean(i.pickedAt) && !pastTime(i.pickedAt)) return { ok: false, error: 'Pick a real pickup date that is not in the future.' };
  if (clean(i.holdingLocation) && !parcelPlace(i.holdingLocation)) return { ok: false, error: 'Pick the place from the list.' };
  let bundle = null;
  if (i.bundleId) {
    bundle = find('replacement_bundles', i.bundleId);
    if (!bundle || bundle.firm !== firm || bundle.replacement_id !== replacement.id) return { ok: false, error: 'That parcel does not belong to this case.' };
  }
  const parcels = d.prepare('SELECT status FROM replacement_bundles WHERE firm=? AND replacement_id=?').all(firm, replacement.id);
  if (bundle ? bundle.status === 'Received' : parcels.length && parcels.every((b) => b.status === 'Received')) return { ok: false, error: RECEIVED_LOCKED };
  const caseFields = {};
  if (clean(i.customerName)) caseFields.customer_name = clean(i.customerName);
  if (clean(i.requestedItemName)) caseFields.requested_item_name = clean(i.requestedItemName);
  if (Object.keys(caseFields).length) {
    d.prepare(`UPDATE replacement_cases SET ${Object.keys(caseFields).map((k) => `${k}=@${k}`).join(',')},updated_at=@t WHERE id=@id AND firm=@firm`)
      .run({ ...caseFields, t, id: replacement.id, firm });
  }
  if (bundle) {
    const bundleFields = {};
    if (clean(i.pickedAt)) bundleFields.picked_at = clean(i.pickedAt);
    const place = parcelPlace(i.holdingLocation), moved = place && place !== parcelPlace(bundle.holding_location);
    if (place) bundleFields.holding_location = place;
    // The status that names a place goes with the place.
    if (moved && statusAt(place, bundle.status) !== bundle.status) bundleFields.status = statusAt(place, bundle.status);
    if (i.locationDetails !== undefined) bundleFields.location_details = clean(i.locationDetails) || null;
    if (i.transportName !== undefined) bundleFields.transport_name = clean(i.transportName) || null;
    if (i.partyName !== undefined && clean(i.partyName)) bundleFields.party_name = clean(i.partyName);
    if (Object.keys(bundleFields).length) {
      d.prepare(`UPDATE replacement_bundles SET ${Object.keys(bundleFields).map((k) => `${k}=@${k}`).join(',')},updated_at=@t WHERE id=@id AND firm=@firm`)
        .run({ ...bundleFields, t, id: bundle.id, firm });
      if (moved) d.prepare('INSERT INTO replacement_bundle_events (bundle_id,from_status,to_status,location,note,actor_name,created_at) VALUES (?,?,?,?,?,?,?)').run(bundle.id, bundle.status, bundleFields.status || bundle.status, place, 'Place changed by the office', clean(i.author) || null, t);
    }
  }
  audit(firm, 'Replacements', 'Edited replacement entry', 'replacement_case', replacement.id, i.author, replacement.reference);
  return { ok: true, id: replacement.id, reference: replacement.reference };
}


const BUNDLE_EDIT_FIELDS = [
  ['holdingLocation', 'holding_location', 'Location'],
  ['locationDetails', 'location_details', 'Location details'],
  ['partyName', 'party_name', 'Party'],
  ['phone', 'phone', 'Phone'],
  ['area', 'area', 'Area'],
  ['transportName', 'transport_name', 'Transport'],
  ['lrNumber', 'lr_number', 'LR number'],
  ['extraParties', 'extra_parties', 'Other parties'],
  ['notes', 'notes', 'Notes'],
  ['priority', 'priority', 'Priority'],
];
export function editReplacementBundleDetails(i) {
  const firm = firmOf(i.firm), bundle = find('replacement_bundles', i.bundleId);
  if (!bundle || bundle.firm !== firm) return { ok: false, error: 'Return bundle not found.' };
  const set = {}; const said = [];
  for (const [key, col, label] of BUNDLE_EDIT_FIELDS) {
    if (i[key] === undefined || i[key] === null) continue;
    const next = clean(i[key]);
    if (!next && col === 'holding_location') continue;
    const prev = clean(bundle[col]);
    if (next === prev) continue;
    set[col] = next || null;
    said.push(`${label} ${prev || '-'} -> ${next || '-'}`);
  }
  if (!said.length) return { ok: true, changed: 0 };
  if (bundle.status === 'Received' && !i.justReceived) return { ok: false, error: RECEIVED_LOCKED };
  const long = tooLong(i, PARCEL_TEXT);
  if (long) return { ok: false, error: long };
  const t = now(), d = db();
  const note = `Edited${clean(i.author) ? ` by ${clean(i.author)}` : ''}: ${said.join('; ')}`.slice(0, 900);
  d.transaction(() => {
    const status = set.holding_location ? statusAt(parcelPlace(set.holding_location), bundle.status) : bundle.status;
    if (status !== bundle.status) set.status = status;
    const cols = Object.keys(set);
    d.prepare(`UPDATE replacement_bundles SET ${cols.map((c) => `${c}=?`).join(',')},updated_at=? WHERE id=?`).run(...cols.map((c) => set[c]), t, bundle.id);
    d.prepare('INSERT INTO replacement_bundle_events (bundle_id,from_status,to_status,location,note,actor_name,created_at) VALUES (?,?,?,?,?,?,?)').run(bundle.id, bundle.status, status, set.holding_location || bundle.holding_location, note, clean(i.author) || null, t);
    audit(firm, 'Replacement logistics', 'Edited return bundle', 'replacement_bundle', bundle.id, i.author, note);
  })();
  return { ok: true, changed: said.length, note };
}
