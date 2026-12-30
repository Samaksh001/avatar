export function godownLine(godowns?: Record<string, number> | null, max = 3): string {
  if (!godowns) return '';
  const parts = Object.entries(godowns)
    .filter(([, q]) => Math.abs(Number(q) || 0) > 0.0005)
    .sort((a, b) => Number(b[1]) - Number(a[1]));
  const shown = parts.slice(0, max).map(([g, q]) => `${g} ${Number(q).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`);
  return parts.length > max ? `${shown.join(' · ')} · +${parts.length - max} more` : shown.join(' · ');
}

export function godownAsOf(at?: string | null): string {
  if (!at) return '';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return `Godowns as of ${d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`;
}

export function godownLabel(g: string): string {
  const s = String(g || '').trim();
  if (/^show\s*room$/i.test(s)) return 'Showroom';
  if (/^main location$/i.test(s)) return 'Main';
  return s;
}

export function godownParts(godowns: Record<string, number> | null | undefined, firm: string): { label: string; qty: number }[] {
  const out = new Map<string, number>();
  for (const [g, q] of Object.entries(godowns || {})) {
    const n = Number(q) || 0;
    if (Math.abs(n) < 0.0005) continue;
    const label = godownLabel(g);
    out.set(label, (out.get(label) || 0) + n);
  }
  return [...out].map(([label, qty]) => ({ label, qty })).sort((a, b) => b.qty - a.qty);
}
