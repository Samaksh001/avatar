import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../app/useAuth';
import { systemRepo } from '../../data/repositories/systemRepo';
import { syncControlRepo, SyncCandidate, SyncJob, SyncRun, MirrorTotals, AutoSyncSettings } from '../../data/repositories/syncControlRepo';
import { isTerminalJobStatus, syncJobView, SyncJobTone, SyncPollState } from '../../lib/syncJobView';

const fmtInt = (n: number | null | undefined) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));
function fmtYmd(s: string | null | undefined): string {
  if (!s || !/^\d{8}$/.test(s)) return s || '—';
  return `${s.slice(6, 8)}-${s.slice(4, 6)}-${s.slice(0, 4)}`;
}
function toYmd(d: Date): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}
function fmtTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleString('en-IN') : '—';
}
function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

const TOTAL_ROWS: [keyof MirrorTotals | string, string][] = [
  ['ledgers', 'Ledgers'], ['vouchers', 'Vouchers'], ['voucherItems', 'Voucher items'],
  ['voucherLedgerEntries', 'Ledger entries'], ['salesOrders', 'Sales orders'], ['salesOrderItems', 'Sales-order items'],
  ['stockItems', 'Stock items'], ['billReferences', 'Bill references'], ['receivables', 'Receivables'], ['payables', 'Payables'],
];

const statusTone: Record<string, string> = {
  success: 'bg-emerald-500', running: 'bg-blue-500', queued: 'bg-amber-500',
  partial: 'bg-amber-500', failed: 'bg-red-500', cancelled: 'bg-slate-400',
};
const toneDot: Record<SyncJobTone, string> = {
  running: 'bg-blue-500', ok: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-red-500', muted: 'bg-slate-400',
};
const toneBar: Record<SyncJobTone, string> = {
  running: 'bg-[var(--accent)]', ok: 'bg-emerald-500', warn: 'bg-amber-500', bad: 'bg-red-500', muted: 'bg-slate-400',
};
const PHASE_LABELS: Record<string, string> = {
  masters: 'Masters', voucherIndexScan: 'Voucher index', voucherFetch: 'Vouchers', voucherReconciliation: 'Reconciliation',
  balances: 'Balances', validation: 'Validation', promotion: 'Handover', cloudPublish: 'Cloud publish',
};
const CANDIDATE_STATE: Record<string, string> = {
  fetching: 'Unfinished — the next full sync of these dates continues it',
  fetched: 'Fetched, not validated yet — the next full sync of these dates continues it',
  validating: 'Interrupted during validation — the next full sync of these dates continues it',
  validated: 'Validated — ready to hand over',
  promoting: 'Handover in progress',
  promotion_failed: 'Validated — the handover failed and can be retried',
};

function modeLabel(mode: SyncJob['mode']): string {
  return mode === 'full' ? 'Full sync' : mode === 'handover' ? 'Handover' : 'Incremental sync';
}

export function SyncControlPanel({ firm }: { firm: string }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';

  const [bridge, setBridge] = useState<{ running: boolean; controlEnabled: boolean; port: number | null; version: string | null } | null>(null);
  const [starting, setStarting] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [companies, setCompanies] = useState<string[]>([]);
  const [tally, setTally] = useState<{ ip: string; port: number }>({ ip: 'localhost', port: 9000 });
  const [company, setCompany] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [activeJob, setActiveJob] = useState<SyncJob | null>(null);
  const [pollState, setPollState] = useState<SyncPollState>({});
  const [now, setNow] = useState(Date.now());
  const [latest, setLatest] = useState<SyncRun | null>(null);
  const [runs, setRuns] = useState<SyncRun[]>([]);
  const [candidates, setCandidates] = useState<SyncCandidate[]>([]);
  const [confirmCandidate, setConfirmCandidate] = useState<string | null>(null);
  const [totals, setTotals] = useState<MirrorTotals | null>(null);
  const [totalsStale, setTotalsStale] = useState(false);
  const [confirmFull, setConfirmFull] = useState(false);
  const [autoSync, setAutoSync] = useState<AutoSyncSettings | null>(null);

  const pollRef = useRef<number | null>(null);
  const unreachableSince = useRef<number | null>(null);

  useEffect(() => {
    const today = new Date();
    const fyStart = new Date(today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1, 3, 1);
    setFromDate(toYmd(fyStart)); setToDate(toYmd(today));
  }, []);
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 5000); return () => window.clearInterval(t); }, []);

  const loadBridge = async () => {
    try {
      const r = await syncControlRepo.status(firm);
      const found = r.body.bridge || { running: false, controlEnabled: false, port: null, version: null };
      setBridge(found); return found;
    } catch { setBridge({ running: false, controlEnabled: false, port: null, version: null }); return null; }
  };
  const loadCompanies = async () => {
    const r = await syncControlRepo.companies(firm);
    if (r.body.ok) {
      const names = (r.body.companies || []).map((c) => c.companyName);
      setCompanies(names);
      if (r.body.tallyConnection) setTally(r.body.tallyConnection);
      if (!company && (r.body.selectedCompany || names[0])) setCompany(r.body.selectedCompany || names[0]);
    }
  };
  const loadAutoSync = async () => {
    try {
      const r = await syncControlRepo.autoSync(firm);
      if (r.body.ok && r.body.autoSync) setAutoSync(r.body.autoSync);
    } catch {  }
  };
  const loadHistory = async (c: string) => {
    if (!c) return;
    try {
      const [l, rns, mt] = await Promise.all([syncControlRepo.latest(c, firm), syncControlRepo.runs(c, firm, 20), syncControlRepo.mirrorTotals(c, firm)]);
      if (l.body.ok) setLatest(l.body.run || null);
      if (rns.body.ok) setRuns(rns.body.runs || []);
      if (mt.body.ok && mt.body.mirrorTotals) { setTotals(mt.body.mirrorTotals); setTotalsStale(false); }
      else setTotalsStale(true);
    } catch { setTotalsStale(true); }
  };
  const loadCandidates = async (c: string) => {
    if (!c) return;
    try {
      const r = await syncControlRepo.candidates(c, firm);
      if (r.body.ok) setCandidates(r.body.candidates || []);
    } catch {  }
  };

  useEffect(() => { loadBridge(); }, []);
  useEffect(() => {
    if (bridge?.running && bridge.controlEnabled) { loadCompanies(); loadAutoSync(); resumeActive(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge?.running, bridge?.controlEnabled]);
  useEffect(() => { if (company) { loadHistory(company); loadCandidates(company); } /* eslint-disable-next-line */ }, [company]);

  const resumeActive = async () => {
    try {
      const r = await syncControlRepo.active(firm);
      if (r.body.ok && r.body.active && r.body.job) { setPollState({}); setActiveJob(r.body.job); startPolling(r.body.job.jobId, r.body.job.companyName); }
      else if (r.body.ok && r.body.lastJob) { setPollState({}); setActiveJob(r.body.lastJob); }
    } catch {  }
  };

  const endLostJob = async (jobId: string, jobCompany: string, state: SyncPollState) => {
    stopPolling();
    try {
      const a = await syncControlRepo.active(firm);
      if (a.body?.lastJob?.jobId === jobId) { setActiveJob(a.body.lastJob); setPollState({}); }
      else setPollState(state);
    } catch { setPollState(state); }
    if (jobCompany) { loadHistory(jobCompany); loadCandidates(jobCompany); }
    if (state.bridgeStopped) loadBridge();
  };

  const startPolling = (jobId: string, jobCompany: string) => {
    stopPolling();
    unreachableSince.current = null;
    const markUnreachable = () => {
      if (!unreachableSince.current) unreachableSince.current = Date.now();
      setPollState({ unreachableSince: unreachableSince.current });
    };
    pollRef.current = window.setInterval(async () => {
      let r;
      try { r = await syncControlRepo.job(jobId, firm); } catch { markUnreachable(); return; }
      const text = String(r.body?.error || '');
      if (r.status === 404 || /HTTP 404|not in this bridge process/i.test(text)) { await endLostJob(jobId, jobCompany, { notFound: true }); return; }
      if ((r.status === 503 && r.body?.bridgeStopped) || /Avatar Sync is not running/i.test(text)) { await endLostJob(jobId, jobCompany, { bridgeStopped: true }); return; }
      if (r.status === 202 || r.body?.pending) return;
      if (!r.body?.ok || !r.body.job) { markUnreachable(); return; }
      unreachableSince.current = null;
      setPollState({});
      const job = r.body.job;
      setActiveJob(job);
      if (isTerminalJobStatus(job.status)) {
        stopPolling();
        if (job.companyName) { loadHistory(job.companyName); loadCandidates(job.companyName); }
      }
    }, 1500);
  };
  const stopPolling = () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; } };
  useEffect(() => () => stopPolling(), []);

  const startBridge = async () => {
    setStarting(true); setMsg(null);
    try {
      const r = await systemRepo.startBridge();
      if (!r.started && !r.alreadyRunning) { setMsg(r.reason || 'It could not be started. Open Avatar Sync yourself.'); return; }
      const deadline = Date.now() + 30000;
      let ready = false;
      while (Date.now() < deadline) {
        // eslint-disable-next-line no-await-in-loop
        const b = await loadBridge();
        if (b?.running && b.controlEnabled) { ready = true; break; }
        // eslint-disable-next-line no-await-in-loop
        await new Promise((res) => setTimeout(res, 2000));
      }
      setMsg(ready ? 'Avatar Sync is ready.' : 'Started, but it did not report ready within 30 seconds. Check the Avatar Sync window.');
    } catch (e: any) { setMsg(`Could not start Avatar Sync: ${e.message || e}`); }
    finally { setStarting(false); }
  };

  const testTally = async () => {
    setBusy('test'); setMsg(null);
    try {
      const r = await syncControlRepo.testTally(tally.ip, tally.port, firm);
      if (r.body.connected) {
        const tallyCompanies = r.body.companies || [];
        setCompanies(tallyCompanies);
        if (tallyCompanies.length === 1) setCompany(tallyCompanies[0]);
        else if (!company && tallyCompanies[0]) setCompany(tallyCompanies[0]);
        setMsg(`Connected. ${tallyCompanies.length} open Tally ${tallyCompanies.length === 1 ? 'company' : 'companies'} loaded.`);
      } else setMsg(r.body.message || r.body.error || 'Tally did not respond.');
    } catch (e: any) { setMsg(`Test failed: ${e.message || e}`); }
    finally { setBusy(null); }
  };

  const saveAutoSync = async (enabled: boolean) => {
    const frequency = autoSync?.frequency || '10m';
    setBusy('auto'); setMsg(null);
    try {
      const r = await syncControlRepo.setAutoSync({ enabled, frequency, companyName: company || undefined }, firm);
      if (r.body.ok && r.body.autoSync) {
        setAutoSync(r.body.autoSync);
        setMsg(enabled ? `Automatic incremental sync enabled every ${r.body.autoSync.frequency} for ${r.body.autoSync.selectedCompany}.` : 'Automatic incremental sync turned off.');
      } else setMsg(r.body.error || 'Could not update automatic sync.');
    } catch (e: any) { setMsg(`Could not update automatic sync: ${e.message || e}`); }
    finally { setBusy(null); }
  };
  const runSync = async (mode: 'incremental' | 'full') => {
    if (mode === 'full' && !confirmFull) { setMsg('Tick the confirmation box before a Fresh Full Sync.'); return; }
    setBusy(mode); setMsg(null);
    try {
      const r = await syncControlRepo.startSync({
        mode, companyName: company, fromDate, toDate,
        ip: tally.ip, port: tally.port, confirmFullReplacement: mode === 'full' ? confirmFull : false,
      }, firm);
      if (r.status === 202 && r.body.job) { setPollState({}); setActiveJob(r.body.job); startPolling(r.body.job.jobId, company); setConfirmFull(false); setMsg(`${mode === 'full' ? 'Full' : 'Incremental'} sync started.`); }
      else if (r.status === 409) setMsg('Another Tally operation is already running. Wait for it to finish.');
      else setMsg(r.body.error || `Could not start sync (HTTP ${r.status}).`);
    } catch (e: any) { setMsg(`Could not start sync: ${e.message || e}`); }
    finally { setBusy(null); }
  };
  const stopSync = async () => {
    setBusy('stop'); setMsg(null);
    try {
      const r = await syncControlRepo.stop(firm);
      if (r.body.job) setActiveJob(r.body.job);
      setMsg(r.body.reason || r.body.error || (r.body.stopping ? 'Stopping at the next safe point.' : 'Nothing is running.'));
    } catch (e: any) { setMsg(`Could not stop the sync: ${e.message || e}`); }
    finally { setBusy(null); }
  };
  const handOver = async (candidate: SyncCandidate) => {
    setBusy('handover'); setMsg(null);
    try {
      const r = await syncControlRepo.handOver({ companyName: company, candidateId: candidate.candidateId, confirm: true }, firm);
      if (r.status === 202 && r.body.job) {
        setPollState({}); setActiveJob(r.body.job); startPolling(r.body.job.jobId, company); setConfirmCandidate(null);
        setMsg('Handover started. Tally is not needed for this.');
      } else setMsg(r.body.error || `Could not start the handover (HTTP ${r.status}).`);
    } catch (e: any) { setMsg(`Could not start the handover: ${e.message || e}`); }
    finally { setBusy(null); }
  };
  const discard = async (candidate: SyncCandidate) => {
    setBusy('discard'); setMsg(null);
    try {
      const r = await syncControlRepo.discard({ companyName: company, candidateId: candidate.candidateId, confirm: true }, firm);
      setMsg(r.body.ok ? 'Discarded. The next full sync of those dates starts from nothing.' : (r.body.error || `Could not discard it (HTTP ${r.status}).`));
      setConfirmCandidate(null);
      loadCandidates(company);
    } catch (e: any) { setMsg(`Could not discard it: ${e.message || e}`); }
    finally { setBusy(null); }
  };

  const view = activeJob ? syncJobView(activeJob, pollState, now) : null;
  const jobRunning = !!view && !view.terminal;
  const controlsDisabled = jobRunning || !!busy;
  const handingOver = view?.label === 'Finishing safe handover';

  if (!bridge) return <div className="card p-4 text-sm text-[var(--text-4)]">Checking Avatar Sync…</div>;

  if (!bridge.running) {
    return (
      <div className="card space-y-3 p-4">
        <div className="text-sm font-semibold">Avatar Sync is not running</div>
        <p className="text-xs text-[var(--text-3)]">Start it to test Tally and run a sync. It launches in the background — you don’t need to keep its window open.</p>
        <button className="btn-primary" disabled={starting} onClick={startBridge}>{starting ? 'Starting…' : 'Start Avatar Sync'}</button>
        {msg && <div className="text-xs text-[var(--text-3)]">{msg}</div>}
      </div>
    );
  }
  if (!bridge.controlEnabled) {
    return (
      <div className="card space-y-2 p-4">
        <div className="text-sm font-semibold text-amber-700 dark:text-amber-300">An older Avatar Sync is running</div>
        <p className="text-xs text-[var(--text-3)]">The running version doesn’t support in-app sync control. Close that Avatar Sync window once, then click Start below to launch the updated build.</p>
        <button className="btn-primary" disabled={starting} onClick={startBridge}>{starting ? 'Starting…' : 'Start updated Avatar Sync'}</button>
        {msg && <div className="text-xs text-[var(--text-3)]">{msg}</div>}
      </div>
    );
  }

  const timings = activeJob?.phaseTimings ? Object.entries(activeJob.phaseTimings).filter(([, ms]) => Number(ms) > 0) : [];

  return (
    <div className="space-y-3">
      { }
      <div className="card space-y-3 p-4">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold">Avatar Sync ready</div>
          <span className="text-xs text-[var(--text-4)]">v{bridge.version} · port {bridge.port}</span>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs">Tally IP<input className="input mt-1 w-32 block" value={tally.ip} onChange={(e) => setTally((t) => ({ ...t, ip: e.target.value }))} /></label>
          <label className="text-xs">Port<input className="input mt-1 w-20 block" type="number" value={tally.port} onChange={(e) => setTally((t) => ({ ...t, port: Number(e.target.value) }))} /></label>
          <button className="btn-outline text-sm" disabled={controlsDisabled} onClick={testTally}>{busy === 'test' ? 'Testing…' : 'Test Tally connection'}</button>
        </div>
      </div>

      { }
      <div className="card space-y-3 p-4">
        <div className="text-sm font-semibold">Run a sync</div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs">Company
            <select className="input mt-1 block min-w-[16rem]" value={company} onChange={(e) => setCompany(e.target.value)}>
              <option value="">Select…</option>
              {companies.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="text-xs">From<input className="input mt-1 w-32 block" value={fmtYmd(fromDate)} onChange={(e) => setFromDate(e.target.value.replace(/\D/g, '').split('').reverse().slice(0, 8).reverse().join(''))} placeholder="dd-mm-yyyy" readOnly title="Financial year start" /></label>
          <label className="text-xs">To<input className="input mt-1 w-32 block" value={fmtYmd(toDate)} readOnly title="Up to today" /></label>
          <button className="btn-primary text-sm" disabled={controlsDisabled || !company} onClick={() => runSync('incremental')}>{busy === 'incremental' ? 'Starting…' : 'Run incremental sync'}</button>
        </div>
        <p className="text-[11px] text-[var(--text-4)]">Incremental keeps everything unchanged and only pulls what changed in Tally. This is the everyday sync.</p>
        {isAdmin && autoSync && (
          <div className="rounded border border-emerald-200 bg-emerald-50/50 p-2 dark:border-emerald-900/40 dark:bg-emerald-950/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold">Automatic incremental sync</div>
                <p className="text-[11px] text-[var(--text-3)]">Runs only when this exact company is currently open in Tally, never overlaps a manual sync, and waits for one successful full sync first.</p>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium">
                <input type="checkbox" checked={autoSync.enabled} disabled={controlsDisabled} onChange={(e) => saveAutoSync(e.target.checked)} />
                {autoSync.enabled ? 'On' : 'Off'}
              </label>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="text-[11px]">Every
                <select className="input ml-1 h-7 text-xs" value={autoSync.frequency} disabled={controlsDisabled} onChange={(e) => setAutoSync((current) => current ? { ...current, frequency: e.target.value as AutoSyncSettings['frequency'] } : current)}>
                  <option value="5m">5 minutes</option><option value="10m">10 minutes</option><option value="15m">15 minutes</option><option value="30m">30 minutes</option><option value="1h">1 hour</option><option value="6h">6 hours</option><option value="24h">24 hours</option>
                </select>
              </label>
              <button className="btn-outline text-xs" disabled={controlsDisabled} onClick={() => saveAutoSync(autoSync.enabled)}>{busy === 'auto' ? 'Saving…' : 'Save schedule'}</button>
              <span className="text-[11px] text-[var(--text-4)]">Company: {autoSync.selectedCompany || company || 'select one'}</span>
            </div>
          </div>
        )}

        {isAdmin && (
          <div className="mt-1 rounded border border-red-200 bg-red-50/60 p-2 dark:border-red-900/40 dark:bg-red-950/20">
            <div className="text-xs font-semibold text-red-700 dark:text-red-300">Admin: Fresh Full Sync</div>
            <p className="mt-0.5 text-[11px] text-[var(--text-3)]">Rebuilds this company’s mirror from scratch into a separate database. The old data stays live until the new one is fetched, validated and handed over; if anything stops it, the work done so far is kept and the next full sync of the same dates continues from it.</p>
            <label className="mt-1 flex items-center gap-2 text-[11px]">
              <input type="checkbox" checked={confirmFull} onChange={(e) => setConfirmFull(e.target.checked)} disabled={controlsDisabled} />
              I understand this rebuilds <b>{company || 'the selected company'}</b> from Tally.
            </label>
            <button className="btn-outline mt-1.5 text-xs" disabled={controlsDisabled || !company || !confirmFull} onClick={() => runSync('full')}>{busy === 'full' ? 'Starting…' : 'Run fresh full sync'}</button>
          </div>
        )}
        {msg && <div className="text-xs text-[var(--text-3)]">{msg}</div>}
      </div>

      { }
      {activeJob && view && (
        <div className="card space-y-2 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold">
              <span className={`mr-2 inline-block h-2.5 w-2.5 rounded-full ${toneDot[view.tone]}`} />
              {modeLabel(activeJob.mode)} · {view.label}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-[var(--text-4)]">{activeJob.companyName}</span>
              {isAdmin && jobRunning && (
                <button
                  className="btn-outline text-xs"
                  disabled={busy === 'stop' || !!activeJob.stopRequestedAt || handingOver}
                  onClick={stopSync}
                  title={handingOver ? 'The handover is one transaction and completes on its own.' : 'Stops at the next safe point. A full sync keeps what it fetched.'}
                >
                  {handingOver ? 'Finishing safe handover…' : activeJob.stopRequestedAt || busy === 'stop' ? 'Stopping…' : 'Stop'}
                </button>
              )}
            </div>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-3)]">
            <div className={`h-full ${toneBar[view.tone]}`} style={{ width: `${Math.min(100, Math.max(0, activeJob.progress?.percent || 0))}%` }} />
          </div>
          {!view.terminal && (
            <div className="text-xs text-[var(--text-3)]">{activeJob.progress?.stage} — {activeJob.progress?.message}</div>
          )}
          {view.detail && <div className="text-[11px] text-[var(--text-4)]">{view.detail}</div>}
          {!view.terminal && activeJob.heartbeatAt && (
            <div className="text-[10px] text-[var(--text-4)]">Last sign of life {Math.max(0, Math.round((now - Date.parse(activeJob.heartbeatAt)) / 1000))} s ago</div>
          )}
          {view.terminal && (
            <div className="space-y-1 text-xs">
              {activeJob.result && (
                <div>
                  Writes this run: <b>{fmtInt(activeJob.result.savedRowsInRun)}</b>
                  {' ·'}batches {activeJob.result.successfulBatches}/{activeJob.result.batches}
                  {activeJob.result.failedBatches > 0 && <span className="text-red-600"> · {activeJob.result.failedBatches} failed</span>}
                </div>
              )}
              {activeJob.candidate?.resumed && !activeJob.candidate.handedOverWithoutFetch && <div className="text-[var(--text-3)]">Continued from an earlier run's kept work.</div>}
              {activeJob.candidate && activeJob.status !== 'success' && <div className="text-[var(--text-3)]">The work done so far was kept — see Kept full syncs below.</div>}
              {timings.length > 0 && (
                <div className="text-[var(--text-3)]">Time by phase: {timings.map(([phase, ms]) => `${PHASE_LABELS[phase] || phase} ${fmtDuration(Number(ms))}`).join(' · ')}</div>
              )}
              {activeJob.error && <div className="text-red-600">{activeJob.error}</div>}
            </div>
          )}
        </div>
      )}

      { }
      {candidates.length > 0 && (
        <div className="card space-y-2 p-4">
          <div className="text-sm font-semibold">Kept full syncs</div>
          <p className="text-[11px] text-[var(--text-3)]">A full sync keeps its work whenever something stops it. A validated one can be handed over without reading Tally again; an unfinished one is continued by the next full sync of the same dates.</p>
          {candidates.map((c) => (
            <div key={c.candidateId} className="rounded border border-[var(--border)] p-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <b>{fmtYmd(c.fromDate)} → {fmtYmd(c.toDate)}</b> · {CANDIDATE_STATE[c.state] || c.state}
                  {c.validatedCounts?.vouchers != null && <> · {fmtInt(c.validatedCounts.vouchers)} vouchers</>}
                </div>
                <span className="text-[var(--text-4)]">updated {fmtTime(c.updatedAt)}</span>
              </div>
              {c.lastError && <div className="mt-0.5 text-amber-700 dark:text-amber-300">{c.lastError}</div>}
              {isAdmin && c.state !== 'promoting' && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5">
                    <input type="checkbox" checked={confirmCandidate === c.candidateId} disabled={controlsDisabled} onChange={(e) => setConfirmCandidate(e.target.checked ? c.candidateId : null)} />
                    I understand
                  </label>
                  {c.canHandOver && (
                    <button className="btn-primary text-xs" disabled={controlsDisabled || confirmCandidate !== c.candidateId} onClick={() => handOver(c)}>{busy === 'handover' ? 'Starting…' : 'Hand over now'}</button>
                  )}
                  <button className="btn-outline text-xs" disabled={controlsDisabled || confirmCandidate !== c.candidateId} onClick={() => discard(c)}>{busy === 'discard' ? 'Discarding…' : 'Discard'}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      { }
      <div className="grid gap-3 md:grid-cols-2">
        <div className="card p-4">
          <div className="mb-1 text-sm font-semibold">Latest result</div>
          {!latest && <div className="text-xs text-[var(--text-4)]">No runs recorded for this company yet.</div>}
          {latest && (
            <div className="space-y-1 text-xs">
              <div><span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${statusTone[latest.status] || 'bg-[var(--text-4)]'}`} />Run #{latest.id} · {latest.sync_type.replace('staged-', '')} · <b>{latest.status}</b></div>
              <div className="text-[var(--text-3)]">{fmtYmd(latest.date_from)} → {fmtYmd(latest.date_to)}</div>
              <div className="text-[var(--text-3)]">{fmtTime(latest.started_at)} → {fmtTime(latest.finished_at)}</div>
              <div>Writes this run: <b>{fmtInt(latest.saved_rows_in_run)}</b> · batches {latest.successful_batches}/{latest.batch_count}
                {latest.failed_batches > 0 && <span className="text-red-600"> · {latest.failed_batches} failed</span>}
                {latest.partial_batches > 0 && <span className="text-amber-600"> · {latest.partial_batches} partial</span>}
              </div>
              {latest.error_message && <div className="text-red-600">{latest.error_message}</div>}
            </div>
          )}
        </div>

        <div className="card p-4">
          <div className="mb-1 flex items-center justify-between">
            <div className="text-sm font-semibold">Current mirror totals</div>
            {totalsStale && <span className="text-[10px] text-amber-600">last confirmed · refresh pending</span>}
          </div>
          {!totals && <div className="text-xs text-[var(--text-4)]">No mirror data yet.</div>}
          {totals && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs">
              {TOTAL_ROWS.map(([k, label]) => (
                <div key={k as string} className="flex justify-between">
                  <span className="text-[var(--text-3)]">{label}</span><span className="tabular-nums font-medium">{fmtInt(totals[k as string])}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      { }
      {runs.length > 0 && (
        <div className="card overflow-hidden p-0">
          <div className="border-b border-[var(--border)] px-4 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Sync history</div>
          <div className="max-h-64 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-[var(--surface)]">
                <tr className="border-b border-[var(--border)] text-left text-[var(--text-3)]">
                  <th className="px-3 py-1.5">Run</th><th className="px-2 py-1.5">Type</th><th className="px-2 py-1.5">Period</th>
                  <th className="px-2 py-1.5">Finished</th><th className="px-2 py-1.5 text-right">Writes</th><th className="px-2 py-1.5 text-center">Status</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
                    <td className="px-3 py-1.5">#{r.id}</td>
                    <td className="px-2 py-1.5">{r.sync_type.replace('staged-', '')}</td>
                    <td className="px-2 py-1.5 text-[var(--text-3)]">{fmtYmd(r.date_from)}→{fmtYmd(r.date_to)}</td>
                    <td className="px-2 py-1.5 text-[var(--text-3)]">{fmtTime(r.finished_at)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{fmtInt(r.saved_rows_in_run)}</td>
                    <td className="px-2 py-1.5 text-center"><span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold text-white ${statusTone[r.status] || 'bg-[var(--text-4)]'}`}>{r.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
