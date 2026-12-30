import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { reportService } from '../../services';
import { Loading, ErrorState, EmptyState, WarningBanner, DataUnavailable } from '../common/States';
import { DataTable } from '../tables/DataTable';
import { SubGroupRows } from './SubGroupRows';
import { ChartCard, BarSeries } from '../charts/Charts';
import { GroupBySelect, ValueModeSelect, SearchBox, GROUP_BY_OPTIONS, FIELD_LABELS } from '../filters/Filters';
import { useAdvancedFilters, AdvancedFilterBuilder, AdvancedFiltersButton, FilterChips } from '../filters/AdvancedFilters';
import { DrilldownDrawer, DrillRequest } from '../drilldown/DrilldownDrawer';
import { ComparativePanel } from './ComparativePanel';
import { inr, inrExact, isRegister, numFmt, pct } from '../../utils/format';
import { IconSpark, IconArrow } from '../ui/Icons';
import { searched } from '../../utils/downloadName';
import { withoutBooksNote } from '../../app/booksLoading';
import type { AdvFilter, FilterField, FactKind, GroupByDim, ValueMode, GroupedReport } from '../../types';

interface Props {
  fact: FactKind;
  defaultGroupBy?: GroupByDim;
  groupByOptions?: { value: GroupByDim; label: string }[];
  initialSearch?: string;
  enableComparative?: boolean;
  title?: string;
}

const FACT_WORDS: Partial<Record<FactKind, string>> = { sales: 'Sales', purchase: 'Purchases', receipt: 'Receipts', payment: 'Payments', expense: 'Expenses', creditNote: 'Credit notes', debitNote: 'Debit notes', all: 'All vouchers' };
type AmountMode = 'gross' | 'netOfReturns' | 'movementAnalysis';
const MODE_LABELS: Record<AmountMode, string> = { gross: 'Gross Sales', netOfReturns: 'Net of Returns', movementAnalysis: 'Movement Analysis' };
const filtersFrom = (params: URLSearchParams): AdvFilter[] => {
  const by = new Map<string, string[]>();
  for (const f of params.getAll('f')) {
    const at = f.indexOf('|'); const field = f.slice(0, at); const value = f.slice(at + 1);
    if (at > 0 && value && Object.keys(FIELD_LABELS).includes(field)) by.set(field, [...(by.get(field) || []), value]);
  }
  return [...by].map(([field, values]) => ({ field: field as FilterField, values }));
};
const TIME_DIMS = new Set(['month', 'date', 'quarter', 'fy']);
const LEDGER_GROUP_DIMS = new Set(['ledgerGroup', 'directLedgerGroup', 'parentLedgerGroup', 'rootLedgerGroup', 'salesmen']);
const STOCK_GROUP_DIMS = new Set(['stockGroup', 'directStockGroup', 'parentStockGroup', 'rootStockGroup']);
const MODE_TITLES: Record<AmountMode, string> = {
  gross: 'Sales vouchers only — Credit Notes are not subtracted.',
  netOfReturns: 'Sales minus Credit Notes, signed explicitly by voucher class line-by-line.',
  movementAnalysis: "Computed the same way as Net of Returns (Sales minus Credit Notes) — that is our most accurate signed-movement figure from the synced data. Tally's own Movement Analysis report can still differ for a specific retailer; use Retailer Reconciliation to check one line-by-line against Tally.",
};

export function ReportView({ fact, defaultGroupBy = 'ledger', initialSearch = '', groupByOptions = GROUP_BY_OPTIONS, enableComparative = true }: Props) {
  const { firm, range } = useApp();
  const [params, setParams] = useSearchParams();
  const asked = params.get('by');
  const groupBy = groupByOptions.find((o) => o.value === asked)?.value ?? defaultGroupBy;
  const setGroupBy = (v: GroupByDim) => setParams((p) => { const n = new URLSearchParams(p); if (v === defaultGroupBy) n.delete('by'); else n.set('by', v); return n; }, { replace: true });
  const [valueMode, setValueMode] = useState<ValueMode>('amount');
  const [search, setSearch] = useState(() => params.get('q') ?? initialSearch);
  const [showComparative, setShowComparative] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  // Every choice is kept in the address, so a refresh or a sent link shows the same report.
  const putInAddress = useCallback((change: (p: URLSearchParams) => void) => {
    const p = new URLSearchParams(window.location.search);
    const was = p.toString();
    change(p);
    if (p.toString() !== was) setParams(p, { replace: true, state: window.history.state?.usr });
  }, [setParams]);
  const withGst = params.get('gst') === '1';
  const setWithGst = (on: boolean) => putInAddress((p) => { if (on) p.set('gst', '1'); else p.delete('gst'); });
  const askedMode = params.get('mode') || '';
  const amountMode: AmountMode = Object.keys(MODE_LABELS).includes(askedMode) ? askedMode as AmountMode : 'movementAnalysis';
  const setAmountMode = (m: AmountMode) => putInAddress((p) => { if (m === 'movementAnalysis') p.delete('mode'); else p.set('mode', m); });
  const fc = useAdvancedFilters(filtersFrom(params));
  const { filters } = fc;
  useEffect(() => {
    putInAddress((p) => { p.delete('f'); for (const f of filters) for (const v of f.values) p.append('f', `${f.field}|${v}`); });
  }, [filters, putInAddress]);

  const effectiveFact: FactKind = fact === 'sales' ? (amountMode === 'gross' ? 'salesGross' : 'salesNet') : fact === 'purchase' && withGst ? 'purchaseGross' : fact;
  const amountLabel = fact === 'sales' ? MODE_LABELS[amountMode] : fact === 'purchase' ? (withGst ? 'With GST' : 'Before GST') : 'Amount';
  const mixedTypes = (fact as string) === 'all';

  const { data, loading, error, reload } = useAsync<GroupedReport>(
    () => reportService.grouped({ firm, range, fact: effectiveFact, groupBy, valueMode, search, filters }),
    [firm, range, effectiveFact, groupBy, valueMode, search, filters],
  );

  const expandHierType = LEDGER_GROUP_DIMS.has(groupBy) ? 'ledgerGroup' : STOCK_GROUP_DIMS.has(groupBy) ? 'stockGroup' : null;

  // The search words and the open panel are kept in the address: Back closes the panel, F5 keeps both, and the link can be sent.
  const searchNow = useRef(search);
  searchNow.current = search;
  const writeSearch = useCallback(() => {
    const p = new URLSearchParams(window.location.search);
    const q = searchNow.current.trim();
    if ((p.get('q') || '') === q) return;
    if (q) p.set('q', q); else p.delete('q');
    setParams(p, { replace: true, state: window.history.state?.usr });
  }, [setParams]);
  const firstSearch = useRef(search);
  useEffect(() => {
    if (firstSearch.current === search) return;
    firstSearch.current = search;
    const t = window.setTimeout(writeSearch, 400);
    return () => window.clearTimeout(t);
  }, [search, writeSearch]);

  const openDrill = (name: string, dim?: string) => {
    writeSearch();
    const p = new URLSearchParams(window.location.search);
    p.set('open', name);
    if (dim) p.set('od', dim); else p.delete('od');
    setParams(p, { state: { ...(window.history.state?.usr || {}), panel: true } });
  };
  const openName = params.get('open');
  const openDim = params.get('od');
  const drill = useMemo<DrillRequest | null>(() => {
    if (!openName) return null;
    const word = openDim === 'stockItem' ? 'Item' : openDim ? 'Shop' : groupByOptions.find((o) => o.value === groupBy)?.label || 'Row';
    return { title: `${word}: ${openName}`, fact: effectiveFact, dim: openDim || groupBy, value: openName, filters };
  }, [openName, openDim, effectiveFact, groupBy, filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeDrill = useCallback(() => {
    if ((location.state as { panel?: boolean } | null)?.panel) { navigate(-1); return; }
    const p = new URLSearchParams(window.location.search);
    p.delete('open'); p.delete('od');
    setParams(p, { replace: true });
  }, [location.state, navigate, setParams]);

  const qtyMode = valueMode === 'quantity';
  const money = isRegister(fact) ? inrExact : inr;
  const isCatchAll = (name: string) => groupBy === 'salesmen' && /^sundry debtors$/i.test(String(name).trim());
  const size = (r: { qty: number; amount: number }) => (qtyMode ? r.qty : r.amount);
  // Names with nothing in these dates are left out; an empty month between two others stays.
  const hasSome = (r: GroupedReport['rows'][number]) => !!r.amount || !!r.qty || !!r.voucherCount;
  const anything = !!data?.rows.some(hasSome);
  const shownRows = (data?.rows || []).filter((r) => hasSome(r) || (anything && TIME_DIMS.has(groupBy)));
  const exportFilter = [searched(search), ...filters.map((f) => `${FIELD_LABELS[f.field] || f.field}: ${f.values.join(' or ')}`)].filter(Boolean).join(', ');
  const topRow = shownRows.filter((r) => !isCatchAll(r.name)).reduce<GroupedReport['rows'][number] | null>((best, r) => (!best || size(r) > size(best) ? r : best), null);

  return (
    <div className="space-y-4">
      { }
      <div className="flex flex-wrap items-center gap-2 rounded-[var(--r-lg)] border p-2"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
        <SearchBox value={search} onChange={setSearch} placeholder={`Search ${data?.groupByLabel || ''}…`} />
        <GroupBySelect value={groupBy} onChange={setGroupBy} options={groupByOptions} />
        <ValueModeSelect value={valueMode} onChange={setValueMode} />
        {fact === 'sales' && (
          <div className="inline-flex rounded-[var(--r-md)] border p-0.5 text-[length:var(--t-sm)]"
            style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
            {(['gross', 'netOfReturns', 'movementAnalysis'] as AmountMode[]).map((m) => (
              <button key={m} type="button" title={MODE_TITLES[m]}
                className="rounded-[var(--r-sm)] px-2.5 py-1 font-semibold transition-colors max-md:min-h-[44px]"
                style={amountMode === m ? { background: 'var(--accent)', color: 'var(--on-accent)' } : { color: 'var(--text-3)' }}
                onClick={() => setAmountMode(m)}>
                {MODE_LABELS[m]}
              </button>
            ))}
          </div>
        )}
        {fact === 'purchase' && (
          <div className="inline-flex rounded-[var(--r-md)] border p-0.5 text-[length:var(--t-sm)]"
            style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
            {[false, true].map((g) => (
              <button key={String(g)} type="button" aria-pressed={withGst === g}
                title={g ? 'The full bill amount, with GST. This is what you owe the supplier.' : 'The value of the goods before GST. The same figure as Purchases in Profit and loss.'}
                className="rounded-[var(--r-sm)] px-2.5 py-1 font-semibold transition-colors max-md:min-h-[44px]"
                style={withGst === g ? { background: 'var(--accent)', color: 'var(--on-accent)' } : { color: 'var(--text-3)' }}
                onClick={() => setWithGst(g)}>
                {g ? 'With GST' : 'Before GST'}
              </button>
            ))}
          </div>
        )}
        <span className="flex-1" />
        <AdvancedFiltersButton ctrl={fc} />
        {enableComparative && (
          <button className={`btn-outline max-md:min-h-[44px] ${showComparative ? 'border-violet-300 text-violet-600' : ''}`} onClick={() => setShowComparative((s) => !s)}>
            <IconSpark width={15} height={15} /> Compare
          </button>
        )}
        { }
      </div>

      {fc.filters.length > 0 && (
        <div className="px-1"><FilterChips ctrl={fc} /></div>
      )}

      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}

      {data && !loading && !error && (
        <>
          {data.unavailable
            ? <DataUnavailable message={data.warnings?.[0] || 'This grouping is not available.'} />
            : !anything
              ? <><WarningBanner warnings={withoutBooksNote(data.warnings)} /><EmptyState title={exportFilter ? 'Nothing found' : `No ${(FACT_WORDS[fact] || 'entries').toLowerCase()} in these dates`} message={exportFilter ? 'Nothing in these dates fits the search or the filters.' : 'Choose other dates at the top.'} /></>
            : (
              <>
                <WarningBanner warnings={withoutBooksNote(data.warnings)} />

                { }
                { }
                <div className="grid grid-cols-2 divide-x divide-y divide-[var(--border-soft)] overflow-hidden rounded-[var(--r-lg)] border sm:grid-cols-4 sm:divide-y-0"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
                  {mixedTypes
                    ? <SummaryStat strong label="Total" value="Not added up" sub="sales, purchases, receipts and payments are different money" />
                    : <SummaryStat strong label={qtyMode ? 'Total Quantity' : `Total · ${amountLabel}`} value={qtyMode ? numFmt(data.total.qty) : money(data.total.amount)} />}
                  <SummaryStat label={data.groupByLabel} value={shownRows.length.toLocaleString('en-IN')} sub="rows in view" />
                  {topRow
                    ? <SummaryStat label={`Top ${data.groupByLabel}`} value={topRow.name} title={String(topRow.name)} sub={mixedTypes ? money(topRow.amount) : `${money(topRow.amount)} · ${pct(topRow.contribution)}`} />
                    : <SummaryStat label="Top" value="—" />}
                  <SummaryStat label="Vouchers" value={data.total.voucherCount?.toLocaleString('en-IN') || '—'} />
                </div>
                {!!data.ownFirms?.lines && (
                  <p className="text-[length:var(--t-sm)] text-[var(--text-3)]">
                    Not counted: {inr(data.ownFirms.amount)} of bills between your own firms ({data.ownFirms.parties.slice(0, 3).map((p) => p.party).join(', ')}). They only move stock from one firm to the other; they are not {fact === 'purchase' ? 'purchases from a supplier' : 'sales'}.{fact === 'sales' ? ' Sales are before GST, from the bills’ stock lines, on every screen.' : ''}
                  </p>
                )}
                {!!data.otherMoney?.count && (
                  <p className="text-[length:var(--t-sm)] text-[var(--text-3)]">
                    Counted: money from shops only. {data.otherMoney.label}: {inr(data.otherMoney.amount)} ({data.otherMoney.count.toLocaleString('en-IN')} receipts: staff cash handed over, bank moves, supplier refunds{data.otherMoney.ownFirm ? `, ${inr(data.otherMoney.ownFirm)} from our other firm` : ''}), shown apart.
                  </p>
                )}

                { }
                <div className={`grid gap-4 ${shownRows.length > 0 ? 'xl:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]' : ''}`}>
                  <div className="min-w-0">
                    <DataTable
                      exportName={`${effectiveFact}-by-${groupBy}`}
                      exportTitle={`${FACT_WORDS[fact] || 'Report'}${fact === 'sales' || fact === 'purchase' ? ` (${amountLabel}${fact === 'sales' ? ', before GST' : ''})` : ''} by ${data.groupByLabel}`}
                      exportFilter={exportFilter}
                      compareLabel={`${fact === 'sales' ? MODE_LABELS[amountMode] : FACT_WORDS[fact] || 'Report'} by ${data.groupByLabel}`}
                      onRowClick={(r: any) => openDrill(r.name)}
                      renderExpansion={expandHierType ? (r: any) => (
                        <SubGroupRows firm={firm} range={range} fact={effectiveFact} filters={filters} group={r.name} parentAmount={r.amount}
                          kind={expandHierType === 'stockGroup' ? 'stock' : 'ledger'} showQty={data.itemMode}
                          exclude={data.rows.map((x) => String(x.name))}
                          onOpenShop={(name) => openDrill(name, expandHierType === 'stockGroup' ? 'stockItem' : 'ledger')} />
                      ) : undefined}
                      rows={shownRows}
                      initialSort={[{ id: qtyMode ? 'qty' : 'amount', desc: true }]}
                      totalRow={{
                        name: 'TOTAL',
                        amount: mixedTypes ? '—' : money(data.total.amount),
                        qty: qtyMode && !mixedTypes ? numFmt(data.total.qty) : '',
                        voucherCount: data.total.voucherCount?.toLocaleString('en-IN'),
                        contribution: mixedTypes ? '' : '100%',
                      }}
                      columns={[
                        { key: 'name', header: data.groupByLabel, render: (r: any) => isCatchAll(r.name) ? <span>{r.name}<span className="ml-1.5 text-[length:var(--t-tiny)] text-[var(--text-4)]">shops with no salesman group</span></span> : <span className="font-medium">{r.name}</span> },
                        { key: 'amount', header: fact === 'purchase' ? `Amount (${amountLabel.toLowerCase().replace('gst', 'GST')})` : 'Amount', align: 'right', render: (r: any) => <span className="whitespace-nowrap font-medium">{money(r.amount)}</span> },
                        ...(data.itemMode ? [{ key: 'qty', header: 'Quantity', align: 'right' as const, render: (r: any) => numFmt(r.qty) }] : []),
                        ...(mixedTypes ? [] : [{ key: 'contribution', header: 'Contri %', align: 'right' as const, render: (r: any) => <ContribBar pct={r.contribution} /> }]),
                        { key: 'voucherCount', header: 'Vouchers', align: 'right', render: (r: any) => numFmt(r.voucherCount, 0) },
                        { key: 'drill', header: '', width: 36, sortable: false, render: () => <IconArrow className="text-[var(--text-4)]" width={15} height={15} /> },
                      ]}
                    />
                  </div>
                  { }
                  {shownRows.length > 0 && (
                    <div className="min-w-0">
                      <ChartCard title={`Top ${data.groupByLabel} by ${qtyMode ? 'Quantity' : 'Amount'}`} height={360}>
                        <BarSeries data={data.chart} horizontal mono onClick={(name: string) => openDrill(name)} />
                      </ChartCard>
                    </div>
                  )}
                </div>

                {showComparative && enableComparative && <ComparativePanel fact={effectiveFact} groupBy={groupBy} filters={filters} />}
              </>
            )}
        </>
      )}

      <AdvancedFilterBuilder ctrl={fc} />
      <DrilldownDrawer request={drill} onClose={closeDrill} />
    </div>
  );
}

function SummaryStat({ label, value, sub, title, strong }: { label: string; value: React.ReactNode; sub?: string; title?: string; strong?: boolean }) {
  return (
    <div className="min-w-0 p-3.5">
      <div className="text-[length:var(--t-micro)] font-semibold uppercase tracking-[0.1em]" style={{ color: 'var(--text-4)' }}>{label}</div>
      <div title={title} className={`mt-1 break-words tabular-nums ${strong ? `${String(value).length > 11 ? 'text-[length:var(--t-lg)] 2xl:text-[length:var(--t-2xl)]' : 'text-[length:var(--t-2xl)]'} font-bold` : 'text-[length:var(--t-md)] font-semibold'}`}
        style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{value}</div>
      {sub && <div className="mt-0.5 break-words text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{sub}</div>}
    </div>
  );
}

function ContribBar({ pct: p }: { pct: number }) {
  return (
    <span className="inline-flex items-center justify-end gap-2">
      <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-[var(--surface-3)] sm:inline-block">
        <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.min(100, p)}%` }} />
      </span>
      <span className="tabular-nums text-[var(--text-2)]">{pct(p)}</span>
    </span>
  );
}
