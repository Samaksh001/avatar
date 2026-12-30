import React, { useMemo } from 'react';
import { useKeptState } from '../keepPlace';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { outstandingRepo, ledgerRepo } from '../../data/repositories';
import { useSearch } from '../useSearch';
import { FilterChips, ListRow, SearchBar, SelectPill, Skeleton, InlineError, EmptyState } from '../ui';
import { shownName } from './ReportView';
import { inr } from '../../utils/format';
import { ShowMore, partyPath, useCompanyKey, useShowMore, balanceWords } from '../owner';
import { useRegisterRefresh } from '../usePullToRefresh';

type Tab = 'receive' | 'pay';
type Row = { name: string; group: string; amount: number; firm: string; mobile?: string; salesman?: string };

export default function Parties() {
  const { firm } = useApp();
  const nav = useNavigate();
  const keyFor = useCompanyKey();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'pay' ? 'pay' : 'receive';
  const salesman = tab === 'receive' ? params.get('s') || '' : '';
  const [q, setQ] = useKeptState('q', '');
  const [sort, setSort] = useKeptState<'amount' | 'name'>('sort', 'amount');
  const list = useAsync(() => outstandingRepo.get(firm, tab === 'pay' ? 'payable' : 'receivable'), [firm, tab]);
  useRegisterRefresh(list.reload);

  const all = (list.data?.rows || []) as Row[];
  const salesmen = useMemo(() => {
    const owed = new Map<string, number>();
    for (const r of all) if (r.salesman) owed.set(r.salesman, (owed.get(r.salesman) || 0) + r.amount);
    return [...owed].sort((a, b) => b[1] - a[1]);
  }, [all]);
  const needle = q.trim().toLowerCase();
  const rows = useMemo(() => {
    const kept = all.filter((r) => (!salesman || r.salesman === salesman) && (!needle || r.name.toLowerCase().includes(needle) || String(r.group || '').toLowerCase().includes(needle)));
    return sort === 'name' ? [...kept].sort((a, b) => a.name.localeCompare(b.name)) : kept;
  }, [all, salesman, needle, sort]);
  const page = useShowMore(rows, undefined, 'more');
  const others = useSearch(needle.length >= 2 && rows.length < 3 ? q : '', (query) => ledgerRepo.search(firm, query), { minLength: 2, delay: 300 });
  const listed = new Set(rows.map((r) => r.name));
  const otherRows = ((others.data?.rows || []) as { name: string; group: string; firm: string; mobile?: string; balance?: number }[]).filter((r) => !listed.has(r.name));
  const total = list.data?.total;
  const shownTotal = salesman || needle ? rows.reduce((s, r) => s + r.amount, 0) : total?.amount;
  const setParam = (key: string, value: string | null) => { const p = new URLSearchParams(params); if (value) p.set(key, value); else p.delete(key); setParams(p, { replace: true }); page.reset(); };

  return (
    <div className="space-y-3">
      <FilterChips<Tab> value={tab} onChange={(next) => { const p = new URLSearchParams(); if (next === 'pay') p.set('tab', 'pay'); setParams(p, { replace: true }); page.reset(); }}
        options={[{ key: 'receive', label: 'To receive' }, { key: 'pay', label: 'To pay' }]} />
      <SearchBar value={q} onChange={(v) => { setQ(v); page.reset(); }} placeholder="Search party or group" />
      <div className="flex items-center gap-2">
        {tab === 'receive' && salesmen.length > 1 && (
          <SelectPill label="Salesman" className="min-w-0 flex-1" value={salesman} onChange={(s) => setParam('s', s || null)}
            options={[{ key: '', label: 'All salesmen' }, ...salesmen.map(([name, amount]) => ({ key: name, label: `${shownName('salesmen', name)} · ${inr(amount)}` }))]} />
        )}
        {!(tab === 'receive' && salesmen.length > 1) && <div className="flex-1" />}
        <button onClick={() => setSort(sort === 'amount' ? 'name' : 'amount')} className="min-h-11 shrink-0 px-1 text-[13px] font-semibold text-[var(--accent-text)]">
          {sort === 'amount' ? 'Biggest first' : 'A to Z'} ⇅
        </button>
      </div>
      <div className="px-1 text-[13px] text-[var(--text-3)]">
        {list.loading ? 'Loading…' : total ? <><b className={`font-semibold ${tab === 'pay' ? 'text-[var(--text)]' : 'text-[var(--bad)]'}`}>{inr(shownTotal)}</b> {tab === 'pay' ? 'to pay' : 'to receive'} · {salesman || needle ? `${rows.length.toLocaleString('en-IN')} of ` : ''}{total.count.toLocaleString('en-IN')} parties{!salesman && !needle && total.advances ? ` · shops owe ${inr(total.gross)}, paid ahead ${inr(total.advances)}` : ''}</> : ''}
      </div>

      {list.loading ? <Skeleton rows={8} /> : list.error ? <InlineError error={list.error} onRetry={list.reload} /> : (
        <>
          {rows.length > 0 && (
            <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
              {page.visible.map((r) => (
                <ListRow key={`${r.firm}-${r.name}`} title={r.name} subtitle={firm === '__combined__' ? `${r.group} · ${r.firm}` : r.group}
                  right={<span className={`tabular-nums ${tab === 'pay' ? '' : 'text-[var(--bad)]'}`}>{inr(r.amount)}</span>}
                  onClick={() => nav(partyPath(keyFor(r.firm), r.name, { mobile: r.mobile }))} />
              ))}
            </div>
          )}
          <ShowMore more={page.more} onClick={page.showMore} />
          {otherRows.length > 0 && (
            <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
              <div className="px-4 pb-1 pt-3 text-[13px] font-semibold text-[var(--text-3)]">Other parties named "{q}"</div>
              {otherRows.slice(0, 10).map((r) => {
                const b = balanceWords(Number(r.balance) || 0);
                return <ListRow key={`${r.firm}-${r.name}`} title={r.name} subtitle={r.group} right={<span className={`text-[13px] ${b.tone}`}>{b.text}</span>} onClick={() => nav(partyPath(keyFor(r.firm), r.name, { mobile: r.mobile }))} />;
              })}
            </div>
          )}
          {rows.length === 0 && !otherRows.length && !others.loading && (
            <EmptyState icon="search" title={needle ? 'No party found' : tab === 'pay' ? 'Nothing to pay' : 'Nothing to receive'} sub={needle ? 'Try fewer letters.' : undefined} />
          )}
        </>
      )}
    </div>
  );
}
