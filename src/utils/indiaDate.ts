
const isoFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
const labelFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });

type When = Date | number | string | null | undefined;

export function toDate(at: When): Date | null {
  if (at === null || at === undefined || at === '') return null;
  if (at instanceof Date) return Number.isNaN(at.getTime()) ? null : at;
  if (typeof at === 'number') { const d = new Date(at); return Number.isNaN(d.getTime()) ? null : d; }
  const s = String(at).trim();
  const ymd = s.match(/^(\d{4})-?(\d{2})-?(\d{2})$/);
  const d = ymd ? new Date(`${ymd[1]}-${ymd[2]}-${ymd[3]}T12:00:00+05:30`) : new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function indiaIsoDate(at: When = new Date()): string {
  const d = toDate(at);
  return d ? isoFmt.format(d) : '';
}

export function indiaYmd(at: When = new Date()): string {
  return indiaIsoDate(at).replace(/-/g, '');
}

export function indiaDateLabel(at: When, fallback = '—'): string {
  const d = toDate(at);
  return d ? labelFmt.format(d) : fallback;
}

export function indiaDaysAgo(at: When, now: When = new Date()): number | null {
  const a = indiaIsoDate(at), b = indiaIsoDate(now);
  if (!a || !b) return null;
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
