import net from 'net';
import fs from 'fs';
import path from 'path';
import { spawn, execFile } from 'child_process';
import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import * as Ollama from './ollamaAdapter.mjs';
import * as WhatsAppSecrets from './whatsappSecrets.mjs';
import { SET_ADDRESS_FIRST, whatsappWebhookUrl } from './webAddress.mjs';
import { defaultPasswordWarning } from './iamStore.mjs';

const IS_WIN = process.platform === 'win32';
const SYNC_DATA_DIR = process.env.AVATAR_SYNC_DATA || (IS_WIN ? './data/companies' : '');
export const BRIDGE_PORTS = [5175, 5176, 5177, 5174];

export function bridgeUrlFrom(envUrl, dataRoot) {
  const clean = (u) => String(u || '').trim().replace(/\/+$/, '');
  if (!clean(envUrl) || !dataRoot) return clean(envUrl);
  try {
    const saved = clean(fs.readFileSync(path.join(dataRoot, 'sync-bridge-url.txt'), 'utf8'));
    if (/^http:\/\/(127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}):\d{2,5}$/.test(saved)) return saved;
    if (saved) console.warn('  sync-bridge-url.txt is not an address this server may use; ignored.');
  } catch {  }
  return clean(envUrl);
}
const BRIDGE_REMOTE_URL = bridgeUrlFrom(process.env.AVATAR_SYNC_BRIDGE_URL, process.env.AVATAR_DATA_ROOT);
export const bridgeIsRemote = () => !!BRIDGE_REMOTE_URL;
// On a Windows PC a 127.0.0.1 address is this same PC. On a server it is a tunnel to the office PC.
const BRIDGE_ON_THIS_PC = IS_WIN && /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(BRIDGE_REMOTE_URL);
export const bridgeIsThisPc = () => BRIDGE_ON_THIS_PC;
const OFFICE_PC_OFF = 'The office PC cannot be reached. Check that it is on, has internet, and Avatar Sync is open on it.';
export const OFFICE_PC_UNREACHABLE = BRIDGE_ON_THIS_PC ? 'Avatar Sync is not running on this PC. Open it first.' : OFFICE_PC_OFF;
const REMOTE_DOWN_MS = 10_000;  
let _remoteDownUntil = 0;

function bridgeCandidates() {
  if (BRIDGE_REMOTE_URL) {
    let port = 80;
    try { port = Number(new URL(BRIDGE_REMOTE_URL).port) || 80; } catch {  }
    return [{ base: BRIDGE_REMOTE_URL, port, remote: true }];
  }
  return BRIDGE_PORTS.map((port) => ({ base: `http://127.0.0.1:${port}`, port, remote: false }));
}

export async function probeBridges(timeoutMs = 1500, { force = false } = {}) {
  if (BRIDGE_REMOTE_URL && !force && Date.now() < _remoteDownUntil) return [];
  const results = await Promise.all(bridgeCandidates().map(async (c) => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      let res;
      try { res = await fetch(`${c.base}/api/avatar-sync/health`, { signal: ctrl.signal }); } finally { clearTimeout(t); }
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (!data || data.ok !== true || data.app !== 'Avatar Sync') return null;
      const port = c.remote ? c.port : (data.activePort ?? c.port);
      return { port, base: c.remote ? c.base : `http://127.0.0.1:${port}`, version: data.version || null, data };
    } catch { return null;  }
  }));
  const found = results.filter(Boolean);
  if (BRIDGE_REMOTE_URL) _remoteDownUntil = found.length ? 0 : Date.now() + REMOTE_DOWN_MS;
  return found;
}

function ensureSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);`);
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function getSetting(key, fallback = null) {
  try { const r = db().prepare('SELECT value FROM system_settings WHERE key = ?').get(key); return r ? r.value : fallback; }
  catch { return fallback; }
}
export function setSetting(key, value) {
  db().prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at')
    .run(key, value == null ? null : String(value), new Date().toISOString());
  return { ok: true };
}

export function readSyncSettings() {
  try {
    if (!SYNC_DATA_DIR) return null;
    // Avatar Sync keeps its settings one folder above the companies.
    const p = [path.join(SYNC_DATA_DIR, '..', 'settings.json'), path.join(SYNC_DATA_DIR, 'settings.json')].find((file) => fs.existsSync(file));
    return p ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
  } catch { return null; }
}
function probeTcp(host, port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    let done = false;
    const finish = (open) => { if (done) return; done = true; try { sock.destroy(); } catch {} resolve(open); };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => finish(true));
    sock.once('timeout', () => finish(false));
    sock.once('error', () => finish(false));
    try { sock.connect(port, host); } catch { finish(false); }
  });
}
const TALLY_CLOSED = 'Tally is not open, or its connection is off. Open Tally with your company; the sync goes on by itself.';
export async function getTallyStatus() {
  if (BRIDGE_REMOTE_URL) {
    const [bridge] = await probeBridges(1200);
    const reachable = !!bridge;
    const tally = bridge?.data.tally;
    return {
      open: reachable ? tally?.open ?? null : false, host: BRIDGE_ON_THIS_PC ? 'this PC' : 'office PC', port: null, remote: true,
      lastSyncTime: null, syncFrequency: null, selectedCompany: null,
      reason: reachable ? tally?.wait?.message || (tally?.open === false ? TALLY_CLOSED : null) : `${OFFICE_PC_UNREACHABLE} Tally status is unknown until it is back.`,
    };
  }
  const s = readSyncSettings();
  const host = (s && s.ip) || 'localhost';
  const port = Number((s && s.port) || 9000);
  // Avatar Sync already watches Tally, without touching it. Only when it is not running is the port tried here.
  const [bridge] = await probeBridges(1200);
  const open = bridge?.data.tally?.open ?? await probeTcp(host === 'localhost' ? '127.0.0.1' : host, port);
  return {
    open, host, port,
    lastSyncTime: (s && s.lastSyncTime) || null,
    syncFrequency: (s && s.syncFrequency) || null,
    selectedCompany: (s && s.selectedCompany) || null,
    reason: open ? bridge?.data.tally?.wait?.message || null : TALLY_CLOSED,
  };
}

export async function getBridgeStatus() {
  const found = (await probeBridges(1200)).map((f) => ({ port: f.port, version: f.version }));
  if (!found.length) {
    return {
      running: false, port: null, version: null, instances: [], duplicate: false, warning: null,
      ...(BRIDGE_REMOTE_URL ? { remote: true, reason: OFFICE_PC_UNREACHABLE } : {}),
    };
  }
  const [first, ...rest] = found;
  return {
    running: true,
    port: first.port,
    version: first.version,
    instances: found,
    duplicate: rest.length > 0,
    warning: rest.length
      ? `${found.length} copies of Avatar Sync are running at once, on ports ${found.map((f) => f.port).join(' and ')}. `
        + 'They share one mirror and one Tally, which corrupts the sync and makes Tally slow for everyone using it. '
        + 'Stop all of them and start one.'
      : null,
  };
}
function resolveBridgeLauncher(mode = 'background') {
  const dir = getSetting('bridgePath');
  if (!dir || !fs.existsSync(dir)) return null;
  const visibleCandidates = ['Start Avatar Sync.bat', 'Start Avatar Sync Bridge.bat'];
  const backgroundCandidates = ['Start Avatar Sync Bridge Background.bat'];
  const candidates = mode === 'visible' ? visibleCandidates : backgroundCandidates;
  for (const c of candidates) { const full = path.join(dir, c); if (fs.existsSync(full)) return { dir, launcher: full }; }
  try {
    const wantBackground = mode !== 'visible';
    const bat = fs.readdirSync(dir).find((f) => (/background/i.test(f) === wantBackground) && f.toLowerCase().endsWith('.bat'));
    if (bat) return { dir, launcher: path.join(dir, bat) };
  } catch {  }
  try {
    const anyBat = fs.readdirSync(dir).find((f) => f.toLowerCase().endsWith('.bat'));
    if (anyBat) return { dir, launcher: path.join(dir, anyBat) };
  } catch {  }
  return null;
}
/** Saves where Avatar Sync is on this PC. A wrong folder is refused at once, not only when the program is started. */
export function setBridgePath(typed) {
  const dir = String(typed || '').trim().replace(/^"|"$/g, '');
  const refuse = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  if (dir) {
    let files = [];
    try { files = fs.readdirSync(dir); } catch { refuse('This folder does not exist on the PC where the app runs. Copy the full path of the Avatar Sync folder.'); }
    if (!files.some((f) => f.toLowerCase().endsWith('.bat'))) refuse('Avatar Sync is not in this folder. Pick the folder that has “Start Avatar Sync.bat”.');
  }
  return setSetting('bridgePath', dir);
}
export async function ensureBridge({ mode = 'background' } = {}) {
  if (BRIDGE_REMOTE_URL && !BRIDGE_ON_THIS_PC) {
    const remote = await getBridgeStatus();
    if (remote.running) return { started: false, alreadyRunning: true };
    return { started: false, remote: true, reason: `${OFFICE_PC_UNREACHABLE} It cannot be started from here.` };
  }
  if (!IS_WIN) return { started: false, reason: 'The Avatar Sync bridge is a Windows program and cannot be started on this server. Set AVATAR_SYNC_BRIDGE_URL to the office PC.' };
  const status = await getBridgeStatus();
  if (status.running) return { started: false, alreadyRunning: true };
  const found = resolveBridgeLauncher(mode);
  if (!found) return { started: false, reason: 'The app does not know where Avatar Sync is on this PC. Open Avatar Sync yourself, or set its folder on the System & Startup page.' };
  const child = safeSpawn('cmd.exe', ['/c', 'start', '""', found.launcher], { cwd: found.dir, detached: true, stdio: 'ignore' });
  return child ? { started: true, launcher: found.launcher, mode } : { started: false, reason: 'could not launch the bridge process' };
}

function findOllamaBinary() {
  if (process.env.OLLAMA_BIN && fs.existsSync(process.env.OLLAMA_BIN)) return process.env.OLLAMA_BIN;
  if (IS_WIN) {
    const guesses = [
      path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe'),
      'C:\\Program Files\\Ollama\\ollama.exe',
    ];
    for (const g of guesses) if (g && fs.existsSync(g)) return g;
  } else {
    for (const g of ['/usr/local/bin/ollama', '/usr/bin/ollama', '/opt/ollama/ollama']) if (fs.existsSync(g)) return g;
  }
  return null; 
}
function run(cmd, args, timeoutMs = 8000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout) => resolve({ ok: !err, stdout: stdout || '' }));
  });
}
function safeSpawn(cmd, args, opts) {
  try {
    const child = spawn(cmd, args, opts);
    child.on('error', () => {}); 
    child.unref();
    return child;
  } catch { return null; }
}
let _ollamaEnsured = false;
function ollamaIsLocal() {
  try { return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(new URL(Ollama.config().url).hostname); }
  catch { return true; }
}
export async function ensureOllama() {
  if (!ollamaIsLocal()) {
    const remoteUp = await Ollama.isLocalRunning();
    return remoteUp
      ? { started: true, installed: true, remote: true }
      : { started: false, installed: false, remote: true, reason: `The AI model runs on another machine (${Ollama.config().url}) and is not answering. Start Ollama there; nothing can be started from the server.` };
  }
  const foundBin = findOllamaBinary();
  const bin = foundBin || 'ollama';
  if (!(await Ollama.isLocalRunning())) {
    if (!foundBin) {
      const onPath = await run(IS_WIN ? 'where' : 'which', ['ollama'], 3000);
      if (!onPath.ok) return { started: false, installed: false, reason: 'Ollama not installed' };
    }
    safeSpawn(bin, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true });
    await new Promise((r) => setTimeout(r, 1500)); 
  }
  const up = await Ollama.isLocalRunning();
  if (!up) return { started: false, installed: !!foundBin, reason: 'Ollama did not come up (install it first)' };
  if (!_ollamaEnsured) {
    _ollamaEnsured = true;
    const model = Ollama.config().model;
    run(bin, ['list'], 6000).then(({ stdout }) => {
      if (!stdout.split('\n').some((l) => l.trim().startsWith(model))) {
        safeSpawn(bin, ['pull', model], { detached: true, stdio: 'ignore', windowsHide: true });
      }
    });
  }
  return { started: true, installed: true };
}
export function ollamaInstalled() { return !ollamaIsLocal() || !!findOllamaBinary(); }

const WA_BRIDGE_LAUNCHER = path.resolve(process.cwd(), 'scripts', 'START-AVATAR-WHATSAPP-BRIDGE.ps1');
function expectedWebhookHost() {
  try {
    const url = WhatsAppSecrets.loadSecrets().publicWebhookUrl;
    return url ? new URL(url).host.toLowerCase() : null;
  } catch { return null; }
}
async function probeNgrok(timeoutMs = 1200) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch('http://127.0.0.1:4040/api/tunnels', { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return { agentUp: true, tunnels: [] };
    const data = await res.json();
    return { agentUp: true, tunnels: (data.tunnels || []).map((t2) => ({ publicUrl: t2.public_url || null, addr: t2.config?.addr || null })) };
  } catch { return { agentUp: false, tunnels: [] }; }
}
async function serviceRunning() {
  if (!IS_WIN) return null; 
  const r = await run('sc.exe', ['query', 'avatarbiserver.exe'], 4000);
  if (!r.ok) return null; 
  return /RUNNING/i.test(r.stdout);
}
/** WhatsApp reaches a server through its own web address. A tunnel is only used when its start script is on this PC. */
export async function getWhatsAppBridgeStatus() {
  const tunnelUsed = IS_WIN && fs.existsSync(WA_BRIDGE_LAUNCHER);
  const webhookUrl = whatsappWebhookUrl(WhatsAppSecrets.loadSecrets());
  const expectedHost = expectedWebhookHost();
  const [svc, localUp, ngrok] = await Promise.all([
    serviceRunning(),
    probeTcp('127.0.0.1', Number(process.env.PORT || 5174), 1200),
    probeNgrok(),
  ]);
  const match = ngrok.tunnels.find((t) => expectedHost && String(t.publicUrl || '').toLowerCase().includes(expectedHost));
  const other = !match && ngrok.tunnels.length ? ngrok.tunnels[0] : null;
  let provider = { configured: false, mode: 'off' };
  try { const s = WhatsAppSecrets.safeStatus(); provider = { configured: !!s.configured, mode: s.mode }; } catch {  }
  return {
    tunnelUsed, webhookUrl,
    serviceRunning: svc,                       
    localWebhookRunning: localUp,
    tunnelRunning: !!match,
    publicUrl: match ? match.publicUrl : null,
    expectedPublicUrl: expectedHost ? `https://${expectedHost}` : null,
    unexpectedTunnelUrl: other ? other.publicUrl : null,
    ngrokAgentRunning: ngrok.agentUp,
    providerConfigured: provider.configured,
    providerMode: provider.mode,
    checkedAt: new Date().toISOString(),
  };
}
const NGROK_LOG = path.join(process.env.USERPROFILE || process.env.HOME || '', 'ngrok-webhook.log');
function explainTunnelFailure(status) {
  let tail = '';
  try { const t = fs.readFileSync(NGROK_LOG, 'utf8'); tail = t.slice(-4000); } catch {  }
  if (/ERR_NGROK_4018|not authenticated/i.test(tail)) {
    return 'ngrok refused to start: the copy that can run in the background has no auth token (ERR_NGROK_4018). '
      + 'Run "ngrok config add-authtoken <your token>" for the winget copy under '
      + '%LOCALAPPDATA%\\Microsoft\\WinGet\\Packages\\Ngrok.Ngrok_*, then try again. '
      + 'The Microsoft-Store copy is authenticated but Windows will not launch it from a background service.';
  }
  if (/ERR_NGROK_(\d+)/i.test(tail)) {
    return `ngrok refused to start (${(tail.match(/ERR_NGROK_\d+/i) || [])[0]}). See ${NGROK_LOG}.`;
  }
  if (status.ngrokAgentRunning) return 'ngrok is running but the reserved domain did not come up — check that the domain is still reserved on your ngrok account.';
  return `The launcher ran but no ngrok agent answered on 127.0.0.1:4040. See ${NGROK_LOG} for the exact error.`;
}
let _waBridgeLaunching = false;
export async function ensureWhatsAppBridge({ waitMs = 60000 } = {}) {
  const before = await getWhatsAppBridgeStatus();
  if (before.tunnelRunning) return { ok: true, started: false, alreadyRunning: true, reason: null, ...before };
  if (!IS_WIN) return { ok: false, started: false, reason: 'The ngrok launcher is Windows-only. On a Linux server Meta reaches /api/whatsapp/webhook directly through nginx, so no tunnel is needed.', ...before };
  if (_waBridgeLaunching) return { ok: false, started: false, reason: 'A bridge start is already in progress — wait a few seconds and refresh.', ...before };
  if (!before.tunnelUsed) {
    return { ok: false, started: false, ...before, reason: before.webhookUrl ? `Nothing to start here. In Meta, set the webhook address to ${before.webhookUrl}` : SET_ADDRESS_FIRST };
  }
  _waBridgeLaunching = true;
  try {
    const child = safeSpawn('powershell.exe',
      ['-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', WA_BRIDGE_LAUNCHER, '-NoPause'],
      { detached: true, stdio: 'ignore', windowsHide: true });
    if (!child) return { ok: false, started: false, reason: 'Could not launch the bridge script.', ...before };
    const deadline = Date.now() + Math.max(2000, waitMs);
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1500));
      const now = await getWhatsAppBridgeStatus();
      if (now.tunnelRunning) return { ok: true, started: true, reason: null, ...now };
    }
    const after = await getWhatsAppBridgeStatus();
    return { ok: false, started: true, ...after, reason: explainTunnelFailure(after) };
  } finally { _waBridgeLaunching = false; }
}

function safeCredentialWarning() {
  try { return defaultPasswordWarning(); } catch { return null; }
}

export async function getSystemStatus() {
  const [tally, bridge, ollamaUp, whatsapp] = await Promise.all([
    getTallyStatus(), getBridgeStatus(), Ollama.isLocalRunning(), getWhatsAppBridgeStatus().catch(() => null),
  ]);
  return {
    bi: { running: true, port: Number(process.env.PORT || 5174) },
    tally,
    bridge: { ...bridge, launcherConfigured: !!resolveBridgeLauncher() },
    localAi: { running: ollamaUp, installed: ollamaInstalled(), model: ollamaUp ? Ollama.localModel() : null },
    outsideAi: Ollama.outsideServices(),
    whatsappBridge: whatsapp, 
    credentials: safeCredentialWarning(),
    syncDataDir: SYNC_DATA_DIR || null,
    checkedAt: new Date().toISOString(),
  };
}
const _bridgeRestartAttempts = [];
const BRIDGE_RESTART_MAX_PER_HOUR = 5;
function withinBridgeRestartBudget() {
  const now = Date.now();
  while (_bridgeRestartAttempts.length && now - _bridgeRestartAttempts[0] > 3600_000) _bridgeRestartAttempts.shift();
  return _bridgeRestartAttempts.length < BRIDGE_RESTART_MAX_PER_HOUR;
}
let _bridgeSupervisorTimer = null;
export function startBridgeSupervisor(intervalMs = 5 * 60_000) {
  if (_bridgeSupervisorTimer) return; 
  _bridgeSupervisorTimer = setInterval(async () => {
    try {
      const bridgePath = getSetting('bridgePath');
      if (!bridgePath) return; 
      const status = await getBridgeStatus();
      if (status.running) return;
      if (!withinBridgeRestartBudget()) return;
      _bridgeRestartAttempts.push(Date.now());
      await ensureBridge();
    } catch {  }
  }, intervalMs);
  if (_bridgeSupervisorTimer.unref) _bridgeSupervisorTimer.unref(); 
}
export function stopBridgeSupervisor() { if (_bridgeSupervisorTimer) { clearInterval(_bridgeSupervisorTimer); _bridgeSupervisorTimer = null; } }

export function startup() {
  setTimeout(() => {
    ensureOllama().catch(() => {});
    if (!IS_WIN) return;
    ensureBridge().catch(() => {});
    if (fs.existsSync(WA_BRIDGE_LAUNCHER)) ensureWhatsAppBridge().catch(() => {});
  }, 2000);
  if (IS_WIN) startBridgeSupervisor();
}
