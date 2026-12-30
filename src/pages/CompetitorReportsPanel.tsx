import React, { useEffect, useState } from 'react';
import { getAdapter } from '../config/dataSource';
import { isoToTimeAgo } from '../utils/format';
import { getToken } from '../data/repositories/iamRepo';

interface Check { verdict: 'check' | 'no-flags'; flags: { level: 'check' | 'note'; text: string }[]; camera: string | null; taken: string | null; width: number | null; height: number | null }
interface Media { id: number; kind: 'bill' | 'photo' | 'video'; mime: string; bytes: number; check: Check | null; at: string }
interface Report {
  id: number; reference: string; firm: string; shop: string; salesman: string; kind: 'price' | 'quality'; status: string; stage: string;
  competitorBrand: string; competitorProduct: string; ourItem: string; competitorRate: number | null; ourRate: number | null; whereSeen: string; note: string;
  shopMessage: string; officeNote: string; matchedRate: number | null; matchedUntil: string | null; outcome: string; productSentNote: string; productSentAt: string | null;
  billCheck: 'check' | 'no-flags' | null; photos: number; videos: number; sent: string | null; updated: string; decidedBy: string; next: string[];
  media?: Media[]; events?: { from: string; to: string; note: string; shopMessage: string; by: string; at: string }[];
}

const api = () => getAdapter();
const rs = (n: number | null | undefined) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
const FILTERS = [{ id: 'open', label: 'To review' }, { id: 'Approved', label: 'Approved' }, { id: 'Rejected', label: 'Rejected' }, { id: '', label: 'All' }] as const;
const STATUS_TONE: Record<string, string> = {
  Sent: 'bg-[var(--warn-bg)] text-[var(--warn)]', 'Under review': 'bg-[var(--accent-soft)] text-[var(--accent-text)]', 'Product asked': 'bg-[var(--accent-soft)] text-[var(--accent-text)]',
  'Product received': 'bg-[var(--accent-soft)] text-[var(--accent-text)]', Approved: 'bg-[var(--good-bg)] text-[var(--good)]', Rejected: 'bg-[var(--bad-bg)] text-[var(--bad)]',
};
const STEP_LABEL: Record<string, string> = { 'Under review': 'Start checking', 'Product asked': 'Ask for the product', 'Product received': 'Product received', Approved: 'Approve', Rejected: 'Reject' };

export function CompetitorReportsPanel({ initialOpenId = null }: { initialOpenId?: number | null } = {}) {
  const [filter, setFilter] = useState<string>(initialOpenId ? '' : 'open');
  const [rows, setRows] = useState<Report[] | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<number | null>(initialOpenId);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setRows(null);
    api().get<{ rows: Report[] }>(`/competitor-reports${filter ? `?status=${encodeURIComponent(filter)}` : ''}`).then((r) => { setRows(r.rows); setError(''); }).catch((e) => setError(e?.message || 'Could not load.'));
  }, [filter, tick]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-[var(--text-3)]">Shops tell us when a competitor is cheaper (with the bill) or better (photos or a video). Approving a price report gives that shop the matched rate on that item until the date you set; their app orders carry it.</p>
        <div className="inline-flex gap-1 rounded-[20px] border border-[var(--border)] p-1">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}
              className={`rounded-full px-3 py-1 text-sm font-semibold ${filter === f.id ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-3)]'}`}>{f.label}</button>
          ))}
        </div>
      </div>
      {error && <div className="card p-4 text-sm text-[var(--bad)]">{error}</div>}
      {rows == null ? <div className="card p-6 text-sm text-[var(--text-4)]">Loading…</div> : rows.length === 0 ? (
        <div className="card p-6 text-sm text-[var(--text-3)]">{filter === 'open' ? 'Nothing waiting. New reports from shops show here.' : 'No reports here.'}</div>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wide text-[var(--text-4)]">
              <th className="px-4 py-2.5">Report</th><th className="px-4 py-2.5">Shop</th><th className="px-4 py-2.5">Competitor</th><th className="px-4 py-2.5 text-right">Their rate</th><th className="px-4 py-2.5 text-right">Our rate</th><th className="px-4 py-2.5">Bill check</th><th className="px-4 py-2.5">Step</th><th className="px-4 py-2.5">Sent</th>
            </tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} onClick={() => setOpenId(r.id)} className="cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-3)]">
                <td className="px-4 py-2.5"><div className="font-semibold text-[var(--text)]">{r.reference}</div><div className="text-xs text-[var(--text-4)]">{r.kind === 'price' ? 'Cheaper' : 'Better'}</div></td>
                <td className="px-4 py-2.5"><div className="text-[var(--text)]">{r.shop}</div><div className="text-xs text-[var(--text-4)]">{r.salesman || 'No salesman'}</div></td>
                <td className="px-4 py-2.5"><div className="text-[var(--text)]">{[r.competitorBrand, r.competitorProduct].filter(Boolean).join(' · ')}</div>{r.ourItem && <div className="text-xs text-[var(--text-4)]">vs {r.ourItem}</div>}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{rs(r.competitorRate)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{rs(r.ourRate)}</td>
                <td className="px-4 py-2.5">{r.billCheck === 'check' ? <span className="chip bg-[var(--warn-bg)] text-[var(--warn)]">Check this</span> : r.billCheck ? <span className="text-xs text-[var(--text-4)]">No flags</span> : <span className="text-xs text-[var(--text-4)]">{r.photos + r.videos} pictures</span>}</td>
                <td className="px-4 py-2.5"><span className={`chip ${STATUS_TONE[r.status] || ''}`}>{r.status}</span></td>
                <td className="px-4 py-2.5 text-xs text-[var(--text-4)]">{r.sent ? isoToTimeAgo(r.sent) : ''}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {openId != null && <ReportDrawer id={openId} onClose={() => setOpenId(null)} onChanged={() => setTick((t) => t + 1)} />}
    </div>
  );
}

function ReportDrawer({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged: () => void }) {
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState('');
  const [shopMessage, setShopMessage] = useState('');
  const [note, setNote] = useState('');
  const [rate, setRate] = useState('');
  const [item, setItem] = useState('');
  const [until, setUntil] = useState(() => new Date(Date.now() + 330 * 60_000 + 30 * 86_400_000).toISOString().slice(0, 10));
  const [outcome, setOutcome] = useState('');
  const [items, setItems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api().get<{ report: Report }>(`/competitor-reports/${id}`).then((x) => { setR(x.report); setItem(x.report.ourItem); setRate(x.report.competitorRate ? String(x.report.competitorRate) : ''); }).catch((e) => setError(e?.message || 'Could not load.'));
  }, [id]);
  useEffect(() => {
    if (!r || item.trim().length < 2) return;
    const t = setTimeout(() => { api().get<{ rows: { name: string }[] }>(`/orders/stock-items?firm=${encodeURIComponent(r.firm)}&search=${encodeURIComponent(item)}`).then((x) => setItems(x.rows.slice(0, 30).map((y) => y.name))).catch(() => {}); }, 250);
    return () => clearTimeout(t);
  }, [item, r]);

  async function move() {
    if (!r || !step) return;
    setBusy(true); setError('');
    const out = await api().post<{ ok: boolean; error?: string; report?: Report }>(`/competitor-reports/${r.id}/move`, { to: step, shopMessage, note, matchedRate: Number(rate), ourItem: item, matchedUntil: until, outcome })
      .catch((e) => ({ ok: false, error: e?.message } as { ok: boolean; error?: string; report?: Report }));
    setBusy(false);
    if (!out.ok || !out.report) { setError(out.error || 'Could not save.'); return; }
    setR(out.report); setStep(''); setShopMessage(''); setNote(''); onChanged();
  }

  const bill = r?.media?.find((m) => m.kind === 'bill');
  const others = r?.media?.filter((m) => m.kind !== 'bill') || [];
  // The sign-in never goes into an address, so each file is fetched with it and shown from memory.
  const [files, setFiles] = useState<Record<number, string>>({});
  useEffect(() => {
    let live = true; const made: string[] = [];
    for (const m of r?.media || []) {
      const t = getToken();
      fetch(`/api/competitor-reports/${id}/media/${m.id}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} })
        .then((x) => (x.ok ? x.blob() : Promise.reject(new Error('not opened'))))
        .then((b) => { if (!live) return; const u = URL.createObjectURL(b); made.push(u); setFiles((f) => ({ ...f, [m.id]: u })); })
        .catch(() => { /* the picture stays empty */ });
    }
    return () => { live = false; made.forEach((u) => URL.revokeObjectURL(u)); setFiles({}); };
  }, [id, r?.media?.map((m) => m.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const src = (m: Media) => files[m.id];
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onClick={onClose}>
      <aside className="h-full w-full max-w-[680px] overflow-y-auto bg-[var(--surface)] p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <div className="text-xs text-[var(--text-4)]">{r?.reference} · {r?.kind === 'price' ? 'Cheaper price' : 'Better quality'}</div>
            <h2 className="text-xl font-bold text-[var(--text)]">{r ? [r.competitorBrand, r.competitorProduct].filter(Boolean).join(' · ') : 'Loading…'}</h2>
            {r && <div className="text-sm text-[var(--text-3)]">{r.shop}{r.salesman ? ` · ${r.salesman}` : ''}{r.whereSeen ? ` · seen at ${r.whereSeen}` : ''}</div>}
          </div>
          <button type="button" className="btn-ghost text-sm" onClick={onClose}>Close</button>
        </div>
        {error && <div className="mb-3 rounded-lg bg-[var(--bad-bg)] p-3 text-sm text-[var(--bad)]">{error}</div>}
        {r && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div className="card p-3"><div className="text-xs text-[var(--text-4)]">Their rate</div><div className="text-lg font-bold tabular-nums">{rs(r.competitorRate)}</div></div>
              <div className="card p-3"><div className="text-xs text-[var(--text-4)]">This shop's rate with us</div><div className="text-lg font-bold tabular-nums">{rs(r.ourRate)}</div><div className="truncate text-xs text-[var(--text-4)]">{r.ourItem || 'No item named'}</div></div>
              <div className="card p-3"><div className="text-xs text-[var(--text-4)]">Step</div><div className="text-lg font-bold">{r.status}</div>{r.matchedRate && r.status === 'Approved' ? <div className="text-xs text-[var(--good)]">Matched {rs(r.matchedRate)} until {r.matchedUntil}</div> : null}</div>
            </div>
            {r.note && <div className="text-sm"><span className="text-[var(--text-4)]">Shop says: </span>{r.note}</div>}
            {r.productSentAt && <div className="rounded-lg bg-[var(--accent-soft)] p-3 text-sm">Shop sent the product ({isoToTimeAgo(r.productSentAt)}): {r.productSentNote}</div>}

            {bill && (
              <section className="space-y-2">
                <h3 className="font-semibold text-[var(--text)]">Bill</h3>
                <a href={src(bill)} target="_blank" rel="noreferrer"><img src={src(bill)} alt="Competitor's bill" className="max-h-[420px] rounded-lg border border-[var(--border)] object-contain" /></a>
                {bill.check && <CheckBox check={bill.check} />}
              </section>
            )}
            {others.length > 0 && (
              <section className="space-y-2">
                <h3 className="font-semibold text-[var(--text)]">Product</h3>
                <div className="flex flex-wrap gap-2">{others.map((m) => m.kind === 'video'
                  ? <video key={m.id} src={src(m)} controls className="h-48 rounded-lg bg-black" />
                  : <a key={m.id} href={src(m)} target="_blank" rel="noreferrer" title={m.check?.verdict === 'check' ? m.check.flags.filter((f) => f.level === 'check').map((f) => f.text).join(' ') : ''}>
                    <img src={src(m)} alt="Product" className={`h-48 rounded-lg border object-cover ${m.check?.verdict === 'check' ? 'border-[var(--warn)]' : 'border-[var(--border)]'}`} />
                  </a>)}</div>
              </section>
            )}

            {r.next.length > 0 && (
              <section className="card space-y-3 p-4">
                <h3 className="font-semibold text-[var(--text)]">Next step</h3>
                <div className="flex flex-wrap gap-2">{r.next.map((s) => (
                  <button key={s} type="button" onClick={() => setStep(s)} aria-pressed={step === s}
                    className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${step === s ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)] text-[var(--text-2)]'}`}>{STEP_LABEL[s] || s}</button>
                ))}</div>
                {step === 'Approved' && r.kind === 'price' && (
                  <div className="grid gap-3 md:grid-cols-3">
                    <label className="text-sm md:col-span-3">Our item<input className="input mt-1 w-full" list="cr-items" value={item} onChange={(e) => setItem(e.target.value)} /><datalist id="cr-items">{items.map((n) => <option key={n} value={n} />)}</datalist></label>
                    <label className="text-sm">Matched rate (₹)<input className="input mt-1 w-full" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value.replace(/[^0-9.]/g, ''))} /></label>
                    <label className="text-sm">Until<input className="input mt-1 w-full" type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></label>
                  </div>
                )}
                {step === 'Approved' && r.kind === 'quality' && (
                  <label className="block text-sm">What we will do (the shop reads this)<textarea className="input mt-1 w-full" rows={3} value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="e.g. Thank you. We are asking the factory for a thicker body from the next lot." /></label>
                )}
                {step && step !== 'Approved' && (
                  <label className="block text-sm">{step === 'Product asked' ? 'How and where to send the product (the shop reads this)' : step === 'Rejected' ? 'Why (the shop reads this)' : 'Message to the shop (optional)'}
                    <textarea className="input mt-1 w-full" rows={2} value={shopMessage} onChange={(e) => setShopMessage(e.target.value)} placeholder={step === 'Product asked' ? 'e.g. Give one piece to your salesman on his next visit.' : ''} />
                  </label>
                )}
                {step && <label className="block text-sm">Office note (only the office sees this)<input className="input mt-1 w-full" value={note} onChange={(e) => setNote(e.target.value)} /></label>}
                {step && <button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => void move()}>{busy ? 'Saving…' : `${STEP_LABEL[step] || step} and tell the shop`}</button>}
              </section>
            )}

            {r.events && r.events.length > 0 && (
              <section>
                <h3 className="mb-2 font-semibold text-[var(--text)]">History</h3>
                <ol className="space-y-1.5 border-l-2 border-[var(--border)] pl-3 text-sm">{r.events.map((e, i) => (
                  <li key={i}><b>{e.to}</b> <span className="text-[var(--text-4)]">· {isoToTimeAgo(e.at)}{e.by ? ` · ${e.by}` : ''}</span>
                    {e.shopMessage && <div className="text-[var(--text-3)]">To shop: {e.shopMessage}</div>}
                    {e.note && <div className="text-[var(--text-4)]">Note: {e.note}</div>}</li>
                ))}</ol>
              </section>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

function CheckBox({ check }: { check: Check }) {
  const checks = check.flags.filter((f) => f.level === 'check');
  const notes = check.flags.filter((f) => f.level === 'note');
  return (
    <div className={`rounded-lg p-3 text-sm ${checks.length ? 'bg-[var(--warn-bg)]' : 'bg-[var(--surface-3)]'}`}>
      <div className="font-semibold">{checks.length ? 'Check this picture' : 'No warning signs found'}</div>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {checks.map((f, i) => <li key={`c${i}`} className="text-[var(--warn)]">{f.text}</li>)}
        {notes.map((f, i) => <li key={`n${i}`} className="text-[var(--text-3)]">{f.text}</li>)}
      </ul>
      <div className="mt-1.5 text-xs text-[var(--text-4)]">Read from the picture's own details. A clean result does not prove the bill is real; compare it with the shop's story and our own rates.</div>
    </div>
  );
}
