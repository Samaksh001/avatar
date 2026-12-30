import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-shop-ask-test-'));
process.env.AVATAR_DATA_ROOT = tmpRoot;
const Ask = await import('./shopAsk.mjs');
const Agent = await import('./aiAgent.mjs');

let pass = 0; const fails = [];
const check = (name, cond, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, extra ?? ''); } };

const row = (date, voucherNo, name, group, qty, rate, signed, unit = 'coil') => ({ date, voucherNo, name, group, qty, rate, signed, unit });
const SALES = [
  row('20260510', 'MAY/12', '1.50mm FR Wire Avatar', 'Wire & Pipe', 4, 1100, 3960),
  row('20261103', 'NOV/7', '1.50mm FR Wire Avatar', 'Wire & Pipe', 10, 1200, 10800),
  row('20261120', 'NOV/90', 'PVC Bend 25mm', 'Wire & Pipe', 100, 5, 500, 'pcs'),
  row('20260901', 'SEP/3', '2.50mm FR Wires Avatar', 'Wire & Pipe', 2, 1900, 3800),
  row('20261125', 'NOV/99', 'Havells Wire 1.5mm', 'Wire & Pipe', 1, 1500, 1500),
  row('20261101', 'NOV/2', '75001 Wave 15 W Sq 6K', 'Led Panel', 5, 220, 1045, 'pcs'),
  row('20261102', 'NOV/3', '19W Bulb Avatar', 'Bulb', 5, 90, 450, 'pcs'),
  row('20261002', 'OCT/3', '9W Bulb Avatar', 'Bulb', 20, 50, 950, 'pcs'),
];
const wire = Ask.paidLines(SALES, 'wire');
check('a PVC bend in a wire group is not "wire"', wire.length === 4 && wire.every((l) => /wire/i.test(l.item)), wire);
check('the newest bill comes first', wire[0].bill === 'NOV/99' && wire[1].bill === 'NOV/7');
check('the rate is what was paid after discount, before GST', wire[1].paidPerPieceBeforeGst === 1080 && wire[1].listRate === 1200, wire[1]);
check('a panel whose name does not say panel is found by its group', Ask.paidLines(SALES, 'panel')[0]?.bill === 'NOV/2');
check('"15w panel light" finds it too', Ask.paidLines(SALES, '15w panel light')[0]?.bill === 'NOV/2');
check('"9w" is not "19w"', Ask.paidLines(SALES, '9w bulb').map((l) => l.bill).join() === 'OCT/3');
check('nothing on the bills gives no lines', Ask.paidLines(SALES, 'geyser').length === 0);
check('no words is refused', Ask.paidLines(SALES, ' ? ') === null);

const FREE = [...SALES, row('20261201', 'DEC/1', '9W Bulb Avatar', 'Bulb', 5, 50, 0, 'pcs'), row('20261201', 'DEC/1', 'Avatar Torch', 'Torch', 1, 90, 0, 'pcs')];
check('a free piece is not what was paid', Ask.paidLines(FREE, '9w bulb').map((l) => l.bill).join() === 'OCT/3');
check('only ever free: it says free, never a rate', Ask.paidLines(FREE, 'torch')[0].paidPerPieceBeforeGst === 0 && Ask.lastPaidReply(Ask.paidLines(FREE, 'torch')).reply.includes('Torch: free (1 Dec 2026, bill DEC/1)'), Ask.lastPaidReply(Ask.paidLines(FREE, 'torch')));

const only = (name, group) => [row('20261101', 'X/1', name, group, 1, 100, 100, 'pcs')];
const finds = (q, name, group = '') => (Ask.paidLines(only(name, group), q) || []).length === 1;
check('a wireless bell is not a wire', !finds('wire', 'Door Bell Melodia Wireless Kolors', 'DOOR BELL BAJAJ') && !finds('bulb', '85151 Door Bell Bulbul Avatar', 'DOOR BELL AVATAR'));
check('a geyser spare is not a geyser, a fan box is not a fan', !finds('geyser', 'Avatar Parts - Element (Mix)', 'GEYSER SPARE AVATAR') && !finds('fan', 'Concealed Box Golden 3 inch Avatar', 'FAN BOX & CONCEAL BOX AVATAR'));
check('a PVC bend alone does not answer for wire', !finds('wire', 'PVC Bend 25mm', 'Wire & Pipe'));
check('C.Fan and C.F. are fans, a water heater is a geyser', finds('fan', '95056 C.Fan Rapido White Avatar') && finds('fan', '251455EE 1200MM C.F. Monto 12S1 Brown') && finds('fan', '900MM Leopard C/F Brown 1S Lum') && finds('geyser', '95085 Water Heater Kiya Plus 15ltr Avatar'));
check('floodlight written together is found', finds('flood light', '75505 Led 50w Alexa Slim Floodlight 6k Avatar') && finds('bulb', 'Ledbulb 9w'));
check('1.5mm is 1.50 mm, .75mm is 0.75mm, 1.5 is not 11.5', finds('1.5mm wire', '1.50 MM FR Wire') && finds('0.75mm wire', '.75MM workshop Wire KEI Green') && finds('1.5 wire', '45010 1.5mm Classy Wire Red Avatar') && !finds('1.5 wire', '11.5mm Wire') && !finds('15w panel', '75163 Panel 150w'));

const CAT = { ok: true, brands: ['Avatar', 'Havells'], items: [
  { n: 'PVC Bend 25mm', b: 'Avatar', c: 'Wire & Pipe', u: 'pcs', s: 1 }, { n: '1.50mm FR Wire Avatar', b: 'Avatar', c: 'Wire & Pipe', u: 'coil', s: 1 },
  { n: '2.50mm FR Wires Avatar', b: 'Avatar', c: 'Wire & Pipe', u: 'coil', s: 1 }, { n: 'Havells Wire 1.5mm', b: 'Havells', c: 'Wire & Pipe', u: 'coil', s: 0 },
  { n: '15 L Geyser Avatar', b: 'Avatar', c: 'Geyser', u: 'pcs', s: 1 },
] };
const HELD = { number: 'SO-002012', date: '2026-12-04', total: 728, stage: 'On payment hold', orderStage: 'Under review', hold: { reason: 'High outstanding', amount: 159429, kind: 'order' } };
let orders = [HELD];
const call = async (method, p, body) => {
  const u = new URL(p, 'http://x');
  if (u.pathname.endsWith('/catalogue')) return CAT;
  if (u.pathname.endsWith('/item-history')) { const lines = Ask.paidLines(SALES, u.searchParams.get('q')); return { ok: true, found: lines.length, lines, since: '20260510' }; }
  if (u.pathname.endsWith('/prices')) return { ok: true, prices: Object.fromEntries(body.names.map((n) => [n, /bend/i.test(n) ? 6 : 1300])) };
  if (u.pathname.endsWith('/orders') && method === 'GET') return { ok: true, rows: orders };
  return { ok: false, error: 'not in this test' };
};
const ask = async (content) => Agent.runAgent({ messages: [{ role: 'user', content }], ctx: { role: 'retailer', who: { shop: 'Test Shop' }, call } });

const a = await ask('Pichli baar wire kitne ka liya?');
const first = String(a.reply).split('\n')[1] || '';
check('the suggestion answers from the last bill: date, rate and bill number', /1\.50mm FR Wire: Rs 1,080\/coil \(3 Nov 2026, bill NOV\/7\)/.test(first), a.reply);
check('never with a PVC bend or today\'s rate', !/bend|1,300/i.test(a.reply), a.reply);
check('each product once, as on its last bill', (a.reply.match(/1\.50mm FR Wire/g) || []).length === 1 && /SEP\/3/.test(a.reply) && !/MAY\/12/.test(a.reply), a.reply);
check('no model was used', a.provider === 'instant', a.provider);
const b = await ask('Pichli baar havells wire kitne ka liya?');
check('a brand the shop names is looked up by that brand', /Rs 1,500\/coil \(25 Nov 2026, bill NOV\/99\)/.test(b.reply) && !/NOV\/7/.test(b.reply), b.reply);
const g = await ask('Pichli baar geyser kitne ka liya?');
check('not on its bills: that is said, then today\'s rate', /^10 May 2026 se ab tak aapke bill par "geyser" nahi mila/.test(g.reply) && /1,300/.test(g.reply), g.reply);
const r = await ask('wire ka rate kya hai');
check('today\'s rates start with the wires, the bend comes last', r.reply.indexOf('Wire') > 0 && r.reply.indexOf('Wire') < r.reply.indexOf('Bend'), r.reply);

const h = await ask('Mera last order kahan hai?');
check('a held order says why and what to pay', /SO-002012.*payment ke liye ruka hai \(High outstanding\)\. ₹1,59,429 dijiye/.test(h.reply), h.reply);
const e = await ask('Where is my order? status');
check('in English too', /on payment hold \(High outstanding\)\. Please pay ₹1,59,429/.test(e.reply), e.reply);
orders = [{ ...HELD, stage: 'Under review', hold: undefined }];
check('released: back to being checked', /check ho raha hai/.test((await ask('Mera last order kahan hai?')).reply));

console.log(`\nshopAsk: ${pass} passed, ${fails.length} failed`);
try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {  }
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
process.exit(0);
