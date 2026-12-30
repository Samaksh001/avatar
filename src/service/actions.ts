import { key, newId, type Change, type Complaint, type ServiceData, type Shipment, type Spare, type TransferLog, type Me, type Centre, type Product } from './api';

const change = (entityType: string, idempotencyKey: string, payload: Record<string, unknown>, label: string): Change =>
  ({ entityType, idempotencyKey, payload, label, createdAt: Date.now() });


export interface NewComplaint {
  customerName: string; customerMobile: string; address: string; city: string; productId: number; productModel: string;
  serialNumber: string; purchaseDate: number; dealerName: string; issueDescription: string; warrantyStatus: string;
  priority: string; centreId: number | null; serviceFee: number | null; happyCode?: string;
  billNumber?: string; warrantyCardNumber?: string; pincode?: string;
}

export function complaintNumber() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `COMP-${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${String(Math.floor(1000 + Math.random() * 9000))}`;
}
export const happyCode = () => String(Math.floor(1000 + Math.random() * 9000));

const ticket = (c: Complaint) => ({
  localId: c.id, complaintNumber: c.complaintNumber, customerName: c.customerName, customerMobile: c.customerMobile,
  address: c.address, city: c.city, productLocalId: c.productId, productModel: c.productModel, serialNumber: c.serialNumber,
  purchaseDate: c.purchaseDate, dealerName: c.dealerName, issueDetails: c.issueDescription, warrantyStatus: c.warrantyStatus,
  serviceCentreLocalId: c.assignedServiceCentreId, priority: c.priority, status: c.status, serviceRemarks: c.serviceRemarks,
  resolution: c.finalRemarks, updatedAt: c.updatedAt, serviceFee: c.serviceFee,
  billNumber: c.billNumber || '', warrantyCardNumber: c.warrantyCardNumber || '', pincode: c.pincode || '',
});

export function registerComplaint(f: NewComplaint, me: Me): { changes: Change[]; complaint: Complaint } {
  const id = newId();
  const now = Date.now();
  const complaint: Complaint = {
    id, complaintNumber: complaintNumber(), customerName: f.customerName.trim(), customerMobile: f.customerMobile.trim(), address: f.address.trim(),
    city: f.city.trim(), productId: f.productId, productModel: f.productModel.trim(), serialNumber: f.serialNumber.trim(), purchaseDate: f.purchaseDate,
    dealerName: f.dealerName.trim(), issueDescription: f.issueDescription.trim(), warrantyStatus: f.warrantyStatus, assignedServiceCentreId: f.centreId,
    priority: f.priority, status: f.centreId ? 'Assigned' : 'Registered', registrarId: me.id, createdAt: now, updatedAt: now,
    completedAt: null, closedAt: null, finalRemarks: '', serviceRemarks: '', serviceFee: f.serviceFee,
    billNumber: (f.billNumber || '').trim(), warrantyCardNumber: (f.warrantyCardNumber || '').trim(), pincode: (f.pincode || '').trim(),
  };
  const changes = [change('service_ticket_create', `service-ticket:${id}`, { ...ticket(complaint), ...(f.happyCode ? { happyCode: f.happyCode } : {}) }, `Register ${complaint.complaintNumber}`)];
  if (f.centreId) changes.push(...setStatus(complaint, 'Assigned', '', 'Send to a centre'));
  return { complaint, changes };
}

export function setStatus(c: Complaint, status: string, note: string, label: string, extra: Partial<Complaint> = {}): Change[] {
  const next = { ...c, ...extra, status, serviceRemarks: note || c.serviceRemarks, updatedAt: Date.now() };
  return [change('service_ticket_status', key('service-ticket-status', c.id), { ...ticket(next), serviceRemarks: note, resolution: extra.finalRemarks ?? '' }, label)];
}

export const sendToCentre = (c: Complaint, centreId: number, fee: number | null) =>
  setStatus(c, 'Assigned', '', c.assignedServiceCentreId ? 'Move to another centre' : 'Send to a centre', { assignedServiceCentreId: centreId, serviceFee: fee });

/** The technician is on the way or at work. */
export const startJob = (c: Complaint) => setStatus(c, 'WIP', '', 'Start the job');

export const addNote = (c: Complaint, note: string) => setStatus(c, c.status, note, 'Add a note');

export type EditFields = Partial<Pick<Complaint, 'customerName' | 'customerMobile' | 'address' | 'city' | 'productId' | 'productModel' | 'serialNumber' | 'issueDescription' | 'warrantyStatus' | 'priority' | 'purchaseDate' | 'billNumber' | 'warrantyCardNumber' | 'dealerName' | 'pincode'>>;
export const editComplaint = (c: Complaint, fields: EditFields) =>
  [change('service_complaint_edit', key('service-complaint-edit', c.id), { localId: c.id, fields }, `Edit ${c.complaintNumber}`)];

export const closeJob = (c: Complaint, remarks: string) => setStatus(c, 'Closed', remarks, 'Close', { finalRemarks: remarks, closedAt: Date.now() });

export const setPayout = (c: Complaint, amount: number) =>
  [change('service_complaint_payout', key('service-complaint-payout', c.id), { localId: c.id, amount }, 'Set payout')];

export const tagReplacement = (c: Complaint, t: { note: string; quantity: number; billNumber?: string; warrantyCardNumber?: string; tagNumber?: number }) =>
  [change('service_complaint_tag_replacement', key('service-complaint-tag-replacement', c.id), { localId: c.id, ...t }, 'Issue replacement tag')];
export const decideReplacementTag = (c: Complaint, decision: 'APPROVED' | 'REFUSED', tagNumber: number | null, note: string) =>
  [change('service_replacement_tag_decide', key('service-replacement-tag-decide', c.id), { localId: c.id, decision, tagNumber, note }, decision === 'APPROVED' ? 'Approve replacement tag' : 'Refuse replacement tag')];

export function finishJob(c: Complaint, code: string, remarks: string, spares: { spareId: number; quantity: number; bucket?: 'fresh' | 'used' }[], allowMinus = false): Change[] {
  return [change('service_complaint_complete', key('service-ticket-complete', c.id), {
    localId: c.id, happyCode: code.trim(), serviceRemarks: remarks, ...(allowMinus ? { allowMinus: true } : {}),
    spares: spares.filter((s) => s.quantity > 0).map((s) => ({ spareLocalId: s.spareId, quantity: s.quantity, bucket: s.bucket || 'fresh' })),
  }, 'Finish the job')];
}

export const newHappyCode = (c: Complaint, code: string) => [change('service_ticket_happy_code', key('service-ticket-happy', c.id), { localId: c.id, happyCode: code }, 'New Happy Code')];
export const deleteComplaint = (c: Complaint, reason: string) => [change('service_ticket_delete', key('service-ticket-delete', c.id), { localId: c.id, reason }, 'Delete complaint')];
export const askClaimTag = (c: Complaint, reason: string, hasPhotos = false) => [change('service_tag_request', key('service-tag', c.id), { complaintLocalId: c.id, reason, hasPhotos }, 'Ask for a claim tag')];
export const answerClaimTag = (complaintId: number, status: 'APPROVED' | 'REJECTED' | 'CORRECTION_REQUIRED', remarks: string) =>
  [change('service_tag_resolve', key('service-tag-resolve', complaintId), { complaintLocalId: complaintId, status, remarks }, 'Answer claim tag')];


interface Move { spareId: number; locationType: 'ADMIN' | 'SERVICE_CENTRE'; serviceCentreId: number | null; stockType: 'FRESH' | 'USED'; delta: number; reason: string }
interface OfficeWork { label: string; stock?: Move[]; upserts?: Record<string, unknown[]>; deletes?: Record<string, number[]>; usageReplacements?: unknown[] }

const stockOf = (d: ServiceData, spareId: number, loc: 'ADMIN' | 'SERVICE_CENTRE', centre: number | null) =>
  d.spareStocks.find((s) => s.spareId === spareId && s.locationType === loc && (loc === 'ADMIN' || s.serviceCentreId === centre)) || { freshQty: 0, usedQty: 0 };

function moves(d: ServiceData, me: Me, list: Move[]) {
  const running = new Map<string, number>();
  const logs = list.map((m) => {
    const k = `${m.spareId}|${m.locationType}|${m.serviceCentreId}|${m.stockType}`;
    const s = stockOf(d, m.spareId, m.locationType, m.serviceCentreId);
    const old = running.get(k) ?? (m.stockType === 'FRESH' ? s.freshQty : s.usedQty);
    const next = m.locationType === 'SERVICE_CENTRE' ? old + m.delta : Math.max(0, old + m.delta);
    running.set(k, next);
    return { id: newId(), spareId: m.spareId, locationType: m.locationType, serviceCentreId: m.serviceCentreId, stockType: m.stockType, oldQty: old, newQty: next, adjustmentQty: m.delta, reason: m.reason, createdBy: me.id, createdAt: Date.now() };
  });
  return { stock: list, logs };
}

function office(w: OfficeWork, d: ServiceData, me: Me): Change[] {
  const { stock, logs } = moves(d, me, w.stock || []);
  const upserts = { ...(w.upserts || {}) };
  if (logs.length) upserts.stockAdjustmentLogs = [...((upserts.stockAdjustmentLogs as unknown[]) || []), ...logs];
  return [change('service_office_action', key('service-office'), { label: w.label, stock, upserts, deletes: w.deletes || {}, usageReplacements: w.usageReplacements || [] }, w.label)];
}

export const freshAt = (d: ServiceData, spareId: number, centre: number | null) => stockOf(d, spareId, centre == null ? 'ADMIN' : 'SERVICE_CENTRE', centre).freshQty;
export const usedAt = (d: ServiceData, spareId: number, centre: number | null) => stockOf(d, spareId, centre == null ? 'ADMIN' : 'SERVICE_CENTRE', centre).usedQty;

export function countStock(d: ServiceData, me: Me, spare: Spare, centre: number | null, fresh: number, used: number, reason: string): Change[] {
  const loc = centre == null ? 'ADMIN' as const : 'SERVICE_CENTRE' as const;
  const s = stockOf(d, spare.id, loc, centre);
  const list: Move[] = [];
  if (fresh !== s.freshQty) list.push({ spareId: spare.id, locationType: loc, serviceCentreId: centre, stockType: 'FRESH', delta: fresh - s.freshQty, reason: `Stock count: ${reason}` });
  if (used !== s.usedQty) list.push({ spareId: spare.id, locationType: loc, serviceCentreId: centre, stockType: 'USED', delta: used - s.usedQty, reason: `Stock count: ${reason}` });
  return list.length ? office({ label: 'Count stock', stock: list }, d, me) : [];
}

export function sendSpares(d: ServiceData, me: Me, centreId: number, lines: { spareId: number; quantity: number }[], how: { transport: string; phone: string; bill: string; remarks: string }): Change[] {
  const bill = how.bill.trim() || `SEND-${Date.now().toString().slice(-6)}`;
  const shipments: Shipment[] = lines.filter((l) => l.quantity > 0).map((l) => ({
    id: newId(), receiverServiceCentreId: centreId, spareId: l.spareId, quantity: l.quantity, transportName: how.transport.trim() || 'Hand delivery',
    transportPhone: how.phone.trim(), billNumber: bill, remarks: how.remarks.trim(), status: 'SENT', sentAt: Date.now(), receivedAt: null, sentByUserId: me.id, receivedByUserId: null,
  }));
  return office({
    label: 'Send spares',
    stock: shipments.map((s) => ({ spareId: s.spareId, locationType: 'ADMIN', serviceCentreId: null, stockType: 'FRESH', delta: -s.quantity, reason: `Sent to centre (${s.transportName}, bill ${bill})` })),
    upserts: { stockShipments: shipments },
  }, d, me);
}

export function receiveShipments(d: ServiceData, me: Me, list: Shipment[]): Change[] {
  const look = new Map(d.spares.map((s) => [s.id, s]));
  const now = Date.now();
  const received = list.map((s) => ({ ...s, status: 'RECEIVED' as const, receivedAt: now, receivedByUserId: me.id }));
  const logs: TransferLog[] = list.map((s) => {
    const unit = look.get(s.spareId)?.unitValue || 0;
    return { id: newId(), fromLocationType: 'ADMIN', fromServiceCentreId: null, toLocationType: 'SERVICE_CENTRE', toServiceCentreId: s.receiverServiceCentreId, spareId: s.spareId, quantity: s.quantity, unitValue: unit, totalValue: unit * s.quantity, referenceNumber: s.billNumber, erpBillNumber: s.billNumber, transferType: 'ADMIN_TO_CENTRE', status: 'APPROVED', createdBy: s.sentByUserId, approvedBy: me.id, remarks: `Received (bill ${s.billNumber})${s.remarks ? '. ' + s.remarks : ''}`, createdAt: s.sentAt, approvedAt: now };
  });
  return office({
    label: 'Spares received',
    stock: list.map((s) => ({ spareId: s.spareId, locationType: 'SERVICE_CENTRE', serviceCentreId: s.receiverServiceCentreId, stockType: 'FRESH', delta: s.quantity, reason: `Received (bill ${s.billNumber})` })),
    upserts: { stockShipments: received, spareTransferLogs: logs },
  }, d, me);
}

export function returnUsed(d: ServiceData, me: Me, centreId: number, spare: Spare, quantity: number, courier: string, remarks: string): Change[] {
  const log: TransferLog = { id: newId(), fromLocationType: 'SERVICE_CENTRE', fromServiceCentreId: centreId, toLocationType: 'ADMIN', toServiceCentreId: null, spareId: spare.id, quantity, unitValue: spare.unitValue, totalValue: spare.unitValue * quantity, referenceNumber: courier.trim(), erpBillNumber: '', transferType: 'CENTRE_USED_RETURN', status: 'PENDING', createdBy: me.id, approvedBy: null, remarks: remarks.trim(), createdAt: Date.now(), approvedAt: null };
  return office({ label: 'Send used spares back', stock: [{ spareId: spare.id, locationType: 'SERVICE_CENTRE', serviceCentreId: centreId, stockType: 'USED', delta: -quantity, reason: `Used spares sent back (${courier.trim() || 'no docket'})` }], upserts: { spareTransferLogs: [log] } }, d, me);
}

export function acceptReturn(d: ServiceData, me: Me, log: TransferLog, credit: number): Change[] {
  const now = Date.now();
  const entries = credit > 0 ? [{ id: newId(), serviceCentreId: log.fromServiceCentreId, entryType: 'CREDIT', sourceType: 'USED_RETURN', sourceId: log.id, amount: credit, remarks: `Used spares returned (${log.quantity} × ${d.spares.find((s) => s.id === log.spareId)?.spareName || 'spare'})`, createdBy: me.id, createdAt: now }] : [];
  return office({
    label: 'Accept returned spares',
    stock: [{ spareId: log.spareId, locationType: 'ADMIN', serviceCentreId: null, stockType: 'USED', delta: log.quantity, reason: 'Used spares returned by a centre' }],
    upserts: { spareTransferLogs: [{ ...log, status: 'APPROVED', approvedBy: me.id, approvedAt: now }], ledgerEntries: entries },
  }, d, me);
}

export function refuseReturn(d: ServiceData, me: Me, log: TransferLog, why: string): Change[] {
  return office({
    label: 'Refuse returned spares',
    stock: [{ spareId: log.spareId, locationType: 'SERVICE_CENTRE', serviceCentreId: log.fromServiceCentreId, stockType: 'USED', delta: log.quantity, reason: 'Return refused, back on the centre’s shelf' }],
    upserts: { spareTransferLogs: [{ ...log, status: 'REJECTED', remarks: [log.remarks, `Refused: ${why}`].filter(Boolean).join(' | '), approvedBy: me.id, approvedAt: Date.now() }] },
  }, d, me);
}

export function takeBack(d: ServiceData, me: Me, centreId: number, spare: Spare, quantity: number, note: string, credit: boolean): Change[] {
  const now = Date.now();
  const log: TransferLog = { id: newId(), fromLocationType: 'SERVICE_CENTRE', fromServiceCentreId: centreId, toLocationType: 'ADMIN', toServiceCentreId: null, spareId: spare.id, quantity, unitValue: spare.unitValue, totalValue: spare.unitValue * quantity, referenceNumber: note.trim(), erpBillNumber: '', transferType: 'CENTRE_USED_RETURN', status: 'APPROVED', createdBy: me.id, approvedBy: me.id, remarks: 'Taken back by the office', createdAt: now, approvedAt: now };
  const value = spare.unitValue * quantity;
  return office({
    label: 'Take back used spares',
    stock: [
      { spareId: spare.id, locationType: 'SERVICE_CENTRE', serviceCentreId: centreId, stockType: 'USED', delta: -quantity, reason: 'Used spares taken back by the office' },
      { spareId: spare.id, locationType: 'ADMIN', serviceCentreId: null, stockType: 'USED', delta: quantity, reason: 'Used spares taken back from a centre' },
    ],
    upserts: { spareTransferLogs: [log], ledgerEntries: credit && value > 0 ? [{ id: newId(), serviceCentreId: centreId, entryType: 'CREDIT', sourceType: 'USED_RETURN', sourceId: log.id, amount: value, remarks: `Used spares taken back (${quantity} × ${spare.spareName})`, createdBy: me.id, createdAt: now }] : [] },
  }, d, me);
}

export function correctSpares(d: ServiceData, me: Me, c: Complaint, next: { spareId: number; quantity: number; bucket?: 'fresh' | 'used' }[], reason: string): Change[] {
  const centre = c.assignedServiceCentreId;
  const old = d.complaintSpareUsages.filter((u) => u.complaintId === c.id);
  const name = (id: number) => d.spares.find((s) => s.id === id)?.spareName || 'spare';
  const word = (b?: string) => (b === 'used' ? ' (used part)' : '');
  const list: Move[] = [];
  const move = (spareId: number, stockType: 'FRESH' | 'USED', delta: number, why: string) => list.push({ spareId, locationType: 'SERVICE_CENTRE', serviceCentreId: centre, stockType, delta, reason: `Correction on ${c.complaintNumber}${why}` });
  for (const u of old) {
    if (u.bucket === 'used') move(u.spareId, 'USED', u.quantityUsed, ': undo');
    else { move(u.spareId, 'FRESH', u.quantityUsed, ': undo'); move(u.spareId, 'USED', -u.quantityUsed, ': undo'); }
  }
  const used = next.filter((n) => n.quantity > 0);
  for (const n of used) {
    if (n.bucket === 'used') move(n.spareId, 'USED', -n.quantity, '');
    else { move(n.spareId, 'FRESH', -n.quantity, ''); move(n.spareId, 'USED', n.quantity, ''); }
  }
  const log = { id: newId(), complaintId: c.id, oldSpareUsageJson: old.map((u) => `${name(u.spareId)}${word(u.bucket)} × ${u.quantityUsed}`).join('; '), newSpareUsageJson: used.map((u) => `${name(u.spareId)}${word(u.bucket)} × ${u.quantity}`).join('; '), reason, userId: me.id, createdAt: Date.now() };
  return office({ label: 'Correct spares used', stock: list, upserts: { complaintCorrectionLogs: [log] }, usageReplacements: [{ complaintId: c.id, reason, spares: used }] }, d, me);
}


export function accountEntry(d: ServiceData, me: Me, centreId: number, type: 'DEBIT' | 'CREDIT', source: 'PAYMENT' | 'ADJUSTMENT', amount: number, remarks: string): Change[] {
  return office({ label: source === 'PAYMENT' ? 'Record payment' : 'Account adjustment', upserts: { ledgerEntries: [{ id: newId(), serviceCentreId: centreId, entryType: type, sourceType: source, sourceId: null, amount, remarks: remarks.trim(), createdBy: me.id, createdAt: Date.now() }] } }, d, me);
}
export const deleteEntry = (d: ServiceData, me: Me, entryId: number) => office({ label: 'Delete account entry', deletes: { ledgerEntries: [entryId] } }, d, me);


export function askSpares(centreId: number, spareId: number, quantity: number, urgency: string, complaintId: number | null, reason: string): Change[] {
  const id = newId();
  return [change('service_spare_request_create', `service-spare-request:${id}`, { localId: id, serviceCentreLocalId: centreId, spareLocalId: spareId, quantity, urgency, complaintLocalId: complaintId, reason }, 'Ask for spares')];
}
export const decideRequest = (requestId: number, approve: boolean, remarks: string, dispatchRef: string) =>
  [change('service_spare_request_decide', key('service-spare-decide', requestId), { localId: requestId, approve, remarks, dispatchReference: dispatchRef }, approve ? 'Approve and send' : 'Refuse request')];
export const cancelRequest = (requestId: number) => [change('service_spare_request_cancel', key('service-spare-cancel', requestId), { localId: requestId }, 'Delete request')];
export const receiveRequest = (requestId: number) => [change('service_spare_request_receive', `service-spare-receive:${requestId}`, { localId: requestId }, 'Spares received')];


export const saveCentre = (d: ServiceData, me: Me, c: Centre) => office({ label: 'Save centre', upserts: { serviceCentres: [c] } }, d, me);
export const removeCentre = (d: ServiceData, me: Me, id: number) => office({ label: 'Remove centre', deletes: { serviceCentres: [id] } }, d, me);
export const saveProduct = (d: ServiceData, me: Me, p: Product) => office({ label: 'Save product', upserts: { products: [p] } }, d, me);
export function addProduct(d: ServiceData, me: Me, f: { productName: string; category: string; model: string; months: number }): { product: Product; changes: Change[] } {
  const product: Product = { id: newId(), productName: f.productName.trim(), category: f.category.trim(), model: f.model.trim(), warrantyPeriodMonths: Math.max(0, Math.round(f.months || 0)), warrantyExclusions: '', active: true, serviceable: true };
  return { product, changes: saveProduct(d, me, product) };
}
export const removeProduct = (d: ServiceData, me: Me, id: number) => office({ label: 'Remove product', deletes: { products: [id] } }, d, me);
export function saveSpare(d: ServiceData, me: Me, s: Spare, openingStock = 0): Change[] {
  return office({
    label: 'Save spare',
    upserts: { spares: [s] },
    stock: openingStock > 0 ? [{ spareId: s.id, locationType: 'ADMIN', serviceCentreId: null, stockType: 'FRESH', delta: openingStock, reason: 'Opening stock' }] : [],
  }, d, me);
}
export const removeSpare = (d: ServiceData, me: Me, id: number) => office({ label: 'Remove spare', deletes: { spares: [id] } }, d, me);

export const makeLogin = (name: string, login: string, password: string, centreId: number, mobile: string) =>
  [change('service_login_create', key('service-login'), { name, login, password, serviceCentreLocalId: centreId, mobile }, 'Make a login')];
export const changeLogin = (loginId: number, change_: { password?: string; active?: boolean }) =>
  [change('service_login_update', key('service-login-update', loginId), { loginId, ...change_ }, change_.password ? 'New password for a login' : change_.active ? 'Switch a login on' : 'Switch a login off')];



type Rows<T> = T[];
const upsertRows = <T extends { id: number }>(list: Rows<T>, rows: T[]): Rows<T> => {
  if (!rows.length) return list;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = list.map((r) => (byId.has(r.id) ? { ...r, ...byId.get(r.id)! } : r));
  for (const r of rows) if (!list.some((x) => x.id === r.id)) out.push(r);
  return out;
};
const num = (v: unknown, or = 0) => (v == null || v === '' || !Number.isFinite(Number(v)) ? or : Number(v));
const str = (v: unknown, or = '') => (v == null ? or : String(v));

function moveStock(d: ServiceData, m: Move): ServiceData {
  const at = (s: ServiceData['spareStocks'][number]) => s.spareId === m.spareId && s.locationType === m.locationType && (m.locationType === 'ADMIN' || s.serviceCentreId === m.serviceCentreId);
  const field = m.stockType === 'FRESH' ? 'freshQty' : 'usedQty';
  const floor = (n: number) => (m.locationType === 'SERVICE_CENTRE' ? n : Math.max(0, n));
  const found = d.spareStocks.some(at);
  const spareStocks = found
    ? d.spareStocks.map((s) => (at(s) ? { ...s, [field]: floor(s[field] + m.delta) } : s))
    : [...d.spareStocks, { spareId: m.spareId, locationType: m.locationType, serviceCentreId: m.locationType === 'ADMIN' ? null : m.serviceCentreId, freshQty: 0, usedQty: 0, [field]: floor(m.delta) }];
  return { ...d, spareStocks };
}

const patchComplaint = (d: ServiceData, id: number, fn: (c: Complaint) => Complaint): ServiceData =>
  ({ ...d, complaints: d.complaints.map((c) => (c.id === id ? fn(c) : c)) });

export function complaintOfChange(c: Change): number | null {
  const p = c.payload || {};
  if (c.entityType.startsWith('service_ticket') || c.entityType.startsWith('service_complaint_') || c.entityType === 'service_replacement_tag_decide') return num(p.localId, 0) || null;
  if (c.entityType === 'service_tag_request' || c.entityType === 'service_tag_resolve' || c.entityType === 'service_spare_request_create') return num(p.complaintLocalId, 0) || null;
  if (c.entityType === 'service_office_action') {
    const u = (p.usageReplacements as { complaintId?: number }[] | undefined)?.[0];
    return u?.complaintId ?? null;
  }
  return null;
}

export function applyChange(d: ServiceData, ch: Change, me: Me | null): ServiceData {
  const p = ch.payload || {};
  const id = num(p.localId, 0);
  const now = ch.createdAt || Date.now();
  switch (ch.entityType) {
    case 'service_ticket_create': {
      if (d.complaints.some((c) => c.id === id)) return d;
      const c: Complaint = {
        id, complaintNumber: str(p.complaintNumber), customerName: str(p.customerName), customerMobile: str(p.customerMobile), address: str(p.address), city: str(p.city),
        productId: num(p.productLocalId), productModel: str(p.productModel), serialNumber: str(p.serialNumber), purchaseDate: num(p.purchaseDate), dealerName: str(p.dealerName),
        issueDescription: str(p.issueDetails), warrantyStatus: str(p.warrantyStatus, 'Pending Check'), assignedServiceCentreId: p.serviceCentreLocalId == null ? null : num(p.serviceCentreLocalId),
        priority: str(p.priority, 'Normal'), status: str(p.status, 'Registered'), registrarId: me?.id || 0, createdAt: now, updatedAt: now, completedAt: null, closedAt: null,
        finalRemarks: str(p.resolution), serviceRemarks: str(p.serviceRemarks), serviceFee: p.serviceFee == null ? null : num(p.serviceFee),
        billNumber: str(p.billNumber), warrantyCardNumber: str(p.warrantyCardNumber), pincode: str(p.pincode),
      };
      return { ...d, complaints: [c, ...d.complaints] };
    }
    case 'service_ticket_status':
      return patchComplaint(d, id, (c) => {
        const status = str(p.status, c.status);
        return {
          ...c, status, updatedAt: now,
          assignedServiceCentreId: p.serviceCentreLocalId === undefined ? c.assignedServiceCentreId : (p.serviceCentreLocalId == null ? null : num(p.serviceCentreLocalId)),
          serviceFee: p.serviceFee === undefined ? c.serviceFee : (p.serviceFee == null ? null : num(p.serviceFee)),
          serviceRemarks: str(p.serviceRemarks) || c.serviceRemarks,
          finalRemarks: str(p.resolution) || c.finalRemarks,
          closedAt: status === 'Closed' ? (c.closedAt || now) : c.closedAt,
        };
      });
    case 'service_complaint_edit':
      return patchComplaint(d, id, (c) => ({ ...c, ...((p.fields as Partial<Complaint>) || {}), updatedAt: now }));
    case 'service_complaint_complete': {
      const c = d.complaints.find((x) => x.id === id);
      if (!c || c.status === 'Closed' || c.status === 'Completed') return d;
      let next = patchComplaint(d, id, (x) => ({ ...x, status: 'Completed', codeWaiting: true, serviceRemarks: str(p.serviceRemarks) || x.serviceRemarks, completedAt: now, updatedAt: now })); // the server checks the Happy Code before it is closed
      const centre = c.assignedServiceCentreId;
      const lines = (p.spares as { spareLocalId: number; quantity: number; bucket?: 'fresh' | 'used' }[] | undefined) || [];
      const look = new Map(d.spares.map((s) => [s.id, s]));
      const usages = lines.map((l, i) => {
        const unit = look.get(l.spareLocalId)?.unitValue || 0;
        return { id: -(id * 100 + i + 1), complaintId: id, serviceCentreId: centre || 0, spareId: l.spareLocalId, quantityUsed: l.quantity, unitValue: unit, totalValue: unit * l.quantity, createdAt: now, bucket: l.bucket || 'fresh' as const };
      });
      next = { ...next, complaintSpareUsages: [...next.complaintSpareUsages, ...usages] };
      if (centre != null) {
        for (const l of lines) {
          const base = { spareId: l.spareLocalId, locationType: 'SERVICE_CENTRE' as const, serviceCentreId: centre, reason: '' };
          if (l.bucket === 'used') next = moveStock(next, { ...base, stockType: 'USED', delta: -l.quantity });
          else { next = moveStock(next, { ...base, stockType: 'FRESH', delta: -l.quantity }); next = moveStock(next, { ...base, stockType: 'USED', delta: l.quantity }); }
        }
      }
      return next;
    }
    case 'service_complaint_payout':
      return patchComplaint(d, id, (c) => ({ ...c, serviceFee: num(p.amount, c.serviceFee ?? 0), updatedAt: now }));
    case 'service_complaint_tag_replacement': {
      const tags = d.replacementTags || [];
      const old = tags.find((t) => t.complaintId === id);
      if (old && old.status !== 'Refused') return d;
      const byAdmin = true; 
      const tag = { complaintId: id, status: byAdmin ? 'Approved' : 'Pending', quantity: num(p.quantity, 1) || 1, reason: str(p.note), tagNumber: '', requestedBy: me?.name || '', requestedAt: now, decidedBy: byAdmin ? me?.name || '' : '', decidedAt: byAdmin ? now : 0, note: '' };
      const next = patchComplaint(d, id, (c) => ({ ...c, billNumber: str(p.billNumber) || c.billNumber, warrantyCardNumber: str(p.warrantyCardNumber) || c.warrantyCardNumber, updatedAt: now }));
      return { ...next, replacementTags: old ? tags.map((t) => (t === old ? tag : t)) : [...tags, tag] };
    }
    case 'service_replacement_tag_decide': {
      const approve = p.decision === 'APPROVED';
      return { ...d, replacementTags: (d.replacementTags || []).map((t) => (t.complaintId === id && t.status === 'Pending' ? { ...t, status: approve ? 'Approved' : 'Refused', decidedBy: me?.name || '', decidedAt: now, note: str(p.note) } : t)) };
    }
    case 'service_ticket_happy_code':
      return patchComplaint(d, id, (c) => ({ ...c, happyCode: String(p.happyCode || ''), updatedAt: now }));
    case 'service_ticket_delete':
      return patchComplaint(d, id, (c) => ({ ...c, status: 'Cancelled', updatedAt: now }));
    case 'service_tag_request': {
      const cid = num(p.complaintLocalId);
      const old = d.tagRequests.find((t) => t.complaintId === cid);
      const tag = { id: old?.id ?? -cid, complaintId: cid, status: 'SUBMITTED', reason: str(p.reason), adminRemarks: old?.adminRemarks || '', createdAt: old?.createdAt || now, updatedAt: now };
      return { ...d, tagRequests: old ? d.tagRequests.map((t) => (t === old ? tag : t)) : [...d.tagRequests, tag] };
    }
    case 'service_tag_resolve': {
      const cid = num(p.complaintLocalId);
      return { ...d, tagRequests: d.tagRequests.map((t) => (t.complaintId === cid ? { ...t, status: str(p.status, t.status), adminRemarks: str(p.remarks), updatedAt: now } : t)) };
    }
    case 'service_spare_request_create': {
      if (d.spareRequests.some((r) => r.id === id)) return d;
      return { ...d, spareRequests: [...d.spareRequests, { id, serviceCentreId: num(p.serviceCentreLocalId), spareId: num(p.spareLocalId), quantityRequested: num(p.quantity), urgency: str(p.urgency, 'Normal'), relatedComplaintId: p.complaintLocalId == null ? null : num(p.complaintLocalId), reason: str(p.reason), status: 'REQUESTED', adminRemarks: '', createdAt: now, updatedAt: now }] };
    }
    case 'service_spare_request_decide':
      return { ...d, spareRequests: d.spareRequests.map((r) => (r.id === id ? { ...r, status: p.approve ? 'DISPATCHED' : 'REJECTED', adminRemarks: [str(p.remarks), str(p.dispatchReference) && `Dispatch ref: ${str(p.dispatchReference)}`].filter(Boolean).join(' · '), updatedAt: now } : r)) };
    case 'service_spare_request_cancel':
      return { ...d, spareRequests: d.spareRequests.map((r) => (r.id === id ? { ...r, status: 'CANCELLED', updatedAt: now } : r)) };
    case 'service_spare_request_receive': {
      const req = d.spareRequests.find((r) => r.id === id);
      if (!req || req.status === 'FULFILLED') return d;
      const next = { ...d, spareRequests: d.spareRequests.map((r) => (r.id === id ? { ...r, status: 'FULFILLED', updatedAt: now } : r)) };
      return moveStock(next, { spareId: req.spareId, locationType: 'SERVICE_CENTRE', serviceCentreId: req.serviceCentreId, stockType: 'FRESH', delta: req.quantityRequested, reason: '' });
    }
    case 'service_office_action': {
      const upserts = (p.upserts as Record<string, { id: number }[]>) || {};
      const deletes = (p.deletes as Record<string, number[]>) || {};
      const logs = upserts.stockAdjustmentLogs || [];
      const already = logs.length > 0 && logs.some((l) => d.stockAdjustmentLogs.some((x) => x.id === l.id));
      let next: ServiceData = d;
      if (!already) for (const m of ((p.stock as Move[]) || [])) next = moveStock(next, m);
      const tables = next as unknown as Record<string, { id: number }[]>;
      const out: Record<string, unknown> = { ...next };
      for (const [table, rows] of Object.entries(upserts)) if (Array.isArray(tables[table]) && Array.isArray(rows)) out[table] = upsertRows(tables[table], rows);
      for (const [table, ids] of Object.entries(deletes)) {
        const list = (out[table] as { id: number; active?: boolean }[] | undefined);
        if (!Array.isArray(list) || !Array.isArray(ids)) continue;
        out[table] = ['products', 'spares', 'serviceCentres'].includes(table) ? list.map((r) => (ids.includes(r.id) ? { ...r, active: false } : r)) : list.filter((r) => !ids.includes(r.id));
      }
      next = out as unknown as ServiceData;
      const look = new Map(next.spares.map((s) => [s.id, s]));
      for (const u of ((p.usageReplacements as { complaintId: number; spares: { spareId: number; quantity: number; bucket?: 'fresh' | 'used' }[] }[]) || [])) {
        const c = next.complaints.find((x) => x.id === u.complaintId);
        const kept = next.complaintSpareUsages.filter((x) => x.complaintId !== u.complaintId);
        const fresh = u.spares.map((s, i) => { const unit = look.get(s.spareId)?.unitValue || 0; return { id: -(u.complaintId * 100 + 50 + i), complaintId: u.complaintId, serviceCentreId: c?.assignedServiceCentreId || 0, spareId: s.spareId, quantityUsed: s.quantity, unitValue: unit, totalValue: unit * s.quantity, createdAt: now, bucket: s.bucket || 'fresh' as const }; });
        next = { ...next, complaintSpareUsages: [...kept, ...fresh] };
      }
      return next;
    }
    case 'service_login_create':
      return d; 
    default:
      return d;
  }
}

export const applyChanges = (d: ServiceData, list: Change[], me: Me | null) => list.reduce((acc, ch) => { try { return applyChange(acc, ch, me); } catch { return acc; } }, d);
