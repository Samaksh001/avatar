import React, { useState } from 'react';
import DownloadSyncCard from './DownloadSyncCard';
import { useAuth } from '../../app/useAuth';
import { useApp } from '../../app/store';
import { useAllFirmsScope } from '../../app/firmScope';
import { useAsync } from '../../app/useAsync';
import { BridgeStatusCard } from '../../components/avatarSync/BridgeStatusCard';
import { systemRepo } from '../../data/repositories/systemRepo';
import { companyRepo } from '../../data/repositories/companyRepo';
import { can } from '../../lib/permissions';
import { SyncControlPanel } from './SyncControlPanel';

const STALE_DAYS = 3;

function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.floor((Date.now() - t) / 86400000);
}

function ageLabel(d: number | null): string {
  if (d === null) return 'never synced';
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  return `${d} days ago`;
}

function ymdToDate(s: string | null | undefined): Date | null {
  if (!s || !/^\d{8}$/.test(s)) return null;
  return new Date(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)));
}
function fmtYmd(s: string | null | undefined): string {
  const d = ymdToDate(s);
  return d ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', yyyy: undefined, year: 'numeric' } as any) : '—';
}


function Dot({ tone }: { tone: 'green' | 'red' | 'amber' | 'grey' }) {
  const c = { green: 'bg-emerald-500', red: 'bg-red-500', amber: 'bg-amber-500', grey: 'bg-[var(--text-4)]' }[tone];
  return <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${c}`} />;
}

function StatusRow({ tone, title, detail, action }: { tone: 'green' | 'red' | 'amber' | 'grey'; title: string; detail?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3 last:border-0">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="mt-1.5"><Dot tone={tone} /></span>
        <div className="min-w-0">
          <div className="text-sm font-medium">{title}</div>
          {detail && <div className="mt-0.5 text-xs text-[var(--text-3)]">{detail}</div>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export default function AvatarSyncPage() {
  const { user, permissions, isCloud } = useAuth();
  const { firm: globalFirm, companies } = useApp();
  const isAdmin = can(permissions, 'manageUsers');
  const { data: status, loading, reload } = useAsync(() => (isCloud ? Promise.resolve(null) : systemRepo.status()), [isCloud]);
  const qualityScope = useAllFirmsScope();
  const { data: quality, reload: reloadQuality } = useAsync(async () => {
    if (!isCloud || qualityScope !== '__combined__') return companyRepo.dataQuality(qualityScope);
    const firms = companies.map((c) => c.key).filter((key) => key && key !== '__combined__');
    const parts = await Promise.all(firms.map((key) => companyRepo.dataQuality(key).catch(() => null)));
    return { companies: parts.flatMap((part) => part?.companies || []) };
  }, [qualityScope, isCloud, companies]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [bridgePath, setBridgePath] = useState('');
  const [syncRefreshKey, setSyncRefreshKey] = useState(0);
  const [pickedFirm, setPickedFirm] = useState(globalFirm !== '__combined__' ? globalFirm : (user?.firmAccess?.[0] || companies[0]?.key || ''));
  const singleFirm = globalFirm !== '__combined__' ? globalFirm : pickedFirm;
  const refreshAll = () => { reload(); reloadQuality(); setSyncRefreshKey((key) => key + 1); };

  const act = async (label: string, fn: () => Promise<any>) => {
    setBusy(label); setMsg(null);
    try { const r = await fn(); setMsg(r?.reason || (r?.started ? 'Started.' : r?.alreadyRunning ? 'Already running.' : 'Done.')); await new Promise((res) => setTimeout(res, 1200)); reload(); }
    catch (e: any) { setMsg(String(e.message || e)); }
    finally { setBusy(null); }
  };

  const t = status?.tally;
  const b = status?.bridge;
  const ai = status?.localAi;

  const firms: Array<{
    company: string; days: number | null; lastSyncedAt: string | null;
    coverageFailed: string[]; latestVoucherDate: string | null; balancesCoverTo: string | null;
    runStatus: string | null;
  }> = ((quality?.companies as any[]) || []).map((c) => ({
    company: c.company,
    lastSyncedAt: c.lastSyncedAt ?? null,
    days: daysSince(c.lastSyncedAt),
    coverageFailed: c.coverageFailed || [],
    latestVoucherDate: c.freshness?.latestVoucherDate ?? null,
    balancesCoverTo: c.freshness?.balancesCoverTo ?? null,
    runStatus: c.syncRun?.status ?? null,
  })).sort((a, b2) => (b2.days ?? 9e9) - (a.days ?? 9e9));
  const staleFirms = firms.filter((f) => f.days === null || f.days >= STALE_DAYS);
  const brokenFirms = firms.filter((f) =>
    f.coverageFailed.length > 0 || f.runStatus === 'failed' || f.runStatus === 'partial');
  const openCompany = t?.selectedCompany || null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">System &amp; Startup</h1>
        <p className="text-sm text-[var(--text-4)]">
          One place for everything the app needs running — the BI server, the Tally connection, the Avatar Sync bridge, and the local AI.
          Turn on the <span className="font-medium">Avatar BI Server</span> once and it brings the rest up automatically; if something is off, this page tells you exactly why.
        </p>
      </div>

      <DownloadSyncCard />

      { }
      {!isCloud && t && !t.open && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/20 dark:text-amber-300">
          <span className="font-semibold">Tally is not open.</span> {t.reason}
        </div>
      )}

      {isCloud ? (
        <div className="card p-4 text-sm text-[var(--text-3)]">
          The BI server, Tally connection, and local AI all run on your own PC, so a cloud session can't see them directly —
          <span className="font-medium"> Avatar Sync bridge</span> status below is checked by your browser itself instead.
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Live status</span>
            <button className="btn-ghost text-xs" onClick={refreshAll} disabled={loading}>{loading ? 'Checking…' : 'Refresh'}</button>
          </div>

          <StatusRow tone="green" title="Avatar BI Server" detail={status ? (status.bi.port ? `Running on port ${status.bi.port}` : 'Running') : 'Checking…'} />

          <StatusRow
            tone={!t ? 'grey' : t.open ? 'green' : 'red'}
            title="Tally connection"
            detail={t ? (t.open ? `Open on ${t.host}:${t.port}${t.selectedCompany ? ` · ${t.selectedCompany}` : ''}` : t.reason) : 'Checking…'}
          />

          <StatusRow
            tone={!b ? 'grey' : b.running ? 'green' : b.launcherConfigured ? 'amber' : 'red'}
            title="Avatar Sync bridge"
            detail={b ? (b.running ? `Running${b.port ? ` on port ${b.port}` : ''}${b.version ? ` · v${b.version}` : ''}` : b.launcherConfigured ? 'Set up but not running — start it below' : 'Not set up yet. Tell the app where its folder is, below') : 'Checking…'}
            action={isAdmin && b && !b.running && b.launcherConfigured ? (
              <button className="btn-outline text-xs" disabled={busy === 'bridge'} onClick={() => act('bridge', systemRepo.startBridge)}>{busy === 'bridge' ? 'Starting…' : 'Start bridge'}</button>
            ) : undefined}
          />

          <StatusRow
            tone={!ai ? 'grey' : ai.running ? 'green' : ai.installed ? 'amber' : 'grey'}
            title="Local AI (free, offline)"
            detail={ai ? (ai.running ? `Connected · model ${ai.model}` : ai.installed ? 'Installed but not started' : 'Not installed — optional. The app’s built-in language engine works without it; install Ollama to boost free-text understanding.') : 'Checking…'}
            action={isAdmin && ai && !ai.running && ai.installed ? (
              <button className="btn-outline text-xs" disabled={busy === 'ai'} onClick={() => act('ai', systemRepo.startAi)}>{busy === 'ai' ? 'Starting…' : 'Start AI'}</button>
            ) : undefined}
          />

          {msg && <div className="px-4 py-2 text-xs text-[var(--text-3)]">{msg}</div>}
        </div>
      )}

      { }
      <div>
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--text-3)]">Run a Tally sync</h2>
          {globalFirm === '__combined__' && (
            <select className="input py-0.5 text-xs" value={pickedFirm} onChange={(e) => setPickedFirm(e.target.value)}>
              {companies.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
          )}
        </div>
        <SyncControlPanel key={`${syncRefreshKey}-${singleFirm}`} firm={singleFirm} />
      </div>

      { }
      {brokenFirms.length > 0 && (
        <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800/50 dark:bg-red-950/20 dark:text-red-300">
          <div className="font-semibold">The last sync did not finish cleanly.</div>
          <ul className="mt-1 space-y-1">
            {brokenFirms.map((f) => (
              <li key={f.company}>
                <span className="font-medium">{f.company}</span>
                {f.runStatus && f.runStatus !== 'success' && <> — last run <span className="font-medium">{f.runStatus}</span></>}
                {f.coverageFailed.length > 0
                  ? <> — these did not complete: <span className="font-medium">{f.coverageFailed.join(', ')}</span></>
                  : <> — the run ended before it could record which parts completed</>}
                <span className="block text-xs opacity-90">
                  Newest transaction held: {fmtYmd(f.latestVoucherDate)} · balances requested up to {fmtYmd(f.balancesCoverTo)}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2">
            When voucher batches fail, some transactions are missing while the balances still count them — so ledger closing balances,
            outstanding and ageing for these firms <span className="font-semibold">may not be reliable</span>. Re-run a full sync from the
            Avatar Sync app with TallyPrime open and leave both running until it reports success. If a firm is simply dormant
            (an old test company, a quiet period), the dates above are expected — it is the failed run that matters.
          </p>
        </div>
      )}

      { }
      <div className="card overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-2">
          <span className="text-xs font-semibold text-[var(--text-3)]">Data freshness — per firm</span>
          <button className="btn-ghost text-xs" onClick={refreshAll} disabled={loading}>{loading ? 'Checking…' : 'Refresh'}</button>
        </div>

        {firms.length === 0 && <div className="px-4 py-3 text-xs text-[var(--text-3)]">Checking…</div>}

        {firms.map((f) => {
          const isStale = f.days === null || f.days >= STALE_DAYS;
          const isOpen = openCompany && f.company === openCompany;
          return (
            <StatusRow
              key={f.company}
              tone={isStale ? 'amber' : 'green'}
              title={f.company}
              detail={
                <>
                  Last synced {ageLabel(f.days)}
                  {f.lastSyncedAt ? ` · ${new Date(f.lastSyncedAt).toLocaleString()}` : ''}
                  {isStale && !isOpen && (
                    <span className="block text-amber-700 dark:text-amber-400">
                      Not the company currently open in Tally, so the sync cannot reach it. Open this company in TallyPrime, then run a sync.
                    </span>
                  )}
                </>
              }
            />
          );
        })}

        {staleFirms.length > 0 && (
          <div className="border-t border-[var(--border)] bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:bg-amber-950/20 dark:text-amber-300">
            <span className="font-semibold">
              {staleFirms.length === firms.length
                ? 'All firms are behind.'
                : `${staleFirms.length} of ${firms.length} firms ${staleFirms.length === 1 ? 'is' : 'are'} behind.`}
            </span>{''}
            Reports for “All Firms (Combined)” add these firms together despite their different data dates, so combined totals are only as current as the oldest firm above.
          </div>
        )}

        <div className="border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--text-3)]">
          Syncing runs in the <span className="font-medium">Avatar Sync</span> app (it is the only thing that talks to Tally). Open it to run a full or incremental sync. Tally serves only the company
          that is open in it, so each firm must be opened in TallyPrime to be synced.
        </div>
      </div>

      { }
      {isAdmin && b && !b.launcherConfigured && (
        <div className="card space-y-2 p-4">
          <div className="text-sm font-semibold">One-time: point to the Avatar Sync folder</div>
          <p className="text-xs text-[var(--text-4)]">Copy the Avatar Sync folder to this PC (see the top of this page if you do not have it), then paste its full path here. After this it starts by itself with the app.</p>
          <div className="flex flex-wrap gap-2">
            <input className="input min-w-[20rem] flex-1" placeholder="e.g. D:\Avatar Sync" value={bridgePath} onChange={(e) => setBridgePath(e.target.value)} />
            <button className="btn-primary text-sm" disabled={!bridgePath.trim() || busy === 'path'}
              onClick={() => act('path', async () => { await systemRepo.setBridgePath(bridgePath.trim()); return systemRepo.startBridge(); })}>
              {busy === 'path' ? 'Saving…' : 'Save & start'}
            </button>
          </div>
        </div>
      )}

      { }
      {user && <BridgeStatusCard />}

      { }
      {isAdmin && ai && !ai.installed && (
        <div className="card space-y-1 p-4 text-xs text-[var(--text-3)]">
          <div className="text-sm font-semibold text-[var(--text-2)]">Turn on the free local AI (optional, one-time)</div>
          <p>Install Ollama from <span className="font-medium">ollama.com</span>, then run <code className="rounded bg-[var(--surface-3)] px-1">ollama pull qwen2.5:14b-instruct</code> (a 9 GB download). On a smaller computer use qwen2.5:7b-instruct and choose it under AI settings.</p>
          <p>Once installed, the BI server auto-starts it on every boot — nothing to open. It’s fully offline and free; no data ever leaves this machine.</p>
        </div>
      )}

      <div className="card space-y-2 p-4 text-sm">
        <div className="font-semibold">How it fits together</div>
        <ol className="list-decimal space-y-1 pl-5 text-[var(--text-3)]">
          <li>Open <span className="font-medium">TallyPrime</span> on this PC (the sync needs it running).</li>
          <li>The <span className="font-medium">Avatar BI Server</span> service (auto-starts on Windows boot) brings up the Sync bridge and the local AI for you.</li>
          <li>That’s it — open the app. This page shows all four lights green when everything is up.</li>
        </ol>
      </div>

      <div className="card space-y-1 p-4 text-xs text-[var(--text-4)]">
        <p>Sales Order push always writes an <span className="font-medium">optional</span> voucher — it never overwrites or deletes anything in Tally, and every push requires a successful dry-run plus your explicit confirmation first.</p>
        <p>All other data in this app (sales, stock, ledgers, retailers) stays fully read-only, synced separately — the bridge is only used for this one optional export action.</p>
      </div>
    </div>
  );
}
