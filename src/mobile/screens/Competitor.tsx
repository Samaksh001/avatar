import React, { useEffect, useState } from 'react';
import { useApp } from '../../app/store';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { useRetailerSearch } from '../useSearch';
import { BigButton, BottomSheet, EmptyState, Field, InlineError, ListRow, MCard, MInput, MTextarea, Notice, SearchBar, SectionTitle, Skeleton } from '../ui';

interface Report { id: number; shop: string; brand: string; product: string | null; price: number | null; scheme: string | null; note: string | null; hasPhoto: boolean; created_at: string; salesman_name: string | null }

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/field-competitor${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(method === 'POST' ? { 'Content-Type': 'application/json', ...cloudCsrfHeader() } : {}) }, body: method === 'POST' ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || (json as { error?: string }).error) throw new Error((json as { error?: string }).error || `The server said ${res.status}.`);
  return json as T;
}

function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That photo could not be read.')); };
    img.src = url;
  });
}

export default function Competitor() {
  const { firm } = useApp();
  const [shop, setShop] = useState('');
  const [pick, setPick] = useState(false);
  const [q, setQ] = useState('');
  const { rows: shops } = useRetailerSearch(firm, q, pick);
  const [brand, setBrand] = useState('');
  const [product, setProduct] = useState('');
  const [price, setPrice] = useState('');
  const [scheme, setScheme] = useState('');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [mine, setMine] = useState<Report[] | null>(null);
  const load = () => call<{ rows: Report[] }>('GET', '').then((r) => setMine(r.rows)).catch(() => setMine([]));
  useEffect(() => { void load(); }, []);

  const send = async () => {
    setBusy(true); setError(null);
    try {
      await call('POST', '', { firm: firm === '__combined__' ? null : firm, shop, brand, product, price, scheme, note, photo });
      setDone(`Sent: ${brand} at ${shop}.`);
      setBrand(''); setProduct(''); setPrice(''); setScheme(''); setNote(''); setPhoto(null);
      void load();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3">
      {done && <Notice tone="green" role="status">{done}</Notice>}
      <MCard className="space-y-3 p-4">
        <Field label="Shop">
          <button type="button" onClick={() => setPick(true)} className="w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 py-3 text-left text-[15px]">{shop || <span className="text-[var(--text-4)]">Choose the shop</span>}</button>
        </Field>
        <Field label="Competitor brand"><MInput value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Syska, Halonix, Wipro…" /></Field>
        <Field label="Product"><MInput value={product} onChange={(e) => setProduct(e.target.value)} placeholder="9W bulb, 15W panel…" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Their price (₹)"><MInput inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="optional" /></Field>
          <Field label="Their scheme"><MInput value={scheme} onChange={(e) => setScheme(e.target.value)} placeholder="10+1, gift…" /></Field>
        </div>
        <Field label="Photo (optional)">
          {photo ? (
            <div className="flex items-center gap-3"><img src={photo} alt="" className="h-20 w-20 rounded-[var(--r-md)] object-cover" /><button type="button" className="text-[14px] font-semibold text-[var(--bad)]" onClick={() => setPhoto(null)}>Remove</button></div>
          ) : (
            <label className="block w-full cursor-pointer rounded-[var(--r-md)] border border-dashed border-[var(--border-strong)] px-3 py-4 text-center text-[14px] font-semibold text-[var(--accent-text)]">
              Take or choose a photo
              <input type="file" accept="image/*" capture="environment" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { try { setPhoto(await shrink(f)); } catch (err) { setError((err as Error).message); } } }} />
            </label>
          )}
        </Field>
        <Field label="Note"><MTextarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What the shop said, how much they stock…" /></Field>
        {error && <InlineError error={error} title="Not sent" />}
        <BigButton disabled={busy || !shop || !brand.trim()} onClick={() => void send()}>{busy ? 'Sending…' : 'Send report'}</BigButton>
      </MCard>

      <SectionTitle>Your reports</SectionTitle>
      {!mine ? <Skeleton rows={3} /> : !mine.length ? <EmptyState title="None yet" sub="What you report here goes to the owner every Friday." /> : (
        <MCard>{mine.slice(0, 30).map((r) => (
          <ListRow key={r.id} title={`${r.brand}${r.product ? ` · ${r.product}` : ''}`} subtitle={`${r.shop} · ${new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}${r.scheme ? ` · ${r.scheme}` : ''}`} right={r.price != null ? `₹${r.price}` : undefined} rightSub={r.hasPhoto ? 'photo' : undefined} />
        ))}</MCard>
      )}

      <BottomSheet open={pick} onClose={() => setPick(false)} title="Choose the shop" search={<SearchBar value={q} onChange={setQ} placeholder="Search shop…" autoFocus />}>
        <MCard className="mt-3">
          {shops.length === 0 ? <div className="p-3"><EmptyState icon="search" title={q.trim() ? 'No shop found' : 'Type to search'} /></div>
            : shops.map((r: { id: string; ledgerName: string }) => <ListRow key={r.id} title={r.ledgerName} onClick={() => { setShop(r.ledgerName); setPick(false); }} />)}
        </MCard>
      </BottomSheet>
    </div>
  );
}
