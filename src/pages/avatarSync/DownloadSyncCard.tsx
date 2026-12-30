import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { useAuth } from '../../app/useAuth';
import { getToken } from '../../data/repositories/iamRepo';


interface Release {
  version: string;
  filename: string;
  sha256: string;
  sizeBytes: number;
  buildDate: string;
  platform: string;
  notes: string;
}

const mb = (bytes: number) => `${Math.round(bytes / 1048576)} MB`;

export default function DownloadSyncCard() {
  const { firm } = useApp();
  const isAdmin = useAuth((s) => s.user?.role === 'Admin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data, loading } = useAsync(async () => {
    if (!isAdmin) return null; // only an Admin may download it
    const token = getToken();
    const res = await fetch(`/api/native/sync-client/latest?firm=${encodeURIComponent(firm)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('Could not check for a published build');
    return (await res.json()).release as Release;
  }, [firm, isAdmin]);

  const download = async () => {
    setBusy(true); setError(null);
    try {
      const token = getToken();
      const res = await fetch(`/api/native/sync-client/download?firm=${encodeURIComponent(firm)}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) throw new Error(`The download was refused (${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = data?.filename || 'Avatar-Sync.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(e?.message || 'The download did not finish');
    } finally { setBusy(false); }
  };

  if (loading) return null;
  if (!data) {
    return (
      <div className="card p-4 text-sm" style={{ color: 'var(--text-3)' }}>
        <span className="font-semibold" style={{ color: 'var(--text-2)' }}>Avatar Sync</span> brings your Tally books into this app. It is a separate small program{isAdmin ? ', and it is not inside this copy.' : '.'}{' '}
        {isAdmin ? 'Ask the person who set the app up for' : 'Ask an Admin for'} the “Avatar Sync” folder, and copy it to the PC that has Tally.
      </div>
    );
  }

  return (
    <div className="card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Get Avatar Sync</h3>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-3)' }}>
            Install this on the PC that runs Tally. Unzip it anywhere and run “Start Avatar Sync” — there is nothing to install.
            Sign in, pick the company, and run one full sync; after that it keeps itself up to date on its own.
          </p>
          <p className="mt-2 text-xs" style={{ color: 'var(--text-4)' }}>
            Version {data.version} · {data.buildDate} · {data.platform} · {mb(data.sizeBytes)}
          </p>
          <p className="mt-0.5 break-all text-[11px]" style={{ color: 'var(--text-4)' }}>
            SHA-256 {data.sha256}
          </p>
        </div>
        <button className="btn-primary shrink-0" onClick={download} disabled={busy}>
          {busy ? 'Downloading…' : `Download (${mb(data.sizeBytes)})`}
        </button>
      </div>
      {error && (
        <p className="mt-3 rounded-[var(--r-md)] px-3 py-2 text-sm"
          style={{ background: 'var(--bad-bg)', color: 'var(--bad)' }}>{error}</p>
      )}
    </div>
  );
}
