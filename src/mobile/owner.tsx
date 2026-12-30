import React from 'react';
import { useKeptState } from './keepPlace';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../app/store';
import { useAsync } from '../app/useAsync';
import { reportRepo } from '../data/repositories/reportRepo';
import type { VoucherDetail } from '../types';
import { BottomSheet, Skeleton, InlineError } from './ui';
import { billKind, InvoicePdfButton } from './invoicePdf';
import { inr, inrExact, ymdToDisplay } from '../utils/format';
import { BillDetails } from '../components/records/BillDetails';

export const PAGE = 50;

export function useCompanyKey() {
  const { companies, firm } = useApp();
  return (name: string | undefined | null) => {
    if (firm !== '__combined__') return String(firm);
    return companies.find((c) => c.name === name || c.key === name)?.key || String(name || firm);
  };
}

export function partyPath(firmKey: string, name: string, _state?: { mobile?: string; balance?: number }) {
  return `/m/party?${new URLSearchParams({ firm: firmKey, name }).toString()}`;
}

export function useShowMore<T>(rows: T[], step = PAGE, keepAs?: string) {
  const [count, setCount] = useKeptState(keepAs, step);
  return { visible: rows.slice(0, count), more: rows.length - count, showMore: () => setCount((c) => c + step), reset: () => setCount(step) };
}

export function ShowMore({ more, onClick }: { more: number; onClick: () => void }) {
  if (more <= 0) return null;
  return (
    <button onClick={onClick} className="mt-2 min-h-12 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] text-[14px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)]">
      Show {Math.min(more, PAGE)} more <span className="font-normal text-[var(--text-3)]">· {more.toLocaleString('en-IN')} left</span>
    </button>
  );
}

export function balanceWords(balance: number): { text: string; tone: string } {
  if (Math.abs(balance) < 0.5) return { text: 'Settled', tone: 'text-[var(--text-3)]' };
  return balance > 0 ? { text: `${inr(balance)} to receive`, tone: 'text-[var(--bad)]' } : { text: `${inr(-balance)} to pay`, tone: 'text-[var(--ok)]' };
}

export function Growth({ now, before }: { now: number; before: number | null | undefined }) {
  if (before == null || !Number.isFinite(before) || before <= 0) return null;
  const pct = Math.round(((now - before) / before) * 100);
  if (!Number.isFinite(pct)) return null;
  const up = pct >= 0;
  return <span className={`text-[12px] font-semibold tabular-nums ${up ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}`}>{up ? '▲' : '▼'} {Math.abs(pct)}%</span>;
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2 px-1 pb-1.5">
      <h2 className="text-[14px] font-semibold text-[var(--text-2)]">{children}</h2>
      {action}
    </div>
  );
}

export function SeeAll({ to, children = 'See all' }: { to: string; children?: React.ReactNode }) {
  const nav = useNavigate();
  return <button onClick={() => nav(to)} className="min-h-11 px-1 text-[13.5px] font-semibold text-[var(--accent-text)]">{children}</button>;
}

export function BillSheet({ firmKey, voucherId, title, onClose }: { firmKey: string; voucherId: number | null; title?: string; onClose: () => void }) {
  const open = voucherId != null;
  const { data, loading, error, reload } = useAsync<VoucherDetail | null>(() => (open ? reportRepo.voucherDetail(firmKey, voucherId!) : Promise.resolve(null)), [firmKey, voucherId]);
  const v = data?.voucher;
  return (
    <BottomSheet open={open} onClose={onClose} title={title || (v ? `${v.type} ${v.no}` : 'Bill')}>
      {loading ? <Skeleton rows={4} /> : error ? <InlineError error={error} onRetry={reload} /> : !v ? <div className="text-[13px] text-[var(--text-3)]">This bill is no longer in Tally.</div> : (
        <div className="space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0">
              <div className="break-words text-[15px] font-semibold text-[var(--text)]">{v.party || v.type}</div>
              <div className="text-[13px] text-[var(--text-3)]">{v.type} {v.no} · {ymdToDisplay(v.date)}</div>
            </div>
            <div className="shrink-0 font-[family-name:var(--f-display)] text-[18px] font-semibold tabular-nums text-[var(--text)]">{inrExact(v.mag)}</div>
          </div>
          {v.narration && <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] px-3 py-2 text-[13px] text-[var(--text-2)]">{v.narration}</div>}
          {billKind(v) && voucherId != null && <InvoicePdfButton firm={firmKey} voucherId={voucherId} no={v.no} party={v.party || ''} amountText={inr(v.mag)} kind={billKind(v)!} />}
          <BillDetails detail={data!} />
        </div>
      )}
    </BottomSheet>
  );
}
