// The owner's everyday questions are answered from the same figures as the pages, and nothing else is caught by them.
import assert from 'node:assert/strict';
import { readOwnerQuestion } from './ownerQuestions.mjs';
import { routeDeterministic, PATTERNS } from './aiCommandCentreCore.mjs';
import { askAsync } from './aiCommandCentre.mjs';
import { periodBooks, resolveWarehouses } from './warehouseRuntime.mjs';
import { todayIndiaYmd } from './promiseRules.mjs';
import { dashboard, computeOutstanding, profitAndLoss } from './reports.mjs';
import { getTopInsights } from './aiStrategyInsights.mjs';

let n = 0; const ok = (name, fn) => { fn(); n++; console.log('  ok', name); };
const T = '20261229';
const read = (q) => { const r = readOwnerQuestion(q, { today: T }); return r && [r.id, ...r.periods.map((p) => `${p.from}-${p.to}`)].join(' '); };
const says = (q, want) => ok(`${q} -> ${want}`, () => assert.equal(read(q), want));

says('What do we owe suppliers?', 'payables');
says('how much do we owe', 'payables');
says('supplier ko kitna dena hai', 'payables');
says('sales this month', 'sales 20261201-20261229');
says('What were our sales last month?', 'sales 20261101-20261130');
says('aaj ki sale kitni hai', 'sales 20261229-20261229');
says('is mahine ki sale', 'sales 20261201-20261229');
says('इस महीने की सेल कितनी है?', 'sales 20261201-20261229');
says('kal ki bikri', 'sales 20261228-20261228');
says('total outstanding', 'receivable');
says('kitna udhaar baaki hai market mein', 'receivable');
says('total purchase this year', 'purchase 20260401-20261229');
says('expenses this year', 'expenses 20260401-20261229');
says('is saal ka kharcha', 'expenses 20260401-20261229');
says('cash in bank', 'cash_bank');
says('what is our profit', 'profit');
says('compare this month with last month', 'sales 20261201-20261229 20261101-20261130');
says('compare purchase this month with last month', 'purchase 20261201-20261229 20261101-20261130');
says('last year profit', 'profit 20250401-20260331');
for (const q of ['which retailers owe us the most', 'who owes us', 'sales in Jaipur this month', 'top products this month', 'sales of LED bulb', 'which salesmen have falling sales this month', 'compare Jaipur vs Kota', 'low margin products', 'hello', '']) ok(`left alone: ${q}`, () => assert.equal(read(q), null));

const firm = '__combined__';
const rupees = (v) => `₹${Math.round(Math.abs(v)).toLocaleString('en-IN')}`;
const ans = (q) => { const r = routeDeterministic(q, firm); assert.equal(r.failure, null); return r; };
const whs = resolveWarehouses(firm);
const today = todayIndiaYmd();
const month = { from: `${today.slice(0, 6)}01`, to: today };
const fy = { from: `${+today.slice(4, 6) >= 4 ? today.slice(0, 4) : +today.slice(0, 4) - 1}0401`, to: today };
const out = computeOutstanding(whs, { leaveOutProjects: true });
ok('suppliers: the payable total, never what customers owe', () => {
  const r = ans('What do we owe suppliers?');
  assert.equal(r.matched, 'owner_payables'); assert.ok(r.result.insight.includes(rupees(out.payableTotal)), r.result.insight);
  assert.ok(!r.result.insight.includes(rupees(out.receivableTotal)));
});
ok('sales this month equals the Dashboard', () => assert.ok(ans('sales this month').result.insight.includes(rupees(dashboard(periodBooks(firm), month).kpis.sales.amount))));
ok('purchase this year equals the Dashboard', () => assert.ok(ans('total purchase this year').result.insight.includes(rupees(dashboard(periodBooks(firm), fy).kpis.purchase.amount))));
ok('profit equals Profit & Loss', () => assert.ok(ans('What is our profit this year?').result.insight.includes(rupees(profitAndLoss(whs, fy).netProfit))));
ok('who owes the most is still its own answer', () => assert.equal(ans('Which retailers owe us the most?').matched, 'top_outstanding'));
ok('every ready-made owner question answers itself', () => { for (const p of PATTERNS.filter((x) => /^owner_|^compare_months$/.test(x.id))) assert.equal(ans(p.label).matched, p.id, p.label); });

ok('a ready-made question with its city filled in goes to its own answer', () => {
  assert.equal(ans('Which Avatar products should we push in Tonk this week?').matched, 'push_in_market');
  assert.equal(ans('How are we doing in Tonk?').matched, 'market_summary');
  assert.equal(ans('Which Avatar product sells best in Tonk?').matched, 'top_product_in_market');
});

const follow = await askAsync({ firm, question: 'aur pichle mahine?', history: [{ q: 'sales this month', a: '' }], prev: 'sales this month' });
ok('a follow-up keeps the subject and takes the new month', () => { assert.equal(follow.matchedIntent, 'owner_sales'); assert.match(follow.insight, /last month/); });
const blank = await askAsync({ firm, question: 'How are we doing in <city>?' });
ok('a blank left in the question is asked for, not answered', () => { assert.match(blank.insight, /^Type the city name/); assert.equal(blank.supportingData.length, 0); });

ok('insights follow the dates picked and say them', () => {
  const m = getTopInsights({ firm, limit: 40, range: month }); const y = getTopInsights({ firm, limit: 40, range: fy });
  const perf = (x) => x.insights.find((i) => i.id === 'firm_performance');
  assert.ok(m.insights.every((i) => i.dates)); assert.notEqual(perf(m).insight, perf(y).insight); assert.match(perf(m).dates, /\d\d-\d\d-\d{4} to/); assert.doesNotMatch(perf(m).label, /this month/);
  assert.ok(![...m.insights, ...y.insights].some((i) => /unknown district/i.test(i.insight)));
});
console.log(`ownerQuestions: ${n} passed`);
process.exit(0);
