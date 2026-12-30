import React, { useCallback, useEffect, useState } from 'react';
import { ReasonForm, serviceApi as api, useServiceRights } from './serviceBits';

type Row = Record<string, any>;
const bucketTone: Record<string, string> = { expired: 'bg-red-100 text-red-700', critical: 'bg-amber-100 text-amber-800', approaching: 'bg-[var(--accent-soft-2)] text-[var(--accent-text)]', forward: 'bg-[var(--surface-3)] text-[var(--text-2)]', safe: 'bg-emerald-100 text-emerald-700' };
const bucketLabel: Record<string, string> = { expired: 'Expired', critical: 'Critical (≤30d)', approaching: 'Approaching (≤90d)', forward: 'Later (≤180d)', safe: 'Safe' };
const bucketOrder = ['expired', 'critical', 'approaching', 'forward', 'safe'];

export default function WarrantyOutreachPanel({ firm }: { firm: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [bucket, setBucket] = useState<string>('critical');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const { manage } = useServiceRights();
  const [asking, setAsking] = useState<{ id: number; channel: 'call' | 'sms' } | null>(null);

  const load = useCallback(async () => {
    if (!firm || firm === '__combined__') return;
    try { const result = await api(`/warranty-outreach?firm=${encodeURIComponent(firm)}`); setRows(result.rows || []); setError(''); } catch (e: any) { setError(e.message); }
  }, [firm]);
  useEffect(() => { void load(); }, [load]);

  const logOutreach = async (row: Row, channel: 'call' | 'sms', outcome: string) => {
    await api(`/complaints/${row.complaint_id}/warranty-outreach`, { method: 'POST', body: JSON.stringify({ firm, channel, outcome }) });
    setAsking(null); setNotice('Saved.'); await load();
  };

  const counts = bucketOrder.reduce((acc, key) => ({ ...acc, [key]: rows.filter((row) => row.bucket === key).length }), {} as Record<string, number>);
  const visible = rows.filter((row) => row.bucket === bucket);

  return <div className="space-y-4">
    <div><h2 className="font-semibold">Warranty ending</h2><p className="mt-1 text-xs text-[var(--text-3)]">Customers whose warranty ends soon, from complaints with a purchase date. Call them before it ends.</p></div>
    {(error || notice) && <div className={`rounded-lg border px-3 py-2 text-sm ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{error || notice}</div>}
    <div className="grid gap-3 md:grid-cols-5">
      {bucketOrder.map((key) => <button key={key} onClick={() => setBucket(key)} className={`card p-3 text-left transition-colors ${bucket === key ? 'ring-2 ring-[var(--accent-border)]' : 'hover:border-[var(--accent-border)]'}`}>
        <div className={`chip ${bucketTone[key]}`}>{bucketLabel[key]}</div>
        <div className="mt-2 text-2xl font-semibold text-[var(--text)]">{counts[key] || 0}</div>
      </button>)}
    </div>
    <div className="card overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-[var(--surface-2)] text-left text-xs uppercase tracking-wide text-[var(--text-3)]"><tr><th className="p-3">Customer</th><th className="p-3">Product</th><th className="p-3">Purchased</th><th className="p-3">Expiry</th><th className="p-3">Action</th></tr></thead>
        <tbody>{visible.length ? visible.map((row) => <tr key={row.complaint_id} className="border-t border-[var(--border)]">
          <td className="p-3 font-medium">{row.customer_name || '—'}<div className="text-xs text-[var(--text-4)]">{row.phone || ''}</div></td>
          <td className="p-3">{row.product_name}<div className="text-xs text-[var(--text-4)]">{row.model || ''}</div></td>
          <td className="p-3 text-[var(--text-3)]">{row.purchase_date ? new Date(row.purchase_date).toLocaleDateString() : '—'}</td>
          <td className="p-3"><span className={row.days_to_expiry < 0 ? 'font-semibold text-red-600' : 'text-[var(--text-2)]'}>{row.expiry_date ? new Date(row.expiry_date).toLocaleDateString() : '—'}</span><div className="text-xs text-[var(--text-4)]">{row.days_to_expiry >= 0 ? `${row.days_to_expiry}d remaining` : `${Math.abs(row.days_to_expiry)}d ago`}</div></td>
          <td className="p-3">{asking?.id === row.complaint_id ? <ReasonForm title={asking!.channel === 'call' ? 'Note this call' : 'Note this SMS'} label="What the customer said" button="Save" optional onSave={(text) => logOutreach(row, asking!.channel, text)} onCancel={() => setAsking(null)} /> : manage && <div className="flex gap-1"><button className="btn-outline text-xs" onClick={() => setAsking({ id: row.complaint_id, channel: 'call' })}>Note a call</button><button className="btn-outline text-xs" onClick={() => setAsking({ id: row.complaint_id, channel: 'sms' })}>Note an SMS</button></div>}</td>
        </tr>) : <tr><td className="p-8 text-center text-[var(--text-4)]" colSpan={5}>No products in this bucket.</td></tr>}</tbody>
      </table>
    </div>
  </div>;
}
