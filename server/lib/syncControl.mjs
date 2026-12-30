import { probeBridges, bridgeIsRemote, bridgeIsThisPc, OFFICE_PC_UNREACHABLE } from './orchestrator.mjs';

const HEALTH_TIMEOUT = 1500;
const CALL_TIMEOUT = 20000;

const PATIENT_TIMEOUT = 8000;
export async function discoverSyncBridge({ patient = false } = {}) {
  const [first] = await probeBridges(patient ? PATIENT_TIMEOUT : HEALTH_TIMEOUT, { force: patient });
  if (first) {
    const data = first.data;
    return {
      running: true,
      controlEnabled: !!(data.syncControl && data.syncControl.enabled),
      port: first.port,
      baseUrl: first.base,
      version: first.version,
      syncControl: data.syncControl || null,
      tallyWait: data.tally?.wait || null,
    };
  }
  return { running: false, controlEnabled: false, port: null, baseUrl: null, version: null, syncControl: null };
}

async function bridgeCall(method, path, { body } = {}) {
  const bridge = await discoverSyncBridge();
  if (!bridge.running) {
    return { status: 503, body: { ok: false, error: bridgeIsRemote() && !bridgeIsThisPc() ? `Avatar Sync is not reachable on the office PC. ${OFFICE_PC_UNREACHABLE}` : 'Avatar Sync is not running on this PC. Start it first.', bridgeStopped: true } };
  }
  if (!bridge.controlEnabled) {
    return { status: 503, body: { ok: false, error: 'The running Avatar Sync is an older build without sync control. Close it and start the updated one.', needsUpgrade: true } };
  }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), CALL_TIMEOUT);
    const res = await fetch(`${bridge.baseUrl}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    clearTimeout(t);
    const data = await res.json().catch(() => ({ ok: false, error: 'Bridge returned an unreadable response' }));
    return { status: res.status, body: data };
  } catch (e) {
    return { status: 502, body: { ok: false, error: `Could not reach Avatar Sync: ${String(e.message || e)}`, transient: true } };
  }
}

export async function getStatus() {
  const bridge = await discoverSyncBridge();
  return {
    ok: true,
    bridge: {
      running: bridge.running,
      controlEnabled: bridge.controlEnabled,
      port: bridge.port,
      version: bridge.version,
      modes: bridge.syncControl?.modes || [],
    },
  };
}
export function getAutoSyncSettings() { return bridgeCall('GET', '/api/avatar-sync/auto-sync'); }
export function updateAutoSyncSettings({ enabled, frequency, companyName }) {
  return bridgeCall('POST', '/api/avatar-sync/auto-sync', { body: { enabled: enabled === true, frequency, companyName } });
}export function getCompanies() { return bridgeCall('GET', '/api/avatar-sync/companies'); }
export function getActiveJob() { return bridgeCall('GET', '/api/avatar-sync/sync/active'); }
let checkTimes = { at: 0, byName: new Map(), pending: null };
export function syncCheckTimes() {
  if (Date.now() - checkTimes.at > 60_000 && !checkTimes.pending) {
    checkTimes.pending = bridgeCall('GET', '/api/avatar-sync/scheduler-status')
      .then((r) => { const rows = r?.body?.companies || []; if (r?.body?.ok) checkTimes.byName = new Map(rows.filter((c) => c.lastSuccessAt).map((c) => [c.name, c.lastSuccessAt])); })
      .catch(() => {})
      .finally(() => { checkTimes.at = Date.now(); checkTimes.pending = null; });
  }
  return checkTimes.byName;
}
export function getJob(jobId) { return bridgeCall('GET', `/api/avatar-sync/sync/status/${encodeURIComponent(jobId)}`); }
export function getLatest(company) { return bridgeCall('GET', `/api/avatar-sync/sync/latest?company=${encodeURIComponent(company || '')}`); }
export function getRuns(company, limit = 20) { return bridgeCall('GET', `/api/avatar-sync/sync/runs?company=${encodeURIComponent(company || '')}&limit=${Number(limit) || 20}`); }
export function getMirrorTotals(company) { return bridgeCall('GET', `/api/avatar-sync/mirror/totals?company=${encodeURIComponent(company || '')}`); }
export function getCandidates(company) { return bridgeCall('GET', `/api/avatar-sync/candidates?company=${encodeURIComponent(company || '')}`); }

export function stopSync() { return bridgeCall('POST', '/api/avatar-sync/sync/stop', { body: {} }); }

export function guardCandidateRequest({ user, companyName, candidateId, confirm }) {
  if (!user) return { status: 401, error: 'Not signed in' };
  if (user.role !== 'Admin') return { status: 403, error: 'Only an Admin can hand over or discard a full sync' };
  if (!companyName || !String(companyName).trim()) return { status: 400, error: 'Select a company first' };
  if (!candidateId || !String(candidateId).trim()) return { status: 400, error: 'Choose which validated sync to act on' };
  if (confirm !== true) return { status: 400, error: 'This needs explicit confirmation' };
  return null;
}
export async function handOverCandidate({ user, companyName, candidateId, confirm }) {
  const bad = guardCandidateRequest({ user, companyName, candidateId, confirm });
  if (bad) return { status: bad.status, body: { ok: false, error: bad.error } };
  return bridgeCall('POST', '/api/avatar-sync/candidates/hand-over', { body: { companyName, candidateId } });
}
export async function discardCandidate({ user, companyName, candidateId, confirm }) {
  const bad = guardCandidateRequest({ user, companyName, candidateId, confirm });
  if (bad) return { status: bad.status, body: { ok: false, error: bad.error } };
  return bridgeCall('POST', '/api/avatar-sync/candidates/discard', { body: { companyName, candidateId, confirm: true } });
}

export function testTally({ ip, port }) {
  if (port !== undefined && port !== '' && !(/^\d{1,5}$/.test(String(port)) && Number(port) >= 1 && Number(port) <= 65535)) return { status: 400, body: { ok: false, error: 'The Tally port is a number, normally 9000.' } };
  return bridgeCall('POST', '/api/avatar-sync/tally/test', { body: { ip: ip || 'localhost', port: Number(port) || 9000 } });
}

export function guardSyncRequest({ user, mode, companyName, confirmFullReplacement }) {
  if (!user) return { status: 401, error: 'Not signed in' };
  if (mode !== 'incremental' && mode !== 'full') return { status: 400, error: 'Mode must be incremental or full' };
  if (!companyName || !String(companyName).trim()) return { status: 400, error: 'Select a company first' };
  if (mode === 'full') {
    const isAdmin = user.role === 'Admin';
    if (!isAdmin) return { status: 403, error: 'Only an Admin can run a Fresh Full Sync' };
    if (confirmFullReplacement !== true) return { status: 400, error: 'Fresh Full Sync needs explicit confirmation' };
  }
  return null;
}

export async function startSync({ user, mode, companyName, fromDate, toDate, batchSize, ip, port, confirmFullReplacement }) {
  const bad = guardSyncRequest({ user, mode, companyName, confirmFullReplacement });
  if (bad) return { status: bad.status, body: { ok: false, error: bad.error } };
  return bridgeCall('POST', '/api/avatar-sync/sync', {
    body: {
      mode,
      companyName,
      fromDate: fromDate || undefined,
      toDate: toDate || undefined,
      batchSize: Number(batchSize) || 10000,
      ip: ip || 'localhost',
      port: Number(port) || 9000,
      confirmFullReplacement: mode === 'full' ? confirmFullReplacement === true : false,
    },
  });
}
