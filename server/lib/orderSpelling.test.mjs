import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import { matchItemWithPrefix } from './aiOrderWriterCore.mjs';

let failed = 0;
const check = (label, value) => { if (!value) { failed++; console.error(`FAIL ${label}`); } else console.log(`PASS ${label}`); };

const names = [
  ['10w Batten 2ft 6k RR lux', 'Led Batten Luminous', 72],
  ['10w Bulb 6k RR Lux', 'Led Bulb Luminous', 900],
  ['10W H-LINE ECO LED SURYA', 'LED SURYA', 10],
  ['75593 10w High Beam Led Pixcel Avatar', 'SMALL WATTAGE PIXCEL AVATAR', 150],
  ['75568 10w T-Bulb Pixcel Avatar', 'T BULB SERIES AVATAR', 10],
  ['75408 9w High Beam Led Pixcel Avatar', 'SMALL WATTAGE PIXCEL AVATAR', 5000],
  ['GWE LED 9W LAMP 6K HIGH BEAM', 'GWE LED BULB', 60],
  ['RR LED LAMP 9W 6K HIGH BEAM', 'RR LIGHT', 500],
  ['75529 7w High Beam Led Pixcel 3k Avatar', 'SMALL WATTAGE PIXCEL AVATAR', 5],
  ['75011 Downlight 7watt Nexa 3k Avatar', 'Downlight Nexa Avatar', 40],
  ['75030 5w Striker Surface 3k Avatar', 'STRIKER AVATAR', 30],
  ['75062 5w Half K Shape 3k Outdoor Light Avatar', 'OUTDOOR AVATAR', 12],
  ['5w Meteor New Downlight 3k RR Lux', 'METEOR', 20],
  ['75107 12w Led Bulb Pixcel Avatar', 'HIGH WATTAGE PIXCEL AVATAR', 1200],
  ['12w Bulb 6k RR Lux', 'Led Bulb Luminous', 80],
  ['75116 Led Batten 20watt 6000k Avatar {Closed}', 'BATTEN AVATAR', 0],
  ['20w Batten 2ft 3k RR lux', 'Led Batten Luminous', 15],
];
const candidates = names.map(([name, group, closingQty]) => ({ name, group, unit: 'pcs', closingQty, rate: 0, aliases: [] }));
const match = (itemText) => matchItemWithPrefix({ firm: 'Test', itemText, prefix: null, unit: 'pc', candidates, historySet: null });
const top = (m) => m.matched?.name || m.candidates?.[0]?.name || '';

for (const said of ['PICXEL 10w', 'pixel 10w', 'pixcel 10w']) {
  const m = match(said);
  check(`"${said}" puts a 10w Pixcel first (got ${top(m)})`, /10w .*Pixcel Avatar/.test(top(m)));
  check(`"${said}" is at least a Medium match (got ${m.confidence})`, m.confidence === 'Medium' || m.confidence === 'High');
}
check('"PICXEL 10w" never offers the RR batten first', top(match('PICXEL 10w')) !== '10w Batten 2ft 6k RR lux');
check('"9w pixal" finds the 9w Pixcel', top(match('9w pixal')).startsWith('75408'));
check('"12w pixel bulb" finds the 12w Pixcel bulb', top(match('12w pixel bulb')).startsWith('75107'));
check('"stricker 5w 3k" finds the 5w Striker 3k', top(match('stricker 5w 3k')).startsWith('75030'));
check('"7w higbeam 3k" finds the 7w High Beam 3k', top(match('7w higbeam 3k')).startsWith('75529'));
check('a misspelling never scores as high as the real spelling', match('pixcel 10w').score > match('picxel 10w').score);
check('"9w high beam" offers the Avatar Pixcel before GWE and RR', top(match('9w high beam')).startsWith('75408'));
check('"rr 10w bulb" still finds the RR bulb', top(match('rr 10w bulb')) === '10w Bulb 6k RR Lux');
check('"20w batten" never offers the {Closed} batten first', !/closed/i.test(top(match('20w batten'))));
check('"10w" alone does not become "pixcel"', !/Pixcel/.test(top(match('10w bulb rr'))));

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
