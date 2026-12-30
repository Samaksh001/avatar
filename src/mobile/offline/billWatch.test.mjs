import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(os.tmpdir(), `billWatch-${process.pid}.mjs`);
buildSync({ entryPoints: [path.join(here, 'billWatch.ts')], format: 'esm', bundle: true, outfile: out, logLevel: 'warning' });
const { waitingIds, movedOn, watchWaitingOrders, BILL_WATCH } = await import(pathToFileURL(out).href);

const NOW = Date.UTC(2026, 11, 14, 6);
const ymd = (daysAgo) => new Date(NOW - daysAgo * 86_400_000).toISOString().slice(0, 10);
const row = (id, key, daysAgo = 0) => ({ id, status: 'Approved', progress: key ? { key } : null, date: ymd(daysAgo) });

function fakeClock() {
  let clock = NOW; const timers = [];
  return {
    now: () => clock,
    setTimer: (f, ms) => { const t = { f, at: clock + ms }; timers.push(t); return t; },
    clearTimer: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
    pending: () => timers.length,
    async advance(ms) {
      const end = clock + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const t = timers[0];
        if (!t || t.at > end) break;
        timers.shift(); clock = t.at; t.f();
        await new Promise((res) => setImmediate(res));
      }
      clock = end;
    },
  };
}

test('only orders waiting for a bill, and young enough to get one', () => {
  const rows = [row(1, 'approved'), row(2, 'sending'), row(3, 'in_tally'), row(4, 'billed'), row(5, 'delivered'), row(6, null), row(7, 'in_tally', 40)];
  assert.deepEqual(waitingIds(rows, NOW), [1, 2, 3]);
  assert.equal(waitingIds(Array.from({ length: 80 }, (_, i) => row(i + 1, 'in_tally')), NOW).length, BILL_WATCH.maxIds);
});

test('moved on: a new key for a watched order; a missing or empty answer is not', () => {
  const before = [row(1, 'in_tally'), row(2, 'sending')];
  assert.equal(movedOn(before, [{ id: 1, progress: { key: 'in_tally' } }, { id: 2, progress: { key: 'sending' } }]), false);
  assert.equal(movedOn(before, [{ id: 1, progress: { key: 'billed' } }]), true);
  assert.equal(movedOn(before, [{ id: 2, progress: { key: 'in_tally' } }]), true);
  assert.equal(movedOn(before, [{ id: 1, progress: null }, { id: 9, progress: { key: 'billed' } }]), false);
});

test('asks every 20 s, then stops and reloads once the bill is linked', async () => {
  const c = fakeClock();
  const asked = []; let reloads = 0; let billed = false;
  watchWaitingOrders({
    rows: [row(1, 'in_tally'), row(2, 'billed')], now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer, hidden: () => false,
    ask: async (ids) => { asked.push(ids); return [{ id: 1, progress: { key: billed ? 'billed' : 'in_tally' } }]; },
    onMoved: () => { reloads++; },
  });
  await c.advance(19_999);
  assert.equal(asked.length, 0);
  await c.advance(1);
  assert.deepEqual(asked, [[1]], 'only the waiting order is asked about');
  await c.advance(40_000);
  assert.equal(asked.length, 3);
  billed = true;
  await c.advance(20_000);
  assert.equal(reloads, 1);
  assert.equal(c.pending(), 0, 'no more asking once billed');
  await c.advance(5 * 60_000);
  assert.equal(asked.length, 4);
});

test('nothing asked while hidden; asking resumes when shown', async () => {
  const c = fakeClock(); let hidden = true; let asks = 0;
  watchWaitingOrders({ rows: [row(1, 'sending')], now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer, hidden: () => hidden, ask: async () => { asks++; return []; }, onMoved: () => {} });
  await c.advance(5 * 60_000);
  assert.equal(asks, 0);
  hidden = false;
  await c.advance(20_000);
  assert.equal(asks, 1);
});

test('gives up after 30 minutes; stop() ends it; nothing waiting = no timer', async () => {
  const c = fakeClock(); let asks = 0;
  watchWaitingOrders({ rows: [row(1, 'approved')], now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer, hidden: () => false, ask: async () => { asks++; return []; }, onMoved: () => {} });
  await c.advance(BILL_WATCH.giveUpMs + 60_000);
  assert.ok(asks >= 80 && asks <= 90, String(asks));
  assert.equal(c.pending(), 0);
  const c2 = fakeClock(); let asks2 = 0;
  const stop = watchWaitingOrders({ rows: [row(1, 'approved')], now: c2.now, setTimer: c2.setTimer, clearTimer: c2.clearTimer, hidden: () => false, ask: async () => { asks2++; return []; }, onMoved: () => {} });
  stop();
  await c2.advance(60_000);
  assert.equal(asks2, 0);
  const c3 = fakeClock();
  watchWaitingOrders({ rows: [row(1, 'billed')], now: c3.now, setTimer: c3.setTimer, clearTimer: c3.clearTimer, ask: async () => [], onMoved: () => {} });
  assert.equal(c3.pending(), 0);
});

test('a failed question is asked again next time', async () => {
  const c = fakeClock(); let asks = 0; let reloads = 0;
  watchWaitingOrders({
    rows: [row(1, 'in_tally')], now: c.now, setTimer: c.setTimer, clearTimer: c.clearTimer, hidden: () => false,
    ask: async () => { asks++; if (asks === 1) throw new Error('offline'); return [{ id: 1, progress: { key: 'billed' } }]; },
    onMoved: () => { reloads++; },
  });
  await c.advance(40_000);
  assert.equal(asks, 2);
  assert.equal(reloads, 1);
});
