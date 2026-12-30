import React, { useState, useMemo } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoRepo } from '../../data/repositories/geoMarketRepo';
import { SearchBox } from '../../components/filters/Filters';
import { useRangeOverride, RangeOverridePicker } from './MarketViews';
import type { GeoLevel } from '../../types/geoMarket';
import type { DateRange } from '../../types';

export function MarketScopedTab({ title, hint, View }: {
  title: string; hint?: string;
  View: React.ComponentType<{ market: string; level: GeoLevel; range: DateRange }>;
}) {
  const { firm, range: globalRange } = useApp();
  const [level, setLevel] = useState<GeoLevel>('city');
  const [market, setMarket] = useState<string>('');
  const [search, setSearch] = useState('');
  const { range, isCustom, setCustomRange, reset } = useRangeOverride(market, globalRange);

  const fetcher = level === 'district' ? geoRepo.districts : geoRepo.cities;
  const { data } = useAsync(() => fetcher({ firm, from: globalRange?.from, to: globalRange?.to }), [firm, globalRange, level]);
  const markets = useMemo(() => (data?.rows || []).map((r) => r.market), [data]);
  const filtered = useMemo(() => markets.filter((m) => m.toLowerCase().includes(search.toLowerCase())), [markets, search]);

  React.useEffect(() => { if (!market && markets.length) setMarket(markets[0]); }, [markets]); // eslint-disable-line

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3 p-3">
        <div className="flex items-center gap-1">
          {(['city', 'district'] as GeoLevel[]).map((l) => (
            <button key={l} onClick={() => { setLevel(l); setMarket(''); }}
              className={`chip cursor-pointer text-xs capitalize ${level === l ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>{l}</button>
          ))}
        </div>
        <div className="w-52"><SearchBox value={search} onChange={setSearch} placeholder={`Filter ${level}…`} /></div>
        <select className="input min-w-[200px] text-sm" value={market} onChange={(e) => setMarket(e.target.value)}>
          {filtered.slice(0, 400).map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        {hint && <span className="text-xs text-[var(--text-4)]">{hint}</span>}
      </div>
      {market && <div className="card p-3"><RangeOverridePicker range={range} isCustom={isCustom} globalRange={globalRange} onSetRange={setCustomRange} onReset={reset} /></div>}
      {market ? <View market={market} level={level} range={range} /> : <p className="text-sm text-[var(--text-4)]">Select a {level} to view {title.toLowerCase()}.</p>}
    </div>
  );
}
