import React, { useEffect, useState } from 'react';
import { authImageUrl } from '../../data/repositories/chatRepo';

/** Opens a file that needs the sign-in: it is fetched first, a plain link would be refused. */
export function ChatPhotoLink({ url, label = '📷 photo', className = '', name, failed = 'Could not load the photo.' }: { url: string; label?: React.ReactNode; className?: string; name?: string; failed?: string }) {
  const [err, setErr] = useState('');
  const open = () => {
    setErr('');
    // Pictures and PDFs open in a tab, any other file is saved under its own name.
    const save = !!name && !/\.(pdf|png|jpe?g|webp|gif)$/i.test(name);
    const w = save ? null : window.open('', '_blank');
    authImageUrl(url).then((s) => {
      if (save) { const a = document.createElement('a'); a.href = s; a.download = name!; document.body.appendChild(a); a.click(); a.remove(); }
      else if (w) w.location.href = s; else window.location.href = s;
    }).catch(() => { if (w) w.close(); setErr(failed); });
  };
  return <span><button type="button" className={className} onClick={open}>{label}</button>{err && <span className="ml-1 text-[var(--bad)]">{err}</span>}</span>;
}

export function ChatImage({ url, name, className = '' }: { url: string; name?: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setSrc(null); setFailed(false);
    authImageUrl(url).then((s) => { if (alive) setSrc(s); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [url]);
  if (failed) return <div className="mb-1 rounded border border-dashed border-current/30 px-2 py-3 text-xs opacity-80">📷 {name || 'Photo'} could not be loaded. Pull to refresh, or sign in again.</div>;
  if (!src) return <div className="mb-1 grid h-24 w-40 place-items-center rounded bg-black/5 text-xs opacity-70">Loading photo…</div>;
  return (
    <a href={src} target="_blank" rel="noreferrer" title={name ? `Open ${name}` : 'Open photo'}>
      <img src={src} alt={name || 'Photo'} className={className} />
    </a>
  );
}
