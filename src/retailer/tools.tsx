import React, { useMemo, useState } from 'react';
import type { CatItem } from './api';
import { ProductGrid, useCatalog } from './kit';
import { useT } from './lang';

type ToolId = 'light' | 'fan' | 'wire' | 'geyser';
export const TOOLS: { id: ToolId; title: string; sub: string; icon: string }[] = [
  { id: 'light', title: 'How many lights?', sub: 'Panels, downlights, battens', icon: '💡' },
  { id: 'fan', title: 'Fan size', sub: 'Sweep and how many', icon: '🌀' },
  { id: 'wire', title: 'Wire & MCB', sub: 'For any load', icon: '🔌' },
  { id: 'geyser', title: 'Geyser size', sub: 'Litres for a family', icon: '🚿' },
];

const fmt = (n: number, d = 1) => n.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
function Step({ label, value, onChange, unit, min = 1, max = 200, step = 1 }: { label: string; value: number; onChange: (v: number) => void; unit?: string; min?: number; max?: number; step?: number }) {
  const t = useT();
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div>
      <div className="mb-1 text-[12px] font-semibold text-[var(--text-3)]">{t(label)}</div>
      <div className="flex h-12 items-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--surface)]">
        <button type="button" onClick={() => set(value - step)} className="h-full w-12 text-[22px] font-bold text-[var(--accent-text)] active:bg-[var(--surface-3)]" aria-label={t('Less: {x}', { x: t(label) })}>−</button>
        <div className="flex-1 text-center"><span className="r-num text-[20px] font-extrabold">{value}</span>{unit && <span className="ml-1 text-[12px] text-[var(--text-3)]">{t(unit)}</span>}</div>
        <button type="button" onClick={() => set(value + step)} className="h-full w-12 text-[22px] font-bold text-[var(--accent-text)] active:bg-[var(--surface-3)]" aria-label={t('More: {x}', { x: t(label) })}>+</button>
      </div>
    </div>
  );
}
function Chips<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: { id: T; label: string }[] }) {
  const t = useT();
  return (
    <div>
      <div className="mb-1.5 text-[12px] font-semibold text-[var(--text-3)]">{t(label)}</div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button key={o.id} type="button" onClick={() => onChange(o.id)} aria-pressed={o.id === value}
            className={`r-press rounded-full border px-3.5 py-2 text-[13.5px] font-semibold ${o.id === value ? 'border-[var(--ink-card)] bg-[var(--ink-card)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>{t(o.label)}</button>
        ))}
      </div>
    </div>
  );
}
function Answer({ items }: { items: { label: string; big: string; sub?: string }[] }) {
  return (
    <div className="grid grid-cols-2 gap-2 rounded-[var(--r-xl)] bg-[var(--ink-card)] p-3 text-white">
      {items.map((x) => (
        <div key={x.label} className="p-1.5">
          <div className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-white/50">{x.label}</div>
          <div className="r-num text-[26px] font-extrabold leading-tight">{x.big}</div>
          {x.sub && <div className="text-[11.5px] text-white/60">{x.sub}</div>}
        </div>
      ))}
    </div>
  );
}
function useFit(family: string, words: RegExp | null) {
  const { cat } = useCatalog();
  return useMemo(() => {
    const all = (cat?.items || []).filter((i: CatItem) => i.f === family);
    const fit = words ? all.filter((i) => words.test(i.n.toLowerCase())) : all;
    return (fit.length ? fit : all).slice(0, 6);
  }, [cat, family, words]);
}
function Fits({ family, words, title }: { family: string; words: RegExp | null; title: string }) {
  const items = useFit(family, words);
  if (!items.length) return null;
  return (
    <div>
      <div className="r-eyebrow mb-2">{title}</div>
      <ProductGrid items={items} />
    </div>
  );
}

const ROOMS = [
  { id: 'bedroom', label: 'Bedroom', lux: 150, cct: 'Warm 3000K' }, { id: 'living', label: 'Living', lux: 200, cct: 'Warm or neutral' },
  { id: 'kitchen', label: 'Kitchen', lux: 300, cct: 'Neutral 4000K' }, { id: 'study', label: 'Study', lux: 400, cct: 'Neutral 4000K' },
  { id: 'shop', label: 'Shop', lux: 500, cct: 'Neutral 4000K' }, { id: 'office', label: 'Office', lux: 500, cct: 'Neutral 4000K' },
  { id: 'showroom', label: 'Showroom', lux: 750, cct: 'Neutral + warm' }, { id: 'warehouse', label: 'Godown', lux: 200, cct: 'Cool 6500K' },
] as const;
const FITTINGS = [
  { id: 'panel', label: 'Panels', lm: 1000, fam: 'led-panels', words: /\b1[25]\s?w\b/ },
  { id: 'downlight', label: 'Downlights', lm: 600, fam: 'downlights', words: /\b[79]\s?w\b/ },
  { id: 'batten', label: 'Battens', lm: 2000, fam: 'bulbs-battens', words: /batten/ },
] as const;
function LightTool() {
  const [room, setRoom] = useState<(typeof ROOMS)[number]['id']>('bedroom');
  const [fit, setFit] = useState<(typeof FITTINGS)[number]['id']>('panel');
  const [L, setL] = useState(12); const [W, setW] = useState(12);
  const t = useT();
  const r = ROOMS.find((x) => x.id === room)!; const f = FITTINGS.find((x) => x.id === fit)!;
  const n = Math.max(1, Math.ceil((r.lux * (L * 0.3048) * (W * 0.3048)) / (f.lm * 0.6 * 0.8)));
  return (
    <div className="space-y-3.5">
      <Chips label="Room" value={room} onChange={setRoom} options={ROOMS.map((x) => ({ id: x.id, label: x.label }))} />
      <div className="grid grid-cols-2 gap-2"><Step label="Length" value={L} onChange={setL} unit="ft" /><Step label="Width" value={W} onChange={setW} unit="ft" /></div>
      <Chips label="Fitting" value={fit} onChange={setFit} options={FITTINGS.map((x) => ({ id: x.id, label: x.label }))} />
      <Answer items={[{ label: t(f.label), big: `${n}`, sub: t('≈{n} lumens each', { n: f.lm }) }, { label: t('Light colour'), big: t(r.cct.split(' ')[0]), sub: t('{n} lux target', { n: r.lux }) }]} />
      <Fits family={f.fam} words={f.words} title={t(`Avatar ${f.label.toLowerCase()} · your price`)} />
    </div>
  );
}

function FanTool() {
  const t = useT();
  const [L, setL] = useState(12); const [W, setW] = useState(14);
  const area = L * W;
  const rec = area <= 80 ? { sweep: '600–900', mm: /\b(600|900)\b/, n: 1 } : area <= 120 ? { sweep: '900–1050', mm: /\b(900|1050)\b/, n: 1 } : area <= 175 ? { sweep: '1200', mm: /\b1200\b/, n: 1 }
    : area <= 300 ? { sweep: '1400', mm: /\b(1400|1200)\b/, n: 1 } : { sweep: '1200', mm: /\b1200\b/, n: Math.ceil(area / 150) };
  return (
    <div className="space-y-3.5">
      <div className="grid grid-cols-2 gap-2"><Step label="Length" value={L} onChange={setL} unit="ft" /><Step label="Width" value={W} onChange={setW} unit="ft" /></div>
      <Answer items={[{ label: t('Sweep'), big: `${rec.sweep}`, sub: 'mm' }, { label: t('Fans'), big: `${rec.n}`, sub: t('{n} sq ft room', { n: area }) }]} />
      <p className="text-[12.5px] text-[var(--text-3)]">{t('Blades 8–9 ft above the floor. BLDC fans use about half the power.')}</p>
      <Fits family="ceiling-fans" words={rec.mm} title={t('Avatar ceiling fans · your price')} />
    </div>
  );
}

const SIZES = [1.5, 2.5, 4, 6, 10, 16, 25] as const;
type Size = (typeof SIZES)[number];
const IZ30: Record<Size, number> = { 1.5: 17.5, 2.5: 24, 4: 32, 6: 41, 10: 57, 16: 76, 25: 101 };
const RES: Record<Size, number> = { 1.5: 13.3, 2.5: 7.98, 4: 4.95, 6: 3.3, 10: 1.91, 16: 1.21, 25: 0.78 };
const MCBS = [6, 10, 16, 20, 25, 32, 40, 50, 63];
type Kind = 'light' | 'socket' | 'heat' | 'motor';
const LOADS: { id: string; k: string; w: number; kind: Kind }[] = [
  { id: 'light', k: 'Lights & fans', w: 600, kind: 'light' }, { id: 'socket', k: '16A sockets', w: 2000, kind: 'socket' },
  { id: 'ac15', k: '1.5 ton AC', w: 1600, kind: 'motor' }, { id: 'ac2', k: '2 ton AC', w: 2200, kind: 'motor' },
  { id: 'g2', k: 'Geyser 2 kW', w: 2000, kind: 'heat' }, { id: 'g3', k: 'Geyser 3 kW', w: 3000, kind: 'heat' },
  { id: 'pump', k: 'Pump 1 HP', w: 1000, kind: 'motor' }, { id: 'ind', k: 'Induction', w: 2000, kind: 'heat' },
];
const PF: Record<Kind, number> = { light: 0.9, socket: 0.95, heat: 1, motor: 0.8 };
const MIN: Record<Kind, Size> = { light: 1.5, socket: 2.5, heat: 2.5, motor: 2.5 };
function WireTool() {
  const t = useT();
  const [load, setLoad] = useState('ac15');
  const [len, setLen] = useState(15);
  const { w, kind } = LOADS.find((x) => x.id === load)!;
  const r = useMemo(() => {
    const ib = w / (230 * PF[kind]);
    let mcb = MCBS.find((m) => m >= (kind === 'motor' ? ib * 1.25 : ib)) ?? 63;
    if (kind === 'socket') mcb = Math.max(mcb, 16);
    if (kind === 'light') mcb = Math.max(mcb, 6);
    let i = SIZES.findIndex((s) => s >= MIN[kind] && IZ30[s] * 0.87 >= mcb);
    const limit = kind === 'light' ? 3 : 5;
    const pct = (s: Size) => ((2 * len * ib * RES[s]) / 1000 / 230) * 100;
    while (i >= 0 && i < SIZES.length - 1 && pct(SIZES[i]) > limit) i++;
    const size = SIZES[Math.max(0, i)];
    return { ib, mcb, size, drop: pct(size) };
  }, [w, kind, len]);
  const sizeRe = useMemo(() => new RegExp(`\\b${String(r.size).replace('.', '\\.')}0*\\s?(mm|sq)`), [r.size]);
  const mcbRe = useMemo(() => new RegExp(`\\b${r.mcb}\\s?a\\b`), [r.mcb]);
  return (
    <div className="space-y-3.5">
      <Chips label="What's on the circuit" value={load} onChange={setLoad} options={LOADS.map((x) => ({ id: x.id, label: x.k }))} />
      <Step label="Distance from the MCB box" value={len} onChange={setLen} unit="m" min={1} max={100} />
      <Answer items={[{ label: t('Wire'), big: `${r.size}`, sub: t('mm² · {n}% drop', { n: fmt(r.drop) }) }, { label: 'MCB', big: `${r.mcb} A`, sub: t(kind === 'motor' || kind === 'socket' ? 'C-curve' : 'B or C-curve') }]} />
      <p className="text-[12.5px] text-[var(--text-3)]">{t('About {n} A. Every circuit needs an earth and a 30 mA RCCB.', { n: fmt(r.ib) })}</p>
      <Fits family="house-wires" words={sizeRe} title={t('Avatar {n} mm² wire · your price', { n: r.size })} />
      <Fits family="protection" words={mcbRe} title={t('Avatar {n} A MCB · your price', { n: r.mcb })} />
    </div>
  );
}

const LITRES = [6, 10, 15, 25, 35, 50];
function GeyserTool() {
  const t = useT();
  const [people, setPeople] = useState(4);
  const [use, setUse] = useState<'bucket' | 'shower' | 'tub'>('bucket');
  const [cold, setCold] = useState<'yes' | 'no'>('yes');
  let i = use === 'bucket' ? (people <= 2 ? 1 : people <= 4 ? 2 : 3) : use === 'shower' ? (people <= 2 ? 2 : people <= 4 ? 3 : 4) : 5;
  if (cold === 'yes') i = Math.min(LITRES.length - 1, i + 1);
  const litres = LITRES[i];
  const mins = ((litres * (cold === 'yes' ? 45 : 35) * 1.163) / 2000) * 60;
  return (
    <div className="space-y-3.5">
      <Step label="People bathing" value={people} onChange={setPeople} min={1} max={10} />
      <Chips label="How they bathe" value={use} onChange={setUse} options={[{ id: 'bucket', label: 'Bucket' }, { id: 'shower', label: 'Shower' }, { id: 'tub', label: 'Tub' }]} />
      <Chips label="Cold place (hills, winter)" value={cold} onChange={setCold} options={[{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }]} />
      <Answer items={[{ label: t('Geyser'), big: `${litres} L`, sub: t(cold === 'yes' ? 'one size up for cold water' : 'storage') }, { label: t('Heats in'), big: t('{n} min', { n: Math.round(mins) }), sub: t('with 2 kW') }]} />
      <Fits family="water-heaters" words={new RegExp(`\\b${litres}\\s?(l|ltr|litre)`)} title={t('Avatar {n} L geysers · your price', { n: litres })} />
    </div>
  );
}

export function ToolPanel({ id }: { id: ToolId }) {
  return (
    <div className="r-card p-4">
      {id === 'light' && <LightTool />}
      {id === 'fan' && <FanTool />}
      {id === 'wire' && <WireTool />}
      {id === 'geyser' && <GeyserTool />}
    </div>
  );
}
