import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_ROOT } from '../appPaths.mjs';
import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';

const DIR = path.join(DATA_ROOT, 'uploads', 'field-competitor');
const MAX_PHOTO = 2 * 1024 * 1024;

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS field_competitor_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      shop TEXT NOT NULL,
      salesman_user_id INTEGER,
      salesman_name TEXT,
      brand TEXT NOT NULL,
      product TEXT,
      price REAL,
      scheme TEXT,
      note TEXT,
      photo_file TEXT,
      photo_mime TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_field_competitor_created ON field_competitor_reports(created_at);
  `);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(_db); }
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);

function sniff(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return { mime: 'image/png', ext: 'png' };
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  return null;
}

export function createReport(body = {}, user = {}) {
  const shop = clean(body.shop, 200); const brand = clean(body.brand, 80);
  if (!shop) return { ok: false, error: 'Pick the shop.' };
  if (!brand) return { ok: false, error: 'Which brand?' };
  const price = body.price === '' || body.price == null ? null : Number(String(body.price).replace(/[,₹\s]/g, ''));
  if (price != null && !(Number.isFinite(price) && price >= 0)) return { ok: false, error: 'The price must be a number.' };
  let photoFile = null; let photoMime = null;
  if (body.photo) {
    const buf = Buffer.from(String(body.photo).replace(/^data:[^,]*,/, ''), 'base64');
    if (buf.length > MAX_PHOTO) return { ok: false, error: 'The photo is too big (over 2 MB).' };
    const kind = sniff(buf);
    if (!kind) return { ok: false, error: 'The photo must be a JPEG, PNG or WebP picture.' };
    fs.mkdirSync(DIR, { recursive: true });
    photoFile = `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${kind.ext}`;
    fs.writeFileSync(path.join(DIR, photoFile), buf);
    photoMime = kind.mime;
  }
  const r = db().prepare(`INSERT INTO field_competitor_reports (firm, shop, salesman_user_id, salesman_name, brand, product, price, scheme, note, photo_file, photo_mime, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(clean(body.firm, 120) || null, shop, user.id || null, user.name || null, brand, clean(body.product, 160) || null,
    price, clean(body.scheme, 300) || null, clean(body.note, 600) || null, photoFile, photoMime, new Date().toISOString());
  return { ok: true, id: Number(r.lastInsertRowid) };
}

const out = (r) => ({ ...r, photo_file: undefined, hasPhoto: !!r.photo_file });
export function listReports({ since, salesmanUserId, limit = 300 } = {}) {
  const where = []; const args = [];
  if (since) { where.push('created_at >= ?'); args.push(String(since)); }
  if (salesmanUserId) { where.push('salesman_user_id = ?'); args.push(Number(salesmanUserId)); }
  return db().prepare(`SELECT * FROM field_competitor_reports ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`).all(...args, Math.min(Number(limit) || 300, 2000)).map(out);
}
export function photo(id) {
  const r = db().prepare('SELECT photo_file, photo_mime, salesman_user_id FROM field_competitor_reports WHERE id = ?').get(Number(id));
  if (!r?.photo_file) return null;
  const file = path.join(DIR, path.basename(r.photo_file));
  return fs.existsSync(file) ? { file, mime: r.photo_mime, salesmanUserId: r.salesman_user_id } : null;
}
