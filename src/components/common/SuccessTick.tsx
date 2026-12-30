import React from 'react';

export function SuccessTick({ size = 22, label }: { size?: number; label?: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="tick-ring shrink-0">
        <circle cx="12" cy="12" r="11" fill="var(--ok-bg, var(--accent-soft))" stroke="var(--ok)" strokeWidth="1.4" />
        <path className="tick-mark" d="M7 12.4l3.2 3.2L17 8.8" fill="none" stroke="var(--ok)"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {label && <span className="text-[length:var(--t-sm)] font-semibold" style={{ color: 'var(--ok)' }}>{label}</span>}
    </span>
  );
}

export function FailTick({ size = 22, label }: { size?: number; label?: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="tick-ring shrink-0">
        <circle cx="12" cy="12" r="11" fill="var(--bad-bg, var(--surface-3))" stroke="var(--bad)" strokeWidth="1.4" />
        <path className="tick-mark" d="M8.5 8.5l7 7M15.5 8.5l-7 7" fill="none" stroke="var(--bad)"
          strokeWidth="2" strokeLinecap="round" />
      </svg>
      {label && <span className="text-[length:var(--t-sm)] font-semibold" style={{ color: 'var(--bad)' }}>{label}</span>}
    </span>
  );
}
