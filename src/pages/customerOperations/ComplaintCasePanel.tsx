import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { downloadOperationalDocument, openEvidence } from './downloadOperationalDocument';
import CompanySelect from './CompanySelect';
import ComplaintCleanUp from './ComplaintCleanUp';
import Timeline from './Timeline';
import { ReasonForm, oneTimeKey, serviceApi as api, techniciansFor, useServiceRights } from './serviceBits';
import type { Company } from '../../types';
import { isLateComplaint, lateDays } from '../../utils/complaintStage';

type Row = Record<string, any>;
const nextStatuses: Record<string, string[]> = {
  New: ['Verification Pending', 'Assigned', 'Technician Assigned', 'Escalated', 'Rejected', 'Cancelled'],
  'Verification Pending': ['Assigned', 'Technician Assigned', 'Escalated', 'Rejected', 'Cancelled'],
  Assigned: ['Technician Assigned', 'Visit scheduled', 'In progress', 'Spare Required', 'Escalated', 'Cancelled'],
  'Technician Assigned': ['Visit scheduled', 'In progress', 'Spare Required', 'Escalated', 'Cancelled'],
  'Visit scheduled': ['In progress', 'Escalated', 'Cancelled'],
  'In progress': ['Spare Required', 'Awaiting spare', 'Resolved', 'Customer Confirmation Pending', 'Replacement recommended', 'Escalated', 'Cancelled'],
  'Spare Required': ['Awaiting spare', 'In progress', 'Replacement recommended', 'Escalated', 'Cancelled'],
  'Awaiting spare': ['In progress', 'Replacement recommended', 'Escalated', 'Cancelled'],
  'Replacement recommended': ['Resolved', 'Customer Confirmation Pending', 'Escalated', 'Cancelled'],
  Resolved: ['Customer Confirmation Pending', 'Closed', 'In progress', 'Escalated'],
  'Customer Confirmation Pending': ['Closed', 'In progress', 'Escalated'],
  Escalated: ['Assigned', 'Technician Assigned', 'In progress', 'Resolved', 'Replacement recommended', 'Cancelled'],
};
const finalStatuses = new Set(['Closed', 'Rejected', 'Cancelled']);
const isLate = (row: Row) => isLateComplaint(row.status, row.created_at);
const initialForm = { company: '', customerName: '', retailerLedgerName: '', phone: '', address: '', city: '', area: '', productName: '', productCategory: '', model: '', serialNumber: '', invoiceNumber: '', purchaseDate: '', warrantyStatus: 'Needs Verification', issueText: '', serviceCentreId: '', priority: 'Normal' };
const initialAssessment = { address: '', city: '', area: '', productCategory: '', model: '', invoiceNumber: '', purchaseDate: '', warrantyStatus: 'Needs Verification', suspectedIssue: '', diagnosisConfidence: '', suggestedParts: '', troubleshooting: '', note: '' };

const short = (text: unknown, max = 80) => { const s = String(text || ''); return s.length > max ? `${s.slice(0, max)}…` : s; };
const digits = (v: unknown) => String(v || '').replace(/\D/g, '').slice(-10);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const maxOf: Record<string, number> = { customerName: 120, retailerLedgerName: 120, phone: 16, address: 300 };

/** Asks for what the next step needs: a reason, a technician, or the time of the visit. */
function MoveForm({ row, status, firm, onSave, onCancel }: { row: Row; status: string; firm: string; onSave: (extra: Row) => Promise<void>; onCancel: () => void }) {
  const [note, setNote] = useState(''); const [shopMessage, setShopMessage] = useState('');
  const [technicianId, setTechnicianId] = useState(row.technician_id ? String(row.technician_id) : ''); const [at, setAt] = useState('');
  const [technicians, setTechnicians] = useState<Row[] | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const person = status === 'Technician Assigned' || status === 'Visit scheduled'; const visit = status === 'Visit scheduled';
  const reason = ['Escalated', 'Rejected', 'Cancelled', 'Closed'].includes(status); const tellsShop = ['Resolved', 'Rejected', 'Cancelled', 'Closed'].includes(status);
  useEffect(() => { if (person) api(`/technicians?firm=${encodeURIComponent(firm)}`).then((r) => setTechnicians((r.rows || []).filter((t: Row) => t.active !== 0))).catch((e) => setError(e.message)); }, [person, firm]);
  const fitting = techniciansFor(technicians || [], row);
  const save = async (event: FormEvent) => {
    event.preventDefault(); if (busy) return;
    if (reason && !note.trim()) { setError('Write a reason first.'); return; }
    if (person && !technicianId) { setError('Choose the technician.'); return; }
    if (visit && !at) { setError('Choose the date and time of the visit.'); return; }
    setBusy(true); setError('');
    try { await onSave({ note: note.trim(), shopMessage: shopMessage.trim(), ...(person ? { technicianId: Number(technicianId) } : {}), ...(visit ? { scheduledAt: new Date(at).toISOString() } : {}) }); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return <form className="space-y-3 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3" onSubmit={save}>
    <h3 className="text-sm font-semibold">{status === 'Closed' ? 'Close without the customer’s code' : `Move to: ${status}`}</h3>
    {status === 'Closed' && <p className="text-xs text-[var(--text-3)]">Only an admin can do this. The reason is kept in the history{row.service_centre_id ? (Number(row.fee_hold) ? '. The centre is paid only after you agree the payout.' : ', and the centre gets its payout.') : '. No centre has this job, so no payout is made.'}</p>}
    {person && <label className="block text-xs font-medium">Technician<select className="input mt-1 w-full" value={technicianId} onChange={(e) => setTechnicianId(e.target.value)}><option value="">Choose…</option>{fitting.map((t) => <option key={t.id} value={t.id}>{t.name}{t.service_centre_name ? ` · ${t.service_centre_name}` : ''}</option>)}</select></label>}
    {person && technicians && !fitting.length && <p className="text-xs text-[var(--text-3)]">No technician for this centre yet. Add one on the Technicians &amp; visits tab.</p>}
    {visit && <label className="block text-xs font-medium">Visit date and time<input type="datetime-local" className="input mt-1 w-full" value={at} onChange={(e) => setAt(e.target.value)} /></label>}
    <label className="block text-xs font-medium">{reason ? 'Reason * (office only)' : 'Note (optional, office only)'}<textarea rows={2} maxLength={1000} className="input mt-1 w-full" value={note} onChange={(e) => setNote(e.target.value)} /></label>
    {tellsShop && <label className="block text-xs font-medium">Message for the shop (optional, the shop reads this in its app)<textarea rows={2} maxLength={600} className="input mt-1 w-full" value={shopMessage} onChange={(e) => setShopMessage(e.target.value)} /></label>}
    {error && <div role="alert" className="text-xs font-semibold text-red-700">{error}</div>}
    <div className="flex gap-2"><button className="btn-primary text-xs" disabled={busy}>{busy ? 'Saving…' : status === 'Closed' ? 'Close the complaint' : 'Save'}</button><button type="button" className="btn-outline text-xs" onClick={onCancel}>Back</button></div>
  </form>;
}
const statusTone = (status = '') => /closed|resolved/i.test(status) ? 'bg-emerald-100 text-emerald-700' : /cancel|reject|escalat/i.test(status) ? 'bg-red-100 text-red-700' : /await|pending|new|spare/i.test(status) ? 'bg-amber-100 text-amber-800' : 'bg-[var(--accent-soft-2)] text-[var(--accent-text)]';
const ageLabel = (createdAt: string) => { const hours = (Date.now() - new Date(createdAt).getTime()) / 3_600_000; return hours < 24 ? `${Math.round(hours)}h` : `${Math.round(hours / 24)}d`; };

export default function ComplaintCasePanel({ firm, companies, centres, complaints, onChanged, onReplacementCreated, openId }: { firm: string; companies: Company[]; centres: Row[]; complaints: Row[]; onChanged: () => Promise<void>; onReplacementCreated: () => void; openId?: string | null }) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'late' | 'closed'>('open');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editingAssessment, setEditingAssessment] = useState(false);
  const [assessment, setAssessment] = useState(initialAssessment);
  const [events, setEvents] = useState<Row[]>([]);
  const [attachments, setAttachments] = useState<Row[]>([]);
  const [outreachLog, setOutreachLog] = useState<Row[]>([]);
  const [showComplete, setShowComplete] = useState(false); const [formError, setFormError] = useState('');
  const [completionKey, setCompletionKey] = useState('');
  const [completionCode, setCompletionCode] = useState('');
  const [completionNote, setCompletionNote] = useState('');
  const [completionShopMessage, setCompletionShopMessage] = useState('');
  const [completionSpareId, setCompletionSpareId] = useState('');
  const [completionQuantity, setCompletionQuantity] = useState('1');
  const [completionSpares, setCompletionSpares] = useState<Array<{ spareId: number; quantity: number; name: string }>>([]);
  const [spares, setSpares] = useState<Row[]>([]);
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const rights = useServiceRights();
  const [createKey, setCreateKey] = useState(() => oneTimeKey('office-complaint')); const [creating, setCreating] = useState(false); const [sameOk, setSameOk] = useState(false);
  const [moveTo, setMoveTo] = useState(''); const [ask, setAsk] = useState<'' | 'note' | 'call' | 'sms'>('');
  const [codeBusy, setCodeBusy] = useState(false); const [shownCode, setShownCode] = useState('');
  const [payout, setPayout] = useState(''); const [payBusy, setPayBusy] = useState(false);
  const [finishing, setFinishing] = useState(false); const [stockAsk, setStockAsk] = useState(''); const [centreStock, setCentreStock] = useState<Row[]>([]);

  const selected = useMemo(() => complaints.find((row) => row.id === selectedId) || null, [complaints, selectedId]);
  const anyFirm = complaints[0]?.sourceFirm || centres[0]?.sourceFirm || firm;
  const caseFirm = (id: unknown) => String(complaints.find((row) => String(row.id) === String(id))?.sourceFirm || anyFirm);
  const pick = (id: number) => { setSelectedId(id); setError(''); setNotice(''); };

  const loadDetail = async (id: number) => {
    const q = `?firm=${encodeURIComponent(caseFirm(id))}`;
    try {
      const [eventsResult, attachmentsResult, outreachResult] = await Promise.all([
        api(`/complaints/${id}/events${q}`),
        api(`/complaints/${id}/attachments${q}`),
        api(`/complaints/${id}/warranty-outreach${q}`),
      ]);
      setEvents(eventsResult.rows || []); setAttachments(attachmentsResult.rows || []); setOutreachLog(outreachResult.rows || []);
    } catch (e: any) { setError(e.message); }
  };
  useEffect(() => { setMoveTo(''); setAsk(''); setShownCode(''); setShowComplete(false); setEditingAssessment(false); setStockAsk(''); if (selectedId) void loadDetail(selectedId); }, [selectedId, firm]);
  useEffect(() => { setPayout(selected?.service_fee == null ? '' : String(selected.service_fee)); }, [selected?.id, selected?.service_fee]); // eslint-disable-line react-hooks/exhaustive-deps
  const openedRef = React.useRef('');
  useEffect(() => {
    if (!openId || openedRef.current === String(openId)) return;
    const row = complaints.find((item) => String(item.id) === String(openId));
    if (!row) return;
    openedRef.current = String(openId);
    setSelectedId(row.id);
    if (finalStatuses.has(row.status)) setStatusFilter('all');
  }, [openId, complaints]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return complaints.filter((row) => {
      if (statusFilter === 'open' && finalStatuses.has(row.status)) return false;
      if (statusFilter === 'closed' && !finalStatuses.has(row.status)) return false;
      if (statusFilter === 'late' && !isLate(row)) return false;
      if (!q) return true;
      return [row.reference, row.legacy_reference, row.customer_name, row.retailer_ledger_name, row.phone, row.product_name, row.serial_number, row.invoice_number].some((value) => String(value || '').toLowerCase().includes(q));
    }).sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
  }, [complaints, query, statusFilter]);

  const updateForm = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const updateAssessment = (key: string, value: string) => setAssessment((current) => ({ ...current, [key]: value }));
  const samePhone = digits(form.phone);
  const already = showCreate && samePhone.length === 10 ? complaints.find((row) => !finalStatuses.has(row.status) && digits(row.phone) === samePhone && (!form.productName.trim() || String(row.product_name || '').trim().toLowerCase() === form.productName.trim().toLowerCase())) : undefined;
  const submit = async (event: FormEvent) => { event.preventDefault(); if (creating) return; if (already && !sameOk) { setError(`${already.legacy_reference || already.reference} is already open for this phone number. Tick the box if this is another problem.`); return; } setCreating(true); try { const { company, ...rest } = form; const result=await api('/complaints', { method: 'POST', body: JSON.stringify({ firm: firm === '__combined__' ? company || anyFirm : firm, ...(firm === '__combined__' ? { company } : {}), ...rest, serviceCentreId: form.serviceCentreId ? Number(form.serviceCentreId) : null, shopReadsProblem: true, idempotencyKey: createKey }) }); setForm(initialForm); setCreateKey(oneTimeKey('office-complaint')); setSameOk(false); setShowCreate(false); setNotice(result.happyCode ? `Complaint registered. Give Happy Code ${result.happyCode} to the customer; it is required for completion.` : 'Complaint registered.'); setError(''); await onChanged(); } catch (e: any) { setError(e.message); setNotice(''); } finally { setCreating(false); } };
  const move = async (row: Row, status: string, extra: Row) => {
    await api(`/complaints/${row.id}/status`, { method: 'POST', body: JSON.stringify({ firm: caseFirm(row.id), status, ...extra }) });
    setMoveTo(''); setNotice(status === 'Closed' ? 'Complaint closed without the code.' : `Complaint moved to ${status}.`); setError(''); await onChanged(); await loadDetail(row.id);
  };
  const addNote = async (row: Row, note: string) => { await api(`/complaints/${row.id}/remark`, { method: 'POST', body: JSON.stringify({ firm: caseFirm(row.id), note }) }); setAsk(''); setNotice('Note added.'); setError(''); await loadDetail(row.id); };
  const code = async (row: Row, what: 'show' | 'send' | 'new') => {
    if (codeBusy) return; setCodeBusy(true); setShownCode('');
    try {
      const f = caseFirm(row.id);
      const r = what === 'show' ? await api(`/complaints/${row.id}/happy-code?firm=${encodeURIComponent(f)}`) : await api(`/complaints/${row.id}/happy-code${what === 'send' ? '/send' : ''}`, { method: 'POST', body: JSON.stringify({ firm: f }) });
      setError(''); setNotice(what === 'send' ? 'The code was sent to the customer again.' : r.message || (what === 'new' ? 'New code made. The old one no longer works.' : ''));
      if (r.happyCode) setShownCode(r.happyCode);
      await loadDetail(row.id);
    } catch (e: any) { setError(e.message); setNotice(''); } finally { setCodeBusy(false); }
  };
  const agreePayout = async (row: Row) => {
    if (payBusy) return; if (payout.trim() === '') { setError('Write the payout, 0 or more.'); return; }
    setPayBusy(true);
    try { await api(`/complaints/${row.id}/payout`, { method: 'POST', body: JSON.stringify({ firm: caseFirm(row.id), amount: Number(payout) }) }); setNotice(`Payout for ${row.legacy_reference || row.reference} is ₹${Number(payout).toLocaleString('en-IN')}.`); setError(''); await onChanged(); await loadDetail(row.id); }
    catch (e: any) { setError(e.message); setNotice(''); } finally { setPayBusy(false); }
  };
  const beginAssessment = (row: Row) => { setEditingAssessment(true); setAssessment({ address: row.address || '', city: row.city || '', area: row.area || '', productCategory: row.product_category || '', model: row.model || '', invoiceNumber: row.invoice_number || '', purchaseDate: row.purchase_date || '', warrantyStatus: row.warranty_status || 'Needs Verification', suspectedIssue: row.suspected_issue || '', diagnosisConfidence: row.diagnosis_confidence == null ? '' : String(row.diagnosis_confidence), suggestedParts: (row.suggested_parts || []).join(', '), troubleshooting: (row.troubleshooting || []).join('\n'), note: '' }); };
  const saveAssessment = async (event: FormEvent) => { event.preventDefault(); if (!selected) return; try { await api(`/complaints/${selected.id}/assessment`, { method: 'POST', body: JSON.stringify({ firm: caseFirm(selected.id), ...assessment, diagnosisConfidence: assessment.diagnosisConfidence === '' ? null : Number(assessment.diagnosisConfidence), suggestedParts: assessment.suggestedParts.split(',').map((value) => value.trim()).filter(Boolean), troubleshooting: assessment.troubleshooting.split('\n').map((value) => value.trim()).filter(Boolean) }) }); setNotice(`Assessment saved for ${selected.legacy_reference || selected.reference}.`); setEditingAssessment(false); setError(''); await onChanged(); } catch (e: any) { setError(e.message); } };
  const [centrePick, setCentrePick] = useState('');
  const [centreBusy, setCentreBusy] = useState(false);
  useEffect(() => { setCentrePick(''); }, [selectedId]);
  const sendToCentre = async (row: Row) => {
    const centre = centres.find((c) => String(c.id) === centrePick); if (!centre || centreBusy) return;
    setCentreBusy(true);
    try { await api(`/complaints/${row.id}/centre`, { method: 'POST', body: JSON.stringify({ firm: caseFirm(row.id), serviceCentreId: Number(centre.id) }) }).then((out) => setNotice([`${row.legacy_reference || row.reference} sent to ${centre.ledger_name}.`, out.sparesFreed ? 'The spares kept for it at the old centre are free again.' : '', out.technicianCleared ? 'Choose a technician of the new centre.' : '', out.visitsEnded ? 'The planned visit was cancelled.' : ''].filter(Boolean).join(' '))); setError(''); setCentrePick(''); await onChanged(); await loadDetail(row.id); }
    catch (e: any) { setError(e.message); }
    finally { setCentreBusy(false); }
  };
  const [repForm, setRepForm] = useState<Row | null>(null);
  const [repBusy, setRepBusy] = useState(false);
  const beginReplacement = (row: Row) => {
    const said = String(row.issue_text || '').match(/(\d{1,4})\s*(?:x|×|pcs?|pieces?|nos?)\b/i);
    setRepForm({ complaintId: row.id, company: row.ownFirm || (firm === '__combined__' ? '' : firm), reference: row.legacy_reference || row.reference, retailerLedgerName: row.retailer_ledger_name || '', customerName: row.customer_name || row.retailer_ledger_name || '',
      requestedItemName: row.product_name || row.model || '', requestedQuantity: said ? said[1] : '1', invoiceNumber: row.invoice_number || '', serialNumber: row.serial_number || '',
      reason: /warranty/i.test(String(row.issue_text || row.source_channel || '')) ? 'Warranty claim from the shop' : 'Technician recommends replacement', error: '' });
  };
  const setRep = (key: string, value: string) => setRepForm((current) => (current ? { ...current, [key]: value, error: '' } : current));
  const createReplacement = async (event: FormEvent) => {
    event.preventDefault(); if (!repForm || repBusy) return;
    if (!String(repForm.requestedItemName).trim()) { setRepForm({ ...repForm, error: 'Write the product to replace.' }); return; }
    const qty = Number(repForm.requestedQuantity); if (!Number.isFinite(qty) || qty < 1) { setRepForm({ ...repForm, error: 'Pieces must be 1 or more.' }); return; }
    if (!String(repForm.reason).trim()) { setRepForm({ ...repForm, error: 'Write why it is replaced.' }); return; }
    if (!repForm.company) { setRepForm({ ...repForm, error: 'Choose the company this shop buys from.' }); return; }
    setRepBusy(true);
    try {
      const out = await api('/replacements', { method: 'POST', body: JSON.stringify({ firm: repForm.company, complaintId: repForm.complaintId, reason: repForm.reason, requestedItemName: repForm.requestedItemName, requestedQuantity: qty, retailerLedgerName: repForm.retailerLedgerName, customerName: repForm.customerName, serialNumber: repForm.serialNumber, invoiceNumber: repForm.invoiceNumber, warrantyStatus: selected?.warranty_status, priority: selected?.priority }) });
      setNotice(`Replacement ${out.reference || 'case'} made for ${repForm.reference}: ${qty} × ${repForm.requestedItemName}. It is on the Replacement cases tab.`); setError(''); setRepForm(null);
      await onChanged(); onReplacementCreated();
    } catch (e: any) { setRepForm((current) => (current ? { ...current, error: e.message || 'Could not make the replacement.' } : current)); }
    finally { setRepBusy(false); }
  };
  const upload = async (id: number, file?: File) => { if (!file) return; try { const data = new FormData(); data.append('firm', caseFirm(id)); data.append('file', file); const token = getToken(); const response = await fetch(`/api/customer-operations/complaints/${id}/attachments`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: data }); const body = await response.json().catch(() => ({})); if (!response.ok || body.ok === false) throw new Error(body.error || 'Upload failed'); setNotice('Complaint attachment saved.'); await onChanged(); await loadDetail(id); } catch (e: any) { setError(e.message); } };
  const download = async (kind: string, row: Row) => { try { await downloadOperationalDocument(row.ownFirm || caseFirm(row.id), kind, row.id); setNotice('PDF generated and downloaded.'); setError(''); } catch (e: any) { setError(e.message); } };
  const logOutreach = async (row: Row, channel: 'call' | 'sms', outcome: string) => { await api(`/complaints/${row.id}/warranty-outreach`, { method: 'POST', body: JSON.stringify({ firm: caseFirm(row.id), channel, outcome }) }); setAsk(''); setNotice('Saved.'); setError(''); await loadDetail(row.id); };
  const beginCompletion = async () => { setShowComplete(true); setMoveTo(''); setStockAsk(''); setCompletionKey(oneTimeKey('web-complete')); setCompletionCode(''); setCompletionNote(''); setCompletionShopMessage(''); setCompletionSpares([]); setFormError(''); try { const q=`?firm=${encodeURIComponent(anyFirm)}`; const [result,stock]=await Promise.all([api(`/spares${q}`),api(`/spare-stock${q}`)]); setSpares(result.rows||[]); setCentreStock(stock.rows||[]); } catch(e:any){ setError(e.message); } };
  const addCompletionSpare = () => { const spare=spares.find((row)=>String(row.id)===completionSpareId),quantity=Number(completionQuantity); if(!spare||!Number.isInteger(quantity)||quantity<=0){setFormError('Choose the spare and type a whole number.');return;} setFormError(''); setStockAsk(''); setCompletionSpares((current)=>{const existing=current.find((row)=>row.spareId===spare.id);return existing?current.map((row)=>row.spareId===spare.id?{...row,quantity:row.quantity+quantity}:row):[...current,{spareId:spare.id,quantity,name:spare.item_name}];}); setCompletionSpareId('');setCompletionQuantity('1'); };
  const heldAt = (spareId: unknown) => Number(centreStock.find((r) => Number(r.service_centre_id) === Number(selected?.service_centre_id) && Number(r.spare_id) === Number(spareId))?.quantity || 0);
  const complete = async (event: FormEvent | null, allowMinus = false) => { event?.preventDefault(); if(!selected||finishing)return; setFormError(''); setFinishing(true); try { await api(`/complaints/${selected.id}/complete`,{method:'POST',body:JSON.stringify({firm:caseFirm(selected.id),happyCode:completionCode,idempotencyKey:completionKey,spares:completionSpares.map(({spareId,quantity})=>({spareId,quantity})),note:completionNote,shopMessage:completionShopMessage,allowMinus})});setNotice(`${selected.legacy_reference || selected.reference} is finished. The spares and the centre’s payout are saved.`);setError('');setShowComplete(false);setStockAsk('');await onChanged();await loadDetail(selected.id); } catch(e:any){ if(e.body?.needsStockConfirm)setStockAsk(e.message); else setFormError(e.message); setError(''); setNotice(''); } finally{setFinishing(false);} };

  const answer = (error || notice) ? <div role="status" className={`${showComplete ? '' : 'sticky top-[72px] z-10 '}rounded-lg border px-3 py-2 text-sm ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{error || notice}</div> : null;

  return <div className="space-y-4">
    {!showCreate && !selected && answer}

    { }
    <div className="flex flex-wrap items-center gap-2">
      <input className="input w-full max-w-xs" placeholder="Search reference, customer, phone, serial…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="flex flex-wrap gap-1">
        {([['open', 'Open'], ['late', `Late: at a centre, over ${lateDays()} days old (${complaints.filter(isLate).length})`], ['closed', 'Closed'], ['all', 'All']] as const).map(([id, label]) => <button key={id} className={statusFilter === id ? 'btn-primary text-xs' : 'btn-outline text-xs'} onClick={() => setStatusFilter(id)}>{label}</button>)}
      </div>
      {rights.create && <button className="btn-primary ml-auto text-xs" onClick={() => { setCreateKey(oneTimeKey('office-complaint')); setSameOk(false); setShowCreate((s) => !s); }}>{showCreate ? 'Close' : '+ New complaint'}</button>}
    </div>

    {showCreate && <form className="card grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-4" onSubmit={submit}>
      <div className="md:col-span-2 xl:col-span-4"><h2 className="font-semibold">Register service complaint</h2><p className="mt-1 text-xs text-[var(--text-3)]">Write what the customer says. Leave a box empty when you do not know.</p></div>
      {answer && <div className="md:col-span-2 xl:col-span-4">{answer}</div>}
      {firm === '__combined__' && <CompanySelect companies={companies} value={form.company} onChange={(company) => updateForm('company', company)} label="Company" unknown="Not sure: go by the shop" />}
      {[['customerName', 'Customer name *'], ['retailerLedgerName', 'Retailer ledger'], ['phone', 'Phone'], ['address', 'Address'], ['city', 'City'], ['area', 'Area'], ['productName', 'Product'], ['productCategory', 'Category'], ['model', 'Model'], ['serialNumber', 'Serial / QR'], ['invoiceNumber', 'Invoice number']].map(([key, label]) => <label key={key} className="text-xs font-medium text-[var(--text-2)]">{label}<input required={key === 'customerName'} maxLength={maxOf[key] || 80} inputMode={key === 'phone' ? 'tel' : undefined} className="input mt-1 w-full" value={(form as Row)[key]} onChange={(e) => updateForm(key, e.target.value)} /></label>)}
      <label className="text-xs font-medium text-[var(--text-2)]">Purchase date<input type="date" max={today()} className="input mt-1 w-full" value={form.purchaseDate} onChange={(e) => updateForm('purchaseDate', e.target.value)} /></label>
      <label className="text-xs font-medium text-[var(--text-2)]">Warranty<select className="input mt-1 w-full" value={form.warrantyStatus} onChange={(e) => updateForm('warrantyStatus', e.target.value)}><option>Needs Verification</option><option>Likely In Warranty</option><option>Out of Warranty</option><option>Warranty Approved</option></select></label>
      {rights.manage && <label className="text-xs font-medium text-[var(--text-2)]">Service centre<select className="input mt-1 w-full" value={form.serviceCentreId} onChange={(e) => updateForm('serviceCentreId', e.target.value)}><option value="">Choose the nearest centre for me</option>{centres.filter((row) => row.active !== 0).map((row) => <option key={row.id} value={row.id}>{row.ledger_name}</option>)}</select></label>}
      <label className="text-xs font-medium text-[var(--text-2)]">Priority<select className="input mt-1 w-full" value={form.priority} onChange={(e) => updateForm('priority', e.target.value)}><option>Normal</option><option>High</option><option>Urgent</option></select></label>
      <label className="text-xs font-medium text-[var(--text-2)] md:col-span-2 xl:col-span-3">Problem description * (the shop reads this in its app)<textarea required rows={2} maxLength={2000} className="input mt-1 w-full" value={form.issueText} onChange={(e) => updateForm('issueText', e.target.value)} /></label>
      {already && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 md:col-span-2 xl:col-span-4"><b>{already.legacy_reference || already.reference}</b> is already open for this phone number: {short(already.product_name || 'product not written')}, {already.status}. <button type="button" className="font-semibold underline" onClick={() => { setShowCreate(false); setQuery(''); setStatusFilter('open'); pick(already.id); }}>Open it</button><label className="mt-2 flex items-center gap-2"><input type="checkbox" checked={sameOk} onChange={(e) => { setSameOk(e.target.checked); setError(''); }} /> This is another problem. Make a new complaint.</label></div>}
      <button disabled={creating} className="btn-primary justify-center self-end">{creating ? 'Saving…' : 'Create complaint'}</button>
    </form>}

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
      { }
      <div className="card overflow-auto">
        <table className="w-full text-sm">
          <thead className="bg-[var(--surface-2)] text-left text-xs uppercase tracking-wide text-[var(--text-3)]"><tr><th className="p-3">Reference</th><th className="p-3">Customer</th><th className="p-3">Product</th><th className="p-3">Age</th><th className="p-3">Status</th></tr></thead>
          <tbody>{filtered.length ? filtered.map((row) => {
            const late = isLate(row);
            return <tr key={row.id} style={{contentVisibility:'auto',containIntrinsicSize:'44px'}} onClick={() => pick(row.id)} className={`cursor-pointer border-t border-[var(--border)] align-top hover:bg-[var(--surface-2)] ${selectedId === row.id ? 'bg-[var(--accent-soft)]' : ''}`}>
              <td className="p-3 font-medium">{row.legacy_reference || row.reference}{row.repeated_complaint_count > 0 && <div className="mt-0.5 text-xs font-medium text-amber-700">{row.repeated_complaint_count} related prior</div>}</td>
              <td className="max-w-[14rem] break-words p-3">{short(row.customer_name || row.retailer_ledger_name) || '—'}<div className="text-xs text-[var(--text-4)]">{short(row.phone, 20)}</div></td>
              <td className="max-w-[16rem] break-words p-3">{short(row.product_name || row.model) || 'Not written'}<div className="text-xs text-[var(--text-4)]">{row.returned_note != null && !finalStatuses.has(row.status) ? <b className="text-amber-700">Sent back by the centre</b> : row.service_centre_name || 'No centre yet'}</div></td>
              <td className="p-3"><span className={late ? 'font-semibold text-red-600' : 'text-[var(--text-3)]'}>{ageLabel(row.created_at)}</span></td>
              <td className="p-3"><span className={`chip ${statusTone(row.status)}`}>{row.status}</span>{late && <div className="mt-1 text-xs font-semibold text-red-600">Late</div>}</td>
            </tr>;
          }) : <tr><td className="p-8 text-center text-[var(--text-4)]" colSpan={5}>No complaints match this view.</td></tr>}</tbody>
        </table>
      </div>

      { }
      <div className="card min-w-0 break-words p-4">
        {!selected ? <div className="grid h-full min-h-64 place-items-center text-sm text-[var(--text-4)]">Select a complaint to see full details.</div> : <div className="space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div><div className="text-lg font-semibold text-[var(--text)]">{selected.legacy_reference || selected.reference}</div><span className={`chip mt-1 ${statusTone(selected.status)}`}>{selected.status}</span></div>
            {rights.manage && <select className="input text-xs" value="" disabled={finalStatuses.has(selected.status)} onChange={(e) => { setShowComplete(false); setMoveTo(e.target.value); }}><option value="">Move…</option>{(nextStatuses[selected.status] || []).filter((status) => (selected.service_centre_id || !(['Assigned', 'Technician Assigned'].includes(status) || (selected.status === 'Escalated' && status === 'In progress'))) && (status !== 'Closed' || rights.admin)).map((status) => <option key={status} value={status}>{status === 'Closed' ? 'Close without the code…' : status}</option>)}</select>}
          </div>
          {!showCreate && answer}
          {moveTo && <MoveForm key={`${selected.id}-${moveTo}`} row={selected} status={moveTo} firm={caseFirm(selected.id)} onSave={(extra) => move(selected, moveTo, extra)} onCancel={() => setMoveTo('')} />}
          {selected.returned_note != null && !finalStatuses.has(selected.status) && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><b>Sent back by the centre.</b> {selected.returned_note || 'No reason written.'}</div>}

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div><div className="label">Customer</div><div>{selected.customer_name || selected.retailer_ledger_name || '—'}</div><div className="text-xs text-[var(--text-4)]">{selected.phone}</div><div className="text-xs text-[var(--text-4)]">{[selected.address, selected.area, selected.city].filter(Boolean).join(', ') || 'No address'}</div></div>
            <div><div className="label">Product</div><div>{selected.product_name || 'Unspecified'}</div><div className="text-xs text-[var(--text-4)]">{[selected.model, selected.serial_number, selected.invoice_number].filter(Boolean).join(' · ')}</div></div>
            <div><div className="label">Warranty</div><div>{selected.warranty_status || 'Needs Verification'}</div></div>
            <div><div className="label">Due by</div><div className={selected.sla_due_at && new Date(selected.sla_due_at) < new Date() && !finalStatuses.has(selected.status) ? 'font-semibold text-red-600' : ''}>{selected.sla_due_at ? new Date(selected.sla_due_at).toLocaleString('en-IN') : 'No date given'}</div></div>
          </div>
          {selected.suspected_issue && <div className="rounded-lg bg-[var(--surface-2)] p-3 text-sm"><strong>Suspected:</strong> {selected.suspected_issue}{selected.diagnosis_confidence != null ? ` (${Math.round(Number(selected.diagnosis_confidence) * 100)}% confidence)` : ''}</div>}

          { }
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface-2)] p-2 text-sm">
            <span className="label">Centre</span>
            <b>{selected.service_centre_name || 'Not sent to a centre yet'}</b>
            {rights.manage && !finalStatuses.has(selected.status) && <>
              <select className="input text-xs" value={centrePick} onChange={(e) => setCentrePick(e.target.value)}>
                <option value="">{selected.service_centre_id ? 'Move to another centre…' : 'Send to a centre…'}</option>
                {centres.filter((c) => c.active !== 0 && Number(c.id) !== Number(selected.service_centre_id)).map((c) => <option key={c.id} value={c.id}>{c.ledger_name}{c.city ? ` · ${c.city}` : ''}</option>)}
              </select>
              <button className="btn-outline text-xs" disabled={!centrePick || centreBusy} onClick={() => sendToCentre(selected)}>{centreBusy ? 'Sending…' : 'Send'}</button>
            </>}
          </div>

          {rights.manage && selected.service_centre_id && !['Rejected', 'Cancelled'].includes(selected.status) && <form className={`flex flex-wrap items-center gap-2 rounded-lg p-2 text-sm ${Number(selected.fee_hold) ? 'border border-amber-200 bg-amber-50 text-amber-900' : 'bg-[var(--surface-2)]'}`} onSubmit={(e) => { e.preventDefault(); void agreePayout(selected); }}>
            <span className="label">Payout to the centre</span>
            <input type="number" min="0" max="100000" step="0.01" className="input w-24 text-xs" aria-label="Payout to the centre in rupees" placeholder="₹" value={payout} onChange={(e) => setPayout(e.target.value)} />
            <button className="btn-outline text-xs" disabled={payBusy || (!Number(selected.fee_hold) && payout === String(selected.service_fee ?? ''))}>{payBusy ? 'Saving…' : Number(selected.fee_hold) ? 'Agree payout' : 'Save'}</button>
            {Number(selected.fee_hold) > 0 && <span className="text-xs">The centre made this complaint. Nothing is paid until you agree.</span>}
            {!Number(selected.fee_hold) && selected.service_fee == null && <span className="text-xs text-[var(--text-4)]">Empty = the usual fee.</span>}
          </form>}

          {rights.manage && !finalStatuses.has(selected.status) && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[var(--surface-2)] p-2 text-sm">
            <span className="label">Customer’s Happy Code</span>
            {shownCode && <b className="text-lg tabular-nums tracking-widest">{shownCode}</b>}
            {rights.admin && <button type="button" className="btn-outline text-xs" disabled={codeBusy} onClick={() => void code(selected, 'show')}>Show code</button>}
            <button type="button" className="btn-outline text-xs" disabled={codeBusy} onClick={() => void code(selected, 'send')}>Send again</button>
            <button type="button" className="btn-outline text-xs" disabled={codeBusy} onClick={() => void code(selected, 'new')}>New code</button>
          </div>}

          <div className="flex flex-wrap gap-2">
            {rights.create && <button className="btn-outline text-xs" onClick={() => setAsk('note')}>Add a note</button>}
            {rights.manage && (!finalStatuses.has(selected.status) || rights.admin) && <button className="btn-outline text-xs" onClick={() => beginAssessment(selected)}>{editingAssessment ? 'Editing assessment…' : 'Assess'}</button>}
            {rights.manage && <button className="btn-outline text-xs" onClick={() => (repForm?.complaintId === selected.id ? setRepForm(null) : beginReplacement(selected))}>{repForm?.complaintId === selected.id ? 'Close replacement form' : 'Create replacement'}</button>}
            {rights.create && <><button className="btn-outline text-xs" onClick={() => download('complaint_acknowledgement', selected)}>Acknowledgement PDF</button>
            <button className="btn-outline text-xs" onClick={() => download('service_job_sheet', selected)}>Job sheet PDF</button></>}
            {rights.manage&&selected.service_centre_id&&!finalStatuses.has(selected.status)&&!['New','Verification Pending'].includes(selected.status)&&<button className="btn-primary text-xs" onClick={beginCompletion}>Complete with Happy Code</button>}
          </div>
          {ask === 'note' && <ReasonForm title="Add a note" label="Note (office only)" button="Add note" onSave={(text) => addNote(selected, text)} onCancel={() => setAsk('')} />}

          {repForm && repForm.complaintId === selected.id && <form className="grid gap-3 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3 md:grid-cols-2" onSubmit={createReplacement}>
            <div className="md:col-span-2 flex items-center justify-between"><div><h3 className="text-sm font-semibold">Replacement for {repForm.reference}</h3><p className="text-xs text-[var(--text-3)]">Filled from the complaint. The case stays linked to it and to the shop.</p></div><button type="button" className="text-xs" onClick={() => setRepForm(null)}>Cancel</button></div>
            <CompanySelect className="md:col-span-2" companies={companies} value={repForm.company} onChange={(company) => setRep('company', company)} label="Company * (whose Replacements list it goes to)" unknown="Choose the company…" />
            <label className="text-xs font-medium text-[var(--text-2)]">Shop (Tally ledger)<input className="input mt-1 w-full" value={repForm.retailerLedgerName} onChange={(e) => setRep('retailerLedgerName', e.target.value)} /></label>
            <label className="text-xs font-medium text-[var(--text-2)]">Customer<input className="input mt-1 w-full" value={repForm.customerName} onChange={(e) => setRep('customerName', e.target.value)} /></label>
            <label className="text-xs font-medium text-[var(--text-2)]">Product *<input required className="input mt-1 w-full" value={repForm.requestedItemName} onChange={(e) => setRep('requestedItemName', e.target.value)} /></label>
            <label className="text-xs font-medium text-[var(--text-2)]">Pieces *<input required type="number" min={1} className="input mt-1 w-full" value={repForm.requestedQuantity} onChange={(e) => setRep('requestedQuantity', e.target.value)} /></label>
            <label className="text-xs font-medium text-[var(--text-2)]">Bill no.<input className="input mt-1 w-full" value={repForm.invoiceNumber} onChange={(e) => setRep('invoiceNumber', e.target.value)} /></label>
            <label className="text-xs font-medium text-[var(--text-2)]">Serial no.<input className="input mt-1 w-full" value={repForm.serialNumber} onChange={(e) => setRep('serialNumber', e.target.value)} /></label>
            <label className="text-xs font-medium text-[var(--text-2)] md:col-span-2">Why it is replaced *<input required className="input mt-1 w-full" value={repForm.reason} onChange={(e) => setRep('reason', e.target.value)} /></label>
            {repForm.error && <div className="md:col-span-2 rounded border border-red-200 bg-red-50 px-2 py-1 text-xs text-red-700">{repForm.error}</div>}
            <button className="btn-primary md:col-span-2 justify-center" disabled={repBusy}>{repBusy ? 'Making the replacement…' : 'Make replacement case'}</button>
          </form>}

          {showComplete&&<form className="space-y-3 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3" onSubmit={complete}>
            <div className="flex items-center justify-between"><div><h3 className="text-sm font-semibold">Complete complaint</h3><p className="text-xs text-[var(--text-3)]">Type the code the customer gives. The spares and the centre’s payout are saved together.</p></div><button type="button" className="text-xs" onClick={()=>setShowComplete(false)}>Cancel</button></div>
            <label className="block text-xs font-medium">Happy Code (usually 4 digits) *<input required inputMode="numeric" pattern="[0-9]{4,8}" title="The customer’s code: 4 to 8 digits" maxLength={8} className="input mt-1 w-full" value={completionCode} onChange={(e)=>setCompletionCode(e.target.value.replace(/\D/g,'').slice(0,8))}/></label>
            <label className="block text-xs font-medium">Resolution note * (office only)<textarea required rows={2} className="input mt-1 w-full" value={completionNote} onChange={(e)=>setCompletionNote(e.target.value)}/></label>
            <label className="block text-xs font-medium">Message for the shop (optional, the shop reads this in its app)<textarea rows={2} maxLength={600} className="input mt-1 w-full" value={completionShopMessage} onChange={(e)=>setCompletionShopMessage(e.target.value)}/></label>
            <div className="grid grid-cols-[minmax(0,1fr)_72px_auto] gap-2"><select className="input w-full min-w-0" value={completionSpareId} onChange={(e)=>setCompletionSpareId(e.target.value)}><option value="">Spare used (optional)</option>{spares.filter((spare)=>spare.active!==0).map((spare)=><option key={spare.id} value={spare.id}>{spare.item_name} ({heldAt(spare.id)} at the centre)</option>)}</select><input type="number" min="1" step="1" className="input w-full min-w-0" value={completionQuantity} onChange={(e)=>setCompletionQuantity(e.target.value)}/><button type="button" className="btn-outline text-xs" onClick={addCompletionSpare}>Add</button></div>
            {completionSpares.length>0&&<div className="flex flex-wrap gap-1">{completionSpares.map((row)=><button type="button" key={row.spareId} className="chip bg-white text-[var(--text-2)]" onClick={()=>setCompletionSpares((current)=>current.filter((item)=>item.spareId!==row.spareId))}>{row.name} × {row.quantity} ×</button>)}</div>}
            {stockAsk&&<div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{stockAsk} <button type="button" disabled={finishing} className="btn-outline mt-2 text-xs" onClick={()=>void complete(null,true)}>Use them anyway</button></div>}
            {formError&&<div role="alert" className="text-sm font-semibold text-red-700">{formError}</div>}
            <button disabled={finishing} className="btn-primary w-full justify-center">{finishing?'Saving…':'Check code and finish'}</button>
          </form>}

          {editingAssessment && <form className="grid gap-3 rounded-lg border border-[var(--border)] p-3 md:grid-cols-2" onSubmit={saveAssessment}>
            <div className="md:col-span-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Assessment</h3><button type="button" className="text-xs text-[var(--text-4)] hover:text-[var(--text-2)]" onClick={() => setEditingAssessment(false)}>Cancel</button></div>
            {[['address', 'Address'], ['city', 'City'], ['area', 'Area'], ['productCategory', 'Category'], ['model', 'Model'], ['invoiceNumber', 'Invoice'], ['purchaseDate', 'Purchase date']].map(([key, label]) => <label key={key} className="text-xs font-medium text-[var(--text-2)]">{label}<input type={key === 'purchaseDate' ? 'date' : 'text'} className="input mt-1 w-full" value={(assessment as Row)[key]} onChange={(e) => updateAssessment(key, e.target.value)} /></label>)}
            <label className="text-xs font-medium text-[var(--text-2)]">Warranty<select className="input mt-1 w-full" value={assessment.warrantyStatus} onChange={(e) => updateAssessment('warrantyStatus', e.target.value)}><option>Needs Verification</option><option>Likely In Warranty</option><option>Out of Warranty</option><option>Warranty Approved</option></select></label>
            <label className="text-xs font-medium text-[var(--text-2)] md:col-span-2">Suspected issue<input className="input mt-1 w-full" value={assessment.suspectedIssue} onChange={(e) => updateAssessment('suspectedIssue', e.target.value)} /></label>
            <label className="text-xs font-medium text-[var(--text-2)]">Confidence (0–1)<input min="0" max="1" step="0.05" type="number" className="input mt-1 w-full" value={assessment.diagnosisConfidence} onChange={(e) => updateAssessment('diagnosisConfidence', e.target.value)} /></label>
            <label className="text-xs font-medium text-[var(--text-2)]">Suggested parts<input className="input mt-1 w-full" placeholder="Comma-separated" value={assessment.suggestedParts} onChange={(e) => updateAssessment('suggestedParts', e.target.value)} /></label>
            <label className="text-xs font-medium text-[var(--text-2)] md:col-span-2">Troubleshooting performed<textarea rows={2} className="input mt-1 w-full" placeholder="One step per line" value={assessment.troubleshooting} onChange={(e) => updateAssessment('troubleshooting', e.target.value)} /></label>
            <label className="text-xs font-medium text-[var(--text-2)] md:col-span-2">Note<input className="input mt-1 w-full" value={assessment.note} onChange={(e) => updateAssessment('note', e.target.value)} /></label>
            <button className="btn-primary justify-center md:col-span-2">Save reviewed assessment</button>
          </form>}

          <div>
            <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Photos and papers ({attachments.length})</h3>{rights.create && <label className="btn-outline cursor-pointer text-xs">Attach<input className="hidden" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void upload(selected.id, file); }} /></label>}</div>
            {attachments.length ? <div className="flex flex-wrap gap-2">{attachments.map((file) => <button type="button" key={file.id} onClick={() => openEvidence(`/attachments/${file.id}/download?firm=${encodeURIComponent(caseFirm(selected.id))}`, file.filename).catch((e: any) => setError(e.message))} className="chip bg-[var(--surface-3)] text-[var(--text-2)] hover:bg-[var(--surface-3)]">📎 {file.filename}</button>)}</div> : <div className="text-xs text-[var(--text-4)]">Nothing added yet.</div>}
          </div>

          {(selected.warranty_status || outreachLog.length > 0) && <div>
            <div className="mb-2 flex items-center justify-between"><h3 className="text-sm font-semibold">Warranty calls</h3>{rights.manage && <div className="flex gap-1"><button className="btn-outline text-xs" onClick={() => setAsk('call')}>Note a call</button><button className="btn-outline text-xs" onClick={() => setAsk('sms')}>Note an SMS</button></div>}</div>
            {(ask === 'call' || ask === 'sms') && <ReasonForm title={ask === 'call' ? 'Note this call' : 'Note this SMS'} label="What the customer said" button="Save" optional onSave={(text) => logOutreach(selected, ask as 'call' | 'sms', text)} onCancel={() => setAsk('')} />}
            {outreachLog.length ? <div className="space-y-1 text-xs text-[var(--text-3)]">{outreachLog.map((log) => <div key={log.id}>{new Date(log.created_at).toLocaleDateString()} · {log.channel} · {log.outcome || 'no outcome noted'} · {log.actor_name}</div>)}</div> : <div className="text-xs text-[var(--text-4)]">No calls noted yet.</div>}
          </div>}

          <div><h3 className="mb-2 text-sm font-semibold">History</h3><Timeline events={events} /></div>
        </div>}
      </div>
    </div>
    {rights.admin && <ComplaintCleanUp firm={anyFirm === '__combined__' ? companies[0]?.key || '' : anyFirm} call={api} onChanged={onChanged} />}
  </div>;
}
