import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { inr, numFmt, ymdToShort } from '../../utils/format';
import { StatusBadge, ScoreCell } from '../geo-market/GeoComponents';
import { PushTag } from '../geo-market/MarketViews';
import type { CrossSellRow } from '../../types/geoDistribution';

export default function CrossSellTab() {
  const { firm, range } = useApp();
  const [xType, setXType] = useState<'category' | 'product'>('category');
  const [x, setX] = useState('');
  const [yType, setYType] = useState<'category' | 'product'>('category');
  const [y, setY] = useState('');

  const { data, loading, error, reload } = useAsync(
    () => geoDistRepo.crossSell({ firm, from: range?.from, to: range?.to, xType, x: x || undefined, yType, y: y || undefined }),
    [firm, range, xType, x, yType, y],
  );

  const options = data?.options;
  const xList = xType === 'product' ? options?.products || [] : options?.categories || [];
  const yList = yType === 'product' ? options?.products || [] : options?.categories || [];

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-3)]">
        Find retailers who buy <b>X</b> but not <b>Y</b> — a cross-sell / upsell target list. The suggested item <b>Y</b> is gated by Product Intelligence: Complaint Issue / Do Not Push items are never recommended.
      </div>

      <div className="card flex flex-wrap items-end gap-3 p-3">
        <Field label="X type"><select className="input text-sm" value={xType} onChange={(e) => { setXType(e.target.value as any); setX(''); }}><option value="category">Category</option><option value="product">Product</option></select></Field>
        <Field label="Bought (X)"><SearchableSelect value={x} onChange={setX} options={xList.slice(0, 600)} placeholder="Search X…" /></Field>
        <span className="pb-2 text-[var(--text-4)]">but NOT</span>
        <Field label="Y type"><select className="input text-sm" value={yType} onChange={(e) => { setYType(e.target.value as any); setY(''); }}><option value="category">Category</option><option value="product">Product</option></select></Field>
        <Field label="Missing (Y)"><SearchableSelect value={y} onChange={setY} options={yList.slice(0, 600)} placeholder="Search Y…" /></Field>
      </div>

      {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !x || !y ? (
        <p className="py-8 text-center text-sm text-[var(--text-4)]">Pick an X (bought) and a Y (missing) to generate the cross-sell list.</p>
      ) : data?.blockedReason ? (
        <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20 px-4 py-6 text-center text-sm text-red-700 dark:text-red-300">{data.blockedReason}</div>
      ) : (
        <>
          {data?.target?.yStatuses?.length ? (
            <p className="flex items-center gap-2 text-sm text-[var(--text-3)]">Suggesting <b>{y}</b> <span className="flex gap-1">{data.target.yStatuses.slice(0, 3).map((s) => <StatusBadge key={s} status={s} />)}</span> · push: {data.target.pushAllowed}</p>
          ) : null}
          <p className="text-sm text-[var(--text-3)]">{data?.rows.length} retailer{(data?.rows.length || 0) === 1 ? '' : 's'} buy {x} but not {y}</p>
          <DataTable<CrossSellRow>
            exportName={`cross-sell-${x}-not-${y}`}
            compareLabel={`Cross-Sell — ${x} not ${y}`}
            rowKey={(r, i) => `${r.retailer}::${i}`}
            rows={data?.rows || []}
            initialSort={[{ id: 'opportunityScore', desc: true }]}
            columns={[
              { key: 'retailer', header: 'Retailer', render: (r) => <div><div className="font-medium max-w-[280px] break-words">{r.retailer}</div><div className="text-[11px] text-[var(--text-4)]">{[r.city, r.district].filter(Boolean).join(', ')}</div></div> },
              { key: 'salesman', header: 'Salesman', render: (r) => <span className="text-xs text-[var(--text-3)] max-w-[110px] break-words inline-block">{r.salesman || '—'}</span> },
              { key: 'boughtXAmount', header: `Bought ${xType === 'product' ? 'product' : 'cat.'}`, align: 'right', render: (r) => <span className="font-medium">{inr(r.boughtXAmount)}</span> },
              { key: 'boughtXQty', header: 'Qty', align: 'right', render: (r) => numFmt(r.boughtXQty, 0) },
              { key: 'lastPurchaseDate', header: 'Last Buy', render: (r) => ymdToShort(r.lastPurchaseDate) },
              { key: 'suggested', header: 'Suggest', render: (r) => <span className="text-xs">{r.suggested}</span> },
              { key: 'pushAllowed', header: 'Push', render: (r) => <PushTag value={r.pushAllowed} /> },
              { key: 'opportunityScore', header: 'Score', align: 'right', render: (r) => <ScoreCell score={r.opportunityScore} /> },
            ]}
          />
        </>
      )}
    </div>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="label mb-1 block">{label}</span>{children}</label>;
}

function SearchableSelect({ value, onChange, options, placeholder }: { value: string; onChange: (v: string) => void; options: string[]; placeholder: string }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const filtered = (query ? options.filter((o) => o.toLowerCase().includes(query.toLowerCase())) : options).slice(0, 50);
  return (
    <div className="relative">
      <input
        className="input min-w-[200px] text-sm"
        placeholder={placeholder}
        value={open ? query : value}
        onFocus={() => { setQuery(''); setOpen(true); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <div className="absolute z-10 mt-1 max-h-64 w-full min-w-[220px] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-lg">
          {value && (
            <button className="block w-full px-3 py-1.5 text-left text-xs text-[var(--text-4)] hover:bg-[var(--surface-2)]" onMouseDown={(e) => { e.preventDefault(); onChange(''); setOpen(false); }}>Clear selection</button>
          )}
          {filtered.length === 0 && <div className="px-3 py-1.5 text-xs text-[var(--text-4)]">No matches</div>}
          {filtered.map((o) => (
            <button key={o} className="block w-full px-3 py-1.5 text-left text-sm hover:bg-[var(--surface-2)]" onMouseDown={(e) => { e.preventDefault(); onChange(o); setOpen(false); }}>{o}</button>
          ))}
        </div>
      )}
    </div>
  );
}
