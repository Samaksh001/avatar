import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  addDays, addMonths, addQuarters, addWeeks, addYears, endOfMonth, endOfQuarter, endOfWeek,
  format, startOfMonth, startOfQuarter, startOfWeek,
} from 'date-fns';
import type { DateRange } from '../types';
import { periodBefore } from '../../server/lib/periodBefore.mjs';

export type PeriodUnit = 'day' | 'week' | 'month' | 'quarter' | 'fy' | 'custom';
export type PeriodPreset = 'today' | 'yesterday' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth' | 'thisQuarter' | 'thisFY' | 'lastFY';
export interface Period { unit: PeriodUnit; from: string; to: string; preset: PeriodPreset | null }

export const PRESETS: { key: PeriodPreset; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'thisWeek', label: 'This week' },
  { key: 'lastWeek', label: 'Last week' },
  { key: 'thisMonth', label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
  { key: 'thisQuarter', label: 'This quarter' },
  { key: 'thisFY', label: 'This year (FY)' },
  { key: 'lastFY', label: 'Last year (FY)' },
];

const ymd = (d: Date) => format(d, 'yyyyMMdd');
export const parseYmd = (s: string) => new Date(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)));
const fyStart = (d: Date) => new Date(d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1, 3, 1);

function span(unit: PeriodUnit, anchor: Date): { from: Date; to: Date } {
  switch (unit) {
    case 'day': return { from: anchor, to: anchor };
    case 'week': return { from: startOfWeek(anchor, { weekStartsOn: 1 }), to: endOfWeek(anchor, { weekStartsOn: 1 }) };
    case 'month': return { from: startOfMonth(anchor), to: endOfMonth(anchor) };
    case 'quarter': return { from: startOfQuarter(anchor), to: endOfQuarter(anchor) };
    default: { const s = fyStart(anchor); return { from: s, to: new Date(s.getFullYear() + 1, 2, 31) }; }
  }
}

const make = (unit: PeriodUnit, anchor: Date, preset: PeriodPreset | null): Period => {
  const s = span(unit, anchor);
  return { unit, from: ymd(s.from), to: ymd(s.to), preset };
};

export function presetPeriod(preset: PeriodPreset, today = new Date()): Period {
  switch (preset) {
    case 'today': return make('day', today, preset);
    case 'yesterday': return make('day', addDays(today, -1), preset);
    case 'thisWeek': return make('week', today, preset);
    case 'lastWeek': return make('week', addWeeks(today, -1), preset);
    case 'thisMonth': return make('month', today, preset);
    case 'lastMonth': return make('month', addMonths(today, -1), preset);
    case 'thisQuarter': return make('quarter', today, preset);
    case 'thisFY': return make('fy', today, preset);
    case 'lastFY': return make('fy', addYears(today, -1), preset);
  }
}

export function customPeriod(from: string, to: string): Period {
  return from <= to ? { unit: 'custom', from, to, preset: null } : { unit: 'custom', from: to, to: from, preset: null };
}

export function stepPeriod(p: Period, dir: -1 | 1): Period {
  const from = parseYmd(p.from);
  if (p.unit === 'custom') {
    const days = Math.round((parseYmd(p.to).getTime() - from.getTime()) / 86400000) + 1;
    return customPeriod(ymd(addDays(from, dir * days)), ymd(addDays(parseYmd(p.to), dir * days)));
  }
  const anchor = p.unit === 'day' ? addDays(from, dir) : p.unit === 'week' ? addWeeks(from, dir) : p.unit === 'month' ? addMonths(from, dir)
    : p.unit === 'quarter' ? addQuarters(from, dir) : addYears(from, dir);
  const next = make(p.unit, anchor, null);
  const named = PRESETS.map((x) => presetPeriod(x.key)).find((x) => x.from === next.from && x.to === next.to);
  return named || next;
}

export const canStepForward = (p: Period, today = new Date()) => p.to < ymd(today);

export function periodLabel(p: Period): { title: string; hint: string } {
  const f = parseYmd(p.from); const t = parseYmd(p.to);
  const presetName = p.preset ? PRESETS.find((x) => x.key === p.preset)?.label || '' : '';
  let title: string;
  if (p.unit === 'day') title = format(f, 'EEE, d MMM yyyy');
  else if (p.unit === 'month') title = format(f, 'MMMM yyyy');
  else if (p.unit === 'fy') title = `FY ${f.getFullYear()}-${String(f.getFullYear() + 1).slice(2)}`;
  else if (p.unit === 'quarter') title = `${format(f, 'MMM')} – ${format(t, 'MMM yyyy')}`;
  else title = f.getFullYear() === t.getFullYear() ? `${format(f, 'd MMM')} – ${format(t, 'd MMM yyyy')}` : `${format(f, 'd MMM yy')} – ${format(t, 'd MMM yy')}`;
  return { title, hint: presetName };
}

export const periodRange = (p: Period): DateRange => ({ from: p.from, to: p.to });
export function rangeSoFar(p: Period, today = new Date()): DateRange {
  const now = ymd(today);
  return { from: p.from, to: p.from <= now && now < p.to ? now : p.to };
}

/** The dates to compare with. The same rule as the desktop and the AI answers. */
export function comparablePrevious(p: Period, today = new Date()): Period {
  const prev = periodBefore({ from: p.from, to: p.to }, ymd(today));
  return prev ? { unit: p.unit, ...prev, preset: null } : stepPeriod(p, -1);
}

export function shortRange(from: string, to: string): string {
  const f = parseYmd(from); const t = parseYmd(to);
  if (from === to) return format(f, 'd MMM');
  return f.getMonth() === t.getMonth() && f.getFullYear() === t.getFullYear() ? `${format(f, 'd')} – ${format(t, 'd MMM')}` : `${format(f, 'd MMM')} – ${format(t, 'd MMM')}`;
}

interface PeriodStore { period: Period; setPeriod: (p: Period) => void }
export const usePeriod = create<PeriodStore>()(persist(
  (set) => ({ period: presetPeriod('thisMonth'), setPeriod: (period) => set({ period }) }),
  {
    name: 'avatar.m.period',
    onRehydrateStorage: () => (state) => {
      if (!state) return;
      const saved = state.period;
      if (!saved?.from || !saved?.to) state.setPeriod(presetPeriod('thisMonth'));
      else if (saved.preset) state.setPeriod(presetPeriod(saved.preset));
    },
  },
));
