import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/filters/Filters';
import GeoMapTab from '../geo-market/GeoMapTab';
import TerritoryDashboardTab from './TerritoryDashboardTab';
import RetailerDepthTab from './RetailerDepthTab';
import ProductDistributionTab from './ProductDistributionTab';
import CrossSellTab from './CrossSellTab';
import WholesaleToAvatarTab from './WholesaleToAvatarTab';
import ProductRollupTab from './ProductRollupTab';
import SalespersonTab from './SalespersonTab';
import UnderstandingTab from './UnderstandingTab';
import ShopsToVisitTab from './ShopsToVisitTab';
import { GeoMarketTable } from '../geo-market/GeoMarketTable';
import RangeKeeperTab from '../geo-market/RangeKeeperTab';
import OpportunityEngineTab from '../geo-market/OpportunityEngineTab';
import SuggestionsTab from '../geo-market/SuggestionsTab';
import DiagnosticsTab from '../geo-market/DiagnosticsTab';
import OverrideManagerTab from '../geo-market/OverrideManagerTab';
import { MarketDetailDrawer } from '../geo-market/MarketDetailDrawer';
import { MarketScopedTab } from '../geo-market/MarketScopedTab';
import { MarketSummaryView, MarketLedgersView, MarketProductsView, MarketAvatarView, MarketWholesaleView } from '../geo-market/MarketViews';
import type { GeoLevel } from '../../types/geoMarket';

const TABS = [
  { id: 'shops', label: 'Shops to visit' },
  { id: 'map', label: 'Map' },
  { id: 'territory', label: 'Territory Dashboard' },
  { id: 'cities', label: 'City Intelligence' },
  { id: 'districts', label: 'District Intelligence' },
  { id: 'depth', label: 'Retailer Depth & Width' },
  { id: 'productDist', label: 'Product Distribution' },
  { id: 'productRollup', label: 'Product Roll-up' },
  { id: 'crossSell', label: 'Cross-Sell / Upsell' },
  { id: 'w2s', label: 'Wholesale → Avatar' },
  { id: 'rangeKeeper', label: 'Range Keeper Presence' },
  { id: 'opportunity', label: 'Opportunity Engine' },
  { id: 'suggestions', label: 'PI Suggestions' },
  { id: 'salesperson', label: 'Salesperson Intelligence' },
  { id: 'diagnostics', label: 'Address Diagnostics' },
  { id: 'overrides', label: 'Address Overrides' },
  { id: 'understand', label: 'Understanding' },
  { id: 'summary', label: 'Town summary' },
  { id: 'ledgers', label: 'Shops in the town' },
  { id: 'products', label: 'Products in the town' },
  { id: 'avatar', label: 'Avatar in the town' },
  { id: 'wholesale', label: 'Wholesale in the town' },
] as const;
type TabId = typeof TABS[number]['id'];
const TAB_LABELS = Object.fromEntries(TABS.map((t) => [t.id, t.label])) as Record<TabId, string>;

const GROUPS: { id: string; label: string; tabs: TabId[] }[] = [
  { id: 'where', label: 'Where', tabs: ['territory', 'map', 'cities', 'districts'] },
  { id: 'who', label: 'Who', tabs: ['depth', 'salesperson', 'rangeKeeper'] },
  { id: 'what', label: 'What', tabs: ['productDist', 'productRollup', 'crossSell', 'w2s'] },
  { id: 'town', label: 'One town', tabs: ['summary', 'ledgers', 'products', 'avatar', 'wholesale'] },
  { id: 'act', label: 'Act on it', tabs: ['opportunity', 'suggestions'] },
  { id: 'quality', label: 'Data quality', tabs: ['diagnostics', 'overrides', 'understand'] },
];
const TAB_TO_GROUP = Object.fromEntries(GROUPS.flatMap((g) => g.tabs.map((id) => [id, g.id]))) as Record<TabId, string>;
const DEFAULT_TAB: TabId = 'shops';
const ADVANCED_FIRST_TAB: TabId = 'territory';

function isTabId(value: string | null): value is TabId {
  return !!value && value in TAB_LABELS;
}

export default function GeoDistributionPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab');
  const tab: TabId = isTabId(requested) ? requested : DEFAULT_TAB;
  const advanced = tab !== 'shops';
  const activeGroup = GROUPS.find((g) => g.id === TAB_TO_GROUP[tab]) || GROUPS[0];

  const [detail, setDetail] = useState<{ market: string; level: GeoLevel } | null>(null);
  const open = (market: string, level: GeoLevel) => setDetail({ market, level });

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
      { }
      <PageHeader
        title={advanced ? 'Geo: maps and tables' : 'Shops to visit'}
        subtitle={advanced
          ? 'Every map and table from the ledger addresses.'
          : 'Who to visit and what to offer them, most money first. Give a shop to a salesman and it shows on his phone; it ticks itself when the shop is billed.'}
        right={
          <button type="button" className="btn-outline text-sm" onClick={() => goToTab(advanced ? 'shops' : ADVANCED_FIRST_TAB)} aria-expanded={advanced}>
            {advanced ? '← Shops to visit' : 'Maps and tables →'}
          </button>
        }
      />

      { }
      {advanced && (
        <>
          <nav className="module-view-switcher" aria-label="Geo distribution view groups">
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
              <button key={id} onClick={() => goToTab(id)}
                className={`shrink-0 px-3.5 py-2.5 text-sm font-medium transition-colors ${tab === id ? 'border-b-2 border-[var(--accent)] text-[var(--accent-text)]' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`}>
                {TAB_LABELS[id]}
              </button>
            ))}
          </div>
        </>
      )}

      <div>
        {tab === 'shops' && <ShopsToVisitTab onFixAddresses={() => goToTab('diagnostics')} />}
        {tab === 'map' && <GeoMapTab onOpen={open} />}
        {tab === 'territory' && <TerritoryDashboardTab onOpen={open} />}
        {tab === 'cities' && <GeoMarketTable level="city" onOpenMarket={(m) => open(m, 'city')} />}
        {tab === 'districts' && <GeoMarketTable level="district" onOpenMarket={(m) => open(m, 'district')} />}
        {tab === 'depth' && <RetailerDepthTab />}
        {tab === 'productDist' && <ProductDistributionTab />}
        {tab === 'productRollup' && <ProductRollupTab />}
        {tab === 'crossSell' && <CrossSellTab />}
        {tab === 'w2s' && <WholesaleToAvatarTab />}
        {tab === 'rangeKeeper' && <RangeKeeperTab />}
        {tab === 'opportunity' && <OpportunityEngineTab />}
        {tab === 'suggestions' && <SuggestionsTab />}
        {tab === 'salesperson' && <SalespersonTab />}
        {tab === 'diagnostics' && <DiagnosticsTab />}
        {tab === 'overrides' && <OverrideManagerTab />}
        {tab === 'summary' && <MarketScopedTab title="Town summary" View={MarketSummaryView} />}
        {tab === 'ledgers' && <MarketScopedTab title="Shops in the town" hint="Click a shop for its bills." View={MarketLedgersView} />}
        {tab === 'products' && <MarketScopedTab title="Products in the town" View={MarketProductsView} />}
        {tab === 'avatar' && <MarketScopedTab title="Avatar products in the town" View={MarketAvatarView} />}
        {tab === 'wholesale' && <MarketScopedTab title="Wholesale products in the town" View={MarketWholesaleView} />}
        {tab === 'understand' && <UnderstandingTab onNavigate={(id) => isTabId(id) && goToTab(id)} />}
      </div>

      <MarketDetailDrawer market={detail?.market || null} level={detail?.level || 'city'} onClose={() => setDetail(null)} />
    </div>
  );
}
