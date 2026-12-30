import React from 'react';
import { IconChevron } from '../../components/ui/Icons';
import { toneText, type Tone } from '../ui';

export function callHref(phone: string | null | undefined): string {
  const first = String(phone || '')
    .split(/[,;/|]+/)
    .map((part) => part.replace(/[^\d+]/g, ''))
    .find((part) => part.replace(/\D/g, '').length >= 10);
  return first ? `tel:${first}` : '';
}

const PhoneIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" width={18} height={18} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" />
  </svg>
);

export function CallButton({ phone, name }: { phone: string | null | undefined; name?: string }) {
  const href = callHref(phone);
  if (!href) return null;
  return (
    <a href={href} aria-label={name ? `Call ${name}` : 'Call'}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-[var(--accent-line)] bg-[var(--surface)] text-[var(--accent-text)] active:bg-[var(--surface-3)]">
      <PhoneIcon />
    </a>
  );
}

export function ShopRow({ title, subtitle, right, rightSub, tone = 'ink', onClick, phone }: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  right?: React.ReactNode;
  rightSub?: React.ReactNode;
  tone?: Tone;
  onClick: () => void;
  phone?: string | null;
}) {
  const name = typeof title === 'string' ? title : undefined;
  return (
    <div className="flex items-center border-b border-[var(--border-soft)] last:border-0">
      <button type="button" onClick={onClick}
        className="flex min-h-[60px] min-w-0 flex-1 items-center gap-2 py-3 pl-4 pr-2 text-left transition-colors active:bg-[var(--surface-3)]">
        <div className="min-w-0 flex-1">
          <div className="break-words text-[15px] font-semibold leading-snug text-[var(--text)]">{title}</div>
          {subtitle !== undefined && <div className="mt-0.5 break-words text-[13px] leading-snug text-[var(--text-3)]">{subtitle}</div>}
        </div>
        {(right !== undefined || rightSub !== undefined) && (
          <div className="max-w-[42%] shrink-0 text-right">
            {right !== undefined && <div className={`truncate text-[14px] font-semibold tabular-nums ${toneText[tone]}`}>{right}</div>}
            {rightSub !== undefined && <div className="mt-0.5 truncate text-[12px] tabular-nums text-[var(--text-4)]">{rightSub}</div>}
          </div>
        )}
        <IconChevron className="shrink-0 text-[var(--text-4)] opacity-60" width={15} height={15} />
      </button>
      {callHref(phone) && <div className="shrink-0 pr-3"><CallButton phone={phone} name={name} /></div>}
    </div>
  );
}
