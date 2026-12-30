
// 1280 × 720 where the camera can: the default 640 × 480 is too soft for a 28 mm label.
export const CAMERA = { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } };

// Keep the camera focusing as the phone moves from box to box, where the camera allows it.
export async function tune(track) {
  try {
    const modes = track?.getCapabilities?.().focusMode || [];
    if (modes.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] });
  } catch { /* the camera keeps its own focus */ }
}

export async function reader() {
  try {
    if ('BarcodeDetector' in window && (await window.BarcodeDetector.getSupportedFormats()).includes('qr_code')) {
      const det = new window.BarcodeDetector({ formats: ['qr_code'] });
      return async (v) => {
        const cx = (v.videoWidth || 0) / 2, cy = (v.videoHeight || 0) / 2;
        const far = (b) => { const r = b.boundingBox; return r ? (r.x + r.width / 2 - cx) ** 2 + (r.y + r.height / 2 - cy) ** 2 : 0; };
        return (await det.detect(v)).filter((b) => b.rawValue).sort((a, b) => far(a) - far(b)).map((b) => b.rawValue);
      };
    }
  } catch { /* fall through to jsQR */ }
  if (!window.jsQR) await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = '/js/vendor/jsQR.js'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  const part = (v, sx, sy, sw, sh) => {
    const k = Math.min(1, 720 / Math.max(sw, sh));
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    g.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const img = g.getImageData(0, 0, c.width, c.height);
    return window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || '';
  };
  return async (v) => {
    const W = v.videoWidth, H = v.videoHeight;
    if (!W || !H) return [];
    const mw = Math.round(W * 0.6), mh = Math.round(H * 0.6);
    const mid = part(v, Math.round((W - mw) / 2), Math.round((H - mh) / 2), mw, mh);
    const all = part(v, 0, 0, W, H);
    return [...new Set([mid, all].filter(Boolean))];
  };
}
