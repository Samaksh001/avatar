import React, { useEffect, useState } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';


type Row = Record<string, any>;
async function api(path: string, init?: RequestInit) {
  const token = getToken();
  const r = await fetch(`/api/customer-operations${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—');
const PLACE: Record<string, string> = { WITH_PICKUP: 'With pickup person', AT_RETAILER: 'At retailer / shop', AT_TRANSPORT: 'At transport', AT_OFFICE: 'At office', AT_GODOWN: 'At godown', AT_HOME: 'At home', OTHER: 'Other' };
const place = (v?: string | null) => (v ? PLACE[String(v).toUpperCase().replace(/\s+/g, '_')] || v : '—');

export default function ParcelDetail({ bundle, firm, canWrite }: { bundle: Row | null; firm: string; canWrite: boolean }) {
  const [items, setItems] = useState<Row[] | null>(null);
  const [follow, setFollow] = useState<Row[]>([]);
  const [events, setEvents] = useState<Row[]>([]);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [nextAt, setNextAt] = useState('');
  const [busy, setBusy] = useState(false);
  const id = bundle?.id;
  const load = async () => {
    if (!id) return;
    try {
      const q = `?firm=${encodeURIComponent(firm)}`;
      const [a, b, c] = await Promise.all([api(`/replacement-bundles/${id}/items${q}`), api(`/replacement-bundles/${id}/follow-ups${q}`), api(`/replacement-bundles/${id}/events${q}`)]);
      setItems(a.rows || []); setFollow(b.rows || []); setEvents(c.rows || []); setErr('');
    } catch (e: any) { setErr(e.message || 'Could not load the parcel'); setItems([]); }
  };
  useEffect(() => { void load(); }, [id, firm]);
  const addFollowUp = async () => {
    if (!note.trim() || !id) return;
    if (busy) return;
    setBusy(true);
    try { await api(`/replacement-bundles/${id}/follow-ups`, { method: 'POST', body: JSON.stringify({ firm, note: note.trim(), nextAt: nextAt || undefined }) }); setNote(''); setNextAt(''); await load(); }
    catch (e: any) { setErr(e.message || 'Not saved'); }
    finally { setBusy(false); }
  };
  if (!bundle) return <div className="p-3 text-sm text-[var(--text-4)]">This case has no parcel yet, so there is nothing picked up to show.</div>;
  const fact = (label: string, value: React.ReactNode) => (value == null || value === '' ? null : <div><div className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">{label}</div><div className="text-sm">{value}</div></div>);
  return (
    <div className="grid gap-4 bg-[var(--surface-2)] p-4 lg:grid-cols-3">
      <div className="space-y-2">
        <div className="text-sm font-semibold">Parcel</div>
        <div className="grid grid-cols-2 gap-2">
          {fact('Parcel code', bundle.code_hidden ? 'Read it from the parcel' : bundle.code)}
          {fact('Status', bundle.status)}
          {fact('Where it is', place(bundle.holding_location))}
          {fact('Place details', bundle.location_details)}
          {fact('Picked by', bundle.picked_by_name)}
          {fact('Picked on', when(bundle.picked_at))}
          {fact('Party', bundle.party_name)}
          {fact('Phone', bundle.phone)}
          {fact('Area', bundle.area)}
          {fact('Other parties', bundle.extra_parties)}
          {fact('Transport', bundle.transport_name)}
          {fact('LR number', bundle.lr_number)}
          {fact('Priority', bundle.priority)}
          {fact('Received', bundle.received_at ? `${when(bundle.received_at)}${bundle.received_by ? ` by ${bundle.received_by}` : ''}` : null)}
        </div>
        {bundle.notes && <div className="rounded bg-[var(--surface)] p-2 text-sm"><div className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">Notes</div>{bundle.notes}</div>}
        <div className="pt-1 text-sm font-semibold">Items</div>
        {items === null ? <div className="text-xs text-[var(--text-4)]">Loading…</div> : items.length ? (
          <ul className="space-y-1 text-sm">{items.map((it) => <li key={it.id} className="rounded bg-[var(--surface)] px-2 py-1"><b>{it.quantity}</b> × {it.item_name}{it.remark ? <span className="text-[var(--text-3)]"> — {it.remark}</span> : null}</li>)}</ul>
        ) : <div className="text-xs text-[var(--text-4)]">No items listed on the parcel.</div>}
      </div>
      <div className="space-y-2">
        <div className="text-sm font-semibold">Follow-ups</div>
        {follow.length ? follow.map((f) => (
          <div key={f.id} className="rounded bg-[var(--surface)] px-2 py-1.5 text-sm">
            <div>{f.note}</div>
            <div className="text-[11px] text-[var(--text-4)]">{f.actor_name || '—'} · {when(f.created_at)}{f.next_at ? ` · next: ${when(f.next_at)}` : ''}</div>
          </div>
        )) : <div className="text-xs text-[var(--text-4)]">No follow-ups yet.</div>}
        {canWrite && (
          <div className="space-y-1.5 rounded border border-[var(--border)] bg-[var(--surface)] p-2">
            <textarea className="input w-full text-sm" rows={2} placeholder="Add a follow-up (called the shop, will send by Monday…)" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex items-center gap-2">
              <label className="text-xs text-[var(--text-3)]">Next on <input type="date" className="input ml-1 text-xs" value={nextAt} onChange={(e) => setNextAt(e.target.value)} /></label>
              <button className="btn-primary ml-auto text-xs" disabled={busy || !note.trim()} onClick={() => void addFollowUp()}>{busy ? 'Saving…' : 'Add follow-up'}</button>
            </div>
          </div>
        )}
      </div>
      <div className="space-y-2">
        <div className="text-sm font-semibold">History</div>
        {events.length ? events.map((e) => (
          <div key={e.id} className="border-l-2 border-[var(--border)] pl-2 text-sm">
            <div>{e.from_status && e.from_status !== e.to_status ? `${e.from_status} → ${e.to_status}` : e.to_status}{e.location ? ` · ${place(e.location)}` : ''}</div>
            {e.note && <div className={`text-xs ${/^Edited/.test(e.note) ? 'text-[var(--warn)]' : 'text-[var(--text-3)]'}`}>{e.note}</div>}
            <div className="text-[11px] text-[var(--text-4)]">{e.actor_name || '—'} · {when(e.created_at)}</div>
          </div>
        )) : <div className="text-xs text-[var(--text-4)]">No history yet.</div>}
        {err && <div className="text-xs text-red-600">{err}</div>}
      </div>
    </div>
  );
}
