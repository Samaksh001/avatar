import React, { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

type Row = Record<string, any>;

async function api(path: string, init?: RequestInit) {
  const token = getToken();
  const response = await fetch(`/api/customer-operations${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}

const eligibleStatuses = ['Approved', 'Partially Approved', 'Awaiting stock', 'Dispatch Pending'];

export default function ReplacementStockPanel({ firm, replacements, onChanged }: { firm: string; replacements: Row[]; onChanged: () => Promise<void> }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [form, setForm] = useState({ itemName: '', itemCode: '', quantityDelta: '', minLevel: '0', reason: '' });
  const [allocation, setAllocation] = useState({ replacementId: '', inventoryId: '', quantity: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!firm || firm === '__combined__') return;
    try {
      const result = await api(`/replacement-stock?firm=${encodeURIComponent(firm)}`);
      setRows(result.rows || []);
      setError('');
    } catch (e: any) { setError(e.message); }
  }, [firm]);

  useEffect(() => { void load(); }, [load, replacements]);

  const eligibleCases = useMemo(
    () => replacements.filter((row) => eligibleStatuses.includes(row.status) && Number(row.stock_reserved_quantity || 0) === 0),
    [replacements],
  );
  const reservedCases = useMemo(() => replacements.filter((row) => Number(row.stock_reserved_quantity || 0) > 0), [replacements]);

  const refresh = async (message: string) => {
    setNotice(message);
    setError('');
    await Promise.all([load(), onChanged()]);
  };

  const adjust = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/replacement-stock/adjust', { method: 'POST', body: JSON.stringify({ firm, ...form, quantityDelta: Number(form.quantityDelta), minLevel: Number(form.minLevel) }) });
      setForm({ itemName: '', itemCode: '', quantityDelta: '', minLevel: '0', reason: '' });
      await refresh('Replacement stock updated with an audited movement.');
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const reserve = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api(`/replacements/${allocation.replacementId}/stock`, { method: 'POST', body: JSON.stringify({ firm, action: 'reserve', inventoryId: Number(allocation.inventoryId), quantity: allocation.quantity ? Number(allocation.quantity) : undefined }) });
      setAllocation({ replacementId: '', inventoryId: '', quantity: '' });
      await refresh('Replacement stock reserved for the approved case.');
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  const release = async (replacementId: number) => {
    setBusy(true);
    try {
      await api(`/replacements/${replacementId}/stock`, { method: 'POST', body: JSON.stringify({ firm, action: 'release', reason: 'Released by replacement desk' }) });
      await refresh('Replacement stock reservation released.');
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };

  return <div className="card overflow-hidden">
    <div className="border-b border-[var(--border)] p-4"><h2 className="font-semibold">Replacement stock pool</h2><p className="mt-1 text-xs text-[var(--text-3)]">Kept separate from saleable stock. Approved-case demand drives shortage; dispatch automatically consumes its reservation.</p></div>
    {(error || notice) && <div className={`m-4 rounded border px-3 py-2 text-sm ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{error || notice}</div>}
    <div className="grid gap-4 border-b border-[var(--border)] p-4 xl:grid-cols-2">
      <form className="grid gap-2 md:grid-cols-2" onSubmit={adjust}><h3 className="font-medium md:col-span-2">Stock inward / correction</h3><input required className="input" placeholder="Replacement product" value={form.itemName} onChange={(e) => setForm((current) => ({ ...current, itemName: e.target.value }))} /><input className="input" placeholder="Item code" value={form.itemCode} onChange={(e) => setForm((current) => ({ ...current, itemCode: e.target.value }))} /><input required type="number" step="1" className="input" placeholder="Quantity change (+/-)" value={form.quantityDelta} onChange={(e) => setForm((current) => ({ ...current, quantityDelta: e.target.value }))} /><input min="0" type="number" step="1" className="input" placeholder="Minimum level" value={form.minLevel} onChange={(e) => setForm((current) => ({ ...current, minLevel: e.target.value }))} /><input className="input md:col-span-2" placeholder="Movement reason" value={form.reason} onChange={(e) => setForm((current) => ({ ...current, reason: e.target.value }))} /><button disabled={busy} className="btn-primary justify-center md:col-span-2">Update replacement stock</button></form>
      <form className="grid gap-2 md:grid-cols-2" onSubmit={reserve}><h3 className="font-medium md:col-span-2">Reserve against approved case</h3><select required className="input md:col-span-2" value={allocation.replacementId} onChange={(e) => { const selected = replacements.find((row) => String(row.id) === e.target.value); const match = rows.find((row) => String(row.item_name).toLowerCase() === String(selected?.replacement_item_name || selected?.requested_item_name || '').toLowerCase()); setAllocation((current) => ({ ...current, replacementId: e.target.value, inventoryId: match ? String(match.id) : '', quantity: String(selected?.approved_quantity || selected?.requested_quantity || '') })); }}><option value="">Approved replacement case</option>{eligibleCases.map((row) => <option key={row.id} value={row.id}>{row.reference} — {row.replacement_item_name || row.requested_item_name} ({row.approved_quantity || row.requested_quantity})</option>)}</select><select required className="input" value={allocation.inventoryId} onChange={(e) => setAllocation((current) => ({ ...current, inventoryId: e.target.value }))}><option value="">Stock pool</option>{rows.map((row) => <option key={row.id} value={row.id}>{row.item_name} — {row.available} available</option>)}</select><input required min="1" type="number" step="1" className="input" placeholder="Reserve quantity" value={allocation.quantity} onChange={(e) => setAllocation((current) => ({ ...current, quantity: e.target.value }))} /><button disabled={busy} className="btn-outline justify-center md:col-span-2">Reserve for case</button></form>
    </div>
    <div className="overflow-auto"><table className="w-full text-sm"><thead className="bg-[var(--surface-2)] text-left text-xs uppercase tracking-wide text-[var(--text-3)]"><tr><th className="p-3">Product</th><th className="p-3">On hand</th><th className="p-3">Reserved</th><th className="p-3">Available</th><th className="p-3">Approved demand</th><th className="p-3">Shortage</th></tr></thead><tbody>{rows.length ? rows.map((row) => <tr key={row.id} className="border-t border-[var(--border)]"><td className="p-3 font-medium">{row.item_name}<div className="text-xs text-[var(--text-4)]">Min {row.min_level || 0}</div></td><td className="p-3">{row.on_hand}</td><td className="p-3">{row.reserved}</td><td className="p-3">{row.available}</td><td className="p-3">{row.pending_approved}</td><td className="p-3"><span className={`chip ${row.risk === 'Critical' ? 'bg-red-100 text-red-700' : row.risk === 'Low' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'}`}>{row.shortage ? `${row.shortage} short` : row.risk}</span></td></tr>) : <tr><td colSpan={6} className="p-8 text-center text-[var(--text-4)]">No dedicated replacement stock recorded.</td></tr>}</tbody></table></div>
    {reservedCases.length > 0 && <div className="border-t border-[var(--border)] p-4"><h3 className="mb-2 text-sm font-medium">Active reservations</h3><div className="flex flex-wrap gap-2">{reservedCases.map((row) => <div key={row.id} className="flex items-center gap-2 rounded border border-[var(--border)] px-3 py-2 text-xs"><span>{row.reference}: {row.stock_reserved_quantity} × {row.replacement_item_name || row.requested_item_name}</span><button disabled={busy} className="text-red-600 hover:underline" onClick={() => void release(row.id)}>Release</button></div>)}</div></div>}
  </div>;
}
