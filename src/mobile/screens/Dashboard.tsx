import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { dashboardRepo } from '../../data/repositories';
import { reportRepo } from '../../data/repositories/reportRepo';
import { billsFor } from '../../data/repositories/dispatchShortageRepo';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { inr } from '../../utils/format';
import { IconSearch } from '../../components/ui/Icons';
import { ListRow, Notice, Skeleton } from '../ui';
import { ActionRow } from '../ActionRow';
import { PeriodBar } from '../PeriodBar';
import { usePeriod, periodRange, rangeSoFar, comparablePrevious } from '../period';
import { Growth, SectionTitle, SeeAll, partyPath, useCompanyKey } from '../owner';
import { useRegisterRefresh } from '../usePullToRefresh';
import { shownName } from './ReportView';
import { get as pbGet } from '../../pages/priceBook/api';
import { ownFirmsNote } from '../../pages/home/homeFigures';

type Kpi = { amount: number; count: number; gross?: number; advances?: number };

export function SearchLauncher({ placeholder = 'Search party, item or bill' }: { placeholder?: string }) {
  const nav = useNavigate();
  return (
    <button onClick={() => nav('/m/search')} className="flex min-h-12 w-full items-center gap-2.5 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3.5 text-left text-[15px] text-[var(--text-4)] shadow-[var(--sh-1)] active:bg-[var(--surface-3)]">
      <IconSearch width={18} height={18} className="shrink-0" /> {placeholder}
    </button>
  );
}

function Tile({ label, value, sub, to, accent, loading }: { label: string; value: React.ReactNode; sub?: React.ReactNode; to: string; accent?: string; loading?: boolean }) {
  const nav = useNavigate();
  return (
    <button onClick={() => nav(to)} className="flex min-h-[86px] min-w-0 flex-col items-start bg-[var(--surface)] px-4 py-3 text-left active:bg-[var(--surface-3)]">
      <span className="text-[12.5px] font-medium text-[var(--text-3)]">{label}</span>
      <span className={`mt-1 max-w-full truncate font-[family-name:var(--f-display)] text-[21px] font-semibold leading-tight tabular-nums ${accent || 'text-[var(--text)]'}`}>{loading ? '…' : value}</span>
      {sub && <span className="mt-0.5 flex max-w-full items-center gap-1.5 break-words text-[11.5px] text-[var(--text-4)]">{sub}</span>}
    </button>
  );
}

export default function Dashboard() {
  const { firm, companies } = useApp();
  const nav = useNavigate();
  const keyFor = useCompanyKey();
  const period = usePeriod((s) => s.period);
  const range = periodRange(period);
  const dash = useAsync(() => dashboardRepo.get(firm, range), [firm, range.from, range.to]);
  const sold = rangeSoFar(period);
  const prev = comparablePrevious(period);
  const report = (fact: 'sales' | 'receipt', r: { from: string; to: string }) => reportRepo.grouped({ firm, fact, groupBy: 'ledger', range: r, filters: [], compareWith: 'none' });
  const salesNow = useAsync(() => report('sales', sold), [firm, sold.from, sold.to]);
  const salesBefore = useAsync(() => report('sales', { from: prev.from, to: prev.to }), [firm, prev.from, prev.to]);
  const receiptsNow = useAsync(() => report('receipt', sold), [firm, sold.from, sold.to]);
  const receiptsBefore = useAsync(() => report('receipt', { from: prev.from, to: prev.to }), [firm, prev.from, prev.to]);
  const salesmen = useAsync(() => reportRepo.grouped({ firm, fact: 'sales', groupBy: 'salesmen', range: sold, compareWith: 'none' }).catch(() => null), [firm, sold.from, sold.to]);
  const firms = firm === '__combined__' ? companies.map((c) => c.key).filter((k) => k !== '__combined__') : [String(firm)];
  const bills = useAsync(() => billsFor(firms).catch(() => null), [firms.join('|')]);
  const approvals = useAsync(() => orderManagementRepo.overview(String(firm)).catch(() => null), [firm]);
  useRegisterRefresh(() => { dash.reload(); salesNow.reload(); salesBefore.reload(); receiptsNow.reload(); receiptsBefore.reload(); salesmen.reload(); bills.reload(); approvals.reload(); });

  const k = (dash.data?.kpis || {}) as Record<string, Kpi>;
  const loading = dash.loading || dash.stale;
  const waits = (s: { loading: boolean; stale: boolean; data: unknown }) => s.stale || (s.loading && !s.data);
  const sales = salesNow.stale ? null : salesNow.data;
  const receipts = receiptsNow.stale ? null : receiptsNow.data;
  const topParties = (sales?.rows || []).filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 5);
  const leftOut = ownFirmsNote(sales, receipts);
  const c = bills.data?.counts;
  const toApprove = (approvals.data as any)?.submitted || 0;
  const held = (approvals.data as any)?.paymentHold || 0;
  const count = (n: number | undefined, word: string) => (n == null ? '' : `${n.toLocaleString('en-IN')} ${n === 1 ? word : word === 'party' ? 'parties' : `${word}s`}`);

  const needs = [
    ...(toApprove > 0 ? [{ key: 'approve', title: `${toApprove} order${toApprove === 1 ? '' : 's'} to approve`, sub: `${inr((approvals.data as any)?.pendingApprovalValue || 0)}${toApprove > 1 ? ' in all' : ''}`, to: '/m/approvals', dot: 'bg-[var(--accent)]' }] : []),
    ...(c?.notSent ? [{ key: 'notsent', title: `${c.notSent} bill${c.notSent === 1 ? '' : 's'} not sent by dispatch`, sub: inr(c.notSentValue || 0), to: '/m/bills?tab=not_sent', dot: 'bg-[var(--bad)]' }] : []),
    ...(held > 0 ? [{ key: 'held', title: `${held} order${held === 1 ? '' : 's'} held for payment`, sub: 'over the credit limit', to: '/m/credit?tab=holds', dot: 'bg-[var(--warn)]' }] : []),
  ];
  const topSalesmen = ((salesmen.data?.rows || []) as { name: string; amount: number; voucherCount: number }[]).filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 5);

  return (
    <div className="space-y-4 pb-2">
      <SearchLauncher />
      <ActionRow role="Admin" />

      {needs.length > 0 && (
        <section>
          <SectionTitle>Needs you</SectionTitle>
          <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
            {needs.map((n) => <ListRow key={n.key} title={n.title} subtitle={n.sub} leading={<span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${n.dot}`} />} onClick={() => nav(n.to)} />)}
          </div>
        </section>
      )}
      { }
      {((!approvals.loading && !approvals.data) || (!bills.loading && !bills.data)) && (
        <Notice>{!approvals.data && !bills.data ? 'Orders to approve and bills not sent' : !approvals.data ? 'Orders to approve' : 'Bills not sent'} could not be checked. Pull down to try again.</Notice>
      )}

      <PeriodBar />
      {dash.error ? <Notice tone="red">The figures could not load. Pull down to try again.</Notice> : (
        <section aria-label="Key numbers" className="grid grid-cols-2 overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--border-soft)] shadow-[var(--sh-1)]" style={{ gap: 1 }}>
          <Tile label="Sales" loading={waits(salesNow)} value={sales ? inr(sales.total.amount) : '—'} to="/m/reports/sales"
            sub={sales ? <>{count(sales.total.voucherCount, 'bill')} {!waits(salesBefore) && salesBefore.data && <Growth now={sales.total.amount || 0} before={salesBefore.data.total.amount} />}</> : undefined} />
          <Tile label="Collections" loading={waits(receiptsNow)} value={receipts ? inr(receipts.total.amount) : '—'} to="/m/reports/receipts"
            sub={receipts ? <>{count(receipts.total.voucherCount, 'receipt')} {!waits(receiptsBefore) && receiptsBefore.data && <Growth now={receipts.total.amount || 0} before={receiptsBefore.data.total.amount} />}</> : undefined} />
          <Tile label="To receive" loading={loading} value={inr(k.receivable?.amount)} accent="text-[var(--bad)]" to="/m/parties" sub={(k.receivable?.advances || 0) > 0 ? `shops owe ${inr(k.receivable?.gross)} · paid ahead ${inr(k.receivable?.advances)}` : `${count(k.receivable?.count, 'party')} · today`} />
          <Tile label="To pay" loading={loading} value={inr(k.payable?.amount)} to="/m/parties?tab=pay" sub={`${count(k.payable?.count, 'party')} · today`} />
          <Tile label="Cash & bank" loading={loading} value={inr(k.cashBank?.amount)} to="/m/reports/cash-bank" sub="today" />
          <Tile label="Stock value" loading={loading} value={inr(k.stockValue?.amount)} to="/m/stock" sub={count(k.stockValue?.count, 'item')} />
        </section>
      )}
      {leftOut && <p className="-mt-2 px-1 text-[11.5px] leading-snug text-[var(--text-4)]">{leftOut}</p>}

      <TallyMarginCard />

      <section>
        <SectionTitle action={<SeeAll to="/m/reports/sales?g=salesmen" />}>Salesmen</SectionTitle>
        {salesmen.loading ? <Skeleton rows={3} /> : (
          <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
            {topSalesmen.map((r, i) => (
              <ListRow key={r.name} title={shownName('salesmen', r.name)} subtitle={count(r.voucherCount, 'bill')} leading={<Rank n={i + 1} />} right={inr(r.amount)}
                onClick={() => nav(`/m/reports/sales?${new URLSearchParams([['f', `salesmen|${r.name}`], ['g', 'ledger']])}`)} />
            ))}
            {!topSalesmen.length && <div className="px-4 py-5 text-[13px] text-[var(--text-3)]">{salesmen.data ? 'No sales in this period.' : 'Could not load. Pull down to try again.'}</div>}
          </div>
        )}
      </section>

      <section>
        <SectionTitle action={<SeeAll to="/m/reports/sales" />}>Top parties</SectionTitle>
        {waits(salesNow) ? <Skeleton rows={3} /> : (
          <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
            {topParties.map((r, i) => (
              <ListRow key={r.name} title={r.name} leading={<Rank n={i + 1} />} right={inr(r.amount)} onClick={() => nav(partyPath(keyFor(null), r.name))} />
            ))}
            {!topParties.length && <div className="px-4 py-5 text-[13px] text-[var(--text-3)]">{salesNow.error ? 'Could not load. Pull down to try again.' : 'No sales in this period.'}</div>}
          </div>
        )}
      </section>
    </div>
  );
}

function Rank({ n }: { n: number }) {
  return <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--surface-3)] text-[12px] font-semibold tabular-nums text-[var(--text-3)]">{n}</span>;
}

interface TallyFirmM { key: string; label: string; from: string; to: string; sales: number; gross: number; net: number; grossPct: number | null; netPct: number | null; unplaced?: { ledgers: number; amount: number } }
function TallyMarginCard() {
  const [d, setD] = React.useState<{ firms: TallyFirmM[]; loading?: string[] } | null>(null);
  const [err, setErr] = React.useState('');
  React.useEffect(() => {
    let live = true;
    pbGet<{ firms: TallyFirmM[]; loading?: string[] }>('/tally-margins?firm=all').then((x) => { if (live) setD(x); }).catch((e) => { if (live) setErr((e as Error).message); });
    return () => { live = false; };
  }, []);
  const pc = (m: number | null) => (m == null ? '—' : `${m.toFixed(1)}%`);
  const dm = (s: string) => (s && s.length === 8 ? `${Number(s.slice(6, 8))} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][Number(s.slice(4, 6)) - 1]}` : '');
  return (
    <section>
      <SectionTitle>Margin · from Tally</SectionTitle>
      {err ? <Notice tone="red">Margin could not load: {err}</Notice> : !d ? <Skeleton rows={2} /> : !d.firms.length ? (
        <div className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-4 py-4 text-[13px] text-[var(--text-3)]">{d.loading?.length ? 'Tally books still loading. Pull down in a few minutes.' : 'No current Tally book yet.'}</div>
      ) : (
        <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)]">
          {d.firms.map((f) => (
            <div key={f.key} className="border-b border-[var(--border-soft)] px-4 py-3 last:border-b-0">
              <div className="flex items-baseline justify-between gap-2"><b className="text-[14px]">{f.label}</b><span className="text-[12px] text-[var(--text-3)]">{dm(f.from)} – {dm(f.to)}</span></div>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <div><div className="text-[24px] font-bold tabular-nums leading-none">{pc(f.grossPct)}</div><div className="mt-1 text-[12px] text-[var(--text-3)]">gross · {inr(f.gross)}</div></div>
                <div><div className={`text-[24px] font-bold tabular-nums leading-none ${(f.netPct ?? 0) < 0 ? 'text-[var(--bad)]' : ''}`}>{pc(f.netPct)}</div><div className="mt-1 text-[12px] text-[var(--text-3)]">net · {inr(f.net)}</div></div>
              </div>
              <div className="mt-1 text-[12px] text-[var(--text-3)]">on {inr(f.sales)} sales, all brands</div>
              {f.unplaced && f.unplaced.ledgers > 0 && <div className="mt-1 text-[12px] text-[var(--bad)]">Not counted: {f.unplaced.ledgers} {f.unplaced.ledgers === 1 ? 'ledger' : 'ledgers'} ({inr(f.unplaced.amount)}) with a group missing from the books. Margin may be off.</div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
