import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import { keptMetaDb } from './metaDbRuntime.mjs';
import { checkImage, sniffType } from './imageCheck.mjs';

export const MEDIA_DIR = () => path.join(DATA_ROOT, 'uploads', 'competitor-reports');
const LIMITS = { bill: { count: 1, bytes: 12 * 1024 * 1024 }, photo: { count: 5, bytes: 12 * 1024 * 1024 }, video: { count: 2, bytes: 40 * 1024 * 1024 } };
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic' };
const VIDEO_TYPES = { 'video/mp4': '.mp4', 'video/webm': '.webm' };
const NEXT = {
  Sent: ['Under review', 'Rejected'],
  'Under review': ['Product asked', 'Approved', 'Rejected'],
  'Product asked': ['Product received', 'Rejected'],
  'Product received': ['Approved', 'Rejected'],
};
const clean = (v, max = 500) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const nowIso = () => new Date().toISOString();
const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
export const reference = (id) => `BE-${id}`;

let ready = false;
function db() {
  const d = keptMetaDb();
  if (!ready) {
    d.exec(`
      CREATE TABLE IF NOT EXISTS competitor_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, account_id INTEGER NOT NULL, ledger TEXT NOT NULL, salesman TEXT,
        kind TEXT NOT NULL, competitor_brand TEXT, competitor_product TEXT NOT NULL, our_item TEXT,
        competitor_rate REAL, our_rate REAL, where_seen TEXT, shop_note TEXT,
        status TEXT NOT NULL, shop_message TEXT, office_note TEXT,
        matched_rate REAL, matched_until TEXT, outcome_note TEXT,
        product_sent_note TEXT, product_sent_at TEXT,
        created_at TEXT NOT NULL, sent_at TEXT, updated_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_competitor_reports_account ON competitor_reports(account_id, status);
      CREATE INDEX IF NOT EXISTS idx_competitor_reports_status ON competitor_reports(status, updated_at);
      CREATE TABLE IF NOT EXISTS competitor_report_media (
        id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER NOT NULL, kind TEXT NOT NULL, file TEXT NOT NULL, mime TEXT NOT NULL,
        bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, check_json TEXT, created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_competitor_media_report ON competitor_report_media(report_id);
      CREATE INDEX IF NOT EXISTS idx_competitor_media_sha ON competitor_report_media(sha256);
      CREATE TABLE IF NOT EXISTS competitor_report_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, report_id INTEGER NOT NULL, from_status TEXT, to_status TEXT,
        note TEXT, shop_message TEXT, actor TEXT, at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_competitor_events_report ON competitor_report_events(report_id);
    `);
    ready = true;
  }
  return d;
}

const event = (d, reportId, from, to, { note = null, shopMessage = null, actor = null } = {}) =>
  d.prepare('INSERT INTO competitor_report_events (report_id, from_status, to_status, note, shop_message, actor, at) VALUES (?,?,?,?,?,?,?)')
    .run(reportId, from, to, note, shopMessage, actor, nowIso());
const mediaOf = (d, id) => d.prepare('SELECT * FROM competitor_report_media WHERE report_id = ? ORDER BY id').all(id);
const ownReport = (d, acc, id) => d.prepare('SELECT * FROM competitor_reports WHERE id = ? AND account_id = ?').get(Number(id), acc.id);

export function shopStage(r) {
  if (r.status === 'Approved') return r.kind === 'price' ? 'Price matched' : 'Accepted';
  return { Draft: 'Not sent yet', Sent: 'Sent', 'Under review': 'Being checked', 'Product asked': 'Send us the product', 'Product received': 'Product received', Rejected: 'Not accepted', Withdrawn: 'Withdrawn' }[r.status] || r.status;
}


export function shopCreate(acc, body, { knownItem, ourRateFor }) {
  const kind = body?.kind === 'quality' ? 'quality' : body?.kind === 'price' ? 'price' : '';
  if (!kind) return { ok: false, error: 'Choose cheaper price or better quality.' };
  const product = clean(body?.competitorProduct, 200);
  if (!product) return { ok: false, error: "Write the competitor's product." };
  const ourItem = clean(body?.ourItem, 200);
  if (ourItem && !knownItem(ourItem)) return { ok: false, error: 'Pick our product from the list, or leave it empty.' };
  const rate = Number(body?.competitorRate);
  if (kind === 'price' && !(rate > 0 && rate < 10_000_000)) return { ok: false, error: "Write the competitor's rate from the bill." };
  const d = db();
  const today = d.prepare("SELECT count(*) n FROM competitor_reports WHERE account_id = ? AND created_at >= ?").get(acc.id, new Date(Date.now() - 86_400_000).toISOString()).n;
  if (today >= 10) return { ok: false, error: 'You have started many reports today. Send the ones you have first.' };
  const t = nowIso();
  const r = d.prepare(`INSERT INTO competitor_reports (firm, account_id, ledger, kind, competitor_brand, competitor_product, our_item, competitor_rate, our_rate, where_seen, shop_note, status, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,'Draft',?,?)`).run(acc.firm, acc.id, acc.ledger, kind, clean(body?.competitorBrand, 120) || null, product, ourItem || null,
    rate > 0 ? rate : null, ourItem ? (Number(ourRateFor(ourItem)) || null) : null, clean(body?.whereSeen, 200) || null, clean(body?.note, 1000) || null, t, t);
  return { ok: true, id: Number(r.lastInsertRowid), reference: reference(r.lastInsertRowid) };
}

export function shopAddMedia(acc, id, kind, bytes) {
  const d = db();
  const report = ownReport(d, acc, id);
  if (!report) return null;
  if (report.status !== 'Draft') return { ok: false, error: 'This report is already sent.' };
  const limit = LIMITS[kind];
  if (!limit) return { ok: false, error: 'Unknown kind of file.' };
  if (!bytes?.length) return { ok: false, error: 'The file was empty. Try again.' };
  if (bytes.length > limit.bytes) return { ok: false, error: `The file is too big (up to ${Math.round(limit.bytes / 1048576)} MB).` };
  const mime = sniffType(bytes);
  const ext = kind === 'video' ? VIDEO_TYPES[mime] : IMAGE_TYPES[mime];
  if (!ext) return { ok: false, error: kind === 'video' ? 'Send the video as MP4 or WebM (a normal phone video).' : 'Send a photo (JPEG, PNG, WebP or HEIC).' };
  const have = d.prepare('SELECT * FROM competitor_report_media WHERE report_id = ? AND kind = ?').all(report.id, kind);
  if (kind !== 'bill' && have.length >= limit.count) return { ok: false, error: `Up to ${limit.count} ${kind === 'video' ? 'videos' : 'photos'}.` };
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  let check = null;
  if (kind !== 'video') {
    const earlier = d.prepare(`SELECT m.report_id FROM competitor_report_media m JOIN competitor_reports r ON r.id = m.report_id
      WHERE m.sha256 = ? AND m.report_id <> ? AND r.status <> 'Draft' ORDER BY m.id LIMIT 1`).get(sha, report.id);
    check = checkImage(bytes, { sameAs: earlier ? reference(earlier.report_id) : null });
  }
  const dir = MEDIA_DIR();
  fs.mkdirSync(dir, { recursive: true });
  const file = `${crypto.randomUUID()}${ext}`;
  fs.writeFileSync(path.join(dir, file), bytes, { flag: 'wx' });
  if (kind === 'bill') d.prepare("DELETE FROM competitor_report_media WHERE report_id = ? AND kind = 'bill'").run(report.id);
  const r = d.prepare('INSERT INTO competitor_report_media (report_id, kind, file, mime, bytes, sha256, check_json, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(report.id, kind, file, mime, bytes.length, sha, check ? JSON.stringify(check) : null, nowIso());
  d.prepare('UPDATE competitor_reports SET updated_at = ? WHERE id = ?').run(nowIso(), report.id);
  return { ok: true, mediaId: Number(r.lastInsertRowid) };
}

export function shopRemoveMedia(acc, id, mediaId) {
  const d = db();
  const report = ownReport(d, acc, id);
  if (!report) return null;
  if (report.status !== 'Draft') return { ok: false, error: 'This report is already sent.' };
  d.prepare('DELETE FROM competitor_report_media WHERE id = ? AND report_id = ?').run(Number(mediaId), report.id);
  return { ok: true };
}

export function shopSend(acc, id, { tellStaff }) {
  const d = db();
  const report = ownReport(d, acc, id);
  if (!report) return null;
  if (report.status !== 'Draft') return { ok: true, reference: reference(report.id) };
  const media = mediaOf(d, report.id);
  if (report.kind === 'price' && !media.some((m) => m.kind === 'bill')) return { ok: false, error: "Add a photo of the competitor's bill with the rate on it." };
  if (report.kind === 'quality' && !media.some((m) => m.kind !== 'bill')) return { ok: false, error: 'Add at least one photo or video of the product.' };
  const t = nowIso();
  d.prepare("UPDATE competitor_reports SET status = 'Sent', sent_at = ?, updated_at = ?, salesman = ? WHERE id = ?").run(t, t, tellStaff.salesman || null, report.id);
  event(d, report.id, 'Draft', 'Sent', { actor: acc.ledger });
  const what = report.kind === 'price' ? `cheaper: ${report.competitor_product} at ${report.competitor_rate}` : `better quality: ${report.competitor_product}`;
  tellStaff.send(`${acc.ledger} found something ${report.kind === 'price' ? 'cheaper' : 'better'} (${reference(report.id)})`, what);
  return { ok: true, reference: reference(report.id) };
}

export function shopProductSent(acc, id, note, { tellStaff }) {
  const d = db();
  const report = ownReport(d, acc, id);
  if (!report) return null;
  if (report.status !== 'Product asked') return { ok: false, error: 'We have not asked for the product on this report.' };
  const text = clean(note, 500) || 'Sent';
  d.prepare('UPDATE competitor_reports SET product_sent_note = ?, product_sent_at = ?, updated_at = ? WHERE id = ?').run(text, nowIso(), nowIso(), report.id);
  event(d, report.id, report.status, report.status, { note: `Shop says the product is sent: ${text}`, actor: acc.ledger });
  tellStaff.send(`${acc.ledger} sent the product for ${reference(report.id)}`, text);
  return { ok: true };
}

export function shopWithdraw(acc, id) {
  const d = db();
  const report = ownReport(d, acc, id);
  if (!report) return null;
  if (!['Draft', 'Sent'].includes(report.status)) return { ok: false, error: 'This report is already being checked.' };
  d.prepare("UPDATE competitor_reports SET status = 'Withdrawn', updated_at = ? WHERE id = ?").run(nowIso(), report.id);
  event(d, report.id, report.status, 'Withdrawn', { actor: acc.ledger });
  return { ok: true };
}

export function shopList(acc) {
  const d = db();
  return d.prepare("SELECT * FROM competitor_reports WHERE account_id = ? AND status <> 'Withdrawn' ORDER BY id DESC LIMIT 100").all(acc.id).map((r) => {
    const media = mediaOf(d, r.id);
    return {
      id: r.id, reference: reference(r.id), kind: r.kind, status: r.status, stage: shopStage(r),
      competitorBrand: r.competitor_brand || '', competitorProduct: r.competitor_product, ourItem: r.our_item || '',
      competitorRate: r.competitor_rate, ourRate: r.our_rate, whereSeen: r.where_seen || '', note: r.shop_note || '',
      message: r.shop_message || '', matchedRate: r.status === 'Approved' ? r.matched_rate : null, matchedUntil: r.status === 'Approved' ? r.matched_until : null,
      outcome: r.status === 'Approved' ? r.outcome_note || '' : '', productSentAt: r.product_sent_at,
      media: media.map((m) => ({ id: m.id, kind: m.kind, bytes: m.bytes })),
      steps: d.prepare('SELECT to_status, shop_message, at FROM competitor_report_events WHERE report_id = ? AND to_status <> from_status ORDER BY id').all(r.id)
        .map((e) => ({ stage: shopStage({ status: e.to_status, kind: r.kind }), message: e.shop_message || '', at: e.at })),
      created: r.created_at, updated: r.updated_at,
    };
  });
}

export function activeMatches(accountId) {
  const out = new Map();
  for (const r of db().prepare("SELECT id, our_item, matched_rate, matched_until FROM competitor_reports WHERE account_id = ? AND status = 'Approved' AND kind = 'price' AND matched_rate > 0 AND our_item IS NOT NULL AND matched_until >= ? ORDER BY id").all(accountId, istToday())) {
    const seen = out.get(r.our_item);
    if (!seen || r.matched_rate < seen.rate) out.set(r.our_item, { rate: r.matched_rate, until: r.matched_until, reference: reference(r.id) });
  }
  return out;
}


const brief = (m) => ({ id: m.id, kind: m.kind, mime: m.mime, bytes: m.bytes, check: m.check_json ? JSON.parse(m.check_json) : null, at: m.created_at });
function staffRow(d, r, withDetail = false) {
  const media = mediaOf(d, r.id).map(brief);
  const bill = media.find((m) => m.kind === 'bill');
  const row = {
    id: r.id, reference: reference(r.id), firm: r.firm, accountId: r.account_id, shop: r.ledger, salesman: r.salesman || '',
    kind: r.kind, status: r.status, stage: shopStage(r),
    competitorBrand: r.competitor_brand || '', competitorProduct: r.competitor_product, ourItem: r.our_item || '',
    competitorRate: r.competitor_rate, ourRate: r.our_rate, whereSeen: r.where_seen || '', note: r.shop_note || '',
    shopMessage: r.shop_message || '', officeNote: r.office_note || '', matchedRate: r.matched_rate, matchedUntil: r.matched_until, outcome: r.outcome_note || '',
    productSentNote: r.product_sent_note || '', productSentAt: r.product_sent_at,
    billCheck: bill?.check?.verdict || null, photos: media.filter((m) => m.kind === 'photo').length, videos: media.filter((m) => m.kind === 'video').length,
    sent: r.sent_at, updated: r.updated_at, decidedBy: r.decided_by || '', next: NEXT[r.status] || [],
  };
  if (withDetail) {
    row.media = media;
    row.events = d.prepare('SELECT * FROM competitor_report_events WHERE report_id = ? ORDER BY id').all(r.id)
      .map((e) => ({ from: e.from_status, to: e.to_status, note: e.note || '', shopMessage: e.shop_message || '', by: e.actor || '', at: e.at }));
  }
  return row;
}

export function staffList({ status } = {}) {
  const d = db();
  const rows = status === 'open'
    ? d.prepare("SELECT * FROM competitor_reports WHERE status IN ('Sent','Under review','Product asked','Product received') ORDER BY id DESC LIMIT 500").all()
    : status ? d.prepare('SELECT * FROM competitor_reports WHERE status = ? ORDER BY id DESC LIMIT 500').all(String(status))
      : d.prepare("SELECT * FROM competitor_reports WHERE status NOT IN ('Draft','Withdrawn') ORDER BY id DESC LIMIT 500").all();
  return { ok: true, rows: rows.map((r) => staffRow(d, r)) };
}

export function staffDetail(id) {
  const d = db();
  const r = d.prepare("SELECT * FROM competitor_reports WHERE id = ? AND status <> 'Draft'").get(Number(id));
  return r ? { ok: true, report: staffRow(d, r, true) } : null;
}

export function staffMedia(id, mediaId) {
  const m = db().prepare('SELECT m.* FROM competitor_report_media m JOIN competitor_reports r ON r.id = m.report_id WHERE m.id = ? AND m.report_id = ? AND r.status <> ?').get(Number(mediaId), Number(id), 'Draft');
  if (!m) return null;
  const file = path.join(MEDIA_DIR(), path.basename(m.file));
  return fs.existsSync(file) ? { file, mime: m.mime, name: `${reference(id)}-${m.kind}-${m.id}${path.extname(m.file)}` } : null;
}

export function staffMove(id, body, { user, knownItem, notifyShop }) {
  const d = db();
  const r = d.prepare('SELECT * FROM competitor_reports WHERE id = ?').get(Number(id));
  if (!r) return null;
  const to = clean(body?.to, 40);
  if (!(NEXT[r.status] || []).includes(to)) return { ok: false, error: `A report that is ${r.status.toLowerCase()} cannot go to ${to || 'that step'}.` };
  const shopMessage = clean(body?.shopMessage, 1000);
  const note = clean(body?.note, 1000);
  const set = { status: to, shop_message: shopMessage || r.shop_message, office_note: note || r.office_note, updated_at: nowIso() };
  if (to === 'Product asked' && !shopMessage) return { ok: false, error: 'Tell the shop how and where to send the product.' };
  if (to === 'Rejected' && !shopMessage) return { ok: false, error: 'Tell the shop why it is not accepted.' };
  if (to === 'Approved') {
    if (r.kind === 'price') {
      const rate = Number(body?.matchedRate), item = clean(body?.ourItem, 200) || r.our_item, until = clean(body?.matchedUntil, 10);
      if (!item || !knownItem(r.firm, item)) return { ok: false, error: 'Choose which of our products the matched rate is for.' };
      if (!(rate > 0)) return { ok: false, error: 'Write the matched rate.' };
      if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || until < istToday()) return { ok: false, error: 'Choose until when the matched rate holds (today or later).' };
      Object.assign(set, { matched_rate: Math.round(rate * 100) / 100, our_item: item, matched_until: until });
    } else {
      const outcome = clean(body?.outcome, 1000);
      if (!outcome) return { ok: false, error: 'Write what we will do, for the shop to read.' };
      set.outcome_note = outcome;
    }
  }
  if (['Approved', 'Rejected'].includes(to)) Object.assign(set, { decided_by: user?.name || null, decided_at: nowIso() });
  const cols = Object.keys(set);
  d.transaction(() => {
    d.prepare(`UPDATE competitor_reports SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map((c) => set[c]), r.id);
    event(d, r.id, r.status, to, { note: note || null, shopMessage: shopMessage || null, actor: user?.name || null });
  })();
  const after = { ...r, ...set };
  const title = { 'Under review': 'We are checking your report', 'Product asked': 'Please send us the product', 'Product received': 'We got the product', Approved: r.kind === 'price' ? 'Price matched' : 'Thank you, accepted', Rejected: 'Report not accepted' }[to];
  const text = to === 'Approved' && r.kind === 'price'
    ? `${after.our_item}: your rate is now ${after.matched_rate} until ${after.matched_until}.`
    : (to === 'Approved' ? after.outcome_note : shopMessage) || `${r.competitor_product}: ${shopStage(after)}.`;
  try { notifyShop(r.account_id, `${title} (${reference(r.id)})`, text, '/r/better'); } catch {  }
  return { ok: true, report: staffRow(d, d.prepare('SELECT * FROM competitor_reports WHERE id = ?').get(r.id), true) };
}
