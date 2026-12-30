import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '../../public');
const MANIFEST_PATH = path.join(PUBLIC_DIR, 'manifest.webmanifest');

let pass = 0; const fails = [];
function check(name, cond) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } }

console.log('\nManifest file + JSON validity');
check('manifest.webmanifest exists', fs.existsSync(MANIFEST_PATH));
const raw = fs.existsSync(MANIFEST_PATH) ? fs.readFileSync(MANIFEST_PATH, 'utf8') : '';
let manifest = null;
try { manifest = JSON.parse(raw); check('manifest is valid JSON', true); }
catch { check('manifest is valid JSON', false); }

if (manifest) {
  console.log('\nCore identity fields');
  check('name present and non-empty', typeof manifest.name === 'string' && manifest.name.trim().length > 0);
  check('short_name present and <= 12 chars (home-screen label truncation)', typeof manifest.short_name === 'string' && manifest.short_name.length > 0 && manifest.short_name.length <= 12);
  check('id present', typeof manifest.id === 'string' && manifest.id.length > 0);
  check('description present', typeof manifest.description === 'string' && manifest.description.length > 0);

  console.log('\nStart URL / scope / display (installability)');
  check('start_url present and absolute', typeof manifest.start_url === 'string' && manifest.start_url.startsWith('/'));
  check('scope present and absolute', typeof manifest.scope === 'string' && manifest.scope.startsWith('/'));
  check('start_url is within scope', manifest.start_url?.startsWith(manifest.scope || '/'));
  check('display is an installable mode', ['standalone', 'fullscreen', 'minimal-ui'].includes(manifest.display));
  check('orientation present', typeof manifest.orientation === 'string' && manifest.orientation.length > 0);

  console.log('\nTheme / background colours');
  const hex = /^#[0-9a-fA-F]{6}$/;
  check('theme_color is a valid 6-digit hex', hex.test(manifest.theme_color || ''));
  check('background_color is a valid 6-digit hex', hex.test(manifest.background_color || ''));

  console.log('\nIcons — required sizes/purposes for installability');
  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  check('icons array is non-empty', icons.length > 0);
  check('every icon has src/sizes/type', icons.every((i) => i.src && i.sizes && i.type));
  check('no icon combines "any" and "maskable" in one purpose string (Android/iOS crop "any" art if it lacks safe-zone padding)',
    icons.every((i) => !(String(i.purpose || 'any').split(/\s+/).length > 1)));

  const has = (sizes, purpose) => icons.some((i) => i.sizes === sizes && (i.purpose || 'any').split(/\s+/).includes(purpose) && i.type === 'image/png');
  check('has a 192x192 "any" PNG', has('192x192', 'any'));
  check('has a 512x512 "any" PNG', has('512x512', 'any'));
  check('has a 192x192 "maskable" PNG', has('192x192', 'maskable'));
  check('has a 512x512 "maskable" PNG', has('512x512', 'maskable'));

  console.log('\nIcon files actually exist on disk and match their declared size');
  for (const icon of icons) {
    const filePath = path.join(PUBLIC_DIR, icon.src.replace(/^\//, ''));
    const exists = fs.existsSync(filePath);
    check(`${icon.src} exists`, exists);
    if (exists && icon.type === 'image/png' && /^\d+x\d+$/.test(icon.sizes)) {
      const [w, h] = icon.sizes.split('x').map(Number);
      const buf = fs.readFileSync(filePath);
      const isPng = buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
      const actualW = isPng ? buf.readUInt32BE(16) : -1;
      const actualH = isPng ? buf.readUInt32BE(20) : -1;
      check(`${icon.src} is a real PNG (not renamed SVG/placeholder)`, isPng);
      check(`${icon.src} pixel size matches declared ${icon.sizes}`, actualW === w && actualH === h);
    }
  }

  console.log('\nDistinct art per purpose (a maskable icon must actually be scaled for the safe zone, not a copy of "any")');
  const any512 = icons.find((i) => i.sizes === '512x512' && (i.purpose || '').includes('any'));
  const mask512 = icons.find((i) => i.sizes === '512x512' && (i.purpose || '').includes('maskable'));
  if (any512 && mask512) {
    const a = fs.readFileSync(path.join(PUBLIC_DIR, any512.src.replace(/^\//, '')));
    const m = fs.readFileSync(path.join(PUBLIC_DIR, mask512.src.replace(/^\//, '')));
    check('maskable 512 is not byte-identical to any 512 (safe-zone scaling actually applied)', !a.equals(m));
  }
}

console.log(`\npwaManifest: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('  -', f)); process.exit(1); }
