import React, { useEffect, useRef, useState } from 'react';
import { chatRepo, PaymentInboxRow } from '../../data/repositories/chatRepo';
import { PageHeader } from '../../components/filters/Filters';
import { useApp } from '../../app/store';
import { ChatPhotoLink } from '../../components/chat/ChatImage';

const inr = (n: number | null | undefined) =>
  n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const STATUSES = ['reported', 'acknowledged', 'recorded', 'disputed'] as const;
const badgeColor: Record<string, string> = {
  reported: 'bg-amber-500', acknowledged: 'bg-blue-500', recorded: 'bg-emerald-500', disputed: 'bg-red-500',
};

export default function PaymentInboxPage() {
  const { firm } = useApp();
  const [rows, setRows] = useState<PaymentInboxRow[]>([]);
  const [totals, setTotals] = useState<Record<string, { count: number; total: number }>>({});
  const [disclaimer, setDisclaimer] = useState('');
  const [filter, setFilter] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const asked = useRef('');
  const load = async () => {
    const now = `${filter}|${firm}`; asked.current = now;
    setLoading(true); setError(null);
    try {
      const r = await chatRepo.paymentInbox(filter || undefined, firm);
      if (asked.current !== now) return;
      setRows(r.rows); setTotals(r.totals || {}); setDisclaimer(r.disclaimer);
    } catch (e: any) { if (asked.current === now) { setRows([]); setTotals({}); setError(e.message || 'Could not load'); } }
    finally { if (asked.current === now) setLoading(false); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [filter, firm]);

  const settle = async (messageId: number, status: string) => {
    const note = status === 'recorded' ? (window.prompt('Optional note (e.g. Tally receipt no):') || undefined) : undefined;
    try { await chatRepo.settlePayment(messageId, status, note); load(); }
    catch (e: any) { alert(e.message || 'Could not update'); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Payment Inbox" subtitle="Collections reported by the field team. Verify, then record the receipt in Tally yourself." />

      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/20 dark:text-amber-300">
        {disclaimer || 'These are collections reported by staff. Nothing here is posted to Tally — enter the receipt in Tally, then mark it Recorded.'}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button className={`chip ${filter === '' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)]'}`} onClick={() => setFilter('')}>All</button>
        {STATUSES.map((s) => (
          <button key={s} className={`chip capitalize ${filter === s ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)]'}`} onClick={() => setFilter(s)}>
            {s}{totals[s] ? ` (${totals[s].count})` : ''}
          </button>
        ))}
        <div className="ml-auto text-xs text-[var(--text-3)]">
          {STATUSES.map((s) => totals[s] ? <span key={s} className="ml-3">{s}: <b>{inr(totals[s].total)}</b></span> : null)}
        </div>
      </div>

      {error && <div className="card p-4 text-sm text-red-600">{error}</div>}
      {loading && <div className="card p-4 text-sm text-[var(--text-4)]">Loading…</div>}

      {!loading && !error && rows.length === 0 && <div className="card p-6 text-center text-sm text-[var(--text-4)]">Nothing reported here yet.</div>}

      {!loading && rows.length > 0 && (
        <div className="card overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                  <th className="px-3 py-2">Reported</th><th className="px-2 py-2">By</th><th className="px-2 py-2">Retailer</th>
                  <th className="px-2 py-2 text-right">Amount</th><th className="px-2 py-2">Mode</th><th className="px-2 py-2">Note</th>
                  <th className="px-2 py-2 text-center">Status</th><th className="px-2 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.messageId} className="border-b border-[var(--border)] last:border-0 align-top">
                    <td className="px-3 py-2 text-xs text-[var(--text-3)]">{new Date(r.reportedAt).toLocaleString('en-IN')}</td>
                    <td className="px-2 py-2"><div className="text-xs font-medium">{r.reportedBy}</div><div className="text-[10px] text-[var(--text-4)]">{r.reportedByRole}</div></td>
                    <td className="px-2 py-2 text-xs">{r.retailer || <span className="text-[var(--text-4)]">—</span>}</td>
                    <td className="px-2 py-2 text-right tabular-nums font-medium">{inr(r.amount)}</td>
                    <td className="px-2 py-2 text-xs">{r.mode || '—'}{r.reference ? <div className="text-[10px] text-[var(--text-4)]">{r.reference}</div> : null}</td>
                    <td className="px-2 py-2 text-xs">
                      {r.note && <div className="max-w-[16rem] whitespace-pre-wrap break-words">{r.note}</div>}
                      {r.hasPhoto && r.attachmentUrl && <ChatPhotoLink url={r.attachmentUrl} className="text-[var(--accent-text)] underline" />}
                    </td>
                    <td className="px-2 py-2 text-center"><span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold text-white ${badgeColor[r.status] || 'bg-[var(--text-4)]'}`}>{r.status}</span></td>
                    <td className="px-2 py-2 text-right">
                      {r.status !== 'recorded' && (
                        <div className="flex justify-end gap-1">
                          {r.status === 'reported' && <button className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px]" onClick={() => settle(r.messageId, 'acknowledged')}>Ack</button>}
                          <button className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white" onClick={() => settle(r.messageId, 'recorded')}>Recorded</button>
                          <button className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-red-600" onClick={() => settle(r.messageId, 'disputed')}>Dispute</button>
                        </div>
                      )}
                      {r.status === 'recorded' && r.statusNote && <div className="text-[10px] text-[var(--text-4)]">{r.statusNote}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
