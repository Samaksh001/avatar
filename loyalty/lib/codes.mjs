// Product codes: 8 random letters/digits + 1 check character, in Crockford's
// alphabet (no I, L, O, U, so nothing is mistaken when typed by hand).
// 32^8 = 1.1 trillion possible codes: with even a million printed, a guess is
// right about once in a million tries, and wrong tries are rate-limited.
// The check character catches almost every typing slip before it reaches the
// database. Printed as "7Q2K 9RTM X"; the QR holds <public url>/q/7Q2K9RTMX.
import { randomBytes } from 'node:crypto';

const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CHECK = ALPHA + '*~$=U'; // Crockford's 37-symbol check set

export function checkChar(body) {
  let n = 0n;
  for (const c of body) n = n * 32n + BigInt(ALPHA.indexOf(c));
  return CHECK[Number(n % 37n)];
}

export function newCode() {
  const bytes = randomBytes(8);
  let body = '';
  for (const b of bytes) body += ALPHA[b & 31];
  const c = checkChar(body);
  // Keep codes made of letters and digits only (easier to type and print).
  return /[*~$=]/.test(c) ? newCode() : body + c;
}

// Whatever the person typed or the camera read: a URL, spaces, dashes,
// lower case, O for 0, I/L for 1.
export function normalize(input) {
  let s = String(input || '').trim();
  const m = s.match(/\/q\/([A-Za-z0-9 -]+)/);
  if (m) s = m[1];
  s = s.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return s;
}

export function isWellFormed(code) {
  if (!/^[0-9A-HJKMNP-TV-Z]{8}[0-9A-Z*~$=]$/.test(code)) return false;
  return checkChar(code.slice(0, 8)) === code[8];
}

export const pretty = (code) => `${code.slice(0, 4)} ${code.slice(4, 8)} ${code.slice(8)}`;
