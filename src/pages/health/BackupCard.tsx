import React, { useEffect, useState } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { systemRepo, type BackupStatus } from '../../data/repositories/systemRepo';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const size = (b: number) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);

/** Back up now, the saved copies, where they are kept and how to bring one back. Admin only. */
export function BackupCard() {
  const [s, setS] = useState<BackupStatus | null>(null);
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const take = (next: BackupStatus) => { setS(next); setFolder(next.folder); };
  useEffect(() => { systemRepo.backups().then(take).catch((e) => setNote(e.message)); }, []);
  const run = async (what: string, fn: () => Promise<string>) => {
    setBusy(what); setNote('');
    try { setNote(await fn()); } catch (e: any) { setNote(e?.message || 'It did not work. Try again.'); } finally { setBusy(''); }
  };
  const download = (name: string) => run(name, async () => {
    const res = await fetch(`/api/system/backups/${encodeURIComponent(name)}/download`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The download did not start.');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return 'Downloaded. Keep it on another disk or in a safe place: it holds all your business data.';
  });
  if (!s) return note ? <div className="card p-4 text-sm text-[var(--bad)]">Backup: {note}</div> : null;
  const newest = s.files[0];
  return (
    <section className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto min-w-0">
          <h2 className="text-sm font-semibold">Backup</h2>
          <p className={`text-sm ${s.late ? 'text-[var(--bad)]' : 'text-[var(--text-3)]'}`}>
            {newest ? `Last backup ${when(newest.at)}, ${size(newest.bytes)}.${s.late ? ' This is late.' : ''}` : 'There is no backup yet. Make one now.'} One is made every night. The newest one of each of the last {s.keep} days is kept.
          </p>
        </div>
        {newest && <button className="btn-outline text-sm" disabled={!!busy} onClick={() => void download(newest.name)}>{busy === newest.name ? 'Downloading…' : 'Download the newest'}</button>}
        <button className="btn-primary text-sm" disabled={!!busy || s.running} onClick={() => void run('now', async () => { take(await systemRepo.backUpNow()); return 'Backup made.'; })}>{busy === 'now' || s.running ? 'Backing up…' : 'Back up now'}</button>
      </div>
      {note && <p className="text-sm text-[var(--text-2)]" role="status">{note}</p>}
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold text-[var(--accent-text)]">All backups, folder and how to restore</summary>
        <div className="mt-3 space-y-4">
          <ul className="divide-y divide-[var(--border)]">
            {s.files.map((f) => (
              <li key={f.name} className="flex items-center gap-3 py-1.5"><span>{when(f.at)}</span><span className="text-xs text-[var(--text-4)]">{size(f.bytes)}</span>
                <button className="btn-ghost ml-auto text-xs" disabled={!!busy} onClick={() => void download(f.name)}>Download</button></li>
            ))}
          </ul>
          <div>
            <label className="label" htmlFor="backup-folder">Folder for the backups</label>
            <div className="mt-1 flex gap-2">
              <input id="backup-folder" className="input flex-1 font-mono text-xs" value={folder} onChange={(e) => setFolder(e.target.value)} />
              <button className="btn-outline text-sm" disabled={!!busy || folder === s.folder} onClick={() => void run('folder', async () => { take(await systemRepo.setBackupFolder(folder)); return 'Folder saved. The next backup goes there.'; })}>Save</button>
            </div>
            <p className="mt-1 text-xs text-[var(--text-4)]">Pick another disk or a pen drive if you can. If this PC breaks, a copy on the same disk is lost too.</p>
          </div>
          <div>
            <h3 className="font-semibold">How to restore</h3>
            <ol className="mt-1 list-decimal space-y-1 pl-5 text-[var(--text-3)]">
              <li>Stop the app on the PC where it runs.</li>
              <li>Unzip the backup file.</li>
              <li>Keep the old data folder: give it another name.</li>
              <li>Put the “data” folder from the backup in its place. If the backup has a “company-books” folder, copy it to this PC too. Then start the app.</li>
              <li>If the app says it has no company books, type the folder where they are now and press Connect. That is “company-books”, or “companies” inside the data folder.</li>
            </ol>
            <p className="mt-1 text-xs text-[var(--text-4)]">The same steps are in the file “HOW TO RESTORE” inside every backup. Saved keys (WhatsApp, AI, payment) are left out for safety, so type them again after a restore on a new PC.</p>
          </div>
        </div>
      </details>
    </section>
  );
}
