import { findDuplicates, hiddenDuplicateIds, flagIncomingDuplicates } from './duplicates.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const products = [
  { id: 10, sheet: 'WIRE', code: '45008', name: 'MSTAND WIRE CLASSIE 0.75', rlp: 1200, landing: 700 },
  { id: 30, sheet: 'WIRE', code: '45008', name: 'MSTAND  WIRE CLASSIE 0.75', rlp: null, landing: 760 },
  { id: 1171, sheet: 'WIRE', code: '45029', name: '6MM YELLOW', rlp: 3176.13 },
  { id: 2052, sheet: 'WIRE', code: '45029', name: '6MM YELLOW', rlp: 3452.43 },
  { id: 40, sheet: 'LED', code: '75591', name: '10W COB 6K', rlp: 459.43 },
  { id: 41, sheet: 'LED', code: '75591', name: '10W COB 4K', rlp: 459.43 },
  { id: 50, sheet: 'WIRE', code: '', name: '1.5MM', rlp: null },
  { id: 51, sheet: 'WIRE', code: '', name: '1.5MM', rlp: null },
];
const dups = findDuplicates(products, new Set([2052]));
check('two duplicates found (45008 and 45029), not 75591 or blank codes', dups.length === 2 && dups.map((d) => d.code).join() === '45008,45029', dups.map((d) => d.code));
const w = dups.find((d) => d.code === '45008');
check('45008: the row with an RLP counts', w.keepId === 10 && w.dropIds.join() === '30', w);
const y = dups.find((d) => d.code === '45029');
check('45029: the row linked to Tally counts, even though it came second', y.keepId === 2052 && y.dropIds.join() === '1171', y);
check('the phone list hides the others', [...hiddenDuplicateIds(products, new Set([2052]))].sort((a, b) => a - b).join() === '30,1171');

const incoming = flagIncomingDuplicates([
  { sheet: 'WIRE', code: '45008', name: 'MSTAND WIRE CLASSIE 0.75', rlp: 1200, source: 'WIRE!13' },
  { sheet: 'WIRE', code: '45008', name: 'MSTAND WIRE CLASSIE 0.75', rlp: null, source: 'WIRE!35', issues: ['no RLP'] },
]);
check('import keeps both rows (the owner decides) and says so on the second', incoming.length === 2 && !incoming[0].issues && /WIRE!13, which has the RLP/.test(incoming[1].issues[1] || '') && incoming[1].issues[0] === 'no RLP', incoming[1]);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
