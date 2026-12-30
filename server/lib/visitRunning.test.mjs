import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-visit-running-test-'));
await import('./metaDb.mjs');
const { visitRunning, endedOnLaterDay } = await import('./visitRunning.mjs');
const FF = await import('./fieldForce.mjs');

let pass = 0; const fails = [];
const check = (name, cond, extra) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const H = 3600e3;
const at = (iso) => Date.parse(iso);
const day = (ms) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ms)).replace(/-/g, '');

const now = at('2026-12-09T05:30:00Z');
check('started this morning, not ended: in progress', visitRunning({ visitDate: '20261209', startedAt: '2026-12-09T04:00:00Z' }, now));
check('ended: not in progress', !visitRunning({ endedAt: '2026-12-09T05:00:00Z', visitDate: '20261209', startedAt: '2026-12-09T04:00:00Z' }, now));
check('left open on 15 July: not in progress', !visitRunning({ visitDate: '20260715', startedAt: '2026-07-15T06:00:00Z' }, now));
check('left open yesterday evening: not in progress', !visitRunning({ visitDate: '20261208', startedAt: '2026-12-08T12:30:00Z' }, now));
check('started 23:30 last night, now 01:00: still in progress', visitRunning({ visitDate: '20261208', startedAt: '2026-12-08T18:00:00Z' }, at('2026-12-08T19:30:00Z')));
check('the phone copy has no visit date: the day it started counts', visitRunning({ startedAt: '2026-12-09T03:00:00Z' }, now) && !visitRunning({ startedAt: '2026-12-07T03:00:00Z' }, now));
check('ended the next morning: a later day', endedOnLaterDay('2026-12-08T12:30:00Z', '2026-12-09T04:00:00Z'));
check('across midnight, 40 minutes: not a later day', !endedOnLaterDay('2026-12-08T18:10:00Z', '2026-12-08T18:50:00Z'));

const user = 4242;
const mk = (startedMs, shop) => FF.startVisit({ firm: 'Alpha Electricals', retailerLedgerName: shop, userId: user, userName: 'Ravi', clientStartedAt: new Date(startedMs).toISOString(), clientVisitDate: day(startedMs) });
const old = mk(Date.now() - 3 * 24 * H, 'Old Shop');
check('alone, the one left open three days ago is not brought back as in progress', FF.openVisitFor(user, 'Alpha Electricals') === null);
const today = mk(Date.now() - 20 * 60e3, 'Today Shop');
const list = FF.runningVisitsFor(user, 'Alpha Electricals');
check('the server lists today\'s visit, not the one left open three days ago', list.length === 1 && list[0].id === today.id, list.map((v) => v.retailer_ledger_name));
check('the newest in progress is the one the old app reads', FF.openVisitFor(user)?.id === today.id);
const ended = FF.endVisit(old.id, { orderCreated: false, author: 'Ravi' });
check('ending it now: saved, no minutes, flagged for the office', ended.ok && ended.visit.time_out && ended.visit.duration_minutes === null && /Ended on a later day/.test(ended.visit.review_flag || '') && ended.visit.review_status === 'Pending Review', ended.visit);
const short = FF.endVisit(today.id, { orderCreated: true, author: 'Ravi' });
check('a visit ended the same day keeps its minutes', short.ok && short.visit.duration_minutes >= 19 && !/later day/.test(short.visit.review_flag || ''), short.visit);
check('nothing in progress now', FF.runningVisitsFor(user).length === 0);

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
