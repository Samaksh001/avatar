import React, { useState } from 'react';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { useAuth } from '../../app/useAuth';
import { canSetCreditLimit } from '../../lib/permissions';

export function CreditLimitEdit({ retailerId, manual, computed, onSaved, className = '' }: {
  retailerId: string;
  manual: boolean;
  computed: number | null | undefined;
  onSaved: () => void;
  className?: string;
}) {
  const { user, permissions } = useAuth();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!canSetCreditLimit(user, permissions)) return null;

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const run = async (write: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await write(); setOpen(false); setValue(''); onSaved(); }
    catch (e: any) { setError(e?.message || 'Could not save the limit.'); }
    finally { setBusy(false); }
  };
  const amount = Number(value);
  const valid = value.trim() !== '' && Number.isFinite(amount) && amount >= 0;

  if (!open) {
    return (
      <button type="button" className={`text-[length:var(--t-tiny)] font-semibold text-[var(--accent-text)] hover:underline ${className}`}
        onClick={(e) => { stop(e); setOpen(true); }}>
        Change
      </button>
    );
  }
  return (
    <div className={`mt-1 flex flex-wrap items-center gap-1.5 ${className}`} onClick={stop} onKeyDown={stop}>
      <span className="text-xs text-[var(--text-3)]">₹</span>
      <input autoFocus type="number" min={0} inputMode="numeric" className="input w-28 px-2 py-1 text-xs" value={value}
        placeholder={computed != null ? String(computed) : 'Amount'} aria-label="New credit limit"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && valid) run(() => retailerRepo.setScoreOverride(retailerId, { credit_limit: amount })); if (e.key === 'Escape') setOpen(false); }} />
      <button type="button" className="btn-primary px-2 py-1 text-xs" disabled={busy || !valid}
        onClick={() => run(() => retailerRepo.setScoreOverride(retailerId, { credit_limit: amount }))}>{busy ? 'Saving…' : 'Save'}</button>
      {manual && (
        <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={busy} title={computed != null ? `The formula says ₹${computed.toLocaleString('en-IN')}` : 'The formula has no suggestion yet'}
          onClick={() => run(() => retailerRepo.clearScoreOverride(retailerId, ['credit_limit']))}>Use the formula</button>
      )}
      <button type="button" className="btn-ghost px-2 py-1 text-xs" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
      {error && <span className="w-full text-xs text-[var(--bad)]">{error}</span>}
    </div>
  );
}
