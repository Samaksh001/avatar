const SPELLING: Record<string, string> = {
  acessories: 'accessories', accesories: 'accessories', acessory: 'accessory', siganture: 'signature',
  almunium: 'aluminium', aluminum: 'aluminium', mixcer: 'mixer', holdar: 'holder', condensor: 'condenser',
};
export const sheetLabel = (s: string) => String(s || '').toLowerCase().replace(/[a-z0-9]+/g, (raw) => {
  const w = SPELLING[raw] || raw;
  return w.length <= 3 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1);
});
export function sheetNames(rows: { sheet: string; section?: string | null }[], sheets: string[]): Map<string, string> {
  const sections = new Map<string, Set<string>>();
  for (const r of rows) { if (!sections.has(r.sheet)) sections.set(r.sheet, new Set()); if (r.section) sections.get(r.sheet)!.add(r.section); }
  return new Map(sheets.map((s) => {
    if (!/^sheet\s*\d*$/i.test(String(s).trim())) return [s, sheetLabel(s)];
    const one = [...(sections.get(s) || [])];
    return [s, one.length === 1 ? sheetLabel(one[0]) : 'Other'];
  }));
}
