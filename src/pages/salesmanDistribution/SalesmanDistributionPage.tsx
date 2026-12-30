import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { noOwnBrandCard } from '../../app/company';
import { useAsync } from '../../app/useAsync';
import { salesmanDistributionRepo } from '../../data/repositories';
import { PageHeader, SearchBox } from '../../components/filters/Filters';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { inr, pct, numFmt } from '../../utils/format';
import type { SalesmanNode, SalesmanRetailerNode, SalesmanTopProduct } from '../../types/salesmanDistribution';

function AvatarSplitBar({ avatarPct }: { avatarPct: number }) {
  return (
    <div className="flex items-center gap-2 w-28">
      <div className="flex-1 h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden">
        <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, Math.max(0, avatarPct))}%` }} />
      </div>
      <span className="text-xs tabular-nums text-[var(--text-3)] w-9 text-right">{numFmt(avatarPct, 1)}%</span>
    </div>
  );
}

function ProductMixList({ products }: { products: SalesmanTopProduct[] }) {
  if (!products.length) return <p className="text-xs text-[var(--text-4)] py-2">No product data in this range.</p>;
  const max = Math.max(...products.map((p) => Math.abs(p.amount)), 1);
  return (
    <div className="space-y-1.5">
      {products.map((p) => (
        <div key={p.name} className="flex items-center gap-2 text-xs">
          <span className={`shrink-0 w-1.5 h-1.5 rounded-full ${p.isAvatar ? 'bg-emerald-500' : 'bg-[var(--text-4)]'}`} />
          <span className="flex-1 break-words" title={p.name}>{p.name}</span>
          <div className="w-20 h-1.5 rounded-full bg-[var(--surface-3)] overflow-hidden shrink-0">
            <div className={`h-full ${p.isAvatar ? 'bg-emerald-500' : 'bg-[var(--text-4)]'}`} style={{ width: `${(Math.abs(p.amount) / max) * 100}%` }} />
          </div>
          <span className="w-20 text-right tabular-nums text-[var(--text-3)] shrink-0">{inr(p.amount)}</span>
        </div>
      ))}
    </div>
  );
}

function Card({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'brand' | 'emerald' | 'ink' }) {
  if (noOwnBrandCard(label)) return null;
  const toneClass = tone === 'emerald' ? 'text-emerald-700 dark:text-emerald-300' : tone === 'brand' ? 'text-[var(--accent-text)]' : 'text-[var(--text)]';
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3">
      <p className="text-xs text-[var(--text-3)]">{label}</p>
      <p className={`text-lg font-semibold ${toneClass}`}>{value}</p>
      {sub && <p className="text-[11px] text-[var(--text-4)] mt-0.5">{sub}</p>}
    </div>
  );
}

function NodeSummary({ node, label }: { node: { totalSales: number; avatarSales: number; wholesaleSales: number; avatarPct: number; retailerCount: number; productCount: number }; label: string }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
      <Card label={`Total Sales — ${label}`} value={inr(node.totalSales)} tone="brand" />
      <Card label="Avatar Sales" value={inr(node.avatarSales)} sub={`${numFmt(node.avatarPct, 1)}% of total`} tone="emerald" />
      <Card label="Wholesale Sales" value={inr(node.wholesaleSales)} />
      <Card label="Retailers" value={numFmt(node.retailerCount, 0)} />
      <Card label="Products Sold" value={numFmt(node.productCount, 0)} />
    </div>
  );
}

const nodeColumns = (onOpen: (name: string) => void) => [
  { key: 'name', header: 'Name', render: (r: SalesmanNode) => (r.noSalesman
      ? <span className="font-medium text-[var(--text-2)]" title="Shops with no salesman group in Tally">{r.name}</span>
      : <button onClick={() => onOpen(r.name)} className="font-medium text-[var(--accent-text)] hover:underline text-left">{r.name}</button>
    ) },
  { key: 'totalSales', header: 'Total Sales', align: 'right' as const, render: (r: SalesmanNode) => <span className="font-semibold">{inr(r.totalSales)}</span> },
  { key: 'avatarPct', header: 'Avatar Share', align: 'right' as const, render: (r: SalesmanNode) => <AvatarSplitBar avatarPct={r.avatarPct} /> },
  { key: 'avatarSales', header: 'Avatar', align: 'right' as const, render: (r: SalesmanNode) => <span className="text-emerald-700 dark:text-emerald-300">{inr(r.avatarSales)}</span> },
  { key: 'wholesaleSales', header: 'Wholesale', align: 'right' as const, render: (r: SalesmanNode) => <span className="text-[var(--text-3)]">{inr(r.wholesaleSales)}</span> },
  { key: 'retailerCount', header: 'Retailers', align: 'right' as const },
  { key: 'descendantCount', header: 'Sub-groups', align: 'right' as const, render: (r: SalesmanNode) => r.childrenCount > 0 ? `${r.childrenCount} route${r.childrenCount === 1 ? '' : 's'}` : '—' },
  { key: 'productCount', header: 'Products', align: 'right' as const },
];

export default function SalesmanDistributionPage() {
  const { firm, range } = useApp();
  const [path, setPath] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [selectedRetailer, setSelectedRetailer] = useState<SalesmanRetailerNode | null>(null);
  const current = path[path.length - 1] || null;

  const overviewQ = useAsync(() => salesmanDistributionRepo.overview(firm, 'sales', range), [firm, range]);
  const nodeQ = useAsync(() => (current ? salesmanDistributionRepo.node(firm, current, path[0], 'sales', range) : Promise.resolve(null)), [firm, range, current, path[0]]);

  const data = current ? nodeQ.data : overviewQ.data;
  const loading = current ? nodeQ.loading : overviewQ.loading;
  const error = current ? nodeQ.error : overviewQ.error;
  const reload = current ? nodeQ.reload : overviewQ.reload;

  const salesmenRows = useMemo(() => {
    if (current) return null;
    const all = overviewQ.data?.salesmen || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.name.toLowerCase().includes(q));
  }, [overviewQ.data, search, current]);

  const routeRows = useMemo(() => {
    if (!current) return null;
    const all = nodeQ.data?.routes || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.name.toLowerCase().includes(q));
  }, [nodeQ.data, search, current]);

  const retailerRows = useMemo(() => {
    if (!current) return null;
    const all = nodeQ.data?.retailers || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.name.toLowerCase().includes(q));
  }, [nodeQ.data, search, current]);

  const openNode = (name: string) => { setPath((p) => [...p, name]); setSearch(''); };
  const jumpTo = (idx: number) => { setPath((p) => p.slice(0, idx + 1)); setSearch(''); };
  const goRoot = () => { setPath([]); setSearch(''); };

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Salesman Distribution Intelligence"
        subtitle="Real Tally sales by salesman — routes (sub-groups), retailers, and Avatar vs Wholesale product share at every level"
      />

      <div className="flex items-center gap-1.5 text-sm flex-wrap">
        <button onClick={goRoot} className={`px-2 py-1 rounded ${!current ? 'font-semibold text-[var(--text)]' : 'text-[var(--accent-text)] hover:underline'}`}>
          All salesmen
        </button>
        {path.map((name, idx) => (
          <React.Fragment key={name + idx}>
            <span className="text-[var(--text-4)]">/</span>
            <button onClick={() => jumpTo(idx)} className={`px-2 py-1 rounded break-words max-w-[280px] ${idx === path.length - 1 ? 'font-semibold text-[var(--text)]' : 'text-[var(--accent-text)] hover:underline'}`}>
              {name}
            </button>
          </React.Fragment>
        ))}
      </div>

      {!current && overviewQ.data && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Card label="Total Sales (with no-salesman shops)" value={inr(overviewQ.data.totals.totalSales)} tone="brand" />
          <Card label="Avatar Sales" value={inr(overviewQ.data.totals.avatarSales)} sub={`${numFmt(overviewQ.data.totals.avatarPct, 1)}% of total`} tone="emerald" />
          <Card label="Wholesale Sales" value={inr(overviewQ.data.totals.wholesaleSales)} />
          <Card label="Retailers Covered" value={numFmt(overviewQ.data.totals.retailerCount, 0)} />
          <Card label="Salesmen" value={numFmt(overviewQ.data.salesmen.filter((s) => !s.noSalesman).length, 0)} />
        </div>
      )}

      {current && nodeQ.data && (
        <NodeSummary node={nodeQ.data.node} label={current} />
      )}

      {current && nodeQ.data && nodeQ.data.node.topProducts.length > 0 && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-sm font-medium mb-2">Product Mix — {current}</p>
          <ProductMixList products={nodeQ.data.node.topProducts} />
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">
          {!current && `${salesmenRows?.length ?? 0} salesmen`}
          {current && `${routeRows?.length ?? 0} route${(routeRows?.length ?? 0) === 1 ? '' : 's'}, ${retailerRows?.length ?? 0} retailer${(retailerRows?.length ?? 0) === 1 ? '' : 's'} directly under ${current}`}
        </p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search…" /></div>
      </div>

      {!current && (
        <DataTable<SalesmanNode>
          exportFilter={searched(search)}
          exportName="salesman-distribution-overview"
          compareLabel="Salesman Distribution — Salesmen"
          rowKey={(r) => r.name}
          rows={salesmenRows || []}
          initialSort={[{ id: 'totalSales', desc: true }]}
          columns={nodeColumns(openNode)}
        />
      )}

      {current && (routeRows?.length ?? 0) > 0 && (
        <div>
          <p className="text-xs font-medium text-[var(--text-3)] mb-1.5 uppercase tracking-wide">Routes / Sub-groups</p>
          <DataTable<SalesmanNode>
            exportFilter={searched(search)}
            exportName="salesman-distribution-routes"
            compareLabel={`Salesman Distribution — ${current} — Routes`}
            rowKey={(r) => r.name}
            rows={routeRows || []}
            initialSort={[{ id: 'totalSales', desc: true }]}
            columns={nodeColumns(openNode)}
          />
        </div>
      )}

      {current && (retailerRows?.length ?? 0) > 0 && (
        <div>
          <p className="text-xs font-medium text-[var(--text-3)] mb-1.5">Retailers directly under {current}</p>
          <DataTable<SalesmanRetailerNode>
            exportFilter={searched(search)}
            exportName="salesman-distribution-retailers"
            compareLabel={`Salesman Distribution — ${current} — Retailers`}
            rowKey={(r) => r.name}
            rows={retailerRows || []}
            initialSort={[{ id: 'totalSales', desc: true }]}
            onRowClick={(r) => setSelectedRetailer(r)}
            columns={[
              { key: 'name', header: 'Retailer', render: (r: SalesmanRetailerNode) => <span className="font-medium">{r.name}</span> },
              { key: 'totalSales', header: 'Total Sales', align: 'right', render: (r: SalesmanRetailerNode) => <span className="font-semibold">{inr(r.totalSales)}</span> },
              { key: 'avatarPct', header: 'Avatar Share', align: 'right', render: (r: SalesmanRetailerNode) => <AvatarSplitBar avatarPct={r.avatarPct} /> },
              { key: 'avatarSales', header: 'Avatar', align: 'right', render: (r: SalesmanRetailerNode) => <span className="text-emerald-700 dark:text-emerald-300">{inr(r.avatarSales)}</span> },
              { key: 'wholesaleSales', header: 'Wholesale', align: 'right', render: (r: SalesmanRetailerNode) => <span className="text-[var(--text-3)]">{inr(r.wholesaleSales)}</span> },
              { key: 'productCount', header: 'Products', align: 'right' },
            ]}
          />
        </div>
      )}

      {current && (routeRows?.length ?? 0) === 0 && (retailerRows?.length ?? 0) === 0 && (
        <p className="text-sm text-[var(--text-4)] py-6 text-center">No routes or retailers under {current} in this range.</p>
      )}

      {selectedRetailer && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={() => setSelectedRetailer(null)}>
          <div className="w-full max-w-md h-full bg-[var(--surface)] border-l border-[var(--border)] p-5 overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <p className="text-xs text-[var(--text-3)]">Retailer</p>
                <p className="text-lg font-semibold">{selectedRetailer.name}</p>
              </div>
              <button onClick={() => setSelectedRetailer(null)} className="text-[var(--text-4)] hover:text-[var(--text)]">✕</button>
            </div>
            <div className="space-y-3 mb-5">
              <NodeSummary node={selectedRetailer} label={selectedRetailer.name} />
            </div>
            <p className="text-sm font-medium mb-2">Product Mix</p>
            <ProductMixList products={selectedRetailer.topProducts} />
          </div>
        </div>
      )}
    </div>
  );
}
