import React, { useState } from 'react';
import { BottomSheet, BigButton, Field, MInput } from './ui';
import { usePeriod, PRESETS, presetPeriod, customPeriod, stepPeriod, canStepForward, periodLabel, type Period } from './period';

const toInput = (ymd: string) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
const fromInput = (v: string) => v.replace(/-/g, '');

function Chevron({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
      <path d={dir === 'left' ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6'} />
    </svg>
  );
}

export function PeriodBar({ value, onChange }: { value?: Period; onChange?: (p: Period) => void } = {}) {
  const shared = usePeriod();
  const period = value || shared.period;
  const set = onChange || shared.setPeriod;
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(toInput(period.from));
  const [to, setTo] = useState(toInput(period.to));
  const label = periodLabel(period);
  const forward = canStepForward(period);
  const arrow = 'grid h-12 w-12 shrink-0 place-items-center rounded-full text-[var(--text-2)] active:bg-[var(--surface-3)] disabled:opacity-30';

  return (
    <>
      <div className="flex items-center gap-1 rounded-full border border-[var(--border-soft)] bg-[var(--surface)] p-0.5 shadow-[var(--sh-1)]">
        <button className={arrow} onClick={() => set(stepPeriod(period, -1))} aria-label="Earlier period"><Chevron dir="left" /></button>
        <button onClick={() => { setFrom(toInput(period.from)); setTo(toInput(period.to)); setOpen(true); }}
          className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center rounded-full px-2 active:bg-[var(--surface-3)]" aria-label={`Period: ${label.title}. Tap to change`}>
          <span className="truncate font-[family-name:var(--f-display)] text-[16px] font-semibold leading-tight text-[var(--text)]">{label.title}</span>
          {label.hint && <span className="text-[11.5px] font-medium leading-tight text-[var(--accent-text)]">{label.hint}</span>}
        </button>
        <button className={arrow} onClick={() => set(stepPeriod(period, 1))} disabled={!forward} aria-label="Later period"><Chevron dir="right" /></button>
      </div>

      <BottomSheet open={open} onClose={() => setOpen(false)} title="Show figures for">
        <div className="grid grid-cols-3 gap-2">
          {PRESETS.map((p) => {
            const on = period.preset === p.key;
            return (
              <button key={p.key} onClick={() => { set(presetPeriod(p.key)); setOpen(false); }} aria-pressed={on}
                className={`min-h-12 rounded-[var(--r-md)] border px-2 text-[13.5px] font-medium ${on ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] active:bg-[var(--surface-3)]'}`}>
                {p.label}
              </button>
            );
          })}
        </div>
        <div className="mt-5 text-[13px] font-semibold text-[var(--text-3)]">Or pick dates</div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Field label="From"><MInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><MInput type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <div className="mt-3">
          <BigButton disabled={!from || !to} onClick={() => { set(customPeriod(fromInput(from), fromInput(to))); setOpen(false); }}>Show these dates</BigButton>
        </div>
      </BottomSheet>
    </>
  );
}
