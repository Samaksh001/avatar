import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { inr, displayDate, isoToTimeAgo } from '../utils/format';
import { api, type Account, type CatItem, type Order, type Promo, type Scheme } from './api';
import { useCart } from './cart';
import { IconSettings } from '../components/ui/Icons';
import { CatalogError, ProductStrip, itemPicture, useCatalog, useOpenFamily } from './kit';
import { CounterBar } from './counter';
import { NoticeBell } from './notices';
import { CreditNote, ErrorCard, LetterTile, money, SafeImg, useLoad, type SignedOutFn } from './shared';
import { LangSwitch, useLang, useT } from './lang';
import { progressWords } from './progressWords';
import { useElectrical } from '../app/company';

export function MeterCard({ account }: { account: Account | null }) {
  const nav = useNavigate();
  const { t, line } = useLang();
  if (!account) return <div className="h-[168px] animate-pulse rounded-[var(--r-xl)] bg-[var(--surface-3)]" />;
  const owes = account.balance > 0.5;
  const limit = account.creditLimit || 0;
  const used = limit ? Math.min(100, Math.max(0, (account.balance / limit) * 100)) : 0;
  return (
    <div className="overflow-hidden rounded-[var(--r-xl)] bg-[var(--ink-card)] p-4 text-white">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[12px] font-bold uppercase tracking-[0.1em] text-white/70">{t(owes ? 'You owe' : account.balance < -0.5 ? 'In your favour' : 'All clear')}</div>
          <div className="r-num mt-1 text-[34px] font-extrabold leading-none">{inr(Math.abs(account.balance))}</div>
        </div>
        {account.creditLimit != null && (
          <div className="text-right">
            <div className="text-[12px] text-white/70">{t('Credit left')}</div>
            <div className={`r-num text-[18px] font-bold ${account.availableCredit ? 'text-[#7fe0ae]' : 'text-[#ff8a80]'}`}>{inr(account.availableCredit || 0)}</div>
            <CreditNote n={account.notBilled?.count} />
          </div>
        )}
      </div>
      {limit > 0 && (
        <div className="mt-3">
          <div className="h-2 overflow-hidden rounded-full bg-white/15"><div className={`h-full rounded-full ${used >= 100 ? 'bg-[#ff4136]' : used > 80 ? 'bg-[#f0b04f]' : 'bg-[#7fe0ae]'}`} style={{ width: `${used}%` }} /></div>
          <div className="mt-1 flex justify-between text-[12px] text-white/70"><span>{t('{p}% of {limit} used', { p: Math.round(used), limit: inr(limit) })}</span><span>{account.lastBillDate ? t('Last bill {d}', { d: displayDate(account.lastBillDate) }) : ''}</span></div>
        </div>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => nav('/r/account?tab=promise')} className="r-press h-11 rounded-full bg-[var(--accent)] text-[13.5px] font-bold">{t('Pay / promise')}</button>
        <button type="button" onClick={() => nav('/r/account?tab=statement')} className="r-press h-11 rounded-full bg-white/10 text-[13.5px] font-semibold">{t('Statement')}</button>
      </div>
      <div className="mt-2 text-[12px] text-white/70">{t('Updated {t}', { t: line(isoToTimeAgo(account.asOf)) })}</div>
    </div>
  );
}

function greet() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }

function Band({ account }: { account: Account | null }) {
  const nav = useNavigate();
  const t = useT();
  const owes = (account?.balance || 0) > 0.5;
  return (
    <div className="r-band -mx-3 -mt-3 px-4 pb-12 pt-4">
      <div className="relative z-10 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-white/90">{t(greet())}</div>
          <div className="r-h break-words text-[22px] leading-tight">{account?.shop?.replace(/^\d+\s+/, '') || 'Avatar'}</div>
        </div>
        <LangSwitch light />
        <div className="rounded-full bg-white/15 text-white [&_button]:text-white"><NoticeBell /></div>
        <Link to="/r/settings" aria-label={t('Settings')} className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/15 text-white after:absolute after:-inset-1 after:rounded-full after:content-['']"><IconSettings /></Link>
      </div>
      <div className="relative z-10 mt-3"><CounterBar /></div>
      {account && (
        <button type="button" onClick={() => nav(owes ? '/r/account?tab=promise' : '/r/account')} className="r-press relative z-10 mt-3 flex w-full items-center gap-3 rounded-2xl bg-black/15 px-3.5 py-2.5 text-left backdrop-blur-sm">
          <span className="min-w-0 flex-1">
            <span className="block text-[12px] font-semibold uppercase tracking-wide text-white/90">{t(owes ? 'You owe' : 'Account')}</span>
            <span className="r-num block text-[17px] font-extrabold">{owes ? inr(account.balance) : t('All clear')}</span>
          </span>
          {account.creditLimit != null && (
            <span className="text-right">
              <span className="block text-[12px] font-semibold uppercase tracking-wide text-white/90">{t('Credit left')}</span>
              <span className="r-num block text-[17px] font-extrabold">{inr(account.availableCredit || 0)}</span>
              <CreditNote n={account.notBilled?.count} />
            </span>
          )}
          <span className="rounded-full bg-white px-3 py-1.5 text-[12.5px] font-bold text-[var(--accent-text)]">{t(owes ? 'Pay' : 'Open')}</span>
        </button>
      )}
    </div>
  );
}

function Hero({ rows }: { rows: Promo[] }) {
  const nav = useNavigate();
  const t = useT();
  const openFam = useOpenFamily();
  const { famBySlug } = useCatalog();
  const box = React.useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  React.useEffect(() => {
    if (rows.length < 2) return;
    const t = window.setInterval(() => {
      const el = box.current; if (!el) return;
      const next = (Math.round(el.scrollLeft / el.clientWidth) + 1) % rows.length;
      el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
    }, 4500);
    return () => window.clearInterval(t);
  }, [rows.length]);
  if (!rows.length) return null;
  return (
    <section>
      <div ref={box} onScroll={(e) => setAt(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}
        className="-mx-3 flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {rows.map((p) => {
          const img = p.image || (p.family ? famBySlug.get(p.family)?.image : null);
          return (
            <div key={p.id} className="w-full shrink-0 snap-center px-3">
              <button type="button" onClick={() => (p.family ? openFam(p.family) : p.item ? nav(`/r/products?q=${encodeURIComponent(p.item)}`) : p.link ? nav(p.link) : undefined)}
                className="r-press relative flex h-[168px] w-full overflow-hidden rounded-[22px] bg-[linear-gradient(135deg,#2b1f3a_0%,#3f2a6b_100%)] text-left text-white">
                <div className="z-10 flex w-[56%] flex-col justify-between p-4">
                  <span className="w-fit rounded-full bg-white/15 px-2.5 py-0.5 text-[12px] font-extrabold uppercase tracking-[0.08em] text-white">{t(p.kind === 'offer' ? 'Offer' : p.kind === 'news' ? 'New' : 'Featured')}</span>
                  <span className="r-h break-words text-[21px] leading-[1.1]">{p.title}</span>
                  <span className="text-[12.5px] font-semibold text-[#e2cdea]">{t('See prices →')}</span>
                </div>
                <div className="absolute bottom-0 right-0 top-0 w-[50%]">
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_55%_50%,rgba(255,255,255,.22),rgba(255,255,255,0)_62%)]" />
                  <SafeImg src={img} alt="" className="relative h-full w-full object-contain p-3 drop-shadow-[0_10px_18px_rgba(0,0,0,.35)]" />
                </div>
              </button>
            </div>
          );
        })}
      </div>
      {rows.length > 1 && <div className="mt-2 flex justify-center gap-1.5">{rows.map((p, i) => <span key={p.id} className={`h-1.5 rounded-full transition-all ${i === at ? 'w-5 bg-[var(--accent)]' : 'w-1.5 bg-[var(--border)]'}`} />)}</div>}
    </section>
  );
}

function Categories() {
  const { learn, cat } = useCatalog();
  const nav = useNavigate();
  const t = useT();
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const i of cat?.items || []) if (i.s && i.f) m.set(i.f, (m.get(i.f) || 0) + 1); return m; }, [cat]);
  const fams = (learn?.families || []).filter((f) => counts.has(f.slug));
  if (!fams.length) return null;
  return (
    <section>
      <Head title={t('Shop by category')} action={t('See all')} onAction={() => nav('/r/products')} />
      <div className="-mx-3 grid grid-flow-col grid-rows-2 gap-x-2.5 gap-y-3 overflow-x-auto px-3 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{ gridAutoColumns: '84px' }}>
        {fams.map((f, i) => (
          <button key={f.slug} type="button" onClick={() => nav(`/r/products?fam=${f.slug}`)} className="r-press flex flex-col items-center gap-1.5 text-center">
            <span className={`r-bulb grid h-[84px] w-[84px] place-items-center overflow-hidden rounded-[20px]`}><SafeImg src={f.image} alt="" loading="lazy" className="h-full w-full object-contain p-2 mix-blend-multiply" fallback={<LetterTile name={f.name} className="text-[22px]" />} /></span>
            <span className="break-words text-[12px] font-semibold leading-tight text-[var(--text-2)]">{f.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Head({ title, sub, action, onAction }: { title: string; sub?: string; action?: string; onAction?: () => void }) {
  return (
    <div className="mb-2.5 flex items-end justify-between gap-3">
      <div><h2 className="r-h text-[19px] leading-tight">{title}</h2>{sub && <div className="text-[12.5px] text-[var(--text-3)]">{sub}</div>}</div>
      {action && <button type="button" onClick={onAction} className="relative inline-flex min-h-10 shrink-0 items-center rounded-full bg-[var(--accent-soft)] px-4 text-[13px] font-bold text-[var(--accent-text)] after:absolute after:inset-x-0 after:-inset-y-0.5 after:content-['']">{action}</button>}
    </div>
  );
}

function OrderAgain() {
  const { cat, byName, famBySlug } = useCatalog();
  const cart = useCart();
  const usual = useMemo(() => (cat?.usual || []).map((u) => ({ item: byName.get(u.n), q: u.q, p: u.p }))
    .filter((x) => x.item && x.item.s && (x.p || 0) >= 10 && itemPicture(x.item, x.item.f ? famBySlug.get(x.item.f) : undefined)) as { item: CatItem; q: number; p: number }[], [cat, byName, famBySlug]);
  const [added, setAdded] = useState(false);
  const t = useT();
  if (!usual.length) return null;
  function addAll() {
    for (const u of usual) if (!cart.qtyOf(u.item.n)) cart.set({ name: u.item.n, unit: u.item.u, rate: u.p || 0 }, Math.max(1, Math.round(u.q || 1)));
    setAdded(true);
  }
  return (
    <section>
      <Head title={t('Order again')} sub={t('What you buy most, at your price')} action={added ? t('Added ✓') : t('Add all {n}', { n: usual.length })} onAction={addAll} />
      <ProductStrip items={usual.slice(0, 14).map((u) => u.item)} clean />
    </section>
  );
}

function NewForYou({ onSignedOut }: { onSignedOut: SignedOutFn }) {
  const { data } = useLoad(() => api.avatar(), [], onSignedOut);
  const { cat } = useCatalog();
  const picks = useMemo(() => {
    const missing = new Set((data?.range.categories || []).filter((c) => !c.buys).map((c) => c.category));
    if (!missing.size) return [] as CatItem[];
    const seen = new Set<string>(); const out: CatItem[] = [];
    for (const i of cat?.items || []) {
      if (!i.s || !missing.has(i.c) || seen.has(i.c) || !(i.p || i.f)) continue;
      seen.add(i.c); out.push(i);
      if (out.length >= 10) break;
    }
    return out;
  }, [data, cat]);
  const t = useT();
  if (!picks.length) return null;
  return (
    <section>
      <Head title={t('New for your shop')} sub={t("Avatar lines you don't keep yet")} />
      <ProductStrip items={picks} clean />
    </section>
  );
}

function OnTheWay({ order }: { order: Order }) {
  const nav = useNavigate();
  const steps = ['Under review', 'Confirmed', 'Dispatched', 'Delivered'];
  const at = Math.max(0, steps.indexOf(order.stage));
  const t = useT();
  const d = order.dispatch;
  const word = order.hold ? (order.hold.amount > 0 ? t('On payment hold — please pay {a}', { a: inr(order.hold.amount) }) : t('On payment hold')) : t(d?.status === 'Delivery Issue' ? 'Delivery held up, Avatar is on it'
    : d && d.sentQty > 0 && d.leftQty > 0 && at === 2 ? 'Part of it on the way'
    : progressWords(order.progress, t) && at >= 1 ? progressWords(order.progress, t)
    : ['Avatar is checking it', 'Confirmed, being packed', 'On the way to you', 'Delivered'][at]);
  return (
    <button type="button" onClick={() => nav('/r/orders?tab=orders')} className="r-press r-card flex w-full items-center gap-3 p-3.5 text-left">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[20px]" aria-hidden>{at >= 2 ? '🚚' : '📦'}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2"><span className="text-[14px] font-bold">{word}</span><span className="r-num text-[14px] font-bold">{money(order.total)}{order.plusGst ? ' + GST' : ''}</span></span>
        <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[var(--surface-3)]"><span className="block h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${((at + 1) / steps.length) * 100}%` }} /></span>
        <span className="mt-1 block text-[12px] text-[var(--text-3)]">{t('Order {n}', { n: order.number })}{d?.toCome ? ` · ${t('still to come')}: ${d.toCome}` : ''}</span>
      </span>
    </button>
  );
}

function Coupons({ rows }: { rows: Scheme[] }) {
  const t = useT();
  if (!rows.length) return null;
  return (
    <section>
      <Head title={t('Schemes for you')} />
      <div className="r-scroll-x">
        {rows.map((s) => (
          <div key={s.id} className="relative flex w-[260px] overflow-hidden rounded-[18px] bg-[linear-gradient(135deg,#f6effa,#e8d9ef)] text-[#3f2a6b]">
            <div className="flex-1 p-3.5">
              <div className="text-[12px] font-extrabold uppercase tracking-[0.08em] opacity-80">{t('Scheme')}</div>
              <div className="r-h mt-0.5 break-words text-[16px] leading-tight">{s.name}</div>
              <div className="mt-1 line-clamp-2 text-[12.5px] opacity-90">{s.on}{s.target ? ` · ${t('target {n}', { n: s.target })}` : ''}</div>
              <div className="mt-1.5 text-[12px] font-semibold opacity-80">{t('Till {d}', { d: displayDate(String(s.to).replace(/-/g, '')) })}</div>
            </div>
            {s.gift && <div className="flex w-[88px] flex-col items-center justify-center border-l-2 border-dashed border-[#3f2a6b]/25 px-2 text-center"><span className="text-[22px]" aria-hidden>🎁</span><span className="mt-1 line-clamp-3 text-[12px] font-bold leading-tight">{s.gift}</span></div>}
            <span className="absolute -left-2 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-[var(--bg)]" /><span className="absolute -right-2 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-[var(--bg)]" />
          </div>
        ))}
      </div>
    </section>
  );
}

const ICONS: Record<string, React.ReactNode> = {
  chat: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12zM8.5 11h.01M12 11h.01M15.5 11h.01" />,
  boards: <><path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>,
  help: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" />,
  learn: <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z" />,
  scan: <path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M4 12h16" />,
};
const LOYALTY = 'loyalty';
function useOpenLoyalty() {
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: false, error: '' });
  React.useEffect(() => {
    const reset = () => setState({ busy: false, error: '' });
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);
  const open = async () => {
    if (state.busy) return;
    setState({ busy: true, error: '' });
    try {
      const { url } = await api.scanSso();
      // Without a web address the loyalty app opens only on the computer it runs on.
      const here = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname) && /^http:\/\/localhost:/.test(url);
      if (!here && !/^https:\/\//.test(url)) throw new Error('Loyalty is not set up yet.');
      window.location.assign(url);
    } catch (e) {
      setState({ busy: false, error: e instanceof Error ? e.message : 'Could not open Loyalty. Try again.' });
    }
  };
  return { ...state, open };
}
type Loyalty = ReturnType<typeof useOpenLoyalty>;
function LoyaltyCard({ loyalty }: { loyalty: Loyalty }) {
  const { busy, error, open } = loyalty;
  const { t, line } = useLang();
  return (
    <div>
      <button type="button" onClick={() => void open()} disabled={busy} aria-busy={busy} className="r-press flex w-full items-center gap-3 rounded-[20px] bg-[var(--accent)] p-4 text-left text-white shadow-[0_14px_28px_-14px_var(--accent)] disabled:opacity-80">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-white/15">
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICONS.scan}</svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[16px] font-extrabold leading-tight">{t('Loyalty / Points')}</span>
          <span className="block text-[13px] leading-snug text-white/90">{t('Scan & earn · Wallet · Warranty check')}</span>
        </span>
        <span className="text-[13px] font-bold">{t(busy ? 'Opening…' : 'Open →')}</span>
      </button>
      {error && <p role="alert" className="mt-1.5 px-1 text-[13px] font-semibold text-[var(--warn)]">{line(error)}</p>}
    </div>
  );
}
function QuickActions({ loyalty }: { loyalty: Loyalty }) {
  const nav = useNavigate();
  const t = useT();
  const electrical = useElectrical();
  const row = React.useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const check = React.useCallback(() => { const el = row.current; if (el) setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 4); }, []);
  React.useEffect(() => { check(); window.addEventListener('resize', check); return () => window.removeEventListener('resize', check); }, [check]);
  const items = [
    { to: LOYALTY, label: 'Points', sub: loyalty.busy ? 'Opening…' : 'earn points', icon: 'scan' },
    { to: '/r/chat', label: 'Chat', sub: 'with us', icon: 'chat' }, { to: '/r/help', label: 'Complaint', sub: '& warranty', icon: 'help' },
    { to: '/r/ads', label: 'Boards', sub: 'for shop', icon: 'boards' }, ...(electrical ? [{ to: '/r/learn', label: 'Learn', sub: 'products', icon: 'learn' }] : []),
  ];
  const go = (to: string) => (to === LOYALTY ? void loyalty.open() : nav(to));
  return (
    <section aria-label={t('Quick actions')} className="relative z-10 -mt-9 rounded-[22px] bg-[var(--surface)] p-1.5 shadow-[0_14px_30px_-16px_rgba(63,42,107,.55),0_0_0_1px_var(--border)]">
      <div ref={row} onScroll={check} className="flex snap-x gap-1 overflow-x-auto rounded-[18px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((x) => {
          const busy = x.to === LOYALTY && loyalty.busy;
          return (
            <button key={x.to} type="button" onClick={() => go(x.to)} disabled={busy} aria-busy={busy}
              className="r-press flex w-[calc((100%_-_12px)/4.5)] shrink-0 snap-start flex-col items-center gap-1 rounded-2xl px-0 pb-2 pt-2.5 active:bg-[var(--surface-3)] disabled:opacity-80 min-[430px]:w-auto min-[430px]:flex-1">
              <span className={`grid h-11 w-11 place-items-center rounded-[14px] ${x.icon === 'scan' ? 'bg-[var(--accent)] text-white shadow-[0_8px_16px_-8px_var(--accent)]' : 'bg-[var(--accent-soft)] text-[var(--accent)]'}`}>
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICONS[x.icon]}</svg>
              </span>
              <span className="mt-0.5 whitespace-nowrap text-[13px] font-bold leading-tight text-[var(--text)]">{t(x.label)}</span>
              <span className="whitespace-nowrap text-center text-[12px] leading-tight text-[var(--text-3)]">{t(x.sub)}</span>
            </button>
          );
        })}
      </div>
      {more && <span aria-hidden className="pointer-events-none absolute bottom-1.5 right-1.5 top-1.5 w-6 rounded-r-[18px] bg-gradient-to-l from-[var(--surface)] to-transparent" />}
    </section>
  );
}

export function HomeScreen({ account, onSignedOut, accountError = '', onRetryAccount }: { account: Account | null; onSignedOut: SignedOutFn; accountError?: string; onRetryAccount?: () => void }) {
  const home = useLoad(() => api.home(), [], onSignedOut);
  const { data } = home;
  const promos = useLoad(() => api.promos(), [], onSignedOut);
  const catalog = useCatalog();
  const loyalty = useOpenLoyalty();
  const t = useT();
  const acc = data?.account || account;
  const latest = data?.openOrders?.[0];
  const failed = !!home.error || (!!accountError && !acc);
  const retry = () => {
    home.reload();
    if (promos.error) promos.reload();
    if (accountError) onRetryAccount?.();
    if (catalog.loadError) catalog.retryLoad();
  };
  return (
    <div className="r-rise space-y-6 pb-6">
      <div><Band account={acc} /><QuickActions loyalty={loyalty} /></div>
      {failed
        ? <ErrorCard title={t(acc ? 'Could not load your orders and schemes' : 'Could not load your account')} detail={home.error || accountError} onRetry={retry} busy={home.loading} />
        : <CatalogError />}
      <LoyaltyCard loyalty={loyalty} />
      <Link to="/r/better" className="r-press flex items-center gap-3 rounded-[18px] border border-[var(--border)] bg-[var(--surface)] p-3.5">
        <span className="flex-1 text-[13px] leading-snug"><b>{t('Seen something cheaper or better?')}</b><span className="block text-[12.5px] text-[var(--text-3)]">{t('Show us the bill or the product. We match the price or fix it.')}</span></span>
        <span className="text-[var(--accent)]">→</span>
      </Link>
      {latest && <OnTheWay order={latest} />}
      {data && data.shortages.count > 0 && (
        <Link to="/r/orders?tab=short" className="r-press flex items-center gap-3 rounded-[18px] bg-[var(--warn-bg)] p-3.5">
          <span className="r-num text-[22px] font-extrabold text-[var(--warn)]">{data.shortages.count}</span>
          <span className="flex-1 text-[13px] leading-snug"><b>{t('items still coming')}</b> ({inr(data.shortages.value)}) {t('from bills that went out short')}</span>
          <span className="text-[var(--warn)]">→</span>
        </Link>
      )}
      <Hero rows={promos.data?.rows || []} />
      <Categories />
      <OrderAgain />
      <Coupons rows={data?.schemes || []} />
      <NewForYou onSignedOut={onSignedOut} />
    </div>
  );
}
