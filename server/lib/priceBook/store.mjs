import { openMetaDb, ensureSchemaOnce } from '../metaDbRuntime.mjs';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS pb_products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sheet TEXT NOT NULL DEFAULT 'General',
    section TEXT NOT NULL DEFAULT '',
    sort_no REAL NOT NULL DEFAULT 0,
    code TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT '',
    gst_pct REAL NOT NULL DEFAULT 18,
    cost REAL,
    landing REAL,
    fixed REAL,
    rlp REAL,
    discount_pct REAL NOT NULL DEFAULT 39,
    planned REAL,
    notes TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT '',
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_pb_products_sheet ON pb_products(sheet, sort_no);
  CREATE INDEX IF NOT EXISTS idx_pb_products_code ON pb_products(code);

  CREATE TABLE IF NOT EXISTS pb_lists (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    base TEXT NOT NULL DEFAULT 'none',
    base_list_id INTEGER,
    op TEXT NOT NULL DEFAULT 'less',
    pct REAL,
    use_product_discount INTEGER NOT NULL DEFAULT 0,
    round_to REAL NOT NULL DEFAULT 0,
    sort_no REAL NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pb_prices (
    product_id INTEGER NOT NULL,
    list_id INTEGER NOT NULL,
    price REAL NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT,
    PRIMARY KEY (product_id, list_id)
  );

  CREATE TABLE IF NOT EXISTS pb_columns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'text',
    sort_no REAL NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pb_cells (
    product_id INTEGER NOT NULL,
    column_id INTEGER NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (product_id, column_id)
  );

  CREATE TABLE IF NOT EXISTS pb_links (
    firm TEXT NOT NULL,
    tally_name TEXT NOT NULL,
    product_id INTEGER NOT NULL,
    pack REAL NOT NULL DEFAULT 1,
    method TEXT NOT NULL DEFAULT 'manual',
    confirmed INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    updated_by TEXT,
    main INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (firm, tally_name, product_id)
  );
  CREATE INDEX IF NOT EXISTS idx_pb_links_product ON pb_links(product_id);

  CREATE TABLE IF NOT EXISTS pb_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    by TEXT,
    batch TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    product_id INTEGER,
    field TEXT NOT NULL,
    old TEXT,
    new TEXT,
    undone INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_pb_history_batch ON pb_history(batch);
  CREATE INDEX IF NOT EXISTS idx_pb_history_product ON pb_history(product_id);

  CREATE TABLE IF NOT EXISTS pb_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    by TEXT,
    filename TEXT NOT NULL DEFAULT '',
    mode TEXT NOT NULL,
    batch TEXT NOT NULL,
    summary_json TEXT NOT NULL DEFAULT '{}',
    backup_json TEXT
  );

  CREATE TABLE IF NOT EXISTS pb_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  -- A product's own photo, taken in the app (the file is under
  -- <data root>/price-book-photos and served at /pbp/<file>).
  CREATE TABLE IF NOT EXISTS pb_photos (
    product_id INTEGER PRIMARY KEY,
    file TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by TEXT
  );
`;

function widenLinks(db) {
  const cols = db.prepare('PRAGMA table_info(pb_links)').all();
  if (!cols.length || cols.some((c) => c.name === 'main')) return;
  const run = (fn) => (typeof db.transaction === 'function' ? db.transaction(fn)() : fn());
  run(() => {
    db.exec('ALTER TABLE pb_links RENAME TO pb_links_old');
    db.exec(SCHEMA);
    db.exec('INSERT INTO pb_links (firm, tally_name, product_id, pack, method, confirmed, updated_at, updated_by, main) SELECT firm, tally_name, product_id, pack, method, confirmed, updated_at, updated_by, 1 FROM pb_links_old');
    db.exec('DROP TABLE pb_links_old');
  });
}

function ensureSchema(db) {
  widenLinks(db);
  db.exec(SCHEMA);
  const n = db.prepare('SELECT COUNT(*) n FROM pb_lists').get().n;
  if (!n) {
    const ts = now();
    const add = db.prepare('INSERT INTO pb_lists (name, note, base, op, pct, use_product_discount, round_to, sort_no, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)');
    add.run('Dealer', 'What a dealer pays: RLP less the product’s dealer discount (39% unless you change it). A Tally bill comes to this.', 'rlp', 'less', null, 1, 0, 1, ts, ts);
    add.run('Distributor', 'Set the rule for distributors, or type their prices.', 'none', 'less', null, 0, 0, 2, ts, ts);
  }
}

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; settingsSaved += 1; ensureSchema(_db); }
const now = () => new Date().toISOString();
const r2 = (n) => (n == null || !Number.isFinite(Number(n)) ? null : Math.round(Number(n) * 100) / 100);
export const newBatch = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;


export const PRODUCT_FIELDS = {
  sheet: 'text', section: 'text', code: 'text', name: 'text', unit: 'text', notes: 'text',
  gst_pct: 'number', cost: 'number', landing: 'number', fixed: 'number', rlp: 'number', discount_pct: 'number', planned: 'number',
};

const FIELD_NAMES = { cost: 'purchase price', landing: 'landing cost', fixed: 'fixed cost', rlp: 'RLP', discount_pct: 'dealer discount', planned: 'selling price', gst_pct: 'GST %' };

function coerce(kind, value) {
  if (kind === 'number') {
    if (value === '' || value == null) return null;
    const n = Number(String(value).replace(/[,₹\s]/g, ''));
    if (!Number.isFinite(n)) throw new Error(`"${value}" is not a number`);
    return r2(n);
  }
  return value == null ? '' : String(value).trim();
}

export function listProducts({ includeInactive = false } = {}) {
  return db().prepare(`SELECT * FROM pb_products ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sheet, sort_no, id`).all();
}
export function getProduct(id) { return db().prepare('SELECT * FROM pb_products WHERE id = ?').get(id) || null; }
export function nextSort(sheet) { return db().prepare('SELECT COALESCE(MAX(sort_no), 0) + 1 n FROM pb_products WHERE sheet = ?').get(sheet || 'General').n; }
export function setSort(id, sortNo) { db().prepare('UPDATE pb_products SET sort_no = ? WHERE id = ?').run(Number(sortNo), id); }
export function productCount() { return db().prepare('SELECT COUNT(*) n FROM pb_products WHERE active = 1').get().n; }

function history(entry) {
  db().prepare('INSERT INTO pb_history (at, by, batch, label, product_id, field, old, new) VALUES (?,?,?,?,?,?,?,?)')
    .run(now(), entry.by || null, entry.batch, entry.label || '', entry.productId ?? null, entry.field,
      entry.old == null ? null : String(entry.old), entry.new == null ? null : String(entry.new));
}

export function insertProduct(fields, { by, batch, label = 'Added a product' } = {}) {
  const ts = now();
  const f = {};
  for (const [k, kind] of Object.entries(PRODUCT_FIELDS)) if (fields[k] !== undefined) f[k] = coerce(kind, fields[k]);
  if (!f.name) throw new Error('A product needs a name.');
  for (const k of Object.keys(f)) { try { checkNumber(k, f[k]); } catch (e) { throw new Error(`${f.name}: ${FIELD_NAMES[k] || k} is ${f[k]}. ${e.message}`); } }
  const sort = fields.sort_no ?? (db().prepare('SELECT COALESCE(MAX(sort_no), 0) + 1 n FROM pb_products WHERE sheet = ?').get(f.sheet || 'General').n);
  const info = db().prepare(`INSERT INTO pb_products (sheet, section, sort_no, code, name, unit, gst_pct, cost, landing, fixed, rlp, discount_pct, planned, notes, source, active, created_at, updated_at, updated_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)`).run(
    f.sheet || 'General', f.section || '', sort, f.code || '', f.name, f.unit || '', f.gst_pct ?? 18,
    f.cost ?? null, f.landing ?? null, f.fixed ?? null, f.rlp ?? null, f.discount_pct ?? 39, f.planned ?? null,
    f.notes || '', fields.source || '', ts, ts, by || null);
  const id = Number(info.lastInsertRowid);
  if (batch) history({ by, batch, label, productId: id, field: '__created', old: null, new: JSON.stringify(f) });
  return id;
}


export function listLists({ includeArchived = false } = {}) {
  return db().prepare(`SELECT * FROM pb_lists ${includeArchived ? '' : 'WHERE archived = 0'} ORDER BY sort_no, id`).all();
}
export function getList(id) { return db().prepare('SELECT * FROM pb_lists WHERE id = ?').get(id) || null; }

const BASES = ['none', 'rlp', 'landing', 'cost', 'list'];
function checkRule(rule, selfId) {
  if (!BASES.includes(rule.base)) throw new Error('Pick what the list is worked out from.');
  if (rule.base === 'list') {
    if (!rule.base_list_id) throw new Error('Pick the list it is worked out from.');
    if (Number(rule.base_list_id) === Number(selfId)) throw new Error('A list cannot be worked out from itself.');
    const seen = new Set([Number(selfId)]);
    let at = Number(rule.base_list_id);
    while (at) {
      if (seen.has(at)) throw new Error('That would make lists work each other out in a circle.');
      seen.add(at);
      const l = getList(at); if (!l) break;
      at = l.base === 'list' ? Number(l.base_list_id) : 0;
    }
  }
  if (!['less', 'plus'].includes(rule.op)) throw new Error('A rule either takes a % off or adds a %.');
  if (rule.pct != null && !(Number(rule.pct) >= 0 && Number(rule.pct) < 1000)) throw new Error('The % must be a number from 0.');
  if (rule.op === 'less' && rule.pct != null && Number(rule.pct) >= 100) throw new Error('A list can take less than 100% off, else the prices become 0 or minus.');
  if (!(rule.round_to >= 0 && rule.round_to <= 10000)) throw new Error('Rounding must be 0 or more rupees.');
}
/** The same limits for a typed cell, a new product and an import. */
function checkNumber(field, value) {
  if (value == null || PRODUCT_FIELDS[field] !== 'number') return;
  if (value < 0) throw new Error('Use a number from 0 up.');
  if (field === 'discount_pct' && value >= 100) throw new Error('A discount must be under 100%.');
  if (field === 'gst_pct' && value > 100) throw new Error('GST must be 100% or less.');
}

const sameName = (s) => String(s || '').normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Two live lists with one name cannot be told apart on the grid. */
function checkListName(name, selfId = 0) {
  const twin = listLists().find((l) => l.id !== Number(selfId) && sameName(l.name) === sameName(name));
  if (twin) throw new Error(`There is already a list called ${twin.name}. Use another name.`);
}

export function saveList(fields, { by } = {}) {
  const ts = now();
  const rule = {
    base: fields.base || 'none', base_list_id: fields.base_list_id ? Number(fields.base_list_id) : null,
    op: fields.op || 'less', pct: fields.pct === '' || fields.pct == null ? null : Number(fields.pct),
    use_product_discount: fields.use_product_discount ? 1 : 0, round_to: fields.round_to === '' || fields.round_to == null ? 0 : Number(fields.round_to),
  };
  const name = String(fields.name || '').trim();
  if (!name) throw new Error('Give the list a name.');
  if (fields.id) {
    checkRule(rule, fields.id);
    const before = getList(fields.id);
    if (!before) throw new Error('That list is gone.');
    if (sameName(name) !== sameName(before.name)) checkListName(name, fields.id);
    db().prepare('UPDATE pb_lists SET name=?, note=?, base=?, base_list_id=?, op=?, pct=?, use_product_discount=?, round_to=?, updated_at=? WHERE id=?')
      .run(name, fields.note ?? before.note, rule.base, rule.base_list_id, rule.op, rule.pct, rule.use_product_discount, rule.round_to, ts, fields.id);
    history({ by, batch: newBatch(), label: `Changed the ${name} list`, field: '__list', old: JSON.stringify(before), new: JSON.stringify(getList(fields.id)) });
    return getList(fields.id);
  }
  checkRule(rule, 0);
  checkListName(name);
  const sort = db().prepare('SELECT COALESCE(MAX(sort_no), 0) + 1 n FROM pb_lists').get().n;
  const info = db().prepare('INSERT INTO pb_lists (name, note, base, base_list_id, op, pct, use_product_discount, round_to, sort_no, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(name, fields.note || '', rule.base, rule.base_list_id, rule.op, rule.pct, rule.use_product_discount, rule.round_to, sort, ts, ts);
  const list = getList(Number(info.lastInsertRowid));
  history({ by, batch: newBatch(), label: `Added the ${name} list`, field: '__list', old: null, new: JSON.stringify(list) });
  return list;
}

export function archiveList(id, { by } = {}) {
  const l = getList(id);
  if (!l) throw new Error('That list is gone.');
  const users = listLists().filter((x) => x.base === 'list' && Number(x.base_list_id) === Number(id));
  if (users.length) throw new Error(`${users.map((u) => u.name).join(', ')} is worked out from this list. Change that first.`);
  db().prepare('UPDATE pb_lists SET archived = 1, updated_at = ? WHERE id = ?').run(now(), id);
  history({ by, batch: newBatch(), label: `Removed the ${l.name} list`, field: '__list_archived', old: '0', new: String(id) });
  return { ok: true };
}

export function moveList(id, sortNo) {
  db().prepare('UPDATE pb_lists SET sort_no = ?, updated_at = ? WHERE id = ?').run(Number(sortNo), now(), id);
}

export function listPrices() {
  return db().prepare('SELECT product_id, list_id, price FROM pb_prices').all();
}


export function listColumns() { return db().prepare('SELECT * FROM pb_columns WHERE archived = 0 ORDER BY sort_no, id').all(); }
export function addColumn({ label, kind = 'text' }, { by } = {}) {
  const l = String(label || '').trim();
  if (!l) throw new Error('Name the column.');
  const sort = db().prepare('SELECT COALESCE(MAX(sort_no), 0) + 1 n FROM pb_columns').get().n;
  const info = db().prepare('INSERT INTO pb_columns (label, kind, sort_no, created_at) VALUES (?,?,?,?)').run(l, kind === 'number' ? 'number' : 'text', sort, now());
  history({ by, batch: newBatch(), label: `Added the column ${l}`, field: '__column', old: null, new: String(info.lastInsertRowid) });
  return Number(info.lastInsertRowid);
}
export function renameColumn(id, label) {
  const l = String(label || '').trim();
  if (!l) throw new Error('Name the column.');
  db().prepare('UPDATE pb_columns SET label = ? WHERE id = ?').run(l, id);
}
export function archiveColumn(id, { by } = {}) {
  db().prepare('UPDATE pb_columns SET archived = 1 WHERE id = ?').run(id);
  history({ by, batch: newBatch(), label: 'Removed a column', field: '__column_archived', old: '0', new: String(id) });
}
export function listCells() { return db().prepare('SELECT product_id, column_id, value FROM pb_cells').all(); }


export function applyEdits(edits, { by, label, batch: given } = {}) {
  const batch = given || newBatch();
  const ts = now();
  const errors = [];
  let changed = 0;
  for (const e of edits || []) {
    const productId = Number(e.productId);
    const product = getProduct(productId);
    if (!product) { errors.push({ ...e, error: 'That product is gone.' }); continue; }
    try {
      if (e.field.startsWith('list:')) {
        const listId = Number(e.field.slice(5));
        if (!getList(listId)) throw new Error('That price list is gone.');
        const prev = db().prepare('SELECT price FROM pb_prices WHERE product_id = ? AND list_id = ?').get(productId, listId);
        const value = coerce('number', e.value);
        if (value == null) {
          if (!prev) continue;
          db().prepare('DELETE FROM pb_prices WHERE product_id = ? AND list_id = ?').run(productId, listId);
        } else {
          if (value <= 0) throw new Error('A price must be more than 0.');
          if (prev && prev.price === value) continue;
          db().prepare('INSERT INTO pb_prices (product_id, list_id, price, updated_at, updated_by) VALUES (?,?,?,?,?) ON CONFLICT(product_id, list_id) DO UPDATE SET price = excluded.price, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
            .run(productId, listId, value, ts, by || null);
        }
        history({ by, batch, label, productId, field: e.field, old: prev ? prev.price : null, new: value });
      } else if (e.field.startsWith('col:')) {
        const columnId = Number(e.field.slice(4));
        const col = db().prepare('SELECT * FROM pb_columns WHERE id = ?').get(columnId);
        if (!col) throw new Error('That column is gone.');
        const prev = db().prepare('SELECT value FROM pb_cells WHERE product_id = ? AND column_id = ?').get(productId, columnId);
        let value = e.value == null ? '' : String(e.value).trim();
        if (col.kind === 'number' && value !== '') value = String(coerce('number', value));
        if ((prev?.value ?? '') === value) continue;
        if (value === '') db().prepare('DELETE FROM pb_cells WHERE product_id = ? AND column_id = ?').run(productId, columnId);
        else db().prepare('INSERT INTO pb_cells (product_id, column_id, value) VALUES (?,?,?) ON CONFLICT(product_id, column_id) DO UPDATE SET value = excluded.value').run(productId, columnId, value);
        history({ by, batch, label, productId, field: e.field, old: prev?.value ?? null, new: value });
      } else if (PRODUCT_FIELDS[e.field]) {
        const kind = PRODUCT_FIELDS[e.field];
        let value = coerce(kind, e.value);
        if (e.field === 'name' && !value) throw new Error('A product needs a name.');
        if (e.field === 'sheet' && !value) value = 'General';
        if (e.field === 'gst_pct' && value == null) value = 18;
        if (e.field === 'discount_pct' && value == null) value = 39;
        checkNumber(e.field, value);
        const old = product[e.field];
        if ((old ?? null) === (value ?? null)) continue;
        db().prepare(`UPDATE pb_products SET ${e.field} = ?, updated_at = ?, updated_by = ? WHERE id = ?`).run(value, ts, by || null, productId);
        history({ by, batch, label, productId, field: e.field, old, new: value });
      } else {
        throw new Error(`Unknown column ${e.field}`);
      }
      changed++;
    } catch (err) {
      errors.push({ ...e, error: String(err.message || err) });
    }
  }
  return { ok: errors.length === 0, batch: changed ? batch : null, changed, errors };
}

export function addProducts(rows, opts = {}) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('There is no product to add.');
  return runInTransaction(() => addRows(rows, opts)); // one wrong row adds nothing
}
function addRows(rows, { by, afterId } = {}) {
  const batch = newBatch();
  const ids = [];
  let base = null;
  if (afterId) {
    const after = getProduct(afterId);
    if (after) {
      const next = db().prepare('SELECT sort_no FROM pb_products WHERE sheet = ? AND sort_no > ? ORDER BY sort_no LIMIT 1').get(after.sheet, after.sort_no);
      base = { sheet: after.sheet, section: after.section, from: after.sort_no, to: next ? next.sort_no : after.sort_no + rows.length + 1 };
    }
  }
  rows.forEach((r, i) => {
    const sort = base ? base.from + ((base.to - base.from) * (i + 1)) / (rows.length + 1) : undefined;
    ids.push(insertProduct({ sheet: base?.sheet, section: base?.section, ...r, sort_no: sort }, { by, batch, label: rows.length > 1 ? `Added ${rows.length} products` : 'Added a product' }));
  });
  return { ok: true, ids, batch };
}

export function removeProducts(ids, { by, batch: given, label } = {}) {
  const batch = given || newBatch();
  for (const id of ids || []) {
    const p = getProduct(Number(id));
    if (!p || !p.active) continue;
    db().prepare('UPDATE pb_products SET active = 0, updated_at = ?, updated_by = ? WHERE id = ?').run(now(), by || null, p.id);
    history({ by, batch, label: label || (ids.length > 1 ? `Removed ${ids.length} products` : `Removed ${p.name}`), productId: p.id, field: 'active', old: 1, new: 0 });
  }
  return { ok: true, batch };
}


export function listHistory({ limit = 200, productId } = {}) {
  if (productId) return db().prepare('SELECT * FROM pb_history WHERE product_id = ? ORDER BY id DESC LIMIT ?').all(productId, limit);
  return db().prepare(`SELECT batch, MIN(at) at, MAX(by) by, MAX(label) label, COUNT(*) changes, MAX(undone) undone,
      MAX(CASE WHEN field LIKE '__%' THEN field END) kind
    FROM pb_history GROUP BY batch ORDER BY MAX(id) DESC LIMIT ?`).all(limit);
}
export function batchDetail(batch) { return db().prepare('SELECT * FROM pb_history WHERE batch = ? ORDER BY id').all(batch); }

function restoreValue(row) {
  const pid = row.product_id;
  const f = row.field;
  if (f === '__created') { db().prepare('UPDATE pb_products SET active = 0, updated_at = ? WHERE id = ?').run(now(), pid); return; }
  if (f === '__import_replaced') return; 
  if (f === '__list' || f === '__list_archived') {
    if (f === '__list_archived') { checkListName(getList(Number(row.new))?.name, row.new); db().prepare('UPDATE pb_lists SET archived = 0 WHERE id = ?').run(Number(row.new)); return; }
    if (row.old == null) { const l = JSON.parse(row.new); db().prepare('UPDATE pb_lists SET archived = 1 WHERE id = ?').run(l.id); return; }
    const l = JSON.parse(row.old);
    if (sameName(l.name) !== sameName(getList(l.id)?.name)) checkListName(l.name, l.id); // the old name may belong to a newer list
    db().prepare('UPDATE pb_lists SET name=?, note=?, base=?, base_list_id=?, op=?, pct=?, use_product_discount=?, round_to=? WHERE id=?')
      .run(l.name, l.note, l.base, l.base_list_id, l.op, l.pct, l.use_product_discount, l.round_to, l.id);
    return;
  }
  if (f === '__column') { db().prepare('UPDATE pb_columns SET archived = 1 WHERE id = ?').run(Number(row.new)); return; }
  if (f === '__column_archived') { db().prepare('UPDATE pb_columns SET archived = 0 WHERE id = ?').run(Number(row.new)); return; }
  if (f.startsWith('list:')) {
    const listId = Number(f.slice(5));
    if (row.old == null) db().prepare('DELETE FROM pb_prices WHERE product_id = ? AND list_id = ?').run(pid, listId);
    else db().prepare('INSERT INTO pb_prices (product_id, list_id, price, updated_at) VALUES (?,?,?,?) ON CONFLICT(product_id, list_id) DO UPDATE SET price = excluded.price').run(pid, listId, Number(row.old), now());
    return;
  }
  if (f.startsWith('col:')) {
    const columnId = Number(f.slice(4));
    if (row.old == null || row.old === '') db().prepare('DELETE FROM pb_cells WHERE product_id = ? AND column_id = ?').run(pid, columnId);
    else db().prepare('INSERT INTO pb_cells (product_id, column_id, value) VALUES (?,?,?) ON CONFLICT(product_id, column_id) DO UPDATE SET value = excluded.value').run(pid, columnId, row.old);
    return;
  }
  if (PRODUCT_FIELDS[f] || f === 'active') {
    const kind = f === 'active' ? 'number' : PRODUCT_FIELDS[f];
    const value = row.old == null ? (kind === 'number' ? null : '') : (kind === 'number' ? Number(row.old) : row.old);
    db().prepare(`UPDATE pb_products SET ${f} = ?, updated_at = ? WHERE id = ?`).run(value, now(), pid);
  }
}

const listIdOf = (r) => { try { return JSON.parse(r.new || r.old).id; } catch { return null; } };
const valueKey = (r) => `${r.product_id}|${r.field}`;
/** Does the cell still hold what this change wrote? An older undo may have put another value there. */
function stillHolds(row) {
  const f = row.field; const pid = row.product_id;
  let current; let number = true;
  if (f.startsWith('list:')) current = db().prepare('SELECT price v FROM pb_prices WHERE product_id = ? AND list_id = ?').get(pid, Number(f.slice(5)))?.v;
  else if (f.startsWith('col:')) { number = false; current = db().prepare('SELECT value v FROM pb_cells WHERE product_id = ? AND column_id = ?').get(pid, Number(f.slice(4)))?.v; }
  else if (PRODUCT_FIELDS[f] || f === 'active') { number = f === 'active' || PRODUCT_FIELDS[f] === 'number'; current = getProduct(pid)?.[f]; }
  else return true;
  const now_ = current ?? ''; const wrote = row.new ?? '';
  if (number && now_ !== '' && wrote !== '') return Math.abs(Number(now_) - Number(wrote)) < 0.005;
  return String(now_) === String(wrote);
}

/** Changes in this batch that somebody changed again later, so an undo would throw the newer value away. */
function changedAgain(rows, whole) {
  const last = Math.max(...rows.map((r) => r.id));
  const later = db().prepare("SELECT * FROM pb_history WHERE id > ? AND undone = 0 AND batch <> ? AND field <> '__undo'").all(last, rows[0].batch);
  if (whole) return later.length ? rows : [];
  const lastOf = new Map(rows.filter((r) => r.product_id != null).map((r) => [valueKey(r), r]));
  const moved = new Set([...lastOf].filter(([, r]) => !stillHolds(r)).map(([k]) => k));
  return rows.filter((r) => moved.has(valueKey(r)) || later.some((l) => (r.field === '__created' ? l.product_id === r.product_id
    : r.field === '__list' ? l.field === '__list' && listIdOf(l) === listIdOf(r)
      : r.product_id != null && l.product_id === r.product_id && l.field === r.field)));
}

/** newer: 'keep' leaves cells that were changed again later, 'replace' puts the old values back over them. Not given: say so and change nothing. */
export function undoBatch(batch, { by, newer = '' } = {}) {
  const rows = batchDetail(batch);
  if (!rows.length) throw new Error('Nothing to undo there.');
  if (rows.some((r) => r.undone)) throw new Error('That change was already undone.');
  const imp = db().prepare('SELECT * FROM pb_imports WHERE batch = ?').get(batch);
  const again = changedAgain(rows, !!imp?.backup_json);
  if (again.length && !['keep', 'replace'].includes(newer)) {
    throw Object.assign(new Error(imp?.backup_json ? 'The price book was changed after this import. Undoing the import also throws those newer changes away.'
      : `${again.length === rows.length ? 'This' : `${again.length} of these ${rows.length}`} ${again.length === 1 ? 'was' : 'were'} changed again later. Undoing would throw the newer value away.`), { status: 409 });
  }
  const skip = new Set(newer === 'keep' ? again.map((r) => r.id) : []);
  if (skip.size === rows.length) throw Object.assign(new Error('Every one of these was changed again later, so nothing was undone.'), { status: 409 });
  if (imp?.backup_json) restoreImport(imp);
  else for (const row of [...rows].reverse()) if (!skip.has(row.id)) restoreValue(row);
  db().prepare('UPDATE pb_history SET undone = 1 WHERE batch = ?').run(batch);
  history({ by, batch: newBatch(), label: `Undid: ${rows[0].label || 'a change'}`, field: '__undo', old: batch, new: null });
  return { ok: true, kept: skip.size };
}


export function snapshot() {
  return {
    products: db().prepare('SELECT * FROM pb_products').all(),
    prices: db().prepare('SELECT * FROM pb_prices').all(),
    cells: db().prepare('SELECT * FROM pb_cells').all(),
  };
}
function restoreImport(imp) {
  const snap = JSON.parse(imp.backup_json);
  db().exec('DELETE FROM pb_products; DELETE FROM pb_prices; DELETE FROM pb_cells;');
  const cols = Object.keys(snap.products[0] || {});
  if (cols.length) {
    const ins = db().prepare(`INSERT INTO pb_products (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
    for (const p of snap.products) ins.run(...cols.map((c) => p[c]));
  }
  const insP = db().prepare('INSERT INTO pb_prices (product_id, list_id, price, updated_at, updated_by) VALUES (?,?,?,?,?)');
  for (const p of snap.prices) insP.run(p.product_id, p.list_id, p.price, p.updated_at, p.updated_by);
  const insC = db().prepare('INSERT INTO pb_cells (product_id, column_id, value) VALUES (?,?,?)');
  for (const c of snap.cells) insC.run(c.product_id, c.column_id, c.value);
}

export function recordImport({ by, filename, mode, batch, summary, backup }) {
  db().prepare('INSERT INTO pb_imports (at, by, filename, mode, batch, summary_json, backup_json) VALUES (?,?,?,?,?,?,?)')
    .run(now(), by || null, filename || '', mode, batch, JSON.stringify(summary || {}), backup ? JSON.stringify(backup) : null);
}
export function listImports() {
  return db().prepare('SELECT id, at, by, filename, mode, batch, summary_json FROM pb_imports ORDER BY id DESC LIMIT 50').all()
    .map((r) => ({ ...r, summary: JSON.parse(r.summary_json || '{}') }));
}
export function clearProductsForReplace() {
  db().exec('UPDATE pb_products SET active = 0; DELETE FROM pb_prices;');
}
export function logHistory(entry) { history(entry); }
export function runInTransaction(fn) {
  const d = db();
  if (typeof d.transaction === 'function') return d.transaction(fn)();
  return fn();
}


export function listLinks() { return db().prepare('SELECT * FROM pb_links ORDER BY main DESC').all(); }
/** Links of the products that are in the book now. Links of removed products wait for an undo. */
export function listLiveLinks() { return db().prepare('SELECT * FROM pb_links WHERE product_id IN (SELECT id FROM pb_products WHERE active = 1) ORDER BY main DESC').all(); }
export function listMainLinks() { return db().prepare('SELECT * FROM pb_links WHERE main = 1').all(); }
export function setLink({ firm, tallyName, productId, productIds, pack = 1, method = 'manual', confirmed = 1 }, { by } = {}) {
  if (!firm || !tallyName) throw new Error('Pick the Tally item.');
  const ids = [...new Set((Array.isArray(productIds) ? productIds : productId == null ? [] : [productId]).map(Number))];
  for (const id of ids) if (!getProduct(id)) throw new Error('That product is gone.');
  const p = Number(pack) > 0 ? Number(pack) : 1;
  const d = db(); const ts = now();
  runInTransaction(() => {
    d.prepare('DELETE FROM pb_links WHERE firm = ? AND tally_name = ?').run(firm, tallyName);
    const ins = d.prepare('INSERT INTO pb_links (firm, tally_name, product_id, pack, method, confirmed, updated_at, updated_by, main) VALUES (?,?,?,?,?,?,?,?,?)');
    ids.forEach((id, i) => ins.run(firm, tallyName, id, p, method, confirmed ? 1 : 0, ts, by || null, i === 0 ? 1 : 0));
  });
  return { ok: true, linked: ids.length };
}
export function saveAutoLinks(links) {
  // A link to a removed product is kept for an undo, but it must not stop the item being linked again.
  const keep = new Set(db().prepare(`SELECT firm || char(31) || tally_name k FROM pb_links WHERE (confirmed = 1 OR method = 'manual')
    AND product_id IN (SELECT id FROM pb_products WHERE active = 1)`).all().map((r) => r.k));
  const dropOld = db().prepare('DELETE FROM pb_links WHERE firm = ? AND tally_name = ?');
  db().prepare("DELETE FROM pb_links WHERE confirmed = 0 AND method != 'manual'").run();
  const ins = db().prepare('INSERT OR IGNORE INTO pb_links (firm, tally_name, product_id, pack, method, confirmed, updated_at) VALUES (?,?,?,?,?,0,?)');
  const ts = now();
  let n = 0;
  for (const l of links) {
    const k = `${l.firm}\u001f${l.tallyName}`;
    if (keep.has(k)) continue;
    keep.add(k);
    dropOld.run(l.firm, l.tallyName);
    ins.run(l.firm, l.tallyName, l.productId, l.pack || 1, l.method, ts); n++;
  }
  return n;
}


export function getSetting(key, fallback = null) {
  const r = db().prepare('SELECT value FROM pb_settings WHERE key = ?').get(key);
  if (!r) return fallback;
  try { return JSON.parse(r.value); } catch { return fallback; }
}
let settingsSaved = 0;
export const settingsVersion = () => settingsSaved;
export function setSetting(key, value) {
  db().prepare('INSERT INTO pb_settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
  settingsSaved += 1;
}

export function listPhotos() { return db().prepare('SELECT * FROM pb_photos').all(); }
export function getPhoto(productId) { return db().prepare('SELECT * FROM pb_photos WHERE product_id = ?').get(productId) || null; }
export function setPhoto(productId, file, { by } = {}) {
  db().prepare('INSERT INTO pb_photos (product_id, file, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET file = excluded.file, updated_at = excluded.updated_at, updated_by = excluded.updated_by').run(productId, file, now(), by || null);
}
export function removePhoto(productId) { db().prepare('DELETE FROM pb_photos WHERE product_id = ?').run(productId); }
