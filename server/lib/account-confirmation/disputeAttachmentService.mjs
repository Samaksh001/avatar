import fs from 'node:fs';
import * as Store from './accountConfirmationStore.mjs';
import { resolvePortalSession } from './otpService.mjs';

function reject(filePath, error) {
  try { fs.unlinkSync(filePath); } catch {  }
  return { ok: false, error };
}

const MAGIC_CHECKS = [
  (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, 
  (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47, 
  (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP',
  (b) => b.toString('ascii', 0, 5) === '%PDF-',
  (b) => b.toString('ascii', 4, 8) === 'ftyp' && ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'].includes(b.toString('ascii', 8, 12)),
];
function looksLikeAllowedFileType(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    if (bytesRead < 12) return false;
    return MAGIC_CHECKS.some((test) => test(buf));
  } finally {
    fs.closeSync(fd);
  }
}
const BAD_FILE_TYPE_ERROR = 'That file does not look like a supported image or PDF (JPEG/PNG/WebP/HEIC/PDF). It may be renamed or corrupted — please upload the original file.';

export function attachAsRetailer({ sessionToken, disputeId, disputeItemId, file }) {
  const session = resolvePortalSession(sessionToken);
  if (!session) return reject(file.path, 'Your session has expired. Please verify your phone number again.');
  const dispute = Store.getDispute(Number(disputeId));
  if (!dispute || dispute.request_id !== session.request_id) return reject(file.path, 'Dispute not found.');
  if (disputeItemId != null) {
    const items = Store.listDisputeItems(dispute.id);
    if (!items.some((i) => i.id === Number(disputeItemId))) return reject(file.path, 'That item does not belong to this dispute.');
  }
  const settings = Store.getSettings();
  if (file.size > settings.max_attachment_mb * 1024 * 1024) {
    return reject(file.path, `File exceeds the ${settings.max_attachment_mb}MB limit.`);
  }
  if (!looksLikeAllowedFileType(file.path)) return reject(file.path, BAD_FILE_TYPE_ERROR);
  const id = Store.insertAttachment({
    disputeId: dispute.id, disputeItemId: disputeItemId != null ? Number(disputeItemId) : null,
    originalFileName: file.originalname, storedPath: file.path, mimeType: file.mimetype, sizeBytes: file.size,
    uploadedByType: 'retailer', uploadedBy: session.phone_normalized,
  });
  return { ok: true, id };
}

export function attachAsStaff({ disputeId, disputeItemId, file, uploadedBy }) {
  const dispute = Store.getDispute(Number(disputeId));
  if (!dispute) return reject(file.path, 'Dispute not found.');
  if (!looksLikeAllowedFileType(file.path)) return reject(file.path, BAD_FILE_TYPE_ERROR);
  const id = Store.insertAttachment({
    disputeId: dispute.id, disputeItemId: disputeItemId != null ? Number(disputeItemId) : null,
    originalFileName: file.originalname, storedPath: file.path, mimeType: file.mimetype, sizeBytes: file.size,
    uploadedByType: 'staff', uploadedBy: uploadedBy || null,
  });
  return { ok: true, id };
}

export function getAttachmentForRetailerDownload(sessionToken, attachmentId) {
  const session = resolvePortalSession(sessionToken);
  if (!session) return { ok: false, error: 'Your session has expired.' };
  const attachment = Store.getAttachment(Number(attachmentId));
  if (!attachment) return { ok: false, error: 'Attachment not found.' };
  const dispute = Store.getDispute(attachment.dispute_id);
  if (!dispute || dispute.request_id !== session.request_id) return { ok: false, error: 'Attachment not found.' };
  if (!fs.existsSync(attachment.stored_path)) return { ok: false, error: 'File is no longer available.' };
  return { ok: true, attachment };
}

export function getAttachmentForStaffDownload(attachmentId) {
  const attachment = Store.getAttachment(Number(attachmentId));
  if (!attachment) return { ok: false, error: 'Attachment not found.' };
  if (!fs.existsSync(attachment.stored_path)) return { ok: false, error: 'File is no longer available.' };
  return { ok: true, attachment };
}
