import assert from 'node:assert/strict';
import { replacementRatio } from './replacementRatio.mjs';
import { useProfile } from './companyProfileCore.mjs';

// These books belong to a company whose own brand is Avatar; a new company has no own brand.
useProfile({ brand: { mode: 'match', name: 'Avatar', words: ['avatar'], groups: ['avatar'] } });

let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log('ok -', name); };
const sale = (date, name, qty, group = 'Avatar') => ({ date, name, qty, mag: qty * 100, cls: 'SALES', voucherType: 'Sales', rootStockGroup: group, voucherId: `s${date}${name}` });
const back = (date, name, qty, signed = -1, group = 'Avatar') => ({ date, name, qty, mag: qty * 100, signed, cls: 'OTHER', voucherType: 'DIS/ REPLACEMENT', rootStockGroup: group, party: 'Shop A', voucherId: `r${date}${name}` });

const books = [{ name: 'Alpha Electricals', items: [
  sale('20250510', 'Bulb 9W', 100), back('20250520', 'Bulb 9W', 2),
  sale('20260505', 'Bulb 9W', 200), back('20260512', 'Bulb 9W', 4), back('20260512', 'Bulb 9W', 4, 1),
  sale('20260610', 'Bulb 9W', 100), back('20260615', 'Bulb 9W', 6),
  sale('20260610', 'Fan Other', 50, 'Crompton'), back('20260611', 'Fan Other', 5, -1, 'Crompton'),
] }, { name: 'Beta Pipes - 17', items: [sale('20260601', 'Bulb 9W', 1000)] }];

t('months, firm and the incoming line only', () => {
  const r = replacementRatio(books, { from: '20260401', to: '20261123', firm: 'Alpha Electricals' });
  assert.deepEqual(r.byMonth.map((m) => [m.month, m.sold, m.replaced]), [['202605', 200, 4], ['202606', 150, 11]]);
  assert.equal(r.total.replaced, 15);
  assert.equal(r.total.sold, 350);
});

t('Avatar only leaves other brands out', () => {
  const r = replacementRatio(books, { from: '20260401', to: '20261123', firm: 'Alpha Electricals', avatar: true });
  assert.equal(r.total.replaced, 10);
  assert.equal(r.total.sold, 300);
  assert.equal(r.rows.some((x) => x.name === 'Fan Other'), false);
});

t('last year = the same dates a year back', () => {
  const r = replacementRatio(books, { from: '20260401', to: '20261123', firm: 'Alpha Electricals', avatar: true, withLast: true });
  assert.equal(r.last.from, '20250401');
  assert.equal(r.last.total.replaced, 2);
  assert.equal(r.last.total.ratioPct, 2);
  assert.equal(r.last.byMonth[0].month, '202505');
});

t('both firms add up', () => {
  const r = replacementRatio(books, { from: '20260401', to: '20261123', firm: '__combined__', avatar: true });
  assert.equal(r.total.sold, 1300);
});

const line = (o) => ({ cls: 'SALES', voucherType: 'Sales', rootStockGroup: 'Avatar', stockGroupPath: 'Avatar / LED', party: 'Shop A', mag: o.qty * 100, signed: 1, ...o });
const note = (o) => line({ cls: 'OTHER', voucherType: 'DIS/ REPLACEMENT', signed: -1, ...o });
const mixed = [{ name: 'Alpha Electricals', items: [
  line({ date: '20260325', name: 'Bulb 9W', qty: 12, voucherId: 'b0', voucherNo: '0' }),       
  note({ date: '20260405', name: 'Bulb 9W', qty: 12, voucherId: 'n0', voucherNo: 'CN0' }),     
  line({ date: '20260501', name: 'Bulb 9W', qty: 85, voucherId: 'b1', voucherNo: '1' }),
  note({ date: '20260508', name: 'Bulb 9W', qty: 85, voucherId: 'n1', voucherNo: 'CN1' }),     
  line({ date: '20260601', name: 'Bulb 9W', qty: 200, voucherId: 'b2', voucherNo: '2', party: 'Shop B' }),
  note({ date: '20260610', name: 'Bulb 9W', qty: 10, voucherId: 'n2', voucherNo: 'CN2', party: 'Shop B' }), 
  line({ date: '20260611', name: 'Avatar Parts Stator', qty: 15, voucherId: 'b3', voucherNo: '3', stockGroupPath: 'Avatar / C.FAN SPARE AVATAR' }),
  note({ date: '20260612', name: 'Avatar Parts Stator', qty: 2, voucherId: 'n3', voucherNo: 'CN3', stockGroupPath: 'Avatar / C.FAN SPARE AVATAR' }),
] }];
t('a note that only undoes a bill is no piece back; a spare sold is no piece sold', () => {
  const r = replacementRatio(mixed, { from: '20260401', to: '20261123', avatar: true });
  assert.deepEqual([r.total.sold, r.total.replaced], [285, 12]);
  assert.deepEqual(r.undone, { notes: 2, pieces: 97, value: 9700 });
  assert.equal(r.sparesSold, 15);
  assert.deepEqual(r.byMonth.map((m) => [m.month, m.sold, m.replaced]), [['202605', 85, 0], ['202606', 200, 12]]);
  const stator = r.rows.find((x) => /Stator/.test(x.name));
  assert.deepEqual([stator.sold, stator.replaced], [15, 2]); 
});
const { serviceLines, serviceCost } = await import('./expenses/serviceCost.mjs');
t('Service cost counts the same pieces', () => {
  const lines = serviceLines(mixed, null, { from: '20260401', to: '20261123' });
  const p = serviceCost(lines, [], { from: '20260401', to: '20261123' }).products.total;
  const r = replacementRatio(mixed, { from: '20260401', to: '20261123', avatar: true }).total;
  assert.deepEqual([p.soldQ, p.replQ], [r.sold, r.replaced]);
  assert.equal(p.periodPer100, Math.round(r.ratioPct * 10) / 10);
});
t('an old book is read up to the day the next one starts, and a bill in both counts once', () => {
  const bill = line({ date: '20260914', name: 'Bulb 9W', qty: 7, voucherId: 'x', voucherNo: '77' });
  const two = [{ name: 'Alpha Electricals 25-26', items: [bill, line({ date: '20260920', name: 'Bulb 9W', qty: 5, voucherId: 'y', voucherNo: '78' })] }, { name: 'Alpha Electricals', items: [{ ...bill, voucherId: 'z' }, line({ date: '20260921', name: 'Bulb 9W', qty: 3, voucherId: 'w', voucherNo: '79' })] }];
  assert.equal(replacementRatio(two, { from: '20260401', to: '20261123', until: new Map([['Alpha Electricals 25-26', '20260914']]) }).total.sold, 10);
});

console.log(`${passed} passed`);
