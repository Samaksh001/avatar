import { sha256Bytes } from './parquetCodec.mjs';
import { safeSegment } from '../../shared/bridgeProtocol.mjs';

function requiredBucket(bucket) {
  if (!bucket || typeof bucket.put !== 'function' || typeof bucket.get !== 'function' || typeof bucket.delete !== 'function') {
    throw new Error('An R2 bucket binding is required.');
  }
  return bucket;
}

export function buildFileKey({ companyId, category, objectId, filename }) {
  const company = safeSegment(companyId, 'company id');
  const cat = safeSegment(category, 'file category');
  const id = safeSegment(objectId, 'file object id');
  const ext = String(filename || '').match(/\.[a-zA-Z0-9]{1,10}$/)?.[0]?.toLowerCase() || '';
  return `company/${company}/${cat}/${id}${ext}`;
}

export async function putFile(bucket, { companyId, category, objectId, filename, mimeType, bytes }) {
  requiredBucket(bucket);
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) throw new Error('Non-empty file bytes are required.');
  const key = buildFileKey({ companyId, category, objectId, filename });
  const sha256 = await sha256Bytes(bytes);
  await bucket.put(key, bytes, {
    httpMetadata: { contentType: mimeType || 'application/octet-stream', cacheControl: 'private, no-store' },
    customMetadata: { companyId: String(companyId), category: String(category), filename: String(filename || '').slice(0, 255), sha256 },
  });
  return { key, size: bytes.length, sha256, filename: String(filename || '') };
}

export async function getFile(bucket, key) {
  requiredBucket(bucket);
  const object = await bucket.get(key);
  if (!object) return null;
  const bytes = new Uint8Array(await object.arrayBuffer());
  return {
    bytes, size: bytes.length,
    filename: object.customMetadata?.filename || '',
    mimeType: object.httpMetadata?.contentType || 'application/octet-stream',
    sha256: object.customMetadata?.sha256 || null,
  };
}

export async function deleteFile(bucket, key) {
  requiredBucket(bucket);
  await bucket.delete(key);
}
