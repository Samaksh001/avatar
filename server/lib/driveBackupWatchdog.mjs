import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import { notify } from './iamDirectory.mjs';

export const STALE_HOURS = 36;
const EVERY_MS = 60 * 60_000;
const FIRST_AFTER_MS = 8 * 60_000;
const DIR = process.env.DRIVE_BACKUP_DIR || path.join(os.homedir(), 'drive-backup');
export const SOURCES = [
  { key: 'vps', label: 'Server', file: path.join(DIR, 'status.json') },
  { key: 'pc', label: 'Office PC', file: path.join(DIR, 'status-pc.json') },
];
const STATE_FILE = path.join(DATA_ROOT, 'drive-backup-watchdog.json');

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

export function readStatus(sources = SOURCES, at = new Date(), read = readJson) {
  return sources.map(({ key, label, file }) => {
    const s = read(file);
    if (!s) return { key, label, setUp: false, ok: false, lastSuccess: null, lastRun: null, ageHours: null, stale: false, errors: [] };
    const lastSuccess = s.lastSuccess || null;
    const ageHours = lastSuccess ? Math.round(((at - new Date(lastSuccess)) / 3_600_000) * 10) / 10 : null;
    return {
      key, label, setUp: true, ok: !!s.ok, lastSuccess, lastRun: s.finished || null, ageHours,
      stale: ageHours == null || ageHours > STALE_HOURS,
      errors: Array.isArray(s.errors) ? s.errors.slice(0, 5).map(String) : [],
    };
  });
}

let last = null;
export function status() { return last || { checked: false, sources: readStatus() }; }

export function check({ at = new Date(), sources = SOURCES, read = readJson, send = notify, state = readJson(STATE_FILE) || {}, save = (s) => { try { fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); } catch {  } } } = {}) {
  const rows = readStatus(sources, at, read);
  const stale = rows.filter((r) => r.setUp && r.stale);
  const today = new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10);
  const key = stale.map((r) => r.key).sort().join(',');
  let next = { ...state, checkedAt: at.toISOString() };
  if (stale.length) {
    if (!(state.alertedKey === key && state.alertedDay === today)) {
      const message = stale.map((r) => `${r.label}: ${r.lastSuccess ? `last good backup ${r.ageHours} h ago` : 'no good backup yet'}${r.errors.length ? ` (${r.errors[0]})` : ''}`).join('; ');
      send({ roleTarget: 'Admin', title: 'Google Drive backup is late', message, module: 'Backup', entityType: 'drive_backup', entityId: key, priority: 'High' });
      next = { ...next, alertedKey: key, alertedDay: today, failing: true };
    }
  } else if (state.failing) {
    send({ roleTarget: 'Admin', title: 'Google Drive backup is working again', message: rows.filter((r) => r.setUp).map((r) => `${r.label}: ok`).join('; '), module: 'Backup', entityType: 'drive_backup', entityId: 'ok', priority: 'Normal' });
    next = { ...next, failing: false, alertedKey: null, alertedDay: null };
  }
  save(next);
  last = { checked: true, checkedAt: next.checkedAt, sources: rows };
  return last;
}

export function startDriveBackupWatchdog() {
  const run = () => { try { check(); } catch (e) { console.warn(`  Drive backup watchdog warning: ${e.message}`); } };
  setTimeout(run, FIRST_AFTER_MS).unref();
  setInterval(run, EVERY_MS).unref();
}
