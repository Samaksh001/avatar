import { randomUUID } from 'node:crypto';
import { getSetting } from './orchestrator.mjs';
import { cloudSendingEnabled } from './cloudSwitch.mjs';
import { executeLocalAction } from './localActionExecutor.mjs';
import { defaultExportHandler } from './localExportHandler.mjs';
import { defaultImportHandler } from './localImportHandler.mjs';
import { signBridgeRequest } from '../../cloud/shared/bridgeProtocol.mjs';
import { LOCAL_ACTION_IDLE_POLL_SECONDS } from '../../cloud/native/src/localActionPolicy.mjs';

const MIN_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 5 * 60_000;

function baseEnabled() {
  return getSetting('nativeCompanionEnabled', '') === 'true' && cloudSendingEnabled();
}
function cloudUrlOf() {
  return getSetting('nativeCompanionCloudUrl', '').replace(/\/+$/, '');
}
export function deviceConfigs() {
  const cloudUrl = cloudUrlOf();
  if (!baseEnabled() || !cloudUrl) return [];
  const raw = getSetting('nativeCompanionDevices', '');
  let list = [];
  if (raw) { try { list = JSON.parse(raw); } catch { list = []; } }
  if (!Array.isArray(list)) list = [];
  if (list.length === 0) {
    const companyId = getSetting('nativeCompanionCompanyId', '');
    const deviceId = getSetting('nativeCompanionDeviceId', '');
    const credential = getSetting('nativeCompanionCredential', '');
    if (companyId && deviceId && credential) list = [{ companyId, deviceId, credential }];
  }
  return list
    .filter((d) => d && d.companyId && d.deviceId && d.credential)
    .map((d) => ({ cloudUrl, companyId: String(d.companyId), deviceId: String(d.deviceId), credential: String(d.credential) }));
}

async function signedPost(cfg, path, body, { timeoutMs = 20_000 } = {}) {
  const rawBody = JSON.stringify(body);
  const timestamp = String(Date.now());
  const nonce = randomUUID();
  const signature = await signBridgeRequest({ secret: cfg.credential, method: 'POST', path, timestamp, nonce, rawBody });
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.cloudUrl}${path}`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'content-type': 'application/json', 'x-avatar-timestamp': timestamp, 'x-avatar-nonce': nonce, 'x-avatar-signature': signature },
      body: rawBody,
    });
    const payload = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, payload };
  } finally { clearTimeout(t); }
}

async function runOne(cfg, job, log, execute) {
  let outcome;
  try {
    outcome = await execute(job, { actor: `companion:${cfg.deviceId}`, exportHandler: defaultExportHandler, importHandler: defaultImportHandler });
  } catch (error) {
    outcome = { ok: false, error: String(error?.message || error), code: 'LOCAL_ACTION_EXCEPTION' };
  }
  const status = outcome.ok ? 'succeeded' : (outcome.code === 'LOCAL_ACTION_EXCEPTION' ? 'uncertain' : 'failed');
  const completion = await signedPost(cfg, `/api/native/companion/jobs/${job.id}/complete`, {
    companyId: cfg.companyId, deviceId: cfg.deviceId, status, result: outcome,
  });
  if (!completion.ok) log(`companion: failed to report completion for job ${job.id} (HTTP ${completion.status}) -- will remain leased until it expires and can be retried`);
  else log(`companion: job ${job.id} (${job.type}) -> ${status}`);
}

const MAX_INTERACTIVE_POLL_SECONDS = 8;
function idlePollMs(payload) {
  const configured = Number(getSetting('nativeCompanionPollSeconds', ''));
  if (Number.isFinite(configured) && configured >= 1) return configured * 1000;
  const hinted = Number(payload?.retryAfterSeconds);
  const seconds = Number.isFinite(hinted) && hinted >= 1 ? hinted : LOCAL_ACTION_IDLE_POLL_SECONDS;
  return Math.min(seconds, MAX_INTERACTIVE_POLL_SECONDS) * 1000;
}

const deviceLoops = new Map(); 

async function runDeviceLoop(cfg, state, log, execute) {
  let backoffMs = MIN_BACKOFF_MS;
  log(`companion: poll loop starting for ${cfg.companyId} (device ${cfg.deviceId})`);
  while (!state.stopRequested) {
    try {
      const poll = await signedPost(cfg, '/api/native/companion/poll', { companyId: cfg.companyId, deviceId: cfg.deviceId });
      if (!poll.ok) {
        log(`companion: poll rejected for ${cfg.companyId} (HTTP ${poll.status}${poll.payload?.error ? `: ${poll.payload.error}` : ''})`);
        await sleep(backoffMs, state); backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
        continue;
      }
      backoffMs = MIN_BACKOFF_MS; 
      const jobs = Array.isArray(poll.payload?.jobs) ? poll.payload.jobs : [];
      for (const job of jobs) { if (state.stopRequested) break; await runOne(cfg, job, log, execute); }
      if (!jobs.length && !state.stopRequested) await sleep(idlePollMs(poll.payload), state);
    } catch (error) {
      log(`companion: poll loop error for ${cfg.companyId}: ${String(error?.message || error)}`);
      await sleep(backoffMs, state); backoffMs = Math.min(backoffMs * 2, MAX_BACKOFF_MS);
    }
  }
  log(`companion: poll loop stopped for ${cfg.companyId} (device ${cfg.deviceId})`);
}

let supervisorRunning = false;
let supervisorStopRequested = false;
let supervisorWake = null;

function supervisorSleep(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => { supervisorWake = null; resolve(); }, ms);
    supervisorWake = () => { clearTimeout(t); supervisorWake = null; resolve(); };
  });
}

export async function loop({ log = console.log, execute = executeLocalAction } = {}) {
  if (supervisorRunning) return;
  supervisorRunning = true; supervisorStopRequested = false;
  log('companion: local action supervisor starting');
  while (!supervisorStopRequested) {
    const configs = deviceConfigs();
    const wantedIds = new Set(configs.map((c) => c.deviceId));
    for (const [deviceId, state] of deviceLoops) {
      if (!wantedIds.has(deviceId)) { state.stopRequested = true; state.wake?.(); deviceLoops.delete(deviceId); }
    }
    for (const cfg of configs) {
      if (deviceLoops.has(cfg.deviceId)) continue;
      const state = { stopRequested: false, wake: null };
      deviceLoops.set(cfg.deviceId, state);
      runDeviceLoop(cfg, state, log, execute).catch((error) => log(`companion: device loop for ${cfg.companyId} crashed: ${String(error?.message || error)}`));
    }
    await supervisorSleep(LOCAL_ACTION_IDLE_POLL_SECONDS * 1000);
  }
  for (const [, state] of deviceLoops) state.stopRequested = true;
  supervisorRunning = false;
  log('companion: local action supervisor stopped');
}
export function stop() {
  supervisorStopRequested = true;
  supervisorWake?.();
  for (const [, state] of deviceLoops) { state.stopRequested = true; state.wake?.(); }
}
export function isRunning() { return supervisorRunning; }
function sleep(ms, state) {
  return new Promise((resolve) => {
    const t = setTimeout(() => { state.wake = null; resolve(); }, ms);
    state.wake = () => { clearTimeout(t); state.wake = null; resolve(); };
  });
}
