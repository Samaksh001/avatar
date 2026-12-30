
// Where to look: the whole photo, then its middle (a label is often small in
// a big gallery photo), then each half. Rects in source pixels.
export function cropsFor(w, h) {
  const mid = (f) => ({ sx: Math.round((w * (1 - f)) / 2), sy: Math.round((h * (1 - f)) / 2), sw: Math.round(w * f), sh: Math.round(h * f) });
  return [{ sx: 0, sy: 0, sw: w, sh: h }, mid(0.6), mid(0.35),
    w >= h ? { sx: 0, sy: 0, sw: Math.round(w / 2), sh: h } : { sx: 0, sy: 0, sw: w, sh: Math.round(h / 2) },
    w >= h ? { sx: Math.round(w / 2), sy: 0, sw: w - Math.round(w / 2), sh: h } : { sx: 0, sy: Math.round(h / 2), sw: w, sh: h - Math.round(h / 2) }];
}
// Pixels -> text or null. Tries both dark-on-light and light-on-dark labels.
export function findQr(jsQR, data, width, height) {
  return jsQR(data, width, height, { inversionAttempts: 'attemptBoth' })?.data || null;
}
// Long side the decoder works at: big enough for a small label, small enough to be quick.
export const MAX_SIDE = 1400;

async function loadJsQR() {
  if (window.jsQR) return window.jsQR;
  await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = '/js/vendor/jsQR.js'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
  return window.jsQR;
}

// File (from <input type=file>) -> the QR's text, or null if none was found.
export async function qrFromFile(file) {
  const bmp = await createImageBitmap(file); // honours the photo's rotation in today's browsers
  try {
    if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
      const hit = (await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(bmp))[0]?.rawValue;
      if (hit) return hit;
    }
  } catch { /* fall through to jsQR */ }
  const jsQR = await loadJsQR();
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  for (const r of cropsFor(bmp.width, bmp.height)) {
    const k = Math.min(1, MAX_SIDE / Math.max(r.sw, r.sh));
    c.width = Math.max(1, Math.round(r.sw * k)); c.height = Math.max(1, Math.round(r.sh * k));
    g.drawImage(bmp, r.sx, r.sy, r.sw, r.sh, 0, 0, c.width, c.height);
    const img = g.getImageData(0, 0, c.width, c.height);
    const hit = findQr(jsQR, img.data, img.width, img.height);
    if (hit) return hit;
  }
  return null;
}
