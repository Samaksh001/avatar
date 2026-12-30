import { ownBrand, useHasOwnBrand } from '../../app/company';
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import PIDashboard from './PIDashboard';
import ProductMaster from './ProductMaster';
import AvatarProductsTab from './AvatarProductsTab';
import WholesaleProductsTab from './WholesaleProductsTab';
import ClassificationRules from './ClassificationRules';
import StatusHistory from './StatusHistory';
import WeeklyActionsTab from './WeeklyActionsTab';
import ManualReviewTab from './ManualReviewTab';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { inr } from '../../utils/format';

type TabId = 'overview' | 'weekly' | 'review' | 'products' | 'rules' | 'history';
type ListId = 'master' | 'avatar' | 'wholesale' | 'unknown' | 'risk';
const TABS: { id: TabId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'weekly', label: 'This week' },
  { id: 'review', label: 'Needs your decision' },
  { id: 'products', label: 'All products' },
  { id: 'rules', label: 'Sorting rules' },
  { id: 'history', label: 'History' },
];
const LISTS: { id: ListId; label: string }[] = [
  { id: 'master', label: 'All' },
  { id: 'avatar', get label() { return ownBrand(); } },
  { id: 'wholesale', label: 'Wholesale' },
  { id: 'unknown', label: 'Not sorted yet' },
  { id: 'risk', label: 'Risky' },
];
const OLD: Record<string, { tab: TabId; list?: ListId; charts?: boolean }> = {
  dashboard: { tab: 'overview', charts: true },
  master: { tab: 'products', list: 'master' }, avatar: { tab: 'products', list: 'avatar' },
  wholesale: { tab: 'products', list: 'wholesale' }, unknown: { tab: 'products', list: 'unknown' },
  risk: { tab: 'products', list: 'risk' },
};

type NavFilter =
  | { tab: 'weekly'; action?: string; risk?: string; category?: string }
  | { tab: 'review'; reasonTag?: string }
  | { tab: 'avatar'; cat?: string; sub?: string };

export default function ProductIntelligencePage() {
  const hasOwn = useHasOwnBrand();
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = searchParams.get('tab') || '';
  const old = OLD[requested];
  const tab: TabId = old ? old.tab : (TABS.some((t) => t.id === requested) ? (requested as TabId) : 'overview');
  const listParam = searchParams.get('list');
  const list: ListId = old?.list || (LISTS.find((l) => l.id === listParam)?.id ?? 'master');
  const showCharts = !!old?.charts || searchParams.get('charts') === '1';
  const linkedItem = searchParams.get('item') || '';
  const linkedFirm = searchParams.get('itemFirm') || '';
  const [navFilter, setNavFilter] = useState<NavFilter | null>(null);

  const go = (next: { tab: TabId; list?: ListId; charts?: boolean }) => {
    const p = new URLSearchParams(searchParams);
    p.delete('item'); p.delete('itemFirm'); 
    p.set('tab', next.tab);
    if (next.list) p.set('list', next.list); else p.delete('list');
    if (next.charts) p.set('charts', '1'); else p.delete('charts');
    setSearchParams(p);
  };
  const navigateTo = (f: NavFilter) => {
    setNavFilter(f);
    if (f.tab === 'avatar') go({ tab: 'products', list: 'avatar' }); else go({ tab: f.tab });
  };
  const open = (t: TabId, l?: ListId) => { setNavFilter(null); go({ tab: t, list: l }); };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Products</h1>
        <p className="text-sm text-[var(--text-4)]">{hasOwn ? `Which products are ours (${ownBrand()}) and which we only trade, what` : 'What'} to push this week, and what needs a decision.</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-[var(--border)]">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => open(t.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t.id ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (showCharts
        ? (
          <div className="space-y-3">
            <button className="btn-ghost text-xs" onClick={() => open('overview')}>← Back to the short view</button>
            <PIDashboard onNavigate={navigateTo} />
          </div>
        )
        : <Overview onOpen={open} onCharts={() => go({ tab: 'overview', charts: true })} />)}
      {tab === 'weekly' && (
        <WeeklyActionsTab
          initialAction={navFilter?.tab === 'weekly' ? navFilter.action : undefined}
          initialRisk={navFilter?.tab === 'weekly' ? navFilter.risk : undefined}
          initialCategory={navFilter?.tab === 'weekly' ? navFilter.category : undefined}
        />
      )}
      {tab === 'review' && <ManualReviewTab initialReasonTag={navFilter?.tab === 'review' ? navFilter.reasonTag : undefined} />}
      {tab === 'products' && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {LISTS.filter((l) => hasOwn || l.id !== 'avatar' || list === 'avatar').map((l) => (
              <button key={l.id} onClick={() => open('products', l.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${list === l.id ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-3)]'}`}>
                {l.label}
              </button>
            ))}
          </div>
          {list === 'master' && (linkedItem
            ? <ProductMaster key={`${linkedFirm}::${linkedItem}`} initialSearch={linkedItem} initialOpenKey={linkedFirm ? `${linkedFirm.toLowerCase().trim()}::${linkedItem.toLowerCase().trim()}` : undefined} />
            : <ProductMaster />)}
          {list === 'avatar' && (
            <AvatarProductsTab
              initialCat={navFilter?.tab === 'avatar' ? navFilter.cat : undefined}
              initialSub={navFilter?.tab === 'avatar' ? navFilter.sub : undefined}
            />
          )}
          {list === 'wholesale' && <WholesaleProductsTab />}
          {list === 'unknown' && <ProductMaster filterClassification="Unknown" />}
          {list === 'risk' && <RiskProducts />}
        </div>
      )}
      {tab === 'rules' && <ClassificationRules />}
      {tab === 'history' && <StatusHistory />}
    </div>
  );
}

function Overview({ onOpen, onCharts }: { onOpen: (tab: TabId, list?: ListId) => void; onCharts: () => void }) {
  const hasOwn = useHasOwnBrand();
  const { firm, range } = useApp();
  const from = range?.from; const to = range?.to;
  const ov = useAsync(() => piRepo.overview(firm, from, to), [firm, from, to]);
  const wk = useAsync(() => piRepo.weeklyActions(firm, from, to), [firm, from, to]);
  if (ov.loading || wk.loading) return <Loading />;
  if (ov.error) return <ErrorState error={ov.error} onRetry={ov.reload} />;
  if (wk.error) return <ErrorState error={wk.error} onRetry={wk.reload} />;
  const o = ov.data; const s = wk.data?.summary;
  if (!o || !s) return null;
  const by = (a: string) => s.byAction?.[a] || 0;
  const stuckValue = (s.slowMovingStockValue || 0) + (s.deadStockValue || 0);
  const cards: { title: string; big: string; small: string; hint: string; tone: string; open: () => void }[] = [
    {
      title: 'Push this week', big: String(by('Push This Week')), small: `products · ${by('Reorder Watch')} to re-order soon`,
      hint: 'Selling well and in stock. Ask salesmen to offer these first.', tone: 'text-emerald-600 dark:text-emerald-400', open: () => onOpen('weekly'),
    },
    {
      title: 'Needs your decision', big: String(by('Manual Review Needed')), small: 'products',
      hint: 'The app could not decide: not sorted, tags that clash, or a cost problem.', tone: 'text-[var(--accent-text)]', open: () => onOpen('review'),
    },
    {
      title: 'Money stuck in stock', big: inr(stuckValue, { compact: true }), small: `slow + dead stock · ${by('Do Not Push') + by('Clear Slowly')} to clear or not push`,
      hint: 'Stock that is not moving. Clear it slowly; do not order more.', tone: 'text-amber-600 dark:text-amber-400', open: () => onOpen('products', 'risk'),
    },
    {
      title: 'Not sorted yet', big: String(o.unclassified || 0), small: `of ${o.totalItems || 0} products`,
      hint: hasOwn ? `Not marked ${ownBrand()} or wholesale, so they are left out of ${ownBrand()} figures.` : 'No own brand is set, so sorting is not needed. They are scored like the rest.', tone: 'text-[var(--text)]', open: () => onOpen('products', 'unknown'),
    },
  ];
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c) => (
          <button key={c.title} type="button" onClick={c.open}
            className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left transition-shadow hover:shadow-[var(--sh-2)]">
            <div className="text-sm font-semibold text-[var(--text)]">{c.title}</div>
            <div className={`mt-1.5 text-2xl font-bold tabular-nums ${c.tone}`}>{c.big}</div>
            <div className="text-xs text-[var(--text-3)]">{c.small}</div>
            <div className="mt-2 text-xs leading-snug text-[var(--text-4)]">{c.hint}</div>
          </button>
        ))}
      </div>
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          {hasOwn && <span><span className="text-[var(--text-4)]">{ownBrand()} sold</span> <b className="tabular-nums">{inr(o.samakhSalesValue, { compact: true })}</b></span>}
          <span><span className="text-[var(--text-4)]">Wholesale sold</span> <b className="tabular-nums">{inr(o.wholesaleSalesValue, { compact: true })}</b></span>
          {hasOwn && <span><span className="text-[var(--text-4)]">{ownBrand()} stock</span> <b className="tabular-nums">{inr(o.samakhStockValue, { compact: true })}</b></span>}
          <span><span className="text-[var(--text-4)]">Sorted</span> <b className="tabular-nums">{o.classified} of {o.totalItems}</b></span>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-outline text-xs" onClick={onCharts}>Show charts</button>
          {hasOwn && <button className="btn-ghost text-xs" onClick={() => onOpen('products', 'avatar')}>{ownBrand()} products</button>}
          <button className="btn-ghost text-xs" onClick={() => onOpen('products', 'wholesale')}>Wholesale products</button>
          <button className="btn-ghost text-xs" onClick={() => onOpen('rules')}>Sorting rules</button>
        </div>
      </div>
    </div>
  );
}

function RiskProducts() {
  const RISK = ['All Risk Products', 'Complaint Issue', 'Product Issue', 'Cost Issue', 'Do Not Push', 'Dead Stock', 'Slow Moving'] as const;
  const [activeStatus, setActiveStatus] = useState<string>('All Risk Products');
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {RISK.map((s) => (
          <button key={s} onClick={() => setActiveStatus(s)}
            className={`chip cursor-pointer ${activeStatus === s ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-3)]'}`}>
            {s === 'All Risk Products' ? 'All risky' : s}
          </button>
        ))}
      </div>
      <ProductMaster initialStatusFilter={activeStatus === 'All Risk Products' ? undefined : activeStatus}
        anyOfStatuses={RISK.filter((s) => s !== 'All Risk Products')} />
    </div>
  );
}
