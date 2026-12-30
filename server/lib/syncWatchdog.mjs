import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import { notify } from './iamDirectory.mjs';
import { notificationsMuted } from './notificationScope.mjs';

const EVERY_MS = 15 * 60_000;
const FIRST_AFTER_MS = 6 * 60_000; 
export const STALE_MIN = 60;
const STATE_FILE = path.join(DATA_ROOT, 'sync-watchdog.json');

export function inOfficeHours(at = new Date()) {
  const ist = new Date(at.getTime() + 330 * 60_000);
  const day = ist.getUTCDay();
  const mins = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  return day !== 0 && mins >= 630 && mins < 1200;
}

const fmtIst = (iso) => {
  const d = new Date(new Date(iso).getTime() + 330 * 60_000);
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  let h = d.getUTCHours(); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
  return `${d.getUTCDate()} ${mon}, ${h}:${String(d.getUTCMinutes()).padStart(2, '0')} ${ap}`;
};

export function findStale(companies, at = new Date(), staleMin = STALE_MIN) {
  return (companies || [])
    .filter((c) => c && c.name && !notificationsMuted(c.name))
    .map((c) => ({ name: c.name, lastSyncedAt: c.lastSyncedAt || null, minutes: c.lastSyncedAt ? Math.round((at - new Date(c.lastSyncedAt)) / 60_000) : null }))
    .filter((c) => c.minutes == null || c.minutes >= staleMin);
}

export function staleMessage(stale) {
  const lines = stale.map((c) => `${c.name}: last data ${c.lastSyncedAt ? fmtIst(c.lastSyncedAt) : 'never'}`);
  return `${lines.join('; ')}. Figures in the app are old. On the office PC, open Tally with the company loaded, then open Avatar Sync.`;
}

function readState() { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; } }
function writeState(s) { try { fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); } catch {  } }

let last = null;
export function status() { return last || { checked: false }; }

export const QUIET_MS = 6 * 3600_000;

export function check({ companies, at = new Date(), send = notify, state = readState(), save = writeState } = {}) {
  const stale = findStale(companies, at);
  const key = stale.map((c) => c.name).sort().join('|');
  const today = new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  let next = { ...state, lastCheck: at.toISOString(), stale };
  if (stale.length && inOfficeHours(at)) {
    if (!(state.alertedKey === key && state.alertedDay === today)) {
      const told = new Set(String(state.lastAlertKey || '').split('|').filter(Boolean));
      const quiet = state.lastAlertAt && at - new Date(state.lastAlertAt) < QUIET_MS && stale.every((c) => told.has(c.name));
      if (quiet) {
        next = { ...next, alertedKey: key, alertedDay: today, failing: true, told: state.failing ? state.told : false };
      } else {
        send({ roleTarget: 'Admin', title: 'No new Tally data in the app', message: staleMessage(stale), module: 'Sync', entityType: 'sync_watchdog', entityId: key, priority: 'High' });
        next = { ...next, alertedKey: key, alertedDay: today, failing: true, told: true, lastAlertAt: at.toISOString(), lastAlertKey: key };
      }
    }
  } else if (!stale.length && state.failing) {
    if (state.told !== false) send({ roleTarget: 'Admin', title: 'Tally data is reaching the app again', message: 'Every company has data from the last hour.', module: 'Sync', entityType: 'sync_watchdog', entityId: 'ok', priority: 'Normal' });
    next = { ...next, failing: false, alertedKey: null, alertedDay: null, told: null };
  }
  save(next);
  last = next;
  return next;
}

export function startSyncWatchdog(listCompanies) {
  const run = () => {
    try { check({ companies: listCompanies() }); } catch (e) { console.warn(`  Sync watchdog warning: ${e.message}`); }
  };
  setTimeout(run, FIRST_AFTER_MS).unref();
  setInterval(run, EVERY_MS).unref();
}
