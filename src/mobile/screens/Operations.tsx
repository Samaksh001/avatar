import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { dispatchRepo } from '../../data/repositories/dispatchShortageRepo';
import { creditControlRepo } from '../../data/repositories/creditControlRepo';
import { Group, ListRow, Pill } from '../ui';
import { IconReceipt, IconShield, IconBox, IconWallet, IconUsers, IconTrophy, IconTag, IconGrid } from '../../components/ui/Icons';
import { useRegisterRefresh } from '../usePullToRefresh';

type Item = { to: string; label: string; icon: any; note: string };
const GROUPS: { title: string; items: Item[] }[] = [
  { title: 'Orders', items: [
    { to: '/m/order', label: 'Post an order', icon: IconReceipt, note: 'Type or paste what the retailer wants' },
    { to: '/m/approvals', label: 'Approvals', icon: IconShield, note: 'Orders waiting to be approved' },
    { to: '/m/orders', label: 'All sales orders', icon: IconReceipt, note: 'Every order and where it stands' },
  ] },
  { title: 'Warehouse', items: [
    { to: '/m/dispatch', label: 'Dispatch', icon: IconBox, note: 'Packing, transport and delivery' },
    { to: '/m/shortage', label: 'Shortages', icon: IconBox, note: 'Items that went out short' },
  ] },
  { title: 'Money', items: [
    { to: '/m/credit', label: 'Credit and payment promises', icon: IconWallet, note: 'Holds, promises and money due' },
  ] },
  { title: 'Retailers', items: [
    { to: '/m/retailers', label: 'Retailer 360', icon: IconUsers, note: 'Sales, dues and history per retailer' },
    { to: '/m/schemes', label: 'Schemes', icon: IconTrophy, note: 'Notices and running schemes' },
    { to: '/m/advertisement', label: 'Advertisement requests', icon: IconTag, note: 'Boards, banners and other asks' },
    { to: '/m/tasks', label: 'Tasks', icon: IconGrid, note: 'Work given to the team' },
  ] },
];

export default function Operations() {
  const { firm } = useApp();
  const nav = useNavigate();
  const orders = useAsync(() => orderManagementRepo.overview(firm), [firm]);
  const dispatch = useAsync(() => dispatchRepo.overview(firm), [firm]);
  const credit = useAsync(() => creditControlRepo.overview(firm), [firm]);
  useRegisterRefresh(() => { orders.reload(); dispatch.reload(); credit.reload(); });

  const waiting: Record<string, { n: number; what: string }> = {
    '/m/approvals': { n: orders.data?.submitted || 0, what: 'to approve' },
    '/m/dispatch': { n: dispatch.data?.cards?.pendingPacking || 0, what: 'to pack' },
    '/m/credit': { n: (credit.data?.cards?.activeHolds as number) || 0, what: 'on hold' },
  };

  return (
    <div className="space-y-5">
      {GROUPS.map((g) => (
        <Group key={g.title} title={g.title}>
          {g.items.map((it) => {
            const w = waiting[it.to];
            return (
              <ListRow key={it.to} title={it.label} subtitle={it.note}
                leading={<span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]"><it.icon width={19} height={19} /></span>}
                right={w && w.n > 0 ? <Pill tone="purple">{w.n} {w.what}</Pill> : undefined}
                onClick={() => nav(it.to)} />
            );
          })}
        </Group>
      ))}
    </div>
  );
}
