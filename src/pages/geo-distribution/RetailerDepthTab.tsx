import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { DrilldownDrawer, type DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt, ymdToShort } from '../../utils/format';
import { scoreColor } from '../geo-market/geoConstants';
import type { RetailerDepthRow } from '../../types/geoDistribution';

const DEPTH_COLORS: Record<string, string> = {
  'No Avatar': 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  'Conversion Opportunity': 'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
  'Wholesale Heavy': 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  'Low Depth': 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  'Medium Depth': 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  'High Depth': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  'Range Keeper Complete': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
};
const CLASSES = ['', 'Conversion Opportunity', 'Wholesale Heavy', 'Low Depth', 'Medium Depth', 'High Depth', 'Range Keeper Complete', 'No Avatar'];

export default function RetailerDepthTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const [cls, setCls] = useState('');
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const { data, loading, error, reload } = useAsync(() => geoDistRepo.retailerDepth({ firm, from: range?.from, to: range?.to }), [firm, range]);

  const rows = useMemo(() => {
    let all = data?.rows || [];
    if (cls) all = all.filter((r) => r.classification === cls);
    if (search.trim()) { const q = search.toLowerCase(); all = all.filter((r) => r.retailer.toLowerCase().includes(q) || r.city.toLowerCase().includes(q)); }
    return all;
  }, [data, cls, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-3)]">
        <b>Width</b> = retailers buying Avatar ÷ active retailers. <b>Depth</b> = Avatar categories per retailer. <b>Depth Score (0-100)</b> blends category count, product diversity, repeat purchase, Range Keeper coverage and Avatar share. {data && <>RK universe: {data.rkUniverse} products.</>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select className="input text-sm" value={cls} onChange={(e) => setCls(e.target.value)}>
          {CLASSES.map((c) => <option key={c} value={c}>{c || 'All depth classes'}</option>)}
        </select>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search retailer or city…" /></div>
      </div>
      <p className="text-sm text-[var(--text-3)]">{rows.length} retailer{rows.length === 1 ? '' : 's'} — click a row for vouchers</p>
      <DataTable<RetailerDepthRow>
        exportFilter={searched(search)}
        exportName="retailer-depth-width"
        compareLabel="Retailer Depth & Width"
        rowKey={(r) => `${r.firm}::${r.retailer}`}
        onRowClick={(r) => setDrill({ title: r.retailer, fact: 'salesNet', dim: 'ledger', value: r.retailer, filters: [] })}
        rows={rows}
        initialSort={[{ id: 'totalSales', desc: true }]}
        columns={[
          { key: 'retailer', header: 'Retailer', render: (r) => (
            <div><div className="font-medium max-w-[280px] break-words">{r.retailer}</div>
            <div className="text-[11px] text-[var(--text-4)]">{[r.city, r.district].filter(Boolean).join(', ') || '—'}</div></div>
          ) },
          { key: 'salesman', header: 'Salesman', render: (r) => <span className="text-xs text-[var(--text-3)] max-w-[110px] break-words inline-block">{r.salesman || '—'}</span> },
          { key: 'avatarSales', header: 'Avatar', align: 'right', render: (r) => <span className="font-medium text-emerald-700 dark:text-emerald-300">{inr(r.avatarSales)}</span> },
          { key: 'wholesaleSales', header: 'Wholesale', align: 'right', render: (r) => inr(r.wholesaleSales) },
          { key: 'avatarCategoryCount', header: 'Cats', align: 'right' },
          { key: 'avatarProductCount', header: 'SKUs', align: 'right' },
          { key: 'rangeKeeperBought', header: 'RK', align: 'right', render: (r) => <span title={`${r.rangeKeeperMissing} missing`}>{r.rangeKeeperBought}</span> },
          { key: 'depthScore', header: 'Depth Score', align: 'right', render: (r) => <span className={`font-semibold ${scoreColor(r.depthScore)}`}>{r.depthScore}</span> },
          { key: 'wholesaleDependencyScore', header: 'WS Dep.', align: 'right', render: (r) => <span className={r.wholesaleDependencyScore > 70 ? 'text-amber-600' : ''}>{r.wholesaleDependencyScore}%</span> },
          { key: 'lastAvatarPurchase', header: 'Last Avatar', render: (r) => ymdToShort(r.lastAvatarPurchase) },
          { key: 'classification', header: 'Class', render: (r) => <span className={`chip text-[10px] ${DEPTH_COLORS[r.classification] || ''}`}>{r.classification}</span> },
          { key: 'recommendation', header: 'Recommendation', render: (r) => <span className="text-xs text-[var(--text-2)] max-w-[220px] inline-block">{r.recommendation}</span> },
        ]}
      />
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
