const MANIFEST_KEY = 'release/avatar-sync/latest.json';
const BUILD_PREFIX = 'release/avatar-sync/';

function requiredBucket(bucket) {
  if (!bucket || typeof bucket.get !== 'function') throw new Error('An R2 bucket binding is required.');
  return bucket;
}

export function releaseKeyFor(filename) {
  const name = String(filename || '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.zip$/.test(name)) throw new Error('A release filename must be a plain .zip name.');
  return `${BUILD_PREFIX}${name}`;
}

export async function readManifest(bucket) {
  requiredBucket(bucket);
  const object = await bucket.get(MANIFEST_KEY);
  if (!object) return null;
  try {
    const manifest = JSON.parse(await object.text());
    if (!manifest?.filename || !manifest?.sha256) return null;
    return {
      version: String(manifest.version || ''),
      filename: String(manifest.filename),
      sha256: String(manifest.sha256).toLowerCase(),
      sizeBytes: Number(manifest.sizeBytes) || 0,
      buildDate: String(manifest.buildDate || ''),
      platform: String(manifest.platform || 'windows-x64'),
      notes: String(manifest.notes || ''),
      minimumSupportedVersion: String(manifest.minimumSupportedVersion || ''),
    };
  } catch { return null; }
}

export async function readBuild(bucket, filename) {
  requiredBucket(bucket);
  const object = await bucket.get(releaseKeyFor(filename));
  if (!object) return null;
  return object;
}
