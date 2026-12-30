import test from 'node:test';
import assert from 'node:assert/strict';
import { check, findStale, inOfficeHours, staleMessage } from './syncWatchdog.mjs';

const AT = new Date('2026-11-05T11:50:00Z');
const OLD = '2026-11-04T12:34:07.000Z'; 
const FRESH = '2026-11-05T11:30:00Z';

test('office hours are Mon-Sat 10:30-20:00 IST', () => {
  assert.equal(inOfficeHours(AT), true);
  assert.equal(inOfficeHours(new Date('2026-11-05T04:00:00Z')), false); 
  assert.equal(inOfficeHours(new Date('2026-11-05T14:45:00Z')), false); 
  assert.equal(inOfficeHours(new Date('2026-11-08T08:00:00Z')), false); 
});

test('only real companies over an hour old are stale', () => {
  const s = findStale([
    { name: 'Beta Pipes', lastSyncedAt: OLD },
    { name: 'Alpha Electricals From 15-Sep', lastSyncedAt: FRESH },
    { name: 'Alpha Electricals Testing', lastSyncedAt: OLD },
    { name: 'Alpha Electricals 15', lastSyncedAt: OLD },
  ], AT);
  assert.deepEqual(s.map((c) => c.name), ['Beta Pipes']);
  assert.match(staleMessage(s), /4 Nov, 6:04 pm/);
  assert.match(staleMessage(s), /open Tally/);
});

test('one alert a day per problem, then one "back" note', () => {
  const sent = [];
  let state = {};
  const run = (companies, at = AT) => { state = check({ companies, at, send: (n) => sent.push(n), state, save: () => {} }); };
  const stale = [{ name: 'Beta Pipes', lastSyncedAt: OLD }];
  run(stale);
  run(stale, new Date(AT.getTime() + 15 * 60_000));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].priority, 'High');
  assert.equal(sent[0].roleTarget, 'Admin');
  run([{ name: 'Beta Pipes', lastSyncedAt: new Date(AT.getTime() + 25 * 60_000).toISOString() }], new Date(AT.getTime() + 30 * 60_000));
  assert.equal(sent.length, 2);
  assert.match(sent[1].title, /again/);
});

test('a gap that comes back within 6 hours makes no new pair of alerts (T166)', () => {
  const sent = [];
  let state = {};
  const run = (companies, at) => { state = check({ companies, at, send: (n) => sent.push(n), state, save: () => {} }); };
  const stale = [{ name: 'Beta Pipes', lastSyncedAt: OLD }];
  const fresh = (at) => [{ name: 'Beta Pipes', lastSyncedAt: new Date(at.getTime() - 5 * 60_000).toISOString() }];
  const t = (min) => new Date(AT.getTime() + min * 60_000);
  run(stale, t(0)); run(fresh(t(30)), t(30));
  run(stale, t(60)); run(fresh(t(90)), t(90));
  run(stale, t(120)); run(fresh(t(150)), t(150));
  assert.equal(sent.length, 2);
  assert.match(sent[0].title, /No new Tally data/);
  assert.match(sent[1].title, /again/);
  run([...stale, { name: 'Alpha Electricals From 15-Sep', lastSyncedAt: OLD }], t(155));
  assert.equal(sent.length, 3);
});

test('no alert outside office hours', () => {
  const sent = [];
  check({ companies: [{ name: 'Beta Pipes', lastSyncedAt: OLD }], at: new Date('2026-11-05T16:00:00Z'), send: (n) => sent.push(n), state: {}, save: () => {} });
  assert.equal(sent.length, 0);
});
