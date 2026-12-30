
import { takeServiceRules, type ServiceRules } from '../app/company';

const SESSION_KEY = 'avatar.service.session';
const STATE_KEY = 'avatar.service.state';
const OUTBOX_KEY = 'avatar.service.outbox';

export interface Session {
  accessToken: string;
  refreshToken: string;
  firm: string;
  expiresAt: number;
  user: { id: string; username: string; name: string; role: string };
}

export class SignedOut extends Error {}
export class Offline extends Error {}

const read = <T,>(key: string): T | null => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : null; } catch { return null; } };
const write = (key: string, value: unknown) => { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch {  } };

export const getSession = () => read<Session>(SESSION_KEY);
const setSession = (s: Session | null) => write(SESSION_KEY, s);

const WAIT_MS = 20_000;

async function http(method: 'GET' | 'POST', path: string, body?: unknown, token?: string) {
  let res: Response;
  const stop = new AbortController();
  const timer = window.setTimeout(() => stop.abort(), WAIT_MS);
  try {
    res = await fetch(`/api/native${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: stop.signal,
    });
  } catch {
    window.clearTimeout(timer);
    throw new Offline(stop.signal.aborted ? 'The server is taking too long. Check the internet and try again.' : 'No internet. Your work is kept and goes when you are back online.');
  }
  let data: any = null;
  try { data = await res.json(); } catch { data = null; } finally { window.clearTimeout(timer); }
  return { status: res.status, data };
}

export async function signIn(username: string, password: string): Promise<Session> {
  const { status, data } = await http('POST', '/auth/login', { username: username.trim(), password, client: 'service-web' });
  if (status === 503) throw new Error('The service app is switched off. Ask the office to switch on “Phone apps” in Settings.');
  if (status === 429) throw new Error(data?.error || 'Too many tries. Wait a few minutes and try again.');
  if (status !== 200 || !data?.accessToken) throw new Error(data?.error === 'Invalid username or password' ? 'That login or password is not right.' : (data?.error || `Could not sign in (${status}).`));
  const session: Session = { accessToken: data.accessToken, refreshToken: data.refreshToken, firm: data.firm, expiresAt: Number(data.expiresAt) || 0, user: data.user };
  setSession(session);
  return session;
}

export async function signOut() {
  const s = getSession();
  setSession(null);
  write(STATE_KEY, null);
  if (s) { try { await http('POST', '/auth/logout', undefined, s.accessToken); } catch {  } }
}

async function refresh(s: Session): Promise<Session | null> {
  const { status, data } = await http('POST', '/auth/refresh', { refreshToken: s.refreshToken, firm: s.firm });
  if (status !== 200 || !data?.accessToken) return null;
  const next = { ...s, accessToken: data.accessToken, refreshToken: data.refreshToken, expiresAt: Number(data.expiresAt) || 0 };
  setSession(next);
  return next;
}

async function authed(method: 'GET' | 'POST', path: string, body?: unknown) {
  let s = getSession();
  if (!s) throw new SignedOut('Please sign in.');
  if (s.expiresAt && s.expiresAt < Date.now() + 60_000) s = (await refresh(s)) || s;
  let r = await http(method, path, body, s.accessToken);
  if (r.status === 401) {
    const renewed = await refresh(s);
    if (!renewed) { setSession(null); throw new SignedOut('You were signed out. Please sign in again.'); }
    r = await http(method, path, body, renewed.accessToken);
    if (r.status === 401) { setSession(null); throw new SignedOut('You were signed out. Please sign in again.'); }
  }
  return r;
}


export interface Me { id: number; name: string; email: string; role: 'ADMIN' | 'REGISTRAR' | 'SERVICE_CENTRE'; serviceCentreId: number | null; scope: 'centre' | 'all' }
export interface Centre {
  id: number; centreName: string; ownerName: string; mobile: string; address: string; city: string; active: boolean; openingBalance: number;
  company?: string; tallyLedger?: string; tallyFirm?: string; visitEveryDays?: number; lastVisitAt?: number;
}
export interface Product { id: number; productName: string; category: string; model: string; warrantyPeriodMonths: number; warrantyExclusions: string; active: boolean; serviceable?: boolean }
export interface Spare { id: number; spareName: string; spareCode: string; compatibleProductId: number | null; category: string; unitValue: number; minimumStockLevel: number; active: boolean }
export interface Stock { spareId: number; locationType: 'ADMIN' | 'SERVICE_CENTRE'; serviceCentreId: number | null; freshQty: number; usedQty: number }
export interface Complaint {
  id: number; complaintNumber: string; /** The office's own number, when the job was registered on a phone. */ officeNumber?: string; customerName: string; customerMobile: string; address: string; city: string;
  productId: number; productModel: string; serialNumber: string; purchaseDate: number; dealerName: string; issueDescription: string;
  warrantyStatus: string; assignedServiceCentreId: number | null; priority: string; status: string; registrarId: number;
  createdAt: number; updatedAt: number; completedAt: number | null; closedAt: number | null; finalRemarks: string; serviceRemarks: string;
  serviceFee: number | null;
  happyCode?: string;
  sms?: { state: 'sent' | 'waiting' | 'failed' | 'unknown' | 'none'; at: number; why: string; oldCode?: boolean; otherNumber?: boolean };
  productName?: string;
  replacementRef?: string;
  replacementStatus?: string;
  billNumber?: string;
  warrantyCardNumber?: string;
  pincode?: string;
  /** Registered by the centre itself: the office agrees the fee before it is paid. */
  feeHold?: boolean;
  /** Why the centre sent the job back, while no centre has it. */
  returnedNote?: string;
  /** Only on this phone: finished here, the server has not checked the Happy Code yet. */
  codeWaiting?: boolean;
}
export interface ServiceLogin { id: number; name: string; login: string; mobile: string; active: boolean; lastSignIn: string | null; serviceCentreId: number | null }
export interface Usage { id: number; complaintId: number; serviceCentreId: number; spareId: number; quantityUsed: number; unitValue: number; totalValue: number; createdAt: number; bucket?: 'fresh' | 'used' }
export interface TransferLog { id: number; fromLocationType: string; fromServiceCentreId: number | null; toLocationType: string; toServiceCentreId: number | null; spareId: number; quantity: number; unitValue: number; totalValue: number; referenceNumber: string; erpBillNumber: string; transferType: string; status: string; createdBy: number; approvedBy: number | null; remarks: string; createdAt: number; approvedAt: number | null }
export interface AdjustLog { id: number; spareId: number; locationType: string; serviceCentreId: number | null; stockType: string; oldQty: number; newQty: number; adjustmentQty: number; reason: string; createdBy: number; createdAt: number }
export interface ReplacementTag { complaintId: number; status: 'Pending' | 'Approved' | 'Refused' | string; quantity: number; reason: string; tagNumber: string; requestedBy: string; requestedAt: number; decidedBy: string; decidedAt: number; note: string }
export interface Tag { id: number; complaintId: number; status: string; reason: string; adminRemarks: string; createdAt: number; updatedAt: number }
export interface Entry { id: number; serviceCentreId: number; entryType: 'DEBIT' | 'CREDIT'; sourceType: string; sourceId: number | null; amount: number; remarks: string; createdAt: number }
export interface SpareReq { id: number; serviceCentreId: number; spareId: number; quantityRequested: number; urgency: string; relatedComplaintId: number | null; reason: string; status: string; adminRemarks: string; createdAt: number; updatedAt: number }
export interface CorrectionLog { id: number; complaintId: number; oldSpareUsageJson: string; newSpareUsageJson: string; reason: string; userId: number; createdAt: number }
export interface Shipment { id: number; receiverServiceCentreId: number; spareId: number; quantity: number; transportName: string; transportPhone: string; billNumber: string; remarks: string; status: 'SENT' | 'RECEIVED'; sentAt: number; receivedAt: number | null; sentByUserId: number; receivedByUserId: number | null }
export interface PhoneUser { id: number; name: string; mobile: string; email: string; role: string; serviceCentreId: number | null; active: boolean }

export interface ServiceData {
  users: PhoneUser[]; serviceCentres: Centre[]; products: Product[]; spares: Spare[]; spareStocks: Stock[];
  complaints: Complaint[]; complaintSpareUsages: Usage[]; spareTransferLogs: TransferLog[]; stockAdjustmentLogs: AdjustLog[];
  tagRequests: Tag[]; ledgerEntries: Entry[]; spareRequests: SpareReq[]; complaintCorrectionLogs: CorrectionLog[]; stockShipments: Shipment[];
  replacementTags?: ReplacementTag[]; nextTagNumber?: number; tagFy?: string;
  /** The logins that really exist. Sent to an admin only. */
  serviceLogins?: ServiceLogin[];
}
export interface ServiceState { me: Me; data: ServiceData; serverTime: number; savedAt?: number; rules?: ServiceRules }

export async function fetchState(): Promise<ServiceState> {
  const s = getSession();
  if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('GET', `/mobile/service/state?firm=${encodeURIComponent(s.firm)}`);
  if (status !== 200 || data?.ok === false) throw new Error(data?.error || `Could not load (${status}).`);
  const state: ServiceState = { me: data.me, data: data.data, serverTime: data.serverTime, savedAt: Date.now(), rules: data.rules };
  takeServiceRules(state.rules);
  write(STATE_KEY, { ...state, user: s.user.id });
  return state;
}

export interface CentreSpare { spareId: number; name: string; code: string; unitValue: number; fresh: number; used: number; perMonth: number; need: number; runsOutInDays: number | null; short: boolean; out: boolean; suggestGive: number }
export interface CentreHealth {
  id: number; name: string; contact: string; phone: string; address: string; city: string; company: string | null; companyLabel: string;
  tallyLedger: string; tallyFirm: string; visitEveryDays: number; lastVisitAt: number | null; nextVisitAt: number; daysToVisit: number; due: boolean; overdue: boolean;
  lastVisit: { at: number; by: string; usedCollected: number; freshGiven: number; note: string } | null;
  fresh: number; used: number; shortCount: number; spares: CentreSpare[];
}
export interface Shortage { centreId: number; centre: string; company: string | null; spareId: number; spare: string; fresh: number; perMonth: number; runsOutInDays: number | null; daysToVisit: number; out: boolean; suggestGive: number }
export interface TallyCheck { ok: boolean; error?: string; ledger?: string; bills: number; lastAt?: string | null; companies?: string[]; lines: { item: string; given: number; returned: number; net: number; lastAt: string | null; spareId: number | null; spare: string | null }[] }
async function getJson<T>(path: string): Promise<T> {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('GET', `${path}${path.includes('?') ? '&' : '?'}firm=${encodeURIComponent(s.firm)}`);
  if (status !== 200) throw new Error(data?.error || `Could not load (${status}).`);
  return data as T;
}
export const fetchCentreHealth = () => getJson<{ centres: CentreHealth[]; shortages: Shortage[]; companies?: { id: string; label: string }[] }>('/mobile/service/centre-health');
export const fetchCentreTally = (id: number) => getJson<TallyCheck>(`/mobile/service/centre-tally?id=${id}`);
export const searchTallyLedgers = (company: string, q: string) => getJson<{ ok: boolean; error?: string; rows: { name: string; firm: string }[] }>(`/mobile/service/tally-ledgers?company=${encodeURIComponent(company)}&q=${encodeURIComponent(q)}`);

export function savedState(): ServiceState | null {
  const s = getSession();
  const saved = read<ServiceState & { user?: string }>(STATE_KEY);
  if (!s || !saved || saved.user !== s.user.id) return null;
  queueMicrotask(() => takeServiceRules(saved.rules)); // not while a screen is being drawn
  return saved;
}


export interface Change { idempotencyKey: string; entityType: string; payload: Record<string, unknown>; label: string; createdAt: number; error?: string; needsStockConfirm?: boolean }
export interface SendResult { sent: number; failed: Change[]; waiting: number }

const outboxKey = () => `${OUTBOX_KEY}.${getSession()?.user.id || 'none'}`;
export const outbox = (): Change[] => read<Change[]>(outboxKey()) || [];
const saveOutbox = (rows: Change[]) => write(outboxKey(), rows.length ? rows : null);

export function queue(changes: Change[]) { saveOutbox([...outbox(), ...changes]); }
export function dropChange(key: string) { saveOutbox(outbox().filter((c) => c.idempotencyKey !== key)); }
/** A finish the server refused needs the code typed again. Sending the same one again only locks the job. */
export const needsNewCode = (c: Change) => !!c.error && c.entityType === 'service_complaint_complete';
export function unmarkRefused() { saveOutbox(outbox().map((c) => { if (needsNewCode(c)) return c; const { error: _error, needsStockConfirm: _ask, ...rest } = c; return rest; })); }
/** Drops the refused finishes of jobs that were finished later, or that are over on the server. */
export function dropOldFinishes(over: (complaintId: number) => boolean) {
  const all = outbox(), keep = all.filter((c) => !(needsNewCode(c) && over(Number(c.payload.localId))));
  if (keep.length !== all.length) saveOutbox(keep);
}

let sending: Promise<SendResult> | null = null;
export function flush(): Promise<SendResult> {
  if (sending) return sending;
  sending = (async () => {
    const pending = outbox().filter((c) => !c.error);
    if (!pending.length) return { sent: 0, failed: outbox().filter((c) => c.error), waiting: 0 };
    const s = getSession();
    if (!s) throw new SignedOut('Please sign in.');
    const { status, data } = await authed('POST', '/mobile/sync/batch', {
      clientId: `service-web-${s.user.id}`, firm: s.firm,
      items: pending.map((c) => ({ idempotencyKey: c.idempotencyKey, entityType: c.entityType, payload: c.payload, clientCreatedAt: c.createdAt })),
    });
    if (status !== 200 || !Array.isArray(data?.results)) throw new Error(data?.error || `The server did not take the change (${status}).`);
    const byKey = new Map<string, { status: string; error?: string; needsStockConfirm?: boolean }>(data.results.map((r: any) => [r.idempotencyKey, r]));
    let sent = 0;
    const rest: Change[] = [];
    for (const c of outbox()) {
      const r = byKey.get(c.idempotencyKey);
      if (r && (r.status === 'Synced' || r.status === 'Conflict')) { sent++; continue; }
      if (r && r.status === 'Failed') { rest.push({ ...c, error: r.error || 'The server refused this change.', ...(r.needsStockConfirm ? { needsStockConfirm: true } : {}) }); continue; }
      rest.push(c);
    }
    saveOutbox(rest);
    return { sent, failed: rest.filter((c) => c.error), waiting: rest.filter((c) => !c.error).length };
  })().finally(() => { sending = null; });
  return sending;
}


export const newId = () => 100_000_000 + Math.floor(Math.random() * 900_000_000);
export const key = (kind: string, ...parts: (string | number)[]) => [kind, ...parts, Date.now(), Math.floor(Math.random() * 1e6)].join(':');

export interface Photo { id: number; label: string; mimeType: string; name: string; source: string; by: string; at: number; canDelete: boolean }
export const NO_SIGNAL_PHOTO = 'No signal. Try again when you have signal.';
async function withToken(path: string, init: RequestInit = {}, waitMs = WAIT_MS): Promise<Response> {
  let s = getSession();
  if (!s) throw new SignedOut('Please sign in.');
  if (s.expiresAt && s.expiresAt < Date.now() + 60_000) s = (await refresh(s)) || s;
  const url = `/api/native${path}${path.includes('?') ? '&' : '?'}firm=${encodeURIComponent(s.firm)}`;
  const go = async (token: string) => {
    const stop = new AbortController();
    const timer = window.setTimeout(() => stop.abort(), waitMs);
    try { return await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}` }, signal: stop.signal }); }
    catch { throw new Offline(NO_SIGNAL_PHOTO); }
    finally { window.clearTimeout(timer); }
  };
  let res = await go(s.accessToken);
  if (res.status === 401) {
    const renewed = await refresh(s);
    if (!renewed) { setSession(null); throw new SignedOut('You were signed out. Please sign in again.'); }
    res = await go(renewed.accessToken);
    if (res.status === 401) { setSession(null); throw new SignedOut('You were signed out. Please sign in again.'); }
  }
  return res;
}
async function photoJson<T>(res: Response): Promise<T> {
  let data: any = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok || data?.ok === false) throw new Error(data?.error || `That did not work (${res.status}).`);
  return data as T;
}
export const fetchPhotos = async (complaintId: number) =>
  photoJson<{ photos: Photo[]; max: number; added: number }>(await withToken(`/mobile/service/complaints/${complaintId}/photos`));
export async function uploadPhoto(complaintId: number, photo: Blob, label: string) {
  const form = new FormData();
  form.append('label', label);
  form.append('photo', photo, `${label}.jpg`);
  return photoJson<{ id: number }>(await withToken(`/mobile/service/complaints/${complaintId}/photos`, { method: 'POST', body: form }, 90_000));
}
export const removePhoto = async (photoId: number) => photoJson<{ ok: boolean }>(await withToken(`/mobile/service/photos/${photoId}/delete`, { method: 'POST' }));
export async function photoBlob(photoId: number): Promise<Blob> {
  const res = await withToken(`/mobile/service/photos/${photoId}`, {}, 45_000);
  if (!res.ok) { let e = ''; try { e = (await res.json())?.error; } catch {  } throw new Error(e || 'The photo could not be opened.'); }
  return res.blob();
}
