
export const ORDER_LINK_DAYS = 7;
const PURPOSE = 'avatar-order-link-v1';

const toB64Url = (bytes) => {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64Url = (value) => {
  const text = atob(String(value).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(value).length + 3) % 4));
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
};

async function keyFor(secret) {
  if (!secret) throw new Error('The order-link secret is not configured');
  const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${PURPOSE}|${secret}`));
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function sealOrderLink({ companyId, ledger }, secret, { now = Date.now(), days = ORDER_LINK_DAYS } = {}) {
  if (!companyId || !ledger) throw new Error('companyId and ledger are required');
  const payload = JSON.stringify({ v: 1, c: String(companyId), l: String(ledger), e: Math.floor(now / 1000) + days * 86400 });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(secret), new TextEncoder().encode(payload)));
  const out = new Uint8Array(iv.length + sealed.length);
  out.set(iv); out.set(sealed, iv.length);
  return toB64Url(out);
}

export async function openOrderLink(token, secret, { now = Date.now() } = {}) {
  const invalid = { ok: false, error: 'This order link is not valid. Ask Avatar on WhatsApp for a new one.' };
  if (!token || typeof token !== 'string' || token.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(token)) return invalid;
  let payload;
  try {
    const bytes = fromB64Url(token);
    if (bytes.length < 13 + 16) return invalid;
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await keyFor(secret), bytes.slice(12));
    payload = JSON.parse(new TextDecoder().decode(plain));
  } catch { return invalid; }
  if (payload?.v !== 1 || !payload.c || !payload.l || !Number.isFinite(payload.e)) return invalid;
  if (payload.e * 1000 < now) return { ok: false, expired: true, error: 'This order link has expired. Send "order" to Avatar on WhatsApp for a new one.' };
  return { ok: true, companyId: payload.c, ledger: payload.l, expiresAt: new Date(payload.e * 1000).toISOString() };
}
