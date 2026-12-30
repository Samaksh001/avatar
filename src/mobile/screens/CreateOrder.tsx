import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { submitWrite } from '../offline/outbox';
import { savedShopRates } from '../offline/savedRates';
import type { PickRate } from '../pickCart';
import { useProductSearch, useRetailerSearch, shopLine } from '../useSearch';
import { godownLine } from '../godownText';
import { useAsync } from '../../app/useAsync';
import { hapticConfirm } from '../haptics';
import type { NewOrderItemInput } from '../../types/orderManagement';
import {
  SearchBar, MCard, ListRow, BottomSheet, BigButton, Stepper, Field, MInput, EmptyState, Pill, InlineError,
  FirmWriteNotice,
} from '../ui';
import { inr, isoToTimeAgo, todayIndiaYmd, inrExact } from '../../utils/format';
import { isOpenOrder } from '../../utils/openOrders';
import { rateSourceLabel, shopRateOf, type ShopRate } from '../../utils/rateSource';

interface CartLine extends NewOrderItemInput { key: string; availableStock?: number; rateFor?: string; rateSrc?: string }
type PickedProduct = Omit<CartLine, 'key'>;

const savedDraftKey = (userId?: number) => `avatar-mobile-order-draft-v1:${userId ?? 'anonymous'}`;

export default function CreateOrder() {
  const { firm } = useApp();
  const { user } = useAuth();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [retailer, setRetailer] = useState(sp.get('retailer') || '');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [pickRetailer, setPickRetailer] = useState(false);
  const [addProduct, setAddProduct] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; msg: string; ref?: string } | null>(null);

  useEffect(() => {
    const raw = localStorage.getItem(savedDraftKey(user?.id));
    if (!raw) return;
    try {
      const d = JSON.parse(raw);
      if (d.ownerUserId && d.ownerUserId !== user?.id) return;
      if (d.firm && d.firm !== firm) return;
      if (d.retailer && !sp.get('retailer')) setRetailer(d.retailer);
      if (Array.isArray(d.items)) setCart(d.items.map((it: PickedProduct, i: number) => ({ ...it, key: `d${i}` })));
    } catch {  }
  }, []); // eslint-disable-line

  useEffect(() => {
    if (!user?.id || (!retailer && cart.length === 0)) return;
    localStorage.setItem(savedDraftKey(user.id), JSON.stringify({
      ownerUserId: user.id, firm, retailer, items: cart.map(({ key, ...item }) => item), savedAt: new Date().toISOString(),
    }));
  }, [user?.id, firm, retailer, cart]);

  const toRate = [...new Set(cart.filter((l) => (l.rateFor || '') !== retailer).map((l) => l.stockItemName))].slice(0, 200).join('\n');
  useEffect(() => {
    if (!retailer || !toRate || !firm || firm === '__combined__') return;
    let alive = true;
    const set = (rates: Record<string, ShopRate>) => {
      if (!alive) return;
      const names = new Set(toRate.split('\n'));
      setCart((c) => c.map((l) => {
        if (!names.has(l.stockItemName) || l.rateFor === retailer) return l;
        const r = rates[l.stockItemName];
        return { ...l, rate: r?.rate || 0, amount: l.quantity * (r?.rate || 0), rateSrc: r ? rateSourceLabel(r.rate, r.src, r.level) : undefined, rateFor: retailer };
      }));
    };
    orderManagementRepo.priceLookupBatch(firm, toRate.split('\n'), retailer)
      .then((b) => set(Object.fromEntries((b.rows || []).map((row) => [row.itemName, shopRateOf(row)]))))
      .catch(() => savedShopRates(firm, retailer, toRate.split('\n')).catch(() => ({})).then((kept) => set(kept as Record<string, ShopRate>)));
    return () => { alive = false; };
  }, [firm, retailer, toRate]);

  const total = useMemo(() => cart.reduce((a, l) => a + l.quantity * l.rate, 0), [cart]);
  const totalQty = useMemo(() => cart.reduce((a, l) => a + l.quantity, 0), [cart]);

  const dupCheck = useAsync(
    () => retailer && firm && firm !== '__combined__'
      ? orderManagementRepo.list({ firm, retailer })
      : Promise.resolve({ rows: [] }),
    [retailer, firm],
  );
  const openExistingOrders = (dupCheck.data?.rows || []).filter(isOpenOrder);

  function setQty(key: string, q: number) { setCart((c) => c.map((l) => l.key === key ? { ...l, quantity: q, amount: q * l.rate } : l)); }
  function remove(key: string) { setCart((c) => c.filter((l) => l.key !== key)); }
  function addLine(line: PickedProduct) {
    setCart((c) => {
      const ex = c.find((l) => l.stockItemName === line.stockItemName);
      if (ex) return c.map((l) => l === ex ? { ...l, quantity: l.quantity + line.quantity, amount: (l.quantity + line.quantity) * l.rate } : l);
      return [...c, { ...line, key: `p${Date.now()}` }];
    });
  }

  async function submit(submitForApproval: boolean) {
    if (!retailer || cart.length === 0) return;
    if (!firm || firm === '__combined__') { setResult({ ok: false, msg: 'Select a specific firm before saving this order.' }); return; }
    hapticConfirm();
    setSubmitting(true); setResult(null);
    const payload = {
      firm, retailerLedgerName: retailer, salesman: user?.name || null,
      orderDate: todayIndiaYmd(),
      items: cart.map(({ key, availableStock, rateFor, rateSrc, ...rest }) => ({ ...rest, amount: Math.round(rest.quantity * rest.rate * 100) / 100 })),
      priceForRetailer: true,
      submit: submitForApproval,
    };
    const res = await submitWrite({ entityType: 'order', firm, label: `Order · ${retailer} · ${cart.length} items`, payload });
    setSubmitting(false);
    if (res.status === 'synced' || res.status === 'conflict') setResult({ ok: true, msg: submitForApproval ? 'Order submitted for approval' : 'Draft order saved', ref: res.resultRef });
    else if (res.queued) setResult({ ok: true, msg: submitForApproval ? 'Saved offline — it will submit when back online' : 'Draft saved offline — it will sync when back online', ref: undefined });
    else setResult({ ok: false, msg: res.error || 'Could not create order' });
    if (res.status === 'synced' || res.status === 'conflict' || res.queued) {
      setCart([]); setRetailer(''); setReviewing(false);
      if (user?.id) localStorage.removeItem(savedDraftKey(user.id));
    }
  }

  if (result?.ok) {
    return (
      <div className="space-y-4 pt-6 text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-[var(--ok-bg)]"><svg viewBox="0 0 24 24" width={32} height={32} fill="none" stroke="#059669" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round"><path d="M20 6L9 17l-5-5" /></svg></div>
        <div className="text-[17px] font-bold">{result.msg}</div>
        {result.ref && <div className="text-[13px] text-[var(--text-4)]">Order {result.ref}</div>}
        <div className="space-y-2 pt-2">
          <BigButton onClick={() => { setResult(null); setReviewing(false); }}>Create another</BigButton>
          <BigButton tone="ghost" onClick={() => nav('/m/orders')}>View orders</BigButton>
        </div>
      </div>
    );
  }

  if (reviewing) {
    const priceWarnings = cart.filter((line) => line.rate <= 0);
    const stockWarnings = cart.filter((line) => line.availableStock != null && line.quantity > line.availableStock);
    return (
      <div className="space-y-3 pb-28">
        <FirmWriteNotice firm={firm} />
        <MCard className="p-3">
          <div className="text-[12px] font-semibold text-[var(--text-3)]">Retailer</div>
          <div className="mt-0.5 text-[16px] font-bold">{retailer}</div>
          <div className="mt-2 flex items-center justify-between text-[12px] text-[var(--text-4)]">
            <span>{cart.length} items · {totalQty} qty</span><span className="text-[19px] font-bold text-[var(--text)]">{inr(total)}</span>
          </div>
        </MCard>
        {openExistingOrders.length > 0 && (
          <div className="rounded-[var(--r-lg)] border border-[var(--info-line)] bg-[var(--info-bg)] p-3 text-[12px] text-blue-800">
            {retailer} already has {openExistingOrders.length} open order{openExistingOrders.length === 1 ? '' : 's'} ({openExistingOrders.map((o) => o.order_number).slice(0, 3).join(', ')}{openExistingOrders.length > 3 ? '…' : ''}). Confirm this isn't a repeat before submitting.
            <button type="button" className="mt-1 block font-bold underline" onClick={() => nav('/m/orders')}>View orders →</button>
          </div>
        )}
        <MCard>
          {cart.map((line) => (
            <ListRow key={line.key} title={line.displayProductName || line.stockItemName}
              subtitle={`${line.quantity}${line.unit ? ` ${line.unit}` : ''} ${line.rate > 0 ? `× ${inrExact(line.rate)}` : '· no rate yet'}${line.availableStock != null && line.quantity > line.availableStock ? ` · only ${line.availableStock} in stock` : ''}`}
              right={line.rate > 0 ? inr(line.quantity * line.rate) : '—'} rightSub={!(line.rate > 0) ? <Pill tone="amber">Office fills the rate</Pill> : (line.availableStock != null && line.quantity > line.availableStock) ? <Pill tone="red">Shortage risk</Pill> : undefined} />
          ))}
        </MCard>
        {priceWarnings.length > 0 && <div className="rounded-[var(--r-lg)] border border-[var(--warn-line)] bg-[var(--warn-bg)] p-3 text-[12px] text-[var(--warn)]">{priceWarnings.length} item{priceWarnings.length === 1 ? ' has' : 's have'} no rate yet: the office will fill it. The total leaves {priceWarnings.length === 1 ? 'it' : 'them'} out.</div>}
        {stockWarnings.length > 0 && <div className="rounded-[var(--r-lg)] border border-[var(--bad-line)] bg-[var(--bad-bg)] p-3 text-[12px] text-[var(--bad)]">{stockWarnings.length} item{stockWarnings.length === 1 ? '' : 's'} order{stockWarnings.length === 1 ? 's' : ''} more than what's currently in stock — this may create a shortage. You can still submit; dispatch will flag it.</div>}
        {result && !result.ok && <InlineError error={result.msg} />}
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)] p-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 68px)' }}>
          <div className="grid grid-cols-[.8fr_1.2fr] gap-2">
            <BigButton tone="ghost" onClick={() => submit(false)} disabled={submitting || firm === '__combined__'}>{submitting ? 'Saving…' : 'Save draft'}</BigButton>
            <BigButton onClick={() => submit(true)} disabled={submitting || firm === '__combined__'}>{submitting ? 'Submitting…' : 'Submit for approval'}</BigButton>
          </div>
          <button onClick={() => setReviewing(false)} className="mt-2 flex min-h-11 w-full items-center justify-center text-[12px] font-semibold text-[var(--text-3)]">Back to products</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-28">
      <FirmWriteNotice firm={firm} />
      <MCard className="p-3" onClick={() => setPickRetailer(true)}>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[12px] text-[var(--text-3)]">Retailer</div>
            <div className={`text-[15px] font-bold ${retailer ? '' : 'text-[var(--text-4)]'}`}>{retailer || 'Select retailer'}</div>
          </div>
          <Pill tone="blue">Change</Pill>
        </div>
      </MCard>

      <button onClick={() => setAddProduct(true)} className="w-full rounded-[var(--r-md)] border-2 border-dashed border-[var(--accent-line)] py-3 text-[14px] font-bold text-[var(--accent-text)] active:bg-[var(--accent-soft-2)]">+ Add product</button>

      {cart.length === 0 ? <EmptyState title="No items yet" sub="Search and add products the AI Order Writer couldn't match" /> : (
        <MCard>
          {cart.map((l) => (
            <div key={l.key} className="border-b border-[var(--border)] px-3 py-3 last:border-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><div className="break-words text-[14px] font-semibold">{l.displayProductName || l.stockItemName}</div><div className="text-[12px] text-[var(--text-4)]">{l.stockGroupPath || l.classification || ''}</div></div>
                <button onClick={() => remove(l.key)} className="flex min-h-11 items-center text-[12px] font-semibold text-[var(--bad)]">Remove</button>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <Stepper value={l.quantity} onChange={(q) => setQty(l.key, q)} min={1} />
                <div className="text-right">
                  <div className="text-[13px] font-bold">{l.rate > 0 ? inrExact(l.rate) : 'no rate yet'}</div>
                  <div className="text-[11.5px] text-[var(--text-4)]">{l.rate > 0 ? l.rateSrc || '' : ''}</div>
                </div>
                <div className="w-20 text-right text-[14px] font-bold">{l.rate > 0 ? inr(l.quantity * l.rate) : '—'}</div>
              </div>
              {!(l.rate > 0) && <div className="mt-1 text-[12px] text-[var(--warn)]">No rate yet: the office will fill it</div>}
              {l.availableStock != null && l.quantity > l.availableStock && (
                <div className="mt-1 text-[12px] text-[var(--bad)]">Only {l.availableStock} in stock — this may create a shortage</div>
              )}
            </div>
          ))}
        </MCard>
      )}

      {result && !result.ok && <InlineError error={result.msg} />}

      {cart.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)] p-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 68px)' }}>
          <div className="mb-2 flex items-center justify-between text-[13px]"><span className="text-[var(--text-4)]">{totalQty} qty · {cart.length} items</span><span className="text-[18px] font-bold">{inr(total)}</span></div>
          <BigButton onClick={() => setReviewing(true)} disabled={!retailer || firm === '__combined__'}>{!retailer ? 'Select a retailer first' : firm === '__combined__' ? 'Select a firm first' : 'Review order'}</BigButton>
        </div>
      )}

      <RetailerPicker open={pickRetailer} onClose={() => setPickRetailer(false)} firm={firm} onPick={(name) => { setRetailer(name); setPickRetailer(false); }} />
      <ProductPicker open={addProduct} onClose={() => setAddProduct(false)} firm={firm} retailer={retailer} onAdd={addLine} />
    </div>
  );
}

function RetailerPicker({ open, onClose, firm, onPick }: { open: boolean; onClose: () => void; firm: string; onPick: (name: string) => void }) {
  const [q, setQ] = useState('');
  const { rows, error } = useRetailerSearch(firm, q, open);
  return (
    <BottomSheet open={open} onClose={onClose} title="Select retailer" search={<SearchBar value={q} onChange={setQ} placeholder="Search retailer…"  autoFocus />}>
      <MCard className="mt-3">
        {error ? <InlineError error={error} /> : rows.length === 0 ? <div className="p-3"><EmptyState icon="search" title={q.trim() ? 'No retailers match' : 'Type to search'} /></div> : rows.map((r) => (
          <ListRow key={r.id} title={r.ledgerName} subtitle={shopLine(r, r.state)} right={r.outstanding > 0 ? inr(r.outstanding) : undefined} tone="red" onClick={() => onPick(r.ledgerName)} />
        ))}
      </MCard>
    </BottomSheet>
  );
}

function ProductPicker({ open, onClose, firm, retailer, onAdd }: { open: boolean; onClose: () => void; firm: string; retailer: string; onAdd: (l: PickedProduct) => void }) {
  const [q, setQ] = useState('');
  const { rows, loading, error, offline, cachedAt } = useProductSearch(firm, q, open);

  async function pick(row: { name: string; group: string; closingQty: number; unit?: string }) {
    let got: ShopRate = { rate: 0, src: null, level: null }; let productCode: string | null = null;
    try {
      const line = (await orderManagementRepo.priceLookupBatch(firm, [row.name], retailer || undefined)).rows?.[0];
      got = shopRateOf(line); productCode = line?.price?.productCode ?? null;
    } catch {
      const kept = retailer ? (await savedShopRates(firm, retailer, [row.name]).catch(() => ({} as Record<string, PickRate>)))[row.name] : null;
      if (kept) got = { rate: kept.rate, src: kept.src ?? null, level: kept.level };
    }
    onAdd({ stockItemName: row.name, displayProductName: row.name, productCode, stockGroupPath: row.group, quantity: 1, unit: row.unit || '', rate: got.rate, amount: got.rate, availableStock: row.closingQty, rateFor: retailer, rateSrc: rateSourceLabel(got.rate, got.src, got.level) });
    onClose(); setQ('');
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Add product" search={<SearchBar value={q} onChange={setQ} placeholder="Search product (min 2 chars)…" autoFocus />}>
      {offline && cachedAt && (
        <div className="mb-3 rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3 py-2 text-[12px] text-[var(--warn)]">
          Offline — searching a product list cached {isoToTimeAgo(cachedAt)}. Stock counts and prices may be out of date; will use live data once you're back online.
        </div>
      )}
      <MCard className="mt-3">
        {loading ? <div className="p-4 text-center text-[12px] text-[var(--text-4)]">Searching…</div>
          : error ? <InlineError error={error} />
          : rows.length === 0 ? <div className="p-3"><EmptyState icon="search" title={q.length < 2 ? 'Type to search stock' : 'No stock matches'} /></div>
          : rows.slice(0, 30).map((row, i) => (
            <ListRow key={i} title={row.name} subtitle={godownLine(row.godowns) ? `${row.group} · ${godownLine(row.godowns)}` : row.group} right={`${row.closingQty} in stock`} tone={row.closingQty > 0 ? 'green' : 'red'} onClick={() => pick(row)} />
          ))}
      </MCard>
    </BottomSheet>
  );
}
