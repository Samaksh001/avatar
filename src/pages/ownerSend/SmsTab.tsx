import React, { useEffect, useState } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { Btn, Dialog, Empty, Pill, Spinner, toast } from '../priceBook/ui';

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/owner-send${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(method === 'POST' ? { 'Content-Type': 'application/json', ...cloudCsrfHeader() } : {}) }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || (json as { error?: string }).error) throw new Error((json as { error?: string }).error || `The server said ${res.status}.`);
  return json as T;
}
interface Campaign { id: number; title: string; status: string; source: string; created_by: string; body: string | null; note: string | null; created_at: string; sent_at: string | null; recipients: number; delivered: number }
interface Rec { id: number; firm: string; ledger: string; phone: string; text: string; status: string; reason: string | null }
interface Pick { firm: string; ledger: string; phone: string }
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

export default function SmsTab() {
  const [status, setStatus] = useState<{ configured: boolean; from: string | null; tokens: string[] } | null>(null);
  const [rows, setRows] = useState<Campaign[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [writing, setWriting] = useState(false);
  const load = () => {
    call<typeof status>('GET', '/sms/status').then(setStatus).catch(() => setStatus(null));
    call<{ rows: Campaign[] }>('GET', '/campaigns?channel=sms').then((r) => setRows(r.rows)).catch((e) => toast((e as Error).message, 'bad'));
  };
  useEffect(load, []);
  if (open) return <SmsView id={open} gatewayOk={!!status?.configured} onBack={() => { setOpen(null); load(); }} />;
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div className="pb-card" style={{ padding: 14, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        {status?.configured ? <Pill tone="ok">Your phone gateway is set up ({status.from})</Pill> : <Pill tone="warn">Phone gateway not set up yet</Pill>}
        <span style={{ fontSize: 'var(--t-sm)', color: 'var(--text-3)', flex: 1 }}>SMS go from your own phone’s SIM through its gateway app, only when you press send. Your SIM plan’s charges apply.</span>
        {!writing && <Btn tone="primary" onClick={() => setWriting(true)}>Write an SMS</Btn>}
      </div>
      {writing && <SmsComposer tokens={status?.tokens || []} onClose={() => setWriting(false)} onSaved={(id) => { setWriting(false); setOpen(id); }} />}
      {!rows ? <Spinner /> : !rows.length ? <Empty title="No SMS drafts" sub="Drafts from the office and staff wait here for you." /> : (
        <section className="pb-card" style={{ overflow: 'hidden' }}>
          <table className="pb-table">
            <thead><tr><th>SMS</th><th>From</th><th className="num">People</th><th>Status</th><th /></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(c.id)}>
                <td><b>{c.title}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{when(c.created_at)}{c.note ? ` · ${c.note}` : ''}</div></td>
                <td>{c.source === 'office' ? <Pill tone="info">Office</Pill> : c.source === 'staff' ? <Pill>{c.created_by}</Pill> : <Pill tone="accent">You</Pill>}</td>
                <td className="num">{c.status === 'sent' ? `${c.delivered} / ${c.recipients}` : c.recipients}</td>
                <td>{c.status === 'sent' ? <Pill tone="ok">Sent {when(c.sent_at)}</Pill> : <Pill>{c.status}</Pill>}</td>
                <td style={{ textAlign: 'right' }}><Btn small>Open</Btn></td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function SmsComposer({ tokens, onClose, onSaved }: { tokens: string[]; onClose: () => void; onSaved: (id: number) => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Pick[]>([]);
  const [picked, setPicked] = useState<Pick[]>([]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (q.trim().length < 2) { setHits([]); return; }
      call<{ rows: { firm: string; ledger: string; phone: string }[] }>('POST', '/preview', { filters: { search: q } }).then((r) => setHits(r.rows.slice(0, 12).map((x) => ({ firm: x.firm, ledger: x.ledger, phone: x.phone })))).catch(() => setHits([]));
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  const save = async () => {
    try { const r = await call<{ id: number }>('POST', '/sms/drafts', { title: title || undefined, body, recipients: picked }); toast('Saved as a draft. Nothing was sent.'); onSaved(r.id); } catch (e) { toast((e as Error).message, 'bad'); }
  };
  return (
    <section className="pb-card" style={{ padding: 16, display: 'grid', gap: 10 }}>
      <input className="pb-input" placeholder="A name for this SMS (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea className="pb-input" style={{ height: 96, padding: 10 }} placeholder="{name}, your outstanding with {firm} is ₹{outstanding}. Please clear it this week." value={body} onChange={(e) => setBody(e.target.value)} />
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>Fill-ins: {tokens.map((t) => <button key={t} className="pb-pill pb-pill-mute" onClick={() => setBody(`${body}{${t}}`)}>{`{${t}}`}</button>)} · {body.length}/480</div>
      <div>
        <input className="pb-input" style={{ width: '100%' }} placeholder="Add a retailer: type a name" value={q} onChange={(e) => setQ(e.target.value)} />
        {hits.length > 0 && <div className="pb-card" style={{ marginTop: 4, padding: 4, maxHeight: 220, overflow: 'auto' }}>{hits.map((h) => (
          <button key={`${h.firm}${h.ledger}`} className="pb-btn pb-btn-ghost" style={{ width: '100%', justifyContent: 'space-between' }} disabled={!h.phone} onClick={() => { if (!picked.some((p) => p.ledger === h.ledger && p.firm === h.firm)) setPicked([...picked, h]); setQ(''); }}>
            <span>{h.ledger}</span><span className="dim" style={{ fontSize: 'var(--t-micro)' }}>{h.phone || 'no number'}</span>
          </button>
        ))}</div>}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{picked.map((p) => <span key={`${p.firm}${p.ledger}`} className="pb-pill pb-pill-accent" style={{ height: 24 }}>{p.ledger} <button style={{ marginLeft: 6 }} onClick={() => setPicked(picked.filter((x) => x !== p))}>×</button></span>)}</div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><Btn onClick={onClose}>Close</Btn><Btn tone="primary" disabled={!body.trim() || !picked.length} onClick={() => void save()}>Save draft</Btn></div>
    </section>
  );
}

function SmsView({ id, gatewayOk, onBack }: { id: number; gatewayOk: boolean; onBack: () => void }) {
  const [c, setC] = useState<(Campaign & { rows: Rec[] }) | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => call<Campaign & { rows: Rec[] }>('GET', `/campaigns/${id}`).then(setC).catch((e) => toast((e as Error).message, 'bad'));
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return <Spinner />;
  const ready = c.rows.filter((r) => r.status === 'ready').length;
  const send = async () => {
    setBusy(true); setConfirm(false);
    try { const s = await call<{ sent: number; failed: number }>('POST', `/sms/${id}/send`); toast(`Sent ${s.sent}${s.failed ? `, ${s.failed} failed` : ''}.`, s.failed ? 'bad' : 'ok'); await load(); } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(false); }
  };
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Btn small tone="ghost" onClick={onBack}>← All SMS</Btn>
        <div style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 'var(--t-lg)', flex: 1 }}>{c.title}</div>
        {c.status === 'draft' && <Btn disabled={busy} onClick={() => void call('POST', `/campaigns/${id}/cancel`).then(() => { toast('Cancelled. Nothing was sent.'); void load(); })}>Cancel</Btn>}
        {c.status === 'draft' && <Btn tone="primary" disabled={busy || !ready || !gatewayOk} title={gatewayOk ? undefined : 'Set up the phone gateway first'} onClick={() => setConfirm(true)}>Send {ready} from my phone…</Btn>}
      </div>
      {c.note && <div className="pb-note">{c.note}</div>}
      <section className="pb-card" style={{ maxHeight: 600, overflow: 'auto' }}>
        <table className="pb-table">
          <thead><tr><th>To</th><th>Number</th><th>Message</th><th>Status</th></tr></thead>
          <tbody>{c.rows.map((r) => (
            <tr key={r.id}><td><b>{r.ledger || '—'}</b></td><td className="dim pb-num">{r.phone || '—'}</td>
              <td style={{ fontSize: 'var(--t-tiny)', maxWidth: 460, whiteSpace: 'pre-wrap' }}>{r.status === 'skipped' ? <span className="dim">{r.reason}</span> : r.text}</td>
              <td><Pill tone={r.status === 'sent' ? 'ok' : r.status === 'failed' ? 'bad' : r.status === 'skipped' ? 'mute' : 'accent'}>{r.status === 'ready' ? 'waiting' : r.status}</Pill></td></tr>
          ))}</tbody>
        </table>
      </section>
      {confirm && (
        <Dialog title={`Send ${ready} SMS from your phone now?`} onClose={() => setConfirm(false)} footer={<><Btn onClick={() => setConfirm(false)}>Not now</Btn><Btn tone="primary" onClick={() => void send()}>Send {ready}</Btn></>}>
          <p style={{ margin: 0, fontSize: 'var(--t-sm)' }}>Each message goes from your phone’s SIM through the gateway app, exactly as listed. Sent SMS cannot be taken back.</p>
        </Dialog>
      )}
    </div>
  );
}
