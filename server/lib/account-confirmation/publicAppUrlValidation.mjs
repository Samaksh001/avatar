import net from 'node:net';
import { isPrivateIp, pointsToPrivate } from '../privateAddress.mjs';
const PLACEHOLDER_PATTERNS = [
  /example\.(com|org|net)/i, /yourdomain/i, /changeme/i, /placeholder/i,
  /localhost/i, /127\.0\.0\.1/, /0\.0\.0\.0/, /::1/,
];
const TUNNEL_PATTERNS = [
  /\.ngrok(-free)?\.(app|io)$/i, /\.trycloudflare\.com$/i, /\.loca\.lt$/i,
  /\.serveo\.net$/i, /\.localtunnel\.me$/i, /\.pagekite\.me$/i,
];

function parseUrl(raw) {
  try { return new URL(raw); } catch { return null; }
}

/** An office-only address: a name without a dot (https://shop), .local, or a home or office network number. */
const officeOnly = (name) => {
  const host = name.replace(/^\[|\]$|\.$/g, '');
  return net.isIP(host) ? isPrivateIp(host) : !host.includes('.') || /\.(local|lan|internal|home|localhost)$/.test(host);
};

export function isUsablePublicUrl(raw) {
  const url = parseUrl(raw);
  if (!url) return false;
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1') return false;
  if (url.protocol === 'http:' || url.username || url.password || officeOnly(host)) return false;
  return true;
}

/** allowPath: only the order page may be on a page of its own (https://shop.in/order). */
export function validatePublicAppUrl(raw, { allowPath = false } = {}) {
  const errors = [];
  const warnings = [];
  const value = String(raw || '').trim().replace(/\/+$/, '');
  if (!value) return { ok: false, errors: ['A public web address is required.'], warnings, value };

  const url = parseUrl(value);
  if (!url) { errors.push('This is not a web address. Write it like https://app.your-company.in.'); return { ok: false, errors, warnings, value }; }

  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1') {
    errors.push('localhost is only this PC. A shop\'s phone needs a real public address.');
  } else if (!host || host.includes('..')) {
    errors.push('This is not a web address. Write it like https://app.your-company.in.');
  } else if (officeOnly(host)) {
    errors.push(`"${host}" works only inside your office. Shops need an address on the internet, like https://app.your-company.in.`);
  }
  if (url.protocol !== 'https:') {
    errors.push(url.protocol === 'http:' ? 'The address must start with https://, so links sent to shops are safe.' : `Unsupported protocol "${url.protocol}".`);
  }
  if (PLACEHOLDER_PATTERNS.some((p) => p.test(host)) && host !== 'localhost' && !/^(127\.|0\.0\.0\.0|::1)/.test(host)) {
    errors.push(`"${host}" looks like a placeholder/example domain, not a real address.`);
  }
  if (TUNNEL_PATTERNS.some((p) => p.test(host))) {
    warnings.push(`"${host}" looks like a temporary tunnel service (ngrok/Cloudflare Tunnel/localtunnel/etc.) — these URLs rotate and expire; fine for testing, not for production use.`);
  }
  if (url.username || url.password) {
    errors.push('Take the user name and password out of the address. Every shop would see them.');
  } else if (/[?#]/.test(value) || (!allowPath && url.pathname !== '/')) {
    errors.push(allowPath ? 'Take everything after ? or # out of the address.' : `Write only the first part of the address: ${url.origin}. The app adds the page itself.`);
  }

  return { ok: errors.length === 0, errors, warnings, value: errors.length || allowPath ? value : url.origin };
}

async function probe(url, { timeoutMs = 6000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: controller.signal });
    return { reachable: true, status: res.status };
  } catch (err) {
    return { reachable: false, error: err.name === 'AbortError' ? `Timed out after ${timeoutMs}ms` : (err.message || String(err)) };
  } finally { clearTimeout(timer); }
}

export async function testPublicAppUrlReachability(raw) {
  const validation = validatePublicAppUrl(raw);
  if (!validation.ok) return { ok: false, error: 'URL failed validation -- fix that first.', validation };
  const base = validation.value;
  if (await pointsToPrivate(new URL(base).hostname)) return { ok: false, error: 'This address points to a local or private network -- a retailer\'s phone can never reach it.', validation };
  const [root, confirmPage, apiHealth] = await Promise.all([
    probe(base),
    probe(`${base}/confirm-account`),
    probe(`${base}/api/public/brand`), 
  ]);
  const allReachable = root.reachable && confirmPage.reachable && apiHealth.reachable;
  return {
    ok: allReachable, validation,
    checks: { root, confirmPage: { ...confirmPage, url: `${base}/confirm-account` }, api: { ...apiHealth, url: `${base}/api/public/brand` } },
    previewLink: `${base}/confirm-account?token=PREVIEW-TOKEN-EXAMPLE`,
  };
}
