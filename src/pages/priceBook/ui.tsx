import React, { useEffect, useState } from 'react';

export function Btn({ children, onClick, tone = 'quiet', disabled, title, small, type = 'button' }: {
  children: React.ReactNode; onClick?: () => void; tone?: 'primary' | 'quiet' | 'danger' | 'ghost'; disabled?: boolean; title?: string; small?: boolean; type?: 'button' | 'submit';
}) {
  return <button type={type} title={title} disabled={disabled} onClick={onClick} className={`pb-btn pb-btn-${tone}${small ? ' pb-btn-sm' : ''}`}>{children}</button>;
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: { key: T; label: React.ReactNode; title?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="pb-seg" role="tablist">
      {options.map((o) => <button key={o.key} role="tab" aria-selected={value === o.key} title={o.title} className={value === o.key ? 'on' : ''} onClick={() => onChange(o.key)}>{o.label}</button>)}
    </div>
  );
}


type Toast = { id: number; text: string; tone: 'ok' | 'bad' | 'info'; action?: { label: string; run: () => void } };
const listeners: ((t: Omit<Toast, 'id'>) => void)[] = [];
export const toast = (text: string, tone: Toast['tone'] = 'ok', action?: Toast['action']) => listeners[listeners.length - 1]?.({ text, tone, action });

export function Toasts() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => {
    let n = 0;
    const push = (t: Omit<Toast, 'id'>) => {
      const id = ++n;
      setList((l) => [...l.slice(-3), { ...t, id }]);
      setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), t.tone === 'bad' ? 7000 : 4000);
    };
    listeners.push(push);
    return () => { const i = listeners.indexOf(push); if (i >= 0) listeners.splice(i, 1); };
  }, []);
  return (
    <div className="pb-toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`pb-toast pb-toast-${t.tone}`}>
          <span>{t.text}</span>
          {t.action && <button onClick={() => { t.action!.run(); setList((l) => l.filter((x) => x.id !== t.id)); }}>{t.action.label}</button>}
        </div>
      ))}
    </div>
  );
}


export function Drawer({ title, sub, onClose, children, width = 520, footer }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode; width?: number; footer?: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="pb-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="pb-drawer" style={{ width }} role="dialog" aria-label={title}>
        <header>
          <div>
            <h2>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <button className="pb-close" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="pb-drawer-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </aside>
    </div>
  );
}

export function Dialog({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="pb-scrim pb-center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pb-dialog" role="dialog" aria-label={title}>
        <h2>{title}</h2>
        <div className="pb-dialog-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

export function Empty({ title, sub, action }: { title: string; sub?: React.ReactNode; action?: React.ReactNode }) {
  return <div className="pb-empty"><div className="pb-empty-t">{title}</div>{sub && <div className="pb-empty-s">{sub}</div>}{action && <div style={{ marginTop: 14 }}>{action}</div>}</div>;
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return <div className="pb-loading"><span className="pb-spin" />{label}</div>;
}

export function Pill({ tone = 'mute', children, title }: { tone?: 'ok' | 'warn' | 'bad' | 'info' | 'mute' | 'accent'; children: React.ReactNode; title?: string }) {
  return <span className={`pb-pill pb-pill-${tone}`} title={title}>{children}</span>;
}
