import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useFirmOptions } from '../../app/firmScope';
import { useAuth } from '../../app/useAuth';
import { companyRepo } from '../../services';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import type { PublicUrlTestResult } from '../../types/accountConfirmation';
import { adapters } from '../../config/dataSource';
import { PageHeader } from '../../components/filters/Filters';
import { PRESET_LABELS, RangePreset } from '../../utils/dateRanges';
import { IconDB, IconRefresh } from '../../components/ui/Icons';
import { getToken } from '../../data/repositories/iamRepo';

const PRESETS: RangePreset[] = ['today', 'thisWeek', 'thisMonth', 'thisQuarter', 'thisFY', 'lastFY', 'all'];

export default function SettingsPage() {
  const { companies, firm, setFirm, dataPath, preset, setPreset, theme, setTheme, refresh } = useApp();
  const firmChoices = useFirmOptions();
  const { isCloud, user, permissions } = useAuth();
  const owner = user?.role === 'Admin' || !!permissions?.changeSettings;
  const [path, setPath] = useState(dataPath);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => setPath(dataPath), [dataPath]);

  const savePath = () => {
    setSaving(true); setMsg(null);
    companyRepo.saveSettings({ dataPath: path })
      .catch((e) => { if (e?.status === 409 && window.confirm(e.message)) return companyRepo.saveSettings({ dataPath: path, confirmDataPath: true }); throw e; })
      .then(() => companyRepo.list())
      .then((r) => { setSaving(false); setMsg(r.ok && r.companies.length ? `Connected — found ${r.companies.length} compan${r.companies.length === 1 ? 'y' : 'ies'}.` : (r.error || 'No databases found.')); refresh(); })
      .catch((e) => { setSaving(false); setMsg(String(e.message || e)); });
  };

  const [publicUrl, setPublicUrl] = useState('');
  const [publicUrlSaving, setPublicUrlSaving] = useState(false);
  const [publicUrlMsg, setPublicUrlMsg] = useState<string | null>(null);
  const [publicUrlTesting, setPublicUrlTesting] = useState(false);
  const [publicUrlTest, setPublicUrlTest] = useState<PublicUrlTestResult | null>(null);
  useEffect(() => { if (!isCloud && owner) companyRepo.settings().then((s: any) => setPublicUrl(s?.publicAppUrl || '')).catch(() => {}); }, [isCloud, owner]);
  const savePublicUrl = () => {
    setPublicUrlSaving(true); setPublicUrlMsg(null); setPublicUrlTest(null);
    companyRepo.saveSettings({ publicAppUrl: publicUrl.trim() })
      .then((s: any) => { setPublicUrlSaving(false); setPublicUrlMsg(s?.publicAppUrl ? 'Saved. Links sent to shops now use this address.' : 'Cleared. Links to shops cannot be made until you save an address.'); })
      .catch((e) => { setPublicUrlSaving(false); setPublicUrlMsg(String(e.message || e)); });
  };
  const testPublicUrl = () => {
    setPublicUrlTesting(true); setPublicUrlTest(null);
    accountConfirmationRepo.testPublicAppUrl(publicUrl.trim())
      .then(setPublicUrlTest)
      .catch((e) => setPublicUrlTest({ ok: false, error: String(e.message || e) }))
      .finally(() => setPublicUrlTesting(false));
  };

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader title="Settings" subtitle={owner ? 'Data source, company, financial year and appearance' : 'Company, date range and appearance'} />

      {user?.role === 'Admin' && !isCloud && (
        <Card title="Company settings" desc="Name, logo, colour, firms, own brand, Tally names, rules, menus and words.">
          <Link to="/company-settings" className="btn-outline inline-flex">Open company settings</Link>
        </Card>
      )}
      {owner && !isCloud && (
        <Card title="Data folder" desc="The folder where Avatar Sync keeps your company books.">
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-3)] text-[var(--text-3)]"><IconDB width={16} height={16} /></span>
            <input className="input flex-1 font-mono text-xs" value={path} onChange={(e) => setPath(e.target.value)} />
            <button className="btn-primary" onClick={savePath} disabled={saving}>{saving ? 'Saving…' : 'Save & connect'}</button>
          </div>
          {msg && <p className="mt-2 text-sm text-[var(--text-3)]">{msg}</p>}
        </Card>
      )}

      {owner && <Card title="Public web address" desc="The web address people use to open this app from outside, starting with https://. It is used in every link sent to shops, in WhatsApp messages and as the WhatsApp webhook address.">
        {isCloud ? (
          <p className="text-sm text-[var(--text-3)]">This cloud session already has a real public address (the one in your browser's URL bar) — there's nothing to configure here. This setting only applies to a local install using a tunnel.</p>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <input className="input flex-1 font-mono text-xs" placeholder="https://app.your-company.in" value={publicUrl} onChange={(e) => setPublicUrl(e.target.value)} />
              <button className="btn-primary" onClick={savePublicUrl} disabled={publicUrlSaving}>{publicUrlSaving ? 'Saving…' : 'Save'}</button>
              <button className="btn-outline" onClick={testPublicUrl} disabled={publicUrlTesting || !publicUrl.trim()}>{publicUrlTesting ? 'Testing…' : 'Test'}</button>
            </div>
            {publicUrlMsg && <p className="mt-2 text-sm text-[var(--text-3)]">{publicUrlMsg}</p>}
            {publicUrlTest && (
              <div className="mt-2 space-y-1 rounded-lg border border-[var(--border)] p-2 text-xs">
                {publicUrlTest.validation?.errors?.map((e) => <p key={e} className="text-red-600 dark:text-red-400">✕ {e}</p>)}
                {publicUrlTest.validation?.warnings?.map((w) => <p key={w} className="text-amber-600 dark:text-amber-400">⚠ {w}</p>)}
                {publicUrlTest.checks && (
                  <>
                    <p className={publicUrlTest.checks.root.reachable ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                      {publicUrlTest.checks.root.reachable ? '✓' : '✕'} Base address {publicUrlTest.checks.root.reachable ? `reachable (HTTP ${publicUrlTest.checks.root.status})` : `unreachable — ${publicUrlTest.checks.root.error}`}
                    </p>
                    <p className={publicUrlTest.checks.confirmPage.reachable ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                      {publicUrlTest.checks.confirmPage.reachable ? '✓' : '✕'} /confirm-account {publicUrlTest.checks.confirmPage.reachable ? `reachable (HTTP ${publicUrlTest.checks.confirmPage.status})` : `unreachable — ${publicUrlTest.checks.confirmPage.error}`}
                    </p>
                    <p className={publicUrlTest.checks.api.reachable ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                      {publicUrlTest.checks.api.reachable ? '✓' : '✕'} API {publicUrlTest.checks.api.reachable ? `reachable (HTTP ${publicUrlTest.checks.api.status})` : `unreachable — ${publicUrlTest.checks.api.error}`}
                    </p>
                  </>
                )}
                {publicUrlTest.previewLink && <p className="text-[var(--text-3)]">Example confirmation link shape: <span className="font-mono">{publicUrlTest.previewLink}</span></p>}
                {!publicUrlTest.checks && !publicUrlTest.validation?.errors?.length && publicUrlTest.error && <p className="text-red-600 dark:text-red-400">{publicUrlTest.error}</p>}
              </div>
            )}
          </>
        )}
      </Card>}

      {owner && !isCloud && <PhoneAppsCard />}

      {owner && !isCloud && <LetterheadCard />}

      {firmChoices.length > 1 && <Card title="Active company" desc="Choose a single firm or combined reporting across all firms.">
        <select className="input w-full" value={firm} onChange={(e) => setFirm(e.target.value)}>
          {firmChoices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </select>
      </Card>}

      <Card title="Default date range" desc="Applied when the app opens.">
        <select className="input w-full" value={preset} onChange={(e) => setPreset(e.target.value as RangePreset)}>
          {PRESETS.map((p) => <option key={p} value={p}>{PRESET_LABELS[p]}</option>)}
        </select>
      </Card>

      <Card title="Appearance" desc="Light or dark theme.">
        <div className="flex gap-2">
          {(['light', 'dark'] as const).map((t) => (
            <button key={t} onClick={() => setTheme(t)} className={`btn-outline flex-1 justify-center capitalize ${theme === t ? 'border-[var(--accent-border)] text-[var(--accent-text)]' : ''}`}>{t}</button>
          ))}
        </div>
      </Card>

      {owner && <Card title="Data source adapter" desc="Active data source. SQLite/Supabase adapters are reserved for future phases.">
        <div className="space-y-1.5 text-sm">
          {Object.values(adapters).map((a) => (
            <div key={a.id} className="flex items-center justify-between rounded-lg border border-[var(--border)] px-3 py-2">
              <span>{a.label}</span>
              <span className="chip bg-[var(--surface-3)] text-[var(--text-3)]">{a.id}</span>
            </div>
          ))}
          <p className="pt-1 text-xs text-[var(--text-4)]">Future: <code>sqliteAdapter</code>, <code>supabaseAdapter</code> (placeholders present in code).</p>
        </div>
      </Card>}

      <button className="btn-outline" onClick={refresh}><IconRefresh width={15} height={15} /> Clear cache & refresh data</button>
    </div>
  );
}

function PhoneAppsCard() {
  const [on, setOn] = useState<boolean | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { companyRepo.settings().then((s: any) => setOn(s?.nativePhoneApiEnabled === true)).catch((e) => setMsg(String(e.message || e))); }, []);
  const change = (next: boolean) => {
    setBusy(true); setMsg('');
    companyRepo.saveSettings({ nativePhoneApiEnabled: next })
      .then((s: any) => { setOn(s?.nativePhoneApiEnabled === true); setMsg(next ? 'Phone apps are on.' : 'Phone apps are off. Nobody can sign in to them now.'); })
      .catch((e) => setMsg(String(e.message || e)))
      .finally(() => setBusy(false));
  };
  return (
    <Card title="Phone apps" desc="Lets your staff sign in to the Replacement and Service apps (open /rep in a browser). Give each person a phone app role on the People page.">
      <label className="flex items-center gap-3 text-sm">
        <input type="checkbox" className="h-5 w-5" checked={on === true} disabled={on === null || busy} onChange={(e) => change(e.target.checked)} />
        <span>{on === null ? 'Loading…' : on ? 'On' : 'Off'}</span>
      </label>
      {msg && <p className="mt-2 text-sm text-[var(--text-3)]">{msg}</p>}
    </Card>
  );
}

type Letterhead = { gstin: string; companies: string[]; phone: string; mobile: string; email: string; upi?: string; payee?: string; bankName?: string; account?: string; ifsc?: string; whatsapp?: string };
type LetterheadField = 'phone' | 'mobile' | 'email' | 'upi' | 'payee' | 'bankName' | 'account' | 'ifsc' | 'whatsapp';
const PAY_INPUTS: { field: LetterheadField; label: string; placeholder: string; mode?: 'tel' | 'numeric' | 'email' }[] = [
  { field: 'upi', label: 'UPI ID', placeholder: 'name@bank', mode: 'email' },
  { field: 'payee', label: 'Name on the account', placeholder: 'As the bank shows it' },
  { field: 'bankName', label: 'Bank', placeholder: 'e.g. State Bank of India' },
  { field: 'account', label: 'Account number', placeholder: 'Digits only', mode: 'numeric' },
  { field: 'ifsc', label: 'IFSC', placeholder: 'e.g. SBIN0001234' },
  { field: 'whatsapp', label: 'Office WhatsApp for shop orders', placeholder: '10-digit mobile', mode: 'tel' },
];

function LetterheadCard() {
  const [rows, setRows] = useState<Letterhead[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const headers = () => { const t = getToken(); return { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }; };
  useEffect(() => {
    fetch('/api/invoice-letterheads', { headers: headers() })
      .then(async (r) => { const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b.error || String(r.status)); setRows(b.rows || []); })
      .catch((e) => setError(String(e.message || e)));
  }, []);
  const change = (gstin: string, field: LetterheadField, value: string) => {
    setSaved(null);
    setRows((list) => (list || []).map((r) => (r.gstin === gstin ? { ...r, [field]: value } : r)));
  };
  const save = (row: Letterhead) => {
    setBusy(row.gstin); setSaved(null); setError(null);
    fetch('/api/invoice-letterheads', { method: 'POST', headers: headers(), body: JSON.stringify(row) })
      .then(async (r) => { const b = await r.json().catch(() => ({})); if (!r.ok || b.ok === false) throw new Error(b.error || String(r.status)); setSaved(row.gstin); })
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setBusy(null));
  };
  if (error && !rows) return null; 
  return (
    <Card title="Invoice letterhead" desc="Phone, mobile and email printed at the top of each business's Tax Invoice PDF. The name, address and GSTIN come from Tally.">
      {!rows && <p className="text-sm text-[var(--text-4)]">Reading the businesses from the synced bills…</p>}
      {rows && rows.length === 0 && <p className="text-sm text-[var(--text-4)]">No synced sales bill carries a GSTIN yet.</p>}
      <div className="space-y-4">
        {(rows || []).map((row) => (
          <div key={row.gstin} className="rounded-lg border border-[var(--border)] p-3">
            <p className="text-sm font-medium text-[var(--text)]">{row.companies.join(' · ')}</p>
            <p className="mb-2 font-mono text-xs text-[var(--text-4)]">GSTIN {row.gstin}</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {(['phone', 'mobile', 'email'] as const).map((field) => (
                <label key={field} className="text-xs text-[var(--text-3)]">
                  <span className="capitalize">{field}</span>
                  <input className="input mt-1 w-full" value={row[field] || ''} onChange={(e) => change(row.gstin, field, e.target.value)}
                    placeholder={field === 'email' ? 'name@example.com' : 'Printed as typed'} inputMode={field === 'email' ? 'email' : 'tel'} />
                </label>
              ))}
            </div>
            <p className="mb-1 mt-3 text-xs font-medium text-[var(--text-2)]">How shops pay you (shown in the shop app; leave empty to show the office phone)</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {PAY_INPUTS.map(({ field, label, placeholder, mode }) => (
                <label key={field} className="text-xs text-[var(--text-3)]">
                  <span>{label}</span>
                  <input className="input mt-1 w-full" value={row[field] || ''} onChange={(e) => change(row.gstin, field, e.target.value)} placeholder={placeholder} inputMode={mode} />
                </label>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-3">
              <button className="btn-primary" disabled={busy === row.gstin} onClick={() => save(row)}>{busy === row.gstin ? 'Saving…' : 'Save letterhead'}</button>
              {saved === row.gstin && <span className="text-xs text-green-600 dark:text-green-400">Saved. The next invoice PDF and the shop app use this.</span>}
            </div>
          </div>
        ))}
      </div>
      {error && rows && <p className="mt-2 text-xs text-red-600 dark:text-red-400">Not saved: {error}</p>}
    </Card>
  );
}

function Card({ title, desc, children }: { title: string; desc: string; children: React.ReactNode }) {
  return (
    <div className="card p-5">
      <h3 className="font-semibold text-[var(--text)]">{title}</h3>
      <p className="mb-3 text-sm text-[var(--text-4)]">{desc}</p>
      {children}
    </div>
  );
}
