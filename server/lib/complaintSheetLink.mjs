import { createHash } from 'node:crypto';
import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import { readComplaintWorkbook, saveComplaintHistory, historyInfo } from './productHealthStore.mjs';

const MAX_BYTES = 20 * 1024 * 1024;
const TIMEOUT_MS = 60_000;
export const SHARE_HINT = 'Google would not give the file, so it is not shared yet. In Google Drive open the sheet, press Share, set General access to "Anyone with the link" (Viewer), then save the link again.';

const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const okHost = (h) => h === 'docs.google.com' || h === 'drive.google.com' || h === 'drive.usercontent.google.com' || /^[a-z0-9-]+\.googleusercontent\.com$/.test(h);

let cached;
function ensureSchema(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS service_sheet_links (
    firm TEXT PRIMARY KEY, url TEXT NOT NULL, set_by TEXT, set_at TEXT NOT NULL,
    last_try TEXT, last_ok TEXT, last_hash TEXT, last_rows INTEGER, last_error TEXT)`);
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }

export function downloadUrls(link) {
  let u;
  try { u = new URL(String(link || '').trim()); } catch { throw bad('That is not a link. Paste the Google Sheets or Google Drive link of the complaint sheet.'); }
  if (u.protocol !== 'https:' || !(u.hostname === 'docs.google.com' || u.hostname === 'drive.google.com')) throw bad('Only a Google Sheets or Google Drive link can be used (docs.google.com or drive.google.com).');
  const fromPath = u.pathname.match(/\/(?:spreadsheets|file)\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/);
  const q = u.searchParams.get('id') || '';
  const id = fromPath ? fromPath[1] : /^[A-Za-z0-9_-]{20,}$/.test(q) ? q : null;
  if (!id) throw bad('The file could not be found in that link. Open the sheet, press Share, and copy the link.');
  const sheet = `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`;
  const drive = `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
  return { id, urls: u.pathname.startsWith('/spreadsheets/') ? [sheet, drive] : [drive, sheet] };
}

export async function fetchBytes(start, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS, maxBytes = MAX_BYTES } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = start;
  for (let hop = 0; hop < 6; hop++) {
    const u = new URL(url);
    if (u.hostname === 'accounts.google.com') throw bad(SHARE_HINT);
    if (u.protocol !== 'https:' || !okHost(u.hostname)) throw bad(`The link led to ${u.hostname}, which is not Google, so nothing was read.`);
    const res = await fetchImpl(url, { redirect: 'manual', signal, headers: { 'user-agent': 'Mozilla/5.0 (complaint sheet reader)' } });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw bad('Google sent a redirect with no address.');
      url = new URL(loc, url).toString();
      continue;
    }
    if ([401, 403, 404].includes(res.status)) throw bad(SHARE_HINT);
    if (!res.ok) throw bad(`Google answered ${res.status}; it will be tried again.`, 502);
    if (Number(res.headers.get('content-length') || 0) > maxBytes) throw bad(`The sheet is over ${Math.round(maxBytes / 1048576)} MB.`);
    const chunks = []; let n = 0;
    for await (const c of res.body) {
      n += c.length;
      if (n > maxBytes) throw bad(`The sheet is over ${Math.round(maxBytes / 1048576)} MB.`);
      chunks.push(Buffer.from(c));
    }
    return Buffer.concat(chunks);
  }
  throw bad('Too many redirects from Google.');
}

const isXlsx = (b) => b?.length > 4 && b[0] === 0x50 && b[1] === 0x4b; 

export function getLink(firm) { return db().prepare('SELECT * FROM service_sheet_links WHERE firm=?').get(firm) || null; }
export function allLinks() { return db().prepare('SELECT * FROM service_sheet_links ORDER BY firm').all(); }
export function saveLink({ firm, url, author = '' }) {
  if (!firm) throw bad('A firm is required.');
  downloadUrls(url); 
  db().prepare(`INSERT INTO service_sheet_links (firm,url,set_by,set_at) VALUES (?,?,?,?)
    ON CONFLICT(firm) DO UPDATE SET url=excluded.url, set_by=excluded.set_by, set_at=excluded.set_at, last_hash=NULL, last_error=NULL`).run(firm, String(url).trim(), author, new Date().toISOString());
  return getLink(firm);
}
export function removeLink(firm) { db().prepare('DELETE FROM service_sheet_links WHERE firm=?').run(firm); return { ok: true }; }
function setStatus(firm, o) {
  const keys = Object.keys(o);
  db().prepare(`UPDATE service_sheet_links SET ${keys.map((k) => `${k}=?`).join(',')} WHERE firm=?`).run(...keys.map((k) => o[k]), firm);
}

export async function syncSheetLink(firm, { force = false, author = 'Google link', fetchImpl } = {}) {
  const link = getLink(firm);
  if (!link) throw bad('No Google link is saved for the complaint sheet.');
  const at = new Date().toISOString();
  try {
    const { urls } = downloadUrls(link.url);
    let bytes = null; let lastErr = null;
    for (const u of urls) {
      try { const b = await fetchBytes(u, { fetchImpl }); if (isXlsx(b)) { bytes = b; break; } lastErr = bad(SHARE_HINT); } catch (e) { lastErr = e; }
    }
    if (!bytes) throw lastErr || bad(SHARE_HINT);
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (!force && hash === link.last_hash) { setStatus(firm, { last_try: at, last_error: null }); return { ok: true, unchanged: true, rows: link.last_rows }; }
    const best = await readComplaintWorkbook(bytes);
    const had = historyInfo(firm).n || 0;
    if (had >= 50 && best.rows.length < had / 2) throw bad(`The sheet now has ${best.rows.length} complaints against ${had} loaded before, so it looks cut short. The old copy is kept; upload the sheet by hand if it is right.`, 409);
    const r = saveComplaintHistory({ firm, best, filename: `Google link (${best.name} tab)`, author });
    setStatus(firm, { last_try: at, last_ok: at, last_hash: hash, last_rows: r.imported, last_error: null });
    return { ...r, fromLink: true };
  } catch (e) {
    setStatus(firm, { last_try: at, last_error: String(e.message || e) });
    throw e;
  }
}

export function linkStatus(firm) {
  const l = getLink(firm);
  return l ? { url: l.url, setBy: l.set_by, setAt: l.set_at, lastTry: l.last_try, lastOk: l.last_ok, lastRows: l.last_rows, lastError: l.last_error } : null;
}

let timer = null; let busy = false; const lastLogged = new Map();
export function startSheetLinkWatcher({ log = console } = {}) {
  const minutes = process.env.AVATAR_SHEET_LINK_MINUTES == null ? 30 : Number(process.env.AVATAR_SHEET_LINK_MINUTES);
  if (timer || !(minutes > 0)) return;
  const tick = async () => {
    if (busy) return; busy = true;
    try {
      let links = [];
      try { links = allLinks(); } catch (e) { log.warn(`  Complaint sheet links not read: ${e.message}`); }
      for (const l of links) {
        try {
          const r = await syncSheetLink(l.firm);
          if (!r.unchanged) log.log(`  Complaint sheet loaded from its Google link for ${l.firm}: ${r.imported} complaints (${r.replaced} before)`);
          lastLogged.delete(l.firm);
        } catch (e) {
          if (lastLogged.get(l.firm) !== e.message) log.warn(`  Complaint sheet Google link failed for ${l.firm}: ${e.message}`);
          lastLogged.set(l.firm, e.message);
        }
      }
    } finally { busy = false; }
  };
  setTimeout(tick, 3 * 60_000).unref?.();
  timer = setInterval(tick, minutes * 60_000); timer.unref?.();
}
