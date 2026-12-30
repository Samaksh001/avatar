import React, { FormEvent, useCallback, useEffect, useState } from 'react';
import { TableSkeleton } from '../../components/common/States';
import { Banner, Chip } from './OpsUI';
import { useApp } from '../../app/store';
import { centreShopHref } from './centreLinks';
import { ReasonForm, oneTimeKey, serviceApi as api, useServiceRights } from './serviceBits';

type Row = Record<string, any>;
const inr = (n: number) => '₹' + (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN');
const owes = (n: number) => (n > 0 ? `You owe ${inr(n)}` : n < 0 ? `The centre owes you ${inr(-n)}` : 'Nothing due');

export default function ServiceCentreLedgerPanel({ firm, pageFirm, centres }: { firm: string; pageFirm: string; centres: Row[] }) {
  const { companies } = useApp();
  const centreById = React.useMemo(() => new Map(centres.map((c) => [String(c.id), c])), [centres]);
  const [summary, setSummary] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCentreId, setSelectedCentreId] = useState<string>('');
  const [entries, setEntries] = useState<Row[]>([]);
  const [balance, setBalance] = useState(0);
  const [form, setForm] = useState({ entryType: 'credit', amount: '', reason: '', reference: '' });
  const [key, setKey] = useState(() => oneTimeKey('ledger')); const [busy, setBusy] = useState(false);
  const [undoing, setUndoing] = useState<number | null>(null);
  const { money } = useServiceRights();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadSummary = useCallback(async () => {
    if (!money || !firm || firm === '__combined__') { setLoading(false); return; }
    setLoading(true);
    try { const result = await api(`/service-centre-ledger-summary?firm=${encodeURIComponent(firm)}`); setSummary(result.rows || []); setError(''); } catch (e: any) { setError(e.message); } finally { setLoading(false); }
  }, [firm, money]);
  useEffect(() => { void loadSummary(); }, [loadSummary]);

  const loadEntries = useCallback(async (centreId: string) => {
    if (!centreId) { setEntries([]); setBalance(0); return; }
    try { const result = await api(`/service-centres/${centreId}/ledger?firm=${encodeURIComponent(firm)}`); setEntries(result.rows || []); setBalance(result.balance || 0); } catch (e: any) { setError(e.message); }
  }, [firm]);
  useEffect(() => { setUndoing(null); setKey(oneTimeKey('ledger')); void loadEntries(selectedCentreId); }, [selectedCentreId, loadEntries]);
  const undo = async (entryId: number, reason: string) => {
    await api(`/service-centres/${selectedCentreId}/ledger/${entryId}/reverse`, { method: 'POST', body: JSON.stringify({ firm, reason }) });
    setUndoing(null); setError(''); setNotice('Entry reversed. Both lines stay in the list.');
    await Promise.all([loadSummary(), loadEntries(selectedCentreId)]);
  };
  const undone = React.useMemo(() => new Set(entries.filter((e) => e.source_type === 'reversal').map((e) => Number(e.source_id))), [entries]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!selectedCentreId) { setError('Select a service centre first.'); return; }
    setBusy(true);
    try {
      await api(`/service-centres/${selectedCentreId}/ledger`, { method: 'POST', body: JSON.stringify({ firm, entryType: form.entryType, amount: Number(form.amount), reason: form.reason, reference: form.reference, idempotencyKey: key }) });
      setForm({ entryType: 'credit', amount: '', reason: '', reference: '' });
      setKey(oneTimeKey('ledger')); setError(''); setNotice('Entry saved.');
      await Promise.all([loadSummary(), loadEntries(selectedCentreId)]);
    } catch (e: any) { setError(e.message); setNotice(''); } finally { setBusy(false); }
  };

  if (!money) return null;
  return <div className="space-y-4">
    <Banner error={error} notice={notice} />
    {loading ? <TableSkeleton rows={5} cols={2} /> : <div className="card overflow-hidden">
      <div className="border-b p-4" style={{ borderColor: 'var(--border)' }}><h2 className="font-semibold">Money due to centres</h2><p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>Click a centre to see its entries or add one.</p></div>
      <div className="overflow-auto"><table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide" style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}><tr><th className="p-3">Service centre</th><th className="p-3">Balance</th></tr></thead>
        <tbody>{summary.length ? summary.map((row, i) => <tr key={row.service_centre_id} onClick={() => setSelectedCentreId(String(row.service_centre_id))}
          className="enter row-live cursor-pointer border-t"
          style={{ borderColor: 'var(--border)', ['--enter-i' as any]: Math.min(i, 12), background: String(row.service_centre_id) === selectedCentreId ? 'var(--accent-soft)' : undefined }}>
          <td className="p-3 font-medium">{row.ledger_name}{(() => { const href = centreShopHref(centreById.get(String(row.service_centre_id)), companies, pageFirm); return href ? <a href={href} onClick={(e) => e.stopPropagation()} className="ml-2 text-xs font-normal hover:underline" style={{ color: 'var(--accent)' }} title="Open this centre's Retailer 360">Shop 360</a> : null; })()}</td>
          <td className="p-3"><span className="font-semibold" style={{ color: row.balance > 0 ? 'var(--warn)' : row.balance < 0 ? 'var(--accent-text)' : 'var(--text-3)' }}>{owes(row.balance)}</span></td>
        </tr>) : <tr><td className="p-8 text-center" style={{ color: 'var(--text-4)' }} colSpan={2}>No service centres yet.</td></tr>}</tbody>
      </table></div>
    </div>}

    {selectedCentreId && <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_320px]">
      <div className="card overflow-hidden">
        <div className="border-b p-4" style={{ borderColor: 'var(--border)' }}><h2 className="font-semibold">Entries</h2><div className="mt-1 text-sm">Balance now: <span className="font-semibold">{owes(balance)}</span></div></div>
        <div className="overflow-auto"><table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide" style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}><tr><th className="p-3">Date</th><th className="p-3">Type</th><th className="p-3">Amount</th><th className="p-3">Reason</th><th className="p-3"></th></tr></thead>
          <tbody>{entries.length ? entries.map((entry, i) => <tr key={entry.id} className="enter border-t" style={{ borderColor: 'var(--border)', ['--enter-i' as any]: Math.min(i, 12) }}>
            <td className="p-3" style={{ color: 'var(--text-3)' }}>{new Date(entry.created_at).toLocaleDateString()}</td>
            <td className="p-3"><Chip tone={entry.entry_type === 'credit' ? 'warn' : 'accent'}>{entry.entry_type === 'credit' ? 'You owe' : 'They owe'}</Chip></td>
            <td className="p-3 font-medium">{inr(entry.amount)}</td>
            <td className="p-3">{entry.reason}{entry.reference ? <div className="text-xs" style={{ color: 'var(--text-4)' }}>Ref: {entry.reference}</div> : null}{undoing === entry.id && <div className="mt-2"><ReasonForm title={`Reverse ${inr(entry.amount)}?`} label="Why it is wrong" button="Reverse this entry" onSave={(reason) => undo(entry.id, reason)} onCancel={() => setUndoing(null)} /></div>}</td>
            <td className="p-3 text-right">{undone.has(Number(entry.id)) ? <span className="text-xs" style={{ color: 'var(--text-4)' }}>Reversed</span> : entry.source_type !== 'reversal' && undoing !== entry.id && <button type="button" className="btn-outline text-xs" onClick={() => setUndoing(entry.id)}>Reverse</button>}</td>
          </tr>) : <tr><td className="p-8 text-center" style={{ color: 'var(--text-4)' }} colSpan={5}>No entries yet.</td></tr>}</tbody>
        </table></div>
      </div>
      <form className="card space-y-3 p-4" onSubmit={submit}>
        <h2 className="font-semibold">Add an entry</h2>
        <label className="block text-xs font-medium" style={{ color: 'var(--text-2)' }}>Type<select className="input mt-1 w-full" value={form.entryType} onChange={(e) => setForm({ ...form, entryType: e.target.value })}><option value="credit">You owe the centre</option><option value="debit">The centre owes you</option></select></label>
        <label className="block text-xs font-medium" style={{ color: 'var(--text-2)' }}>Amount *<input required type="number" min="0.01" step="0.01" className="input mt-1 w-full" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
        <label className="block text-xs font-medium" style={{ color: 'var(--text-2)' }}>Reason *<input required maxLength={300} className="input mt-1 w-full" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
        <label className="block text-xs font-medium" style={{ color: 'var(--text-2)' }}>Reference<input maxLength={120} className="input mt-1 w-full" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></label>
        <button className="btn-primary w-full justify-center" disabled={busy}>{busy ? 'Saving…' : 'Post entry'}</button>
      </form>
    </div>}
  </div>;
}
