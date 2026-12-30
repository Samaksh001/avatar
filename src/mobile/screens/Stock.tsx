import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useCompany } from '../../app/company';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { stockRepo, warehouseRepo, type TallyPrice } from '../../data/repositories';
import { godownAsOf, godownLine } from '../godownText';
import { useSearch } from '../useSearch';
import { IconAlert, IconBox, IconTag } from '../../components/ui/Icons';
import { ProductMedia, shareLinesNow, useMediaReady } from '../ProductMedia';
import { openWhatsApp, shareProduct } from '../share';
import { BigButton, BottomSheet, FilterChips, InlineError, ListRow, SearchBar, SelectPill, Skeleton, EmptyState } from '../ui';
import { inr, inrExact } from '../../utils/format';
import { ProductSales } from '../../components/product/ProductSales';
import { ShowMore, partyPath, useCompanyKey, useShowMore } from '../owner';
import { useRegisterRefresh } from '../usePullToRefresh';
import { MORE_ITEMS } from '../nav';
import type { Role } from '../../types/iam';

interface StockRow { photo?: string; tallyRate?: TallyPrice; name: string; group: string; closingQty: number; closingVal: number; rate: number; openingQty: number; inwardQty: number; outwardQty: number; firm: string; items?: number; inStock?: number; valueOnly?: boolean; valueOnlyVal?: number }
type Status = 'all' | 'in' | 'out' | 'negative';
type Sort = 'value' | 'qty' | 'name';
const qty = (n: number) => (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const tallyDay = (d: string) => { const m = /^(\d{4})(\d{2})(\d{2})$/.exec(d || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
function PriceTag({ p }: { p: TallyPrice }) {
  return (
    <span className="inline-flex max-w-full items-baseline gap-1.5">
      <span className="font-semibold tabular-nums text-[var(--accent-text)]">{inrExact(p.rate)}</span>
      <span className="break-words text-[12px] text-[var(--text-3)]">{p.level}</span>
    </span>
  );
}

const SHORTCUTS = [
  { to: '/m/prices', label: 'Price list', icon: IconTag },
  { to: '/m/shortage', label: 'Shortages', icon: IconAlert },
  { to: '/m/dispatch', label: 'Dispatch', icon: IconBox },
];
function Shortcuts() {
  const nav = useNavigate();
  const { user } = useAuth();
  // A page this login may not open gets no button.
  const mayOpen = (to: string) => { const item = MORE_ITEMS.find((m) => m.to === to); return to !== '/m/prices' || !item || item.roles.includes(user?.role as Role); };
  const list = SHORTCUTS.filter((s) => mayOpen(s.to));
  return (
    <nav aria-label="Shortcuts" className={`grid gap-2 ${list.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
      {list.map((s) => (
        <button key={s.to} type="button" onClick={() => nav(s.to)}
          className="group flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-1.5 py-2 shadow-[var(--sh-1)] active:bg-[var(--surface-3)]">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)] transition-transform group-active:scale-95"><s.icon width={18} height={18} /></span>
          <span className="max-w-full break-words text-[12.5px] font-semibold text-[var(--text)]">{s.label}</span>
        </button>
      ))}
    </nav>
  );
}
function countWords(r: { items?: number; inStock?: number }, status: Status): string {
  const n = (v?: number) => Number(v || 0).toLocaleString('en-IN');
  const items = Number(r.items || 0);
  if (status === 'all') return `${n(r.inStock)} of ${n(items)} item${items === 1 ? '' : 's'} in stock`;
  const word = status === 'in' ? 'in stock' : status === 'out' ? 'out of stock' : 'below zero';
  return `${n(items)} item${items === 1 ? '' : 's'} ${word}`;
}
const box = 'overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]';
const STATUS: { key: Status; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'in', label: 'In stock' }, { key: 'out', label: 'Out of stock' }, { key: 'negative', label: 'Below zero' },
];

export default function Stock() {
  const { firm } = useApp();
  const qtyOnly = useAuth((st) => st.user?.role === 'Salesman');
  const noMoney = useAuth((st) => st.user?.role === 'Dispatcher');
  const [params, setParams] = useSearchParams();
  const brand = params.get('b');
  const group = params.get('grp');
  const status = (params.get('st') as Status) || 'all';
  const godown = params.get('gd') || '';
  const item = params.get('item');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('value');

  const set = (changes: Record<string, string | null>, push = true) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) if (v) p.set(k, v); else p.delete(k);
    setParams(p, { replace: !push });
    setQ('');
    page.reset();
  };

  const scope = useMemo(() => [
    ...(brand ? [{ field: 'rootStockGroup', values: [brand] }] : []),
    ...(group ? [{ field: 'directStockGroup', values: [group] }] : []),
    ...(status !== 'all' ? [{ field: 'stockStatus', values: [status] }] : []),
  ], [brand, group, status]);
  const level: 'brand' | 'group' | 'item' = !brand ? 'brand' : !group ? 'group' : 'item';
  const groupBy = level === 'brand' ? 'rootStockGroup' : level === 'group' ? 'directStockGroup' : 'stockItem';
  const sig = JSON.stringify(scope);

  const godowns = useAsync(() => warehouseRepo.godowns(firm).catch(() => null), [firm]);
  const list = useAsync(() => stockRepo.browse(firm, { groupBy, filters: scope, godown, limit: level === 'item' ? 500 : 0 }), [firm, groupBy, sig, godown]);
  const searched = useSearch(q, (query) => stockRepo.browse(firm, { groupBy: 'stockItem', search: query, filters: scope, godown, limit: 200 }), { minLength: 2, delay: 300 });
  useRegisterRefresh(list.reload);

  const searching = q.trim().length >= 2;
  const rows: StockRow[] = useMemo(() => {
    const base: StockRow[] = (searching ? searched.data?.rows : list.data?.rows) || [];
    const sorted = [...base];
    if (status === 'negative' && sort === 'value') sorted.sort((a, b) => (a.closingVal || 0) - (b.closingVal || 0));
    else if (sort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === 'qty') sorted.sort((a, b) => (b.closingQty || 0) - (a.closingQty || 0));
    return sorted;
  }, [searching, searched.data, list.data, sort, status]);
  const page = useShowMore(rows);
  const total = list.data?.total;
  const noValue = qtyOnly || !!list.data?.valuesHidden;
  const showingItems = searching || level === 'item';
  const godownNames: string[] = [...new Set(((godowns.data?.rows || []) as { name: string }[]).map((g) => g.name))];

  const onlyGroup = level === 'group' && !searching && !list.loading && list.data?.rows.length === 1 ? String(list.data.rows[0].name || '') : '';
  useEffect(() => { if (onlyGroup) set({ grp: onlyGroup }, false); }, [onlyGroup]); // eslint-disable-line react-hooks/exhaustive-deps

  const where = level === 'brand' ? 'Brands' : level === 'group' ? brand! : group!;
  const openItem = (name: string | null) => set({ item: name }, !!name);

  return (
    <div className="space-y-3">
      <SearchBar value={q} onChange={(v) => { setQ(v); page.reset(); }} placeholder={level === 'brand' ? 'Search any item' : `Search in ${where}`} />
      <Shortcuts />
      <FilterChips<Status> value={status} onChange={(s) => set({ st: s === 'all' ? null : s }, false)} options={STATUS} />

      { }
      <div className="flex min-h-11 min-w-0 items-center gap-x-1 px-1 text-[13.5px]">
          {level !== 'brand' && <button onClick={() => set({ b: null, grp: null })} className="min-h-11 shrink-0 font-semibold text-[var(--accent-text)]">Brands</button>}
          {level === 'item' && <><span className="text-[var(--text-4)]">›</span><button onClick={() => set({ grp: null })} className="min-h-11 min-w-0 max-w-[40%] break-words font-semibold text-[var(--accent-text)]">{brand}</button></>}
          {level !== 'brand' && <span className="text-[var(--text-4)]">›</span>}
          <span className="min-w-0 break-words font-semibold text-[var(--text)]">{where}</span>
      </div>

      <section className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-3 shadow-[var(--sh-1)]">
        <div className="text-[12.5px] text-[var(--text-3)]">{status === 'all' ? (noValue ? 'Stock' : 'Stock value') : STATUS.find((s) => s.key === status)!.label}{godown ? ` · ${godown}` : ''}</div>
        {noValue ? (
          <div className="flex flex-wrap items-baseline gap-x-2 pt-0.5">
            <span className="font-[family-name:var(--f-display)] text-[30px] font-semibold leading-none tabular-nums text-[var(--text)]">{list.loading && !total ? '…' : Number((status === 'all' ? total?.inStock : total?.items) || 0).toLocaleString('en-IN')}</span>
            <span className="text-[13.5px] text-[var(--text-3)]">{total ? (status === 'all' ? `of ${Number(total.items || 0).toLocaleString('en-IN')} items in stock` : countWords(total, status).replace(/^[\d,]+ /, '')) : ''}</span>
          </div>
        ) : <div className="font-[family-name:var(--f-display)] text-[24px] font-semibold leading-tight tabular-nums text-[var(--text)]">{list.loading && !total ? '…' : inr(total?.closingVal)}</div>}
        {!noValue && <div className="text-[12.5px] text-[var(--text-3)]">{total ? countWords(total, status) : ''}</div>}
        { }
        {!noValue && total?.valueOnly && !godown && (
          <div className="mt-1 text-[12px] text-[var(--warn)]">Includes {inr(total.valueOnly.value)} on {total.valueOnly.items} {total.valueOnly.items === 1 ? 'line' : 'lines'} with value but no quantity{total.valueOnly.names?.[0] ? ` (${total.valueOnly.names[0].name}…)` : ''}. It is counted in the total, as in Tally.</div>
        )}
        {godownNames.length > 1 && !qtyOnly && (
          <div className="mt-2.5 flex">
            <SelectPill label="Godown" className="min-w-0 max-w-full" value={godown} onChange={(g) => set({ gd: g || null }, false)}
              options={[{ key: '', label: 'All godowns' }, ...godownNames.map((g) => ({ key: g, label: g }))]} />
          </div>
        )}
      </section>

      {showingItems && rows.length > 1 && (
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="text-[13px] text-[var(--text-3)]">{searching ? `${rows.length.toLocaleString('en-IN')} found` : `${rows.length.toLocaleString('en-IN')} items`}</div>
          <SelectPill<Sort> label="Sort" value={sort} onChange={setSort} options={[{ key: 'value', label: noValue ? 'Main items first' : 'Most value' }, { key: 'qty', label: 'Most quantity' }, { key: 'name', label: 'A to Z' }]} />
        </div>
      )}

      {(searching ? searched.loading && !searched.data : list.loading && !list.data) ? <Skeleton rows={8} /> : list.error && !searching ? <InlineError error={list.error} onRetry={list.reload} /> : rows.length === 0 ? (
        <EmptyState icon="search" title={searching ? 'No item found' : status === 'all' ? 'Nothing here' : `Nothing ${STATUS.find((s) => s.key === status)!.label.toLowerCase()} here`}
          sub={searching ? 'Try fewer letters, or part of the item code.' : undefined} />
      ) : (
        <>
          <div className={box}>
            {page.visible.map((r) => showingItems ? (
              <ListRow key={`${r.firm}-${r.name}`} title={r.name} subtitle={noValue ? (r.tallyRate && !noMoney ? <PriceTag p={r.tallyRate} /> : r.group) : r.valueOnly ? 'Value but no quantity' : searching ? r.group : r.rate ? `${inrExact(r.rate)} each` : undefined}
                leading={r.photo ? <img src={r.photo} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-[var(--r-md)] bg-white object-contain" /> : undefined}
                right={<span className={`tabular-nums ${r.closingQty < 0 ? 'text-[var(--bad)]' : ''}`}>{qty(r.closingQty)}</span>}
                rightSub={noValue ? 'in stock' : <span className="tabular-nums">{inr(r.closingVal)}</span>}
                onClick={() => openItem(r.name)} />
            ) : (
              <ListRow key={r.name} title={r.name}
                subtitle={countWords(r, status)}
                right={noValue ? undefined : <span className="tabular-nums">{inr(r.closingVal)}</span>}
                onClick={() => (level === 'brand' ? set({ b: r.name, grp: null }) : set({ grp: r.name }))} />
            ))}
          </div>
          <ShowMore more={page.more} onClick={page.showMore} />
        </>
      )}
      <ItemSheet name={item} onClose={() => openItem(null)} known={rows.find((r) => r.name === item) || null} />
    </div>
  );
}

function TallyPrices({ rows, loading }: { rows?: { firm: string; qty: number | null; prices: TallyPrice[]; godowns?: Record<string, number>; godownsAt?: string | null }[]; loading: boolean }) {
  if (loading && !rows) return <Skeleton rows={2} />;
  const shown = (rows || []).filter((c) => c.prices.length || godownLine(c.godowns));
  if (!shown.length) return <div className="text-[13px] text-[var(--text-3)]">Tally has no price list for this item.</div>;
  return (
    <div className="space-y-4">
      {shown.map((c) => {
        const split = Object.entries(c.godowns || {}).filter(([, n]) => Math.abs(Number(n) || 0) > 0.0005).sort((a, b) => Number(b[1]) - Number(a[1]));
        return (
          <div key={c.firm} className="space-y-3">
            {shown.length > 1 && <div className="text-[12px] font-semibold text-[var(--text-3)]">{c.firm}</div>}
            {split.length > 0 && (
              <div>
                <div className="pb-1.5 text-[14px] font-semibold text-[var(--text-2)]">By godown</div>
                <div className="flex flex-wrap gap-1.5">
                  {split.map(([g, n]) => (
                    <span key={g} className="inline-flex items-baseline gap-1.5 rounded-full border border-[var(--border-soft)] bg-[var(--surface)] px-3 py-1.5 text-[13px]">
                      <span className="text-[var(--text-2)]">{g}</span><span className="font-semibold tabular-nums text-[var(--text)]">{qty(Number(n))}</span>
                    </span>
                  ))}
                </div>
                <div className="pt-1 text-[11.5px] text-[var(--text-4)]">{godownAsOf(c.godownsAt)}</div>
              </div>
            )}
            { }
            {(c.prices.length > 1 || (shown.length > 1 && c !== shown[0])) && <div>
              <div className="pb-1.5 text-[14px] font-semibold text-[var(--text-2)]">All Tally prices</div>
              {c.prices.length ? (
                <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
                  {c.prices.map((p, i) => (
                    <div key={p.level} className={`flex items-center gap-3 px-3.5 py-2.5 ${i ? 'border-t border-[var(--border-soft)]' : ''}`}>
                      <div className="min-w-0 flex-1">
                        <div className="break-words text-[14px] font-medium text-[var(--text)]">{p.level}</div>
                        {tallyDay(p.asOfDate) && <div className="text-[11.5px] text-[var(--text-4)]">Since {tallyDay(p.asOfDate)}</div>}
                      </div>
                      <div className={`shrink-0 text-[15px] font-semibold tabular-nums ${i === 0 ? 'text-[var(--accent-text)]' : 'text-[var(--text)]'}`}>{inrExact(p.rate)}</div>
                    </div>
                  ))}
                </div>
              ) : <div className="text-[13px] text-[var(--text-3)]">No price list in Tally for this item.</div>}
            </div>}
          </div>
        );
      })}
    </div>
  );
}

function ItemSheet({ name, known, onClose }: { name: string | null; known: StockRow | null; onClose: () => void }) {
  const { firm } = useApp();
  const qtyOnly = useAuth((st) => st.user?.role === 'Salesman');
  const nav = useNavigate();
  const keyFor = useCompanyKey();
  const open = !!name;
  const row = useAsync<StockRow | null>(async () => {
    if (!name) return null;
    if (known) return known;
    const res = await stockRepo.page(firm, name, 20);
    return (res?.rows || []).find((r: StockRow) => r.name === name) || (res?.rows || [])[0] || null;
  }, [firm, name, known?.name]);
  const card = useAsync(() => (name ? stockRepo.itemPrices(firm, name).catch(() => null) : Promise.resolve(null)), [firm, name]);
  const role = useAuth((st) => st.user?.role);
  const r0 = row.data;
  const avatar = !!r0 && (!!r0.photo || /avatar/i.test(`${r0.name} ${r0.group}`));
  useMediaReady();
  const sharing = useRef(false);
  const [shareMsg, setShareMsg] = useState('');
  const [linking, setLinking] = useState('');
  useEffect(() => { setShareMsg(''); }, [name]);
  const send = async (from: 'WhatsApp' | 'Share', go: (text: string) => unknown) => {
    if (!r0 || sharing.current) return;
    sharing.current = true;
    try { await go(`${r0.name}\n— ${useCompany.getState().profile.app.name}${await shareLinesNow(r0.name, r0.name, (w) => setLinking(w ? from : ''))}`); } finally { sharing.current = false; }
  };
  const mayReadSales = role !== 'Dispatcher';
  const r = row.data;

  return (
    <BottomSheet open={open} onClose={onClose} title={name || 'Item'}
      footer={avatar ? (
        <div>
          <div className="grid grid-cols-2 gap-2">
            <BigButton onClick={() => { void send('WhatsApp', (text) => openWhatsApp(null, text)); }}>{linking === 'WhatsApp' ? 'Getting the link…' : 'WhatsApp'}</BigButton>
            <BigButton tone="ghost" onClick={() => { void send('Share', (text) => shareProduct(r0!.name, text, r0!.photo).then((o) => setShareMsg(o === 'copied' ? 'Copied.' : '')).catch(() => setShareMsg('Could not share from this phone.'))); }}>{linking === 'Share' ? 'Getting the link…' : 'Share'}</BigButton>
          </div>
          {shareMsg && <div role="status" className="mt-1.5 text-center text-[12.5px] text-[var(--text-3)]">{shareMsg}</div>}
        </div>
      ) : undefined}>
      {row.loading ? <Skeleton rows={3} /> : !r ? <div className="text-[13px] text-[var(--text-3)]">This item is not in the stock summary.</div> : (
        <div className="space-y-4">
          {r.photo && <img src={r.photo} alt={r.name} className="mx-auto h-44 w-44 rounded-[var(--r-lg)] bg-white object-contain" />}
          {(r.photo || /avatar/i.test(`${r.name} ${r.group}`)) && <ProductMedia code={r.name} name={r.name} />}
          <div className="text-[13px] font-medium text-[var(--text-3)]">{r.group}</div>
          { }
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-3.5 py-3">
              <div className="text-[12px] text-[var(--text-3)]">In stock</div>
              <div className={`font-[family-name:var(--f-display)] text-[26px] font-semibold leading-tight tabular-nums ${r.closingQty < 0 ? 'text-[var(--bad)]' : 'text-[var(--text)]'}`}>{qty(r.closingQty)}</div>
            </div>
            <div className="rounded-[var(--r-lg)] border border-[var(--accent-line)] bg-[var(--accent-soft)] px-3.5 py-3">
              <div className="break-words text-[12px] text-[var(--accent-text)]">{(card.data?.rows?.[0]?.prices[0] || r.tallyRate)?.level || 'Tally price'}</div>
              <div className="font-[family-name:var(--f-display)] text-[26px] font-semibold leading-tight tabular-nums text-[var(--accent-text)]">{(card.data?.rows?.[0]?.prices[0] || r.tallyRate) ? inrExact((card.data?.rows?.[0]?.prices[0] || r.tallyRate)!.rate) : card.loading ? '…' : '—'}</div>
              {tallyDay((card.data?.rows?.[0]?.prices[0] || r.tallyRate)?.asOfDate || '') && <div className="text-[11.5px] text-[var(--accent-text)] opacity-80">Since {tallyDay((card.data?.rows?.[0]?.prices[0] || r.tallyRate)!.asOfDate)}</div>}
            </div>
          </div>
          {!qtyOnly && r.closingVal != null && <div className="text-[12.5px] text-[var(--text-3)]">Value {inr(r.closingVal)}{r.rate ? ` · cost ${inrExact(r.rate)} each` : ''}</div>}
          <div className="text-[12.5px] text-[var(--text-3)]">Opening {qty(r.openingQty)} · in {qty(r.inwardQty)} · out {qty(r.outwardQty)} (this financial year)</div>
          <TallyPrices rows={card.data?.rows} loading={card.loading} />
          { }
          {mayReadSales && name && <ProductSales key={name} firm={firm} item={name} onShop={(shop, book) => { onClose(); nav(partyPath(keyFor(book), shop)); }} />}
        </div>
      )}
    </BottomSheet>
  );
}
