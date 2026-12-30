import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BottomSheet } from '../mobile/ui';
import { IconChevron, IconClose, IconSearch } from '../components/ui/Icons';
import type { Complaint, ServiceData, Entry, Centre } from './api';
import { fuzzyMatch, fuzzyFilter } from './fuzzy';

export const Sheet = BottomSheet;


export const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
export const day = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const dayTime = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
export const digits = (s: string) => s.replace(/[^\d+]/g, '');

export const isPlaceholder = (s: string) => !s.trim() || /^(n\/?a|na|none|-|\.|test)$/i.test(s.trim());

export function problemOf(c: Complaint) { return isPlaceholder(c.issueDescription) ? 'No problem written' : c.issueDescription; }
export const isUrgent = (c: Complaint) => c.priority.toLowerCase() === 'urgent';
export const isOpen = (c: Complaint) => !['Closed', 'Rejected', 'Cancelled'].includes(c.status);

export const STAGES = ['Registered', 'Assigned', 'WIP', 'Completed'] as const;
const STAGE_INDEX: Record<string, number> = { Registered: 0, Assigned: 1, Accepted: 1, WIP: 2, Completed: 3, Closed: 3, Rejected: 3, Cancelled: 3 };
export const STATUS_WORD: Record<string, string> = { Registered: 'Not sent yet', Assigned: 'Sent to centre', Accepted: 'Sent to centre', WIP: 'Working', Completed: 'Done, to close', Closed: 'Closed', Rejected: 'Rejected', Cancelled: 'Deleted' };
/** What the pill says. A job finished without signal is not closed until the server has checked the Happy Code. */
export const statusWord = (c: Complaint) => (c.codeWaiting ? 'Finished, code not checked yet' : STATUS_WORD[c.status] || c.status);
/** What an account line is about, in words. */
const ENTRY_WORD: Record<string, string> = { PAYMENT: 'Payment', ADJUSTMENT: 'Adjustment', SPARE_TRANSFER: 'Spares received', SPARE_RECEIPT: 'Spares received', USED_RETURN: 'Used spares returned', COMPLAINT: 'Job', REVERSAL: 'Undone entry' };
export const entryWord = (sourceType: string) => ENTRY_WORD[sourceType] || 'Entry';
/** Today in India, 2026-12-30. */
export const todayIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
/** Ten digits, with or without 0 or 91 in front: the same rule as the server. */
export const phoneOk = (v: string) => /^[+\d\s()-]+$/.test(v.trim()) && /^(?:91|0)?\d{10}$/.test(v.replace(/\D/g, ''));
export function statusTone(status: string): Tone {
  if (status === 'Closed') return 'ok';
  if (status === 'Completed') return 'info';
  if (status === 'Rejected' || status === 'Cancelled') return 'mute';
  if (status === 'Registered') return 'warn';
  return 'accent';
}

export function centreBalance(entries: Entry[], centre: Centre | undefined) {
  if (!centre) return 0;
  return entries.filter((e) => e.serviceCentreId === centre.id).reduce((sum, e) => sum + (e.entryType === 'DEBIT' ? e.amount : -e.amount), 0) + (centre.openingBalance || 0);
}

export function productNameOf(c: Complaint, products: Map<number, { productName: string }> | { id: number; productName: string }[]) {
  const p = Array.isArray(products) ? products.find((x) => x.id === c.productId) : products.get(c.productId);
  return p?.productName || c.productName || c.productModel || '';
}

export function centreEarned(entries: Entry[], centre: Centre | undefined, since = 0) {
  if (!centre) return 0;
  return entries.filter((e) => e.serviceCentreId === centre.id && e.entryType === 'CREDIT' && e.sourceType === 'COMPLAINT' && e.createdAt >= since).reduce((sum, e) => sum + e.amount, 0);
}

export function matches(c: Complaint, q: string, d: ServiceData) {
  if (!q.trim()) return true;
  return fuzzyMatch(q, c.complaintNumber, c.officeNumber, c.customerName, c.customerMobile, c.city, c.address, c.productModel, c.serialNumber, c.issueDescription,
    d.serviceCentres.find((x) => x.id === c.assignedServiceCentreId)?.centreName, productNameOf(c, d.products), c.replacementRef ? `replacement ${c.replacementRef}` : '');
}

export function Qty({ n }: { n: number }) {
  return <span className={n < 0 ? 'font-bold text-[var(--bad)]' : ''}>{n}</span>;
}
export const usedWords = (n: number) => (n ? <span className={n < 0 ? 'font-semibold text-[var(--bad)]' : ''}>{n} used</span> : 'new');


export const telLink = (n: string) => `tel:${digits(n)}`;
export function whatsappLink(n: string, text = '') {
  let d = digits(n).replace(/^\+/, '');
  if (d.length === 10) d = `91${d}`;
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}
export const mapsLink = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;


export type Tone = 'accent' | 'ok' | 'warn' | 'bad' | 'info' | 'mute';
const TONE: Record<Tone, string> = {
  accent: 'bg-[var(--accent-soft)] text-[var(--accent-text)]',
  ok: 'bg-[var(--ok-bg)] text-[var(--ok)]',
  warn: 'bg-[var(--warn-bg)] text-[var(--warn)]',
  bad: 'bg-[var(--bad-bg)] text-[var(--bad)]',
  info: 'bg-[var(--info-bg)] text-[var(--info)]',
  mute: 'bg-[var(--surface-3)] text-[var(--text-3)]',
};
export function Pill({ tone = 'accent', children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-[3px] text-[11.5px] font-semibold leading-none ${TONE[tone]}`}>{children}</span>;
}

export function Rail({ status }: { status: string }) {
  const at = STAGE_INDEX[status] ?? 0;
  const cls = status === 'Closed' ? 'done' : status === 'Rejected' || status === 'Cancelled' ? 'stop' : '';
  return <div className={`s-rail ${cls}`} aria-hidden>{STAGES.map((s, i) => <i key={s} className={i <= at ? 'on' : ''} />)}</div>;
}

export function Button({ children, onClick, tone = 'primary', disabled, busy, small, full = true, type = 'button' }: {
  children: React.ReactNode; onClick?: () => void; tone?: 'primary' | 'quiet' | 'danger' | 'ok'; disabled?: boolean; busy?: boolean; small?: boolean; full?: boolean; type?: 'button' | 'submit';
}) {
  const look = {
    primary: 'bg-[var(--accent)] text-[var(--on-accent)] active:bg-[var(--accent-hover)]',
    ok: 'bg-[var(--ok)] text-white',
    quiet: 'bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] active:bg-[var(--surface-3)]',
    danger: 'bg-[var(--surface)] text-[var(--bad)] border border-[var(--border)] active:bg-[var(--bad-bg)]',
  }[tone];
  return (
    <button type={type} onClick={onClick} disabled={disabled || busy} aria-busy={busy || undefined}
      className={`s-press ${full ? 'w-full' : ''} ${small ? 'min-h-[40px] px-3 text-[14px]' : 'min-h-[50px] px-4 text-[15.5px]'} inline-flex items-center justify-center gap-2 rounded-[var(--r-md)] font-semibold ${busy ? 'cursor-progress opacity-80' : 'disabled:opacity-45'} ${look}`}>
      {busy && <span aria-hidden className="inline-block h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-r-transparent" />}
      {children}
    </button>
  );
}

export function Card({ children, className = '', onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
  if (onClick) return <button type="button" onClick={onClick} className={`s-card s-press block w-full text-left ${className}`}>{children}</button>;
  return <div className={`s-card ${className}`}>{children}</div>;
}

export function Section({ title, action, children }: { title: React.ReactNode; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-5">
      <div className="mb-2 flex items-end justify-between gap-2 px-0.5">
        <h2 className="s-h text-[16.5px] text-[var(--text)]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function LinkText({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="min-h-[36px] px-1 text-[14px] font-semibold text-[var(--accent-text)]">{children}</button>;
}

export function Row({ title, sub, right, rightSub, onClick, lead, wrap }: { title: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; rightSub?: React.ReactNode; onClick?: () => void; lead?: React.ReactNode; wrap?: boolean }) {
  const body = (
    <>
      {lead}
      <div className="min-w-0 flex-1">
        <div className={`break-words text-[15px] font-semibold text-[var(--text)]`}>{title}</div>
        {sub && <div className="mt-0.5 break-words text-[13px] text-[var(--text-3)]">{sub}</div>}
      </div>
      {(right != null || rightSub) && (
        <div className="shrink-0 text-right">
          {right != null && <div className="s-num text-[15px] font-semibold text-[var(--text)]">{right}</div>}
          {rightSub && <div className="text-[12px] text-[var(--text-3)]">{rightSub}</div>}
        </div>
      )}
      {onClick && <IconChevron width={16} height={16} className="shrink-0 text-[var(--text-4)]" />}
    </>
  );
  const cls = 'flex w-full items-center gap-3 px-4 py-3 text-left';
  return onClick ? <button type="button" onClick={onClick} className={`${cls} s-press active:bg-[var(--surface-3)]`}>{body}</button> : <div className={cls}>{body}</div>;
}
export function List({ children }: { children: React.ReactNode }) {
  return <div className="s-card divide-y divide-[var(--border-soft)] overflow-hidden">{children}</div>;
}

export function Empty({ title, sub, action }: { title: string; sub?: string; action?: React.ReactNode }) {
  return (
    <div className="s-card px-5 py-8 text-center">
      <div className="s-h text-[16px]">{title}</div>
      {sub && <div className="mx-auto mt-1 max-w-[30ch] text-[13.5px] text-[var(--text-3)]">{sub}</div>}
      {action && <div className="mx-auto mt-4 max-w-[240px]">{action}</div>}
    </div>
  );
}

export function Chips<T extends string>({ value, options, onChange }: { value: T; options: { key: T; label: string; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="s-scroll-x" role="tablist">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <button key={o.key} type="button" role="tab" aria-selected={on} onClick={() => onChange(o.key)}
            className={`s-press inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-semibold ${on ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>
            {o.label}
            {o.count != null && <span className={`s-num text-[12.5px] ${on ? 'opacity-85' : 'text-[var(--text-4)]'}`}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <IconSearch width={18} height={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-4)]" />
      <input type="text" role="searchbox" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder}
        className="h-12 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] pl-11 pr-11 text-[15.5px] text-[var(--text)] outline-none placeholder:text-[var(--text-4)] focus:border-[var(--accent)]" />
      {value && (
        <button type="button" aria-label="Clear search" onClick={() => onChange('')} className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full text-[var(--text-3)]">
          <IconClose width={16} height={16} />
        </button>
      )}
    </div>
  );
}


export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="mb-3.5 block">
      <span className="mb-1.5 block text-[13.5px] font-semibold text-[var(--text-2)]">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12.5px] text-[var(--text-3)]">{hint}</span>}
    </label>
  );
}
const INPUT = 'w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-[16px] text-[var(--text)] outline-none placeholder:text-[var(--text-4)] focus:border-[var(--accent)]';
export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`h-12 ${INPUT} ${props.className || ''}`} />;
}
export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} {...props} className={`py-3 ${INPUT} ${props.className || ''}`} />;
}

export function Pick<T extends string | number>({ label, value, options, onChange, placeholder = 'Choose…', empty }: {
  label: string; value: T | null; options: { value: T; label: string; sub?: string }[]; onChange: (v: T) => void; placeholder?: string; empty?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const chosen = options.find((o) => o.value === value);
  const shown = useMemo(() => fuzzyFilter(options, q, (o) => [o.label, o.sub]), [q, options]);
  useEffect(() => { if (!open) setQ(''); }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`flex h-12 items-center justify-between gap-2 text-left ${INPUT}`}>
        <span className={`break-words ${chosen ? '' : 'text-[var(--text-4)]'}`}>{chosen ? chosen.label : placeholder}</span>
        <IconChevron width={16} height={16} className="shrink-0 rotate-90 text-[var(--text-4)]" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        {options.length > 7 && <div className="mb-3"><Search value={q} onChange={setQ} placeholder="Type to find" /></div>}
        {!shown.length ? <div className="py-6 text-center text-[14px] text-[var(--text-3)]">{empty || 'Nothing to choose.'}</div> : (
          <List>
            {shown.slice(0, 300).map((o) => (
              <Row key={String(o.value)} title={o.label} sub={o.sub} onClick={() => { onChange(o.value); setOpen(false); }}
                lead={<span className={`h-4 w-4 shrink-0 rounded-full border-2 ${o.value === value ? 'border-[var(--accent)] bg-[var(--accent)]' : 'border-[var(--border-strong)]'}`} />} />
            ))}
          </List>
        )}
      </Sheet>
    </>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { key: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex gap-1 rounded-[var(--r-md)] bg-[var(--surface-3)] p-1">
      {options.map((o) => (
        <button key={o.key} type="button" onClick={() => onChange(o.key)}
          className={`min-h-[42px] flex-1 rounded-[9px] px-2 text-[14px] font-semibold ${o.key === value ? 'bg-[var(--surface)] text-[var(--accent-text)] shadow-[var(--sh-1)]' : 'text-[var(--text-3)]'}`}>{o.label}</button>
      ))}
    </div>
  );
}

export function Stepper({ value, onChange, min = 0, max }: { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  const set = (n: number) => onChange(Math.max(min, max != null ? Math.min(max, n) : n));
  return (
    <div className="inline-flex items-center rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)]">
      <button type="button" aria-label="Less" onClick={() => set(value - 1)} className="grid h-11 w-11 place-items-center text-[20px] font-semibold text-[var(--accent-text)]">−</button>
      <input inputMode="numeric" value={String(value)} onChange={(e) => set(Number(e.target.value.replace(/\D/g, '')) || 0)} aria-label="How many"
        className="s-num h-11 w-12 bg-transparent text-center text-[16px] font-semibold outline-none" />
      <button type="button" aria-label="More" onClick={() => set(value + 1)} className="grid h-11 w-11 place-items-center text-[20px] font-semibold text-[var(--accent-text)]">+</button>
    </div>
  );
}

export function Note({ tone = 'warn', children }: { tone?: Tone; children: React.ReactNode }) {
  return <div role={tone === 'bad' ? 'alert' : 'status'} className={`rounded-[var(--r-md)] px-3.5 py-2.5 text-[13.5px] font-medium ${TONE[tone]}`}>{children}</div>;
}

let pushToast: ((t: { text: string; tone: Tone }) => void) | null = null;
export const toast = (text: string, tone: Tone = 'ok') => pushToast?.({ text, tone });
export function Toasts() {
  const [t, setT] = useState<{ text: string; tone: Tone; at: number } | null>(null);
  useEffect(() => { pushToast = (x) => setT({ ...x, at: Date.now() }); return () => { pushToast = null; }; }, []);
  useEffect(() => { if (!t) return; const h = window.setTimeout(() => setT(null), 3200); return () => window.clearTimeout(h); }, [t]);
  if (!t) return null;
  return (
    <div role="status" className="fixed left-1/2 z-[60] w-[min(92vw,420px)] rounded-[var(--r-md)] bg-[var(--text)] px-4 py-3 text-center text-[14.5px] font-semibold text-[var(--bg)] shadow-[var(--sh-4)]"
      style={{ bottom: 'calc(env(safe-area-inset-bottom) + 76px)', animation: 's-toast 200ms ease both' }}>{t.text}</div>
  );
}

export function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<{ ok: boolean; queued?: boolean; error?: string; needsStockConfirm?: boolean }>, done: string, after?: () => void, refused?: (r: { needsStockConfirm?: boolean }) => void) => {
    setBusy(true); setError('');
    try {
      const r = await fn();
      if (!r.ok) { setError(r.error || 'That did not work.'); refused?.(r); return false; }
      toast(r.queued ? 'Saved here. It goes to the server when you are online.' : done, r.queued ? 'warn' : 'ok');
      after?.();
      return true;
    } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}

export function Page({ title, back, onBack, action, children, band }: { title: React.ReactNode; back?: boolean; onBack?: () => void; action?: React.ReactNode; children: React.ReactNode; band?: React.ReactNode }) {
  const nav = useNavigate();
  return (
    <div>
      {band ?? (
        <header className="sticky top-0 z-10 flex min-h-[56px] items-center gap-1 border-b border-[var(--border-soft)] bg-[color-mix(in_srgb,var(--bg)_92%,transparent)] px-2 backdrop-blur" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          {back ? (
            <button type="button" aria-label="Back" onClick={() => (onBack ? onBack() : window.history.length > 1 ? nav(-1) : nav('/s'))} className="grid h-11 w-11 place-items-center rounded-full text-[var(--text)] active:bg-[var(--surface-3)]">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
            </button>
          ) : <span className="w-2" />}
          <h1 className="s-h min-w-0 flex-1 break-words text-[19px]">{title}</h1>
          {action}
        </header>
      )}
      <main className="px-4 pb-6 pt-3">{children}</main>
    </div>
  );
}

