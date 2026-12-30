import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoRepo } from '../../data/repositories/geoMarketRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable, type SimpleCol } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt, pct } from '../../utils/format';
import { ownOr } from '../../app/company';
import { ConfidenceBadge, ClassBadge, ScoreCell } from './GeoComponents';
import { TREND_COLORS } from './geoConstants';
import type { GeoLevel, GeoMarketRow } from '../../types/geoMarket';

/** Columns about the own brand: left out when the company has none. */
const OWN_COLUMNS = ['avatarSales', 'retailersBuyingAvatar', 'penetrationPercent', 'avatarProductCount', 'topAvatarProduct'];

export function GeoMarketTable({ level, onOpenMarket }: { level: GeoLevel; onOpenMarket: (market: string) => void }) {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const fetcher = level === 'district' ? geoRepo.districts : geoRepo.cities;
  const { data, loading, error, reload } = useAsync(() => fetcher({ firm, from: range?.from, to: range?.to }), [firm, range, level]);

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.market.toLowerCase().includes(q) || r.district.toLowerCase().includes(q) || r.state.toLowerCase().includes(q));
  }, [data, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const label = level === 'district' ? 'District' : 'City';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-[var(--text-3)]">
          {rows.length} {rows.length === 1 ? label.toLowerCase() : level === 'district' ? 'districts' : 'cities'}
          {data && ownOr('own') && <> — Avatar {inr(data.total.avatarSales)} · Wholesale {inr(data.total.wholesaleSales)}</>}
          {data && !ownOr('own') && <> — Sales {inr(data.total.avatarSales + data.total.wholesaleSales)}</>}
        </p>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder={`Search ${label.toLowerCase()}…`} /></div>
      </div>
      <DataTable<GeoMarketRow>
        exportFilter={searched(search)}
        exportName={`geo-${level}-intelligence`}
        compareLabel={`Geo Market — ${label}`}
        onRowClick={(r) => onOpenMarket(r.market)}
        rowKey={(r) => r.market}
        rows={rows}
        initialSort={[{ id: ownOr('avatarSales', 'wholesaleSales'), desc: true }]}
        columns={([
          { key: 'market', header: label, render: (r) => (
            <div>
              <div className="font-medium text-[var(--text)]">{r.market}</div>
              <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--text-4)]">
                {level === 'city' && r.district ? <span>{r.district}</span> : null}
                {r.state ? <span>· {r.state}</span> : null}
                <ConfidenceBadge value={r.confidence} />
              </div>
            </div>
          ) },
          { key: 'avatarSales', header: 'Avatar', align: 'right', render: (r) => <span className="font-semibold text-emerald-700 dark:text-emerald-300">{inr(r.avatarSales)}</span> },
          { key: 'wholesaleSales', header: ownOr('Wholesale', 'Sales'), align: 'right', render: (r) => <span className="text-[var(--text-3)]">{inr(r.wholesaleSales)}</span> },
          { key: 'retailersBuyingAvatar', header: 'Retailers', align: 'right', render: (r) => `${r.retailersBuyingAvatar}/${r.totalRetailers}` },
          { key: 'penetrationPercent', header: 'Penetration', align: 'right', render: (r) => <span className={r.penetrationPercent < 50 ? 'text-amber-600' : ''}>{r.penetrationPercent}%</span> },
          { key: 'avatarProductCount', header: 'SKUs', align: 'right' },
          { key: 'topAvatarProduct', header: 'Top Product', render: (r) => <span className="text-xs text-[var(--text-3)] max-w-[280px] break-words inline-block">{r.topAvatarProduct || '—'}</span> },
          { key: 'growthPercent', header: 'Growth', align: 'right', render: (r) => <span className={TREND_COLORS[r.trend]}>{r.growthPercent == null ? r.trend : pct(r.growthPercent)}</span> },
          { key: 'penetrationScore', header: 'Fit', align: 'right', render: (r) => <ScoreCell score={r.penetrationScore} factors={r.marketFitFactors} /> },
          { key: 'opportunityScore', header: 'Opp.', align: 'right', render: (r) => <ScoreCell score={r.opportunityScore} factors={r.opportunityFactors} /> },
          { key: 'riskScore', header: 'Risk', align: 'right', render: (r) => <ScoreCell score={r.riskScore} factors={{ factors: r.riskFactors }} /> },
          { key: 'classification', header: 'Class', render: (r) => <ClassBadge value={r.classification} /> },
          { key: 'recommendation', header: 'Recommendation', render: (r) => <span className="text-xs text-[var(--text-2)] max-w-[220px] inline-block">{r.recommendation}</span> },
        ] as SimpleCol<GeoMarketRow>[]).filter((c) => ownOr('own') || !OWN_COLUMNS.includes(c.key))}
      />
    </div>
  );
}
