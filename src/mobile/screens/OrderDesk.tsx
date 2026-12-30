import { isToBill } from '../../utils/shortageBilled';
import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { orderService } from '../../services';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { billsFor, dispatchRepo, shortageRepo } from '../../data/repositories/dispatchShortageRepo';
import { BigButton, Group, ListRow, Notice } from '../ui';
import { inr } from '../../utils/format';
import { useRegisterRefresh } from '../usePullToRefresh';

type Stage = { key: string; title: string; sub: string; count: number | null | undefined; value?: number; to: string; tone?: 'red' | 'amber' | 'purple' | 'ink'; show?: boolean };

export default function OrderDesk() {
  const { firm, companies } = useApp();
  const { user, permissions } = useAuth();
  const nav = useNavigate();
  const can = (cap: 'createOrders' | 'approveOrders' | 'manageDispatch') => user?.role === 'Admin' || !!permissions?.[cap];
  const firms = firm === '__combined__' ? companies.map((c) => c.key).filter((k) => k !== '__combined__') : [String(firm)];

  const overview = useAsync(() => orderManagementRepo.overview(String(firm)).catch(() => null), [firm]);
  const tally = useAsync(() => orderService.salesOrders(firm, null, '').catch(() => null), [firm]);
  const bills = useAsync(() => billsFor(firms).catch(() => null), [firms.join('|')]);
  const packing = useAsync(() => (can('manageDispatch') ? dispatchRepo.orders(String(firm), undefined, undefined, 'app').catch(() => null) : Promise.resolve(null)), [firm]);
  const shortages = useAsync(() => shortageRepo.list(String(firm)).catch(() => null), [firm]);
  useRegisterRefresh(() => { overview.reload(); tally.reload(); bills.reload(); packing.reload(); shortages.reload(); });

  const o = overview.data as any;
  const c = bills.data?.counts;
  const waiting = (tally.data as any)?.total?.count;
  const toPack = ((packing.data as any)?.rows || []).filter((r: any) => r.status === 'Packing Pending').length;
  const short = ((shortages.data as any)?.rows || []).filter((r: any) => isToBill(r)).length;
  const loaded = (q: { loading: boolean; data: unknown }) => (q.loading && !q.data ? undefined : q.data ? true : null);
  const n = (value: number | undefined, q: { loading: boolean; data: unknown }) => (loaded(q) === undefined ? undefined : loaded(q) === null ? null : value || 0);

  const groups: { title: string; stages: Stage[] }[] = [
    { title: 'Approve', stages: [
      { key: 'approve', title: 'Orders to approve', sub: 'Typed in this app, waiting for you', count: n(o?.submitted, overview), value: o?.pendingApprovalValue, to: '/m/approvals', tone: 'purple', show: can('approveOrders') },
      { key: 'held', title: 'Held for payment', sub: 'Over the credit limit until paid', count: n(o?.paymentHold, overview), to: '/m/credit?tab=holds', tone: 'red' },
    ] },
    { title: 'In Tally', stages: [
      { key: 'tally', title: 'Waiting to be billed', sub: 'Optional bills in Tally, not made regular yet', count: n(waiting, tally), to: '/m/bills?tab=coming', tone: 'amber' },
    ] },
    { title: 'Dispatch', stages: [
      { key: 'send', title: 'To send today', sub: 'Bills the dispatcher sends today', count: n(c?.toSend, bills), value: c?.toSendValue, to: '/m/bills', tone: 'amber' },
      { key: 'notsent', title: 'Not sent', sub: 'Held back by dispatch, with the reason', count: n(c?.notSent, bills), value: c?.notSentValue, to: '/m/bills?tab=not_sent', tone: 'red' },
      { key: 'pack', title: 'App orders to pack', sub: 'Approved, waiting at packing', count: n(toPack, packing), to: '/m/packing', tone: 'amber', show: can('manageDispatch') },
      { key: 'short', title: 'Shortages', sub: 'Items short on a bill, to follow up', count: n(short, shortages), to: '/m/shortage', tone: 'amber' },
    ] },
  ];

  const countText = (s: Stage) => (s.count === undefined ? '…' : s.count === null ? '—' : s.count.toLocaleString('en-IN'));
  const toneOf = (s: Stage) => (s.count ? (s.tone === 'red' ? 'text-[var(--bad)]' : s.tone === 'amber' ? 'text-[var(--warn)]' : s.tone === 'purple' ? 'text-[var(--accent-text)]' : 'text-[var(--text)]') : 'text-[var(--text-4)]');
  const failed = [overview, tally, bills, shortages].filter((q) => !q.loading && !q.data).length;

  return (
    <div className="space-y-5 pb-2">
      {can('createOrders') && <BigButton onClick={() => nav('/m/order')}>Post an order</BigButton>}
      {groups.map((g) => {
        const stages = g.stages.filter((s) => s.show !== false);
        return stages.length ? (
          <Group key={g.title} title={g.title}>
            {stages.map((s) => (
              <ListRow key={s.key} title={s.title} subtitle={s.sub}
                right={<span className={`text-[17px] ${toneOf(s)}`}>{countText(s)}</span>}
                rightSub={s.value ? inr(s.value) : undefined}
                onClick={() => nav(s.to)} />
            ))}
          </Group>
        ) : null;
      })}
      <Group title="Every app order">
        <ListRow title="App orders" subtitle="All orders taken in this app, by status" right={o ? (o.totalOrders || 0).toLocaleString('en-IN') : undefined} onClick={() => nav('/m/orders')} />
        <ListRow title="App orders in dispatch" subtitle="Packed, on the way, delivered" onClick={() => nav('/m/dispatch')} />
      </Group>
      {failed > 0 && <Notice>{failed} count{failed === 1 ? '' : 's'} could not load and show —. Pull down to try again.</Notice>}
    </div>
  );
}
