import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ownBrand, useCompany } from '../../app/company';
import { colorFor } from './mapColors';
import { inr, numFmt } from '../../utils/format';
import type { GeoMapPoint, GeoMetric } from '../../types/geoMarket';
import type { ExpansionFrontierPoint } from '../../types/geoDistribution';
import { stateRings } from './indiaProjection';
import { loadDistrictShapes, districtRings } from './districtShapes';

const METRIC_LABEL: Record<GeoMetric, string> = {
  sales: 'Avatar Sales', quantity: 'Avatar Qty', retailers: 'Retailers (Avatar)',
  products: 'Avatar Products', penetration: 'Penetration %', width: 'Width %', depth: 'Avg Depth',
  rangeKeeper: 'Range Keeper %', opportunity: 'Opportunity', risk: 'Risk',
};
function fmtMetric(metric: GeoMetric, v: number) {
  if (metric === 'sales') return inr(v);
  if (metric === 'penetration' || metric === 'width' || metric === 'rangeKeeper') return `${numFmt(v, 0)}%`;
  return numFmt(v, metric === 'depth' ? 1 : 0);
}
function chipMetric(metric: GeoMetric, v: number) {
  if (metric === 'sales') {
    const a = Math.abs(v);
    if (a >= 1e7) return `₹${(v / 1e7).toFixed(1)}Cr`;
    if (a >= 1e5) return `₹${(v / 1e5).toFixed(1)}L`;
    if (a >= 1e3) return `₹${Math.round(v / 1e3)}k`;
    return `₹${Math.round(v)}`;
  }
  return fmtMetric(metric, v);
}
const esc = (s: string) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const ATTRIBUTION = 'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors · Districts &copy; DataMeet (CC BY 2.5 IN)';
const CSS = `
.avatar-map{background:#eef0f2}
.avatar-map .leaflet-interactive:focus{outline:none}
.sm-chip.area{background:rgba(255,255,255,.92);height:24px}
.sm-chip.grow.new{border-style:dotted;background:#fff;color:#92400e}
.sm-chip{position:absolute;transform:translate(-50%,-50%);display:inline-flex;align-items:center;gap:6px;white-space:nowrap;height:24px;padding:0 8px 0 6px;border-radius:999px;background:#fff;border:1px solid rgba(15,23,42,.14);box-shadow:0 1px 3px rgba(15,23,42,.18);font:500 12px/1 Inter,system-ui,sans-serif;color:#0f172a;cursor:pointer;transition:box-shadow .12s,transform .12s}
.sm-chip:hover{box-shadow:0 4px 12px rgba(15,23,42,.25);transform:translate(-50%,-50%) scale(1.06);z-index:1000}
.sm-chip i{width:10px;height:10px;border-radius:50%;background:var(--c);box-shadow:inset 0 0 0 1px rgba(0,0,0,.12);flex:none}
.sm-chip b{font-weight:650}
.sm-chip span{color:#475569;font-variant-numeric:tabular-nums}
.sm-chip em{font-style:normal;font-weight:700;font-size:11px;color:#6d28d9;background:#f3e8ff;border-radius:999px;padding:2px 6px;margin-left:2px}
.sm-chip em:hover{background:#e9d5ff}
.sm-chip.top{background:#14532d;border-color:#14532d;color:#fff;height:28px;font-size:13px}
.sm-chip.top span{color:#bbf7d0}
.sm-chip.top i{box-shadow:0 0 0 2px #fff}
.sm-chip.match{outline:3px solid var(--accent);outline-offset:1px}
.sm-chip.grow{background:#fffbeb;border:1.5px dashed #d97706;color:#78350f;height:22px;font-size:11.5px}
.sm-chip.grow span{color:#b45309}
.leaflet-tooltip{border-radius:10px;padding:8px 10px;box-shadow:0 6px 18px rgba(0,0,0,.14);border:1px solid #e5e7eb;font:12px/1.45 Inter,system-ui,sans-serif}`;

type Placed = { p: GeoMapPoint; x: number; y: number; w: number; h: number; grow?: boolean };
const chipCap = (z: number) => Math.round(10 + Math.max(0, z - 7) * 12);
const STEPS = ['#14532d', '#1f8a4c', '#4cb872', '#9bdcae', '#dcf3e3'];
const RISK_STEPS = ['#7f1d1d', '#b91c1c', '#ef4444', '#fca5a5', '#fee2e2'];
const stepOf = (i: number, n: number) => Math.min(4, Math.floor((i / Math.max(1, n)) * 5));

export function IndiaPointMap({ points, metric, onPick, levelLabel, focusBBox, highlightKeys, frontier, areas, onPickFrontier, onPickArea, focus = 'Avatar' }: { focus?: string; points: GeoMapPoint[]; metric: GeoMetric; onPick: (market: string) => void; levelLabel: string; focusBBox?: [number, number, number, number] | null; highlightKeys?: Set<string>; frontier?: ExpansionFrontierPoint[]; areas?: { name: string; value: number; label: string; state?: string; kind?: 'state' | 'district' }[]; onPickFrontier?: (place: string) => void; onPickArea?: (name: string) => void }) {
  const pickAreaRef = useRef(onPickArea);
  pickAreaRef.current = onPickArea;
  const pickFrontierRef = useRef(onPickFrontier);
  pickFrontierRef.current = onPickFrontier;
  const [centres, setCentres] = useState<Map<string, [number, number]>>(new Map());
  const [steps, setSteps] = useState<number[]>([]);
  const byDistrict = levelLabel === 'District';
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const areaLayer = useRef<L.LayerGroup | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const [full, setFull] = useState(false);
  const [zoom, setZoom] = useState(7);
  const isRisk = metric === 'risk';
  const ranked = useMemo(() => [...points].filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && !String(p.key).startsWith('(')).sort((a, b) => (b.metricValue || 0) - (a.metricValue || 0)), [points]);
  const shade = useMemo(() => {
    const n = Math.max(1, ranked.length - 1);
    const m = new Map<string, string>();
    ranked.forEach((p, i) => m.set(p.key, (p.metricValue || 0) > 0 ? colorFor(1 - 0.8 * (i / n), 1, isRisk) : '#cbd5e1'));
    return m;
  }, [ranked, isRisk]);

  useEffect(() => {
    if (!box.current || map.current) return;
    const m = L.map(box.current, { zoomControl: true, scrollWheelZoom: true, attributionControl: true, minZoom: 4, maxZoom: 13, zoomSnap: 0.5 });
    L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 16 }).addTo(m);
    const at = useCompany.getState().profile.field;
    m.setView([at.mapLat ?? 28.4, at.mapLng ?? 79.4], at.mapZoom ?? 7);
    areaLayer.current = L.layerGroup().addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    m.on('zoomend', () => setZoom(m.getZoom()));
    return () => { m.remove(); map.current = null; layer.current = null; areaLayer.current = null; };
  }, []);

  const posOf = (p: GeoMapPoint): [number, number] => (byDistrict && centres.get(String(p.key).toLowerCase())) || [p.lat, p.lng];
  const nameOf = (p: GeoMapPoint) => (byDistrict ? p.key : p.city || p.key);

  const tip = (p: GeoMapPoint) =>
    `<div style="min-width:190px"><div style="font-weight:700;font-size:13px">${esc(p.key)}</div>`
    + `<div style="color:#6b7280">${esc([p.district, p.state].filter(Boolean).join(', '))}</div>`
    + `<div style="margin-top:4px">${esc(METRIC_LABEL[metric].replace('Avatar', focus))}: <b>${esc(fmtMetric(metric, p.metricValue))}</b></div>`
    + `<div>${esc(focus)} ${esc(inr(p.avatarSales))} · ${p.retailersBuyingAvatar} retailers · ${numFmt(p.penetrationPercent, 1)}% pen.</div>`
    + `<div style="color:#6b7280;margin-top:2px">${esc(p.classification)} · click to open</div></div>`;

  useEffect(() => {
    const g = areaLayer.current;
    if (!g) return;
    let live = true;
    g.clearLayers();
    const list = (areas || []).filter((a) => a.value > 0).sort((a, b) => b.value - a.value);
    const palette = isRisk ? RISK_STEPS : STEPS;
    const starts: number[] = [];
    list.forEach((a, i) => { starts[stepOf(i, list.length)] = a.value; });
    setSteps(starts);
    const draw = (shapes: Awaited<ReturnType<typeof loadDistrictShapes>> | null) => {
      if (!live) return;
      const mid = new Map<string, [number, number]>();
      list.forEach((a, i) => {
        const rings = a.kind === 'district' ? (shapes ? districtRings(shapes, a.name, a.state) : []) : stateRings(a.name);
        if (!rings.length) return;
        const poly = L.polygon(rings, { color: '#ffffff', weight: a.kind === 'district' ? 1.2 : 1.5, fillColor: palette[stepOf(i, list.length)], fillOpacity: 0.78, interactive: true })
          .bindTooltip(`<b>${esc(a.name)}</b>${a.state ? `, ${esc(a.state)}` : ''}<br>${esc(a.label)}${pickAreaRef.current ? '<div style="color:#6b7280;margin-top:2px">click to open</div>' : ''}`, { sticky: true })
          .on('mouseover', () => poly.setStyle({ color: '#0f172a', weight: 2.5 }))
          .on('mouseout', () => poly.setStyle({ color: '#ffffff', weight: a.kind === 'district' ? 1.2 : 1.5 }))
          .on('click', () => pickAreaRef.current?.(a.name))
          .addTo(g);
        const c = poly.getBounds().getCenter();
        mid.set(a.name.toLowerCase(), [c.lat, c.lng]);
      });
      setCentres(mid);
    };
    if (list.some((a) => a.kind === 'district')) loadDistrictShapes().then(draw).catch(() => draw(null)); else draw(null);
    return () => { live = false; };
  }, [JSON.stringify(areas || []), isRisk]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current; const g = layer.current;
    if (!m || !g) return;
    g.clearLayers();
    const z = m.getZoom();
    const cap = chipCap(z);
    const placed: Placed[] = [];
    const dots: GeoMapPoint[] = [];
    const growTip = (f: ExpansionFrontierPoint) => `<b>${esc(f.city || f.key)}</b><br>No ${esc(ownBrand())} sales yet ·${f.totalRetailers ? `${f.totalRetailers} shop${f.totalRetailers === 1 ? '' : 's'} on your list` : 'no shops on your list yet'}<br>${numFmt(f.distanceKm, 0)} km from ${esc(f.nearestActiveMarket)}<div style="color:#6b7280;margin-top:2px">click to open</div>`;
    const grow = [...(frontier || [])].sort((a, b) => b.totalRetailers - a.totalRetailers || a.distanceKm - b.distanceKm);
    let named = 0;
    for (const f of grow) {
      const pt = m.project([f.lat, f.lng], z);
      const label = f.totalRetailers ? `${f.totalRetailers} shop${f.totalRetailers === 1 ? '' : 's'}` : `${numFmt(f.distanceKm, 0)} km`;
      const w = 30 + (f.city || f.key).length * 6.6 + label.length * 6.2; const h = 22;
      const room = named < Math.round(cap / 2) + 2 && !placed.some((q) => Math.abs(q.x - pt.x) * 2 < q.w + w + 4 && Math.abs(q.y - pt.y) * 2 < q.h + h + 2);
      const open = () => (pickFrontierRef.current || pickRef.current)(f.key);
      if (room) {
        named++;
        placed.push({ p: { key: f.key } as GeoMapPoint, x: pt.x, y: pt.y, w, h, grow: true });
        L.marker([f.lat, f.lng], { icon: L.divIcon({ className: '', html: `<div class="sm-chip grow${f.totalRetailers ? '' : ' new'}"><b>${esc(f.city || f.key)}</b><span>${label}</span></div>`, iconSize: [0, 0] }), zIndexOffset: 1200 })
          .bindTooltip(growTip(f), { direction: 'top', offset: [0, -14], opacity: 1 }).on('click', open).addTo(g);
      } else {
        L.circleMarker([f.lat, f.lng], { radius: 7, color: '#d97706', weight: 2, dashArray: '3 3', fillColor: '#fef3c7', fillOpacity: 0.6 })
          .bindTooltip(growTip(f), { direction: 'top', opacity: 1 }).on('click', open).addTo(g);
      }
    }
    let marketChips = 0;
    ranked.forEach((p, i) => {
      const pt = m.project(posOf(p), z);
      const name = nameOf(p);
      const top = i < 3 && (p.metricValue || 0) > 0;
      const w = 34 + name.length * (top ? 7.4 : 6.9) + chipMetric(metric, p.metricValue || 0).length * 6.8;
      const h = top ? 30 : 26;
      if (!((p.metricValue || 0) > 0)) { dots.push(p); return; }
      const hit = marketChips >= cap || placed.some((q) => Math.abs(q.x - pt.x) * 2 < q.w + w + 4 && Math.abs(q.y - pt.y) * 2 < q.h + h + 2);
      if (hit) { dots.push(p); return; }
      marketChips++;
      placed.push({ p, x: pt.x, y: pt.y, w, h });
    });
    for (const p of dots) {
      L.circleMarker(posOf(p), { radius: 5, color: '#ffffff', weight: 1.5, fillColor: shade.get(p.key) || '#94a3b8', fillOpacity: 1 })
        .bindTooltip(tip(p), { direction: 'top', opacity: 1 })
        .on('click', () => pickRef.current(p.key))
        .addTo(g);
    }
    placed.filter((c) => !c.grow).forEach((c, i) => {
      const p = c.p;
      const top = i < 3 && (p.metricValue || 0) > 0;
      const cls = `sm-chip${top ? ' top' : ''}${highlightKeys?.has(p.key) ? ' match' : ''}`;
      const html = `<div class="${cls}" style="--c:${shade.get(p.key)}"><i></i><b>${esc(nameOf(p))}</b><span>${esc(chipMetric(metric, p.metricValue || 0))}</span></div>`;
      const mk = L.marker(posOf(p), { icon: L.divIcon({ className: '', html, iconSize: [0, 0] }), zIndexOffset: 1000 - i, riseOnHover: true });
      mk.bindTooltip(tip(p), { direction: 'top', offset: [0, -16], opacity: 1 });
      mk.on('click', () => pickRef.current(p.key));
      mk.addTo(g);
    });
  }, [ranked, shade, metric, highlightKeys, frontier, zoom, centres, byDistrict]); // eslint-disable-line react-hooks/exhaustive-deps

  const fit = () => {
    const m = map.current;
    if (!m) return;
    if (focusBBox) { const [w, s, e, n] = focusBBox; m.fitBounds([[s, w], [n, e]], { padding: [24, 24] }); return; }
    const found = highlightKeys?.size ? ranked.filter((p) => highlightKeys.has(p.key)) : [];
    if (found.length) { m.fitBounds(L.latLngBounds(found.map((p) => [p.lat, p.lng] as [number, number])), { padding: [80, 80], maxZoom: 10 }); return; }
    const pts = ranked.length ? ranked : frontier || [];
    if (!pts.length) return;
    m.fitBounds(L.latLngBounds(pts.map((p) => [p.lat, p.lng] as [number, number])), { padding: [50, 50], maxZoom: 10 });
  };
  useEffect(() => { fit(); }, [ranked, focusBBox, highlightKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = window.setTimeout(() => { map.current?.invalidateSize(); setZoom(map.current?.getZoom() || 7); }, 60); return () => window.clearTimeout(t); }, [full]);

  return (
    <div className={full ? 'fixed inset-0 z-[60] bg-[var(--bg)] p-4' : 'card overflow-hidden p-0'} style={{ isolation: 'isolate' }}>
      <style>{CSS}</style>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
        <div className="text-[11px] font-semibold text-[var(--text-4)]">{levelLabel} map · {METRIC_LABEL[metric].replace('Avatar', focus)}</div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-4)]">
          {steps.length > 1 ? (
            <span className="inline-flex items-center gap-2">
              {steps.map((v, i) => <span key={i} className="inline-flex items-center gap-1"><i className="h-3 w-3 rounded-sm" style={{ background: (isRisk ? RISK_STEPS : STEPS)[i] }} />{chipMetric(metric, v)}+</span>)}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5">Lower <i className="h-2 w-16 rounded-full" style={{ background: `linear-gradient(90deg, ${colorFor(0.2, 1, isRisk)}, ${colorFor(1, 1, isRisk)})` }} /> Higher</span>
          )}
          {(frontier?.length || 0) > 0 && <span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded-full border-2 border-dashed border-amber-600" /> Nearby, not buying yet</span>}
          <button type="button" onClick={fit} className="rounded-md border border-[var(--border)] px-2 py-1 font-semibold text-[var(--text-2)] hover:bg-[var(--surface-3)]">Fit all</button>
          <button type="button" onClick={() => setFull((f) => !f)} className="rounded-md border border-[var(--border)] px-2 py-1 font-semibold text-[var(--text-2)] hover:bg-[var(--surface-3)]">{full ? 'Close' : 'Full screen'}</button>
        </div>
      </div>
      <div ref={box} className={`avatar-map ${full ? 'h-[calc(100%-48px)] w-full' : 'h-[600px] w-full'}`} />
      {!ranked.length && <div className="px-4 py-3 text-sm text-[var(--text-4)]">No located markets in the current filters.</div>}
      <div className="px-4 py-2 text-[11px] text-[var(--text-4)]">{ranked.length} located {levelLabel.toLowerCase()}{ranked.length === 1 ? '' : 's'} · scroll to zoom, drag to move, click any town or dot to see its shops.</div>
    </div>
  );
}
