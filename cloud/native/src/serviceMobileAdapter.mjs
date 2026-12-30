import * as CustomerOps from '../../../server/lib/customerOperationsStore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { importLegacyServiceSnapshot } from '../../../server/lib/serviceLegacyImport.mjs';
import { officeCodes } from '../../../server/lib/serviceOfficeCode.mjs';
import { complaintSmsRows, smsForOffice } from '../../../server/lib/complaintSms.mjs';
import { ensureServiceOfficeSchema, readPhoneRecords, removedIds } from './serviceOfficeActions.mjs';
import { centreCompany, ensureCentreVisitSchema, visitEveryDefault } from '../../../server/lib/centreVisits.mjs';
import { profile } from '../../../server/lib/companyProfile.mjs';

export const SERVICE_ROLES = ['ADMIN', 'REGISTRAR', 'SERVICE_CENTRE'];

const PHONE_COMPLAINT_STATUS = {
  New: 'Registered',
  'Verification Pending': 'Registered',
  Assigned: 'Assigned',
  'Technician Assigned': 'Accepted',
  'Visit scheduled': 'Accepted',
  'In progress': 'WIP',
  'Spare Required': 'WIP',
  'Awaiting spare': 'WIP',
  'Replacement recommended': 'WIP',
  Escalated: 'WIP',
  Resolved: 'Completed',
  'Customer Confirmation Pending': 'Completed',
  Closed: 'Closed',
  Rejected: 'Rejected',
  Cancelled: 'Cancelled',
};
const PHONE_REQUEST_STATUS = { Requested: 'REQUESTED', Approved: 'APPROVED', Dispatched: 'DISPATCHED', Received: 'FULFILLED', Rejected: 'REJECTED', Cancelled: 'CANCELLED' };

const clean = (value) => String(value ?? '').trim();
const shownName = (value) => clean(value).replace(/\s*\[legacy [^\]]+\]$/, '');
const ms = (value) => { const t = Date.parse(String(value || '')); return Number.isFinite(t) ? t : 0; };
const INT_ID = /^-?\d{1,10}$/;
const asPhoneInt = (value) => (INT_ID.test(clean(value)) && Math.abs(Number(value)) <= 2147483647 ? Number(value) : null);

function scoped(database, operation) {
  return withScopedMetaDb(database, () => { CustomerOps.initialize(); return operation(); });
}

function tableExists(database, name) {
  return !!database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
}

function idMaps(database, firm) {
  const maps = {};
  for (const row of database.prepare('SELECT entity_type, legacy_id, canonical_id FROM service_legacy_identity_map WHERE firm=?').all(firm)) {
    const phone = asPhoneInt(row.legacy_id);
    if (phone === null) continue;
    (maps[row.entity_type] ||= new Map()).set(Number(row.canonical_id), phone);
  }
  if (tableExists(database, 'native_mobile_sync_ledger')) {
    for (const row of database.prepare("SELECT idempotency_key, canonical_ref FROM native_mobile_sync_ledger WHERE entity_type='service_ticket_create' AND canonical_ref IS NOT NULL").all()) {
      const phone = asPhoneInt(String(row.idempotency_key || '').replace(/^service-ticket:/, ''));
      if (phone !== null) (maps.service_complaint ||= new Map()).set(Number(row.canonical_ref), phone);
    }
  }
  return maps;
}
const phoneIdOf = (maps, type, canonicalId) => {
  if (canonicalId === null || canonicalId === undefined || canonicalId === '') return null;
  return maps[type]?.get(Number(canonicalId)) ?? -Number(canonicalId);
};

export function resolveServicePhoneId(database, firm, entityType, phoneId) {
  const value = Number(phoneId);
  if (!Number.isFinite(value) || value === 0) return null;
  if (value < 0) {
    const table = { service_centre: 'service_centres', service_spare: 'service_spares', service_product: 'service_products', service_complaint: 'service_complaints', service_spare_request: 'service_spare_requests' }[entityType];
    if (!table) return null;
    const row = database.prepare(`SELECT id FROM ${table} WHERE id=?`).get(-value);
    return row ? Number(row.id) : null;
  }
  return CustomerOps.resolveLegacyServiceIdentity(firm, entityType, value);
}

function legacyPayloads(database, firm, collection) {
  const out = new Map();
  for (const row of database.prepare('SELECT legacy_id, payload_json FROM service_legacy_records WHERE firm=? AND collection_name=?').all(firm, collection)) {
    try { out.set(clean(row.legacy_id), JSON.parse(row.payload_json)); } catch {  }
  }
  return out;
}
const baseFor = (payloads, phoneId) => (phoneId !== null && phoneId > 0
  ? Object.fromEntries(Object.entries(payloads.get(String(phoneId)) || {}).filter(([, value]) => value !== null && value !== undefined))
  : {});

function identityFor(database, firm, actor) {
  const maps = idMaps(database, firm);
  const legacy = legacyIdentity(database, firm, actor);
  const explicitRole = clean(actor?.serviceRole).toUpperCase();
  if (SERVICE_ROLES.includes(explicitRole)) {
    const centre = Number(actor?.serviceCentreId) || legacy?.serviceCentreId || null;
    return { role: explicitRole, serviceCentreId: centre, phoneCentreId: centre ? phoneIdOf(maps, 'service_centre', centre) : null, legacyUserId: legacy?.legacyUserId ?? null, source: 'login' };
  }
  if (legacy) return legacy;
  if (['owner', 'admin'].includes(clean(actor?.role).toLowerCase())) return { role: 'ADMIN', serviceCentreId: null, phoneCentreId: null, legacyUserId: null, source: 'admin' };
  return null;
}

function legacyIdentity(database, firm, actor) {
  const login = clean(actor?.email).toLowerCase();
  if (login) {
    const matches = [...legacyPayloads(database, firm, 'users').entries()]
      .filter(([, user]) => clean(user.email).toLowerCase() === login && SERVICE_ROLES.includes(clean(user.role).toUpperCase()));
    matches.sort(([, a], [, b]) => (Number(b.active !== false) - Number(a.active !== false)) || (Number(!!b.serviceCentreId) - Number(!!a.serviceCentreId)));
    const found = matches[0];
    if (found && found[1].active !== false) {
      const [legacyUserId, user] = found;
      const phoneCentreId = asPhoneInt(user.serviceCentreId);
      const serviceCentreId = phoneCentreId ? resolveServicePhoneId(database, firm, 'service_centre', phoneCentreId) : null;
      return { role: clean(user.role).toUpperCase(), serviceCentreId, phoneCentreId, legacyUserId: asPhoneInt(legacyUserId), source: 'old-app' };
    }
  }
  return null;
}

function loginPhoneId(actor) {
  let h = 0;
  for (const c of clean(actor?.id)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return -(Math.abs(h) % 1_000_000_000 || 1);
}

function meRow(identity, actor) {
  return {
    id: identity.legacyUserId || loginPhoneId(actor),
    name: clean(actor?.name) || clean(actor?.email),
    mobile: '',
    email: clean(actor?.email),
    passwordHash: '',
    role: identity.role,
    serviceCentreId: identity.phoneCentreId,
    active: true,
  };
}

export function serviceCentreScope({ database, firm, actor }) {
  const identity = scoped(database, () => identityFor(database, firm, actor));
  if (identity?.role !== 'SERVICE_CENTRE') return null;
  return Number(identity.serviceCentreId) || -1;
}

export function readServiceMe({ database, firm, actor }) {
  return scoped(database, () => {
    const identity = identityFor(database, firm, actor);
    if (!identity) return { ok: false, error: 'This login is not set up for the Service Centre app. Ask the office to turn it on for you in Avatar (Team page).' };
    return { ok: true, firm, user: meRow(identity, actor), serviceCentreId: identity.serviceCentreId, source: identity.source };
  });
}

/** The logins that work for a service centre, for the admin's list. No password data. */
function centreLogins(database, pid) {
  if (!tableExists(database, 'native_phone_user_profiles') || !tableExists(database, 'users')) return [];
  return database.prepare("SELECT u.id, u.name, u.username, u.mobile, u.active, u.last_login_at, p.service_centre_id FROM native_phone_user_profiles p JOIN users u ON u.id = p.user_id WHERE p.service_role = 'SERVICE_CENTRE' ORDER BY u.active DESC, u.name").all()
    .map((r) => ({ id: Number(r.id), name: clean(r.name), login: clean(r.username), mobile: clean(r.mobile), active: !!r.active, lastSignIn: r.last_login_at || null, serviceCentreId: pid('service_centre', r.service_centre_id) }));
}

export function readServiceState({ database, firm, actor }) {
  return scoped(database, () => {
    const identity = identityFor(database, firm, actor);
    if (!identity) return { ok: false, error: 'This login is not set up for the Service Centre app. Ask the office to turn it on for you in Avatar (Team page).' };
    const centreOnly = identity.role === 'SERVICE_CENTRE';
    if (centreOnly && !identity.serviceCentreId) return { ok: false, error: 'This login is a service-centre login but no centre is chosen for it. Ask the office to pick the centre in Avatar (Team page).' };
    const inScope = (centreId) => !centreOnly || Number(centreId) === Number(identity.serviceCentreId);
    ensureServiceOfficeSchema(database);
    const removed = { centre: removedIds(database, firm, 'service_centre'), product: removedIds(database, firm, 'service_product'), spare: removedIds(database, firm, 'service_spare') };
    const maps = idMaps(database, firm);
    const pid = (type, id) => phoneIdOf(maps, type, id);

    const legacyUsers = legacyPayloads(database, firm, 'users');
    const me = meRow(identity, actor);
    const users = new Map([[me.id, me]]);
    for (const [legacyId, user] of legacyUsers) {
      const id = asPhoneInt(legacyId);
      if (id === null || users.has(id)) continue;
      const centreId = asPhoneInt(user.serviceCentreId);
      if (centreOnly && (centreId === null || identity.phoneCentreId == null || Number(centreId) !== Number(identity.phoneCentreId))) continue;
      users.set(id, { id, name: clean(user.name), mobile: centreOnly ? '' : clean(user.mobile), email: centreOnly ? '' : clean(user.email), passwordHash: '', role: clean(user.role).toUpperCase() || 'SERVICE_CENTRE', serviceCentreId: centreId, active: user.active !== false });
    }

    const centrePayloads = legacyPayloads(database, firm, 'serviceCentres');
    const serviceCentres = database.prepare('SELECT * FROM service_centres WHERE firm=? ORDER BY id').all(firm).filter((row) => !removed.centre.has(Number(row.id)) && inScope(row.id)).map((row) => {
      const id = pid('service_centre', row.id);
      return { ...baseFor(centrePayloads, id), id, centreName: shownName(row.ledger_name), ownerName: clean(row.contact_name), mobile: clean(row.phone), address: clean(row.address), city: clean(row.city), active: !!row.active, openingBalance: row.opening_balance != null ? Number(row.opening_balance) : (Number(baseFor(centrePayloads, id).openingBalance) || 0),
        company: centreCompany(row) || '', tallyLedger: clean(row.tally_ledger) || (String(row.ledger_key || '').startsWith('phone-') ? '' : clean(row.ledger_name)), tallyFirm: clean(row.tally_firm),
        visitEveryDays: Number(row.visit_every_days) || visitEveryDefault(), lastVisitAt: row.last_visit_at ? ms(row.last_visit_at) : 0 };
    });

    const productPayloads = legacyPayloads(database, firm, 'products');
    const products = database.prepare('SELECT * FROM service_products WHERE firm=? ORDER BY id').all(firm).filter((row) => !removed.product.has(Number(row.id))).map((row) => {
      const id = pid('service_product', row.id);
      const base = baseFor(productPayloads, id);
      return { serviceable: true, ...base, id, productName: clean(row.item_name), category: clean(row.category), model: clean(row.model), warrantyPeriodMonths: Number(row.warranty_months) || 0, warrantyExclusions: clean(row.warranty_exclusions), active: !!row.active };
    });

    const sparePayloads = legacyPayloads(database, firm, 'spares');
    const productOfSpare = new Map(database.prepare('SELECT spare_id, product_id FROM service_product_spares ORDER BY created_at, id').all().map((row) => [Number(row.spare_id), Number(row.product_id)]));
    const spareValue = new Map();
    const spares = database.prepare('SELECT * FROM service_spares WHERE firm=? ORDER BY id').all(firm).filter((row) => !removed.spare.has(Number(row.id))).map((row) => {
      const id = pid('service_spare', row.id);
      const base = baseFor(sparePayloads, id);
      const product = productOfSpare.get(Number(row.id));
      spareValue.set(Number(row.id), Number(row.unit_value) || 0);
      return { ...base, id, spareName: shownName(row.item_name), spareCode: clean(row.item_code), compatibleProductId: product ? pid('service_product', product) : null, category: clean(row.category), unitValue: Number(row.unit_value) || 0, minimumStockLevel: Math.round(Number(row.min_level) || 0), active: !!row.active };
    });

    const spareStocks = [];
    // A centre gets only its own stock, not what the office holds.
    for (const row of centreOnly ? [] : database.prepare('SELECT spare_id, sum(quantity) quantity, sum(used_quantity) used FROM service_warehouse_stock WHERE firm=? GROUP BY spare_id').all(firm)) {
      spareStocks.push({ spareId: pid('service_spare', row.spare_id), locationType: 'ADMIN', serviceCentreId: null, freshQty: Math.round(Number(row.quantity) || 0), usedQty: Math.round(Number(row.used) || 0) });
    }
    for (const row of database.prepare('SELECT st.* FROM service_centre_stock st JOIN service_centres c ON c.id=st.service_centre_id WHERE c.firm=?').all(firm)) {
      if (!inScope(row.service_centre_id)) continue;
      spareStocks.push({ spareId: pid('service_spare', row.spare_id), locationType: 'SERVICE_CENTRE', serviceCentreId: pid('service_centre', row.service_centre_id), freshQty: Math.round(Number(row.quantity) || 0), usedQty: Math.round(Number(row.used_quantity) || 0) });
    }

    const complaintPayloads = legacyPayloads(database, firm, 'complaints');
    const latestNote = new Map(database.prepare(`SELECT e.complaint_id, e.note FROM complaint_events e JOIN service_complaints c ON c.id=e.complaint_id
      WHERE c.firm=? AND e.note IS NOT NULL AND e.note<>'' AND e.event_type IN ('status_changed','completed','remark','centre_returned','closed_by_office') ORDER BY e.created_at, e.id`).all(firm).map((r) => [r.complaint_id, r.note]));
    const returnedNote = new Map(database.prepare("SELECT e.complaint_id, e.note FROM complaint_events e JOIN service_complaints c ON c.id=e.complaint_id WHERE c.firm=? AND e.event_type='centre_returned' ORDER BY e.id").all(firm).map((r) => [r.complaint_id, r.note]));
    const complaints = [];
    // Older rows name the job by its office number. The app shows the number written on the job page.
    const shownNumber = new Map();
    const withShownNumber = (text) => clean(text).replace(/\bSC-\d{4}-\d+\b/g, (no) => shownNumber.get(no) || no);
    const hasArchive = database.prepare('PRAGMA table_info(service_complaints)').all().some((col) => col.name === 'archived_at');
    const officeSees = identity.role !== 'SERVICE_CENTRE';
    let keptCodes = new Map(); if (officeSees) { try { keptCodes = officeCodes(); } catch {  } }
    let smsRows = null; const codeChanged = new Map();
    if (officeSees) {
      try {
        smsRows = complaintSmsRows();
        for (const r of database.prepare("SELECT e.complaint_id, max(e.created_at) at FROM complaint_events e JOIN service_complaints c ON c.id=e.complaint_id WHERE c.firm=? AND e.event_type='happy_code_reset' GROUP BY e.complaint_id").all(firm)) codeChanged.set(Number(r.complaint_id), r.at);
      } catch { smsRows = null; }
    }
    const codeFor = (row, base) => {
      if (!officeSees) return '';
      const kept = keptCodes.get(Number(row.id)); const old = clean(base.happyCode);
      const matches = (code) => !!code && !!row.happy_code_hash && CustomerOps.happyCodeHash(row.firm, row.reference, code) === row.happy_code_hash;
      return matches(kept) ? kept : matches(old) ? old : '';
    };
    const productRows = database.prepare('SELECT id, item_name, model, tally_item_code FROM service_products WHERE firm=?').all(firm);
    const productById = new Map(productRows.map((p) => [Number(p.id), p]));
    const productByWord = new Map();
    for (const p of productRows) {
      for (const word of new Set([clean(p.model), clean(p.tally_item_code), clean(p.item_name)].map((w) => w.toLowerCase()).filter(Boolean))) {
        productByWord.set(word, productByWord.has(word) && productByWord.get(word) !== p ? null : p);
      }
    }
    const productOf = (row) => {
      if (row.service_product_id && productById.has(Number(row.service_product_id))) return productById.get(Number(row.service_product_id));
      for (const word of [clean(row.product_name), clean(row.model)]) { const p = word && productByWord.get(word.toLowerCase()); if (p) return p; }
      return null;
    };
    const replacementOf = new Map();
    if (tableExists(database, 'replacement_cases')) {
      for (const r of database.prepare("SELECT complaint_id, reference, status FROM replacement_cases WHERE firm=? AND complaint_id IS NOT NULL AND status NOT IN ('Rejected','Cancelled') ORDER BY id").all(firm)) replacementOf.set(Number(r.complaint_id), r);
    }
    for (const row of database.prepare(`SELECT * FROM service_complaints WHERE firm=? ${hasArchive ? 'AND archived_at IS NULL ' : ''}ORDER BY id`).all(firm)) {
      shownNumber.set(clean(row.reference), clean(row.legacy_reference) || clean(row.reference));
      if (!inScope(row.service_centre_id)) continue;
      // The office picked this centre but has not sent the job yet.
      if (centreOnly && PHONE_COMPLAINT_STATUS[clean(row.status)] === 'Registered') continue;
      const id = pid('service_complaint', row.id);
      const base = baseFor(complaintPayloads, id);
      const product = productOf(row);
      const replacement = replacementOf.get(Number(row.id));
      complaints.push({
        serviceFee: profile().service.feeTown,
        estimatedSpareId: null,
        estimatedSpareQty: null,
        dealerName: '',
        ...base,
        id,
        complaintNumber: clean(row.legacy_reference) || clean(row.reference),
        officeNumber: clean(row.reference),
        customerName: clean(row.customer_name) || clean(base.customerName),
        customerMobile: clean(row.phone) || clean(base.customerMobile),
        address: clean(row.address) || clean(base.address),
        city: clean(row.city) || clean(base.city),
        productId: row.service_product_id ? pid('service_product', row.service_product_id) : (Number(base.productId) || (product ? pid('service_product', product.id) : 0)),
        productModel: clean(row.model) || clean(row.product_name) || clean(base.productModel),
        productName: shownName(product?.item_name) || clean(row.product_name) || '',
        replacementRef: replacement ? clean(replacement.reference) : '',
        replacementStatus: replacement ? clean(replacement.status) : '',
        billNumber: clean(row.invoice_number),
        warrantyCardNumber: clean(row.warranty_card_number),
        pincode: clean(row.pincode),
        dealerName: clean(row.dealer_name) || clean(base.dealerName),
        serialNumber: clean(row.serial_number) || clean(base.serialNumber),
        purchaseDate: ms(row.purchase_date) || Number(base.purchaseDate) || 0,
        issueDescription: clean(row.issue_text) || clean(base.issueDescription),
        warrantyStatus: clean(row.warranty_status) || clean(base.warrantyStatus) || 'Pending Check',
        assignedServiceCentreId: row.service_centre_id ? pid('service_centre', row.service_centre_id) : null,
        priority: clean(row.priority) || 'Normal',
        status: clean(row.status) === 'Escalated' && !row.service_centre_id ? 'Registered' : (PHONE_COMPLAINT_STATUS[clean(row.status)] || 'WIP'),
        registrarId: Number(base.registrarId) || 0,
        createdAt: ms(row.created_at) || Number(base.createdAt) || 0,
        updatedAt: ms(row.updated_at) || Number(base.updatedAt) || 0,
        completedAt: ms(row.completed_at) || (base.completedAt ?? null),
        closedAt: ms(row.closed_at) || (base.closedAt ?? null),
        finalRemarks: clean(row.completion_note) || clean(base.finalRemarks),
        serviceRemarks: clean(latestNote.get(row.id)) || clean(base.serviceRemarks),
        serviceFee: row.service_fee != null ? Number(row.service_fee) : (Number.isFinite(Number(base.serviceFee)) && base.serviceFee !== null && base.serviceFee !== '' ? Number(base.serviceFee) : profile().service.feeTown),
        feeHold: !!row.fee_hold,
        returnedNote: row.service_centre_id ? '' : clean(returnedNote.get(row.id)),
        happyCode: codeFor(row, base),
        ...(smsRows ? { sms: smsForOffice(smsRows.get(Number(row.id)), { phone: clean(row.phone), codeChangedAt: codeChanged.get(Number(row.id)) }) } : {}),
      });
    }

    const requestPayloads = legacyPayloads(database, firm, 'spareRequests');
    const spareRequests = [];
    for (const row of database.prepare('SELECT * FROM service_spare_requests WHERE firm=? ORDER BY id').all(firm)) {
      if (!inScope(row.service_centre_id)) continue;
      const id = asPhoneInt(row.legacy_id) ?? -Number(row.id);
      spareRequests.push({
        ...baseFor(requestPayloads, id),
        id,
        serviceCentreId: pid('service_centre', row.service_centre_id),
        spareId: pid('service_spare', row.spare_id),
        quantityRequested: Math.round(Number(row.quantity) || 0),
        urgency: clean(row.urgency) || 'Normal',
        relatedComplaintId: row.complaint_id ? pid('service_complaint', row.complaint_id) : null,
        reason: clean(row.note),
        status: PHONE_REQUEST_STATUS[clean(row.status)] || 'REQUESTED',
        adminRemarks: [clean(row.admin_note), clean(row.dispatch_reference) && `Dispatch ref: ${clean(row.dispatch_reference)}`].filter(Boolean).join(' · '),
        createdAt: ms(row.requested_at),
        updatedAt: ms(row.updated_at),
      });
    }

    const ledgerEntries = [];
    for (const row of database.prepare('SELECT * FROM service_centre_ledger_entries WHERE firm=? ORDER BY id').all(firm)) {
      if (!inScope(row.service_centre_id)) continue;
      ledgerEntries.push({
        id: pid('service_ledger_entry', row.id),
        serviceCentreId: pid('service_centre', row.service_centre_id),
        entryType: clean(row.entry_type).toLowerCase() === 'credit' ? 'CREDIT' : 'DEBIT',
        sourceType: clean(row.source_type).toUpperCase() || 'ADJUSTMENT',
        sourceId: asPhoneInt(row.source_id),
        amount: Number(row.amount) || 0,
        remarks: withShownNumber(row.reason),
        createdBy: 0,
        createdAt: ms(row.created_at),
      });
    }

    const complaintSpareUsages = [];
    for (const row of database.prepare("SELECT * FROM service_spare_reservations WHERE firm=? AND status='Consumed' ORDER BY id").all(firm)) {
      if (!inScope(row.service_centre_id)) continue;
      const quantity = Math.round(Number(row.quantity) || 0);
      const unitValue = spareValue.get(Number(row.spare_id)) || 0;
      complaintSpareUsages.push({ id: pid('service_spare_usage', row.id), complaintId: pid('service_complaint', row.complaint_id), serviceCentreId: pid('service_centre', row.service_centre_id), spareId: pid('service_spare', row.spare_id), quantityUsed: quantity, unitValue, totalValue: unitValue * quantity, createdBy: 0, createdAt: ms(row.created_at), bucket: row.stock_bucket === 'used' ? 'used' : 'fresh' });
    }

    const tagRequests = [];
    if (tableExists(database, 'service_tag_requests')) {
      for (const row of database.prepare('SELECT t.*, c.service_centre_id FROM service_tag_requests t JOIN service_complaints c ON c.id=t.complaint_id WHERE t.firm=? ORDER BY t.id').all(firm)) {
        if (!inScope(row.service_centre_id)) continue;
        const complaintId = pid('service_complaint', row.complaint_id);
        tagRequests.push({ id: complaintId, complaintId, requestedBy: 0, status: clean(row.status) || 'SUBMITTED', reason: clean(row.reason), adminRemarks: clean(row.admin_remarks), billPhotoUrl: '', warrantyCardPhotoUrl: '', productPhotoUrl: '', createdAt: ms(row.created_at), updatedAt: ms(row.updated_at) });
      }
    }

    const replacementTags = [];
    if (tableExists(database, 'service_replacement_tags')) {
      for (const row of database.prepare('SELECT t.*, c.service_centre_id FROM service_replacement_tags t JOIN service_complaints c ON c.id=t.complaint_id WHERE t.firm=? ORDER BY t.id').all(firm)) {
        if (!inScope(row.service_centre_id)) continue;
        replacementTags.push({ complaintId: pid('service_complaint', row.complaint_id), status: clean(row.status) || 'Pending', quantity: Number(row.quantity) || 1, reason: clean(row.reason),
          tagNumber: row.tag_seq ? String(row.tag_seq).padStart(4, '0') + '/' + clean(row.tag_fy) : '', requestedBy: clean(row.requested_by), requestedAt: ms(row.requested_at), decidedBy: clean(row.decided_by), decidedAt: ms(row.decided_at), note: clean(row.decision_note) });
      }
    }
    const tagFy = (() => { const at = new Date(); const y = at.getMonth() >= 3 ? at.getFullYear() : at.getFullYear() - 1; return y + '-' + String((y + 1) % 100).padStart(2, '0'); })();
    const nextTagNumber = tableExists(database, 'service_replacement_tags') ? Number(database.prepare('SELECT max(tag_seq) n FROM service_replacement_tags WHERE firm=? AND tag_fy=?').get(firm, tagFy)?.n || 0) + 1 : 1;

    const kept = readPhoneRecords(database, firm, inScope);
    const firmCentres = new Set(database.prepare('SELECT id FROM service_centres WHERE firm=?').all(firm).map((row) => Number(row.id)));
    const movementLogs = [];
    if (tableExists(database, 'service_stock_movements')) {
      for (const row of database.prepare("SELECT * FROM service_stock_movements WHERE coalesce(reference_type,'') <> 'service_app' ORDER BY id DESC LIMIT 5000").all()) {
        if (!firmCentres.has(Number(row.service_centre_id)) || !inScope(row.service_centre_id)) continue;
        const delta = Number(row.quantity_delta) || 0, after = Number(row.resulting_quantity) || 0;
        movementLogs.push({ id: pid('service_stock_adjustment', row.id), spareId: pid('service_spare', row.spare_id), locationType: 'SERVICE_CENTRE', serviceCentreId: pid('service_centre', row.service_centre_id), stockType: row.stock_bucket === 'used' ? 'USED' : 'FRESH', oldQty: after - delta, newQty: after, adjustmentQty: delta, reason: withShownNumber(row.reason) || 'Stock change', createdBy: 0, createdAt: ms(row.created_at) });
      }
    }
    const shownLogIds = new Set(kept.stockAdjustmentLogs.map((l) => Number(l?.id)));

    return {
      ok: true,
      firm,
      serverTime: Date.now(),
      me: { ...me, scope: centreOnly ? 'centre' : 'all' },
      data: {
        users: [...users.values()],
        serviceCentres,
        products,
        spares,
        spareStocks,
        complaints,
        complaintAttachments: [],
        complaintSpareUsages,
        spareTransferLogs: kept.spareTransferLogs,
        stockAdjustmentLogs: [...kept.stockAdjustmentLogs, ...movementLogs.filter((l) => !shownLogIds.has(l.id))],
        tagRequests,
        replacementTags,
        nextTagNumber,
        tagFy,
        ledgerEntries,
        spareRequests,
        complaintCorrectionLogs: kept.complaintCorrectionLogs,
        stockShipments: kept.stockShipments,
        ...(identity.role === 'ADMIN' ? { serviceLogins: centreLogins(database, pid) } : {}),
      },
    };
  });
}

export function listServiceLegacyUsers({ database, firm }) {
  return scoped(database, () => {
    const centreNames = new Map(database.prepare('SELECT id, ledger_name FROM service_centres WHERE firm=?').all(firm).map((row) => [Number(row.id), shownName(row.ledger_name)]));
    const byLogin = new Map();
    for (const [, user] of legacyPayloads(database, firm, 'users')) {
      const login = clean(user.email).toLowerCase();
      if (!login || !SERVICE_ROLES.includes(clean(user.role).toUpperCase())) continue;
      const current = byLogin.get(login);
      const better = !current
        || (user.active !== false && current.active === false)
        || (user.active !== false && !!user.serviceCentreId && !current.serviceCentreId);
      if (better) byLogin.set(login, user);
    }
    const rows = [...byLogin.entries()].filter(([, user]) => user.active !== false).map(([login, user]) => {
      const phoneCentre = asPhoneInt(user.serviceCentreId);
      const centreId = phoneCentre ? resolveServicePhoneId(database, firm, 'service_centre', phoneCentre) : null;
      return { login, name: clean(user.name) || login, role: clean(user.role).toUpperCase(), centreId, centreName: centreId ? centreNames.get(Number(centreId)) || '' : '', mobile: clean(user.mobile) };
    }).sort((a, b) => a.role.localeCompare(b.role) || a.name.localeCompare(b.name));
    return { ok: true, rows };
  });
}

export function receiveSpareRequestFromPhone({ database, firm, phoneRequestId, actor, author }) {
  return scoped(database, () => {
    const value = Number(phoneRequestId);
    const row = !Number.isFinite(value) || value === 0 ? null
      : value < 0 ? database.prepare('SELECT * FROM service_spare_requests WHERE firm=? AND id=?').get(firm, -value)
        : database.prepare('SELECT * FROM service_spare_requests WHERE firm=? AND legacy_id=?').get(firm, String(value));
    if (!row) return { ok: false, error: 'This spare request is not in the cloud yet.' };
    const identity = identityFor(database, firm, actor);
    if (!identity) return { ok: false, error: 'This login is not set up for the Service Centre app.' };
    if (identity.role === 'SERVICE_CENTRE' && Number(identity.serviceCentreId) !== Number(row.service_centre_id)) return { ok: false, error: "Only the centre the spares were sent to can confirm they arrived." };
    if (row.status === 'Received') return { ok: true, id: Number(row.id), alreadyReceived: true };
    const result = CustomerOps.transitionSpareRequest({ firm, requestId: Number(row.id), status: 'Received', author, note: 'Received at the centre (phone)' });
    return result?.ok ? { ok: true, id: Number(row.id) } : result;
  });
}

export function importServiceLegacy({ database, firm, snapshotText, expectedSha256, dryRun = true, author = 'legacy-migration' }) {
  const actual = sha256Hex(String(snapshotText || ''));
  if (!dryRun && clean(expectedSha256).toLowerCase() !== actual) return { ok: false, error: `The snapshot's SHA-256 is ${actual}, not the expected one. Nothing was imported.` };
  let snapshot;
  try { snapshot = JSON.parse(String(snapshotText || '')); } catch { return { ok: false, error: 'The snapshot is not valid JSON.' }; }
  const result = withScopedMetaDb(database, () => importLegacyServiceSnapshot({ database, firm, snapshot, author, dryRun }));
  return { ...result, sha256: actual };
}
