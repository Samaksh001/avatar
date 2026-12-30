import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { PricingGrid, type GridColumn } from './PricingGrid';
import {
  MoneyCell, VersionPicker, useVersionSelector, usePendingEdits, dominantRowClass,
  COST_METHOD_LABELS, EXPENSE_MODE_LABELS, ROUNDING_RULE_LABELS, FormulaPanel,
} from './PricingComponents';
import { ProductDetailDrawer } from './ProductDetailDrawer';
import type { PricingRow } from '../../types/pricing';

const FIELD_MAP: Record<string, string> = {
  costMethod: 'cost_method', expenseMode: 'expense_mode', freightPct: 'freight_pct', additionalCost: 'additional_cost',
  packingCost: 'packing_cost', handlingCost: 'handling_cost', bufferPct: 'buffer_pct', manualLockedCost: 'manual_locked_cost',
  targetMarginPct: 'target_margin_pct', roundingRule: 'rounding_rule',
};

export default function CostEngineTab() {
  const { firm } = useApp();
  const { versions, versionId, setVersionId } = useVersionSelector(firm);
  const { data, loading, error, reload } = useAsync(
    () => (versionId ? pricingRepo.workbook({ firm, versionId }) : Promise.resolve(null)), [firm, versionId],
  );
  const [rows, setRows] = useState<PricingRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [drawerRowId, setDrawerRowId] = useState<number | null>(null);
  const { dirty, stage, clear, asEdits, count } = usePendingEdits(FIELD_MAP);

  useEffect(() => { setRows(data?.rows || []); }, [data]);

  const rowTint = (r: PricingRow) => dominantRowClass(r.riskFlags, r.marginPct, r.targetMarginPct);

  const onCommit = (edits: { rowId: number | string; field: string; value: any }[]) => {
    setRows((rs) => rs.map((r) => {
      const patch = edits.filter((e) => e.rowId === r.id);
      if (patch.length === 0) return r;
      const next = { ...r } as any;
      for (const e of patch) next[e.field] = e.value;
      return next;
    }));
    for (const e of edits) stage(Number(e.rowId), e.field, e.value);
  };

  const save = async () => {
    setSaving(true); setActionError(null);
    try {
      for (const e of asEdits()) {
        const res = await pricingRepo.updateCostSettings(e.rowId, e.patch);
        if (!res.ok) throw new Error(res.error || `Could not save row ${e.rowId}`);
      }
      clear(); reload();
    } catch (e: any) { setActionError(e.message || String(e)); } finally { setSaving(false); }
  };
  const discard = () => { clear(); setRows(data?.rows || []); };

  const columns: GridColumn<PricingRow>[] = useMemo(() => [
    { key: 'importedName', header: 'Product Name', sticky: true, width: 200, cellClassName: rowTint },
    { key: 'matchedTallyName', header: 'Matched Tally Item', width: 200, cellClassName: rowTint, render: (r) => r.matchedTallyName || <span className="text-[var(--text-4)]">Unmatched</span> },
    {
      key: 'costMethod', header: 'Cost Method', editable: true, type: 'select', width: 170, cellClassName: rowTint,
      options: Object.keys(COST_METHOD_LABELS), rawValue: (r) => r.costMethod,
      render: (r) => <span title={r.costSource}>{COST_METHOD_LABELS[r.costMethod] || r.costMethod}</span>,
    },
    {
      key: 'latestPurchaseCost', header: 'Latest Purchase', align: 'right', width: 110, cellClassName: rowTint,
      render: (r) => <div><MoneyCell value={r.latestPurchaseCost} />{r.latestPurchaseDate && <p className="text-[10px] text-[var(--text-4)]">{r.latestPurchaseDate} · {r.latestSupplier}</p>}</div>,
    },
    { key: 'previousPurchaseCost', header: 'Previous', align: 'right', width: 90, cellClassName: rowTint, render: (r) => <MoneyCell value={r.previousPurchaseCost} /> },
    { key: 'weightedAvgLast3', header: 'Wt. Avg ×3', align: 'right', width: 90, cellClassName: rowTint, render: (r) => <MoneyCell value={r.weightedAvgLast3} /> },
    { key: 'weightedAvgLast5', header: 'Wt. Avg ×5', align: 'right', width: 90, cellClassName: rowTint, render: (r) => <MoneyCell value={r.weightedAvgLast5} /> },
    { key: 'highestRecentCost', header: 'Highest Recent', align: 'right', width: 100, cellClassName: rowTint, render: (r) => <MoneyCell value={r.highestRecentCost} /> },
    {
      key: 'costChangePct', header: 'Cost Δ%', align: 'right', width: 90, cellClassName: rowTint,
      render: (r) => r.costChangePct == null ? <span className="text-[var(--text-4)]">—</span> : (
        <span className={r.costChangePct > 0 ? 'text-amber-600 dark:text-amber-400 font-semibold' : 'text-blue-600 dark:text-blue-400 font-semibold'}>
          {r.costChangePct > 0 ? '+' : ''}{r.costChangePct}%
        </span>
      ),
    },
    {
      key: 'expenseMode', header: 'Expense Mode', editable: true, type: 'select', width: 190, cellClassName: rowTint,
      options: Object.keys(EXPENSE_MODE_LABELS), rawValue: (r) => r.expenseMode, render: (r) => EXPENSE_MODE_LABELS[r.expenseMode] || r.expenseMode,
    },
    { key: 'freightPct', header: 'Freight', editable: true, type: 'number', align: 'right', width: 80, cellClassName: rowTint },
    { key: 'additionalCost', header: 'Additional ₹', editable: true, type: 'number', align: 'right', width: 90, cellClassName: rowTint },
    { key: 'packingCost', header: 'Packing ₹', editable: true, type: 'number', align: 'right', width: 90, cellClassName: rowTint },
    { key: 'handlingCost', header: 'Handling ₹', editable: true, type: 'number', align: 'right', width: 90, cellClassName: rowTint },
    { key: 'bufferPct', header: 'Buffer', editable: true, type: 'number', align: 'right', width: 80, cellClassName: rowTint },
    { key: 'manualLockedCost', header: 'Manual Locked Cost', editable: true, type: 'number', align: 'right', width: 130, cellClassName: rowTint, render: (r) => <MoneyCell value={r.manualLockedCost} /> },
    {
      key: 'selectedCost', header: 'Selected Cost', align: 'right', width: 100, formula: true, cellClassName: rowTint,
      formulaHint: 'The cost figure chosen by Cost Method (or the manual locked cost if this row is locked).',
      render: (r) => <span title={r.costSource} className="font-semibold"><MoneyCell value={r.selectedCost} /></span>,
    },
    {
      key: 'safeCost', header: 'Safe Cost', align: 'right', width: 100, formula: true, cellClassName: rowTint,
      formulaHint: 'Safe Cost = Selected Cost + Freight + Additional + Packing + Handling + Buffer (buffer compounds on the running subtotal).',
      rawValue: (r) => r.safeCost, render: (r) => <MoneyCell value={r.safeCost} />,
    },
    { key: 'targetMarginPct', header: 'Target Margin %', editable: true, type: 'number', align: 'right', width: 110, cellClassName: rowTint },
    {
      key: 'roundingRule', header: 'Rounding', editable: true, type: 'select', width: 120, cellClassName: rowTint,
      options: Object.keys(ROUNDING_RULE_LABELS), rawValue: (r) => r.roundingRule, render: (r) => ROUNDING_RULE_LABELS[r.roundingRule] || r.roundingRule,
    },
    { key: 'purchaseEventCount', header: 'Purchases', align: 'right', width: 80, cellClassName: rowTint },
  ], []);

  const drawerRow = drawerRowId != null ? rows.find((r) => r.id === drawerRowId) || null : null;

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data?.version) return <EmptyState title="No price list version yet" message="Import a price list on the Import Workbook tab first." />;

  return (
    <div className="space-y-4">
      <FormulaPanel formula="Safe Cost = Cost (by selected method) + Freight + Additional + Packing + Handling + Buffer — buffer is applied to the running subtotal, a true contingency on top of everything else, not a flat % of raw cost." />
      <p className="text-xs text-[var(--text-4)]">
        Default cost method is Latest Purchase Bill Rate — the most recent real Tally purchase voucher for the matched item. Weighted
        averages are an optional alternative per row. Click "Purchase History" on any row to see every purchase voucher behind that figure.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <VersionPicker versions={versions} value={versionId} onChange={setVersionId} />
        <div className="flex items-center gap-2">
          <button className="btn-outline text-xs" disabled={count === 0} onClick={discard}>Discard changes</button>
          <button className="btn-primary text-xs" disabled={count === 0 || saving} onClick={save}>{saving ? 'Saving…' : `Save changes${count ? ` (${count})` : ''}`}</button>
        </div>
      </div>
      {actionError && <p className="text-sm text-red-600">{actionError}</p>}
      <PricingGrid<PricingRow>
        rows={rows} rowKey={(r) => r.id} columns={columns} onCommit={onCommit} dirtyKeys={dirty} exportName="pricing-cost-engine" maxHeight={620}
        rowActions={(r) => <button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => setDrawerRowId(r.id)}>Purchase History</button>}
      />
      {drawerRow && <ProductDetailDrawer row={drawerRow} firm={firm} onClose={() => setDrawerRowId(null)} onReload={reload} initialTab="Purchase History" />}
    </div>
  );
}
