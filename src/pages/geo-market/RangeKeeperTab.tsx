import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoRepo } from '../../data/repositories/geoMarketRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { inr, numFmt } from '../../utils/format';
import { FormulaPanel } from './GeoComponents';
import { scoreColor } from './geoConstants';
import type { GeoLevel, GeoRangeKeeperRow } from '../../types/geoMarket';

export default function RangeKeeperTab() {
  const { firm, range } = useApp();
  const [search, setSearch] = useState('');
  const [level, setLevel] = useState<GeoLevel>('city');
  const { data, loading, error, reload } = useAsync(() => geoRepo.rangeKeeperPresence({ firm, from: range?.from, to: range?.to, level }), [firm, range, level]);

  const rows = useMemo(() => {
    const all = data?.rows || [];
    if (!search.trim()) return all;
    const q = search.toLowerCase();
    return all.filter((r) => r.product.toLowerCase().includes(q) || r.market.toLowerCase().includes(q));
  }, [data, search]);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-3">
      {data?.formula && <FormulaPanel formula={data.formula} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <p className="text-sm text-[var(--text-3)]">{rows.length} Range Keeper × market combination{rows.length === 1 ? '' : 's'}</p>
          {(['city', 'district'] as GeoLevel[]).map((l) => (
            <button key={l} onClick={() => setLevel(l)} className={`chip cursor-pointer text-xs capitalize ${level === l ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{l}</button>
          ))}
        </div>
        <div className="w-64"><SearchBox value={search} onChange={setSearch} placeholder="Search product or market…" /></div>
      </div>
      <DataTable<GeoRangeKeeperRow>
        exportFilter={searched(search)}
        exportName="geo-range-keeper-presence"
        compareLabel="Range Keeper Presence"
        rowKey={(r, i) => `${r.product}::${r.market}::${i}`}
        rows={rows}
        initialSort={[{ id: 'presencePercent', desc: false }]}
        columns={[
          { key: 'product', header: 'Range Keeper Product', render: (r) => <span className="font-medium max-w-[280px] break-words inline-block">{r.product}</span> },
          { key: 'market', header: 'Market', render: (r) => <div>{r.market}{r.district && r.district !== r.market ? <div className="text-[11px] text-[var(--text-4)]">{r.district}</div> : null}</div> },
          { key: 'eligibleRetailerCount', header: 'Eligible', align: 'right' },
          { key: 'retailersBuying', header: 'Buying', align: 'right' },
          { key: 'missingRetailers', header: 'Missing', align: 'right', render: (r) => <span className="font-semibold text-amber-600">{r.missingRetailers}</span> },
          { key: 'presencePercent', header: 'Presence', align: 'right', render: (r) => <span className={`font-semibold ${scoreColor(r.presencePercent)}`}>{r.presencePercent}%</span> },
          { key: 'sales', header: 'Sales', align: 'right', render: (r) => inr(r.sales) },
          { key: 'qty', header: 'Qty', align: 'right', render: (r) => numFmt(r.qty) },
          { key: 'recommendation', header: 'Recommendation', render: (r) => <span className="text-xs text-[var(--text-2)] max-w-[240px] inline-block">{r.recommendation}</span> },
        ]}
      />
    </div>
  );
}
