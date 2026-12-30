// What the office is told when a typed order is made: stuck lines by name, and nothing doubtful passed unseen.
import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import assert from 'node:assert';
import { parseAndMatchOrder, reviewOrderLine } from './aiOrderWriterCore.mjs';
import { createOrderDraftEngine } from './orderDraftEngineCore.mjs';
import { extractProductCode } from './productIntelligence.mjs';

const FIRM = 'शर्मा & Sons';
const BOOKS = { 'NV-101 Tara Bulb 9W': 50, 'NV-102 Tara Bulb 12W': 70, 'NV-201 Sona & Co Socket 6A': 40, 'चाँद पंखा 1200mm': 1200 };
const candidates = Object.keys(BOOKS).map((name) => ({ name, firm: FIRM, group: 'G', category: '', unit: 'pcs', closingQty: 900, aliases: [], root: '', isFan: false }));
const drafts = new Map(); const made = [];
const learned = [];
const engine = createOrderDraftEngine({
  parseAndMatchOrder: (o) => parseAndMatchOrder({ ...o, candidates, retailerLedgerName: null, log: false }), extractProductCode, reviewOrderLine,
  parseWhatsAppChat: () => ({ ok: true, notRead: [], blocks: [{ retailerNameGuess: 'Test & Shop', retailerMatch: { name: 'Test & Shop' }, notes: ['Total 10', 'urgent'], items: [] }, { retailerNameGuess: 'Shop "9"', retailerMatch: null, notes: ['28/12'], items: [] }] }),
  resolveWarehouses: () => [{ name: FIRM, firm: FIRM, stockSummary: Object.keys(BOOKS).map((name) => ({ name, closingQty: 900 })), itemMeta: new Map() }],
  getRetailerItemPrice: ({ itemName }) => ({ ok: true, rate: BOOKS[itemName], source: 'test' }),
  createOrder: (o) => { made.push(o); return { ok: true, id: made.length, orderNumber: `T-${made.length}` }; },
  submitOrder: () => ({ ok: true }), recordAliasCorrection: () => ({ ok: true }), auditFn: () => {}, logCorrection: (_, c) => { learned.push(c.remember); },
  store: {
    createDraft: (d) => { const id = drafts.size + 1; drafts.set(id, { id, status: d.status, ...d, retailer_ledger_name: d.retailerLedgerName, firm: d.firm, lines: d.lines.map((l, i) => ({ ...l, lineId: i + 1 })) }); return id; },
    getDraft: (id) => drafts.get(id) || null, updateDraft: (id, p) => Object.assign(drafts.get(id), p, p.linkedOrderId ? { linked_order_id: p.linkedOrderId } : {}), logAudit: () => {},
  },
});
const draft = (text) => { const r = engine.createDraftFromText({ firm: FIRM, retailerLedgerName: 'Test & Shop', text, author: 't', sourceChannel: 'desktop_paste' }); assert.ok(r.ok !== false, r.error); return r.draftId ?? r.id ?? r.draft?.id; };
const submit = (id, more = {}) => engine.submitDraft({ draftId: id, author: 't', role: 'Accountant', ...more });

// A line with no product is named, and its id comes back so the screen can mark it.
let id = draft('NV-101 20 pcs\nxyz pump 2');
let r = submit(id);
assert.equal(r.ok, false); assert.equal(r.error, 'Pick a product or press skip for: xyz pump 2.');
assert.deepEqual(r.blockingLineIds, [drafts.get(id).lines[1].lineId]);
engine.correctLine({ draftId: id, lineId: r.blockingLineIds[0], remove: true, author: 't' });
r = submit(id); assert.ok(r.ok, r.error); assert.equal(made.at(-1).items.length, 1); assert.equal(made.at(-1).items[0].quantity, 20);

// A rate he wrote never becomes a quantity or our rate; the order waits until somebody has seen it, and the approver reads it too.
id = draft('NV-101 10 pcs @ 45');
r = submit(id); assert.equal(r.requiresAcknowledgement, true); assert.match(r.warnings.join(' '), /rate 45/);
r = submit(id, { acknowledgeWarnings: true }); assert.ok(r.ok, r.error);
let it = made.at(-1).items[0]; assert.deepEqual([it.quantity, it.rate], [10, 50]); assert.match(it.note, /he wrote rate 45, the rate in the books is 50/i);

// Two bulbs fit: the office picks. After the pick the line is clear and goes.
id = draft('bulb 30');
r = submit(id); assert.match(r.error, /^Pick a product or press skip for: bulb 30\.$/);
engine.correctLine({ draftId: id, lineId: r.blockingLineIds[0], chosenItemName: 'NV-102 Tara Bulb 12W', author: 't' });
r = submit(id); assert.ok(r.ok, JSON.stringify(r)); assert.equal(made.at(-1).items[0].quantity, 30);
assert.equal(learned.at(-1), false, 'a pick for "bulb" is not learned for every shop');

// Phone order, sent without picking: each doubt goes in the note, no product is guessed and it carries no rate.
r = submit(draft('bulb 30\nNV-101 5 pcs return\nNV-201 4\nचाँद पंखा 6'), { quick: true, acknowledgeWarnings: true }); assert.ok(r.ok, r.error);
const items = made.at(-1).items; assert.equal(items.length, 4);
for (const i of [0, 1]) { assert.match(items[i].stockItemName, /^To match: /); assert.equal(items[i].rate, 0); }
assert.match(items[1].note, /return/);
assert.deepEqual([items[2].stockItemName, items[2].quantity], ['NV-201 Sona & Co Socket 6A', 4]);
assert.deepEqual([items[3].stockItemName, items[3].quantity], ['चाँद पंखा 1200mm', 6]);

// Words of a pasted chat that are no product stay on the order as a note, and the shop warning goes once the shop is picked.
const [known, unknown] = engine.createDraftsFromPastedChat({ firm: FIRM, text: 'x', author: 't' }).drafts;
assert.equal(known.note, 'Total 10 · urgent'); assert.match(unknown.note, /^28\/12 · Retailer .* could not be confidently matched\.$/);
engine.setDraftRetailer({ draftId: unknown.id, retailerLedgerName: 'Test & Shop', author: 't' }); assert.equal(drafts.get(unknown.id).note, '28/12');
console.log('order reader submit: ok');
