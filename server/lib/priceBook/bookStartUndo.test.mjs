// Price book: undo asks when the value has moved, lists have their own names, removed products free their Tally items, blank rows stay off the phone.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'pb-start-'));
const Store = await import('./store.mjs');
const Engine = await import('./engine.mjs');
const Catalogue = await import('./catalogue.mjs');
const { duplicateKey } = await import('./duplicates.mjs');
const { supplierFamily } = await import('../purchasePlan/engine.mjs');
Store._useDb(new Database(':memory:'));
const status = (n) => (e) => e.status === n;
const live = (id) => Store.listProducts().find((p) => p.id === id);

test('undo after an undo that skipped a newer change asks first and never brings the undone price back', () => {
  const [id] = Store.addProducts([{ name: 'Demo Fan', sheet: 'Fans', rlp: 158 }]).ids;
  const set = (value) => Store.applyEdits([{ productId: id, field: 'rlp', value }]).batch;
  const a = set(200), b = set(300);
  assert.throws(() => Store.undoBatch(a), status(409));
  Store.undoBatch(a, { newer: 'replace' });
  assert.equal(live(id).rlp, 158);
  assert.throws(() => Store.undoBatch(b), status(409));
  assert.throws(() => Store.undoBatch(b, { newer: 'keep' }), status(409));
  assert.equal(live(id).rlp, 158);
});

test('a plain undo still works for prices, text, own columns, removed rows and two edits in one batch', () => {
  const list = Store.saveList({ name: 'Demo list' });
  const col = Store.addColumn({ label: 'Shelf', kind: 'text' });
  const num = Store.addColumn({ label: 'Box', kind: 'number' });
  const { ids: [id], batch: made } = Store.addProducts([{ name: 'Demo Bulb', sheet: 'Bulbs', rlp: 10.5 }]);
  const batch = Store.applyEdits([
    { productId: id, field: 'rlp', value: '1,250.50' }, { productId: id, field: 'rlp', value: 99 }, { productId: id, field: 'note', value: 'नया' },
    { productId: id, field: `list:${list.id}`, value: 88 }, { productId: id, field: `col:${col}`, value: 'A1' }, { productId: id, field: `col:${num}`, value: '12.0' },
  ].filter((e) => e.field !== 'note' || 'note' in live(id))).batch;
  Store.undoBatch(batch);
  assert.equal(live(id).rlp, 10.5);
  assert.equal(Store.listPrices().length, 0);
  assert.equal(Store.listCells().length, 0);
  const clear = Store.applyEdits([{ productId: id, field: 'rlp', value: '' }]).batch;
  Store.undoBatch(clear);
  assert.equal(live(id).rlp, 10.5);
  const gone = Store.removeProducts([id]).batch;
  Store.undoBatch(gone);
  assert.ok(live(id));
  Store.undoBatch(made);
  assert.equal(live(id), undefined);
});

test('a live list keeps its name to itself, in any script', () => {
  const one = Store.saveList({ name: 'Retail 30', base: 'rlp', pct: 30 });
  assert.throws(() => Store.saveList({ name: ' retail  30 ' }), /already a list/);
  Store.saveList({ name: 'थोक दाम' });
  assert.throws(() => Store.saveList({ name: 'थोक दाम' }), /already a list/);
  Store.saveList({ name: 'खुदरा दाम' });
  Store.saveList({ id: one.id, name: 'Retail 30', base: 'rlp', pct: 20 }); // same list, new %
  assert.throws(() => Store.saveList({ id: one.id, name: 'थोक दाम' }), /already a list/);
  assert.throws(() => Store.saveList({ name: 'Ｒetail 30\u200b' }), /already a list/);
  Store.saveList({ id: one.id, name: 'Retail B' });
  const renamed = Store.listHistory()[0].batch;
  const two = Store.saveList({ name: 'Retail 30' });
  assert.throws(() => Store.undoBatch(renamed), /already a list/); // an undo cannot make twins either
  Store.archiveList(two.id);
  Store.undoBatch(renamed);
  assert.equal(Store.getList(one.id).name, 'Retail 30');
  Store.archiveList(one.id);
  Store.saveList({ name: 'Retail 30' });
});

test('a removed product frees its Tally item; the undo of the removal keeps the link', () => {
  const [old] = Store.addProducts([{ name: 'Demo Pipe', code: '501', sheet: 'Pipes' }]).ids;
  Store.setLink({ firm: 'Quasar Traders', tallyName: '501 Demo Pipe', productId: old });
  const batch = Store.removeProducts([old]).batch;
  assert.equal(Store.listLiveLinks().length, 0);
  Store.undoBatch(batch);
  assert.equal(Store.listLiveLinks().length, 1);
  Store.removeProducts([old]);
  const [fresh] = Store.addProducts([{ name: 'Demo Pipe', code: '501', sheet: 'Pipes' }]).ids;
  assert.equal(Store.saveAutoLinks([{ firm: 'Quasar Traders', tallyName: '501 Demo Pipe', productId: fresh, method: 'code' }]), 1);
  assert.deepEqual(Store.listMainLinks().map((l) => l.product_id), [fresh]);
  Store.setLink({ firm: 'Quasar Traders', tallyName: '501 Demo Pipe', productId: fresh, pack: 6 });
  Store.saveAutoLinks([{ firm: 'Quasar Traders', tallyName: '501 Demo Pipe', productId: fresh, method: 'code' }]);
  assert.equal(Store.listMainLinks()[0].pack, 6); // a hand-made link stays
});

test('an update that moves products to another sheet gives them the order of the file', () => {
  const names = ['Cc', 'Aa', 'Bb'];
  Store.addProducts([{ name: 'Aa', code: 'x1', sheet: 'S1' }, { name: 'Bb', code: 'x2', sheet: 'S2' }, { name: 'Cc', code: 'x3', sheet: 'S3' }]);
  const code = { Aa: 'x1', Bb: 'x2', Cc: 'x3' };
  Engine.applyRows(names.map((name) => ({ name, code: code[name], sheet: 'Main' })), { mode: 'update' });
  const order = Store.listProducts().filter((p) => p.sheet === 'Main').sort((a, b) => a.sort_no - b.sort_no).map((p) => p.name);
  assert.deepEqual(order, names);
  Engine.applyRows([{ name: 'Aa', code: 'x1', sheet: 'Main', rlp: 5 }], { mode: 'update' });
  assert.deepEqual(Store.listProducts().filter((p) => p.sheet === 'Main').sort((a, b) => a.sort_no - b.sort_no).map((p) => p.name), names);
});

test('a row without a name yet is not in the phone price list', () => {
  const [id] = Store.addProducts([{ name: 'New product', sheet: 'Main' }]).ids;
  assert.ok(!Catalogue.catalogue().rows.some((r) => r.name === 'New product'));
  Store.applyEdits([{ productId: id, field: 'name', value: 'Demo Lamp' }]);
  assert.ok(Catalogue.catalogue().rows.some((r) => r.name === 'Demo Lamp'));
});

test('Hindi names stay apart', () => {
  assert.notEqual(duplicateKey({ code: '1', sheet: 'S', name: 'पंखा' }), duplicateKey({ code: '1', sheet: 'S', name: 'बल्ब' }));
  assert.equal(supplierFamily('शर्मा ट्रेडर्स'), 'शर्मा');
  assert.equal(supplierFamily('R & K Traders (2)'), 'r');
});
