import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { open, DATA_DIR, sqlNow, audit, assignGroups } from './db.mjs';
import { leadCode, commonName, refreshNames } from './names.mjs';
import { forgetMap } from './looks.mjs';
import { fill, setBrand } from './brand.mjs';

const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const last = { at: null, ok: null, error: null, products: 0, shops: 0, tally: null };
export const bridgeStatus = () => ({ ...last, configured: !!(process.env.AVATAR_URL && process.env.SCAN_BRIDGE_SECRET) });

async function get(p) {
  const r = await fetch(process.env.AVATAR_URL.replace(/\/$/, '') + p, { headers: { 'X-Scan-Secret': process.env.SCAN_BRIDGE_SECRET }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw Object.assign(new Error(`${p}: %APP% answered ${r.status}`), { status: r.status });
  return r;
}

const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
export function upsertTallyItems(d, rows) {
  const byCode = d.prepare("SELECT * FROM products WHERE item_code<>'' AND lower(trim(item_code))=? ORDER BY bi_id IS NULL, id LIMIT 1");
  const byKey = d.prepare('SELECT * FROM products WHERE tally_key=? ORDER BY id LIMIT 1');
  // the shown name is built ("Panel 12W Round"), so the Price Book's and Tally's own names are matched too
  const byName = d.prepare('SELECT * FROM products WHERE lower(trim(name))=@n OR lower(trim(short_name))=@n OR lower(trim(tally_name))=@n ORDER BY bi_id IS NULL, id LIMIT 1');
  const add = d.prepare(`INSERT INTO products(name, tally_name, item_code, category, unit, rlp, active, needs_review, tally_key, tally_group, tally_seen_at, updated_at)
    VALUES (@name, @name, @code, @group, @unit, @rlp, 0, 1, @key, @group, datetime('now'), datetime('now'))`);
  // a hand-made product found by its name keeps that name as its short name
  const link = d.prepare(`UPDATE products SET tally_key=@key, tally_group=@group, tally_seen_at=datetime('now'),
      short_name=CASE WHEN short_name='' AND bi_id IS NULL THEN name ELSE short_name END,
      item_code=CASE WHEN item_code='' THEN @code ELSE item_code END,
      unit=CASE WHEN unit='' THEN @unit ELSE unit END,
      rlp=COALESCE(rlp, @rlp) WHERE id=@id`);
  // a Tally-only product (not from the Price Book, still waiting for the admin) follows Tally fully
  const follow = d.prepare(`UPDATE products SET item_code=@code, category=@group, unit=@unit, rlp=@rlp, tally_group=@group,
      tally_seen_at=datetime('now'), updated_at=datetime('now') WHERE id=@id`);
  const out = { seen: 0, matched: 0, added: 0, skipped: 0 };
  // Tally keeps one stock item per colour under one code: the first one links, all give the name.
  const seen = new Map();
  const setName = d.prepare('UPDATE products SET tally_name=? WHERE id=?');
  d.transaction(() => {
    for (const r of rows || []) {
      const name = String(r?.name ?? '').trim().slice(0, 120), key = String(r?.key ?? '').trim().slice(0, 200);
      if (!name || !key) { out.skipped++; continue; }
      out.seen++;
      const v = { key, name, code: (String(r.code ?? '').trim() || leadCode(name)).slice(0, 30), group: String(r.group || r.root || '').trim().slice(0, 60), unit: String(r.unit ?? '').trim().slice(0, 20), rlp: Number.isFinite(+r.rlp) && +r.rlp > 0 ? +r.rlp : null };
      const p = (v.code && byCode.get(norm(v.code))) || byKey.get(key) || byName.get({ n: norm(name) });
      if (!p) { seen.set(Number(add.run(v).lastInsertRowid), [name]); out.added++; continue; }
      out.matched++;
      if (seen.has(p.id)) { seen.get(p.id).push(name); continue; }
      seen.set(p.id, [name]);
      if (p.bi_id == null && p.needs_review) follow.run({ ...v, id: p.id, code: v.code || p.item_code, unit: v.unit || p.unit, rlp: v.rlp ?? p.rlp });
      link.run({ ...v, id: p.id });
    }
    for (const [id, names] of seen) setName.run(commonName(names), id);
  })();
  if (out.added) assignGroups(d);
  refreshNames(d); forgetMap();
  return out;
}

let tallyRetry = null;
export async function syncTallyItems(d = open(), { retryMs = 5 * 60 * 1000 } = {}) {
  if (!process.env.AVATAR_URL || !process.env.SCAN_BRIDGE_SECRET) return { ok: false, error: 'The link with %APP% is not set up.' };
  try {
    const j = await (await get('/api/scan-bridge/stock-items')).json();
    if (!j || j.ok === false || !Array.isArray(j.rows)) throw new Error('stock-items: no rows came');
    const r = upsertTallyItems(d, j.rows);
    last.tally = { at: new Date().toISOString(), ok: true, ...r, companies: Array.isArray(j.companies) ? j.companies.length : null };
    if (r.added) audit('bridge', 'Tally items', { ...r });
    return { ok: true, ...r };
  } catch (e) {
    const loading = e.status === 503;
    last.tally = { at: new Date().toISOString(), ok: false, error: loading ? '%APP% is still loading the books. Trying again soon.' : e.message };
    if (loading && retryMs > 0 && !tallyRetry) { tallyRetry = setTimeout(() => { tallyRetry = null; syncTallyItems(d, { retryMs }); }, retryMs); tallyRetry.unref?.(); }
    return { ok: false, retry: loading, error: last.tally.error };
  }
}

export function upsertProducts(d, rows) {
  // The Price Book name is shop shorthand ("12W"): kept as short_name; the name shown is built (lib/names.mjs).
  const up = d.prepare(`INSERT INTO products(bi_id, item_code, name, short_name, category, section, unit, rlp, updated_at)
    VALUES (@id, @code, @name, @name, @sheet, @section, @unit, @rlp, datetime('now'))
    ON CONFLICT(bi_id) DO UPDATE SET item_code=excluded.item_code, short_name=excluded.short_name, category=excluded.category,
      section=excluded.section, unit=excluded.unit, rlp=excluded.rlp, updated_at=excluded.updated_at`);
  const hasMerges = !!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_merges'").get();
  const merged = hasMerges ? d.prepare('SELECT p.* FROM product_merges m JOIN products p ON p.id=m.product_id WHERE m.bi_id=?') : null;
  const byBi = d.prepare('SELECT id FROM products WHERE bi_id=?');
  const byCode = d.prepare("SELECT * FROM products WHERE trim(item_code)<>'' AND lower(trim(item_code))=? ORDER BY bi_id IS NULL, id LIMIT 1");
  const claim = d.prepare('UPDATE products SET bi_id=? WHERE id=? AND bi_id IS NULL');
  const fill = d.prepare(`UPDATE products SET rlp=COALESCE(rlp, @rlp), unit=CASE WHEN unit='' THEN @unit ELSE unit END,
      section=CASE WHEN section='' THEN @section ELSE section END, category=CASE WHEN category='' THEN @sheet ELSE category END,
      short_name=CASE WHEN short_name='' THEN @name ELSE short_name END WHERE id=@pid`);
  const remember = hasMerges ? d.prepare("INSERT OR IGNORE INTO product_merges(product_id, old_id, bi_id, item_code, old_row, moved) VALUES (?, 0, ?, ?, ?, 'sync: same item code')") : null;
  d.transaction(() => {
    for (const r of rows) {
      const v = { id: r.id, code: String(r.code || '').trim(), name: r.name, sheet: r.sheet || '', section: r.section || '', unit: r.unit || '', rlp: r.rlp ?? null };
      if (!byBi.get(v.id)) {
        const twin = merged?.get(v.id) || (v.code && byCode.get(v.code.toLowerCase()));
        if (twin && twin.bi_id == null && !merged?.get(v.id)) claim.run(v.id, twin.id); // a hand-made / Tally row meets its Price Book row
        else if (twin) { fill.run({ ...v, pid: twin.id }); remember?.run(twin.id, v.id, v.code, JSON.stringify(r)); continue; }
      }
      up.run(v);
    }
  })();
  assignGroups(d); // new products go into the group of their price-book category
  refreshNames(d); forgetMap();
}
export function upsertShops(d, rows) {
  const up = d.prepare(`INSERT INTO shops(key, ledger, firm, town, address, mobile, gstin, synced_at) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET town=excluded.town, address=excluded.address, mobile=excluded.mobile, gstin=excluded.gstin, synced_at=excluded.synced_at`);
  const t = sqlNow();
  d.transaction(() => { for (const r of rows) up.run(`${r.firm}|${r.ledger}`, r.ledger, r.firm, r.town || '', r.address || '', r.mobile || '', r.gstin || '', t); })();
}

export async function syncFromBi(d = open()) {
  if (!process.env.AVATAR_URL || !process.env.SCAN_BRIDGE_SECRET) return { ok: false, error: 'The link with %APP% is not set up.' };
  last.at = new Date().toISOString();
  try {
    await syncBrand().catch(() => {}); // the kept name and logo stay
    const prod = await (await get('/api/scan-bridge/products')).json();
    upsertProducts(d, prod.rows || []);
    const shops = await (await get('/api/scan-bridge/shops')).json();
    upsertShops(d, shops.rows || []);
    const tally = await syncTallyItems(d); // its own failure (or a 503) never stops the rest
    mkdirSync(PHOTO_DIR, { recursive: true });
    let photos = 0;
    for (const r of (prod.rows || []).filter((x) => x.photo)) {
      const ext = path.extname(String(r.photo).split('?')[0]).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.jpg';
      const file = `${r.id}-${createHash('sha1').update(String(r.photo)).digest('hex').slice(0, 8)}${ext}`;
      const local = `/photos/${file}`;
      if (!existsSync(path.join(PHOTO_DIR, file))) {
        try {
          const res = /^https?:/.test(r.photo) ? await fetch(r.photo, { signal: AbortSignal.timeout(20000) })
            : /^\/(rp|pbp)\/[\w.-]+$/.test(r.photo) ? await get(r.photo) : await get(`/api/scan-bridge/photo?path=${encodeURIComponent(r.photo)}`);
          if (!res.ok || !/^image\//.test(res.headers.get('content-type') || '')) continue;
          writeFileSync(path.join(PHOTO_DIR, file), Buffer.from(await res.arrayBuffer()));
          photos++;
        } catch { continue; }
      }
      d.prepare('UPDATE products SET photo=? WHERE bi_id=?').run(local, r.id);
    }
    let cleared = 0;
    if ((prod.rows || []).some((x) => x.photo)) {
      const clear = d.prepare("UPDATE products SET photo=NULL WHERE bi_id=? AND photo LIKE '/photos/%'");
      for (const r of (prod.rows || []).filter((x) => !x.photo)) cleared += clear.run(r.id).changes;
    }
    Object.assign(last, { ok: true, error: null, products: (prod.rows || []).length, shops: (shops.rows || []).length });
    audit('bridge', 'sync', { products: last.products, shops: last.shops, photos, cleared, tally: tally.ok ? tally.added : tally.error });
    return { ok: true, products: last.products, shops: last.shops, photos, cleared, tally };
  } catch (e) {
    Object.assign(last, { ok: false, error: e.message });
    return { ok: false, error: e.message };
  }
}

/** Name, logo, colour and phone from Avatar's Company settings. */
export async function syncBrand() {
  const j = await (await get('/api/scan-bridge/profile')).json();
  return j?.ok && j.profile ? setBrand(j.profile) : false;
}

export function startBridge() {
  if (!process.env.AVATAR_URL) return;
  const look = () => syncBrand().catch(() => {}); // Avatar is starting or off: the kept copy stays
  setTimeout(look, 500); setInterval(look, 60 * 1000).unref();
  // Every 30 minutes. While the books are still loading: again every minute.
  const run = () => syncFromBi().then((r) => { if (!r.ok) console.warn('  Sync with Avatar:', fill(r.error)); setTimeout(run, r.ok ? 30 * 60e3 : 60e3).unref(); });
  setTimeout(run, 5000);
}
