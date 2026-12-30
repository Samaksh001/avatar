import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { advertisementRepo } from '../../data/repositories/advertisementRepo';
import { submitWrite } from '../offline/outbox';
import { useRetailerSearch, shopLine } from '../useSearch';
import { MCard, ListRow, BottomSheet, BigButton, Field, MInput, MTextarea, SearchBar, Skeleton, EmptyState, StatusText, Tone, InlineError } from '../ui';
import { useRegisterRefresh } from '../usePullToRefresh';
import { hapticConfirm } from '../haptics';

const TONE: Record<string, Tone> = { Pending: 'amber', Requested: 'amber', Approved: 'green', Rejected: 'red', Hold: 'amber', Issued: 'blue', Completed: 'green' };

export default function Advertisement() {
  const { firm } = useApp();
  const [sp] = useSearchParams();
  const initialRetailer = sp.get('retailer') || '';
  const { data, loading, error, reload } = useAsync(() => advertisementRepo.list({ firm }), [firm]);
  const [create, setCreate] = useState(!!initialRetailer || sp.get('new') === '1');
  useRegisterRefresh(reload);
  return (
    <div className="space-y-3">
      <BigButton onClick={() => setCreate(true)}>Ask for a board or banner</BigButton>
      {loading ? <Skeleton rows={5} /> : error ? <InlineError error={error} onRetry={reload} /> : (data?.rows || []).length === 0 ? <EmptyState title="No requests yet" /> : (
        <MCard>
          {(data?.rows || []).map((r) => (
            <ListRow key={r.id} title={r.retailer_ledger_name} subtitle={<span>{r.item_type}{r.salesman || r.requested_by_name ? ` · ${r.salesman || r.requested_by_name}` : ''}</span>}
              right={<StatusText tone={TONE[r.status] || 'ink'}>{r.status}</StatusText>} rightSub={r.cost ? `₹${r.cost}` : undefined} />
          ))}
        </MCard>
      )}
      <CreateSheet open={create} onClose={() => setCreate(false)} firm={firm} initialRetailer={initialRetailer} onDone={() => { setCreate(false); reload(); }} />
    </div>
  );
}

function CreateSheet({ open, onClose, firm: pageFirm, initialRetailer, onDone }: { open: boolean; onClose: () => void; firm: string; initialRetailer: string; onDone: () => void }) {
  const { companies } = useApp();
  const books = companies.filter((c) => c.key !== '__combined__');
  const [picked, setPicked] = useState('');
  const firm = pageFirm !== '__combined__' ? pageFirm : books.length === 1 ? books[0].key : picked;
  const { data: types } = useAsync(() => advertisementRepo.itemTypes(), []);
  const [retailer, setRetailer] = useState(initialRetailer);
  const [itemType, setItemType] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [pick, setPick] = useState(false);
  const [q, setQ] = useState('');
  const { rows } = useRetailerSearch(firm || pageFirm, q, pick && !!firm, 20);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  async function save() {
    if (!firm) { setMsg('Pick the company first.'); return; }
    if (!retailer || !itemType) { setMsg('Retailer and item type required'); return; }
    hapticConfirm();
    setSaving(true); setMsg('');
    const res = await submitWrite({ entityType: 'advertisement_request', firm, label: `Ad · ${retailer}`,
      payload: { firm, retailerLedgerName: retailer, itemType, reason, salesmanNote: note } });
    setSaving(false);
    if (res.status === 'synced' || res.status === 'conflict') onDone();
    else if (res.queued) { setMsg('Saved — it sends in the background.'); onDone(); }
    else setMsg(res.error || 'Could not save');
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Advertisement request" footer={<BigButton onClick={save} disabled={saving || !firm || !retailer || !itemType}>{saving ? 'Saving…' : 'Submit request'}</BigButton>}>
      <div className="space-y-3">
        {pageFirm === '__combined__' && books.length > 1 && (
          <Field label="Company">
            <div className="flex flex-wrap gap-2">
              {books.map((c) => <button key={c.key} type="button" aria-pressed={picked === c.key} onClick={() => { if (picked && picked !== c.key) setRetailer(''); setPicked(c.key); }} className={`min-h-11 rounded-full px-3 py-1.5 text-[12px] font-semibold ${picked === c.key ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'border border-[var(--border)]'}`}>{c.name}</button>)}
            </div>
          </Field>
        )}
        <Field label="Retailer"><button disabled={!firm} onClick={() => setPick(true)} className={`w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-left text-[15px] ${retailer ? '' : 'text-[var(--text-4)]'}`}>{retailer || (firm ? 'Select retailer' : 'Pick the company first')}</button></Field>
        <Field label="Item Type">
          <div className="flex flex-wrap gap-2">
            {(types?.rows || []).map((t) => <button key={t.id} onClick={() => setItemType(t.name)} className={`rounded-full px-3 py-1.5 text-[12px] font-semibold ${itemType === t.name ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'border border-[var(--border)]'}`}>{t.name}</button>)}
          </div>
          {(types?.rows || []).length === 0 && <MInput value={itemType} onChange={(e) => setItemType(e.target.value)} placeholder="e.g. Glow board, Banner" />}
        </Field>
        <Field label="Reason"><MTextarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this needed?" /></Field>
        <Field label="Note (optional)"><MInput value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        {msg && <div className="text-[12px] text-[var(--warn)]">{msg}</div>}
      </div>
      <BottomSheet open={pick} onClose={() => setPick(false)} title="Select retailer" search={<SearchBar value={q} onChange={setQ} placeholder="Search…" autoFocus />}>
        <MCard className="mt-3">{rows.length === 0 ? <div className="p-3"><EmptyState icon="search" title={q.trim() ? 'No retailers match' : 'Type to search'} /></div> : rows.map((r) => <ListRow key={r.id} title={r.ledgerName} subtitle={shopLine(r, r.state)} onClick={() => { setRetailer(r.ledgerName); setPick(false); }} />)}</MCard>
      </BottomSheet>
    </BottomSheet>
  );
}
