import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-vtypes-'));
const C = await import('./companyProfileCore.mjs');
const { classifyType } = await import('./util.mjs');
const { voucherTypeRows, voucherPreview } = await import('./voucherTypes.mjs');

let n = 0; const t = (name, fn) => { C.resetProfile(); fn(); n += 1; console.log('  ok', name); };
const types = [['Tax Invoice', 'Sales', 1000], ['Counter Slip', '', 400], ['Credit Note', '', 100]];
const typeParent = new Map(types.map(([name, parent]) => [name, parent]));
const book = () => ({
  key: 'b1', firm: 'Quasar Traders', typeParent,
  vouchers: types.map(([type, , mag], i) => ({ id: i + 1, type, mag, cls: classifyType(type, typeParent.get(type)) })),
  items: types.map(([voucherType, parent, mag], i) => ({ voucherId: i + 1, voucherType, cls: classifyType(voucherType, parent), signed: mag, mag, qty: 1, date: '20261201', party: 'Shop A' })),
});
t('types are listed with their count and the kind the app picked, unknown ones first', () => {
  const rows = voucherTypeRows([book()]);
  assert.equal(rows[0].name, 'Counter Slip'); assert.equal(rows[0].cls, 'OTHER'); assert.equal(rows[0].count, 1); assert.equal(rows[0].amount, 400);
  assert.equal(rows.find((r) => r.name === 'Tax Invoice').guess, 'SALES'); assert.equal(rows.find((r) => r.name === 'Credit Note').guess, 'CREDIT_NOTE');
});
t('the preview shows total sales now and after, and saves nothing', () => {
  const p = voucherPreview([book()], { 'counter slip': 'SALES' });
  assert.equal(p.now.amount, 900); assert.equal(p.next.amount, 1300); assert.equal(p.change, 400);
  assert.deepEqual(C.profile().voucherClasses, {});
  assert.equal(voucherPreview([book()], { 'Tax Invoice': 'OTHER' }).change, -1000);
});
t('a wrong kind or a wrong list is refused', () => {
  for (const bad of [{ x: 'NOPE' }, null, [], 'x', { x: null }]) assert.throws(() => voucherPreview([book()], bad), (e) => e.status === 400);
});
t('after saving, the books are read with the chosen kind, and the preview equals the real total', () => {
  const p = voucherPreview([book()], { 'counter slip': 'SALES' });
  assert.ok(C.useProfile({ voucherClasses: { 'Counter Slip': 'SALES' } }).ok);
  assert.equal(classifyType('COUNTER  slip', ''), 'SALES');
  assert.equal(voucherPreview([book()], C.profile().voucherClasses).now.amount, p.next.amount);
  assert.equal(voucherTypeRows([book()]).find((r) => r.key === 'counter slip').chosen, 'SALES');
});
fs.rmSync(process.env.AVATAR_DATA_ROOT, { recursive: true, force: true, maxRetries: 3 });
console.log(`voucherTypes: ${n} passed`);
process.exit(0);
