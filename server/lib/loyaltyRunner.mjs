// Runs the loyalty app (loyalty\server.mjs) as a second program beside this server: starts it, starts it
// again when it stops by itself, and takes it down with the server. Its data is in <data>\loyalty.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DATA_ROOT } from '../appPaths.mjs';
import { isUsablePublicUrl } from './account-confirmation/publicAppUrlValidation.mjs';

const HOME = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'loyalty');
const FILE = path.join(DATA_ROOT, 'scan-bridge.json');
const DATA = path.join(DATA_ROOT, 'loyalty');
const startProgram = spawn; // kept from the start: the demo closes this door for everything else later
const MAX_RESTARTS = 5, WINDOW_MS = 10 * 60e3;

export const loyaltyPort = () => Number(process.env.AVATAR_LOYALTY_PORT) || 5400;
const oneMachine = () => `http://127.0.0.1:${loyaltyPort()}`;
/** AVATAR_LOYALTY=off: this server never runs it (it is not used, or it runs on another server). */
const runsHere = () => process.env.AVATAR_LOYALTY !== 'off';

function saved() { try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; } }
function save(change) {
  const next = { ...saved(), ...change };
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(next, null, 2), { mode: 0o600 });
  fs.renameSync(`${FILE}.tmp`, FILE);
  return next;
}
function sharedSecret() {
  const have = process.env.SCAN_BRIDGE_SECRET || saved().secret || '';
  return have.length >= 24 ? have : save({ secret: randomBytes(32).toString('base64url') }).secret;
}

let child = null, state = 'stopped', error = '', starts = [], timer = null, demo = false;

/** What the rest of the server needs: the shared secret, the address people open, and the one this server calls. */
export function loyaltyLink() {
  const file = saved(), secret = process.env.SCAN_BRIDGE_SECRET || file.secret || '';
  const url = String(process.env.SCAN_URL || file.url || '').replace(/\/+$/, '');
  const ok = secret.length >= 24 ? secret : '';
  if (process.env.SCAN_URL || !runsHere()) return { secret: ok, url, call: url };
  if (state !== 'running') return { secret: ok, url: '', call: '' };
  return { secret: ok, url: url || `http://localhost:${loyaltyPort()}`, call: oneMachine() };
}
/** The key alone, for checking the loyalty app's own questions. They may come before it says it is ready. */
export const loyaltySecret = () => { const s = process.env.SCAN_BRIDGE_SECRET || saved().secret || ''; return s.length >= 24 ? s : ''; };

export function loyaltyStatus() {
  const file = saved();
  return {
    here: runsHere(), on: runsHere() && file.on !== false, state, error, port: loyaltyPort(),
    webAddress: String(process.env.SCAN_URL || file.url || ''), localAddress: `http://localhost:${loyaltyPort()}`,
  };
}

// Only what a program needs to run. The server's own keys and passwords stay with the server.
const PASS_ON = ['PATH', 'Path', 'SystemRoot', 'windir', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'LANG', 'TZ', 'SCAN_ADMIN_PHONES'];
/** For the checks: its process number, and what it is started with. */
export const childId = () => child?.pid ?? null;
export const envFor = () => childEnv();
function childEnv() {
  const env = Object.fromEntries(PASS_ON.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  return {
    ...env, PORT: String(loyaltyPort()), HOST: '127.0.0.1', SCAN_DATA: DATA,
    SCAN_PUBLIC_URL: String(saved().url || '') || `http://localhost:${loyaltyPort()}`,
    SCAN_BRIDGE_SECRET: sharedSecret(), AVATAR_URL: `http://127.0.0.1:${process.env.PORT || 5174}`,
    ...(demo ? { NODE_ENV: 'development', SCAN_DEV: '1', OTP_MODE: 'dev', AVATAR_DEMO_PORTS: `${process.env.PORT},${loyaltyPort()}` } : { NODE_ENV: 'production' }),
  };
}

function logStream() {
  fs.mkdirSync(DATA, { recursive: true });
  const file = path.join(DATA, 'loyalty.log');
  try { if (fs.statSync(file).size > 2e6) fs.renameSync(file, `${file}.old`); } catch { /* first start */ }
  return fs.openSync(file, 'a');
}

/** Starts it unless it is switched off or already up. */
export function startLoyalty(opts = {}) {
  if (opts.demo) demo = true;
  // The app's own checks start this server many times over; they do not need this one.
  if (process.env.AVATAR_UNDER_TEST === '1' && !demo && process.env.AVATAR_LOYALTY !== 'on') return;
  if (child || !loyaltyStatus().on) return;
  clearTimeout(timer);
  starts = starts.filter((t) => Date.now() - t < WINDOW_MS);
  if (starts.length > MAX_RESTARTS) { state = 'failed'; error = error || 'It stopped too many times. Switch it off and on again to retry.'; return; }
  starts.push(Date.now());
  state = 'starting';
  let log = null, me;
  try {
    log = logStream();
    const args = [...(demo ? ['--import', pathToFileURL(path.join(HOME, '..', 'demo', 'lock.mjs')).href] : []), path.join(HOME, 'server.mjs')];
    me = startProgram(process.execPath, args, { cwd: HOME, env: childEnv(), windowsHide: true, stdio: ['ignore', log, log, 'ipc'] });
  } catch (e) {
    state = 'failed'; error = 'The loyalty app could not be started.'; console.error('  Loyalty:', e.message); return;
  } finally { if (log !== null) fs.closeSync(log); }
  child = me;
  me.on('message', (m) => {
    if (child !== me) return;
    if (m?.ready) { state = 'running'; error = ''; console.log(`  Loyalty app ready on http://localhost:${loyaltyPort()}`); }
    if (m?.portBusy) error = `Port ${loyaltyPort()} is used by another program on this computer. Close that program, or set AVATAR_LOYALTY_PORT to a free number.`;
  });
  me.on('error', (e) => console.error('  Loyalty:', e.message));
  me.on('exit', (code) => {
    if (child !== me) return; // we took it down ourselves
    child = null; state = 'starting';
    console.warn(`  Loyalty app stopped by itself (${code}). ${error || `See ${path.join(DATA, 'loyalty.log')}`}`);
    timer = setTimeout(startLoyalty, Math.min(30e3, 1000 * 2 ** starts.length));
    timer.unref();
    if (starts.length > MAX_RESTARTS) { clearTimeout(timer); state = 'failed'; error = error || 'It stopped too many times. Switch it off and on again to retry.'; }
  });
  me.unref(); me.channel?.unref?.();
}

/** Asks it to close (it closes its books when the line is cut), and ends it after 4 seconds if it does not. */
export function stopLoyalty() {
  clearTimeout(timer);
  const me = child; child = null; state = 'stopped'; error = '';
  if (!me || me.exitCode !== null) return Promise.resolve();
  return new Promise((done) => {
    const hard = setTimeout(() => me.kill(), 4000);
    me.once('exit', () => { clearTimeout(hard); done(); });
    if (me.connected) me.disconnect(); else me.kill();
  });
}

const bad = (message) => Object.assign(new Error(message), { status: 400 });
/** The admin's choices: on or off, and the address people open. */
export async function setLoyalty({ on, webAddress } = {}) {
  if (!runsHere()) throw bad('Loyalty is switched off in the settings of this server (AVATAR_LOYALTY=off).');
  const change = {};
  if (typeof on === 'boolean') change.on = on;
  if (webAddress !== undefined) {
    const raw = String(webAddress || '').trim().replace(/\/+$/, '');
    if (raw && !isUsablePublicUrl(raw)) throw bad('The web address must look like https://loyalty.yourshop.com');
    if (raw && new URL(raw).pathname !== '/') throw bad('Give only the address, with nothing after it, like https://loyalty.yourshop.com');
    change.url = raw ? new URL(raw).origin : '';
  }
  save(change);
  starts = [];
  await stopLoyalty();
  startLoyalty();
  return loyaltyStatus();
}
