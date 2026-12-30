import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DATA_ROOT } from '../appPaths.mjs';
import * as Provider from './whatsappProvider.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';
import { withScopedMetaDb } from './metaDbRuntime.mjs';

const clean = (v) => String(v ?? '').trim();

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };
export async function captureWhatsAppComplaintMedia({ firm, complaintId, media, settings, author }) {
  if (!media?.id) return { ok: false, error: 'No Meta media ID was supplied.' };
  const received = await Provider.downloadMedia({ mediaId: media.id, cfg: settings, maxBytes: MAX_BYTES });
  if (!received.ok) return received;
  if (!ALLOWED.has(received.mimeType)) return { ok: false, error: 'Only JPEG, PNG, WebP, and PDF complaint attachments are accepted.' };
  const dir = path.join(DATA_ROOT, 'uploads', 'service-complaints');
  fs.mkdirSync(dir, { recursive: true });
  const storedName = `${randomUUID()}${EXT[received.mimeType] || ''}`;
  fs.writeFileSync(path.join(dir, storedName), received.bytes, { flag: 'wx' });
  const linked = CustomerOps.addComplaintAttachment({ firm, complaintId, filename: media.filename || `whatsapp-complaint${EXT[received.mimeType] || ''}`, mimeType: received.mimeType, storagePath: storedName, sourceChannel: 'whatsapp', author });
  if (!linked.ok) { try { fs.unlinkSync(path.join(dir, storedName)); } catch {} return linked; }
  return { ok: true, attachmentId: linked.id };
}

export const PHOTO_DIR = path.join(DATA_ROOT, 'uploads', 'service-complaints');
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export const PHOTO_MAX_COUNT = 6;
export const PHOTO_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
export const PHOTO_LABELS = { bill: 'Bill', warranty: 'Warranty card', product: 'Product' };
const APP_CHANNEL = 'service-app';

export function looksLikePhoto(bytes, mimeType) {
  if (!bytes || bytes.length < 12) return false;
  if (mimeType === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === 'image/png') return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (mimeType === 'image/webp') return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

function ensurePhotoTable(database) {
  database.exec('CREATE TABLE IF NOT EXISTS service_attachment_uploads (attachment_id INTEGER PRIMARY KEY, label TEXT NOT NULL, user_id INTEGER, user_name TEXT, created_at TEXT NOT NULL)');
}
const removeFile = (name) => { try { if (name) fs.unlinkSync(path.join(PHOTO_DIR, path.basename(name))); } catch {  } };

export function countAppPhotos(database, complaintId) {
  return Number(database.prepare("SELECT count(*) n FROM service_attachments WHERE complaint_id=? AND source_channel=?").get(Number(complaintId), APP_CHANNEL)?.n || 0);
}

export function saveAppPhoto({ database, firm, complaintId, label, file, user }) {
  const refuse = (error, status = 400) => { removeFile(file?.filename); return { ok: false, status, error }; };
  if (!file?.filename) return refuse('Choose a photo (JPEG, PNG or WebP, up to 8 MB).');
  if (!PHOTO_TYPES[file.mimetype]) return refuse('Only JPEG, PNG or WebP photos can be added.');
  let head;
  try { const fd = fs.openSync(path.join(PHOTO_DIR, path.basename(file.filename)), 'r'); head = Buffer.alloc(16); fs.readSync(fd, head, 0, 16, 0); fs.closeSync(fd); } catch { return refuse('The photo could not be read. Try again.'); }
  if (!looksLikePhoto(head, file.mimetype)) return refuse('That file is not a photo.');
  const kind = PHOTO_LABELS[label] ? label : 'product';
  ensurePhotoTable(database);
  if (countAppPhotos(database, complaintId) >= PHOTO_MAX_COUNT) return refuse(`This complaint already has ${PHOTO_MAX_COUNT} photos. Remove one first.`, 409);
  const author = clean(user?.name) || 'Service app';
  const linked = withScopedMetaDb(database, () => CustomerOps.addComplaintAttachment({ firm, complaintId, filename: `${PHOTO_LABELS[kind]} photo${PHOTO_TYPES[file.mimetype]}`, mimeType: file.mimetype, storagePath: path.basename(file.filename), sourceChannel: APP_CHANNEL, author }));
  if (!linked?.ok) return refuse(linked?.error || 'The photo could not be saved.');
  database.prepare('INSERT OR REPLACE INTO service_attachment_uploads (attachment_id,label,user_id,user_name,created_at) VALUES (?,?,?,?,?)').run(linked.id, kind, user?.id ?? null, author, new Date().toISOString());
  return { ok: true, id: linked.id };
}

export function listPhotos(database, firm, complaintId) {
  ensurePhotoTable(database);
  return database.prepare(`SELECT a.id, a.filename, a.mime_type, a.source_channel, a.created_at, u.label, u.user_id, u.user_name
    FROM service_attachments a JOIN service_complaints c ON c.id=a.complaint_id LEFT JOIN service_attachment_uploads u ON u.attachment_id=a.id
    WHERE a.complaint_id=? AND c.firm=? ORDER BY a.created_at, a.id`).all(Number(complaintId), firm);
}

export function photoRecord(database, firm, attachmentId) {
  ensurePhotoTable(database);
  return database.prepare(`SELECT a.*, c.service_centre_id, u.user_id
    FROM service_attachments a JOIN service_complaints c ON c.id=a.complaint_id LEFT JOIN service_attachment_uploads u ON u.attachment_id=a.id
    WHERE a.id=? AND c.firm=?`).get(Number(attachmentId), firm) || null;
}
export const photoPath = (record) => path.join(PHOTO_DIR, path.basename(String(record.storage_path || '')));

export function deletePhoto(database, record) {
  database.prepare('DELETE FROM service_attachment_uploads WHERE attachment_id=?').run(record.id);
  database.prepare('DELETE FROM service_attachments WHERE id=?').run(record.id);
  removeFile(record.storage_path);
  return { ok: true };
}
