/** The due day comes from the server, which reads the credit period written on each bill in Tally. */
function toDate(value?: string | null): Date | null {
  const s = String(value || '').trim();
  const m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

export function daysPastDue(dueDate?: string | null, today = new Date()): number | null {
  const d = toDate(dueDate);
  if (!d) return null;
  const t = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.floor((t - d.getTime()) / 86_400_000);
}

export function dueText(dueDate?: string | null): string {
  const due = toDate(dueDate);
  if (!due) return '';
  return `Due ${due.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}`;
}

export const dateKey = (v?: string | null) => String(v || '').replace(/-/g, '').slice(0, 8);
