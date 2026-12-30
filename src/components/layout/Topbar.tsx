import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useRoleName } from '../../app/company';
import { firmText, useFirmOptions } from '../../app/firmScope';
import { useUiMode } from '../../app/uiMode';
import { useOnlineStatus } from '../../app/useOnlineStatus';
import { findNavCrumb, workspacePath } from '../../app/nav';
import { pcPathOpen } from '../../app/routeAccess';
import { useBackTarget } from '../../app/navTrail';
import { PRESET_LABELS, RangePreset, presetToRange } from '../../utils/dateRanges';
import { isAsOnPage, usesTopDates, useTopDatesHidden } from '../../app/asOnPages';
import { ymdToShort } from '../../utils/format';
import { indiaYmd } from '../../utils/indiaDate';
import { IconRefresh, IconSettings, IconClock, IconShield, IconChevron, IconSpark, IconGrid } from '../ui/Icons';
import { OPEN_NAV_EVENT } from './Sidebar';
import { isPcMode, setPcMode } from '../../app/pcMode';
import { NotificationBell } from './NotificationBell';

function useNarrowScreen() {
  const query = '(max-width: 767px)';
  const [narrow, setNarrow] = useState(() => { try { return window.matchMedia(query).matches; } catch { return false; } });
  useEffect(() => {
    let mq: MediaQueryList;
    try { mq = window.matchMedia(query); } catch { return; }
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}

const PRESETS: RangePreset[] = ['today', 'yesterday', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth', 'thisQuarter', 'lastQuarter', 'thisFY', 'lastFY', 'all', 'custom'];

function SyncedBadge({ at, always }: { at: string; always?: boolean }) {
  const t = new Date(at);
  if (isNaN(t.getTime())) return null;
  const mins = Math.round((Date.now() - t.getTime()) / 60000);
  const old = mins >= 60;
  const ago = mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : mins < 48 * 60 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`;
  const when = t.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return (
    <span className={`${always ? 'flex' : 'hidden md:flex'} items-center gap-1 text-xs ${old ? 'font-semibold text-[var(--danger,#c0392b)]' : 'text-[var(--text-4)]'}`}
      title={old ? `No new Tally data since ${when}. On the office PC, open Tally with the company loaded, then open Avatar Sync.` : `Last Tally data ${when}`}>
      <IconClock width={13} height={13} /> Synced {ago}
    </span>
  );
}

const VERDICT_WORDS: Record<string, string> = {
  OK: 'Data checked',
  REVIEW_REQUIRED: 'Data needs a look',
  SYNCING: 'Syncing…',
};

export function Topbar({ lastSync, verdict: verdictIn }: { lastSync?: string | null; verdict?: string }) {
  const nav = useNavigate();
  const location = useLocation();
  const crumb = findNavCrumb(location.pathname);
  const { firm, setFirm, preset, setPreset, range, setCustomRange, refresh, theme, setTheme } = useApp();
  const { user, logout, permissions } = useAuth();
  const roleName = useRoleName();
  useAuth((s) => s.pageAccessTick);
  const verdict = user && pcPathOpen(user.role, '/data-quality', permissions) ? verdictIn : undefined;
  const { mode, setMode } = useUiMode();
  const online = useOnlineStatus((s) => s.online);
  const [showDate, setShowDate] = useState(false);
  const [typed, setTyped] = useState<{ from?: string; to?: string }>({});
  const wrongWay = !!typed.from && !!typed.to && typed.from > typed.to;
  /** A start date after the end date is not used; the box says so until one of the two is changed. */
  const pickDay = (end: 'from' | 'to', value: string) => {
    const day = value.replace(/-/g, '');
    if (!/^(19|20)\d{6}$/.test(day)) return;
    const next = { from: range?.from || presetToRange('thisFY')!.from, to: range?.to || indiaYmd(), ...typed, [end]: day };
    setTyped(next);
    if (next.from <= next.to) setCustomRange(next);
  };
  useEffect(() => { if (!showDate) setTyped({}); }, [showDate]);
  const [showUserMenu, setShowUserMenu] = useState(false);
  useEffect(() => {
    if (!showDate) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setShowDate(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showDate]);
  const firmChoices = useFirmOptions();
  const back = useBackTarget();
  const phone = useNarrowScreen();
  const [showMore, setShowMore] = useState(false);

  // With one company there is nothing to choose.
  const firmSelect = (cls: string) => firmChoices.length < 2 ? null : (
    <select className={cls} value={firm} onChange={(e) => setFirm(e.target.value)} title={firmChoices.find((c) => c.key === firm)?.name} aria-label="Company">
      { }
      {firmChoices.filter((c) => !c.oldBooks && !/\btesting\b/i.test(c.name)).map((c) => <option key={c.key} value={c.key} title={c.name}>{firmText(c)}</option>)}
      {firmChoices.some((c) => c.oldBooks) && (
        <optgroup label="Old books (closed)">
          {firmChoices.filter((c) => c.oldBooks).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </optgroup>
      )}
      {firmChoices.some((c) => !c.oldBooks && /\btesting\b/i.test(c.name)) && firmChoices.some((c) => !c.oldBooks && !/\btesting\b/i.test(c.name) && c.key !== '__combined__') && (
        <optgroup label="Test copies">
          {firmChoices.filter((c) => !c.oldBooks && /\btesting\b/i.test(c.name)).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </optgroup>
      )}
      { }
      {!firmChoices.some((c) => !c.oldBooks && !/\btesting\b/i.test(c.name) && c.key !== '__combined__') && firmChoices.filter((c) => !c.oldBooks && /\btesting\b/i.test(c.name)).map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
    </select>
  );

  const asOn = isAsOnPage(location.pathname);
  const tabHidesDates = useTopDatesHidden();
  const asOnChip = <span className="btn-outline whitespace-nowrap px-2.5 cursor-default" title="Balances are as on the last sync from Tally; dates do not change them."><IconClock width={15} height={15} /><span>As on last sync</span></span>;
  const datePicker = (compact: boolean) => (
    <div className="relative">
      <button className={`btn-outline whitespace-nowrap ${compact ? 'px-2.5' : ''}`} onClick={() => setShowDate((s) => !s)} aria-expanded={showDate}
        title={range ? `${ymdToShort(range.from)} to ${ymdToShort(range.to)}` : 'All dates'}>
        <IconClock width={15} height={15} />
        <span>{PRESET_LABELS[preset]}</span>
        {range && !compact && <span className={`text-[var(--text-4)] ${preset === 'custom' ? '' : 'hidden min-[1600px]:inline'}`}>· {ymdToShort(range.from)}–{ymdToShort(range.to)}</span>}
        <IconChevron className="rotate-90" width={13} height={13} />
      </button>
      {showDate && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setShowDate(false)} />
          <div className={`absolute ${compact ? 'right-0' : 'left-0'} top-full z-20 mt-1 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-pop`}>
            <div className="grid grid-cols-2 gap-1">
              {PRESETS.filter((p) => p !== 'custom').map((p) => (
                <button key={p} className={`rounded-lg px-2.5 py-1.5 text-left text-sm ${preset === p ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'hover:bg-[var(--surface-3)]'}`}
                  onClick={() => { setPreset(p); setShowDate(false); }}>{PRESET_LABELS[p]}</button>
              ))}
            </div>
            <div className="mt-2 border-t border-[var(--border)] pt-2">
              <p className="label mb-1">Custom range</p>
              { }
              <div className="flex items-center gap-1.5">
                <input type="date" className="input min-w-0 flex-1 px-2 text-xs"
                  defaultValue={range ? `${range.from.slice(0, 4)}-${range.from.slice(4, 6)}-${range.from.slice(6, 8)}` : ''}
                  aria-label="From" onChange={(e) => pickDay('from', e.target.value)} />
                <span className="text-[var(--text-4)]">→</span>
                <input type="date" className="input min-w-0 flex-1 px-2 text-xs"
                  defaultValue={range ? `${range.to.slice(0, 4)}-${range.to.slice(4, 6)}-${range.to.slice(6, 8)}` : ''}
                  aria-label="To" onChange={(e) => pickDay('to', e.target.value)} />
              </div>
              {wrongWay && <p role="alert" className="mt-1.5 text-xs text-[var(--bad)]">The start date is after the end date, so these dates are not used. Change one of them.</p>}
              { }
              <div className="mt-2 flex justify-end">
                <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={() => setShowDate(false)}>Done</button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );

  // Pages that do not read these dates do not show them, so nobody picks a month and sees the same figures.
  const dateBar = (compact: boolean) => (asOn ? asOnChip : usesTopDates(location.pathname) && !tabHidesDates ? datePicker(compact) : null);
  const syncMinutes = lastSync ? (Date.now() - new Date(lastSync).getTime()) / 60000 : 0;

  if (phone) {
    const iconBtn = 'grid h-10 w-10 shrink-0 place-items-center rounded-lg text-[var(--text-2)] active:bg-[var(--surface-3)]';
    const item = 'flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm text-[var(--text)] active:bg-[var(--surface-3)]';
    const close = (fn: () => void) => () => { setShowMore(false); fn(); };
    return (
      <>
        <div className="sticky top-0 z-30 flex h-12 shrink-0 items-center gap-0.5 border-b border-[var(--border)] bg-[var(--surface)] px-1">
          <button className={iconBtn} onClick={() => window.dispatchEvent(new Event(OPEN_NAV_EVENT))} aria-label="Open the menu of all screens" title="All screens">
            <IconGrid width={19} height={19} />
          </button>
          {back && (
            <button className={iconBtn} onClick={back.go} aria-label={back.kind === 'history' ? 'Back to the previous screen' : `Back to ${back.label}`}>
              <IconChevron className="rotate-180" width={18} height={18} />
            </button>
          )}
          <div className="min-w-0 flex-1 px-1 leading-tight">
            <div className="break-words text-[15px] font-semibold text-[var(--text)]">{crumb.label || 'Home'}</div>
            {crumb.workspace && <div className="truncate text-[11px] text-[var(--text-4)]">{crumb.workspace}</div>}
          </div>
          {!online && <span className="chip shrink-0 bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300">Offline</span>}
          <NotificationBell />
          <div className="relative">
            <button className={iconBtn} onClick={() => setShowMore((v) => !v)} aria-expanded={showMore} aria-label="More: phone screens, refresh, view, theme, settings, sign out">
              <svg viewBox="0 0 24 24" width={20} height={20} fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
            </button>
            {showMore && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShowMore(false)} />
                <div className="absolute right-0 top-full z-20 mt-1 w-64 max-w-[calc(100vw-1rem)] rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-pop">
                  <button className={`${item} font-semibold text-[var(--accent-text)]`} onClick={close(() => { setPcMode(false); nav('/m'); })}>Phone screens</button>
                  <button className={item} onClick={close(refresh)}><IconRefresh width={15} height={15} /> Refresh data</button>
                  <button className={item} onClick={close(() => setMode(mode === 'simple' ? 'advanced' : 'simple'))}>{mode === 'advanced' ? 'Simple view (fewer pages)' : 'Advanced view (everything)'}</button>
                  <button className={item} onClick={close(() => setTheme(theme === 'dark' ? 'light' : 'dark'))}>{theme === 'dark' ? '☀ Light mode' : '☾ Dark mode'}</button>
                  {user?.role === 'Admin' && <button className={item} onClick={close(() => window.dispatchEvent(new Event('avatar:open-ai-assistant')))}><IconSpark width={15} height={15} /> Ask AI</button>}
                  <button className={item} onClick={close(() => nav('/settings'))}><IconSettings width={15} height={15} /> Settings</button>
                  {verdict && <button className={item} onClick={close(() => nav('/data-quality'))}><IconShield width={15} height={15} /> {VERDICT_WORDS[verdict] || 'Data problem'}</button>}
                  {lastSync && <div className="px-3 py-1.5"><SyncedBadge at={lastSync} always /></div>}
                  {user && (
                    <div className="mt-1 border-t border-[var(--border)] pt-1">
                      <div className="px-3 py-1.5 text-xs text-[var(--text-4)]">{user.name} · {roleName(user.role)}</div>
                      <button className={`${item} text-red-600`} onClick={close(() => { void logout(); })}>Sign out</button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)] px-2 py-1.5">
          {firmSelect('input min-w-0 flex-1 text-sm font-medium')}
          {dateBar(true)}
        </div>
      </>
    );
  }

  const menuItem = 'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm text-[var(--text)] hover:bg-[var(--surface-3)]';
  return (
    <header className="top-0 z-30 flex md:sticky items-center gap-2 border-b border-[var(--border)] bg-[var(--surface)]/90 px-4 py-2.5 backdrop-blur">
      { }
      <button className="btn-outline shrink-0 px-2 text-sm lg:hidden" onClick={() => window.dispatchEvent(new Event(OPEN_NAV_EVENT))} aria-label="Open the menu of all screens" title="All screens">
        <IconGrid width={16} height={16} /> <span>Menu</span>
      </button>
      {isPcMode() && (
        <button className="btn-outline shrink-0 px-2 text-sm md:hidden" onClick={() => { setPcMode(false); nav('/m'); }} title="Back to the phone screens">
          Phone view
        </button>
      )}
      { }
      {back && (
        <button className="btn-ghost -ml-1 shrink-0 px-2" onClick={back.go}
          aria-label={back.kind === 'history' ? 'Back to the previous screen' : `Back to ${back.label}`}
          title={back.kind === 'history' ? 'Back to the previous screen' : `Back to ${back.label}`}>
          <IconChevron className="rotate-180" width={16} height={16} />
          <span className="hidden whitespace-nowrap text-sm min-[1280px]:inline">{back.kind === 'history' ? 'Back' : back.label}</span>
        </button>
      )}

      { }
      {crumb.label && (
        <div className="mr-1 hidden min-w-0 items-center gap-1.5 lg:flex">
          { }
          {crumb.workspace && !(back?.kind === 'up' && back.label === crumb.workspace) && (
            <>
              <button className="crumb hidden whitespace-nowrap rounded px-1 hover:text-[var(--accent-text)] hover:underline min-[1500px]:inline"
                onClick={() => nav(workspacePath(crumb.workspace))}
                title={`Open the ${crumb.workspace} workspace`}>{crumb.workspace}</button>
              <IconChevron width={12} height={12} className="hidden shrink-0 text-[var(--text-4)] min-[1500px]:inline" />
            </>
          )}
          <span className="crumb-current min-w-0 truncate" title={crumb.label}>{crumb.label}</span>
          <span className="mx-1 h-4 w-px bg-[var(--border)]" />
        </div>
      )}

      {firmSelect('input min-w-[96px] max-w-[240px] font-medium')}

      {dateBar(false)}

      <div className="ml-auto flex shrink-0 items-center justify-end gap-2">
        {user?.role === 'Admin' && <button className="btn-outline hidden whitespace-nowrap text-xs lg:inline-flex" title="Ask AI" aria-label="Ask AI" onClick={() => window.dispatchEvent(new Event('avatar:open-ai-assistant'))}><IconSpark width={15} height={15} /> <span className="hidden min-[1280px]:inline">Ask AI</span></button>}
        { }
        {!online && (
          <span className="chip bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300" title="No network connection — pages won't load new data and changes can't be saved until you reconnect">
            Offline
          </span>
        )}
        {verdict && (
          <button onClick={() => nav('/data-quality')} title={VERDICT_WORDS[verdict] || 'Data problem'} aria-label={VERDICT_WORDS[verdict] || 'Data problem'}
            className={`chip whitespace-nowrap ${verdict === 'OK' ? 'bg-emerald-100 text-emerald-700' : verdict === 'REVIEW_REQUIRED' ? 'bg-amber-100 text-amber-700' : verdict === 'SYNCING' ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'}`}>
            <IconShield width={13} height={13} /> <span className="hidden min-[1500px]:inline">{VERDICT_WORDS[verdict] || 'Data problem'}</span>
          </button>
        )}
        {/* The sync time lives in the user menu; it comes forward here only when it is old. */}
        {lastSync && syncMinutes >= 60 && <span className="hidden min-[1600px]:inline"><SyncedBadge at={lastSync} /></span>}
        <button className="btn-ghost" title="Refresh data" aria-label="Refresh data" onClick={refresh}><IconRefresh width={16} height={16} /></button>
        <NotificationBell />
        {user && (
          <div className="relative">
            <button className="chip cursor-pointer whitespace-nowrap" onClick={() => setShowUserMenu((s) => !s)} aria-expanded={showUserMenu} title="Your menu: view, theme, settings, last sync, sign out">
              <span className="max-w-[140px] truncate">{user.name}</span> <span className="hidden text-[var(--text-4)] min-[1500px]:inline">· {roleName(user.role)}</span> <IconChevron className="rotate-90" width={12} height={12} />
            </button>
            {showUserMenu && (
              <>
                <div className="fixed inset-0 z-10" onClick={() => setShowUserMenu(false)} />
                <div className="absolute right-0 top-full z-20 mt-1 w-60 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1 shadow-pop">
                  <div className="px-2 py-1.5 text-xs text-[var(--text-4)]">{user.username} · {roleName(user.role)}</div>
                  {lastSync && <div className="px-2 pb-1.5"><SyncedBadge at={lastSync} always /></div>}
                  <div className="border-t border-[var(--border)] py-1">
                    <button className={menuItem} title="Simple view leaves out the older pages and the advanced panels. Search (Ctrl K) and All apps still open them."
                      onClick={() => { setShowUserMenu(false); setMode(mode === 'simple' ? 'advanced' : 'simple'); }}>
                      <IconGrid width={15} height={15} /> {mode === 'advanced' ? 'Change to Simple view' : 'Change to Advanced view'}</button>
                    <button className={menuItem} onClick={() => { setShowUserMenu(false); setTheme(theme === 'dark' ? 'light' : 'dark'); }}><span className="w-[15px] text-center">{theme === 'dark' ? '☀' : '☾'}</span> {theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
                    <button className={menuItem} onClick={() => { setShowUserMenu(false); nav('/settings'); }}><IconSettings width={15} height={15} /> Settings</button>
                  </div>
                  <button className="w-full rounded-lg px-2 py-1.5 text-left text-sm text-red-600 hover:bg-[var(--surface-3)]" onClick={() => { setShowUserMenu(false); logout(); }}>Sign out</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
