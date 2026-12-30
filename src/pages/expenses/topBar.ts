import { useEffect, useState } from 'react';
import { useApp } from '../../app/store';
import { COMBINED, useFirmOptions } from '../../app/firmScope';
import type { FirmOption } from '../../app/firmScopeRules';
import { firmTag } from '../../app/company';
import type { RangePreset } from '../../utils/dateRanges';
import { firm3Of, rangeOf, type Firm3, type Period, type usePeriod } from './look';

export type Dates = { from: string; to: string }; 

export const ymdToIso = (s: string) => (s && s.length >= 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : '');
export const isoToYmd = (s: string) => String(s || '').replace(/-/g, '');

export function companyFor(f: Firm3, current: string, options: FirmOption[]): string | null {
  if (f === 'all') return options.some((o) => o.key === COMBINED) ? COMBINED : null;
  const cur = options.find((o) => o.key === current);
  const testing = /\btesting\b/i.test(cur?.name || current);
  const fits = options.filter((o) => o.key !== COMBINED && !o.oldBooks && firmTag(o.name || o.key) === f);
  return (fits.find((o) => /\btesting\b/i.test(o.name) === testing) || fits[0])?.key || null;
}

export function useTopBarFirm3(): [Firm3, (f: Firm3) => void] {
  const topFirm = useApp((s) => s.firm);
  const setTopFirm = useApp((s) => s.setFirm);
  const options = useFirmOptions();
  const [local, setLocal] = useState<Firm3>(() => firm3Of(topFirm));
  useEffect(() => { setLocal(firm3Of(topFirm)); }, [topFirm]);
  const choose = (f: Firm3) => {
    setLocal(f);
    const key = companyFor(f, topFirm, options);
    if (key && key !== topFirm) setTopFirm(key);
  };
  return [local, choose];
}

export function useTopBarDates<K extends string>(o: {
  key: K; setKey: (k: K) => void; custom: Dates; setCustom: (d: Dates) => void;
  window: Dates; presetOf: Partial<Record<K, RangePreset>>; rangeOf: (k: K, custom: Dates) => Dates; customKey: K;
}): { setKey: (k: K) => void; setCustom: (d: Dates) => void } {
  const preset = useApp((s) => s.preset);
  const range = useApp((s) => s.range);
  const setPreset = useApp((s) => s.setPreset);
  const setCustomRange = useApp((s) => s.setCustomRange);
  useEffect(() => {
    const same = (Object.keys(o.presetOf) as K[]).find((k) => o.presetOf[k] === preset);
    if (same) { if (o.key !== same) o.setKey(same); return; }
    if (!range) return;
    const want = { from: ymdToIso(range.from), to: ymdToIso(range.to) };
    if (o.window.from === want.from && o.window.to === want.to) return;
    o.setCustom(want); o.setKey(o.customKey);
  }, [preset, range?.from, range?.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const setKey = (k: K) => {
    o.setKey(k);
    const p = o.presetOf[k];
    if (p) { if (p !== preset) setPreset(p); return; }
    const r = o.rangeOf(k, o.custom);
    if (r.from && r.to) setCustomRange({ from: isoToYmd(r.from), to: isoToYmd(r.to) });
  };
  const setCustom = (d: Dates) => {
    o.setCustom(d);
    if (d.from && d.to && d.from <= d.to) setCustomRange({ from: isoToYmd(d.from), to: isoToYmd(d.to) });
  };
  return { setKey, setCustom };
}

const LOOK_PRESETS: Partial<Record<Period, RangePreset>> = { month: 'thisMonth', last: 'lastMonth', fy: 'thisFY', lastfy: 'lastFY' };
export function useTopBarPeriod(p: ReturnType<typeof usePeriod>): ReturnType<typeof usePeriod> {
  const sync = useTopBarDates<Period>({
    key: p.period, setKey: p.setPeriod, custom: p.custom, setCustom: p.setCustom, window: { from: p.from, to: p.to },
    presetOf: LOOK_PRESETS, rangeOf: (k, c) => rangeOf(k, c), customKey: 'custom',
  });
  return { ...p, setPeriod: sync.setKey as typeof p.setPeriod, setCustom: sync.setCustom as typeof p.setCustom };
}
