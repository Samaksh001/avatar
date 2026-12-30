import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_ROOT } from '../appPaths.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';
import { listWorkbookSheets, parseWorkbookSheet } from './pricing/importParser.mjs';

const SERVICE_COMPLAINT_UPLOAD_DIR = path.join(DATA_ROOT, 'uploads', 'service-complaints');
const EXTENSION_BY_MIME = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };
const MAX_PARSED_SHEET_BASE64_CHARS = Math.floor(1.85 * 1024 * 1024);

function writeUploadedFile(dir, mimeType, contentBase64) {
  fs.mkdirSync(dir, { recursive: true });
  const storagePath = crypto.randomUUID() + (EXTENSION_BY_MIME[mimeType] || '');
  fs.writeFileSync(path.join(dir, storagePath), Buffer.from(contentBase64, 'base64'));
  return storagePath;
}

export async function defaultImportHandler(payload, { actor } = {}) {
  const { reportKey, filename, mimeType, contentBase64, parameters = {} } = payload;
  switch (reportKey) {
    case 'customer-operations-complaint-attachment-upload': {
      if (!Object.hasOwn(EXTENSION_BY_MIME, mimeType)) return { ok: false, error: 'A JPEG, PNG, WebP, or PDF is required.' };
      const storagePath = writeUploadedFile(SERVICE_COMPLAINT_UPLOAD_DIR, mimeType, contentBase64);
      const result = CustomerOps.addComplaintAttachment({
        firm: parameters.firm, complaintId: parameters.complaintId, filename, mimeType,
        storagePath, sourceChannel: 'staff', author: parameters.author || actor,
      });
      if (!result.ok) { try { fs.unlinkSync(path.join(SERVICE_COMPLAINT_UPLOAD_DIR, storagePath)); } catch {  } return result; }
      return { ok: true, id: result.id };
    }
    case 'pricing-import-list-sheets': {
      const buffer = Buffer.from(contentBase64, 'base64');
      return { ok: true, ...listWorkbookSheets(buffer, { filename, mimeType }) };
    }
    case 'pricing-import-parse-sheet': {
      const buffer = Buffer.from(contentBase64, 'base64');
      const sheetIndex = Number.isFinite(Number(parameters.sheetIndex)) ? Number(parameters.sheetIndex) : 0;
      const headerRowIndex = parameters.headerRowIndex === undefined || parameters.headerRowIndex === null ? undefined : Number(parameters.headerRowIndex);
      const parsed = parseWorkbookSheet(buffer, { filename, mimeType, sheetIndex, headerRowIndex });
      const parsedJson = Buffer.from(JSON.stringify(parsed), 'utf8').toString('base64');
      if (parsedJson.length > MAX_PARSED_SHEET_BASE64_CHARS) {
        return { ok: false, error: `This sheet has too much data to import through the local companion in one step. Try splitting the file or removing unused columns, then import again.` };
      }
      return { ok: true, parsedJson };
    }
    default:
      return { ok: false, error: `Unsupported local import reportKey: ${reportKey}` };
  }
}
