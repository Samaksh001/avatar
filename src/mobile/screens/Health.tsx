import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../app/useAuth';
import { getToken } from '../../data/repositories/iamRepo';
import { useOutbox } from '../offline/outbox';
import { MCard, ListRow, BigButton, Pill, type Tone } from '../ui';
import { isoToTimeAgo } from '../../utils/format';

type CheckStatus = 'checking' | 'ok' | 'degraded' | 'down';
interface CheckResult { status: CheckStatus; detail: string; checkedAt?: string }

const STATUS_TONE: Record<CheckStatus, Tone> = { checking: 'ink', ok: 'green', degraded: 'amber', down: 'red' };
const STATUS_LABEL: Record<CheckStatus, string> = { checking: 'Checking…', ok: 'OK', degraded: 'Degraded', down: 'Down' };

const API_TIMEOUT_MS = 6000;

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export default function Health() {
  const { user } = useAuth();
  const online = useOutbox((s) => s.online);
  const allItems = useOutbox((s) => s.items);
  const items = allItems.filter((i) => i.ownerUserId === user?.id);
  const [api, setApi] = useState<CheckResult>({ status: 'checking', detail: 'Not checked yet' });
  const [auth, setAuth] = useState<CheckResult>({ status: 'checking', detail: 'Not checked yet' });
  const [running, setRunning] = useState(false);
  const runIdRef = useRef(0);

  const pendingCount = items.filter((i) => i.status === 'pending' || i.status === 'syncing').length;
  const failedCount = items.filter((i) => i.status === 'failed').length;
  const unauthorizedCount = items.filter((i) => i.status === 'unauthorized').length;
  const lastSynced = items.filter((i) => i.syncedAt).sort((a, b) => (b.syncedAt || '').localeCompare(a.syncedAt || ''))[0]?.syncedAt;

  const runChecks = useCallback(async () => {
    const runId = ++runIdRef.current;
    const isStale = () => runIdRef.current !== runId;
    const commitApi = (r: CheckResult) => { if (!isStale()) setApi(r); };
    const commitAuth = (r: CheckResult) => { if (!isStale()) setAuth(r); };

    setRunning(true);
    commitApi({ status: 'checking', detail: 'Checking…' });
    commitAuth({ status: 'checking', detail: 'Checking…' });

    const startedAt = Date.now();
    let apiOk = false;
    try {
      const healthToken = getToken();
      const res = await fetchWithTimeout('/api/health', { headers: healthToken ? { Authorization: `Bearer ${healthToken}` } : {} }, API_TIMEOUT_MS);
      const latencyMs = Date.now() - startedAt;
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        const skewMs = typeof body.ts === 'number' ? Math.abs(Date.now() - body.ts) : null;
        apiOk = true;
        const skewNote = skewMs !== null && skewMs > 60_000 ? ` — device clock is off by ~${Math.round(skewMs / 1000)}s from the server, which can distort visit/order timestamps` : '';
        commitApi({ status: latencyMs > 3000 ? 'degraded' : 'ok', detail: `Reachable in ${latencyMs}ms${skewNote}`, checkedAt: new Date().toISOString() });
      } else if (res.status === 401) {
        apiOk = true;
        commitApi({ status: 'ok', detail: `Reachable in ${latencyMs}ms`, checkedAt: new Date().toISOString() });
      } else {
        commitApi({ status: 'down', detail: `Server responded with an error (HTTP ${res.status})`, checkedAt: new Date().toISOString() });
      }
    } catch (cause) {
      const aborted = cause instanceof DOMException && cause.name === 'AbortError';
      commitApi({ status: 'down', detail: aborted ? `No response within ${API_TIMEOUT_MS / 1000}s (timed out)` : 'Could not reach the server (network error)', checkedAt: new Date().toISOString() });
    }

    const token = getToken();
    if (!token) {
      commitAuth({ status: 'down', detail: 'No session token stored on this device', checkedAt: new Date().toISOString() });
    } else if (!apiOk) {
      commitAuth({ status: 'degraded', detail: 'Could not verify — API is unreachable, see above', checkedAt: new Date().toISOString() });
    } else {
      try {
        const res = await fetchWithTimeout('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } }, API_TIMEOUT_MS);
        if (res.status === 401 || res.status === 403) {
          commitAuth({ status: 'down', detail: 'Session expired or invalid — sign out and sign in again', checkedAt: new Date().toISOString() });
        } else if (res.ok) {
          const body = await res.json().catch(() => ({}));
          commitAuth({ status: 'ok', detail: body.user ? `Signed in as ${body.user.name} (${body.user.role})` : 'Session valid', checkedAt: new Date().toISOString() });
        } else {
          commitAuth({ status: 'degraded', detail: `Unexpected response (HTTP ${res.status})`, checkedAt: new Date().toISOString() });
        }
      } catch {
        commitAuth({ status: 'degraded', detail: 'Could not verify — request failed', checkedAt: new Date().toISOString() });
      }
    }
    if (!isStale()) setRunning(false);
  }, []);

  useEffect(() => { runChecks(); }, [runChecks]);

  const internetStatus: CheckStatus = online ? 'ok' : 'down';
  const syncStatus: CheckStatus = unauthorizedCount > 0 || failedCount > 0 ? 'degraded' : pendingCount > 0 ? 'degraded' : 'ok';
  const syncDetail = !items.length
    ? 'No offline writes on this device yet'
    : [
        pendingCount ? `${pendingCount} waiting to sync` : null,
        failedCount ? `${failedCount} failed` : null,
        unauthorizedCount ? `${unauthorizedCount} blocked by permissions` : null,
        !pendingCount && !failedCount && !unauthorizedCount ? 'All caught up' : null,
      ].filter(Boolean).join(' · ');

  return (
    <div className="space-y-3">
      <MCard>
        <ListRow title="Internet" subtitle={online ? 'Browser reports a live connection' : 'Browser reports no connection — writes will queue offline'} right={<Pill tone={STATUS_TONE[internetStatus]}>{STATUS_LABEL[internetStatus]}</Pill>} />
        <ListRow title="API server" subtitle={api.detail} right={<Pill tone={STATUS_TONE[api.status]}>{STATUS_LABEL[api.status]}</Pill>} />
        <ListRow title="Sign-in session" subtitle={auth.detail} right={<Pill tone={STATUS_TONE[auth.status]}>{STATUS_LABEL[auth.status]}</Pill>} />
        <ListRow title="Offline sync" subtitle={syncDetail + (lastSynced ? ` · last synced ${isoToTimeAgo(lastSynced)}` : '')} right={<Pill tone={STATUS_TONE[syncStatus]}>{STATUS_LABEL[syncStatus]}</Pill>} />
      </MCard>

      <BigButton onClick={runChecks} disabled={running} tone="ghost">{running ? 'Checking…' : 'Recheck now'}</BigButton>

      <div className="rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] p-3 text-[12px] text-[var(--text-4)] space-y-1">
        <div>Internet and Offline sync update automatically. API server and Sign-in session are checked when this screen opens or you tap Recheck.</div>
        <div>If Internet is OK but API server is Down, the phone can reach the network but not this app's server — usually a VPN/network-path issue, not this device.</div>
        <div>If API server is OK but Sign-in session is Down, your login has expired — sign out and back in from More.</div>
      </div>
    </div>
  );
}
