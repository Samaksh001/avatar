import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { searchRepo } from '../../data/repositories/searchRepo';
import { ledgerRepo } from '../../data/repositories';
import { useSearch } from '../useSearch';
import { EmptyState, ListRow } from '../ui';
import { IconSearch, IconClose } from '../../components/ui/Icons';
import { balanceWords, partyPath, useCompanyKey } from '../owner';

export default function Search() {
  const { firm } = useApp();
  const nav = useNavigate();
  const keyFor = useCompanyKey();
  const [q, setQ] = useState('');
  const global = useSearch(q, (query, signal) => searchRepo.global(firm, query, signal), { minLength: 2, delay: 250 });
  const ledgers = useSearch(q, (query) => ledgerRepo.search(firm, query), { minLength: 2, delay: 250 });

  const parties = (ledgers.data?.rows || []) as { name: string; group: string; firm: string; mobile?: string; balance?: number; kind?: string }[];
  const products = global.data?.products || [];
  const orders = global.data?.orders || [];
  const loading = global.loading || ledgers.loading;
  const nothing = q.length >= 2 && !loading && !parties.length && !products.length && !orders.length;

  const box = 'overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]';
  const head = 'px-4 pb-1 pt-3 text-[13px] font-semibold text-[var(--text-3)]';
  return (
    <div className="space-y-3">
      <div className="sticky top-0 z-20 -mx-3 -mt-3 bg-[var(--bg)] px-3 pb-2 pt-3">
        <div className="flex min-h-12 items-center gap-2 rounded-[var(--r-md)] border border-[var(--accent)] bg-[var(--surface)] pl-3.5 pr-1 shadow-[var(--sh-focus)]">
          <IconSearch className="shrink-0 text-[var(--text-4)]" width={18} height={18} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Party, item or bill number" type="search" enterKeyHint="search"
            className="min-w-0 flex-1 bg-transparent py-2 text-[16px] text-[var(--text)] outline-none focus-visible:outline-none placeholder:text-[var(--text-4)] [&::-webkit-search-cancel-button]:hidden" />
          {q && <button onClick={() => setQ('')} aria-label="Clear search" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[var(--text-4)] active:bg-[var(--surface-3)]"><IconClose width={16} height={16} /></button>}
        </div>
      </div>

      {q.length < 2 && <div className="py-8 text-center text-[14px] text-[var(--text-3)]">Type 2 letters of a party, an item or a bill number.</div>}
      {loading && q.length >= 2 && <div className="py-2 text-center text-[13px] text-[var(--text-3)]">Searching…</div>}

      {parties.length > 0 && (
        <div className={box}>
          <div className={head}>Parties</div>
          {parties.slice(0, 12).map((r) => {
            const b = balanceWords(Number(r.balance) || 0);
            return (
              <ListRow key={`${r.firm}-${r.name}`} title={r.name} subtitle={r.group}
                right={<span className={`text-[13px] font-semibold ${b.tone}`}>{b.text}</span>}
                onClick={() => nav(partyPath(keyFor(r.firm), r.name, { mobile: r.mobile }))} />
            );
          })}
        </div>
      )}
      {products.length > 0 && (
        <div className={box}>
          <div className={head}>Items</div>
          {products.slice(0, 8).map((p, i) => <ListRow key={i} title={p.title} subtitle={p.subtitle} onClick={() => nav(`/m/stock?item=${encodeURIComponent(p.title)}`)} />)}
        </div>
      )}
      {orders.length > 0 && (
        <div className={box}>
          <div className={head}>Orders</div>
          {orders.slice(0, 6).map((o, i) => <ListRow key={i} title={o.title} subtitle={o.subtitle} onClick={() => nav(`/m/orders?search=${encodeURIComponent(o.title)}`)} />)}
        </div>
      )}
      {nothing && <EmptyState icon="search" title="Nothing found" sub={`No party, item or order matches "${q}". Try fewer letters.`} />}
    </div>
  );
}
