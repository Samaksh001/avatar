// A full copy of the app's data in one zip: "Back up now", one copy every night, and a download.
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import archiver from 'archiver';
import Database from 'better-sqlite3';
import { DATA_ROOT, SETTINGS_FILE } from '../appPaths.mjs';
import { loadSettings, saveSettings } from '../config.mjs';

export const KEEP = 7;        // days: the newest copy of each day
export const KEEP_EXTRA = 5;  // more copies made by hand on one of those days
export const LATE_HOURS = 36;
const NAME = /^avatar-backup-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/;
// Keys and passwords of other services stay out: whoever gets the zip must not get those.
const SKIP_DIRS = new Set(['backups', 'secrets']);
// A backup never holds other backups, whatever folder they are kept in: each one would be twice as big as the last.
const BACKUP_FILE = /^avatar-backup-.*\.zip$/i, MAKING_DIR = /^\.making-/;
const SKIP_FILES = /(-wal|-shm|\.tmp|\.lock)$|^(whatsapp-secrets|no-secrets|scan-bridge|cloud-bridge)\.json$|^\.avatar-write-test/i;

const RESTORE = `HOW TO BRING THIS BACKUP BACK

1. Close the app (stop the server).
2. Rename the app's present data folder, so nothing is lost. Do not delete it yet.
3. Make a new empty data folder with the old name and unzip everything from "data" in this zip into it.
4. If the zip has "settings.json" at the top, put it back in the app's "server" folder.
5. If the zip has "company-books" at the top, copy that folder to a place of your choice on this PC. You can also skip this and run a full Avatar Sync.
6. Start the app and sign in with the same login and password as before.
7. Tell the app where the books are now. If it says it has no company books, type the full path of the folder there and press Connect.
   The books are in "company-books" from step 5, or, if the zip does not have it, in "companies" inside the new data folder.
8. Check a few orders and shops. Only then delete the renamed folder.

NOT IN THIS BACKUP: the keys for WhatsApp, AI and online payments. Enter them again in the app.
Keep this file safe. It holds your customers, orders and staff logins.
`;

let job = null;
let last = { ok: null, at: null, error: '' };

export function folder() {
  const own = String(loadSettings().backupFolder || '').trim();
  return own || path.join(DATA_ROOT, 'backups');
}
export function setFolder(wanted) {
  const target = String(wanted || '').trim();
  if (target) {
    if (!path.isAbsolute(target)) return { ok: false, error: 'Type the full folder path, like E:\\Avatar backups.' };
    try { if (!fs.statSync(target).isDirectory()) throw new Error(); } catch { return { ok: false, error: 'This folder does not exist. Make it first.' }; }
    try { const probe = path.join(target, `.avatar-write-test-${process.pid}`); fs.writeFileSync(probe, 'ok'); fs.unlinkSync(probe); } catch { return { ok: false, error: 'The app cannot write in this folder.' }; }
  }
  saveSettings({ backupFolder: target });
  return { ok: true, ...status() };
}
export function list() {
  const dir = folder();
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => NAME.test(n)); } catch { return []; }
  return names.map((name) => { const s = fs.statSync(path.join(dir, name)); return { name, bytes: s.size, at: s.mtime.toISOString() }; })
    .sort((a, b) => b.name.localeCompare(a.name));
}
export function status(now = Date.now()) {
  const files = list();
  const ageHours = files[0] ? Math.round((now - Date.parse(files[0].at)) / 360000) / 10 : null;
  return { folder: folder(), ownFolder: !!loadSettings().backupFolder, keep: KEEP, files, running: !!job, last, ageHours, late: ageHours == null || ageHours > LATE_HOURS };
}
/** Full path of one backup, or null. Only names this module made. */
export function fileOf(name) {
  if (!NAME.test(String(name || ''))) return null;
  const file = path.join(folder(), name);
  return fs.existsSync(file) ? file : null;
}

function* walk(root, at = '') {
  for (const e of fs.readdirSync(path.join(root, at), { withFileTypes: true })) {
    const rel = at ? `${at}/${e.name}` : e.name;
    if (e.isDirectory()) { if (!MAKING_DIR.test(e.name) && (at || !SKIP_DIRS.has(e.name))) yield* walk(root, rel); }
    else if (e.isFile() && !SKIP_FILES.test(e.name) && !BACKUP_FILE.test(e.name)) yield rel;
  }
}
const inside = (child, parent) => { const r = path.relative(path.resolve(parent), path.resolve(child)); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

/** SQLite files are copied through SQLite, so a file in use still comes out whole. */
async function addTree(zip, root, prefix, tmp) {
  for (const rel of walk(root)) {
    const file = path.join(root, rel);
    if (/\.db$/i.test(rel)) {
      const copy = path.join(tmp, `${prefix}-${rel.replace(/[\\/]/g, '_')}`);
      const db = new Database(file, { readonly: true, fileMustExist: true });
      try { await db.backup(copy); } finally { db.close(); }
      zip.file(copy, { name: `${prefix}/${rel}` });
    } else zip.file(file, { name: `${prefix}/${rel}` });
  }
}

/** The copies to delete, from a list with the newest first. Many copies made by hand on one day never push out an older day. */
export function tooOld(files) {
  const days = new Set();
  let extra = 0;
  return files.filter((f) => {
    const day = f.name.slice(14, 24);
    if (days.has(day)) return ++extra > KEEP_EXTRA;
    if (days.size >= KEEP) return true;
    days.add(day);
    return false;
  });
}

const stamp = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

async function make(now) {
  const dir = folder();
  fs.mkdirSync(dir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(dir, '.making-'));
  const name = `avatar-backup-${stamp(now)}.zip`;
  const part = path.join(tmp, 'part.zip');
  try {
    const zip = archiver('zip', { zlib: { level: 6 }, forceZip64: true });
    const written = pipeline(zip, fs.createWriteStream(part));
    written.catch(() => {});
    zip.append(RESTORE, { name: 'HOW TO RESTORE.txt' });
    await addTree(zip, DATA_ROOT, 'data', tmp);
    if (!inside(SETTINGS_FILE, DATA_ROOT) && fs.existsSync(SETTINGS_FILE)) zip.file(SETTINGS_FILE, { name: 'settings.json' });
    const books = path.resolve(String(loadSettings().dataPath || ''));
    if (!inside(books, DATA_ROOT) && fs.existsSync(books)) {
      const only = fs.existsSync(path.join(books, 'companies')) ? path.join(books, 'companies') : books;
      if (fs.existsSync(path.join(only, 'avatar-sync.db')) || fs.readdirSync(only).some((n) => fs.existsSync(path.join(only, n, 'avatar-sync.db')))) await addTree(zip, only, 'company-books', tmp);
    }
    await Promise.all([zip.finalize(), written]);
    fs.renameSync(part, path.join(dir, name));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  for (const old of tooOld(list())) fs.rmSync(path.join(dir, old.name), { force: true });
  return name;
}

/** One backup at a time: a second call waits for the first. */
export function backUp(now = new Date()) {
  if (!job) {
    job = make(now)
      .then((name) => { last = { ok: true, at: new Date().toISOString(), error: '' }; return { ok: true, name }; })
      .catch((e) => {
        console.error('  Backup failed:', e);
        const error = e?.code === 'ENOSPC' ? 'The disk is full.' : e?.code === 'EACCES' || e?.code === 'EPERM' ? 'The app cannot write in the backup folder.' : 'The backup could not be made. Check the backup folder and the free space.';
        last = { ok: false, at: new Date().toISOString(), error };
        return { ok: false, error };
      })
      .finally(() => { job = null; });
  }
  return job;
}

/** True when tonight's copy is still to be made: after 2 at night, or as soon as the PC is on again. */
export function isDue(now = new Date(), files = list()) {
  const today = stamp(now).slice(0, 10);
  // A copy with a date still to come was made while the clock of the PC was wrong. It must not stop the nightly ones.
  const newest = files.find((f) => f.name.slice(14, 24) <= today);
  if (!newest) return true;
  return newest.name.slice(14, 24) < today && (now.getHours() >= 2 || now - Date.parse(newest.at) > LATE_HOURS * 3600_000);
}
export function startNightly({ warn = () => {} } = {}) {
  let warned = '';
  const run = async () => {
    try {
      if (isDue()) await backUp();
      const day = stamp(new Date()).slice(0, 10), s = status();
      if (s.late && warned !== day) {
        warned = day;
        warn(s.files[0] ? `The last good backup is ${Math.round(s.ageHours)} hours old. ${s.last.error}`.trim() : `No backup has been made yet. ${s.last.error}`.trim());
      }
    } catch (e) { console.warn(`  Backup warning: ${e.message}`); }
  };
  setTimeout(run, 10 * 60_000).unref();
  setInterval(run, 30 * 60_000).unref();
}
