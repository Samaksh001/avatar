import assert from 'node:assert';
import { breakupFromRaw } from './billBreakup.mjs';
import { pickMedia } from './itemPicture.mjs';
import * as fs from 'node:fs';

const item = (name, qty, rate, disc, amount) => ({
  STOCKITEMNAME: name, RATE: `${rate}/pc.`, DISCOUNT: disc ? ` ${disc}` : '', AMOUNT: amount ? String(amount) : '', ACTUALQTY: ` ${qty}.00 pc.`, BILLEDQTY: ` ${qty}.00 pc.`,
  'ACCOUNTINGALLOCATIONS.LIST': { LEDGERNAME: 'State Sales 18%', AMOUNT: amount ? String(amount) : '' },
});
const led = (name, amount, party) => ({ LEDGERNAME: name, AMOUNT: String(amount), ISPARTYLEDGER: party ? 'Yes' : 'No' });
const bill = (items, ledgers) => ({ VOUCHER: { VOUCHERTYPENAME: 'SALES 2026-27', VOUCHERNUMBER: 'DEC/1495', DATE: '20261212', PARTYLEDGERNAME: 'Shop', NARRATION: 'HALF SCHEME PENDING',
  'ALLINVENTORYENTRIES.LIST': items, 'LEDGERENTRIES.LIST': ledgers } });

const b = breakupFromRaw(bill(
  [item('75408 9w High Beam', 2000, '66.40', '48.30', 68657.6), item('75107 12w Bulb', 150, '30.14', '100', 0), item('75108 15w Bulb', 112, '66.95', '100', 0)],
  [led('Shop', -81016, true), led('CGST', 6179.18), led('SGST', 6179.18), led('R/off', 0.04)]), 'Alpha', 'SALES');
assert.deepEqual(b.lines.map((l) => [l.qty, l.rate, l.disc, l.amount]), [[2000, 66.4, 48.3, 68657.6], [150, 30.14, 100, 0], [112, 66.95, 100, 0]], 'rate and discount as typed in Tally');
assert.equal(b.itemsTotal, 68657.6);
assert.deepEqual(b.charges.map((c) => [c.name, c.amount]), [['CGST', 6179.18], ['SGST', 6179.18], ['R/off', 0.04]]);
assert.equal(b.total, 81016); assert.equal(b.gap, 0);
assert.deepEqual(b.qty, { n: 2262, unit: 'pc.' });
assert.equal(b.goodsLedger, 'State Sales 18%');

const i = breakupFromRaw(bill([item('A', 10, '100.5', '', 1005)], [led('Shop', -1186, true), led('IGST', 180.9), led('R/off', 0.1)]), 'Alpha', 'SALES');
assert.equal(i.total, 1186); assert.equal(i.gap, 0); assert.equal(i.lines[0].rate, 100.5);
const g = breakupFromRaw(bill([item('A', 10, '100', '', 1000)], [led('Shop', -1050, true)]), 'Alpha', 'SALES');
assert.ok(Math.abs(g.gap) >= 49.99, `a hole is shown, not hidden: ${g.gap}`);

const z = breakupFromRaw(bill([item('A', 10, '1675', '', 16750)], [led('Shop', 0, true), led('Discount', -16750)]), 'Alpha', 'SALES');
assert.deepEqual([z.itemsTotal, z.charges[0].amount, z.total, z.gap], [16750, -16750, 0, 0]);
const back = item('B', 0, '16.53', '', -49.59); back.BILLEDQTY = back.ACTUALQTY = '-3.00 pc.';
const n = breakupFromRaw(bill([item('A', 10, '100', '', 1000), back], [led('Shop', -950.41, true)]), 'Alpha', 'SALES');
assert.deepEqual([n.lines[1].qty, n.lines[1].amount, n.itemsTotal, n.gap, n.qty.n], [-3, -49.59, 950.41, 0, 7]);
const buy = breakupFromRaw(bill([item('A', 10, '100', '', -1000)], [led('Shop', 1000, true)]), 'Alpha', 'PURCHASE');
assert.deepEqual([buy.lines[0].amount, buy.gap], [1000, 0]);
const two = (qty, per) => { const x = item('W', 1, '10', '', 100); x.BILLEDQTY = x.ACTUALQTY = qty; x.RATE = `10/${per}`; return breakupFromRaw(bill([x], [led('Shop', -100, true)]), 'Alpha', 'SALES'); };
assert.deepEqual(two(' 30 pcs =  150 mtr', 'pcs').qty, { n: 30, unit: 'pcs' });
assert.deepEqual(two(' 2 Bnd = 200 pc.', 'pc.').qty, { n: 200, unit: 'pc.' });
const gst = (x, r) => ({ ...x, GSTHSNNAME: '8539', 'RATEDETAILS.LIST': [{ GSTRATEDUTYHEAD: 'CGST', GSTRATE: String(r / 2) }, { GSTRATEDUTYHEAD: 'SGST/UTGST', GSTRATE: String(r / 2) }] });
const m = breakupFromRaw(bill([gst(item('A', 1, '100', '', 100), 18), gst(item('B', 1, '100', '', 100), 28)], [led('Shop', -246, true), led('CGST', 23), led('SGST', 23)]), 'Alpha', 'SALES');
assert.deepEqual(m.tax.rows.map((r) => [r.hsn, r.rate, r.taxable, r.tax]), [['8539', 18, 100, 18], ['8539', 28, 100, 28]]);

const shopFiles = ['retailerPortal.mjs', 'shopVoucher.mjs', 'accountConfirmation.mjs', 'whatsappDocumentsCore.mjs', 'retailerUpdates.mjs'].map((f) => new URL(`./${f}`, import.meta.url)).filter((u) => fs.existsSync(u));
assert.ok(shopFiles.length >= 3);
for (const u of shopFiles) {
  const src = fs.readFileSync(u, 'utf8');
  assert.ok(!/billBreakup/.test(src), `${u.pathname}: no staff bill for a shop`);
  assert.ok(!/notes:\s*true/.test(src), `${u.pathname}: no staff narration for a shop`);
}

const list = { codes: { 95033: '2132', 75018: '2014' }, products: { 2132: { model: '/m.glb', web: 1 }, 2014: { model: '/n.glb' } }, similar: { 95099: [{ p: '2132', s: 'the 25 L size' }] } };
assert.equal(pickMedia(list, '95033', '25 LTR').web, 'https://www.example.com/look/2132/');
assert.equal(pickMedia(list, '75018', 'X').web, undefined);
assert.deepEqual([pickMedia(list, '95099', 'Y').web, pickMedia(list, '95099', 'Y').size], ['https://www.example.com/look/2132/', 'the 25 L size']);
console.log('billBreakup: all passed');
