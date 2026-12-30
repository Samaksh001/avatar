import React, { useMemo, useState } from 'react';
import { priceListName } from '../../app/company';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { PricingGrid, type GridColumn } from './PricingGrid';
import { MoneyCell, PctCell, PricingKpi } from './PricingComponents';
import type { PricingRow } from '../../types/pricing';

const CATEGORIES = ['LED', 'Wire & Pipe', 'Accessories', 'Appliances'] as const;
const noop = () => {};

export default function ProfitabilityPage() {
  const { firm } = useApp();
  const { data, loading, error, reload } = useAsync(() => pricingRepo.profitabilityAll(firm), [firm]);
  const [category, setCategory] = useState<string>('All');

  const rows = useMemo(() => {
    const all = data?.rows || [];
    return category === 'All' ? all : all.filter((r) => r.category === category);
  }, [data, category]);

  const columns: GridColumn<PricingRow>[] = useMemo(() => [
    { key: 'category', header: 'Category', width: 110 },
    { key: 'productCode', header: 'Code', width: 90 },
    { key: 'importedName', header: 'Product Name', sticky: true, width: 220 },
    {
      key: 'matchedTallyName', header: 'Matched Tally Item', width: 200,
      render: (r) => r.matchedTallyName || <span className="text-[var(--text-4)]">Unmatched</span>,
    },
    {
      key: 'selectedCost', header: 'Cost without GST', align: 'right', width: 90, formula: true,
      formulaHint: 'Live Tally purchase cost.', render: (r) => <MoneyCell value={r.selectedCost} />,
    },
    { key: 'sellingPrice', header: 'Selling price with GST', align: 'right', width: 100, render: (r) => <MoneyCell value={r.sellingPrice} /> },
    {
      key: 'marginPct', header: 'Margin %', align: 'right', width: 90, formula: true,
      formulaHint: 'Margin % = (Selling price with GST − landed cost) ÷ Selling price × 100. Like with like only when the GST Paid column is filled; the Price Book Margins tab compares both without GST.',
      render: (r) => r.safeCost == null ? <span className="text-[var(--text-4)] text-xs">Cost Missing</span> : <PctCell value={r.marginPct} goodAbove={(r.targetMarginPct || 25) + 15} warnAbove={r.targetMarginPct || 25} />,
    },
    {
      key: 'estimatedProfitPerUnit', header: 'Profit / Unit', align: 'right', width: 100, formula: true,
      formulaHint: 'Selling Price − landed cost (Cost + GST Paid + Freight + Fixed Cost + buffer, if any)',
      render: (r) => <MoneyCell value={r.estimatedProfitPerUnit} />,
    },
    { key: 'salesQty', header: 'Sales Qty', align: 'right', width: 90 },
    {
      key: 'estimatedTotalProfit', header: 'Total Profit', align: 'right', width: 110, formula: true,
      formulaHint: 'Sales Qty × Profit per Unit over the selected period.',
      render: (r) => <MoneyCell value={r.estimatedTotalProfit} compact />,
    },
  ], []);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data || data.rows.length === 0) return <EmptyState title="No products yet" message="Import a price list on the Import Workbook tab to see profitability here." />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {(['All', ...CATEGORIES] as const).map((c) => (
          <button key={c} onClick={() => setCategory(c)}
            className={`chip cursor-pointer text-xs ${category === c ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>
            {priceListName(c)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <PricingKpi label="Products" value={String(rows.length)} tone="ink" />
        <PricingKpi label="Total Selling Value" value={`₹${rows.reduce((a, r) => a + (r.sellingPrice || 0), 0).toLocaleString('en-IN')}`} tone="blue" />
        <PricingKpi label="Total Est. Profit" value={`₹${rows.reduce((a, r) => a + (r.estimatedTotalProfit || 0), 0).toLocaleString('en-IN')}`} tone="green" formula="Sum of Sales Qty × Profit per Unit across the filtered products" />
        <PricingKpi label="Avg Margin %" value={(() => { const m = rows.map((r) => r.marginPct).filter((x): x is number => x != null); return m.length ? `${(m.reduce((a, b) => a + b, 0) / m.length).toFixed(1)}%` : '—'; })()} tone="purple" />
      </div>

      <PricingGrid<PricingRow> rows={rows} rowKey={(r) => r.id} columns={columns} onCommit={noop} exportName="profitability" maxHeight={640} />
    </div>
  );
}
