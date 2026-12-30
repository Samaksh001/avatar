import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/store';
import { dispatchRepo } from '../../data/repositories/dispatchShortageRepo';
import type { DispatchOrderRow } from '../../types/dispatchShortage';
import { Notice } from '../ui';

const POLL_MS = 30_000;

export function useDispatchRows(firm: string) {
  const [rows, setRows] = useState<DispatchOrderRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<number>(0);
  const alive = useRef(true);
  const seq = useRef(0);
  const load = useCallback(async (quiet: boolean) => {
    const mine = ++seq.current;
    if (!quiet) { setLoading(true); setError(null); }
    try {
      const data = await dispatchRepo.orders(firm, undefined, undefined, 'app');
      if (!alive.current || mine !== seq.current) return;
      setRows(data.rows || []); setError(null); setCheckedAt(Date.now());
    } catch (e: any) {
      if (!alive.current || mine !== seq.current) return;
      if (!quiet) setError(String(e?.message || e));
    } finally {
      if (alive.current && mine === seq.current) setLoading(false);
    }
  }, [firm]);
  useEffect(() => {
    alive.current = true;
    setRows(null);
    void load(false);
    const tick = () => { if (document.visibilityState === 'visible') void load(true); };
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    window.addEventListener('online', tick);
    return () => {
      alive.current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
      window.removeEventListener('online', tick);
    };
  }, [load]);
  return { rows, loading, error, checkedAt, reload: () => load(false), refresh: () => load(true), setRows };
}

export function replaceRow(rows: DispatchOrderRow[] | null, fresh: DispatchOrderRow | null | undefined): DispatchOrderRow[] | null {
  if (!rows || !fresh) return rows;
  return rows.map((r) => (r.firm === fresh.firm && r.orderNumber === fresh.orderNumber ? { ...r, ...fresh } : r));
}

export const leftWords = (r: DispatchOrderRow) => (r.leftText && r.leftText !== '0' ? r.leftText : r.pendingQty ? String(r.pendingQty) : '');

export const OPEN_FOR_DISPATCH = ['Packing Pending', 'Packed', 'Partially Dispatched', 'Dispatched', 'In Transport', 'Delivery Issue'];

export function OtherCompanyHint() {
  const { firm, companies, setFirm } = useApp();
  const others = firm === '__combined__' ? [] : companies.filter((c) => c.key !== firm && c.key !== '__combined__');
  const [counts, setCounts] = useState<{ key: string; name: string; toPack: number; open: number; problems: number }[]>([]);
  const keys = others.map((c) => c.key).join('|');
  useEffect(() => {
    let live = true;
    if (!others.length) { setCounts([]); return; }
    Promise.all(others.map(async (c) => {
      try {
        const data = await dispatchRepo.orders(c.key, undefined, undefined, 'app');
        const rows = data.rows || [];
        return { key: c.key, name: c.name || c.key, toPack: rows.filter((r) => r.status === 'Packing Pending').length,
          open: rows.filter((r) => ['Packed', 'Partially Dispatched'].includes(r.status) || ((r.pendingQty || 0) > 0 && ['Dispatched', 'In Transport'].includes(r.status))).length,
          problems: rows.filter((r) => r.status === 'Delivery Issue').length };
      } catch { return null; }
    })).then((list) => { if (live) setCounts(list.filter((x): x is NonNullable<typeof x> => !!x && (x.toPack + x.open + x.problems) > 0)); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys]);
  if (!counts.length) return null;
  return (
    <>
      {counts.map((c) => (
        <Notice key={c.key} tone="blue">
          <div className="flex items-center justify-between gap-2">
            <span>
              <b>{c.name}</b>: {[c.toPack && `${c.toPack} to pack`, c.open && `${c.open} to send`, c.problems && `${c.problems} with a problem`].filter(Boolean).join(', ')}
            </span>
            <button type="button" onClick={() => setFirm(c.key)} className="min-h-11 shrink-0 rounded-full border border-[var(--accent)] px-3 text-[13px] font-semibold text-[var(--accent-text)]">Switch</button>
          </div>
        </Notice>
      ))}
    </>
  );
}
