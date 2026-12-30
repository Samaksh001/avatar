import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

// Under the test runner the data folder is already chosen; its picture folders are this test's own.
const root = process.env.AVATAR_UNDER_TEST ? process.env.AVATAR_DATA_ROOT : fs.mkdtempSync(path.join(os.tmpdir(), 'pb-catalogue-'));
process.env.AVATAR_DATA_ROOT = root;
fs.mkdirSync(path.join(root, 'retailer-photos', 'files'), { recursive: true });
fs.writeFileSync(path.join(root, 'retailer-photos', 'retailer-photos.json'), JSON.stringify({ v: 2, codes: { 75018: 'deep-cob.webp' }, words: [{ file: 'rope-green.webp', words: ['led'] }] }));

const Store = await import('./store.mjs');
const Catalogue = await import('./catalogue.mjs');
Store._useDb(new Database(':memory:'));

let pass = 0, fail = 0;
const check = (name, ok, extra) => { if (ok) pass++; else { fail++; console.log(`  FAILED: ${name}`, extra ?? ''); } };

Store.addProducts([
  { sheet: 'LED', section: 'LED', code: '75018', name: '3WATT DEEP COB', rlp: 134 },
  { sheet: 'LED', section: 'LED', code: '75019', name: 'CHOTA BHEEM', rlp: 98.66 },
  { sheet: 'WIRE', section: 'HOUSE WIRE', code: '', name: '1.5MM', rlp: null },
], { by: 'test' });

let c = Catalogue.catalogue();
const by = (name) => c.rows.find((r) => r.name === name);
check('every product is listed', c.rows.length === 3, c.rows.length);
check('the RLP comes through', by('3WATT DEEP COB').rlp === 134 && by('1.5MM').rlp === null);
check('costs never reach the phone', !('cost' in by('3WATT DEEP COB')) && !('landing' in by('3WATT DEEP COB')) && !('prices' in by('3WATT DEEP COB')));
check('a website picture by item code', by('3WATT DEEP COB').photo === '/rp/deep-cob.webp', by('3WATT DEEP COB'));
check('no picture from the sheet name "LED" (no rope light on Chota Bheem)', by('CHOTA BHEEM').photo === null, by('CHOTA BHEEM'));
check('sheets in the workbook order', c.sheets.join() === 'LED,WIRE', c.sheets);
check('photo count', c.withPhoto === 1, c.withPhoto);
check('the rate orders use is not sent unless asked', !('orderRate' in by('3WATT DEEP COB')));
{
  const saved = Store.saveList({ name: 'Dealer test', base: 'rlp', op: 'less', pct: 39, round_to: 0 }, { by: 'test' });
  const listId = saved?.id ?? Store.listLists().find((l) => l.name === 'Dealer test')?.id;
  Store.setSetting('ordersUseList', listId);
  const o = Catalogue.catalogue({ orderRates: true });
  const cobRow = o.rows.find((r) => r.name === '3WATT DEEP COB');
  check('order rate = the orders list price less its GST (RLP 134 less 39% = 81.74 with GST, 69.27 without)', Math.abs(cobRow.orderRate - 69.27) < 0.011, cobRow);
  check('the row says the RLP GST rate', cobRow.gst === 18 && cobRow.gstAssumed === false, cobRow);
  check('no RLP, no order rate', o.rows.find((r) => r.name === '1.5MM').orderRate === null);
  Store.setSetting('ordersUseList', null);
}

const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const bheem = by('CHOTA BHEEM');
const saved = Catalogue.savePhoto(bheem.id, jpeg, { by: 'owner' });
check('a photo taken in the app is saved as a file', saved.ok && fs.existsSync(path.join(root, 'price-book-photos', saved.photo.split('/').pop())), saved);
c = Catalogue.catalogue();
check('...and shows for everyone', by('CHOTA BHEEM').photo === saved.photo && by('CHOTA BHEEM').ownPhoto === true);
let refused = '';
try { Catalogue.savePhoto(bheem.id, 'data:text/html;base64,PHNjcmlwdD4=', {}); } catch (e) { refused = e.message; }
check('anything but a picture is refused', /JPEG, PNG or WebP/.test(refused), refused);
try { refused = ''; Catalogue.savePhoto(99999, jpeg, {}); } catch (e) { refused = e.message; }
check('an unknown product is refused', /not in the Price Book/.test(refused), refused);

const cob = by('3WATT DEEP COB');
const own = Catalogue.savePhoto(cob.id, jpeg, { by: 'owner' });
const off = Catalogue.removePhoto(cob.id);
check('removing our photo brings the website picture back', off.photo === '/rp/deep-cob.webp', off);
check('the removed file stays on disk', fs.existsSync(path.join(root, 'price-book-photos', own.photo.split('/').pop())));

console.log(`priceBook catalogue: ${pass} passed, ${fail} failed`);
for (const dir of process.env.AVATAR_UNDER_TEST ? ['retailer-photos', 'price-book-photos'] : ['.']) fs.rmSync(path.join(root, dir), { recursive: true, force: true });
process.exit(fail ? 1 : 0);
