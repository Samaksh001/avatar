// One way to take uploads: file names in any language, a plain answer when a file is refused, and a check of the first bytes.
import multer from 'multer';
import { openSync, readSync, closeSync } from 'node:fs';

export function uploader(options) {
  const up = multer({ defParamCharset: 'utf8', ...options });
  const maxMb = Math.round((options?.limits?.fileSize || 0) / (1024 * 1024));
  const plain = (e) => {
    if (e?.name !== 'MulterError') return e;
    const tooBig = e.code === 'LIMIT_FILE_SIZE';
    return Object.assign(new Error(tooBig ? `This file is too large. It can be ${maxMb} MB at most.` : 'The file could not be read. Pick it again.'), { status: tooBig ? 413 : 400 });
  };
  return { single: (field) => { const take = up.single(field); return (req, res, next) => take(req, res, (e) => (e ? next(plain(e)) : next())); } };
}

export function fileHead(full, size = 64) {
  try {
    const fd = openSync(full, 'r');
    try { const b = Buffer.alloc(size); const n = readSync(fd, b, 0, size, 0); return b.subarray(0, n); } finally { closeSync(fd); }
  } catch { return Buffer.alloc(0); }
}

/** What the file really is, from its first bytes: 'pdf', 'jpg', 'png', 'webp', 'heic', 'zip', 'ole' or ''. */
export function realKind(head) {
  const b = Buffer.from(head || []);
  const text = (from, to) => b.subarray(from, to).toString('latin1');
  if (text(0, 5) === '%PDF-') return 'pdf';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (text(0, 8) === '\x89PNG\r\n\x1a\n') return 'png';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp';
  if (text(4, 8) === 'ftyp' && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(text(8, 12))) return 'heic';
  if (text(0, 4) === 'PK\x03\x04') return 'zip';
  if (b.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1') return 'ole';
  return '';
}

const NOTICE_TYPES = {
  pdf: ['pdf', 'application/pdf'], jpg: ['jpg', 'image/jpeg'], jpeg: ['jpg', 'image/jpeg'], png: ['png', 'image/png'], webp: ['webp', 'image/webp'],
  xlsx: ['zip', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], docx: ['zip', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xls: ['ole', 'application/vnd.ms-excel'], doc: ['ole', 'application/msword'],
};
export const NOTICE_REFUSED = 'A notice can carry a PDF, a picture (JPG, PNG, WebP), an Excel file or a Word file.';
/** The type of a notice file when its name and its first bytes agree, otherwise null. */
export function noticeFileType(name, head) {
  const ext = /\.([a-z0-9]+)$/i.exec(String(name || ''))?.[1]?.toLowerCase();
  const want = NOTICE_TYPES[ext];
  return want && realKind(head) === want[0] ? { ext: `.${ext}`, mime: want[1] } : null;
}
