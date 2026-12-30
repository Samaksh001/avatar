import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import type { SendPrefill } from './centreLinks';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import SearchPicker, { PickerOption } from './SearchPicker';
import { TableSkeleton } from '../../components/common/States';
import { useServiceRights } from './serviceBits';

type Row = Record<string, any>;
async function api(path: string, init?: RequestInit) {
  const token = getToken();
  const response = await fetch('/api/customer-operations' + path, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}
const n = (v: unknown) => Number(v || 0);

function CountBox({ value, onSave, disabled }: { value: number; onSave: (next: number) => Promise<void>; disabled?: boolean }) {
  const [text, setText] = useState(String(value));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = async () => {
    const next = Number(text);
    if (text.trim() === '' || !Number.isFinite(next) || next < 0) { setText(String(value)); return; }
    if (next === value) return;
    setBusy(true);
    try { await onSave(next); } catch { setText(String(value)); } finally { setBusy(false); }
  };
  return (
    <input type="number" min={0} inputMode="numeric" disabled={disabled || busy} value={text} aria-label="Count"
      onChange={(e) => setText(e.target.value)} onBlur={() => void commit()} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setText(String(value)); (e.target as HTMLInputElement).blur(); } }}
      className={`input h-9 w-20 text-right tabular-nums ${busy ? 'opacity-60' : ''} ${value === 0 ? 'text-[var(--text-4)]' : 'font-semibold'}`} />
  );
}

export default function ServiceInventoryPanel({ firm, centres, prefill }: { firm: string; centres: Row[]; prefill?: SendPrefill | null }) {
  const [spares, setSpares] = useState<Row[]>([]);
  const [warehouse, setWarehouse] = useState<Row[]>([]);
  const [centreStock, setCentreStock] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [place, setPlace] = useState<string>('central');
  const [query, setQuery] = useState('');
  const [low, setLow] = useState(false);
  const [sending, setSending] = useState(false);
  const [dispatch, setDispatch] = useState({ spareId: '', serviceCentreId: '', quantity: '', reason: '' });
  const { manage } = useServiceRights();
  const [saving, setSaving] = useState(false);
  const q = `?firm=${encodeURIComponent(firm)}`;
  const load = async () => {
    try {
      const [s, w, c] = await Promise.all([api('/spares' + q), api('/warehouse-stock' + q), api('/spare-stock' + q)]);
      setSpares(s.rows || []); setWarehouse(w.rows || []); setCentreStock(c.rows || []); setError('');
    } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  };
  useEffect(() => { setLoading(true); void load(); }, [firm]); // eslint-disable-line react-hooks/exhaustive-deps
  const toolbarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!prefill?.nonce) return;
    setSending(true); setError(''); setNotice('');
    setDispatch({ spareId: String(prefill.spareId || ''), serviceCentreId: String(prefill.serviceCentreId || ''), quantity: prefill.quantity > 0 ? String(Math.ceil(prefill.quantity)) : '', reason: 'Shortage forecast' });
    toolbarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [prefill?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const centreId = place === 'central' ? null : Number(place);
  const centreName = centres.find((c) => Number(c.id) === centreId)?.ledger_name || '';
  const central = useMemo(() => { const m = new Map<number, number>(); for (const r of warehouse) m.set(Number(r.spare_id), (m.get(Number(r.spare_id)) || 0) + n(r.quantity)); return m; }, [warehouse]);
  const atCentre = useMemo(() => { const m = new Map<string, Row>(); for (const r of centreStock) m.set(`${r.service_centre_id}:${r.spare_id}`, r); return m; }, [centreStock]);
  const inCentres = useMemo(() => { const m = new Map<number, number>(); for (const r of centreStock) m.set(Number(r.spare_id), (m.get(Number(r.spare_id)) || 0) + n(r.quantity)); return m; }, [centreStock]);

  const freshOf = (s: Row) => (centreId == null ? central.get(Number(s.id)) || 0 : n(atCentre.get(`${centreId}:${s.id}`)?.quantity));
  const usedOf = (s: Row) => n(atCentre.get(`${centreId}:${s.id}`)?.used_quantity);
  const isLow = (s: Row) => n(s.min_level) > 0 && freshOf(s) < n(s.min_level);

  const groups = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const map = new Map<string, Row[]>();
    for (const s of spares) {
      if (!s.active && s.active !== undefined) continue;
      const group = String(s.product_names || '').trim() || (s.category ? `${String(s.category).trim()} (not linked to a product)` : 'Other spares');
      const text = `${s.item_name} ${s.item_code || ''} ${group}`.toLowerCase();
      if (words.length && !words.every((w) => text.includes(w))) continue;
      if (low && !isLow(s)) continue;
      if (!map.has(group)) map.set(group, []);
      map.get(group)!.push(s);
    }
    return [...map.entries()].map(([name, rows]) => ({ name, rows: rows.sort((a, b) => String(a.item_name).localeCompare(String(b.item_name))) }))
      .sort((a, b) => Number(/not linked|Other spares/.test(a.name)) - Number(/not linked|Other spares/.test(b.name)) || a.name.localeCompare(b.name));
  }, [spares, query, low, central, atCentre, centreId]); // eslint-disable-line react-hooks/exhaustive-deps
  const lowCount = spares.filter(isLow).length;

  const save = async (s: Row, counts: { fresh?: number; used?: number }) => {
    setError(''); setNotice('');
    try {
      await api('/stock/count', { method: 'POST', body: JSON.stringify({ firm, spareId: Number(s.id), serviceCentreId: centreId, ...counts, reason: 'Stock count' }) });
      setNotice(`${s.item_name}: saved.`);
      await load();
    } catch (e: any) { setError(`${s.item_name}: ${e.message}`); throw e; }
  };

  const spareOptions: PickerOption[] = useMemo(() => spares.map((row) => ({ value: String(row.id), label: row.item_name, detail: [row.product_names || row.category, `${central.get(Number(row.id)) || 0} in godown`].filter(Boolean).join(' · ') })), [spares, central]);
  const centreOptions: PickerOption[] = useMemo(() => centres.map((row) => ({ value: String(row.id), label: row.ledger_name, detail: row.city || '' })), [centres]);
  const sendToCentre = async (event: FormEvent) => {
    event.preventDefault(); if (saving) return; setSaving(true); setError(''); setNotice('');
    try {
      await api('/warehouse-stock/dispatch', { method: 'POST', body: JSON.stringify({ firm, spareId: Number(dispatch.spareId), serviceCentreId: Number(dispatch.serviceCentreId), quantity: Number(dispatch.quantity), godownName: warehouse.find((w) => Number(w.spare_id) === Number(dispatch.spareId))?.godown_name || 'Central godown', reason: dispatch.reason }) });
      setNotice('Sent to the centre.'); setDispatch({ spareId: '', serviceCentreId: dispatch.serviceCentreId, quantity: '', reason: '' }); await load();
    } catch (e: any) { setError(e.message); } finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      {(error || notice) && <div className="rounded-lg border px-3 py-2 text-sm" style={{ borderColor: error ? 'var(--bad-line)' : 'var(--ok-line)', background: error ? 'var(--bad-bg)' : 'var(--ok-bg)', color: error ? 'var(--bad)' : 'var(--ok)' }}>{error || notice}</div>}

      <div ref={toolbarRef} className="card flex flex-wrap items-center gap-2 p-3">
        <select className="input h-9 w-56 text-sm font-semibold" value={place} onChange={(e) => setPlace(e.target.value)} aria-label="Whose stock">
          <option value="central">Central godown</option>
          {centres.map((c) => <option key={c.id} value={String(c.id)}>{c.ledger_name}</option>)}
        </select>
        <input className="input h-9 w-full max-w-xs text-sm" placeholder="Find a spare or product…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <label className="flex items-center gap-1.5 text-sm text-[var(--text-2)]"><input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} className="accent-[var(--accent)]" /> Below minimum{lowCount ? ` (${lowCount})` : ''}</label>
        {manage && <button type="button" className="btn-outline ml-auto text-sm" onClick={() => setSending((v) => !v)}>{sending ? 'Close' : 'Send spares to a centre'}</button>}
      </div>

      {manage && sending && (
        <form className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4" onSubmit={sendToCentre}>
          <SearchPicker label="To centre" required value={dispatch.serviceCentreId} options={centreOptions} onChange={(serviceCentreId) => setDispatch({ ...dispatch, serviceCentreId })} placeholder="Choose the centre…" />
          <SearchPicker label="Spare" required value={dispatch.spareId} options={spareOptions} onChange={(spareId) => setDispatch({ ...dispatch, spareId })} placeholder="Find the spare…" />
          <label className="text-xs font-medium text-[var(--text-2)]">How many<input required min="1" step="1" type="number" className="input mt-1 w-full" value={dispatch.quantity} onChange={(e) => setDispatch({ ...dispatch, quantity: e.target.value })} /></label>
          <label className="text-xs font-medium text-[var(--text-2)]">Note<input className="input mt-1 w-full" value={dispatch.reason} onChange={(e) => setDispatch({ ...dispatch, reason: e.target.value })} placeholder="Transport, bill no…" /></label>
          <button disabled={saving} className="btn-primary justify-center sm:col-span-2 lg:col-span-4">Send: takes it out of the godown, adds it to the centre</button>
        </form>
      )}

      {loading ? <TableSkeleton rows={6} cols={4} /> : (
        <div className="card overflow-hidden">
          <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
            <div className="font-semibold">{centreId == null ? 'Central godown' : centreName}</div>
            <div className="text-xs text-[var(--text-4)]">{manage ? 'Type the count you have, then press Enter. ' : ''}{centreId == null ? 'Godown stock is fresh stock.' : 'Fresh = new, Used = taken out of customers’ products.'}</div>
          </div>
          <table className="w-full text-sm">
            <thead className="text-left text-[11px] uppercase tracking-wide text-[var(--text-4)]">
              <tr><th className="px-4 py-2 font-semibold">Spare</th>{centreId == null ? <><th className="w-28 px-2 py-2 text-right font-semibold">In godown</th><th className="w-28 px-2 py-2 text-right font-semibold">At centres</th></> : <><th className="w-28 px-2 py-2 text-right font-semibold">Fresh</th><th className="w-28 px-2 py-2 text-right font-semibold">Used</th></>}<th className="w-24 px-4 py-2 text-right font-semibold">Minimum</th></tr>
            </thead>
            {groups.length ? groups.map((g) => (
              <tbody key={g.name}>
                <tr className="border-t border-[var(--border)] bg-[var(--surface-2)]"><td colSpan={4} className="px-4 py-2 text-[13px] font-bold text-[var(--text)]">{g.name} <span className="font-normal text-[var(--text-4)]">· {g.rows.length} spare{g.rows.length === 1 ? '' : 's'}</span></td></tr>
                {g.rows.map((s) => (
                  <tr key={s.id} className="border-t border-[var(--border-soft,var(--border))]">
                    <td className="px-4 py-1.5"><div className="font-medium text-[var(--text)]">{s.item_name}</div>{s.item_code && !/^legacy-spare:/.test(String(s.item_code)) && <div className="text-[11px] text-[var(--text-4)]">{s.item_code}</div>}</td>
                    {centreId == null ? <>
                      <td className="px-2 py-1.5 text-right"><CountBox disabled={!manage} value={freshOf(s)} onSave={(v) => save(s, { fresh: v })} /></td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-[var(--text-3)]">{inCentres.get(Number(s.id)) || 0}</td>
                    </> : <>
                      <td className="px-2 py-1.5 text-right"><CountBox disabled={!manage} value={freshOf(s)} onSave={(v) => save(s, { fresh: v })} /></td>
                      <td className="px-2 py-1.5 text-right"><CountBox disabled={!manage} value={usedOf(s)} onSave={(v) => save(s, { used: v })} /></td>
                    </>}
                    <td className={`px-4 py-1.5 text-right tabular-nums ${isLow(s) ? 'font-semibold text-[var(--bad)]' : 'text-[var(--text-4)]'}`}>{n(s.min_level) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            )) : <tbody><tr><td colSpan={4} className="p-8 text-center text-[var(--text-4)]">{query || low ? 'No spare matches.' : 'No spares yet. Add them in Products & spares below.'}</td></tr></tbody>}
          </table>
        </div>
      )}
    </div>
  );
}
