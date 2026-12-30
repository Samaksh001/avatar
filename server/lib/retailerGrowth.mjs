import fs from 'node:fs';
import path from 'node:path';
import { openMetaDb } from './metaDbRuntime.mjs';
import { PHOTO_DIR } from './retailerPhotos.mjs';

const nowIso = () => new Date().toISOString();
let ready = false;
function db() {
  const d = openMetaDb();
  if (!ready) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS retailer_promos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        firm TEXT,
        kind TEXT NOT NULL DEFAULT 'product',
        title TEXT NOT NULL,
        body TEXT,
        family TEXT,
        item_name TEXT,
        image TEXT,
        link TEXT,
        sort INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        starts_on TEXT,
        ends_on TEXT,
        created_by TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS retailer_shop_profiles (
        account_id INTEGER PRIMARY KEY,
        data TEXT NOT NULL,
        consent_at TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS retailer_searches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        firm TEXT,
        query TEXT NOT NULL,
        results INTEGER NOT NULL,
        where_from TEXT,
        at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_retailer_searches_at ON retailer_searches(at);
    `);
    ready = true;
  }
  return d;
}

const clean = (s, n) => String(s ?? '').trim().slice(0, n);
export function listPromos({ firm, all = false } = {}) {
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const rows = db().prepare('SELECT * FROM retailer_promos ORDER BY sort ASC, id DESC').all();
  if (all) return rows;
  return rows.filter((r) => r.active && (!r.firm || r.firm === firm) && (!r.starts_on || r.starts_on <= today) && (!r.ends_on || r.ends_on >= today))
    .map((r) => ({ id: r.id, kind: r.kind, title: r.title, body: r.body, family: r.family, item: r.item_name, image: r.image, link: r.link }));
}
export function savePromo(p = {}, by) {
  const title = clean(p.title, 80);
  if (!title) return { ok: false, error: 'Give it a title.' };
  const link = clean(p.link, 200);
  if (link && !/^\/r(\/|$)/.test(link)) return { ok: false, error: 'A link must be a page of the retailer app (/r/...).' };
  const image = clean(p.image, 300);
  if (image && !/^(\/rp\/|https:\/\/)/.test(image)) return { ok: false, error: 'Picture: pick a product picture or paste an https:// link.' };
  const row = {
    firm: clean(p.firm, 80) || null, kind: ['product', 'offer', 'news'].includes(p.kind) ? p.kind : 'product', title, body: clean(p.body, 400) || null,
    family: clean(p.family, 60) || null, item_name: clean(p.item, 200) || null, image: image || null, link: link || null,
    sort: Number(p.sort) || 0, active: p.active === false ? 0 : 1,
    starts_on: /^\d{4}-\d{2}-\d{2}$/.test(p.startsOn || '') ? p.startsOn : null, ends_on: /^\d{4}-\d{2}-\d{2}$/.test(p.endsOn || '') ? p.endsOn : null,
  };
  const d = db();
  if (p.id) {
    d.prepare('UPDATE retailer_promos SET firm=@firm, kind=@kind, title=@title, body=@body, family=@family, item_name=@item_name, image=@image, link=@link, sort=@sort, active=@active, starts_on=@starts_on, ends_on=@ends_on WHERE id=@id').run({ ...row, id: Number(p.id) });
    return { ok: true, id: Number(p.id) };
  }
  const r = d.prepare('INSERT INTO retailer_promos (firm, kind, title, body, family, item_name, image, link, sort, active, starts_on, ends_on, created_by, created_at) VALUES (@firm, @kind, @title, @body, @family, @item_name, @image, @link, @sort, @active, @starts_on, @ends_on, @by, @at)')
    .run({ ...row, by: by || null, at: nowIso() });
  return { ok: true, id: Number(r.lastInsertRowid) };
}
export function deletePromo(id) { db().prepare('DELETE FROM retailer_promos WHERE id=?').run(Number(id)); return { ok: true }; }

export const PROFILE_FIELDS = [
  'ownerName', 'contactName', 'whatsapp', 'email', 'birthday', 'anniversary', 'shopType', 'shopSize', 'staff', 'yearsInBusiness',
  'customers', 'sells', 'brands', 'monthlyPurchase', 'electricians', 'interests', 'language', 'bestTime', 'lat', 'lng', 'locationAt', 'notes',
];
export function getProfile(accountId) {
  const r = db().prepare('SELECT data, consent_at, updated_at FROM retailer_shop_profiles WHERE account_id=?').get(Number(accountId));
  if (!r) return { profile: {}, consentAt: null, updatedAt: null, complete: 0 };
  let data = {}; try { data = JSON.parse(r.data); } catch {  }
  const filled = PROFILE_FIELDS.filter((f) => !['lat', 'lng', 'locationAt', 'notes'].includes(f) && data[f] != null && String(data[f]).trim() !== '' && !(Array.isArray(data[f]) && !data[f].length)).length;
  return { profile: data, consentAt: r.consent_at, updatedAt: r.updated_at, complete: Math.round((filled / (PROFILE_FIELDS.length - 4)) * 100) };
}
export function saveProfile(accountId, body = {}) {
  if (!body.consent) return { ok: false, error: 'Please tick that you agree to share these details with Avatar.' };
  const cur = getProfile(accountId).profile;
  const next = { ...cur };
  for (const f of PROFILE_FIELDS) {
    if (!(f in (body.profile || {}))) continue;
    const v = body.profile[f];
    if (Array.isArray(v)) next[f] = v.map((x) => clean(x, 60)).filter(Boolean).slice(0, 30);
    else if (f === 'lat' || f === 'lng') next[f] = Number.isFinite(Number(v)) ? Math.round(Number(v) * 1e6) / 1e6 : null;
    else next[f] = clean(v, 300);
  }
  const typed = (f) => (f in (body.profile || {}) && next[f] !== cur[f] ? String(next[f] || '').trim() : '');
  if (typed('whatsapp') && !/^(?:\+?91|0)?[6-9]\d{9}$/.test(typed('whatsapp').replace(/[\s-]/g, ''))) return { ok: false, error: 'The WhatsApp number needs 10 digits.' };
  if (typed('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed('email'))) return { ok: false, error: 'The email looks wrong. It looks like name@gmail.com.' };
  for (const f of ['birthday', 'anniversary']) if (/^\d{4}-\d{2}-\d{2}$/.test(typed(f)) && typed(f) > nowIso().slice(0, 10)) return { ok: false, error: `The ${f} cannot be in the future.` };
  const at = nowIso();
  db().prepare('INSERT INTO retailer_shop_profiles (account_id, data, consent_at, updated_at) VALUES (?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET data=excluded.data, consent_at=coalesce(retailer_shop_profiles.consent_at, excluded.consent_at), updated_at=excluded.updated_at')
    .run(Number(accountId), JSON.stringify(next), at, at);
  return { ok: true, ...getProfile(accountId) };
}
export function allProfiles() {
  return db().prepare('SELECT account_id, data, consent_at, updated_at FROM retailer_shop_profiles').all().map((r) => {
    let data = {}; try { data = JSON.parse(r.data); } catch {  }
    return { accountId: r.account_id, profile: data, consentAt: r.consent_at, updatedAt: r.updated_at };
  });
}

export function logSearch(acc, { query, results, from } = {}) {
  const q = clean(query, 80).toLowerCase();
  if (q.length < 2) return { ok: true };
  const d = db();
  const recent = d.prepare("SELECT id FROM retailer_searches WHERE account_id=? AND query=? AND at > ?").get(acc.id, q, new Date(Date.now() - 3600_000).toISOString());
  if (recent) d.prepare('UPDATE retailer_searches SET results=?, at=? WHERE id=?').run(Math.max(0, Number(results) || 0), nowIso(), recent.id);
  else d.prepare('INSERT INTO retailer_searches (account_id, firm, query, results, where_from, at) VALUES (?,?,?,?,?,?)').run(acc.id, acc.firm, q, Math.max(0, Number(results) || 0), clean(from, 20) || null, nowIso());
  return { ok: true };
}
export function searchDemand(days = 30) {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const rows = db().prepare(`SELECT query, count(*) times, count(DISTINCT account_id) shops, min(results) minResults, max(at) last
    FROM retailer_searches WHERE at >= ? GROUP BY query ORDER BY times DESC LIMIT 300`).all(since);
  return { top: rows.slice(0, 100), notFound: rows.filter((r) => r.minResults === 0).slice(0, 100) };
}

const LEARN = path.join(PHOTO_DIR, 'retailer-learn.json');
let learn = { mtime: -1, body: null };
export function learnPack() {
  let mtime = 0;
  try { mtime = fs.statSync(LEARN).mtimeMs; } catch { return null; }
  if (mtime !== learn.mtime) {
    try { learn = { mtime, body: JSON.parse(fs.readFileSync(LEARN, 'utf8')) }; } catch { learn = { mtime, body: null }; }
  }
  return learn.body;
}
export function familyOfItem(name) {
  const p = learnPack();
  const code = (String(name || '').match(/^\s*(\d{5})\b/) || [])[1];
  return (p && code && p.codeFamily?.[code]) || null;
}
export function seriesOfItem(name) {
  const p = learnPack();
  const code = (String(name || '').match(/^\s*(\d{5})\b/) || [])[1];
  return (p && code && p.codeSeries?.[code]) || null;
}
export function searchAnswers(text, limit = 6) {
  const p = learnPack();
  if (!p) return [];
  const words = String(text || '').toLowerCase().replace(/[^a-z0-9ऀ-ॿ ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2);
  if (!words.length) return [];
  return p.answers.map((a) => {
    const hay = `${a.q} ${a.k} ${a.a}`.toLowerCase();
    const q = a.q.toLowerCase();
    const score = words.reduce((s, w) => s + (q.includes(w) ? 3 : hay.includes(w) ? 1 : 0), 0);
    return { a, score };
  }).filter((x) => x.score > 0).sort((x, y) => y.score - x.score).slice(0, limit).map((x) => x.a);
}
