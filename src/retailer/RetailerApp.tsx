import React, { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { IconCart, IconHome, IconReceipt, IconWallet, IconSpark, IconBox, IconSettings } from '../components/ui/Icons';
import { BigButton, Field, MInput, Notice } from '../mobile/ui';
import { AppMark, useAppName } from '../components/brand/AppMark';
import { api, getToken, setToken, SignedOut, type Account } from './api';
import { CartProvider, useCart } from './cart';
import { inr } from '../utils/format';
import { installApiCache, clearApiCache } from '../mobile/offline/apiCache';
import { SavedNote } from '../mobile/offline/SavedNote';
import { AccountScreen } from './screens';
import { HomeScreen } from './home';
import { AskScreen } from './ask';
import { CatalogProvider } from './kit';
import { CounterBar } from './counter';
import './theme.css';
import { ProductsScreen } from './products';
import { OrdersScreen } from './orders';
import { LearnScreen } from './learn';
import { ProfileScreen } from './profile';
import { SettingsScreen } from './settings';
import { SupportScreen } from './support';
import { BetterScreen } from './better';
import { ChatScreen, AdsScreen } from './chat';
import { NoticeBell, unregisterPhoneNotifications } from './notices';
import { ErrorCard, money } from './shared';
import { useElectrical, useWord } from '../app/company';
import { LangProvider, LangSwitch, useLang, useShopAppTitle, useT } from './lang';

const TABS: { to: string; label: string; icon: typeof IconHome; end?: boolean; center?: boolean }[] = [
  { to: '/r', label: 'Home', icon: IconHome, end: true },
  { to: '/r/products', label: 'Shop', icon: IconBox },
  { to: '/r/ask', label: 'Ask', icon: IconSpark, center: true },
  { to: '/r/orders', label: 'Orders', icon: IconCart },
  { to: '/r/account', label: 'Account', icon: IconWallet },
];
const TITLES: Record<string, string> = { '/r': 'Home', '/r/products': 'Shop', '/r/orders': 'Orders', '/r/learn': 'Learn', '/r/account': 'Account', '/r/help': 'Complaints & warranty', '/r/ask': 'Ask Avatar', '/r/profile': 'My shop', '/r/chat': 'Chat with Avatar', '/r/ads': 'Boards & display', '/r/better': 'Better elsewhere?', '/r/settings': 'Settings' };

const cartBarShows = (lines: number, path: string) => lines > 0 && path !== '/r/orders' && path !== '/r/ask';
function CartSpace({ path }: { path: string }) {
  const cart = useCart();
  return cartBarShows(cart.lines.length, path) ? <div aria-hidden className="h-20" /> : null;
}
function CartBar({ path }: { path: string }) {
  const cart = useCart();
  const nav = useNavigate();
  const t = useT();
  if (!cartBarShows(cart.lines.length, path)) return null;
  const total = cart.lines.reduce((s, l) => s + l.qty * (l.rate || 0), 0);
  const pieces = cart.lines.reduce((s, l) => s + l.qty, 0);
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[66px] z-40 mx-auto max-w-[560px] px-3">
      <button type="button" onClick={() => nav('/r/orders?tab=cart')}
        className="r-press pointer-events-auto flex w-full items-center gap-3 rounded-[18px] bg-[#3f2a6b] px-4 py-3 text-white shadow-[0_12px_28px_-10px_rgba(63,42,107,.8)]">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-white/20 text-[17px]" aria-hidden>🛒</span>
        <span className="flex-1 text-left"><span className="block text-[12px] font-semibold text-white/85">{t(cart.lines.length === 1 ? '{n} item' : '{n} items', { n: cart.lines.length })} · {t('{n} pcs', { n: pieces })}</span><span className="r-num block text-[16px] font-extrabold">{total > 0 ? money(total) : t('See your cart')}</span></span>
        <span className="text-[15px] font-extrabold">{t('View cart →')}</span>
      </button>
    </div>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const electrical = useElectrical();
  const { t, line } = useLang();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const id = String(form.get('login') ?? login).trim();
    const pw = String(form.get('password') ?? password);
    if (!id || !pw) { setError('Enter your login id and password.'); return; }
    setBusy(true); setError('');
    try { const r = await api.login(id, pw); setToken(r.token); onDone(); }
    catch (err: any) { setError(err?.message || 'Could not sign in.'); }
    finally { setBusy(false); }
  }
  const word = useWord();
  return (
    <div className="m-shell grid place-items-center overflow-y-auto bg-[var(--bg)] px-5 text-[var(--text)]">
      <form onSubmit={submit} className="w-full max-w-[380px] space-y-4 rounded-[var(--r-xl)] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-pop">
        <div className="flex items-center gap-3">
          <AppMark className="h-12 w-12 rounded-[var(--r-lg)] text-[22px]" />
          <div>
            <div className="text-[19px] font-bold">{useShopAppTitle()}</div>
            <div className="text-[13px] text-[var(--text-3)]">{t('Order, track and see your account')}</div>
          </div>
        </div>
        <Field label={t('Login id')}><MInput name="login" autoCapitalize="none" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} /></Field>
        <Field label={t('Password')}><MInput name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {error && <Notice tone="red" role="alert">{line(error)}</Notice>}
        <BigButton type="submit" disabled={busy}>{t(busy ? 'Signing in…' : 'Sign in')}</BigButton>
        <p className="text-center text-[12px] text-[var(--text-4)]">{word(t('No login yet? Ask your Avatar salesman.'))}</p>
        { }
        {electrical && <p className="text-center"><a href="/start?switch=1" className="inline-flex min-h-11 items-center px-4 text-[13px] font-semibold text-[var(--accent-text)] underline">{word(t('Electrician? Switch app'))}</a></p>}
      </form>
    </div>
  );
}

export default function RetailerApp() {
  const [signedIn, setSignedIn] = useState(!!getToken());
  const [account, setAccount] = useState<Account | null>(null);
  const [error, setError] = useState('');
  const [meBusy, setMeBusy] = useState(false);
  const [language, setLanguage] = useState('');
  const loc = useLocation();

  const loadMe = useCallback(() => {
    if (!getToken()) { setSignedIn(false); return; }
    setMeBusy(true);
    api.me().then((r) => { setAccount(r.account); setLanguage(r.language || ''); setError(''); }).catch((e) => {
      if (e instanceof SignedOut) setSignedIn(false); else setError(e?.message || 'Could not load your account.');
    }).finally(() => setMeBusy(false));
  }, []);
  useEffect(() => { if (signedIn) loadMe(); }, [signedIn, loadMe]);
  const word = useWord(), shopAppTitle = word('Avatar for Retailers');
  useEffect(() => { document.title = shopAppTitle; }, [shopAppTitle]);
  useEffect(() => { document.body.classList.add('r-app'); return () => document.body.classList.remove('r-app'); }, []);
  useEffect(() => { installApiCache({ name: 'retailer', getToken }); }, []);

  const signOut = useCallback(async () => {
    try { await api.logout(); } catch {  }
    void clearApiCache('retailer');
    unregisterPhoneNotifications();
    setToken(null); setAccount(null); setSignedIn(false);
  }, []);
  const onSignedOut = useCallback(() => { unregisterPhoneNotifications(); setToken(null); setAccount(null); setSignedIn(false); }, []);

  if (!signedIn) return <div className="r-app"><LangProvider><Login onDone={() => setSignedIn(true)} /></LangProvider></div>;
  return <LangProvider preferred={language}><Shell account={account} error={error} meBusy={meBusy} loadMe={loadMe} onSignedOut={onSignedOut} signOut={signOut} path={loc.pathname.replace(/\/+$/, '') || '/r'} /></LangProvider>;
}

function Shell({ account, error, meBusy, loadMe, onSignedOut, signOut, path }: { account: Account | null; error: string; meBusy: boolean; loadMe: () => void; onSignedOut: () => void; signOut: () => Promise<void>; path: string }) {
  const t = useT();
  const title = t(TITLES[path] || 'Avatar'), shopAppTitle = useShopAppTitle();
  const appName = useAppName();
  const onAsk = path === '/r/ask';
  const onHome = path === '/r';

  return (
    <CartProvider owner={account?.shop || ''}>
      <CatalogProvider>
        <div className="r-app m-shell relative flex flex-col bg-[var(--bg)] text-[var(--text)]">
          {!onHome && <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)] px-3 pb-2.5 pt-2.5">
            <div className="flex items-center gap-2.5">
              <AppMark className="h-9 w-9 rounded-[10px] font-[family-name:var(--f-display)] text-[19px]" />
              <div className="min-w-0 flex-1">
                <div className="r-h break-words text-[16px] leading-tight">{path === '/r' ? <span translate="no">{appName}</span> : title}</div>
                <div className="break-words text-[12px] text-[var(--text-3)]">{account ? account.shop.replace(/^\d+\s+/, '') : error && !meBusy ? shopAppTitle : t('Loading…')}</div>
              </div>
              <LangSwitch />
              <NoticeBell />
              <Link to="/r/settings" aria-label={t('Settings')} className="relative -ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-[var(--text-3)] active:bg-[var(--surface-3)] after:absolute after:-inset-1 after:rounded-full after:content-['']"><IconSettings /></Link>
            </div>
            {!onAsk && path !== '/r/products' && path !== '/r/settings' && <div className="mt-2.5"><CounterBar compact /></div>}
          </header>}
          <SavedNote />
          { }
          <main id="m-scroll" className="relative flex-1 scroll-pb-28 overflow-y-auto overscroll-contain">
            <div className={`mx-auto max-w-[560px] px-3 pt-3 ${onAsk ? 'flex min-h-full flex-col pb-0' : 'pb-24'}`}>
              { }
              {error && !onHome && <div className="mb-3"><ErrorCard title={t('Could not load your account')} detail={error} onRetry={loadMe} busy={meBusy} /></div>}
              <Routes>
                <Route path="/r" element={<HomeScreen account={account} onSignedOut={onSignedOut} accountError={error} onRetryAccount={loadMe} />} />
                <Route path="/r/products" element={<ProductsScreen onSignedOut={onSignedOut} />} />
                <Route path="/r/orders" element={<OrdersScreen onSignedOut={onSignedOut} />} />
                <Route path="/r/learn" element={<LearnScreen onSignedOut={onSignedOut} />} />
                <Route path="/r/profile" element={<ProfileScreen onSignedOut={onSignedOut} />} />
                { }
                <Route path="/r/shop" element={<Navigate to="/r/products" replace />} />
                <Route path="/r/avatar" element={<Navigate to="/r/products" replace />} />
                <Route path="/r/account" element={<AccountScreen account={account} onSignedOut={onSignedOut} onSignOut={signOut} />} />
                <Route path="/r/settings" element={<SettingsScreen account={account} onSignOut={signOut} />} />
                <Route path="/r/help" element={<SupportScreen onSignedOut={onSignedOut} />} />
                <Route path="/r/better" element={<BetterScreen onSignedOut={onSignedOut} />} />
                <Route path="/r/ask" element={<AskScreen onSignedOut={onSignedOut} />} />
                <Route path="/r/chat" element={<ChatScreen onSignedOut={onSignedOut} />} />
                <Route path="/r/ads" element={<AdsScreen onSignedOut={onSignedOut} />} />
                <Route path="*" element={<Navigate to="/r" replace />} />
              </Routes>
              <CartSpace path={path} />
            </div>
          </main>
          <CartBar path={path} />
          <nav className="sticky bottom-0 z-30 grid grid-cols-5 border-t border-[var(--border)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)]">
            {TABS.map(({ to, label, icon: Icon, end, center }) => (
              <NavLink key={to} to={to} end={end}
                className={({ isActive }) => `flex min-h-[60px] flex-col items-center justify-center gap-1 text-[11px] font-bold ${isActive ? 'text-[var(--accent-text)]' : 'text-[var(--text-3)]'}`}>
                {({ isActive }) => center ? (
                  <>
                    <span className={`-mt-6 grid h-[52px] w-[52px] place-items-center rounded-full border-4 border-[var(--surface)] text-white shadow-[0_8px_18px_-4px_var(--accent)] ${isActive ? 'bg-[var(--accent-hover)]' : 'bg-[var(--accent)]'}`}><Icon width={22} height={22} /></span>
                    <span className={isActive ? 'text-[var(--accent-text)]' : 'text-[var(--text-2)]'}>{t(label)}</span>
                  </>
                ) : (<><span className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${isActive ? 'bg-[var(--accent-soft)]' : ''}`}><Icon /></span>{t(label)}</>)}
              </NavLink>
            ))}
          </nav>
        </div>
      </CatalogProvider>
    </CartProvider>
  );
}
