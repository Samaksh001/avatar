export const serialOf = (no: string) => { const m = String(no || '').match(/(\d+)\D*$/); return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER; };
const seriesOf = (no: string) => String(no || '').replace(/\d+\D*$/, '').trim().toUpperCase();
export const bySerial = <T extends { date: string; no: string; firm?: string }>(rows: T[]) => [...rows].sort((a, b) =>
  String(a.date).localeCompare(String(b.date)) || String(a.firm || '').localeCompare(String(b.firm || ''))
  || seriesOf(a.no).localeCompare(seriesOf(b.no)) || serialOf(a.no) - serialOf(b.no) || String(a.no).localeCompare(String(b.no)));
