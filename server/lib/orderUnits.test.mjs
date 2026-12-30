import { unitFamily, unitsDiffer, unitMismatchNote } from './orderUnits.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

check('pc, pic, Nos and PCS are one family', ['pc', 'pic', 'Nos', 'PCS', 'pcs.'].every((u) => unitFamily(u) === 'pcs'));
check('bandal and Bnd are one family', unitFamily('bandal') === 'bundle' && unitFamily('Bnd') === 'bundle');
check('20 pc of an item billed per Bnd is a mismatch (SO-001998)', unitsDiffer('pc', 'Bnd'));
check('pcs against Nos is not', !unitsDiffer('pcs', 'Nos'));
check('an unknown or blank unit is never flagged', !unitsDiffer('xyz', 'Bnd') && !unitsDiffer('', 'Bnd') && !unitsDiffer('pc', null));
const note = unitMismatchNote({ qty: 20, written: 'pc', billed: 'Bnd', rate: 1684.75 });
check('the note names both units and the rate a bundle, and does not say "price"', /20 pc/.test(note) && /per Bnd at ₹1684.75 a Bnd/.test(note) && !/price/i.test(note), note);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
