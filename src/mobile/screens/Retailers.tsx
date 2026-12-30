import React, { Suspense, lazy, useMemo, useState } from 'react';
import { useKeptState } from '../keepPlace';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { reportRepo } from '../../data/repositories/reportRepo';
import { retailerPrestigeRepo } from '../../data/repositories/retailerPrestigeRepo';
import { RetailerTierIdentity } from '../../components/retailerPrestige/RetailerTierIdentity';
import type { RetailerListResponse } from '../../types/retailer';
import { EmptyState, FilterChips, InlineError, ListRow, MCard, Notice, SearchBar, SelectPill, Skeleton } from '../ui';
import { inr, isoToTimeAgo } from '../../utils/format';
import { useOutbox } from '../offline/outbox';
import { readPack, writePack } from '../offline/db';
import { useRegisterRefresh } from '../usePullToRefresh';
import { PeriodBar } from '../PeriodBar';
import { usePeriod, rangeSoFar } from '../period';
import { FACTS, GroupedView } from './ReportView';
import { retailerIdFor } from '../retailerId';
import { ShopsInOtherCompany } from '../phoneCompany';
import { BrandSheet } from '../BrandSheet';
import { salesTargetsRepo } from '../../data/repositories/salesTargetsRepo';
import { metricLabel } from '../../types/salesTargets';
import { currentSalesTargets, nameKey, targetPct, targetTone } from '../components/salesmanTarget';

const AreaMap = lazy(() => import('./AreaMap'));

type View = 'list' | 'sales' | 'map';
const VIEWS: { key: View; label: string }[] = [
  { key: 'list', label: 'Retailers' },
  { key: 'sales', label: 'Sales report' },
  { key: 'map', label: 'Map' },
];

export default function Retailers() {
  const [sp, setSp] = useSearchParams();
  const forStatement = sp.get('for') === 'statement';
  const asked = sp.get('v');
  const view: View = asked === 'sales' || asked === 'map' ? asked : 'list';
  const setView = (next: View) => {
    const p = new URLSearchParams();
    if (next !== 'list') p.set('v', next);
    setSp(p, { replace: true });
  };
  return (
    <div className="space-y-3">
      {!forStatement && <FilterChips options={VIEWS} value={view} onChange={setView} />}
      {view === 'sales' ? <SalesReport />
        : view === 'map' ? <Suspense fallback={<Skeleton rows={6} />}><AreaMap /></Suspense>
        : <RetailerList forStatement={forStatement} />}
    </div>
  );
}

const REPORTS: { key: 'sales' | 'receipts' | 'returns'; label: string }[] = [
  { key: 'sales', label: 'Sales' },
  { key: 'receipts', label: 'Collections' },
  { key: 'returns', label: 'Returns' },
];

function SalesReport() {
  const { firm } = useApp();
  const { user } = useAuth();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const askedReport = sp.get('r');
  const report = REPORTS.some((r) => r.key === askedReport) ? (askedReport as 'sales' | 'receipts' | 'returns') : 'sales';
  const salesman = /salesman/i.test(user?.role || '');
  return (
    <div className="space-y-3">
      <SelectPill label="Report" value={report} options={REPORTS}
        onChange={(next) => { const p = new URLSearchParams(); p.set('v', 'sales'); if (next !== 'sales') p.set('r', next); setSp(p, { replace: true }); }} />
      <GroupedView key={report} def={FACTS[report]} firstGroup="ledger" keepParams={['v', 'r']}
        hideDims={salesman ? ['salesmen', 'directLedgerGroup'] : []}
        onOpenParty={(name) => nav(`/m/retailer/${encodeURIComponent(retailerIdFor(firm, name))}`)} />
    </div>
  );
}

type Show = 'all' | 'due' | 'quiet';
const SHOWS: { key: Show; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'due', label: 'Owe money' },
  { key: 'quiet', label: 'No bill in 45 days' },
];
type SortKey = 'sales' | 'due' | 'name';
const norm = (s: string) => (s || '').trim().toLowerCase();

function lastBill(days: number | null | undefined): string {
  if (days == null) return 'No bill yet';
  if (days <= 0) return 'Billed today';
  if (days === 1) return 'Last bill yesterday';
  return `Last bill ${days} days ago`;
}

function SalesmanStrip({ name, onClear }: { name: string; onClear: () => void }) {
  const { firm } = useApp();
  const targets = useAsync(() => salesTargetsRepo.list(firm, 'salesman'), [firm]);
  const t = name === 'Unassigned' ? undefined : currentSalesTargets(targets.data?.rows).get(nameKey(name));
  return (
    <div className="flex items-center gap-2 rounded-[var(--r-lg)] border border-[var(--accent-line)] bg-[var(--accent-soft-2)] py-2 pl-4 pr-2">
      <div className="min-w-0 flex-1">
        <div className="break-words text-[14.5px] font-semibold text-[var(--text)]">{name === 'Unassigned' ? 'Shops with no salesman' : `${name}'s shops`}</div>
        <div className="break-words text-[12.5px] text-[var(--text-3)]">
          {t ? <><b className={`font-semibold ${targetTone(t)}`}>{targetPct(t)}%</b> of {metricLabel(t.metric, true).toLowerCase()} target · {inr(t.actual)} of {inr(t.targetAmount)}</>
            : targets.loading ? 'Checking his target…' : name === 'Unassigned' ? 'No salesman linked to these shops yet' : 'No target set for him now'}
        </div>
      </div>
      <button type="button" onClick={onClear} className="min-h-11 shrink-0 px-2 text-[13px] font-semibold text-[var(--accent-text)]">Show all</button>
    </div>
  );
}

function RetailerList({ forStatement }: { forStatement: boolean }) {
  const { firm } = useApp();
  const { user } = useAuth();
  const online = useOutbox((s) => s.online);
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const onlySalesman = sp.get('salesman');
  const onlyMember = sp.get('member');
  const clearSalesman = () => { const p = new URLSearchParams(sp); p.delete('salesman'); p.delete('member'); setSp(p, { replace: true }); };
  const whose: 'mine' | 'all' = sp.get('shops') === 'all' ? 'all' : 'mine';
  const setWhose = (next: 'mine' | 'all') => { const p = new URLSearchParams(sp); if (next === 'all') p.set('shops', 'all'); else p.delete('shops'); setSp(p, { replace: true }); };
  const period = usePeriod((s) => s.period);
  const range = rangeSoFar(period);
  const [q, setQ] = useKeptState('q', '');
  const [show, setShow] = useKeptState<Show>('show', 'all');
  const [sort, setSort] = useKeptState<SortKey>('sort', 'sales');
  const [brand, setBrand] = useKeptState<string | null>('brand', null);
  const [buys, setBuys] = useKeptState<'yes' | 'no'>('buys', 'yes');
  const [brandOpen, setBrandOpen] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);

  const { data, loading, error, reload } = useAsync(async (): Promise<RetailerListResponse> => {
    if (!online) {
      if (!user?.id) throw new Error('Sign in to browse saved retailers offline.');
      const pack = await readPack<RetailerListResponse>(user.id, firm, 'retailers');
      if (pack) { setCachedAt(pack.cachedAt); return pack.data; }
      return retailerRepo.listAll({ firm, sort: 'totalSales', from: range.from, to: range.to } as any);
    }
    setCachedAt(null);
    const fresh = await retailerRepo.listAll({ firm, sort: 'totalSales', from: range.from, to: range.to, ...(whose === 'all' ? { scope: 'all' } : {}) } as any);
    if (user?.id && whose === 'mine') writePack({ ownerUserId: user.id, firm, kind: 'retailers', role: user.role, data: fresh }).catch(() => {  });
    return fresh;
  }, [firm, online, user?.id, range.from, range.to, whose]);

  const brandSales = useAsync(async () => {
    if (!brand) return null;
    const rep = await reportRepo.grouped({ firm, range, fact: 'sales', groupBy: 'ledger', filters: [{ field: 'rootStockGroup', values: [brand] }], compareWith: 'none' });
    return new Map((rep.rows || []).map((r) => [norm(r.name), r.amount]));
  }, [firm, brand, range.from, range.to]);

  const { data: tierDefs } = useAsync(() => retailerPrestigeRepo.tiers(firm), [firm]);
  const { data: tierAssignments } = useAsync(() => retailerPrestigeRepo.assignments(firm), [firm]);
  const tierByRetailer = useMemo(() => {
    const tierMeta = new Map((tierDefs?.rows || []).map((t) => [t.tier_key, t]));
    const m = new Map<string, { tierName: string; visualToken: any }>();
    for (const a of tierAssignments?.rows || []) {
      if (!a.approved_tier_key) continue;
      const t = tierMeta.get(a.approved_tier_key);
      m.set(`${a.firm}::${a.retailer_ledger_name}`, { tierName: t?.name || a.approved_tier_key, visualToken: t?.visual_token });
    }
    return m;
  }, [tierDefs, tierAssignments]);

  const bought = brandSales.data || null;
  const rows = useMemo(() => {
    let r = data?.rows || [];
    if (onlyMember) r = r.filter((x) => String(x.teamOwnerId ?? '') === onlyMember);
    else if (onlySalesman) r = r.filter((x) => nameKey(x.salesman || 'Unassigned') === nameKey(onlySalesman));
    const needle = q.trim().toLowerCase();
    if (needle) r = r.filter((x) => x.ledgerName.toLowerCase().includes(needle) || (x.address || '').toLowerCase().includes(needle) || (x.mobile || '').includes(needle));
    if (show === 'due') r = r.filter((x) => x.outstanding > 0);
    else if (show === 'quiet') r = r.filter((x) => x.inactiveDays == null || x.inactiveDays > 45);
    if (brand && bought) r = r.filter((x) => (buys === 'yes') === ((bought.get(norm(x.ledgerName)) || 0) > 0));
    const copy = [...r];
    if (sort === 'name') copy.sort((a, b) => a.ledgerName.localeCompare(b.ledgerName));
    else if (sort === 'due') copy.sort((a, b) => b.outstanding - a.outstanding);
    else if (brand && bought && buys === 'yes') copy.sort((a, b) => (bought.get(norm(b.ledgerName)) || 0) - (bought.get(norm(a.ledgerName)) || 0));
    else copy.sort((a, b) => b.totalSales - a.totalSales);
    return copy;
  }, [data, q, show, sort, brand, bought, buys, onlySalesman, onlyMember]);

  const totalDue = rows.reduce((s, x) => s + Math.max(0, x.outstanding || 0), 0);
  const loadedCount = (data?.rows || []).length;
  const serverCount = Number(data?.total) || loadedCount;
  const narrowed = !!(q.trim() || show !== 'all' || brand || onlySalesman || onlyMember);
  const totalSales = rows.reduce((s, x) => s + (x.totalSales || 0), 0);
  const brandTotal = brand && bought && buys === 'yes' ? rows.reduce((s, x) => s + (bought.get(norm(x.ledgerName)) || 0), 0) : 0;
  const busy = loading || (!!brand && brandSales.loading);
  const salesman = /salesman/i.test(user?.role || '');

  useRegisterRefresh(() => { reload(); brandSales.reload(); });

  return (
    <div className="space-y-3">
      {forStatement && <Notice tone="blue">Tap a retailer to see and send their account statement.</Notice>}
      {onlySalesman && <SalesmanStrip name={onlySalesman} onClear={clearSalesman} />}
      {salesman && !onlySalesman && !onlyMember && (data?.canSeeAll || whose === 'all') && (
        <FilterChips options={[{ key: 'mine', label: 'My shops' }, { key: 'all', label: 'All shops' }]} value={whose} onChange={setWhose} />
      )}
      <PeriodBar />
      <SearchBar value={q} onChange={setQ} placeholder="Search retailer, address or phone" />
      <FilterChips options={SHOWS} value={show} onChange={setShow} />
      <div className="flex items-center gap-2">
        <button onClick={() => setBrandOpen(true)}
          className={`flex min-h-11 min-w-0 items-center gap-1.5 rounded-full border px-3.5 text-[13.5px] font-semibold ${brand ? 'border-[var(--accent-line)] bg-[var(--accent-soft-2)] text-[var(--accent-text)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>
          <span className="break-words">{brand ? `Brand: ${brand}` : 'Brand'}</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        <div className="flex-1" />
        <SelectPill label="Sort by" value={sort} onChange={setSort}
          options={[{ key: 'sales', label: brand && buys === 'yes' ? `Most ${brand}` : 'Most sales' }, { key: 'due', label: 'Most due' }, { key: 'name', label: 'A–Z' }]} />
      </div>
      {brand && (
        <div className="flex items-center gap-2">
          <FilterChips options={[{ key: 'yes', label: `Buy ${brand}` }, { key: 'no', label: `Don't buy ${brand}` }]} value={buys} onChange={setBuys} />
          <button onClick={() => setBrand(null)} className="min-h-11 shrink-0 px-2 text-[13px] font-semibold text-[var(--accent-text)]">Clear</button>
        </div>
      )}

      {cachedAt && data && <Notice>Offline. Showing the list saved {isoToTimeAgo(cachedAt)}; it refreshes by itself once you're back online.</Notice>}
      {brandSales.error && <InlineError error={brandSales.error} onRetry={brandSales.reload} />}

      {busy ? <Skeleton rows={8} /> : error ? <InlineError error={error} onRetry={reload} /> : (
        <>
          <section className="grid grid-cols-2 overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--border-soft)] shadow-[var(--sh-1)]" style={{ gap: 1 }}>
            <div className="bg-[var(--surface)] px-4 py-3">
              <div className="text-[12.5px] text-[var(--text-3)]">{rows.length.toLocaleString('en-IN')} retailer{rows.length === 1 ? '' : 's'}</div>
              <div className="mt-1 font-[family-name:var(--f-display)] text-[19px] font-semibold tabular-nums">{inr(brandTotal || totalSales)}</div>
              <div className="mt-0.5 text-[11.5px] text-[var(--text-4)]">{brandTotal ? `${brand} bought` : 'bought'} in this period</div>
            </div>
            <div className="bg-[var(--surface)] px-4 py-3">
              <div className="text-[12.5px] text-[var(--text-3)]">Owe now</div>
              <div className="mt-1 font-[family-name:var(--f-display)] text-[19px] font-semibold tabular-nums text-[var(--bad)]">{inr(totalDue)}</div>
              <div className="mt-0.5 text-[11.5px] text-[var(--text-4)]">{rows.filter((x) => x.outstanding > 0).length.toLocaleString('en-IN')} of these {rows.length.toLocaleString('en-IN')} shops</div>
            </div>
          </section>
          <div className="px-1 text-[12px] text-[var(--text-4)]">
            {loadedCount < serverCount
              ? `This saved list has ${loadedCount.toLocaleString('en-IN')} of ${serverCount.toLocaleString('en-IN')} shops. Open it with internet to load them all.`
              : narrowed
                ? `Both totals add up the ${rows.length.toLocaleString('en-IN')} shops that match, out of ${serverCount.toLocaleString('en-IN')} in this list.`
                : `Both totals add up all ${serverCount.toLocaleString('en-IN')} shops in this list.`}
          </div>
          {rows.length === 0 ? (
            !q.trim() && show === 'all' && !brand && salesman && (data?.rows || []).length === 0
              ? (/senior/i.test(user?.role || '')
                ? <EmptyState icon="search" title="No shops for your team in this company" sub="The Team tab shows each of your salesmen and what is missing, in words you can pass to the office." />
                : <ShopsInOtherCompany fallback={<EmptyState icon="search" title="No shops of yours in this company" sub="Your shops are your Tally group's shops (with its route groups) and the shops the office gave you. If they are missing, tell the office: they set this on the People page." />} />)
              : <EmptyState icon="search" title="No retailers match" sub={brand ? (buys === 'yes' ? `None of these bought ${brand} in this period.` : `Every one of these bought ${brand} in this period.`) : 'Take a filter off, or search for something else.'} />
          ) : (
            <MCard>
              {rows.slice(0, 150).map((r) => {
                const tier = tierByRetailer.get(`${r.firm}::${r.ledgerName}`);
                const fromBrand = brand && bought ? bought.get(norm(r.ledgerName)) || 0 : 0;
                return (
                  <ListRow key={r.id} title={r.ledgerName}
                    subtitle={<span className="flex items-center gap-1.5">
                      {tier && <RetailerTierIdentity compact showScore={false} tierName={tier.tierName} visualToken={tier.visualToken} />}
                      <span className="break-words">{[r.oldBookOnly ? 'Only in the old book' : lastBill(r.inactiveDays), r.notMine ? `of ${r.ownerLabel || 'another salesman'}` : salesman ? null : r.salesman || 'No salesman'].filter(Boolean).join(' · ')}</span>
                    </span>}
                    right={inr(brand && buys === 'yes' ? fromBrand : r.totalSales)}
                    rightSub={r.outstanding > 0 ? <span className="text-[var(--bad)]">{inr(r.outstanding)} due</span> : brand && buys === 'yes' ? brand : undefined}
                    onClick={r.oldBookOnly ? undefined : () => nav(`/m/retailer/${encodeURIComponent(r.id)}${forStatement ? '?statement=1' : ''}`)} />
                );
              })}
            </MCard>
          )}
          {rows.length > 150 && <div className="pb-2 text-center text-[12px] text-[var(--text-4)]">Showing the first 150. Search or filter to find the rest.</div>}
        </>
      )}

      <BrandSheet open={brandOpen} onClose={() => setBrandOpen(false)} firm={firm} range={range} current={brand}
        onPick={(name) => { setBrand(name); setBuys('yes'); setBrandOpen(false); }} />
    </div>
  );
}
