import React, { useMemo, useState } from 'react';
import { useKeptState } from '../keepPlace';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { reportRepo } from '../../data/repositories/reportRepo';
import { ledgerRepo, analyticsRepo } from '../../data/repositories';
import type { FactKind, GroupByDim, FilterField } from '../../types';
import { BottomSheet, BigButton, EmptyState, FilterChips, InlineError, ListRow, SearchBar, SelectPill, Skeleton } from '../ui';
import { IconClose, IconSearch } from '../../components/ui/Icons';
import { inr, ymdToDisplay } from '../../utils/format';
import { PeriodBar } from '../PeriodBar';
import { usePeriod, periodRange, rangeSoFar, comparablePrevious, shortRange, customPeriod } from '../period';
import { BillSheet, Growth, ShowMore, partyPath, useCompanyKey, useShowMore } from '../owner';
import { useRegisterRefresh } from '../usePullToRefresh';

export interface Fact { title: string; fact: FactKind; unit: string; items: boolean }
export const FACTS: Record<string, Fact> = {
  sales: { title: 'Sales', fact: 'sales', unit: 'bill', items: true },
  receipts: { title: 'Collections', fact: 'receipt', unit: 'receipt', items: false },
  purchase: { title: 'Purchase', fact: 'purchase', unit: 'bill', items: true },
  returns: { title: 'Sales returns', fact: 'creditNote', unit: 'note', items: true },
  payments: { title: 'Payments', fact: 'payment', unit: 'payment', items: false },
};
const LEGACY: Record<string, [string, GroupByDim]> = {
  'sales-party': ['sales', 'ledger'], 'sales-item': ['sales', 'stockItem'], 'sales-brand': ['sales', 'rootStockGroup'],
  'sales-salesman': ['sales', 'salesmen'], 'sales-month': ['sales', 'month'], 'returns-party': ['returns', 'ledger'],
  'receipts-party': ['receipts', 'ledger'], 'payments-party': ['payments', 'ledger'],
  'purchase-party': ['purchase', 'ledger'], 'purchase-item': ['purchase', 'stockItem'],
};

const SWITCH: { key: string; label: string }[] = [
  { key: 'sales', label: 'Sales' }, { key: 'receipts', label: 'Collections' }, { key: 'purchase', label: 'Purchase' },
  { key: 'returns', label: 'Returns' }, { key: 'payments', label: 'Payments' }, { key: 'daybook', label: 'Day book' },
  { key: 'cash-bank', label: 'Cash & bank' }, { key: 'inactive', label: 'Not buying' },
];

interface Group { dim: GroupByDim; label: string; by: string; one: string; many: string; field: FilterField | null; next: GroupByDim; items?: boolean; filter?: boolean }
const GROUPS: Group[] = [
  { dim: 'ledger', label: 'Party', by: 'By party', one: 'party', many: 'parties', field: 'ledger', next: 'bills', filter: true },
  { dim: 'salesmen', label: 'Salesman', by: 'By salesman', one: 'salesman', many: 'salesmen', field: 'salesmen', next: 'ledger', filter: true },
  { dim: 'rootStockGroup', label: 'Brand', by: 'By brand', one: 'brand', many: 'brands', field: 'rootStockGroup', next: 'directStockGroup', items: true, filter: true },
  { dim: 'directStockGroup', label: 'Item group', by: 'By item group', one: 'group', many: 'groups', field: 'directStockGroup', next: 'stockItem', items: true, filter: true },
  { dim: 'stockItem', label: 'Item', by: 'By item', one: 'item', many: 'items', field: 'stockItem', next: 'ledger', items: true, filter: true },
  { dim: 'stockCategory', label: 'Category', by: 'By category', one: 'category', many: 'categories', field: 'stockCategory', next: 'stockItem', items: true, filter: true },
  { dim: 'directLedgerGroup', label: 'Party group', by: 'By party group', one: 'group', many: 'groups', field: 'directLedgerGroup', next: 'ledger', filter: true },
  { dim: 'voucherType', label: 'Voucher type', by: 'By voucher type', one: 'type', many: 'types', field: 'voucherType', next: 'ledger', filter: true },
  { dim: 'bills', label: 'Bill', by: 'Bill by bill', one: 'bill', many: 'bills', field: 'voucherNumber', next: 'stockItem' },
  { dim: 'month', label: 'Month', by: 'By month', one: 'month', many: 'months', field: null, next: 'ledger' },
];
const groupOf = (dim: string | null) => GROUPS.find((g) => g.dim === dim) || GROUPS[0];
const groupForField = (field: string) => GROUPS.find((g) => g.field === field);
const LEDGER_SIDE = new Set(['ledger', 'salesmen', 'directLedgerGroup']);

const SALESMAN_WORDS: Record<string, string> = { 'Sundry Debtors': 'Parties with no salesman group', '(No salesman)': 'Cash & other ledgers' };
export const shownName = (field: string | null | undefined, name: string) => (field === 'salesmen' ? SALESMAN_WORDS[name] || name : name);

export const REPORT_TITLES: Record<string, string> = {
  ...Object.fromEntries(Object.entries(FACTS).map(([k, v]) => [k, v.title])),
  ...Object.fromEntries(Object.entries(LEGACY).map(([k, [f]]) => [k, FACTS[f].title])),
  daybook: 'Day book', 'cash-bank': 'Cash & bank', inactive: 'Parties not buying',
};

const plural = (n: number, w: string) => `${n.toLocaleString('en-IN')} ${w}${n === 1 ? '' : 's'}`;
const box = 'overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthRange(label: string): { from: string; to: string } | null {
  const m = /^([A-Z][a-z]{2}) (\d{4})$/.exec(label.trim());
  if (!m) return null;
  const mi = MONTHS.indexOf(m[1]); if (mi < 0) return null;
  const y = Number(m[2]); const last = new Date(y, mi + 1, 0).getDate();
  const mm = String(mi + 1).padStart(2, '0');
  return { from: `${y}${mm}01`, to: `${y}${mm}${String(last).padStart(2, '0')}` };
}

type Filters = Map<string, string[]>;
function readFilters(params: URLSearchParams): Filters {
  const out: Filters = new Map();
  for (const raw of [...params.getAll('f'), ...params.getAll('d')]) {
    const i = raw.indexOf('|');
    const field = raw.slice(0, i); const value = raw.slice(i + 1);
    if (!field || !value) continue;
    const list = out.get(field) || [];
    if (!list.includes(value)) list.push(value);
    out.set(field, list);
  }
  return out;
}
function filterParams(filters: Filters, keep: (field: string) => boolean = () => true): URLSearchParams {
  const p = new URLSearchParams();
  for (const [field, values] of filters) if (keep(field)) for (const v of values) p.append('f', `${field}|${v}`);
  return p;
}
const asList = (filters: Filters) => [...filters].map(([field, values]) => ({ field: field as FilterField, values }));

export default function ReportView() {
  const { key = 'sales' } = useParams();
  const legacy = LEGACY[key];
  const factKey = legacy ? legacy[0] : key;
  return (
    <div className="space-y-3 pb-2">
      <ReportSwitch current={factKey} />
      {key === 'daybook' ? <DayBook /> : key === 'cash-bank' ? <CashBank /> : key === 'inactive' ? <Inactive />
        : FACTS[factKey] ? <GroupedView def={FACTS[factKey]} firstGroup={legacy ? legacy[1] : 'ledger'} />
        : <EmptyState title="No such report" sub="Pick one from the row above." />}
    </div>
  );
}

function ReportSwitch({ current }: { current: string }) {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const go = (next: string) => {
    if (next === current) return;
    const filters = readFilters(params);
    const keep = FACTS[next] ? (field: string) => LEDGER_SIDE.has(field) || (FACTS[next].items && !!groupForField(field)?.items) : () => false;
    const p = filterParams(filters, keep);
    nav(`/m/reports/${next}${p.toString() ? `?${p}` : ''}`, { replace: true });
  };
  return <FilterChips value={current} onChange={go} options={SWITCH} />;
}

function MonthBars({ rows }: { rows: { name: string; amount: number }[] }) {
  if (rows.length < 2) return null;
  const max = Math.max(...rows.map((r) => r.amount), 1);
  return (
    <div className="mt-3 flex h-20 items-end gap-1" aria-label="Month by month">
      {rows.map((r) => (
        <div key={r.name} className="flex min-w-0 flex-1 flex-col items-center gap-1">
          <div className="w-full rounded-t-[3px] bg-[var(--accent)] opacity-80" style={{ height: `${Math.max(3, Math.round((r.amount / max) * 60))}px` }} title={`${r.name}: ${inr(r.amount)}`} />
          <span className="truncate text-[10px] text-[var(--text-4)]">{r.name.slice(0, 3)}</span>
        </div>
      ))}
    </div>
  );
}

export function GroupedView({ def, firstGroup, keepParams = [], hideDims = [], onOpenParty }: { def: Fact; firstGroup: GroupByDim; keepParams?: string[]; hideDims?: GroupByDim[]; onOpenParty?: (name: string) => void }) {
  const { firm } = useApp();
  const nav = useNavigate();
  const keyFor = useCompanyKey();
  const [params, setParams] = useSearchParams();
  const period = usePeriod((s) => s.period);
  const setPeriod = usePeriod((s) => s.setPeriod);
  const range = rangeSoFar(period);
  const before = comparablePrevious(period);

  const filters = useMemo(() => readFilters(params), [params]);
  const options = GROUPS.filter((g) => (def.items || !g.items) && !hideDims.includes(g.dim));
  const asked = params.get('g');
  const lastField = [...filters.keys()].pop();
  const group = groupOf(asked && options.some((o) => o.dim === asked) ? asked
    : lastField ? (groupForField(lastField)?.next || firstGroup) : firstGroup);
  const list = asList(filters);
  const sig = JSON.stringify(list);

  const report = useAsync(() => reportRepo.grouped({ firm, fact: def.fact, groupBy: group.dim, range, filters: list, compareWith: 'none' }), [firm, def.fact, group.dim, range.from, range.to, sig]);
  const prior = useAsync(() => (group.dim === 'month' ? Promise.resolve(null) : reportRepo.grouped({ firm, fact: def.fact, groupBy: group.dim, range: { from: before.from, to: before.to }, filters: list, compareWith: 'none' })), [firm, def.fact, group.dim, before.from, before.to, sig]);
  const months = useAsync(() => (group.dim === 'month' || range.from.slice(0, 6) === range.to.slice(0, 6) ? Promise.resolve(null) : reportRepo.grouped({ firm, fact: def.fact, groupBy: 'month', range, filters: list, compareWith: 'none' })), [firm, def.fact, range.from, range.to, sig, group.dim]);
  const returns = useAsync(() => (def.fact !== 'sales' ? Promise.resolve(null) : reportRepo.grouped({ firm, fact: 'creditNote', groupBy: 'rootStockGroup', range, filters: list, compareWith: 'none' })), [firm, def.fact, range.from, range.to, sig]);
  useRegisterRefresh(() => { report.reload(); prior.reload(); months.reload(); returns.reload(); });
  const priorBy = useMemo(() => new Map((prior.data?.rows || []).map((r) => [r.name, r.amount])), [prior.data]);

  const [q, setQ] = useKeptState('q', '');
  const [searching, setSearching] = useKeptState('searching', false);
  const [sheet, setSheet] = useState<{ open: boolean; field: string | null }>({ open: false, field: null });
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const all = (report.data?.rows || []).filter((r) => (r.amount || r.voucherCount) && (!needle || shownName(group.field, r.name).toLowerCase().includes(needle)));
    return group.dim === 'month' ? all : [...all].sort((a, b) => b.amount - a.amount);
  }, [report.data, q, group.dim, group.field]);
  const page = useShowMore(rows, undefined, 'more');
  const total = report.data?.total;
  const prevTotal = prior.data?.total?.amount || 0;
  const returnsTotal = returns.data?.total?.amount || 0;

  const write = (next: Filters, nextGroup: GroupByDim | null) => {
    const p = filterParams(next);
    for (const k of keepParams) { const v = params.get(k); if (v != null) p.set(k, v); }
    if (nextGroup) p.set('g', nextGroup);
    setParams(p);
    setQ(''); setSearching(false); page.reset();
  };
  const drillInto = (name: string) => {
    if (group.dim === 'month') {
      const m = monthRange(name);
      if (m) { setPeriod(customPeriod(m.from, m.to)); write(filters, 'ledger'); }
      return;
    }
    if (!group.field) return;
    const next = new Map(filters); next.delete(group.field); next.set(group.field, [name]);
    write(next, group.next);
  };
  const removeFilter = (field: string) => { const next = new Map(filters); next.delete(field); write(next, asked as GroupByDim | null); };
  const party = filters.get('ledger');

  return (
    <>
      <PeriodBar />

      { }
      {(report.loading && !report.data) || (report.stale && !report.error) ? <Skeleton rows={8} /> : report.error ?<InlineError error={report.error} onRetry={report.reload} /> : (
        <>
          <section className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-3 shadow-[var(--sh-1)]">
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-[12.5px] text-[var(--text-3)]">{filters.size ? 'Filtered total' : def.title}</div>
              <div className="flex items-center gap-1.5 text-[12px] text-[var(--text-4)]"><Growth now={total?.amount || 0} before={prevTotal} />{prevTotal > 0 && <span>vs {shortRange(before.from, before.to)}</span>}</div>
            </div>
            <div className="font-[family-name:var(--f-display)] text-[26px] font-semibold leading-tight tabular-nums text-[var(--text)]">{inr(total?.amount)}</div>
            <div className="mt-0.5 text-[12.5px] text-[var(--text-3)]">
              {plural(total?.voucherCount || 0, def.unit)}
              {def.fact === 'sales' && returnsTotal > 0 && <> · after {inr(returnsTotal)} of returns</>}
            </div>
            <MonthBars rows={(months.data?.rows || []) as any} />
          </section>

          { }
          <div className="flex items-center gap-2">
            <SelectPill<GroupByDim> label="Show rows" value={group.dim} onChange={(dim) => write(filters, dim)} options={options.map((g) => ({ key: g.dim, label: g.by }))} />
            <button onClick={() => setSheet({ open: true, field: null })}
              className={`flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[13.5px] font-semibold ${filters.size ? 'border-[var(--accent-line)] bg-[var(--accent-soft-2)] text-[var(--accent-text)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>
              <FunnelIcon /> Filter{filters.size ? ` · ${filters.size}` : ''}
            </button>
            <div className="flex-1" />
            {(report.data?.rows.length || 0) > 8 && !searching && (
              <button onClick={() => setSearching(true)} aria-label={`Search ${group.many}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--text-2)] active:bg-[var(--surface-3)]"><IconSearch width={20} height={20} /></button>
            )}
          </div>
          {searching && <SearchBar value={q} onChange={(v) => { setQ(v); page.reset(); }} placeholder={`Search ${group.many}`} />}

          {filters.size > 0 && (
            <div className="-mx-3 flex gap-1.5 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {[...filters].map(([field, values]) => {
                const label = groupForField(field)?.label || field;
                return (
                  <span key={field} className="flex min-h-9 max-w-[85%] shrink-0 items-center rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] text-[12.5px] font-semibold text-[var(--accent-text)]">
                    <button onClick={() => setSheet({ open: true, field })} className="min-h-9 truncate pl-3 pr-1">
                      {label}: {values.length === 1 ? shownName(field, values[0]) : `${values.length} chosen`}
                    </button>
                    <button onClick={() => removeFilter(field)} aria-label={`Remove ${label} filter`} className="grid h-9 w-8 shrink-0 place-items-center"><IconClose width={13} height={13} /></button>
                  </span>
                );
              })}
              {party?.length === 1 && <button onClick={() => (onOpenParty ? onOpenParty(party[0]) : nav(partyPath(keyFor(null), party[0])))} className="min-h-9 shrink-0 px-1 text-[12.5px] font-semibold text-[var(--accent-text)]">Open ledger ›</button>}
            </div>
          )}

          {rows.length === 0 ? <EmptyState title={filters.size ? 'Nothing matches these filters' : 'Nothing in this period'} sub={filters.size ? 'Take a filter off, or pick a longer period.' : 'Step the period back, or pick a longer one.'} /> : (
            <>
              <div className={box}>
                {page.visible.map((r) => (
                  <ListRow key={r.name} title={shownName(group.field, r.name)}
                    subtitle={`${(r.contribution || 0).toFixed(1)}%${group.dim === 'bills' ? '' : ` · ${plural(r.voucherCount || 0, def.unit)}`}${group.items && r.qty ? ` · ${Math.abs(r.qty).toLocaleString('en-IN')} qty` : ''}`}
                    right={<span className="tabular-nums">{inr(r.amount)}</span>} rightSub={<Growth now={r.amount} before={priorBy.get(r.name)} />}
                    onClick={() => drillInto(r.name)} />
                ))}
              </div>
              <ShowMore more={page.more} onClick={page.showMore} />
            </>
          )}
        </>
      )}

      <FilterSheet open={sheet.open} startField={sheet.field} def={def} filters={filters} hideDims={hideDims}
        onClose={() => setSheet({ open: false, field: null })}
        onApply={(next) => { setSheet({ open: false, field: null }); write(next, asked as GroupByDim | null); }} />
    </>
  );
}

function FunnelIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M3 5h18l-7 8v6l-4 2v-8L3 5z" /></svg>;
}

function FilterSheet({ open, startField, def, filters, onClose, onApply, hideDims = [] }: {
  open: boolean; startField: string | null; def: Fact; filters: Filters; onClose: () => void; onApply: (next: Filters) => void; hideDims?: GroupByDim[];
}) {
  const [draft, setDraft] = useState<Filters>(filters);
  const [field, setField] = useState<string | null>(startField);
  const [openedWith, setOpenedWith] = useState<string>('');
  const opening = `${open}|${startField}|${JSON.stringify([...filters])}`;
  if (open && opening !== openedWith) { setOpenedWith(opening); setDraft(new Map(filters)); setField(startField); }
  if (!open && openedWith) setOpenedWith('');

  const dims = GROUPS.filter((g) => g.filter && (def.items || !g.items) && !hideDims.includes(g.dim));
  const current = field ? groupForField(field) : null;
  const chosenCount = [...draft.values()].filter((v) => v.length).length;
  const footer = (
    <div className="flex gap-2">
      <button onClick={() => (field ? setDraft((d) => { const n = new Map(d); n.delete(field); return n; }) : setDraft(new Map()))}
        className="min-h-12 shrink-0 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-4 text-[15px] font-semibold text-[var(--text-2)] active:bg-[var(--surface-3)]">
        {field ? 'Clear' : 'Clear all'}
      </button>
      <div className="flex-1"><BigButton onClick={() => onApply(new Map([...draft].filter(([, v]) => v.length)))}>Show results{chosenCount ? ` · ${chosenCount} filter${chosenCount === 1 ? '' : 's'}` : ''}</BigButton></div>
    </div>
  );

  return (
    <BottomSheet open={open} onClose={onClose} footer={footer}
      title={current ? (
        <button onClick={() => setField(null)} className="-ml-1 flex min-h-11 items-center gap-1 text-left">
          <svg aria-hidden="true" viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
          {current.label}
        </button>
      ) : 'Filter'}>
      {!current ? (
        <div className={box}>
          {dims.map((g) => {
            const chosen = draft.get(g.field!) || [];
            return (
              <ListRow key={g.dim} title={g.label}
                subtitle={chosen.length ? chosen.slice(0, 2).map((v) => shownName(g.field, v)).join(', ') + (chosen.length > 2 ? ` +${chosen.length - 2}` : '') : 'Any'}
                tone={chosen.length ? 'purple' : 'ink'} right={chosen.length ? `${chosen.length}` : undefined}
                onClick={() => setField(g.field!)} />
            );
          })}
        </div>
      ) : (
        <ValuePicker def={def} group={current} filters={draft}
          chosen={draft.get(current.field!) || []}
          onChange={(values) => setDraft((d) => { const n = new Map(d); n.set(current.field!, values); return n; })} />
      )}
    </BottomSheet>
  );
}

function ValuePicker({ def, group, filters, chosen, onChange }: { def: Fact; group: Group; filters: Filters; chosen: string[]; onChange: (values: string[]) => void }) {
  const { firm } = useApp();
  const period = usePeriod((s) => s.period);
  const range = rangeSoFar(period);
  const others = asList(new Map([...filters].filter(([f]) => f !== group.field)));
  const sig = JSON.stringify(others);
  const data = useAsync(() => reportRepo.grouped({ firm, fact: def.fact, groupBy: group.dim, range, filters: others, compareWith: 'none' }), [firm, def.fact, group.dim, range.from, range.to, sig]);
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const all = useMemo(() => [...(data.data?.rows || [])].filter((r) => r.amount || r.voucherCount).sort((a, b) => b.amount - a.amount), [data.data]);
  const shown = useMemo(() => {
    const match = (name: string) => !needle || shownName(group.field, name).toLowerCase().includes(needle);
    const picked = chosen.filter(match).map((name) => all.find((r) => r.name === name) || { name, amount: 0, voucherCount: 0 });
    const rest = all.filter((r) => !chosen.includes(r.name) && match(r.name));
    return [...picked, ...rest].slice(0, 120);
  }, [all, chosen, needle, group.field]);
  const toggle = (name: string) => onChange(chosen.includes(name) ? chosen.filter((v) => v !== name) : [...chosen, name]);

  return (
    <div className="space-y-3">
      <SearchBar value={q} onChange={setQ} placeholder={`Search ${group.many}`} />
      {data.loading ? <Skeleton rows={6} /> : data.error ? <InlineError error={data.error} onRetry={data.reload} /> : shown.length === 0 ? (
        <EmptyState icon="search" title={needle ? `No ${group.one} matches` : `No ${group.many} in this period`} />
      ) : (
        <div className={box}>
          {shown.map((r) => {
            const on = chosen.includes(r.name);
            return (
              <button key={r.name} onClick={() => toggle(r.name)} role="checkbox" aria-checked={on}
                className="flex min-h-[56px] w-full items-center gap-3 border-b border-[var(--border-soft)] px-4 py-2.5 text-left last:border-0 active:bg-[var(--surface-3)]">
                <span aria-hidden="true" className={`grid h-5 w-5 shrink-0 place-items-center rounded-[6px] border-2 ${on ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-[var(--border-strong)]'}`}>
                  {on && <svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>}
                </span>
                <span className="min-w-0 flex-1 break-words text-[14.5px] font-medium text-[var(--text)]">{shownName(group.field, r.name)}</span>
                <span className="shrink-0 text-[13px] tabular-nums text-[var(--text-3)]">{r.amount ? inr(r.amount) : '—'}</span>
              </button>
            );
          })}
        </div>
      )}
      {all.length > 120 && !needle && <div className="px-1 text-[12.5px] text-[var(--text-4)]">Showing the 120 biggest of {all.length.toLocaleString('en-IN')}. Search to find the rest.</div>}
    </div>
  );
}

function DayBook() {
  const { firm } = useApp();
  const keyFor = useCompanyKey();
  const period = usePeriod((s) => s.period);
  const range = periodRange(period);
  const book = useAsync(() => ledgerRepo.daybook(firm, range, '', ''), [firm, range.from, range.to]);
  useRegisterRefresh(book.reload);
  const [kind, setKind] = useState('all');
  const [q, setQ] = useState('');
  const [bill, setBill] = useState<{ firm: string; id: number; title: string } | null>(null);
  const all = (book.data?.rows || []) as { date: string; voucherType: string; cls: string; voucherNo: string; party: string; amount: number; firm: string; voucherId: number; narration?: string }[];
  const kinds = useMemo(() => {
    const m = new Map<string, number>(); for (const r of all) m.set(r.cls, (m.get(r.cls) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
  }, [all]);
  const rows = all.filter((r) => (kind === 'all' || r.cls === kind) && (!q.trim() || `${r.party} ${r.voucherNo} ${r.narration || ''}`.toLowerCase().includes(q.trim().toLowerCase())));
  const page = useShowMore(rows);
  return (
    <>
      <PeriodBar />
      {book.loading ? <Skeleton rows={8} /> : book.error ? <InlineError error={book.error} onRetry={book.reload} /> : (
        <>
          <div className="flex items-center gap-2">
            <SelectPill label="Kind of entry" value={kind} onChange={(k) => { setKind(k); page.reset(); }} options={[{ key: 'all', label: `All entries · ${all.length}` }, ...kinds.map((k) => ({ key: k, label: k }))]} />
          </div>
          <SearchBar value={q} onChange={(v) => { setQ(v); page.reset(); }} placeholder="Search party, bill number or narration" />
          {rows.length === 0 ? <EmptyState title="No entries" sub="Step the period back, or pick a longer one." /> : (
            <>
              <div className={box}>
                {page.visible.map((r, i) => (
                  <ListRow key={`${r.voucherId}-${i}`} title={r.party || r.voucherType} subtitle={`${r.voucherType} ${r.voucherNo} · ${ymdToDisplay(r.date)}`} note={r.narration}
                    right={<span className="tabular-nums">{inr(r.amount)}</span>} onClick={() => setBill({ firm: keyFor(r.firm), id: Number(r.voucherId), title: `${r.voucherType} ${r.voucherNo}` })} />
                ))}
              </div>
              <ShowMore more={page.more} onClick={page.showMore} />
            </>
          )}
        </>
      )}
      <BillSheet firmKey={bill?.firm || String(firm)} voucherId={bill?.id ?? null} title={bill?.title} onClose={() => setBill(null)} />
    </>
  );
}

function CashBank() {
  const { firm } = useApp();
  const nav = useNavigate();
  const keyFor = useCompanyKey();
  const data = useAsync(() => ledgerRepo.cashBank(firm), [firm]);
  useRegisterRefresh(data.reload);
  const rows = (data.data?.rows || []) as { name: string; group: string; balance: number; firm: string }[];
  return data.loading ? <Skeleton rows={6} /> : data.error ? <InlineError error={data.error} onRetry={data.reload} /> : (
    <>
      <section className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-3 shadow-[var(--sh-1)]">
        <div className="text-[12.5px] text-[var(--text-3)]">Cash and bank today</div>
        <div className="font-[family-name:var(--f-display)] text-[26px] font-semibold tabular-nums text-[var(--text)]">{inr(data.data?.total?.amount)}</div>
        <div className="text-[12.5px] text-[var(--text-3)]">{plural(rows.length, 'account')}</div>
      </section>
      <div className={box}>
        {rows.map((r) => (
          <ListRow key={`${r.firm}-${r.name}`} title={r.name} subtitle={firm === '__combined__' ? `${r.group} · ${r.firm}` : r.group} right={<span className={`tabular-nums ${r.balance < 0 ? 'text-[var(--bad)]' : ''}`}>{inr(r.balance)}</span>}
            onClick={() => nav(partyPath(keyFor(r.firm), r.name))} />
        ))}
      </div>
    </>
  );
}

function Inactive() {
  const { firm } = useApp();
  const nav = useNavigate();
  const keyFor = useCompanyKey();
  const [days, setDays] = useKeptState('quiet-days', '60');
  const data = useAsync(() => analyticsRepo.inactiveCustomers(firm, Number(days)), [firm, days]);
  useRegisterRefresh(data.reload);
  const [q, setQ] = useKeptState('quiet-q', '');
  const all = (data.data?.rows || []) as { name: string; group: string; lastSaleDate: string; inactiveDays: number | null; outstanding: number; totalSales: number; firm: string }[];
  const rows = useMemo(() => all.filter((r) => r.totalSales > 0 && (!q.trim() || r.name.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => b.totalSales - a.totalSales), [all, q]);
  const page = useShowMore(rows);
  return (
    <>
      <div className="flex items-center gap-2">
        <SelectPill label="No bill for" value={days} onChange={(d) => { setDays(d); page.reset(); }} options={[{ key: '30', label: 'No bill in 30 days' }, { key: '60', label: 'No bill in 60 days' }, { key: '90', label: 'No bill in 90 days' }, { key: '180', label: 'No bill in 6 months' }]} />
      </div>
      <SearchBar value={q} onChange={(v) => { setQ(v); page.reset(); }} placeholder="Search party" />
      {data.loading ? <Skeleton rows={8} /> : data.error ? <InlineError error={data.error} onRetry={data.reload} /> : rows.length === 0 ? <EmptyState title="Everyone bought recently" /> : (
        <>
          <div className="px-1 text-[12.5px] text-[var(--text-3)]">{rows.length === 1 ? '1 party' : `${rows.length.toLocaleString('en-IN')} parties`} who bought before, biggest buyers first.</div>
          <div className={box}>
            {page.visible.map((r) => (
              <ListRow key={`${r.firm}-${r.name}`} title={r.name} subtitle={`Last bill ${r.lastSaleDate ? ymdToDisplay(r.lastSaleDate) : '—'}${r.inactiveDays != null ? ` · ${r.inactiveDays} days ago` : ''}`}
                right={<span className="tabular-nums">{inr(r.totalSales)}</span>} rightSub={r.outstanding > 0 ? <span className="text-[var(--bad)]">{inr(r.outstanding)} due</span> : 'bought in all'}
                onClick={() => nav(partyPath(keyFor(r.firm), r.name))} />
            ))}
          </div>
          <ShowMore more={page.more} onClick={page.showMore} />
        </>
      )}
    </>
  );
}
