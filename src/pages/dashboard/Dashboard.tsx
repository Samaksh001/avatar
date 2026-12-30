import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { dashboardService } from '../../services';
import { KpiCard } from '../../components/cards/KpiCard';
import { ChartCard, MultiLine, AreaTrend, BarSeries, Donut } from '../../components/charts/Charts';
import { Loading, ErrorState, SampleBadge } from '../../components/common/States';
import { PageHeader } from '../../components/filters/Filters';
import { DrilldownDrawer, DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { isMock } from '../../config/dataSource';
import {
  IconSales, IconCart, IconReceipt, IconWallet, IconUsers, IconBox, IconReceipt as IconRN, IconGrid,
} from '../../components/ui/Icons';
import type { DashboardData } from '../../types';
import { inr } from '../../utils/format';

export default function Dashboard() {
  const nav = useNavigate();
  const { firm, range } = useApp();
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const { data, loading, error, reload } = useAsync<DashboardData>(() => dashboardService.load(firm, range), [firm, range]);

  if (loading) return <Loading label="Building dashboard…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const k = data.kpis;

  const cards: { label: string; v: any; icon: React.ReactNode; tone: any; onClick?: () => void; asCount?: boolean; subtitle?: string }[] = [
    { label: 'Sales (period)', v: k.sales, icon: <IconSales width={16} height={16} />, tone: 'brand', onClick: () => nav('/sales'), subtitle: 'before GST, less returns, without bills between your own firms' },
    { label: 'Purchase', v: k.purchase, icon: <IconCart width={16} height={16} />, tone: 'violet', onClick: () => nav('/purchase'), subtitle: 'before GST, without bills between your own firms' },
    { label: 'Receipt', v: k.receipt, icon: <IconReceipt width={16} height={16} />, tone: 'green', onClick: () => nav('/receipt'), subtitle: (k.otherReceived?.amount || 0) !== 0 ? `from shops · other money received ${inr(k.otherReceived?.amount || 0)}` : 'from shops' },
    { label: 'Payment', v: k.payment, icon: <IconWallet width={16} height={16} />, tone: 'amber', onClick: () => nav('/payment') },
    { label: 'Outstanding Receivable', v: k.receivable, icon: <IconUsers width={16} height={16} />, tone: 'red', onClick: () => nav('/outstanding/receivable'), subtitle: (k.receivable.advances || 0) > 0 ? `shops owe ${inr(k.receivable.gross || 0)} · paid ahead ${inr(k.receivable.advances || 0)}` : undefined },
    { label: 'Outstanding Payable', v: k.payable, icon: <IconUsers width={16} height={16} />, tone: 'teal', onClick: () => nav('/outstanding/payable') },
    { label: 'Cash / Bank Balance', v: k.cashBank, icon: <IconWallet width={16} height={16} />, tone: 'slate', onClick: () => nav('/cash-bank') },
    { label: 'Stock Value', v: k.stockValue, icon: <IconBox width={16} height={16} />, tone: 'brand', onClick: () => nav('/stock'), subtitle: `${(k.stockValue.count || 0).toLocaleString('en-IN')} items` },
    { label: 'Sales Orders', v: k.salesOrder, icon: <IconRN width={16} height={16} />, tone: 'violet', onClick: () => nav('/sales-orders'), subtitle: `${(k.salesOrder.count || 0).toLocaleString('en-IN')} orders` },
    { label: 'Credit Notes', v: k.creditNote, icon: <IconReceipt width={16} height={16} />, tone: 'amber', onClick: () => setDrill({ title: 'Credit Notes', fact: 'creditNote' }) },
    { label: 'Debit Notes', v: k.debitNote, icon: <IconReceipt width={16} height={16} />, tone: 'red', onClick: () => setDrill({ title: 'Debit Notes', fact: 'debitNote' }) },
    { label: 'Voucher Count', v: k.voucherCount, icon: <IconGrid width={16} height={16} />, tone: 'slate', onClick: () => nav('/voucher-register'), asCount: true },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Dashboard" subtitle="Live KPIs from your synced Tally data" right={isMock() && <SampleBadge />} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {cards.map((c) => (
          <KpiCard key={c.label} label={c.label} value={c.v.amount} count={c.v.count} icon={c.icon} tone={c.tone} onClick={c.onClick} asCount={c.asCount} subtitle={c.subtitle} />
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard title="Sales vs Purchase (monthly)" height={300}>
          <MultiLine data={data.trend} series={[{ key: 'sales', label: 'Sales', color: '#2748e8' }, { key: 'purchase', label: 'Purchase', color: '#8b5cf6' }]}
            onClick={(month) => setDrill({ title: `${month}: Sales & Purchase`, fact: 'all', dim: 'month', value: month })} />
        </ChartCard>
        <ChartCard title="Receipt vs Payment (monthly)" height={300}>
          <MultiLine data={data.trend} series={[{ key: 'receipt', label: 'Receipt', color: '#22b8a6' }, { key: 'payment', label: 'Payment', color: '#f59e0b' }]}
            onClick={(month) => setDrill({ title: `${month}: Receipt & Payment`, fact: 'all', dim: 'month', value: month })} />
        </ChartCard>
        <ChartCard title="Sales Trend" height={300}>
          <AreaTrend data={data.trend} dataKey="sales" onClick={(month) => setDrill({ title: `${month}: Sales`, fact: 'sales', dim: 'month', value: month })} />
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Top 10 Ledgers by Sales" height={320} action={<button className="btn-ghost text-xs" onClick={() => nav('/sales')}>View report →</button>}>
          <BarSeries data={data.topLedgers} horizontal onClick={(name) => setDrill({ title: `Ledger: ${name}`, fact: 'sales', dim: 'ledger', value: name })} />
        </ChartCard>
        <ChartCard title="Top 10 Stock Items by Sales" height={320} action={<button className="btn-ghost text-xs" onClick={() => nav('/sales')}>View report →</button>}>
          <BarSeries data={data.topItems} horizontal onClick={(name) => setDrill({ title: `Item: ${name}`, fact: 'sales', dim: 'stockItem', value: name })} />
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Top Stock Groups" height={300}>
          <BarSeries data={data.topGroups} horizontal onClick={(name) => setDrill({ title: `Stock Group: ${name}`, fact: 'sales', dim: 'stockGroup', value: name })} />
        </ChartCard>
        <ChartCard title="Voucher Type Distribution" height={300}>
          <Donut data={data.vtypeDist} onClick={(name) => setDrill({ title: `Voucher Type: ${name}`, fact: 'all', dim: 'voucherType', value: name })} />
        </ChartCard>
      </div>

      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
    </div>
  );
}
