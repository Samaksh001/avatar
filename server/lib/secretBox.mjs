// Locks small secrets (payment keys) before they are written to the data folder. The key itself is kept outside the data folder,
// so a copy or a backup of the data does not open them. Set AVATAR_SECRET_KEY to keep the key somewhere else yourself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const MARK = 'locked:v1:';
const keyFile = () => process.env.AVATAR_SECRET_KEY_FILE || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.config'), 'Avatar', 'secret.key');
function key(create) {
  const own = String(process.env.AVATAR_SECRET_KEY || '').trim();
  if (own) return crypto.createHash('sha256').update(own).digest();
  const file = keyFile();
  if (create && !fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try { fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' }); } catch (e) { if (e?.code !== 'EEXIST') throw e; }
  }
  const text = fs.readFileSync(file, 'utf8').trim();
  if (!/^[0-9a-f]{64}$/i.test(text)) throw new Error('The secret key file is damaged.');
  return Buffer.from(text, 'hex');
}

export const isLocked = (v) => typeof v === 'string' && v.startsWith(MARK);
export function lock(plain) {
  if (!plain || isLocked(plain)) return plain;
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(true), iv);
  const body = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return MARK + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
/** An unlocked old value comes back as it is. A value locked with another key comes back empty: type the secret again. */
export function unlock(value) {
  if (!isLocked(value)) return value || '';
  try {
    const b = Buffer.from(value.slice(MARK.length), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', key(false), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return ''; }
}
