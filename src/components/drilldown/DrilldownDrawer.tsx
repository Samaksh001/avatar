import { BillDetails } from '../records/BillDetails';
import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { reportService } from '../../services';
import { Loading, ErrorState } from '../common/States';
import { DataTable } from '../tables/DataTable';
import { IconClose, IconArrow } from '../ui/Icons';
import { inr, inrExact, inrFull, ymdToShort } from '../../utils/format';
import { exportXlsx } from '../../utils/xlsxExport';
import { exportCsv } from '../export/csv';
import { downloadLabel, firmLabel, periodLabel, plainWords, searched } from '../../utils/downloadName';
import type { VoucherListRow, VoucherDetail, FactKind, AdvFilter, FilterOption, FilterField, GroupByDim, GroupRow } from '../../types';
import { KindTotals } from '../report/KindTotals';
import { narrationColumn } from '../records/Narration';

export interface DrillRequest {
  title: string;
  fact?: FactKind;
  /** Stock: sales (out) and purchases (in) are shown apart, never added together. */
  inOut?: boolean;
  dim?: string;
  value?: string;
  filters?: AdvFilter[];
  voucher?: { firm: string; id: number };
}

export function DrilldownDrawer({ request, onClose }: { request: DrillRequest | null; onClose: () => void }) {
  const [voucherId, setVoucherId] = useState<{ firm: string; id: number } | null>(null);
  useEffect(() => { setVoucherId(null); }, [request]);
  useEffect(() => {
    if (!request) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [request, onClose]);
  if (!request) return null;
  const open = request.voucher || voucherId;
  return <div className="fixed inset-0 z-50 flex justify-end">
    <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
    <div className="relative flex h-full w-full max-w-2xl flex-col bg-[var(--surface)] shadow-pop">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
        <div><p className="label">{request.voucher ? 'Voucher' : 'Drilldown'}</p><h3 className="font-semibold text-[var(--text)]">{request.title}</h3></div>
        <button className="btn-outline flex items-center gap-1.5 text-sm" onClick={onClose} aria-label="Close drilldown" title="Close (Esc)"><IconClose width={14} height={14} /> Close</button>
      </div>
      <div className="flex-1 overflow-y-auto p-5">{open ? <VoucherDetailView firm={open.firm} id={open.id} filters={request.filters} onBack={request.voucher ? undefined : () => setVoucherId(null)} /> : <Breakdown request={request} onPick={(firm, id) => setVoucherId({ firm, id })} />}</div>
    </div>
  </div>;
}

const BREAKDOWNS: { dim: GroupByDim & FilterField; label: string }[] = [
  { dim: 'salesmen', label: 'Salesman' },
  { dim: 'ledger', label: 'Party' },
  { dim: 'stockItem', label: 'Product' },
  { dim: 'rootStockGroup', label: 'Brand' },
  { dim: 'parentStockGroup', label: 'Product group' },
];
const NO_PRODUCTS = new Set<string>(['receipt', 'payment', 'expense']);
const breakdownsFor = (fact?: FactKind) => BREAKDOWNS.filter((b) => (NO_PRODUCTS.has(String(fact)) ? b.dim === 'ledger' || (b.dim === 'salesmen' && fact === 'receipt') : !(b.dim === 'salesmen' && /^purchase/.test(String(fact)))));
const FILTERABLE = new Set<string>(['ledger', 'directLedgerGroup', 'parentLedgerGroup', 'salesmen', 'rootLedgerGroup', 'ledgerGroupPath', 'stockItem', 'directStockGroup', 'parentStockGroup', 'rootStockGroup', 'stockGroupPath', 'stockCategory', 'voucherType', 'voucherNumber', 'firm']);
type Step = { dim: FilterField; value: string; label: string };

function Breakdown({ request, onPick }: { request: DrillRequest; onPick: (firm: string, id: number) => void }) {
  const { firm, range } = useApp();
  const [trail, setTrail] = useState<Step[]>([]);
  const [by, setBy] = useState<string>('auto');
  const [side, setSide] = useState<'sales' | 'purchase'>('sales');
  useEffect(() => { setTrail([]); setBy('auto'); setSide('sales'); }, [request.title, request.dim, request.value]);
  const fact: FactKind = request.inOut ? side : request.fact || 'sales';
  const baseFilterable = !!(request.dim && request.value && FILTERABLE.has(request.dim));
  const used = new Set<string>([...(baseFilterable ? [request.dim as string] : []), ...trail.map((t) => t.dim)]);
  const partyLike = /ledger/i.test(String(request.dim || ''));
  const list = breakdownsFor(request.inOut ? side : request.fact);
  const ordered = partyLike ? [...list.filter((b) => b.dim !== 'salesmen' && b.dim !== 'ledger'), ...list.filter((b) => b.dim === 'salesmen')] : list;
  const options = baseFilterable ? ordered.filter((b) => !used.has(b.dim)) : [];
  const filters = useMemo<AdvFilter[]>(() => [
    ...(request.filters || []),
    ...(baseFilterable ? [{ field: request.dim as FilterField, values: [request.value as string] }] : []),
    ...trail.map((t) => ({ field: t.dim, values: [t.value] })),
  ], [request.filters, request.dim, request.value, baseFilterable, trail]);
  const active = options.find((o) => o.dim === by) || (by === 'auto' ? options[0] : undefined);
  const current = active ? active.dim : 'vouchers';
  const tab = (key: string, label: string) => (
    <button key={key} type="button" onClick={() => setBy(key)}
      className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${current === key ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)] hover:border-[var(--accent)]'}`}>{label}</button>
  );
  const open = (value: string) => {
    if (!active) return;
    const next = [...trail, { dim: active.dim, value, label: `${active.label}: ${value}` }];
    const nextUsed = new Set([...used, active.dim]);
    setTrail(next);
    setBy(list.find((b) => !nextUsed.has(b.dim))?.dim || 'vouchers');
  };
  return <>
    {trail.length > 0 && (
      <div className="mb-3 flex flex-wrap items-center gap-1 text-xs">
        <button type="button" className="font-semibold text-[var(--accent-text)] hover:underline" onClick={() => { setTrail([]); setBy('auto'); }}>{request.title}</button>
        {trail.map((t, i) => (
          <React.Fragment key={i}>
            <span className="text-[var(--text-4)]">›</span>
            <button type="button" className={`font-semibold ${i === trail.length - 1 ? 'text-[var(--text)]' : 'text-[var(--accent-text)] hover:underline'}`} onClick={() => setTrail(trail.slice(0, i + 1))}>{t.label}</button>
          </React.Fragment>
        ))}
      </div>
    )}
    {request.inOut && active && (
      <div className="mb-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Out or in">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-[var(--text-4)]">Show</span>
        {([['sales', 'Out (sales)'], ['purchase', 'In (purchases)']] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={side === key} onClick={() => { setSide(key); setTrail([]); setBy('auto'); }}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${side === key ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)] hover:border-[var(--accent)]'}`}>{label}</button>
        ))}
      </div>
    )}
    {options.length > 0 && (
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-[var(--text-4)]">Break down by</span>
        {options.map((o) => tab(o.dim, o.label))}
        {tab('vouchers', 'Vouchers')}
      </div>
    )}
    {active
      ? <GroupedList firm={firm} range={range} fact={fact} groupBy={active.dim} label={active.label} filters={filters} onOpen={open} />
      : <VoucherList request={{ ...request, ...(request.inOut && trail.length ? { fact: side } : {}), ...(baseFilterable ? { dim: undefined, value: undefined } : {}), filters }} onPick={onPick} />}
  </>;
}

const FACT_WORDS: Record<string, string> = { salesNet: 'Sales after returns', salesGross: 'Sales before returns', creditNote: 'Sales returns', debitNote: 'Purchase returns', purchaseGross: 'Purchase with GST' };

function GroupedList({ firm, range, fact, groupBy, label, filters, onOpen }: { firm: any; range: any; fact: FactKind; groupBy: GroupByDim; label: string; filters: AdvFilter[]; onOpen: (value: string) => void }) {
  const { data, loading, error, reload } = useAsync(() => reportService.grouped({ firm, range, fact, groupBy, valueMode: 'amount', filters }), [firm, range, fact, groupBy, filters]);
  const { companies } = useApp();
  const [query, setQuery] = useState('');
  useEffect(() => { setQuery(''); }, [groupBy, filters]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const all: GroupRow[] = data?.rows || [];
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = words.length ? all.filter((r) => { const v = (r.name || '').toLowerCase(); return words.every((w) => v.includes(w)); }) : all;
  const shownTotal = words.length ? rows.reduce((sum, r) => sum + r.amount, 0) : data?.total?.amount || 0;
  const top = Math.max(1, ...rows.map((r) => Math.abs(r.amount)));
  const noun = (n: number) => { const w = label.toLowerCase(); return n === 1 ? w : w === 'salesman' ? 'salesmen' : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : w + 's'; };
  const save = (kind: 'xlsx' | 'csv') => {
    const cols = [{ key: 'name', header: label }, { key: 'amount', header: 'Amount' }, { key: 'qty', header: 'Quantity' }, { key: 'voucherCount', header: 'Bills' }];
    const out = rows.map((r) => ({ name: r.name || '(none)', amount: Math.round(r.amount * 100) / 100, qty: r.qty, voucherCount: r.voucherCount }));
    const l = downloadLabel({ firm: firmLabel(firm, companies), what: `${FACT_WORDS[String(fact)] || plainWords(String(fact))} by ${label.toLowerCase()}`, period: periodLabel(range), filter: [...filters.map((f) => f.values.join(' or ')), searched(query)].filter(Boolean).join(', '), ext: kind });
    if (kind === 'xlsx') exportXlsx(l.fileName, cols, out, 'Sheet1', l.title); else exportCsv(l.fileName, cols, out, l.title);
  };
  return <>
    {all.length > 5 && (
      <div className="relative mb-3">
        <input className="input w-full pr-9 text-sm" type="text" role="searchbox" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${noun(2)}…`} aria-label={`Search ${noun(2)}`} />
        {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 text-lg leading-none text-[var(--text-4)] hover:text-[var(--text)]">×</button>}
      </div>
    )}
    <div className="mb-3 flex items-center justify-between gap-2 text-sm"><span className="text-[var(--text-3)]">{words.length ? `${rows.length} of ${all.length} ${noun(all.length)}` : `${rows.length} ${noun(rows.length)}`} · click one to open it</span><span className="flex items-center gap-2"><button type="button" className="btn-ghost px-2 py-0.5 text-xs" onClick={() => save("xlsx")}>Excel</button><button type="button" className="btn-ghost px-2 py-0.5 text-xs" onClick={() => save("csv")}>CSV</button><span className="font-semibold">{inr(shownTotal)}</span></span></div>
    <div className="overflow-hidden rounded-xl border border-[var(--border)]">
      {rows.map((r) => (
        <button key={r.name} type="button" onClick={() => onOpen(r.name)} className="block w-full border-b border-[var(--border)] px-4 py-2.5 text-left last:border-0 hover:bg-[var(--surface-2)]">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 break-words text-sm font-medium text-[var(--text)]">{r.name || '(none)'}</span>
            <span className="shrink-0 text-sm font-semibold tabular-nums text-[var(--text)]">{inr(r.amount)}</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-3)]"><span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(2, (Math.abs(r.amount) / top) * 100)}%` }} /></span>
            <span className="w-32 shrink-0 text-right text-[11px] tabular-nums text-[var(--text-4)]">{Math.round(r.qty).toLocaleString('en-IN')} pcs · {r.voucherCount} bills</span>
          </div>
        </button>
      ))}
      {!rows.length && <div className="p-8 text-center text-sm text-[var(--text-4)]">{words.length ? `No ${noun(2)} match "${query.trim()}".` : 'Nothing in this selection.'}</div>}
    </div>
  </>;
}

function VoucherList({ request, onPick }: { request: DrillRequest; onPick: (firm: string, id: number) => void }) {
  const { firm, range } = useApp();
  const [product, setProduct] = useState(''); const [brand, setBrand] = useState(''); const [voucherType, setVoucherType] = useState('');
  const [limit, setLimit] = useState(5000);
  /** The product, brand or type that was clicked to get here. It stays until another one is picked in the same box. */
  const clicked = (field: FilterField) => (request.filters || []).filter((f) => f.field === field).pop()?.values[0] || '';
  const [products, setProducts] = useState<FilterOption[]>([]); const [brands, setBrands] = useState<FilterOption[]>([]); const [types, setTypes] = useState<FilterOption[]>([]);
  useEffect(() => { setProduct(''); setBrand(''); setVoucherType(''); }, [request.title, request.dim, request.value]);
  useEffect(() => {
    let live = true;
    Promise.all([reportService.filterOptions(firm, 'stockItem', ''), reportService.filterOptions(firm, 'rootStockGroup', ''), reportService.filterOptions(firm, 'voucherType', '')])
      .then(([productResult, brandResult, typeResult]) => { if (live) { setProducts(productResult.rows || []); setBrands(brandResult.rows || []); setTypes(typeResult.rows || []); } })
      .catch(() => { if (live) { setProducts([]); setBrands([]); setTypes([]); } });
    return () => { live = false; };
  }, [firm]);
  const filters = useMemo<AdvFilter[]>(() => {
    const replaced = new Set<string>([product && 'stockItem', brand && 'rootStockGroup', voucherType && 'voucherType'].filter(Boolean));
    const base = (request.filters || []).filter((filter) => !replaced.has(filter.field));
    return [...base, ...(product ? [{ field: 'stockItem' as const, values: [product] }] : []), ...(brand ? [{ field: 'rootStockGroup' as const, values: [brand] }] : []), ...(voucherType ? [{ field: 'voucherType' as const, values: [voucherType] }] : [])];
  }, [request.filters, product, brand, voucherType]);
  const { data, loading, error, reload } = useAsync(() => reportService.vouchers({ firm, range, fact: request.fact, dim: request.dim, value: request.value, filters, limit }), [firm, range, request.fact, request.dim, request.value, filters, limit]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows: VoucherListRow[] = data?.rows || [];
  const active = product || brand || voucherType;
  const count = data?.total?.count ?? rows.length;
  const cut = count > rows.length;
  const mixed = !request.fact || request.fact === 'all';
  return <>
    <div className="mb-4 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
      <div className="mb-2 flex items-center justify-between gap-2"><div><p className="text-sm font-semibold text-[var(--text)]">Filter this selected result</p><p className="text-xs text-[var(--text-3)]">Product and brand filters narrow the vouchers for this ledger/result.</p></div>{active && <button className="btn-outline text-xs" onClick={() => { setProduct(''); setBrand(''); setVoucherType(''); }}>Clear</button>}</div>
      <div className="grid gap-2 sm:grid-cols-3"><DrawerSelect label="Product" value={product || clicked('stockItem')} options={products} placeholder="All products" onChange={setProduct} /><DrawerSelect label="Brand" value={brand || clicked('rootStockGroup')} options={brands} placeholder="All brands" onChange={setBrand} /><DrawerSelect label="Voucher type" value={voucherType || clicked('voucherType')} options={types} placeholder="All types" onChange={setVoucherType} /></div>
    </div>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm"><span className="text-[var(--text-3)]">{count.toLocaleString('en-IN')} vouchers{active ? ' matching filters' : ''}</span>{mixed ? <KindTotals rows={data?.byKind} /> : <span className="font-semibold">{inrExact(data?.total?.amount || 0)}</span>}</div>
    {cut && <p className="mb-3 text-sm text-[var(--text-3)]">The list and its files hold the newest {rows.length.toLocaleString('en-IN')} of {count.toLocaleString('en-IN')} vouchers. The total is for all of them. {limit < 20000 && <button type="button" className="font-semibold text-[var(--accent-text)] hover:underline" onClick={() => setLimit(20000)}>Load more</button>}</p>}
    <DataTable<VoucherListRow> exportName={`Vouchers, ${request.title}${cut ? ` (newest ${rows.length} of ${count})` : ''}`} onRowClick={(row) => onPick(row.firm, row.voucherId)}
      columns={[{ key: 'date', header: 'Date', render: (row) => ymdToShort(row.date), width: 100 }, { key: 'voucherNo', header: 'Voucher #', width: 110 }, { key: 'voucherType', header: 'Type' }, { key: 'party', header: 'Party' }, narrationColumn, { key: 'amount', header: 'Amount', align: 'right', render: (row) => <span className="whitespace-nowrap font-medium">{inrExact(row.amount)}</span> }, { key: 'open', header: '', width: 36, sortable: false, render: () => <IconArrow className="text-[var(--text-4)]" width={15} height={15} /> }]} rows={rows} />
  </>;
}

function DrawerSelect({ label, value, options, placeholder, onChange }: { label: string; value: string; options: FilterOption[]; placeholder: string; onChange: (value: string) => void }) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length ? options.filter((o) => { const v = o.value.toLowerCase(); return words.every((w) => v.includes(w)); }) : options;
  const pick = (v: string) => { onChange(v); setQuery(''); setOpen(false); };
  return (
    <div className="relative text-xs font-medium text-[var(--text-2)]" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false); }}>
      {label}
      <div className="relative mt-1">
        <input
          className="input w-full pr-7 text-sm"
          value={open ? query : value}
          placeholder={value || placeholder}
          onFocus={() => { setOpen(true); setQuery(''); }}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && matches[0]) pick(matches[0].value); }}
          aria-label={label}
        />
        {value && <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-4)] hover:text-[var(--text)]" onClick={() => pick('')} aria-label={`Clear ${label}`}>×</button>}
      </div>
      {open && (
        <div className="absolute z-30 mt-1 max-h-72 w-full min-w-[260px] overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--surface)] py-1 shadow-pop">
          <button type="button" className="block w-full px-3 py-1.5 text-left text-sm text-[var(--text-3)] hover:bg-[var(--surface-3)]" onMouseDown={(e) => e.preventDefault()} onClick={() => pick('')}>{placeholder}</button>
          {matches.slice(0, 200).map((o) => (
            <button type="button" key={o.value} className={`block w-full px-3 py-1.5 text-left text-sm hover:bg-[var(--surface-3)] ${o.value === value ? 'font-semibold text-[var(--accent)]' : 'text-[var(--text)]'}`} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o.value)}>{o.value}</button>
          ))}
          {matches.length === 0 && <div className="px-3 py-2 text-sm text-[var(--text-4)]">No match for "{query}"</div>}
          {matches.length > 200 && <div className="px-3 py-1.5 text-[11px] text-[var(--text-4)]">{matches.length - 200} more: keep typing to narrow</div>}
        </div>
      )}
    </div>
  );
}

function VoucherDetailView({ firm, id, filters, onBack }: { firm: string; id: number; filters?: AdvFilter[]; onBack?: () => void }) {
  const { data, loading, error, reload } = useAsync<VoucherDetail>(() => reportService.voucherDetail(firm, id, filters), [firm, id, filters]);
  if (loading) return <Loading />; if (error) return <ErrorState error={error} onRetry={reload} />; if (!data?.voucher) return <p className="text-[var(--text-4)]">Voucher not found.</p>;
  const voucher = data.voucher;
  return <div className="space-y-4">
    {onBack && <button className="btn-ghost text-sm" onClick={onBack}><IconArrow className="rotate-180" width={15} height={15} /> Back to vouchers</button>}
    <div className="card p-4"><div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-3"><Field label="Voucher #" value={voucher.no} /><Field label="Type" value={voucher.type} /><Field label="Date" value={ymdToShort(voucher.date)} /><Field label="Party" value={voucher.party} /><Field label="Firm" value={voucher.firm} /><Field label="Amount" value={inrFull(voucher.mag)} /></div>{voucher.narration && <p className="mt-3 rounded-lg bg-[var(--surface-2)] p-2 text-sm text-[var(--text-2)]">{voucher.narration}</p>}</div>
    {data.bill ? <BillDetails detail={data} /> : null}
    {!data.bill && data.items.length > 0 && <div><p className="label mb-2">Inventory Entries ({data.items.length})</p><DataTable columns={[{ key: 'name', header: 'Item' }, { key: 'qty', header: 'Qty', align: 'right', render: (row: any) => row.qty + ' ' + (row.unit || '') }, { key: 'rate', header: 'Rate', align: 'right', render: (row: any) => inrFull(row.rate) }, { key: 'amount', header: 'Amount', align: 'right', render: (row: any) => inrFull(row.amount) }]} rows={data.items} /></div>}
    <div><p className="label mb-2">Ledger Entries ({data.ledgerEntries.length})</p><DataTable columns={[{ key: 'ledger', header: 'Ledger' }, { key: 'type', header: 'Dr/Cr', align: 'center', render: (row: any) => <span className={'chip ' + (row.type === 'Dr' ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700')}>{row.type}</span> }, { key: 'amount', header: 'Amount', align: 'right', render: (row: any) => inrFull(Math.abs(row.amount)) }]} rows={data.ledgerEntries} /></div>
  </div>;
}
function Field({ label, value }: { label: string; value: React.ReactNode }) { return <div><p className="label">{label}</p><p className="font-medium text-[var(--text)]">{value || '—'}</p></div>; }
