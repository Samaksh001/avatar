import React, { useState } from 'react';
import { COMBINED, useNamedFirmOptions, useNamedFirmScope } from '../../app/firmScope';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import type { Campaign, CampaignFilter, CampaignPreview, LaunchResult, ReminderRunResult, AccountConfirmationSettings } from '../../types/accountConfirmation';

const inr = (n?: number | null) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);
const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

export default function CampaignsPage() {
  const [selectedFirm, setSelectedFirm] = useState('__combined__');
  const firmChoices = useNamedFirmOptions();
  const firm = useNamedFirmScope(selectedFirm);
  const realFirms = firmChoices.filter((c) => c.key !== COMBINED).map((c) => c.key);
  const { data, loading, error, reload } = useAsync(() => accountConfirmationRepo.campaigns(firm), [firm]);
  const [showNew, setShowNew] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [globalReminderResult, setGlobalReminderResult] = useState<ReminderRunResult | null>(null);
  const [runningGlobal, setRunningGlobal] = useState(false);

  const runGlobalReminders = async () => {
    if (firm === '__combined__') { setGlobalReminderResult({ ok: false, error: 'Pick one firm above before running reminders — this action runs against a single firm at a time.' } as ReminderRunResult); return; }
    setRunningGlobal(true); setGlobalReminderResult(null);
    try { setGlobalReminderResult(await accountConfirmationRepo.runAllReminders(firm)); }
    finally { setRunningGlobal(false); }
  };

  return (
    <div className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[var(--text)]">Account Confirmation — Campaigns</h1>
          <p className="text-sm text-[var(--text-4)]">Bulk-invite matching retailers to confirm their statement, then chase the ones who haven't responded. Every send is staff-triggered — nothing here runs on a timer.</p>
        </div>
        <div className="flex items-center gap-2">
          <select className="input text-xs" value={firm} onChange={(e) => setSelectedFirm(e.target.value)}>
            {firmChoices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
          <button className="btn-outline text-xs" onClick={() => setShowSettings((s) => !s)}>{showSettings ? 'Hide settings' : 'Delivery settings'}</button>
          <button className="btn-outline text-xs" disabled={runningGlobal} onClick={runGlobalReminders}>{runningGlobal ? 'Running…' : 'Run reminders now (all)'}</button>
          <button className="btn-primary text-xs" onClick={() => setShowNew((s) => !s)}>{showNew ? 'Cancel' : '+ New campaign'}</button>
        </div>
      </div>

      {globalReminderResult && <ReminderResultBanner result={globalReminderResult} onDismiss={() => setGlobalReminderResult(null)} />}
      {showSettings && <DeliverySettingsPanel onClose={() => setShowSettings(false)} />}
      {showNew && <NewCampaignForm realFirms={realFirms} defaultFirm={firm !== '__combined__' ? firm : realFirms[0]} onCreated={() => { setShowNew(false); reload(); }} />}

      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <>
          <p className="mb-3 text-sm text-[var(--text-3)]">{data.rows.length} campaign{data.rows.length === 1 ? '' : 's'}</p>
          {data.rows.length === 0 && <p className="card p-6 text-center text-sm text-[var(--text-4)]">No campaigns yet. Create one to invite a batch of retailers at once.</p>}
          <div className="space-y-2">
            {data.rows.map((c) => (
              <CampaignRow key={c.id} campaign={c} expanded={expandedId === c.id} onToggle={() => setExpandedId(expandedId === c.id ? null : c.id)} onChanged={reload} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ReminderResultBanner({ result, onDismiss }: { result: ReminderRunResult; onDismiss: () => void }) {
  if (!result.ok) return (
    <div className="card mb-3 border-red-300 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
      {result.error || 'Could not run reminders.'} <button className="ml-2 underline" onClick={onDismiss}>Dismiss</button>
    </div>
  );
  return (
    <div className="card mb-3 p-3 text-xs">
      <div className="flex items-center justify-between">
        <p><strong>{result.reminded}</strong> reminded · <strong>{result.expired}</strong> expired · <strong>{result.notDue}</strong> not yet due · <strong>{result.skippedOrFailed}</strong> skipped/failed (of {result.total} open)</p>
        <button className="text-[var(--text-4)] underline" onClick={onDismiss}>Dismiss</button>
      </div>
      {!result.autoSendWasEnabled && <p className="mt-1 text-[var(--text-4)]">WhatsApp auto-send is off — reminders were logged as ready-for-manual-send; staff must relay the link.</p>}
    </div>
  );
}

function DeliverySettingsPanel({ onClose }: { onClose: () => void }) {
  const { data, loading, error, reload } = useAsync(() => accountConfirmationRepo.settings(), []);
  const [saving, setSaving] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; channel: string; status: string; testCode: string | null; error?: string } | null>(null);

  const toggle = async (key: 'otp_whatsapp_enabled' | 'campaign_whatsapp_enabled', value: boolean) => {
    if (!data) return;
    setSaving(true);
    try { await accountConfirmationRepo.saveSettings({ ...(data as AccountConfirmationSettings), [key]: value ? 1 : 0 }); reload(); }
    finally { setSaving(false); }
  };

  const runProviderTest = async () => {
    if (!testPhone.trim()) return;
    setTesting(true); setTestResult(null);
    try { setTestResult(await accountConfirmationRepo.testOtpProvider(testPhone.trim())); }
    catch (e: any) { setTestResult({ ok: false, channel: 'error', status: 'error', testCode: null, error: String(e.message || e) }); }
    finally { setTesting(false); }
  };

  return (
    <div className="card mb-4 p-4">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-sm font-semibold">Delivery settings</p>
        <button className="text-xs text-[var(--text-4)] underline" onClick={onClose}>Close</button>
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="space-y-3 text-xs">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={!!data.otp_whatsapp_enabled} disabled={saving} onChange={(e) => toggle('otp_whatsapp_enabled', e.target.checked)} />
            <span><strong>Send OTP codes over WhatsApp.</strong> Off by default — a retailer verifying their phone gets the code relayed manually by staff until this is on.</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={!!data.campaign_whatsapp_enabled} disabled={saving} onChange={(e) => toggle('campaign_whatsapp_enabled', e.target.checked)} />
            <span><strong>Send campaign invitations &amp; reminders over WhatsApp.</strong> A separate opt-in from OTP — this is the one that sends real messages to every matching retailer when you launch a campaign. Off by default; while off, campaigns still run end-to-end but every link is logged as "ready for manual send" for staff to copy out.</span>
          </label>
          <p className="text-[var(--text-4)]">Real WhatsApp send also requires <code>AVATAR_PUBLIC_APP_URL</code> to be configured on the server (a real https origin retailers' phones can reach) — without it, sends are refused even with this on, so a broken localhost link is never texted to a customer.</p>

          <div className="mt-3 border-t border-[var(--border)] pt-3">
            <p className="mb-1 font-semibold">Test OTP delivery</p>
            <p className="mb-2 text-[var(--text-4)]">Sends a real test code through the exact path production OTPs use (SMS if ever configured, else WhatsApp if the toggle above is on and configured, else manual-relay) — nothing is recorded against any real retailer or session.</p>
            <div className="flex items-center gap-2">
              <input className="input flex-1 text-xs" placeholder="Phone to test, e.g. 9876543210" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} />
              <button className="btn-outline text-xs" onClick={runProviderTest} disabled={testing || !testPhone.trim()}>{testing ? 'Testing…' : 'Send test'}</button>
            </div>
            {testResult && (
              <p className={`mt-2 ${testResult.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                {testResult.error ? `Failed: ${testResult.error}` :
                  testResult.channel === 'manual'
                    ? `No automatic channel is configured/enabled — code would be manually relayed by staff. Test code: ${testResult.testCode}`
                    : `Sent via ${testResult.channel} (status: ${testResult.status}).`}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function NewCampaignForm({ realFirms, defaultFirm, onCreated }: { realFirms: string[]; defaultFirm?: string; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [firm, setFirm] = useState(defaultFirm || realFirms[0] || '');
  const [cutoffDate, setCutoffDate] = useState(todayYmd());
  const [minOutstanding, setMinOutstanding] = useState('0');
  const [salesman, setSalesman] = useState('');
  const [activity, setActivity] = useState<'' | 'active' | 'inactive'>('active');
  const [channel, setChannel] = useState<'whatsapp' | 'manual'>('whatsapp');
  const [reminderDays, setReminderDays] = useState('3,7,14');
  const [owner, setOwner] = useState('');
  const [preview, setPreview] = useState<CampaignPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const filter = (): CampaignFilter => {
    const f: CampaignFilter = {};
    const mo = Number(minOutstanding);
    if (mo > 0) f.minOutstanding = mo;
    if (salesman.trim()) f.salesman = salesman.trim();
    if (activity) f.activity = activity;
    return f;
  };

  const runPreview = async () => {
    if (!firm) { setErr('Choose a firm.'); return; }
    setBusy(true); setErr(null); setPreview(null);
    try {
      const res = await accountConfirmationRepo.previewCampaign(firm, filter());
      if (!res.ok) { setErr(res.error || 'Preview failed.'); return; }
      setPreview(res);
    } finally { setBusy(false); }
  };

  const create = async () => {
    if (!name.trim()) { setErr('A campaign name is required.'); return; }
    if (!firm) { setErr('Choose a firm.'); return; }
    setBusy(true); setErr(null);
    try {
      const schedule = reminderDays.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n) && n > 0);
      const res = await accountConfirmationRepo.createCampaign({ name: name.trim(), firm, cutoffDate, filter: filter(), channel, reminderSchedule: schedule, owner: owner.trim() || undefined });
      if (!res.ok) { setErr(res.error || 'Could not create campaign.'); return; }
      onCreated();
    } finally { setBusy(false); }
  };

  return (
    <div className="card mb-4 space-y-3 p-4">
      <p className="text-sm font-semibold">New Campaign</p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <label className="text-xs text-[var(--text-3)]">Name
          <input className="input mt-1 block w-full text-xs" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. July outstanding confirmation" />
        </label>
        <label className="text-xs text-[var(--text-3)]">Firm
          <select className="input mt-1 block w-full text-xs" value={firm} onChange={(e) => setFirm(e.target.value)}>
            {realFirms.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
        <label className="text-xs text-[var(--text-3)]">Statement cutoff (YYYYMMDD)
          <input className="input mt-1 block w-full text-xs" value={cutoffDate} onChange={(e) => setCutoffDate(e.target.value)} />
        </label>
        <label className="text-xs text-[var(--text-3)]">Owner (optional)
          <input className="input mt-1 block w-full text-xs" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="e.g. Accounts team" />
        </label>
        <label className="text-xs text-[var(--text-3)]">Min outstanding (₹)
          <input className="input mt-1 block w-full text-xs" type="number" value={minOutstanding} onChange={(e) => setMinOutstanding(e.target.value)} />
        </label>
        <label className="text-xs text-[var(--text-3)]">Salesman (optional)
          <input className="input mt-1 block w-full text-xs" value={salesman} onChange={(e) => setSalesman(e.target.value)} placeholder="e.g. RAVI" />
        </label>
        <label className="text-xs text-[var(--text-3)]">Activity
          <select className="input mt-1 block w-full text-xs" value={activity} onChange={(e) => setActivity(e.target.value as any)}>
            <option value="">All</option>
            <option value="active">Active only</option>
            <option value="inactive">Inactive only</option>
          </select>
        </label>
        <label className="text-xs text-[var(--text-3)]">Channel
          <select className="input mt-1 block w-full text-xs" value={channel} onChange={(e) => setChannel(e.target.value as any)}>
            <option value="whatsapp">WhatsApp (falls back to manual if off)</option>
            <option value="manual">Manual only</option>
          </select>
        </label>
        <label className="text-xs text-[var(--text-3)] md:col-span-2">Reminder schedule (days after send, comma-separated)
          <input className="input mt-1 block w-full text-xs" value={reminderDays} onChange={(e) => setReminderDays(e.target.value)} />
        </label>
      </div>

      {err && <p className="text-xs text-red-500">{err}</p>}
      <div className="flex items-center gap-2">
        <button className="btn-outline text-xs" disabled={busy} onClick={runPreview}>{busy ? 'Checking…' : 'Preview matching retailers'}</button>
        <button className="btn-primary text-xs" disabled={busy || !preview} onClick={create}>Create campaign (draft)</button>
        {!preview && <span className="text-xs text-[var(--text-4)]">Preview first — creating doesn't send anything yet, but Launch will use this same filter.</span>}
      </div>

      {preview && (
        <div className="rounded border border-[var(--border)] p-2">
          <p className="mb-1 text-xs font-medium text-[var(--text-3)]">{preview.total} retailer(s) match · {preview.eligible} eligible to invite</p>
          <div className="max-h-48 overflow-y-auto">
            <table className="w-full text-[11px]">
              <thead><tr className="text-left text-[var(--text-4)]"><th className="py-0.5">Retailer</th><th>Outstanding</th><th>Salesman</th><th>Status</th></tr></thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.retailerLedgerName} className="border-t border-[var(--border)]">
                    <td className="py-0.5">{r.retailerLedgerName}</td>
                    <td>{inr(r.outstanding)}</td>
                    <td>{r.salesman || '—'}</td>
                    <td className={r.willSkip ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}>{r.willSkip ? r.skipReason : 'Will invite'}</td>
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

function CampaignRow({ campaign, expanded, onToggle, onChanged }: { campaign: Campaign; expanded: boolean; onToggle: () => void; onChanged: () => void }) {
  const { data, reload: reloadDetail } = useAsync(() => (expanded ? accountConfirmationRepo.campaignDetail(campaign.id) : Promise.resolve(null)), [expanded, campaign.id]);
  const [launching, setLaunching] = useState(false);
  const [launchResult, setLaunchResult] = useState<LaunchResult | null>(null);
  const [reminding, setReminding] = useState(false);
  const [reminderResult, setReminderResult] = useState<ReminderRunResult | null>(null);
  const [confirmLaunch, setConfirmLaunch] = useState(false);

  const doLaunch = async () => {
    setLaunching(true); setLaunchResult(null);
    try {
      const res = await accountConfirmationRepo.launchCampaign(campaign.id);
      setLaunchResult(res);
      setConfirmLaunch(false);
      onChanged(); reloadDetail();
    } finally { setLaunching(false); }
  };
  const doRemind = async () => {
    setReminding(true); setReminderResult(null);
    try { setReminderResult(await accountConfirmationRepo.runCampaignReminders(campaign.id)); reloadDetail(); }
    finally { setReminding(false); }
  };

  const statusTone = campaign.status === 'Draft' ? 'text-[var(--text-4)]' : campaign.status === 'Active' ? 'text-blue-600 dark:text-blue-400' : 'text-emerald-600 dark:text-emerald-400';

  return (
    <div className="rounded-lg border border-[var(--border)] p-3">
      <button className="flex w-full items-center justify-between gap-2 text-left" onClick={onToggle}>
        <div>
          <p className="text-sm font-semibold">{campaign.name} <span className="text-xs font-normal text-[var(--text-4)]">· {campaign.firm}</span></p>
          <p className="text-xs text-[var(--text-4)]">Cutoff {campaign.cutoff_date} · <span className={statusTone}>{campaign.status}</span> · created {new Date(campaign.created_at).toLocaleDateString('en-IN')}</p>
        </div>
        <span className="text-xs text-[var(--text-4)]">{expanded ? '▲' : '▼'}</span>
      </button>

      {expanded && (
        <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-3">
          {!data && <Loading />}
          {data?.ok && (
            <>
              <div className="flex items-center gap-2">
                {campaign.status === 'Draft' && !confirmLaunch && <button className="btn-primary text-xs" onClick={() => setConfirmLaunch(true)}>Launch campaign</button>}
                {confirmLaunch && (
                  <div className="rounded border border-amber-300 bg-amber-50 p-2 text-xs dark:border-amber-900 dark:bg-amber-950/40">
                    <p className="mb-1.5">This generates a real statement and invitation for every matching retailer right now. Continue?</p>
                    <button className="btn-primary mr-2 text-xs" disabled={launching} onClick={doLaunch}>{launching ? 'Launching…' : 'Yes, launch'}</button>
                    <button className="btn-outline text-xs" onClick={() => setConfirmLaunch(false)}>Cancel</button>
                  </div>
                )}
                {campaign.status !== 'Draft' && <button className="btn-outline text-xs" disabled={reminding} onClick={doRemind}>{reminding ? 'Running…' : 'Run reminders for this campaign'}</button>}
              </div>

              {launchResult && (
                launchResult.ok
                  ? <div className="rounded border border-[var(--border)] p-2 text-xs">
                      <strong>{launchResult.sent}</strong> sent · <strong>{launchResult.readyForManualSend}</strong> ready for manual send · <strong>{launchResult.skipped}</strong> skipped · <strong>{launchResult.failed}</strong> failed (of {launchResult.total} matched)
                      {!!launchResult.toRetailerApp && <p className="mt-1">{launchResult.toRetailerApp} went to the shop’s retailer app (free).</p>}
                      {!!launchResult.noRetailerApp?.length && (
                        <p className="mt-1 text-amber-700 dark:text-amber-300">No retailer app login, so staff send the link by hand: {launchResult.noRetailerApp.join(', ')}</p>
                      )}
                      {!launchResult.autoSendWasEnabled && !launchResult.noRetailerApp?.length && <p className="mt-1 text-[var(--text-4)]">WhatsApp auto-send is off — shops without a retailer app login need their link relayed by staff (see Delivery Settings).</p>}
                      {launchResult.campaignStatus === 'Draft' && <p className="mt-1 text-amber-600 dark:text-amber-400">Nobody could be invited, so the campaign stayed in Draft — fix the issue below and launch again.</p>}
                      {!!(launchResult.skipped || launchResult.failed) && !!launchResult.results?.length && (
                        <ul className="mt-2 space-y-0.5 border-t border-[var(--border)] pt-2">
                          {launchResult.results.filter((r) => !r.ok).map((r) => (
                            <li key={r.retailer} className="text-[var(--text-3)]">{r.retailer}: <span className={r.skipped ? '' : 'text-red-500'}>{r.reason}</span></li>
                          ))}
                        </ul>
                      )}
                    </div>
                  : <p className="text-xs text-red-500">{launchResult.error}</p>
              )}
              {reminderResult && (
                reminderResult.ok
                  ? <p className="text-xs text-[var(--text-3)]"><strong>{reminderResult.reminded}</strong> reminded · <strong>{reminderResult.expired}</strong> expired · <strong>{reminderResult.notDue}</strong> not due · <strong>{reminderResult.skippedOrFailed}</strong> skipped/failed</p>
                  : <p className="text-xs text-red-500">{reminderResult.error}</p>
              )}

              <div>
                <p className="mb-1 text-xs font-medium text-[var(--text-3)]">Requests ({data.requests?.length || 0})</p>
                {!data.requests?.length && <p className="text-xs text-[var(--text-4)]">Not launched yet — no requests created.</p>}
                {!!data.requests?.length && (
                  <div className="max-h-64 overflow-y-auto">
                    <table className="w-full text-[11px]">
                      <thead><tr className="text-left text-[var(--text-4)]"><th className="py-0.5">Retailer</th><th>Status</th><th>Sent</th><th>Reminders</th></tr></thead>
                      <tbody>
                        {data.requests.map((r) => (
                          <tr key={r.id} className="border-t border-[var(--border)]">
                            <td className="py-0.5">{r.retailer_ledger_name}</td>
                            <td>{r.status}</td>
                            <td>{r.sent_at ? new Date(r.sent_at).toLocaleDateString('en-IN') : '—'}</td>
                            <td>{r.reminder_count ?? 0}{r.last_reminder_at ? ` (last ${new Date(r.last_reminder_at).toLocaleDateString('en-IN')})` : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
