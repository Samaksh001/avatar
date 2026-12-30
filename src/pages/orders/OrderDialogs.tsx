import React, { useEffect, useRef, useState } from 'react';


export interface ReasonAsk {
  title: string;              
  subject?: string;           
  label?: string;             
  quick?: string[];           
  initial?: string;
  confirmText?: string;       
  tone?: 'bad' | 'warn' | 'accent';
  note?: string;              
  optional?: boolean;
  onShopMessage?: (text: string) => void; // shows a second box; what is typed there the shop reads
}
export interface ConfirmAsk {
  title: string; subject?: string; lines?: string[]; body?: string; confirmText?: string; cancelText?: string; tone?: 'bad' | 'warn' | 'accent';
}

type Open =
  | { kind: 'reason'; ask: ReasonAsk; done: (v: string | null) => void }
  | { kind: 'confirm'; ask: ConfirmAsk; done: (v: boolean) => void };

export function useOrderDialogs() {
  const [open, setOpen] = useState<Open | null>(null);
  const askReason = (ask: ReasonAsk) => new Promise<string | null>((resolve) => setOpen({ kind: 'reason', ask, done: (v) => { setOpen(null); resolve(v); } }));
  const askConfirm = (ask: ConfirmAsk) => new Promise<boolean>((resolve) => setOpen({ kind: 'confirm', ask, done: (v) => { setOpen(null); resolve(v); } }));
  const dialog = open?.kind === 'reason' ? <ReasonDialog ask={open.ask} onDone={open.done} />
    : open?.kind === 'confirm' ? <ConfirmDialog ask={open.ask} onDone={open.done} /> : null;
  return { askReason, askConfirm, dialog };
}

const toneColor = (t?: string) => (t === 'bad' ? 'var(--bad)' : t === 'warn' ? 'var(--warn)' : 'var(--accent)');

function Shell({ title, subject, onClose, children }: { title: string; subject?: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/35 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold">{title}</h3>
        {subject && <p className="mt-0.5 text-sm text-[var(--text-3)]">{subject}</p>}
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

function ReasonDialog({ ask, onDone }: { ask: ReasonAsk; onDone: (v: string | null) => void }) {
  const [text, setText] = useState(ask.initial || '');
  const [msg, setMsg] = useState('');
  const [forShop, setForShop] = useState('');
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  const submit = () => {
    const v = text.trim();
    if (!v && !ask.optional) { setMsg('Write a reason first. It is kept on the order.'); ref.current?.focus(); return; }
    ask.onShopMessage?.(forShop.trim());
    onDone(v);
  };
  return (
    <Shell title={ask.title} subject={ask.subject} onClose={() => onDone(null)}>
      {ask.quick && ask.quick.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {ask.quick.map((q) => (
            <button key={q} type="button" className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs hover:bg-[var(--surface-2)]"
              style={text.trim() === q ? { borderColor: toneColor(ask.tone), color: toneColor(ask.tone) } : undefined}
              onClick={() => { setText(q); setMsg(''); }}>{q}</button>
          ))}
        </div>
      )}
      <label className="block text-xs font-medium text-[var(--text-3)]" htmlFor="order-reason">{ask.label || 'Reason'}</label>
      <textarea id="order-reason" ref={ref} className="input mt-1 w-full text-sm" rows={3} maxLength={300} value={text}
        onChange={(e) => { setText(e.target.value); if (msg) setMsg(''); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(); }} />
      <div className="mt-0.5 flex justify-between text-[11px] text-[var(--text-4)]"><span>{ask.note || ''}</span><span>{text.length}/300</span></div>
      {ask.onShopMessage && (
        <label className="mt-1 block text-xs font-medium text-[var(--text-3)]">Message for the shop (optional, the shop reads this in its app)
          <textarea className="input mt-1 w-full text-sm" rows={2} maxLength={300} value={forShop} onChange={(e) => setForShop(e.target.value)} />
        </label>
      )}
      {msg && <div role="alert" className="mt-1 rounded bg-[var(--bad-bg)] px-2 py-1 text-xs text-[var(--bad)]">{msg}</div>}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => onDone(null)}>Go back</button>
        <button type="button" className="btn-primary px-3 py-1.5 text-sm font-semibold" style={{ background: toneColor(ask.tone), borderColor: toneColor(ask.tone) }} onClick={submit}>{ask.confirmText || 'Save'}</button>
      </div>
    </Shell>
  );
}

function ConfirmDialog({ ask, onDone }: { ask: ConfirmAsk; onDone: (v: boolean) => void }) {
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <Shell title={ask.title} subject={ask.subject} onClose={() => onDone(false)}>
      {ask.body && <p className="text-sm">{ask.body}</p>}
      {ask.lines && ask.lines.length > 0 && (
        <ul className="mt-2 max-h-56 list-disc space-y-0.5 overflow-y-auto pl-5 text-sm">{ask.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className="btn-ghost px-3 py-1.5 text-sm" onClick={() => onDone(false)}>{ask.cancelText || 'Go back'}</button>
        <button type="button" ref={ref} className="btn-primary px-3 py-1.5 text-sm font-semibold" style={{ background: toneColor(ask.tone), borderColor: toneColor(ask.tone) }} onClick={() => onDone(true)}>{ask.confirmText || 'Yes'}</button>
      </div>
    </Shell>
  );
}

export interface Flash { tone: 'ok' | 'bad' | 'warn' | 'info'; text: string; action?: { label: string; run: () => void } }
export function FlashBar({ flash, onClose }: { flash: Flash | null; onClose: () => void }) {
  if (!flash) return null;
  const style = flash.tone === 'ok' ? { background: 'var(--ok-bg, #e6f4ea)', color: 'var(--ok)' }
    : flash.tone === 'bad' ? { background: 'var(--bad-bg)', color: 'var(--bad)' }
      : flash.tone === 'warn' ? { background: 'var(--warn-bg)', color: 'var(--warn)' }
        : { background: 'var(--info-bg, #e8f0fe)', color: 'var(--info, #1a56db)' };
  return (
    <div role={flash.tone === 'bad' ? 'alert' : 'status'} className="mb-2 flex items-start gap-2 rounded-lg px-3 py-2 text-sm" style={style}>
      <span className="min-w-0 flex-1">{flash.text}</span>
      {flash.action && <button type="button" className="shrink-0 font-semibold underline" onClick={flash.action.run}>{flash.action.label}</button>}
      <button type="button" aria-label="Close message" className="shrink-0 opacity-70" onClick={onClose}>×</button>
    </div>
  );
}
