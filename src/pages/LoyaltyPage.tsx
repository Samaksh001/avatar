import React, { useCallback, useEffect, useState } from 'react';
import { getToken } from '../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../lib/cloudCsrfHeader';
import { profile } from '../../server/lib/companyProfileCore.mjs';

interface Info { here: boolean; on: boolean; state: 'running' | 'starting' | 'stopped' | 'failed'; error: string; webAddress: string; localAddress: string; configured: boolean; url: string | null }

async function call<T>(path: string, body?: object): Promise<T> {
  const token = getToken();
  const res = await fetch(path, { method: body ? 'POST' : 'GET', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json', ...cloudCsrfHeader() } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j.ok === false) throw new Error(j.error || `Refused (${res.status})`);
  return j as T;
}

const FIRST_STEPS: [string, string][] = [
  ['Choose how sign-in codes are sent', 'Open the loyalty admin, then Sign-in codes. Until you do, shops and electricians cannot sign in.'],
  ['Set points and warranty', 'In Rules and in Products. Your products come from your own books by themselves.'],
  ['Print the labels', 'Codes & labels. One code for each piece. Set the web address above first: it is printed inside every code.'],
  ['Scan each box when it leaves', 'Dispatch scan. Every piece is then tied to its bill and shop.'],
  ['Approve people', 'Shops and electricians join by themselves. They earn after you approve them.'],
];
const WHO: [string, string][] = [
  ['Customer', 'Scans with the phone camera. Sees if the product is genuine and registers the warranty.'],
  ['Shop', 'Collects points on each piece and records replacements.'],
  ['Electrician', 'Collects points on each piece fitted and asks for a gift or a cash-out.'],
  ['You', 'See where each piece went, what was replaced, and which codes look fake.'],
];
const LOOK = {
  running: ['On', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'],
  starting: ['Starting…', 'bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'],
  stopped: ['Off', 'bg-[var(--surface-3)] text-[var(--text-3)]'],
  failed: ['Not working', 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300'],
} as const;
const CARD = 'rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5';
const BTN = 'rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium disabled:opacity-50';
const MAIN = 'rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-[var(--on-accent)] disabled:opacity-50';

export default function LoyaltyPage() {
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [address, setAddress] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const load = useCallback(() => call<Info>('/api/scan/info').then(setInfo).catch((e) => setErr(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  // While it is starting, look again every two seconds.
  useEffect(() => {
    if (info?.state !== 'starting') return;
    const t = setTimeout(() => void load(), 2000);
    return () => clearTimeout(t);
  }, [info, load]);

  const save = async (body: object) => {
    setBusy(true); setErr(''); setSaved(false);
    try { setInfo(await call<Info>('/api/scan/settings', body)); return true; }
    catch (e: any) { setErr(e.message); return false; }
    finally { setBusy(false); }
  };
  const openAdmin = async () => {
    const tab = window.open('', '_blank');
    setBusy(true); setErr('');
    try {
      const { url } = await call<{ url: string }>('/api/scan/open', {});
      if (tab) { tab.opener = null; tab.location.replace(url); } else window.location.assign(url);
    } catch (e: any) { tab?.close(); setErr(e.message); } finally { setBusy(false); }
  };
  const turnOff = () => { if (window.confirm('Switch loyalty off? Codes on your products will not open until you switch it on again. Nothing is deleted.')) void save({ on: false }); };

  const elsewhere = info && !info.here; // it runs on a server of its own, or not at all
  const look = LOOK[elsewhere ? (info.configured ? 'running' : 'stopped') : info?.state || 'starting'];
  const ready = !!info?.configured;
  const typed = address ?? info?.webAddress ?? '';
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">{profile().app.name} loyalty</h1>
        {info && <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${look[1]}`}>{look[0]}</span>}
        <p className="w-full text-sm text-[var(--text-3)]">One QR code on each product: warranty and genuine check for customers, points and rewards for shops and electricians.</p>
      </div>
      {(err || info?.error) && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">{err || info?.error}</div>}

      <div className={CARD}>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={MAIN} disabled={!ready || busy} onClick={() => void openAdmin()}>Open loyalty admin</button>
          <a className={`${BTN} ${ready ? '' : 'pointer-events-none opacity-50'}`} href={info?.url || undefined} target="_blank" rel="noopener noreferrer">See what shops and electricians see</a>
          {info?.here && (info.on
            ? <button type="button" className={`${BTN} sm:ml-auto`} disabled={busy} onClick={turnOff}>Switch off</button>
            : <button type="button" className={`${BTN} sm:ml-auto`} disabled={busy} onClick={() => void save({ on: true })}>Switch on</button>)}
        </div>
        <p className="mt-3 text-xs text-[var(--text-3)]">The admin signs you in by itself. Approvals, labels, points, cash-outs and rules are all there.</p>
        {elsewhere && !info.configured && <p className="mt-2 text-sm">Loyalty is switched off on this server (AVATAR_LOYALTY=off).</p>}
      </div>

      {info?.here && (
        <form className={CARD} onSubmit={(e) => { e.preventDefault(); void save({ webAddress: typed }).then((ok) => { if (ok) { setAddress(null); setSaved(true); } }); }}>
          <label htmlFor="loyalty-address" className="text-sm font-semibold">Web address</label>
          <p className="mt-1 text-xs text-[var(--text-3)]">{info.webAddress
            ? 'This address is inside every printed code. If you change it, codes already printed stop opening unless the old address keeps working too.'
            : <>Now it opens only on this computer ({info.localAddress}). For phones, ask whoever looks after your website to point an address such as loyalty.yourshop.com to that address, then write it here.</>}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input id="loyalty-address" type="url" inputMode="url" placeholder="https://loyalty.yourshop.com" value={typed} onChange={(e) => { setAddress(e.target.value); setSaved(false); }}
              className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
            <button type="submit" className={BTN} disabled={busy || typed === info.webAddress}>{saved ? 'Saved' : 'Save'}</button>
          </div>
        </form>
      )}

      <div className="grid gap-5 md:grid-cols-2">
        <div className={CARD}>
          <h2 className="mb-3 text-sm font-semibold">First steps</h2>
          <ol className="space-y-3">
            {FIRST_STEPS.map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-xs font-bold text-[var(--on-accent)]">{i + 1}</span>
                <div><div className="text-sm font-medium">{t}</div><div className="text-xs text-[var(--text-3)]">{d}</div></div>
              </li>
            ))}
          </ol>
        </div>
        <div className={CARD}>
          <h2 className="mb-3 text-sm font-semibold">Who does what</h2>
          <dl className="space-y-3">{WHO.map(([t, d]) => <div key={t}><dt className="text-sm font-medium">{t}</dt><dd className="text-xs text-[var(--text-3)]">{d}</dd></div>)}</dl>
        </div>
      </div>
    </div>
  );
}
