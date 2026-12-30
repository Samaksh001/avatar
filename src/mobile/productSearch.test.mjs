import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const out = path.join(os.tmpdir(), `productSearch-${process.pid}.mjs`);
buildSync({ entryPoints: [path.join(path.dirname(fileURLToPath(import.meta.url)), 'productSearch.ts')], format: 'esm', bundle: true, outfile: out, logLevel: 'warning' });
const { tokens, buildIndex, search } = await import(pathToFileURL(out).href);

let pass = 0, fail = 0;
const check = (name, ok, extra) => { if (ok) pass++; else { fail++; console.log(`  FAILED: ${name}`, extra ?? ''); } };

const items = [
  [1, '75018', '3WATT DEEP COB', 'LED'],
  [2, '75622', '3WATT DEEP COB TRI COLOUR 3K/4K/6K', 'LED'],
  [3, '75333', '3WATT DEEP COB LUNA MOVABLE', 'LED'],
  [4, '75019', 'CHOTA BHEEM', 'LED'],
  [5, '75015', '9WATT HAMMER TRI COLOUR', 'LED'],
  [6, '75016', '9 WATT HAMMER', 'LED'],
  [7, '75101', 'GINNI 3W B/RG', 'LED'],
  [8, '75102', 'GINNI PLUS 3W W/RG', 'LED'],
  [9, '75201', '15W RD', 'LED'],
  [10, '75202', '15W SQ', 'LED'],
  [11, '75203', '12W RD', 'LED'],
  [12, '76001', 'HOUSE WIRE 1.5 SQMM 90 MTR', 'WIRE'],
  [13, '76002', 'HOUSE WIRE 2.5 SQMM 90 MTR', 'WIRE'],
  [14, '77001', 'BUTTERFLY LED LAMP 15W', 'LED'],
].map(([id, code, name, sheet]) => ({ id, code, name, sheet, section: sheet }));
const idx = buildIndex(items);
const top = (q) => search(idx, q).hits.map((h) => h.item.id);

check('"3watt" and "3 w" read the same', tokens('3WATT DEEP COB').join(' ') === tokens('3 w deep cob').join(' '), tokens('3WATT DEEP COB'));
check('a code finds its product first', top('75333')[0] === 3, top('75333'));
check('part of a code', top('7533')[0] === 3);
check('typo: "hamer" finds the hammers', top('hamer').slice(0, 2).sort().join() === '5,6', top('hamer'));
check('typo: "gini plus" finds Ginni Plus first', top('gini plus')[0] === 8, top('gini plus'));
check('"tri color" = "tri colour"', top('hammer tri color')[0] === 5, top('hammer tri color'));
check('"15 watt round" finds 15W RD only, not 12W RD', top('15 watt round').join() === '9', top('15 watt round'));
check('"15w sq" finds 15W SQ', top('15w sq')[0] === 10, top('15w sq'));
check('a size must be exact: "13w" finds nothing exact', search(idx, '13w rd').close === true);
check('wire by size: "1.5 mm wire"', top('1.5 mm wire')[0] === 12, top('1.5 mm wire'));
check('"luna" finds the movable COB', top('luna')[0] === 3);
check('"bheem" finds Chota Bheem', top('bheem')[0] === 4);
check('"butterfly 15" finds the lamp', top('butterfly 15')[0] === 14);
check('no words: every product, in list order', top('').join() === items.map((i) => i.id).join());
const close = search(idx, 'ginni xyzq');
check('nothing has every word: close matches come back', close.close && close.hits[0].item.name.startsWith('GINNI'), close);
check('"deep cob" keeps the plain one before tri colour', top('deep cob')[0] === 1, top('deep cob'));

const two = buildIndex(['Select Deep Kadhai With Lid 24', 'Select Deep Kadhai With Lid 28', 'Select Kadhai With Lid 28', 'Lid Select Kadhai'].map((name, id) => ({ id, name })));
const first = (q) => search(two, q).hits.map((h) => h.item.id);
check('"select kadhai": the name that starts with it, then the one holding it', first('select kadhai').slice(0, 2).join() === '2,3', first('select kadhai'));
check('a full name is first', first('Select Deep Kadhai With Lid 28')[0] === 1, first('Select Deep Kadhai With Lid 28'));
check('half a word typed still counts', first('select kad')[0] === 2, first('select kad'));
check('every fitting product is still listed', first('select kadhai').length === 4);

const hot = buildIndex(['PVC Pipe Heater Tape', '15l Geyser Bajaj', 'Water Heater 25L Anchor', '95086 Water Heater Kiya Plus 25ltr Avatar', 'Room Heater 2 Rod Avatar', 'Immersion Water Heating Rod'].map((name, id) => ({ id, name }))
  .concat([{ id: 6, name: '15LTR KIYA PLUS', section: 'WATER HEATER' }]));
const warm = (q) => search(hot, q).hits.map((h) => h.item.id);
for (const q of ['geyser', 'geysers', 'gijar', 'gyser', 'geezer', 'water heater', 'water heaters']) check(`"${q}" finds every water heater, no room heater`, warm(q).sort().join() === '1,2,3,6', warm(q));
check('our own water heater comes first', warm('geyser')[0] === 3, warm('geyser'));
check('"kiya geyser" and "kiya water heater" are the same', warm('kiya geyser').sort().join() === '3,6' && warm('kiya water heater').sort().join() === '3,6', warm('kiya geyser'));
check('"heater" still finds them all', [0, 1, 2, 3, 4, 6].every((i) => warm('heater').includes(i)), warm('heater'));

console.log(`productSearch: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
