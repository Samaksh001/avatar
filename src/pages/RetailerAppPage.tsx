import { indiaYmd } from '../utils/indiaDate';
import React, { useEffect, useMemo, useState } from 'react';
import { AppMark } from '../components/brand/AppMark';
import { ShopChatPanel } from '../components/shopChat/ShopChatPanel';
import { CompetitorReportsPanel } from './CompetitorReportsPanel';
import { Link, useSearchParams } from 'react-router-dom';
import { getAdapter } from '../config/dataSource';
import { isoToTimeAgo } from '../utils/format';
import { useApp } from '../app/store';
import { brandText, ownBrand, saveCompany, useCompany, useHasOwnBrand } from '../app/company';
import { companyRepo } from '../services';
import { useAuth } from '../app/useAuth';
import { NotFoundShops } from './retailerApp/NotFoundShops';

interface Shop {
  id: number; login: string; firm: string; company: string; shop: string; active: boolean;
  createdAt: string; lastLoginAt: string | null; lastSeenAt: string | null; client: string | null; hasApp: boolean; appSince: string | null;
  daysActive30: number; hits30: number; areas30: Record<string, number>; ordersPlaced30: number; complaints30: number; activeToday: boolean;
  town: string; district: string; salesman: string; outstanding: number | null; lastBill: string; yearSales: number; mobile: string; profileAt: string | null; ownerName: string;
}
interface NoLoginRow { firm: string; company: string; shop: string; town: string; district: string; salesman: string; lastBill: string; yearSales: number; outstanding: number; mobile: string }
interface Audience {
  totals: { logins: number; active: number; withApp: number; usedToday: number; used7: number; ordersPlaced30: number; noLogin?: number; noLoginDays?: number };
  rows: Shop[]; noLogin?: NoLoginRow[]; stale?: boolean; builtAt?: string; booksLoading?: string[];
}
interface Broadcast { id: number; title: string; body: string; link: string | null; audience: string; reach: number; created_by: string | null; created_at: string }
interface PromoRow { id: number; firm: string | null; kind: string; title: string; body: string | null; family: string | null; item_name: string | null; image: string | null; link: string | null; sort: number; active: number; starts_on: string | null; ends_on: string | null }
interface Family { slug: string; name: string; image: string | null; line: string }
interface Insights { profiles: { accountId: number; profile: Record<string, any>; consentAt: string | null; updatedAt: string }[]; searches: { top: SearchRow[]; notFound: SearchRow[] } }
interface SearchRow { query: string; times: number; shops: number; minResults: number; last: string }

const api = () => getAdapter();
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const shopName = (s: string) => s.replace(/^\d+\s+/, '');
const PAGES = [
  { to: '/r', label: 'Home' }, { to: '/r/products', label: 'Shop (products & prices)' }, { to: '/r/orders', label: 'Orders' },
  { to: '/r/ask', label: 'Ask Avatar' }, { to: '/r/account', label: 'Account' }, { to: '/r/account?tab=promise', label: 'Pay / promise' },
  { to: '/r/profile', label: 'My shop details' }, { to: '/r/help', label: 'Complaints & warranty' }, { to: '/r/learn', label: 'Learn' },
];
const AREA_LABEL: Record<string, string> = { home: 'Home', products: 'Shop', order: 'Shop', orders: 'Orders', account: 'Account', avatar: 'Shop', learn: 'Learn', help: 'Complaints', profile: 'Shop details', assistant: 'Ask AI', 'order placed': 'Orders placed', 'complaint sent': 'Complaints sent', notifications: 'Messages' };
const TEMPLATES = [
  { label: 'New arrival', title: 'New from Avatar', body: 'Just in: see the new range and your price in the app.', link: '/r/products' },
  { label: 'Scheme', title: 'Scheme running now', body: 'Order this week and get the scheme benefit. Details in the app.', link: '/r' },
  { label: 'Payment', title: 'A gentle reminder', body: 'Please check your balance in the app and tell us when you will pay.', link: '/r/account?tab=promise' },
  { label: 'Festival', title: 'Festival stock is here', body: 'Lights, decor and fans for the season. Order early from the app.', link: '/r/products' },
];
const newPassword = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; return Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => a[n % a.length]).join(''); };

function Stat({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0 px-5 py-4">
      <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--text-4)]">{label}</div>
      <div className="mt-1 font-[family-name:var(--f-display)] text-[28px] font-bold leading-none tabular-nums text-[var(--text)]">{value}</div>
      {sub && <div className="mt-1 break-words text-xs text-[var(--text-4)]">{sub}</div>}
    </div>
  );
}
function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; n?: number }[] }) {
  return (
    <div className="inline-flex flex-wrap gap-0.5 rounded-lg bg-[var(--surface-3)] p-0.5">
      {options.map((o) => (
        <button key={o.id} type="button" onClick={() => onChange(o.id)} aria-pressed={o.id === value}
          className={`rounded-md px-3 py-1 text-[13px] font-medium transition-colors ${o.id === value ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`}>
          {o.label}{o.n != null && <span className="ml-1.5 text-xs tabular-nums text-[var(--text-4)]">{o.n}</span>}
        </button>
      ))}
    </div>
  );
}
function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { id: T; label: string; n?: number }[] }) {
  return (
    <div className="flex gap-1 overflow-x-auto border-b border-[var(--border)]" role="tablist">
      {options.map((o) => (
        <button key={o.id} type="button" role="tab" aria-selected={o.id === value} onClick={() => onChange(o.id)}
          className={`-mb-px whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-sm font-semibold transition-colors ${o.id === value ? 'border-[var(--accent)] text-[var(--text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text)]'}`}>
          {o.label}{o.n != null && <span className="ml-1.5 text-xs font-normal tabular-nums text-[var(--text-4)]">{o.n}</span>}
        </button>
      ))}
    </div>
  );
}
function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { v: string; n: number }[] }) {
  return (
    <label className="block min-w-0">
      <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-4)]">{label}</span>
      <select className="input mt-1 w-full" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {options.map((o) => <option key={o.v} value={o.v}>{o.v} ({o.n})</option>)}
      </select>
    </label>
  );
}
const facet = (rows: Shop[], key: keyof Shop) => {
  const m = new Map<string, number>();
  for (const r of rows) { const v = String(r[key] || ''); if (v) m.set(v, (m.get(v) || 0) + 1); }
  return [...m.entries()].map(([v, n]) => ({ v, n })).sort((a, b) => b.n - a.n || a.v.localeCompare(b.v));
};
function appBadge(s: Shop) {
  if (s.hasApp) return <span className="rounded-full bg-[var(--ok-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--ok)]">App</span>;
  if (s.lastSeenAt) return <span className="rounded-full bg-[var(--surface-3)] px-2 py-0.5 text-xs font-semibold text-[var(--text-3)]">Browser</span>;
  return <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--warn)]">Never opened</span>;
}

type Who = 'all' | 'app' | 'browser' | 'never' | 'active7' | 'quiet30' | 'owes';
interface Filters { who: Who; company: string; district: string; town: string; salesman: string }
const EMPTY: Filters = { who: 'all', company: '', district: '', town: '', salesman: '' };
const DAY = 86_400_000;
function matches(s: Shop, f: Filters) {
  if (!s.active) return false;
  if (f.company && s.company !== f.company) return false;
  if (f.district && s.district !== f.district) return false;
  if (f.town && s.town !== f.town) return false;
  if (f.salesman && s.salesman !== f.salesman) return false;
  const seen = s.lastSeenAt ? Date.parse(s.lastSeenAt) : 0;
  switch (f.who) {
    case 'app': return s.hasApp;
    case 'browser': return !s.hasApp && !!seen;
    case 'never': return !seen;
    case 'active7': return !!seen && Date.now() - seen < 7 * DAY;
    case 'quiet30': return !seen || Date.now() - seen > 30 * DAY;
    case 'owes': return (s.outstanding ?? 0) > 0.5;
    default: return true;
  }
}
const WHO: { id: Who; label: string }[] = [
  { id: 'all', label: 'Everyone' }, { id: 'app', label: 'Has the app' }, { id: 'browser', label: 'Browser only' }, { id: 'never', label: 'Never opened' },
  { id: 'active7', label: 'Used this week' }, { id: 'quiet30', label: 'Quiet 30 days' }, { id: 'owes', label: 'Owes money' },
];
function describe(f: Filters, picked: Shop[]) {
  if (picked.length) return picked.length === 1 ? shopName(picked[0].shop) : `${picked.length} chosen shops`;
  const parts = [f.company, f.district, f.town, f.salesman && `${f.salesman}'s shops`, f.who !== 'all' && WHO.find((w) => w.id === f.who)?.label].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Every shop';
}

function PhonePreview({ title, body }: { title: string; body: string }) {
  const now = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return (
    <div className="mx-auto w-[236px] rounded-[32px] border-[8px] border-[#17171a] bg-[linear-gradient(160deg,#2b2b33,#101014)] p-2.5 pb-10 shadow-[var(--sh-3)]">
      <div className="mb-4 mt-1 text-center font-[family-name:var(--f-display)] text-[34px] font-semibold leading-none text-white/90">{now.replace(/\s?[ap]m/i, '')}</div>
      <div className="rounded-[18px] bg-white/90 p-3 text-[#17171a] backdrop-blur">
        <div className="flex items-center gap-2 text-[11px] text-[#6b6970]">
          <AppMark className="h-5 w-5 rounded-[5px] text-[11px]" />
          {brandText('Avatar Retailer')} · now
        </div>
        <div className="mt-1.5 text-[14px] font-bold leading-snug">{title || 'Your title'}</div>
        <div className="text-[13px] leading-snug text-[#403f45]">{body || 'Your message shows here.'}</div>
      </div>
    </div>
  );
}

type PickKind = 'town' | 'district' | 'salesman' | 'company';
const PICK_TABS: { id: PickKind | 'shop'; label: string }[] = [
  { id: 'town', label: 'Towns' }, { id: 'district', label: 'Districts' }, { id: 'salesman', label: 'Salesmen' }, { id: 'company', label: 'Companies' }, { id: 'shop', label: 'Single shops' },
];
const PICK_WORD: Record<PickKind, string> = { town: 'town', district: 'district', salesman: 'salesman', company: 'company' };

function MessageShops({ shops, preset, onSent }: { shops: Shop[]; preset: Shop | null; onSent: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [link, setLink] = useState('/r');
  const [groups, setGroups] = useState<Record<PickKind, string[]>>({ town: [], district: [], salesman: [], company: [] });
  const [picked, setPicked] = useState<Shop[]>([]);
  const [left, setLeft] = useState<Set<number>>(new Set());
  const [only, setOnly] = useState<Who>('all');
  const [tab, setTab] = useState<PickKind | 'shop'>('town');
  const [q, setQ] = useState('');
  const [showList, setShowList] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [history, setHistory] = useState<Broadcast[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => { api().get<{ rows: Broadcast[] }>('/retailer-broadcasts').then((r) => setHistory(r.rows || [])).catch(() => {}); }, [tick]);
  useEffect(() => { if (preset) { setPicked([preset]); setGroups({ town: [], district: [], salesman: [], company: [] }); } }, [preset]);

  const active = useMemo(() => shops.filter((s) => s.active), [shops]);
  const anyChosen = picked.length > 0 || Object.values(groups).some((g) => g.length > 0);
  const inChoice = (s: Shop) => !anyChosen || picked.some((p) => p.id === s.id)
    || groups.town.includes(s.town) || groups.district.includes(s.district) || groups.salesman.includes(s.salesman) || groups.company.includes(s.company);
  const audience = useMemo(() => active.filter((s) => inChoice(s) && matches(s, { ...EMPTY, who: only }) && !left.has(s.id)),
    [active, groups, picked, only, left]); // eslint-disable-line react-hooks/exhaustive-deps
  const withApp = audience.filter((s) => s.hasApp).length;
  const toggle = (k: PickKind, v: string) => setGroups((g) => ({ ...g, [k]: g[k].includes(v) ? g[k].filter((x) => x !== v) : [...g[k], v] }));
  const key: Record<PickKind, keyof Shop> = { town: 'town', district: 'district', salesman: 'salesman', company: 'company' };
  const query = q.trim().toLowerCase();
  const options = tab === 'shop' ? [] : facet(active, key[tab]).filter((o) => !query || o.v.toLowerCase().includes(query));
  const shopHits = tab === 'shop' && query.length >= 2 ? active.filter((s) => `${s.shop} ${s.login} ${s.town} ${s.salesman}`.toLowerCase().includes(query)).slice(0, 30) : [];
  const reset = () => { setGroups({ town: [], district: [], salesman: [], company: [] }); setPicked([]); setLeft(new Set()); setOnly('all'); };
  const tokens = [
    ...(['town', 'district', 'salesman', 'company'] as PickKind[]).flatMap((k) => groups[k].map((v) => ({ id: `${k}:${v}`, label: v, sub: `${PICK_WORD[k]} · ${active.filter((s) => s[key[k]] === v).length}`, remove: () => toggle(k, v) }))),
    ...picked.map((s) => ({ id: `shop:${s.id}`, label: shopName(s.shop), sub: s.town || 'shop', remove: () => setPicked((p) => p.filter((x) => x.id !== s.id)) })),
  ];
  const label = (() => {
    const bits = tokens.map((t) => t.label);
    const base = bits.length ? (bits.length > 3 ? `${bits.slice(0, 3).join(', ')} +${bits.length - 3}` : bits.join(', ')) : 'Every shop';
    return only !== 'all' ? `${base} · ${WHO.find((w) => w.id === only)?.label}` : base;
  })();

  async function send() {
    if (!title.trim() || !body.trim()) { setNote('Write a title and a message.'); return; }
    if (!audience.length) { setNote('No shop is chosen.'); return; }
    if (!confirm(`Send "${title.trim()}" to ${audience.length} shop${audience.length === 1 ? '' : 's'} (${label})?`)) return;
    setBusy(true); setNote('');
    try {
      const everyone = !anyChosen && only === 'all' && left.size === 0;
      const out = await api().post<{ ok: boolean; sent?: number; error?: string }>('/retailer-notifications', {
        title, body, link, audienceLabel: `${label} — ${audience.length} shop${audience.length === 1 ? '' : 's'}`,
        ...(everyone ? {} : { accountIds: audience.map((s) => s.id) }),
      });
      if (!out.ok) { setNote(out.error || 'Could not send.'); return; }
      setNote(`Sent to ${out.sent} shop${out.sent === 1 ? '' : 's'}. Phones with the app get it within about a minute.`);
      setTitle(''); setBody(''); reset(); setTick((t) => t + 1); onSent();
    } catch (e: any) { setNote(e?.message || 'Could not send.'); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <section className="card space-y-4 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--text)]">Message</h2>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATES.map((x) => ({ ...x, title: brandText(x.title), body: brandText(x.body) })).map((t) => (
                  <button key={t.label} type="button" onClick={() => { setTitle(t.title); setBody(t.body); setLink(t.link); }}
                    className="rounded-full border border-[var(--border)] px-3 py-1 text-xs font-semibold text-[var(--text-3)] hover:border-[var(--accent)] hover:text-[var(--accent-text)]">{t.label}</button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="flex justify-between text-xs font-semibold text-[var(--text-3)]"><span>Title</span><span className="tabular-nums text-[var(--text-4)]">{title.length}/80</span></span>
              <input className="input mt-1 w-full text-base" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`New from ${ownBrand()}`} />
            </label>
            <label className="block">
              <span className="flex justify-between text-xs font-semibold text-[var(--text-3)]"><span>Message</span><span className="tabular-nums text-[var(--text-4)]">{body.length}/500</span></span>
              <textarea className="input mt-1 w-full" rows={3} maxLength={500} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Rapido Deco fans are back. Order today from the app." />
            </label>
            <label className="block max-w-sm">
              <span className="text-xs font-semibold text-[var(--text-3)]">Tapping it opens</span>
              <select className="input mt-1 w-full" value={link} onChange={(e) => setLink(e.target.value)}>{PAGES.map((p) => <option key={p.to} value={p.to}>{brandText(p.label)}</option>)}</select>
            </label>
          </section>

          <section className="card space-y-4 p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-bold text-[var(--text)]">Who gets it</h2>
              {(anyChosen || only !== 'all' || left.size > 0) && <button type="button" className="text-xs font-semibold text-[var(--accent-text)]" onClick={reset}>Start again</button>}
            </div>
            <div className="min-h-[52px] rounded-xl border border-dashed border-[var(--border)] p-2.5">
              {tokens.length === 0
                ? <div className="px-1.5 py-1 text-sm text-[var(--text-3)]"><b className="text-[var(--text)]">Every shop</b> with a login. Tick towns, districts, salesmen or shops below to choose.</div>
                : <div className="flex flex-wrap gap-2">{tokens.map((t) => (
                    <span key={t.id} className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] py-1 pl-3 pr-1 text-sm font-semibold text-white">
                      {t.label}<span className="text-xs font-normal text-white/75">{t.sub}</span>
                      <button type="button" onClick={t.remove} className="grid h-6 w-6 place-items-center rounded-full hover:bg-white/20" aria-label={`Remove ${t.label}`}>×</button>
                    </span>
                  ))}</div>}
            </div>
            <div className="rounded-xl border border-[var(--border)]">
              <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] p-2">
                <Seg value={tab} onChange={(v) => { setTab(v); setQ(''); }} options={PICK_TABS.map((t) => ({ id: t.id, label: t.label, n: t.id === 'shop' ? picked.length || undefined : groups[t.id as PickKind].length || undefined }))} />
                <input className="input ml-auto w-56 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === 'shop' ? 'Type a shop, login or town' : `Find a ${PICK_WORD[tab as PickKind]}`} />
              </div>
              <div className="max-h-[260px] overflow-y-auto p-3">
                {tab !== 'shop' ? (
                  <div className="flex flex-wrap gap-2">
                    {options.map((o) => {
                      const on = groups[tab as PickKind].includes(o.v);
                      return (
                        <button key={o.v} type="button" onClick={() => toggle(tab as PickKind, o.v)} aria-pressed={on}
                          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${on ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border)] text-[var(--text-2)] hover:border-[var(--accent)]'}`}>
                          <span className={`grid h-4 w-4 place-items-center rounded border text-[10px] ${on ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)]'}`}>{on ? '✓' : ''}</span>
                          {o.v}<span className="text-xs text-[var(--text-4)]">{o.n}</span>
                        </button>
                      );
                    })}
                    {!options.length && <span className="text-sm text-[var(--text-4)]">Nothing by that name.</span>}
                  </div>
                ) : query.length < 2 ? <p className="text-sm text-[var(--text-4)]">Type at least two letters of a shop, login or town.</p> : (
                  <div className="divide-y divide-[var(--border)]">
                    {shopHits.map((s) => {
                      const on = picked.some((p) => p.id === s.id);
                      return (
                        <button key={s.id} type="button" onClick={() => setPicked((p) => (on ? p.filter((x) => x.id !== s.id) : [...p, s]))} className="flex w-full items-center gap-3 px-1 py-2 text-left text-sm hover:bg-[var(--surface-2)]">
                          <span className={`grid h-4 w-4 place-items-center rounded border text-[10px] ${on ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)]'}`}>{on ? '✓' : ''}</span>
                          <span className="font-semibold text-[var(--text)]">{shopName(s.shop)}</span>
                          <span className="ml-auto text-xs text-[var(--text-4)]">{[s.town, s.salesman].filter(Boolean).join(' · ')}{s.hasApp ? ' · app' : ''}</span>
                        </button>
                      );
                    })}
                    {!shopHits.length && <p className="py-2 text-sm text-[var(--text-4)]">No shop by that name.</p>}
                  </div>
                )}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-4)]">Only those who</div>
              <Seg value={only} onChange={setOnly} options={WHO.map((w) => ({ id: w.id, label: w.id === 'all' ? 'Any' : w.label, n: active.filter((s) => inChoice(s) && matches(s, { ...EMPTY, who: w.id }) && !left.has(s.id)).length }))} />
            </div>
            <div className="rounded-xl bg-[var(--surface-3)] px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-[family-name:var(--f-display)] text-2xl font-bold tabular-nums text-[var(--text)]">{audience.length} <span className="text-sm font-semibold text-[var(--text-3)]">shop{audience.length === 1 ? '' : 's'}</span></div>
                  <div className="text-xs text-[var(--text-3)]">{withApp} on their phone within a minute · {audience.length - withApp} see it when they next open the app{left.size ? ` · ${left.size} taken out` : ''}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" className="btn-ghost text-sm" onClick={() => setShowList((v) => !v)}>{showList ? 'Hide list' : 'See who'}</button>
                  <button className="btn-primary px-6 py-2.5 text-sm" disabled={busy || !audience.length} onClick={() => void send()}>{busy ? 'Sending…' : `Send to ${audience.length}`}</button>
                </div>
              </div>
              {showList && (
                <div className="mt-3 max-h-[280px] overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                  {audience.map((s) => (
                    <div key={s.id} className="flex items-center gap-3 border-b border-[var(--border)] px-3 py-2 text-sm last:border-0">
                      <span className="font-semibold text-[var(--text)]">{shopName(s.shop)}</span>
                      <span className="text-xs text-[var(--text-4)]">{[s.town, s.salesman].filter(Boolean).join(' · ')}</span>
                      <span className="ml-auto">{appBadge(s)}</span>
                      <button type="button" onClick={() => setLeft((l) => new Set(l).add(s.id))} className="grid h-6 w-6 place-items-center rounded-full text-[var(--text-4)] hover:bg-[var(--surface-3)] hover:text-[var(--text)]" aria-label={`Take out ${s.shop}`}>×</button>
                    </div>
                  ))}
                  {left.size > 0 && <button type="button" className="w-full px-3 py-2 text-left text-xs font-semibold text-[var(--accent-text)]" onClick={() => setLeft(new Set())}>Put back the {left.size} taken out</button>}
                </div>
              )}
            </div>
            {note && <p className="text-sm text-[var(--text-3)]">{note}</p>}
          </section>
        </div>
        <aside className="space-y-3 xl:sticky xl:top-4 xl:self-start">
          <div className="text-center text-xs font-semibold uppercase tracking-[0.08em] text-[var(--text-4)]">What they see</div>
          <PhonePreview title={title} body={body} />
          <p className="px-4 text-center text-xs text-[var(--text-4)]">Tapping it opens {brandText(PAGES.find((p) => p.to === link)?.label || 'the app')}.</p>
        </aside>
      </div>

      <section className="card p-0">
        <div className="border-b border-[var(--border)] px-6 py-4"><h2 className="text-base font-bold text-[var(--text)]">Sent</h2></div>
        {history.length === 0 ? <p className="px-6 py-5 text-sm text-[var(--text-4)]">Nothing sent yet.</p> : (
          <ul className="divide-y divide-[var(--border)]">{history.map((n) => (
            <li key={n.id} className="grid gap-1 px-6 py-3.5 md:grid-cols-[minmax(0,1fr)_260px_120px] md:items-center">
              <div className="min-w-0"><div className="break-words text-sm font-semibold text-[var(--text)]">{n.title}</div><div className="break-words text-sm text-[var(--text-3)]">{n.body}</div></div>
              <div className="text-sm text-[var(--text-2)]">{n.audience}</div>
              <div className="text-xs text-[var(--text-4)] md:text-right">{isoToTimeAgo(n.created_at)}{n.created_by ? ` · ${n.created_by}` : ''}</div>
            </li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}

function ShopDrawer({ shop, onClose, onChanged, onMessage }: { shop: Shop; onClose: () => void; onChanged: () => void; onMessage: (s: Shop) => void }) {
  const [fresh, setFresh] = useState(''); // the new password, shown once right after it is set
  const [editing, setEditing] = useState(false);
  const [login, setLogin] = useState(shop.login);
  const [pw, setPw] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => { setFresh(''); setEditing(false); setLogin(shop.login); setPw(''); setNote(''); }, [shop.id]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save() {
    const out = await api().post<{ ok: boolean; error?: string }>(`/retailer-accounts/${shop.id}/edit`, { login, password: pw || undefined }).catch((e) => ({ ok: false, error: e?.message }));
    if (!out.ok) { setNote(out.error || 'Could not save.'); return; }
    setEditing(false); setFresh(pw); setPw(''); setNote(pw ? 'Saved. The shop is signed out and must use the new password. Copy it now: we do not keep it, so it is not shown again.' : 'Saved.'); onChanged();
  }
  async function toggle() {
    if (shop.active && !confirm(`Switch off ${shopName(shop.shop)}'s login? They are signed out at once.`)) return;
    await api().post(`/retailer-accounts/${shop.id}/active`, { active: !shop.active }).catch(() => {});
    onChanged();
  }
  const top = Object.entries(shop.areas30).filter(([a]) => !['order placed', 'complaint sent', 'logout'].includes(a)).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const share = shareText(login.trim().toLowerCase(), fresh);
  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={shop.shop}>
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <aside className="relative flex h-full w-full max-w-[440px] flex-col overflow-y-auto bg-[var(--bg)] shadow-[var(--sh-4)]">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-5">
          <div className="min-w-0">
            <div className="text-lg font-bold leading-snug text-[var(--text)]">{shopName(shop.shop)}</div>
            <div className="mt-0.5 text-sm text-[var(--text-3)]">{[shop.town, shop.district, shop.company].filter(Boolean).join(' · ')}</div>
            <div className="mt-2 flex flex-wrap gap-1.5">{appBadge(shop)}{!shop.active && <span className="rounded-full bg-[var(--bad-bg)] px-2 py-0.5 text-xs font-semibold text-[var(--bad)]">Switched off</span>}</div>
          </div>
          <button type="button" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-full text-xl text-[var(--text-3)] hover:bg-[var(--surface-3)]" aria-label="Close">×</button>
        </div>
        <div className="space-y-5 p-6">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[['Dues', shop.outstanding == null ? 'Not yet' : inr(shop.outstanding)], ['Days used', String(shop.daysActive30)], ['App orders', String(shop.ordersPlaced30)]].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-[var(--surface)] p-3"><div className="font-[family-name:var(--f-display)] text-lg font-bold tabular-nums text-[var(--text)]">{v}</div><div className="text-[11px] text-[var(--text-4)]">{l}{l !== 'Dues' ? ' (30d)' : ''}</div></div>
            ))}
          </div>
          <section className="space-y-2 rounded-xl bg-[var(--surface)] p-4">
            <div className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-4)]">Login</div>
            {editing ? (
              <div className="space-y-2">
                <input className="input w-full" value={login} onChange={(e) => setLogin(e.target.value)} aria-label="Login id" />
                <div className="flex gap-2"><input className="input w-full" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password (blank = keep)" /><button type="button" className="btn-ghost text-xs" onClick={() => setPw(newPassword())}>Make one</button></div>
                <div className="flex gap-2"><button type="button" className="btn-primary text-sm" onClick={() => void save()}>Save</button><button type="button" className="btn-ghost text-sm" onClick={() => { setEditing(false); setLogin(shop.login); setPw(''); }}>Cancel</button></div>
              </div>
            ) : (
              <>
                <div className="font-mono text-base text-[var(--text)]">{fresh ? login.trim().toLowerCase() : shop.login}</div>
                <div className="flex flex-wrap items-center gap-3 font-mono text-sm text-[var(--text-2)]">
                  {fresh || <span className="font-sans text-[var(--text-4)]">The password is not kept. Forgotten? Set a new one.</span>}
                  {fresh && <button type="button" className="font-sans text-xs font-semibold text-[var(--accent-text)]" onClick={() => { void navigator.clipboard?.writeText(share); setNote('Login copied. Paste it to the shop on WhatsApp.'); }}>Copy for WhatsApp</button>}
                </div>
                <button type="button" className="text-xs font-semibold text-[var(--accent-text)]" onClick={() => { setFresh(''); setNote(''); setEditing(true); }}>Set a new password or login</button>
              </>
            )}
            {note && <p className="text-xs text-[var(--text-3)]">{note}</p>}
          </section>
          <section className="space-y-1.5 rounded-xl bg-[var(--surface)] p-4 text-sm">
            <div className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--text-4)]">Use</div>
            <div className="flex justify-between"><span className="text-[var(--text-3)]">Last used</span><span className="text-[var(--text)]">{shop.lastSeenAt ? isoToTimeAgo(shop.lastSeenAt) : 'Never'}</span></div>
            <div className="flex justify-between"><span className="text-[var(--text-3)]">From</span><span className="text-[var(--text)]">{shop.client || '—'}</span></div>
            <div className="flex justify-between"><span className="text-[var(--text-3)]">Salesman</span><span className="text-[var(--text)]">{shop.salesman || '—'}</span></div>
            <div className="flex justify-between"><span className="text-[var(--text-3)]">Last bill</span><span className="text-[var(--text)]">{shop.lastBill ? `${shop.lastBill.slice(6, 8)}-${shop.lastBill.slice(4, 6)}-${shop.lastBill.slice(0, 4)}` : '—'}</span></div>
            {top.length > 0 && <div className="pt-1 text-[var(--text-3)]">Mostly: {top.map(([a, n]) => `${AREA_LABEL[a] || a} (${n})`).join(', ')}</div>}
            <div className="pt-1 text-[var(--text-3)]">Profile: {shop.profileAt ? `filled ${isoToTimeAgo(shop.profileAt)}${shop.ownerName ? ` · ${shop.ownerName}` : ''}` : 'not filled yet'}</div>
          </section>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-primary py-2.5 text-sm" onClick={() => onMessage(shop)} disabled={!shop.active}>Message this shop</button>
            <button type="button" className="btn-ghost py-2.5 text-sm" onClick={() => void toggle()}>{shop.active ? 'Switch login off' : 'Switch login on'}</button>
          </div>
        </div>
      </aside>
    </div>
  );
}

const shareText = (login: string, password: string) => `${brandText('Avatar Retailer')} app\nLogin: ${login}\nPassword: ${password}\n${location.origin}/r`;
const TRADE = new Set(['shri', 'sri', 'shree', 'new', 'm/s', 'ms', 'electricals', 'electrical', 'electric', 'electronics', 'traders', 'trading', 'store', 'stores', 'and', '&', 'co', 'enterprises', 'agency', 'agencies', 'house', 'centre', 'center']);
const suggestLogin = (name: string) => {
  const words = shopName(name).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !TRADE.has(w) && !/^\d+$/.test(w));
  if (!words.length) return '';
  return (words.length > 1 ? `${words[0]}.${words[words.length - 1]}` : words[0]).slice(0, 40);
};

function NewLogin({ onDone, shops, preset, onClose }: { onDone: () => void; shops: Shop[]; preset?: { firm: string; company: string; shop: string } | null; onClose?: () => void }) {
  const [open, setOpenRaw] = useState(!!preset);
  const setOpen = (v: boolean) => { setOpenRaw(v); if (!v) onClose?.(); };
  const [firms, setFirms] = useState<{ key: string; name: string }[]>([]);
  const [firm, setFirm] = useState('');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<{ ledgerName: string; outstanding?: number }[]>([]);
  const [ledger, setLedger] = useState('');
  const [login, setLogin] = useState('');
  const [pw, setPw] = useState(newPassword);
  const [note, setNote] = useState('');
  const [made, setMade] = useState<{ login: string; password: string } | null>(null);
  const [other, setOther] = useState(''); // a free login, when the wanted one is taken
  const [busy, setBusy] = useState(false);
  const headerFirm = useApp((s) => s.firm);
  useEffect(() => {
    if (!open || firms.length) return;
    api().get<any>('/companies').then((r) => {
      const list = (r.companies || r.rows || []).map((c: any) => ({ key: c.name || c.key || c.id, name: c.name }));
      setFirms(list);
      const want = preset ? list.find((f: { key: string; name: string }) => f.key === preset.firm || f.name === preset.firm || f.name === preset.company) : null;
      const first = want || list.find((f: { key: string; name: string }) => f.key === headerFirm || f.name === headerFirm) || list.find((f: { name: string }) => !/testing/i.test(f.name)) || list[0];
      if (first) setFirm(first.key);
      if (preset) { setLedger(preset.shop); setQ(shopName(preset.shop)); setLogin(suggestLogin(preset.shop)); }
    }).catch(() => setNote('Could not read the companies. Refresh the page.'));
  }, [open, firms.length]);
  useEffect(() => {
    const t = q.trim();
    if (!firm || t.length < 2 || t === shopName(ledger)) { setHits([]); return; }
    let live = true;
    const timer = setTimeout(() => {
      api().get<any>('/retailers', { firm, search: t, limit: 8 })
        .then((r) => { if (live) setHits((r.rows || []).map((x: any) => ({ ledgerName: x.ledgerName, outstanding: x.outstanding }))); })
        .catch(() => { if (live) setHits([]); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [q, firm, ledger]);
  const has = (name: string) => shops.find((s) => s.shop === name);
  function pick(name: string) {
    setLedger(name); setQ(shopName(name)); setHits([]); setNote('');
    const already = has(name);
    if (already) setNote(`This shop already has the login "${already.login}". Creating again gives it a second login. To set a new password, open the shop in the Shops list.`);
    setLogin((cur) => cur || suggestLogin(name));
  }
  async function create() {
    setNote(''); setMade(null); setOther(''); setBusy(true);
    const out: { ok: boolean; error?: string; status?: number } = await api().post<{ ok: boolean; error?: string }>('/retailer-accounts', { firm, ledgerName: ledger || q, login, password: pw }).catch((e) => ({ ok: false, error: e?.message, status: e?.status }));
    setBusy(false);
    if (!out.ok) {
      setNote(out.error || 'Could not create.');
      if (out.status === 409) api().get<{ login: string }>('/retailer-accounts/free-login', { login }).then((r) => setOther(r.login)).catch(() => {});
      return;
    }
    setMade({ login: login.trim().toLowerCase(), password: pw });
    setLedger(''); setQ(''); setLogin(''); setPw(newPassword()); onDone();
  }
  if (!open) return <button type="button" className="btn-primary px-4 py-2 text-sm" onClick={() => setOpen(true)}>+ Give a shop a login</button>;
  return (
    <div className="card w-full space-y-3 p-5">
      <div className="flex items-center justify-between"><h3 className="text-sm font-bold text-[var(--text)]">New shop login</h3><button type="button" className="text-sm text-[var(--text-3)]" onClick={() => setOpen(false)}>Close</button></div>
      <div className="grid gap-3 md:grid-cols-[1fr_2fr_1fr_1fr_auto]">
        <select className="input" value={firm} onChange={(e) => { setFirm(e.target.value); setLedger(''); setHits([]); }} aria-label="Company">{firms.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</select>
        <div className="relative">
          <input className="input w-full" value={q} onChange={(e) => { setQ(e.target.value); setLedger(''); }} placeholder="Type the shop's name, e.g. balaji bagru" aria-label="Shop" autoComplete="off" />
          {hits.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-lg">
              {hits.map((h) => (
                <button key={h.ledgerName} type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-[var(--surface-2)]" onClick={() => pick(h.ledgerName)}>
                  <span className="text-[var(--text)]">{shopName(h.ledgerName)}</span>
                  <span className="shrink-0 text-[11px] text-[var(--text-4)]">{has(h.ledgerName) ? 'has a login' : ''}</span>
                </button>
              ))}
            </div>
          )}
          {q.trim().length >= 2 && !ledger && hits.length === 0 && <p className="mt-1 text-[11px] text-[var(--text-4)]">No match yet. Try fewer words, or check the company.</p>}
        </div>
        <input className="input" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="Login id, e.g. balaji.bagru" aria-label="Login id" />
        <div className="flex gap-1"><input className="input w-full" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Password" /><button type="button" className="btn-ghost text-xs" onClick={() => setPw(newPassword())}>New</button></div>
        <button type="button" className="btn-primary text-sm" disabled={busy || !firm || !(ledger || q.trim()) || login.trim().length < 4 || pw.length < 8} onClick={() => void create()}>{busy ? 'Creating…' : 'Create'}</button>
      </div>
      {note && <p className="text-sm text-[var(--text-2)]">{note} {other && <button type="button" className="font-semibold text-[var(--accent-text)]" onClick={() => { setLogin(other); setOther(''); setNote(''); }}>Use {other}</button>}</p>}
      {made && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border)] p-3 text-sm">
          <span>Login made: <b className="font-mono">{made.login}</b> / <b className="font-mono">{made.password}</b></span>
          <button type="button" className="btn-outline text-xs" onClick={() => { void navigator.clipboard?.writeText(shareText(made.login, made.password)); setNote('Copied. Paste it to the shop on WhatsApp.'); }}>Copy for WhatsApp</button>
          <span className="text-xs text-[var(--text-4)]">Copy it now. We do not keep the password, so it is not shown again.</span>
        </div>
      )}
    </div>
  );
}

function Shops({ shops, reload, onMessage, who = 'all' }: { shops: Shop[]; reload: () => void; onMessage: (s: Shop) => void; who?: Who }) {
  const [q, setQ] = useState('');
  const [f, setF] = useState<Filters>({ ...EMPTY, who });
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<number | null>(null);
  const [sort, setSort] = useState<'recent' | 'name' | 'dues' | 'use'>('recent');
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = shops.filter((s) => (!t || `${s.shop} ${s.login} ${s.town} ${s.district} ${s.salesman}`.toLowerCase().includes(t)) && matches({ ...s, active: true }, f));
    const by = { recent: (a: Shop, b: Shop) => String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || '')), name: (a: Shop, b: Shop) => shopName(a.shop).localeCompare(shopName(b.shop)), dues: (a: Shop, b: Shop) => (b.outstanding ?? 0) - (a.outstanding ?? 0), use: (a: Shop, b: Shop) => b.daysActive30 - a.daysActive30 }[sort];
    return [...list].sort(by);
  }, [shops, q, f, sort]);
  useEffect(() => setPage(0), [q, f, sort]);
  const PER = 50;
  const pages = Math.max(1, Math.ceil(rows.length / PER));
  const shown = rows.slice(page * PER, page * PER + PER);
  const open = shops.find((s) => s.id === openId) || null;
  const set = (k: keyof Filters) => (v: string) => setF((cur) => ({ ...cur, [k]: v }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <input className="input min-w-[260px] flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a shop, login, town or salesman" />
        <div className="w-40"><Select label="District" value={f.district} onChange={set('district')} options={facet(shops, 'district')} /></div>
        <div className="w-40"><Select label="Salesman" value={f.salesman} onChange={set('salesman')} options={facet(shops, 'salesman')} /></div>
        <label className="block w-36"><span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-4)]">Sort</span>
          <select className="input mt-1 w-full" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}><option value="recent">Last used</option><option value="use">Most used</option><option value="dues">Highest dues</option><option value="name">Name</option></select>
        </label>
        <NewLogin onDone={reload} shops={shops} />
      </div>
      <Seg value={f.who} onChange={(v) => setF((c) => ({ ...c, who: v }))} options={WHO.map((w) => ({ id: w.id, label: w.label, n: shops.filter((s) => matches({ ...s, active: true }, { ...f, who: w.id })).length }))} />
      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[900px] text-sm">
          <thead><tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-[0.06em] text-[var(--text-4)]">
            <th className="px-5 py-3 font-semibold">Shop</th><th className="px-3 py-3 font-semibold">Salesman</th><th className="px-3 py-3 font-semibold">App</th>
            <th className="px-3 py-3 font-semibold">Last used</th><th className="px-3 py-3 text-right font-semibold">Days used</th><th className="px-3 py-3 text-right font-semibold">Dues</th><th className="px-5 py-3 font-semibold">Login</th>
          </tr></thead>
          <tbody>{shown.map((s) => (
            <tr key={s.id} onClick={() => setOpenId(s.id)} className={`cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-3)] ${s.active ? '' : 'opacity-55'}`}>
              <td className="px-5 py-3"><div className="font-semibold text-[var(--text)]">{shopName(s.shop)}</div><div className="text-xs text-[var(--text-4)]">{[s.town, s.district].filter(Boolean).join(', ') || s.company}</div></td>
              <td className="px-3 py-3 text-[var(--text-2)]">{s.salesman || '—'}</td>
              <td className="px-3 py-3">{appBadge(s)}</td>
              <td className="px-3 py-3 text-[var(--text-3)]">{s.lastSeenAt ? isoToTimeAgo(s.lastSeenAt) : '—'}</td>
              <td className="px-3 py-3 text-right tabular-nums">{s.daysActive30 || '—'}</td>
              <td className="px-3 py-3 text-right tabular-nums">{s.outstanding == null ? <span className="text-xs text-[var(--text-4)]" title="This company's books are not loaded yet">not known yet</span> : s.outstanding > 0.5 ? inr(s.outstanding) : '—'}</td>
              <td className="px-5 py-3 font-mono text-xs text-[var(--text-3)]">{s.login}</td>
            </tr>
          ))}</tbody>
        </table>
        {!shown.length && <div className="p-6 text-sm text-[var(--text-4)]">No shop matches.</div>}
      </div>
      <div className="flex items-center justify-between text-sm text-[var(--text-3)]">
        <span>{rows.length} shop{rows.length === 1 ? '' : 's'}{rows.length > PER ? ` · page ${page + 1} of ${pages}` : ''}</span>
        {pages > 1 && <div className="flex gap-2"><button type="button" className="btn-ghost text-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>← Previous</button><button type="button" className="btn-ghost text-sm" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>Next →</button></div>}
      </div>
      {open && <ShopDrawer shop={open} onClose={() => setOpenId(null)} onChanged={reload} onMessage={(s) => { setOpenId(null); onMessage(s); }} />}
    </div>
  );
}

const EMPTY_PROMO = { id: 0, kind: 'product', title: '', body: '', family: '', item: '', image: '', link: '', sort: 0, active: true, startsOn: '', endsOn: '' };
function PromoCard({ kind, title, body, image }: { kind: string; title: string; body: string; image: string }) {
  return (
    <div className="relative flex h-[150px] overflow-hidden rounded-2xl bg-[#17171a] text-white">
      <div className="z-10 flex w-[60%] flex-col justify-between p-5">
        <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#ff8a80]">{kind === 'offer' ? 'Offer' : kind === 'news' ? 'New' : 'Featured'}</span>
        <span className="break-words text-xl font-extrabold leading-tight">{title || 'Your title'}</span>
        <span className="line-clamp-2 text-xs text-white/70">{body || 'A line about it'}</span>
      </div>
      {image ? <img src={image} alt="" className="absolute bottom-0 right-0 h-full w-[44%] bg-[#f4f1eb] object-contain p-2" /> : <div className="absolute bottom-0 right-0 grid h-full w-[44%] place-items-center bg-[#26262b] text-5xl font-black text-white/10">A</div>}
    </div>
  );
}
function Featured() {
  const [rows, setRows] = useState<PromoRow[]>([]);
  const [families, setFamilies] = useState<Family[]>([]);
  const [form, setForm] = useState({ ...EMPTY_PROMO });
  const [editing, setEditing] = useState(false);
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => { api().get<{ rows: PromoRow[]; families: Family[] }>('/retailer-promos').then((r) => { setRows(r.rows || []); setFamilies(r.families || []); }).catch((e) => setNote(e?.message || 'Could not load.')); }, [tick]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const startWith = (f?: Family) => { setForm({ ...EMPTY_PROMO, family: f?.slug || '', image: f?.image || '', title: f ? `${ownBrand()} ${f.name}` : '', body: f?.line || '' }); setEditing(true); setNote(''); };
  async function save() {
    setNote('');
    const out = await api().post<{ ok: boolean; error?: string }>('/retailer-promos', { ...form, id: form.id || undefined }).catch((e) => ({ ok: false, error: e?.message }));
    if (!out.ok) { setNote(out.error || 'Could not save.'); return; }
    setForm({ ...EMPTY_PROMO }); setEditing(false); setNote('Saved. Shops see it at the top of Home and Shop.'); setTick((t) => t + 1);
  }
  const flip = async (r: PromoRow) => { await api().post('/retailer-promos', { id: r.id, kind: r.kind, title: r.title, body: r.body, family: r.family, item: r.item_name, image: r.image, link: r.link, sort: r.sort, active: !r.active, startsOn: r.starts_on, endsOn: r.ends_on, firm: r.firm }).catch(() => {}); setTick((t) => t + 1); };
  const remove = async (id: number) => { if (!confirm('Remove this from the shops\' app?')) return; await api().post(`/retailer-promos/${id}/delete`, {}).catch(() => {}); setTick((t) => t + 1); };
  const featuredSlugs = new Set(rows.filter((r) => r.active).map((r) => r.family).filter(Boolean));
  const shown = families.filter((f) => !q.trim() || `${f.name} ${f.line}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-6">
      <section>
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-base font-bold text-[var(--text)]">In the shops' app now <span className="text-sm font-normal text-[var(--text-4)]">· top of Home and Shop</span></h2>
          <button type="button" className="btn-ghost text-sm" onClick={() => startWith()}>+ Offer or news without a product</button>
        </div>
        {rows.length === 0 ? <div className="rounded-2xl border border-dashed border-[var(--border)] p-8 text-center text-sm text-[var(--text-4)]">Nothing featured yet. Pick a range below to put it on every shop's Home.</div> : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((r) => (
              <div key={r.id} className={r.active ? '' : 'opacity-50'}>
                <PromoCard kind={r.kind} title={r.title} body={r.body || ''} image={r.image || ''} />
                <div className="mt-2 flex items-center gap-3 px-1 text-xs font-semibold">
                  <span className="text-[var(--text-4)]">{r.active ? (r.ends_on ? `till ${r.ends_on.split('-').reverse().join('-')}` : 'showing') : 'hidden'}</span>
                  <button className="ml-auto text-[var(--accent-text)]" onClick={() => { setForm({ id: r.id, kind: r.kind, title: r.title, body: r.body || '', family: r.family || '', item: r.item_name || '', image: r.image || '', link: r.link || '', sort: r.sort, active: !!r.active, startsOn: r.starts_on || '', endsOn: r.ends_on || '' }); setEditing(true); }}>Edit</button>
                  <button className="text-[var(--text-3)]" onClick={() => void flip(r)}>{r.active ? 'Hide' : 'Show'}</button>
                  <button className="text-[var(--bad)]" onClick={() => void remove(r.id)}>Remove</button>
                </div>
              </div>
            ))}
          </div>
        )}
        {note && <p className="mt-3 text-sm text-[var(--text-3)]">{note}</p>}
      </section>

      <section className="card p-0">
        <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-6 py-4">
          <h2 className="text-base font-bold text-[var(--text)]">Feature a range</h2>
          <input className="input ml-auto w-64 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a range" />
        </div>
        <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
          {shown.map((f) => (
            <button key={f.slug} type="button" onClick={() => startWith(f)} className="group overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] text-left transition-shadow hover:shadow-[var(--sh-2)]">
              <div className="relative aspect-square bg-white">{f.image ? <img src={f.image} alt="" loading="lazy" className="h-full w-full object-contain p-2" /> : null}
                {featuredSlugs.has(f.slug) && <span className="absolute left-2 top-2 rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-bold text-white">Featured</span>}
              </div>
              <div className="p-2.5"><div className="break-words text-sm font-semibold text-[var(--text)]">{f.name}</div><div className="break-words text-xs text-[var(--text-4)]">{f.line}</div></div>
            </button>
          ))}
        </div>
      </section>

      {editing && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Feature">
          <div className="absolute inset-0 bg-black/30" onClick={() => setEditing(false)} />
          <aside className="relative flex h-full w-full max-w-[520px] flex-col overflow-y-auto bg-[var(--bg)] shadow-[var(--sh-4)]">
            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-6 py-4">
              <h2 className="text-lg font-bold text-[var(--text)]">{form.id ? 'Change' : 'Put in the shops\' app'}</h2>
              <button type="button" onClick={() => setEditing(false)} className="grid h-9 w-9 place-items-center rounded-full text-xl text-[var(--text-3)] hover:bg-[var(--surface-3)]" aria-label="Close">×</button>
            </div>
            <div className="space-y-4 p-6">
              <PromoCard kind={form.kind} title={form.title} body={form.body} image={form.image} />
              <div className="flex gap-2">{['product', 'offer', 'news'].map((k) => <button key={k} type="button" onClick={() => setForm((f) => ({ ...f, kind: k }))} className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold ${form.kind === k ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)] text-[var(--text-3)]'}`}>{k === 'product' ? 'Featured' : k === 'offer' ? 'Offer' : 'New'}</button>)}</div>
              <label className="block"><span className="text-xs font-semibold text-[var(--text-3)]">Title</span><input className="input mt-1 w-full text-base" maxLength={80} value={form.title} onChange={set('title')} placeholder="New range: 10% off this week" /></label>
              <label className="block"><span className="text-xs font-semibold text-[var(--text-3)]">Line under it</span><textarea className="input mt-1 w-full" rows={2} maxLength={400} value={form.body} onChange={set('body')} /></label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block"><span className="text-xs font-semibold text-[var(--text-3)]">Show from</span><input type="date" className="input mt-1 w-full" value={form.startsOn} onChange={set('startsOn')} /></label>
                <label className="block"><span className="text-xs font-semibold text-[var(--text-3)]">Till</span><input type="date" className="input mt-1 w-full" value={form.endsOn} onChange={set('endsOn')} /></label>
              </div>
              <details className="text-sm"><summary className="cursor-pointer text-xs font-semibold text-[var(--text-3)]">More: open one item, own picture, position</summary>
                <div className="mt-2 space-y-2">
                  <input className="input w-full" value={form.item} onChange={set('item')} placeholder="Open one item (exact Tally name)" />
                  <input className="input w-full" value={form.image} onChange={set('image')} placeholder="Picture link (https://…)" />
                  <input type="number" className="input w-full" value={form.sort} onChange={set('sort')} placeholder="Position (lower shows first)" />
                </div>
              </details>
              {note && <p className="text-sm text-[var(--bad)]">{note}</p>}
            </div>
            <div className="sticky bottom-0 mt-auto flex justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-6 py-4">
              <button className="btn-ghost px-4 py-2 text-sm" onClick={() => setEditing(false)}>Cancel</button>
              <button className="btn-primary px-5 py-2 text-sm" disabled={!form.title.trim()} onClick={() => void save()}>{form.id ? 'Save changes' : 'Put it in the app'}</button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

const PROFILE_LABELS: [string, string][] = [['ownerName', 'Owner'], ['whatsapp', 'WhatsApp'], ['shopType', 'Type'], ['shopSize', 'Size'], ['sells', 'Sells'], ['brands', 'Brands'], ['monthlyPurchase', 'Buys a month'], ['interests', 'Wants'], ['birthday', 'Birthday']];
function Wants({ shops }: { shops: Shop[] }) {
  const [data, setData] = useState<Insights | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api().get<Insights>('/retailer-insights').then(setData).catch((e) => setError(e?.message || 'Could not load.')); }, []);
  const byId = useMemo(() => new Map(shops.map((r) => [r.id, r])), [shops]);
  const waById = useMemo(() => new Map((data?.profiles || []).map((p) => [p.accountId, String(p.profile?.whatsapp || '')])), [data]);
  const whatsappOf = (accountId: number) => waById.get(accountId) || '';
  if (error) return <div className="card p-5 text-sm text-[var(--bad)]">{error}</div>;
  if (!data) return <div className="card p-5 text-sm text-[var(--text-4)]">Loading…</div>;
  const list = (rows: SearchRow[], empty: string, withShops = false) => rows.length === 0 ? <p className="text-sm text-[var(--text-4)]">{empty}</p> : (
    <ul className="divide-y divide-[var(--border)]">{rows.slice(0, 30).map((s) => (
      <li key={s.query} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 text-sm"><span className="text-[var(--text)]">{s.query}</span><span className="shrink-0 text-xs tabular-nums text-[var(--text-4)]">{s.times}× · {s.shops} shop{s.shops === 1 ? '' : 's'}</span>{withShops && <NotFoundShops query={s.query} byId={byId} whatsappOf={whatsappOf} />}</li>
    ))}</ul>
  );
  const show = (v: any) => (Array.isArray(v) ? v.join(', ') : v ? String(v) : '');
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-6"><h2 className="text-base font-bold text-[var(--text)]">Looked for, not found</h2><p className="mb-3 text-xs text-[var(--text-4)]">Last 30 days. Stock it, price it for them, or name it the way they search. Message these shops opens WhatsApp with the text ready; you tap send.</p>{list(data.searches.notFound, 'Nothing yet.', true)}</section>
        <section className="card p-6"><h2 className="text-base font-bold text-[var(--text)]">Most searched</h2><p className="mb-3 text-xs text-[var(--text-4)]">Last 30 days, from the search-and-ask bar, Shop and Learn.</p>{list(data.searches.top, 'Nothing yet.')}</section>
      </div>
      <section className="card overflow-x-auto p-0">
        <div className="px-6 pb-2 pt-5"><h2 className="text-base font-bold text-[var(--text)]">Shop profiles ({data.profiles.length})</h2><p className="text-xs text-[var(--text-4)]">What shops told us in "My shop", with their consent.</p></div>
        {data.profiles.length === 0 ? <p className="px-6 pb-6 text-sm text-[var(--text-4)]">No shop has filled it yet.</p> : (
          <table className="w-full min-w-[1000px] text-sm">
            <thead><tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-[0.06em] text-[var(--text-4)]"><th className="px-5 py-2.5">Shop</th>{PROFILE_LABELS.map(([, l]) => <th key={l} className="px-3 py-2.5">{l}</th>)}<th className="px-3 py-2.5">Map</th></tr></thead>
            <tbody>{data.profiles.map((p) => (
              <tr key={p.accountId} className="border-b border-[var(--border)] align-top last:border-0">
                <td className="px-5 py-2.5"><div className="font-semibold text-[var(--text)]">{shopName(byId.get(p.accountId)?.shop || `Login ${p.accountId}`)}</div><div className="text-xs text-[var(--text-4)]">{isoToTimeAgo(p.updatedAt)}</div></td>
                {PROFILE_LABELS.map(([k]) => <td key={k} className="px-3 py-2.5 text-xs text-[var(--text-2)]">{show(p.profile[k]) || '—'}</td>)}
                <td className="px-3 py-2.5 text-xs">{p.profile.lat ? <a className="text-[var(--accent-text)]" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${p.profile.lat},${p.profile.lng}`}>Open</a> : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function Schemes() {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { api().get<{ rows: any[] }>('/schemes').then((r) => setRows(r.rows || [])).catch(() => setRows([])); }, []);
  const today = indiaYmd();
  const live = (rows || []).filter((s) => s.status === 'Active' && String(s.end_date || '').replace(/-/g, '') >= today);
  return (
    <section className="card p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-base font-bold text-[var(--text)]">Schemes the shops see</h2><p className="text-xs text-[var(--text-4)]">Every running scheme of a shop's company shows on its Home. Make or change them on the Schemes page.</p></div>
        <Link to="/schemes" className="btn-primary px-4 py-2 text-sm">Open Schemes</Link>
      </div>
      {rows == null ? <p className="text-sm text-[var(--text-4)]">Loading…</p> : live.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--text-3)]">No scheme is running, so shops see none. <Link to="/schemes" className="font-semibold text-[var(--accent-text)]">Start one</Link>.</div>
      ) : (
        <ul className="divide-y divide-[var(--border)]">{live.map((s) => (
          <li key={s.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm">
            <span><span className="font-semibold text-[var(--text)]">{s.name}</span><span className="text-[var(--text-3)]"> · {s.product_filter_value}{s.quantity_target ? ` · target ${s.quantity_target}` : ''}</span></span>
            <span className="text-xs text-[var(--text-4)]">{s.firm} · till {s.end_date}</span>
          </li>
        ))}</ul>
      )}
    </section>
  );
}

const yearsBack = (ymd: string) => (ymd && ymd.length >= 8 ? `${ymd.slice(6, 8)}-${ymd.slice(4, 6)}-${ymd.slice(0, 4)}` : '—');
const lakhs = (n: number) => (n >= 1e5 ? `₹${(n / 1e5).toFixed(n >= 1e6 ? 1 : 2)} L` : inr(n));

function Step({ label, value, sub, onClick, tone }: { label: string; value: number; sub?: string; onClick?: () => void; tone?: 'warn' }) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className="group min-w-0 px-4 py-3.5 text-left transition-colors enabled:hover:bg-[var(--surface-2)] disabled:cursor-default">
      <div className="break-words text-xs font-medium text-[var(--text-3)]">{label}</div>
      <div className={`mt-1 font-[family-name:var(--f-display)] text-[26px] font-bold leading-none tabular-nums ${tone === 'warn' ? 'text-[var(--warn)]' : 'text-[var(--text)]'}`}>{value.toLocaleString('en-IN')}</div>
      {sub && <div className="mt-1 break-words text-[11px] text-[var(--text-4)]">{sub}</div>}
    </button>
  );
}

function ListCard({ title, sub, count, children, empty, onAll, allLabel = 'See all' }: {
  title: string; sub: string; count: number; children: React.ReactNode; empty: string; onAll?: () => void; allLabel?: string;
}) {
  return (
    <section className="card flex min-w-0 flex-col p-0">
      <header className="border-b border-[var(--border)] px-4 py-3">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-bold text-[var(--text)]">{title}</h3>
          <span className="text-xs tabular-nums text-[var(--text-4)]">{count.toLocaleString('en-IN')}</span>
        </div>
        <p className="mt-0.5 text-xs text-[var(--text-3)]">{sub}</p>
      </header>
      <div className="flex-1 divide-y divide-[var(--border)]">{count ? children : <p className="px-4 py-6 text-center text-sm text-[var(--text-4)]">{empty}</p>}</div>
      {onAll && count > 0 && (
        <button type="button" onClick={onAll} className="border-t border-[var(--border)] px-4 py-2.5 text-left text-xs font-semibold text-[var(--accent-text)] hover:bg-[var(--surface-2)]">{allLabel} →</button>
      )}
    </section>
  );
}

function Row({ name, line, right, action, onOpen }: { name: string; line: string; right?: React.ReactNode; action?: React.ReactNode; onOpen?: () => void }) {
  return (
    <div className={`flex items-center gap-3 px-4 py-2.5 ${onOpen ? 'cursor-pointer hover:bg-[var(--surface-2)]' : ''}`} onClick={onOpen}>
      <div className="min-w-0 flex-1">
        <div className="break-words text-sm font-medium text-[var(--text)]" title={name}>{name}</div>
        <div className="break-words text-xs text-[var(--text-4)]">{line}</div>
      </div>
      {right != null && <div className="shrink-0 text-right text-sm tabular-nums text-[var(--text-2)]">{right}</div>}
      {action && <div className="shrink-0" onClick={(e) => e.stopPropagation()}>{action}</div>}
    </div>
  );
}

function Overview({ data, onMakeLogin, onOpenShop, onMessage, onShops }: {
  data: Audience; onMakeLogin: (r: NoLoginRow) => void; onOpenShop: (s: Shop) => void; onMessage: (s: Shop) => void; onShops: (who: Who) => void;
}) {
  const [allNoLogin, setAllNoLogin] = useState(false);
  const [q, setQ] = useState('');
  const t = data.totals;
  const live = data.rows.filter((s) => s.active);
  const opened = live.filter((s) => s.lastSeenAt).length;
  const ordered = live.filter((s) => s.ordersPlaced30 > 0).length;
  const never = useMemo(() => live.filter((s) => !s.lastSeenAt).sort((a, b) => b.yearSales - a.yearSales), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const quiet = useMemo(() => live.filter((s) => s.lastSeenAt && Date.now() - Date.parse(s.lastSeenAt) > 30 * DAY).sort((a, b) => b.yearSales - a.yearSales), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = useMemo(() => live.filter((s) => s.activeToday).sort((a, b) => String(b.lastSeenAt || '').localeCompare(String(a.lastSeenAt || ''))), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const noLogin = data.noLogin || [];
  const query = q.trim().toLowerCase();
  const noLoginShown = (allNoLogin ? noLogin.filter((r) => !query || `${r.shop} ${r.town} ${r.salesman}`.toLowerCase().includes(query)) : noLogin.slice(0, 7));
  const pct = (n: number) => (t.active ? `${Math.round((n / t.active) * 100)}% of logins` : '');
  const where = (r: { town: string; salesman: string }) => [r.town, r.salesman || 'no salesman'].filter(Boolean).join(' · ');
  return (
    <div className="space-y-5">
      <div className="card grid grid-cols-2 divide-x divide-y divide-[var(--border)] p-0 sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
        <Step label="Buying, no login yet" value={t.noLogin ?? noLogin.length} sub={`billed in ${t.noLoginDays ?? 90} days`} tone="warn" onClick={() => setAllNoLogin(true)} />
        <Step label="Logins switched on" value={t.active} sub={`${t.logins} made in all`} onClick={() => onShops('all')} />
        <Step label="Opened it at least once" value={opened} sub={pct(opened)} />
        <Step label="Have the Android app" value={t.withApp} sub={pct(t.withApp)} onClick={() => onShops('app')} />
        <Step label="Used this week" value={t.used7} sub={`${t.usedToday} today`} onClick={() => onShops('active7')} />
        <Step label="Ordered in the app" value={ordered} sub={`${t.ordersPlaced30} orders, 30 days`} />
      </div>

      {allNoLogin ? (
        <section className="card p-0">
          <header className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] px-4 py-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-bold text-[var(--text)]">Buying from us, no login yet · {noLogin.length.toLocaleString('en-IN')}</h3>
              <p className="text-xs text-[var(--text-3)]">Billed in the last {t.noLoginDays ?? 90} days, biggest buyers first. Make a login, then send it from the shop's page.</p>
            </div>
            <input className="input w-64 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a shop, town or salesman" />
            <button type="button" className="btn-ghost text-sm" onClick={() => { setAllNoLogin(false); setQ(''); }}>Back</button>
          </header>
          <div className="max-h-[560px] divide-y divide-[var(--border)] overflow-y-auto">
            {noLoginShown.map((r) => (
              <Row key={`${r.firm}::${r.shop}`} name={shopName(r.shop)} line={`${where(r)} · last bill ${yearsBack(r.lastBill)} · ${r.company}`} right={lakhs(r.yearSales)}
                action={<button type="button" className="btn-outline px-2.5 py-1 text-xs" onClick={() => onMakeLogin(r)}>Make login</button>} />
            ))}
            {!noLoginShown.length && <p className="px-4 py-6 text-center text-sm text-[var(--text-4)]">No shop matches.</p>}
          </div>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-3">
          <ListCard title="Buying from us, no login yet" sub="Biggest buyers first. A login lets them order and see their balance." count={noLogin.length}
            empty={data.booksLoading?.length ? 'Not checked yet: the books are still loading.' : 'Every shop billed lately already has a login.'} onAll={() => setAllNoLogin(true)} allLabel={`See all ${noLogin.length}`}>
            {noLogin.slice(0, 7).map((r) => (
              <Row key={`${r.firm}::${r.shop}`} name={shopName(r.shop)} line={where(r)} right={lakhs(r.yearSales)}
                action={<button type="button" className="btn-outline px-2.5 py-1 text-xs" onClick={() => onMakeLogin(r)}>Make login</button>} />
            ))}
          </ListCard>
          <ListCard title="Login made, never opened" sub="Set a new password and send it, or ask the salesman to set it up on their phone." count={never.length}
            empty="Every shop with a login has opened the app." onAll={() => onShops('never')}>
            {never.slice(0, 7).map((s) => (
              <Row key={s.id} name={shopName(s.shop)} line={`${where(s)} · made ${isoToTimeAgo(s.createdAt)}`} right={s.yearSales ? lakhs(s.yearSales) : undefined} onOpen={() => onOpenShop(s)}
                action={<button type="button" className="btn-outline px-2.5 py-1 text-xs" onClick={() => onOpenShop(s)}>New password</button>} />
            ))}
          </ListCard>
          <ListCard title="Gone quiet: no use in 30 days" sub="They used the app before. A message with an offer brings them back." count={quiet.length}
            empty="No shop has gone quiet." onAll={() => onShops('quiet30')}>
            {quiet.slice(0, 7).map((s) => (
              <Row key={s.id} name={shopName(s.shop)} line={`${where(s)} · last used ${s.lastSeenAt ? isoToTimeAgo(s.lastSeenAt) : '—'}`} right={s.yearSales ? lakhs(s.yearSales) : undefined} onOpen={() => onOpenShop(s)}
                action={<button type="button" className="btn-outline px-2.5 py-1 text-xs" onClick={() => onMessage(s)}>Message</button>} />
            ))}
          </ListCard>
        </div>
      )}

      <section className="card p-0">
        <header className="flex items-baseline justify-between border-b border-[var(--border)] px-4 py-3">
          <h3 className="text-sm font-bold text-[var(--text)]">In the app today</h3>
          <span className="text-xs tabular-nums text-[var(--text-4)]">{today.length} shop{today.length === 1 ? '' : 's'}</span>
        </header>
        {today.length ? (
          <div className="grid divide-y divide-[var(--border)] md:grid-cols-2 md:divide-y-0">
            {today.slice(0, 10).map((s) => {
              const did = Object.entries(s.areas30).filter(([a]) => a !== 'logout').sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a]) => AREA_LABEL[a] || a);
              return <Row key={s.id} name={shopName(s.shop)} line={`${s.town || s.company} · ${[...new Set(did)].join(', ') || 'opened'}`} right={s.lastSeenAt ? isoToTimeAgo(s.lastSeenAt) : ''} onOpen={() => onOpenShop(s)} />;
            })}
          </div>
        ) : <p className="px-4 py-6 text-center text-sm text-[var(--text-4)]">No shop has opened the app yet today.</p>}
      </section>
    </div>
  );
}

/** The shop app's own switch, and which products shops see. */
function AppSwitch() {
  const { user, permissions } = useAuth();
  const allowed = user?.role === 'Admin' || !!permissions?.changeSettings;
  const onlyOwn = useCompany((s) => s.profile.brand.shopsSeeOnlyOwn);
  const hasBrand = useHasOwnBrand();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => { if (allowed) companyRepo.settings().then((s: any) => setOn(s?.retailerPortalEnabled !== false)).catch(() => {}); }, [allowed]);
  if (!allowed || on === null) return null;
  const run = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); setNote(''); try { await fn(); setNote(done); } catch (e: any) { setNote(e?.message || 'Not saved.'); } finally { setBusy(false); } };
  const flip = () => { if (on && !confirm('Switch the shop app off? No shop can sign in or order until you switch it on.')) return; void run(async () => { await companyRepo.saveSettings({ retailerPortalEnabled: !on }); setOn(!on); }, on ? 'The shop app is off.' : 'The shop app is on.'); };
  return (
    <div className={`card flex flex-wrap items-center gap-x-5 gap-y-2 p-4 text-sm ${on ? '' : 'border-[var(--warn)]'}`}>
      <span className="font-semibold text-[var(--text)]">{on ? 'The shop app is on' : 'The shop app is off. Shops cannot sign in or order.'}</span>
      <button type="button" className={on ? 'btn-outline text-xs' : 'btn-primary text-xs'} disabled={busy} onClick={flip}>{on ? 'Switch off' : 'Switch on'}</button>
      {hasBrand && user?.role === 'Admin' && (
        <label className="flex items-center gap-2 text-[var(--text-3)]">Shops see
          <select className="input py-1 text-sm" value={onlyOwn ? 'own' : 'all'} disabled={busy} onChange={(e) => { const own = e.target.value === 'own'; void run(() => saveCompany({ brand: { shopsSeeOnlyOwn: own } }), 'Saved. Shops see it when they open the app again.'); }}>
            <option value="all">All our items</option><option value="own">Only {ownBrand()} items</option>
          </select>
        </label>
      )}
      {note && <span className="text-xs text-[var(--text-3)]">{note}</span>}
    </div>
  );
}

type Tab = 'overview' | 'message' | 'chats' | 'better' | 'shops' | 'featured' | 'wants' | 'schemes';
export function RetailerAppPage() {
  const [data, setData] = useState<Audience | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [params] = useSearchParams();
  const linkedTab = params.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(linkedTab && ['overview', 'message', 'chats', 'better', 'shops', 'featured', 'wants', 'schemes'].includes(linkedTab) ? linkedTab : 'overview');
  const linkedReport = Number(params.get('report')) || null;
  const linkedShop = params.get('shop') || undefined;
  const [preset, setPreset] = useState<Shop | null>(null);
  const [makeFor, setMakeFor] = useState<NoLoginRow | null>(null);
  const [openShop, setOpenShop] = useState<Shop | null>(null);
  const [shopsWho, setShopsWho] = useState<Who>('all');
  useEffect(() => {
    api().get<Audience & { ok: boolean }>(`/retailer-audience${tick ? '?fresh=1' : ''}`).then((u) => { setData(u); setError(''); }).catch((e) => setError(e?.message || 'Could not load.'));
  }, [tick]);
  const reload = () => setTick((t) => t + 1);
  const loadingBooks = data?.booksLoading || [];
  useEffect(() => {
    if (!data?.booksLoading?.length) return undefined;
    let live = true;
    const t = setTimeout(() => { api().get<Audience>('/retailer-audience').then((u) => { if (live) setData(u); }).catch(() => { if (live) setData((d) => d && { ...d }); }); }, 30_000);
    return () => { live = false; clearTimeout(t); };
  }, [data]);
  const shops = data?.rows || [];
  const message = (s: Shop) => { setOpenShop(null); setPreset({ ...s }); setTab('message'); };
  const needsShops = tab === 'overview' || tab === 'message' || tab === 'shops' || tab === 'wants';
  return (
    <div className="mx-auto max-w-[1280px] space-y-5 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-[family-name:var(--f-display)] text-2xl font-bold text-[var(--text)]">Retailer App</h1>
          <p className="text-sm text-[var(--text-3)]">Bring shops onto the app, keep them using it, and decide what they see first.</p>
        </div>
        <div className="flex items-center gap-3">
          {data?.builtAt && <span className="text-xs text-[var(--text-4)]">Counted {isoToTimeAgo(data.builtAt)}{data.stale ? ' · updating' : ''}</span>}
          <button type="button" className="btn-ghost text-sm" onClick={reload}>Refresh</button>
          <a className="btn-outline text-sm" href="/r" target="_blank" rel="noreferrer">Open the shops' app ↗</a>
        </div>
      </div>
      {error && <div className="card p-4 text-sm text-[var(--bad)]">Could not load the shops: {error} <button type="button" className="ml-2 font-semibold underline" onClick={reload}>Try again</button></div>}
      {needsShops && loadingBooks.length > 0 && <div className="card p-4 text-sm text-[var(--warn)]">The books of {loadingBooks.join(' and ')} are still loading after a restart. What those shops owe, "Owes money" and "Buying, no login yet" are not complete yet. This page fills in by itself.</div>}
      <AppSwitch />
      <Tabs value={tab} onChange={setTab} options={[
        { id: 'overview', label: 'Overview' }, { id: 'shops', label: 'Shops', n: data ? shops.length : undefined }, { id: 'message', label: 'Message shops' },
        { id: 'chats', label: 'Chats' }, { id: 'featured', label: 'Featured' }, { id: 'wants', label: 'What shops want' }, { id: 'better', label: 'Better elsewhere' }, { id: 'schemes', label: 'Schemes' },
      ]} />
      {needsShops && !data && !error ? (
        <div className="card space-y-3 p-6" aria-busy="true">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-[var(--surface-3)]" />)}</div>
          <p className="text-sm text-[var(--text-3)]">Counting the shops and their app use… The first count after a restart takes a few seconds.</p>
        </div>
      ) : (
        <>
          {tab === 'overview' && data && <Overview data={data} onMakeLogin={setMakeFor} onOpenShop={setOpenShop} onMessage={message} onShops={(who) => { setShopsWho(who); setTab('shops'); }} />}
          {tab === 'chats' && <ShopChatPanel key={linkedShop || ''} openShop={linkedShop} />}
          {tab === 'better' && <CompetitorReportsPanel key={linkedReport || 0} initialOpenId={linkedReport} />}
          {tab === 'message' && <MessageShops shops={shops} preset={preset} onSent={() => setPreset(null)} />}
          {tab === 'shops' && <Shops key={shopsWho} who={shopsWho} shops={shops} reload={reload} onMessage={message} />}
          {tab === 'featured' && <Featured />}
          {tab === 'wants' && <Wants shops={shops} />}
          {tab === 'schemes' && <Schemes />}
        </>
      )}
      {makeFor && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-6 pt-24" onClick={() => setMakeFor(null)}>
          <div className="w-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            <NewLogin preset={makeFor} shops={shops} onDone={reload} onClose={() => setMakeFor(null)} />
          </div>
        </div>
      )}
      {openShop && <ShopDrawer shop={openShop} onClose={() => setOpenShop(null)} onChanged={reload} onMessage={message} />}
    </div>
  );
}
