import * as CustomerOps from '../../../server/lib/customerOperationsStore.mjs';
import * as VoiceCalls from '../../../server/lib/voiceCallEngine.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { actorHasAnyCapability, actorHasRole } from './legacyPermissionBridge.mjs';
import { profile, isOwnBrandGroup } from '../../../server/lib/companyProfileCore.mjs';
import { importRegisterEntries, mapRegisterRows } from '../../../server/lib/replacementImport.mjs';

/** The own-brand stock groups from Settings; every product when none are picked. */
const isServiceItem = (item) => { const b = profile().brand; return b.mode !== 'match' || !b.groups.length || isOwnBrandGroup(item?.rootStockGroup); };

const READ_PATHS = new Set([
  '/api/customer-operations/overview','/api/customer-operations/ledger-candidates','/api/customer-operations/avatar-product-candidates',
  '/api/customer-operations/voice-calls',
  '/api/customer-operations/service-centres',
  '/api/customer-operations/technicians',
  '/api/customer-operations/service-visits',
  '/api/customer-operations/service-products',
  '/api/customer-operations/warehouse-stock',
  '/api/customer-operations/spares',
  '/api/customer-operations/spare-stock',
  '/api/customer-operations/spare-intelligence',
  '/api/customer-operations/spare-reservations',
  '/api/customer-operations/spare-requests',
  '/api/customer-operations/complaints',
  '/api/customer-operations/replacements',
  '/api/customer-operations/replacement-stock',
  '/api/customer-operations/replacement-bundles',
  '/api/customer-operations/replacement-follow-ups',
  '/api/customer-operations/failure-analytics',
  '/api/customer-operations/service-centre-ledger-summary',
  '/api/customer-operations/warranty-outreach',
  '/api/customer-operations/warranty-outreach-log',
]);

function companyFirm(url) {
  const firm = String(url.searchParams.get('firm') || '').trim();
  if (!firm || firm === '__combined__') throw new Error('A single firm is required.');
  return firm;
}
function identifier(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) throw new Error('Invalid service product id');
  return id;
}
export function isCustomerOperationsReadPath(pathname) {
  return READ_PATHS.has(pathname) || /^\/api\/customer-operations\/service-products\/\d+\/spares$/.test(pathname) || /^\/api\/customer-operations\/voice-calls\/[^/]+$/.test(pathname)
    || /^\/api\/customer-operations\/replacement-bundles\/\d+\/(items|follow-ups)$/.test(pathname)
    || /^\/api\/customer-operations\/service-centres\/\d+\/ledger$/.test(pathname)
    || /^\/api\/customer-operations\/complaints\/\d+\/warranty-outreach$/.test(pathname)
    || /^\/api\/customer-operations\/(complaints|replacements)\/\d+\/events$/.test(pathname)
    || /^\/api\/customer-operations\/spare-requests\/\d+\/events$/.test(pathname)
    || /^\/api\/customer-operations\/complaints\/\d+\/attachments$/.test(pathname)
    || /^\/api\/customer-operations\/replacements\/\d+\/attachments$/.test(pathname);
}
const NEEDS_WAREHOUSE = new Set([
  '/api/customer-operations/ledger-candidates',
  '/api/customer-operations/avatar-product-candidates',
]);

export function queryCustomerOperationsRead({ database, warehouse, url }) {
  if (NEEDS_WAREHOUSE.has(url.pathname) && !warehouse) return { rows: [], awaitingFirstSync: true };
  if (!isCustomerOperationsReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    const firm = companyFirm(url);
    if (url.pathname === '/api/customer-operations/voice-calls') return VoiceCalls.list({ firm, q: url.searchParams.get('q') || '' });
    const voiceCallMatch = url.pathname.match(/^\/api\/customer-operations\/voice-calls\/([^/]+)$/);
    if (voiceCallMatch) return { ok: true, call: VoiceCalls.get({ firm, id: voiceCallMatch[1] }) };
    if (url.pathname === '/api/customer-operations/ledger-candidates') { const q=String(url.searchParams.get('q')||'').trim().toLowerCase(); return { rows: warehouse.ledgersArr.filter((ledger)=>!q||[ledger.name,ledger.mobile,ledger.phone,ledger.address].some((value)=>String(value||'').toLowerCase().includes(q))).map((ledger)=>({name:ledger.name,key:firm+'::'+ledger.norm,sourceKey:ledger.norm,sourceFirm:firm,mobile:ledger.mobile||'',phone:ledger.phone||'',address:ledger.address||''})).sort((a,b)=>a.name.localeCompare(b.name)) }; }
    if (url.pathname === '/api/customer-operations/avatar-product-candidates') { const q=String(url.searchParams.get('q')||'').trim().toLowerCase(); return { rows: [...warehouse.itemMeta.entries()].filter(([,item])=>isServiceItem(item)).filter(([key,item])=>!q||String(item.name||'').toLowerCase().includes(q)||String(item.group||'').toLowerCase().includes(q)||key.includes(q)).map(([key,item])=>({key:firm+'::'+key,sourceKey:key,sourceFirm:firm,name:item.name,group:item.group||'',unit:item.unit||''})).sort((a,b)=>a.name.localeCompare(b.name)) }; }
    if (url.pathname === '/api/customer-operations/overview') return CustomerOps.overview(firm);
    if (url.pathname === '/api/customer-operations/service-centres') return CustomerOps.listServiceCentres(firm);
    if (url.pathname === '/api/customer-operations/technicians') return CustomerOps.listTechnicians(firm);
    if (url.pathname === '/api/customer-operations/service-visits') return CustomerOps.listServiceVisits(firm);
    if (url.pathname === '/api/customer-operations/service-products') return CustomerOps.listServiceProducts(firm);
    if (url.pathname === '/api/customer-operations/warehouse-stock') return CustomerOps.listWarehouseStock(firm);
    if (url.pathname === '/api/customer-operations/spares') return CustomerOps.listSpares(firm);
    if (url.pathname === '/api/customer-operations/spare-stock') return CustomerOps.listSpareStock(firm);
    if (url.pathname === '/api/customer-operations/spare-intelligence') return CustomerOps.spareIntelligence(firm);
    if (url.pathname === '/api/customer-operations/spare-reservations') return CustomerOps.listSpareReservations(firm);
    if (url.pathname === '/api/customer-operations/spare-requests') return CustomerOps.listSpareRequests(firm,{status:url.searchParams.get('status'),serviceCentreId:url.searchParams.get('serviceCentreId'),complaintId:url.searchParams.get('complaintId')});
    if (url.pathname === '/api/customer-operations/complaints') return CustomerOps.listComplaints(firm);
    if (url.pathname === '/api/customer-operations/replacements') return CustomerOps.listReplacementCases(firm);
    if (url.pathname === '/api/customer-operations/replacement-stock') return CustomerOps.listReplacementInventory(firm);
    if (url.pathname === '/api/customer-operations/replacement-bundles') return CustomerOps.listReplacementBundles(firm);
    if (url.pathname === '/api/customer-operations/replacement-follow-ups') return CustomerOps.listReplacementBundleFollowUps(firm);
    if (url.pathname === '/api/customer-operations/failure-analytics') return CustomerOps.failureAnalytics(firm);
    if (url.pathname === '/api/customer-operations/service-centre-ledger-summary') return CustomerOps.listServiceCentreLedgerSummary(firm);
    if (url.pathname === '/api/customer-operations/warranty-outreach') return CustomerOps.listWarrantyExpiryOutreach(firm);
    if (url.pathname === '/api/customer-operations/warranty-outreach-log') return CustomerOps.listWarrantyOutreachLog(firm);
    const attachMatch = url.pathname.match(/^\/api\/customer-operations\/complaints\/(\d+)\/attachments$/);
    if (attachMatch) return CustomerOps.listComplaintAttachments(firm, identifier(attachMatch[1]));
    const replacementAttachMatch = url.pathname.match(/^\/api\/customer-operations\/replacements\/(\d+)\/attachments$/);
    if (replacementAttachMatch) return CustomerOps.listReplacementAttachments(firm, identifier(replacementAttachMatch[1]));
    const bundleSubMatch = url.pathname.match(/^\/api\/customer-operations\/replacement-bundles\/(\d+)\/(items|follow-ups)$/);
    if (bundleSubMatch) return bundleSubMatch[2] === 'items' ? CustomerOps.listReplacementBundleItems(firm, identifier(bundleSubMatch[1])) : CustomerOps.listReplacementBundleFollowUps(firm, identifier(bundleSubMatch[1]));
    const ledgerMatch = url.pathname.match(/^\/api\/customer-operations\/service-centres\/(\d+)\/ledger$/);
    if (ledgerMatch) return CustomerOps.listServiceCentreLedger(firm, identifier(ledgerMatch[1]));
    const outreachMatch = url.pathname.match(/^\/api\/customer-operations\/complaints\/(\d+)\/warranty-outreach$/);
    if (outreachMatch) return CustomerOps.listWarrantyOutreachLog(firm, identifier(outreachMatch[1]));
    const eventsMatch = url.pathname.match(/^\/api\/customer-operations\/(complaints|replacements)\/(\d+)\/events$/);
    if (eventsMatch) return eventsMatch[1] === 'complaints' ? CustomerOps.listComplaintEvents(firm, identifier(eventsMatch[2])) : CustomerOps.listReplacementEvents(firm, identifier(eventsMatch[2]));
    const spareRequestEventsMatch = url.pathname.match(/^\/api\/customer-operations\/spare-requests\/(\d+)\/events$/);
    if (spareRequestEventsMatch) return CustomerOps.listSpareRequestEvents(firm, identifier(spareRequestEventsMatch[1]));
    const match = url.pathname.match(/^\/api\/customer-operations\/service-products\/(\d+)\/spares$/);
    return CustomerOps.listServiceProductSpares(firm, identifier(match[1]));
  });
}
const WRITE_PATHS = new Set([
  '/api/customer-operations/technicians','/api/customer-operations/service-visits','/api/customer-operations/service-centres','/api/customer-operations/service-products','/api/customer-operations/warehouse-stock/adjustments','/api/customer-operations/warehouse-stock/dispatch','/api/customer-operations/spares','/api/customer-operations/stock/adjustments','/api/customer-operations/stock/transfers','/api/customer-operations/stock/defective','/api/customer-operations/spare-reservations','/api/customer-operations/spare-requests','/api/customer-operations/complaints','/api/customer-operations/replacement-stock/adjust','/api/customer-operations/replacement-bundles','/api/customer-operations/replacements',
  '/api/customer-operations/replacements/delete-all',
  '/api/customer-operations/replacement-import',
  '/api/customer-operations/voice-calls',
]);
export function isCustomerOperationsWritePath(pathname) {
  return WRITE_PATHS.has(pathname) || /^\/api\/customer-operations\/(complaints|service-visits|service-centres|service-products|spare-reservations|spare-requests|replacement-bundles|replacements)\/\d+\/(technician|status|confirmation|complete|happy-code|products|spares|finish|assessment|stock|items|follow-ups|ledger|warranty-outreach|delete|edit)$/.test(pathname) || /^\/api\/customer-operations\/voice-calls\/[^/]+\/(speak|speech|finish)$/.test(pathname);
}
function requiredCaps(pathname) {
  const orCreateOrders = new Set(['/api/customer-operations/complaints']);
  if (orCreateOrders.has(pathname)) return ['createOrders', 'manageDispatch'];
  const m = pathname.match(/^\/api\/customer-operations\/(complaints|replacements)\/\d+\/(status|assessment|complete)$/);
  if (m && m[1] === 'complaints') return ['createOrders', 'manageDispatch'];
  if (pathname === '/api/customer-operations/replacements') return ['createOrders', 'manageDispatch'];
  if (pathname === '/api/customer-operations/voice-calls' || /^\/api\/customer-operations\/voice-calls\//.test(pathname)) return ['manageCreditControl', 'manageDispatch'];
  return ['manageDispatch'];
}
export function createComplaintAttachmentWithFile({ database, complaintId, actor, file, firm }) {
  return withScopedMetaDb(database, () => {
    if (!actorHasAnyCapability(actor, ['createOrders', 'manageDispatch'])) throw new Error('Not permitted');
    const author = String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
    return CustomerOps.addComplaintAttachment({ firm, complaintId, filename: file.filename, mimeType: file.mimeType, storagePath: file.key, sourceChannel: 'staff', author });
  });
}
export function getComplaintAttachmentForDownload({ database, firm, id }) {
  return withScopedMetaDb(database, () => CustomerOps.complaintAttachment(firm, id));
}
export function createReplacementAttachmentWithFile({ database, replacementId, actor, file, firm }) {
  return withScopedMetaDb(database, () => {
    if (!actorHasAnyCapability(actor, ['createOrders', 'manageDispatch'])) throw new Error('Not permitted');
    const author = String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
    return CustomerOps.addReplacementAttachment({ firm, replacementId, filename: file.filename, mimeType: file.mimeType, storagePath: file.key, sourceChannel: 'staff', author });
  });
}
export function getReplacementAttachmentForDownload({ database, firm, id }) {
  return withScopedMetaDb(database, () => CustomerOps.replacementAttachment(firm, id));
}
export function queryCustomerOperationsWrite({ database, pathname, body, actor }) {
  if (!isCustomerOperationsWritePath(pathname)) return undefined;
  const firm = String(body?.firm || '').trim(); if (!firm || firm === '__combined__') throw new Error('A single firm is required.');
  // Rights come from the person's role, never from what the caller sent.
  const { byAdmin: _a, anyPastTime: _p, feeHold: _f, sourceChannel: _s, ...asked } = body || {};
  const byAdmin = ['owner', 'admin'].includes(String(actor?.role || '').toLowerCase()) || actorHasRole(actor, ['Admin']);
  const input = { ...asked, byAdmin, firm, author: String(actor?.name || actor?.email || 'cloud-user').slice(0, 160) };
  return withScopedMetaDb(database, () => {
    const isReplacementDelete = pathname === '/api/customer-operations/replacements/delete-all' || /^\/api\/customer-operations\/replacements\/\d+\/delete$/.test(pathname);
    if (isReplacementDelete && !['owner', 'admin'].includes(String(actor?.role || '').toLowerCase()) && !actorHasRole(actor, ['Admin'])) throw new Error('Not permitted');
    if (!isReplacementDelete && !actorHasAnyCapability(actor, requiredCaps(pathname))) throw new Error('Not permitted');
    if (pathname === '/api/customer-operations/replacement-import') {
      const rows = Array.isArray(body?.rows) ? body.rows : [];
      if (!rows.length) throw new Error('That file had no rows.');
      const { entries, skipped } = mapRegisterRows(rows);
      if (!entries.length) throw new Error('No importable rows found — expected columns: date, party/tour, CN no, status, location.');
      return { ...importRegisterEntries({ entries, firm, author: input.author, CustomerOps }), skippedRows: skipped.length };
    }
    const match = pathname.match(/^\/api\/customer-operations\/(complaints|service-visits|service-centres|service-products|spare-reservations|spare-requests|replacement-bundles|replacements)\/(\d+)\/(technician|status|confirmation|complete|happy-code|products|spares|finish|assessment|stock|items|follow-ups|ledger|warranty-outreach|delete|edit)$/);
    if (pathname === '/api/customer-operations/technicians') return CustomerOps.createTechnician(input);
    if (pathname === '/api/customer-operations/service-visits') return CustomerOps.createServiceVisit(input);
    if (pathname === '/api/customer-operations/service-centres') return CustomerOps.createServiceCentre(input);
    if (pathname === '/api/customer-operations/service-products') return CustomerOps.upsertServiceProduct(input);
    if (pathname === '/api/customer-operations/warehouse-stock/adjustments') return CustomerOps.adjustWarehouseStock(input);
    if (pathname === '/api/customer-operations/warehouse-stock/dispatch') return CustomerOps.dispatchWarehouseStock(input);
    if (pathname === '/api/customer-operations/spares') return CustomerOps.upsertSpare(input);
    if (pathname === '/api/customer-operations/stock/adjustments') return CustomerOps.adjustSpareStock(input);
    if (pathname === '/api/customer-operations/stock/transfers') return CustomerOps.transferSpareStock(input);
    if (pathname === '/api/customer-operations/stock/defective') return CustomerOps.markDefectiveSpare(input);
    if (pathname === '/api/customer-operations/spare-reservations') return CustomerOps.reserveSpareForComplaint(input);
    if (pathname === '/api/customer-operations/spare-requests') return CustomerOps.createSpareRequest(input);
    if (pathname === '/api/customer-operations/complaints') return CustomerOps.createComplaint(input);
    if (pathname === '/api/customer-operations/replacement-stock/adjust') return CustomerOps.adjustReplacementInventory(input);
    if (pathname === '/api/customer-operations/replacement-bundles') return CustomerOps.createReplacementBundle(input);
    if (pathname === '/api/customer-operations/replacements') return CustomerOps.createReplacementCase(input);
    if (pathname === '/api/customer-operations/replacements/delete-all') return CustomerOps.deleteAllReplacementCases(input);
    if (pathname === '/api/customer-operations/voice-calls') return VoiceCalls.start(input);
    const voiceCallMatch = pathname.match(/^\/api\/customer-operations\/voice-calls\/([^/]+)\/(speak|speech|finish)$/);
    if (voiceCallMatch) {
      const [, callId, action] = voiceCallMatch;
      if (action === 'speak') return VoiceCalls.speak({ firm, id: callId, text: body?.text, author: input.author });
      if (action === 'speech') return VoiceCalls.captureSpeech({ firm, id: callId, text: body?.text, author: input.author });
      return VoiceCalls.finish({ firm, id: callId, outcome: body?.outcome || {}, author: input.author });
    }
    const id = Number(match[2]), action = match[3], family = match[1];
    if (family === 'complaints' && action === 'technician') return CustomerOps.assignComplaintTechnician({ ...input, complaintId: id });
    if (family === 'complaints' && action === 'status') return CustomerOps.transitionComplaint({ ...input, complaintId: id });
    if (family === 'complaints' && action === 'assessment') return CustomerOps.updateComplaintAssessment({ ...input, complaintId: id });
    if (family === 'complaints' && action === 'complete') return CustomerOps.completeComplaint({ ...input, complaintId: id });
    if (family === 'complaints' && action === 'happy-code') return CustomerOps.resetComplaintHappyCode({ ...input, complaintId: id });
    if (family === 'service-visits' && action === 'status') return CustomerOps.updateServiceVisit({ ...input, visitId: id });
    if (family === 'service-visits' && action === 'confirmation') return CustomerOps.confirmServiceVisit({ ...input, visitId: id });
    if (family === 'service-centres' && action === 'products') return CustomerOps.addServiceCentreProduct({ ...input, serviceCentreId: id });
    if (family === 'service-centres' && action === 'ledger') return CustomerOps.postServiceCentreLedgerEntry({ ...input, serviceCentreId: id });
    if (family === 'complaints' && action === 'warranty-outreach') return CustomerOps.recordWarrantyOutreach({ ...input, complaintId: id });
    if (family === 'service-products' && action === 'spares') return CustomerOps.linkServiceProductSpare({ ...input, productId: id });
    if (family === 'spare-reservations' && action === 'finish') return CustomerOps.finishSpareReservation({ ...input, reservationId: id });
    if (family === 'spare-requests' && action === 'status') return CustomerOps.transitionSpareRequest({ ...input, requestId: id });
    if (family === 'replacement-bundles' && action === 'status') return CustomerOps.moveReplacementBundle({ ...input, bundleId: id });
    if (family === 'replacement-bundles' && action === 'items') return CustomerOps.addReplacementBundleItems({ ...input, bundleId: id });
    if (family === 'replacement-bundles' && action === 'follow-ups') return CustomerOps.addReplacementBundleFollowUp({ ...input, bundleId: id });
    if (family === 'replacements' && action === 'status') return CustomerOps.transitionReplacementCase({ ...input, replacementId: id });
    if (family === 'replacements' && action === 'stock') return CustomerOps.allocateReplacementInventory({ ...input, replacementId: id });
    if (family === 'replacements' && action === 'delete') return CustomerOps.deleteReplacementCase({ ...input, replacementId: id });
    if (family === 'replacements' && action === 'edit') return CustomerOps.editReplacementEntry({ ...input, replacementId: id });
    throw new Error('Unsupported Customer Operations write path');
  });
}
