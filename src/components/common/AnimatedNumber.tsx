import React, { useEffect, useRef, useState } from 'react';


const prefersReducedMotion = () => {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};

const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);

export function useCountUp(value: number, duration = 620) {
  const [shown, setShown] = useState(value);
  const fromRef = useRef(value);
  const frameRef = useRef<number>();

  useEffect(() => {
    const from = fromRef.current;
    const to = Number.isFinite(value) ? value : 0;
    fromRef.current = to;

    const delta = Math.abs(to - from);
    const trivial = delta === 0 || (Math.abs(to) > 0 && delta / Math.abs(to) < 0.005);
    if (prefersReducedMotion() || trivial) { setShown(to); return; }

    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      setShown(from + (to - from) * easeOut(t));
      if (t < 1) frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => { if (frameRef.current) cancelAnimationFrame(frameRef.current); };
  }, [value, duration]);

  return shown;
}

export function AnimatedNumber({ value, format, duration, className, style }: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  const shown = useCountUp(value, duration);
  const text = format ? format(shown) : String(Math.round(shown));
  return (
    <span className={'tabular-nums ' + (className || '')} style={style} aria-label={format ? format(value) : String(value)}>
      {text}
    </span>
  );
}
