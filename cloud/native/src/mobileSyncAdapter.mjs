import { currentCompany } from './companyAliases.mjs';
import * as CustomerOps from '../../../server/lib/customerOperationsStore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { resolveServicePhoneId, receiveSpareRequestFromPhone, serviceCentreScope, readServiceMe } from './serviceMobileAdapter.mjs';
import { applyServiceOfficeAction, decideSpareRequestFromPhone, cancelSpareRequestFromPhone } from './serviceOfficeActions.mjs';
import { createServiceLogin, updateServiceLogin } from '../../../server/lib/serviceLogins.mjs';
import { notify } from '../../../server/lib/iamDirectory.mjs';

export function ensureMobileSyncSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS native_mobile_sync_ledger (
      company_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      canonical_ref TEXT,
      last_applied_updated_at INTEGER,
      created_at TEXT NOT NULL,
      PRIMARY KEY (company_id, idempotency_key)
    );
  `);
}

const nowIso = () => new Date().toISOString();

const SERVICE_STATUS_MAP = {
  Registered: 'New',
  Assigned: 'Assigned',
  Accepted: 'Technician Assigned',
  WIP: 'In progress',
  Completed: 'Resolved',
  Closed: 'Closed',
  Rejected: 'Rejected',
  Cancelled: 'Cancelled',
};

const REPLACEMENT_BUNDLE_STATUS_MAP = {
  PICKED: 'Picked', PACKED: 'Packed', AT_RETAILER: 'At retailer', WITH_PICKUP: 'With pickup',
  AT_TRANSPORT: 'At transport', AT_OFFICE: 'At office', RECEIVED: 'Received', PARTIAL: 'Partial',
  MISSING: 'Missing', CANCELLED: 'Cancelled',
};

export function ledgerGet(db, companyId, idempotencyKey) {
  return db.prepare('SELECT * FROM native_mobile_sync_ledger WHERE company_id=? AND idempotency_key=?').get(companyId, idempotencyKey);
}
export function ledgerPutOnce(db, companyId, idempotencyKey, entityType, canonicalRef) {
  db.prepare('INSERT INTO native_mobile_sync_ledger (company_id,idempotency_key,entity_type,canonical_ref,created_at) VALUES (?,?,?,?,?)').run(companyId, idempotencyKey, entityType, canonicalRef == null ? null : String(canonicalRef), nowIso());
}
function ledgerUpsert(db, companyId, idempotencyKey, entityType, canonicalRef, updatedAt) {
  db.prepare(`INSERT INTO native_mobile_sync_ledger (company_id,idempotency_key,entity_type,canonical_ref,last_applied_updated_at,created_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(company_id,idempotency_key) DO UPDATE SET canonical_ref=excluded.canonical_ref,last_applied_updated_at=excluded.last_applied_updated_at`)
    .run(companyId, idempotencyKey, entityType, canonicalRef == null ? null : String(canonicalRef), updatedAt == null ? null : Number(updatedAt), nowIso());
}
function uidForBundle(db, bundleId) {
  if (!bundleId) return null;
  const row = db.prepare("SELECT idempotency_key FROM native_mobile_sync_ledger WHERE entity_type='replacement_bundle' AND canonical_ref=? ORDER BY rowid LIMIT 1").get(String(bundleId));
  const key = row?.idempotency_key || '';
  return key.startsWith('replacement:replacement_bundle:') ? key.slice('replacement:replacement_bundle:'.length) : null;
}
function resolveBundleId(db, companyId, bundleUid) {
  const row = ledgerGet(db, companyId, `replacement:replacement_bundle:${bundleUid}`);
  // The web page names a parcel that was made on the PC by its number: web-b12.
  const made = row ? null : /^web-b(\d{1,12})$/.exec(String(bundleUid || ''));
  if (made) return db.prepare('SELECT id FROM replacement_bundles WHERE id = ? AND firm = ?').get(Number(made[1]), companyId)?.id || null;
  if (!row || row.entity_type !== 'replacement_bundle' || !row.canonical_ref) return null;
  return Number(row.canonical_ref);
}

const NOT_YOUR_CENTRE = 'This complaint is not assigned to your service centre any more. Pull down to refresh.';
function complaintOutsideCentre(db, firm, actor, complaintId) {
  const centre = serviceCentreScope({ database: db, firm, actor });
  if (centre === null) return false;
  const row = db.prepare('SELECT service_centre_id FROM service_complaints WHERE id = ? AND firm = ?').get(Number(complaintId), firm);
  return !row || Number(row.service_centre_id) !== centre;
}

const EDITABLE = {
  customerName: 'customer_name', customerMobile: 'phone', address: 'address', city: 'city', productModel: 'model',
  serialNumber: 'serial_number', issueDescription: 'issue_text', warrantyStatus: 'warranty_status', priority: 'priority', purchaseDate: 'purchase_date',
  billNumber: 'invoice_number', warrantyCardNumber: 'warranty_card_number', dealerName: 'dealer_name', pincode: 'pincode',
};
const EDIT_WORD = { customerName: 'name', customerMobile: 'phone', address: 'address', city: 'town', productModel: 'product', serialNumber: 'serial number', issueDescription: 'problem', warrantyStatus: 'warranty', priority: 'priority', purchaseDate: 'purchase date', billNumber: 'bill number', warrantyCardNumber: 'warranty card number', dealerName: 'dealer', pincode: 'pincode' };
function processServiceComplaintEdit({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  if (p.localId == null) return { status: 'Failed', error: 'Missing localId.' };
  const complaintId = serviceComplaintId(db, firm, p.localId);
  if (!complaintId) return { status: 'Failed', error: 'This complaint has not reached the server yet.' };
  if (complaintOutsideCentre(db, firm, actor, complaintId)) return { status: 'Failed', error: NOT_YOUR_CENTRE };
  const centre = serviceCentreScope({ database: db, firm, actor }) !== null;
  if (centre) return { status: 'Failed', error: 'A service centre cannot change a complaint’s details. Ask the office to change them.' };
  const fields = p.fields && typeof p.fields === 'object' ? p.fields : {};
  const sets = []; const values = []; const words = [];
  for (const [key, column] of Object.entries(EDITABLE)) {
    if (!Object.prototype.hasOwnProperty.call(fields, key)) continue;
    if (key === 'priority' && centre) continue;
    let v = fields[key];
    if (key === 'purchaseDate') v = Number(v) > 0 ? new Date(Number(v)).toISOString().slice(0, 10) : null;
    else if (key === 'priority') v = String(v || '').toLowerCase() === 'urgent' ? 'Urgent' : 'Normal';
    else v = String(v ?? '').trim().slice(0, key === 'issueDescription' || key === 'address' ? 1000 : 200) || null;
    if (key === 'customerName' && !v) return { status: 'Failed', error: 'The customer needs a name.' };
    sets.push(`${column} = ?`); values.push(v); words.push(EDIT_WORD[key]);
  }
  if (Object.prototype.hasOwnProperty.call(fields, 'productId') && !centre) {
    const productId = Number(fields.productId) ? withScopedMetaDb(db, () => resolveServicePhoneId(db, firm, 'service_product', fields.productId)) : null;
    if (Number(fields.productId) && !productId) return { status: 'Failed', error: 'That product is not in the list.' };
    const name = productId ? db.prepare('SELECT item_name FROM service_products WHERE id = ?').get(productId)?.item_name || null : null;
    sets.push('service_product_id = ?', 'product_name = ?'); values.push(productId, name); words.push('product');
  }
  if (!sets.length) return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
  db.prepare(`UPDATE service_complaints SET ${sets.join(', ')}, updated_at = ? WHERE id = ? AND firm = ?`).run(...values, new Date().toISOString(), complaintId, firm);
  withScopedMetaDb(db, () => CustomerOps.addComplaintRemark({ firm, complaintId, note: `Edited: ${words.join(', ')}`, author, sourceChannel: 'mobile-service-app' }));
  return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
}

function processServiceTicketCreate({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  const migratedId = p.localId == null ? null : withScopedMetaDb(db, () => CustomerOps.resolveLegacyServiceIdentity(firm, 'service_complaint', p.localId));
  if (migratedId) return { status: 'Synced', canonicalRef: migratedId, ledgerMode: 'once' };
  const ownCentre = serviceCentreScope({ database: db, firm, actor });
  const serviceCentreId = ownCentre !== null ? (ownCentre > 0 ? ownCentre : null)
    : p.serviceCentreLocalId == null ? null : withScopedMetaDb(db, () => resolveServicePhoneId(db, firm, 'service_centre', p.serviceCentreLocalId));
  const productId = Number(p.productLocalId) ? withScopedMetaDb(db, () => resolveServicePhoneId(db, firm, 'service_product', p.productLocalId)) : null;
  const product = productId ? db.prepare('SELECT id, item_name FROM service_products WHERE id = ? AND firm = ?').get(productId, firm) : null;
  const bought = Number(p.purchaseDate) ? new Date(Number(p.purchaseDate)) : p.purchaseDate ? new Date(p.purchaseDate) : null;
  const bad = CustomerOps.complaintInputError({ customerName: p.customerName, phone: p.customerMobile, address: p.address, city: p.city, model: p.productModel, serialNumber: p.serialNumber, invoiceNumber: p.billNumber, warrantyCardNumber: p.warrantyCardNumber, dealerName: p.dealerName, pincode: p.pincode, issueText: p.issueDetails })
    || (bought && (Number.isNaN(bought.getTime()) || bought.getTime() > Date.now() + 86_400_000) ? 'Pick a real purchase date that is not in the future.' : null);
  if (bad) return { status: 'Failed', error: bad };
  // A centre never sets or sees the code of a complaint it wrote itself, and the office must allow its payout.
  const byCentre = ownCentre !== null;
  const result = withScopedMetaDb(db, () => CustomerOps.createComplaint({
    firm,
    customerName: p.customerName,
    phone: p.customerMobile,
    address: p.address,
    city: p.city,
    productName: product?.item_name || undefined,
    model: p.productModel,
    serialNumber: p.serialNumber,
    invoiceNumber: p.billNumber,
    warrantyCardNumber: p.warrantyCardNumber,
    dealerName: p.dealerName,
    pincode: p.pincode,
    purchaseDate: bought ? bought.toISOString() : undefined,
    warrantyStatus: p.warrantyStatus,
    issueText: p.issueDetails,
    priority: p.priority,
    serviceCentreId,
    happyCode: byCentre || !/^\d{4,8}$/.test(String(p.happyCode ?? '').trim()) ? undefined : String(p.happyCode).trim(),
    serviceFee: byCentre ? undefined : p.serviceFee,
    feeHold: byCentre,
    legacyReference: p.complaintNumber,
    sourceChannel: 'mobile-service-app',
    author,
  }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not create the ticket.' };
  if (product) db.prepare('UPDATE service_complaints SET service_product_id = ? WHERE id = ?').run(product.id, result.id);
  return { status: 'Synced', canonicalRef: result.id, ledgerMode: 'once' };
}

function serviceComplaintId(db, firm, localId) {
  const createRow = ledgerGet(db, firm, `service-ticket:${localId}`);
  if (createRow?.entity_type === 'service_ticket_create' && createRow.canonical_ref) return Number(createRow.canonical_ref);
  return withScopedMetaDb(db, () => resolveServicePhoneId(db, firm, 'service_complaint', localId));
}

function processServiceTicketStatus({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  const localId = p.localId;
  if (localId == null) return { status: 'Failed', error: 'Missing localId.' };
  const complaintId = serviceComplaintId(db, firm, localId);
  if (!complaintId) return { status: 'Failed', error: 'The ticket this status update belongs to has not synced or migrated yet.' };
  if (complaintOutsideCentre(db, firm, actor, complaintId)) return { status: 'Failed', error: NOT_YOUR_CENTRE };
  const nextStatus = SERVICE_STATUS_MAP[String(p.status || '')];
  if (!nextStatus) return { status: 'Failed', error: `No cloud mapping for mobile status "${p.status}".` };
  if (serviceCentreScope({ database: db, firm, actor }) === null && p.serviceCentreLocalId != null) {
    const centreId = withScopedMetaDb(db, () => resolveServicePhoneId(db, firm, 'service_centre', p.serviceCentreLocalId));
    if (!centreId) return { status: 'Failed', error: 'That service centre is not on the Avatar server.' };
    const moved = withScopedMetaDb(db, () => CustomerOps.assignComplaintServiceCentre({ firm, complaintId, serviceCentreId: centreId, serviceFee: p.serviceFee, author, sourceChannel: 'mobile-service-app' }));
    if (!moved?.ok) return { status: 'Failed', error: moved?.error || 'Could not assign the complaint.' };
    if (nextStatus === 'Assigned') return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
  }
  if (nextStatus === 'Closed') {
    if (serviceCentreScope({ database: db, firm, actor }) !== null) return { status: 'Failed', error: 'A centre closes a job by completing it with the customer’s Happy Code.' };
    if (serviceRoleOf(db, firm, actor) !== 'ADMIN') return { status: 'Failed', error: 'Finish the job with the customer’s Happy Code. Only an admin can close it without the code.' };
    const why = String(p.resolution || p.serviceRemarks || '').trim();
    if (!why) return { status: 'Failed', error: 'Write why it is closed without the Happy Code.' };
    const closed = withScopedMetaDb(db, () => CustomerOps.officeCloseComplaint({ firm, complaintId, note: why, shopMessage: String(p.shopMessage || '').trim(), author, sourceChannel: 'mobile-service-app' }));
    if (!closed?.ok) return { status: 'Failed', error: closed?.error || 'Could not close the complaint.' };
    return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
  }
  if (nextStatus === 'Rejected' && serviceCentreScope({ database: db, firm, actor }) !== null) {
    const back = withScopedMetaDb(db, () => CustomerOps.returnComplaintFromCentre({ firm, complaintId, note: p.serviceRemarks, author, sourceChannel: 'mobile-service-app' }));
    if (!back?.ok) return { status: 'Failed', error: back?.error || 'Could not hand the complaint back.' };
    return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
  }
  if (!['Assigned', 'Technician Assigned', 'In progress'].includes(nextStatus) && serviceCentreScope({ database: db, firm, actor }) !== null) return { status: 'Failed', error: 'A centre can accept a job, start it, finish it with the Happy Code or hand it back. Ask the office for anything else.' };
  const current = db.prepare('SELECT status FROM service_complaints WHERE id = ?').get(complaintId)?.status;
  if (current === nextStatus) {
    withScopedMetaDb(db, () => CustomerOps.addComplaintRemark({ firm, complaintId, note: p.serviceRemarks || p.resolution, author, sourceChannel: 'mobile-service-app' }));
    return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
  }
  const result = withScopedMetaDb(db, () => CustomerOps.transitionComplaint({
    firm,
    complaintId,
    status: nextStatus,
    note: p.serviceRemarks || p.resolution,
    author,
    sourceChannel: 'mobile-service-app',
  }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not update the ticket.' };
  return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
}

function processServiceTicketHappyCode({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  if (serviceCentreScope({ database: db, firm, actor }) !== null) return { status: 'Failed', error: 'Only the office can change a Happy Code.' };
  const complaintId = serviceComplaintId(db, firm, p.localId);
  if (!complaintId) return { status: 'Failed', error: 'The ticket this Happy Code belongs to has not synced yet.' };
  if (!/^\d{4,8}$/.test(String(p.happyCode || '').trim())) return { status: 'Failed', error: 'A Happy Code is 4 to 8 digits.' };
  const result = withScopedMetaDb(db, () => CustomerOps.resetComplaintHappyCode({ firm, complaintId, happyCode: String(p.happyCode).trim(), author }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not change the Happy Code.' };
  return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
}

function processServiceTicketDelete({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  if (serviceCentreScope({ database: db, firm, actor }) !== null) return { status: 'Failed', error: 'Only the office can delete a complaint.' };
  const complaintId = serviceComplaintId(db, firm, p.localId);
  if (!complaintId) return { status: 'Synced', ledgerMode: 'once' }; 
  const result = withScopedMetaDb(db, () => CustomerOps.deleteComplaintFromPhone({ firm, complaintId, note: p.reason, author, sourceChannel: 'mobile-service-app' }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not delete the complaint.' };
  return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
}

function processServiceComplaintPayout({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  if (serviceCentreScope({ database: db, firm, actor }) !== null) return { status: 'Failed', error: 'Only the office sets a job’s payout.' };
  const complaintId = serviceComplaintId(db, firm, p.localId);
  if (!complaintId) return { status: 'Failed', error: 'This complaint has not reached the server yet.' };
  const result = withScopedMetaDb(db, () => CustomerOps.setComplaintPayout({ firm, complaintId, amount: p.amount, author, sourceChannel: 'mobile-service-app' }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not set the payout.' };
  return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
}
const serviceRoleOf = (db, firm, actor) => readServiceMe({ database: db, firm, actor })?.user?.role || '';
function processServiceComplaintTagReplacement({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  if (serviceCentreScope({ database: db, firm, actor }) !== null) return { status: 'Failed', error: 'Only the office issues a replacement tag.' };
  const complaintId = serviceComplaintId(db, firm, p.localId);
  if (!complaintId) return { status: 'Failed', error: 'This complaint has not reached the server yet.' };
  const made = withScopedMetaDb(db, () => CustomerOps.issueReplacementTag({ firm, complaintId, tagNumber: p.tagNumber, quantity: p.quantity, reason: p.note, billNumber: p.billNumber, warrantyCardNumber: p.warrantyCardNumber, author, sourceChannel: 'mobile-service-app' }));
  if (!made?.ok) return { status: 'Failed', error: made?.error || 'Could not issue the tag.' };
  return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
}
function processServiceReplacementTagDecide({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  if (serviceRoleOf(db, firm, actor) !== 'ADMIN') return { status: 'Failed', error: 'Only an admin approves a replacement tag.' };
  const complaintId = serviceComplaintId(db, firm, p.localId);
  if (!complaintId) return { status: 'Failed', error: 'This complaint has not reached the server yet.' };
  const result = withScopedMetaDb(db, () => CustomerOps.decideReplacementTag({ firm, complaintId, decision: p.decision, tagNumber: p.tagNumber, note: p.note, author, sourceChannel: 'mobile-service-app' }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not save the decision.' };
  return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
}

function processServiceTagRequest({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  const complaintId = serviceComplaintId(db, firm, p.complaintLocalId);
  if (!complaintId) return { status: 'Failed', error: 'The complaint for this tag has not synced yet.' };
  if (complaintOutsideCentre(db, firm, actor, complaintId)) return { status: 'Failed', error: NOT_YOUR_CENTRE };
  const result = withScopedMetaDb(db, () => CustomerOps.upsertTagRequest({ firm, complaintId, reason: p.reason, hasPhotos: !!p.hasPhotos, author, sourceChannel: 'mobile-service-app' }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not send the tag request.' };
  return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
}
function processServiceTagResolve({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  if (serviceCentreScope({ database: db, firm, actor }) !== null) return { status: 'Failed', error: 'Only the office approves a claim tag.' };
  const complaintId = serviceComplaintId(db, firm, p.complaintLocalId);
  if (!complaintId) return { status: 'Failed', error: 'The complaint for this tag has not synced yet.' };
  const result = withScopedMetaDb(db, () => CustomerOps.resolveTagRequest({ firm, complaintId, status: p.status, remarks: p.remarks, author, sourceChannel: 'mobile-service-app' }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not save the tag decision.' };
  return { status: 'Synced', canonicalRef: complaintId, ledgerMode: 'once' };
}

function processServiceComplaintComplete({ db, firm, item, author, actor }) {
  const p=item.payload||{},complaintId=serviceComplaintId(db,firm,p.localId);
  if(!complaintId)return{status:'Failed',error:'The ticket this completion belongs to has not synced or migrated yet.'};
  if(complaintOutsideCentre(db,firm,actor,complaintId))return{status:'Failed',error:NOT_YOUR_CENTRE};
  const spares=[];
  for(const row of Array.isArray(p.spares)?p.spares:[]){
    const spareId=withScopedMetaDb(db,()=>resolveServicePhoneId(db,firm,'service_spare',row.spareLocalId));
    if(!spareId)return{status:'Failed',error:`Spare ${row.spareLocalId} has not migrated to the canonical service catalogue.`};
    spares.push({spareId,quantity:Number(row.quantity),bucket:String(row.bucket||'').toLowerCase()==='used'?'used':'fresh'});
  }
  const result=withScopedMetaDb(db,()=>CustomerOps.completeComplaint({firm,complaintId,happyCode:p.happyCode,idempotencyKey:item.idempotencyKey,spares,note:p.serviceRemarks||p.resolution,sourceChannel:'mobile-service-app',author,allowMinus:p.allowMinus===true}));
  if(!result?.ok)return{status:'Failed',error:result?.error||'Could not complete the ticket.',...(result?.needsStockConfirm?{needsStockConfirm:true}:{})};
  return{status:'Synced',canonicalRef:complaintId,ledgerMode:'once'};
}

function processServiceSpareRequestCreate({ db, firm, item, author, actor }) {
  const p=item.payload||{};
  const migratedId=p.localId==null?null:withScopedMetaDb(db,()=>CustomerOps.resolveLegacyServiceIdentity(firm,'service_spare_request',p.localId));
  if(migratedId)return{status:'Synced',canonicalRef:migratedId,ledgerMode:'once'};
  const centreId=withScopedMetaDb(db,()=>resolveServicePhoneId(db,firm,'service_centre',p.serviceCentreLocalId));
  const spareId=withScopedMetaDb(db,()=>resolveServicePhoneId(db,firm,'service_spare',p.spareLocalId));
  if(!centreId||!spareId)return{status:'Failed',error:'The service centre or spare has not migrated to the canonical service catalogue.'};
  const ownCentre=serviceCentreScope({database:db,firm,actor});
  if(ownCentre!==null&&Number(centreId)!==ownCentre)return{status:'Failed',error:'You can ask for spares only for your own service centre.'};
  const complaintId=p.complaintLocalId==null?null:serviceComplaintId(db,firm,p.complaintLocalId);
  if(p.complaintLocalId!=null&&!complaintId)return{status:'Failed',error:'The related complaint has not synced or migrated yet.'};
  const urgency = String(p.urgency || 'Normal').trim().toLowerCase() === 'urgent' ? 'Urgent' : 'Normal';
  const result=withScopedMetaDb(db,()=>CustomerOps.createSpareRequest({firm,serviceCentreId:centreId,spareId,complaintId,quantity:p.quantity,urgency,note:p.reason,idempotencyKey:item.idempotencyKey,legacyId:p.localId,author}));
  if(!result?.ok)return{status:'Failed',error:result?.error||'Could not create the spare request.'};
  return{status:'Synced',canonicalRef:result.id,ledgerMode:'once'};
}

function processServiceSpareRequestReceive({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  const result = receiveSpareRequestFromPhone({ database: db, firm, phoneRequestId: p.localId, actor, author });
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not confirm the spares arrived.' };
  return { status: 'Synced', canonicalRef: result.id, ledgerMode: 'once' };
}

function processServiceOfficeAction({ db, firm, item, author, actor }) {
  const result = applyServiceOfficeAction({ database: db, firm, actor, author, payload: item.payload });
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not save this change.' };
  return { status: 'Synced', ledgerMode: 'once' };
}
function processServiceSpareRequestDecide({ db, firm, item, author, actor }) {
  const result = decideSpareRequestFromPhone({ database: db, firm, actor, author, payload: item.payload });
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not answer the spare request.' };
  return { status: 'Synced', canonicalRef: result.id, ledgerMode: 'once' };
}
function processServiceSpareRequestCancel({ db, firm, item, author, actor }) {
  const result = cancelSpareRequestFromPhone({ database: db, firm, actor, author, payload: item.payload });
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not delete the spare request.' };
  return { status: 'Synced', canonicalRef: result.id, ledgerMode: 'once' };
}
function processServiceLoginCreate({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  const me = readServiceMe({ database: db, firm, actor });
  if (me?.user?.role !== 'ADMIN') return { status: 'Failed', error: 'Only an admin can make logins.' };
  const centreId = withScopedMetaDb(db, () => resolveServicePhoneId(db, firm, 'service_centre', p.serviceCentreLocalId));
  if (!centreId) return { status: 'Failed', error: 'The centre for this login is not on the server yet. Pull down to refresh.' };
  const result = createServiceLogin({ name: p.name, login: p.login, password: p.password, role: 'SERVICE_CENTRE', centreId, mobile: p.mobile, author });
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not make the login.' };
  return { status: 'Synced', canonicalRef: result.id, ledgerMode: 'once' };
}

function processServiceLoginUpdate({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  if (serviceRoleOf(db, firm, actor) !== 'ADMIN') return { status: 'Failed', error: 'Only an admin can change logins.' };
  const result = updateServiceLogin(p.loginId, { ...(p.password ? { password: String(p.password) } : {}), ...(typeof p.active === 'boolean' ? { active: p.active } : {}) }, author);
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not change the login.' };
  return { status: 'Synced', canonicalRef: Number(p.loginId), ledgerMode: 'once' };
}

const NEWER_SAVED = 'A newer change is already saved for this parcel. Refresh and try again.';
const isAdminActor = (actor) => actor?.role === 'admin' || actor?.role === 'owner' || actor?.replacementRole === 'ADMIN';
const mayReceive = (actor) => isAdminActor(actor) || actor?.replacementRole === 'OFFICE';
const bundleRow = (db, firm, id) => db.prepare('SELECT * FROM replacement_bundles WHERE id = ? AND firm = ?').get(Number(id), firm) || null;
/** Is this parcel in the company the phone is working in? */
function inActorCompany(db, firm, bundleId, actor) {
  if (!actor?.replacementCompany) return true;
  const owner = bundleOwnerLookup(db, firm)(bundleId);
  return currentCompany(actor.aliases, owner) === currentCompany(actor.aliases, actor.replacementCompany);
}
const checkedPlace = (value) => (value == null || String(value).trim() === '' ? { place: undefined } : CustomerOps.parcelPlace(value) ? { place: CustomerOps.parcelPlace(value) } : { error: 'Pick the place from the list.' });

function processReplacementBundle({ db, firm, item, author, actor }) {
  const p = { ...(item.payload || {}) };
  // The person who picked a new parcel is the person who is signed in. Only an admin may enter it for somebody else.
  if (actor?.id && actor?.name && (!isAdminActor(actor) || String(p.picked_by_uid) === String(actor.id))) { p.picked_by_uid = actor.id; p.picked_by_name = actor.name; }
  const place = checkedPlace(p.holding_location);
  if (place.error) return { status: 'Failed', error: place.error };
  p.holding_location = place.place;
  if (/••••/.test(String(p.notes || ''))) delete p.notes; // the phone saw this note with the code taken out
  const updatedAt = Number(p.updated_at) || 0;
  const key = item.idempotencyKey;
  const existing = ledgerGet(db, firm, key);
  if (existing && existing.entity_type === 'replacement_bundle' && existing.last_applied_updated_at != null && updatedAt <= existing.last_applied_updated_at) {
    return { status: 'Conflict', error: NEWER_SAVED, ledgerMode: 'upsert-noop' };
  }
  let bundleId = existing?.canonical_ref ? Number(existing.canonical_ref) : resolveBundleId(db, firm, p.uid);
  let createdNow = false;
  if (!bundleId && p.code) {
    // The same code is the same parcel only inside one company and for the same shop. Otherwise it is a clash, never an edit.
    const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    const used = db.prepare('SELECT * FROM replacement_bundles WHERE firm = ? AND lower(code) = lower(?)').all(firm, String(p.code).trim()).find((b) => inActorCompany(db, firm, b.id, actor));
    if (used && !sameName(used.party_name, p.party_name)) return { status: 'Failed', error: `Parcel code ${String(p.code).trim()} is already used on another parcel. Use a new code.` };
    if (used) bundleId = used.id;
  }
  if (bundleId && actor?.collector && String(bundleRow(db, firm, bundleId)?.picked_by_uid || '') !== String(actor.id)) return { status: 'Failed', error: 'Collect pieces adds new parcels only. Ask the office to change this one.' };
  if (bundleId && (!bundleRow(db, firm, bundleId) || !inActorCompany(db, firm, bundleId, actor))) return { status: 'Failed', error: 'This parcel is not in your company\'s list.' };
  if (!bundleId) {
    const caseResult = withScopedMetaDb(db, () => CustomerOps.createReplacementCase({
      firm,
      customerName: p.party_name || 'Field pickup (mobile)',
      ...(p.party_ledger ? { retailerLedgerName: p.party_ledger } : {}),
      phone: p.party_mobile,
      requestedItemName: 'Pending office review (mobile field pickup)',
      priority: String(p.priority || '').toUpperCase() === 'URGENT' ? 'Urgent' : 'Normal',
      reason: `Auto-created from a mobile Replacement app field pickup (parcel code ${p.code || 'n/a'}). Awaiting office review and formal verification.`,
      author,
    }));
    if (!caseResult?.ok) return { status: 'Failed', error: caseResult?.error || 'Could not create the linked replacement case.' };
    const bundleResult = withScopedMetaDb(db, () => CustomerOps.createReplacementBundle({
      firm, replacementId: caseResult.id, code: p.code, partyName: p.party_name, phone: p.party_mobile,
      holdingLocation: p.holding_location, transportName: p.transport_name, lrNumber: p.lr_number,
      pickedByName: p.picked_by_name, pickedByUid: p.picked_by_uid, locationDetails: p.location_details, extraParties: p.extra_parties, area: p.area,
      priority: String(p.priority || '').toUpperCase() === 'URGENT' ? 'Urgent' : 'Normal', notes: p.notes, author, otherCompany: (id) => !inActorCompany(db, firm, id, actor),
    }));
    if (!bundleResult?.ok) return { status: 'Failed', error: bundleResult?.error || 'Could not create the return bundle.' };
    bundleId = bundleResult.id;
    createdNow = true;
    if (actor?.replacementCompany) { setBundleOwner(db, bundleId, actor.replacementCompany); setCaseOwner(db, caseResult.id, actor.replacementCompany); }
  }
  const mappedStatus = REPLACEMENT_BUNDLE_STATUS_MAP[String(p.status || '').toUpperCase()];
  let justReceived = false;
  if (mappedStatus) {
    const currentRow = bundleRow(db, firm, bundleId);
    if (currentRow && mappedStatus !== currentRow.status) {
      const isReceipt = mappedStatus === 'Received' || mappedStatus === 'Partial';
      if (isReceipt && !mayReceive(actor)) return { status: 'Failed', error: 'Only the office or an Admin can mark a parcel received.' };
      justReceived = isReceipt;
      const moveResult = withScopedMetaDb(db, () => CustomerOps.moveReplacementBundle({
        firm, bundleId, status: mappedStatus, holdingLocation: p.holding_location,
        transportName: p.transport_name, lrNumber: p.lr_number, author, byAdmin: isAdminActor(actor),
        note: p.status_note == null ? undefined : String(p.status_note).slice(0, 500),
        ...(isReceipt ? { presentedCode: p.code } : {}),
      }));
      if (!moveResult?.ok) {
        if (moveResult.error === 'Invalid return-bundle status change.' || moveResult.error === CustomerOps.RECEIVED_LOCKED) {
          ledgerUpsert(db, firm, key, 'replacement_bundle', bundleId, updatedAt);
          return { status: 'Conflict', error: moveResult.error === CustomerOps.RECEIVED_LOCKED ? moveResult.error : `This parcel is ${String(currentRow.status).toLowerCase()} now, so it cannot be changed to ${mappedStatus.toLowerCase()}. Refresh and look again.`, canonicalRef: bundleId, ledgerMode: 'upsert-reconciled' };
        }
        return { status: 'Failed', error: moveResult?.error || `Could not move bundle to ${mappedStatus}.` };
      }
    }
  }
  if (!createdNow) {
    const edited = withScopedMetaDb(db, () => CustomerOps.editReplacementBundleDetails({
      firm, bundleId, author, justReceived,
      holdingLocation: justReceived ? undefined : p.holding_location, locationDetails: p.location_details, partyName: p.party_name, phone: p.party_mobile,
      area: p.area, transportName: p.transport_name, lrNumber: p.lr_number, extraParties: p.extra_parties, notes: p.notes,
      priority: p.priority == null ? undefined : (String(p.priority).toUpperCase() === 'URGENT' ? 'Urgent' : 'Normal'),
    }));
    if (edited && edited.ok === false) return { status: 'Failed', error: edited.error };
  }
  ledgerUpsert(db, firm, key, 'replacement_bundle', bundleId, updatedAt);
  return { status: 'Synced', canonicalRef: bundleId, ledgerMode: 'upsert-done' };
}

function processReplacementBundleItem({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  const updatedAt = Number(p.updated_at) || 0;
  const key = item.idempotencyKey;
  const existing = ledgerGet(db, firm, key);
  if (existing && existing.last_applied_updated_at != null && updatedAt <= existing.last_applied_updated_at) return { status: 'Conflict', error: NEWER_SAVED };
  const bundleId = resolveBundleId(db, firm, p.bundle_uid);
  if (!bundleId || !inActorCompany(db, firm, bundleId, actor)) return { status: 'Failed', error: 'The bundle this item belongs to has not synced yet.' };
  const result = withScopedMetaDb(db, () => CustomerOps.upsertReplacementBundleItem({ firm, bundleId, uid: p.uid, itemName: p.item_name, quantity: p.quantity, remark: p.remark, deleted: !!p.deleted, author }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not save the bundle item.' };
  ledgerUpsert(db, firm, key, 'replacement_bundle_item', bundleId, updatedAt);
  return { status: 'Synced', canonicalRef: bundleId, ledgerMode: 'upsert-done' };
}

function processReplacementMovement({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  const updatedAt = Number(p.updated_at) || 0;
  const key = item.idempotencyKey;
  const existing = ledgerGet(db, firm, key);
  if (existing && existing.last_applied_updated_at != null && updatedAt <= existing.last_applied_updated_at) return { status: 'Conflict', error: NEWER_SAVED };
  const bundleId = resolveBundleId(db, firm, p.bundle_uid);
  if (!bundleId || !inActorCompany(db, firm, bundleId, actor)) return { status: 'Failed', error: 'The bundle this movement belongs to has not synced yet.' };
  const to = checkedPlace(p.to_location);
  if (to.error) return { status: 'Failed', error: to.error };
  if (to.place) {
    const edited = withScopedMetaDb(db, () => CustomerOps.editReplacementBundleDetails({ firm, bundleId, holdingLocation: to.place, ...(p.details ? { locationDetails: p.details } : {}), author }));
    if (edited?.ok === false) return { status: 'Failed', error: edited.error };
  }
  const result = withScopedMetaDb(db, () => CustomerOps.addReplacementBundleFollowUp({ firm, bundleId, note: `Location update: ${p.from_location || '?'} -> ${p.to_location || '?'}${p.details ? ' (' + p.details + ')' : ''}${p.note ? ' -- ' + p.note : ''}`, author }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not record the movement.' };
  ledgerUpsert(db, firm, key, 'replacement_movement', bundleId, updatedAt);
  return { status: 'Synced', canonicalRef: bundleId, ledgerMode: 'upsert-done' };
}

function processReplacementFollowUp({ db, firm, item, author, actor }) {
  const p = item.payload || {};
  const updatedAt = Number(p.updated_at) || 0;
  const key = item.idempotencyKey;
  const existing = ledgerGet(db, firm, key);
  if (existing && existing.last_applied_updated_at != null && updatedAt <= existing.last_applied_updated_at) return { status: 'Conflict', error: NEWER_SAVED };
  const bundleId = resolveBundleId(db, firm, p.bundle_uid);
  if (!bundleId || !inActorCompany(db, firm, bundleId, actor)) return { status: 'Failed', error: 'The bundle this follow-up belongs to has not synced yet.' };
  const next = p.next_at ? new Date(Number(p.next_at)) : null;
  if (next && Number.isNaN(next.getTime())) return { status: 'Failed', error: 'Pick a real date for the next follow-up.' };
  const result = withScopedMetaDb(db, () => CustomerOps.addReplacementBundleFollowUp({ firm, bundleId, note: p.note, nextAt: next ? next.toISOString() : undefined, author }));
  if (!result?.ok) return { status: 'Failed', error: result?.error || 'Could not record the follow-up.' };
  ledgerUpsert(db, firm, key, 'replacement_follow_up', bundleId, updatedAt);
  return { status: 'Synced', canonicalRef: bundleId, ledgerMode: 'upsert-done' };
}

function notYetSupported(entityType) {
  return { status: 'Failed', error: `${entityType} is not part of the unified Replacement lifecycle (mobile-local staff/session bookkeeping).` };
}

const HANDLERS = {
  service_ticket_create: processServiceTicketCreate,
  service_ticket_status: processServiceTicketStatus,
  service_complaint_edit: processServiceComplaintEdit,
  service_complaint_complete: processServiceComplaintComplete,
  service_complaint_payout: processServiceComplaintPayout,
  service_complaint_tag_replacement: processServiceComplaintTagReplacement,
  service_replacement_tag_decide: processServiceReplacementTagDecide,
  service_ticket_happy_code: processServiceTicketHappyCode,
  service_ticket_delete: processServiceTicketDelete,
  service_tag_request: processServiceTagRequest,
  service_tag_resolve: processServiceTagResolve,
  service_spare_request_create: processServiceSpareRequestCreate,
  service_spare_request_receive: processServiceSpareRequestReceive,
  service_office_action: processServiceOfficeAction,
  service_spare_request_decide: processServiceSpareRequestDecide,
  service_spare_request_cancel: processServiceSpareRequestCancel,
  service_login_create: processServiceLoginCreate,
  service_login_update: processServiceLoginUpdate,
  replacement_bundle: processReplacementBundle,
  replacement_bundle_item: processReplacementBundleItem,
  replacement_movement: processReplacementMovement,
  replacement_follow_up: processReplacementFollowUp,
};

const BI_TO_MOBILE_STATUS = Object.fromEntries(Object.entries(REPLACEMENT_BUNDLE_STATUS_MAP).map(([k, v]) => [v, k]));
const MOBILE_HOLDING_LOCATIONS = new Set(['WITH_PICKUP', 'AT_RETAILER', 'AT_TRANSPORT', 'AT_OFFICE', 'AT_GODOWN', 'AT_HOME', 'OTHER']);
function biHoldingLocationToMobile(value) {
  const upper = String(value || '').toUpperCase().replace(/\s+/g, '_');
  return MOBILE_HOLDING_LOCATIONS.has(upper) ? upper : 'OTHER';
}

const OPERATIONS_MERGES_SQL = 'CREATE TABLE IF NOT EXISTS _operations_merges (source_company_id TEXT NOT NULL, source_table TEXT NOT NULL, source_id INTEGER NOT NULL, target_id INTEGER NOT NULL, merged_at TEXT NOT NULL, PRIMARY KEY (source_company_id, source_table, source_id))';
export function ensureBundleOwnerSchema(db) {
  db.exec('CREATE TABLE IF NOT EXISTS _replacement_bundle_owners (bundle_id INTEGER PRIMARY KEY, company_id TEXT NOT NULL, set_at TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS _replacement_case_owners (case_id INTEGER PRIMARY KEY, company_id TEXT NOT NULL, set_at TEXT NOT NULL)');
  db.exec(OPERATIONS_MERGES_SQL);
}
export function setCaseOwner(db, caseId, companyId) {
  if (!caseId || !companyId) return;
  ensureBundleOwnerSchema(db);
  db.prepare('INSERT OR IGNORE INTO _replacement_case_owners (case_id, company_id, set_at) VALUES (?, ?, ?)').run(Number(caseId), String(companyId), new Date().toISOString());
}
export function replacementOwnerLookups(db, defaultCompany) {
  const bundleOf = bundleOwnerLookup(db, defaultCompany);
  const cases = new Map();
  for (const row of db.prepare('SELECT id, replacement_id FROM replacement_bundles').all()) {
    const owner = bundleOf(row.id);
    if (owner !== defaultCompany && !cases.has(Number(row.replacement_id))) cases.set(Number(row.replacement_id), owner);
  }
  for (const row of db.prepare("SELECT target_id, source_company_id FROM _operations_merges WHERE source_table = 'replacement_cases'").all()) cases.set(Number(row.target_id), row.source_company_id);
  for (const row of db.prepare('SELECT case_id, company_id FROM _replacement_case_owners').all()) cases.set(Number(row.case_id), row.company_id);
  return { bundle: bundleOf, caseOf: (caseId) => cases.get(Number(caseId)) || defaultCompany };
}
export function setBundleOwner(db, bundleId, companyId) {
  if (!bundleId || !companyId) return;
  ensureBundleOwnerSchema(db);
  db.prepare('INSERT OR IGNORE INTO _replacement_bundle_owners (bundle_id, company_id, set_at) VALUES (?, ?, ?)').run(Number(bundleId), String(companyId), new Date().toISOString());
}
export function bundleOwnerLookup(db, defaultCompany) {
  ensureBundleOwnerSchema(db);
  const owners = new Map();
  for (const row of db.prepare("SELECT target_id, source_company_id FROM _operations_merges WHERE source_table = 'replacement_bundles'").all()) owners.set(Number(row.target_id), row.source_company_id);
  for (const row of db.prepare('SELECT bundle_id, company_id FROM _replacement_bundle_owners').all()) owners.set(Number(row.bundle_id), row.company_id);
  return (bundleId) => owners.get(Number(bundleId)) || defaultCompany;
}

export function applyReplacementAccountChange({ database, userId, name, replacementCompany }) {
  const uid = String(userId || '').trim();
  if (!uid) return { renamed: 0, assigned: 0 };
  ensureBundleOwnerSchema(database);
  let renamed = 0; let assigned = 0;
  const cleanName = String(name || '').trim();
  if (cleanName) renamed = Number(database.prepare("UPDATE replacement_bundles SET picked_by_name = ? WHERE picked_by_uid = ? AND coalesce(picked_by_name, '') <> ?").run(cleanName, uid, cleanName).changes || 0);
  if (replacementCompany) {
    assigned = Number(database.prepare(`INSERT OR IGNORE INTO _replacement_bundle_owners (bundle_id, company_id, set_at)
      SELECT b.id, ?, ? FROM replacement_bundles b WHERE b.picked_by_uid = ?
        AND b.id NOT IN (SELECT target_id FROM _operations_merges WHERE source_table = 'replacement_bundles')`).run(String(replacementCompany), new Date().toISOString(), uid).changes || 0);
  }
  return { renamed, assigned };
}

export function readReplacementBundles({ database, firm, replacementCompany = null, aliases = null }) {
  ensureMobileSyncSchema(database);
  let { rows } = withScopedMetaDb(database, () => CustomerOps.listReplacementBundles(firm));
  if (replacementCompany) {
    const ownerOf = bundleOwnerLookup(database, firm);
    const mine = currentCompany(aliases, replacementCompany);
    rows = rows.filter((r) => currentCompany(aliases, ownerOf(r.id)) === mine);
  }
  return {
    rows: rows.map((r) => {
      const mobileUid = uidForBundle(database, r.id);
      return {
      code: r.code,
      ...(mobileUid ? { uid: mobileUid } : {}),
      bundle_id: r.id,
      party_name: r.party_name || '',
      party_mobile: r.phone || '',
      picked_at: r.picked_at ? Date.parse(r.picked_at) : null,
      location_details: r.location_details || '',
      extra_parties: r.extra_parties || '',
      area: r.area || '',
      picked_by_name: r.picked_by_name || '',
      picked_by_uid: r.picked_by_uid || '',
      item_names: r.item_names || '',
      replacement_id: r.replacement_id,
      status: BI_TO_MOBILE_STATUS[r.status] || 'PICKED',
      holding_location: biHoldingLocationToMobile(r.holding_location),
      transport_name: r.transport_name || '',
      lr_number: r.lr_number || '',
      priority: String(r.priority || '').toUpperCase() === 'URGENT' ? 'URGENT' : 'NORMAL',
      notes: r.notes || '',
      received: r.status === 'Received',
      received_at: r.status === 'Received' && r.received_at ? Date.parse(r.received_at) : null,
      received_by_name: r.received_by || '',
      updated_at: Date.parse(r.updated_at) || Date.now(),
      };
    }),
  };
}

export function processMobileSyncBatch({ database, body, actor }) {
  const firm = String(body?.firm || '').trim();
  if (!firm || firm === '__combined__') throw new Error('A single firm is required.');
  if (actor?.role === 'viewer') throw new Error('Not permitted');
  const items = Array.isArray(body?.items) ? body.items : [];
  const author = String(actor?.name || actor?.email || 'mobile-app').slice(0, 160);
  ensureMobileSyncSchema(database);
  if (items.some((item) => String(item?.entityType || '').startsWith('replacement_'))) withScopedMetaDb(database, () => CustomerOps.listReplacementBundleItems(firm, 0)); // makes the tables on a new database
  const results = items.map((item) => {
    const idempotencyKey = String(item?.idempotencyKey || '');
    const entityType = String(item?.entityType || '');
    if (!idempotencyKey || !entityType) return { idempotencyKey, status: 'Failed', error: 'Missing idempotencyKey or entityType.' };
    const handler = HANDLERS[entityType];
    if (!handler) { const nope = notYetSupported(entityType); return { idempotencyKey, status: nope.status, error: nope.error }; }
    if (entityType === 'service_ticket_create' || entityType === 'service_ticket_status' || entityType === 'service_complaint_edit' || entityType === 'service_complaint_complete' || entityType === 'service_complaint_payout' || entityType === 'service_complaint_tag_replacement' || entityType === 'service_replacement_tag_decide' || entityType === 'service_ticket_happy_code' || entityType === 'service_ticket_delete' || entityType === 'service_tag_request' || entityType === 'service_tag_resolve' || entityType === 'service_spare_request_create' || entityType === 'service_spare_request_receive' || entityType === 'service_office_action' || entityType === 'service_spare_request_decide' || entityType === 'service_spare_request_cancel' || entityType === 'service_login_create') {
      const existing = ledgerGet(database, firm, idempotencyKey);
      if (existing) return { idempotencyKey, status: 'Conflict' };
    }
    let outcome;
    try {
      outcome = handler({ db: database, firm, item, author, actor });
    } catch (error) {
      return { idempotencyKey, status: 'Failed', error: String(error?.message || error).slice(0, 300) };
    }
    if (outcome.status === 'Synced' && outcome.ledgerMode === 'once') ledgerPutOnce(database, firm, idempotencyKey, entityType, outcome.canonicalRef);
    return { idempotencyKey, status: outcome.status, ...(outcome.error ? { error: outcome.error } : {}), ...(outcome.needsStockConfirm ? { needsStockConfirm: true } : {}) };
  });
  results.forEach((result, index) => {
    if (result.status === 'Failed') console.warn(JSON.stringify({ mobileSyncRejected: true, firm, entityType: String(items[index]?.entityType || ''), error: result.error || '' }));
  });
  return { firm, results };
}
