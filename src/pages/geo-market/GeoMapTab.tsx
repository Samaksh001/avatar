import { ownOr } from '../../app/company';
import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoRepo } from '../../data/repositories/geoMarketRepo';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { inr, numFmt } from '../../utils/format';
import { GeoStatBand } from './GeoComponents';
import { useAdvancedFilters, AdvancedFilterBuilder, AdvancedFiltersButton, FilterChips } from '../../components/filters/AdvancedFilters';
import { reportService } from '../../services';
import { salesmanGroupsFromPaths } from '../../components/people/SalesmanGroupPicker';
import { reportRepo, brandLabel, ownBrandPick, OWN_BRAND } from '../../data/repositories/reportRepo';
import { exportXlsx } from '../../utils/xlsxExport';
import { downloadLabel, firmLabel, periodLabel } from '../../utils/downloadName';
import type { AdvFilter, FilterField } from '../../types';
import { IndiaPointMap } from '../geo-distribution/IndiaPointMap';
import type { GeoLevel, GeoMetric } from '../../types/geoMarket';
import type { ExpansionFrontierResponse } from '../../types/geoDistribution';

const MEASURES: { value: GeoMetric; label: string }[] = [
  { value: 'sales', label: 'Sales' },
  { value: 'retailers', label: 'Shops buying' },
  { value: 'penetration', label: 'Share of shops' },
  { value: 'opportunity', label: 'Opportunity' },
];
const LEVELS: { value: GeoLevel; label: string }[] = [{ value: 'city', label: 'Towns' }, { value: 'district', label: 'Districts' }];
const PRODUCT_FIELDS = new Set(['stockItem', 'stockGroup', 'directStockGroup', 'rootStockGroup', 'parentStockGroup', 'stockGroupPath', 'stockCategory', 'stockGroupAny']);
function focusOf(filters: AdvFilter[]) {
  const vals = filters.filter((f) => PRODUCT_FIELDS.has(f.field)).flatMap((f) => f.values.map(brandLabel));
  if (!vals.length) return 'All brands'; 
  return vals.length > 2 ? `${vals.slice(0, 2).join(' + ')} +${vals.length - 2}` : vals.join(' + ');
}

function QuickPick({ field, label, firm, ctrl }: { field: FilterField; label: string; firm: any; ctrl: ReturnType<typeof useAdvancedFilters> }) {
  const [opts, setOpts] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    const load = field === 'ledgerGroupAny'
      ? reportRepo.filterOptions(firm, 'ledgerGroupPath', '', 1000).then((r: any) => salesmanGroupsFromPaths(r?.rows || []).map((g) => g.name))
      : reportService.filterOptions(firm, field, '').then((r: any) => (r?.rows || []).map((o: any) => String(o.value || '')));
    load.then((vals: string[]) => { if (live) setOpts(vals.filter((v) => v && !v.startsWith('('))); }).catch(() => {});
    return () => { live = false; };
  }, [firm, field]);
  const chosen = ctrl.valuesOf(field);
  const one = chosen.length === 1 ? (opts.find((o) => o.toLowerCase() === chosen[0].toLowerCase()) ?? chosen[0]) : '';
  const own = field === 'rootStockGroup' ? ownBrandPick().flatMap((f) => f.values) : [];
  const start = [...new Set([...own, ...(one && !opts.includes(one) ? [one] : [])])];
  const list = [...start, ...opts.filter((o) => !own.length || brandLabel(OWN_BRAND).toLowerCase() !== o.toLowerCase())];
  return (
    <select className={`input h-9 w-44 text-sm ${chosen.length ? 'border-[var(--accent-border)] text-[var(--accent-text)]' : ''}`} aria-label={label}
      value={one || (chosen.length ? '__many' : '')}
      onChange={(e) => { if (e.target.value !== '__many') ctrl.setField(field, e.target.value ? [e.target.value] : []); }}>
      <option value="">{label}: all</option>
      {chosen.length > 1 && <option value="__many">{label}: {chosen.length} chosen</option>}
      {list.map((o) => <option key={o} value={o}>{brandLabel(o)}</option>)}
    </select>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${value === o.value ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function GeoMapTab({ onOpen }: { onOpen: (market: string, level: GeoLevel) => void }) {
  const { firm, range, companies } = useApp();
  const from = range?.from, to = range?.to;
  const [metric, setMetric] = useState<GeoMetric>('sales');
  const [level, setLevel] = useState<GeoLevel>('city');
  const [q, setQ] = useState('');
  const [frontierOn, setFrontierOn] = useState(false);
  const [areasOn, setAreasOn] = useState(true);
  const nav = useNavigate();
  const loc = useLocation();
  const fc = useAdvancedFilters(ownBrandPick());
  const filters = fc.filters;
  const fkey = JSON.stringify(filters);
  const focus = focusOf(filters);

  const { data: ov, loading, error, reload } = useAsync(() => geoRepo.overview({ firm, from, to, filters }), [firm, from, to, fkey]);
  const { data: map } = useAsync(() => geoRepo.mapData({ firm, from, to, level, metric, filters }), [firm, from, to, level, metric, fkey]);

  const { data: districtMap } = useAsync(() => (areasOn ? geoRepo.mapData({ firm, from, to, level: 'district', metric, filters }) : Promise.resolve(null)), [firm, from, to, metric, areasOn, fkey]);
  const { data: grow } = useAsync<ExpansionFrontierResponse>(() => geoDistRepo.expansionFrontier({ firm, from, to, level: 'city', radiusKm: 40, filters }), [firm, from, to, fkey]);
  const { data: addr } = useAsync(() => geoDistRepo.addressCheck({ firm, from, to }), [firm]);

  if (loading && !ov) return <Loading label="Placing your markets on the map…" />;
  if (error || !ov) return <ErrorState error={error || 'Failed'} onRetry={reload} />;

  const locatedPct = ov.totalCustomerLedgers ? Math.round((ov.totalLocatedLedgers / ov.totalCustomerLedgers) * 100) : 0;
  const points = (map?.points || []).slice().sort((a, b) => b.metricValue - a.metricValue);
  const query = q.trim().toLowerCase();
  const matched = query ? new Set(points.filter((p) => `${p.key} ${p.city || ''} ${p.district || ''}`.toLowerCase().includes(query)).map((p) => p.key)) : undefined;
  const listed = query ? points.filter((p) => matched!.has(p.key)) : points;
  const measureLabel = MEASURES.find((m) => m.value === metric)?.label || 'Sales';
  const areas = areasOn ? (districtMap?.points || []).filter((p) => !String(p.key).startsWith('(')).map((p) => ({ name: p.district || p.key, state: p.state, kind: 'district' as const, value: p.metricValue || 0, label: `${focus} ${inr(p.avatarSales)} · ${p.retailersBuyingAvatar} shops buying` })) : [];
  const untouched = (grow?.points || []).filter((p) => p.hasRetailers).sort((a, b) => b.totalRetailers - a.totalRetailers).slice(0, 12);
  const thin = points.filter((p) => p.penetrationPercent > 0 && p.penetrationPercent < 35 && p.retailersBuyingAvatar > 0)
    .map((p) => ({ p, shops: Math.round(p.retailersBuyingAvatar / (p.penetrationPercent / 100)) }))
    .filter((x) => x.shops - x.p.retailersBuyingAvatar >= 4).sort((a, b) => (b.shops - b.p.retailersBuyingAvatar) - (a.shops - a.p.retailersBuyingAvatar)).slice(0, 12);
  const nearby = (grow?.points || []).slice().sort((a, b) => b.totalRetailers - a.totalRetailers || a.distanceKm - b.distanceKm);
  const share = async () => {
    const top = points.filter((p) => !p.key.startsWith('(')).slice(0, 10).map((p, i) => `${i + 1}. ${p.key}: ${metric === 'sales' ? inr(p.avatarSales) : numFmt(p.metricValue, 0)}`).join('\n');
    const text = `${focus} by ${level === 'district' ? 'district' : 'town'} (${measureLabel})\n${top}\n\n${focus} sales ${inr(ov.totalAvatarSales)} · ${numFmt(ov.retailersBuyingAvatar, 0)} shops buying`;
    try { if ((navigator as any).share) { await (navigator as any).share({ title: 'Avatar market map', text }); return; } } catch {  }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };

  const mapLabel = () => downloadLabel({ firm: firmLabel(firm, companies), what: `Map ${focus} by ${level === 'district' ? 'district' : 'town'}`, period: periodLabel(range), ext: 'xlsx' });
  const saveExcel = () => exportXlsx(mapLabel().fileName, [
    { key: 'key', header: level === 'district' ? 'District' : 'Town' }, { key: 'district', header: 'District' }, { key: 'state', header: 'State' },
    { key: 'avatarSales', header: `${focus} sales` }, { key: 'retailersBuyingAvatar', header: 'Shops buying' }, { key: 'penetrationPercent', header: 'Share of shops %' },
    { key: 'opportunityScore', header: 'Opportunity' }, { key: 'riskScore', header: 'Risk' },
  ], listed.map((p) => ({ ...p, district: p.district || '', state: p.state || '' })), level === 'district' ? 'Districts' : 'Towns', mapLabel().title);

  const headline = [
    { label: `${focus} sales`, value: inr(ov.totalAvatarSales), tone: 'green' },
    { label: `Shops buying ${focus}`, value: numFmt(ov.retailersBuyingAvatar, 0), tone: 'green' },
    { label: 'Towns selling', value: numFmt(ov.activeCities, 0), tone: 'blue', sub: `${numFmt(ov.activeDistricts, 0)} districts · ${numFmt(ov.activeStates, 0)} states` },
    { label: 'Customers on the map', value: `${locatedPct}%`, tone: ov.unknownAddressLedgers > 0 ? 'amber' : 'blue', sub: ov.unknownAddressLedgers > 0 ? `${numFmt(ov.unknownAddressLedgers, 0)} without a town: Data quality tab` : 'every customer placed' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <QuickPick field="rootStockGroup" label="Brand" firm={firm} ctrl={fc} />
        <QuickPick field="ledgerGroupAny" label="Salesman" firm={firm} ctrl={fc} />
        <AdvancedFiltersButton ctrl={fc} />
        {fc.activeCount > 0 && <button type="button" className="btn-ghost text-sm" onClick={fc.clear}>Clear filters</button>}
        {loading && <span className="text-sm text-[var(--text-4)]">Updating…</span>}
      </div>
      {fc.filters.length > 0 && <div className="card p-3"><FilterChips ctrl={fc} /></div>}
      <AdvancedFilterBuilder ctrl={fc} />
      <GeoStatBand cells={headline} />

      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={level} options={LEVELS} onChange={setLevel} />
        <Segmented value={metric} options={MEASURES} onChange={setMetric} />
        <input className="input w-56 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={level === 'district' ? 'Find a district' : 'Find a town'} />
        <label className="flex items-center gap-1.5 text-sm text-[var(--text-2)]">
          <input type="checkbox" checked={areasOn} onChange={(e) => setAreasOn(e.target.checked)} className="accent-[var(--accent)]" />
          Shade districts
        </label>
        <label className="flex items-center gap-1.5 text-sm text-[var(--text-2)]">
          <input type="checkbox" checked={frontierOn} onChange={(e) => setFrontierOn(e.target.checked)} className="accent-amber-600" />
          Nearby places not buying yet
        </label>
        <button type="button" onClick={saveExcel} className="ml-auto rounded-full border border-[var(--border)] px-3.5 py-1.5 text-sm font-semibold text-[var(--text-2)] hover:border-[var(--accent)]">Excel</button>
        <button type="button" onClick={() => void share()} className="rounded-full border border-[var(--border)] px-3.5 py-1.5 text-sm font-semibold text-[var(--text-2)] hover:border-[var(--accent)]">Share</button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-1.5">
          <IndiaPointMap focus={focus} points={points} metric={metric} onPick={(m) => onOpen(m, level)} levelLabel={level === 'district' ? 'District' : 'Town'} highlightKeys={matched} frontier={frontierOn ? nearby : []} areas={areas}
            onPickFrontier={(m) => onOpen(m, 'city')} onPickArea={(d) => onOpen(d, 'district')} />
          { }
          {(map?.notOnMap?.value ?? 0) !== 0 && map?.notOnMap?.value != null && (
            <div className="text-sm text-[var(--text-3)]">
              Not on map: {metric === 'sales' ? inr(map.notOnMap.value) : numFmt(map.notOnMap.value, 0)} ({numFmt(map.notOnMap.places, 0)} {map.notOnMap.places === 1 ? 'place' : 'places'} with no town or no map point). Fix addresses in the Data quality tab.
            </div>
          )}
        </div>
        <div className="card flex flex-col p-0">
          {frontierOn ? (<>
          <div className="border-b border-[var(--border)] px-4 py-3"><div className="text-sm font-semibold text-[var(--text)]">Nearby places not buying yet</div><div className="text-xs text-[var(--text-4)]">{nearby.length} towns within 40 km of where you sell · most shops first</div></div>
          <div className="max-h-[600px] flex-1 overflow-y-auto p-1.5">
            {nearby.slice(0, 80).map((p) => (
              <button key={p.key} onClick={() => onOpen(p.key, 'city')} className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-[var(--surface-2)]">
                <div className="min-w-0 flex-1"><div className="break-words font-medium text-[var(--text)]">{p.city || p.key}</div><div className="break-words text-xs text-[var(--text-4)]">{numFmt(p.distanceKm, 0)} km from {p.nearestActiveMarket}{p.district ? ` · ${p.district}` : ''}</div></div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${p.totalRetailers ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}>{p.totalRetailers ? `${p.totalRetailers} shop${p.totalRetailers === 1 ? '' : 's'}` : 'no shops yet'}</span>
              </button>
            ))}
            {!nearby.length && <div className="p-6 text-center text-sm text-[var(--text-4)]">No town near your markets is missing {focus}.</div>}
          </div>
          </>) : (<>
          <div className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold text-[var(--text)]">{level === 'district' ? 'Districts' : 'Towns'} by {measureLabel.toLowerCase()}</div>
          <div className="max-h-[600px] flex-1 overflow-y-auto p-1.5">
            {listed.slice(0, 60).map((p, i) => (
              <button key={p.key} onClick={() => onOpen(p.key, level)}
                className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">
                <span className="w-6 shrink-0 text-right text-xs tabular-nums text-[var(--text-4)]">{i + 1}</span>
                <span className="min-w-0 flex-1 break-words text-[var(--text)]">{p.key}</span>
                <span className="shrink-0 font-semibold tabular-nums text-[var(--text-2)]">{metric === 'sales' ? inr(p.avatarSales) : metric === 'penetration' ? `${numFmt(p.metricValue, 0)}%` : numFmt(p.metricValue, 0)}</span>
              </button>
            ))}
            {!listed.length && <div className="p-6 text-center text-sm text-[var(--text-4)]">{query ? 'No place by that name.' : 'No located markets for this period.'}</div>}
          </div>
          </>)}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card p-0">
          <div className="border-b border-[var(--border)] px-4 py-3"><div className="text-sm font-bold text-[var(--text)]">Where you can grow</div><div className="text-xs text-[var(--text-4)]">{ownOr('Towns near where you sell whose shops buy no Avatar, and towns where few shops buy it', 'Towns near where you sell whose shops buy nothing from you, and towns where few shops buy')}</div></div>
          <div className="max-h-[420px] overflow-y-auto">
            {untouched.map((p) => (
              <button key={`u${p.key}`} type="button" onClick={() => onOpen(p.key, 'city')} className="flex w-full items-center gap-3 border-b border-[var(--border)] px-4 py-2.5 text-left last:border-0 hover:bg-[var(--surface-2)]">
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">No {focus}</span>
                <div className="min-w-0 flex-1"><div className="break-words text-sm font-semibold text-[var(--text)]">{p.city || p.key}</div><div className="break-words text-xs text-[var(--text-4)]">{p.totalRetailers} shop{p.totalRetailers === 1 ? '' : 's'} · {numFmt(p.distanceKm, 0)} km from {p.nearestActiveMarket} · see the shops</div></div>
              </button>
            ))}
            {thin.map(({ p, shops }) => (
              <button key={`t${p.key}`} type="button" onClick={() => onOpen(p.key, level)} className="flex w-full items-center gap-3 border-b border-[var(--border)] px-4 py-2.5 text-left last:border-0 hover:bg-[var(--surface-2)]">
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--accent-text)]">{p.retailersBuyingAvatar} of ~{shops}</span>
                <div className="min-w-0 flex-1"><div className="break-words text-sm font-semibold text-[var(--text)]">{p.key}</div><div className="break-words text-xs text-[var(--text-4)]">about {shops - p.retailersBuyingAvatar} more shops to win · Avatar {inr(p.avatarSales)} now</div></div>
              </button>
            ))}
            {!untouched.length && !thin.length && <div className="p-6 text-center text-sm text-[var(--text-4)]">Nothing stands out for this period.</div>}
          </div>
        </section>
        <section className="card p-0">
          <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
            <div><div className="text-sm font-bold text-[var(--text)]">Addresses to check {addr?.rows.length ? <span className="ml-1 rounded-full bg-[var(--bad-bg)] px-2 py-0.5 text-xs text-[var(--bad)]">{addr.rows.length}</span> : null}</div><div className="text-xs text-[var(--text-4)]">Placed far from the rest of their salesman's shops, and the address does not name that town</div></div>
            <button type="button" className="shrink-0 rounded-lg border border-[var(--border)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-text)]" onClick={() => nav(`${loc.pathname}?tab=overrides`)}>Fix addresses</button>
          </div>
          <div className="max-h-[420px] overflow-y-auto">
            {(addr?.rows || []).slice(0, 40).map((r) => (
              <div key={`${r.firm}${r.retailer}`} className="border-b border-[var(--border)] px-4 py-2.5 last:border-0">
                <div className="flex items-baseline justify-between gap-2"><span className="break-words text-sm font-semibold text-[var(--text)]">{r.retailer}</span><span className="shrink-0 text-xs font-semibold text-[var(--bad)]">{r.distanceKm} km off</span></div>
                <div className="text-xs text-[var(--text-3)]">Placed in <b>{r.placedIn}</b> · {r.salesman}'s shops are in {r.usualArea}</div>
                {r.rawAddress && <div className="break-words text-[11px] text-[var(--text-4)]">Address: {r.rawAddress}</div>}
              </div>
            ))}
            {addr && !addr.rows.length && <div className="p-6 text-center text-sm text-[var(--text-4)]">No address looks out of place.</div>}
          </div>
        </section>
      </div>
    </div>
  );
}
