import { approveOrderDraft, correctOrderDraftLine } from './whatsappConnect.mjs';
import { addOrderDraft, getOrderDraft } from './whatsappStore.mjs';
import { openMetaDb } from './metaDb.mjs';
import { getManualTrainingContext } from './aiOrderWriterCore.mjs';
import { resolveWarehouses } from './warehouse.mjs';

const TAG = 'WA-DRAFT-CORRECTION-TEST';
const AUTHOR = 'wa-draft-correction-test';
let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '->' + JSON.stringify(detail)); }
}

const db = openMetaDb();
getManualTrainingContext(); // makes the tables for learned names, which a new set of books does not have yet

const wh = resolveWarehouses('__combined__').find((w) => w.stockSummary?.length);
const realItem = wh?.stockSummary?.[0];
if (!wh || !realItem) throw new Error('No stock item available in the read-only warehouse fixture.');

let createdLogIds = [];
let createdDraftId = null;
function insertLogRow({ rawLine, candidates }) {
  const r = db.prepare(`INSERT INTO ai_order_parse_log
    (firm, retailer_ledger_name, salesman, raw_line, parsed_item_text, parsed_qty, parsed_unit,
     matched_item_name, confidence, method, score, candidates_json, author, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(wh.firm, `${TAG} Retailer`, null, rawLine, rawLine, 1, 'pc', null, 'Low', 'fuzzy_low', 0.6, JSON.stringify(candidates), AUTHOR, new Date().toISOString());
  createdLogIds.push(r.lastInsertRowid);
  return r.lastInsertRowid;
}
function createDraft(args) {
  createdDraftId = addOrderDraft(args);
  return createdDraftId;
}
function cleanup() {
  if (createdDraftId) db.prepare('DELETE FROM wa_order_drafts WHERE id=?').run(createdDraftId);
  for (const id of createdLogIds) db.prepare('DELETE FROM ai_order_parse_log WHERE id=?').run(id);
  db.prepare('DELETE FROM product_aliases WHERE alias LIKE ?').run(`${TAG}%`);
  createdLogIds = []; createdDraftId = null;
}

console.log('\ncorrectOrderDraftLine: happy path (single-line draft)');
try {
  const candidates = [{ name: realItem.name, group: realItem.group, unit: '', closingQty: realItem.closingQty, rate: realItem.rate, score: 0.62, method: 'fuzzy_low' }];
  const logId = insertLogRow({ rawLine: `${TAG} unresolved shorthand`, candidates });
  const draftId = createDraft({
    firm: wh.firm, retailerLedgerId: `${TAG}-id`, retailerLedgerName: `${TAG} Retailer`,
    sourceText: `${TAG} unresolved shorthand`,
    parsed: [{ logId, raw: `${TAG} unresolved shorthand`, qty: null, unit: 'pc', itemText: `${TAG} unresolved shorthand`, matched: null, confidence: 'Low', candidates }],
    matched: [], confidence: 'Low', createdBy: 'bot',
  });

  const res = correctOrderDraftLine({ draftId, logId, chosenItemName: realItem.name, quantity: 7, author: AUTHOR });
  check('correction succeeds', res.ok === true, res);
  check('confidence recomputes to High (only line, now matched)', res.confidence === 'High', res);
  check('complete corrected draft becomes pending and approvable', res.status === 'pending' && res.readyForApproval === true, res);

  const row = getOrderDraft(draftId);
  const parsed = JSON.parse(row.parsed_json);
  const matched = JSON.parse(row.matched_json);
  check('draft row confidence persisted as High', row.confidence === 'High', row.confidence);
  check('parsed line now carries the chosen match', parsed[0].matched?.name === realItem.name, parsed[0].matched);
  check('staff-entered positive quantity is persisted exactly', parsed[0].qty === 7, parsed[0]);
  check('matched array now includes the corrected line', matched.length === 1 && matched[0].matched?.name === realItem.name, matched);

  const logRow = db.prepare('SELECT corrected_to FROM ai_order_parse_log WHERE id=?').get(logId);
  check('the underlying parse-log row records the correction (learning loop entry point)', logRow?.corrected_to === realItem.name, logRow);
} finally { cleanup(); }

console.log('\ncorrectOrderDraftLine: remember:false applies the correction but does not teach the AI');
try {
  const candidates = [{ name: realItem.name, group: realItem.group, unit: '', closingQty: realItem.closingQty, rate: realItem.rate, score: 0.62, method: 'fuzzy_low' }];
  const rawLine = `${TAG} one-off typo`;
  const logId = insertLogRow({ rawLine, candidates });
  const draftId = createDraft({
    firm: wh.firm, retailerLedgerId: `${TAG}-id`, retailerLedgerName: `${TAG} Retailer`,
    sourceText: rawLine,
    parsed: [{ logId, raw: rawLine, qty: null, unit: 'pc', itemText: rawLine, matched: null, confidence: 'Low', candidates }],
    matched: [], confidence: 'Low', createdBy: 'bot',
  });

  const res = correctOrderDraftLine({ draftId, logId, chosenItemName: realItem.name, quantity: 3, author: AUTHOR, remember: false });
  check('correction still succeeds with remember:false', res.ok === true, res);
  const row = getOrderDraft(draftId);
  const parsed = JSON.parse(row.parsed_json);
  check('the match is still applied to the draft', parsed[0].matched?.name === realItem.name, parsed[0].matched);

  const logRow = db.prepare('SELECT corrected_to FROM ai_order_parse_log WHERE id=?').get(logId);
  check('the parse-log row still records what was picked (audit trail)', logRow?.corrected_to === realItem.name, logRow);

  const alias = db.prepare('SELECT id FROM product_aliases WHERE alias = ?').get(rawLine);
  check('but no alias was written — the AI was NOT taught this shorthand', !alias, alias);
} finally { cleanup(); }

console.log('\napproveOrderDraft: never defaults a missing quantity to one');
try {
  const draftId = createDraft({
    firm: wh.firm, retailerLedgerId: `${TAG}-id`, retailerLedgerName: `${TAG} Retailer`,
    sourceText: `${TAG} missing quantity`,
    parsed: [{ raw: `${TAG} missing quantity`, qty: null, unit: 'pc', itemText: realItem.name, matched: realItem, confidence: 'High', candidates: [] }],
    matched: [{ raw: `${TAG} missing quantity`, qty: null, unit: 'pc', itemText: realItem.name, matched: realItem, confidence: 'High', candidates: [] }], confidence: 'High', createdBy: 'bot',
  });
  const res = await approveOrderDraft({ id: draftId, author: AUTHOR });
  check('approval rejects a missing quantity instead of silently creating one unit', res.ok === false, res);
  check('incomplete draft remains flagged for correction', getOrderDraft(draftId)?.status === 'needs_correction', getOrderDraft(draftId));
} finally { cleanup(); }

console.log('\ncorrectOrderDraftLine: a second unresolved line keeps the draft at Partial, not High');
try {
  const candidatesA = [{ name: realItem.name, group: realItem.group, unit: '', closingQty: realItem.closingQty, rate: realItem.rate, score: 0.62, method: 'fuzzy_low' }];
  const logIdA = insertLogRow({ rawLine: `${TAG} line A`, candidates: candidatesA });
  const logIdB = insertLogRow({ rawLine: `${TAG} line B (stays unresolved)`, candidates: [] });
  const draftId = createDraft({
    firm: wh.firm, retailerLedgerId: `${TAG}-id`, retailerLedgerName: `${TAG} Retailer`,
    sourceText: `${TAG} line A\n${TAG} line B (stays unresolved)`,
    parsed: [
      { logId: logIdA, raw: `${TAG} line A`, qty: 1, unit: 'pc', itemText: `${TAG} line A`, matched: null, confidence: 'Low', candidates: candidatesA },
      { logId: logIdB, raw: `${TAG} line B (stays unresolved)`, qty: 1, unit: 'pc', itemText: `${TAG} line B (stays unresolved)`, matched: null, confidence: 'None', candidates: [] },
    ],
    matched: [], confidence: 'Low', createdBy: 'bot',
  });

  const res = correctOrderDraftLine({ draftId, logId: logIdA, chosenItemName: realItem.name, author: AUTHOR });
  check('correcting one of two lines succeeds', res.ok === true, res);
  check('confidence is Partial, not High, while line B is still unresolved', res.confidence === 'Partial', res);
} finally { cleanup(); }

console.log('\ncorrectOrderDraftLine: rejects invalid input rather than silently doing nothing');
try {
  const res1 = correctOrderDraftLine({ draftId: 999999999, logId: 1, chosenItemName: 'anything', author: AUTHOR });
  check('unknown draft id is rejected', res1.ok === false, res1);

  const candidates = [{ name: realItem.name, group: realItem.group, unit: '', closingQty: realItem.closingQty, rate: realItem.rate, score: 0.62, method: 'fuzzy_low' }];
  const logId = insertLogRow({ rawLine: `${TAG} guard test`, candidates });
  const draftId = createDraft({
    firm: wh.firm, retailerLedgerId: `${TAG}-id`, retailerLedgerName: `${TAG} Retailer`,
    sourceText: `${TAG} guard test`,
    parsed: [{ logId, raw: `${TAG} guard test`, qty: 1, unit: 'pc', itemText: `${TAG} guard test`, matched: null, confidence: 'Low', candidates }],
    matched: [], confidence: 'Low', createdBy: 'bot',
  });

  const res2 = correctOrderDraftLine({ draftId, logId: logId + 987654, chosenItemName: realItem.name, author: AUTHOR });
  check('unknown logId on a real draft is rejected', res2.ok === false, res2);

  const res3 = correctOrderDraftLine({ draftId, logId, chosenItemName: 'A Product That Was Never Offered As A Candidate', author: AUTHOR });
  check('a name outside the real candidate list is rejected (never invents a match)', res3.ok === false, res3);
} finally { cleanup(); }

console.log(`\nwhatsappDraftCorrection: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
