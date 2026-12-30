import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { getToken } from '../../data/repositories/iamRepo';
import { useAuth } from '../../app/useAuth';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { BigButton, EmptyState, Field, MInput, Notice, Skeleton } from '../ui';

export default function ReviewCard() {
  const [sp] = useSearchParams();
  const shop = (sp.get('shop') || '').replace(/^\s*\d+\s+/, '').replace(/\s*\([^)]*\)\s*/g, ' ').trim();
  const { user } = useAuth();
  const [url, setUrl] = useState<string | null>(null);
  const [qr, setQr] = useState('');
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const token = getToken();
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  useEffect(() => { fetch('/api/review-card/link', { headers }).then((r) => r.json()).then((j) => setUrl(j.url || '')).catch(() => setUrl('')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (url) QRCode.toDataURL(url, { margin: 1, width: 640, errorCorrectionLevel: 'M' }).then(setQr).catch(() => setQr('')); }, [url]);

  const save = async () => {
    setError('');
    const res = await fetch('/api/review-card/link', { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', ...cloudCsrfHeader() }, body: JSON.stringify({ url: draft.trim() }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.ok === false) setError(j.error || 'Not saved.'); else setUrl(j.url);
  };

  if (url == null) return <Skeleton rows={4} />;
  if (!url) return user?.role === 'Admin' ? (
    <div className="space-y-3">
      <Notice tone="amber">Paste Avatar’s Google review link once (Google Business Profile → Ask for reviews → copy the link). Every card uses it.</Notice>
      <Field label="Google review link"><MInput value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="https://g.page/r/…/review" /></Field>
      {error && <div className="text-[13px] text-[var(--bad)]">{error}</div>}
      <BigButton disabled={!draft.trim()} onClick={() => void save()}>Save the link</BigButton>
    </div>
  ) : <EmptyState title="The review link is not set yet" sub="Ask the owner to add Avatar’s Google review link." />;

  return (
    <div className="space-y-3">
      <style>{`@media print { body * { visibility: hidden; } .review-card, .review-card * { visibility: visible; } .review-card { position: fixed; inset: 0; margin: auto; width: 105mm; height: 148mm; box-shadow: none !important; } @page { size: A6; margin: 0; } }`}</style>
      <div className="review-card mx-auto flex max-w-[360px] flex-col items-center rounded-[22px] bg-white px-6 py-7 text-center text-[#1e1a26] shadow-[var(--sh-3)]">
        <div className="text-[13px] font-bold uppercase tracking-[0.18em] text-[var(--accent-text)]">Avatar</div>
        <div className="mt-2 font-[family-name:var(--f-display)] text-[24px] font-extrabold leading-tight">Happy with Avatar?</div>
        <div className="mt-1 text-[14px] text-[#4a4356]">Scan and give us a review on Google</div>
        {qr ? <img src={qr} alt="QR code for Avatar's Google review page" className="mt-5 aspect-square w-full max-w-[260px]" /> : <div className="mt-5 aspect-square w-full max-w-[260px] rounded-xl bg-[#f4f1f7]" />}
        <div className="mt-4 flex gap-1 text-[22px] text-[#c07d0a]" aria-hidden>★★★★★</div>
        {shop && <div className="mt-3 text-[13px] text-[#635b71]">Thank you, {shop}</div>}
      </div>
      <BigButton tone="ghost" onClick={() => window.print()}>Print the card</BigButton>
      <p className="text-center text-[12px] text-[var(--text-4)]">Show this to the shop owner, then mark the task done.</p>
    </div>
  );
}
