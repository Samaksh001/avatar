import { fuzzyRank } from '../../service/fuzzy';
import React, { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../app/useAuth';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { downloadOperationalDocument, openEvidence } from './downloadOperationalDocument';
import CompanySelect from './CompanySelect';
import ReplacementStockPanel from './ReplacementStockPanel';
import Timeline from './Timeline';
import type { Company } from '../../types';
import { finishedReplacements } from '../../utils/complaintStage';

type Row = Record<string, any>;
const nextStatuses: Record<string, string[]> = {
  Requested: ['Verification', 'Documents Pending', 'Service Verification Required', 'Under review', 'Cancelled'],
  Verification: ['Documents Pending', 'Service Verification Required', 'Under review', 'Approved', 'Partially Approved', 'Rejected', 'Cancelled'],
  'Documents Pending': ['Verification', 'Under review', 'Cancelled'],
  'Service Verification Required': ['Verification', 'Under review', 'Cancelled'],
  'Under review': ['Approved', 'Partially Approved', 'Rejected', 'Cancelled'],
  Approved: ['Awaiting stock', 'Dispatch Pending', 'Dispatched', 'Cancelled'],
  'Partially Approved': ['Awaiting stock', 'Dispatch Pending', 'Dispatched', 'Cancelled'],
  'Awaiting stock': ['Dispatch Pending', 'Dispatched', 'Cancelled'],
  'Dispatch Pending': ['Dispatched', 'Cancelled'],
  Dispatched: ['Received', 'Cancelled'], Received: ['Closed'],
};
const bundleNextStatuses: Record<string, string[]> = {
  Picked: ['Packed', 'At retailer', 'With pickup', 'At transport', 'At office', 'Received', 'Partial', 'Missing', 'Cancelled'],
  Packed: ['At retailer', 'With pickup', 'At transport', 'At office', 'Received', 'Partial', 'Missing', 'Cancelled'],
  'At retailer': ['With pickup', 'At transport', 'At office', 'Received', 'Partial', 'Missing', 'Cancelled'],
  'With pickup': ['At retailer', 'At transport', 'At office', 'Received', 'Partial', 'Missing', 'Cancelled'],
  'At transport': ['At retailer', 'With pickup', 'At office', 'Received', 'Partial', 'Missing', 'Cancelled'],
  'At office': ['At retailer', 'With pickup', 'At transport', 'Received', 'Partial', 'Missing', 'Cancelled'],
  Partial: ['Received', 'Missing', 'Cancelled'],
  Missing: ['At office', 'Cancelled'], Received: [], Cancelled: [],
};
const receiptStatuses = new Set(['Received', 'Partial']);
const PLACES: [string, string][] = [['WITH_PICKUP', 'With pickup person'], ['AT_RETAILER', 'At retailer / shop'], ['AT_TRANSPORT', 'At transport'], ['AT_OFFICE', 'At office'], ['AT_GODOWN', 'At godown'], ['AT_HOME', 'At home'], ['OTHER', 'Other']];
const placeLabel = (v?: string | null) => PLACES.find(([k]) => k === String(v || '').toUpperCase().replace(/\s+/g, '_'))?.[1] || v || '—';
const PLACE_OF: Record<string, string> = { 'At retailer': 'AT_RETAILER', 'With pickup': 'WITH_PICKUP', 'At transport': 'AT_TRANSPORT', 'At office': 'AT_OFFICE' };
const realReason = (text: string) => (text.match(/\p{L}/gu) || []).length >= 10;
async function api(path: string, init?: RequestInit) {
  const token = getToken();
  const response = await fetch(`/api/customer-operations${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}
const tone = (status = '') => /closed|received|approved/i.test(status) ? 'bg-emerald-100 text-emerald-700' : /cancel|reject/i.test(status) ? 'bg-red-100 text-red-700' : /document|verification|review|await/i.test(status) ? 'bg-amber-100 text-amber-800' : 'bg-[var(--accent-soft-2)] text-[var(--accent-text)]';

const emptyCase = { company: '', retailerLedgerName: '', customerName: '', phone: '', requestedItemName: '', serialNumber: '', invoiceNumber: '', purchaseDate: '', warrantyStatus: 'Needs Verification', requestedQuantity: '1', priority: 'Normal', reason: '' };

export default function ReplacementCasePanel({ firm, companies, replacements, parcels, onChanged }: { firm: string; companies: Company[]; replacements: Row[]; parcels: Row[]; onChanged: () => Promise<void> }) {
  const { user } = useAuth(); const isAdmin = user?.role === 'Admin';
  const bundleNext = (status: string) => (status === 'Received' && isAdmin ? ['At office'] : bundleNextStatuses[status] || []);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'review' | 'closed'>('open');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(emptyCase);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [events, setEvents] = useState<Row[]>([]);
  const [attachments, setAttachments] = useState<Row[]>([]);
  const [bundles, setBundles] = useState<Row[]>([]);
  const [bundleItems, setBundleItems] = useState<Record<number, Row[]>>({});
  const [bundleFollowUps, setBundleFollowUps] = useState<Record<number, Row[]>>({});
  const [showBundleForm, setShowBundleForm] = useState(false);
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [bundleForm, setBundleForm] = useState({ code: '', holdingLocation: '', transportName: '', lrNumber: '', notes: '' });
  const [itemDraft, setItemDraft] = useState<Record<number, { itemName: string; quantity: string; remark: string }>>({});
  const [followUpDraft, setFollowUpDraft] = useState<Record<number, string>>({});
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [deleting, setDeleting] = useState(false); const [cleanWord, setCleanWord] = useState('');

  const selected = useMemo(() => replacements.find((row) => row.id === selectedId) || null, [replacements, selectedId]);

  const caseFirm = (id: unknown) => String(replacements.find((row) => String(row.id) === String(id))?.sourceFirm || firm);
  const pick = (id: number) => { setSelectedId(id); setError(''); setNotice(''); };

  const loadDetail = async (id: number) => {
    const q = `?firm=${encodeURIComponent(caseFirm(id))}`;
    try {
      const [eventsResult, attachmentsResult, bundlesResult] = await Promise.all([
        api(`/replacements/${id}/events${q}`),
        api(`/replacements/${id}/attachments${q}`),
        api(`/replacement-bundles${q}${firm === '__combined__' ? '&allCompanies=1' : ''}`),
      ]);
      setEvents(eventsResult.rows || []);
      setAttachments(attachmentsResult.rows || []);
      const mine = (bundlesResult.rows || []).filter((b: Row) => b.replacement_id === id);
      setBundles(mine);
      const itemsByBundle: Record<number, Row[]> = {}; const followUpsByBundle: Record<number, Row[]> = {};
      await Promise.all(mine.map(async (bundle: Row) => {
        const [itemsResult, followUpsResult] = await Promise.all([
          api(`/replacement-bundles/${bundle.id}/items${q}`),
          api(`/replacement-bundles/${bundle.id}/follow-ups${q}`),
        ]);
        itemsByBundle[bundle.id] = itemsResult.rows || []; followUpsByBundle[bundle.id] = followUpsResult.rows || [];
      }));
      setBundleItems(itemsByBundle); setBundleFollowUps(followUpsByBundle);
    } catch (e: any) { setError(e.message); }
  };
  useEffect(() => { if (selectedId) void loadDetail(selectedId); }, [selectedId, firm]);

  const finished = useMemo(() => finishedReplacements(replacements, parcels), [replacements, parcels]);
  const filtered = useMemo(() => {
    return fuzzyRank(replacements.filter((row) => {
      if (statusFilter === 'open' && finished.has(Number(row.id))) return false;
      if (statusFilter === 'closed' && !finished.has(Number(row.id))) return false;
      if (statusFilter === 'review' && !row.review_required) return false;
      return true;
    }).sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()), query, (row) => [row.reference, row.customer_name, row.retailer_ledger_name, row.phone, row.requested_item_name, row.serial_number, row.invoice_number, row.status,
      ...parcels.filter((b: Row) => Number(b.replacement_id) === Number(row.id)).flatMap((b: Row) => [b.code, b.lr_number, b.notes, b.item_names, b.picked_by_name, b.transport_name])]);
  }, [replacements, parcels, finished, query, statusFilter]);

  /** One save at a time: a second click while the first is on its way does nothing. */
  const saveOnce = async (work: (requestId: string) => Promise<void>) => {
    if (busy.current) return;
    busy.current = true; setSaving(true);
    try { await work(`${Date.now()}-${Math.random().toString(36).slice(2)}`); } finally { busy.current = false; setSaving(false); }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const { company, ...rest } = form; const target = firm === '__combined__' ? company : firm;
    if (!target) { setNotice(''); setError('Choose the company this shop buys from.'); return; }
    await saveOnce(async (requestId) => { try { const result = await api('/replacements', { method: 'POST', body: JSON.stringify({ firm: target, requestId, ...rest, requestedQuantity: Number(form.requestedQuantity) }) }); setForm(emptyCase); setShowCreate(false); setNotice(result.reviewRequired ? `Case created for review with ${result.riskFlags.length} risk flag(s).` : 'Direct replacement case created.'); setError(''); await onChanged(); } catch (e: any) { setError(e.message); } });
  };
  const move = async (row: Row, status: string) => {
    if (!status) return;
    const body: Row = { firm: caseFirm(row.id), status };
    if (/Approved/.test(status)) {
      const asked = Math.max(1, Number(row.requested_quantity) || 1);
      const typed = window.prompt(`Approved quantity (1 to ${asked})`, String(asked)); if (typed === null) return;
      const amount = Number(typed.trim());
      if (!typed.trim() || !Number.isInteger(amount) || amount < 1 || amount > asked) { setNotice(''); setError(`Approve a whole number from 1 to ${asked}, the quantity that was asked for.`); return; }
      body.approvedQuantity = amount;
    }
    if (status === 'Dispatched') { const reference = window.prompt('Dispatch / courier reference'); if (!reference) return; body.dispatchReference = reference;
      if (!(Number(row.stock_reserved_quantity) > 0)) {
        const why = window.prompt('No replacement stock is reserved for this case, so stock will not go down. Why is it sent without stock? (10 letters or more)'); if (why === null) return;
        if (!realReason(why)) { setNotice(''); setError('Reserve replacement stock first, or write why it is sent without stock (10 letters or more).'); return; }
        body.note = why;
      }
    }
    if (['Rejected', 'Cancelled', 'Closed'].includes(status)) { const note = window.prompt(`${status} reason / note`); if (!note) return; body.note = note; }
    try { await api(`/replacements/${row.id}/status`, { method: 'POST', body: JSON.stringify(body) }); setNotice(`Replacement moved to ${status}.`); setError(''); await onChanged(); if (selectedId === row.id) await loadDetail(row.id); } catch (e: any) { setError(e.message); }
  };
  const download = async (row: Row) => { try { await downloadOperationalDocument(caseFirm(row.id), 'replacement_acknowledgement', row.id); setNotice('Replacement acknowledgement generated and downloaded.'); setError(''); } catch (e: any) { setError(e.message); } };
  const deleteOne = async (row: Row) => {
    const scopedFirm = row.sourceFirm || firm; if (!isAdmin || deleting || !window.confirm(`Delete ${row.reference || 'this request'} with its parcels, history and follow-ups? An Admin can put it back from Replacement management, Clean up, Recently deleted.`)) return;
    setDeleting(true); try { await api(`/replacements/${row.id}/delete`, { method: 'POST', body: JSON.stringify({ firm: scopedFirm }) }); setSelectedId(null); setEvents([]); setAttachments([]); setBundles([]); setNotice(`Deleted ${row.reference || 'replacement request'}.`); setError(''); await onChanged(); } catch (e: any) { setError(e.message); } finally { setDeleting(false); }
  };
  const deleteAll = async () => {
    if (!isAdmin || deleting || !replacements.length || cleanWord.trim().toUpperCase() !== 'DELETE') return;
    const scopes = firm === '__combined__' ? [...new Set(replacements.map((row) => String(row.sourceFirm || '')).filter(Boolean))] : [firm];
    setDeleting(true); setCleanWord(''); try { const results = await Promise.all(scopes.map((scope) => api('/replacements/delete-all', { method: 'POST', body: JSON.stringify({ firm: scope, confirm: 'DELETE' }) }))); const deleted = results.reduce((sum, result) => sum + Number(result.deleted || 0), 0); setSelectedId(null); setEvents([]); setAttachments([]); setBundles([]); setNotice(`Deleted ${deleted} replacement request(s).`); setError(''); await onChanged(); } catch (e: any) { setError(e.message); } finally { setDeleting(false); }
  };

  const createBundle = async (event: FormEvent) => {
    event.preventDefault(); if (!selected) return;
    await saveOnce(async (requestId) => { try { const result = await api('/replacement-bundles', { method: 'POST', body: JSON.stringify({ requestId, firm: caseFirm(selected.id), replacementId: selected.id, ...bundleForm }) }); setBundleForm({ code: '', holdingLocation: '', transportName: '', lrNumber: '', notes: '' }); setShowBundleForm(false); setNotice(`Parcel created — code ${result.code}. Write this on the physical package; it will be required, blind, at receipt.`); await loadDetail(selected.id); } catch (e: any) { setError(e.message); } });
  };
  const moveBundle = async (bundle: Row, status: string) => {
    if (!status) return;
    const body: Row = { firm: caseFirm(bundle.replacement_id), status, holdingLocation: PLACE_OF[status] || (receiptStatuses.has(status) ? 'AT_OFFICE' : bundle.holding_location), transportName: bundle.transport_name, lrNumber: bundle.lr_number };
    if (receiptStatuses.has(status)) {
      const presented = window.prompt(`Enter the code written on this parcel to confirm ${status === 'Partial' ? 'partial receipt' : 'receipt'} (leave blank, then confirm override, only if the code is lost/illegible):`);
      if (presented === null) return;
      if (presented.trim()) body.presentedCode = presented.trim();
      else { const overrideReason = window.prompt('No code entered. Why is it received without the code? (10 letters or more, kept in the record)'); if (overrideReason === null) return; if (!realReason(overrideReason)) { setNotice(''); setError('Write a real reason (10 letters or more) for receiving without the code.'); return; } body.overrideReason = overrideReason; }
    } else if (status === 'Cancelled' || status === 'Missing') { const note = window.prompt(`${status} note`); if (!note) return; body.note = note; }
    try { await api(`/replacement-bundles/${bundle.id}/status`, { method: 'POST', body: JSON.stringify(body) }); setNotice(`Parcel moved to ${status}.`); if (selectedId) await loadDetail(selectedId); } catch (e: any) { setError(e.message); }
  };
  const addItem = async (bundle: Row) => {
    const draft = itemDraft[bundle.id]; if (!draft?.itemName?.trim()) return;
    const quantity = Number(draft.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) { setNotice(''); setError('Write how many pieces: a whole number, 1 or more.'); return; }
    await saveOnce(async (requestId) => { try { await api(`/replacement-bundles/${bundle.id}/items`, { method: 'POST', body: JSON.stringify({ requestId, firm: caseFirm(bundle.replacement_id), items: [{ itemName: draft.itemName, quantity, remark: draft.remark }] }) }); setItemDraft((current) => ({ ...current, [bundle.id]: { itemName: '', quantity: '1', remark: '' } })); setError(''); if (selectedId) await loadDetail(selectedId); await onChanged(); } catch (e: any) { setError(e.message); } });
  };
  const addFollowUp = async (bundle: Row) => {
    const note = followUpDraft[bundle.id]; if (!note?.trim()) return;
    await saveOnce(async (requestId) => { try { await api(`/replacement-bundles/${bundle.id}/follow-ups`, { method: 'POST', body: JSON.stringify({ requestId, firm: caseFirm(bundle.replacement_id), note }) }); setFollowUpDraft((current) => ({ ...current, [bundle.id]: '' })); if (selectedId) await loadDetail(selectedId); } catch (e: any) { setError(e.message); } });
  };
  const upload = async (id: number, file?: File) => { if (!file) return; try { const data = new FormData(); data.append('firm', caseFirm(id)); data.append('file', file); const token = getToken(); const response = await fetch(`/api/customer-operations/replacements/${id}/attachments`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: data }); const body = await response.json().catch(() => ({})); if (!response.ok || body.ok === false) throw new Error(body.error || 'Upload failed'); setNotice('Replacement evidence saved.'); await loadDetail(id); } catch (e: any) { setError(e.message); } };

  const answer = (error || notice) ? <div role="status" className={`sticky top-[72px] z-10 rounded-lg border px-3 py-2 text-sm ${error ? 'border-[var(--bad-line)] bg-[var(--bad-bg)] text-[var(--bad)]' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{error || notice}</div> : null;

  return <div className="space-y-4">
    {!showCreate && !selected && answer}
    <ReplacementStockPanel firm={firm === '__combined__' ? String(replacements[0]?.sourceFirm || firm) : firm} replacements={replacements} onChanged={onChanged} />

    <div className="flex flex-wrap items-center gap-2">
      <input className="input w-full max-w-xs" placeholder="Search CN, party, phone, item, serial…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="flex flex-wrap gap-1">
        {([['open', `Open (${replacements.length - finished.size})`], ['review', 'Needs review'], ['closed', `Received or closed (${finished.size})`], ['all', 'All']] as const).map(([id, label]) => <button key={id} className={statusFilter === id ? 'btn-primary text-xs' : 'btn-outline text-xs'} onClick={() => setStatusFilter(id)}>{label}</button>)}
      </div>
      <div className="ml-auto flex flex-wrap gap-2"><button type="button" className="btn-primary text-xs" onClick={() => setShowCreate((s) => !s)}>{showCreate ? 'Close' : '+ Direct request'}</button></div>
    </div>

    {showCreate && <form className="card grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-4" onSubmit={submit}>
      <div className="md:col-span-2 xl:col-span-4"><h2 className="font-semibold">Direct replacement request</h2><p className="mt-1 text-xs text-[var(--text-3)]">Use this when a retailer request does not originate from a service complaint. Serial and invoice checks only flag review risk; they never accuse a customer.</p></div>
      {answer && <div className="md:col-span-2 xl:col-span-4">{answer}</div>}
      {firm === '__combined__' && <CompanySelect companies={companies} value={form.company} onChange={(company) => setForm({ ...form, company })} label="Company *" unknown="Choose the company…" />}
      <label className="text-xs font-medium text-[var(--text-2)]">Retailer ledger<input className="input mt-1 w-full" value={form.retailerLedgerName} onChange={(e) => setForm({ ...form, retailerLedgerName: e.target.value })} /></label>
      <label className="text-xs font-medium text-[var(--text-2)]">Customer name *<input required className="input mt-1 w-full" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} /></label>
      <label className="text-xs font-medium text-[var(--text-2)]">Phone<input className="input mt-1 w-full" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
      <label className="text-xs font-medium text-[var(--text-2)]">Avatar product *<input required className="input mt-1 w-full" value={form.requestedItemName} onChange={(e) => setForm({ ...form, requestedItemName: e.target.value })} /></label>
      <label className="text-xs font-medium text-[var(--text-2)]">Serial / QR<input className="input mt-1 w-full" value={form.serialNumber} onChange={(e) => setForm({ ...form, serialNumber: e.target.value })} /></label>
      <label className="text-xs font-medium text-[var(--text-2)]">Invoice number<input className="input mt-1 w-full" value={form.invoiceNumber} onChange={(e) => setForm({ ...form, invoiceNumber: e.target.value })} /></label>
      <label className="text-xs font-medium text-[var(--text-2)]">Purchase date<input type="date" className="input mt-1 w-full" value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })} /></label>
      <label className="text-xs font-medium text-[var(--text-2)]">Warranty<select className="input mt-1 w-full" value={form.warrantyStatus} onChange={(e) => setForm({ ...form, warrantyStatus: e.target.value })}><option>Needs Verification</option><option>Likely In Warranty</option><option>Out of Warranty</option><option>Warranty Approved</option></select></label>
      <label className="text-xs font-medium text-[var(--text-2)]">Requested quantity<input required min="1" step="1" type="number" className="input mt-1 w-full" value={form.requestedQuantity} onChange={(e) => setForm({ ...form, requestedQuantity: e.target.value })} /></label>
      <label className="text-xs font-medium text-[var(--text-2)]">Priority<select className="input mt-1 w-full" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}><option>Normal</option><option>High</option><option>Urgent</option></select></label>
      <label className="text-xs font-medium text-[var(--text-2)] md:col-span-2">Reason *<input required className="input mt-1 w-full" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
      <button className="btn-primary justify-center self-end" disabled={saving}>{saving ? 'Saving…' : 'Create replacement case'}</button>
    </form>}

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_460px]">
      <div className="card overflow-auto">
        <table className="w-full text-sm">
          <thead className="bg-[var(--surface-2)] text-left text-xs uppercase tracking-wide text-[var(--text-3)]"><tr><th className="p-3">Case</th><th className="p-3">Customer</th><th className="p-3">Product</th><th className="p-3">Review</th><th className="p-3">Status</th></tr></thead>
          <tbody>{filtered.length ? filtered.map((row) => <tr key={row.id} onClick={() => pick(row.id)} className={`cursor-pointer border-t border-[var(--border)] align-top hover:bg-[var(--surface-2)] ${selectedId === row.id ? 'bg-[var(--accent-soft)]' : ''}`}>
            <td className="p-3 font-medium">{row.reference}<div className="text-xs text-[var(--text-4)]">{row.complaint_reference || 'Direct request'}</div></td>
            <td className="p-3">{row.retailer_ledger_name || row.customer_name || '—'}<div className="text-xs text-[var(--text-4)]">{row.phone || ''}</div></td>
            <td className="p-3">{row.requested_item_name || row.product_name || '—'}<div className="text-xs text-[var(--text-4)]">Qty {row.approved_quantity ?? row.requested_quantity ?? 1}{row.parcel_pieces != null && Number(row.parcel_pieces) !== Number(row.approved_quantity ?? row.requested_quantity ?? 1) ? ` · in parcel ${row.parcel_pieces}` : ''}</div></td>
            <td className="p-3">{row.risk_flags?.length ? <span className={`chip ${row.risk_flags.some((f: Row) => f.severity === 'critical') ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>{row.risk_flags.length} flag(s)</span> : <span className="chip bg-emerald-100 text-emerald-700">Clean</span>}</td>
            <td className="p-3"><span className={`chip ${tone(row.status)}`}>{row.status}</span></td>
          </tr>) : <tr><td className="p-8 text-center text-[var(--text-4)]" colSpan={5}>No replacement cases match this view.</td></tr>}</tbody>
        </table>
      </div>

      <div className="card p-4">
        {!selected ? <div className="grid h-full min-h-64 place-items-center text-sm text-[var(--text-4)]">Select a case to see full details.</div> : <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div><div className="text-lg font-semibold text-[var(--text)]">{selected.reference}</div><span className={`chip mt-1 ${tone(selected.status)}`}>{selected.status}</span></div>
            <div className="flex flex-wrap items-center justify-end gap-2"><select className="input text-xs" value="" disabled={!nextStatuses[selected.status]?.length || deleting} onChange={(e) => move(selected, e.target.value)}><option value="">Move…</option>{(nextStatuses[selected.status] || []).map((status) => <option key={status}>{status}</option>)}</select>{isAdmin && <button type="button" disabled={deleting} className="btn-outline text-xs text-red-600 hover:border-red-300 hover:bg-red-50" onClick={() => void deleteOne(selected)}>Delete request</button>}</div>
          </div>
          {!showCreate && answer}

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><div className="label">Customer</div><div>{selected.retailer_ledger_name || selected.customer_name || '—'}</div><div className="text-xs text-[var(--text-4)]">{selected.phone}</div></div>
            <div><div className="label">Product</div><div>{selected.requested_item_name || selected.product_name || '—'}</div><div className="text-xs text-[var(--text-4)]">Serial {selected.serial_number || 'missing'} · Invoice {selected.invoice_number || 'missing'}</div></div>
            <div><div className="label">Quantity</div><div>{selected.approved_quantity ?? selected.requested_quantity ?? 1} <span className="text-xs text-[var(--text-4)]">(requested {selected.requested_quantity ?? 1})</span>{selected.parcel_pieces != null && <div className="text-xs text-[var(--text-3)]">In parcel: {selected.parcel_pieces}</div>}</div></div>
            <div><div className="label">Warranty</div><div>{selected.warranty_status || 'Needs Verification'}</div></div>
          </div>

          {selected.risk_flags?.length ? <div className="space-y-1">{selected.risk_flags.map((flag: Row) => <div key={flag.code} className={`rounded-lg px-3 py-2 text-xs ${flag.severity === 'critical' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>{flag.label}</div>)}</div> : <div className="chip bg-emerald-100 text-emerald-700">No duplicate/fraud signal</div>}

          <div className="flex flex-wrap gap-2"><button className="btn-outline text-xs" onClick={() => download(selected)}>Acknowledgement PDF</button></div>

          <div>
            <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Evidence ({attachments.length})</h3><label className="btn-outline cursor-pointer text-xs">Attach<input className="hidden" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => upload(selected.id, e.target.files?.[0])} /></label></div>
            {attachments.length ? <div className="flex flex-wrap gap-2">{attachments.map((file) => <button type="button" key={file.id} onClick={() => openEvidence(`/replacement-attachments/${file.id}/download?firm=${encodeURIComponent(caseFirm(selected.id))}`, file.filename).catch((e: any) => setError(e.message))} className="chip bg-[var(--surface-3)] text-[var(--text-2)] hover:bg-[var(--surface-3)]">📎 {file.filename}</button>)}</div> : <div className="text-xs text-[var(--text-4)]">No evidence uploaded yet.</div>}
          </div>

          { }
          <div>
            <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Parcel & receipt</h3><button className="btn-outline text-xs" onClick={() => setShowBundleForm((s) => !s)}>{showBundleForm ? 'Close' : '+ New parcel'}</button></div>
            {showBundleForm && <form className="mb-3 grid gap-2 rounded-lg border border-[var(--border)] p-3 md:grid-cols-2" onSubmit={createBundle}>
              <label className="text-xs font-medium text-[var(--text-2)]">Code (blank = auto-generate)<input className="input mt-1 w-full" value={bundleForm.code} onChange={(e) => setBundleForm({ ...bundleForm, code: e.target.value })} /></label>
              <label className="text-xs font-medium text-[var(--text-2)]">Pickup / holding location *<select required className="input mt-1 w-full" value={bundleForm.holdingLocation} onChange={(e) => setBundleForm({ ...bundleForm, holdingLocation: e.target.value })}><option value="">Pick the place…</option>{PLACES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
              <label className="text-xs font-medium text-[var(--text-2)]">Transport / courier<input className="input mt-1 w-full" value={bundleForm.transportName} onChange={(e) => setBundleForm({ ...bundleForm, transportName: e.target.value })} /></label>
              <label className="text-xs font-medium text-[var(--text-2)]">LR / tracking no.<input className="input mt-1 w-full" value={bundleForm.lrNumber} onChange={(e) => setBundleForm({ ...bundleForm, lrNumber: e.target.value })} /></label>
              <label className="text-xs font-medium text-[var(--text-2)] md:col-span-2">Notes<input className="input mt-1 w-full" value={bundleForm.notes} onChange={(e) => setBundleForm({ ...bundleForm, notes: e.target.value })} /></label>
              <button className="btn-primary justify-center md:col-span-2" disabled={saving}>{saving ? 'Saving…' : 'Create parcel'}</button>
            </form>}
            {bundles.length ? <div className="space-y-3">{bundles.map((bundle) => <div key={bundle.id} className="rounded-lg border border-[var(--border)] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><span className="font-mono text-sm font-semibold" title={bundle.code_hidden ? 'Read the code from the parcel itself.' : undefined}>{bundle.code_hidden ? '••••' : bundle.code}</span><span className={`chip ml-2 ${tone(bundle.status)}`}>{bundle.status}</span>{bundle.code_verified_at && <span className="ml-2 text-xs text-emerald-600">✓ code-verified</span>}</div>
                <select className="input text-xs" value="" disabled={!bundleNext(bundle.status).length} onChange={(e) => moveBundle(bundle, e.target.value)}><option value="">Move…</option>{bundleNext(bundle.status).map((status) => <option key={status}>{status}</option>)}</select>
              </div>
              <div className="mt-1 text-xs text-[var(--text-3)]">{placeLabel(bundle.holding_location)}{bundle.transport_name ? ` · ${bundle.transport_name}` : ''}{bundle.lr_number ? ` · LR ${bundle.lr_number}` : ''}</div>

              <div className="mt-2"><div className="text-xs font-semibold text-[var(--text-3)]">Contents</div>
                {(bundleItems[bundle.id] || []).map((item) => <div key={item.id} className="text-xs text-[var(--text-2)]">{item.quantity}× {item.item_name}{item.remark ? ` — ${item.remark}` : ''}</div>)}
                <div className="mt-1 flex flex-wrap gap-1">
                  <input className="input w-32 text-xs" placeholder="Item" value={itemDraft[bundle.id]?.itemName || ''} onChange={(e) => setItemDraft((c) => ({ ...c, [bundle.id]: { itemName: e.target.value, quantity: c[bundle.id]?.quantity || '1', remark: c[bundle.id]?.remark || '' } }))} />
                  <input className="input w-14 text-xs" type="number" min="1" placeholder="Qty" value={itemDraft[bundle.id]?.quantity || '1'} onChange={(e) => setItemDraft((c) => ({ ...c, [bundle.id]: { itemName: c[bundle.id]?.itemName || '', quantity: e.target.value, remark: c[bundle.id]?.remark || '' } }))} />
                  <button className="btn-outline text-xs" disabled={saving} onClick={() => addItem(bundle)}>Add</button>
                </div>
              </div>

              <div className="mt-2"><div className="text-xs font-semibold text-[var(--text-3)]">Follow-ups</div>
                {(bundleFollowUps[bundle.id] || []).map((f) => <div key={f.id} className="text-xs text-[var(--text-3)]">{new Date(f.created_at).toLocaleDateString()} · {f.note}</div>)}
                <div className="mt-1 flex gap-1"><input className="input flex-1 text-xs" placeholder="Add a note…" value={followUpDraft[bundle.id] || ''} onChange={(e) => setFollowUpDraft((c) => ({ ...c, [bundle.id]: e.target.value }))} /><button className="btn-outline text-xs" disabled={saving} onClick={() => addFollowUp(bundle)}>Add</button></div>
              </div>
            </div>)}</div> : <div className="text-xs text-[var(--text-4)]">No parcel created for this case yet.</div>}
          </div>

          <div><h3 className="mb-2 text-sm font-semibold">History</h3><Timeline events={events} /></div>
        </div>}
      </div>
    </div>
    { }
    {isAdmin && <details className="card p-3 text-sm">
      <summary className="cursor-pointer font-semibold text-[var(--text-2)]">Clean up (Admin)</summary>
      <div className="mt-3 rounded-lg border border-[var(--bad-line)] bg-[var(--bad-bg)] p-3">
        <div className="font-medium text-[var(--bad)]">Delete every replacement request of {firm === '__combined__' ? 'all companies' : 'this company'} ({replacements.length} shown here)</div>
        <p className="mt-1 text-xs text-[var(--text-3)]">They are removed with their parcels, history and follow-ups. An Admin can put them back from Replacement management, Clean up, Recently deleted.</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input className="input w-40 text-xs" placeholder="Type DELETE" value={cleanWord} onChange={(e) => setCleanWord(e.target.value)} />
          <button type="button" disabled={deleting || !replacements.length || cleanWord.trim().toUpperCase() !== 'DELETE'} className="btn-outline text-xs text-red-600 hover:border-red-300 hover:bg-red-50" onClick={() => void deleteAll()}>{deleting ? 'Deleting…' : 'Delete all requests'}</button>
        </div>
      </div>
    </details>}
  </div>;
}
