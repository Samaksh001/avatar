import {
  startOfWeek, endOfWeek, startOfMonth, endOfMonth, startOfQuarter, endOfQuarter,
  subWeeks, subMonths, subQuarters, subYears, addDays,
} from 'date-fns';
import { dateToYmd } from './format';
import type { DateRange } from '../types';

export type RangePreset =
  | 'today' | 'yesterday' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth'
  | 'thisQuarter' | 'lastQuarter' | 'thisFY' | 'lastFY' | 'all' | 'custom';

export const PRESET_LABELS: Record<RangePreset, string> = {
  today: 'Today', yesterday: 'Yesterday', thisWeek: 'This Week', lastWeek: 'Last Week',
  thisMonth: 'This Month', lastMonth: 'Last Month', thisQuarter: 'This Quarter', lastQuarter: 'Last Quarter',
  thisFY: 'This Financial Year', lastFY: 'Last Financial Year', all: 'All Time', custom: 'Custom Range',
};

function fyStart(d: Date): Date {
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return new Date(y, 3, 1); 
}

export function presetToRange(preset: RangePreset, today = new Date()): DateRange | null {
  const r = (a: Date, b: Date): DateRange => ({ from: dateToYmd(a), to: dateToYmd(b) });
  switch (preset) {
    case 'today': return r(today, today);
    case 'yesterday': { const y = addDays(today, -1); return r(y, y); }
    case 'thisWeek': return r(startOfWeek(today, { weekStartsOn: 1 }), endOfWeek(today, { weekStartsOn: 1 }));
    case 'lastWeek': { const w = subWeeks(today, 1); return r(startOfWeek(w, { weekStartsOn: 1 }), endOfWeek(w, { weekStartsOn: 1 })); }
    case 'thisMonth': return r(startOfMonth(today), endOfMonth(today));
    case 'lastMonth': { const m = subMonths(today, 1); return r(startOfMonth(m), endOfMonth(m)); }
    case 'thisQuarter': return r(startOfQuarter(today), endOfQuarter(today));
    case 'lastQuarter': { const q = subQuarters(today, 1); return r(startOfQuarter(q), endOfQuarter(q)); }
    case 'thisFY': { const s = fyStart(today); return r(s, new Date(s.getFullYear() + 1, 2, 31)); }
    case 'lastFY': { const s = subYears(fyStart(today), 1); return r(s, new Date(s.getFullYear() + 1, 2, 31)); }
    case 'all': return null;
    case 'custom': return null;
  }
}

export function comparativePeriods(today = new Date()) {
  const r = (label: string, a: Date, b: Date) => ({ label, from: dateToYmd(a), to: dateToYmd(b) });
  const fy = fyStart(today);
  const lastFy = subYears(fy, 1);
  return [
    r('This Month', startOfMonth(today), endOfMonth(today)),
    r('Last Month', startOfMonth(subMonths(today, 1)), endOfMonth(subMonths(today, 1))),
    r('This Quarter', startOfQuarter(today), endOfQuarter(today)),
    r('Last Quarter', startOfQuarter(subQuarters(today, 1)), endOfQuarter(subQuarters(today, 1))),
    r('This FY', fy, new Date(fy.getFullYear() + 1, 2, 31)),
    r('Last FY', lastFy, new Date(lastFy.getFullYear() + 1, 2, 31)),
    r('April', new Date(fy.getFullYear(), 3, 1), new Date(fy.getFullYear(), 3, 30)),
    r('May', new Date(fy.getFullYear(), 4, 1), new Date(fy.getFullYear(), 4, 31)),
    r('June', new Date(fy.getFullYear(), 5, 1), new Date(fy.getFullYear(), 5, 30)),
  ];
}
