import React from 'react';
import {
  ScatterChart, Scatter, XAxis, YAxis, ZAxis, Tooltip, ResponsiveContainer, Cell, ReferenceLine,
} from 'recharts';
import { inr, numFmt } from '../../utils/format';
import { classFill } from './geoConstants';
import type { GeoMapPoint, GeoMetric } from '../../types/geoMarket';

const METRIC_LABEL: Record<GeoMetric, string> = {
  sales: 'Avatar Sales', quantity: 'Avatar Qty', retailers: 'Retailers (Avatar)',
  products: 'Avatar Products', penetration: 'Penetration %', width: 'Width %', depth: 'Avg Depth',
  rangeKeeper: 'Range Keeper %', opportunity: 'Opportunity', risk: 'Risk',
};

export function GeoMap({ points, metric, onPick }: { points: GeoMapPoint[]; metric: GeoMetric; onPick: (market: string) => void }) {
  if (!points.length) {
    return <div className="card grid place-items-center p-12 text-sm text-[var(--text-4)]">No geo-located markets in the current filters.</div>;
  }
  const lats = points.map((p) => p.lat), lngs = points.map((p) => p.lng);
  const pad = 0.4;
  const yDom = [Math.min(...lats) - pad, Math.max(...lats) + pad];
  const xDom = [Math.min(...lngs) - pad, Math.max(...lngs) + pad];
  const maxMetric = Math.max(1, ...points.map((p) => p.metricValue || 0));

  const fmtMetric = (v: number) => (metric === 'sales' ? inr(v) : metric === 'penetration' ? `${v}%` : numFmt(v, 0));

  return (
    <div className="card p-3">
      <div className="mb-2 flex items-center justify-between px-1">
        <p className="label">India Market Map — bubble size = {METRIC_LABEL[metric]}</p>
        <div className="flex items-center gap-3 text-[11px] text-[var(--text-4)]">
          <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: '#10b981' }} /> Strong</span>
          <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: '#6366f1' }} /> Average</span>
          <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: '#dc2626' }} /> Weak</span>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={460}>
        <ScatterChart margin={{ top: 10, right: 20, bottom: 10, left: 0 }}>
          <XAxis type="number" dataKey="lng" domain={xDom} hide />
          <YAxis type="number" dataKey="lat" domain={yDom} hide />
          <ZAxis type="number" dataKey="metricValue" range={[40, 900]} domain={[0, maxMetric]} />
          <ReferenceLine x={(xDom[0] + xDom[1]) / 2} stroke="var(--border)" strokeDasharray="2 4" />
          <ReferenceLine y={(yDom[0] + yDom[1]) / 2} stroke="var(--border)" strokeDasharray="2 4" />
          <Tooltip
            cursor={{ strokeDasharray: '3 3' }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as GeoMapPoint;
              return (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs shadow-pop">
                  <div className="font-semibold text-[var(--text)]">{p.key}</div>
                  <div className="text-[var(--text-4)]">{p.district}{p.district && p.state ? ', ' : ''}{p.state}</div>
                  <div className="mt-1">{METRIC_LABEL[metric]}: <span className="font-medium">{fmtMetric(p.metricValue)}</span></div>
                  <div>Avatar: {inr(p.avatarSales)} · {p.retailersBuyingAvatar} retailers · {p.penetrationPercent}% pen.</div>
                  <div className="mt-0.5 text-[var(--text-4)]">{p.classification} · click to drill in</div>
                </div>
              );
            }}
          />
          <Scatter data={points} onClick={(e: any) => e && e.key && onPick(e.key)} className="cursor-pointer">
            {points.map((p, i) => <Cell key={i} fill={classFill(p.classification)} fillOpacity={0.62} stroke={classFill(p.classification)} />)}
          </Scatter>
        </ScatterChart>
      </ResponsiveContainer>
      <p className="px-1 pt-1 text-[11px] text-[var(--text-4)]">Positioned by resolved town centroid (longitude × latitude). Bubbles are clickable. Towns without coordinates appear in the City/District tables.</p>
    </div>
  );
}
