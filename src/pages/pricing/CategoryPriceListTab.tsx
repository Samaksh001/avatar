import React, { useEffect, useMemo, useState } from 'react';
import { priceListName } from '../../app/company';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { PricingGrid, type GridColumn } from './PricingGrid';
import {
  MoneyCell, PricingKpi, usePendingEdits, dominantRowClass,
} from './PricingComponents';
import { ProductDetailDrawer } from './ProductDetailDrawer';
import { PriceSimulatorDrawer } from './PriceSimulatorDrawer';
import type { PricingRow, PriceListSummary } from '../../types/pricing';

const CATEGORIES = ['LED', 'Wire & Pipe', 'Accessories', 'Appliances'] as const;

const FIELD_MAP: Record<string, string> = {
  productCode: 'product_code', importedName: 'imported_name',
  sellingPrice: 'selling_price', gstPaid: 'gst_paid', freightPct: 'freight_pct', additionalCost: 'additional_cost',
};

export default function CategoryPriceListTab() {
  const { firm } = useApp();
  const { data: lists, reload: reloadLists } = useAsync(() => pricingRepo.priceLists(firm), [firm]);
  const [category, setCategory] = useState<string>(CATEGORIES[0]);

  const { data, loading, error, reload } = useAsync(() => pricingRepo.priceList({ firm, category }), [firm, category]);
  const activeList = (lists || []).find((l: PriceListSummary) => l.category === category) || null;
  const { data: columnsSchema, reload: reloadColumns } = useAsync(
    () => (activeList ? pricingRepo.workbookColumns(activeList.id) : Promise.resolve([])), [activeList?.id],
  );
  const [rows, setRows] = useState<PricingRow[]>([]);
  const [lockingId, setLockingId] = useState<number | null>(null);
  const [lockCost, setLockCost] = useState('');
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { dirty, stage, clear, asEdits, count } = usePendingEdits(FIELD_MAP);

  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(new Set());
  const [addingColumn, setAddingColumn] = useState(false);
  const [newColLabel, setNewColLabel] = useState('');
  const [newColType, setNewColType] = useState<'text' | 'number'>('text');
  const [bulkPatch, setBulkPatch] = useState<{ freightPct: string; additionalCost: string; gstPaid: string }>({ freightPct: '', additionalCost: '', gstPaid: '' });
  const [bulkBusy, setBulkBusy] = useState(false);
  const [drawerRowId, setDrawerRowId] = useState<number | null>(null);
  const [simRowId, setSimRowId] = useState<number | null>(null);

  useEffect(() => { setRows(data?.rows || []); }, [data]);
  useEffect(() => { setSelectedIds(new Set()); clear(); }, [category, firm]);

  useEffect(() => {
    if (count === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [count]);

  const reloadAll = () => { reload(); reloadColumns(); reloadLists(); };
  const rowTint = (r: PricingRow) => dominantRowClass(r.riskFlags, r.marginPct, r.targetMarginPct);

  const onCommit = (edits: { rowId: number | string; field: string; value: any }[]) => {
    setRows((rs) => rs.map((r) => {
      const patch = edits.filter((e) => e.rowId === r.id);
      if (patch.length === 0) return r;
      const next = { ...r, extraColumns: { ...r.extraColumns } } as any;
      for (const e of patch) {
        if (typeof e.field === 'string' && e.field.startsWith('extra:')) next.extraColumns[e.field.slice('extra:'.length)] = e.value;
        else next[e.field] = e.value;
      }
      return next;
    }));
    for (const e of edits) stage(Number(e.rowId), e.field, e.value);
  };

  const save = async () => {
    setSaving(true); setActionError(null);
    try {
      const res = await pricingRepo.saveWorkbook(asEdits());
      if (!res.ok) throw new Error(res.error || 'Save failed');
      clear(); reloadAll();
    } catch (e: any) { setActionError(e.message || String(e)); } finally { setSaving(false); }
  };
  const discard = () => { clear(); setRows(data?.rows || []); };

  const toggleLock = async (r: PricingRow) => {
    setActionError(null);
    try {
      if (r.isLocked) { await pricingRepo.unlockRow(r.id); reloadAll(); }
      else { setLockingId(r.id); setLockCost(r.selectedCost != null ? String(r.selectedCost) : ''); }
    } catch (e: any) { setActionError(e.message || String(e)); }
  };
  const confirmLock = async (r: PricingRow) => {
    setActionError(null);
    try { await pricingRepo.lockRow(r.id, lockCost === '' ? null : Number(lockCost)); setLockingId(null); reloadAll(); }
    catch (e: any) { setActionError(e.message || String(e)); }
  };

  const addRow = async () => {
    if (!activeList) return;
    setActionError(null);
    try { const res = await pricingRepo.addRow(activeList.id); if (!res.ok) throw new Error(res.error); reloadAll(); }
    catch (e: any) { setActionError(e.message || String(e)); }
  };
  const duplicateRow = async (rowId: number) => {
    setActionError(null);
    try { const res = await pricingRepo.duplicateRow(rowId); if (!res.ok) throw new Error(res.error); reloadAll(); }
    catch (e: any) { setActionError(e.message || String(e)); }
  };
  const deleteRow = async (rowId: number) => {
    if (!window.confirm('Delete this product from the price list? This cannot be undone.')) return;
    setActionError(null);
    try { const res = await pricingRepo.deleteRow(rowId); if (!res.ok) throw new Error(res.error); reloadAll(); }
    catch (e: any) { setActionError(e.message || String(e)); }
  };

  const addColumn = async () => {
    if (!activeList || !newColLabel.trim()) return;
    setActionError(null);
    try {
      const res = await pricingRepo.addColumn(activeList.id, newColLabel.trim(), newColType);
      if (!res.ok) throw new Error(res.error);
      setAddingColumn(false); setNewColLabel(''); setNewColType('text'); reloadColumns();
    } catch (e: any) { setActionError(e.message || String(e)); }
  };
  const renameColumn = async (key: string, label: string) => {
    if (!activeList) return;
    const colKey = key.startsWith('extra:') ? key.slice('extra:'.length) : key;
    try { await pricingRepo.renameColumn(activeList.id, colKey, label); reloadColumns(); }
    catch (e: any) { setActionError(e.message || String(e)); }
  };
  const deleteColumnHandler = async (key: string) => {
    if (!activeList) return;
    const colKey = key.startsWith('extra:') ? key.slice('extra:'.length) : key;
    try { await pricingRepo.deleteColumn(activeList.id, colKey); reloadColumns(); }
    catch (e: any) { setActionError(e.message || String(e)); }
  };
  const reorderColumnsHandler = async (orderedKeys: string[]) => {
    if (!activeList) return;
    const bare = orderedKeys.filter((k) => k.startsWith('extra:')).map((k) => k.slice('extra:'.length));
    try { await pricingRepo.reorderColumns(activeList.id, bare); reloadColumns(); }
    catch (e: any) { setActionError(e.message || String(e)); }
  };

  const applyBulk = async () => {
    if (selectedIds.size === 0) return;
    const patch: Record<string, any> = {};
    if (bulkPatch.freightPct !== '') patch.freight_pct = Number(bulkPatch.freightPct);
    if (bulkPatch.additionalCost !== '') patch.additional_cost = Number(bulkPatch.additionalCost);
    if (bulkPatch.gstPaid !== '') patch.gst_paid = Number(bulkPatch.gstPaid);
    if (Object.keys(patch).length === 0) return;
    setBulkBusy(true); setActionError(null);
    try {
      const res = await pricingRepo.bulkApply([...selectedIds].map(Number), patch, 'admin');
      if (!res.ok) throw new Error('Bulk apply failed');
      setSelectedIds(new Set()); setBulkPatch({ freightPct: '', additionalCost: '', gstPaid: '' }); reloadAll();
    } catch (e: any) { setActionError(e.message || String(e)); } finally { setBulkBusy(false); }
  };

  const dynamicColumns: GridColumn<PricingRow>[] = useMemo(() => (columnsSchema || []).map((c) => ({
    key: `extra:${c.col_key}`, header: c.label, editable: !!c.editable, type: c.data_type === 'number' ? 'number' as const : 'text' as const,
    width: 130, removable: true, cellClassName: rowTint, rawValue: (r: PricingRow) => r.extraColumns?.[c.col_key] ?? null,
  })), [columnsSchema]);

  const columns: GridColumn<PricingRow>[] = useMemo(() => [
    { key: 'productCode', header: 'Code', editable: true, width: 90, cellClassName: rowTint },
    {
      key: 'importedName', header: 'Product Name', sticky: true, width: 220, cellClassName: rowTint,
      render: (r) => <button className="text-left font-medium text-[var(--accent-text)] hover:underline" onClick={() => setDrawerRowId(r.id)}>{r.importedName}</button>,
    },
    {
      key: 'selectedCost', header: 'Cost', align: 'right', width: 100, formula: true, cellClassName: rowTint,
      formulaHint: 'Your cost — taken from the billing/landing column of your Excel. The live Tally purchase cost is shown in the next column for comparison; a ⚠ means the two differ by more than 15%.',
      rawValue: (r) => r.selectedCost,
      render: (r) => r.costUnknown
        ? <span className="text-[var(--text-4)] text-xs">No cost yet</span>
        : <span className="inline-flex items-center gap-1 justify-end">{r.costMismatch && <span title="Differs from the latest Tally purchase by more than 15%">⚠️</span>}<MoneyCell value={r.selectedCost} /></span>,
    },
    {
      key: 'tallyCost', header: 'Tally cost without GST', align: 'right', width: 100, formula: true, cellClassName: rowTint,
      formulaHint: 'The latest real purchase rate for the matched Tally item, shown only for comparison — it never overrides your Excel cost. Blank when the product has no Tally purchase history.',
      rawValue: (r) => r.tallyCost,
      render: (r) => r.tallyCost == null
        ? <span className="text-[var(--text-4)] text-xs">—</span>
        : <span className={r.costMismatch ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text-4)]'}><MoneyCell value={r.tallyCost} /></span>,
    },
    { key: 'gstPaid', header: 'GST Paid (₹)', editable: true, type: 'number', align: 'right', width: 100, cellClassName: rowTint, render: (r) => <MoneyCell value={r.gstPaid} /> },
    { key: 'freightPct', header: 'Freight (₹)', editable: true, type: 'number', align: 'right', width: 100, cellClassName: rowTint, render: (r) => <MoneyCell value={r.freightPct} /> },
    { key: 'additionalCost', header: 'Fixed Cost (₹)', editable: true, type: 'number', align: 'right', width: 110, cellClassName: rowTint, render: (r) => <MoneyCell value={r.additionalCost} /> },
    { key: 'sellingPrice', header: 'Selling price with GST', editable: true, type: 'number', align: 'right', width: 110, cellClassName: rowTint, render: (r) => <span className="font-semibold">{r.sellingPrice != null ? `₹${r.sellingPrice}` : '—'}</span> },
    {
      key: 'rlp', header: 'RLP with GST', align: 'right', width: 100, formula: true, cellClassName: rowTint,
      formulaHint: 'RLP = Selling Price ÷ (1 − 39%) — the list price retailers get a 39% discount off to land on the Selling Price.',
      rawValue: (r) => r.rlp, render: (r) => <MoneyCell value={r.rlp} />,
    },
    ...dynamicColumns,
  ], [dynamicColumns]);

  const drawerRow = drawerRowId != null ? rows.find((r) => r.id === drawerRowId) || null : null;
  const simRow = simRowId != null ? rows.find((r) => r.id === simRowId) || null : null;

  return (
    <div className="space-y-3">
      { }
      <div className="flex items-end gap-0.5 px-1 pt-1">
        {CATEGORIES.map((c) => {
          const summary = (lists || []).find((l: PriceListSummary) => l.category === c);
          const active = c === category;
          return (
            <button key={c} onClick={() => setCategory(c)}
              className={`relative z-10 rounded-t-lg border px-4 py-2 text-sm font-medium transition-colors ${
                active
                  ? '-mb-px border-[var(--border)] border-b-0 bg-[var(--surface)] text-[var(--accent-text)]'
                  : 'border-transparent bg-[var(--surface-3)] text-[var(--text-3)] hover:bg-[var(--surface-3)]'
              }`}>
              {priceListName(c)}
              {summary && <span className="ml-1.5 text-[10px] text-[var(--text-4)]">{summary.row_count}</span>}
            </button>
          );
        })}
      </div>

      <div className="rounded-tr-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[var(--text-4)]">
            {activeList?.row_count
              ? <span>{activeList.row_count} products · {activeList.matched_count} matched to Tally · updated {new Date(activeList.import_date).toLocaleDateString('en-IN')}</span>
              : <span>No products yet — import a price list for {priceListName(category)} on the Import Workbook tab.</span>}
          </div>
          <div className="flex items-center gap-2">
            <button className="btn-outline text-xs" disabled={count === 0} onClick={discard}>Discard changes</button>
            <button className="btn-primary text-xs" disabled={count === 0 || saving} onClick={save}>{saving ? 'Saving…' : `Save changes${count ? ` (${count})` : ''}`}</button>
          </div>
        </div>

        {actionError && <p className="text-sm text-red-600">{actionError}</p>}

        {loading && <Loading />}
        {error && <ErrorState error={error} onRetry={reload} />}

        {!loading && !error && (
          <>
            {data?.totals && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <PricingKpi label="Products" value={String(rows.length)} tone="ink" />
                <PricingKpi label="Total Selling Value" value={`₹${data.totals.totalSellingValue.toLocaleString('en-IN')}`} tone="blue" />
                <PricingKpi label="Est. Total Profit" value={`₹${data.totals.totalEstimatedProfit.toLocaleString('en-IN')}`} tone="green" formula="Sum of Sales Qty × (Selling Price − landed cost) across all products in this list" />
                <PricingKpi label="Avg Margin %" value={data.totals.avgMarginPct != null ? `${data.totals.avgMarginPct}%` : '—'} tone="purple" />
              </div>
            )}

            {addingColumn && (
              <div className="card flex flex-wrap items-end gap-2 p-3">
                <label className="text-xs">Column Name
                  <input autoFocus className="input mt-1 w-48" value={newColLabel} onChange={(e) => setNewColLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addColumn()} />
                </label>
                <label className="text-xs">Type
                  <select className="input mt-1" value={newColType} onChange={(e) => setNewColType(e.target.value as 'text' | 'number')}>
                    <option value="text">Text</option><option value="number">Number</option>
                  </select>
                </label>
                <button className="btn-primary text-xs" disabled={!newColLabel.trim()} onClick={addColumn}>Add column</button>
                <button className="btn-ghost text-xs" onClick={() => { setAddingColumn(false); setNewColLabel(''); }}>Cancel</button>
              </div>
            )}

            {selectedIds.size > 0 && (
              <div className="card flex flex-wrap items-end gap-2 p-3">
                <span className="text-xs font-medium text-[var(--text-2)]">{selectedIds.size} row{selectedIds.size === 1 ? '' : 's'} selected — bulk-apply:</span>
                <label className="text-xs">GST Paid ₹<input className="input mt-1 w-24" type="number" value={bulkPatch.gstPaid} onChange={(e) => setBulkPatch((b) => ({ ...b, gstPaid: e.target.value }))} /></label>
                <label className="text-xs">Freight ₹<input className="input mt-1 w-24" type="number" value={bulkPatch.freightPct} onChange={(e) => setBulkPatch((b) => ({ ...b, freightPct: e.target.value }))} /></label>
                <label className="text-xs">Fixed Cost ₹<input className="input mt-1 w-24" type="number" value={bulkPatch.additionalCost} onChange={(e) => setBulkPatch((b) => ({ ...b, additionalCost: e.target.value }))} /></label>
                <button className="btn-primary text-xs" disabled={bulkBusy} onClick={applyBulk}>{bulkBusy ? 'Applying…' : `Apply to ${selectedIds.size}`}</button>
                <button className="btn-ghost text-xs" onClick={() => setSelectedIds(new Set())}>Clear selection</button>
              </div>
            )}

            <PricingGrid<PricingRow>
              rows={rows} rowKey={(r) => r.id} columns={columns} onCommit={onCommit} dirtyKeys={dirty} exportName={`price-list-${category}`} maxHeight={620}
              selectedIds={selectedIds} onSelectionChange={setSelectedIds}
              onAddRow={addRow} onAddColumn={() => setAddingColumn(true)}
              onRenameColumn={renameColumn} onDeleteColumn={deleteColumnHandler} onReorderColumns={reorderColumnsHandler}
              rowActions={(r) => (
                <span className="inline-flex gap-1">
                  <button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => setDrawerRowId(r.id)}>View</button>
                  <button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => setSimRowId(r.id)}>Simulate</button>
                  {lockingId === r.id ? (
                    <span className="inline-flex items-center gap-1">
                      <input className="input w-16 px-1 py-0.5 text-xs" type="number" value={lockCost} onChange={(e) => setLockCost(e.target.value)} placeholder="₹" />
                      <button className="btn-primary px-1.5 py-0.5 text-xs" onClick={() => confirmLock(r)}>Lock</button>
                      <button className="btn-ghost px-1 py-0.5 text-xs" onClick={() => setLockingId(null)}>×</button>
                    </span>
                  ) : (
                    <button className={`btn-ghost px-1.5 py-0.5 text-xs ${r.isLocked ? 'text-purple-600 dark:text-purple-400' : ''}`} onClick={() => toggleLock(r)}>{r.isLocked ? 'Unlock' : 'Lock'}</button>
                  )}
                  <button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => duplicateRow(r.id)}>Copy</button>
                  <button className="btn-ghost px-1.5 py-0.5 text-xs text-red-600" onClick={() => deleteRow(r.id)}>Delete</button>
                </span>
              )}
            />
          </>
        )}
      </div>

      {drawerRow && <ProductDetailDrawer row={drawerRow} firm={firm} onClose={() => setDrawerRowId(null)} onReload={reloadAll} />}
      {simRow && <PriceSimulatorDrawer row={simRow} onClose={() => setSimRowId(null)} />}
    </div>
  );
}
