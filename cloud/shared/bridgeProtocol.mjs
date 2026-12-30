const text = new TextEncoder();

function bytesToHex(bytes) {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function randomSecret(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function sha256Hex(value) {
  const input = typeof value === 'string' ? text.encode(value) : value;
  return bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', input)));
}

export function canonicalRequest({ method, path, timestamp, nonce, bodyHash }) {
  return [
    'AVATAR-BRIDGE-V1',
    String(method || '').toUpperCase(),
    String(path || ''),
    String(timestamp || ''),
    String(nonce || ''),
    String(bodyHash || '').toLowerCase(),
  ].join('\n');
}

export async function hmacSha256Hex(secret, value) {
  const key = await crypto.subtle.importKey(
    'raw', text.encode(String(secret || '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, text.encode(value));
  return bytesToHex(new Uint8Array(signature));
}

export async function signBridgeRequest({ secret, method, path, timestamp, nonce, rawBody }) {
  const bodyHash = await sha256Hex(rawBody || '');
  const canonical = canonicalRequest({ method, path, timestamp, nonce, bodyHash });
  return `v1=${await hmacSha256Hex(secret, canonical)}`;
}

export function constantTimeEqual(left, right) {
  const a = String(left || '');
  const b = String(right || '');
  let mismatch = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    mismatch |= (a.charCodeAt(index % Math.max(1, a.length)) || 0) ^ (b.charCodeAt(index % Math.max(1, b.length)) || 0);
  }
  return mismatch === 0;
}

export function validTimestamp(timestamp, now = Date.now(), skewMs = 5 * 60_000) {
  const value = Number(timestamp);
  return Number.isSafeInteger(value) && Math.abs(now - value) <= skewMs;
}

export function validNonce(nonce) {
  return /^[A-Za-z0-9_-]{16,160}$/.test(String(nonce || ''));
}

export function safeSegment(value, label = 'id') {
  const result = String(value || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(result)) throw new Error(`Invalid ${label}`);
  return result;
}

export function companyIdFromName(value) {
  const normalized = String(value || '').normalize('NFKC').trim().toLocaleLowerCase();
  return safeSegment(normalized.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''), 'company id derived from company name');
}

export async function verifyBridgeSignature({ secret, method, path, timestamp, nonce, rawBody, suppliedSignature }) {
  if (!validTimestamp(timestamp) || !validNonce(nonce) || !/^v1=[a-f0-9]{64}$/i.test(String(suppliedSignature || ''))) return false;
  const expected = await signBridgeRequest({ secret, method, path, timestamp, nonce, rawBody });
  return constantTimeEqual(expected.toLowerCase(), String(suppliedSignature).toLowerCase());
}
