import React from 'react';
import { useNavigate } from 'react-router-dom';
import type { Role } from '../types/iam';
import { HOME_ACTIONS } from './nav';
import { menuText } from '../app/nav';
import { pageOff } from '../../server/lib/companyProfileCore.mjs';
import { IconSpark } from '../components/ui/Icons';
import { useAuth } from '../app/useAuth';
import { can } from '../lib/permissions';

export function ActionRow({ role }: { role: Role }) {
  const nav = useNavigate();
  const { permissions } = useAuth();
  const actions = (HOME_ACTIONS[role] || HOME_ACTIONS.Admin).filter((a) => !pageOff(a.to) && (!a.needs || can(permissions, a.needs as any)));
  return (
    <>
    <nav aria-label="Shortcuts" className="grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.min(5, Math.max(4, actions.length))}, minmax(0, 1fr))` }}>
      {actions.map((a) => (
        <button key={a.label} onClick={() => nav(a.to)} className="group flex min-h-[76px] flex-col items-center gap-1.5 rounded-[var(--r-md)] pt-1 text-[12.5px] font-medium text-[var(--text-2)]">
          <span className="grid h-12 w-12 place-items-center rounded-full border border-[var(--accent-line)] bg-[var(--surface)] text-[var(--accent-text)] shadow-[var(--sh-1)] transition-transform group-active:scale-95">
            <a.icon width={21} height={21} />
          </span>
          {menuText(a.label)}
        </button>
      ))}
    </nav>
    { }
    {role !== 'Dispatcher' && !pageOff('/m/assistant') && <button type="button" onClick={() => nav('/m/assistant')}
      className="flex w-full items-center gap-3 rounded-[var(--r-lg)] border border-[var(--accent-line)] bg-[var(--surface)] px-3.5 py-3 text-left active:bg-[var(--surface-3)]">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-white"><IconSpark width={18} height={18} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-bold">Ask Avatar AI</span>
        <span className="block truncate text-[12px] text-[var(--text-3)]">Dues, sales, stock, tasks — it checks the real figures</span>
      </span>
    </button>}
    </>
  );
}
