import { createOrderDraftEngine } from './orderDraftEngineCore.mjs';
import { hydrateDraft } from './orderDraftCore.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const ITEMS = [
  { name: '20W BATTEN LUMINOUS', unit: 'Pcs', group: 'LED', qty: 40, rate: 100 },
  { name: '20W BATTEN BAJAJ', unit: 'Pcs', group: 'LED', qty: 3, rate: 90 },
  { name: 'PVC PIPE 20MM', unit: 'Bnd', group: 'PVC', qty: 12, rate: 1684.75 },
  { name: '1200MM C.F FALCON Bajaj ( Closed)', unit: 'Pcs', group: 'FAN', qty: 1, rate: 1500 },
];
const wh = {
  name: 'Test Co', firm: 'Test Co', ledgersArr: [],
  stockSummary: ITEMS.map((i) => ({ name: i.name, group: i.group, closingQty: i.qty })),
  itemMeta: new Map(ITEMS.map((i) => [i.name.toLowerCase(), { name: i.name, unit: i.unit, group: i.group, rootStockGroup: i.group }])),
};
const pick = (name) => { const i = ITEMS.find((x) => x.name === name); return { name, unit: i.unit, group: i.group, score: 0.95 }; };
let parsedLines = [];
const drafts = new Map(); const taught = []; const orders = [];
const engine = createOrderDraftEngine({
  parseAndMatchOrder: () => ({ lines: parsedLines, notes: [] }), parseWhatsAppChat: () => ({ blocks: [] }),
  logCorrection: (id, c) => { taught.push({ id, ...c }); return { ok: true }; }, extractProductCode: () => null,
  getRetailerItemPrice: ({ itemName }) => { const i = ITEMS.find((x) => x.name === itemName); return i ? { ok: true, rate: i.rate, priceLevel: 'RLP', source: 'level' } : { ok: false }; },
  getItemPriceAtLevel: () => null,
  createOrder: (o) => { orders.push(o); return { ok: true, id: orders.length, orderNumber: `T-${orders.length}` }; }, submitOrder: () => ({ ok: true }), auditFn: () => {},
  resolveWarehouses: () => [wh],
  store: {
    createDraft: (d) => { const id = drafts.size + 1; drafts.set(id, { id, firm: d.firm, retailer_ledger_name: d.retailerLedgerName, status: d.status, lines: d.lines }); return id; },
    getDraft: (id) => drafts.get(id), updateDraft: (id, p) => Object.assign(drafts.get(id), p), logAudit: () => {}, listDrafts: () => [], listAudit: () => [],
  },
});
const line = (logId, raw, matchedName, extra = {}) => ({ logId, raw, itemText: raw, qty: 2, unit: null, matched: matchedName ? pick(matchedName) : null, confidence: matchedName ? 'High' : 'Low', matchQuality: matchedName ? 'High' : 'Low', candidates: [], ...extra });
const draftOf = (...lines) => { parsedLines = lines; return engine.createDraftFromText({ firm: 'Test Co', retailerLedgerName: 'Shop', text: 'x', sourceChannel: 'desktop' }).draft; };
const has = (l, re) => l.warnings.some((w) => re.test(w));

console.log('\n--- "2 dibba" of an item billed per piece ---');
{
  const d = draftOf(line(1, 'batten 2 dibba', '20W BATTEN LUMINOUS', { unit: 'dibba' }));
  check('the line says what to check', has(d.lines[0], /^Check: he wrote "dibba" \(box\).*set how many Pcs/), d.lines[0].warnings);
  const ask = engine.submitDraft({ draftId: d.id, author: 'Acc' });
  check('it asks before the order is made', ask.requiresAcknowledgement === true && ask.warnings.some((w) => /dibba/.test(w)), ask);
  engine.submitDraft({ draftId: d.id, author: 'Acc', acknowledgeWarnings: true });
  const it = orders.at(-1).items[0];
  check('made anyway, the order carries the mark and a unit Tally knows', it.unit === 'Pcs' && /Salesman wrote "batten 2 dibba"\. Check: he wrote/.test(it.note), it);

  const d2 = draftOf(line(2, 'batten 2 dibba', '20W BATTEN LUMINOUS', { unit: 'dibba' }));
  const fixed = engine.correctLine({ draftId: d2.id, lineId: 2, quantity: 24, author: 'Acc' }).line;
  check('setting the count answers it: 24 Pcs, nothing left to check', fixed.unit === 'Pcs' && fixed.normalizedQty === 24 && !fixed.warnings.length, fixed);
  engine.submitDraft({ draftId: d2.id, author: 'Acc' });
  check('and the order has no mark', orders.at(-1).items[0].note === undefined && orders.at(-1).items[0].amount === 2400, orders.at(-1).items[0]);

  const plain = draftOf(line(3, 'batten 2 nag', '20W BATTEN LUMINOUS', { unit: 'nag' }));
  check('"2 nag" has nothing to check', !plain.lines[0].warnings.length, plain.lines[0].warnings);
}

console.log('\n--- written in pieces, billed per bundle ---');
{
  const d = draftOf(line(4, 'pipe 20mm 2 pc', 'PVC PIPE 20MM', { unit: 'pc' }));
  check('still said as before', has(d.lines[0], /^Written as 2 pc, but this item is billed per Bnd/), d.lines[0].warnings);
  const asBundle = engine.correctLine({ draftId: d.id, lineId: 4, unit: 'Bnd', author: 'Acc' }).line;
  check('the right unit clears it', !has(asBundle, /billed per/) && asBundle.unit === 'Bnd', asBundle.warnings);
  const back = engine.correctLine({ draftId: d.id, lineId: 4, unit: 'pc', author: 'Acc' }).line;
  check('a wrong one brings it back', has(back, /billed per Bnd/), back.warnings);
}

console.log('\n--- another product ---');
{
  const d = draftOf(line(5, 'batten 20w', '20W BATTEN LUMINOUS', { qty: 10 }));
  const l = engine.correctLine({ draftId: d.id, lineId: 5, chosenItemName: '20W BATTEN BAJAJ', author: 'Acc' }).line;
  check('its own rate and its own stock', l.resolvedPrice === 90 && l.availableStock === 3 && has(l, /exceeds available stock \(3\)/), l);
  check('and it is remembered', taught.at(-1).remember === true && l.correctionState === 'remembered', taught.at(-1));
}

console.log('\n--- a closed item ---');
{
  const d = draftOf(line(6, 'bajaj falcon', null, { closedMatch: '1200MM C.F FALCON Bajaj ( Closed)' }));
  check('its name is said, nothing is offered', has(d.lines[0], /"1200MM C\.F FALCON Bajaj \( Closed\)", is closed in Tally/) && d.lines[0].candidates.length === 0, d.lines[0]);
  const l = engine.correctLine({ draftId: d.id, lineId: 6, chosenItemName: '1200MM C.F FALCON Bajaj ( Closed)', author: 'Acc', remember: true }).line;
  check('picked on purpose, the line says it is closed', l.matchedItem?.name.includes('FALCON') && has(l, /marked closed in Tally/), l.warnings);
  check('and the words are never remembered for it', taught.at(-1).remember === false && l.correctionState === 'not_remembered', taught.at(-1));
  const old = hydrateDraft({ id: 1, lines_json: JSON.stringify([{ lineId: 1, candidates: [pick('1200MM C.F FALCON Bajaj ( Closed)'), pick('20W BATTEN BAJAJ')] }]) });
  check('a draft saved earlier no longer offers it either', old.lines[0].candidates.length === 1 && old.lines[0].candidates[0].name === '20W BATTEN BAJAJ', old.lines[0].candidates);
}

console.log(`\norderDraftLineChecks: ${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1); }
