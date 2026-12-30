import React from 'react';

export function ZoomControls({ zoomIn, zoomOut, reset, zoomed }: { zoomIn: () => void; zoomOut: () => void; reset: () => void; zoomed: boolean }) {
  return (
    <div className="absolute right-2 top-2 z-10 flex flex-col gap-1">
      <button type="button" onClick={zoomIn} title="Zoom in" className="grid h-7 w-7 place-items-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--text-2)] shadow-pop hover:bg-[var(--surface-2)]">+</button>
      <button type="button" onClick={zoomOut} title="Zoom out" className="grid h-7 w-7 place-items-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--text-2)] shadow-pop hover:bg-[var(--surface-2)]">−</button>
      {zoomed && (
        <button type="button" onClick={reset} title="Reset view" className="grid h-7 w-7 place-items-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[11px] font-semibold text-[var(--text-2)] shadow-pop hover:bg-[var(--surface-2)]">⤾</button>
      )}
    </div>
  );
}
