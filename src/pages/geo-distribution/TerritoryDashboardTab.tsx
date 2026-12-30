import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt, pct } from '../../utils/format';
import { ClassBadge, ScoreCell } from '../geo-market/GeoComponents';
import { TREND_COLORS } from '../geo-market/geoConstants';
import type { DistLevel, TerritoryRow } from '../../types/geoDistribution';
import type { GeoLevel } from '../../types/geoMarket';

const LEVELS: { value: DistLevel; label: string }[] = [
  { value: 'state', label: 'State' },
  { value: 'district', label: 'District' },
  { value: 'city', label: 'City' },
  { value: 'marketLabel', label: 'Market Label' },
  { value: 'salesmen', label: 'Salesperson' },
];

export default function TerritoryDashboardTab({ onOpen }: { onOpen: (market: string, level: GeoLevel) => void }) {
  const { firm, range } = useApp();
  const [level, setLevel] = useState<DistLevel>('district');
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(() => geoDistRepo.territories({ firm, from: range?.from, to: range?.to, level }), [firm, range, level]);

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.territory.toLowerCase().includes(q) || r.district.toLowerCase().includes(q) || r.state.toLowerCase().includes(q));
  }, [data, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const geoOpenLevel: GeoLevel = level === 'district' ? 'district' : level === 'state' ? 'state' : 'city';
  const canDrill = level === 'city' || level === 'district' || level === 'marketLabel';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          {LEVELS.map((l) => (
            <button key={l.value} onClick={() => setLevel(l.value)} className={`chip cursor-pointer text-xs ${level === l.value ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{l.label}</button>
          ))}
        </div>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search territory…" /></div>
      </div>
      <p className="text-sm text-[var(--text-3)]">{rows.length} territor{rows.length === 1 ? 'y' : 'ies'} {data && <>— Avatar {inr(data.total.avatarSales)} · Wholesale {inr(data.total.wholesaleSales)}</>}{canDrill && ' — click a row to drill in'}</p>
      <DataTable<TerritoryRow>
        exportFilter={searched(search)}
        exportName={`territory-${level}`}
        compareLabel={`Territory Dashboard — ${level}`}
        rowKey={(r) => r.territory}
        onRowClick={canDrill ? (r) => onOpen(r.territory, geoOpenLevel) : undefined}
        rows={rows}
        initialSort={[{ id: 'avatarSales', desc: true }]}
        columns={[
          { key: 'territory', header: LEVELS.find((l) => l.value === level)?.label || 'Territory', render: (r) => (
            <div><div className="font-medium text-[var(--text)]">{r.territory}</div>
            {level === 'city' && r.district ? <div className="text-[11px] text-[var(--text-4)]">{r.district}{r.state ? `, ${r.state}` : ''}</div> : null}</div>
          ) },
          { key: 'avatarSales', header: 'Avatar', align: 'right', render: (r) => <span className="font-semibold text-emerald-700 dark:text-emerald-300">{inr(r.avatarSales)}</span> },
          { key: 'avatarQty', header: 'Qty', align: 'right', render: (r) => numFmt(r.avatarQty, 0) },
          { key: 'totalRetailers', header: 'Retailers', align: 'right', render: (r) => `${r.retailersBuyingAvatar}/${r.totalRetailers}` },
          { key: 'widthPercent', header: 'Width %', align: 'right', render: (r) => <span className={r.widthPercent < 50 ? 'text-amber-600' : ''}>{r.widthPercent}%</span> },
          { key: 'avgDepth', header: 'Depth', align: 'right', render: (r) => numFmt(r.avgDepth, 1) },
          { key: 'rangeKeeperPresencePercent', header: 'RK %', align: 'right', render: (r) => `${r.rangeKeeperPresencePercent}%` },
          { key: 'avatarProductCount', header: 'SKUs', align: 'right' },
          { key: 'avatarCategoryCount', header: 'Cats', align: 'right' },
          { key: 'wholesaleSales', header: 'Wholesale', align: 'right', render: (r) => <span className="text-[var(--text-3)]">{inr(r.wholesaleSales)}</span> },
          { key: 'topAvatarProduct', header: 'Top Product', render: (r) => <span className="text-xs text-[var(--text-3)] max-w-[280px] break-words inline-block">{r.topAvatarProduct || '—'}</span> },
          { key: 'growthPercent', header: 'Growth', align: 'right', render: (r) => <span className={TREND_COLORS[r.trend]}>{r.growthPercent == null ? r.trend : pct(r.growthPercent)}</span> },
          { key: 'opportunityScore', header: 'Opp.', align: 'right', render: (r) => <ScoreCell score={r.opportunityScore} /> },
          { key: 'riskScore', header: 'Risk', align: 'right', render: (r) => <ScoreCell score={r.riskScore} /> },
          { key: 'classification', header: 'Class', render: (r) => <ClassBadge value={r.classification} /> },
        ]}
      />
    </div>
  );
}
