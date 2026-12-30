import React, { useEffect, useRef, useState } from 'react';
import { Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { useAuth } from '../app/useAuth';
import type { Permissions, Role } from '../types/iam';
import { MobileTopBar, MobileBottomNav } from './shell';
import { wireConnectivity, useOutbox } from './offline/outbox';
import { installApiCache, SIGNED_OUT_EVENT } from './offline/apiCache';
import { keepSyncedInBackground } from './offline/fullSync';
import { useApp } from '../app/store';
import { SavedNote } from './offline/SavedNote';
import { useDeviceTheme } from './useDeviceTheme';
import { BooksLoadingNote as OlderBooksNote } from '../components/common/BooksLoadingNote';
import { getToken } from '../data/repositories/iamRepo';
import { ComputerPage } from './ComputerPage';
import { usePullToRefreshStore } from './usePullToRefresh';
import { IconRefresh } from '../components/ui/Icons';
import { isFieldRole, usePhoneCompany } from './phoneCompany';

import Home from './screens/Home';
import Reports from './screens/Reports';
import Operations from './screens/Operations';
import { lazyScreen } from './lazyScreen';
const Ai = lazyScreen(() => import('./screens/Ai'));
const Assistant = lazyScreen(() => import('./screens/Assistant'));
import More from './screens/More';
import Retailers from './screens/Retailers';
import Retailer360 from './screens/Retailer360';

function RetailerDeepLink() {
  const { id } = useParams();
  return <Navigate to={id ? `/m/retailer/${encodeURIComponent(id)}` : '/m/retailers'} replace />;
}
import CreateOrder from './screens/CreateOrder';
import OrderWriter from './screens/OrderWriter';
import QuickOrder from './screens/QuickOrder';
import Orders from './screens/Orders';
import Credit from './screens/Credit';
import Dispatch, { Shortage } from './screens/Dispatch';
import Bills from './screens/Bills';
import PurchaseTransport from './screens/PurchaseTransport';
import BuyingStock from './screens/BuyingStock';
import Dashboard from './screens/Dashboard';
import Parties from './screens/Parties';
import Party from './screens/Party';
import Stock from './screens/Stock';
import Search from './screens/Search';
import ReportView, { REPORT_TITLES } from './screens/ReportView';
import OrderDesk from './screens/OrderDesk';
import { BOTTOM_NAV } from './nav';
import { menuText } from '../app/nav';
import { pageOff, profile } from '../../server/lib/companyProfileCore.mjs';
import Visits from './screens/Visits';
import PastVisits from './screens/PastVisits';
import Tasks from './screens/Tasks';
import TaskMachine from './screens/TaskMachine';
import Competitor from './screens/Competitor';
import ReviewCard from './screens/ReviewCard';
import Prices from './screens/Prices';
const Schemes = lazyScreen(() => import('./screens/Schemes'));
const People = React.lazy(() => import('../pages/userManagement/UserManagementPage'));
const MeetPage = React.lazy(() => import('../pages/meet/MeetPage'));
const Advertisement = lazyScreen(() => import('./screens/Advertisement'));
const Chat = lazyScreen(() => import('./screens/Chat'));
import Notifications from './screens/Notifications';
import Team from './screens/Team';
import Outbox from './screens/Outbox';
import Health from './screens/Health';
import { EmptyState } from './ui';
import { BooksLoadingNote } from '../components/books/BooksLoadingNote';
import { useKeepScroll } from './keepPlace';

const META: Record<string, { title: string; back?: boolean }> = {
  '/m': { title: 'Home' }, 
  '/m/reports': { title: 'Sales' },
  '/m/reports/all': { title: 'Detailed reports', back: true },
  '/m/order-desk': { title: 'Orders' },
  '/m/parties': { title: 'Parties' },
  '/m/party': { title: 'Party', back: true },
  '/m/stock': { title: 'Stock' },
  '/m/search': { title: 'Search', back: true },
  '/m/operations': { title: 'Operations' },
  '/m/ai': { title: 'AI Command Centre' },
  '/m/assistant': { title: 'Ask Avatar AI', back: true },
  '/m/more': { title: 'Menu' },
  '/m/retailers': { title: 'Retailers' },
  '/m/area': { title: 'My area', back: true },
  '/m/order': { title: 'Post order', back: true },
  '/m/order/detailed': { title: 'Post order — match products', back: true },
  '/m/orders/create': { title: 'Add product manually', back: true },
  '/m/orders': { title: 'Orders' },
  '/m/approvals': { title: 'Approve orders' },
  '/m/credit': { title: 'Collections & promises' },
  '/m/bills': { title: 'Bills & dispatch' },
  '/m/dispatch': { title: 'App orders in dispatch' },
  '/m/packing': { title: 'Packing Queue' },
  '/m/transport': { title: 'Transport' },
  '/m/purchases': { title: 'Purchase transport' }, 
  '/m/buying': { title: 'Buying & safety stock' },
  '/m/shortage': { title: 'Shortage Alerts' },
  '/m/visits': { title: 'Attendance & Visits' },
  '/m/visits/past': { title: 'Past visits' },
  '/m/attendance': { title: 'Attendance & Visits' },
  '/m/tasks': { title: 'Tasks' },
  '/m/task-machine': { title: 'Task Machine' },
  '/m/competitor': { title: 'Competitor report' },
  '/m/review-card': { title: 'Google review card', back: true },
  '/m/prices': { title: 'Price list' },
  '/m/schemes': { title: 'Schemes' },
  '/m/advertisement': { title: 'Boards & display' },
  '/m/chat': { title: 'Chat' },
  '/m/notifications': { title: 'Notifications', back: true },
  '/m/team': { title: 'Team' },
  '/m/people': { title: 'People', back: true },
  '/m/meet': { title: 'Electrician Meet' },
  '/m/outbox': { title: 'Offline Queue', back: true },
  '/m/health': { title: 'Connection Status', back: true },
};

function greeting(name?: string | null): string {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = String(name || '').trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

function metaFor(pathname: string): { title: string; back?: boolean } {
  if (META[pathname]) return META[pathname];
  if (pathname.startsWith('/m/retailer/')) return { title: 'Retailer 360', back: true };
  if (pathname.startsWith('/m/reports/')) return { title: REPORT_TITLES[pathname.slice('/m/reports/'.length)] || 'Report' };
  return { title: profile().app.name };
}

function backFor(pathname: string, role: Role | undefined, meta: { back?: boolean }): boolean {
  if (meta.back !== undefined) return meta.back;
  const tabs = BOTTOM_NAV[role || 'Admin'] || [];
  const onTab = tabs.some((t) => pathname === t.to || (t.to === '/m/reports' && pathname.startsWith('/m/reports/')));
  return !onTab;
}

function LegacyReport() {
  const { key = '' } = useParams();
  const loc = useLocation();
  return <Navigate to={`/m/reports/${encodeURIComponent(key)}${loc.search}`} replace />;
}

function OrderEntry() {
  const { user } = useAuth();
  return user?.role === 'Accountant' ? <OrderWriter /> : <QuickOrder />;
}

function MobileGuard({ children, roles, capability, alsoRoles }: {
  children: React.ReactNode;
  roles?: Role[];
  capability?: keyof Permissions;
  alsoRoles?: Role[];
}) {
  const { user, permissions } = useAuth();
  if (!user) return null;
  const roleAllowed = !roles || user.role === 'Admin' || roles.includes(user.role);
  const capabilityAllowed = !capability || user.role === 'Admin' || !!permissions?.[capability] || !!alsoRoles?.includes(user.role);
  if (roleAllowed && capabilityAllowed) return <>{children}</>;
  return <EmptyState title="This screen isn't open to you" sub="Your login does not have the right for it. Ask the admin to allow it for your designation." />;
}

const ALL_ROLES: Role[] = ['Admin', 'Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher'];
const SALES_ROLES: Role[] = ['Admin', 'Salesman', 'Senior Salesman'];
const RETAILER_ROLES: Role[] = ['Admin', 'Salesman', 'Senior Salesman', 'Accountant'];
const ORDER_ROLES: Role[] = ['Admin', 'Salesman', 'Senior Salesman', 'Accountant'];
const OWNER_ROLES: Role[] = ['Admin', 'Accountant'];

const MAX_PULL = 80;
const TRIGGER_PULL = 56;
const PULL_DAMPING = 0.5;
const REFRESH_SPINNER_MS = 700; 

export default function MobileApp() {
  const loc = useLocation();
  const { user } = useAuth();
  const found = loc.pathname === '/m' ? { title: greeting(user?.name) } : metaFor(loc.pathname);
  const meta = { title: menuText(found.title), back: loc.pathname !== '/m' && backFor(loc.pathname, user?.role, found) };
  const scrollRef = useRef<HTMLElement | null>(null);
  const dragState = useRef<{ dragging: boolean; startY: number }>({ dragging: false, startY: 0 });
  const [pullY, setPullY] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  usePhoneCompany();
  useDeviceTheme();

  useEffect(() => {
    if (!user) return;
    const token = getToken();
    const native = (window as unknown as { AvatarNative?: { registerNotifications?: (p: string, t: string, s: number) => void } }).AvatarNative;
    let seen = 0; try { seen = Number(localStorage.getItem('avatar.staff.notify.seen')) || 0; } catch {  }
    try { if (token) native?.registerNotifications?.('/api/notifications/phone', token, seen); } catch {  }
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    wireConnectivity();
    if (navigator.onLine) useOutbox.getState().flush();
  }, []);
  useState(() => installApiCache({ name: 'staff', getToken, localFirst: () => isFieldRole(useAuth.getState().user?.role) }));
  useEffect(() => {
    const out = () => { void useAuth.getState().logout(); };
    window.addEventListener(SIGNED_OUT_EVENT, out);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, out);
  }, []);
  useEffect(() => {
    const t = window.setTimeout(() => { void import('pdf-lib').catch(() => {  }); }, 6000);
    return () => window.clearTimeout(t);
  }, []);
  const { firm } = useApp();
  useEffect(() => {
    if (user && (user.role === 'Salesman' || user.role === 'Senior Salesman') && firm && firm !== '__combined__') keepSyncedInBackground({ userId: user.id, firm });
  }, [user?.id, user?.role, firm]); // eslint-disable-line react-hooks/exhaustive-deps
  useKeepScroll('m-scroll');

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onTouchMove = (e: TouchEvent) => {
      if (!dragState.current.dragging) return;
      const delta = e.touches[0].clientY - dragState.current.startY;
      if (delta <= 0 || el.scrollTop > 0) { dragState.current.dragging = false; setPullY(0); return; }
      e.preventDefault();
      setPullY(Math.min(MAX_PULL, delta * PULL_DAMPING));
    };
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => el.removeEventListener('touchmove', onTouchMove);
  }, []);

  function onTouchStart(e: React.TouchEvent) {
    if (refreshing || (scrollRef.current?.scrollTop ?? 0) > 0) return;
    if ((e.target as HTMLElement | null)?.closest?.('[role="dialog"]')) return;
    dragState.current = { dragging: true, startY: e.touches[0].clientY };
  }
  function onTouchEnd() {
    if (!dragState.current.dragging) return;
    dragState.current.dragging = false;
    if (pullY >= TRIGGER_PULL) {
      setRefreshing(true);
      usePullToRefreshStore.getState().handler?.();
      window.setTimeout(() => { setRefreshing(false); setPullY(0); }, REFRESH_SPINNER_MS);
    } else {
      setPullY(0);
    }
  }

  const showIndicator = pullY > 0 || refreshing;

  return (
    <div className="m-shell flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <MobileTopBar title={meta.title} back={meta.back} />
      <SavedNote queued />
      <BooksLoadingNote className="mx-3 mt-2" />
      <OlderBooksNote phone />
      <main id="m-scroll" ref={scrollRef} className="relative flex-1 overflow-y-auto overscroll-contain"
        onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
        {showIndicator && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center" style={{ transform: `translateY(${Math.max(pullY, refreshing ? TRIGGER_PULL : 0) - 32}px)`, opacity: Math.min(1, pullY / TRIGGER_PULL) || (refreshing ? 1 : 0), transition: dragState.current.dragging ? 'none' : 'transform 200ms, opacity 200ms' }}>
            <div className="mt-2 grid h-8 w-8 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] shadow-pop">
              <IconRefresh width={16} height={16} className={refreshing ? 'animate-spin text-[var(--accent-text)]' : 'text-[var(--text-4)]'} style={refreshing ? undefined : { transform: `rotate(${(pullY / TRIGGER_PULL) * 180}deg)` }} />
            </div>
          </div>
        )}
        <div className="mx-auto max-w-[560px] px-3 pb-10 pt-3" style={{ transform: pullY > 0 ? `translateY(${pullY}px)` : undefined, transition: dragState.current.dragging ? 'none' : 'transform 200ms' }}>
          {pageOff(loc.pathname) ? <EmptyState title="This screen is switched off" sub="An Admin can switch it on in Company settings." /> : <Routes>
            <Route path="/m" element={<Home />} />
            <Route path="/m/home" element={<Navigate to="/m" replace />} />
            <Route path="/retailer-360" element={<RetailerDeepLink />} />
            <Route path="/retailer-360/:id" element={<RetailerDeepLink />} />
            <Route path="/m/reports" element={<MobileGuard roles={OWNER_ROLES}><ReportView /></MobileGuard>} />
            <Route path="/m/reports/all" element={<MobileGuard roles={OWNER_ROLES}><Reports /></MobileGuard>} />
            <Route path="/m/reports/:key" element={<MobileGuard roles={OWNER_ROLES}><ReportView /></MobileGuard>} />
            <Route path="/m/report/:key" element={<LegacyReport />} />
            <Route path="/m/order-desk" element={<MobileGuard roles={OWNER_ROLES}><OrderDesk /></MobileGuard>} />
            <Route path="/m/tally-orders" element={<Navigate to="/m/bills?tab=coming" replace />} />
            <Route path="/m/parties" element={<MobileGuard roles={OWNER_ROLES}><Parties /></MobileGuard>} />
            <Route path="/m/party" element={<MobileGuard roles={OWNER_ROLES}><Party /></MobileGuard>} />
            <Route path="/m/stock" element={<MobileGuard roles={[...OWNER_ROLES, 'Senior Salesman', 'Salesman', 'Dispatcher']}><Stock /></MobileGuard>} />
            <Route path="/m/search" element={<MobileGuard roles={OWNER_ROLES}><Search /></MobileGuard>} />
            <Route path="/m/operations" element={<MobileGuard roles={['Admin']}><Operations /></MobileGuard>} />
            <Route path="/m/assistant" element={<Assistant />} />
            <Route path="/m/ai" element={<MobileGuard capability="useAiCommandCentre"><Ai /></MobileGuard>} />
            <Route path="/m/more" element={<More />} />
            <Route path="/m/retailers" element={<MobileGuard roles={RETAILER_ROLES}><Retailers /></MobileGuard>} />
            <Route path="/m/area" element={<Navigate to="/m/retailers?v=map" replace />} />
            <Route path="/m/retailer/:id" element={<MobileGuard roles={RETAILER_ROLES}><Retailer360 /></MobileGuard>} />
            <Route path="/m/order" element={<MobileGuard capability="createOrders" alsoRoles={['Salesman', 'Senior Salesman']}><OrderEntry /></MobileGuard>} />
            <Route path="/m/order/detailed" element={<MobileGuard capability="createOrders"><OrderWriter /></MobileGuard>} />
            <Route path="/m/orders/create" element={<MobileGuard capability="createOrders"><CreateOrder /></MobileGuard>} />
            { }
            <Route path="/m/order-writer" element={<Navigate to="/m/order" replace />} />
            <Route path="/m/ai-order" element={<Navigate to="/m/order" replace />} />
            <Route path="/m/orders" element={<MobileGuard roles={ORDER_ROLES}><Orders /></MobileGuard>} />
            <Route path="/m/approvals" element={<MobileGuard capability="approveOrders"><Orders approvals /></MobileGuard>} />
            <Route path="/m/credit" element={<MobileGuard roles={RETAILER_ROLES}><Credit /></MobileGuard>} />
            <Route path="/m/promises" element={<Navigate to="/m/credit?tab=promise" replace />} />
            <Route path="/m/bills" element={<MobileGuard roles={ALL_ROLES}><Bills /></MobileGuard>} />
            <Route path="/m/meet" element={<MobileGuard roles={ALL_ROLES}><MeetPage /></MobileGuard>} />
            <Route path="/m/dispatch" element={<MobileGuard roles={ALL_ROLES}><Dispatch variant="dispatch" /></MobileGuard>} />
            <Route path="/m/packing" element={<MobileGuard capability="manageDispatch"><Dispatch variant="packing" /></MobileGuard>} />
            <Route path="/m/transport" element={<MobileGuard capability="manageDispatch"><Dispatch variant="transport" /></MobileGuard>} />
            <Route path="/m/purchases" element={<MobileGuard capability="manageDispatch"><PurchaseTransport /></MobileGuard>} />
            <Route path="/m/buying" element={<MobileGuard capability="managePricing"><BuyingStock /></MobileGuard>} />
            <Route path="/m/shortage" element={<MobileGuard roles={ALL_ROLES}><Shortage /></MobileGuard>} />
            <Route path="/m/visits" element={<MobileGuard roles={SALES_ROLES}><Visits /></MobileGuard>} />
            <Route path="/m/visits/past" element={<MobileGuard roles={SALES_ROLES}><PastVisits /></MobileGuard>} />
            <Route path="/m/attendance" element={<MobileGuard roles={SALES_ROLES}><Visits /></MobileGuard>} />
            <Route path="/m/tasks" element={<MobileGuard roles={[...SALES_ROLES, 'Dispatcher']}><Tasks /></MobileGuard>} />
            <Route path="/m/task-machine" element={<MobileGuard roles={SALES_ROLES}><TaskMachine /></MobileGuard>} />
            <Route path="/m/competitor" element={<MobileGuard roles={SALES_ROLES}><Competitor /></MobileGuard>} />
            <Route path="/m/review-card" element={<MobileGuard roles={SALES_ROLES}><ReviewCard /></MobileGuard>} />
            <Route path="/m/prices" element={<MobileGuard roles={RETAILER_ROLES}><Prices /></MobileGuard>} />
            <Route path="/m/people" element={<MobileGuard capability="manageUsers"><React.Suspense fallback={null}><div className="overflow-x-auto"><People /></div></React.Suspense></MobileGuard>} />
            <Route path="/m/schemes" element={<MobileGuard roles={RETAILER_ROLES}><Schemes /></MobileGuard>} />
            <Route path="/m/advertisement" element={<MobileGuard roles={RETAILER_ROLES}><Advertisement /></MobileGuard>} />
            <Route path="/m/chat" element={<MobileGuard roles={[...RETAILER_ROLES, 'Dispatcher']}><Chat /></MobileGuard>} />
            <Route path="/m/notifications" element={<Notifications />} />
            <Route path="/m/team" element={<MobileGuard roles={['Senior Salesman', 'Admin']}><Team /></MobileGuard>} />
            <Route path="/m/outbox" element={<Outbox />} />
            <Route path="/m/offline" element={<Navigate to="/m/outbox" replace />} />
            <Route path="/m/health" element={<Health />} />
            <Route path="*" element={<ComputerPage />} />
          </Routes>}
        </div>
      </main>
      <MobileBottomNav />
    </div>
  );
}
