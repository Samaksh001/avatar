import { ownOr } from '../../app/company';
import { CSV_BOM, csvCell } from '../../utils/csvCell';
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { warehouseRepo } from '../../data/repositories';
import { ErrorState, TableSkeleton } from '../../components/common/States';
import { StatusBadge, ClassBadge, RiskBadge, classText } from './PIComponents';
import { inr, ymdToDisplay, numFmt } from '../../utils/format';
import { IconSearch, IconDownload, IconAlert } from '../../components/ui/Icons';
import { exportXlsx } from '../../utils/xlsxExport';
import { asOnLabel, downloadLabel, firmLabel } from '../../utils/downloadName';
import { ProductDetailDrawer } from './ProductDetailDrawer';
import { ALL_STATUSES, ALL_CLASSIFICATIONS, PUSH_PRIORITY_OPTIONS } from './piConstants';
import type { PIProduct, PIClassification, PIStatus } from '../../types/productIntelligence';

function useDebounce<T>(value: T, delay = 300): T {
  const [debouncedValue, setDebouncedValue] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const debounced = useCallback((v: T) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDebouncedValue(v), delay);
  }, [delay]);
  return debouncedValue;
}

export default function ProductMaster({
  filterClassification,
  rootStockGroupFilter,
  parentStockGroupFilter,
  stockGroupFilter,
  salesmenFilter,
  initialStatusFilter,
  anyOfStatuses,
  initialSearch,
  initialOpenKey,
}: {
  filterClassification?: PIClassification;
  rootStockGroupFilter?: string;
  parentStockGroupFilter?: string;
  stockGroupFilter?: string;
  salesmenFilter?: string;
  initialStatusFilter?: string;
  anyOfStatuses?: readonly string[];
  initialSearch?: string;
  initialOpenKey?: string;
}) {
  const { firm, godown, setGodown, companies } = useApp();

  const [search, setSearch] = useState(initialSearch || '');
  const [classification, setClassification] = useState<string>(filterClassification || '');
  const [statusFilter, setStatusFilter] = useState<string>(initialStatusFilter || '');

  const { data: godownData } = useAsync(
    () => firm === '__combined__' ? Promise.resolve({ rows: [] }) : warehouseRepo.godowns(firm),
    [firm],
  );
  const godowns: { name: string; stockKnown?: boolean }[] = godownData?.rows || [];
  const godownOptions = godowns.length > 1 ? godowns.filter((g) => g.stockKnown) : [];
  const godownScope = godownOptions.some((g) => g.name === godown) ? godown : '';

  useEffect(() => {
    setStatusFilter(initialStatusFilter || '');
    setPage(1);
  }, [initialStatusFilter]);
  const [page, setPage] = useState(1);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [openProduct, setOpenProduct] = useState<string | null>(initialOpenKey || null);
  const [bulkClass, setBulkClass] = useState<string>('');
  const [bulkStatus, setBulkStatus] = useState<string>('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [exporting, setExporting] = useState(false);

  const params = {
    firm, classification, search,
    statuses: statusFilter ? [statusFilter] : (anyOfStatuses?.length ? [...anyOfStatuses] : undefined),
    rootStockGroup: rootStockGroupFilter,
    parentStockGroup: parentStockGroupFilter,
    stockGroup: stockGroupFilter,
    salesmen: salesmenFilter,
    godown: godownScope || undefined,
    page, limit: 50,
  };
  const { data, loading, error, reload } = useAsync(
    () => piRepo.products(params),
    [firm, classification, search, statusFilter, (anyOfStatuses || []).join('|'), page, tick, godownScope,
      rootStockGroupFilter, parentStockGroupFilter, stockGroupFilter, salesmenFilter],
  );

  const rows: PIProduct[] = data?.rows || [];
  const total = data?.total || 0;
  const totalPages = Math.ceil(total / 50);

  const toggleSelect = (key: string) => {
    const n = new Set(selectedKeys);
    n.has(key) ? n.delete(key) : n.add(key);
    setSelectedKeys(n);
  };

  const toggleAll = () => {
    if (selectedKeys.size === rows.length) setSelectedKeys(new Set());
    else setSelectedKeys(new Set(rows.map((r) => r.itemKey)));
  };

  const doBulkUpdate = async () => {
    if (!selectedKeys.size) return;
    setBulkBusy(true);
    try {
      await piRepo.bulkUpdate({
        productKeys: [...selectedKeys],
        classification: bulkClass || undefined,
        statuses: bulkStatus ? [bulkStatus as PIStatus] : undefined,
      });
      setSelectedKeys(new Set());
      setTick((t) => t + 1);
    } catch (e: any) { alert(e.message); }
    finally { setBulkBusy(false); }
  };

  const exportCSV = async (format: 'csv' | 'xlsx' = 'csv') => {
    if (!total) return;
    setExporting(true);
    try {
      const all = await piRepo.products({ ...params, page: 1, limit: total });
      const allRows: PIProduct[] = all.rows || [];
      const cols = ['Item', 'Firm', 'Classification', 'Statuses', 'Stock Group', 'Stock', 'Stock Value', 'Sales Qty', 'Sales Value', 'Retailers', 'Last Sale'];
      const csvRows = allRows.map((r) => [
        r.tallyName, r.firm, classText(r.classification), r.statuses.join(';'),
        r.directStockGroup, r.currentStock, r.stockValue,
        r.salesQty, r.salesValue, r.retailerCount, r.lastSaleDate,
      ]);
      const dl = downloadLabel({ firm: firmLabel(firm, companies), what: 'Product master', period: asOnLabel(), ext: format === 'xlsx' ? 'xlsx' : 'csv' });
      if (format === 'xlsx') { exportXlsx(dl.fileName, cols.map((header, i) => ({ key: String(i), header })), csvRows.map((r) => Object.fromEntries(r.map((v, i) => [String(i), v]))), 'Sheet1', dl.title); return; }
      const blob = new Blob([CSV_BOM + [cols, ...csvRows].map((r) => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = dl.fileName; a.click();
    } catch (e: any) { alert(e.message); }
    finally { setExporting(false); }
  };

  return (
    <div className="space-y-4">
      { }
      <div className="card p-3 flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-40">
          <IconSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-4)] pointer-events-none" width={14} height={14} />
          <input className="input w-full pl-8 text-sm" placeholder="Search products…" onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
        <select className="input text-sm" value={classification} onChange={(e) => { setClassification(e.target.value); setPage(1); }}>
          <option value="">All Classifications</option>
          {ALL_CLASSIFICATIONS.filter((c) => c !== 'Avatar' || ownOr('own') || filterClassification === c).map((c) => <option key={c} value={c}>{classText(c)}</option>)}
        </select>
        <select className="input text-sm" value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}>
          <option value="">{anyOfStatuses?.length ? 'All risky statuses' : 'All Statuses'}</option>
          {ALL_STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
        {godownOptions.length > 0 && (
          <select className="input text-sm" value={godownScope} onChange={(e) => { setGodown(e.target.value); setPage(1); }}
            title="Filter stock-on-hand to a single Tally godown/location">
            <option value="">All Godowns</option>
            {godownOptions.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
          </select>
        )}
        <button className="btn-outline text-sm" onClick={() => exportCSV('xlsx')} disabled={exporting}><IconDownload width={14} height={14} /> Excel</button>
        <button className="btn-outline text-sm" onClick={() => exportCSV()} disabled={exporting}>
          <IconDownload width={14} height={14} />{exporting ? `Exporting ${numFmt(total,0)}…` : `Export (${numFmt(total,0)})`}
        </button>
      </div>

      { }
      {selectedKeys.size > 0 && (
        <div className="card p-3 flex flex-wrap gap-2 items-center bg-[var(--accent-soft)] border-[var(--accent-line)]">
          <span className="text-sm font-medium text-[var(--accent-text)]">{selectedKeys.size} selected</span>
          <select className="input text-sm" value={bulkClass} onChange={(e) => setBulkClass(e.target.value)}>
            <option value="">Set Classification…</option>
            {ALL_CLASSIFICATIONS.filter((c) => c !== 'Avatar' || ownOr('own') || filterClassification === c).map((c) => <option key={c} value={c}>{classText(c)}</option>)}
          </select>
          <select className="input text-sm" value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value)}>
            <option value="">Set Status…</option>
            {ALL_STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <button className="btn-primary text-sm" disabled={bulkBusy || (!bulkClass && !bulkStatus)} onClick={doBulkUpdate}>
            {bulkBusy ? 'Updating…' : 'Apply bulk update'}
          </button>
          <button className="btn-ghost text-sm" onClick={() => setSelectedKeys(new Set())}>Clear</button>
        </div>
      )}

      { }
      {loading ? <TableSkeleton rows={10} cols={10} /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <>
          <div className="card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-[var(--border)]">
                <tr>
                  <th className="w-8 px-3 py-2.5">
                    <input type="checkbox" checked={selectedKeys.size === rows.length && rows.length > 0}
                      onChange={toggleAll} className="h-3.5 w-3.5 accent-[var(--accent)]" />
                  </th>
                  <th className="label px-3 py-2.5 text-left">Product</th>
                  <th className="label px-3 py-2.5 text-left">Classification</th>
                  <th className="label px-3 py-2.5 text-left">Statuses</th>
                  <th className="label px-3 py-2.5 text-left">Stock Group</th>
                  <th className="label px-3 py-2.5 text-right">{godownScope ? `Stock (${godownScope})` : 'Stock'}</th>
                  <th className="label px-3 py-2.5 text-right">Stock Value</th>
                  <th className="label px-3 py-2.5 text-right">Sales Value</th>
                  <th className="label px-3 py-2.5 text-right">Retailers</th>
                  <th className="label px-3 py-2.5 text-right">Last Sale</th>
                  <th className="label px-3 py-2.5 text-right">Risk</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={row.itemKey}
                    className="enter row-live border-b border-[var(--border-soft)] cursor-pointer"
                    style={{ '--enter-i': Math.min(i, 12) } as React.CSSProperties}
                    onClick={() => setOpenProduct(row.itemKey)}>
                    <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selectedKeys.has(row.itemKey)}
                        onChange={() => toggleSelect(row.itemKey)} className="h-3.5 w-3.5 accent-[var(--accent)]" />
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-[var(--text)] max-w-[280px] break-words">{row.tallyName}</div>
                      <div className="text-xs text-[var(--text-3)] break-words">{row.stockGroupPath}</div>
                    </td>
                    <td className="px-3 py-2"><ClassBadge cls={row.classification} /></td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap gap-1">
                        {row.statuses.slice(0, 2).map((s) => <StatusBadge key={s} status={s} />)}
                        {row.statuses.length > 2 && <span className="chip bg-[var(--surface-3)] text-[var(--text-3)] text-[10px]">+{row.statuses.length - 2}</span>}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-[var(--text-2)]">{row.directStockGroup}</td>
                    <td className="px-3 py-2 text-right text-[var(--text-2)]">{numFmt(row.currentStock, 0)}</td>
                    <td className="px-3 py-2 text-right">{inr(row.stockValue)}</td>
                    <td className="px-3 py-2 text-right font-medium">{inr(row.salesValue)}</td>
                    <td className="px-3 py-2 text-right">{row.retailerCount}</td>
                    <td className="px-3 py-2 text-right text-[var(--text-3)] text-xs">{ymdToDisplay(row.lastSaleDate)}</td>
                    <td className="px-3 py-2 text-right"><RiskBadge statuses={row.statuses} /></td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={11} className="py-12 text-center text-[var(--text-3)]">No products found.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          { }
          <div className="flex items-center justify-between text-sm text-[var(--text-2)]">
            <span>{total.toLocaleString('en-IN')} products</span>
            <div className="flex gap-1">
              <button className="btn-outline px-2 py-1 text-xs" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>← Prev</button>
              <span className="px-3 py-1">{page} / {totalPages || 1}</span>
              <button className="btn-outline px-2 py-1 text-xs" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>Next →</button>
            </div>
          </div>
        </>
      )}

      {openProduct && (
        <ProductDetailDrawer
          productKey={openProduct}
          firm={firm}
          onClose={() => setOpenProduct(null)}
          onSaved={() => { setTick((t) => t + 1); }}
        />
      )}
    </div>
  );
}
