import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { ledgerService } from '../../services';
import { PageHeader } from '../../components/filters/Filters';
import { DataTable } from '../../components/tables/DataTable';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { DrilldownDrawer, DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { inrDrCr, inrExact, ymdToShort } from '../../utils/format';
import { IconSearch } from '../../components/ui/Icons';
import type { AdvFilter } from '../../types';
import { narrationColumn } from '../../components/records/Narration';

export default function LedgerReportPage() {
  const { firm, range } = useApp();
  const [sp, setSp] = useSearchParams();
  const deepLinkedLedger = sp.get('ledger') || '';
  const [query, setQuery] = useState(deepLinkedLedger);
  const [ledger, setLedger] = useState<string>(deepLinkedLedger);
  const [options, setOptions] = useState<{ name: string; group: string }[]>([]);
  const [drill, setDrill] = useState<DrillRequest | null>(null);

  const pick = (name: string) => { setLedger(name); setQuery(name); setOptions([]); setSp((q) => { const n = new URLSearchParams(q); n.set('ledger', name); for (const k of ['product', 'brand', 'vtype']) n.delete(k); return n; }); };

  useEffect(() => { if (deepLinkedLedger) { setLedger(deepLinkedLedger); setQuery(deepLinkedLedger); } }, [deepLinkedLedger]);
  useEffect(() => {
    if (query.length < 2 || query === ledger) { setOptions([]); return; }
    const timer = setTimeout(() => { ledgerService.search(firm, query).then((result) => setOptions(result.rows || [])); }, 250);
    return () => clearTimeout(timer);
  }, [query, firm, ledger]);

  return <div className="space-y-4">
    <PageHeader title="Ledger Statement" subtitle="Select a ledger, then filter its own vouchers by product, brand, voucher type and date." />
    <div className="card p-4">
      <p className="label mb-1">Select a ledger</p>
      <div className="relative max-w-xl">
        <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-4)]" width={16} height={16} />
        <input className="input w-full pl-8" placeholder="Type at least 2 letters of a ledger name..." value={query} onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && options[0]) pick(options[0].name); }} />
        {options.length > 0 && <div className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-pop">
          {options.map((option) => <button key={option.name} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-[var(--surface-3)]" onClick={() => pick(option.name)}><span>{option.name}</span><span className="text-xs text-[var(--text-4)]">{option.group}</span></button>)}
        </div>}
      </div>
    </div>
    {!ledger ? <EmptyState title="No ledger selected" message="Search and pick a ledger to view its statement." /> : <Statement firm={firm} ledger={ledger} range={range} onDrill={setDrill} />}
    <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
  </div>;
}

function Statement({ firm, ledger, range, onDrill }: any) {
  // The filters live in the address, so a refresh keeps them. Picking another ledger drops them.
  const [sp, setSp] = useSearchParams();
  const product = sp.get('product') || ''; const brand = sp.get('brand') || ''; const voucherType = sp.get('vtype') || '';
  const setAll = (next: Record<string, string>) => setSp((q) => { const n = new URLSearchParams(q); for (const [k, v] of Object.entries(next)) if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const setProduct = (v: string) => setAll({ product: v }); const setBrand = (v: string) => setAll({ brand: v }); const setVoucherType = (v: string) => setAll({ vtype: v });
  const filters = useMemo<AdvFilter[]>(() => [
    ...(product ? [{ field: 'stockItem' as const, values: [product] }] : []),
    ...(brand ? [{ field: 'rootStockGroup' as const, values: [brand] }] : []),
    ...(voucherType ? [{ field: 'voucherType' as const, values: [voucherType] }] : []),
  ], [product, brand, voucherType]);
  const { data, loading, error, reload } = useAsync(() => ledgerService.statement(firm, ledger, range, filters), [firm, ledger, range, filters]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const manyFirms = new Set(data.lines.map((l: any) => l.firm)).size > 1;
  const cents = (n: number) => Math.round(n * 100) / 100;
  const drOrCr = (n: number) => (Math.abs(n) < 0.005 ? '' : n < 0 ? 'Dr' : 'Cr');
  const line = (what: string, n: number, more: object = {}) => ({ voucherType: what, balance: Math.abs(n), side: drOrCr(n), __bold: true, ...more });
  const shownDebit = data.filtered ? data.filteredDebit : data.totalDebit; const shownCredit = data.filtered ? data.filteredCredit : data.totalCredit;
  const choices = data.filterChoices || { products: [], brands: [], voucherTypes: [] };
  return <>
    <div className="card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold">Voucher filters for {ledger}</p><p className="text-xs text-[var(--text-3)]">These dropdowns narrow this ledger's own Tally vouchers. The dates come from the top bar.</p></div>{filters.length > 0 && <button className="btn-outline text-xs" onClick={() => { setProduct(''); setBrand(''); setVoucherType(''); }}>Clear filters</button>}</div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <FilterSelect label="Product" value={product} values={choices.products} onChange={setProduct} placeholder="All products" />
        <FilterSelect label="Brand / root stock group" value={brand} values={choices.brands} onChange={setBrand} placeholder="All brands" />
        <FilterSelect label="Voucher type" value={voucherType} values={choices.voucherTypes} onChange={setVoucherType} placeholder="All voucher types" />
      </div>
    </div>
    {data.filtered && <div className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2 text-sm text-[var(--accent-text)]">Showing {data.lines.length} voucher(s) that match the selected product / brand / type. Running balance remains the real full-ledger balance at each voucher date.</div>}
    { }
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label="Opening Balance" value={inrDrCr(data.opening)} />
      <Stat label={data.filtered ? 'Filtered Debit' : 'Total Debit'} value={inrExact(data.filtered ? data.filteredDebit : data.totalDebit)} />
      <Stat label={data.filtered ? 'Filtered Credit' : 'Total Credit'} value={inrExact(data.filtered ? data.filteredCredit : data.totalCredit)} />
      <Stat label="Closing Balance" value={inrDrCr(data.closing)} strong />
    </div>
    {data.isParty && <p className="-mt-2 text-xs text-[var(--text-3)]">Dr: the party owes us. Cr: we owe the party (or it paid ahead).</p>}
    <DataTable exportName={'Ledger statement ' + ledger} exportFilter={[product, brand, voucherType].filter(Boolean).join(', ')}
      exportExtra={{ before: [line('Opening balance', data.opening)], after: [{ voucherType: data.filtered ? 'Total of the vouchers shown' : 'Total', debit: shownDebit, credit: shownCredit, __bold: true }, ...(data.filtered ? [{ voucherType: 'Other vouchers in these dates, not shown here', debit: cents(data.totalDebit - shownDebit), credit: cents(data.totalCredit - shownCredit), __bold: true }] : []), line('Closing balance', data.closing)] }}
      compareLabel={'Ledger Statement - ' + ledger} rows={data.lines} onRowClick={(row: any) => onDrill({ title: row.voucherType + ' ' + row.voucherNo, voucher: { firm: row.firm, id: row.voucherId } })}
      columns={[
        { key: 'date', header: 'Date', render: (row: any) => ymdToShort(row.date), width: 100 },
        { key: 'voucherType', header: 'Voucher Type' },
        { key: 'voucherNo', header: 'Number', width: 110 },
        ...(manyFirms ? [{ key: 'firm', header: 'Firm' }] : []),
        narrationColumn,
        { key: 'products', header: 'Products', csv: (row: any) => (row.products || []).join(', '), render: (row: any) => <span className="block max-w-[280px] break-words" title={(row.products || []).join(', ')}>{(row.products || []).join(', ') || '—'}</span> },
        { key: 'brands', header: 'Brand', csv: (row: any) => (row.brands || []).join(', '), render: (row: any) => (row.brands || []).join(', ') || '—' },
        { key: 'debit', header: 'Debit', align: 'right', render: (row: any) => row.debit ? <span className="text-[var(--ok)]">{inrExact(row.debit)}</span> : '—' },
        { key: 'credit', header: 'Credit', align: 'right', render: (row: any) => row.credit ? <span className="text-[var(--bad)]">{inrExact(row.credit)}</span> : '—' },
        { key: 'balance', header: 'Running Balance', align: 'right', csv: (row: any) => Math.abs(row.balance), render: (row: any) => <span className="whitespace-nowrap font-medium">{inrDrCr(row.balance)}</span> },
        { key: 'side', header: 'Dr/Cr', exportOnly: true, csv: (row: any) => drOrCr(row.balance) },
      ]} />
  </>;
}

function FilterSelect({ label, value, values, onChange, placeholder }: { label: string; value: string; values: string[]; onChange: (value: string) => void; placeholder: string }) {
  return <label className="block text-xs font-medium text-[var(--text-2)]">{label}<select className="input mt-1 w-full" value={value} onChange={(event) => onChange(event.target.value)}><option value="">{placeholder}</option>{values.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>;
}
function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) { return <div className="card p-4"><p className="label">{label}</p><p className={'mt-1 text-lg font-bold ' + (strong ? 'text-[var(--accent-text)]' : 'text-[var(--text)]')}>{value}</p></div>; }
