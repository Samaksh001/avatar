import { ownOr } from '../../app/company';
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoDistRepo } from '../../data/repositories/geoDistributionRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { inr, ymdToShort } from '../../utils/format';
import { exportMultiSheetXlsx } from '../../utils/xlsxExport';
import { downloadLabel, firmLabel, periodLabel } from '../../utils/downloadName';
import { telHref, shop360Href } from '../../components/tasks/AssignTaskModal';
import { GiveTaskButton, OneCompanyHint, type GiveTaskSpec } from './ShopActions';
import type { ShopOfferKind, ShopToVisitRow, ShopsToVisitResponse } from '../../types/geoDistribution';

const KINDS: ShopOfferKind[] = ['rangeKeeper', 'crossSell', 'wholesale', 'noAvatar'];
const KIND: Record<ShopOfferKind, { label: string; short: string; hint: string; dot: string }> = {
  rangeKeeper: { label: 'Range Keeper gaps', short: 'Range Keeper', hint: 'Items other shops in the town buy, this shop does not', dot: 'bg-emerald-500' },
  crossSell: { label: 'Goes with what they buy', short: 'Goes with it', hint: 'Groups most shops like this one also take', dot: 'bg-sky-500' },
  wholesale: { label: 'Swap to Avatar', short: 'Swap to Avatar', hint: 'Buys another brand where we have a Avatar one', dot: 'bg-violet-500' },
  noAvatar: { label: 'No Avatar yet', short: 'No Avatar', hint: 'Buys from us, but no Avatar at all', dot: 'bg-amber-500' },
};
const PER = 60;

function taskFor(r: ShopToVisitRow): GiveTaskSpec {
  const item = r.taskType === 'Push a brand' ? `Brand: ${r.taskProduct}.` : r.taskProduct && r.taskProduct !== r.offer ? `Item to offer: ${r.taskProduct}.` : '';
  const notes = [
    `${r.why}.`,
    item,
    r.also.length ? `Also offer: ${r.also.join(', ')}.` : '',
    r.town ? `Town: ${r.town}.` : '',
  ].filter(Boolean).join(' ');
  return {
    title: `Offer ${r.offer} to ${r.shop}`,
    taskType: r.taskType || 'Visit retailer',
    shop: r.shop,
    product: r.taskProduct || undefined,
    notes,
  };
}

const keyOf = (r: ShopToVisitRow) => `${r.firm}::${r.shop}`;
const money = (n: number) => inr(n, { compact: true });

const WHY_EMPTY: Record<NonNullable<ShopsToVisitResponse['whyEmpty']>, string> = {
  noBills: 'There are no sales bills in these dates. Pick a longer date range at the top.',
  noOwnBrand: 'No sale in these dates is of your own brand, so there is nothing to compare shops by. Check the own brand in Company settings.',
  noTowns: 'The town of these shops is not known, so they cannot be compared with shops near them. Add the towns first.',
  nothingToOffer: 'No shop is missing anything here: every shop that bought lately already buys what similar shops buy.',
};

export default function ShopsToVisitTab({ onFixAddresses }: { onFixAddresses?: () => void }) {
  const { firm, range, companies } = useApp();
  const [kind, setKind] = useState<'all' | ShopOfferKind>('all');
  const [search, setSearch] = useState('');
  const [salesman, setSalesman] = useState('');
  const [town, setTown] = useState('');
  const [withPhone, setWithPhone] = useState(false);
  const [shown, setShown] = useState(PER);
  const [openKey, setOpenKey] = useState('');
  const { data, loading, error, reload } = useAsync(
    () => geoDistRepo.shopsToVisit({ firm, from: range?.from, to: range?.to }),
    [firm, range],
  );

  const all = data?.rows || [];
  const byCount = (pick: (r: ShopToVisitRow) => string) => {
    const m = new Map<string, number>();
    for (const r of all) { const k = pick(r); if (k) m.set(k, (m.get(k) || 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  };
  const salesmen = useMemo(() => byCount((r) => r.salesman), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const towns = useMemo(() => byCount((r) => r.town), [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const noSalesman = useMemo(() => all.filter((r) => !r.salesman).length, [all]);

  const base = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((r) => (!salesman || (salesman === '-' ? !r.salesman : r.salesman === salesman))
      && (!town || r.town === town)
      && (!withPhone || !!r.phone)
      && (!q || `${r.shop} ${r.town} ${r.district} ${r.offer} ${r.salesman} ${r.also.join(' ')}`.toLowerCase().includes(q)));
  }, [all, salesman, town, withPhone, search]);
  const lanes = useMemo(() => {
    const m = Object.fromEntries(KINDS.map((k) => [k, { n: 0, stake: 0 }])) as Record<ShopOfferKind, { n: number; stake: number }>;
    for (const r of base) { m[r.offerKind].n += 1; m[r.offerKind].stake += r.atStake || 0; }
    return m;
  }, [base]);
  const rows = useMemo(() => (kind === 'all' ? base : base.filter((r) => r.offerKind === kind)), [base, kind]);
  const stake = rows.reduce((n, r) => n + (r.atStake || 0), 0);
  const baseStake = base.reduce((n, r) => n + (r.atStake || 0), 0);
  useEffect(() => setShown(PER), [kind, search, salesman, town, withPhone]);
  const open = openKey ? all.find((r) => keyOf(r) === openKey) || null : null;
  const filtered = !!(search || salesman || town || withPhone);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  const dl = downloadLabel({ firm: firmLabel(firm, companies), what: 'Shops to visit', period: periodLabel(range), ext: 'xlsx' });
  const download = () => exportMultiSheetXlsx(dl.fileName, [{
    name: 'Shops to visit', title: dl.title,
    columns: [
      { key: 'shop', header: 'Shop' }, { key: 'town', header: 'Town' }, { key: 'district', header: 'District' }, { key: 'salesman', header: 'Salesman' },
      { key: 'phone', header: 'Phone' }, { key: 'offer', header: 'What to offer' }, { key: 'kindLabel', header: 'Why this shop' }, { key: 'why', header: 'Reason' },
      { key: 'atStake', header: 'At stake ₹' }, { key: 'alsoText', header: 'Also offer' }, { key: 'lastBillText', header: 'Last bill' }, { key: 'firm', header: 'Company' },
    ],
    rows: rows.map((r) => ({ ...r, kindLabel: KIND[r.offerKind].label, alsoText: r.also.join(', '), lastBillText: ymdToShort(r.lastBill) })),
  }]);

  return (
    <div className="space-y-4">
      <OneCompanyHint />

      { }
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Lane active={kind === 'all'} onClick={() => setKind('all')} label="All shops" n={base.length} stake={baseStake} hint="Most money first" />
        {KINDS.filter((k) => lanes[k].n > 0 || kind === k).map((k) => (
          <Lane key={k} active={kind === k} onClick={() => setKind(kind === k ? 'all' : k)} label={KIND[k].label} n={lanes[k].n} stake={lanes[k].stake} hint={KIND[k].hint} dot={KIND[k].dot} />
        ))}
      </div>

      <div className="card p-0">
        { }
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-4 py-3">
          <input className="input min-w-[220px] flex-1 text-sm" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a shop, town, salesman or item" aria-label="Find" />
          <select className="input w-auto max-w-[200px] text-sm" value={salesman} onChange={(e) => setSalesman(e.target.value)} aria-label="Salesman">
            <option value="">Every salesman</option>
            {salesmen.map(([s, n]) => <option key={s} value={s}>{s} ({n})</option>)}
            {noSalesman > 0 && <option value="-">No salesman ({noSalesman})</option>}
          </select>
          <select className="input w-auto max-w-[200px] text-sm" value={town} onChange={(e) => setTown(e.target.value)} aria-label="Town">
            <option value="">Every town</option>
            {towns.map(([t, n]) => <option key={t} value={t}>{t} ({n})</option>)}
          </select>
          <label className="flex cursor-pointer items-center gap-1.5 whitespace-nowrap px-1 text-sm text-[var(--text-2)]">
            <input type="checkbox" checked={withPhone} onChange={(e) => setWithPhone(e.target.checked)} /> Has a phone
          </label>
          {filtered && <button type="button" className="btn-ghost text-xs" onClick={() => { setSearch(''); setSalesman(''); setTown(''); setWithPhone(false); }}>Clear</button>}
          <span className="ml-auto flex items-center gap-2 whitespace-nowrap text-sm text-[var(--text-3)]">
            <span><b className="text-[var(--text)]">{rows.length.toLocaleString('en-IN')}</b> shops · <b className="text-[var(--text)]">{money(stake)}</b> at stake</span>
            <button type="button" className="btn-ghost text-xs" onClick={download} disabled={!rows.length}>Excel</button>
          </span>
        </div>

        {all.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-[var(--text-4)]">
            {data?.whyEmpty === 'noOwnBrand' && !ownOr('own') ? 'This list compares shops by your own brand, and no own brand is set. The owner can set one in Company settings, Brand & items.' : data?.whyEmpty ? WHY_EMPTY[data.whyEmpty] : 'No shops to visit.'}
            {data?.whyEmpty === 'noTowns' && onFixAddresses && <> <button type="button" className="font-semibold text-[var(--accent-text)] hover:underline" onClick={onFixAddresses}>Fix addresses</button></>}
          </p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-[var(--text-4)]">No shop matches. <button type="button" className="font-semibold text-[var(--accent-text)] hover:underline" onClick={() => { setSearch(''); setSalesman(''); setTown(''); setWithPhone(false); setKind('all'); }}>Show all</button></p>
        ) : (
          <>
            <div className="hidden grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_110px_190px] gap-4 border-b border-[var(--border)] px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-4)] md:grid">
              <span>Shop</span><span>What to offer, and why</span><span className="text-right">At stake</span><span />
            </div>
            <ul className="divide-y divide-[var(--border)]">
              {rows.slice(0, shown).map((r) => <ShopRow key={keyOf(r)} r={r} selected={openKey === keyOf(r)} onOpen={() => setOpenKey(keyOf(r))} />)}
            </ul>
            {rows.length > shown && (
              <button type="button" className="w-full border-t border-[var(--border)] py-3 text-sm font-semibold text-[var(--accent-text)] hover:bg-[var(--surface-2)]" onClick={() => setShown((n) => n + PER * 2)}>
                Show more ({(rows.length - shown).toLocaleString('en-IN')} left)
              </button>
            )}
          </>
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-[var(--text-4)]">
        {data && data.total > all.length ? `Showing the top ${all.length.toLocaleString('en-IN')} of ${data.total.toLocaleString('en-IN')} shops. ` : ''}
        {data?.note}
        {onFixAddresses && <> Town missing or wrong? <button type="button" className="font-semibold text-[var(--accent-text)] hover:underline" onClick={onFixAddresses}>Fix addresses</button>.</>}
      </p>

      {open && <ShopPanel r={open} onClose={() => setOpenKey('')} />}
    </div>
  );
}

function Lane({ active, onClick, label, n, stake, hint, dot }: { active: boolean; onClick: () => void; label: string; n: number; stake: number; hint: string; dot?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`card min-w-0 px-4 py-3 text-left transition-colors ${active ? 'ring-2 ring-[var(--accent)]' : 'hover:bg-[var(--surface-2)]'}`}>
      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-2)]">
        {dot && <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />}<span className="break-words">{label}</span>
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="font-[family-name:var(--f-display)] text-2xl font-bold tabular-nums leading-none text-[var(--text)]">{n.toLocaleString('en-IN')}</span>
        <span className="truncate text-xs tabular-nums text-[var(--text-3)]">{money(stake)}</span>
      </div>
      <div className="mt-1 break-words text-[11px] text-[var(--text-4)]" title={hint}>{hint}</div>
    </button>
  );
}

function ShopRow({ r, selected, onOpen }: { r: ShopToVisitRow; selected: boolean; onOpen: () => void }) {
  const tel = telHref(r.phone);
  const where = [r.town || 'Town not known', r.salesman || 'no salesman', `last bill ${ymdToShort(r.lastBill)}`].join(' · ');
  return (
    <li onClick={onOpen}
      className={`grid cursor-pointer grid-cols-1 gap-x-4 gap-y-1.5 px-4 py-2.5 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_110px_190px] md:items-center ${selected ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-2)]'}`}>
      <div className="min-w-0">
        <div className="break-words text-sm font-semibold text-[var(--text)]" title={r.shop}>{r.shop}</div>
        <div className="break-words text-xs text-[var(--text-4)]">{where}</div>
      </div>
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1.5 text-sm text-[var(--text)]">
          <span className={`h-2 w-2 shrink-0 rounded-full ${KIND[r.offerKind].dot}`} title={KIND[r.offerKind].label} />
          <span className="break-words font-medium" title={r.offer}>{r.offer}</span>
          {r.also.length > 0 && <span className="shrink-0 text-xs text-[var(--text-4)]">+{r.also.length} more</span>}
        </div>
        <div className="break-words text-xs text-[var(--text-3)]" title={r.why}>{r.why}</div>
      </div>
      <div className="text-sm font-semibold tabular-nums text-[var(--text)] md:text-right">{inr(r.atStake)}</div>
      <div className="flex items-center gap-1.5 md:justify-end" onClick={(e) => e.stopPropagation()}>
        {tel
          ? <a href={tel} className="btn-outline whitespace-nowrap px-2.5 py-1 text-xs">Call</a>
          : <span className="whitespace-nowrap px-1 text-[11px] text-[var(--text-4)]" title="No phone number in Tally for this shop">No phone</span>}
        <GiveTaskButton spec={taskFor(r)} label="Give task" primary />
      </div>
    </li>
  );
}

function ShopPanel({ r, onClose }: { r: ShopToVisitRow; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const tel = telHref(r.phone);
  const fact = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-3 py-1.5 text-sm"><span className="text-[var(--text-3)]">{label}</span><span className="text-right text-[var(--text)]">{value}</span></div>
  );
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/25" onClick={onClose}>
      <aside className="flex h-full w-full max-w-[420px] flex-col overflow-y-auto bg-[var(--surface)] shadow-xl" onClick={(e) => e.stopPropagation()} aria-label={r.shop}>
        <header className="flex items-start gap-3 border-b border-[var(--border)] px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-[var(--text)]">{r.shop}</h2>
            <p className="text-xs text-[var(--text-3)]">{[r.town || 'Town not known', r.district && r.district !== r.town ? r.district : '', r.firm].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" className="btn-ghost px-2 py-1 text-sm" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <div className="space-y-5 px-5 py-4">
          <section className="rounded-lg border border-[var(--border)] p-3.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-4)]">
              <span className={`h-2 w-2 rounded-full ${KIND[r.offerKind].dot}`} />{KIND[r.offerKind].label}
            </div>
            <div className="mt-1 text-base font-semibold text-[var(--text)]">{r.offer}</div>
            {r.taskProduct && r.taskProduct !== r.offer && <div className="text-xs text-[var(--text-3)]">Best item: {r.taskProduct}</div>}
            <p className="mt-2 text-sm text-[var(--text-2)]">{r.why}.</p>
            <div className="mt-2 text-sm"><span className="text-[var(--text-3)]">At stake </span><b className="tabular-nums text-[var(--text)]">{inr(r.atStake)}</b></div>
            {r.also.length > 0 && <div className="mt-2 text-xs text-[var(--text-3)]">Also offer: {r.also.join(', ')}</div>}
          </section>
          <section className="divide-y divide-[var(--border)]">
            {fact('Salesman', r.salesman || <span className="text-[var(--text-4)]">none set</span>)}
            {fact('Phone', r.phone || <span className="text-[var(--text-4)]">not in Tally</span>)}
            {fact('Last bill', ymdToShort(r.lastBill))}
            {fact('Bought from us', inr(r.totalSales))}
            {fact('of which Avatar', inr(r.avatarSales))}
          </section>
          <div className="flex flex-wrap gap-2">
            {tel && <a href={tel} className="btn-outline px-3 py-1.5 text-sm">Call</a>}
            <Link to={shop360Href(r.firm, r.shop)} className="btn-outline px-3 py-1.5 text-sm">Open shop</Link>
            <GiveTaskButton spec={taskFor(r)} label="Give to salesman" primary />
          </div>
        </div>
      </aside>
    </div>
  );
}
