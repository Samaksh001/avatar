// Scan from a gallery photo: the same reading the phone does (public/js/qrImage.js
// with the bundled public/js/vendor/jsQR.js), run here on made-up photos.
import { readFileSync } from 'node:fs';
import QRCode from 'qrcode';
import { cropsFor, findQr, MAX_SIDE } from '../public/js/qrImage.js';
import { codeFromText, normalize } from '../public/js/codeText.js';
import { newCode } from '../lib/codes.mjs';

// The very file the phone loads (a browser script: it sets self.jsQR).
const holder = {}; new Function('self', readFileSync(new URL('../public/js/vendor/jsQR.js', import.meta.url), 'utf8'))(holder);
const jsQR = holder.jsQR;
let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };

// A grey, grainy "photo" W×H with a QR of `text` drawn at (x, y), `px` pixels a module.
function photo(text, { W, H, px, x, y, invert = false, seed = 7 }) {
  const img = new Uint8ClampedArray(W * H * 4);
  let r = seed; const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < W * H; i++) { const g = 120 + rnd() * 50; img.set([g, g, g, 255], i * 4); }
  if (text) {
    const m = QRCode.create(text, { errorCorrectionLevel: 'M' }).modules;
    const quiet = 4, side = (m.size + quiet * 2) * px;
    for (let yy = 0; yy < side; yy++) for (let xx = 0; xx < side; xx++) {
      const mx = Math.floor(xx / px) - quiet, my = Math.floor(yy / px) - quiet;
      const dark = mx >= 0 && my >= 0 && mx < m.size && my < m.size && m.data[my * m.size + mx];
      const g = invert ? 255 - (dark ? 20 : 240) : dark ? 20 : 240;
      img.set([g, g, g, 255], ((y + yy) * W + (x + xx)) * 4);
    }
  }
  return { data: img, width: W, height: H };
}

// One crop of the photo, scaled to at most MAX_SIDE (nearest pixel), as the canvas does.
function scaled({ data, width }, c) {
  const k = Math.min(1, MAX_SIDE / Math.max(c.sw, c.sh));
  const w = Math.max(1, Math.round(c.sw * k)), h = Math.max(1, Math.round(c.sh * k));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const sx = c.sx + Math.min(c.sw - 1, Math.floor(xx / k)), sy = c.sy + Math.min(c.sh - 1, Math.floor(yy / k));
    const si = (sy * width + sx) * 4; out.set(data.subarray(si, si + 4), (yy * w + xx) * 4);
  }
  return [out, w, h];
}
// Node copy of qrFromFile's loop over the crops.
const readPhoto = (img) => { for (const c of cropsFor(img.width, img.height)) { const hit = findQr(jsQR, ...scaled(img, c)); if (hit) return hit; } return null; };

const code = newCode();
const link = `https://scan.example/q/${code}`;

// What the photo's QR text opens: the same as a camera scan.
check('a QR link opens our code', codeFromText(link) === code);
check('a typed code with spaces and lower case', codeFromText(` ${code.slice(0, 4).toLowerCase()} ${code.slice(4)} `) === code);
check('an old printed label keeps its capitals', codeFromText('AbCdEfGhIjKl') === 'AbCdEfGhIjKl');
check('too short is nothing', codeFromText('12345') === '' && codeFromText('') === '');
check('the browser cleaning matches the server', normalize(link) === code);

// Where the reader looks.
const cr = cropsFor(3000, 2000);
check('crops: whole photo first, then the middle', cr[0].sw === 3000 && cr[0].sh === 2000 && cr[1].sx === 600 && cr[1].sw === 1800 && cr[2].sw === 1050);
check('crops stay inside the photo', cropsFor(1001, 1777).every((c) => c.sx >= 0 && c.sy >= 0 && c.sx + c.sw <= 1001 && c.sy + c.sh <= 1777));

// Real reading with the bundled jsQR.
const near = photo(link, { W: 900, H: 1200, px: 8, x: 200, y: 300 });
check('a close-up gallery photo is read', readPhoto(near) === link);
const small = photo(link, { W: 3000, H: 2000, px: 2, x: 1400, y: 900 });
check('a small label in a big photo is found by looking at the middle', readPhoto(small) === link);
check('the whole big photo alone would have missed it', findQr(jsQR, ...scaled(small, cropsFor(3000, 2000)[0])) === null);
const side = photo(link, { W: 2400, H: 1200, px: 3, x: 1900, y: 400 });
check('a label at the side of a wide photo is found', readPhoto(side) === link);
const light = photo(link, { W: 800, H: 800, px: 7, x: 150, y: 150, invert: true });
check('a light-on-dark label is read', readPhoto(light) === link);
check('a photo with no code gives nothing', readPhoto(photo('', { W: 600, H: 450 })) === null);
check('what the photo read opens the right page', codeFromText(readPhoto(near)) === code);

console.log(`galleryScan: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
