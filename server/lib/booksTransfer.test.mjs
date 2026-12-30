import assert from 'node:assert/strict';
import { MessageChannel, Worker } from 'node:worker_threads';
import { cutBooks, sendBooks, receiveBooks, takeBooks } from './booksTransfer.mjs';

const rows = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const make = () => {
  const vouchers = rows(23, (i) => ({ id: i, no: `V${i}`, gone: undefined, amount: i / 3 }));
  const nested = rows(12, (i) => ({ id: i, lines: [i] }));
  const led = { name: 'A' };
  return { key: 'x', vouchers, voucherById: new Map(vouchers.map((v) => [v.id, v])), some: [vouchers[3], vouchers[1]], items: rows(11, (i) => ({ i })), nested, small: [{ a: 1 }], ledgersArr: [led], ledgers: new Map([['a', led]]), empty: [], none: null };
};
{
  const { port1, port2 } = new MessageChannel(); const data = make(); let turns = 0; let on = true;
  const spin = () => { turns += 1; if (on) setImmediate(spin); }; spin();
  const got = receiveBooks(port2); await sendBooks(port1, data, { piece: 4, minRows: 10 });
  const out = await got; on = false; port1.close();
  assert.deepStrictEqual(out, data); assert.deepEqual(Object.keys(out), Object.keys(data));
  assert.equal(out.voucherById.get(7), out.vouchers[7]); assert.equal(out.some[0], out.vouchers[3]); assert.equal(out.ledgers.get('a'), out.ledgersArr[0]);
  assert.ok(turns > 8, 'others got turns between the pieces');
  console.log('ok same books, same rows, others served in between');
}
{
  const d = make(); const c = cutBooks(d, 10); assert.deepEqual(c.tables.map(([n]) => n), ['vouchers', 'items']); assert.equal(c.rest.nested, d.nested);
  assert.deepEqual(c.links.map((l) => l.name), ['voucherById', 'some']);
  const twice = { a: d.items, b: [...d.items] }; const t = cutBooks(twice, 10); assert.deepEqual(t.tables.map(([n]) => n), ['a']); assert.deepEqual(t.links.map((l) => l.name), ['b']);
  console.log('ok only plain tables are cut');
}
{
  const { port1, port2 } = new MessageChannel(); const got = receiveBooks(port2);
  port1.postMessage({ rest: {}, order: ['a'], tables: ['a'], links: [] }); port1.postMessage({ t: 0, rows: [{ i: 1 }] }); port1.postMessage({ end: [2] });
  await assert.rejects(got, /did not arrive whole/); port1.close();
  console.log('ok short books are refused');
}
{
  const lib = new URL('./booksTransfer.mjs', import.meta.url).href;
  const src = `import { parentPort } from 'node:worker_threads'; import { sendBooks } from '${lib}'; await sendBooks(parentPort, { vouchers: Array.from({ length: 6000 }, (_, i) => ({ i })) });`;
  const url = new URL(`data:text/javascript,${encodeURIComponent(src)}`);
  const seen = []; let queue = Promise.resolve();
  const add = (name, breakIt) => {
    const run = () => {
      seen.push(`${name} starts`); let n = 0;
      const { books, ended } = takeBooks(new Worker(url), { sentAt: [1], onPiece: () => { n += 1; if (breakIt && n === 2) throw new Error('made-up failure'); } });
      books.then((b) => seen.push(`${name} has ${b.vouchers.length}`), (e) => seen.push(`${name} failed: ${e.message}`));
      return ended;
    };
    queue = queue.then(run, run);
  };
  add('first', true); add('second', false); add('third', false);
  let timer; const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`the queue stopped: ${seen.join(', ')}`)), 10000); });
  await Promise.race([queue, late]); clearTimeout(timer);
  assert.deepEqual(seen, ['first starts', 'first failed: made-up failure', 'second starts', 'second has 6000', 'third starts', 'third has 6000']);
  console.log('ok a failed book does not stop the queue');
}
