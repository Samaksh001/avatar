import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../app/useAuth';
import DownloadSyncCard from './avatarSync/DownloadSyncCard';
import { AppMark, AppName } from '../components/brand/AppMark';
import { companyRepo } from '../data/repositories/companyRepo';
import { IconDB, IconRefresh } from '../components/ui/Icons';

const READY_PAGES: [string, string][] = [
  ['/company-settings', 'Company settings'], ['/team', 'People'], ['/settings', 'Settings'], ['/avatar-sync', 'System & Startup'],
  ['/health', 'System Health'], ['/whatsapp-connect', 'WhatsApp Connect'], ['/online-payments', 'Online payments'],
];

export function SetupScreen({ onRetry }: { onRetry: () => void }) {
  const [path, setPath] = useState('');
  // Start with the folder in use now, so Connect never swaps a right folder for another one.
  useEffect(() => { companyRepo.settings().then((s: any) => setPath((now) => now || s?.dataPath || '')).catch(() => {}); }, []);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [making, setMaking] = useState(false);
  const openSample = () => {
    setMaking(true); setMsg(null);
    companyRepo.sample(true).then(onRetry).catch((e) => setMsg(String(e.message || e))).finally(() => setMaking(false));
  };

  const save = () => {
    setSaving(true); setMsg(null);
    companyRepo.saveSettings({ dataPath: path })
      .catch((e) => { if (e?.status === 409 && window.confirm(e.message)) return companyRepo.saveSettings({ dataPath: path, confirmDataPath: true }); throw e; })
      .then(() => companyRepo.list())
      .then((r) => { setSaving(false); if (r.ok && r.companies.length) onRetry(); else setMsg(r.error || 'There are no company books in this folder yet. Run the first sync, then press Connect again.'); })
      .catch((e) => { setSaving(false); setMsg(String(e.message || e)); });
  };

  return (
    <div className="grid min-h-screen place-items-center bg-[var(--bg)] p-6">
      <div className="card w-full max-w-xl p-8">
        <div className="mb-4 flex items-center gap-3">
          <AppMark className="h-11 w-11 rounded-xl text-lg" />
          <div>
            <h1 className="text-lg font-bold text-[var(--text)]">Now bring in your Tally data</h1>
            <p className="text-sm text-[var(--text-4)]"><AppName /> has no company books yet</p>
          </div>
        </div>

        <ol className="mb-4 list-decimal space-y-1.5 pl-5 text-sm text-[var(--text-2)]">
          <li>On the PC that has Tally, open TallyPrime with your company.</li>
          <li>In Tally press F1, then Settings, Connectivity, and let it act as Both on port 9000.</li>
          <li>Open Avatar Sync on that PC, pick your company and run one full sync.</li>
          <li>Come back here and press Connect.</li>
        </ol>
        <div className="mb-4"><DownloadSyncCard /></div>

        <label className="label">Folder where the sync keeps the books</label>
        <div className="mt-1 flex items-center gap-2">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-3)] text-[var(--text-3)]"><IconDB width={16} height={16} /></span>
          <input className="input flex-1 font-mono text-xs" value={path} onChange={(e) => setPath(e.target.value)} />
        </div>
        {msg && <p className="mt-2 text-sm text-red-500">{msg}</p>}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button className="btn-primary" onClick={save} disabled={saving || !path.trim()}>{saving ? 'Checking…' : 'Connect'}</button>
          <button className="btn-outline" onClick={onRetry}><IconRefresh width={15} height={15} /> Retry</button>
          <button className="btn-ghost ml-auto" onClick={openSample} disabled={making}>{making ? 'Making the sample books…' : 'Look round with SAMPLE books →'}</button>
        </div>
        <p className="mt-3 text-xs text-[var(--text-4)]">The sample is two made-up companies with bills, stock and payments. It takes about a minute to make, sits in its own folder away from your real books, and you can leave it at any time.</p>

        <div className="mt-6 border-t border-[var(--border)] pt-4">
          <p className="text-sm font-semibold text-[var(--text)]">You can do these before the books come</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {READY_PAGES.map(([to, label]) => <Link key={to} to={to} className="btn-outline text-sm">{label}</Link>)}
          </div>
          <button className="btn-ghost mt-3 text-sm" onClick={() => void useAuth.getState().logout()}>Sign out</button>
        </div>
      </div>
    </div>
  );
}
