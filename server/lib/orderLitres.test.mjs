import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import { parseOrderTextWithPrefix, matchItemWithPrefix } from './aiOrderWriterCore.mjs';

let failed = 0;
const check = (label, value) => { if (!value) { failed++; console.error(`FAIL ${label}`); } else console.log(`PASS ${label}`); };

const text = '10 PC 30w pixcel\n10 PC 40w pixcel\n2 pc 15 ltr kiya\n2 pc 95032';
const lines = parseOrderTextWithPrefix(text);
check('four lines written, four lines read', lines.length === 4);
check('"2 pc 15 ltr kiya" is 2 pieces of "15 ltr kiya"', lines[2]?.qty === 2 && lines[2]?.itemText === '15 ltr kiya');
check('"2 pc 95032" is 2 pieces of item 95032', lines[3]?.qty === 2 && lines[3]?.itemText === '95032');
check('a 3 hp motor is not 3 of something', parseOrderTextWithPrefix('1 pc 3 hp motor')[0]?.qty === 1);
check('"25 ltr" without a count is still not a quantity of 25', parseOrderTextWithPrefix('5 kiya 25 ltr')[0]?.qty === 5);

const names = [
  ['95085 Water Heater Kiya Plus 15ltr Avatar', 'GEYSER AVATAR 6L AND ABOVE AVATAR'],
  ['95086 Water Heater Kiya Plus 25ltr Avatar', 'GEYSER AVATAR 6L AND ABOVE AVATAR'],
  ['95042 Water Heater Kiya 25Ltr Avatar', 'GEYSER AVATAR 6L AND ABOVE AVATAR'],
  ['95032 Water Heater 3Ltr. ABS Avatar', 'GEYSER AVATAR LESSTHAN 6L AVATAR'],
  ['516527 AQUEO 15 LTR. DIGITAL W HINDWARE', 'WATER HEATER HINDWARE'],
  ['515387 Aqueo 15Ltr Pure Hindwear', 'WATER HEATER HINDWARE'],
  ['840072 MR cubo Water Heater 15 ltr. - Dummy', 'WATER HEATER MR'],
  ['75119 30w Led Bulb Pixcel Avatar', 'HIGH WATTAGE PIXCEL AVATAR'],
];
const candidates = names.map(([name, group]) => ({ name, group, unit: 'pcs', closingQty: 5, rate: 0, aliases: [] }));
const match = (l) => matchItemWithPrefix({ firm: 'Test', itemText: l.itemText, prefix: l.prefix, unit: l.unit, candidates, historySet: null });
const kiya = match(lines[2]);
const top = kiya.matched?.name || kiya.candidates?.[0]?.name;
check(`"15 ltr kiya" finds the Kiya Plus 15ltr first (got ${top})`, top === '95085 Water Heater Kiya Plus 15ltr Avatar');
const code = match(lines[3]);
check(`"95032" finds item 95032 (got ${code.matched?.name || code.candidates?.[0]?.name})`, (code.matched?.name || code.candidates?.[0]?.name) === '95032 Water Heater 3Ltr. ABS Avatar');

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
