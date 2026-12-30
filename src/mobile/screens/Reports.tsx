import React, { useEffect, useMemo, useState } from 'react';
import { useKeptState } from '../keepPlace';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { OWN_BRAND, brandLabel, reportRepo } from '../../data/repositories/reportRepo';
import { useHasOwnBrand } from '../../app/company';
import type { DateRange, FactKind, GroupByDim, GroupRow, VoucherListRow, AdvFilter, FilterField } from '../../types';
import type { HierarchyType } from '../../types/hierarchy';
import { presetToRange, PRESET_LABELS, type RangePreset } from '../../utils/dateRanges';
import { inr, ymdToDisplay } from '../../utils/format';
import {
  BigButton, BottomSheet, EmptyState, FilterChips, InlineError, ListRow,
  MCard, MInput, Pill, SearchBar, Skeleton,
} from '../ui';
import { mobileReportingRepo, type MobileOutstandingRow } from '../reportingRepo';
import { ActiveFilterChips, AdvancedFilterSheet, FilterButton, countFilters, useDebouncedValue } from '../filters';
import { useRegisterRefresh } from '../usePullToRefresh';
import { partyPath, useCompanyKey } from '../owner';
import { customPeriod, usePeriod } from '../period';
import { ShopRow, callHref } from '../components/ShopRow';
import { withoutBooksNote } from '../../app/booksLoading';

const DATE_PRESETS: RangePreset[] = ['today', 'yesterday', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth', 'thisQuarter', 'lastQuarter', 'thisFY', 'lastFY', 'all'];

interface ModuleState { preset: RangePreset; custom: DateRange | null; filters: AdvFilter[]; mode: ReportMode; search: string }
const MODULE_STATE = new Map<string, ModuleState>();

type ReportCategory =
  | 'sales' | 'purchase' | 'outstanding' | 'retailer' | 'product' | 'salesman'
  | 'stockGroup' | 'avatar' | 'wholesale' | 'orders' | 'dispatch' | 'shortage'
  | 'credit' | 'schemes';

type ReportMode = GroupByDim | 'ledgerTree' | 'stockTree';

interface ModeOption { key: ReportMode; label: string }
interface EvidenceField { label: string; value: React.ReactNode }
interface EvidenceRow {
  name: string;
  drillValue?: string;
  amount: number;
  qty?: number;
  voucherCount?: number;
  contribution?: number;
  growth?: number | null;
  previous?: number;
  fields?: EvidenceField[];
}

const CATEGORIES: { key: ReportCategory; label: string }[] = [
  { key: 'sales', label: 'Sales' },
  { key: 'purchase', label: 'Purchase' },
  { key: 'outstanding', label: 'Outstanding' },
  { key: 'retailer', label: 'Retailer' },
  { key: 'product', label: 'Product' },
  { key: 'salesman', label: 'Salesman' },
  { key: 'stockGroup', label: 'Stock Group' },
  { key: 'avatar', label: 'Avatar' },
  { key: 'wholesale', label: 'Wholesale' },
  { key: 'orders', label: 'Orders' },
  { key: 'dispatch', label: 'Dispatch' },
  { key: 'shortage', label: 'Shortage' },
  { key: 'credit', label: 'Credit' },
  { key: 'schemes', label: 'Schemes' },
];

const SALES_MODES: ModeOption[] = [
  { key: 'ledger', label: 'Retailer' },
  { key: 'stockItem', label: 'Product' },
  { key: 'salesmen', label: 'Salesman' },
  { key: 'month', label: 'Month' },
  { key: 'ledgerTree', label: 'Ledger tree' },
  { key: 'stockTree', label: 'Stock tree' },
];

const PURCHASE_MODES: ModeOption[] = [
  { key: 'ledger', label: 'Supplier' },
  { key: 'stockItem', label: 'Product' },
  { key: 'stockGroup', label: 'Stock group' },
  { key: 'month', label: 'Month' },
  { key: 'ledgerTree', label: 'Ledger tree' },
  { key: 'stockTree', label: 'Stock tree' },
];

const OPERATIONAL: Partial<Record<ReportCategory, { route?: string; title: string; description: string }>> = {
  orders: { route: '/m/orders', title: 'Sales Orders', description: 'Open the live order register, approval status, values, and order-line evidence.' },
  dispatch: { route: '/m/dispatch', title: 'Dispatch', description: 'Open the live packing, transport, delivery, and dispatch-status workspace.' },
  shortage: { route: '/m/shortage', title: 'Shortage', description: 'Open real shortage value, item, retailer, order, and recovery status evidence.' },
  credit: { route: '/m/credit', title: 'Credit & Promises', description: 'Open outstanding risk, collection promises, and payment-hold evidence.' },
  schemes: { route: '/m/schemes', title: 'Schemes', description: 'Open active schemes and the real notice-board acknowledgement state.' },
};

function dateContext(range: DateRange | null): string {
  return range ? `${ymdToDisplay(range.from)} – ${ymdToDisplay(range.to)}` : 'All available dates';
}

function growthPct(current: number, previous: number): number | null {
  return Math.abs(previous) < 0.005 ? null : ((current - previous) / Math.abs(previous)) * 100;
}

function growthLabel(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return 'No prior value';
  return `${value >= 0 ? '▲' : '▼'} ${Math.abs(value).toFixed(1)}%`;
}

const REPORT_FIELD: Record<string, FilterField> = { stockItem: 'stockItem', salesmen: 'salesmen', rootStockGroup: 'rootStockGroup' };
const REPORT_KEY: Partial<Record<FactKind, string>> = { sales: 'sales', purchase: 'purchase' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthRange(label: string): DateRange | null {
  const m = /^([A-Z][a-z]{2}) (\d{4})$/.exec(label.trim());
  const mi = m ? MONTHS.indexOf(m[1]) : -1;
  if (!m || mi < 0) return null;
  const y = Number(m[2]);
  const mm = String(mi + 1).padStart(2, '0');
  return { from: `${y}${mm}01`, to: `${y}${mm}${String(new Date(y, mi + 1, 0).getDate()).padStart(2, '0')}` };
}

function useOpenRow() {
  const navigate = useNavigate();
  const keyFor = useCompanyKey();
  const setPeriod = usePeriod((s) => s.setPeriod);
  return (dim: string, name: string | undefined, opts: { range: DateRange | null; fact?: FactKind; firm?: string | null }): boolean => {
    if (!name || name === '(blank)') return false;
    const matchPeriod = (r: DateRange | null) => { if (r?.from && r?.to) setPeriod(customPeriod(r.from, r.to)); };
    if (dim === 'ledger') {
      matchPeriod(opts.range);
      navigate(partyPath(keyFor(opts.firm ?? null), name));
      return true;
    }
    const key = REPORT_KEY[opts.fact || 'sales'];
    if (!key) return false;
    if (dim === 'month') {
      const m = monthRange(name);
      if (!m) return false;
      matchPeriod(m);
      navigate(`/m/reports/${key}?g=ledger`);
      return true;
    }
    const field = REPORT_FIELD[dim];
    if (!field) return false;
    matchPeriod(opts.range);
    navigate(`/m/reports/${key}?${new URLSearchParams({ f: `${field}|${name}` }).toString()}`);
    return true;
  };
}

function evidenceFromGroup(row: GroupRow): EvidenceRow {
  return {
    name: row.name || '(blank)',
    drillValue: row.name,
    amount: row.amount,
    qty: row.qty,
    voucherCount: row.voucherCount,
    contribution: row.contribution,
    growth: row.growth,
    previous: row.prev,
  };
}

export default function Reports() {
  const { firm, range, companies } = useApp();
  const hasOwn = useHasOwnBrand();
  const [category, setCategory] = useKeptState<ReportCategory>('category', 'sales');
  const firmName = firm === '__combined__' ? 'All Firms' : companies.find((company) => company.key === firm)?.name || firm;
  const operational = OPERATIONAL[category];

  return (
    <div className="space-y-3">
      <FilterChips options={hasOwn ? CATEGORIES : CATEGORIES.filter((c) => c.key !== 'avatar' && c.key !== 'wholesale')} value={category} onChange={setCategory} />

      {category === 'sales' && <GroupedSurface key="sales" storeKey="sales" title="Sales" fact="sales" initialMode="ledger" modes={SALES_MODES} firm={firm} range={range} firmName={firmName} shareable />}
      {category === 'purchase' && <GroupedSurface key="purchase" storeKey="purchase" title="Purchase" fact="purchase" initialMode="ledger" modes={PURCHASE_MODES} firm={firm} range={range} firmName={firmName} shareable />}
      {category === 'retailer' && <GroupedSurface key="retailer" storeKey="retailer" title="Retailer Sales" fact="sales" initialMode="ledger" modes={[{ key: 'ledger', label: 'Retailers' }, { key: 'ledgerTree', label: 'Ledger hierarchy' }]} firm={firm} range={range} firmName={firmName} />}
      {category === 'product' && <GroupedSurface key="product" storeKey="product" title="Product Sales" fact="sales" initialMode="stockItem" modes={[{ key: 'stockItem', label: 'Products' }, { key: 'stockTree', label: 'Stock hierarchy' }]} firm={firm} range={range} firmName={firmName} />}
      {category === 'salesman' && <GroupedSurface key="salesman" storeKey="salesman" title="Salesman Sales" fact="sales" initialMode="salesmen" modes={[{ key: 'salesmen', label: 'Salesmen' }, { key: 'ledgerTree', label: 'Ledger hierarchy' }]} firm={firm} range={range} firmName={firmName} />}
      {category === 'outstanding' && <OutstandingSurface firm={firm} range={range} />}
      {category === 'stockGroup' && <HierarchySurface type="stockGroup" fact="sales" firm={firm} range={range} />}
      {(category === 'avatar' || category === 'wholesale') && <SegmentSurface segment={category} firm={firm} range={range} />}
      {operational && <OperationalSurface config={operational} />}
    </div>
  );
}

function GroupedSurface({ storeKey, title, fact, initialMode, modes, firm, range, firmName, shareable = false }: {
  storeKey: string;
  title: string;
  fact: FactKind;
  initialMode: ReportMode;
  modes: ModeOption[];
  firm: string;
  range: DateRange | null;
  firmName: string;
  shareable?: boolean;
}) {
  const { preset: globalPreset } = useApp();
  const saved = MODULE_STATE.get(storeKey);
  const [mode, setMode] = useState<ReportMode>(saved?.mode ?? initialMode);
  const [preset, setPreset] = useState<RangePreset>(saved?.preset ?? globalPreset);
  const [custom, setCustom] = useState<DateRange | null>(saved?.custom ?? range);
  const [filters, setFilters] = useState<AdvFilter[]>(saved?.filters ?? []);
  const [search, setSearch] = useState<string>(saved?.search ?? '');
  const [dateOpen, setDateOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);

  useEffect(() => { MODULE_STATE.set(storeKey, { mode, preset, custom, filters, search }); }, [storeKey, mode, preset, custom, filters, search]);

  const activeRange: DateRange | null = preset === 'custom' ? custom : preset === 'all' ? null : presetToRange(preset);
  const activeFilterCount = countFilters(filters);

  return (
    <div className="space-y-3">
      { }
      <div className="flex gap-2">
        <button onClick={() => setDateOpen(true)} aria-label={`Report dates: ${preset === 'custom' ? 'Custom' : PRESET_LABELS[preset]}, tap to change`} className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-2 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-left active:bg-[var(--surface-3)]">
          <span className="min-w-0"><span className="block truncate text-[14.5px] font-semibold text-[var(--text)]">{preset === 'custom' ? 'Custom dates' : PRESET_LABELS[preset]}</span><span className="block truncate text-[12px] text-[var(--text-3)]">{dateContext(activeRange)}</span></span>
          <span className="text-[var(--text-4)]">▾</span>
        </button>
        <FilterButton filters={filters} onOpen={() => setFilterOpen(true)} />
      </div>
      <ActiveFilterChips filters={filters} onChange={setFilters} />

      <FilterChips options={modes} value={mode} onChange={setMode} />
      {mode === 'ledgerTree' ? (
        <HierarchySurface type="ledgerGroup" fact={fact} firm={firm} range={activeRange} />
      ) : mode === 'stockTree' ? (
        <HierarchySurface type="stockGroup" fact={fact} firm={firm} range={activeRange} />
      ) : (
        <FlatGroupedSurface title={title} fact={fact} groupBy={mode} firm={firm} range={activeRange} firmName={firmName} shareable={shareable} filters={filters} query={search} onQuery={setSearch} />
      )}

      <DateSheet open={dateOpen} onClose={() => setDateOpen(false)} preset={preset} custom={custom}
        onPick={(p) => { setPreset(p); setDateOpen(false); }}
        onCustom={(r) => { setCustom(r); setPreset('custom'); setDateOpen(false); }} />
      <AdvancedFilterSheet open={filterOpen} onClose={() => setFilterOpen(false)} firm={firm} filters={filters} onChange={setFilters} />
    </div>
  );
}

function DateSheet({ open, onClose, preset, custom, onPick, onCustom }: {
  open: boolean; onClose: () => void; preset: RangePreset; custom: DateRange | null;
  onPick: (p: RangePreset) => void; onCustom: (r: DateRange) => void;
}) {
  const ymd = (s: string) => (s && s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : '');
  const [from, setFrom] = useState(ymd(custom?.from || ''));
  const [to, setTo] = useState(ymd(custom?.to || ''));
  return (
    <BottomSheet open={open} onClose={onClose} title="Report date">
      <div className="grid grid-cols-2 gap-2">
        {DATE_PRESETS.map((p) => (
          <button key={p} onClick={() => onPick(p)} className={`rounded-[var(--r-md)] border px-3 py-2.5 text-left text-[13px] font-semibold ${preset === p ? 'border-[var(--accent-line)] bg-[var(--accent-soft-2)] text-[var(--accent-text)]' : 'border-[var(--border)]'}`}>{PRESET_LABELS[p]}</button>
        ))}
      </div>
      <div className="mt-4 rounded-[var(--r-md)] border border-[var(--border)] p-3">
        <div className="mb-2 text-[12px] font-semibold text-[var(--text-3)]">Custom range</div>
        <div className="flex items-center gap-2">
          <MInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-[var(--text-4)]">→</span>
          <MInput type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <BigButton onClick={() => { if (from && to) onCustom({ from: from.replace(/-/g, ''), to: to.replace(/-/g, '') }); }} disabled={!from || !to}>Apply custom range</BigButton>
      </div>
    </BottomSheet>
  );
}


function FlatGroupedSurface({ title, fact, groupBy, firm, range, firmName, shareable, filters = [], query, onQuery }: {
  title: string;
  fact: FactKind;
  groupBy: GroupByDim;
  firm: string;
  range: DateRange | null;
  firmName: string;
  shareable: boolean;
  filters?: AdvFilter[];
  query: string;
  onQuery: (v: string) => void;
}) {
  const search = useDebouncedValue(query);
  const [selected, setSelected] = useState<EvidenceRow | null>(null);
  const openRow = useOpenRow();
  const [shareStatus, setShareStatus] = useState('');
  const filterKey = JSON.stringify(filters);
  const { data, loading, error, reload } = useAsync(
    () => reportRepo.grouped({ firm, range, fact, groupBy, search, filters, compareWith: 'prev_period' }),
    [firm, range?.from, range?.to, fact, groupBy, search, filterKey],
  );
  useRegisterRefresh(reload);

  const rows = data?.rows || [];
  const previousTotal = rows.reduce((sum, row) => sum + (row.prev || 0), 0);
  const totalGrowth = data ? growthPct(data.total.amount, previousTotal) : null;

  async function shareReport() {
    if (!data) return;
    const text = [
      `${title} · ${data.groupByLabel}`,
      `${firmName} · ${dateContext(range)}`,
      `Total: ${inr(data.total.amount)} · ${data.total.voucherCount.toLocaleString('en-IN')} vouchers`,
      `Compare: ${growthLabel(totalGrowth)} ${data.compareLabel ? `(${data.compareLabel})` : ''}`,
      ...rows.slice(0, 5).map((row) => `${row.name || '(blank)'}: ${inr(row.amount)}${row.growth == null ? '' : ` · ${growthLabel(row.growth)}`}`),
    ].join('\n');
    const shareNavigator = navigator as Navigator & { share?: (data: { title?: string; text?: string }) => Promise<void> };
    if (shareNavigator.share) {
      try {
        await shareNavigator.share({ title: `${title} report`, text });
        setShareStatus('Shared');
        return;
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') return;
      }
    }
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        if (!copied) throw new Error('Copy was not available');
      }
      setShareStatus('Copied');
    } catch {
      setShareStatus('Share unavailable');
    }
  }

  return (
    <div className="space-y-3">
      <SearchBar value={query} onChange={onQuery} placeholder={`Search ${data?.groupByLabel?.toLowerCase() || 'report'}…`} />
      {data && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Metric label={`Total ${title.toLowerCase()}`} value={inr(data.total.amount)} />
            <Metric label="Bills" value={data.total.voucherCount.toLocaleString('en-IN')} sub={`${rows.length.toLocaleString('en-IN')} ${(data.groupByLabel || 'rows').toLowerCase()}`} />
            { }
            {data.itemMode && <Metric label="Quantity" value={data.total.qty.toLocaleString('en-IN')} />}
            <Metric label="Against last period" value={growthLabel(totalGrowth)} sub={data.compareLabel || 'Previous period'} tone={totalGrowth == null ? 'ink' : totalGrowth >= 0 ? 'green' : 'red'} />
          </div>
          {shareable && (
            <button onClick={shareReport} className="min-h-11 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--accent-text)]">
              {shareStatus || 'Share report'}
            </button>
          )}
          {withoutBooksNote(data.warnings).length > 0 && (
            <div className="rounded-[var(--r-md)] bg-[var(--warn-bg)] p-3 text-[12px] text-[var(--warn)]">{withoutBooksNote(data.warnings).join(' · ')}</div>
          )}
        </>
      )}

      {loading ? <Skeleton rows={8} /> : error ? <InlineError error={error} onRetry={reload} /> : data?.unavailable ? (
        <EmptyState title="Not available for this selection" sub="The reporting endpoint returned this mode as unavailable." />
      ) : rows.length === 0 ? <EmptyState title="No data in this period" /> : (
        <MCard>
          {rows.slice(0, 120).map((row, index) => (
            <ListRow key={`${row.name}-${index}`} title={row.name || '(blank)'}
              subtitle={`${row.contribution.toFixed(1)}% of total · ${row.voucherCount.toLocaleString('en-IN')} vouchers`}
              right={inr(row.amount)}
              rightSub={row.growth == null ? undefined : <span className={row.growth >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}>{growthLabel(row.growth)}</span>}
              tone={row.growth == null ? 'ink' : row.growth >= 0 ? 'green' : 'red'}
              onClick={() => { if (!openRow(groupBy, row.name, { range, fact })) setSelected(evidenceFromGroup(row)); }} />
          ))}
        </MCard>
      )}

      <EvidenceSheet row={selected} onClose={() => setSelected(null)} firm={firm} range={range} fact={fact} dim={groupBy} filters={filters} />
    </div>
  );
}

function OutstandingSurface({ firm, range }: { firm: string; range: DateRange | null }) {
  const [type, setType] = useKeptState<'receivable' | 'payable'>('dues-type', 'receivable');
  const [query, setQuery] = useKeptState('dues-q', '');
  const [selected, setSelected] = useState<EvidenceRow | null>(null);
  const openRow = useOpenRow();
  const { data, loading, error, reload } = useAsync(() => mobileReportingRepo.outstanding(firm, type), [firm, type]);
  useRegisterRefresh(reload);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (data?.rows || []).filter((row) => !q || row.name.toLowerCase().includes(q) || (row.group || '').toLowerCase().includes(q) || (row.mobile || '').includes(q));
  }, [data, query]);
  const average = (data?.total.gross ?? data?.total.amount ?? 0) / Math.max(1, data?.total.count || 0); 

  function selectRow(row: MobileOutstandingRow) {
    setSelected({
      name: row.name,
      amount: row.amount,
      fields: [
        { label: 'Balance type', value: type === 'receivable' ? 'Receivable' : 'Payable' },
        { label: 'Ledger group', value: row.group || '—' },
        { label: 'Firm', value: row.firm || '—' },
        { label: 'Mobile', value: callHref(row.mobile) ? <a href={callHref(row.mobile)} className="text-[var(--accent-text)] underline">Call {row.mobile}</a> : row.mobile || '—' },
        { label: 'GSTIN', value: row.gstin || '—' },
        { label: 'Evidence', value: 'Ledger closing balance' },
      ],
    });
  }

  return (
    <div className="space-y-3">
      <FilterChips options={[{ key: 'receivable', label: 'Receivable' }, { key: 'payable', label: 'Payable' }]} value={type} onChange={setType} />
      <SearchBar value={query} onChange={setQuery} placeholder="Search party, group, mobile…" />
      {data && (
        <div className="grid grid-cols-2 gap-2">
          <Metric label={`Total ${type}`} value={inr(data.total.amount)} sub={data.total.advances ? `Shops owe ${inr(data.total.gross || 0)}, paid ahead ${inr(data.total.advances)}` : 'Ledger closing balances'} />
          <Metric label="Parties" value={data.total.count.toLocaleString('en-IN')} sub={`${rows.length.toLocaleString('en-IN')} visible`} />
          <Metric label="Average / party" value={inr(average)} sub="Derived from current result" />
          <Metric label="Date basis" value="Closing" sub="Not a fabricated ageing split" />
        </div>
      )}
      <div className="rounded-[var(--r-md)] bg-[var(--warn-bg)] p-3 text-[12px] text-[var(--warn)]">
        Outstanding is the real current closing balance from the dedicated endpoint; this export does not expose a reliable bill-ageing split here.
      </div>
      {loading ? <Skeleton rows={8} /> : error ? <InlineError error={error} onRetry={reload} /> : rows.length === 0 ? <EmptyState title="No outstanding parties" /> : (
        <MCard>
          { }
          {rows.slice(0, 150).map((row, index) => (
            <ShopRow key={`${row.firm}-${row.name}-${index}`} title={row.name} subtitle={`${row.group || 'Unclassified'}${row.firm ? ` · ${row.firm}` : ''}`}
              right={inr(row.amount)} tone="red" phone={row.mobile}
              onClick={() => { if (!openRow('ledger', row.name, { range: null, firm: row.firm })) selectRow(row); }} />
          ))}
        </MCard>
      )}
      <EvidenceSheet row={selected} onClose={() => setSelected(null)} firm={firm} range={range} dim="ledger" />
    </div>
  );
}

function HierarchySurface({ type, fact, firm, range }: { type: HierarchyType; fact: FactKind; firm: string; range: DateRange | null }) {
  const [stack, setStack] = useKeptState<string[]>('tree-stack', []);
  const [query, setQuery] = useKeptState('tree-q', '');
  const [selected, setSelected] = useState<EvidenceRow | null>(null);
  const openRow = useOpenRow();
  const current = stack[stack.length - 1] || null;
  const { data, loading, error, reload } = useAsync(
    () => current
      ? mobileReportingRepo.hierarchyChildren(firm, type, current, fact, range)
      : mobileReportingRepo.hierarchyRoots(firm, type, fact, range),
    [firm, type, fact, range?.from, range?.to, current],
  );
  useRegisterRefresh(reload);

  useEffect(() => { setStack([]); setQuery(''); }, [firm, type, fact, range?.from, range?.to]);

  const needle = query.trim().toLowerCase();
  const groups = (data?.groups || []).filter((row) => !needle || row.name.toLowerCase().includes(needle));
  const leaves = (data?.leaves || []).filter((row) => !needle || row.name.toLowerCase().includes(needle));
  const levelAmount = [...groups, ...leaves].reduce((sum, row) => sum + row.amount, 0);
  const pathLabel = data?.path || (stack.length ? stack.join(' › ') : 'Root groups');
  const leafDim: GroupByDim = type === 'stockGroup' ? 'stockItem' : 'ledger';

  return (
    <div className="space-y-3">
      <div className="flex gap-1 overflow-x-auto rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button onClick={() => setStack([])} className="shrink-0 rounded-lg px-2 py-1 text-[12px] font-semibold text-[var(--accent-text)]">Root</button>
        {stack.map((name, index) => (
          <React.Fragment key={`${name}-${index}`}>
            <span className="self-center text-[var(--text-4)]">›</span>
            <button onClick={() => setStack((items) => items.slice(0, index + 1))}
              className={`max-w-[150px] shrink-0 break-words rounded-lg px-2 py-1 text-[12px] font-semibold ${index === stack.length - 1 ? 'bg-[var(--accent-soft-2)] text-[var(--accent-text)]' : 'text-[var(--text-2)]'}`}>
              {name}
            </button>
          </React.Fragment>
        ))}
      </div>
      <SearchBar value={query} onChange={setQuery} placeholder={`Search this ${type === 'stockGroup' ? 'stock' : 'ledger'} level…`} />
      {data && (
        <div className="grid grid-cols-2 gap-2">
          <Metric label="This level" value={inr(levelAmount)} sub={pathLabel} />
          <Metric label="Nodes" value={(groups.length + leaves.length).toLocaleString('en-IN')} sub={`${groups.length} groups · ${leaves.length} leaves`} />
        </div>
      )}
      <div className="rounded-[var(--r-md)] bg-[var(--info-bg)] p-3 text-[12px] text-[var(--info)]">
        Tap a group to load its real immediate children. There is no fixed depth limit, so 7–8-level Tally trees remain drillable.
      </div>

      {loading ? <Skeleton rows={8} /> : error ? <InlineError error={error} onRetry={reload} /> : groups.length === 0 && leaves.length === 0 ? (
        <EmptyState title="No nodes at this level" sub={needle ? 'Clear the level search to see all nodes.' : undefined} />
      ) : (
        <MCard>
          {groups.map((group) => (
            <ListRow key={`group-${group.name}`} title={group.name}
              subtitle={`${group.childrenCount} child groups · ${group.descendantCount} descendants · ${group.voucherCount} vouchers`}
              right={inr(group.amount)} rightSub={type === 'stockGroup' ? `${group.qty.toLocaleString('en-IN')} qty` : 'Open group'}
              onClick={() => { setStack((items) => [...items, group.name]); setQuery(''); }} />
          ))}
          {leaves.map((leaf) => (
            <ListRow key={`leaf-${leaf.name}`} title={leaf.name} subtitle={`${leaf.voucherCount.toLocaleString('en-IN')} vouchers · leaf`}
              right={inr(leaf.amount)} rightSub={type === 'stockGroup' ? `${leaf.qty.toLocaleString('en-IN')} qty` : undefined}
              onClick={() => openRow(leafDim, leaf.name, { range, fact }) || setSelected({
                name: leaf.name,
                amount: leaf.amount,
                qty: leaf.qty,
                voucherCount: leaf.voucherCount,
                fields: [
                  { label: 'Hierarchy', value: type === 'stockGroup' ? 'Stock group' : 'Ledger group' },
                  { label: 'Path', value: pathLabel },
                  { label: 'Node type', value: type === 'stockGroup' ? 'Stock item' : 'Ledger' },
                ],
              })} />
          ))}
        </MCard>
      )}
      <EvidenceSheet row={selected} onClose={() => setSelected(null)} firm={firm} range={range} fact={fact} dim={leafDim} />
    </div>
  );
}

function SegmentSurface({ segment, firm, range }: { segment: 'avatar' | 'wholesale'; firm: string; range: DateRange | null }) {
  const [selected, setSelected] = useState<EvidenceRow | null>(null);
  const openRow = useOpenRow();
  const { data, loading, error, reload } = useAsync(
    async () => {
      const ask = { firm, range, fact: 'sales' as const, groupBy: 'rootStockGroup' as const, compareWith: 'prev_period' };
      const [all, own] = await Promise.all([reportRepo.grouped(ask), reportRepo.grouped({ ...ask, filters: [{ field: 'rootStockGroup', values: [OWN_BRAND] }] })]);
      return { ...all, own: own.rows || [] };
    },
    [firm, range?.from, range?.to],
  );
  useRegisterRefresh(reload);
  const brand = brandLabel(OWN_BRAND);
  // The server says which goods are our own brand. A group that holds both kinds shows only its other part here.
  const ownOf = new Map((data?.own || []).map((row) => [row.name, row]));
  const rows = segment === 'avatar' ? data?.own || [] : (data?.rows || []).flatMap((row) => {
    const own = ownOf.get(row.name);
    const amount = row.amount - (own?.amount || 0), qty = row.qty - (own?.qty || 0);
    if (!own) return [row];
    return Math.abs(amount) < 0.5 && Math.abs(qty) < 0.005 ? [] : [{ ...row, amount, qty, contribution: row.contribution * (row.amount ? amount / row.amount : 0) }];
  });
  const amount = rows.reduce((sum, row) => sum + row.amount, 0);
  const qty = rows.reduce((sum, row) => sum + row.qty, 0);
  const total = data?.total.amount || 0;
  const share = total ? (amount / total) * 100 : 0;

  return (
    <div className="space-y-3">
      {data && (
        <div className="grid grid-cols-2 gap-2">
          <Metric label={`${segment === 'avatar' ? brand : 'Wholesale'} sales`} value={inr(amount)} sub={dateContext(range)} />
          <Metric label="Sales share" value={`${share.toFixed(1)}%`} sub={`of ${inr(total)} total sales`} />
          <Metric label="Quantity" value={qty.toLocaleString('en-IN')} sub="Item-backed sales quantity" />
          <Metric label="Brands (top groups)" value={rows.length.toLocaleString('en-IN')} sub={segment === 'avatar' ? `Holding ${brand} goods` : `Everything except ${brand}`} />
        </div>
      )}
      <div className="rounded-[var(--r-md)] bg-[var(--info-bg)] p-3 text-[12px] text-[var(--info)]">
        {segment === 'avatar'
          ? `${brand} is the own brand set in Company settings: its stock groups and the items that carry its name.`
          : `Wholesale is everything sold that is not ${brand}.`}
      </div>
      {loading ? <Skeleton rows={6} /> : error ? <InlineError error={error} onRetry={reload} /> : rows.length === 0 ? (
        <EmptyState title={`No ${segment === 'avatar' ? brand : 'wholesale'} sales in this period`} />
      ) : (
        <MCard>
          {rows.map((row, index) => (
            <ListRow key={`${row.name}-${index}`} title={row.name || 'Unclassified root'}
              subtitle={`${row.contribution.toFixed(1)}% of total · ${row.voucherCount.toLocaleString('en-IN')} vouchers`}
              right={inr(row.amount)} rightSub={`${row.qty.toLocaleString('en-IN')} qty`}
              onClick={() => { if (!openRow('rootStockGroup', row.name, { range, fact: 'sales' })) setSelected(evidenceFromGroup(row)); }} />
          ))}
        </MCard>
      )}
      <EvidenceSheet row={selected} onClose={() => setSelected(null)} firm={firm} range={range} fact="sales" dim="rootStockGroup" />
    </div>
  );
}

function OperationalSurface({ config }: { config: { route?: string; title: string; description: string } }) {
  const navigate = useNavigate();
  if (!config.route) {
    return <EmptyState title={`${config.title} report unavailable`} sub="No dedicated real endpoint is currently exposed; no placeholder figures are shown." />;
  }
  return (
    <MCard className="space-y-3 p-4">
      <div>
        <div className="text-[16px] font-bold">{config.title}</div>
        <div className="mt-1 text-[12px] leading-relaxed text-[var(--text-3)]">{config.description}</div>
      </div>
      <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-3 text-[12px] text-[var(--text-3)]">
        This category uses its dedicated operational endpoint and screen so status actions and evidence stay in one source of truth.
      </div>
      <BigButton onClick={() => navigate(config.route!)}>Open {config.title}</BigButton>
    </MCard>
  );
}

function Metric({ label, value, sub, tone = 'ink' }: { label: string; value: React.ReactNode; sub?: string; tone?: 'ink' | 'green' | 'red' }) {
  const valueClass = tone === 'green' ? 'text-[var(--ok)]' : tone === 'red' ? 'text-[var(--bad)]' : 'text-[var(--text)]';
  return (
    <MCard className="min-h-[76px] px-3.5 py-3">
      <div className="text-[12.5px] text-[var(--text-3)]">{label}</div>
      <div className={`mt-1 break-words font-[family-name:var(--f-display)] text-[20px] font-semibold leading-tight tabular-nums ${valueClass}`}>{value}</div>
      {sub && <div className="mt-1 break-words text-[12px] text-[var(--text-3)]">{sub}</div>}
    </MCard>
  );
}

function EvidenceSheet({ row, onClose, firm, range, fact, dim, filters = [] }: {
  row: EvidenceRow | null;
  onClose: () => void;
  firm: string;
  range: DateRange | null;
  fact?: FactKind;
  dim: string;
  filters?: AdvFilter[];
}) {
  const [showVouchers, setShowVouchers] = useState(false);
  useEffect(() => { setShowVouchers(false); }, [row?.name, row?.drillValue]);
  return (
    <BottomSheet open={!!row} onClose={onClose} title={row?.name || 'Report evidence'}
      footer={row ? <BigButton tone="ghost" onClick={() => setShowVouchers((open) => !open)}>{showVouchers ? 'Hide voucher evidence' : 'Drill into voucher evidence'}</BigButton> : undefined}>
      {row && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <EvidenceValue label="Amount" value={inr(row.amount)} />
            {row.voucherCount !== undefined && <EvidenceValue label="Vouchers" value={row.voucherCount.toLocaleString('en-IN')} />}
            {row.qty !== undefined && <EvidenceValue label="Quantity" value={row.qty.toLocaleString('en-IN')} />}
            {row.contribution !== undefined && <EvidenceValue label="Contribution" value={`${row.contribution.toFixed(1)}%`} />}
            {row.previous !== undefined && <EvidenceValue label="Previous" value={inr(row.previous)} />}
            {row.growth !== undefined && <EvidenceValue label="Growth" value={growthLabel(row.growth)} />}
          </div>
          {row.fields && row.fields.length > 0 && (
            <MCard>
              {row.fields.map((field) => (
                <div key={field.label} className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-3 py-2.5 text-[12px] last:border-0">
                  <span className="text-[var(--text-3)]">{field.label}</span>
                  <span className="max-w-[65%] break-words text-right font-semibold">{field.value}</span>
                </div>
              ))}
            </MCard>
          )}
          {showVouchers && <VoucherEvidence firm={firm} range={range} fact={fact} dim={dim} value={row.drillValue ?? row.name} filters={filters} />}
        </div>
      )}
    </BottomSheet>
  );
}

function EvidenceValue({ label, value }: { label: string; value: React.ReactNode }) {
  return <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-3"><div className="text-[11.5px] font-semibold text-[var(--text-3)]">{label}</div><div className="mt-0.5 text-[14px] font-bold">{value}</div></div>;
}

function VoucherEvidence({ firm, range, fact, dim, value, filters = [] }: { firm: string; range: DateRange | null; fact?: FactKind; dim: string; value: string; filters?: AdvFilter[] }) {
  const { data, loading, error, reload } = useAsync(
    () => reportRepo.vouchers({ firm, range, fact, dim, value, filters }),
    [firm, range?.from, range?.to, fact, dim, value, JSON.stringify(filters)],
  );
  if (loading) return <Skeleton rows={4} />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  const rows: VoucherListRow[] = data?.rows || [];
  if (rows.length === 0) return <EmptyState title="No voucher rows returned" sub="The selected aggregate has no voucher-level evidence for this drill dimension." />;
  return (
    <div>
      <div className="mb-2 text-[12px] font-semibold text-[var(--text-3)]">Voucher evidence · {rows.length.toLocaleString('en-IN')}</div>
      <MCard>
        {rows.slice(0, 30).map((voucher) => (
          <div key={`${voucher.firm}-${voucher.voucherId}`} className="border-b border-[var(--border)] px-3 py-2.5 last:border-0">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold">{voucher.voucherNo || '(no number)'}</div>
                <div className="break-words text-[12px] text-[var(--text-3)]">{voucher.party || voucher.voucherType} · {ymdToDisplay(voucher.date)} · {voucher.firm}</div>
              </div>
              <div className="shrink-0 text-[13px] font-bold">{inr(voucher.amount)}</div>
            </div>
            {voucher.narration && <div className="mt-1 line-clamp-2 text-[12px] text-[var(--text-3)]">{voucher.narration}</div>}
          </div>
        ))}
      </MCard>
      {rows.length > 30 && <div className="pt-2 text-center text-[12px] text-[var(--text-3)]">Showing first 30 voucher rows</div>}
    </div>
  );
}
