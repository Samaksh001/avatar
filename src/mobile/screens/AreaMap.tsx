import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { OWN_BRAND, brandLabel } from '../../data/repositories/reportRepo';
import { useHasOwnBrand } from '../../app/company';
import type { AreaTown } from '../../types/geoDistribution';
import { BottomSheet, EmptyState, InlineError, ListRow, MCard, Skeleton } from '../ui';
import { inr } from '../../utils/format';
import { PeriodBar } from '../PeriodBar';
import { usePeriod, rangeSoFar } from '../period';
import { useRegisterRefresh } from '../usePullToRefresh';
import { retailerIdFor } from '../retailerId';
import { BrandSheet } from '../BrandSheet';

const norm = (s: string) => (s || '').trim().toLowerCase();

function shareColour(share: number, boughtBrand: boolean, boughtAny: boolean): string {
  if (!boughtAny) return '#b9b3c0';
  if (!boughtBrand) return '#d9534f';
  const t = Math.max(0, Math.min(1, share / 60));
  const from = [220, 243, 228], to = [21, 128, 61];
  const c = from.map((f, i) => Math.round(f + (to[i] - f) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function townLabel(t: AreaTown) { return t.city || t.district || 'Unknown place'; }

const TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const ATTRIBUTION = 'Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap';
const esc = (s: string) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const CSS = `
.am-chip{position:absolute;transform:translate(-50%,-50%);display:inline-flex;align-items:center;gap:5px;white-space:nowrap;height:26px;padding:0 9px 0 6px;border-radius:999px;background:#fff;border:1px solid rgba(15,23,42,.14);box-shadow:0 1px 3px rgba(15,23,42,.2);font:600 12.5px/1 Inter,system-ui,sans-serif;color:#0f172a}
.am-chip i{width:11px;height:11px;border-radius:50%;background:var(--c);box-shadow:inset 0 0 0 1px rgba(0,0,0,.12);flex:none}
.am-chip span{font-weight:500;color:#475569;font-variant-numeric:tabular-nums}
.am-chip.on{outline:3px solid var(--accent);outline-offset:1px}`;
const short = (v: number) => { const a = Math.abs(v); return a >= 1e7 ? `₹${(v / 1e7).toFixed(1)}Cr` : a >= 1e5 ? `₹${(v / 1e5).toFixed(1)}L` : a >= 1e3 ? `₹${Math.round(v / 1e3)}k` : `₹${Math.round(v)}`; };

function TownMap({ towns, picked, onPick }: { towns: AreaTown[]; picked: AreaTown | null; onPick: (t: AreaTown) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const pick = useRef(onPick); pick.current = onPick;
  const [zoom, setZoom] = useState(8);
  useEffect(() => {
    if (!box.current || map.current) return;
    const m = L.map(box.current, { zoomControl: false, attributionControl: true, minZoom: 5, maxZoom: 14, zoomSnap: 0.5 });
    L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 16 }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    m.on('zoomend', () => setZoom(m.getZoom()));
    return () => { m.remove(); map.current = null; layer.current = null; };
  }, []);
  useEffect(() => {
    const m = map.current; if (!m || !towns.length) return;
    m.fitBounds(L.latLngBounds(towns.map((t) => [t.lat, t.lng] as [number, number])), { padding: [36, 36], maxZoom: 11 });
    setZoom(m.getZoom());
  }, [towns]);
  useEffect(() => {
    const m = map.current; const g = layer.current; if (!m || !g) return;
    g.clearLayers();
    const z = m.getZoom();
    const cap = Math.round(8 + Math.max(0, z - 8) * 12);
    const placed: { x: number; y: number; w: number }[] = [];
    const order = [...towns].sort((a, b) => b.totalSales - a.totalSales || b.retailers - a.retailers);
    const same = (t: AreaTown) => !!picked && picked.city === t.city && picked.district === t.district;
    for (const t of order) {
      const colour = shareColour(t.sharePct, t.brandSales > 0, t.totalSales > 0);
      const pt = m.project([t.lat, t.lng], z);
      const name = townLabel(t); const fig = t.totalSales > 0 ? short(t.totalSales) : `${t.retailers} shop${t.retailers === 1 ? '' : 's'}`;
      const w = 30 + name.length * 7.2 + fig.length * 6.6;
      const free = placed.length < cap && !placed.some((q) => Math.abs(q.x - pt.x) * 2 < q.w + w + 4 && Math.abs(q.y - pt.y) < 30);
      if (free || same(t)) {
        placed.push({ x: pt.x, y: pt.y, w });
        L.marker([t.lat, t.lng], { icon: L.divIcon({ className: '', html: `<div class="am-chip${same(t) ? ' on' : ''}" style="--c:${colour}"><i></i>${esc(name)}<span>${esc(fig)}</span></div>`, iconSize: [0, 0] }), zIndexOffset: 1000 })
          .on('click', () => pick.current(t)).addTo(g);
      } else {
        L.circleMarker([t.lat, t.lng], { radius: 7, color: '#ffffff', weight: 2, fillColor: colour, fillOpacity: 1 })
          .on('click', () => pick.current(t)).addTo(g);
      }
    }
  }, [towns, zoom, picked]);
  return (<><style>{CSS}</style><div ref={box} className="h-[58vh] min-h-[320px] w-full" style={{ background: '#eef0f2', isolation: 'isolate' }} /></>);
}

export default function AreaMap() {
  const { firm } = useApp();
  const nav = useNavigate();
  const period = usePeriod((s) => s.period);
  const range = rangeSoFar(period);
  const hasOwn = useHasOwnBrand();
  const [brand, setBrand] = useState(OWN_BRAND);
  const [brandOpen, setBrandOpen] = useState(false);
  const [picked, setPicked] = useState<AreaTown | null>(null);
  const area = useAsync(() => geoDistRepo.myArea({ firm, from: range.from, to: range.to, brand }), [firm, range.from, range.to, brand]);
  useRegisterRefresh(area.reload);

  const data = area.data;
  const brandName = brand === OWN_BRAND ? (hasOwn ? brandLabel(brand) : 'All brands') : data?.brands.find((b) => norm(b.name) === norm(brand))?.name || brand;
  const towns = useMemo(() => (data?.cities || []).filter((t) => t.lat != null && t.lng != null), [data]);

  const total = data?.total;

  return (
    <div className="space-y-3">
      <PeriodBar />
      <div className="flex items-center gap-2">
        <button onClick={() => setBrandOpen(true)}
          className="flex min-h-11 min-w-0 items-center gap-1.5 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft-2)] px-3.5 text-[13.5px] font-semibold text-[var(--accent-text)]">
          <span className="break-words">Brand: {brandName}</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
        </button>
        {brand !== OWN_BRAND && <button onClick={() => { setBrand(OWN_BRAND); setPicked(null); }} className="min-h-11 shrink-0 break-words rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] font-medium text-[var(--text-2)]">{hasOwn ? brandLabel(OWN_BRAND) : 'All brands'}</button>}
        {data && data.brands.slice(0, 3).filter((b) => norm(b.name) !== norm(brandName)).slice(0, brand === OWN_BRAND ? 2 : 1).map((b) => (
          <button key={b.name} onClick={() => { setBrand(b.name); setPicked(null); }} className="min-h-11 shrink-0 break-words rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] font-medium text-[var(--text-2)]">{b.name}</button>
        ))}
      </div>

      {area.loading && !data ? <Skeleton rows={8} /> : area.error ? <InlineError error={area.error} onRetry={area.reload} /> : !data ? null : (
        <>
          <section className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-3 shadow-[var(--sh-1)]">
            <div className="text-[12.5px] text-[var(--text-3)]">{brandName} in your area</div>
            <div className="font-[family-name:var(--f-display)] text-[24px] font-semibold leading-tight tabular-nums">{inr(total?.brandSales)} <span className="text-[14px] font-medium text-[var(--text-3)]">of {inr(total?.totalSales)}</span></div>
            <div className="mt-0.5 text-[12.5px] text-[var(--text-3)]">
              {Math.round(total?.sharePct || 0)}% of what your shops bought · {total?.brandBuyers || 0} of {total?.buyers || 0} buying shops bought it
            </div>
          </section>

          {!towns.length ? (
            !(data.cities || []).length && !data.unplaced?.retailers
              ? <EmptyState title="No bills from your shops in this period" sub="Step the period back, or pick a longer one." />
              : <EmptyState title="None of your retailers could be placed on the map" sub="Their Tally addresses don't name a town the app knows. The office can add the town on the computer, in Shops to visit, Data quality, Address Overrides. The list below still counts them." />
          ) : (
            <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] shadow-[var(--sh-1)]">
              <TownMap towns={towns} picked={picked} onPick={setPicked} />
              <div className="flex items-center justify-between gap-2 border-t border-[var(--border-soft)] bg-[var(--surface)] px-3 py-2 text-[11.5px] text-[var(--text-3)]">
                <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-full bg-[#d9534f]" /> none of it <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#b9b3c0]" /> no bill</span>
                <span className="flex items-center gap-1.5">low <span className="inline-block h-2.5 w-14 rounded-full" style={{ background: 'linear-gradient(90deg, rgb(220,243,228), rgb(21,128,61))' }} /> 60%+</span>
                <span>tap a town</span>
              </div>
            </div>
          )}

          <MCard>
            {data.cities.map((t) => (
              <ListRow key={`${t.city}|${t.district}`} title={townLabel(t)}
                subtitle={t.buyers ? `${t.retailers} shop${t.retailers === 1 ? '' : 's'} · ${t.buyers} billed · ${t.brandBuyers} took ${brandName}` : `${t.retailers} shop${t.retailers === 1 ? '' : 's'} · no bill in this period`}
                right={inr(t.totalSales)} rightSub={t.totalSales > 0 ? <span style={{ color: t.brandSales > 0 ? 'var(--ok)' : 'var(--bad)' }}>{Math.round(t.sharePct)}% {brandName}</span> : undefined}
                onClick={() => setPicked(t)} />
            ))}
            {data.unplaced.retailers > 0 && (
              <ListRow title="Address not placed" subtitle={`${data.unplaced.retailers} retailer${data.unplaced.retailers === 1 ? '' : 's'} whose Tally address names no town the app knows`}
                right={inr(data.unplaced.totalSales)} rightSub={`${Math.round(data.unplaced.sharePct)}% ${brandName}`}
                onClick={() => setPicked({ ...data.unplaced, city: 'Address not placed', district: '', state: '', lat: NaN, lng: NaN })} />
            )}
          </MCard>
        </>
      )}

      <BottomSheet open={!!picked} onClose={() => setPicked(null)} title={picked ? townLabel(picked) : ''}>
        {picked && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--border-soft)]" style={{ gap: 1 }}>
              <div className="bg-[var(--surface)] px-3.5 py-2.5">
                <div className="text-[12px] text-[var(--text-3)]">Bought in all</div>
                <div className="mt-0.5 text-[16px] font-semibold tabular-nums">{inr(picked.totalSales)}</div>
                <div className="text-[11.5px] text-[var(--text-4)]">{picked.buyers} of {picked.retailers} shops bought</div>
              </div>
              <div className="bg-[var(--surface)] px-3.5 py-2.5">
                <div className="text-[12px] text-[var(--text-3)]">{brandName}</div>
                <div className="mt-0.5 text-[16px] font-semibold tabular-nums" style={{ color: picked.brandSales > 0 ? 'var(--ok)' : 'var(--bad)' }}>{inr(picked.brandSales)}</div>
                <div className="text-[11.5px] text-[var(--text-4)]">{Math.round(picked.sharePct)}% · {picked.brandBuyers} shop{picked.brandBuyers === 1 ? '' : 's'}</div>
              </div>
            </div>
            <MCard>
              {(picked.parties || []).map((p) => (
                <ListRow key={p.name} title={p.name}
                  subtitle={p.totalSales > 0 ? (p.brandSales > 0 ? `${inr(p.brandSales)} ${brandName}` : `Bought no ${brandName}`) : 'No bill in this period'}
                  right={inr(p.totalSales)} tone={p.totalSales > 0 && p.brandSales <= 0 ? 'red' : 'ink'}
                  onClick={() => nav(`/m/retailer/${encodeURIComponent(retailerIdFor(firm, p.name))}`)} />
              ))}
            </MCard>
          </div>
        )}
      </BottomSheet>
      <BrandSheet open={brandOpen} onClose={() => setBrandOpen(false)} firm={firm} range={range} current={brandName}
        onPick={(name) => { setBrand(hasOwn && norm(name) === norm(brandLabel(OWN_BRAND)) ? OWN_BRAND : name); setPicked(null); setBrandOpen(false); }} />
    </div>
  );
}
