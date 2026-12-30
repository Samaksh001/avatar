// Money pages with firms of any name: node server/lib/anyFirmNames.test.mjs
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';
const mem = new Database(':memory:');
configureLocalMetaDb(() => mem);
const { setFirmNames, firmChoice, useProfile, resetProfile } = await import('./companyProfileCore.mjs');
const { todayIndiaYmd } = await import('./util.mjs');
const Transport = await import('./transportExpenses.mjs');
const Buy = await import('./purchasePlan/store.mjs');
const Exp = await import('./expenses/store.mjs');
const Book = await import('./priceBook/store.mjs');
const Centres = await import('./centreVisits.mjs');
const { godownReader, godownStockKnown } = await import('./godownStock.mjs');
Exp._useDb(mem); Book._useDb(mem);

let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log(`ok ${name}`); };
const status = (code) => (e) => { assert.equal(e.status, code, e.message); return true; };

setFirmNames(['Quasar Traders', 'Sharma Lights']);
test('a firm is known by its own name; an unknown one is refused, not read as all or zero', () => {
  assert.equal(firmChoice('Quasar Traders'), 'Quasar Traders');
  assert.equal(firmChoice('sharma lights'), 'Sharma Lights');
  for (const all of ['', 'all', 'both', '__combined__', undefined]) assert.equal(firmChoice(all), '');
  assert.throws(() => firmChoice('Alpha'), status(400));
});

test('transport rates: each firm keeps its own card, Hindi names stay apart', () => {
  const a = Transport.saveRates({ company: 'Quasar Traders', rates: [{ name: 'राम ट्रांसपोर्ट', perNag: 50 }, { name: 'श्याम ट्रांसपोर्ट', perNag: 70 }] });
  assert.equal(a.rates.length, 2);
  Transport.saveRates({ company: 'Sharma Lights', rates: [{ name: 'राम ट्रांसपोर्ट', perNag: 90 }] });
  assert.equal(Transport.rateFor('राम ट्रांसपोर्ट', '', 'Quasar Traders').perNag, 50);
  assert.equal(Transport.rateFor('राम ट्रांसपोर्ट', '', 'Sharma Lights').perNag, 90);
  assert.equal(Transport.saveRates({ company: 'Quasar Traders', rates: [{ name: 'X Roadways', perNag: -5 }] }).ok, false);
});

test('purchase orders: bad dates, quantities and rates are refused', () => {
  const base = { tag: 'Quasar Traders', supplier: 'Demo Supplier', orderDate: todayIndiaYmd(), lines: [{ item: 'Fan', qty: 5, rate: 100, unit: 'Nos' }] };
  assert.ok(Buy.createOrder(base).id);
  const no = (x) => assert.throws(() => Buy.createOrder({ ...base, ...x }), status(400));
  no({ orderDate: '20260231' }); no({ orderDate: '29991231' });
  no({ lines: [{ item: 'Fan', qty: -5 }] }); no({ lines: [{ item: 'Fan', qty: 2.5, unit: 'Nos' }] }); no({ lines: [{ item: 'Fan', qty: 1e15 }] }); no({ lines: [{ item: 'Fan', qty: 1, rate: -1 }] }); no({ lines: [] });
});
test('buying settings: saving one field keeps the others', () => {
  Buy.saveItem({ tag: 'Quasar Traders', item: 'Fan', minQty: 40, supplier: 'Demo Supplier' });
  Buy.saveItem({ tag: 'Quasar Traders', item: 'Fan', skip: true });
  const s = [...Buy.itemSettings().values()][0];
  assert.deepEqual([s.minQty, s.skip, s.supplier], [40, true, 'Demo Supplier']);
});

test('expense sheets: one per date, delete can be undone whole', () => {
  assert.throws(() => Exp.saveStatement({ asOn: '20260231', from: '20260201', sales: 100 }), status(400));
  const st = Exp.saveStatement({ asOn: '20260831', from: '20260401', sales: 100000 });
  assert.throws(() => Exp.saveStatement({ asOn: '20260831', from: '20260401', sales: 1 }), status(400));
  Exp.saveLine({ statementId: st.id, head: 'salary', firm: 'Sharma Lights', amount: 1200 });
  Exp.saveLine({ statementId: st.id, head: 'salary', firm: 'Quasar Traders', amount: 800 });
  assert.throws(() => Exp.saveLine({ statementId: st.id, head: 'salary', firm: 'Nobody', amount: 5 }), status(400));
  Exp.saveSalesmanCosts({ statementId: st.id, rows: [{ salesman: 'Demo Person', salary: 500 }] });
  const plain = (s) => ({ on: s.as_on, sales: s.sales, lines: s.lines.map((l) => [l.head, l.firm, l.amount]).sort(), men: s.salesmen.map((m) => [m.salesman, m.salary]) });
  const before = plain(Exp.getStatement(st.id));
  assert.equal(before.lines.length, 2);
  const { deleted } = Exp.deleteStatement(st.id);
  assert.equal(Exp.getStatement(st.id), null);
  assert.deepEqual(plain(Exp.restoreStatement(deleted)), before);
});

test('price book: a wrong price changes nothing; undo never throws a newer price away unasked', () => {
  const { id } = Book.insertProduct({ name: 'Demo Fan', sheet: 'Fans' }, {});
  const list = Book.saveList({ name: 'Demo list' }, {});
  const field = `list:${list.id ?? list.list?.id ?? Book.listLists().find((l) => l.name === 'Demo list').id}`;
  const price = () => Book.listPrices().find((p) => (p.product_id ?? p.productId) === (id ?? 1))?.price;
  const pid = id ?? Book.listProducts()[0].id;
  const first = Book.newBatch(), second = Book.newBatch();
  Book.applyEdits([{ productId: pid, field, value: 100 }], { batch: first });
  assert.equal(Book.applyEdits([{ productId: pid, field, value: -4 }], {}).errors.length, 1);
  Book.applyEdits([{ productId: pid, field, value: 120 }], { batch: second });
  assert.throws(() => Book.undoBatch(first, {}), status(409));
  assert.equal(price(), 120);
  Book.undoBatch(second, {});
  assert.equal(price(), 100);
  Book.undoBatch(first, {});
  assert.equal(price(), undefined);
});

test('godown stock: one godown holds all; unknown split or name is refused, never 0', () => {
  const one = { godowns: ['Main'], godownStock: new Map() };
  const two = { godowns: ['Main', 'Shop'], godownStock: new Map() };
  const split = { godowns: ['Main', 'Shop'], godownStock: new Map([['fan', new Map([['Shop', 3]])]]) };
  assert.equal(godownReader([one], 'Main')(one, 'Fan', 9), 9);
  assert.equal(godownReader([one], '')?.name, undefined);
  assert.equal(godownStockKnown(two), false);
  assert.throws(() => godownReader([two], 'Main'), status(400));
  assert.throws(() => godownReader([split], 'Nowhere'), status(400));
});

test('service centres: the company is the firm key, demo ids still work', () => {
  assert.equal(Centres.companyKey('Quasar Traders'), 'Quasar Traders');
  assert.equal(Centres.companyKey('Acme'), null);
  assert.equal(Centres.companyKey('betademo2'), 'betademo2');
  assert.deepEqual(Centres.centreCompanies().map((c) => c.id), ['Quasar Traders', 'Sharma Lights']);
  assert.deepEqual(Centres.tallyCompaniesFor([{ key: 'gupta', name: 'Quasar Traders' }, { key: 'sharma', name: 'Sharma Lights' }], { company: 'Sharma Lights' }), ['sharma']);
});

resetProfile();
console.log(`${n} passed`);
