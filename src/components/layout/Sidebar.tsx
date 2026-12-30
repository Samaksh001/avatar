import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { NAV, filterNavByRole, findNavCrumb, menuText, workspacePath, type NavItem } from '../../app/nav';
import { useAuth } from '../../app/useAuth';
import { useUiMode } from '../../app/uiMode';
import { IconChevron, IconGrid, IconSearch } from '../ui/Icons';
import { useCompany, useRoleName } from '../../app/company';
import { AppMark } from '../brand/AppMark';

const COLLAPSE_KEY = 'avatar.nav.collapsed';
export const OPEN_NAV_EVENT = 'avatar:open-nav';
const PINNED_KEY = 'avatar.nav.pinned';

const DEFAULT_PINS = ['/outstanding/receivable','/order-management','/retailer-360'];

function readPins(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    if (raw === null) return DEFAULT_PINS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === 'string') : DEFAULT_PINS;
  } catch { return DEFAULT_PINS; }
}

export function Sidebar() {
  const { user, isCloud } = useAuth();
  const company = useCompany((s) => s.profile);
  const roleName = useRoleName();
  const location = useLocation();
  const allNav = filterNavByRole(NAV, user?.role, isCloud);
  // Simple view leaves the older pages out of the menu; search and All apps still open them.
  const simple = useUiMode((s) => s.mode === 'simple');
  const nav = simple ? allNav.filter((section) => section.title !== 'Older pages') : allNav;
  const activeWorkspace = findNavCrumb(location.pathname).workspace;
  const [pins, setPins] = useState<string[]>(readPins);

  const savePins = useCallback((next: string[]) => {
    setPins(next);
    try { localStorage.setItem(PINNED_KEY, JSON.stringify(next)); } catch {  }
  }, []);

  const reachable = useMemo(() => {
    const map = new Map<string, NavItem>();
    for (const section of allNav) for (const item of section.items) map.set(item.to, item);
    return map;
  }, [allNav]);

  const pinnedItems = pins.map((to) => reachable.get(to)).filter((item): item is NavItem => Boolean(item));
  const here = reachable.get(location.pathname);
  const herePinned = here ? pins.includes(here.to) : false;
  const togglePin = () => {
    if (!here) return;
    savePins(herePinned ? pins.filter((to) => to !== here.to) : [...pins, here.to]);
  };
  const [collapsedPref, setCollapsed] = useState<boolean>(() => {
    try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
  });
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    const open = () => setDrawer(true);
    window.addEventListener(OPEN_NAV_EVENT, open);
    return () => window.removeEventListener(OPEN_NAV_EVENT, open);
  }, []);
  useEffect(() => { setDrawer(false); }, [location.pathname]);
  const collapsed = drawer ? false : collapsedPref;

  const toggleCollapsed = () => setCollapsed((current) => {
    try { localStorage.setItem(COLLAPSE_KEY, current ? '0' : '1'); } catch {  }
    return !current;
  });

  return (
    <>
    {drawer && <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setDrawer(false)} aria-hidden />}
    <aside
      className={drawer ? 'fixed inset-y-0 left-0 z-50 flex max-w-[85vw] flex-col overflow-y-auto border-r shadow-xl lg:static lg:z-auto lg:max-w-none lg:shadow-none' : 'hidden shrink-0 flex-col border-r lg:flex'}
      style={{
        width: collapsed ? 66 : 'var(--rail-w)',
        background: 'var(--sidebar)',
        borderColor: 'var(--sidebar-border)',
        transition: 'width var(--dur-3) var(--ease)',
      }}
    >
      <div className={'flex shrink-0 items-center gap-2 px-3 pb-2.5 pt-3.5 ' + (collapsed ? 'justify-center' : '')}>
        <div className="flex min-w-0 flex-1 items-center gap-2.5" style={collapsed ? { flex: 'none' } : undefined}>
          <AppMark className="h-[31px] w-[31px] rounded-[9px] text-[15px] !text-white" style={{ background: 'var(--sig)', boxShadow: '0 2px 8px -2px var(--accent)' }} />
          {!collapsed && <div className="flex min-w-0 flex-col leading-[1.1]">
            <b translate="no" title={company.app.name} className="line-clamp-2 break-words py-[3px] text-[14.5px] font-bold leading-[1.45] tracking-[-0.015em]" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{company.app.name}</b>
            {company.app.tagline && <i className="break-words text-[8.5px] font-semibold not-italic tracking-[0.19em]" style={{ color: 'var(--text-4)' }}>{company.app.tagline}</i>}
          </div>}
        </div>
        {!collapsed && <button onClick={toggleCollapsed} title="Collapse the sidebar" aria-label="Collapse the sidebar" className="grid h-[22px] w-[22px] flex-none place-items-center rounded-md hover:bg-[var(--surface-3)]" style={{ color: 'var(--text-4)' }}>
          <IconChevron width={13} height={13} className="rotate-180" />
        </button>}
      </div>

      <button
        onClick={() => window.dispatchEvent(new Event('avatar:open-command-palette'))}
        title="Search or ask (Ctrl K)"
        className={'mx-3 mb-3 flex items-center gap-2 rounded-[var(--r-md)] border px-2.5 py-[7px] text-[length:var(--t-sm)] transition-all hover:shadow-[var(--sh-1)] ' + (collapsed ? 'justify-center px-0' : '')}
        style={{ borderColor: 'var(--border)', background: 'var(--surface-2)', color: 'var(--text-4)' }}
      >
        <IconSearch width={15} height={15} className="shrink-0" />
        {!collapsed && <>
          <span className="flex-1 whitespace-nowrap text-left">Search or ask...</span>
          <kbd className="shrink-0 whitespace-nowrap rounded border px-[5px] py-[2px] text-[9.5px] font-semibold" style={{ background: 'var(--surface-3)', borderColor: 'var(--border)' }}>Ctrl K</kbd>
        </>}
      </button>

      <nav aria-label="Workspaces" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2.5">
        {nav.map((section) => {
          const path = workspacePath(section.title);
          const active = location.pathname === path || (path !=='/' && activeWorkspace === section.title && !location.pathname.startsWith('/workspace/'));
          const Icon = section.icon || IconGrid;
          return (
            <NavLink
              key={section.title}
              to={path}
              end={path ==='/'}
              title={collapsed ? menuText(section.title) : undefined}
              className={'relative mb-1 flex items-center gap-2 rounded-[var(--r-md)] px-2 py-2 text-[length:var(--t-base)] ' + (active ? 'font-semibold' : 'font-medium hover:bg-[var(--surface-3)]') + (collapsed ? ' justify-center px-0' : '')}
              style={active ? { background: 'var(--accent-soft)', color: 'var(--accent-text)' } : { color: 'var(--text-2)' }}
            >
              { }
              {active && <span aria-hidden className="sig-live absolute -left-2.5 bottom-[7px] top-[7px] w-[3px] rounded-r-[3px]" />}
              <Icon width={17} height={17} style={{ color: active ? 'var(--accent)' : 'var(--text-3)' }} />
              {!collapsed && <>
                <span className="flex-1 break-words text-left">{menuText(section.title)}</span>
                <span className="text-[length:var(--t-micro)] font-semibold tabular-nums" style={{ color: active ? 'var(--accent)' : 'var(--text-4)' }}>{section.items.length}</span>
              </>}
            </NavLink>
          );
        })}
      </nav>

      {!collapsed && (
        <div className="border-t px-2.5 pb-2 pt-3" style={{ borderColor: 'var(--sidebar-border)' }}>
          <div className="mb-1.5 flex items-center gap-1 px-2">
            <span className="flex-1 text-[9px] font-bold uppercase tracking-[0.14em] text-[var(--text-4)]">Pinned</span>
            {here && (
              <button
                onClick={togglePin}
                title={herePinned ? `Unpin ${here.label}` : `Pin ${here.label}`}
                aria-label={herePinned ? `Unpin ${here.label}` : `Pin ${here.label}`}
                className="grid h-[18px] w-[18px] place-items-center rounded text-[13px] leading-none hover:bg-[var(--surface-3)]"
                style={{ color: herePinned ? 'var(--accent)' : 'var(--text-4)' }}
              >
                {herePinned ? '−' : '+'}
              </button>
            )}
          </div>
          {pinnedItems.map((item) => (
            <div key={item.to} className="group/pin relative">
              <NavLink to={item.to} className={({ isActive }) => 'flex items-center gap-2 rounded-[var(--r-sm)] py-1.5 pl-2 pr-6 text-[length:var(--t-sm)] ' + (isActive ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]' : 'text-[var(--text-3)] hover:bg-[var(--surface-3)]')}>
                <item.icon width={13} height={13} />
                <span className="break-words">{item.label}</span>
              </NavLink>
              <button
                onClick={() => savePins(pins.filter((to) => to !== item.to))}
                title={`Unpin ${item.label}`}
                aria-label={`Unpin ${item.label}`}
                className="absolute right-1 top-1/2 grid h-[18px] w-[18px] -translate-y-1/2 place-items-center rounded text-[13px] leading-none opacity-0 hover:bg-[var(--surface-3)] focus-visible:opacity-100 group-hover/pin:opacity-100"
                style={{ color: 'var(--text-4)' }}
              >
                ×
              </button>
            </div>
          ))}
          {pinnedItems.length === 0 && (
            <p className="px-2 py-1.5 text-[length:var(--t-tiny)] leading-4 text-[var(--text-4)]">
              Nothing pinned. Open a screen and press <b>+</b> above to keep it here.
            </p>
          )}
        </div>
      )}

      <NavLink to="/all-apps" title="All apps" className={({ isActive }) => 'mx-2.5 mb-1 flex items-center gap-2 rounded-[var(--r-md)] px-2 py-2 text-[length:var(--t-base)] ' + (isActive ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]' : 'text-[var(--text-2)] hover:bg-[var(--surface-3)]') + (collapsed ? ' justify-center' : '')}>
        <IconGrid width={16} height={16} />
        {!collapsed && <><span className="flex-1">All apps</span><span className="text-[10px] font-semibold text-[var(--text-4)]">{allNav.reduce((sum, section) => sum + section.items.length, 0)}</span></>}
      </NavLink>

      {user && <div className="flex items-center gap-2.5 border-t px-3 py-2.5" style={{ borderColor: 'var(--sidebar-border)' }}>
        <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[10.5px] font-bold" style={{ background: 'var(--accent-soft-2)', color: 'var(--accent-text)' }}>{(user.name || '?').slice(0, 1).toUpperCase()}</div>
        {!collapsed && <div className="min-w-0 flex-1 leading-[1.25]"><p className="break-words text-[length:var(--t-sm)] font-semibold">{user.name}</p><p className="break-words text-[length:var(--t-tiny)] text-[var(--text-4)]">{roleName(user.role)}</p></div>}
      </div>}

      {collapsed && <button onClick={toggleCollapsed} title="Expand the sidebar" aria-label="Expand the sidebar" className="grid h-8 place-items-center border-t hover:bg-[var(--surface-3)]" style={{ borderColor: 'var(--sidebar-border)', color: 'var(--text-4)' }}><IconChevron width={13} height={13} /></button>}
    </aside>
    </>
  );
}
