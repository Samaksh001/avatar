import { settings, audit } from './db.mjs';
import { httpErr, pointsFor, effectiveAll, coverOf } from './rules.mjs';
import { picFor } from './looks.mjs';

export const MAX_PDF = 15 * 1024 * 1024;   // 15 MB
const MEMBER = ['retailer', 'electrician', 'partner', 'stockist'];
const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** An https link with a real host, or '' (javascript:, data:, http:, user:pass@ and the like are refused). */
export function safeVideoUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s || s.length > 300) return '';
  let u; try { u = new URL(s); } catch { return ''; }
  if (u.protocol !== 'https:' || u.username || u.password || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) return '';
  return u.href;
}
export const isYouTube = (url) => /^https:\/\/((www|m)\.)?(youtube\.com|youtu\.be)\//i.test(url);

/** Real PDF only: "%PDF-1.x" at the very start and "%%EOF" at the end, within the size limit. */
export function checkPdf(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw httpErr(400, 'Choose a PDF file.');
  if (buf.length > MAX_PDF) throw httpErr(413, `The PDF is too big. Up to ${MAX_PDF / 1024 / 1024} MB.`);
  if (buf.length < 64 || !/^%PDF-\d\.\d/.test(buf.subarray(0, 8).toString('latin1'))) throw httpErr(400, 'That file is not a PDF.');
  if (!buf.subarray(Math.max(0, buf.length - 2048)).toString('latin1').includes('%%EOF')) throw httpErr(400, 'That PDF looks cut off. Save it again and upload.');
  return { bytes: buf.length };
}

export function earnMore(all, view, n = 10) {
  const best = new Map();
  for (const p of all) {
    const v = view(p); if (!(v.points > 0)) continue;
    const fam = p.sub || p.fam || `g${p.group_id || 0}`;
    const cur = best.get(fam);
    if (!cur || v.points > cur.points || (v.points === cur.points && !cur.pic && v.pic)) best.set(fam, v);
  }
  const list = [...best.values()].sort((a, b) => b.points - a.points);
  // one card per picture too: two families can share a picture
  const pics = new Set(), out = [];
  for (const v of list) { if (out.length >= n) break; if (v.pic && pics.has(v.pic)) continue; if (v.pic) pics.add(v.pic); out.push(v); }
  return out;
}

const SHOP_ROLES = ['retailer', 'partner', 'stockist'];
export function browse(d, role, { q = '', family = '' } = {}, s = settings(d)) {
  if (!MEMBER.includes(role)) throw httpErr(403, 'The catalogue is for retailers and electricians.');
  // the family is the product's group as the admin named it ("Accessories"), never the raw sheet name ("Sheet1")
  const all = d.prepare(`SELECT p.*, COALESCE(g.name, p.category) fam, sg.name sub FROM products p LEFT JOIN product_groups g ON g.id=p.group_id
    LEFT JOIN product_groups sg ON sg.id=p.sub_group_id WHERE p.active=1 AND p.in_app=1 ORDER BY fam, p.name`).all();
  const families = [...all.reduce((m, p) => (p.fam ? m.set(p.fam, (m.get(p.fam) || 0) + 1) : m), new Map())].map(([name, n]) => ({ name, n }));
  const words = clean(q, 60).toLowerCase().split(' ').filter(Boolean);
  const fam = clean(family, 60);
  const rows = all.filter((p) => (!fam || p.fam === fam || p.category === fam) && words.every((w) => `${p.name} ${p.short_name || ''} ${p.item_code} ${p.fam} ${p.sub || ''} ${p.section}`.toLowerCase().includes(w)));
  const who = role === 'electrician' ? 'electrician' : 'retailer';
  const eff = effectiveAll(d); // the group's points count, exactly as a scan pays them
  const view = (p) => ({
    id: p.id, name: p.name, family: p.sub || p.fam, itemCode: p.item_code, unit: p.unit, pic: picFor(p),
    points: pointsFor(eff(p), s)[who] || 0, howTo: p.how_to || '', video: safeVideoUrl(p.video_url),
    cover: coverOf(eff(p), s), rlp: SHOP_ROLES.includes(role) && Number(p.rlp) > 0 ? Number(p.rlp) : null,
  });
  return {
    families, total: rows.length,
    products: rows.slice(0, 200).map(view),
    earn: earnMore(all, view),
  };
}

const docView = (r) => ({ id: r.id, kind: r.kind, title: r.title, family: r.family, url: r.kind === 'video' ? r.url : `/api/my/catalogue/${r.id}/file`, youtube: r.kind === 'video' && isYouTube(r.url), bytes: r.bytes, active: !!r.active, createdAt: r.created_at });
export function listDocs(d, { all = false } = {}) {
  return d.prepare(`SELECT * FROM catalogue_files ${all ? '' : 'WHERE active=1'} ORDER BY kind, family, title`).all().map(docView);
}
function title(t) { const v = clean(t, 80); if (v.length < 3) throw httpErr(400, 'Give it a short title (at least 3 letters).'); return v; }
function capCount(d) { if (d.prepare('SELECT COUNT(*) n FROM catalogue_files').get().n >= 200) throw httpErr(400, 'Up to 200 files and videos. Remove old ones first.'); }

/** `save(buf)` writes the file and returns its name; it runs only after every check passes. */
export function addPdf(d, { title: t, family, buf, save, by = 'admin' }) {
  const T = title(t); const { bytes } = checkPdf(buf); capCount(d);
  const file = save(buf);
  const id = d.prepare("INSERT INTO catalogue_files(kind, title, family, file, bytes, created_by) VALUES ('pdf',?,?,?,?,?)").run(T, clean(family, 60), file, bytes, String(by)).lastInsertRowid;
  audit(by, 'catalogue pdf', { id, bytes }, d);
  return { ok: true, id };
}
export function addVideo(d, { title: t, family, url, by = 'admin' }) {
  const T = title(t); const U = safeVideoUrl(url);
  if (!U) throw httpErr(400, 'Paste the full video link, starting with https://');
  capCount(d);
  const id = d.prepare("INSERT INTO catalogue_files(kind, title, family, url, created_by) VALUES ('video',?,?,?,?)").run(T, clean(family, 60), U, String(by)).lastInsertRowid;
  audit(by, 'catalogue video', { id }, d);
  return { ok: true, id };
}
/** Rename, show/hide, or remove. Returns the PDF's file name on remove, so the server deletes it. */
export function updateDoc(d, id, { title: t, family, active, remove } = {}, by = 'admin') {
  const r = d.prepare('SELECT * FROM catalogue_files WHERE id=?').get(+id || 0);
  if (!r) throw httpErr(404, 'No such file.');
  if (remove) { d.prepare('DELETE FROM catalogue_files WHERE id=?').run(r.id); audit(by, 'catalogue remove', { id: r.id }, d); return { ok: true, removed: r.kind === 'pdf' ? r.file : null }; }
  d.prepare('UPDATE catalogue_files SET title=?, family=?, active=? WHERE id=?')
    .run(t === undefined ? r.title : title(t), family === undefined ? r.family : clean(family, 60), active === undefined ? r.active : active ? 1 : 0, r.id);
  audit(by, 'catalogue edit', { id: r.id }, d);
  return { ok: true };
}
/** The stored PDF for a signed-in viewer (hidden ones only for staff). */
export function pdfFor(d, id, { staff = false } = {}) {
  const r = d.prepare("SELECT * FROM catalogue_files WHERE id=? AND kind='pdf'").get(+id || 0);
  if (!r || (!r.active && !staff)) throw httpErr(404, 'No such catalogue.');
  return { file: r.file, name: `${r.title.replace(/[^\w .-]+/g, '').trim() || 'catalogue'}.pdf` };
}
