import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { analyticsService } from '../../services';
import { PageHeader } from '../../components/filters/Filters';
import { useAdvancedFilters, AdvancedFilterBuilder, AdvancedFiltersButton, FilterChips } from '../../components/filters/AdvancedFilters';
import { Loading, ErrorState } from '../../components/common/States';
import { DrilldownDrawer, DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { inr } from '../../utils/format';
import { IconUsers, IconBox, IconWallet, IconClock, IconArrow } from '../../components/ui/Icons';

const LIMITS = [10, 25, 50, 100];

type Row = { name: string; amount: number };
type ListSpec = { key: string; title: string; rows: Row[]; onClick?: (name: string) => void };
type Section = { name: string; icon: React.ElementType; blurb: string; lists: ListSpec[] };

export default function TopReportPage() {
  const { firm, range } = useApp();
  const [limit, setLimit] = useState(10);
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const fc = useAdvancedFilters();
  const { data, loading, error, reload } = useAsync(() => analyticsService.top(firm, range, limit, fc.filters), [firm, range, limit, fc.filters]);

  const sections: Section[] = data ? [
    {
      name: 'Who buys', icon: IconUsers, blurb: 'Retailers and ledger groups driving the most sales',
      lists: [
        { key: 'ledgers', title: 'Top Ledgers by Sales', rows: data.topLedgers, onClick: (n) => setDrill({ title: `Ledger: ${n}`, fact: 'sales', dim: 'ledger', value: n, filters: fc.filters }) },
        { key: 'ledgerGroups', title: 'Top Ledger Groups (Parent)', rows: data.topLedgerGroups, onClick: (n) => setDrill({ title: `Ledger Group: ${n}`, fact: 'sales', dim: 'parentLedgerGroup', value: n, filters: fc.filters }) },
      ],
    },
    {
      name: 'What sells', icon: IconBox, blurb: 'Items and stock groups moving the most',
      lists: [
        { key: 'items', title: 'Top Stock Items', rows: data.topItems, onClick: (n) => setDrill({ title: `Item: ${n}`, fact: 'sales', dim: 'stockItem', value: n, filters: fc.filters }) },
        { key: 'groups', title: 'Top Stock Groups (Parent)', rows: data.topGroups, onClick: (n) => setDrill({ title: `Stock Group: ${n}`, fact: 'sales', dim: 'parentStockGroup', value: n, filters: fc.filters }) },
      ],
    },
    {
      name: 'Money owed', icon: IconWallet, blurb: 'Who owes you, and who you owe',
      lists: [
        { key: 'receivables', title: 'Top Receivables', rows: data.topReceivables, onClick: (n) => setDrill({ title: n, dim: 'ledger', value: n, filters: fc.filters }) },
        { key: 'payables', title: 'Top Payables', rows: data.topPayables, onClick: (n) => setDrill({ title: n, dim: 'ledger', value: n, filters: fc.filters }) },
      ],
    },
    {
      name: 'When / how', icon: IconClock, blurb: 'When sales land, and through which voucher type',
      lists: [
        { key: 'months', title: 'Top Months', rows: data.topMonths, onClick: (n) => setDrill({ title: `Month: ${n}`, fact: 'sales', dim: 'month', value: n, filters: fc.filters }) },
        { key: 'voucherTypes', title: 'Top Voucher Types', rows: data.topVoucherTypes, onClick: (n) => setDrill({ title: `Type: ${n}`, fact: 'all', dim: 'voucherType', value: n, filters: fc.filters }) },
      ],
    },
  ] : [];

  return (
    <div className="space-y-6 pb-8">
      <PageHeader title="Top Report" subtitle="Best performers across every dimension"
        right={<>
          <label className="flex items-center gap-2 text-sm"><span className="label">Show top</span>
            <select className="input" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>{LIMITS.map((l) => <option key={l} value={l}>{l}</option>)}</select>
          </label>
          <AdvancedFiltersButton ctrl={fc} />
        </>} />
      {fc.filters.length > 0 && <div className="card p-3"><FilterChips ctrl={fc} /></div>}
      <AdvancedFilterBuilder ctrl={fc} />
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && sections.map((section) => (
        <section key={section.name}>
          <div className="mb-3 flex items-baseline gap-2">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] bg-[var(--accent-soft)] text-[var(--accent-text)]"><section.icon width={14} height={14} /></span>
            <h2 className="font-[family-name:var(--f-display)] text-[15px] font-bold text-[var(--text)]">{section.name}</h2>
            <span className="text-[12px] text-[var(--text-4)]">{section.blurb}</span>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {section.lists.map(({ key, ...list }) => <RankedList key={key} {...list} />)}
          </div>
        </section>
      ))}
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
    </div>
  );
}

function RankedList({ title, rows, onClick }: ListSpec) {
  const list = rows || [];
  const max = list.reduce((m, r) => Math.max(m, Math.abs(r.amount || 0)), 0) || 1;
  return (
    <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--sh-1)]">
      <div className="border-b border-[var(--border-soft)] px-4 py-2.5">
        <h3 className="text-[13px] font-bold text-[var(--text)]" style={{ fontFamily: 'var(--f-display)' }}>{title}</h3>
      </div>
      <div className="p-2">
        {list.map((r, i) => {
          const pct = Math.max(6, Math.round((Math.abs(r.amount || 0) / max) * 100));
          const Tag = (onClick ? 'button' : 'div') as 'button' | 'div';
          return (
            <Tag
              key={i}
              {...(onClick ? { type: 'button', onClick: () => onClick(r.name) } : {})}
              className={
                'group relative flex w-full items-center gap-3 rounded-[10px] px-3 py-2 text-left transition-colors ' +
                (onClick ? 'cursor-pointer hover:bg-[var(--surface-3)]' : 'cursor-default')
              }
            >
              <span aria-hidden className="pointer-events-none absolute inset-y-1 left-1 rounded-[6px] bg-[var(--accent-soft)]" style={{ width: `calc(${pct}% - 8px)` }} />
              <span className={
                'relative z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold tabular-nums ' +
                (i === 0 ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'bg-[var(--surface-3)] text-[var(--text-3)]')
              }>{i + 1}</span>
              <span className={'relative z-10 flex-1 truncate text-[13px] font-medium text-[var(--text-2)]' + (onClick ? ' group-hover:text-[var(--accent-text)]' : '')}>{r.name}</span>
              <span className="relative z-10 text-[13px] font-semibold tabular-nums text-[var(--text)]">{inr(r.amount)}</span>
              {onClick && (
                <IconArrow width={13} height={13} className="relative z-10 shrink-0 text-[var(--accent-text)] opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
              )}
            </Tag>
          );
        })}
        {list.length === 0 && <p className="px-3 py-4 text-[13px] text-[var(--text-4)]">No data.</p>}
      </div>
    </div>
  );
}
