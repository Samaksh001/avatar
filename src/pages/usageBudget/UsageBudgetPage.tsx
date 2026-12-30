import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { ErrorState, Loading } from '../../components/common/States';
import { systemRepo, type UsageBudgetOverview, type UsageEntry } from '../../data/repositories/systemRepo';
import { useAuth } from '../../app/useAuth';

const CATEGORY_LABELS: Record<string, string> = {
  ai: 'AI questions',
  messaging: 'WhatsApp messages',
  export: 'Exports and PDFs',
  bridge: 'Bridge and sync control',
  tally_push: 'Tally order push',
  write: 'Other write actions',
};

function count(value: number | undefined) {
  return new Intl.NumberFormat('en-IN').format(value || 0);
}

function Stat({ label, value, tone = 'normal' }: { label: string; value: number; tone?: 'normal' | 'warn' }) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-4)]">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tabular-nums ${tone === 'warn' ? 'text-amber-700 dark:text-amber-300' : ''}`}>{count(value)}</div>
    </div>
  );
}

function UsageTable({ rows, userNames = false, onReset }: { rows: UsageEntry[]; userNames?: boolean; onReset?: (row: UsageEntry) => void }) {
  if (!rows.length) return <div className="px-3 py-5 text-center text-sm text-[var(--text-4)]">No activity has been recorded today.</div>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-sm">
        <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
          <th className="px-3 py-2">{userNames ? 'User' : 'Route'}</th>
          <th className="px-2 py-2">Category</th>
          <th className="px-2 py-2 text-right">Calls</th>
          <th className="px-2 py-2 text-right">Succeeded</th>
          <th className="px-2 py-2 text-right">Errors</th>
          <th className="px-2 py-2 text-right">Blocked</th>
          {onReset && <th className="px-2 py-2" />}
        </tr></thead>
        <tbody>{rows.map((row, index) => (
          <tr key={`${row.scope}-${row.subjectKey}-${row.category}-${row.route}-${index}`} className="border-b border-[var(--border)] last:border-0">
            <td className="max-w-[340px] truncate px-3 py-2 font-medium" title={userNames ? row.subjectKey : row.route}>{userNames ? row.subjectKey : row.route}</td>
            <td className="px-2 py-2 text-xs text-[var(--text-3)]">{CATEGORY_LABELS[row.category] || row.category}</td>
            <td className="px-2 py-2 text-right tabular-nums">{count(row.requestCount)}</td>
            <td className="px-2 py-2 text-right tabular-nums">{count(row.successCount)}</td>
            <td className="px-2 py-2 text-right tabular-nums">{count(row.errorCount)}</td>
            <td className="px-2 py-2 text-right tabular-nums text-amber-700 dark:text-amber-300">{count(row.blockedCount)}</td>
            {onReset && <td className="px-2 py-1 text-right"><button className="btn-ghost text-xs" onClick={() => onReset(row)}>Reset</button></td>}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export default function UsageBudgetPage() {
  const { isCloud } = useAuth();
  const { data, loading, error, reload } = useAsync<UsageBudgetOverview | null>(() => (isCloud ? Promise.resolve(null) : systemRepo.usageBudget()), [isCloud]);

  React.useEffect(() => {
    if (isCloud) return;
    const timer = window.setInterval(reload, 60_000);
    return () => window.clearInterval(timer);
  }, [reload, isCloud]);

  const [edit, setEdit] = useState<Record<string, { perUser: string; perAccount: string }> | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true); setNote('');
    try { await fn(); setNote(done); setEdit(null); reload(); } catch (e: any) { setNote(e?.message || 'Not saved.'); } finally { setBusy(false); }
  };
  const reset = (row: UsageEntry) => {
    if (!row.userId || !window.confirm(`Give ${row.subjectKey} today's limits back? Their count starts again from zero.`)) return;
    void run(() => systemRepo.resetUsage(row.userId!), `${row.subjectKey} can work again.`);
  };

  if (isCloud) {
    return (
      <div className="card p-6 text-center">
        <h1 className="text-xl font-semibold">API Usage &amp; Cost Guard</h1>
        <p className="mt-2 text-sm text-[var(--text-3)]">This counter tracks a local install's own process — it has no cloud equivalent (a Cloudflare Worker has no persistent request counter to read). Use Cloudflare Analytics for usage on this deployment instead.</p>
      </div>
    );
  }
  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const categories = Object.entries(data.budgets).map(([key, budget]) => ({ key, budget, usage: data.categories?.[key] }));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">API Usage &amp; Cost Guard</h1>
          <p className="text-sm text-[var(--text-4)]">Counts for {data.day}. Only the actions below have a daily limit. Looking at pages is never stopped.</p>
        </div>
        <button className="btn-outline text-sm" onClick={reload}>Refresh</button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="API calls today" value={data.totalRequests} />
        <Stat label="Safety blocks today" value={data.totalBlocked} tone="warn" />
        <Stat label="Unsaved counter rows" value={data.bufferedRows} />
      </div>

      <div className="card overflow-hidden p-0">
        <div className="border-b border-[var(--border)] px-3 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto text-sm font-semibold">Daily limits</h2>
            {edit ? <>
              <button className="btn-ghost text-xs" disabled={busy} onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn-primary text-xs" disabled={busy} onClick={() => void run(() => systemRepo.saveUsageLimits(Object.fromEntries(Object.entries(edit).map(([k, v]) => [k, { perUser: Number(v.perUser), perAccount: Number(v.perAccount) }]))), 'Limits saved.')}>Save limits</button>
            </> : <button className="btn-outline text-xs" onClick={() => { setNote(''); setEdit(Object.fromEntries(Object.entries(data.budgets).map(([k, b]) => [k, { perUser: String(b.perUser), perAccount: String(b.perAccount) }]))); }}>Change limits</button>}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-4)]">They stop a fault from running all day. Calls that were refused or failed do not use up a limit.</p>
          {note && <p className="mt-1 text-sm text-[var(--text-2)]">{note}</p>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Action</th><th className="px-2 py-2 text-right">Today</th><th className="px-2 py-2 text-right">One person</th><th className="px-2 py-2 text-right">Everybody</th><th className="px-2 py-2 text-right">Errors</th><th className="px-2 py-2 text-right">Blocked</th>
            </tr></thead>
            <tbody>{categories.map(({ key, budget, usage }) => (
              <tr key={key} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-2 font-medium">{CATEGORY_LABELS[key] || key}</td>
                <td className="px-2 py-2 text-right tabular-nums">{count((usage?.requestCount || 0) - (usage?.errorCount || 0))}</td>
                {(['perUser', 'perAccount'] as const).map((f) => (
                  <td key={f} className="px-2 py-2 text-right tabular-nums">
                    {edit ? <input className="input w-24 py-1 text-right text-sm" inputMode="numeric" aria-label={`${CATEGORY_LABELS[key] || key}, ${f === 'perUser' ? 'one person' : 'everybody'}`} value={edit[key]?.[f] ?? ''} onChange={(e) => setEdit({ ...edit, [key]: { ...edit[key], [f]: e.target.value } })} /> : count(budget[f])}
                  </td>
                ))}
                <td className="px-2 py-2 text-right tabular-nums">{count(usage?.errorCount)}</td>
                <td className="px-2 py-2 text-right tabular-nums text-amber-700 dark:text-amber-300">{count(usage?.blockedCount)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className="card overflow-hidden p-0">
          <div className="border-b border-[var(--border)] px-3 py-3"><h2 className="text-sm font-semibold">Most-used routes</h2></div>
          <UsageTable rows={data.topRoutes || []} />
        </div>
        <div className="card overflow-hidden p-0">
          <div className="border-b border-[var(--border)] px-3 py-3"><h2 className="text-sm font-semibold">Usage by user</h2></div>
          <UsageTable rows={data.topUsers || []} userNames onReset={reset} />
        </div>
      </div>

      <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-3 text-sm text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-100">
        <div className="font-semibold">What this protects</div>
        <p className="mt-1 text-xs leading-5">It counts only metadata: day, user, route and action class. It does not record messages, Tally rows, exports, credentials, or customer data. Once deployed to Cloudflare, use this screen alongside Cloudflare Analytics to spot an unexpectedly noisy route before it can create avoidable usage.</p>
      </div>
    </div>
  );
}
