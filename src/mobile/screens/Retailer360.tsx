import React, { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { IconBook, IconReceipt, IconWallet } from '../../components/ui/Icons';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { reportRepo } from '../../data/repositories/reportRepo';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import type { RetailerOrder, RetailerSale } from '../../types/retailer';
import type { ConfirmationRequest } from '../../types/accountConfirmation';
import { inr, inrDrCr, inrExact, displayDate } from '../../utils/format';
import { BillDetails } from '../../components/records/BillDetails';
import { isOpenOrder } from '../../utils/openOrders';
import { submitWrite } from '../offline/outbox';
import { forgetShop, rememberShopOpened, shopCall } from '../offline/shopCache';
import { checkPromise, promiseMinDate } from '../../utils/promiseCheck';
import { indiaIsoDate } from '../../utils/indiaDate';
import { openWhatsApp, shareOrCopy, shareFile } from '../share';
import { InvoicePdfButton } from '../invoicePdf';
import { dateKey, daysPastDue, dueText } from '../billDue';
import { OrderState } from '../orderState';
import { useRegisterRefresh } from '../usePullToRefresh';
import StatementSheet from '../StatementSheet';
import OnlinePaySheet from '../OnlinePaySheet';
import { ShopAccount } from '../../components/retailer/ShopAccount';
import { holdTaps } from '../tapGuard';
import { canOpenOrder, canOpenVisits } from '../canOpen';
import { visitOrderWord } from '../../utils/visitOrder';
import ShopComplaintsCard from '../ShopComplaintsCard';
import { PeriodBar } from '../PeriodBar';
import { usePeriod, rangeSoFar } from '../period';
import { indiaYmd } from '../../utils/indiaDate';
import {
  BigButton,
  BottomSheet,
  EmptyState,
  Field,
  FilterChips,
  FirmWriteNotice,
  InlineError,
  ListRow,
  MCard,
  MInput,
  MTextarea,
  Pill,
  SectionTitle,
  Skeleton,
  StatTile,
  type Tone,
} from '../ui';

type Tab =
  | 'snapshot'
  | 'sales'
  | 'products'
  | 'outstanding'
  | 'orders'
  | 'dispatch'
  | 'shortage'
  | 'visits'
  | 'notes';

const TABS: { key: Tab; label: string }[] = [
  { key: 'snapshot', label: 'Summary' },
  { key: 'sales', label: 'Sales' },
  { key: 'products', label: 'Products' },
  { key: 'outstanding', label: 'Outstanding' },
  { key: 'orders', label: 'Orders' },
  { key: 'dispatch', label: 'Dispatch' },
  { key: 'shortage', label: 'Shortage' },
  { key: 'visits', label: 'Visits' },
  { key: 'notes', label: 'Notes' },
];
const SALESMAN_HIDDEN: Tab[] = ['shortage'];

function statusTone(status: string | null | undefined): Tone {
  const normalized = (status || '').toLowerCase();
  if (/broken|short|reject|delay|risk|overdue/.test(normalized)) return 'red';
  if (/pending|open|hold|partial|due/.test(normalized)) return 'amber';
  if (/deliver|complete|kept|closed|approve/.test(normalized)) return 'green';
  return 'ink';
}

const CONFIRMATION_TONE: Record<string, Tone> = {
  Confirmed: 'green', Reconciled: 'blue', Disputed: 'red', Sent: 'amber', Viewed: 'amber', Draft: 'ink', Expired: 'ink',
};
function confirmationDateLabel(request: ConfirmationRequest): string {
  return displayDate(request.resolved_at || request.sent_at || request.created_at);
}

function CardEmpty({ title, sub }: { title: string; sub?: string }) {
  return (
    <MCard className="p-3">
      <EmptyState title={title} sub={sub} />
    </MCard>
  );
}

function QuickAct({
  label,
  icon,
  tone,
  onClick,
  href,
  external,
}: {
  label: string;
  icon: React.ReactNode;
  tone: string;
  onClick?: () => void;
  href?: string;
  external?: boolean;
}) {
  const disabled = !href && !onClick;
  const inner = (
    <>
      <span className={`grid h-11 w-11 place-items-center rounded-full text-white ${tone}`}>{icon}</span>
      <span className="text-center text-[12px] font-semibold leading-tight text-[var(--text-2)]">{label}</span>
    </>
  );
  const cls = `flex min-h-[65px] flex-col items-center gap-1.5 rounded-[var(--r-md)] py-1 ${disabled ? 'cursor-not-allowed opacity-35' : 'active:bg-[var(--surface-3)]'}`;
  return href ? (
    <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined} className={cls}>{inner}</a>
  ) : (
    <button type="button" disabled={disabled} onClick={onClick} className={cls}>{inner}</button>
  );
}

const PhoneIcon = (
  <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.8}>
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.6A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
  </svg>
);
const WaIcon = (
  <svg viewBox="0 0 24 24" width={20} height={20} fill="currentColor">
    <path d="M12 2a10 10 0 0 0-8.6 15l-1.4 5 5.1-1.3A10 10 0 1 0 12 2zm0 18a8 8 0 0 1-4.1-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8 8 0 1 1 12 20zm4.4-6c-.2-.1-1.4-.7-1.6-.8s-.4-.1-.5.1-.6.8-.8 1-.3.2-.5.1a6.5 6.5 0 0 1-3.2-2.8c-.2-.4.2-.4.6-1.2a.5.5 0 0 0 0-.5l-.8-1.8c-.2-.5-.4-.4-.5-.4h-.5a1 1 0 0 0-.7.3A2.8 2.8 0 0 0 6.5 9c0 1.6 1.2 3.2 1.4 3.4s2.3 3.6 5.6 5c.8.3 1.4.5 1.9.7.8.2 1.5.2 2 .1.6-.1 1.8-.7 2-1.4s.3-1.3.2-1.4z" />
  </svg>
);
const VisitIcon = (
  <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z" />
    <circle cx="12" cy="10" r="2.5" />
  </svg>
);

function SalesPdfButton({ ledgerName, firmName, sales }: { ledgerName: string; firmName: string; sales: RetailerSale[] }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  async function share() {
    setBusy(true); setNote('');
    try {
      const { salesListPdf } = await import('../statementPdf');
      const bytes = await salesListPdf({ ledgerName, firmName, lines: sales.map((s) => ({ date: s.date, no: s.no, type: s.type, amount: s.amount })) });
      const safe = ledgerName.replace(/[^\p{L}\p{M}\p{N} ._&-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Retailer';
      const outcome = await shareFile(bytes, `Bills ${safe}.pdf`, 'application/pdf', `${ledgerName} · ${sales.length} bills`);
      if (outcome === 'downloaded') setNote('The PDF is saved on this phone. Open WhatsApp, pick the contact and attach it.');
      else if (outcome === 'linked') setNote('WhatsApp opened with a link to the PDF. Pick the contact and send.');
      else if (outcome === 'unsupported') setNote('This phone could not share the PDF. Check the internet and try again.');
    } catch (e: any) { setNote(e?.message || 'Could not make the PDF.'); }
    finally { setBusy(false); }
  }
  return (
    <div>
      <button type="button" onClick={share} disabled={busy}
        className="flex w-full items-center justify-center gap-2 rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[14px] font-semibold text-[var(--accent-text)] disabled:opacity-60">
        <IconReceipt /> {busy ? 'Making the PDF…' : `Share ${sales.length} bill${sales.length === 1 ? '' : 's'} as PDF`}
      </button>
      {note && <div className="mt-1.5 text-[12px] text-[var(--text-3)]">{note}</div>}
    </div>
  );
}

/** Tally writes "Not Applicable" for an empty group; that is no name. */
const realName = (s?: string | null) => (s && !/^not applicable$/i.test(s.trim()) ? s : '');

export default function Retailer360() {
  const { id = '' } = useParams();
  const { firm, companies, setFirm } = useApp();
  const { user, permissions } = useAuth();
  const mayOrder = canOpenOrder(user, permissions), mayVisit = canOpenVisits(user);
  const salesman = /salesman/i.test(user?.role || '');
  const nav = useNavigate();
  const { data, loading, error, reload } = useAsync(() => shopCall(id, `detail:${firm}`, () => retailerRepo.detail(id, firm)), [id, firm]);
  const [tab, setTab] = useState<Tab>('snapshot');
  const [noteOpen, setNoteOpen] = useState(false);
  const [sp] = useSearchParams();
  const [promiseOpen, setPromiseOpen] = useState(sp.get('promise') === '1');
  const [payOpen, setPayOpen] = useState(false);
  const onlinePay = useAsync(() => retailerRepo.onlinePay(id).catch(() => null), [id]);
  const [statementOpen, setStatementOpen] = useState(sp.get('statement') === '1');
  const [bill, setBill] = useState<RetailerSale | null>(null);
  const [oldestFirst, setOldestFirst] = useState(false);
  const [order, setOrder] = useState<RetailerOrder | null>(null);
  const tabsRef = React.useRef<HTMLDivElement>(null);

  const retailerFirm = data?.retailer?.firm;
  const retailerName = data?.retailer?.ledgerName;
  const openOrders = useAsync(
    () => retailerFirm && retailerName ? shopCall(id, `orders:${retailerFirm}`, () => orderManagementRepo.list({ firm: retailerFirm, retailer: retailerName })) : Promise.resolve({ rows: [] }),
    [retailerFirm, retailerName],
  );
  React.useEffect(() => { if (retailerName) rememberShopOpened(user?.id, firm, { id, ledgerName: retailerName, firm: retailerFirm || firm }); }, [user?.id, firm, id, retailerName, retailerFirm]);
  const confirmationRequests = useAsync(
    () => retailerFirm && retailerName ? accountConfirmationRepo.requests(retailerFirm, retailerName) : Promise.resolve({ rows: [] }),
    [retailerFirm, retailerName],
  );
  const [confirmSheetOpen, setConfirmSheetOpen] = useState(false);

  const reloadShop = () => { forgetShop(id); reload(); openOrders.reload(); };
  useRegisterRefresh(() => { reloadShop(); confirmationRequests.reload(); });

  if (loading) return <Skeleton rows={8} />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  if ((data as any)?.notYourParty) {
    return (
      <div className="space-y-3">
        <EmptyState title="Not one of your parties" sub={(data as any).error || 'Find this shop in the visit search and pick it, or start a visit there.'} />
        <BigButton onClick={() => nav('/m/visits?tab=visit')}>Find it in the visit search</BigButton>
      </div>
    );
  }
  if (!data?.ok || !data.retailer) {
    return <EmptyState title="Retailer not found" sub="The retailer may be outside your firm access or no longer exists." />;
  }

  const r = data.retailer;
  const p = data.pending;
  const concreteFirm = r.firm || firm;
  const openOrderRows = (openOrders.data?.rows || []).filter(isOpenOrder);
  const sortedSales = [...(data.salesHistory || [])].sort((a, b) => (oldestFirst ? 1 : -1) * dateKey(a.date).localeCompare(dateKey(b.date)));

  const firmName = companies.find((company) => company.key === r.firm)?.name || r.firm || 'Firm unavailable';
  const phoneDigits = (r.mobile || '').replace(/[^\d]/g, '');
  const whatsappNumber = phoneDigits.length === 10
    ? `91${phoneDigits}`
    : phoneDigits.length === 11 && phoneDigits.startsWith('0')
      ? `91${phoneDigits.slice(1)}`
      : phoneDigits;
  const activeMismatches = data.mismatches.filter((item) => item.severity !== 'OK');
  const confirmationRows = confirmationRequests.data?.rows || [];
  const latestConfirmation = confirmationRows.length
    ? [...confirmationRows].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''))[0]
    : null;
  const openDisputeCount = confirmationRows.filter((request) => request.status === 'Disputed').length;

  function launchForRetailer(path: string) {
    if (r.firm) setFirm(r.firm);
    nav(path);
  }

  function openTab(next: Tab) {
    setTab(next);
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }

  function openIssue(item: { issue: string; detail: string }) {
    const issue = item.issue.toLowerCase();
    if (issue.includes('approved but not dispatched')) {
      const numbers = (item.detail.split(':')[1] || '').split(',').map((s) => s.trim()).filter(Boolean);
      if (numbers.length === 1) launchForRetailer(`/m/orders?order=${encodeURIComponent(numbers[0])}`);
      else openTab('dispatch');
    } else if (issue.includes('dispatched but not')) openTab('dispatch');
    else if (issue.includes('shortage')) { if (salesman) launchForRetailer('/m/shortage'); else openTab('shortage'); }
    else if (issue.includes('promise')) openTab('outstanding');
    else if (issue.includes('outstanding')) setStatementOpen(true);
    else if (issue.includes('no order') && mayOrder) launchForRetailer(`/m/order?retailer=${encodeURIComponent(r.ledgerName)}`);
    else openTab('orders');
  }
  const ISSUE_ACTION: [RegExp, string][] = [
    [/approved but not dispatched/i, 'Open order'], [/dispatched but not/i, 'See dispatch'], [/shortage/i, 'See shortage'],
    [/promise/i, 'See promises'], [/outstanding/i, 'See ledger'], [/no order/i, mayOrder ? 'Post order' : 'See orders'],
  ];
  const issueAction = (issue: string) => ISSUE_ACTION.find(([re]) => re.test(issue))?.[1] || 'Open';

  return (
    <div className="space-y-4">
      {(data as any).outsideList && (
        <div className="rounded-[var(--r-md)] border border-[var(--warn-line,var(--border))] bg-[var(--warn-bg)] px-3 py-2 text-[13px] text-[var(--warn)]">
          <span className="font-semibold">Not one of your regular shops</span>{(data as any).underSalesman ? ` · under ${(data as any).underSalesman}` : ''}. {(data as any).outsideAccess === 'all' ? 'You can see every shop' : <>It opens because you {(data as any).outsideAccess === 'visit' ? 'are visiting it' : 'found it in the search'}</>}: you can take its order, a promise and show its statement. Its sales stay with its own salesman.
        </div>
      )}
      { }
      <div>
        <MCard className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="break-words text-[17px] font-bold leading-snug">{r.ledgerName}</div>
              <div className="mt-1 text-[12px] text-[var(--text-3)]">{firmName}</div>
              <div className="mt-0.5 break-words text-[12px] text-[var(--text-4)]">
                {r.state || 'City / district unavailable'} · {r.salesman || 'Salesman unassigned'}
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <Pill tone={r.outstanding > 0 ? 'red' : 'green'}>{r.outstanding > 0 ? `${inr(r.outstanding)} due` : 'Nothing due'}</Pill>
            </div>
          </div>
        </MCard>
      </div>

      <div>
        <SectionTitle>Quick actions</SectionTitle>
        <MCard className="grid grid-cols-3 gap-x-1 gap-y-2 p-3">
          <QuickAct label={phoneDigits ? 'Call' : 'No phone'} icon={PhoneIcon} tone="bg-emerald-500" href={phoneDigits ? `tel:${phoneDigits}` : undefined} />
          <QuickAct label={phoneDigits ? 'WhatsApp' : 'No WhatsApp'} icon={WaIcon} tone="bg-[var(--ok)]" href={whatsappNumber ? `https://wa.me/${whatsappNumber}` : undefined} external />
          {mayOrder && <QuickAct label="Post order" icon={<IconReceipt width={20} height={20} />} tone="bg-[var(--accent)]" onClick={() => launchForRetailer(`/m/order?retailer=${encodeURIComponent(r.ledgerName)}`)} />}
          {mayVisit && <QuickAct label="Visit" icon={VisitIcon} tone="bg-purple-600" onClick={() => launchForRetailer(`/m/visits?tab=visit&retailer=${encodeURIComponent(r.ledgerName)}`)} />}
          <QuickAct label="Promise" icon={<IconWallet width={20} height={20} />} tone="bg-amber-500" onClick={() => setPromiseOpen(true)} />
          <QuickAct label="Add note" icon={<IconBook width={20} height={20} />} tone="bg-[var(--text-2)]" onClick={() => setNoteOpen(true)} />
          <QuickAct label="Statement" icon={<IconBook width={20} height={20} />} tone="bg-green-700" onClick={() => setStatementOpen(true)} />
          {onlinePay.data?.on && <QuickAct label={onlinePay.data.test ? 'Pay link (test)' : 'Pay link'} icon={<IconWallet width={20} height={20} />} tone="bg-sky-600" onClick={() => setPayOpen(true)} />}
        </MCard>
      </div>

      <div ref={tabsRef} className="scroll-mt-16">
        <FilterChips options={salesman ? TABS.filter((t) => !SALESMAN_HIDDEN.includes(t.key)) : TABS} value={tab} onChange={setTab} />
      </div>

      <div>
        {tab === 'snapshot' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              { }
              <StatTile label="Billed" value={inr(r.totalSales)} sub={data?.priorPeriod ? 'before GST, selected dates' : 'before GST, all dates'} tone="green" />
              <StatTile label="Avatar Sales" value={inr(r.avatarSales)} sub={`${Math.round(r.avatarPenetration)}% share`} tone="blue" />
              <StatTile label="Wholesale Sales" value={inr(r.wholesaleSales)} tone="purple" />
              <StatTile label="Outstanding" value={inr(r.outstanding)} tone={r.outstanding > 0 ? 'red' : 'green'} />
              <StatTile label="Last Sale" value={displayDate(r.lastSaleDate)} tone="ink" />
              <StatTile label="Last Visit" value={displayDate(p.lastVisitDate)} tone="ink" />
              <StatTile label="Open Orders" value={openOrders.loading ? '…' : openOrderRows.length} sub={openOrders.error ? 'Could not load' : undefined} tone={openOrderRows.length ? 'amber' : 'green'} onClick={() => setTab('orders')} />
              <StatTile label="Pending Dispatch" value={p.pendingDispatchCount} tone={p.pendingDispatchCount ? 'amber' : 'green'} />
              {!salesman && <StatTile label="Shortage Value" value={inr(p.shortageValue)} tone={p.shortageValue ? 'red' : 'green'} />}
              <StatTile label="Open Promises" value={p.openPromiseCount} sub={p.brokenPromiseCount ? `${p.brokenPromiseCount} broken` : undefined} tone={p.brokenPromiseCount ? 'red' : p.openPromiseCount ? 'amber' : 'green'} />
            </div>

            <ShopComplaintsCard id={id} />

            <SellThese id={id} />

            <WhatTheyBuy firm={concreteFirm} ledgerName={r.ledgerName} />

            {activeMismatches.length > 0 && (
              <div>
                <SectionTitle>Needs attention</SectionTitle>
                <MCard>
                  {activeMismatches.slice(0, 6).map((item, index) => (
                    <ListRow
                      key={`${item.issue}-${index}`}
                      title={item.issue}
                      subtitle={<span>{item.detail} · {item.source}</span>}
                      right={<Pill tone={statusTone(item.severity)}>{item.severity}</Pill>}
                      rightSub={<span className="font-semibold text-[var(--accent-text)]">{issueAction(item.issue)}</span>}
                      onClick={() => openIssue(item)}
                    />
                  ))}
                </MCard>
              </div>
            )}

            {confirmationRequests.loading ? (
              <div><SectionTitle>Account confirmation</SectionTitle><Skeleton rows={1} /></div>
            ) : latestConfirmation && (
              <div>
                <SectionTitle>Account confirmation</SectionTitle>
                <MCard>
                  <ListRow
                    title={`Statement ${latestConfirmation.status.toLowerCase()}`}
                    subtitle={confirmationDateLabel(latestConfirmation)}
                    right={<Pill tone={CONFIRMATION_TONE[latestConfirmation.status] || 'ink'}>{latestConfirmation.status}</Pill>}
                    rightSub={openDisputeCount > 0 ? `${openDisputeCount} open dispute${openDisputeCount === 1 ? '' : 's'}` : undefined}
                    onClick={() => setConfirmSheetOpen(true)}
                  />
                </MCard>
              </div>
            )}

            <div>
              <SectionTitle>Contact & location</SectionTitle>
              <MCard className="space-y-2 p-3">
                <div className="text-[12px]"><span className="text-[var(--text-4)]">Owner: </span>{r.ownerName || 'Unavailable'}</div>
                <div className="text-[12px]"><span className="text-[var(--text-4)]">Address: </span>{r.address || 'Unavailable'}</div>
                <div className="text-[12px]"><span className="text-[var(--text-4)]">GSTIN: </span>{r.gstin || 'Unavailable'}</div>
                <div className="text-[12px]"><span className="text-[var(--text-4)]">Mobile: </span>{r.mobile || 'Unavailable'}{r.secondaryMobile ? ` · ${r.secondaryMobile}` : ''}</div>
                {r.email && <div className="text-[12px]"><span className="text-[var(--text-4)]">Email: </span>{r.email}</div>}
                <div className="text-[12px]">
                  <span className="text-[var(--text-4)]">GPS: </span>
                  {r.gpsLatitude != null && r.gpsLongitude != null
                    ? <a className="font-semibold text-[var(--accent-text)]" href={`https://maps.google.com/?q=${r.gpsLatitude},${r.gpsLongitude}`} target="_blank" rel="noreferrer">{r.gpsLatitude.toFixed(5)}, {r.gpsLongitude.toFixed(5)} →</a>
                    : <span>Not captured yet — record one from a Visit check-in</span>}
                </div>
                {data.tags.length > 0 && <div className="flex flex-wrap gap-1 pt-1">{data.tags.map((tag) => <Pill key={tag}>{tag}</Pill>)}</div>}
              </MCard>
            </div>
          </div>
        )}

        {tab === 'sales' && (
          data.salesHistory.length === 0
            ? <CardEmpty title="No sales in this period" sub="Sales history is read from the current Retailer 360 period." />
            : <div className="space-y-2">
              <SalesPdfButton ledgerName={data.retailer.ledgerName} firmName={(companies.find((c) => c.key === data.retailer.firm)?.name) || data.retailer.firm} sales={data.salesHistory} />
              <button type="button" onClick={() => setOldestFirst((v) => !v)} className="flex min-h-11 w-full items-center justify-between rounded-[var(--r-md)] border border-[var(--border-soft)] bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--text-2)] active:bg-[var(--surface-3)]">
                <span>{oldestFirst ? 'Oldest bill first' : 'Latest bill first'}</span>
                <span aria-hidden className="text-[18px] leading-none text-[var(--accent-text)]">{oldestFirst ? '↑' : '↓'}</span>
              </button>
              <MCard>{sortedSales.slice(0, 60).map((sale, index) => (
              <ListRow
                key={`${sale.no}-${sale.date}-${index}`}
                title={sale.no || sale.type || 'Sales voucher'}
                subtitle={<span>{sale.type || 'Sale'} · {displayDate(sale.date)}{dueText(sale.dueDate) ? ` · ${dueText(sale.dueDate)}` : ''}</span>}
                note={sale.narration}
                right={inr(sale.amount)}
                rightSub={sale.balance == null ? 'View bill' : <span className="font-medium text-[var(--text-2)]">({inrDrCr(sale.balance, { money: inr })})</span>}
                tone="green"
                onClick={() => setBill(sale)}
              />
            ))}</MCard>
              {data.salesHistory.length > 60 && <div className="text-center text-[12px] text-[var(--text-4)]">Showing 60 of {data.salesHistory.length} here · the PDF has all of them</div>}
            </div>
        )}

        {tab === 'products' && (
          data.products.length === 0
            ? <CardEmpty title="No product purchases" sub="Products appear after sales are available for this retailer and period." />
            : <MCard>{data.products.slice(0, 60).map((product) => (
              <ListRow
                key={product.name}
                title={product.name}
                subtitle={<span>{[product.classification, realName(product.category) || realName(product.stockGroup), `last ${displayDate(product.lastPurchaseDate)}`].filter(Boolean).join(' · ')}</span>}
                right={inr(product.value)}
                rightSub={`${product.qty} qty · ${product.repeatCount} buys`}
                tone={product.classification === 'Avatar' ? 'blue' : 'purple'}
              />
            ))}</MCard>
        )}

        {tab === 'outstanding' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <StatTile label="Outstanding" value={inr(r.outstanding)} tone={r.outstanding > 0 ? 'red' : 'green'} />
              <StatTile label="Open Promises" value={p.openPromiseCount} tone={p.openPromiseCount ? 'amber' : 'green'} />
              <StatTile label="Broken Promises" value={p.brokenPromiseCount} tone={p.brokenPromiseCount ? 'red' : 'green'} />
              {r.creditBehavior && !/^unknown$/i.test(r.creditBehavior) && <StatTile label="Pays" value={r.creditBehavior} tone={/risk|slow|block/i.test(r.creditBehavior) ? 'red' : 'ink'} />}
            </div>
            <ShopAccount id={id} />
            <SectionTitle action={<button type="button" className="text-[12px] font-semibold text-[var(--accent-text)]" onClick={() => setPromiseOpen(true)}>Add promise</button>}>Collection promises</SectionTitle>
            {p.collectionPromises.length === 0
              ? <CardEmpty title="No collection promises" sub="Record a promise from the quick actions above." />
              : <MCard>{p.collectionPromises.map((promise) => (
                <ListRow
                  key={promise.id}
                  title={`${inr(promise.promise_amount)} promised`}
                  subtitle={`Due ${displayDate(promise.promise_date)}`}
                  right={<Pill tone={statusTone(promise.liveStatus || promise.promise_status)}>{promise.liveStatus || promise.promise_status}</Pill>}
                />
              ))}</MCard>}
          </div>
        )}

        {tab === 'orders' && (
          data.orders.length === 0
            ? <CardEmpty title="No orders" sub="No sales orders are available for this retailer." />
            : <MCard>{data.orders.slice(0, 60).map((order, index) => (
              <ListRow
                key={`${order.no}-${index}`}
                title={order.no || 'Sales order'}
                subtitle={`${displayDate(order.date)} · ${order.itemCount} item${order.itemCount === 1 ? '' : 's'}`}
                right={inr(order.amount)}
                rightSub={<OrderState o={{ status: order.status || 'Ordered', dispatch: order.dispatch }} />}
                onClick={() => (order.appOrderId ? launchForRetailer(`/m/orders?order=${encodeURIComponent(order.no)}`) : setOrder(order))}
              />
            ))}</MCard>
        )}

        {tab === 'dispatch' && (
          p.dispatch.length === 0
            ? <CardEmpty title="Nothing pending dispatch" sub="No dispatch rows are linked to this retailer." />
            : <MCard>{p.dispatch.slice(0, 60).map((dispatch, index) => (
              <ListRow
                key={`${dispatch.orderNumber}-${index}`}
                title={dispatch.orderVoucherNo || dispatch.orderNumber}
                subtitle={<span>{dispatch.source === 'app' ? 'App order' : 'Tally order'}{dispatch.expectedDeliveryDate ? ` · expected ${displayDate(dispatch.expectedDeliveryDate)}` : ''}</span>}
                right={<Pill tone={dispatch.hasShortage ? 'red' : statusTone(dispatch.status)}>{dispatch.status || 'Pending'}</Pill>}
                rightSub={`${dispatch.leftText || dispatch.pendingQty} pending · ${dispatch.sentText || dispatch.dispatchedQty} sent`}
              />
            ))}</MCard>
        )}

        {tab === 'shortage' && (
          p.shortages.length === 0
            ? <CardEmpty title="No shortage lines" sub="There are no unresolved shortage lines linked to this retailer." />
            : <div className="space-y-3">
              <StatTile label="Shortage Value" value={inr(p.shortageValue)} tone="red" />
              <MCard>{p.shortages.slice(0, 60).map((shortage, index) => (
                <ListRow
                  key={`${shortage.orderNumber}-${shortage.item}-${index}`}
                  title={shortage.item}
                  subtitle={`Order ${shortage.orderNumber}`}
                  right={inr(shortage.shortageValue)}
                  rightSub={`${shortage.shortageQty} qty short`}
                  tone="red"
                />
              ))}</MCard>
            </div>
        )}

        {tab === 'visits' && (
          <div className="space-y-3">
            {mayVisit && <BigButton onClick={() => launchForRetailer(`/m/visits?tab=visit&retailer=${encodeURIComponent(r.ledgerName)}`)}>Start retailer visit</BigButton>}
            {p.visits.length === 0
              ? <CardEmpty title="No visits recorded" sub="Visit history appears here after a field visit is completed." />
              : <MCard>{p.visits.slice(0, 60).map((visit) => (
                <ListRow
                  key={visit.id}
                  title={displayDate(visit.visit_date)}
                  subtitle={<span>{visit.salesman || 'Salesman unavailable'}{!visit.order_created && visit.no_order_reason ? ` · ${visit.no_order_reason}` : ''}</span>}
                  right={<Pill tone={visit.order_created ? 'green' : 'ink'}>{visitOrderWord(visit)}</Pill>}
                />
              ))}</MCard>}
          </div>
        )}

        {tab === 'notes' && (
          <div className="space-y-3">
            <BigButton onClick={() => setNoteOpen(true)}>Add note</BigButton>
            {data.notes.length === 0
              ? <CardEmpty title="No notes yet" sub="Add the first field or follow-up note." />
              : <MCard>{data.notes.map((note) => (
                <div key={note.id} className="border-b border-[var(--border)] px-3 py-3 last:border-0">
                  <div className="whitespace-pre-wrap text-[13px] text-[var(--text)]">{note.note}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-[12px] text-[var(--text-4)]">
                    <span>{note.author || 'Unknown author'}</span><span>·</span><span>{displayDate(note.created_at)}</span>
                    {!!note.pinned && <Pill tone="blue">Pinned</Pill>}
                  </div>
                </div>
              ))}</MCard>}
          </div>
        )}

      </div>

      <OnlinePaySheet open={payOpen} onClose={() => setPayOpen(false)} id={id} shop={r.ledgerName} outstanding={r.outstanding} whatsapp={whatsappNumber || ''} />
      <NoteSheet open={noteOpen} onClose={() => setNoteOpen(false)} firm={concreteFirm} retailer={r.ledgerName} onSaved={reloadShop} />
      <PromiseSheet open={promiseOpen} onClose={() => setPromiseOpen(false)} firm={concreteFirm} retailer={r.ledgerName} salesman={r.salesman} outstanding={r.outstanding} onSaved={reloadShop} />
      <BillSheet sale={bill} onClose={() => setBill(null)} firm={bill?.firm || r.firm} firmName={firmName} retailer={r.ledgerName} phone={r.mobile} list={sortedSales} onStep={setBill} oldestFirst={oldestFirst} />
      <SalesOrderSheet order={order} onClose={() => setOrder(null)} firm={r.firm} firmName={firmName} retailer={r.ledgerName} />
      <ConfirmationSheet open={confirmSheetOpen} onClose={() => setConfirmSheetOpen(false)} requests={confirmationRows} />
      <StatementSheet open={statementOpen} onClose={() => setStatementOpen(false)} firm={concreteFirm} firmName={firmName} ledgerName={r.ledgerName} mobile={r.mobile} />
    </div>
  );
}

function DocPdfButton({ make, fileName, text }: { make: () => Promise<Uint8Array>; fileName: string; text: string }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  async function send() {
    setBusy(true); setNote('');
    try {
      const outcome = await shareFile(await make(), fileName, 'application/pdf', text);
      if (outcome === 'downloaded') setNote('The PDF is saved on this phone. Open WhatsApp, pick the contact and attach it.');
      else if (outcome === 'linked') setNote('WhatsApp opened with a link to the PDF. Pick the contact and send.');
      else if (outcome === 'unsupported') setNote('This phone could not share the PDF. Check the internet and try again.');
    } catch (e: any) { setNote(e?.message || 'Could not make the PDF.'); }
    finally { setBusy(false); }
  }
  return (
    <div className="col-span-2">
      <BigButton onClick={() => void send()} disabled={busy}>{busy ? 'Making the PDF…' : 'Send as PDF'}</BigButton>
      {note && <div className="mt-1 text-[12px] text-[var(--text-3)]">{note}</div>}
    </div>
  );
}
const pdfName = (kind: string, no: string, retailer: string) => `${kind} ${String(no || '').replace(/[\\/:*?"<>|]+/g, '-')} ${retailer.replace(/[^\p{L}\p{M}\p{N} ._&-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50)}.pdf`;

function SalesOrderSheet({ order, onClose, firm, firmName, retailer }: { order: RetailerOrder | null; onClose: () => void; firm: string; firmName: string; retailer: string }) {
  const { data, loading, error, reload } = useAsync(() => (order ? reportRepo.salesOrderLines(firm, order.key || '', order.no) : Promise.resolve(null)), [order?.key, order?.no, firm]);
  if (!order) return null;
  const lines = data?.rows || [];
  return (
    <BottomSheet open={!!order} onClose={onClose} title={order.no || 'Sales order'}
      footer={lines.length ? (
        <div className="grid grid-cols-2 gap-2">
          <DocPdfButton fileName={pdfName('Order', order.no, retailer)} text={`${retailer} · order ${order.no} · ${inr(order.amount)}`}
            make={async () => (await import('../statementPdf')).orderPdf({
              firmName, orderNo: order.no, orderDate: displayDate(order.date), retailer, total: order.amount, heading: 'Sales order',
              note: 'This is the order as booked. The bill follows and may differ from it.',
              lines: lines.map((l) => ({ name: l.name, qty: l.qty, unit: l.unit, rate: l.rate, amount: l.amount })),
            })} />
        </div>
      ) : undefined}>
      <div className="space-y-3">
        <div className="flex items-center justify-between rounded-[var(--r-md)] bg-[var(--surface-3)] p-3">
          <div className="text-[12px] text-[var(--text-4)]">Sales order · {displayDate(order.date)}</div>
          <div className="text-[18px] font-bold">{inr(order.amount)}</div>
        </div>
        {loading ? <Skeleton rows={4} /> : error ? <InlineError error={error} onRetry={reload} /> : lines.length === 0 ? (
          <EmptyState title="No item lines on this order" sub="Tally has no items for it." />
        ) : (
          <MCard>{lines.map((l, i) => <ListRow key={i} title={l.name} subtitle={<span>{l.qty} {l.unit} × {inrExact(l.rate)}</span>} right={inr(l.amount)} />)}</MCard>
        )}
      </div>
    </BottomSheet>
  );
}

function BillSheet({ sale, onClose, firm, firmName, retailer, phone, list = [], onStep, oldestFirst = false }: {
  sale: RetailerSale | null; onClose: () => void; firm: string; firmName: string; retailer: string; phone: string;
  list?: RetailerSale[]; onStep?: (s: RetailerSale) => void; oldestFirst?: boolean;
}) {
  const { range } = useApp();
  const [status, setStatus] = useState('');
  const { data, loading, error, reload } = useAsync(async () => {
    if (!sale) return null;
    if (sale.voucherId) return { detail: await reportRepo.voucherDetail(firm, sale.voucherId), missing: false, id: sale.voucherId };
    const list = await reportRepo.vouchers({ firm, range, fact: 'sales', dim: 'ledger', value: retailer });
    const match = (list.rows || []).find((v) => (v.voucherNo || '') === (sale.no || '')) || null;
    if (!match) return { detail: null, missing: true, id: null as number | null };
    const detail = await reportRepo.voucherDetail(firm, match.voucherId);
    return { detail, missing: false, id: match.voucherId as number | null };
  }, [sale?.voucherId, sale?.no, sale?.date, firm, retailer, range?.from, range?.to]);

  if (!sale) return null;
  const detail = data?.detail || null;
  const at = list.indexOf(sale);
  const prev = at > 0 ? list[at - 1] : null;
  const next = at >= 0 && at < list.length - 1 ? list[at + 1] : null;
  const due = daysPastDue(sale.dueDate);

  function billText(): string {
    const lines = [
      `*${retailer}*`,
      `Bill: ${sale!.no || '—'} · ${displayDate(sale!.date)}`,
      '',
      ...(detail?.bill
        ? [...detail.bill.lines.map((l) => `${l.name} — ${l.qty} ${l.unit} × ${inrExact(l.rate)}${l.disc ? ` − ${l.disc}%` : ''} = ${l.amount ? inrExact(l.amount) : 'Free'}`),
          '', ...detail.bill.charges.map((c) => `${c.name}: ${c.amount < 0 ? '−' : ''}${inrExact(Math.abs(c.amount))}`)]
        : (detail?.items || []).map((it) => `${it.name} — ${it.qty} ${it.unit || ''} × ${inrExact(it.rate)} = ${inr(it.amount)}`)),
      `*Total: ${inr(sale!.amount)}*`,
      '',
      `— ${firm}`,
    ].filter(Boolean);
    return lines.join('\n');
  }

  return (
    <BottomSheet open={!!sale} onClose={onClose} title={sale.no || 'Bill'}
      footer={(
        <div className="grid grid-cols-2 gap-2">
          { }
          {data?.id != null && (
            <div className="col-span-2"><InvoicePdfButton firm={firm} voucherId={data.id} no={sale.no || ''} party={retailer} amountText={inr(sale.amount)} /></div>
          )}
          <BigButton tone="ghost" onClick={async () => {
            try { const out = await shareOrCopy(`Bill ${sale.no}`, billText()); setStatus(out === 'copied' ? 'Copied' : out === 'shared' ? 'Shared' : ''); }
            catch { setStatus('Sharing unavailable'); }
          }}>{status || 'Share / Copy'}</BigButton>
          <BigButton onClick={() => openWhatsApp(phone, billText())}>WhatsApp</BigButton>
        </div>
      )}>
      <div className="space-y-3">
        { }
        <div className="sticky top-0 z-10 -mx-4 space-y-2 bg-[var(--bg)] px-4 pb-2 pt-1">
          {list.length > 1 && at >= 0 && onStep && (
            <div className="flex items-center justify-between gap-2">
              <button type="button" disabled={!prev} onClick={() => prev && onStep(prev)} className="min-h-10 rounded-full border border-[var(--border-soft)] px-3 text-[13px] font-semibold text-[var(--text-2)] disabled:opacity-35">← {oldestFirst ? 'Older' : 'Newer'}</button>
              <span className="text-[12px] tabular-nums text-[var(--text-4)]">{at + 1} of {list.length}</span>
              <button type="button" disabled={!next} onClick={() => next && onStep(next)} className="min-h-10 rounded-full border border-[var(--border-soft)] px-3 text-[13px] font-semibold text-[var(--text-2)] disabled:opacity-35">{oldestFirst ? 'Newer' : 'Older'} →</button>
            </div>
          )}
          <div className="flex items-center justify-between rounded-[var(--r-md)] bg-[var(--surface-3)] p-3">
            <div>
              <div className="text-[12px] text-[var(--text-4)]">{sale.type || 'Sale'} · {displayDate(sale.date)}</div>
              {dueText(sale.dueDate) && <div className={`text-[12.5px] font-semibold ${due != null && due > 0 ? 'text-[var(--bad)]' : 'text-[var(--text-2)]'}`}>{dueText(sale.dueDate)}{due != null && due > 0 ? ` · ${due} day${due === 1 ? '' : 's'} past` : ''}</div>}
              {!phone && <div className="text-[12px] text-[var(--warn)]">No mobile on file — WhatsApp will ask you to pick a contact</div>}
            </div>
            <div className="text-[18px] font-bold">{inr(sale.amount)}</div>
          </div>
          {sale.narration && <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-2.5 text-[12.5px] text-[var(--text-2)]"><span className="font-semibold">Narration: </span>{sale.narration}</div>}
        </div>

        {loading ? <Skeleton rows={4} /> : error ? <InlineError error={error} onRetry={reload} /> : data?.missing ? (
          <EmptyState title="Bill lines unavailable" sub="This voucher isn’t in the current period’s voucher register, so its items can’t be loaded. The header figures above are real." />
        ) : (detail?.items || []).length === 0 ? (
          <EmptyState title="No item lines on this voucher" sub="It may be a value-only entry." />
        ) : (
          <div>
            <SectionTitle>Items · {(detail?.items || []).length}</SectionTitle>
            <BillDetails detail={detail!} />
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

function ConfirmationSheet({ open, onClose, requests }: { open: boolean; onClose: () => void; requests: ConfirmationRequest[] }) {
  const sorted = [...requests].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  return (
    <BottomSheet open={open} onClose={onClose} title="Account Confirmation History">
      {sorted.length === 0 ? (
        <EmptyState title="No confirmation requests" sub="This retailer hasn't been sent a statement to confirm yet." />
      ) : (
        <MCard>
          {sorted.map((request) => (
            <ListRow
              key={request.id}
              title={`Statement ${request.status.toLowerCase()}`}
              subtitle={confirmationDateLabel(request)}
              right={<Pill tone={CONFIRMATION_TONE[request.status] || 'ink'}>{request.status}</Pill>}
            />
          ))}
        </MCard>
      )}
    </BottomSheet>
  );
}

function NoteSheet({
  open,
  onClose,
  firm,
  retailer,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  firm: string;
  retailer: string;
  onSaved: () => void;
}) {
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  async function save() {
    if (!note.trim()) return;
    setSaving(true);
    setMsg('');
    const result = await submitWrite({
      entityType: 'note',
      firm,
      payload: { firm, retailerLedgerName: retailer, note: note.trim() },
      label: `Note · ${retailer}`,
    });
    setSaving(false);
    if (result.status === 'synced' || result.status === 'conflict') {
      setNote('');
      onSaved();
      holdTaps(); onClose();
    } else if (result.queued) {
      setNote('');
      holdTaps(); onClose();
    } else {
      setMsg(result.error || 'Could not save note');
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Add note" footer={<BigButton onClick={save} disabled={saving || !note.trim()}>{saving ? 'Saving…' : 'Save note'}</BigButton>}>
      <div className="space-y-3">
        <FirmWriteNotice firm={firm} />
        <Field label="Note"><MTextarea rows={4} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Visit note, follow-up, reminder…" /></Field>
        {msg && <div className="text-[12px] text-[var(--bad)]">{msg}</div>}
      </div>
    </BottomSheet>
  );
}

function PromiseSheet({
  open,
  onClose,
  firm,
  retailer,
  salesman,
  outstanding,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  firm: string;
  retailer: string;
  salesman: string;
  outstanding: number;
  onSaved: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => indiaIsoDate(Date.now() + 3 * 86_400_000));
  const [note, setNote] = useState('');
  const [overReason, setOverReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const check = checkPromise({ date, amount, balance: outstanding, overReason });

  async function save() {
    const promiseAmount = Number(amount);
    if (check.error) {
      setMsg(check.error);
      return;
    }
    setSaving(true);
    setMsg('');
    const result = await submitWrite({
      entityType: 'collection_promise',
      firm,
      label: `Promise · ${retailer}`,
      payload: {
        firm,
        retailerLedgerName: retailer,
        salesman,
        outstandingAmount: outstanding,
        promiseAmount,
        promiseDate: date,
        promiseNote: note.trim(),
        recordedOn: indiaIsoDate(),
        confirmOver: check.over === true,
        overReason: check.over ? overReason.trim() : '',
      },
    });
    setSaving(false);
    if (result.status === 'synced' || result.status === 'conflict') {
      setAmount('');
      setNote('');
      setOverReason('');
      onSaved();
      holdTaps(); onClose();
    } else if (result.queued) {
      setAmount('');
      setNote('');
      holdTaps(); onClose();
    } else {
      setMsg(result.error || 'Could not save collection promise');
    }
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Collection promise" footer={<BigButton onClick={save} disabled={saving || !amount || !date}>{saving ? 'Saving…' : 'Record promise'}</BigButton>}>
      <div className="space-y-3">
        <FirmWriteNotice firm={firm} />
        <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-3 text-[12px]">
          <span className="text-[var(--text-4)]">Current outstanding: </span>
          <span className="font-bold text-[var(--bad)]">{inr(outstanding)}</span>
        </div>
        <Field label="Promised Amount"><MInput inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1'))} placeholder="₹" /></Field>
        <Field label="Promise Date"><MInput type="date" min={promiseMinDate()} value={date} onChange={(event) => setDate(event.target.value)} /></Field>
        {check.over && <Field label="More than the shop owes. Why?"><MInput value={overReason} onChange={(event) => setOverReason(event.target.value)} placeholder="For example: also pays the new bill" /></Field>}
        <Field label="Note (optional)"><MTextarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} /></Field>
        {msg && <div className="text-[12px] text-[var(--bad)]">{msg}</div>}
      </div>
    </BottomSheet>
  );
}

function WhatTheyBuy({ firm, ledgerName }: { firm: string; ledgerName: string }) {
  const period = usePeriod((st) => st.period);
  const range = rangeSoFar(period);
  const brands = useAsync(() => reportRepo.grouped({ firm, range, fact: 'sales', groupBy: 'rootStockGroup', filters: [{ field: 'ledger', values: [ledgerName] }], compareWith: 'none' }),
    [firm, ledgerName, range.from, range.to]);
  const [open, setOpen] = useState<string | null>(null);
  const items = useAsync(() => (open
    ? reportRepo.grouped({ firm, range, fact: 'sales', groupBy: 'stockItem', filters: [{ field: 'ledger', values: [ledgerName] }, { field: 'rootStockGroup', values: [open] }], compareWith: 'none' })
    : Promise.resolve(null)), [firm, ledgerName, open, range.from, range.to]);
  const rows = (brands.data?.rows || []).filter((row) => row.amount).sort((a, b) => b.amount - a.amount);
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.amount), 0);
  const max = Math.max(1, ...rows.map((row) => row.amount));
  const periodEmpty = !brands.loading && !brands.error && !!brands.data && rows.length === 0;
  const year = useAsync(() => (periodEmpty
    ? reportRepo.grouped({ firm, range: { from: indiaYmd(Date.now() - 365 * 86_400_000), to: indiaYmd() }, fact: 'sales', groupBy: 'rootStockGroup', filters: [{ field: 'ledger', values: [ledgerName] }], compareWith: 'none' })
    : Promise.resolve(null)), [periodEmpty, firm, ledgerName]);
  const yearRows = (year.data?.rows || []).filter((row) => row.amount > 0).sort((a, b) => b.amount - a.amount).slice(0, 8);
  return (
    <div className="space-y-2.5">
      <SectionTitle>What they buy</SectionTitle>
      <PeriodBar />
      {brands.loading && !brands.data ? <Skeleton rows={4} /> : brands.error ? <InlineError error={brands.error} onRetry={brands.reload} /> : rows.length === 0 ? (
        yearRows.length ? (
          <MCard>
            <div className="border-b border-[var(--border-soft)] px-4 py-2.5 text-[12.5px] text-[var(--text-3)]">Nothing bought in this period. In the last 12 months:</div>
            {yearRows.map((row) => (
              <div key={row.name} className="flex items-baseline justify-between gap-3 border-b border-[var(--border-soft)] px-4 py-2.5 last:border-0">
                <span className="min-w-0 break-words text-[14px] text-[var(--text)]">{row.name}</span>
                <span className="shrink-0 text-[14px] font-semibold tabular-nums">{inr(row.amount)}</span>
              </div>
            ))}
          </MCard>
        ) : year.loading ? <Skeleton rows={2} /> : <CardEmpty title="Nothing bought in this period" sub="Nothing in the last 12 months either." />
      ) : (
        <MCard>
          <div className="flex items-baseline justify-between border-b border-[var(--border-soft)] px-4 py-2.5">
            <span className="text-[12.5px] text-[var(--text-3)]">{rows.length} brand{rows.length === 1 ? '' : 's'}</span>
            <span className="font-[family-name:var(--f-display)] text-[17px] font-semibold tabular-nums">{inr(total)}</span>
          </div>
          {rows.map((row) => {
            const share = total > 0 ? Math.round((Math.max(0, row.amount) / total) * 100) : 0;
            const isOpen = open === row.name;
            return (
              <div key={row.name} className="border-b border-[var(--border-soft)] last:border-0">
                <button type="button" onClick={() => setOpen(isOpen ? null : row.name)} aria-expanded={isOpen}
                  className="block w-full px-4 py-2.5 text-left active:bg-[var(--surface-3)]">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 break-words text-[14.5px] font-medium text-[var(--text)]">{row.name}</span>
                    <span className="shrink-0 text-[14px] font-semibold tabular-nums">{inr(row.amount)}</span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-3)]">
                      <div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.max(2, Math.round((Math.max(0, row.amount) / max) * 100))}%` }} />
                    </div>
                    <span className="shrink-0 whitespace-nowrap text-right text-[12px] tabular-nums text-[var(--text-3)]">{share}% · {(row.voucherCount || 0)} bill{row.voucherCount === 1 ? '' : 's'}</span>
                  </div>
                </button>
                {isOpen && (
                  <div className="bg-[var(--surface-2)] px-4 pb-2.5">
                    {items.loading ? <Skeleton rows={2} /> : items.error ? <InlineError error={items.error} onRetry={items.reload} /> : (
                      (items.data?.rows || []).filter((it) => it.amount).sort((a, b) => b.amount - a.amount).slice(0, 25).map((it) => (
                        <div key={it.name} className="flex items-baseline justify-between gap-3 border-t border-[var(--border-soft)] py-2 first:border-0">
                          <span className="min-w-0 text-[13px] text-[var(--text-2)]">{it.name}{it.qty ? <span className="text-[var(--text-4)]"> · {Math.abs(it.qty).toLocaleString('en-IN')} qty</span> : null}</span>
                          <span className="shrink-0 text-[13px] tabular-nums">{inr(it.amount)}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </MCard>
      )}
    </div>
  );
}

function SellThese({ id }: { id: string }) {
  const res = useAsync(() => retailerRepo.sellThese(id), [id]);
  const offers = res.data?.ok ? res.data.offers || [] : [];
  if (res.loading || res.error || !offers.length) return null;
  return (
    <div>
      <SectionTitle>Offer this shop</SectionTitle>
      <MCard>
        {offers.map((o, i) => (
          <ListRow key={`${o.offer}-${i}`} title={o.offer} subtitle={o.why || 'Also worth offering'}
            right={o.atStake ? inr(o.atStake) : undefined} rightSub={o.atStake ? 'a shop like this buys' : undefined} tone="blue" />
        ))}
      </MCard>
    </div>
  );
}
