const SESSION_KEY = 'avatar.rep.session';
const LIST_KEY = 'avatar.rep.list';

export interface Session {
  accessToken: string; refreshToken: string; firm: string; expiresAt: number;
  user: { id: string; username: string; name: string; role: string };
}
export class SignedOut extends Error {}
export class Offline extends Error {}

export type Status = 'PICKED' | 'PACKED' | 'AT_RETAILER' | 'WITH_PICKUP' | 'AT_TRANSPORT' | 'AT_OFFICE' | 'RECEIVED' | 'PARTIAL' | 'MISSING' | 'CANCELLED';
export type Place = 'WITH_PICKUP' | 'AT_RETAILER' | 'AT_TRANSPORT' | 'AT_OFFICE' | 'AT_GODOWN' | 'AT_HOME' | 'OTHER';
export interface Parcel {
  bundle_id: number; uid?: string; code: string; party_name: string; party_mobile: string;
  picked_at: number | null; picked_by_name: string; location_details: string; extra_parties: string;
  item_names: string; status: Status; holding_location: Place; transport_name: string; lr_number: string;
  priority: 'URGENT' | 'NORMAL'; notes: string; received: boolean; received_at: number | null; received_by_name: string; updated_at: number;
  area?: string; replacement_id?: number; code_hidden?: boolean;
}
export interface ParcelDetail {
  items: { id: number; uid?: string; item_name: string; quantity: number; remark: string | null }[];
  followUps: { id: number; note: string; next_at: string | null; actor_name: string | null; created_at: string }[];
  events: { id: number; from_status: string | null; to_status: string; location: string | null; note: string | null; actor_name: string | null; created_at: string }[];
}

const read = <T,>(key: string): T | null => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : null; } catch { return null; } };
const write = (key: string, value: unknown) => { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch {  } };
export const getSession = () => read<Session>(SESSION_KEY);

async function http(method: 'GET' | 'POST', path: string, body?: unknown, token?: string) {
  let res: Response;
  const stop = new AbortController();
  const timer = window.setTimeout(() => stop.abort(), 20_000);
  try {
    res = await fetch(`/api/native${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: stop.signal,
    });
  } catch {
    window.clearTimeout(timer);
    throw new Offline(stop.signal.aborted ? 'The server is taking too long. Try again.' : 'No internet. Try again when you are online.');
  }
  let data: any = null;
  try { data = await res.json(); } catch { data = null; } finally { window.clearTimeout(timer); }
  return { status: res.status, data };
}

export async function signIn(username: string, password: string): Promise<Session> {
  const { status, data } = await http('POST', '/auth/login', { username: username.trim(), password, client: 'replacement-web' });
  if (status === 429) throw new Error(data?.error || 'Too many tries. Wait a few minutes and try again.');
  if (status === 503) throw new Error(data?.error || 'Phone apps are switched off. Ask your admin.');
  if (status !== 200 || !data?.accessToken) throw new Error(data?.error === 'Invalid username or password' ? 'That login or password is not right.' : (data?.error || `Could not sign in (${status}).`));
  const s: Session = { accessToken: data.accessToken, refreshToken: data.refreshToken, firm: data.firm, expiresAt: Number(data.expiresAt) || 0, user: data.user };
  write(SESSION_KEY, s);
  return s;
}
export async function signOut() {
  const s = getSession();
  write(SESSION_KEY, null); write(LIST_KEY, null); write(`${COMPANY_KEY}.scope`, null);
  if (s) { try { await http('POST', '/auth/logout', undefined, s.accessToken); } catch {  } }
}
async function refresh(s: Session): Promise<Session | null> {
  const { status, data } = await http('POST', '/auth/refresh', { refreshToken: s.refreshToken, firm: s.firm });
  if (status !== 200 || !data?.accessToken) return null;
  const next = { ...s, accessToken: data.accessToken, refreshToken: data.refreshToken, expiresAt: Number(data.expiresAt) || 0 };
  write(SESSION_KEY, next);
  return next;
}
async function authed(method: 'GET' | 'POST', path: string, body?: unknown) {
  let s = getSession();
  if (!s) throw new SignedOut('Please sign in.');
  if (s.expiresAt && s.expiresAt < Date.now() + 60_000) s = (await refresh(s)) || s;
  let r = await http(method, path, body, s.accessToken);
  if (r.status === 401) {
    const renewed = await refresh(s);
    if (!renewed) { write(SESSION_KEY, null); throw new SignedOut('You were signed out. Please sign in again.'); }
    r = await http(method, path, body, renewed.accessToken);
    if (r.status === 401) { write(SESSION_KEY, null); throw new SignedOut('You were signed out. Please sign in again.'); }
  }
  return r;
}

const COMPANY_KEY = 'avatar.rep.company';
export interface Scope { company: string; locked: boolean; companies: string[]; names?: Record<string, string>; shorts?: Record<string, string> }
export const companyName = (id: string) => savedScope()?.names?.[id] || id;
export const companyShort = (id: string) => savedScope()?.shorts?.[id] || companyName(id);
export const sameCompany = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && companyShort(a) === companyShort(b);
export const chosenCompany = () => read<string>(COMPANY_KEY) || ''; // empty: the server picks the person's company
export function chooseCompany(company: string) { write(COMPANY_KEY, company); write(LIST_KEY, null); }
export const savedScope = () => read<Scope>(`${COMPANY_KEY}.scope`);

export async function fetchParcels(): Promise<Parcel[]> {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const asked = chosenCompany();
  const { status, data } = await authed('GET', `/mobile/replacement/bundles?firm=${encodeURIComponent(s.firm)}&company=${encodeURIComponent(asked)}`);
  if (status !== 200) throw new Error(data?.error || `Could not load (${status}).`);
  const rows: Parcel[] = data?.rows || [];
  const company = typeof data?.company === 'string' ? data.company : asked;
  if (company !== asked) write(COMPANY_KEY, company);
  write(`${COMPANY_KEY}.scope`, { company, locked: !!data?.locked, companies: Array.isArray(data?.companies) ? data.companies : [company], names: data?.names && typeof data.names === 'object' ? data.names : {}, shorts: data?.shorts && typeof data.shorts === 'object' ? data.shorts : {} });
  write(LIST_KEY, { user: s.user.id, company, rows });
  return rows;
}
export function savedParcels(): Parcel[] | null {
  const s = getSession(); const saved = read<{ user: string; company?: string; rows: Parcel[] }>(LIST_KEY);
  return s && saved && saved.user === s.user.id && saved.company === chosenCompany() ? saved.rows : null;
}
/** Finds a parcel by the code written on it. The server compares, so the code itself is never sent to the office before that. */
export async function findByCode(code: string): Promise<Parcel[]> {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('GET', `/mobile/replacement/by-code?firm=${encodeURIComponent(s.firm)}&company=${encodeURIComponent(chosenCompany())}&code=${encodeURIComponent(code)}`);
  if (status !== 200) throw new Error(data?.error || `Could not check the code (${status}).`);
  return data?.rows || [];
}
export async function fetchDetail(id: number): Promise<ParcelDetail> {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('GET', `/mobile/replacement/detail?firm=${encodeURIComponent(s.firm)}&company=${encodeURIComponent(chosenCompany())}&id=${id}`);
  if (status !== 200) throw new Error(data?.error || `Could not load (${status}).`);
  return data as ParcelDetail;
}

export interface CentreSpare { spareId: number; name: string; code: string; unitValue: number; fresh: number; used: number; perMonth: number; need: number; runsOutInDays: number | null; short: boolean; out: boolean; suggestGive: number }
export interface Centre {
  id: number; name: string; contact: string; phone: string; address: string; city: string; company: string | null; companyLabel: string;
  visitEveryDays: number; lastVisitAt: number | null; nextVisitAt: number; daysToVisit: number; due: boolean; overdue: boolean;
  lastVisit: { at: number; by: string; usedCollected: number; freshGiven: number; note: string } | null;
  fresh: number; used: number; shortCount: number; spares: CentreSpare[];
}
export interface Visit { id: number; at: number; by: string; note: string; usedCollected: number; freshGiven: number; charged: number; lines: { spareId: number; name: string; usedCollected: number; freshGiven: number }[]; officeShort: { spareId: number; name: string; missing: number }[] }
export async function fetchCentres(): Promise<Centre[]> {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('GET', `/mobile/replacement/centres?firm=${encodeURIComponent(s.firm)}&company=${encodeURIComponent(chosenCompany())}`);
  if (status !== 200) throw new Error(data?.error || `Could not load the centres (${status}).`);
  return data?.centres || [];
}
export async function fetchCentre(id: number): Promise<{ centre: Centre; visits: Visit[]; spares: { id: number; name: string; code: string }[] }> {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('GET', `/mobile/replacement/centre?firm=${encodeURIComponent(s.firm)}&company=${encodeURIComponent(chosenCompany())}&id=${id}`);
  if (status !== 200) throw new Error(data?.error || `Could not load the centre (${status}).`);
  return data;
}
export async function recordVisit(centreId: number, lines: { spareId: number; usedCollected: number; freshGiven: number }[], note: string): Promise<{ ok: boolean; error?: string; charged?: number; officeShort?: Visit['officeShort'] }> {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('POST', '/mobile/replacement/centre-visit', { firm: s.firm, company: chosenCompany(), centreId, lines, note });
  return status === 200 ? { ok: true, charged: data?.charged || 0, officeShort: data?.officeShort || [] } : { ok: false, error: data?.error || `Not saved (${status}).` };
}

export interface PickupParty { key: string; ledger: string; firm: string; town: string; mobile: string; km: number | null; near: 'shop' | 'town' | null; waiting: number }
export interface PartyList { located: boolean; rows: PickupParty[]; waiting: PickupParty[]; total: number; loyalty: { ok: boolean; error?: string } }
export interface LoyaltyLine { id: number; how: 'hand' | 'qr'; qty: number; product: { id: number; name: string; itemCode: string }; writtenOn: string | null; otherBrand?: string | null; inCover: boolean | null; coverEndsOn: string | null; note: string; at: number }
export interface LoyaltyTotal { productId: number; name: string; itemCode: string; qty: number; outOfCover: number; ids: number[] }
export interface LoyaltyWaiting { ok: boolean; key: string; member: { name: string; town: string } | null; units: number; summary: LoyaltyTotal[]; lines: LoyaltyLine[]; lastPickup: { at: number; cn: string; parcel: string; units: number } | null; error?: string }
export async function fetchParties(q: string, lat: number | null, lng: number | null): Promise<PartyList> {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const at = lat != null && lng != null ? `&lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}` : '';
  const { status, data } = await authed('GET', `/mobile/replacement/parties?firm=${encodeURIComponent(s.firm)}&company=${encodeURIComponent(chosenCompany())}&q=${encodeURIComponent(q)}${at}`);
  if (status !== 200) throw new Error(data?.error || `Could not load the parties (${status}).`);
  return data;
}
export async function fetchLoyalty(key: string): Promise<LoyaltyWaiting> {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('GET', `/mobile/replacement/loyalty?firm=${encodeURIComponent(s.firm)}&company=${encodeURIComponent(chosenCompany())}&key=${encodeURIComponent(key)}`);
  if (status !== 200) return { ok: false, key, member: null, units: 0, summary: [], lines: [], lastPickup: null, error: data?.error || `The Loyalty app did not answer (${status}).` };
  return { ok: true, key, member: data?.member ?? null, units: data?.units || 0, summary: data?.summary || [], lines: data?.lines || [], lastPickup: data?.lastPickup ?? null };
}
export async function collectLoyalty(b: { key: string; ids: number[]; cn: string; parcel: string; lat: number | null; lng: number | null }): Promise<{ ok: boolean; error?: string; collected?: number }> {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('POST', '/mobile/replacement/loyalty/collect', { firm: s.firm, company: chosenCompany(), ...b });
  return status === 200 ? { ok: true, collected: data?.collected || 0 } : { ok: false, error: data?.error || `Not marked in the Loyalty app (${status}).` };
}


const newUid = () => (crypto as any).randomUUID?.() || `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
export const uidOf = (p: Parcel) => p.uid || `web-b${p.bundle_id}`;

async function push(items: { entityType: string; uid: string; payload: Record<string, unknown> }[]) {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const body = { firm: s.firm, company: chosenCompany(), items: items.map((i) => ({ idempotencyKey: `replacement:${i.entityType}:${i.uid}`, entityType: i.entityType, payload: i.payload })) };
  const { status, data } = await authed('POST', '/mobile/sync/batch', body);
  if (status !== 200) return { ok: false, error: data?.error || `Not saved (${status}).` };
  const failed = (data?.results || []).find((r: any) => r.status !== 'Synced');
  return failed ? { ok: false, error: failed.error || 'The server did not save that change. Refresh and try again.' } : { ok: true };
}

const parcelPayload = (p: Parcel, change: Partial<Parcel> & { status_note?: string }) => {
  const next = { ...p, ...change };
  return {
    uid: uidOf(p), code: next.code, party_name: next.party_name, party_mobile: next.party_mobile,
    holding_location: next.holding_location, status: next.status, transport_name: next.transport_name, lr_number: next.lr_number,
    location_details: next.location_details, priority: next.priority,
    // Notes with the code taken out must not be saved over the real ones.
    ...(p.code_hidden && change.notes === undefined ? {} : { notes: next.notes }), picked_by_name: next.picked_by_name,
    ...(next.status_note ? { status_note: next.status_note } : {}),
    updated_at: Date.now(),
  };
};

/** A new place moves the status with it, but a partly received or missing parcel stays that way, and 'Other' says nothing about the status. */
const statusAfterMove = (p: Parcel, place: Place): Status => (place === 'OTHER' || p.status === 'PARTIAL' || (p.status === 'MISSING' && statusForPlace(place) !== 'AT_OFFICE') ? p.status : statusForPlace(place));
export const statusForPlace = (place: Place): Status => (
  place === 'WITH_PICKUP' ? 'WITH_PICKUP' : place === 'AT_RETAILER' ? 'AT_RETAILER' : place === 'AT_TRANSPORT' ? 'AT_TRANSPORT'
    : place === 'AT_OFFICE' || place === 'AT_GODOWN' || place === 'AT_HOME' ? 'AT_OFFICE' : 'PACKED');
export function freeCode(taken: Iterable<string>): string {
  const used = new Set([...taken].map(String));
  const free: string[] = [];
  for (let n = 1000; n <= 9999; n++) if (!used.has(String(n))) free.push(String(n));
  const pool = free.length ? free : ['1000'];
  return pool[Math.floor(Math.random() * pool.length)];
}

export interface NewParcel {
  party_name: string; party_mobile: string; extra_parties: { name: string; mobile: string }[]; area: string;
  holding_location: Place; transport_name: string; lr_number: string; location_details: string; urgent: boolean; notes: string;
  items: { name: string; qty: number; remark?: string }[];
  party_ledger?: string;
}
export async function createParcel(n: NewParcel, me: Session['user'], takenCodes: Iterable<string>): Promise<{ ok: boolean; error?: string; code?: string }> {
  const taken = new Set([...takenCodes].map(String));
  let last: { ok: boolean; error?: string } = { ok: false, error: 'Not saved.' };
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = freeCode(taken);
    const uid = newUid();
    const now = Date.now();
    const extra = n.extra_parties.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), mobile: p.mobile.trim() }));
    last = await push([
      { entityType: 'replacement_bundle', uid, payload: { uid, code, ...(n.party_ledger ? { party_ledger: n.party_ledger } : {}), party_name: n.party_name.trim(), party_mobile: n.party_mobile.trim(), extra_parties: extra.length ? JSON.stringify(extra) : '', area: n.area.trim(), holding_location: n.holding_location, status: statusForPlace(n.holding_location), transport_name: n.transport_name.trim(), lr_number: n.lr_number.trim(), location_details: n.location_details.trim(), priority: n.urgent ? 'URGENT' : 'NORMAL', notes: n.notes.trim(), picked_by_name: me.name, picked_by_uid: me.id, picked_at: now, updated_at: now } },
      ...n.items.filter((i) => i.name.trim()).map((i) => { const iu = newUid(); return { entityType: 'replacement_bundle_item', uid: iu, payload: { uid: iu, bundle_uid: uid, item_name: i.name.trim(), quantity: i.qty || 1, remark: (i.remark || '').trim(), updated_at: now } }; }),
    ]);
    if (last.ok) return { ok: true, code };
    if (!/unique|already|code/i.test(last.error || '')) return last;
    taken.add(code);
  }
  return last;
}
export async function moveTo(p: Parcel, place: Place, details: string, note: string, transport: string, lr: string, me: Session['user']) {
  const now = Date.now();
  const change: Partial<Parcel> = { holding_location: place, status: statusAfterMove(p, place), location_details: details.trim(), transport_name: transport.trim() || p.transport_name, lr_number: lr.trim() || p.lr_number };
  const items: { entityType: string; uid: string; payload: Record<string, unknown> }[] = [{ entityType: 'replacement_bundle', uid: uidOf(p), payload: parcelPayload(p, change) }];
  if (details.trim() || note.trim()) {
    const mu = newUid();
    items.push({ entityType: 'replacement_movement', uid: mu, payload: { uid: mu, bundle_uid: uidOf(p), from_location: p.holding_location, to_location: place, details: details.trim(), note: note.trim(), by_name: me.name, updated_at: now } });
  }
  return push(items);
}


export interface Staff { id: string; email: string; name: string; mobile: string | null; role: string; status: string; replacementRole: string | null; replacementCompany?: string | null; companies?: string[]; mayReset?: boolean; lastLoginAt: string | null }
export async function listStaff(): Promise<Staff[]> {
  const { status, data } = await authed('GET', '/iam/users');
  if (status !== 200) throw new Error(data?.error || `Could not load staff (${status}).`);
  return data?.users || [];
}
export async function createStaff(b: { userId: string; password: string; name: string; mobile: string; role: 'ADMIN' | 'PICKUP' | 'OFFICE' | 'VIEWER' }) {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('POST', '/iam/users', { ...b, firm: s.firm, replacementRole: b.role, replacementCompany: chosenCompany() });
  return status === 201 || status === 200 ? { ok: true } : { ok: false, error: data?.error || `Not created (${status}).` };
}
export async function resetStaffPassword(id: string, newPassword: string) {
  const s = getSession(); if (!s) throw new SignedOut('Please sign in.');
  const { status, data } = await authed('POST', `/iam/users/${encodeURIComponent(id)}/reset-password`, { newPassword, firm: s.firm });
  return status === 200 ? { ok: true } : { ok: false, error: data?.error || `Not changed (${status}).` };
}
export const moveParcel = (p: Parcel, change: Partial<Parcel> & { status_note?: string }) => push([{ entityType: 'replacement_bundle', uid: uidOf(p), payload: parcelPayload(p, change) }]);
export async function addItems(p: Parcel, items: { name: string; qty: number; remark?: string }[]) {
  const now = Date.now();
  return push([
    ...items.filter((i) => i.name.trim()).map((i) => { const iu = newUid(); return { entityType: 'replacement_bundle_item', uid: iu, payload: { uid: iu, bundle_uid: uidOf(p), item_name: i.name.trim(), quantity: i.qty || 1, remark: (i.remark || '').trim(), updated_at: now } }; }),
  ]);
}
export async function addNote(p: Parcel, note: string, nextAt: number | null, me: Session['user']) {
  const fu = newUid(); const now = Date.now();
  return push([
    { entityType: 'replacement_follow_up', uid: fu, payload: { uid: fu, bundle_uid: uidOf(p), note: note.trim(), next_at: nextAt, by_name: me.name, updated_at: now } },
  ]);
}
