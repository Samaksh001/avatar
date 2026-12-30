import dns from 'node:dns/promises';
import net from 'node:net';

export function isPrivateIp(ip) {
  const v = String(ip || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(v)) {
    const [a, b] = v.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  if (net.isIPv6(v)) {
    if (v === '::1' || v === '::') return true;
    // One spelling for every form, so ::ffff:7f00:1 and 0:0:0:0:0:ffff:127.0.0.1 are both read as 127.0.0.1.
    let same = v;
    try { same = new URL(`http://[${v.split('%')[0]}]/`).hostname.slice(1, -1); } catch { return true; }
    if (same === '::1' || same === '::') return true;
    const mapped = /^::(?:ffff:(?:0:)?)?([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(same) || /^64:ff9b::([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(same);
    if (mapped) { const [hi, lo] = [parseInt(mapped[1], 16), parseInt(mapped[2], 16)]; return isPrivateIp(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`); }
    return /^(fe[89ab]|fc|fd|ff)/.test(v);
  }
  return true; 
}

export async function pointsToPrivate(hostname) {
  const h = String(hostname || '').replace(/^\[|\]$/g, '');
  if (net.isIP(h)) return isPrivateIp(h);
  try {
    const found = await dns.lookup(h, { all: true });
    return found.some((r) => isPrivateIp(r.address));
  } catch { return false; } 
}
