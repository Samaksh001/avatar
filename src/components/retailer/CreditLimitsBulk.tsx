import React, { useState } from 'react';
import { useAuth } from '../../app/useAuth';
import { can } from '../../lib/permissions';
import { useAsync } from '../../app/useAsync';
import { retailerRepo, type BulkFormulaOperation, type BulkFormulaPreviewRow } from '../../data/repositories/retailerRepo';
import { inr } from '../../utils/format';

const OPS: { op: BulkFormulaOperation; label: string; unit?: '₹' | '%' }[] = [
  { op: 'set', label: 'Set every limit to', unit: '₹' },
  { op: 'increase_percent', label: 'Raise every limit by', unit: '%' },
  { op: 'decrease_percent', label: 'Lower every limit by', unit: '%' },
  { op: 'increase_amount', label: 'Add to every limit', unit: '₹' },
  { op: 'clear', label: 'Go back to the formula limit' },
];

export function CreditLimitsBulk({ rows: shownRows, loadAll, scopeLabel, firm, onDone }: {
  rows: { id: string; name: string }[]; loadAll?: () => Promise<{ id: string; name: string }[]>; scopeLabel: string; firm: string; onDone: () => void;
}) {
  const { permissions } = useAuth();
  const allowed = can(permissions, 'manageCreditControl') || !!(permissions as unknown as Record<string, boolean> | null)?.applyBulkOverride;
  const [open, setOpen] = useState(false);
  const [op, setOp] = useState<BulkFormulaOperation>('set');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<BulkFormulaPreviewRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string; batchId?: string } | null>(null);
  const batches = useAsync(() => (open ? retailerRepo.listBulkFormulaBatches(20, firm) : Promise.resolve(null)), [open, firm]);
  const scope = useAsync(() => (open && loadAll ? loadAll() : Promise.resolve(null)), [open]);
  const rows = scope.data || shownRows;
  if (!allowed) return null;

  const def = OPS.find((o) => o.op === op)!;
  const needsAmount = op !== 'clear';
  const valid = !scope.loading && rows.length > 0 && (!needsAmount || (amount.trim() !== '' && Number.isFinite(Number(amount)) && Number(amount) >= 0));
  const ids = rows.map((r) => r.id);
  const reset = () => { setPreview(null); setMsg(null); };

  async function runPreview() {
    setBusy(true); setMsg(null);
    try {
      const r = await retailerRepo.previewBulkFormula(ids, 'credit', op, needsAmount ? Number(amount) : undefined);
      if (!r.ok) setMsg({ tone: 'bad', text: r.error || 'Could not work out the new limits.' });
      else setPreview(r.preview || []);
    } catch (e: any) { setMsg({ tone: 'bad', text: e?.message || 'Could not work out the new limits.' }); }
    finally { setBusy(false); }
  }
  async function apply() {
    setBusy(true);
    try {
      const r = await retailerRepo.applyBulkFormula(ids, 'credit', op, needsAmount ? Number(amount) : undefined, note.trim() || undefined);
      if (!r.ok) { setMsg({ tone: 'bad', text: r.error || 'The limits were not changed.' }); return; }
      setMsg({ tone: 'ok', text: `Changed ${r.count ?? ids.length} credit limit${(r.count ?? ids.length) === 1 ? '' : 's'}.`, batchId: r.batchId });
      setPreview(null); batches.reload(); onDone();
    } catch (e: any) { setMsg({ tone: 'bad', text: e?.message || 'The limits were not changed.' }); }
    finally { setBusy(false); }
  }
  async function undo(batchId: string) {
    if (!window.confirm('Put back the credit limits this change replaced?')) return;
    setBusy(true);
    try {
      const r = await retailerRepo.rollbackBulkFormulaBatch(batchId);
      setMsg(r.ok ? { tone: 'ok', text: `Undone: ${r.count ?? ''} limit${r.count === 1 ? '' : 's'} put back.` } : { tone: 'bad', text: r.error || 'Could not undo it.' });
      batches.reload(); onDone();
    } catch (e: any) { setMsg({ tone: 'bad', text: e?.message || 'Could not undo it.' }); }
    finally { setBusy(false); }
  }

  const changed = (preview || []).filter((p) => (p.current ?? null) !== (p.next ?? null));
  const creditBatches = (batches.data?.batches || []).filter((b) => b.field === 'credit').slice(0, 6);
  const opWords = (b: { operation: string }) => OPS.find((o) => o.op === b.operation)?.label || b.operation;

  return (
    <>
      <button type="button" onClick={() => { setOpen(true); reset(); }} className="btn-outline px-3 py-1.5 text-xs font-semibold">Change credit limits</button>
      {open && (
        <div className="fixed inset-0 z-[70] flex justify-end">
          <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <div className="relative flex h-full w-full max-w-xl flex-col bg-[var(--surface)] shadow-pop">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
              <div>
                <p className="label">Credit limits</p>
                <h3 className="font-semibold text-[var(--text)]">{scope.loading ? 'Counting retailers…' : `${rows.length.toLocaleString('en-IN')} retailer${rows.length === 1 ? '' : 's'} · ${scopeLabel}`}</h3>
              </div>
              <button className="btn-outline text-sm" onClick={() => setOpen(false)}>Close</button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="card space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <select className="input text-sm" value={op} onChange={(e) => { setOp(e.target.value as BulkFormulaOperation); reset(); }} aria-label="What to do">
                    {OPS.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
                  </select>
                  {needsAmount && (
                    <label className="flex items-center gap-1 text-sm">
                      {def.unit === '₹' && <span className="text-[var(--text-3)]">₹</span>}
                      <input type="number" min={0} className="input w-36 text-sm" value={amount} onChange={(e) => { setAmount(e.target.value); reset(); }} placeholder={def.unit === '%' ? 'e.g. 10' : 'e.g. 200000'} />
                      {def.unit === '%' && <span className="text-[var(--text-3)]">%</span>}
                    </label>
                  )}
                </div>
                <p className="text-xs text-[var(--text-3)]">Nothing changes until you check the new limits below and press Apply. Every change can be undone.</p>
                <button className="btn-primary text-sm" disabled={!valid || busy} onClick={() => void runPreview()}>{busy && !preview ? 'Working it out…' : 'Show the new limits'}</button>
              </div>

              {preview && (
                <div className="card space-y-3 p-4">
                  <p className="text-sm font-semibold">{changed.length.toLocaleString('en-IN')} limit{changed.length === 1 ? '' : 's'} will change{preview.length - changed.length ? `, ${preview.length - changed.length} stay the same` : ''}.</p>
                  <div className="max-h-72 overflow-y-auto rounded border border-[var(--border-soft)]">
                    <table className="w-full text-xs">
                      <thead><tr className="text-left text-[var(--text-4)]"><th className="px-2 py-1.5">Retailer</th><th className="px-2 py-1.5 text-right">Now</th><th className="px-2 py-1.5 text-right">New</th></tr></thead>
                      <tbody>{preview.slice(0, 200).map((p) => (
                        <tr key={`${p.firm}-${p.ledgerName}`} className="border-t border-[var(--border-soft)]">
                          <td className="px-2 py-1.5">{p.ledgerName}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums text-[var(--text-3)]">{p.current == null ? 'not set' : inr(p.current)}</td>
                          <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{p.next == null ? 'formula' : inr(p.next)}</td>
                        </tr>
                      ))}</tbody>
                    </table>
                  </div>
                  {preview.length > 200 && <p className="text-xs text-[var(--text-4)]">Showing 200 of {preview.length}.</p>}
                  <input className="input w-full text-sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (optional), e.g. Diwali season" />
                  <button className="btn-primary text-sm" disabled={busy || !changed.length} onClick={() => void apply()}>{busy ? 'Applying…' : `Apply to ${changed.length.toLocaleString('en-IN')} retailer${changed.length === 1 ? '' : 's'}`}</button>
                </div>
              )}

              {msg && (
                <div className="rounded-lg p-3 text-sm" style={{ background: msg.tone === 'ok' ? 'var(--ok-bg)' : 'var(--bad-bg)', color: msg.tone === 'ok' ? 'var(--ok)' : 'var(--bad)' }}>
                  {msg.text} {msg.batchId && <button className="ml-1 font-semibold underline" onClick={() => void undo(msg.batchId!)} disabled={busy}>Undo</button>}
                </div>
              )}

              <div>
                <p className="label mb-2">Recent limit changes</p>
                {batches.loading ? <p className="text-xs text-[var(--text-4)]">Loading…</p> : creditBatches.length === 0 ? <p className="text-xs text-[var(--text-4)]">No bulk changes yet.</p> : (
                  <div className="space-y-2">
                    {creditBatches.map((b) => (
                      <div key={b.batchId} className="flex items-center justify-between gap-3 rounded border border-[var(--border-soft)] px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--text)]">{opWords(b)} · {b.itemCount} retailer{b.itemCount === 1 ? '' : 's'}</div>
                          <div className="truncate text-[var(--text-4)]">{b.author} · {new Date(b.createdAt).toLocaleString('en-IN')}{b.note ? ` · ${b.note}` : ''}</div>
                        </div>
                        {b.rolledBackCount >= b.itemCount ? <span className="text-[var(--text-4)]">undone</span>
                          : <button className="btn-outline px-2 py-1 text-[11px]" disabled={busy} onClick={() => void undo(b.batchId)}>Undo</button>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
