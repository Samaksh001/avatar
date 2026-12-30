import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { DrilldownDrawer, type DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt, pct } from '../../utils/format';
import { ScoreCell } from '../geo-market/GeoComponents';
import { scoreColor, TREND_COLORS } from '../geo-market/geoConstants';
import type { SalespersonRow } from '../../types/geoDistribution';

export default function SalespersonTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const { data, loading, error, reload } = useAsync(() => geoDistRepo.salespersonTerritory({ firm, from: range?.from, to: range?.to }), [firm, range]);

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.salesman.toLowerCase().includes(q));
  }, [data, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">{rows.length} salesperson territor{rows.length === 1 ? 'y' : 'ies'} — click to see their vouchers</p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search salesperson…" /></div>
      </div>
      <DataTable<SalespersonRow>
        exportFilter={searched(search)}
        exportName="salesperson-territory"
        compareLabel="Salesperson Territory"
        rowKey={(r) => r.salesman}
        onRowClick={(r) => setDrill({ title: r.salesman, fact: 'salesNet', dim: 'salesmen', value: r.salesman, filters: [] })}
        rows={rows}
        initialSort={[{ id: 'avatarSales', desc: true }]}
        columns={[
          { key: 'salesman', header: 'Salesperson', render: (r) => <span className="font-medium max-w-[280px] break-words inline-block">{r.salesman}</span> },
          { key: 'avatarSales', header: 'Avatar', align: 'right', render: (r) => <span className="font-semibold text-emerald-700 dark:text-emerald-300">{inr(r.avatarSales)}</span> },
          { key: 'wholesaleSales', header: 'Wholesale', align: 'right', render: (r) => <span className="text-[var(--text-3)]">{inr(r.wholesaleSales)}</span> },
          { key: 'cityCoverage', header: 'Cities', align: 'right' },
          { key: 'districtCoverage', header: 'Districts', align: 'right' },
          { key: 'totalRetailers', header: 'Retailers', align: 'right', render: (r) => `${r.retailersBuyingAvatar}/${r.totalRetailers}` },
          { key: 'widthPercent', header: 'Width %', align: 'right', render: (r) => <span className={r.widthPercent < 40 ? 'text-amber-600' : ''}>{r.widthPercent}%</span> },
          { key: 'avgDepth', header: 'Depth', align: 'right', render: (r) => numFmt(r.avgDepth, 1) },
          { key: 'rangeKeeperPresencePercent', header: 'RK %', align: 'right', render: (r) => <span className={scoreColor(r.rangeKeeperPresencePercent)}>{r.rangeKeeperPresencePercent}%</span> },
          { key: 'opportunityScore', header: 'Opp.', align: 'right', render: (r) => <ScoreCell score={r.opportunityScore} /> },
          { key: 'riskProductCount', header: 'Risk SKUs', align: 'right', render: (r) => <span className={r.riskProductCount > 0 ? 'text-red-600' : ''}>{r.riskProductCount}</span> },
          { key: 'topProducts', header: 'Top Products', sortable: false, render: (r) => <span className="text-[11px] text-[var(--text-3)] max-w-[280px] inline-block break-words">{r.topProducts.join(', ')}</span> },
          { key: 'growthPercent', header: 'Growth', align: 'right', render: (r) => <span className={TREND_COLORS[r.growthPercent == null ? 'New' : r.growthPercent > 5 ? 'Rising' : r.growthPercent < -5 ? 'Declining' : 'Stable']}>{r.growthPercent == null ? '—' : pct(r.growthPercent)}</span> },
          { key: 'recommendation', header: 'Recommendation', render: (r) => <span className="text-xs text-[var(--text-2)] max-w-[220px] inline-block">{r.recommendation}</span> },
        ]}
      />
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
