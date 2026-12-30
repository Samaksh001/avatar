import { scanStockItems } from './scanBridge.mjs';
import { useProfile, resetProfile } from './companyProfileCore.mjs';

useProfile({ brand: { mode: 'match', name: 'Avatar', words: ['avatar'] } });

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const it = (name, path, extra = {}) => {
  const segs = path.split(' / ');
  return [name.toLowerCase(), { name, group: segs.at(-1), directStockGroup: segs.at(-1), rootStockGroup: segs[0], stockGroupPath: path, unit: 'Pcs', aliases: '', hsnCode: '8539', gstRate: 18, ...extra }];
};
const wh = (...items) => ({ itemMeta: new Map(items) });

const a = wh(
  it('Avatar 9W LED Bulb', 'Avatar / LED / Bulbs', { aliases: 'AV9W|10234' }),
  it('Fan Regulator', 'Avatar / Accessories'),
  it('Avatar Panel Light', 'Avatar LED Panels'),
  it('Norwell Switch', 'Norwell / Switches'),
  it('Avatar 5W Bulb (CLOSED)', 'Avatar / LED / Bulbs'),
  it('Avatar Tube Light', 'Avatar / OLD Items'),
  it('Avatar Batten', 'Avatar / Discontinued / Battens'),
  it('Avatar Installation', 'Avatar / Services'),
  it('Avatar Spare', 'Avatar / LED', { unit: '' }),
  it('Avatar Strip', 'Avatar / LED', { aliases: '123456' }),
  it('Avatar Down Light', 'Avatar / LED / Downlights'),
);
const b = wh(
  it('Avatar Down Light', 'Avatar / LED / Downlights', { aliases: '55501' }),
  it('Avatar 9W LED Bulb', 'Avatar / LED / Bulbs'),
  it('Avatar  9W LED  Bulb', 'Avatar / LED / Bulbs'),
);
const rows = scanStockItems([a, b], [{ code: '10234', rlp: 120 }, { code: '55501', rlp: 450 }]);
const by = Object.fromEntries(rows.map((r) => [r.name.replace(/\s+/g, ' '), r]));
const names = rows.map((r) => r.name);

check('keeps avatar by name', !!by['Avatar Panel Light']);
check('keeps avatar by group path', !!by['Fan Regulator']);
check('drops non-avatar', !names.includes('Norwell Switch'));
check('drops (CLOSED)', !names.some((n) => /closed/i.test(n)));
check('drops OLD group', !names.includes('Avatar Tube Light'));
check('drops discontinued group', !names.includes('Avatar Batten'));
check('drops services', !names.includes('Avatar Installation'));
check('drops no unit', !names.includes('Avatar Spare'));
check('count', rows.length === 5, names);
const bulb = by['Avatar 9W LED Bulb'];
check('code from aliases', bulb?.code === '10234', bulb);
check('rlp by code', bulb?.rlp === 120, bulb);
check('shape', JSON.stringify(Object.keys(bulb).sort()) === JSON.stringify(['code', 'group', 'gst', 'hsn', 'key', 'name', 'rlp', 'root', 'unit']), Object.keys(bulb));
check('group is direct', bulb.group === 'Bulbs' && bulb.unit === 'Pcs' && bulb.hsn === '8539' && bulb.gst === 18);
check('root under Avatar', bulb.root === 'LED' && by['Fan Regulator'].root === 'Accessories', bulb.root);
check('root when top group is Avatar-named', by['Avatar Panel Light'].root === 'Avatar LED Panels');
check('6-digit is not a code', by['Avatar Strip'].code === '' && by['Avatar Strip'].rlp === null);
check('dedupe: one bulb row', names.filter((n) => /9w/i.test(n)).length === 1);
check('dedupe prefers coded row', by['Avatar Down Light'].code === '55501' && by['Avatar Down Light'].rlp === 450);
check('key normalized', bulb.key === 'avatar 9w led bulb');
check('no code -> rlp null', by['Fan Regulator'].code === '' && by['Fan Regulator'].rlp === null);
check('empty input', scanStockItems([], []).length === 0 && scanStockItems([{}]).length === 0);

useProfile({ brand: { mode: 'match', name: 'Quasar', words: ['quasar'] } });
const q = scanStockItems([wh(it('Quasar Fan', 'Quasar Products / Fans'), it('Avatar Fan', 'Avatar / Fans'))]);
check('another company: its own brand and its own groups', q.length === 1 && q[0].name === 'Quasar Fan' && q[0].root === 'Fans', q);
resetProfile();
const every = scanStockItems([a]).map((r) => r.name);
check('no brand of its own: every item that is sold', every.includes('Norwell Switch') && every.includes('Avatar Strip') && !every.some((n) => /closed/i.test(n)), every);

console.log(`scan stock items: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
