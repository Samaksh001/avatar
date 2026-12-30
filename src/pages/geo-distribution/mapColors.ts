const GREEN_STOPS = ['#dcfce7', '#86efac', '#22c55e', '#15803d'];
const RED_STOPS = ['#fee2e2', '#fca5a5', '#ef4444', '#b91c1c'];

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function mixHex(a: string, b: string, t: number) {
  const pa = hexToRgb(a), pb = hexToRgb(b);
  const r = Math.round(pa[0] + (pb[0] - pa[0]) * t);
  const g = Math.round(pa[1] + (pb[1] - pa[1]) * t);
  const bl = Math.round(pa[2] + (pb[2] - pa[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

export function colorFor(value: number, max: number, isRisk = false) {
  if (max <= 0) return '#e2e8f0';
  const t = Math.max(0, Math.min(1, value / max));
  const stops = isRisk ? RED_STOPS : GREEN_STOPS;
  const idx = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1)));
  const localT = t * (stops.length - 1) - idx;
  return mixHex(stops[idx], stops[idx + 1], localT);
}

export const NO_DATA_FILL = '#e2e8f0';
