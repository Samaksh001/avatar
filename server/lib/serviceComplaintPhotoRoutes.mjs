import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import { uploader } from './uploads.mjs';
import * as Media from './serviceComplaintMedia.mjs';
import { ledgerGet } from '../../cloud/native/src/mobileSyncAdapter.mjs';
import { resolveServicePhoneId } from '../../cloud/native/src/serviceMobileAdapter.mjs';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import { stageOf } from './serviceCounts.mjs';

fs.mkdirSync(Media.PHOTO_DIR, { recursive: true });
const upload = uploader({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, Media.PHOTO_DIR),
    filename: (_req, file, cb) => cb(null, crypto.randomUUID() + (Media.PHOTO_TYPES[file.mimetype] || '')),
  }),
  limits: { fileSize: Media.PHOTO_MAX_BYTES, files: 1, fields: 4 },
  fileFilter: (req, file, cb) => { const ok = !!Media.PHOTO_TYPES[file.mimetype]; if (!ok) req.photoRefused = true; cb(null, ok); },
}).single('photo');

function complaintIdOf(db, firm, phoneId) {
  const created = ledgerGet(db, firm, `service-ticket:${phoneId}`);
  if (created?.entity_type === 'service_ticket_create' && created.canonical_ref) return Number(created.canonical_ref);
  return withScopedMetaDb(db, () => resolveServicePhoneId(db, firm, 'service_complaint', phoneId));
}

export function mountServiceComplaintPhotos(router, { serviceContext, handle, fail }) {
  const complaintFor = (s, res, phoneId) => {
    const id = complaintIdOf(s.db, s.firm, phoneId);
    const row = id ? s.db.prepare('SELECT id, service_centre_id, status, fee_hold FROM service_complaints WHERE id=? AND firm=?').get(id, s.firm) : null;
    if (!row) { fail(res, 404, 'This complaint has not reached the office yet. Wait for it to send, then add photos.'); return null; }
    if (s.ownCentre !== null && Number(row.service_centre_id) !== s.ownCentre) { fail(res, 403, 'This complaint is not with your centre.'); return null; }
    // A complaint the centre wrote itself (its fee waits for the office) takes photos at once.
    if (s.ownCentre !== null && !row.fee_hold && stageOf(row.status) === 'notSent') { fail(res, 403, 'The office has not sent you this complaint yet.'); return null; }
    return row;
  };
  const photoFor = (s, res, photoId) => {
    const record = Media.photoRecord(s.db, s.firm, photoId);
    if (!record || (s.ownCentre !== null && Number(record.service_centre_id) !== s.ownCentre)) { fail(res, 404, 'Photo not found.'); return null; }
    return record;
  };
  const mayDelete = (s, record) => s.ownCentre === null || (record.user_id != null && Number(record.user_id) === Number(s.context.row.id));

  router.get('/mobile/service/complaints/:id/photos', handle(async (req, res) => {
    const s = serviceContext(req, res); if (!s) return;
    const c = complaintFor(s, res, req.params.id); if (!c) return;
    const photos = Media.listPhotos(s.db, s.firm, c.id).map((p) => ({
      id: p.id, label: p.label || (p.source_channel === 'whatsapp' ? 'whatsapp' : 'other'), mimeType: p.mime_type || '', name: p.filename,
      source: p.source_channel, by: p.user_name || (p.source_channel === 'whatsapp' ? 'WhatsApp' : 'Office'), at: Date.parse(p.created_at) || 0, canDelete: mayDelete(s, p),
    }));
    return res.json({ ok: true, photos, max: Media.PHOTO_MAX_COUNT, added: Media.countAppPhotos(s.db, c.id) });
  }));

  router.post('/mobile/service/complaints/:id/photos', handle(async (req, res) => {
    const s = serviceContext(req, res); if (!s) return;
    const c = complaintFor(s, res, req.params.id); if (!c) return;
    if (Media.countAppPhotos(s.db, c.id) >= Media.PHOTO_MAX_COUNT) return fail(res, 409, `This complaint already has ${Media.PHOTO_MAX_COUNT} photos. Remove one first.`);
    await new Promise((resolve) => upload(req, res, (error) => {
      if (error) {
        const big = error.code === 'LIMIT_FILE_SIZE' || error.status === 413;
        fail(res, big ? 413 : 400, big ? 'The photo is bigger than 8 MB.' : 'Send one photo in the "photo" field.');
      } else if (!req.file) {
        fail(res, 400, req.photoRefused ? 'Only JPEG, PNG or WebP photos can be added.' : 'Choose a photo to add.');
      } else {
        const label = String(req.body?.label || req.query.label || '').trim().toLowerCase();
        const result = Media.saveAppPhoto({ database: s.db, firm: s.firm, complaintId: c.id, label, file: req.file, user: { id: s.context.row.id, name: s.context.row.name } });
        if (!result.ok) fail(res, result.status || 400, result.error);
        else res.json({ ok: true, id: result.id });
      }
      resolve();
    }));
  }));

  router.get('/mobile/service/photos/:photoId', handle(async (req, res) => {
    const s = serviceContext(req, res); if (!s) return;
    const record = photoFor(s, res, req.params.photoId); if (!record) return;
    const file = Media.photoPath(record);
    if (!fs.existsSync(file)) return fail(res, 404, 'The photo file is missing on the server.');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', 'inline');
    res.type(record.mime_type || 'application/octet-stream');
    return res.sendFile(file);
  }));

  const remove = handle(async (req, res) => {
    const s = serviceContext(req, res); if (!s) return;
    const record = photoFor(s, res, req.params.photoId); if (!record) return;
    if (!mayDelete(s, record)) return fail(res, 403, 'Only the person who added this photo, or the office, can remove it.');
    Media.deletePhoto(s.db, record);
    return res.json({ ok: true });
  });
  router.post('/mobile/service/photos/:photoId/delete', remove);
  router.delete('/mobile/service/photos/:photoId', remove);
}
