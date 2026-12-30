import React, { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useApp } from '../app/store';
import { useAuth } from '../app/useAuth';
import { pickShop } from '../app/pickShop';
import { firmText, useFirmOptions, useFirmScopeGuard, type FirmOption } from '../app/firmScope';
import { useAppName } from '../components/brand/AppMark';
import { useOutbox } from './offline/outbox';
import { BOTTOM_NAV } from './nav';
import { menuText } from '../app/nav';
import { pageOff } from '../../server/lib/companyProfileCore.mjs';
import { BottomSheet, SearchBar, ListRow, EmptyState, StatusText } from './ui';
import { searchRepo } from '../data/repositories/searchRepo';
import { notificationRepo } from '../data/repositories/iamRepo';
import { useSearch } from './useSearch';
import { clearPacksForOtherFirms } from './offline/db';
import { IconSearch, IconRefresh, IconChat } from '../components/ui/Icons';
import { chatRepo } from '../data/repositories/chatRepo';
import { isFieldRole, rememberPhoneCompany } from './phoneCompany';
import { useKeyboardOpen } from './keyboard';
import { setPcMode } from '../app/pcMode';

function firmLabel(companies: FirmOption[], firm: string): string {
  if (firm === '__combined__') return 'All Firms';
  const picked = companies.find((c) => c.key === firm);
  return picked ? firmText(picked) : firm;
}

function SyncBadge() {
  const { user } = useAuth();
  const online = useOutbox((s) => s.online);
  const pending = useOutbox((s) => s.items.filter((i) => i.ownerUserId === user?.id && (i.status === 'pending' || i.status === 'syncing')).length);
  const needsAttention = useOutbox((s) => s.items.filter((i) => i.ownerUserId === user?.id && (i.status === 'failed' || i.status === 'unauthorized')).length);
  const nav = useNavigate();
  if (online && pending === 0 && needsAttention === 0) return null;
  const pill = (cls: string, text: string) => (
    <button onClick={() => nav('/m/outbox')} className="flex min-h-11 items-center px-1">
      <span className={`flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-semibold ${cls}`}><IconRefresh width={12} height={12} />{text}</span>
    </button>
  );
  if (!online || pending > 0) {
    return online ? pill('bg-[var(--warn-bg)] text-[var(--warn)]', `${pending} to sync`) : pill('bg-[var(--surface-3)] text-[var(--text-2)]', 'Offline');
  }
  return pill('bg-[var(--bad-bg)] text-[var(--bad)]', `${needsAttention} not sent`);
}

export function MobileTopBar({ title, back }: { title: string; back?: boolean }) {
  const { companies, firm, setFirm } = useApp();
  const { user } = useAuth();
  const nav = useNavigate();
  const [firmOpen, setFirmOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [chatUnread, setChatUnread] = useState(0);

  useEffect(() => {
    let alive = true;
    notificationRepo.list().then((rows) => { if (alive) setUnread((rows || []).filter((r) => r.status === 'Unread').length); }).catch(() => {});
    chatRepo.unread().then((r) => { if (alive) setChatUnread(Number(r?.unread) || 0); }).catch(() => {});
    return () => { alive = false; };
  }, [firm]); 

  const options = useFirmOptions('All Firms');
  useFirmScopeGuard();

  const canSwitch = options.length > 1, appName = useAppName();
  const iconBtn = 'relative grid h-11 w-11 shrink-0 place-items-center rounded-full text-[var(--text-2)] active:bg-[var(--surface-3)]';

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-[var(--border-soft)] bg-[var(--surface)]" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <div className="flex min-h-14 items-center gap-0.5 px-1.5">
          {back && (
            <button onClick={() => nav(-1)} aria-label="Back" className={iconBtn}>
              <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
            </button>
          )}
          <div className={`min-w-0 flex-1 ${back ? '' : 'pl-2.5'}`}>
            <h1 translate={title === appName ? 'no' : undefined} className="break-words font-[family-name:var(--f-display)] text-[18px] font-semibold leading-tight text-[var(--text)]">{title}</h1>
            { }
            {canSwitch ? (
              <button onClick={() => setFirmOpen(true)} aria-label={`Company: ${firmLabel(options, firm)}, tap to change`} className="-my-2 flex min-h-11 max-w-full items-center gap-1 text-left text-[12.5px] leading-[1.15] font-medium text-[var(--accent-text)]">
                <span className="break-words">{firmLabel(options, firm)}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" width={13} height={13} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M6 9l6 6 6-6" /></svg>
              </button>
            ) : (
              <div className="break-words text-[12.5px] text-[var(--text-3)]">{companies.find((c) => c.key === firm)?.name || firmLabel(options, firm)}</div>
            )}
          </div>
          <SyncBadge />
          { }
          {user?.role === 'Admin' && (
            <button onClick={() => { setPcMode(true); nav('/'); }} aria-label="Open the PC screens" title="PC screens" className={iconBtn}>
              <svg viewBox="0 0 24 24" width={21} height={21} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>
            </button>
          )}
          <button onClick={() => (user?.role === 'Admin' || user?.role === 'Accountant' ? nav('/m/search') : setSearchOpen(true))} aria-label="Search" className={iconBtn}><IconSearch width={21} height={21} /></button>
          {chatUnread > 0 && (
            <button onClick={() => nav('/m/chat?tab=team')} aria-label={`Chat, ${chatUnread} unread`} className={iconBtn}>
              <IconChat width={21} height={21} />
              <span className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--bad)] px-1 text-[10px] font-bold text-white">{chatUnread > 9 ? '9+' : chatUnread}</span>
            </button>
          )}
          <button onClick={() => nav('/m/notifications')} aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'} className={iconBtn}>
            <svg viewBox="0 0 24 24" width={21} height={21} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></svg>
            {unread > 0 && <span className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-[var(--bad)] ring-2 ring-[var(--surface)]" />}
          </button>
          { }
          <button onClick={() => nav('/m/more')} aria-label="Menu" className={iconBtn}>
            <span className="grid h-8 w-8 place-items-center rounded-full bg-[var(--accent)] font-[family-name:var(--f-display)] text-[14px] font-semibold text-[var(--on-accent)]">
              {(user?.name || '?').trim().slice(0, 1).toUpperCase()}
            </span>
          </button>
        </div>
      </header>

      <BottomSheet open={firmOpen} onClose={() => setFirmOpen(false)} title="Choose company">
        <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
          {options.map((o) => (
            <ListRow key={o.key} title={o.oldBooks ? `${o.name} (old books)` : firmText(o)} right={firm === o.key ? <StatusText tone="purple">Showing</StatusText> : undefined}
              onClick={() => {
                setFirm(o.key);
                setFirmOpen(false);
                if (isFieldRole(user?.role)) rememberPhoneCompany(user?.id, o.key);
                if (user?.id && o.key !== '__combined__') clearPacksForOtherFirms(user.id, o.key).catch(() => {});
              }} />
          ))}
        </div>
      </BottomSheet>

      <GlobalSearchSheet open={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}

function GlobalSearchSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { firm } = useApp();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const role = useAuth((s) => s.user?.role);
  const dispatchOnly = role === 'Dispatcher';
  const openShop = (r: { id: string; title: string; firm?: string }) => void pickShop(useAuth.getState().user?.role, r.firm, r.title).then(() => nav(dispatchOnly ? `/m/bills?q=${encodeURIComponent(r.title)}` : `/m/retailer/${encodeURIComponent(r.id)}`));
  const openOrder = (o: { title: string }) => nav(dispatchOnly ? `/m/dispatch?q=${encodeURIComponent(o.title)}` : `/m/orders?search=${encodeURIComponent(o.title)}`);

  useEffect(() => { if (!open) setQ(''); }, [open]);

  const { data: res, loading } = useSearch(
    q,
    (query, signal) => searchRepo.global(firm, query, signal),
    { minLength: 2, delay: 250, enabled: open },
  );

  return (
    <BottomSheet open={open} onClose={onClose} title="Search" search={<SearchBar value={q} onChange={setQ} placeholder="Retailer, product, order…" autoFocus />}>
      <div className="mt-3 space-y-3">
        {loading && <div className="py-2 text-center text-[13px] text-[var(--text-3)]">Searching…</div>}
        {res && (res.retailers?.length > 0) && (
          <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
            <div className="px-4 pb-1 pt-3 text-[13px] font-semibold text-[var(--text-3)]">Retailers</div>
            {res.retailers.slice(0, 6).map((r: any) => (
              <ListRow key={r.id} title={r.title} subtitle={r.subtitle} onClick={() => { onClose(); openShop(r); }} />
            ))}
          </div>
        )}
        {res && (res.products?.length > 0) && (
          <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
            <div className="px-4 pb-1 pt-3 text-[13px] font-semibold text-[var(--text-3)]">Products</div>
            {res.products.slice(0, 6).map((p: any, i: number) => <ListRow key={i} title={p.title} subtitle={p.subtitle} onClick={() => { onClose(); nav(`/m/stock?item=${encodeURIComponent(p.title)}`); }} />)}
          </div>
        )}
        {res && (res.orders?.length > 0) && (
          <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
            <div className="px-4 pb-1 pt-3 text-[13px] font-semibold text-[var(--text-3)]">Orders</div>
            {res.orders.slice(0, 6).map((o: any, i: number) => <ListRow key={i} title={o.title} subtitle={o.subtitle} onClick={() => { onClose(); openOrder(o); }} />)}
          </div>
        )}
        {q.length >= 2 && !loading && res && !res.retailers?.length && !res.products?.length && !res.orders?.length && <EmptyState icon="search" title="No matches" sub={`Nothing found for "${q}" — check the spelling or try a shorter search term.`} />}
        {q.length < 2 && <div className="py-6 text-center text-[13px] text-[var(--text-3)]">Type at least 2 letters to search retailers, products and orders</div>}
      </div>
    </BottomSheet>
  );
}

export function MobileBottomNav() {
  const { user } = useAuth();
  const typing = useKeyboardOpen();
  if (!user || typing) return null;
  const tabs = (BOTTOM_NAV[user.role] || BOTTOM_NAV.Admin).filter((t) => !pageOff(t.to));
  return (
    <nav aria-label="Main" className="sticky bottom-0 z-30 border-t border-[var(--border-soft)] bg-[var(--surface)]" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="flex">
        {tabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.to === '/m'}
            className={({ isActive }) => `flex min-h-[67px] flex-1 flex-col items-center justify-center gap-1 pb-1.5 pt-2 text-[11.5px] font-semibold ${isActive ? 'text-[var(--text)]' : 'text-[var(--text-3)]'}`}>
            {({ isActive }) => (
              <>
                { }
                <span className={`grid h-8 w-14 place-items-center rounded-full transition-colors ${isActive ? 'bg-[var(--accent-soft-2)] text-[var(--accent-text)]' : ''}`}>
                  <t.icon width={22} height={22} strokeWidth={isActive ? 2.1 : 1.7} />
                </span>
                {menuText(t.label)}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
