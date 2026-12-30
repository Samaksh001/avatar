import { scanConfig } from './scanBridge.mjs';
import { normName } from './util.mjs';
import { firmTag } from './companyProfile.mjs';
import { shopKey } from './warehouseRuntime.mjs';

const clean = (s) => String(s ?? '').trim();
// The two demo companies have fixed ids in the phone app. Every other company is known by its firm key.
const keyOf = (company) => (/^alphademo2$/i.test(company) ? 'Alpha' : /^betademo2$/i.test(company) ? 'BETA' : firmTag(company));

export function booksFor(companies, currentNames, company) {
  const wanted = keyOf(clean(company));
  if (!wanted) return [];
  const current = new Set(currentNames || []);
  const mine = (companies || []).map((c) => (typeof c === 'string' ? { key: c, name: c } : { key: c?.key || c?.name, name: c?.name || c?.key }))
    .filter((c) => c.key && current.has(c.name) && firmTag(c.name) === wanted);
  const real = mine.filter((c) => !/\btesting\b/i.test(c.name));
  return real.length ? real : mine;
}

export function keyInBooks(key, books) {
  const k = clean(key); const i = k.indexOf('|');
  if (i <= 0 || i === k.length - 1) return false;
  const firm = k.slice(0, i);
  return books.some((b) => b.name === firm);
}

export function km(lat1, lng1, lat2, lng2) {
  const R = 6371, rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
const okCoord = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

export function partiesOf(books, { gps = new Map(), townOf = () => ({}) } = {}) {
  const out = [];
  for (const b of books) {
    for (const l of b.warehouse?.ledgersArr || []) {
      if (!l?.isCustomer || l.isSupplier || !clean(l.name)) continue;
      const t = (() => { try { return townOf(l, b.name) || {}; } catch { return {}; } })();
      const own = gps.get(normName(l.name));
      const at = own && okCoord(own.lat, own.lng) ? { lat: own.lat, lng: own.lng, from: 'shop' }
        : okCoord(Number(t.lat), Number(t.lng)) ? { lat: Number(t.lat), lng: Number(t.lng), from: 'town' } : null;
      out.push({ key: `${b.name}|${l.name}`, ledger: l.name, firm: b.name, salesman: clean(l.salesmen), directLedgerGroup: clean(l.directLedgerGroup), town: clean(t.town), mobile: clean(l.mobile || l.phone).replace(/[^\d+ ]/g, '').slice(0, 20), at });
    }
  }
  return out;
}

export function rankParties(all, { q = '', lat = null, lng = null, waiting = new Map(), limit = 40 } = {}) {
  const here = okCoord(Number(lat), Number(lng)) ? [Number(lat), Number(lng)] : null;
  const words = normName(q).split(' ').filter(Boolean);
  const digits = String(q || '').replace(/\D/g, '');
  const view = (p) => {
    const d = here && p.at ? km(here[0], here[1], p.at.lat, p.at.lng) : null;
    return { key: p.key, ledger: p.ledger, firm: p.firm, town: p.town, mobile: p.mobile, km: d == null ? null : Math.round(d * 10) / 10, near: p.at ? p.at.from : null, waiting: waiting.get(p.key) || 0 };
  };
  const byPlace = (a, b) => (a.km == null) - (b.km == null) || (a.km ?? 0) - (b.km ?? 0) || a.ledger.localeCompare(b.ledger);
  const hit = (p) => {
    if (!words.length && !digits) return true;
    const hay = normName(`${p.ledger} ${p.town}`);
    if (words.length && words.every((w) => hay.includes(w))) return true;
    return digits.length >= 4 && p.mobile.replace(/\D/g, '').includes(digits);
  };
  const rows = all.filter(hit).map(view);
  const starts = (r) => (words.length && normName(r.ledger).startsWith(words[0]) ? 0 : 1);
  rows.sort((a, b) => (words.length ? starts(a) - starts(b) : 0) || byPlace(a, b));
  const waitingRows = all.filter((p) => waiting.get(p.key)).map(view).sort(byPlace);
  return { located: !!here, rows: rows.slice(0, limit), waiting: waitingRows.slice(0, 30), total: rows.length };
}

const partyCache = new Map();
export async function loadParties(deps, company, { now = Date.now() } = {}) {
  const hit = partyCache.get(company);
  if (hit && now - hit.at < 10 * 60e3) return { ok: true, parties: hit.parties, books: hit.books };
  if (!deps?.listCompanies || !deps?.getWarehouse || !deps?.isCompanyLoaded) return { ok: false, error: 'The Tally books are not loaded on this server.', parties: [], books: [] };
  const { combinedCompanyNames } = await import('./companySuccession.mjs');
  let current = [];
  try { current = combinedCompanyNames(); } catch { current = []; }
  const books = booksFor(deps.listCompanies()?.companies || [], current, company);
  const loaded = books.filter((b) => deps.isCompanyLoaded(b.key));
  for (const b of books.filter((x) => !loaded.includes(x))) { try { deps.loadCompanyInBackground?.(b.key)?.catch?.(() => {}); } catch {  } }
  const loading = loaded.length < books.length;
  if (!loaded.length) return { ok: false, loading, error: books.length ? 'The Tally books are still loading. Try again in a minute.' : 'No Tally books for this company.', parties: [], books };
  const [{ loadLocationMaster }, { resolveShopTown }, geo] = await Promise.all([
    import('./geoMarket/locationMaster.mjs'), import('./townOfShop.mjs'), import('./geoMarket/geoStore.mjs'),
  ]);
  let aliases = []; let overrides = new Map();
  try { aliases = geo.loadAliases(); } catch {  }
  try { overrides = geo.loadOverridesByFirm(); } catch {  }
  const master = loadLocationMaster(aliases);
  const gps = new Map();
  try {
    const { getProfilesBulk } = await import('./retailerStore.mjs');
    for (const p of getProfilesBulk(null).values()) {
      const lat = Number(p.gps_latitude), lng = Number(p.gps_longitude);
      if (p.gps_latitude != null && okCoord(lat, lng)) gps.set(shopKey(p.firm)(p.ledger_name), { lat, lng });
    }
  } catch {  }
  const withWh = loaded.map((b) => ({ ...b, warehouse: deps.getWarehouse(b.key) })).filter((b) => b.warehouse);
  const townOf = (l, firm) => {
    const wh = withWh.find((b) => b.name === firm)?.warehouse;
    const r = resolveShopTown(l, master, overrides.get?.(wh?.firm || wh?.name || firm)?.get?.(normName(l.name)));
    return { town: r.city || r.district || '', lat: r.lat, lng: r.lng };
  };
  const parties = partiesOf(withWh, { gps, townOf });
  if (!loading) partyCache.set(company, { at: now, parties, books: loaded });
  return { ok: true, loading, parties, books: loaded };
}

async function scanCall(method, path, body, cfg = scanConfig(), timeoutMs = 8000) {
  if (!cfg.secret || !cfg.url) return { ok: false, status: 503, error: 'The Loyalty app is not linked on this server.' };
  let res;
  try {
    res = await fetch(`${cfg.call || cfg.url}${path}`, {
      method,
      headers: { 'X-Scan-Secret': cfg.secret, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return { ok: false, status: 502, error: 'The Loyalty app did not answer. Try again.' };
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok || !data?.ok) return { ok: false, status: res.status === 400 ? 400 : 502, error: data?.error || `The Loyalty app said ${res.status}.` };
  return data;
}

let counts = { at: 0, map: null };
export async function waitingCounts({ now = Date.now(), cfg } = {}) {
  if (counts.map && now - counts.at < 60e3) return { ok: true, map: counts.map };
  const r = await scanCall('GET', '/api/bridge/replacements', undefined, cfg);
  if (!r.ok) return { ok: false, error: r.error, map: counts.map || new Map() };
  counts = { at: now, map: new Map((r.shops || []).map((s) => [String(s.key), Number(s.units) || 0])) };
  return { ok: true, map: counts.map };
}
export const forgetCounts = () => { counts = { at: 0, map: null }; };

export const waitingFor = (key, cfg) => scanCall('GET', `/api/bridge/replacements/shop?key=${encodeURIComponent(clean(key))}`, undefined, cfg);

export async function collect({ key, ids, cn, parcel = '', by = '', lat = null, lng = null }, cfg) {
  const cnNo = clean(cn).slice(0, 40);
  if (!cnNo) return { ok: false, status: 400, error: 'Type the CN number.' };
  const list = (Array.isArray(ids) ? ids : []).map((x) => Math.round(Number(x))).filter((x) => x > 0).slice(0, 500);
  if (!list.length) return { ok: false, status: 400, error: 'Nothing to collect.' };
  const r = await scanCall('POST', '/api/bridge/replacements/collect', { key: clean(key), ids: list, cn: cnNo, parcel: clean(parcel).slice(0, 40), by: clean(by).slice(0, 60), lat, lng }, cfg);
  if (r.ok) forgetCounts();
  return r;
}
