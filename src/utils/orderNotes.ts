export interface OrderNote { id: number; text: string; by: string; at: string }
export function officeNotes(history?: Array<{ id: number; note: string | null; changed_by: string | null; created_at: string }> | null): OrderNote[] {
  return (history || [])
    .filter((h) => h.note && /^(Note:|Salesman's note:)/.test(h.note))
    .map((h) => ({ id: h.id, text: String(h.note).replace(/^Note:\s*/, ''), by: h.changed_by || '', at: h.created_at }));
}

export function lineNoteParts(note?: string | null): { said: string; check: string } {
  const n = String(note || '').trim();
  const at = n.indexOf('Check: ');
  return at < 0 ? { said: n, check: '' } : { said: n.slice(0, at).trim(), check: n.slice(at).trim() };
}
