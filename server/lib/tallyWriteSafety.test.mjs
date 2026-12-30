import {
  correlationIdFor, isCorrelationId, correlationOf, preflightCreate, resolveGodown,
  decideCreate, decideAlter, verifyWriteReadback, tallyEvidence, detectIdentityCollision, ALTER_ENABLED,
} from './tallyWriteSafety.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}
const eq = (name, a, b) => check(name, JSON.stringify(a) === JSON.stringify(b), { actual: a, expected: b });

const ORDER = '3f2b1c8a-4d5e-4f60-9a1b-2c3d4e5f6071';
const CORR = `SMK-${ORDER}`;
const COMPANY = {
  companyId: 'alphademo2',
  periodFrom: '20250401',
  periodTo: '20260715',
  requiresGodown: true,
  godowns: ['Main Location', 'Northgate', 'Repair Godown', 'SHOWROOM'],
};
const goodRequest = {
  correlationId: CORR, companyId: 'alphademo2', party: '10003 Jai Maa Electricals', voucherType: 'SALES PLS 2026-27',
  date: '20260710',
  lines: [{ item: '12606 6M Plate With Chrome Lumina', qty: 20, unit: 'pcs', rate: 50, godown: 'Main Location' }],
};

console.log('\n--- 1. the correlation id, which is what makes a retry safe ---');
check('a real order id produces one', correlationIdFor(ORDER).correlationId === CORR);
check('anything that is not a UUID is refused', correlationIdFor('order-7').ok === false);
check('and it recognises its own', isCorrelationId(CORR));
check('but not a lookalike', isCorrelationId('SMK-not-a-uuid') === false);
eq('it is read back out of the reference field', correlationOf({ reference: CORR }), CORR);
eq('or out of the narration when the type has no reference', correlationOf({ narration: `*** TEST ${CORR} do not dispatch ***` }), CORR);
eq('a voucher carrying neither has none', correlationOf({ reference: 'PO-1234', narration: 'ordinary sale' }), null);

console.log('\n--- 2. preflight catches what Tally reports uselessly ---');
check('a complete order passes', preflightCreate(goodRequest, COMPANY).ok === true, preflightCreate(goodRequest, COMPANY));

const noGodown = { ...goodRequest, lines: [{ ...goodRequest.lines[0], godown: '' }] };
const godownResult = preflightCreate(noGodown, COMPANY);
check('a stock line with no godown is stopped BEFORE Tally sees it', godownResult.ok === false);
check('and the message names the godowns, because Tally\'s own error is empty',
  godownResult.errors.some((e) => /godown/i.test(e) && /Main Location/.test(e)), godownResult.errors);

const futureDate = { ...goodRequest, date: '20260910' };
const dateResult = preflightCreate(futureDate, COMPANY);
check('a date past the company period is stopped', dateResult.ok === false);
check('and the message says the period is the problem, not the date',
  dateResult.errors.some((e) => /period/i.test(e) && /wrongly say the date is missing/i.test(e)), dateResult.errors);

check('a date before the books begin is stopped', preflightCreate({ ...goodRequest, date: '20240101' }, COMPANY).ok === false);
check('an order for another company is stopped', preflightCreate({ ...goodRequest, companyId: 'betademo2' }, COMPANY).ok === false);
check('an order with no correlation id is stopped', preflightCreate({ ...goodRequest, correlationId: null }, COMPANY).ok === false);
check('a line with no quantity is stopped', preflightCreate({ ...goodRequest, lines: [{ ...goodRequest.lines[0], qty: 0 }] }, COMPANY).ok === false);
check('a line with no unit is stopped', preflightCreate({ ...goodRequest, lines: [{ ...goodRequest.lines[0], unit: '' }] }, COMPANY).ok === false);

console.log('\n--- 3. a godown is chosen or refused, never guessed ---');
eq('a line naming a real godown keeps it', resolveGodown({ godown: 'SHOWROOM' }, COMPANY).godown, 'SHOWROOM');
check('a godown that does not exist is refused', resolveGodown({ godown: 'Nowhere' }, COMPANY).ok === false);
eq('a single-godown company needs no choice', resolveGodown({}, { requiresGodown: true, godowns: ['Only One'] }).godown, 'Only One');
check('several godowns and no choice is a question, not a guess', resolveGodown({}, COMPANY).ok === false);
eq('a configured default is honoured', resolveGodown({}, { ...COMPANY, defaultGodown: 'Main Location' }).godown, 'Main Location');
check('a company without godowns needs none', resolveGodown({}, { requiresGodown: false }).ok === true);

console.log('\n--- 4. the same order sent twice writes once ---');
eq('a first send creates', decideCreate({ correlationId: CORR, existing: [] }).action, 'create');
const retry = decideCreate({ correlationId: CORR, existing: [{ reference: CORR, guid: 'g1' }] });
eq('a retry does NOT create again', retry.action, 'already-written');
eq('it hands back the voucher that exists', retry.voucher.guid, 'g1');
eq('another order is unaffected by ours', decideCreate({ correlationId: `SMK-${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`, existing: [{ reference: CORR }] }).action, 'create');
eq('two vouchers on one correlation id stop everything', decideCreate({ correlationId: CORR, existing: [{ reference: CORR }, { reference: CORR }] }).action, 'reject');
eq('no correlation id, no write', decideCreate({ correlationId: 'nope', existing: [] }).action, 'reject');

console.log('\n--- 5. alter fails closed, and NEVER falls back to insert ---');
check('alter is off, on measured evidence', ALTER_ENABLED === false);
const alterAttempt = decideAlter({ correlationId: CORR, target: { reference: CORR }, expected: {} });
eq('an alter is refused outright', alterAttempt.action, 'reject');
check('the refusal explains why rather than just saying no',
  /insert/i.test(alterAttempt.reason) && /duplicate/i.test(alterAttempt.reason), alterAttempt.reason);
check('and no path through decideAlter can ever return "create"',
  !['create', 'already-written'].includes(decideAlter({ correlationId: CORR, target: null }).action));

console.log('\n--- 6. Tally saying yes is not enough; the readback decides ---');
const expected = { party: '10003 Jai Maa Electricals', date: '20260710', optional: true, lines: [{ item: '12606 6M Plate With Chrome Lumina', qty: 20, godown: 'Main Location' }] };
const written = {
  reference: CORR, guid: 'g-1', masterId: '373382', alterId: '1085674', number: 'AUG/PLS/1',
  party: '10003 Jai Maa Electricals', date: '20260710', optional: 'Yes',
  lines: [{ item: '12606 6M Plate With Chrome Lumina', qty: 20, godown: 'Main Location' }],
};
const good = verifyWriteReadback({ correlationId: CORR, readback: [written], expected, countBefore: 10, countAfter: 11 });
check('a real write verifies', good.ok === true, good.problems);
check('and the Tally identifiers come back as evidence', good.evidence.guid === 'g-1' && good.evidence.masterId === '373382');

check('nothing found means not committed', verifyWriteReadback({ correlationId: CORR, readback: [], expected, countBefore: 10, countAfter: 10 }).committed === false);
const dup = verifyWriteReadback({ correlationId: CORR, readback: [written, { ...written, guid: 'g-2' }], expected, countBefore: 10, countAfter: 12 });
check('two vouchers on one id is a failure, not a success', dup.ok === false);
check('and it says the order was duplicated', dup.problems.some((p) => /duplicat/i.test(p)), dup.problems);

const grewTooMuch = verifyWriteReadback({ correlationId: CORR, readback: [written], expected, countBefore: 10, countAfter: 12 });
check('a create that added two vouchers fails', grewTooMuch.ok === false, grewTooMuch.problems);
const alterInserted = verifyWriteReadback({ correlationId: CORR, readback: [written], expected, countBefore: 10, countAfter: 11, operation: 'alter' });
check('an "alter" that added a voucher is caught as an insert', alterInserted.ok === false);
check('and named as one', alterInserted.problems.some((p) => /inserted instead of altering/i.test(p)), alterInserted.problems);

const wrongQty = verifyWriteReadback({ correlationId: CORR, readback: [{ ...written, lines: [{ item: '12606 6M Plate With Chrome Lumina', qty: 15, godown: 'Main Location' }] }], expected, countBefore: 10, countAfter: 11 });
check('a quantity Tally changed is caught', wrongQty.ok === false, wrongQty.problems);
const wrongParty = verifyWriteReadback({ correlationId: CORR, readback: [{ ...written, party: 'Somebody Else' }], expected, countBefore: 10, countAfter: 11 });
check('a party that does not match is caught', wrongParty.ok === false);
const wrongGodown = verifyWriteReadback({ correlationId: CORR, readback: [{ ...written, lines: [{ item: '12606 6M Plate With Chrome Lumina', qty: 20, godown: 'SHOWROOM' }] }], expected, countBefore: 10, countAfter: 11 });
check('stock leaving the wrong godown is caught', wrongGodown.ok === false);

console.log('\n--- 7. Tally reuses GUID slots, so a GUID is never identity ---');
const storedVoucher = { guid: 'e74f...-0005b286', masterId: '373382', reference: CORR };
const sameOrderAgain = { guid: 'e74f...-0005b286', masterId: '373382', reference: CORR };
check('the same voucher read twice is not a collision', detectIdentityCollision({ stored: storedVoucher, incoming: sameOrderAgain }).collision === false);

const OTHER = `SMK-${'1'.repeat(8)}-1111-1111-1111-${'1'.repeat(12)}`;
const reusedSlot = { guid: 'e74f...-0005b286', masterId: '373390', reference: OTHER };
const collision = detectIdentityCollision({ stored: storedVoucher, incoming: reusedSlot });
check('a freed GUID handed to a different order IS a collision', collision.collision === true);
check('and it says the slot was reused', /reused/i.test(collision.reason), collision.reason);

const noCorrelations = detectIdentityCollision({ stored: { guid: 'g', masterId: '1' }, incoming: { guid: 'g', masterId: '2' } });
check('without correlation ids, a changed master id under one GUID is still caught', noCorrelations.collision === true);
check('a different GUID is simply a different voucher', detectIdentityCollision({ stored: { guid: 'a' }, incoming: { guid: 'b' } }).collision === false);

console.log('\n--- 8. evidence is recorded as evidence, not as identity ---');
const ev = tallyEvidence(written);
check('every Tally identifier is kept', ev.guid && ev.masterId && ev.alterId && ev.voucherNumber);
check('with the moment it was observed', !!Date.parse(ev.observedAt));
check('and a note that Tally reuses them', /reuses GUID slots/i.test(ev.note));
eq('nothing to record for nothing', tallyEvidence(null), null);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
