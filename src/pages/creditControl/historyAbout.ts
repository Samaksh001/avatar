
const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);

export interface HistoryRow { entity: string | null; entity_id: number | null; before_json: string | null; after_json: string | null }

export function historyAbout(a: HistoryRow): { what: string; change: string } {
  const read = (s: string | null) => { try { const v = s ? JSON.parse(s) : null; return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
  const before = read(a.before_json); const after = read(a.after_json);
  const shop = String(after.retailer || before.retailer || after.retailer_ledger_name || before.retailer_ledger_name || '');
  const limit = (side: Record<string, unknown>) => {
    const n = num(side.limit);
    if (n != null) return rupees(n);
    const f = num(side.formula);
    return f != null ? `the formula (${rupees(f)})` : 'the formula';
  };
  const change = a.entity === 'retailer' && ('limit' in before || 'limit' in after) ? `${limit(before)} → ${limit(after)}` : '';
  const ref = [a.entity, a.entity_id ? `#${a.entity_id}` : ''].filter(Boolean).join(' ');
  return { what: shop ? `${shop}${a.entity_id ? ` · ${ref}` : ''}` : ref, change };
}
