import React, { useState } from 'react';
import { useNamedFirmOptions, useNamedFirmScope } from '../../app/firmScope';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import type { DisputeItem, DisputeAttachment } from '../../types/accountConfirmation';

const inr = (n?: number | null) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);

const DECISIONS = [
  { value: 'accepted', label: 'Accept — retailer is right, correction needed', tone: 'text-emerald-600 dark:text-emerald-400' },
  { value: 'rejected', label: 'Reject — full amount stands as billed', tone: 'text-red-600 dark:text-red-400' },
  { value: 'partially_accepted', label: 'Partially accept — some adjustment warranted', tone: 'text-amber-600 dark:text-amber-400' },
] as const;

export default function ReconciliationQueuePage() {
  const [selectedFirm, setSelectedFirm] = useState('__combined__');
  const firmChoices = useNamedFirmOptions();
  const firm = useNamedFirmScope(selectedFirm);
  const { data, loading, error, reload } = useAsync(() => accountConfirmationRepo.reconciliationQueue(firm, 'Open'), [firm]);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  return (
    <div className="p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-[var(--text)]">Account Confirmation — Reconciliation Queue</h1>
          <p className="text-sm text-[var(--text-4)]">Open disputes raised by retailers on their account statements. Resolving here records a decision only — it never writes to Tally.</p>
        </div>
        <select className="input text-xs" value={firm} onChange={(e) => setSelectedFirm(e.target.value)}>
          {firmChoices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </select>
      </div>

      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <>
          <p className="mb-3 text-sm text-[var(--text-3)]">{data.rows.length} open dispute{data.rows.length === 1 ? '' : 's'}</p>
          {data.rows.length === 0 && <p className="card p-6 text-center text-sm text-[var(--text-4)]">No open disputes. Everything is reconciled.</p>}
          <div className="space-y-2">
            {data.rows.map((d) => (
              <DisputeQueueRow key={d.id} dispute={d} expanded={expandedId === d.id} onToggle={() => setExpandedId(expandedId === d.id ? null : d.id)} onResolved={() => { setExpandedId(null); reload(); }} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function DisputeQueueRow({ dispute, expanded, onToggle, onResolved }: { dispute: { id: number; request_id: number; firm: string; retailer_ledger_name: string; created_at: string }; expanded: boolean; onToggle: () => void; onResolved: () => void }) {
  const { data } = useAsync(() => (expanded ? accountConfirmationRepo.disputeDetail(dispute.id) : Promise.resolve(null)), [expanded, dispute.id]);
  const [decision, setDecision] = useState<'accepted' | 'rejected' | 'partially_accepted' | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const totalDisputed = data?.items?.reduce((s, it) => s + (it.disputed_amount_paise || 0), 0) || 0;

  const submit = async () => {
    if (!decision) { setErr('Choose a decision.'); return; }
    setBusy(true); setErr(null);
    try {
      const res = await accountConfirmationRepo.resolveDispute(dispute.id, decision, note);
      if (!res.ok) { setErr(res.error || 'Could not resolve.'); return; }
      onResolved();
    } finally { setBusy(false); }
  };

  return (
    <div className="rounded-lg border border-[var(--border)] p-3">
      <button className="flex w-full items-center justify-between gap-2 text-left" onClick={onToggle}>
        <div>
          <p className="text-sm font-semibold">{dispute.retailer_ledger_name} <span className="text-xs font-normal text-[var(--text-4)]">· {dispute.firm}</span></p>
          <p className="text-xs text-[var(--text-4)]">Dispute #{dispute.id} · Raised {new Date(dispute.created_at).toLocaleString('en-IN')}</p>
        </div>
        <span className="text-xs text-[var(--text-4)]">{expanded ? '▲' : '▼'}</span>
      </button>
      {expanded && (
        <div className="mt-3 space-y-3 border-t border-[var(--border)] pt-3">
          {!data && <Loading />}
          {data?.ok && (
            <>
              <div>
                <p className="mb-1 text-xs font-medium text-[var(--text-3)]">Disputed items ({data.items?.length || 0}) — total {inr(totalDisputed / 100)}</p>
                <div className="space-y-1">
                  {data.items?.map((it: DisputeItem) => (
                    <div key={it.id} className="rounded border border-[var(--border)] px-2 py-1.5 text-xs">
                      <span className="font-medium">{inr((it.disputed_amount_paise || 0) / 100)}</span> — {it.category}
                      {it.explanation && <span className="text-[var(--text-3)]"> : {it.explanation}</span>}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <p className="mb-1 text-xs font-medium text-[var(--text-3)]">Evidence ({data.attachments?.length || 0})</p>
                {!data.attachments?.length && <p className="text-xs text-[var(--text-4)]">No evidence attached.</p>}
                <div className="space-y-1">
                  {data.attachments?.map((a: DisputeAttachment) => (
                    <div key={a.id} className="flex items-center justify-between text-xs">
                      <span>{a.original_file_name} · {a.uploaded_by_type} · {new Date(a.uploaded_at).toLocaleDateString('en-IN')}</span>
                      <button className="btn-outline text-[10px]" onClick={() => accountConfirmationRepo.downloadAttachment(a.id, a.original_file_name || 'attachment')}>Download</button>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded border border-[var(--border)] p-2">
                <p className="mb-1.5 text-xs font-medium text-[var(--text-3)]">Resolution</p>
                <div className="space-y-1">
                  {DECISIONS.map((d) => (
                    <label key={d.value} className={`flex items-center gap-2 text-xs ${d.tone}`}>
                      <input type="radio" name={`decision-${dispute.id}`} checked={decision === d.value} onChange={() => setDecision(d.value)} />
                      {d.label}
                    </label>
                  ))}
                </div>
                <textarea className="input mt-2 block w-full text-xs" rows={2} placeholder="Resolution note (required — this is the audit trail; the actual Tally correction, if any, is a separate step)" value={note} onChange={(e) => setNote(e.target.value)} />
                {err && <p className="mt-1 text-xs text-red-500">{err}</p>}
                <button className="btn-primary mt-2 text-xs" disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Record resolution'}</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
