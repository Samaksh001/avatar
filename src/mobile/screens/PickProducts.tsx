import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { search } from '../productSearch';
import { cartTotals, parseSavedCart, pickCartKey, qtyByUnit, qtyOf, rateLabel, serializeCart, setLineNote, setLineQty, shownRate, type PickLine, type PickRate } from '../pickCart';
import { hideKeyboard } from '../keyboard';
import type { PickItem } from '../offline/pickCatalogue';
import { usePickCatalogue, useRetailerRates } from '../offline/pickCatalogue';
import { EmptyState, Notice, SearchBar, Stepper } from '../ui';
import { inr, isoToTimeAgo } from '../../utils/format';
import { rateSourceLabel } from '../../utils/rateSource';

const SHOW = 40;
const BIG_QTY = 999;
const unitWord = (u?: string | null) => { const t = String(u || '').trim(); return !t || /^(pc|pcs|nos?|piece|pieces)$/i.test(t) ? undefined : t; };

export function usePickCart(userId: number | undefined, firm: string, retailer: string | null) {
  const key = retailer && firm && firm !== '__combined__' ? pickCartKey(userId, firm, retailer) : null;
  const [state, setState] = useState<{ key: string | null; lines: PickLine[] }>({ key: null, lines: [] });
  useEffect(() => {
    let lines: PickLine[] = [];
    if (key) { try { lines = parseSavedCart(localStorage.getItem(key), userId); } catch { lines = []; } }
    setState({ key, lines });
  }, [key, userId]);
  const lines = state.key === key ? state.lines : [];
  const setLines = (next: (c: PickLine[]) => PickLine[]) => setState((s) => {
    if (s.key !== key) return s;
    const updated = next(s.lines);
    if (key) {
      try { if (updated.length) localStorage.setItem(key, serializeCart(updated, userId)); else localStorage.removeItem(key); } catch {  }
    }
    return { key, lines: updated };
  });
  const clear = () => setLines(() => []);
  return { lines, setLines, clear };
}

export default function PickProducts({ userId, role, firm, online, retailer, lines, setLines, onRates }: {
  userId: number | undefined; role: string; firm: string; online: boolean; retailer: string | null;
  lines: PickLine[]; setLines: (next: (c: PickLine[]) => PickLine[]) => void;
  onRates: (rates: Record<string, PickRate>) => void;
}) {
  const [q, setQ] = useState('');
  const [noteOpen, setNoteOpen] = useState<Record<string, boolean>>({});
  const [undo, setUndo] = useState<{ label: string; lines: PickLine[] } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 8000); return () => clearTimeout(t); }, [undo]);
  const removeLine = (l: PickLine) => { setUndo({ label: `Removed ${l.name}`, lines }); setLines((c) => setLineQty(c, l, 0)); };
  const query = useDeferredValue(q);
  const cat = usePickCatalogue(userId, firm, role, online, true);

  const found = useMemo(() => {
    if (!cat.index || !query.trim()) return null;
    const r = search(cat.index, query, SHOW);
    return { hits: r.hits.map((h) => h.item as unknown as PickItem), close: r.close };
  }, [cat.index, query]);

  const names = useMemo(() => [...lines.map((l) => l.name), ...(found?.hits || []).slice(0, 25).map((h) => h.name)], [lines, found]);
  const rates = useRetailerRates(userId, firm, role, retailer, names, online);
  useEffect(() => { onRates(rates); }, [rates]); // eslint-disable-line react-hooks/exhaustive-deps

  const setQty = (item: { name: string; group: string; unit: string; rate: number; qty?: number | null }, qty: number, stock?: number | null) =>
    setLines((c) => setLineQty(c, { name: item.name, group: item.group, unit: item.unit, rate: item.rate, stock: stock ?? null }, qty));

  const totals = cartTotals(lines, rates);
  const status = cat.rows
    ? `${cat.rows.length.toLocaleString('en-IN')} products saved on this phone · updated ${isoToTimeAgo(cat.cachedAt)}${online ? '' : ' · offline'}`
    : cat.loading ? 'Saving the product list on this phone…' : '';

  return (
    <div className="space-y-3">
      { }
      <form className="sticky top-0 z-20 -mx-3 bg-[var(--bg)] px-3 pb-1 pt-1" onSubmit={(e) => { e.preventDefault(); hideKeyboard(); }}>
        <SearchBar value={q} onChange={setQ} placeholder="Search: brand, watt, size… (spelling can be rough)" />
        {found && lines.length > 0 ? (
          <button type="button" onClick={() => { setQ(''); hideKeyboard(); }} className="mt-1 flex min-h-10 w-full items-center justify-between gap-2 px-1 text-left text-[13px] text-[var(--text-2)]">
            <span className="tabular-nums">{totals.lines} in this order · {inr(totals.amount)}</span>
            <span className="font-semibold text-[var(--accent-text)]">See order</span>
          </button>
        ) : <div className="mt-1.5 min-h-[18px] px-1 text-[12.5px] text-[var(--text-3)]">{status}</div>}
      </form>

      {cat.failed && !cat.rows && (
        <Notice tone="amber">{online ? 'The product list did not load. Check the internet and open this again, or use "Type it".' : 'No product list on this phone yet. Open this once with internet to save it, or use "Type it" for now.'}</Notice>
      )}

      {found && (
        <section className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
          {found.close && found.hits.length > 0 && <div className="border-b border-[var(--border)] px-4 py-2 text-[12.5px] text-[var(--text-3)]">No product has every word. Closest:</div>}
          {found.hits.length === 0 ? <div className="p-3"><EmptyState icon="search" title="No product found" sub="Try fewer words, or the size: 9w, 15 ltr, 1.5 mm" /></div>
            : found.hits.map((item) => (
              <ProductRow key={item.name} item={item} qty={qtyOf(lines, item.name)} rate={shownRate(item, rates)} why={whyRate(item, rates)}
                onQty={(n) => setQty(item, n, item.qty)} />
            ))}
        </section>
      )}

      {!found && lines.length === 0 && cat.rows && (
        <div className="rounded-[var(--r-lg)] border border-dashed border-[var(--border)] px-4 py-5 text-center text-[13.5px] text-[var(--text-3)]">
          Type a product to find it. Words in any order, spelling mistakes are fine: "hamer 9w", "15 ltr geyser", "ginni plus".
        </div>
      )}

      {lines.length > 0 && (
        <section className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
          <div className="flex items-baseline justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
            <span className="text-[14.5px] font-semibold text-[var(--text)]">In this order · {totals.lines}</span>
            <button type="button" onClick={() => { setUndo({ label: `Cleared ${lines.length} product${lines.length === 1 ? '' : 's'}`, lines }); setLines(() => []); }} className="min-h-11 text-[13px] font-semibold text-[var(--text-3)]">Clear all</button>
          </div>
          {lines.map((l) => {
            const r = shownRate(l, rates);
            return (
              <div key={l.name} className="border-b border-[var(--border)] px-4 py-3 last:border-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 text-[14.5px] font-semibold leading-snug text-[var(--text)]">{l.name}</div>
                  <button type="button" onClick={() => removeLine(l)} className="-mt-2 min-h-11 shrink-0 text-[13px] font-semibold text-[var(--bad)]">Remove</button>
                </div>
                <div className="mt-1 flex items-start justify-between gap-2">
                  <Stepper value={l.qty} min={1} max={99999} confirmAbove={BIG_QTY} unit={unitWord(l.unit)} onChange={(n) => setQty(l, n, l.stock)} />
                  <div className="pt-1 text-right">
                    <div className="text-[15px] font-semibold tabular-nums text-[var(--text)]">{r > 0 ? inr(l.qty * r) : '—'}</div>
                    <div className="text-[12px] tabular-nums text-[var(--text-3)]">{r > 0 ? `${rateLabel(r)} each` : 'Office sets the rate'}</div>
                  </div>
                </div>
                {l.stock != null && l.qty > l.stock && <div className="mt-1 text-[12.5px] text-[var(--bad)]">{l.stock > 0 ? `Only ${l.stock} in stock` : 'Out of stock'} — the office may send less.</div>}
                { }
                {noteOpen[l.name] || l.note ? (
                  <input value={l.note || ''} onChange={(e) => setLines((c) => setLineNote(c, l.name, e.target.value))} maxLength={200} enterKeyHint="done"
                    onKeyDown={(e) => { if (e.key === 'Enter') hideKeyboard(); }} autoFocus={!!noteOpen[l.name] && !l.note}
                    placeholder="Note for this product: colour, size, send later…" aria-label={`Note for ${l.name}`}
                    className="mt-2 min-h-11 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 text-[14px] text-[var(--text)] placeholder:text-[var(--text-4)]" />
                ) : (
                  <button type="button" onClick={() => setNoteOpen((o) => ({ ...o, [l.name]: true }))} className="mt-1 min-h-10 text-[13px] font-semibold text-[var(--accent-text)]">+ Add note</button>
                )}
              </div>
            );
          })}
          <div className="flex items-baseline justify-between gap-2 rounded-b-[var(--r-lg)] bg-[var(--surface-3)] px-4 py-3">
            <span className="text-[13px] text-[var(--text-3)]">{qtyByUnit(lines)}{totals.unpriced ? ` · ${totals.unpriced} without rate` : ''}</span>
            <span className="font-[family-name:var(--f-display)] text-[19px] font-semibold tabular-nums text-[var(--text)]">{inr(totals.amount)}</span>
          </div>
        </section>
      )}
      {undo && (
        <div role="status" className="flex items-center justify-between gap-2 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface-3)] px-3 py-2 text-[13px] text-[var(--text-2)]">
          <span className="min-w-0 break-words">{undo.label}</span>
          <button type="button" onClick={() => { const back = undo.lines; setLines(() => back); setUndo(null); }} className="min-h-10 shrink-0 rounded-full border border-[var(--accent-line)] px-4 font-semibold text-[var(--accent-text)]">Undo</button>
        </div>
      )}
      {lines.length > 0 && <div className="px-1 text-[12.5px] text-[var(--text-3)]">Rates are this shop's own: its price level, else its last bill, else the list. The office checks each rate when the order arrives.</div>}
    </div>
  );
}

function whyRate(item: { name: string; rate: number }, rates: Record<string, PickRate>): string {
  const own = rates[item.name];
  if (own && own.rate > 0) return rateSourceLabel(own.rate, own.src ?? (own.level ? 'tally_price_level' : null), own.level);
  return rateSourceLabel(item.rate, 'default_price_list');
}

function ProductRow({ item, qty, rate, why, onQty }: { item: PickItem; qty: number; rate: number; why: string; onQty: (n: number) => void }) {
  const stock = Number(item.qty) || 0;
  return (
    <div className={`border-b border-[var(--border)] px-4 py-3 last:border-0 ${qty ? 'bg-[var(--accent-soft-2)]' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[14.5px] font-semibold leading-snug text-[var(--text)]">{item.name}</div>
          <div className="mt-0.5 break-words text-[12.5px] text-[var(--text-3)]">{item.group}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[15px] font-semibold tabular-nums text-[var(--text)]">{rate > 0 ? rateLabel(rate) : '—'}</div>
          <div className="text-[11.5px] text-[var(--text-3)]">{why}</div>
        </div>
      </div>
      <div className="mt-2 flex min-h-11 items-center justify-between gap-2">
        <span className={`text-[12.5px] font-medium ${stock > 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}`}>{stock > 0 ? `${stock.toLocaleString('en-IN')} in stock` : 'Out of stock'}</span>
        {qty > 0 ? <Stepper value={qty} min={1} max={99999} confirmAbove={BIG_QTY} unit={unitWord(item.unit)} onChange={onQty} />
          : <button type="button" onClick={() => onQty(1)} className="min-h-11 rounded-full border border-[var(--accent-line)] bg-[var(--accent-soft)] px-5 text-[14px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)]">Add</button>}
      </div>
    </div>
  );
}
