import { activateVerifiedPartition, partitionObjectKey, verifyStagedPartition } from './lifecyclePolicy.mjs';
import { sha256Bytes } from './parquetCodec.mjs';
import { stableJson } from './canonicalJson.mjs';

const SHA256 = /^[a-f0-9]{64}$/;
const POINTER_SCHEMA_VERSION = 'history-active-pointer-v1';
const encoder = new TextEncoder();

function fail(message) { throw new Error(message); }
function exactInteger(value, label) {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 0) fail(`Invalid ${label}`);
  return result;
}
function exactHash(value, label) {
  const result = String(value || '').toLowerCase();
  if (!SHA256.test(result)) fail(`Invalid ${label}`);
  return result;
}
function requiredBucket(bucket) {
  if (!bucket || typeof bucket.put !== 'function' || typeof bucket.head !== 'function' || typeof bucket.get !== 'function') fail('Historical R2 bucket binding is required');
  return bucket;
}
function requiredReadableBucket(bucket) {
  if (!bucket || typeof bucket.get !== 'function') fail('Historical R2 read binding is required');
  return bucket;
}
function canonicalStaged(manifest) {
  if (!manifest || manifest.status !== 'staged') fail('Only a staged historical manifest can be uploaded');
  const expectedKey = partitionObjectKey(manifest);
  if (manifest.objectKey !== expectedKey) fail('Historical manifest object key is not canonical');
  return manifest;
}
function canonicalScope({ companyId, dataFamily, period, schemaVersion }) {
  const key = partitionObjectKey({ companyId, dataFamily, period, schemaVersion, version: 1 });
  const match = /^history\/company=([^/]+)\/family=([^/]+)\/fy=([^/]+)\/month=(\d{6})\/schema=([^/]+)\/version=1\/data\.parquet$/.exec(key);
  if (!match) fail('Historical partition scope could not be canonicalized');
  return Object.freeze({ companyId: match[1], dataFamily: match[2], fiscalYear: match[3], period: match[4], schemaVersion: match[5], pointerKey: `${key.slice(0, key.lastIndexOf('/version='))}/active.json` });
}
function pointerKey(manifest) {
  return canonicalScope(manifest).pointerKey;
}
function hashBytes(hash) {
  const result = new Uint8Array(32);
  for (let index = 0; index < result.length; index += 1) result[index] = Number.parseInt(hash.slice(index * 2, (index + 1) * 2), 16);
  return result.buffer;
}
function partitionMetadata(manifest, byteLength) {
  return {
    format: 'avatar-normalized-parquet-v1',
    contentHash: manifest.contentHash,
    rowCount: String(manifest.rowCount),
    schemaVersion: manifest.schemaVersion,
    sourceSyncId: manifest.sourceSyncId,
    version: String(manifest.version),
    byteLength: String(byteLength),
  };
}
function assertPartitionMetadata(object, manifest, byteLength) {
  if (!object) fail('Historical R2 object is missing');
  const metadata = object.customMetadata || {};
  if (object.key !== manifest.objectKey || exactInteger(object.size, 'historical object size') !== byteLength) fail('Historical R2 object identity or size mismatch');
  if (metadata.format !== 'avatar-normalized-parquet-v1' || metadata.contentHash !== manifest.contentHash || metadata.rowCount !== String(manifest.rowCount) || metadata.schemaVersion !== manifest.schemaVersion || metadata.sourceSyncId !== manifest.sourceSyncId || metadata.version !== String(manifest.version) || metadata.byteLength !== String(byteLength)) fail('Historical R2 object metadata mismatch');
}
function priorVersionFrom(pointer) {
  const version = pointer?.version;
  return version === undefined || version === null ? null : Number(version);
}
function readActivePointer(pointer, scope) {
  if (!pointer || typeof pointer !== 'object' || Array.isArray(pointer)) fail('Historical active pointer is invalid');
  const version = exactInteger(pointer.version, 'active pointer version');
  if (version < 1) fail('Active pointer version must be positive');
  const rowCount = exactInteger(pointer.rowCount, 'active pointer row count');
  const contentHash = exactHash(pointer.contentHash, 'active pointer content hash');
  const priorActiveVersion = pointer.priorActiveVersion === undefined || pointer.priorActiveVersion === null ? null : exactInteger(pointer.priorActiveVersion, 'prior active pointer version');
  if (priorActiveVersion !== null && (priorActiveVersion < 1 || priorActiveVersion >= version)) fail('Historical active pointer prior version is invalid');
  const expectedObjectKey = partitionObjectKey({ ...scope, version });
  if (pointer.schema !== POINTER_SCHEMA_VERSION || pointer.companyId !== scope.companyId || pointer.dataFamily !== scope.dataFamily || pointer.period !== scope.period || pointer.fiscalYear !== scope.fiscalYear || pointer.schemaVersion !== scope.schemaVersion || pointer.objectKey !== expectedObjectKey) fail('Historical active pointer scope or object identity mismatch');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(String(pointer.activatedAt || '')) || Number.isNaN(Date.parse(pointer.activatedAt))) fail('Historical active pointer activation timestamp is invalid');
  return Object.freeze({ schema: POINTER_SCHEMA_VERSION, companyId: scope.companyId, dataFamily: scope.dataFamily, period: scope.period, fiscalYear: scope.fiscalYear, schemaVersion: scope.schemaVersion, version, objectKey: expectedObjectKey, contentHash, rowCount, activatedAt: pointer.activatedAt, priorActiveVersion });
}
function assertReadablePartition(object, pointer) {
  if (!object || typeof object.arrayBuffer !== 'function') fail('Historical active R2 object body is missing');
  const metadata = object.customMetadata || {};
  const byteLength = exactInteger(metadata.byteLength, 'historical active object byte length');
  if (object.key !== pointer.objectKey || exactInteger(object.size, 'historical active object size') !== byteLength) fail('Historical active R2 object identity or size mismatch');
  if (metadata.format !== 'avatar-normalized-parquet-v1' || metadata.contentHash !== pointer.contentHash || metadata.rowCount !== String(pointer.rowCount) || metadata.schemaVersion !== pointer.schemaVersion || metadata.version !== String(pointer.version) || typeof metadata.sourceSyncId !== 'string' || metadata.sourceSyncId.length < 1) fail('Historical active R2 object metadata mismatch');
}

export async function uploadAndVerifyHistoricalPartition({ bucket, codec, manifest, fields, rows, encoded: suppliedEncoded = null, allowExistingExact = false }) {
  const store = requiredBucket(bucket);
  const staged = canonicalStaged(manifest);
  if (!codec || typeof codec.encode !== 'function' || typeof codec.inspect !== 'function') fail('Historical Parquet codec is required');
  const encoded = await codec.encode({ fields, rows });
  if (encoded.rowCount !== staged.rowCount || exactHash(encoded.contentHash, 'encoded content hash') !== staged.contentHash) fail('Historical manifest does not match the normalized Parquet payload');
  const written = await store.put(staged.objectKey, encoded.bytes, {
    onlyIf: { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/vnd.apache.parquet', cacheControl: 'private, no-store' },
    customMetadata: partitionMetadata(staged, encoded.bytes.byteLength),
    sha256: hashBytes(encoded.contentHash),
  });
  if (!written) fail('Historical partition already exists and is immutable');
  assertPartitionMetadata(written, staged, encoded.bytes.byteLength);
  const head = await store.head(staged.objectKey);
  assertPartitionMetadata(head, staged, encoded.bytes.byteLength);
  const object = await store.get(staged.objectKey);
  if (!object || typeof object.arrayBuffer !== 'function') fail('Historical R2 object body is missing');
  assertPartitionMetadata(object, staged, encoded.bytes.byteLength);
  const bytes = new Uint8Array(await object.arrayBuffer());
  if (exactHash(await sha256Bytes(bytes), 'downloaded content hash') !== staged.contentHash) fail('Historical R2 object content hash mismatch');
  const inspected = await codec.inspect(bytes);
  if (inspected.rowCount !== staged.rowCount) fail('Historical R2 Parquet row count mismatch');
  return verifyStagedPartition(staged, { objectKey: staged.objectKey, contentHash: staged.contentHash, rowCount: inspected.rowCount, schemaVersion: staged.schemaVersion, verifiedAt: new Date().toISOString() });
}

export async function activateHistoricalPartition({ bucket, verifiedManifest, activatedAt = new Date().toISOString() }) {
  const store = requiredBucket(bucket);
  if (!verifiedManifest || verifiedManifest.status !== 'verified') fail('Only a verified historical manifest can be activated');
  const key = pointerKey(verifiedManifest);
  const previousObject = await store.head(key);
  let previous = null;
  if (previousObject) {
    const previousBody = await store.get(key);
    if (!previousBody || typeof previousBody.json !== 'function') fail('Historical active pointer body is missing');
    previous = await previousBody.json();
    if (previous?.schema !== POINTER_SCHEMA_VERSION || previous?.companyId !== verifiedManifest.companyId || previous?.dataFamily !== verifiedManifest.dataFamily || previous?.period !== verifiedManifest.period) fail('Historical active pointer scope mismatch');
  }
  const active = activateVerifiedPartition(verifiedManifest, { activatedAt, priorActiveVersion: priorVersionFrom(previous) });
  const pointer = Object.freeze({ schema: POINTER_SCHEMA_VERSION, companyId: active.companyId, dataFamily: active.dataFamily, period: active.period, fiscalYear: active.fiscalYear, schemaVersion: active.schemaVersion, version: active.version, objectKey: active.objectKey, contentHash: active.contentHash, rowCount: active.rowCount, activatedAt: active.activatedAt, priorActiveVersion: active.priorActiveVersion });
  const body = encoder.encode(stableJson(pointer));
  const written = await store.put(key, body, {
    onlyIf: previousObject ? { etagMatches: previousObject.etag } : { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: 'private, no-store' },
    customMetadata: { schema: POINTER_SCHEMA_VERSION, contentHash: pointer.contentHash, version: String(pointer.version), rowCount: String(pointer.rowCount) },
  });
  if (!written) fail('Historical active pointer changed concurrently; retry from the latest verified state');
  const current = await store.get(key);
  if (!current || typeof current.json !== 'function') fail('Historical active pointer could not be read back');
  const readBack = await current.json();
  if (stableJson(readBack) !== stableJson(pointer)) fail('Historical active pointer verification mismatch');
  return Object.freeze({ active, pointerKey: key, pointer });
}

export function historicalActivePointerKey(manifest) {
  return pointerKey(canonicalStaged(manifest));
}

export function historicalActivePointerKeyFor(scope) {
  return canonicalScope(scope).pointerKey;
}

export async function readActiveHistoricalPointer({ bucket, companyId, dataFamily, period, schemaVersion }) {
  const store = requiredReadableBucket(bucket);
  const scope = canonicalScope({ companyId, dataFamily, period, schemaVersion });
  const pointerObject = await store.get(scope.pointerKey);
  if (!pointerObject) return null;
  if (typeof pointerObject.json !== 'function') fail('Historical active pointer body is missing');
  return readActivePointer(await pointerObject.json(), scope);
}

export async function readActiveHistoricalPartition({ bucket, codec, companyId, dataFamily, period, schemaVersion, fields }) {
  const store = requiredReadableBucket(bucket);
  if (!codec || typeof codec.inspect !== 'function' || typeof codec.decode !== 'function') fail('Historical Parquet read codec is required');
  const pointer = await readActiveHistoricalPointer({ bucket: store, companyId, dataFamily, period, schemaVersion });
  if (!pointer) return null;
  const object = await store.get(pointer.objectKey);
  assertReadablePartition(object, pointer);
  const bytes = new Uint8Array(await object.arrayBuffer());
  if (exactHash(await sha256Bytes(bytes), 'downloaded active content hash') !== pointer.contentHash) fail('Historical active R2 object content hash mismatch');
  const inspected = await codec.inspect(bytes);
  if (inspected.rowCount !== pointer.rowCount) fail('Historical active R2 Parquet row count mismatch');
  const rows = await codec.decode({ fields, bytes });
  if (rows.length !== pointer.rowCount) fail('Historical active R2 Parquet decoded row count mismatch');
  return Object.freeze({ pointer, rows });
}
