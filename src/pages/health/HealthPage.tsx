import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { systemRepo, type HealthOverview, type UsageBudgetOverview } from '../../data/repositories/systemRepo';
import { whatsappRepo } from '../../data/repositories/whatsappRepo';
import { brandText } from '../../app/company';
import { BackupCard } from './BackupCard';
import { can } from '../../lib/permissions';


function Pill({ ok, warn, children }: { ok: boolean; warn?: boolean; children: React.ReactNode }) {
  const cls = ok
    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
    : warn
      ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
      : 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300';
  return <span className={`chip text-[11px] ${cls}`}>{children}</span>;
}

function Card({ title, pill, lines, action, note }: {
  title: string; pill: React.ReactNode;
  lines: { label: string; value: React.ReactNode }[];
  action?: React.ReactNode;
  note?: string;
}) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold">{title}</div>
        {pill}
      </div>
      <div className="space-y-1 text-xs">
        {lines.map((l) => (
          <div key={l.label} className="flex justify-between gap-3">
            <span className="text-[var(--text-4)]">{l.label}</span>
            <span className="truncate text-right font-medium">{l.value}</span>
          </div>
        ))}
      </div>
      {note && <div className="mt-2 rounded-lg bg-[var(--warn-bg,rgba(234,179,8,0.12))] px-2 py-1.5 text-xs leading-snug text-[var(--text-2)]">{note}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

const USAGE_LABELS: Record<string, string> = {
  ai: 'AI questions', messaging: 'WhatsApp messages', export: 'Exports and PDFs',
  bridge: 'Bridge and sync control', tally_push: 'Tally order push', write: 'Other write actions',
};
function UsageLine({ usage }: { usage: UsageBudgetOverview }) {
  let top: { label: string; used: number; cap: number; pct: number } | null = null;
  for (const [key, budget] of Object.entries(usage.budgets || {})) {
    const used = (Number(usage.categories?.[key]?.requestCount) || 0) - (Number(usage.categories?.[key]?.errorCount) || 0);
    const cap = Number(budget?.perAccount) || 0;
    if (!cap) continue;
    const pct = Math.round((used / cap) * 100);
    if (!top || pct > top.pct) top = { label: USAGE_LABELS[key] || key, used, cap, pct };
  }
  const n = (v: number) => v.toLocaleString('en-IN');
  const warn = (top?.pct ?? 0) >= 80 || usage.totalBlocked > 0;
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border px-3 py-2 text-sm ${warn ? 'border-amber-500/40 bg-amber-500/10' : 'border-[var(--border)] bg-[var(--surface)]'}`}>
      <span className="font-semibold">API use today:</span>
      <span>{n(usage.totalRequests)} calls</span>
      <span className="text-[var(--text-4)]">·</span>
      <span className={usage.totalBlocked > 0 ? 'font-semibold text-amber-700 dark:text-amber-300' : ''}>{n(usage.totalBlocked)} stopped by the daily limit</span>
      {top && <><span className="text-[var(--text-4)]">·</span><span>nearest limit: {top.label} {n(top.used)} of {n(top.cap)} ({top.pct}%)</span></>}
      <Link className="ml-auto text-xs font-semibold text-[var(--accent-text)] hover:underline" to="/usage-budget">See API usage</Link>
    </div>
  );
}

export default function HealthPage() {
  const { permissions, isCloud, user } = useAuth();
  const isAdmin = can(permissions, 'manageUsers');
  const { data, loading, error, reload } = useAsync<HealthOverview | null>(() => (isCloud ? Promise.resolve(null) : systemRepo.healthOverview()), [isCloud]);
  const [busy, setBusy] = useState<string | null>(null);
  const usageQ = useAsync<UsageBudgetOverview | null>(() => (isCloud || !isAdmin ? Promise.resolve(null) : systemRepo.usageBudget().catch(() => null)), [isCloud, isAdmin]);

  const run = async (key: string, fn: () => Promise<any>) => {
    setBusy(key);
    try { const r = await fn(); if (r?.reason && !r.started) alert(r.reason); } catch (e: any) { alert(String(e.message || e)); } finally { setBusy(null); reload(); }
  };

  if (isCloud) {
    return (
      <div className="card p-6 text-center">
        <h1 className="text-xl font-semibold">System Health</h1>
        <p className="mt-2 text-sm text-[var(--text-3)]">This page reflects the local install's own machine state (Tally connection, Sync bridge, local AI, mirror files) — it isn't available from the cloud app. Check the local install's own Health page for this diagnostic.</p>
      </div>
    );
  }
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const d = data;
  if (d.limited) {
    const parts: [string, boolean | undefined][] = [['Avatar', d.bi?.running], ['Tally', !!(d.tally?.running || d.tally?.reachable || d.tally?.open)], ['Avatar Sync', d.bridge?.running], ['Local AI', d.localAi?.running]];
    return (
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-xl font-semibold">System Health</h1>
          <button className="btn-outline text-sm" onClick={reload}>Refresh</button>
        </div>
        <div className="card divide-y divide-[var(--border)] p-0">
          {parts.map(([name, on]) => <div key={name} className="flex items-center justify-between px-4 py-3 text-sm"><span>{name}</span><Pill ok={!!on}>{on ? 'running' : 'not running'}</Pill></div>)}
        </div>
        <p className="text-xs text-[var(--text-4)]">The owner sees the details here.</p>
      </div>
    );
  }
  const wb = (d as any).whatsappBridge as {
    serviceRunning: boolean | null; localWebhookRunning: boolean; tunnelRunning: boolean;
    publicUrl: string | null; expectedPublicUrl: string | null; unexpectedTunnelUrl: string | null;
    tunnelUsed?: boolean; webhookUrl?: string; providerConfigured?: boolean;
  } | null | undefined;
  const tallyUp = !!(d.tally && (d.tally.running || d.tally.reachable));
  const buildStale = d.frontendBuild ? d.frontendBuild.ageHours > 24 : true;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">System Health</h1>
          <p className="text-sm text-[var(--text-4)]">One glance at the whole local stack — checked {new Date(d.checkedAt).toLocaleTimeString('en-IN')}. Nothing on this page shows credential values.</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Link className="btn-primary text-sm" to="/avatar-sync">Start or restart things in System &amp; Startup</Link>
          <button className="btn-outline text-sm" disabled={busy !== null} onClick={() => { reload(); usageQ.reload(); }}>Refresh</button>
        </div>
      </div>

      {usageQ.data && <UsageLine usage={usageQ.data} />}

      { }
      {d.credentials?.message && (
        <div className="mb-3 rounded-xl border border-red-500/40 bg-red-500/10 p-3">
          <div className="text-sm font-semibold text-red-500">Sign-in credentials</div>
          <p className="mt-1 text-xs leading-snug text-[var(--text-2)]">{d.credentials.message}</p>
          {d.credentials.accounts?.length > 0 && (
            <p className="mt-1 text-xs text-[var(--text-4)]">
              Last signed in: {d.credentials.accounts.map((a: { username: string; lastLoginAt: string | null }) =>
                `${a.username} ${a.lastLoginAt ? new Date(a.lastLoginAt).toLocaleDateString('en-IN') : 'never'}`).join(' · ')}
            </p>
          )}
        </div>
      )}

      {user?.role === 'Admin' && <BackupCard />}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Card
          title="BI Backend"
          pill={<Pill ok={d.bi?.running}>{d.bi?.running ? `running :${d.bi.port}` : 'down'}</Pill>}
          lines={[
            { label: 'Port', value: d.bi?.port ?? '—' },
            { label: 'Sync data dir', value: d.syncDataDir || 'not found' },
          ]}
        />
        {(d.driveBackup?.sources || []).some((x) => x.setUp) && <Card
          title="Google Drive Backup"
          pill={(() => {
            const src = (d.driveBackup?.sources || []).filter((x) => x.setUp);
            if (!src.length) return <Pill ok={false} warn>not set up</Pill>;
            const late = src.filter((x) => x.stale);
            return <Pill ok={!late.length}>{late.length ? `late: ${late.map((x) => x.label).join(', ')}` : 'up to date'}</Pill>;
          })()}
          lines={(d.driveBackup?.sources || []).map((x) => ({
            label: x.label,
            value: !x.setUp ? 'no status yet' : x.lastSuccess
              ? `last good ${new Date(x.lastSuccess).toLocaleString('en-IN')}${x.ok ? '' : ' (last run had errors)'}`
              : 'no good backup yet',
          }))}
          note={`Encrypted nightly copy to the owner's Google Drive, folder "Avatar Backups". Alerts in the bell if older than ${d.driveBackup?.staleHours ?? 36} h.`}
        />}
        <Card
          title="Frontend Build"
          pill={<Pill ok={!!d.frontendBuild && !buildStale} warn={!!d.frontendBuild && buildStale}>{d.frontendBuild ? (buildStale ? `stale (${d.frontendBuild.ageHours}h old)` : 'fresh') : 'no build'}</Pill>}
          lines={[
            { label: 'Built at', value: d.frontendBuild ? new Date(d.frontendBuild.builtAt).toLocaleString('en-IN') : '—' },
            { label: 'Note', value: 'backend restart alone does not rebuild assets' },
          ]}
        />
        <Card
          title="Tally"
          pill={<Pill ok={tallyUp}>{tallyUp ? 'reachable' : 'not reachable'}</Pill>}
          lines={[
            { label: 'XML port', value: d.tally?.port ?? 9000 },
            { label: 'Detail', value: d.tally?.error || (tallyUp ? 'HTTP XML answering' : 'open Tally with the company loaded') },
          ]}
        />
        <Card
          title="Avatar Sync Bridge"
          pill={<Pill ok={d.bridge?.running && !d.bridge?.duplicate} warn={d.bridge?.running && (d.bridge?.duplicate || d.bridge?.controlEnabled === false)}>{d.bridge?.running ? (d.bridge.duplicate ? `${d.bridge.instances?.length} copies running` : d.bridge.controlEnabled === false ? 'old build — restart it' : `running :${d.bridge.port}`) : 'not running'}</Pill>}
          lines={[
            { label: 'Version', value: d.bridge?.version || '—' },
            { label: 'Launcher configured', value: d.bridge?.launcherConfigured ? 'yes' : 'no' },
            ...(d.bridge?.duplicate ? [{ label: 'Ports answering', value: (d.bridge.instances || []).map((i: { port: number }) => i.port).join(', ') }] : []),
          ]}
          note={d.bridge?.warning || undefined}
          action={!d.bridge?.running && <Link className="text-xs font-semibold text-[var(--accent-text)] hover:underline" to="/avatar-sync">Start it in System &amp; Startup</Link>}
        />
        <Card
          title="Local AI (Ollama)"
          pill={<Pill ok={d.localAi?.running} warn={!d.localAi?.running && d.localAi?.installed}>{d.localAi?.running ? 'running' : d.localAi?.installed ? 'installed, stopped' : 'not installed'}</Pill>}
          lines={[
            { label: 'Model', value: d.localAi?.model || '—' },
            { label: 'Note', value: 'app stays fully usable when AI is offline' },
          ]}
          action={!d.localAi?.running && d.localAi?.installed && <Link className="text-xs font-semibold text-[var(--accent-text)] hover:underline" to="/avatar-sync">Start it in System &amp; Startup</Link>}
        />
        {!!d.outsideAi?.length && <Card
          title="Outside AI services"
          pill={d.outsideAi.some((a) => a.state === 'working') ? <Pill ok>working</Pill> : <Pill ok={false} warn>{d.outsideAi.every((a) => a.state === 'not checked') ? 'keys saved, not checked' : 'not answering'}</Pill>}
          lines={d.outsideAi.map((a) => ({ label: a.label, value: a.state === 'not checked' ? 'key saved, not checked' : a.state }))}
          action={isAdmin && <Link className="text-xs font-semibold text-[var(--accent-text)] hover:underline" to="/ai-settings">Test the keys in AI settings</Link>}
        />}
        <Card
          title="WhatsApp Provider"
          pill={!d.whatsapp?.provider?.configured ? <Pill ok={false} warn>simulated</Pill>
            : d.whatsapp.meta === 'working' ? <Pill ok>Meta answers</Pill>
              : d.whatsapp.meta === 'not answering' ? <Pill ok={false}>keys saved, no answer</Pill> : <Pill ok={false} warn>keys saved, not checked</Pill>}
          lines={[
            { label: 'Mode', value: d.whatsapp?.provider?.mode || 'off' },
            { label: 'Phone number id', value: d.whatsapp?.provider?.phoneNumberId || 'not set' },
            { label: 'Access token', value: (d.whatsapp?.provider?.hasAccessToken ?? d.whatsapp?.provider?.hasToken) ? 'configured' : 'not set' },
            { label: 'Verify token', value: d.whatsapp?.provider?.hasVerifyToken ? 'configured' : 'not set' },
            { label: 'App secret', value: d.whatsapp?.provider?.hasAppSecret ? 'configured' : 'not set' },
            { label: 'Credential file', value: d.whatsapp?.provider?.configError ? 'cannot be read' : d.whatsapp?.provider?.secretsFilePresent ? 'saved (locked)' : 'none yet' },
            { label: 'Indexed numbers', value: d.whatsapp?.phoneIndex?.indexedRows ?? '—' },
            ...(d.whatsapp?.provider?.configError ? [{ label: 'Error', value: d.whatsapp.provider.configError }] : []),
            { label: 'Note', value: 'Keys are entered in WhatsApp Connect, Settings.' },
          ]}
          action={isAdmin && d.whatsapp?.provider?.configured && d.whatsapp.meta !== 'working' && (
            <button className="btn-outline text-xs" disabled={busy !== null} onClick={() => run('meta', () => whatsappRepo.metaHealth(true, ''))}>{busy === 'meta' ? 'Checking…' : 'Check with Meta now'}</button>
          )}
        />
        {!wb?.tunnelUsed && <Card
          title="WhatsApp messages coming in"
          pill={<Pill ok={!!wb?.webhookUrl && !!wb?.providerConfigured} warn>{wb?.webhookUrl && wb?.providerConfigured ? 'address ready' : 'not set up'}</Pill>}
          lines={[{ label: 'Webhook address', value: <span title={wb?.webhookUrl}>{wb?.webhookUrl || 'none yet'}</span> }]}
          note={wb?.webhookUrl ? undefined : 'Save your public web address in Settings first. WhatsApp sends messages from shops to it.'}
          action={isAdmin && <Link className="text-xs font-semibold text-[var(--accent-text)] hover:underline" to="/whatsapp-connect?tab=settings">Open the WhatsApp settings</Link>}
        />}
        {wb?.tunnelUsed && <Card
          title="ngrok Tunnel"
          pill={
            wb?.tunnelRunning
              ? <Pill ok>up (reserved domain)</Pill>
              : wb?.unexpectedTunnelUrl
                ? <Pill ok={false} warn>wrong URL</Pill>
                : <Pill ok={!!d.ngrok?.running} warn={!d.ngrok?.running}>{d.ngrok?.running ? 'up' : 'not running'}</Pill>
          }
          lines={[
            { label: 'Expected URL', value: wb?.expectedPublicUrl || '—' },
            { label: 'Active URL', value: wb?.publicUrl || d.ngrok?.publicUrl || '—' },
            ...(wb?.unexpectedTunnelUrl ? [{ label: 'Warning', value: `A different tunnel is live (${wb.unexpectedTunnelUrl}). Meta points at the reserved domain, so inbound messages will not arrive.` }] : []),
            { label: 'Local webhook :5174', value: wb ? (wb.localWebhookRunning ? 'listening' : 'stopped') : '—' },
            { label: 'BI service', value: wb ? (wb.serviceRunning === null ? 'not a service' : wb.serviceRunning ? 'running' : 'stopped') : '—' },
            { label: 'Note', value: 'carries only the Meta webhook; the guarded host 404s everything else' },
          ]}
          action={isAdmin && wb && !wb.tunnelRunning && (
            <button className="btn-outline text-xs" disabled={busy !== null} onClick={() => run('wa', () => whatsappRepo.startBridge())}>{busy === 'wa' ? 'Starting…' : 'Start WhatsApp bridge'}</button>
          )}
        />}
      </div>

      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-xs font-semibold text-[var(--text-3)]">Company mirrors ({d.mirrors.length})</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Company</th><th className="px-2 py-2">DB Path</th><th className="px-2 py-2 text-right">Size</th><th className="px-2 py-2">Last Modified</th>
            </tr></thead>
            <tbody>
              {d.mirrors.map((m) => (
                <tr key={m.company} className="border-b border-[var(--border)] last:border-0">
                  <td className="px-3 py-1.5 font-medium">{m.company}</td>
                  <td className="px-2 py-1.5 text-xs text-[var(--text-4)]">{m.dbPath}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{m.sizeMb} MB</td>
                  <td className="px-2 py-1.5 text-xs">{new Date(m.modifiedAt).toLocaleString('en-IN')}</td>
                </tr>
              ))}
              {d.mirrors.length === 0 && <tr><td colSpan={4} className="px-3 py-4 text-center text-sm text-[var(--text-4)]">No company mirrors found under {d.syncDataDir || 'the sync data dir'} — run a sync from System &amp; Startup.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
