import { openMetaDb } from '../metaDbRuntime.mjs';
import { normName } from '../util.mjs';
import { gpsProblem } from '../retailerStore.mjs';
import { shopNames, townsByShop } from '../warehouseRuntime.mjs';

function ensureGeoSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS geo_ledger_resolution (
      ledger_key TEXT NOT NULL,
      firm TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      raw_address TEXT,
      normalized_address TEXT,
      pincode TEXT,
      city TEXT,
      district TEXT,
      state TEXT,
      market_label TEXT,
      latitude REAL,
      longitude REAL,
      confidence TEXT,
      source TEXT,
      unresolved_reason TEXT,
      resolved_at TEXT,
      updated_at TEXT,
      PRIMARY KEY (ledger_key, firm)
    );
    CREATE INDEX IF NOT EXISTS idx_glr_firm ON geo_ledger_resolution(firm);
    CREATE INDEX IF NOT EXISTS idx_glr_city ON geo_ledger_resolution(city);
    CREATE INDEX IF NOT EXISTS idx_glr_district ON geo_ledger_resolution(district);

    CREATE TABLE IF NOT EXISTS geo_location_overrides (
      ledger_key TEXT NOT NULL,
      firm TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      override_city TEXT,
      override_district TEXT,
      override_state TEXT,
      override_market_label TEXT,
      note TEXT,
      updated_by TEXT DEFAULT 'admin',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (ledger_key, firm)
    );
    CREATE INDEX IF NOT EXISTS idx_glo_firm ON geo_location_overrides(firm);

    CREATE TABLE IF NOT EXISTS geo_location_aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alias TEXT NOT NULL UNIQUE,
      city TEXT,
      district TEXT,
      state TEXT,
      note TEXT,
      created_by TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS geo_resolution_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_at TEXT NOT NULL,
      firm TEXT,
      total INTEGER, high INTEGER, medium INTEGER, low INTEGER, unknown INTEGER,
      city_resolved INTEGER, district_resolved INTEGER, state_resolved INTEGER
    );

    CREATE TABLE IF NOT EXISTS market_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL, market_label TEXT NOT NULL, level TEXT,
      note TEXT NOT NULL, created_by TEXT DEFAULT 'admin', created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_mn_market ON market_notes(firm, market_label);

    CREATE TABLE IF NOT EXISTS market_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL, market_label TEXT NOT NULL, level TEXT,
      tag TEXT NOT NULL, created_at TEXT NOT NULL,
      UNIQUE(firm, market_label, tag)
    );
    CREATE INDEX IF NOT EXISTS idx_mt_market ON market_tags(firm, market_label);

    CREATE TABLE IF NOT EXISTS wholesale_category_map (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wholesale_category TEXT NOT NULL UNIQUE,
      avatar_category TEXT NOT NULL,
      note TEXT,
      created_by TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS product_rollup_map (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      stock_group TEXT NOT NULL UNIQUE,
      rollup_name TEXT NOT NULL,
      note TEXT,
      created_by TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  const cols = new Set(db.prepare('PRAGMA table_info(geo_location_aliases)').all().map((c) => c.name));
  for (const c of ['lat', 'lng']) if (!cols.has(c)) db.exec(`ALTER TABLE geo_location_aliases ADD COLUMN ${c} REAL`);
}

export function openGeo() {
  const db = openMetaDb();
  ensureGeoSchema(db);
  return db;
}

export function loadAliases() {
  const db = openGeo();
  const rows = db.prepare('SELECT alias, city, district, state, lat, lng FROM geo_location_aliases ORDER BY id').all();
  db.close();
  return rows;
}
export function listAliases() {
  const db = openGeo();
  const rows = db.prepare('SELECT * FROM geo_location_aliases ORDER BY created_at DESC').all();
  db.close();
  return rows;
}
export function addAlias(body) {
  const text = (v) => String(v ?? '').trim();
  const { alias, city, district, state, note } = Object.fromEntries(['alias', 'city', 'district', 'state', 'note'].map((k) => [k, text(body?.[k])]));
  const bad = (error) => ({ ok: false, status: 400, error });
  if (!alias || (!city && !district && !state)) return bad('Type the word in the address, and the town, district or state it means.');
  if (!/[a-z]{2}/i.test(alias)) return bad('The word in the address needs English letters, as in the Tally address.');
  if ([alias, city, district, state].some((v) => v.length > 80) || note.length > 500) return bad('That is too long. Use up to 80 letters.');
  const lat = text(body?.lat) || null, lng = text(body?.lng) || null;
  const gps = gpsProblem(lat, lng);
  if (gps) return bad(gps);
  if (lat != null && !city) return bad('A map place needs the town name too.');
  const db = openGeo();
  db.prepare(`
    INSERT INTO geo_location_aliases (alias, city, district, state, note, lat, lng, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(alias) DO UPDATE SET city=excluded.city, district=excluded.district, state=excluded.state, note=excluded.note, lat=excluded.lat, lng=excluded.lng
  `).run(alias, city || null, district || null, state || null, note || null, lat == null ? null : Number(lat), lng == null ? null : Number(lng), new Date().toISOString());
  db.close();
  return { ok: true };
}
export function deleteAlias(id) {
  const db = openGeo();
  db.prepare('DELETE FROM geo_location_aliases WHERE id = ?').run(id);
  db.close();
  return { ok: true };
}

export function listMarketMeta(firm, market) {
  const db = openGeo();
  const f = firm || '__combined__';
  const notes = db.prepare('SELECT * FROM market_notes WHERE firm = ? AND market_label = ? ORDER BY created_at DESC').all(f, market);
  const tags = db.prepare('SELECT * FROM market_tags WHERE firm = ? AND market_label = ? ORDER BY tag').all(f, market);
  db.close();
  return { notes, tags };
}
export function addMarketNote({ firm, market, level, note }) {
  if (!market || !note) return { ok: false, error: 'market and note are required' };
  const db = openGeo();
  db.prepare('INSERT INTO market_notes (firm, market_label, level, note, created_at) VALUES (?,?,?,?,?)')
    .run(firm || '__combined__', market, level || 'city', note, new Date().toISOString());
  db.close();
  return { ok: true };
}
export function deleteMarketNote(id) {
  const db = openGeo();
  db.prepare('DELETE FROM market_notes WHERE id = ?').run(id);
  db.close();
  return { ok: true };
}
export function addMarketTag({ firm, market, level, tag }) {
  if (!market || !tag) return { ok: false, error: 'market and tag are required' };
  const db = openGeo();
  db.prepare('INSERT OR IGNORE INTO market_tags (firm, market_label, level, tag, created_at) VALUES (?,?,?,?,?)')
    .run(firm || '__combined__', market, level || 'city', tag, new Date().toISOString());
  db.close();
  return { ok: true };
}
export function deleteMarketTag(id) {
  const db = openGeo();
  db.prepare('DELETE FROM market_tags WHERE id = ?').run(id);
  db.close();
  return { ok: true };
}

export function loadOverridesByFirm() {
  const db = openGeo();
  const rows = db.prepare('SELECT * FROM geo_location_overrides').all();
  db.close();
  return townsByShop(rows);
}
export function listOverrides(firm) {
  const db = openGeo();
  const rows = firm && firm !== '__combined__'
    ? db.prepare('SELECT * FROM geo_location_overrides WHERE firm = ? ORDER BY updated_at DESC').all(firm)
    : db.prepare('SELECT * FROM geo_location_overrides ORDER BY updated_at DESC').all();
  db.close();
  return rows;
}
export function setOverride({ firm, ledgerName, city, district, state, marketLabel, note }) {
  if (!firm || !ledgerName) return { ok: false, error: 'firm and ledgerName are required' };
  const db = openGeo();
  db.prepare(`
    INSERT INTO geo_location_overrides (ledger_key, firm, ledger_name, override_city, override_district, override_state, override_market_label, note, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'admin', ?)
    ON CONFLICT(ledger_key, firm) DO UPDATE SET
      ledger_name=excluded.ledger_name, override_city=excluded.override_city, override_district=excluded.override_district,
      override_state=excluded.override_state, override_market_label=excluded.override_market_label,
      note=excluded.note, updated_by='admin', updated_at=excluded.updated_at
  `).run(normName(ledgerName), firm, ledgerName, city || null, district || null, state || null, marketLabel || null, note || null, new Date().toISOString());
  db.close();
  return { ok: true };
}
export function deleteOverride(firm, ledgerName) {
  const db = openGeo();
  db.prepare('DELETE FROM geo_location_overrides WHERE ledger_key IN (SELECT value FROM json_each(?)) AND firm = ?').run(JSON.stringify(shopNames(firm, ledgerName).map(normName)), firm);
  db.close();
  return { ok: true };
}

export function loadWholesaleCategoryMap() {
  const db = openGeo();
  const rows = db.prepare('SELECT wholesale_category, avatar_category FROM wholesale_category_map').all();
  db.close();
  return new Map(rows.map((r) => [normName(r.wholesale_category), r.avatar_category]));
}
export function listWholesaleCategoryMap() {
  const db = openGeo();
  const rows = db.prepare('SELECT * FROM wholesale_category_map ORDER BY created_at DESC').all();
  db.close();
  return rows;
}
export function setWholesaleCategoryMap({ wholesaleCategory, avatarCategory, note }) {
  if (!wholesaleCategory || !avatarCategory) return { ok: false, error: 'wholesaleCategory and avatarCategory are required' };
  const db = openGeo();
  db.prepare(`
    INSERT INTO wholesale_category_map (wholesale_category, avatar_category, note, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(wholesale_category) DO UPDATE SET avatar_category=excluded.avatar_category, note=excluded.note, created_at=excluded.created_at
  `).run(wholesaleCategory.trim(), avatarCategory.trim(), note || null, new Date().toISOString());
  db.close();
  return { ok: true };
}
export function bulkSetWholesaleCategoryMap(pairs) {
  if (!Array.isArray(pairs) || !pairs.length) return { ok: false, error: 'pairs array is required' };
  const db = openGeo();
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO wholesale_category_map (wholesale_category, avatar_category, note, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(wholesale_category) DO UPDATE SET avatar_category=excluded.avatar_category, note=excluded.note, created_at=excluded.created_at
  `);
  const tx = db.transaction((items) => { for (const p of items) stmt.run(p.wholesaleCategory.trim(), p.avatarCategory.trim(), p.note || null, now); });
  tx(pairs);
  db.close();
  return { ok: true, count: pairs.length };
}
export function deleteWholesaleCategoryMap(id) {
  const db = openGeo();
  db.prepare('DELETE FROM wholesale_category_map WHERE id = ?').run(id);
  db.close();
  return { ok: true };
}

export function loadProductRollupMap() {
  const db = openGeo();
  const rows = db.prepare('SELECT stock_group, rollup_name FROM product_rollup_map').all();
  db.close();
  return new Map(rows.map((r) => [normName(r.stock_group), r.rollup_name]));
}
export function productRollupMapVersion() {
  const db = openGeo();
  const row = db.prepare('SELECT COUNT(*) c, MAX(updated_at) m FROM product_rollup_map').get();
  db.close();
  return `${row.c}:${row.m || ''}`;
}
export function listProductRollupMap() {
  const db = openGeo();
  const rows = db.prepare('SELECT * FROM product_rollup_map ORDER BY updated_at DESC').all();
  db.close();
  return rows;
}
export function setProductRollupMap({ stockGroup, rollupName, note, author }) {
  if (!stockGroup || !rollupName) return { ok: false, error: 'stockGroup and rollupName are required' };
  const db = openGeo();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO product_rollup_map (stock_group, rollup_name, note, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(stock_group) DO UPDATE SET rollup_name=excluded.rollup_name, note=excluded.note, updated_at=excluded.updated_at
  `).run(stockGroup.trim(), rollupName.trim(), note || null, author || 'admin', now, now);
  db.close();
  return { ok: true };
}
export function bulkSetProductRollupMap(pairs, author) {
  if (!Array.isArray(pairs) || !pairs.length) return { ok: false, error: 'pairs array is required' };
  const db = openGeo();
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO product_rollup_map (stock_group, rollup_name, note, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(stock_group) DO UPDATE SET rollup_name=excluded.rollup_name, note=excluded.note, updated_at=excluded.updated_at
  `);
  const tx = db.transaction((items) => { for (const p of items) stmt.run(p.stockGroup.trim(), p.rollupName.trim(), p.note || null, author || 'admin', now, now); });
  tx(pairs);
  db.close();
  return { ok: true, count: pairs.length };
}
export function deleteProductRollupMap(id) {
  const db = openGeo();
  db.prepare('DELETE FROM product_rollup_map WHERE id = ?').run(id);
  db.close();
  return { ok: true };
}

export function saveResolutionSnapshot(firm, resolvedRows) {
  const db = openGeo();
  const now = new Date().toISOString();
  const del = db.prepare('DELETE FROM geo_ledger_resolution WHERE firm = ?');
  const ins = db.prepare(`
    INSERT INTO geo_ledger_resolution
      (ledger_key, firm, ledger_name, raw_address, normalized_address, pincode, city, district, state, market_label, latitude, longitude, confidence, source, unresolved_reason, resolved_at, updated_at)
    VALUES (@ledger_key,@firm,@ledger_name,@raw_address,@normalized_address,@pincode,@city,@district,@state,@market_label,@latitude,@longitude,@confidence,@source,@unresolved_reason,@resolved_at,@updated_at)
  `);
  const stats = { total: 0, high: 0, medium: 0, low: 0, unknown: 0, city_resolved: 0, district_resolved: 0, state_resolved: 0 };
  const tx = db.transaction((rows) => {
    del.run(firm);
    for (const r of rows) {
      ins.run({
        ledger_key: r.ledgerKey, firm, ledger_name: r.ledgerName, raw_address: r.rawAddress || '',
        normalized_address: r.normalizedAddress || '', pincode: r.pincode || '',
        city: r.city || '', district: r.district || '', state: r.state || '', market_label: r.marketLabel || '',
        latitude: r.lat ?? null, longitude: r.lng ?? null,
        confidence: r.confidence, source: r.source, unresolved_reason: r.unresolvedReason || '',
        resolved_at: now, updated_at: now,
      });
      stats.total++;
      stats[r.confidence.toLowerCase()] = (stats[r.confidence.toLowerCase()] || 0) + 1;
      if (r.city) stats.city_resolved++;
      if (r.district) stats.district_resolved++;
      if (r.state) stats.state_resolved++;
    }
    db.prepare(`INSERT INTO geo_resolution_logs (run_at, firm, total, high, medium, low, unknown, city_resolved, district_resolved, state_resolved)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(now, firm, stats.total, stats.high, stats.medium, stats.low, stats.unknown, stats.city_resolved, stats.district_resolved, stats.state_resolved);
  });
  tx(resolvedRows);
  db.close();
  return { ok: true, stats };
}
