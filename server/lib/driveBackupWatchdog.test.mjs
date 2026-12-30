import test from 'node:test';
import assert from 'node:assert/strict';
import { check, readStatus, STALE_HOURS } from './driveBackupWatchdog.mjs';

const AT = new Date('2026-11-23T06:00:00Z');
const SOURCES = [{ key: 'vps', label: 'Server', file: 'vps' }, { key: 'pc', label: 'Office PC', file: 'pc' }];
const files = (o) => (f) => o[f] ?? null;
const good = (iso) => ({ ok: true, finished: iso, lastSuccess: iso, errors: [] });

test('36 h is the limit', () => assert.equal(STALE_HOURS, 36));

test('fresh, late, failed and missing sources read correctly', () => {
  const rows = readStatus(SOURCES, AT, files({
    vps: good('2026-11-22T21:40:00Z'),
    pc: { ok: false, finished: '2026-11-23T00:00:00Z', lastSuccess: '2026-11-21T00:00:00Z', errors: ['sync code/avatar-web (exit 1)'] },
  }));
  assert.equal(rows[0].stale, false);
  assert.equal(rows[0].ageHours, 8.3);
  assert.equal(rows[1].stale, true);
  assert.equal(rows[1].ok, false);
  assert.deepEqual(rows[1].errors, ['sync code/avatar-web (exit 1)']);
  const none = readStatus(SOURCES, AT, files({}));
  assert.equal(none[0].setUp, false);
  assert.equal(none[0].stale, false);
});

test('one bell alert per day, then one "working again" notice; never WhatsApp', () => {
  const sent = [];
  let state = {};
  const save = (s) => { state = s; };
  const late = files({ vps: good('2026-11-21T10:00:00Z'), pc: good('2026-11-23T00:00:00Z') });
  check({ at: AT, sources: SOURCES, read: late, send: (n) => sent.push(n), state, save });
  check({ at: new Date(AT.getTime() + 3600e3), sources: SOURCES, read: late, send: (n) => sent.push(n), state, save });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].roleTarget, 'Admin');
  assert.equal(sent[0].priority, 'High');
  assert.match(sent[0].message, /Server: last good backup 44 h ago/);
  assert.ok(!('phone' in sent[0]) && !('channel' in sent[0]));
  const fine = files({ vps: good('2026-11-23T05:00:00Z'), pc: good('2026-11-23T00:00:00Z') });
  check({ at: AT, sources: SOURCES, read: fine, send: (n) => sent.push(n), state, save });
  assert.equal(sent.length, 2);
  assert.equal(sent[1].priority, 'Normal');
  assert.equal(state.failing, false);
  check({ at: AT, sources: SOURCES, read: fine, send: (n) => sent.push(n), state, save });
  assert.equal(sent.length, 2);
});

test('nothing set up yet means no alert', () => {
  const sent = [];
  check({ at: AT, sources: SOURCES, read: files({}), send: (n) => sent.push(n), state: {}, save: () => {} });
  assert.equal(sent.length, 0);
});
