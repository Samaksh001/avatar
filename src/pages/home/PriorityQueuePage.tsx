import React from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { Loading } from '../../components/common/States';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { dispatchRepo } from '../../data/repositories/dispatchShortageRepo';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { productStrategyRepo } from '../../data/repositories/productStrategyRepo';
import { loadNeedsYou } from './needsYouApi';
import { NeedsYouList, countActions } from './NeedsYouToday';

export default function PriorityQueuePage() {
  const { firm, range } = useApp();
  const { data: needs, loading: needsLoading, error: needsError, reload: reloadNeeds } = useAsync(() => loadNeedsYou(firm), [firm]);
  const { data: credit, loading: l1 } = useAsync(() => creditControlRepo.overview(firm).catch(() => null), [firm]);
  const { data: dispatch, loading: l2 } = useAsync(() => dispatchRepo.overview(firm).catch(() => null), [firm]);
  const { data: retailers, loading: l3 } = useAsync(() => retailerRepo.overview(firm, range).catch(() => null), [firm, range]);
  const { data: productForecast, loading: l4 } = useAsync(() => productStrategyRepo.report(firm).catch(() => null), [firm]);
  if ((l1 || l2 || l3 || l4) && needsLoading) return <Loading label="Loading priorities…" />;

  const extras = countActions({
    c: credit?.cards, d: dispatch?.cards, r: retailers?.cards,
    highStockoutRisk: productForecast?.cards?.highStockoutRisk || 0,
    riskProducts: (productForecast?.forecasts || []).filter((f) => f.stockoutRisk === 'High').sort((a, b) => b.salesValue - a.salesValue).map((f) => f.tallyName),
  });

  return <section className="mx-auto max-w-4xl space-y-5">
    <header>
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--accent-text)]">Dashboard</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">Priorities</h1>
      <p className="mt-1 text-sm text-[var(--text-3)]">Everything that needs you, by name. Call or WhatsApp the shop, take a promise, give it to a salesman, or open the shop or order.</p>
    </header>
    <NeedsYouList title="Needs you today" compact={false} data={needs} loading={needsLoading} error={needsError} reload={reloadNeeds} extras={extras} />
  </section>;
}
