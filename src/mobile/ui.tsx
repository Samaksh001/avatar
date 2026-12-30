import React, { createContext, useContext, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { noOwnBrandCard } from '../app/company';
import { IconChevron, IconClose, IconSearch } from '../components/ui/Icons';
import { Narration } from '../components/records/Narration';

export type Say = (text: string, vars?: Record<string, string | number>) => string;
export const UiWords = createContext<Say>((text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : text));

export type Tone = 'ink' | 'blue' | 'green' | 'red' | 'amber' | 'purple';
export const toneText: Record<Tone, string> = {
  ink: 'text-[var(--text)]',
  blue: 'text-[var(--info)]',
  green: 'text-[var(--ok)]',
  red: 'text-[var(--bad)]',
  amber: 'text-[var(--warn)]',
  purple: 'text-[var(--accent-text)]',
};
const toneChip: Record<Tone, string> = {
  ink: 'bg-[var(--surface-3)] text-[var(--text-2)]',
  blue: 'bg-[var(--info-bg)] text-[var(--info)]',
  green: 'bg-[var(--ok-bg)] text-[var(--ok)]',
  red: 'bg-[var(--bad-bg)] text-[var(--bad)]',
  amber: 'bg-[var(--warn-bg)] text-[var(--warn)]',
  purple: 'bg-[var(--accent-soft-2)] text-[var(--accent-text)]',
};
const toneDot: Record<Tone, string> = {
  ink: 'bg-[var(--text-4)]',
  blue: 'bg-[var(--info)]',
  green: 'bg-[var(--ok)]',
  red: 'bg-[var(--bad)]',
  amber: 'bg-[var(--warn)]',
  purple: 'bg-[var(--accent)]',
};

const pressable = 'transition-colors active:bg-[var(--surface-3)]';

export function MCard({ children, className = '', onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={`overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] shadow-[var(--sh-1)] ${onClick ? `cursor-pointer ${pressable}` : ''} ${className}`}>
      {children}
    </div>
  );
}

export function Group({ title, action, children, className = '' }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={className}>
      {(title || action) && <SectionTitle action={action}>{title}</SectionTitle>}
      <MCard>{children}</MCard>
    </section>
  );
}

export function StatTile({ label, value, tone = 'ink', sub, onClick }: { label: string; value: React.ReactNode; tone?: Tone; sub?: string; onClick?: () => void }) {
  if (noOwnBrandCard(label)) return null;
  return (
    <button onClick={onClick} disabled={!onClick} className={`min-h-[72px] rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-3.5 py-3 text-left shadow-[var(--sh-1)] ${onClick ? pressable : ''}`}>
      <div className="text-[12.5px] leading-tight text-[var(--text-3)]">{label}</div>
      <div className={`mt-1 font-[family-name:var(--f-display)] text-[21px] font-semibold leading-none tabular-nums ${toneText[tone]}`}>{value}</div>
      {sub && <div className="mt-1 text-[11.5px] text-[var(--text-4)]">{sub}</div>}
    </button>
  );
}

export function Pill({ children, tone = 'ink', className = '' }: { children: React.ReactNode; tone?: Tone; className?: string }) {
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${toneChip[tone]} ${className}`}>{children}</span>;
}

export function StatusText({ children, tone = 'ink' }: { children: React.ReactNode; tone?: Tone }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[12px] font-medium ${tone === 'ink' ? 'text-[var(--text-3)]' : toneText[tone]}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${toneDot[tone]}`} />
      {children}
    </span>
  );
}

export function ListRow({ title, subtitle, note, right, rightSub, tone = 'ink', onClick, leading }: {
  title: React.ReactNode; subtitle?: React.ReactNode; note?: string | null; right?: React.ReactNode; rightSub?: React.ReactNode; tone?: Tone; onClick?: () => void; leading?: React.ReactNode;
}) {
  return (
    <button onClick={onClick} disabled={!onClick} className={`flex min-h-[60px] w-full items-center gap-3 border-b border-[var(--border-soft)] px-4 py-3 text-left last:border-0 ${onClick ? pressable : ''}`}>
      {leading}
      <div className="min-w-0 flex-1">
        <div className="break-words text-[15px] font-semibold leading-[1.375] text-[var(--text)]">{title}</div>
        {subtitle !== undefined && <div className="mt-0.5 break-words text-[13px] leading-[1.375] text-[var(--text-3)]">{subtitle}</div>}
        <Narration text={note} />
      </div>
      {(right !== undefined || rightSub !== undefined) && (
        <div className="max-w-[45%] shrink-0 text-right">
          {right !== undefined && <div className={`truncate text-[14px] font-semibold tabular-nums ${toneText[tone]}`}>{right}</div>}
          {rightSub !== undefined && <div className="mt-0.5 truncate text-[12px] tabular-nums text-[var(--text-4)]">{rightSub}</div>}
        </div>
      )}
      {onClick && <IconChevron className="shrink-0 text-[var(--text-4)] opacity-60" width={15} height={15} />}
    </button>
  );
}

export function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex min-h-6 items-end justify-between gap-2 px-1">
      <h2 className="text-[14px] font-semibold text-[var(--text-2)]">{children}</h2>
      {action}
    </div>
  );
}

export function TextAction({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="-my-3 -mr-1 flex min-h-11 items-center px-1 text-[13px] font-semibold text-[var(--accent-text)]">{children}</button>
  );
}

export function FilterChips<T extends string>({ options, value, onChange, fit = false }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void; fit?: boolean }) {
  return (
    <div role="tablist" className={`-mx-3 flex ${fit ? 'gap-1' : 'gap-1.5'} overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}>
      {options.map((o) => {
        const on = value === o.key;
        return (
          <button key={o.key} role="tab" aria-selected={on} onClick={() => onChange(o.key)}
            className={`flex min-h-11 items-center rounded-full border font-semibold transition-colors ${fit ? 'min-w-fit flex-1 justify-center whitespace-nowrap px-2 text-[13px]' : 'shrink-0 px-3.5 text-[13.5px]'} ${on ? 'border-[var(--accent-line)] bg-[var(--accent-soft-2)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] active:bg-[var(--surface-3)]'}`}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function SelectPill<T extends string>({ label, value, options, onChange, className = 'shrink-0' }: { label: string; value: T; options: { key: T; label: string }[]; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={`relative inline-flex ${className}`}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}
        className="min-h-11 w-full min-w-0 appearance-none truncate rounded-full border border-[var(--border)] bg-[var(--surface)] pl-3.5 pr-8 text-[13.5px] font-semibold text-[var(--text-2)] outline-none focus:border-[var(--accent)] focus:shadow-[var(--sh-focus)]">
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
      <svg aria-hidden="true" viewBox="0 0 24 24" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-3)]"><path d="M6 9l6 6 6-6" /></svg>
    </div>
  );
}

export function SearchBar({ value, onChange, placeholder = 'Search…', trailing, autoFocus }: { value: string; onChange: (v: string) => void; placeholder?: string; trailing?: React.ReactNode; autoFocus?: boolean }) {
  const say = useContext(UiWords);
  return (
    <div className="flex min-h-12 items-center gap-2 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] pl-3.5 pr-1 focus-within:border-[var(--accent)] focus-within:shadow-[var(--sh-focus)]">
      <IconSearch className="shrink-0 text-[var(--text-4)]" width={18} height={18} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} type="search" enterKeyHint="search" autoFocus={autoFocus}
        className="min-w-0 flex-1 bg-transparent py-2 text-[15px] text-[var(--text)] outline-none focus-visible:outline-none placeholder:text-[var(--text-4)] [&::-webkit-search-cancel-button]:hidden" />
      {value && <button onClick={() => onChange('')} aria-label={say('Clear search')} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[var(--text-4)] active:bg-[var(--surface-3)]"><IconClose width={16} height={16} /></button>}
      {trailing}
    </div>
  );
}

let openSheets = 0;

const sheetStack: { current: () => void }[] = [];
const hasMark = () => !!(window.history.state as { sheet?: boolean } | null)?.sheet;
const addMark = () => { if (!hasMark()) window.history.pushState({ ...(window.history.state || {}), sheet: true }, ''); };
const dropMark = () => { if (!sheetStack.length && hasMark()) window.history.back(); };
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    if (hasMark()) { if (!sheetStack.length) window.history.back(); return; } 
    const top = sheetStack[sheetStack.length - 1];
    if (!top) return;
    top.current();
    setTimeout(() => { if (sheetStack.length) addMark(); }, 60); 
  });
}

export function useCloseOnBack(open: boolean, onClose: () => void) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); ref.current(); } };
    document.addEventListener('keydown', onKey, true);
    openSheets += 1;
    sheetStack.push(ref);
    addMark();
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey, true);
      openSheets = Math.max(0, openSheets - 1);
      const at = sheetStack.lastIndexOf(ref); if (at >= 0) sheetStack.splice(at, 1);
      setTimeout(dropMark, 60);
      if (!openSheets) document.body.style.overflow = '';
    };
  }, [open]);
}

export function BottomSheet({ open, onClose, title, children, footer, search }: { open: boolean; onClose: () => void; title?: React.ReactNode; children: React.ReactNode; footer?: React.ReactNode; search?: React.ReactNode }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const say = useContext(UiWords);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCloseRef.current(); };
    document.addEventListener('keydown', onKey);
    openSheets += 1;
    sheetStack.push(onCloseRef);
    addMark();
    document.body.style.overflow = 'hidden';
    previouslyFocused.current = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      openSheets = Math.max(0, openSheets - 1);
      const at = sheetStack.lastIndexOf(onCloseRef); if (at >= 0) sheetStack.splice(at, 1);
      setTimeout(dropMark, 60); 
      if (!openSheets) document.body.style.overflow = '';
      previouslyFocused.current?.focus?.({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col justify-end" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
      <div className="absolute inset-0 bg-[rgba(29,17,33,.45)] animate-[fadein_.15s_ease]" onClick={onClose} />
      <div ref={dialogRef} tabIndex={-1} className={`relative w-full overflow-hidden bg-[var(--bg)] shadow-[var(--sh-4)] animate-[slideup_.2s_ease] outline-none ${search ? 'h-[100dvh]' : 'max-h-[90vh] rounded-t-[var(--r-2xl)]'}`}>
        <div className={`flex flex-col ${search ? 'h-[100dvh]' : 'max-h-[90vh]'}`} style={search ? { paddingTop: 'env(safe-area-inset-top)' } : undefined}>
          {!search && <div className="flex justify-center pt-2.5"><div className="h-1 w-9 rounded-full bg-[var(--border-strong)]" /></div>}
          {title && (
            <div className="flex items-center justify-between gap-2 py-1 pl-4 pr-1.5">
              <div className="min-w-0 break-words font-[family-name:var(--f-display)] text-[18px] font-semibold text-[var(--text)]">{title}</div>
              <button onClick={onClose} aria-label={say('Close')} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--text-3)] active:bg-[var(--surface-3)]"><IconClose width={20} height={20} /></button>
            </div>
          )}
          {search && <div className="px-4 pb-2 pt-1">{search}</div>}
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 pb-5 pt-1">{children}</div>
          {footer && <div className="border-t border-[var(--border-soft)] bg-[var(--surface)] px-4 pt-3" style={{ paddingBottom: 'max(env(safe-area-inset-bottom),12px)' }}>{footer}</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <div className="mb-1.5 text-[13px] font-medium text-[var(--text-2)]">{label}</div>
      {children}
      {hint && <div className="mt-1 text-[12px] text-[var(--text-4)]">{hint}</div>}
    </label>
  );
}

const inputCls = 'w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-[16px] text-[var(--text)] outline-none placeholder:text-[var(--text-4)] focus:border-[var(--accent)] focus:shadow-[var(--sh-focus)]';

export function MInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`min-h-12 py-2.5 ${inputCls} ${props.className || ''}`} />;
}
export function MTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`py-3 ${inputCls} ${props.className || ''}`} />;
}

export type StepperInput = { kind: 'empty' } | { kind: 'refused'; message: string } | { kind: 'number'; n: number };
export function readStepperInput(raw: string): StepperInput {
  const s = String(raw ?? '').trim();
  if (!s) return { kind: 'empty' };
  if (/^\d+$/.test(s)) return { kind: 'number', n: parseInt(s, 10) };
  if (/^-/.test(s)) return { kind: 'refused', message: 'No minus numbers' };
  if (/^\d*[.,]\d*$/.test(s)) return { kind: 'refused', message: 'Whole numbers only' };
  return { kind: 'refused', message: 'Numbers only' };
}

export function Stepper({ value, onChange, min = 0, max, confirmAbove, unit }: {
  value: number; onChange: (n: number) => void; min?: number; max?: number;
  confirmAbove?: number;
  unit?: string;
}) {
  const say = useContext(UiWords);
  const btn = 'grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-lg font-semibold text-[var(--text-2)] active:bg-[var(--surface-3)]';
  const [text, setText] = React.useState(String(value));
  const [msg, setMsg] = React.useState('');
  const [ask, setAsk] = React.useState<number | null>(null);
  const focused = useRef(false);
  const before = useRef(value);
  useEffect(() => { if (!focused.current && ask == null) setText(String(value)); }, [value, ask]);
  const commit = (n: number) => { setAsk(null); setMsg(''); setText(String(n)); onChange(n); };
  const typed = (raw: string) => {
    const r = readStepperInput(raw);
    setText(String(raw).slice(0, 8));
    if (r.kind === 'refused') { setAsk(null); setMsg(r.message); return; }
    if (r.kind === 'empty') { setMsg(''); setAsk(null); return; }
    const n = r.n;
    // "0" may be the start of "05": taking the item out waits until the person leaves the box.
    if (n === 0 && min === 0 && value > 0) { setAsk(null); setMsg(''); return; }
    if (n < min) { setAsk(null); setMsg(min >= 1 && n === 0 ? 'Use Remove to take it out' : `At least ${min}`); return; }
    if (max != null && n > max) { setAsk(null); setMsg(`At most ${max.toLocaleString('en-IN')}`); return; }
    if (confirmAbove != null && n > confirmAbove && n !== value && n !== before.current) {
      setMsg(''); setAsk(n);
      if (value !== before.current) onChange(before.current);
      return;
    }
    commit(n);
  };
  const step = (n: number) => { before.current = n; commit(n); };
  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => step(Math.max(min, value - 1))} aria-label="Decrease quantity" className={btn}>−</button>
        <input value={text} onChange={(e) => typed(e.target.value)}
          onFocus={() => { focused.current = true; if (ask == null) before.current = value; }}
          onBlur={() => {
            focused.current = false;
            if (ask != null) return;
            const r = readStepperInput(text);
            if (r.kind === 'number' && r.n === 0 && min === 0 && value > 0) { commit(0); return; }
            setText(String(value));
            if (r.kind === 'empty' || (r.kind === 'number' && r.n === value)) setMsg('');
            else if (msg && !/Kept /.test(msg)) setMsg(`${msg}. Kept ${value.toLocaleString('en-IN')}.`);
          }}
          inputMode="numeric" enterKeyHint="done" aria-label="Quantity" aria-invalid={msg ? true : undefined}
          className={`min-h-11 w-16 rounded-[var(--r-sm)] border bg-[var(--surface)] text-center text-[16px] font-semibold tabular-nums text-[var(--text)] outline-none focus:border-[var(--accent)] ${msg ? 'border-[var(--bad)]' : 'border-[var(--border)]'}`} />
        <button type="button" onClick={() => step(max != null ? Math.min(max, value + 1) : value + 1)} aria-label="Increase quantity" className={btn}>+</button>
        {unit ? <span className="text-[12.5px] font-medium text-[var(--text-3)]">{unit}</span> : null}
      </div>
      {msg && <div role="status" className="text-[12px] font-medium text-[var(--bad)]">{say(msg)}</div>}
      {ask != null && (
        <div role="alertdialog" aria-label="Check the quantity" className="flex flex-wrap items-center gap-2 rounded-[var(--r-sm)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-2 py-1 text-[12.5px] text-[var(--warn)]">
          <span>{ask.toLocaleString('en-IN')}{unit ? ` ${unit}` : ''} — is that right?</span>
          <button type="button" onClick={() => step(ask)} className="min-h-9 rounded-full bg-[var(--warn)] px-3 font-semibold text-white">Yes</button>
          <button type="button" onClick={() => step(before.current)} className="min-h-9 rounded-full border border-[var(--warn-line)] px-3 font-semibold">No</button>
        </div>
      )}
    </div>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <span aria-hidden className="inline-block shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent" style={{ width: size, height: size }} />;
}

export function BigButton({ children, onClick, tone = 'primary', disabled, busy, type = 'button' }: { children: React.ReactNode; onClick?: () => void; tone?: 'primary' | 'ghost' | 'danger'; disabled?: boolean; busy?: boolean; type?: 'button' | 'submit' }) {
  const cls = tone === 'primary' ? 'bg-[var(--accent)] text-[var(--on-accent)] active:bg-[var(--accent-hover)]'
    : tone === 'danger' ? 'border border-[var(--bad-line)] bg-[var(--bad-bg)] text-[var(--bad)] active:opacity-80'
    : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] active:bg-[var(--surface-3)]';
  return (
    <button type={type} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined}
      className={`inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--r-md)] px-4 py-2 text-[15px] font-semibold transition-[background-color,transform] duration-100 active:scale-[0.98] ${busy ? 'cursor-progress opacity-80' : 'disabled:opacity-40'} ${cls}`}>{busy && <Spinner />}{children}</button>
  );
}

export function Notice({ children, tone = 'amber', role }: { children: React.ReactNode; tone?: Tone; role?: 'alert' | 'status' }) {
  const box: Record<Tone, string> = {
    ink: 'border-[var(--border)] bg-[var(--surface-3)] text-[var(--text-2)]',
    blue: 'border-[var(--info-line)] bg-[var(--info-bg)] text-[var(--info)]',
    green: 'border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok)]',
    red: 'border-[var(--bad-line)] bg-[var(--bad-bg)] text-[var(--bad)]',
    amber: 'border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn)]',
    purple: 'border-[var(--accent-line)] bg-[var(--accent-soft)] text-[var(--accent-text)]',
  };
  return <div role={role} className={`rounded-[var(--r-md)] border px-3.5 py-2.5 text-[13px] leading-snug ${box[tone]}`}>{children}</div>;
}

type EmptyIcon = 'empty' | 'search' | 'offline';
const EMPTY_ICONS: Record<EmptyIcon, React.ReactNode> = {
  empty: (
    <svg viewBox="0 0 24 24" width={40} height={40} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9l2.5-5h13L21 9" /><path d="M3 9v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9" /><path d="M3 9h18M9 13a3 3 0 0 0 6 0" />
    </svg>
  ),
  search: (
    <svg viewBox="0 0 24 24" width={40} height={40} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="10.5" cy="10.5" r="6.5" /><path d="M20 20l-4.3-4.3" /><path d="M8 10.5h5" />
    </svg>
  ),
  offline: (
    <svg viewBox="0 0 24 24" width={40} height={40} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 2l20 20" /><path d="M8.5 16.5a5 5 0 0 1 3.4-1.5" /><path d="M5 13a9 9 0 0 1 2.3-1.9" /><path d="M12.5 8.1A9 9 0 0 1 19 11" /><path d="M15.5 15.5A5 5 0 0 1 17.8 17" /><path d="M12 20h.01" />
    </svg>
  ),
};

export function EmptyState({ title, sub, icon = 'empty', action }: { title: string; sub?: string; icon?: EmptyIcon; action?: React.ReactNode }) {
  return (
    <div className="grid place-items-center px-6 py-10 text-center">
      <div className="mb-3 text-[var(--accent-line)]">{EMPTY_ICONS[icon]}</div>
      <div className="text-[15px] font-semibold text-[var(--text-2)]">{title}</div>
      {sub && <div className="mt-1 max-w-[300px] text-[13px] leading-snug text-[var(--text-3)]">{sub}</div>}
      {action && <div className="mt-4 w-full max-w-[260px]">{action}</div>}
    </div>
  );
}

export function Skeleton({ rows = 4 }: { rows?: number }) {
  const say = useContext(UiWords);
  return (
    <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]" aria-busy="true" aria-label={say('Loading')}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-[var(--border-soft)] px-4 py-4 last:border-0">
          <div className="flex-1 space-y-2">
            <div className="h-3 w-3/5 animate-pulse rounded bg-[var(--surface-3)]" />
            <div className="h-2.5 w-2/5 animate-pulse rounded bg-[var(--surface-3)]" />
          </div>
          <div className="h-3 w-14 animate-pulse rounded bg-[var(--surface-3)]" />
        </div>
      ))}
    </div>
  );
}

const plainError = (e: string) => (/^(failed to fetch|load failed|networkerror.*)$/i.test(String(e).trim()) ? 'No internet, or it is very weak. Check it and try again.' : /^5\d\d$/.test(String(e).trim()) ? 'Avatar is not answering just now. Try again in a minute.' : e);

export function InlineError({ error, onRetry, title = 'Couldn’t load' }: { error: string; onRetry?: () => void; title?: string }) {
  const say = useContext(UiWords);
  return (
    <div className="rounded-[var(--r-lg)] border border-[var(--bad-line)] bg-[var(--bad-bg)] px-4 py-3.5">
      <div className="text-[14px] font-semibold text-[var(--bad)]">{say(title)}</div>
      <div className="mt-1 whitespace-pre-line break-words text-[13px] leading-snug text-[var(--text-2)]">{say(plainError(error))}</div>
      {onRetry && <button onClick={onRetry} className="-mb-1.5 -ml-1 mt-1 min-h-11 px-1 text-[14px] font-semibold text-[var(--bad)]">{say('Try again')}</button>}
    </div>
  );
}

export function FirmWriteNotice({ firm }: { firm: string }) {
  if (firm && firm !== '__combined__') return null;
  return (
    <Notice role="alert">
      <span className="font-semibold">Pick one company to save this.</span>{' '}
      “All Firms” only shows figures. Tap the company name at the top of the screen and choose one.
    </Notice>
  );
}
