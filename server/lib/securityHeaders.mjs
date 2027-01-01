// Browser protections on every response. The page may run only our own program
// files and load only from the places named below. The small scripts written
// inside index.html and offline.html are allowed by their fingerprint (hash),
// read from the built files and read again whenever those files change.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const hashOf = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

// Two buttons are written as onclick="…": Print on the packing slip and the LR
// list, Retry on the offline page. Only these exact words may run that way.
const BUTTON_WORDS = ['print()', 'location.reload()'];

// Browsers hash a script after turning CRLF into LF.
export function inlineScriptHashes(html) {
  const found = [];
  for (const m of String(html).replace(/\r\n?/g, '\n').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/\bsrc\s*=/i.test(m[1]) && m[2]) found.push(hashOf(m[2]));
  }
  return [...new Set(found)];
}

export function contentSecurityPolicy(hashes = []) {
  return [
    "default-src 'self'",
    // wasm: the 3D viewer's model unpacker.
    ["script-src 'self' 'wasm-unsafe-eval' 'unsafe-hashes'", ...BUTTON_WORDS.map(hashOf), ...hashes].join(' '),
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    // arcgisonline: the area map's tiles.
    "img-src 'self' data: blob: https://server.arcgisonline.com",
    "font-src 'self' data:",
    "media-src 'self' data: blob:",
    // 127.0.0.1: the owner's page asks the Sync on the same PC.
    "connect-src 'self' data: blob: http://127.0.0.1:*",
    "frame-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

export const SECURITY_HEADERS = Object.freeze({
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), bluetooth=(), interest-cohort=()',
});

/** For a page changed while it is served (the company's own name and look): allows the scripts in exactly that page. */
export function allowScriptsIn(res, html) {
  res.setHeader('Content-Security-Policy', contentSecurityPolicy(inlineScriptHashes(html)));
}

export function createPagePolicy(distPath) {
  const files = distPath ? ['index.html', 'offline.html'].map((f) => path.join(distPath, f)) : [];
  let seen = null; let policy = contentSecurityPolicy();
  return () => {
    const stamp = files.map((f) => { const s = statSync(f, { throwIfNoEntry: false }); return s ? `${s.mtimeMs}:${s.size}:${s.ino}` : '-'; }).join('|');
    if (stamp !== seen) {
      try {
        policy = contentSecurityPolicy([...new Set(files.flatMap((f) => (statSync(f, { throwIfNoEntry: false }) ? inlineScriptHashes(readFileSync(f, 'utf8')) : [])))]);
        seen = stamp;
      } catch { /* a file mid-swap: keep the last good rules and look again next time */ }
    }
    return policy;
  };
}

export function applySecurityHeaders(app, { distPath = null } = {}) {
  const pagePolicy = createPagePolicy(distPath);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    res.setHeader('Content-Security-Policy', pagePolicy());
    next();
  });
}
