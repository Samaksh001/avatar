import { ownOr } from '../../app/company';
import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/filters/Filters';
import BusinessGlance from './BusinessGlance';
import GeoSalesTab from './GeoSalesTab';
import ProductMarketTab from './ProductMarketTab';
import CategoryMarketTab from './CategoryMarketTab';
import StrongMarketsTab from './StrongMarketsTab';
import WeakMarketsTab from './WeakMarketsTab';
import MarketGapTab from './MarketGapTab';
import MarketOpportunityTab from './MarketOpportunityTab';
import MarketRiskTab from './MarketRiskTab';
import RangeKeeperPresenceTab from './RangeKeeperPresenceTab';
import MarketDiagnosticsTab from './MarketDiagnosticsTab';
import MarketOverridesTab from './MarketOverridesTab';
import { MarketDrilldownDrawer } from './MarketDrilldownDrawer';

const TABS = [
  { id: 'overview',     label: 'Overview' },
  { id: 'city',         label: 'City-wise' },
  { id: 'district',     label: 'District-wise' },
  { id: 'product',      label: 'Product-Market Performance' },
  { id: 'category',     label: 'Category-Market Performance' },
  { id: 'strong',       label: 'Strong Markets' },
  { id: 'weak',         label: 'Weak Markets' },
  { id: 'gap',          label: 'Market Gap Report' },
  { id: 'opportunity',  label: 'Market Opportunity Report' },
  { id: 'risk',         label: 'Market Risk Report' },
  { id: 'rangeKeeper',  label: 'Range Keeper Presence' },
  { id: 'diagnostics',  label: 'Market Diagnostics' },
  { id: 'overrides',    label: 'Market Overrides' },
] as const;
type TabId = typeof TABS[number]['id'];
const TAB_LABELS = Object.fromEntries(TABS.map((t) => [t.id, t.label])) as Record<TabId, string>;

const GROUPS: { id: string; label: string; tabs: TabId[] }[] = [
  { id: 'overview', label: 'Overview', tabs: ['overview'] },
  { id: 'strength', label: 'Strong & weak markets', tabs: ['strong', 'weak', 'gap'] },
  { id: 'what', label: 'What sells where', tabs: ['category'] },
  { id: 'risk', label: 'Do not push', tabs: ['risk'] },
  { id: 'advanced', label: 'Advanced (same as Geo)', tabs: ['city', 'district', 'product', 'opportunity', 'rangeKeeper', 'diagnostics', 'overrides'] },
];
const TAB_TO_GROUP = Object.fromEntries(GROUPS.flatMap((g) => g.tabs.map((id) => [id, g.id]))) as Record<TabId, string>;
const DEFAULT_TAB: TabId = 'overview';

function isTabId(value: string | null): value is TabId {
  return !!value && value in TAB_TO_GROUP;
}

export default function MarketIntelligencePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab');
  const tab: TabId = isTabId(requested) ? requested : DEFAULT_TAB;
  const activeGroup = GROUPS.find((g) => g.id === TAB_TO_GROUP[tab]) || GROUPS[0];
  const [drilldownMarket, setDrilldownMarket] = useState<string | null>(null);

  const goToTab = (id: TabId) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', id);
    setSearchParams(next);
  };
  const goToGroup = (groupId: string) => {
    const group = GROUPS.find((g) => g.id === groupId);
    if (group) goToTab(group.tabs[0]);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Market Intelligence"
        subtitle={ownOr('Where Avatar sells, where it should sell more, and where it must not push — driven by Product Intelligence status', 'Where your goods sell, where they should sell more, and what must not be pushed — driven by Product Intelligence status')}
      />

      <nav className="module-view-switcher" aria-label="Market intelligence view groups">
        <span className="module-view-set">
          {GROUPS.map((g) => (
            <button key={g.id} onClick={() => goToGroup(g.id)}
              className={`module-view-link ${activeGroup.id === g.id ? 'is-active' : ''}`}>
              {g.label}
            </button>
          ))}
        </span>
      </nav>

      <div className="flex gap-0.5 overflow-x-auto border-b border-[var(--border)]">
        {activeGroup.tabs.map((id) => (
          <button
            key={id}
            onClick={() => goToTab(id)}
            className={`shrink-0 px-3.5 py-2.5 text-sm font-medium transition-colors ${
              tab === id ? 'border-b-2 border-[var(--accent)] text-[var(--accent-text)]' : 'text-[var(--text-3)] hover:text-[var(--text)]'
            }`}
          >
            {TAB_LABELS[id]}
          </button>
        ))}
      </div>

      {activeGroup.id === 'advanced' && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-3)]">
          These tables repeat <Link to="/geo-distribution" className="font-semibold text-[var(--accent-text)] hover:underline">Geo: where we sell</Link> with slightly different maths. They are kept here so nothing is lost; for who to visit and what to offer, use Geo's Shops to visit.
        </div>
      )}

      <div>
        {tab === 'overview'    && <BusinessGlance />}
        {tab === 'city'        && <GeoSalesTab level="city" onOpenMarket={setDrilldownMarket} />}
        {tab === 'district'    && <GeoSalesTab level="district" onOpenMarket={setDrilldownMarket} />}
        {tab === 'product'     && <ProductMarketTab />}
        {tab === 'category'    && <CategoryMarketTab />}
        {tab === 'strong'      && <StrongMarketsTab />}
        {tab === 'weak'        && <WeakMarketsTab />}
        {tab === 'gap'         && <MarketGapTab />}
        {tab === 'opportunity' && <MarketOpportunityTab />}
        {tab === 'risk'        && <MarketRiskTab />}
        {tab === 'rangeKeeper' && <RangeKeeperPresenceTab />}
        {tab === 'diagnostics' && <MarketDiagnosticsTab />}
        {tab === 'overrides'   && <MarketOverridesTab />}
      </div>

      <MarketDrilldownDrawer market={drilldownMarket} onClose={() => setDrilldownMarket(null)} />
    </div>
  );
}
