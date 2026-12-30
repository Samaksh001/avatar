import { indiaDateLabel } from './indiaDate';

type Range = { from?: string | null; to?: string | null } | null | undefined;
type CompanyLike = { key: string; name: string };

export function firmLabel(firm: string | null | undefined, companies: CompanyLike[] = []): string {
  if (!firm || firm === '__combined__') return 'All firms';
  const c = companies.find((x) => x.key === firm || x.name === firm);
  return c?.name || firm;
}

export function periodLabel(range: Range): string {
  const from = range?.from && range.from !== '00000000' ? range.from : '';
  const to = range?.to && range.to !== '99999999' ? range.to : '';
  if (!from && !to) return 'All dates';
  return `${from ? indiaDateLabel(from) : 'The start'} to ${to ? indiaDateLabel(to) : 'today'}`;
}

export function asOnLabel(at?: Date | string | number | null): string {
  return `As on ${indiaDateLabel(at ?? new Date())}`;
}

export function lastSyncLabel(asOf?: string | null): string {
  return asOf ? `As on last sync, ${indiaDateLabel(asOf)}` : asOnLabel();
}

export function plainWords(name: string): string {
  const s = String(name || '').replace(/\.(xlsx|csv)$/i, '').replace(/_+|-+(?!\d)/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : 'Report';
}

const cleanPart = (s: string) => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();

/** What a search box leaves in a file, for `filter`; empty when nothing is searched. */
export const searched = (words?: string | null): string | undefined => (words?.trim() ? `matching "${words.trim()}"` : undefined);

export interface DownloadLabel { fileName: string; title: string }

export function downloadLabel({ firm, what, period, filter, ext }: { firm?: string | null; what: string; period?: string | null; filter?: string; ext: 'xlsx' | 'csv' }): DownloadLabel {
  const whatText = plainWords(what);
  const firmText = cleanPart(firm || '');
  const firmPart = firmText && !whatText.toLowerCase().includes(firmText.toLowerCase()) ? firmText : '';
  const fileName = [firmPart, cleanPart(whatText), filter ? cleanPart(`only ${filter}`).slice(0, 60).trim() : '', cleanPart(indiaDateLabel(new Date()))].filter(Boolean).join(' - ');
  const title = [firmPart, whatText, period || asOnLabel(), filter ? `Only: ${filter}` : ''].filter(Boolean).join(' · ');
  return { fileName: `${fileName}.${ext}`, title };
}
