import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { pickShop } from '../../app/pickShop';
import { NAV, filterNavByRole } from '../../app/nav';
import { pcPathOpen } from '../../app/routeAccess';
import { searchRepo, type GlobalSearchResults } from '../../data/repositories/searchRepo';
import { productHref, orderHref } from '../../utils/deepLinks';
import { matchKind, orderResults, searchWords } from '../../app/commandSearch.mjs';

interface PItem { kind: string; icon: string; title: string; subtitle: string; onSelect: () => void }

const QUICK_ACTIONS: { title: string; subtitle: string; to: string }[] = [
  { title: 'Create Order', subtitle: 'Start a new sales order', to:'/order-management' },
  { title: 'Create Task', subtitle: 'Assign a task to a salesman', to:'/tasks' },
  { title: 'Add Retailer Note', subtitle: 'Open Retailer 360', to:'/retailer-360' },
  { title: 'Collection Promise', subtitle: 'Open Credit Control', to:'/credit-control' },
  { title: 'Advertisement Request', subtitle: 'Open Advertisement Requests', to:'/advertisement' },
  { title: 'Scheme Notice', subtitle: 'Open Schemes', to:'/schemes' },
  { title: 'Ask AI Command Centre', subtitle: 'Data-backed management answers', to:'/ai-command-centre' },
  { title: 'Teach AI', subtitle: 'Add product aliases and order conventions', to:'/ai-training' },
  { title: 'WhatsApp Connect', subtitle: 'Retailer messaging hub', to:'/whatsapp-connect' },
];

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [res, setRes] = useState<GlobalSearchResults>({ retailers: [], products: [], salesmen: [], orders: [] });
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { firm } = useApp();
  const { user, isCloud, permissions } = useAuth();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); setOpen((o) => !o); }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('avatar:open-command-palette', onOpen);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('avatar:open-command-palette', onOpen); };
  }, []);

  useEffect(() => { if (open) { setQ(''); setActive(0); setTimeout(() => inputRef.current?.focus(), 30); } }, [open]);

  useEffect(() => {
    if (!open || q.trim().length < 2) { setRes({ retailers: [], products: [], salesmen: [], orders: [] }); setSearching(false); return; }
    let live = true; // an answer to an older question is not used
    setSearching(true);
    const t = setTimeout(() => {
      searchRepo.global(firm, q.trim()).catch(() => ({ retailers: [], products: [], salesmen: [], orders: [] }))
        .then((found) => { if (live) { setRes(found); setSearching(false); } });
    }, 220);
    return () => { live = false; clearTimeout(t); };
  }, [q, open, firm]);

  const go = (to: string) => { setOpen(false); navigate(to); };

  const items: PItem[] = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const pages: PItem[] = [];
    const list: PItem[] = []; // shops, products, salesmen and orders
    const loose: PItem[] = [];
    const put = (text: string, item: PItem) => {
      const kind = ql ? matchKind(ql, text) : 'word';
      if (kind === 'word') pages.push(item); else if (kind === 'loose') loose.push({ ...item, kind: 'Maybe' });
    };
    const opens = (to: string) => pcPathOpen(user?.role, to.split('?')[0], permissions);
    const firstOpen = (...paths: string[]) => paths.find(opens) || null;
    const inDispatch = (what: string) => (opens('/dispatch-shortage') ? `/dispatch-shortage?find=${encodeURIComponent(what)}` : null);
    const shopTo = (id: string, name: string) => (opens('/retailer-360') ? `/retailer-360/${encodeURIComponent(id)}` : inDispatch(name));
    const productTo = firstOpen('/product-intelligence', '/stock');
    const salesmanTo = firstOpen('/salesman-distribution');
    const orderTo = firstOpen('/order-management', '/dispatch-shortage');
    for (const a of QUICK_ACTIONS) if (opens(a.to)) put(a.title + ' ' + a.subtitle, { kind: 'Action', icon: '⚡', title: a.title, subtitle: a.subtitle, onSelect: () => go(a.to) });
    if (ql) {
      const own = filterNavByRole(NAV, user?.role, isCloud);
      const path = (to: string) => to.split('?')[0];
      const listed = new Set(own.flatMap((section) => section.items.map((it) => path(it.to))));
      const others = user?.role === 'Admin' ? [] : filterNavByRole(NAV, 'Admin', isCloud)
        .map((section) => ({ ...section, items: section.items.filter((it) => !listed.has(path(it.to)) && opens(it.to)) }));
      for (const section of [...own, ...others]) {
        for (const it of section.items) {
          put(it.label + ' ' + section.title + ' ' + (it.keywords || ''), { kind: 'Page', icon: '▤', title: it.label, subtitle: section.title, onSelect: () => go(it.to) });
        }
      }
    }
    // A page whose own name has the typed words stands before one that only shares its section or a keyword.
    pages.sort((a, b) => Number(matchKind(ql, b.title) === 'word') - Number(matchKind(ql, a.title) === 'word'));
    for (const r of res.retailers) { const to = shopTo(r.id, r.title); if (to) list.push({ kind: 'Retailer', icon: '🏪', title: r.title, subtitle: r.subtitle || 'Retailer', onSelect: () => { void pickShop(user?.role, r.firm, r.title).then(() => go(to)); } }); }
    if (productTo) for (const p of res.products) list.push({ kind: 'Product', icon: '📦', title: p.title, subtitle: p.subtitle || 'Product', onSelect: () => go(productTo === '/product-intelligence' ? productHref(p.title, p.firm || firm) : productTo) });
    if (salesmanTo) for (const s of res.salesmen) list.push({ kind: 'Salesman', icon: '🧑‍💼', title: s.title, subtitle: 'Salesman', onSelect: () => go(salesmanTo) });
    if (orderTo) for (const o of res.orders) list.push({ kind: 'Order', icon: '🧾', title: o.title, subtitle: o.subtitle || 'Order', onSelect: () => go(orderTo === '/order-management' && o.id ? orderHref(o.id, o.firm || firm, o.number || o.title, o.status) : (orderTo === '/dispatch-shortage' && inDispatch(o.number || o.title)) || orderTo) });
    const out = orderResults(pages, list, loose, !searching);
    if (!searching && searchWords(ql).length && pages.length + list.length === 0 && opens('/ai-agent')) {
      out.unshift({ kind: 'Question', icon: '✦', title: `Ask Avatar AI: "${q.trim()}"`, subtitle: 'It answers from your own figures', onSelect: () => { setOpen(false); navigate('/ai-agent', { state: { ask: q.trim() } }); } });
    }
    return out;
  }, [q, res, searching, user, firm, permissions]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setActive(0); }, [q, res]);

  const onKeyNav = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); items[active]?.onSelect(); }
  };

  if (!open) return null;

  let lastKind = '';
  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-black/40 pt-[10vh]" onClick={() => setOpen(false)}>
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2">
          <span className="text-[var(--text-4)]">🔍</span>
          <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyNav}
            className="flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--text-4)]"
            placeholder="Search retailer, product, order, salesman, report — or an action…" />
          <kbd className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] text-[var(--text-4)]">Esc</kbd>
        </div>
        <div className="max-h-[55vh] overflow-y-auto py-1">
          {items.length === 0 && (
            <div className="px-4 py-6 text-center text-xs text-[var(--text-4)]">
              {q.trim().length < 2 ? 'Type at least 2 letters to search across the whole app.' : searching ? 'Searching…' : 'No matches. Try a shop, product, order number or page name.'}
            </div>
          )}
          {items.map((it, i) => {
            const header = it.kind !== lastKind ? it.kind : null; lastKind = it.kind;
            return (
              <React.Fragment key={i}>
                {header && <div className="px-3 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-4)]">{header === 'Maybe' ? 'Did you mean' : `${header}s`}</div>}
                <button
                  onMouseEnter={() => setActive(i)} onClick={() => it.onSelect()}
                  className={`flex w-full items-center gap-3 px-3 py-1.5 text-left ${i === active ? 'bg-[var(--accent-soft)]' : ''}`}>
                  <span className="w-5 text-center text-base">{it.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-sm">{it.title}</span>
                    <span className="block break-words text-[11px] text-[var(--text-4)]">{it.subtitle}</span>
                  </span>
                  {i === active && <span className="text-[10px] text-[var(--text-4)]">↵</span>}
                </button>
              </React.Fragment>
            );
          })}
        </div>
        <div className="flex items-center gap-3 border-t border-[var(--border)] px-3 py-1.5 text-[10px] text-[var(--text-4)]">
          <span><kbd className="rounded border border-[var(--border)] px-1">↑</kbd><kbd className="ml-0.5 rounded border border-[var(--border)] px-1">↓</kbd> navigate</span>
          <span><kbd className="rounded border border-[var(--border)] px-1">↵</kbd> open</span>
          <span className="ml-auto"><kbd className="rounded border border-[var(--border)] px-1">Ctrl</kbd>+<kbd className="rounded border border-[var(--border)] px-1">K</kbd> toggle</span>
        </div>
      </div>
    </div>
  );
}
