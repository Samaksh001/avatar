import { fuzzyRank } from '../../service/fuzzy';
import React, { useMemo, useState } from 'react';
import { companyKeyOf } from './caseCompany';
import { finishedReplacements } from '../../utils/complaintStage';
import ParcelDetail from './ParcelDetail';
import { getToken } from '../../data/repositories/iamRepo';
import { useAuth } from '../../app/useAuth';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { dateToYmd } from '../../utils/format';
import { indiaIsoDate, indiaDateLabel } from '../../utils/indiaDate';
import { exportXlsx } from '../../utils/xlsxExport';
import { readXlsxGrid } from '../../utils/xlsxRead';
import { parseCsv } from '../../../server/lib/replacementImport.mjs';
import { IconDownload } from '../../components/ui/Icons';
import type { Company } from '../../types';

type Row = Record<string, any>;

const emptyEntryForm = { partyName: '', partyLedger: '', code: '', pickedAt: '', product: '', pieces: '1', holdingLocation: 'WITH_PICKUP', locationDetails: '', firm: '' };
function freeParcelCode(taken: Iterable<string>): string {
  const used = new Set([...taken].map(String));
  const free: string[] = [];
  for (let n = 1000; n <= 9999; n++) if (!used.has(String(n))) free.push(String(n));
  return free.length ? free[Math.floor(Math.random() * free.length)] : String(1000 + Math.floor(Math.random() * 9000));
}

function extraPartyNames(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((p) => String(p?.name || '').trim()).filter(Boolean);
  } catch { return []; }
}

async function api(path: string, init?: RequestInit) {
  const token = getToken();
  const response = await fetch(`/api/customer-operations${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}

const HOLDING_LOCATION_LABELS: Record<string, string> = {
  WITH_PICKUP: 'With pickup person',
  AT_OFFICE: 'At office',
  AT_GODOWN: 'At godown',
  AT_HOME: 'At home',
  AT_RETAILER: 'At retailer / shop',
  AT_TRANSPORT: 'At transport',
  OTHER: 'Other place',
};
const humanizeHoldingLocation = (value?: string | null) => (value ? HOLDING_LOCATION_LABELS[value] || value : '—');

function daysSince(iso: string): number {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 0;
  return Math.max(0, Math.floor((Date.now() - then) / 86400000));
}

interface ViewRow {
  id: number;
  reference: string;
  customer: string;
  product: string;
  datePickedDisplay: string;
  days: number;
  whereKept: string;
  bundleId: number | null;
  pickupNote: string;
  pickedBy: string;
  code: string;
  more: string;
  done: boolean;
  received: boolean;
  status: string;
  companyKey: string;
  sourceFirm: string;
}

export default function ReplacementSimplePanel({ firm, companies, replacements, bundles, onChanged }: { firm: string; companies: Company[]; replacements: Row[]; bundles: Row[]; onChanged: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [sentIds, setSentIds] = useState<Set<number>>(new Set());
  const [sendingId, setSendingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const [notAdded, setNotAdded] = useState<string[]>([]);
  const busy = React.useRef(false);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const [form, setForm] = useState({ ...emptyEntryForm });
  const [query, setQuery] = useState('');
  const [show, setShow] = useState<'open' | 'done' | 'all'>('open');
  const [moveTo, setMoveTo] = useState('');
  const [clearing, setClearing] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [edit, setEdit] = useState({ customerName: '', requestedItemName: '', pickedAt: '', holdingLocation: 'WITH_PICKUP', locationDetails: '' });
  const [editFrom, setEditFrom] = useState('');
  const [partyHits, setPartyHits] = useState<Row[]>([]);
  const partyTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const findParty = (text: string, target: string) => {
    if (partyTimer.current) clearTimeout(partyTimer.current);
    const q = text.trim();
    if (q.length < 2 || !target) { setPartyHits([]); return; }
    partyTimer.current = setTimeout(async () => {
      try { setPartyHits(((await api(`/ledger-candidates?firm=${encodeURIComponent(target)}&q=${encodeURIComponent(q)}`)).rows || []).slice(0, 8)); } catch { setPartyHits([]); }
    }, 250);
  };
  const { user, permissions } = useAuth(); const isAdmin = user?.role === 'Admin';
  // The server lets only a login that may manage dispatch change parcels; others just read this page.
  const canWrite = isAdmin || !!permissions?.manageDispatch;

  const bundleByCase = useMemo(() => {
    const map = new Map<number, Row>();
    for (const bundle of bundles) {
      const existing = map.get(bundle.replacement_id);
      if (!existing || new Date(bundle.picked_at || 0).getTime() > new Date(existing.picked_at || 0).getTime()) map.set(bundle.replacement_id, bundle);
    }
    return map;
  }, [bundles]);

  const MOBILE_PLACEHOLDER = /pending office review/i;
  const rows: ViewRow[] = useMemo(() => {
    const seen = new Set<string>();
    const finished = finishedReplacements(replacements, bundles);
    return replacements.map((caseRow) => {
      const bundle = bundleByCase.get(caseRow.id) || null;
      const pickedDate = bundle?.picked_at || caseRow.created_at;
      const caseProduct = caseRow.requested_item_name || caseRow.product_name || '';
      const pickupProduct = String(bundle?.item_names || '').trim();
      return {
        id: caseRow.id,
        reference: caseRow.reference || '—',
        customer: [caseRow.customer_name || caseRow.retailer_ledger_name, ...extraPartyNames(bundle?.extra_parties)].filter(Boolean).join(', ') || '—',
        product: (MOBILE_PLACEHOLDER.test(caseProduct) && pickupProduct ? pickupProduct : caseProduct || pickupProduct) || '—',
        datePickedDisplay: indiaDateLabel(pickedDate),
        days: pickedDate ? daysSince(pickedDate) : 0,
        whereKept: bundle ? humanizeHoldingLocation(bundle.holding_location) : '—',
        bundleId: bundle ? bundle.id : null,
        pickupNote: String(bundle?.notes || '').trim(),
        pickedBy: bundle?.picked_by_name || '',
        code: [bundle?.code_hidden ? '' : bundle?.code, bundle?.lr_number].filter(Boolean).join(' '),
        more: [caseRow.retailer_ledger_name, caseRow.phone, caseRow.serial_number, caseRow.invoice_number, pickupProduct, bundle?.transport_name, bundle?.location_details, bundle?.area].filter(Boolean).join(' '),
        status: bundle?.status || caseRow.status || '',
        companyKey: companyKeyOf(companies, caseRow.company_family, caseRow.sourceFirm || firm),
        done: finished.has(Number(caseRow.id)),
        received: bundle?.status === 'Received',
        sourceFirm: caseRow.sourceFirm || bundle?.sourceFirm || firm,
      };
    })
      .filter((row) => { const key = `${row.reference}|${row.datePickedDisplay}`; if (seen.has(key)) return false; seen.add(key); return true; })
      .sort((a, b) => b.days - a.days);
  }, [replacements, bundles, bundleByCase, firm, companies]);

  const filteredRows = useMemo(() => {
    const shown = rows.filter((row) => (show === 'all' ? true : show === 'done' ? row.done : !row.done));
    return fuzzyRank(shown, query, (row) => [row.reference, row.customer, row.product, row.whereKept, row.code, row.pickupNote, row.pickedBy, row.datePickedDisplay, row.status, row.more]);
  }, [rows, query, show]);
  const doneCount = rows.filter((row) => row.done).length;

  const [cleanWord, setCleanWord] = useState('');
  const [trash, setTrash] = useState<Row[] | null>(null);
  const [restoring, setRestoring] = useState('');
  const trashFirm = firm === '__combined__' ? (rows[0]?.sourceFirm || companies[0]?.key || '') : firm;
  const loadTrash = async () => { if (!isAdmin || !trashFirm) return; try { setTrash((await api(`/replacement-trash?firm=${encodeURIComponent(trashFirm)}`)).rows || []); } catch (e: any) { setError(e.message); } };
  const restore = async (batch: string) => {
    setRestoring(batch); setError(''); setNotice('');
    try { const r = await api(`/replacement-trash/${encodeURIComponent(batch)}/restore`, { method: 'POST', body: JSON.stringify({ firm: trashFirm }) }); setNotice(`Put back ${r.restored} case${r.restored === 1 ? '' : 's'}.${r.skipped?.length ? ` Not put back (number in use again): ${r.skipped.join(', ')}.` : ''}`); await onChanged(); await loadTrash(); }
    catch (e: any) { setError(e.message || 'Could not put them back.'); }
    finally { setRestoring(''); }
  };
  const clearFinished = async () => {
    if (!doneCount || cleanWord.trim().toUpperCase() !== 'DELETE') return;
    setClearing(true); setError(''); setNotice('');
    try {
      const scopes = firm === '__combined__' ? [...new Set(rows.filter((r) => r.done).map((r) => r.sourceFirm))] : [firm];
      let deleted = 0;
      for (const scope of scopes) deleted += Number((await api('/replacements/delete-finished', { method: 'POST', body: JSON.stringify({ firm: scope, confirm: 'DELETE' }) })).deleted || 0);
      setNotice(`Deleted ${deleted} received replacement${deleted === 1 ? '' : 's'}. They can be put back from Recently deleted below.`);
      setCleanWord('');
      await onChanged(); await loadTrash();
    } catch (e: any) { setError(e.message || 'Could not delete them.'); }
    finally { setClearing(false); }
  };

  const submitEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    const target = firm === '__combined__' ? form.firm : firm;
    if (!form.partyName.trim() || !form.code.trim()) { setError('Customer and CN / parcel code are both required.'); return; }
    if (!target) { setError('Choose which firm this entry belongs to.'); return; }
    const pieces = Number(form.pieces);
    if (form.product.trim() && (!Number.isInteger(pieces) || pieces < 1 || pieces > 9999)) { setError('Write how many pieces: a whole number, 1 or more.'); return; }
    if (form.pickedAt && form.pickedAt > indiaIsoDate()) { setError('The pickup date cannot be in the future.'); return; }
    const cn = form.code.trim(); const product = form.product.trim();
    const ledger = form.partyLedger && form.partyLedger === form.partyName.trim() ? form.partyLedger : '';
    if (busy.current) return;
    busy.current = true;
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setSaving(true); setError(''); setNotice('');
    try {
      const created = await api('/replacements', { method: 'POST', body: JSON.stringify({
        requestId, firm: target, customerName: form.partyName.trim(), retailerLedgerName: ledger || undefined,
        requestedItemName: product || `Replacement lot CN ${cn}`, requestedQuantity: product ? pieces : undefined,
        reason: `Logged from the BI app (CN ${cn}).`,
      }) });
      const taken = new Set(bundles.map((b) => String(b.code || '')));
      let bundle: Row | null = null; let lastErr = '';
      for (let attempt = 0; attempt < 4 && !bundle; attempt++) {
        const code = freeParcelCode(taken);
        try {
          bundle = await api('/replacement-bundles', { method: 'POST', body: JSON.stringify({
            firm: target, replacementId: created.id, code, partyName: form.partyName.trim(), partyLedger: ledger || undefined,
            notes: `CN ${cn}`, items: product ? [{ itemName: product, quantity: pieces }] : [],
            holdingLocation: form.holdingLocation, locationDetails: form.locationDetails.trim(),
            transportName: form.holdingLocation === 'AT_TRANSPORT' ? form.locationDetails.trim() : '',
          }) });
        } catch (e: any) { lastErr = e.message || ''; taken.add(code); if (!/code/i.test(lastErr)) break; }
      }
      if (!bundle) throw new Error(lastErr || 'Could not save the parcel.');
      if (form.pickedAt && form.pickedAt !== indiaIsoDate()) {
        await api(`/replacements/${created.id}/edit`, { method: 'POST', body: JSON.stringify({ firm: target, bundleId: bundle.id, pickedAt: new Date(`${form.pickedAt}T12:00:00+05:30`).toISOString() }) });
      }
      setNotice(`Entry created for ${form.partyName.trim()} (CN ${cn}). Code on the parcel for /rep: ${bundle.code}.`);
      setForm({ ...emptyEntryForm, firm: form.firm });
      setAdding(false);
      await onChanged();
    } catch (e: any) { setError(e.message || 'Could not create the entry.'); }
    finally { busy.current = false; setSaving(false); }
  };

  const importRegister = async (file: File) => {
    const target = firm === '__combined__' ? form.firm : firm;
    if (!target) { setError('Pick a single firm (not All Firms) before importing a register — each sheet belongs to one company.'); return; }
    setImporting(true); setError(''); setNotice(''); setNotAdded([]);
    try {
      const rows = /\.csv$/i.test(file.name)
        ? parseCsv(await file.text())
        : await readXlsxGrid(file);
      const body = await api('/replacement-import', { method: 'POST', body: JSON.stringify({ firm: target, rows }) });
      setNotice(`Imported ${body.created} entr${body.created === 1 ? 'y' : 'ies'} from ${file.name}.${body.skippedRows ? ` ${body.skippedRows} heading or blank row${body.skippedRows === 1 ? '' : 's'} skipped.` : ''}`);
      const rowName = (r: Row) => `Row ${r.line}${r.code ? ` (${r.code}${r.party ? `, ${r.party}` : ''})` : r.party ? ` (${r.party})` : ''}`;
      setNotAdded([
        ...(body.duplicateRows || []).map((r: Row) => `${rowName(r)}: already in the list, left as it is`),
        ...[...(body.badRows || []), ...(body.failed || [])].map((r: Row) => `${rowName(r)}: ${r.error}`),
      ]);
      await onChanged();
    } catch (e: any) { setError(e.message || 'Could not import that file.'); }
    finally { setImporting(false); }
  };

  const startEdit = (row: ViewRow) => {
    const caseRow = replacements.find((r) => r.id === row.id) || {};
    const bundle = bundleByCase.get(row.id) || null;
    const from = bundle?.picked_at || caseRow.created_at ? indiaIsoDate(bundle?.picked_at || caseRow.created_at) : '';
    setEditFrom(from);
    setEditingId(row.id);
    setMoveTo('');
    setError(''); setNotice('');
    setEdit({
      customerName: caseRow.customer_name || caseRow.retailer_ledger_name || '',
      requestedItemName: caseRow.requested_item_name || '',
      pickedAt: from,
      holdingLocation: bundle?.holding_location || 'WITH_PICKUP',
      locationDetails: bundle?.location_details || bundle?.transport_name || '',
    });
  };

  const saveEdit = async (row: ViewRow) => {
    setSavingEdit(true); setError('');
    try {
      await api(`/replacements/${row.id}/edit`, { method: 'POST', body: JSON.stringify({
        firm: row.sourceFirm,
        bundleId: row.bundleId ?? undefined,
        customerName: edit.customerName.trim(),
        requestedItemName: edit.requestedItemName.trim(),
        pickedAt: edit.pickedAt && edit.pickedAt !== editFrom ? new Date(`${edit.pickedAt}T12:00:00+05:30`).toISOString() : undefined,
        holdingLocation: edit.holdingLocation,
        locationDetails: edit.locationDetails.trim(),
        transportName: edit.holdingLocation === 'AT_TRANSPORT' ? edit.locationDetails.trim() : '',
      }) });
      if (moveTo && moveTo !== row.companyKey) {
        await api(`/replacements/${row.id}/company`, { method: 'POST', body: JSON.stringify({ firm: row.sourceFirm, company: moveTo }) });
      }
      setEditingId(null);
      setNotice(moveTo && moveTo !== row.companyKey ? `${row.reference} moved to ${companies.find((c) => c.key === moveTo)?.name || moveTo}.` : row.bundleId ? `${row.reference} updated.` : `${row.reference}'s customer/product updated. It has no parcel yet, so date picked / where kept can't be saved until one exists.`);
      await onChanged();
    } catch (e: any) { setError(e.message || 'Could not save those changes.'); }
    finally { setSavingEdit(false); }
  };

  const remove = async (row: ViewRow) => {
    if (!window.confirm(`Delete ${row.reference} (${row.customer})?\n\nThis removes the case, its parcel, items, follow-ups and evidence, and releases any reserved stock. An Admin can put it back from Recently deleted at the foot of this page.`)) return;
    setDeletingId(row.id); setError('');
    try {
      await api(`/replacements/${row.id}/delete`, { method: 'POST', body: JSON.stringify({ firm: row.sourceFirm }) });
      onChanged(); if (trash) void loadTrash();
    } catch (e: any) { setError(e.message || 'Could not delete this case.'); }
    finally { setDeletingId(null); }
  };

  const sendReminder = async (row: ViewRow) => {
    if (!row.bundleId) return;
    setSendingId(row.id); setError('');
    try {
      await api(`/replacement-bundles/${row.bundleId}/follow-ups`, { method: 'POST', body: JSON.stringify({ firm: row.sourceFirm, note: `Reminder: pending ${row.days} days` }) });
      setSentIds((current) => new Set(current).add(row.id));
      await onChanged();
    } catch (e: any) { setError(e.message); } finally { setSendingId(null); }
  };

  const exportExcel = () => {
    const firmLabel = firm === '__combined__' ? 'AllFirms' : (companies.find((c) => c.key === firm)?.name || firm);
    const slug = String(firmLabel).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || 'firm';
    exportXlsx(`replacement-cases-${slug}-${dateToYmd(new Date())}`, [
      { key: 'reference', header: 'Case' },
      { key: 'customer', header: 'Customer' },
      { key: 'product', header: 'Product' },
      { key: 'datePickedDisplay', header: 'Date picked' },
      { key: 'daysLabel', header: 'Days passed' },
      { key: 'whereKept', header: 'Where kept' },
    ], filteredRows.map((row) => ({ ...row, daysLabel: `${row.days} day${row.days === 1 ? '' : 's'}` })), 'Replacement cases');
  };

  return <div className="space-y-3">
    { }
    {(error || notice) && <div role="status" className={`sticky top-[72px] z-10 [overflow-wrap:anywhere] rounded-lg border px-3 py-2 text-sm ${error ? 'border-[var(--bad-line)] bg-[var(--bad-bg)] text-[var(--bad)]' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{error || notice}</div>}
    {notAdded.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
      <div className="flex items-center justify-between gap-2"><b>{notAdded.length} row{notAdded.length === 1 ? ' was' : 's were'} not added</b><button type="button" className="btn-ghost text-xs" onClick={() => setNotAdded([])}>Close</button></div>
      <ul className="mt-1 max-h-48 list-disc overflow-auto pl-5 [overflow-wrap:anywhere]">{notAdded.map((line, i) => <li key={i}>{line}</li>)}</ul>
    </div>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <input
        className="input w-full max-w-xs text-sm"
        placeholder="Search CN, party, mobile, item, place…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-full border border-[var(--border)] p-0.5 text-xs">
        {([['open', `Open (${rows.length - doneCount})`], ['done', `Received (${doneCount})`], ['all', 'All']] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setShow(key)} className={`rounded-full px-3 py-1 font-medium ${show === key ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-3)]'}`}>{label}</button>
        ))}
      </div>
      {canWrite && <><button className="btn-outline text-xs" onClick={() => { setAdding((v) => !v); setError(''); setNotice(''); }}>{adding ? 'Cancel' : '+ Add entry'}</button>
      <label className={`btn-outline text-xs ${importing ? 'pointer-events-none opacity-60' : 'cursor-pointer'}`}>
        {importing ? 'Importing…' : 'Import register (Excel)'}
        <input type="file" accept=".xlsx,.csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importRegister(f); }} />
      </label></>}
      <button className="btn-outline text-xs" onClick={exportExcel} disabled={!filteredRows.length}><IconDownload width={14} height={14} /> Export Excel</button>
      </div>
    </div>
    {adding && <form className="card space-y-3 p-4" onSubmit={submitEntry}>
      <h3 className="text-sm font-semibold text-[var(--text-2)]">New replacement entry</h3>
      <div className="grid gap-3 md:grid-cols-3">
        <div className="relative">
          <label className="block text-xs font-medium text-[var(--text-2)]">Customer / party *
            <input maxLength={120} className="input mt-1 w-full" value={form.partyName} placeholder="Type the Tally party: name or code"
              onChange={(e) => { setForm({ ...form, partyName: e.target.value, partyLedger: '' }); findParty(e.target.value, firm === '__combined__' ? form.firm : firm); }}
              onBlur={() => setTimeout(() => setPartyHits([]), 200)} /></label>
          {form.partyLedger && <div className="mt-0.5 text-[11px] text-emerald-700">Tally party: linked to the shop</div>}
          {partyHits.length > 0 && <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm shadow-lg">
            {partyHits.map((p) => <li key={p.key}><button type="button" className="block w-full px-3 py-1.5 text-left hover:bg-[var(--surface-2)]" onMouseDown={(e) => e.preventDefault()} onClick={() => { setForm({ ...form, partyName: p.name, partyLedger: p.name }); setPartyHits([]); }}>
              <b>{p.name}</b>{p.address ? <span className="block break-words text-[11px] text-[var(--text-4)]">{p.address}</span> : null}</button></li>)}
          </ul>}
        </div>
        <label className="block text-xs font-medium text-[var(--text-2)]">CN / parcel code *
          <input className="input mt-1 w-full" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="e.g. 269-273" />
          <span className="mt-0.5 block text-[11px] font-normal text-[var(--text-4)]">Kept on the parcel. The parcel also gets a 4-digit code to write on it, for /rep.</span></label>
        <label className="block text-xs font-medium text-[var(--text-2)]">Date picked
          <input type="date" max={indiaIsoDate()} className="input mt-1 w-full" value={form.pickedAt} onChange={(e) => setForm({ ...form, pickedAt: e.target.value })} /></label>
        <div className="grid grid-cols-[1fr_5rem] gap-2">
          <label className="block text-xs font-medium text-[var(--text-2)]">Product / items
            <input className="input mt-1 w-full" value={form.product} onChange={(e) => setForm({ ...form, product: e.target.value })} /></label>
          <label className="block text-xs font-medium text-[var(--text-2)]">Pieces
            <input type="number" min={1} className="input mt-1 w-full" value={form.pieces} onChange={(e) => setForm({ ...form, pieces: e.target.value })} /></label>
        </div>
        <label className="block text-xs font-medium text-[var(--text-2)]">Where kept
          <select className="input mt-1 w-full" value={form.holdingLocation} onChange={(e) => setForm({ ...form, holdingLocation: e.target.value })}>
            <option value="WITH_PICKUP">With pickup person</option>
            <option value="AT_RETAILER">At retailer / shop</option>
            <option value="AT_TRANSPORT">At transport</option>
            <option value="AT_OFFICE">At office</option>
          </select></label>
        <label className="block text-xs font-medium text-[var(--text-2)]">Location details / transport
          <input className="input mt-1 w-full" value={form.locationDetails} onChange={(e) => setForm({ ...form, locationDetails: e.target.value })} /></label>
      </div>
      {firm === '__combined__' && <label className="block text-xs font-medium text-[var(--text-2)]">Firm *
        <select className="input mt-1 w-full md:w-64" value={form.firm} onChange={(e) => setForm({ ...form, firm: e.target.value })}>
          <option value="">Select a firm…</option>
          {companies.map((c) => <option key={c.key} value={c.key}>{c.name || c.key}</option>)}
        </select></label>}
      <button className="btn-primary text-sm" disabled={saving}>{saving ? 'Saving…' : 'Create entry'}</button>
    </form>}
    <div className="card overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-[var(--surface-2)] text-left text-xs uppercase tracking-wide text-[var(--text-3)]">
          <tr><th className="p-3">Case</th><th className="p-3">Customer</th><th className="p-3">Product</th><th className="p-3">Date picked</th><th className="p-3">Days passed</th><th className="p-3">Where kept</th><th className="p-3">Status</th><th className="p-3">Reminder</th>{isAdmin && <th className="p-3" />}</tr>
        </thead>
        <tbody>
          {filteredRows.length ? filteredRows.map((row) => (editingId === row.id
            ? <tr key={row.id} className="border-t border-[var(--border)] bg-[var(--surface-2)]">
              <td className="p-3 font-medium align-top">{row.reference}</td>
              <td className="p-2"><input maxLength={120} className="input w-full text-xs" value={edit.customerName} onChange={(e) => setEdit({ ...edit, customerName: e.target.value })} /></td>
              <td className="p-2"><input maxLength={200} className="input w-full text-xs" value={edit.requestedItemName} onChange={(e) => setEdit({ ...edit, requestedItemName: e.target.value })} /></td>
              <td className="p-2"><input type="date" max={indiaIsoDate()} className="input w-full text-xs" value={edit.pickedAt} onChange={(e) => setEdit({ ...edit, pickedAt: e.target.value })} /></td>
              <td className="p-3 text-xs text-[var(--text-4)] align-top">recalculates</td>
              <td className="p-2">
                <select className="input w-full text-xs" value={edit.holdingLocation} onChange={(e) => setEdit({ ...edit, holdingLocation: e.target.value })}>
                  {Object.entries(HOLDING_LOCATION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <input className="input mt-1 w-full text-xs" placeholder="location details / transport" value={edit.locationDetails} onChange={(e) => setEdit({ ...edit, locationDetails: e.target.value })} />
              </td>
              <td className="p-2">
                <label className="block text-[11px] text-[var(--text-4)]">Company
                  <select className="input mt-0.5 w-full text-xs" value={moveTo || row.companyKey} onChange={(e) => setMoveTo(e.target.value)}>
                    {!row.companyKey && <option value="">(not set)</option>}
                    {companies.map((c) => <option key={c.key} value={c.key}>{c.name || c.key}</option>)}
                  </select>
                </label>
              </td>
              <td className="p-2" colSpan={isAdmin ? 2 : 1}>
                <div className="flex gap-1.5">
                  <button className="btn-primary text-xs" disabled={savingEdit} onClick={() => saveEdit(row)}>{savingEdit ? 'Saving…' : 'Save'}</button>
                  <button className="btn-ghost text-xs" disabled={savingEdit} onClick={() => setEditingId(null)}>Cancel</button>
                </div>
              </td>
            </tr>
            : <React.Fragment key={row.id}><tr className={`border-t border-[var(--border)] ${openId === row.id ? 'bg-[var(--surface-2)]' : ''}`}>
              <td className="p-3 font-medium"><button className="text-left hover:underline" title="Open the parcel: items, follow-ups, history" onClick={() => setOpenId(openId === row.id ? null : row.id)}>{openId === row.id ? '▾' : '▸'} {row.reference}</button></td>
              <td className="min-w-[200px] max-w-[18rem] p-3 [overflow-wrap:anywhere]"><button className="text-left hover:underline" onClick={() => setOpenId(openId === row.id ? null : row.id)}>{row.customer.length > 90 ? <span title={row.customer}>{row.customer.slice(0, 90)}…</span> : row.customer}</button>
                {row.pickupNote && <button className="mt-0.5 block max-w-[22rem] truncate text-left text-xs text-[var(--text-3)]" title={`${row.pickedBy ? `${row.pickedBy}: ` : ''}${row.pickupNote}`} onClick={() => setOpenId(row.id)}><span className="font-semibold text-[var(--accent)]">Pickup note:</span> {row.pickupNote}</button>}</td>
              <td className="min-w-[200px] max-w-[18rem] p-3 [overflow-wrap:anywhere]">{row.product.length > 120 ? <span title={row.product}>{row.product.slice(0, 120)}…</span> : row.product}</td>
              <td className="whitespace-nowrap p-3">{row.datePickedDisplay}</td>
              <td className="p-3"><span className={`chip ${row.done || row.days <= 7 ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{row.days} day{row.days === 1 ? '' : 's'}</span></td>
              <td className="min-w-[8rem] max-w-[14rem] p-3 [overflow-wrap:anywhere]">{row.whereKept}</td>
              <td className="p-3">{row.done ? <span className="chip bg-emerald-100 text-emerald-700">{row.status || 'Received'}</span> : <span className="text-xs text-[var(--text-3)]">{row.status || 'Open'}</span>}</td>
              <td className="p-3">
                <div className="flex items-center gap-1.5">
                  {row.received ? <span className="text-xs text-[var(--text-4)]" title="This parcel has been received, so the entry is locked.">Locked</span> : canWrite && <button className="btn-ghost text-xs" onClick={() => startEdit(row)}>Edit</button>}
                  {canWrite && row.bundleId && !row.done ? (sentIds.has(row.id)
                    ? <span className="chip bg-emerald-100 text-emerald-700">Reminder note added</span>
                    : <button className="btn-outline text-xs" disabled={sendingId === row.id} onClick={() => sendReminder(row)}>{sendingId === row.id ? 'Saving…' : 'Add reminder note'}</button>
                  ) : null}
                </div>
              </td>
              {isAdmin && <td className="p-3 text-right">
                <button className="btn-ghost text-xs text-red-600" disabled={deletingId === row.id} onClick={() => remove(row)}>{deletingId === row.id ? 'Deleting…' : 'Delete'}</button>
              </td>}
            </tr>
            {openId === row.id && <tr><td colSpan={isAdmin ? 9 : 8} className="p-0"><ParcelDetail bundle={bundles.find((b) => b.id === row.bundleId) || null} firm={row.sourceFirm || firm} canWrite={canWrite} /></td></tr>}
            </React.Fragment>)) : <tr><td className="p-8 text-center text-[var(--text-4)]" colSpan={isAdmin ? 9 : 8}>{query.trim() ? 'No cases match that search.' : show === 'done' ? 'Nothing received yet.' : 'No replacement cases yet.'}</td></tr>}
        </tbody>
      </table>
    </div>
    { }
    {isAdmin && <details className="card p-3 text-sm" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && trash === null) void loadTrash(); }}>
      <summary className="cursor-pointer font-semibold text-[var(--text-2)]">Clean up (Admin)</summary>
      <div className="mt-3 space-y-4">
        <div className="rounded-lg border border-[var(--bad-line)] bg-[var(--bad-bg)] p-3">
          <div className="font-medium text-[var(--bad)]">Delete the {doneCount} received replacement{doneCount === 1 ? '' : 's'}</div>
          <p className="mt-1 text-xs text-[var(--text-3)]">They are removed from the lists with their parcels, items and notes. You can put them back below.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input className="input w-40 text-xs" placeholder="Type DELETE" value={cleanWord} onChange={(e) => setCleanWord(e.target.value)} />
            <button className="btn-outline text-xs text-red-600" disabled={clearing || !doneCount || cleanWord.trim().toUpperCase() !== 'DELETE'} onClick={clearFinished}>{clearing ? 'Deleting…' : `Delete received (${doneCount})`}</button>
          </div>
        </div>
        <div>
          <div className="font-medium text-[var(--text-2)]">Recently deleted</div>
          {trash === null ? <div className="text-xs text-[var(--text-4)]">Loading…</div> : !trash.length ? <div className="text-xs text-[var(--text-4)]">Nothing deleted yet.</div> : (
            <ul className="mt-1 space-y-1">{trash.map((t) => (
              <li key={t.batch} className="flex flex-wrap items-center justify-between gap-2 rounded bg-[var(--surface-2)] px-2 py-1.5 text-xs">
                <span>{indiaDateLabel(t.at)} · {t.cases} case{t.cases === 1 ? '' : 's'}{t.by ? ` · by ${t.by}` : ''} · <span className="text-[var(--text-4)]">{(t.references || []).join(', ')}{t.cases > (t.references || []).length ? '…' : ''}</span></span>
                {t.restored >= t.cases ? <span className="chip bg-emerald-100 text-emerald-700">Put back</span>
                  : <button className="btn-outline text-xs" disabled={!!restoring} onClick={() => restore(t.batch)}>{restoring === t.batch ? 'Putting back…' : 'Put back'}</button>}
              </li>))}</ul>
          )}
        </div>
      </div>
    </details>}
  </div>;
}
