import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, NavLink, Route, Routes, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../app/useAuth';
import { useCompany } from '../app/company';
import { useAsync } from '../app/useAsync';
import { useDeviceTheme } from '../mobile/useDeviceTheme';
import { shareFile } from '../mobile/share';
import { BigButton, BottomSheet, EmptyState, Field, FilterChips, Group, InlineError, ListRow, MCard, MInput, MTextarea, Notice, SearchBar, Skeleton, StatTile, Stepper } from '../mobile/ui';
import { IconBox, IconHome, IconLock, IconReceipt, IconUsers } from '../components/ui/Icons';
import { displayDate, inr, inrExact } from '../utils/format';
import { indiaIsoDate } from '../utils/indiaDate';
import { brandApi, type BrandBill, type BrandLine } from './brandApi';
import { brandPdf } from './brandPdf';

const has = (text: string, q: string) => q.toLowerCase().split(/\s+/).every((w) => text.toLowerCase().includes(w));
const SHOWN = 100;
const shopUrl = (page: string, r: { firm: string; name: string }) => `/brand/${page}?${new URLSearchParams({ company: r.firm, shop: r.name })}`;
const amountTone = (n: number) => (n < 0 ? 'red' as const : 'ink' as const);

function Locked({ count }: { count: number }) {
  if (!count) return null;
  return (
    <div className="flex items-center gap-3 border-t border-[var(--border-soft)] bg-[var(--surface-2)] px-4 py-3 text-[13px] text-[var(--text-3)]">
      <IconLock width={18} height={18} className="shrink-0" />
      <span>{count} other item{count === 1 ? '' : 's'} locked. This login shows only your company's items.</span>
    </div>
  );
}
function Loaded<T>({ state, children }: { state: { data: T | null; error: string | null; reload: () => void }; children: (data: T) => React.ReactNode }) {
  if (state.error) return <InlineError error={state.error} onRetry={state.reload} />;
  return state.data ? <>{children(state.data)}</> : <Skeleton rows={6} />;
}
function More({ total }: { total: number }) {
  return total > SHOWN ? <div className="px-4 py-3 text-[13px] text-[var(--text-3)]">Showing {SHOWN} of {total}. Search to find the rest.</div> : null;
}
const Lines = ({ items }: { items: BrandLine[] }) => (
  <>{items.map((l, i) => <ListRow key={i} title={l.name} subtitle={`${l.qty} ${l.unit}${l.rate ? ` at ${inrExact(l.rate)}` : ''}`} right={inrExact(l.amount)} tone={amountTone(l.amount)} />)}</>
);

function BillSheet({ bill, onClose }: { bill: BrandBill | null; onClose: () => void }) {
  return (
    <BottomSheet open={!!bill} onClose={onClose} title={bill ? `${bill.kind} ${bill.no}` : ''}>
      {bill && <BillBody bill={bill} />}
    </BottomSheet>
  );
}
function BillBody({ bill }: { bill: BrandBill }) {
  const { user } = useAuth();
  const state = useAsync(() => brandApi.bill(bill.book, bill.id), [bill.book, bill.id]);
  const share = usePdf();
  return (
    <Loaded state={state}>{(b) => (
      <div className="space-y-3 pb-2">
        <div className="text-[14px] text-[var(--text-2)]">{b.shop}<div className="text-[13px] text-[var(--text-3)]">{displayDate(b.date)}, {b.firm}</div></div>
        <div className="grid grid-cols-2 gap-2">
          <StatTile label="Your items" value={inrExact(b.own)} sub="with tax" />
          <StatTile label="Full bill" value={inrExact(b.total)} sub="all items, with tax" />
        </div>
        <MCard><Lines items={b.items} /><Locked count={b.locked} /></MCard>
        {share.error && <Notice tone="red">{share.error}</Notice>}
        <BigButton busy={share.busy} onClick={() => share.send(`Bill-${b.no}`, { firm: b.firm, shop: b.shop, brands: (user?.brandAccess || []).join(', '), heading: `${b.kind} ${b.no}`, period: displayDate(b.date), rows: [b] })}>Share as PDF</BigButton>
      </div>
    )}</Loaded>
  );
}
function usePdf() {
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const send = async (name: string, what: Parameters<typeof brandPdf>[0]) => {
    setBusy(true); setError('');
    try { const r = await shareFile(await brandPdf(what), `${name.replace(/[^A-Za-z0-9-]+/g, '-')}.pdf`, 'application/pdf', `${what.heading}, ${what.shop}`); if (r === 'unsupported') setError('This phone could not share the PDF.'); }
    catch { setError('The PDF could not be made. Try again.'); }
    setBusy(false);
  };
  return { busy, error, send };
}

function Home() {
  const go = useNavigate();
  const { user, logout } = useAuth();
  const state = useAsync(() => brandApi.home(), []);
  return (
    <div className="space-y-4">
      <Loaded state={state}>{(h) => (
        <>
          {!h.brands.length && <Notice>No company is ticked for this login yet. Ask the Avatar office to tick it.</Notice>}
          <div className="grid grid-cols-2 gap-2">
            <StatTile label="Sales this month" value={inr(h.month)} sub={`Last month ${inr(h.lastMonth)}`} />
            <StatTile label="Sales today" value={inr(h.today)} sub="less returns, with tax" />
          </div>
          <Group title="Top shops this month">
            {h.topShops.map((s) => <ListRow key={`${s.firm}|${s.name}`} title={s.name} subtitle={s.firm} right={inr(s.amount)} tone={amountTone(s.amount)} onClick={() => go(shopUrl('shop', s))} />)}
            {!h.topShops.length && <EmptyState title="No sales yet this month" />}
          </Group>
          <Group title="Top items this month">
            {h.topItems.map((s) => <ListRow key={s.name} title={s.name} subtitle={`${s.qty} ${s.unit || ''}`} right={inr(s.amount)} tone={amountTone(s.amount)} />)}
            {!h.topItems.length && <EmptyState title="No items sold yet this month" />}
          </Group>
        </>
      )}</Loaded>
      <Group title={user?.name}><ListRow title="Sign out" onClick={() => { void logout(); }} /></Group>
    </div>
  );
}

function Shops() {
  const go = useNavigate();
  const [q, setQ] = useState('');
  const state = useAsync(() => brandApi.shops(), []);
  return (
    <div className="space-y-3">
      <SearchBar value={q} onChange={setQ} placeholder="Search shops" />
      <Loaded state={state}>{({ rows }) => {
        const found = rows.filter((r) => has(r.name, q));
        return (
          <MCard>
            {found.slice(0, SHOWN).map((r) => <ListRow key={`${r.firm}|${r.name}`} title={r.name} subtitle={`${r.firm}, last bill ${displayDate(r.last)}`} right={inr(r.month)} rightSub="this month" tone={amountTone(r.month)} onClick={() => go(shopUrl('shop', r))} />)}
            <More total={found.length} />
            {!found.length && <EmptyState title={q ? 'No shop found' : 'No shops yet'} sub={q ? 'Check the spelling, or type less.' : 'Shops that buy your company\'s items show here.'} />}
          </MCard>
        );
      }}</Loaded>
    </div>
  );
}

function useShop() { const [sp] = useSearchParams(); return { company: sp.get('company') || '', shop: sp.get('shop') || '' }; }

function Shop() {
  const go = useNavigate(); const { company, shop } = useShop();
  const [tab, setTab] = useState<'items' | 'bills'>('items'); const [bill, setBill] = useState<BrandBill | null>(null);
  const state = useAsync(() => brandApi.shop(company, shop), [company, shop]);
  const here = { firm: company, name: shop };
  return (
    <div className="space-y-3">
      <div><h1 className="text-[19px] font-bold leading-snug text-[var(--text)]">{shop}</h1><div className="text-[13px] text-[var(--text-3)]">{company}</div></div>
      <div className="grid grid-cols-2 gap-2">
        <BigButton onClick={() => go(shopUrl('order', here))}>New order</BigButton>
        <BigButton tone="ghost" onClick={() => go(shopUrl('statement', here))}>Statement</BigButton>
      </div>
      <FilterChips fit options={[{ key: 'items', label: 'Items bought' }, { key: 'bills', label: 'Bills' }]} value={tab} onChange={setTab} />
      <Loaded state={state}>{(d) => (tab === 'items' ? (
        <MCard>
          {d.items.map((s) => <ListRow key={s.name} title={s.name} subtitle={`${s.qty} ${s.unit || ''}`} right={inr(s.amount)} tone={amountTone(s.amount)} />)}
          <Locked count={d.locked} />
        </MCard>
      ) : (
        <MCard>
          {d.bills.map((b) => <ListRow key={`${b.book}|${b.id}`} title={`${b.kind === 'Return' ? 'Return ' : ''}${b.no}`} subtitle={displayDate(b.date)} right={inrExact(b.own)} rightSub={`Full bill ${inrExact(b.total)}`} tone={amountTone(b.own)} onClick={() => setBill(b)} />)}
          {d.bills.length >= 200 && <div className="px-4 py-3 text-[13px] text-[var(--text-3)]">The newest 200 bills. Older ones are in the statement.</div>}
        </MCard>
      ))}</Loaded>
      <BillSheet bill={bill} onClose={() => setBill(null)} />
    </div>
  );
}

function Statement() {
  const { company, shop } = useShop();
  const now = indiaIsoDate();
  const [from, setFrom] = useState(`${now.slice(0, 7)}-01`); const [to, setTo] = useState(now); const [bill, setBill] = useState<BrandBill | null>(null);
  const share = usePdf();
  const state = useAsync(() => brandApi.statement(company, shop, from.replace(/-/g, ''), to.replace(/-/g, '')), [company, shop, from, to]);
  return (
    <div className="space-y-3">
      <div><h1 className="text-[19px] font-bold leading-snug text-[var(--text)]">{shop}</h1><div className="text-[13px] text-[var(--text-3)]">{company}</div></div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="From"><MInput type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} /></Field>
        <Field label="To"><MInput type="date" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} /></Field>
      </div>
      <Loaded state={state}>{(d) => (
        <>
          <div className="grid grid-cols-2 gap-2">
            <StatTile label="Your items" value={inrExact(d.own)} sub="less returns" />
            <StatTile label="Full bills" value={inrExact(d.total)} sub="all items on them" />
          </div>
          <MCard>
            {d.rows.map((b) => <ListRow key={`${b.book}|${b.id}`} title={`${b.kind === 'Return' ? 'Return ' : ''}${b.no}`} subtitle={displayDate(b.date)} right={inrExact(b.own)} rightSub={`Full bill ${inrExact(b.total)}`} tone={amountTone(b.own)} onClick={() => setBill(b)} />)}
            {!d.rows.length && <EmptyState title="No bills in these dates" sub="Choose an earlier From date." />}
          </MCard>
          {share.error && <Notice tone="red">{share.error}</Notice>}
          {d.rows.length > 0 && <BigButton busy={share.busy} onClick={() => share.send(`Statement-${d.name}`, { firm: d.firm, shop: d.name, brands: d.brands.join(', '), heading: 'Statement', period: `${displayDate(d.from)} to ${displayDate(d.to)}`, rows: d.rows })}>Share as PDF</BigButton>}
        </>
      )}</Loaded>
      <BillSheet bill={bill} onClose={() => setBill(null)} />
    </div>
  );
}

function Stock() {
  const [q, setQ] = useState('');
  const state = useAsync(() => brandApi.stock(), []);
  return (
    <div className="space-y-3">
      <SearchBar value={q} onChange={setQ} placeholder="Search items" />
      <Loaded state={state}>{({ rows }) => {
        const found = rows.filter((r) => has(`${r.name} ${r.group}`, q));
        return (
          <MCard>
            {found.slice(0, SHOWN).map((r) => <ListRow key={`${r.firm}|${r.name}`} title={r.name} subtitle={r.firm} right={r.qty > 0 ? `${r.qty} ${r.unit}` : 'Out of stock'} tone={r.qty > 0 ? 'ink' : 'red'} />)}
            <More total={found.length} />
            {!found.length && <EmptyState title="No item found" sub="Check the spelling, or type less." />}
          </MCard>
        );
      }}</Loaded>
    </div>
  );
}

function NewOrder() {
  const go = useNavigate(); const { company, shop } = useShop();
  const [q, setQ] = useState(''); const [cart, setCart] = useState<Record<string, number>>({}); const [open, setOpen] = useState(false);
  const [note, setNote] = useState(''); const [quote, setQuote] = useState<BrandLine[] | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const requestId = useRef(globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const state = useAsync(() => brandApi.stock(), []);
  const rows = useMemo(() => (state.data?.rows || []).filter((r) => r.firm === company), [state.data, company]);
  const items = Object.entries(cart).filter(([, n]) => n > 0).map(([name, qty]) => ({ name, qty }));
  const review = async () => {
    setOpen(true); setQuote(null); setError('');
    try { setQuote((await brandApi.quote({ company, shop, items })).items); } catch (e) { setError((e as Error).message); }
  };
  const send = async () => {
    setBusy(true); setError('');
    try { await brandApi.place({ company, shop, items, note, requestId: requestId.current }); go('/brand/orders', { replace: true }); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const found = rows.filter((r) => has(`${r.name} ${r.group}`, q));
  return (
    <div className="space-y-3 pb-20">
      <div><h1 className="text-[19px] font-bold leading-snug text-[var(--text)]">New order</h1><div className="text-[13px] text-[var(--text-3)]">{shop}, {company}</div></div>
      <SearchBar value={q} onChange={setQ} placeholder="Search items" />
      <Loaded state={state}>{() => (
        <MCard>
          {found.slice(0, SHOWN).map((r) => (
            <div key={r.name} className="flex items-center gap-3 border-b border-[var(--border-soft)] px-4 py-3 last:border-0">
              <div className="min-w-0 flex-1"><div className="break-words text-[15px] font-semibold leading-snug text-[var(--text)]">{r.name}</div><div className={`text-[13px] ${r.qty > 0 ? 'text-[var(--text-3)]' : 'text-[var(--red)]'}`}>{r.qty > 0 ? `${r.qty} ${r.unit} in stock` : 'Out of stock'}</div></div>
              <Stepper value={cart[r.name] || 0} onChange={(n) => setCart((c) => ({ ...c, [r.name]: n }))} confirmAbove={1000} />
            </div>
          ))}
          <More total={found.length} />
          {!found.length && <EmptyState title="No item found" sub="Check the spelling, or type less." />}
        </MCard>
      )}</Loaded>
      {items.length > 0 && <div className="sticky bottom-3"><BigButton onClick={review}>Check order ({items.length} item{items.length === 1 ? '' : 's'})</BigButton></div>}
      <BottomSheet open={open} onClose={() => setOpen(false)} title="Check order"
        footer={<BigButton onClick={send} busy={busy} disabled={!quote}>Send order to the office</BigButton>}>
        <div className="space-y-3 pb-2">
          {error && <Notice tone="red" role="alert">{error}</Notice>}
          {!quote && !error && <Skeleton rows={3} />}
          {quote && (
            <>
              <MCard><Lines items={quote} /><ListRow title="Total" right={inrExact(quote.reduce((s, l) => s + l.amount, 0))} /></MCard>
              {quote.some((l) => !l.rate) && <Notice>Items without a rate are priced by the office.</Notice>}
            </>
          )}
          <Field label="Note for the office"><MTextarea rows={2} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
      </BottomSheet>
    </div>
  );
}

function Orders() {
  const state = useAsync(() => brandApi.orders(), []);
  return (
    <Loaded state={state}>{({ rows }) => (
      <div className="space-y-3">
        {rows.map((o) => (
          <Group key={o.id} title={`${o.no}, ${o.shop}`}>
            <ListRow title={o.status} subtitle={`${displayDate(o.date)}, ${o.firm}`} right={inrExact(o.items.reduce((s, l) => s + l.amount, 0))} />
            <Lines items={o.items} /><Locked count={o.locked} />
          </Group>
        ))}
        {!rows.length && <EmptyState title="No orders yet" sub="Open a shop and tap New order." />}
      </div>
    )}</Loaded>
  );
}

const TABS = [
  { to: '/brand', label: 'Home', icon: IconHome }, { to: '/brand/shops', label: 'Shops', icon: IconUsers },
  { to: '/brand/stock', label: 'Stock', icon: IconBox }, { to: '/brand/orders', label: 'Orders', icon: IconReceipt },
];
export default function BrandApp() {
  useDeviceTheme();
  const { user } = useAuth();
  const brands = (user?.brandAccess || []).join(', ');
  useEffect(() => { document.title = brands || useCompany.getState().profile.app.name; }, [brands]);
  return (
    <div className="m-shell flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <header className="border-b border-[var(--border-soft)] bg-[var(--surface)] px-4 py-3" style={{ paddingTop: 'calc(12px + env(safe-area-inset-top))' }}>
        <div className="truncate text-[17px] font-bold">{brands || 'Company salesman'}</div>
      </header>
      <main id="m-scroll" className="relative flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto max-w-[560px] px-3 pb-10 pt-3">
          <Routes>
            <Route path="/brand" element={<Home />} /><Route path="/brand/shops" element={<Shops />} /><Route path="/brand/shop" element={<Shop />} />
            <Route path="/brand/statement" element={<Statement />} /><Route path="/brand/order" element={<NewOrder />} />
            <Route path="/brand/stock" element={<Stock />} /><Route path="/brand/orders" element={<Orders />} />
            <Route path="*" element={<Navigate to="/brand" replace />} />
          </Routes>
        </div>
      </main>
      <nav aria-label="Main" className="sticky bottom-0 z-30 border-t border-[var(--border-soft)] bg-[var(--surface)]" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="flex">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end className={({ isActive }) => `flex min-h-[67px] flex-1 flex-col items-center justify-center gap-1 pb-1.5 pt-2 text-[11.5px] font-semibold ${isActive ? 'text-[var(--text)]' : 'text-[var(--text-3)]'}`}>
              {({ isActive }) => <><span className={`grid h-8 w-14 place-items-center rounded-full ${isActive ? 'bg-[var(--accent-soft-2)] text-[var(--accent-text)]' : ''}`}><t.icon width={22} height={22} /></span>{t.label}</>}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
