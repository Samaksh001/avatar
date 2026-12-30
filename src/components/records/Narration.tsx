import { noteText } from '../../utils/format';

export function Narration({ text, className = '' }: { text?: string | null; className?: string }) {
  const s = noteText(text);
  return s ? <span title={s} className={`mt-0.5 line-clamp-2 break-words text-[12.5px] italic text-[var(--text-2)] ${className}`}>{s}</span> : null;
}

export const narrationColumn = {
  key: 'narration', header: 'Narration',
  csv: (row: any) => noteText(row.narration),
  render: (row: any) => (noteText(row.narration) ? <span className="block min-w-[160px] max-w-[320px]"><Narration text={row.narration} /></span> : <span className="text-[var(--text-4)]">—</span>),
};
