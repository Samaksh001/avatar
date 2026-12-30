import React, { useEffect, useMemo, useState } from 'react';
import {
  useReactTable, getCoreRowModel, getSortedRowModel, flexRender,
  ColumnDef, SortingState,
} from '@tanstack/react-table';
import { IconChevron, IconDownload, IconAlert } from '../ui/Icons';
import { exportCsv, printReport } from '../export/csv';
import { exportXlsx } from '../../utils/xlsxExport';
import { downloadLabel, firmLabel, periodLabel, searched } from '../../utils/downloadName';
import { inrFull } from '../../utils/format';
import { useApp } from '../../app/store';
import { useCompareStore } from '../../app/compareStore';

export interface SimpleCol<T> {
  key: string;
  header: React.ReactNode;
  csvHeader?: string;
  align?: 'left' | 'right' | 'center';
  width?: number;
  minWidth?: number;
  /** Stays in view while the other columns are swiped sideways. Only for the first column. */
  sticky?: boolean;
  render?: (row: T) => React.ReactNode;
  csv?: (row: T) => any;
  sortable?: boolean;
  /** Only in CSV, Excel and print, not on the screen (for example a Dr/Cr column beside a plain number). */
  exportOnly?: boolean;
  /** Only on the screen; the files carry the same figure in other columns. */
  screenOnly?: boolean;
}

interface Props<T> {
  columns: SimpleCol<T>[];
  rows: T[];
  totalRow?: Partial<Record<string, React.ReactNode>>;
  onRowClick?: (row: T) => void;
  exportName?: string;
  initialSort?: SortingState;
  rowKey?: (row: T, i: number) => string;
  compareLabel?: string;
  renderExpansion?: (row: T) => React.ReactNode;
  exportTitle?: string;
  exportPeriod?: string;
  exportFirm?: string;
  /** What the page has already filtered these rows by, in words: the files and the print say it. */
  exportFilter?: string;
  /** Rows added above and below the table in files and print, such as the opening and closing balance of a ledger. */
  exportExtra?: { before?: Record<string, any>[]; after?: Record<string, any>[] };
}

/** Names keep room to read, and a date never breaks over lines, also when the window is narrow. */
const NAME_KEYS = /^(name|party|retailer|customer|ledger|shop)$/i;
const DATE_KEYS = /(^d|D)ate$|^month$/;

/** The number inside a total like "₹1,23,456.00"; null when it is words or a short form like ₹1.2 L. */
const numberIn = (v: React.ReactNode): number | null => {
  if (typeof v === 'number') return v;
  const s = typeof v === 'string' ? v.replace(/[₹,\s]/g, '').replace('−', '-') : '';
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};

/** A short total like "₹38.09 L" or "₹2.85 Cr": its value, and how far its rounding can be from the exact sum. */
const shortIn = (v: React.ReactNode): { value: number; slack: number } | null => {
  const m = typeof v === 'string' ? /^(-?)₹([\d.]+) (L|Cr)$/.exec(v.trim()) : null;
  if (!m) return null;
  const unit = m[3] === 'Cr' ? 1e7 : 1e5;
  return { value: (m[1] ? -1 : 1) * Number(m[2]) * unit, slack: unit * 0.0051 };
};

/** True when the cell already has a link, a button or a block of its own, so it must not sit inside another button. */
const hasOwnControls = (node: React.ReactNode): boolean => {
  if (Array.isArray(node)) return node.some(hasOwnControls);
  if (!React.isValidElement(node)) return false;
  if (node.type !== 'span' && node.type !== 'b' && node.type !== 'strong' && node.type !== React.Fragment) return true;
  return hasOwnControls((node.props as { children?: React.ReactNode }).children);
};

/** What to call a row in the name of its tick box. */
const rowName = (row: Record<string, any>, first?: SimpleCol<any>) =>
  String(row.name ?? row.party ?? row.voucherNumber ?? (first ? row[first.key] : '') ?? '').trim().replace(/^(20\d\d)(\d\d)(\d\d)$/, '$3-$2-$1') || 'this row';

const PAGE_SIZES = [100, 500, 1000, -1] as const;

export function DataTable<T extends Record<string, any>>({ columns: allColumns, rows, totalRow, onRowClick, exportName, initialSort, rowKey, compareLabel, renderExpansion, exportTitle, exportPeriod, exportFirm, exportFilter, exportExtra }: Props<T>) {
  const oneFirm = useApp((s) => s.firm) !== '__combined__';
  // With one company picked every row is that company, so the screen has no Firm column (the files keep it).
  const columns = useMemo(() => allColumns.filter((c, i) => !c.exportOnly && !(oneFirm && i > 0 && c.key === 'firm')), [allColumns, oneFirm]);
  const { firm, companies, range } = useApp();
  const [sorting, setSorting] = useState<SortingState>(initialSort || []);
  const [pageSize, setPageSize] = useState<number>(100);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [dense, setDense] = useState(false);
  const [selected, setSelected] = useState<Set<T>>(new Set());
  const [justAdded, setJustAdded] = useState(false);
  const [expandedRows, setExpandedRows] = useState<Set<T>>(new Set());
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const [cutOff, setCutOff] = useState(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const check = () => setCutOff(el.scrollWidth - el.clientWidth > 4 && el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    check();
    el.addEventListener('scroll', check, { passive: true });
    let ro: ResizeObserver | null = null;
    try { ro = new ResizeObserver(check); ro.observe(el); } catch {  }
    return () => { el.removeEventListener('scroll', check); ro?.disconnect(); };
  });
  const addSheet = useCompareStore((s) => s.addSheet);
  const toggleExpanded = (row: T) => setExpandedRows((s) => {
    const n = new Set(s);
    if (n.has(row)) n.delete(row); else n.add(row);
    return n;
  });

  const colDefs = useMemo<ColumnDef<T>[]>(() => columns.map((c) => ({
    id: c.key,
    accessorFn: (r) => r[c.key],
    header: typeof c.header === 'string' ? c.header : () => c.header as React.ReactNode,
    enableSorting: c.sortable !== false,
    cell: (ctx) => (c.render ? c.render(ctx.row.original) : ctx.getValue() as React.ReactNode),
  })), [columns]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => columns.some((c) => {
      const v = c.csv ? c.csv(r) : r[c.key];
      return String(v ?? '').toLowerCase().includes(q);
    }));
  }, [rows, columns, search]);
  useEffect(() => { setPage(0); }, [search]);

  const table = useReactTable({
    data: filtered, columns: colDefs, state: { sorting },
    onSortingChange: (next) => { setSorting(next); setPage(0); }, getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(),
  });

  const sorted = table.getRowModel().rows;
  const all = pageSize === -1;
  const totalPages = all ? 1 : Math.max(1, Math.ceil(sorted.length / pageSize));
  const curPage = Math.min(page, totalPages - 1);
  const visible = all ? sorted : sorted.slice(curPage * pageSize, (curPage + 1) * pageSize);

  /** The first column opens the row, so the row can be opened with the keyboard too. */
  const cell = (c: SimpleCol<T>, i: number, row: T): React.ReactNode => {
    const shown = c.render ? c.render(row) : (row[c.key] ?? '—');
    if (!onRowClick || i !== 0 || hasOwnControls(shown)) return shown;
    return <button type="button" className="rounded text-left [font:inherit] hover:underline" onClick={(e) => { e.stopPropagation(); onRowClick(row); }}>{shown}</button>;
  };
  const stick = (c: SimpleCol<T>, bg: string) => (c.sticky ? `sticky left-0 z-[1] ${bg}` : '');

  const align = (a?: string) => (a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left');
  const side = (a?: string) => (a === 'right' ? 'pl-2 pr-3' : 'px-3');
  const pad = dense ? 'py-1' : 'py-2.5'; 

  const fileColumns = allColumns.filter((c) => !c.screenOnly && (c.header !== '' || c.csvHeader));
  const toCsvCols = () => fileColumns.map((c) => ({ key: c.key, header: c.csvHeader ?? (typeof c.header === 'string' ? c.header : c.key), align: c.align }));
  const toCsvRows = (rs: T[]) => rs.map((r) => { const o: any = {}; fileColumns.forEach((c) => { o[c.key] = c.csv ? c.csv(r) : r[c.key]; }); return o; });

  const searching = !!search.trim() && filtered.length !== rows.length;
  /** What the shown rows add up to, for each column whose total is a plain sum. A percentage or an average is never added up. */
  const sums = useMemo(() => {
    const out: Record<string, number> = {};
    if (!totalRow) return out;
    const add = (list: T[], c: SimpleCol<T>) => list.reduce((a, r) => { const v = c.csv ? c.csv(r) : r[c.key]; return a + (typeof v === 'number' ? v : 0); }, 0);
    for (const c of columns) {
      const exact = numberIn(totalRow[c.key]);
      const total = exact === null ? shortIn(totalRow[c.key]) : { value: exact, slack: 1 };
      if (!total || Math.abs(add(rows, c) - total.value) > total.slack) continue;
      out[c.key] = Math.round(add(filtered, c) * 100) / 100;
    }
    return out;
  }, [columns, rows, filtered, totalRow]);
  const shownTotal = (c: SimpleCol<T>, i: number): React.ReactNode => {
    const cell = totalRow?.[c.key];
    if (!searching) return cell ?? '';
    if (c.key in sums) return typeof cell === 'string' && cell.includes('₹') ? inrFull(sums[c.key]) : sums[c.key].toLocaleString('en-IN', { maximumFractionDigits: 2 });
    return i === 0 ? 'Total of the rows shown' : '';
  };
  const exportTotal = (): any[] => {
    if (!totalRow || !sorted.length) return [];
    const o: any = { __bold: true };
    columns.forEach((c, i) => {
      const cell = totalRow[c.key];
      if (c.key in sums) o[c.key] = sums[c.key];
      else if (searching) o[c.key] = i === 0 ? 'Total of the rows shown' : '';
      else o[c.key] = numberIn(cell) ?? (typeof cell === 'string' ? cell : i === 0 ? 'Total' : '');
    });
    return [o];
  };
  const exportRows = () => [...(exportExtra?.before || []), ...toCsvRows(sorted.map((r) => r.original)), ...exportTotal(), ...(exportExtra?.after || [])];
  const label = (ext: 'csv' | 'xlsx') => downloadLabel({ firm: exportFirm ?? firmLabel(firm, companies), what: exportTitle || exportName || 'Report', period: exportPeriod ?? periodLabel(range), filter: [exportFilter, searching ? searched(search) : ''].filter(Boolean).join(', '), ext });
  const doExport = () => { const l = label('csv'); exportCsv(l.fileName, toCsvCols(), exportRows(), l.title); };
  const doExportXlsx = () => { const l = label('xlsx'); exportXlsx(l.fileName, toCsvCols(), exportRows(), 'Sheet1', l.title); };

  const doPrint = () => printReport({ title: label('csv').title, columns: toCsvCols(), rows: exportRows(), note: searching ? `Only the rows that match "${search.trim()}"` : undefined });

  const allSelected = compareLabel != null && sorted.length > 0 && sorted.every((r) => selected.has(r.original));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(sorted.map((r) => r.original)));
  const toggleRow = (row: T) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(row)) n.delete(row); else n.add(row);
    return n;
  });
  const addToCompare = () => {
    const picked = selected.size > 0 ? sorted.filter((r) => selected.has(r.original)).map((r) => r.original) : sorted.map((r) => r.original);
    const suffix = selected.size > 0 ? `${selected.size} selected` : `all ${picked.length}`;
    const total: any = { __bold: true };
    columns.forEach((c, i) => { total[c.key] = c.key in sums ? Math.round(picked.reduce((a, r) => { const v = c.csv ? c.csv(r) : r[c.key]; return a + (typeof v === 'number' ? v : 0); }, 0) * 100) / 100 : i === 0 ? 'Total' : ''; });
    const title = selected.size > 0 ? `${label('xlsx').title} · ${picked.length} rows picked` : label('xlsx').title;
    addSheet({ label: `${compareLabel} (${suffix})`, title, columns: toCsvCols(), rows: [...toCsvRows(picked), ...(Object.keys(sums).length && picked.length ? [total] : [])] });
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1600);
  };

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="input h-7 w-40 text-xs sm:w-52"
            placeholder="Search table…"
            aria-label="Search table"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <span className="text-xs text-[var(--text-4)]">
            {search.trim() && filtered.length !== rows.length
              ? `${filtered.length.toLocaleString('en-IN')} of ${rows.length.toLocaleString('en-IN')}`
              : rows.length.toLocaleString('en-IN')} rows{compareLabel && selected.size > 0 ? ` · ${selected.size} selected` : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-ghost text-xs max-md:min-h-[44px]" onClick={() => setDense((d) => !d)} title="Toggle row density">{dense ? 'Comfortable' : 'Compact'}</button>
          <button className="btn-ghost text-xs max-md:min-h-[44px]" onClick={doPrint}>Print</button>
          <button className="btn-outline text-xs max-md:min-h-[44px]" onClick={doExport}><IconDownload width={14} height={14} /> CSV</button>
          <button className="btn-outline text-xs max-md:min-h-[44px]" onClick={doExportXlsx}><IconDownload width={14} height={14} /> Excel</button>
          {compareLabel && (
            <button className={`btn-outline text-xs max-md:min-h-[44px] ${justAdded ? 'border-emerald-400 text-emerald-600' : ''}`} onClick={addToCompare}>
              {justAdded ? 'Added ✓' : selected.size > 0 ? `Add ${selected.size} to Compare` : 'Add all to Compare'}
            </button>
          )}
        </div>
      </div>
      {cutOff && <div className="border-b border-[var(--border)] bg-[var(--surface-2)] px-3 py-1 text-right text-xs text-[var(--text-3)]">More columns to the right: swipe the table sideways →</div>}
      <div ref={scrollRef} className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left">
              {compareLabel && (
                <th className={`w-8 px-3 ${pad}`}>
                  <input type="checkbox" className="accent-[var(--accent)]" aria-label="Select all rows" checked={allSelected} onChange={toggleAll} />
                </th>
              )}
              {renderExpansion && <th className={`w-8 px-1 ${pad}`} />}
              {columns.map((c) => {
                const col = table.getColumn(c.key);
                const sort = col?.getIsSorted();
                return (
                  <th key={c.key} scope="col" style={{ width: c.width, minWidth: c.minWidth ?? (NAME_KEYS.test(c.key) ? 200 : undefined) }}
                    aria-sort={c.sortable === false || !c.header ? undefined : sort === 'asc' ? 'ascending' : sort === 'desc' ? 'descending' : 'none'}
                    className={`select-none ${side(c.align)} ${pad} text-xs font-semibold uppercase tracking-wide text-[var(--text-3)] ${align(c.align)} ${stick(c, 'bg-[var(--surface-2)]')} ${c.sortable !== false ? 'cursor-pointer' : ''}`}
                    onClick={c.sortable !== false ? col?.getToggleSortingHandler() : undefined}>
                    {/* The click goes on to the heading; the button is there so Tab and Enter work. */}
                    {c.sortable !== false && c.header
                      ? <button type="button" className={`inline-flex items-center gap-1 rounded uppercase tracking-wide [font:inherit] ${align(c.align)}`}>{c.header}{sort && <span aria-hidden className="text-[var(--accent)]">{sort === 'asc' ? '▲' : '▼'}</span>}</button>
                      : <span className="inline-flex items-center gap-1">{c.header}</span>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => {
              const key = rowKey ? rowKey(r.original, i) : r.id;
              const isExpanded = expandedRows.has(r.original);
              return (
                <React.Fragment key={key}>
                  { }
                  <tr className={`enter row-live border-b border-[var(--border)] last:border-0 ${onRowClick ? 'cursor-pointer hover:bg-[var(--accent-soft)]' : 'hover:bg-[var(--surface-2)]'}`}
                    style={{ ['--enter-i' as any]: Math.min(i, 12) }}
                    onClick={() => onRowClick?.(r.original)}>
                    {compareLabel && (
                      <td className={`w-8 px-3 ${pad}`} onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" className="accent-[var(--accent)]" aria-label={`Select ${rowName(r.original, columns[0])}`} checked={selected.has(r.original)} onChange={() => toggleRow(r.original)} />
                      </td>
                    )}
                    {renderExpansion && (
                      <td className={`w-8 px-1 ${pad}`} onClick={(e) => e.stopPropagation()}>
                        <button
                          className="grid h-5 w-5 place-items-center rounded text-[var(--text-4)] hover:bg-[var(--surface-3)] hover:text-[var(--text-2)]"
                          onClick={() => toggleExpanded(r.original)}
                          aria-label={isExpanded ? 'Collapse sub-groups' : 'Expand sub-groups'}
                        >
                          {isExpanded ? '−' : '+'}
                        </button>
                      </td>
                    )}
                    {columns.map((c, ci) => (
                      <td key={c.key} className={`${side(c.align)} ${pad} ${align(c.align)} ${DATE_KEYS.test(c.key) ? 'whitespace-nowrap' : ''} ${stick(c, 'bg-[var(--surface)]')}`}>
                        {cell(c, ci, r.original)}
                      </td>
                    ))}
                  </tr>
                  {renderExpansion && isExpanded && (
                    <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]">
                      <td colSpan={columns.length + (compareLabel ? 1 : 0) + 1} className="px-3 py-3">
                        {renderExpansion(r.original)}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            {visible.length === 0 && (
              <tr><td colSpan={columns.length + (compareLabel ? 1 : 0) + (renderExpansion ? 1 : 0)} className="px-3 py-10 text-center text-[var(--text-4)]">No rows match the current filters.</td></tr>
            )}
          </tbody>
          {totalRow && (
            <tfoot>
              <tr className="border-t-2 border-[var(--border)] bg-[var(--surface-2)] font-semibold">
                {compareLabel && <td />}
                {renderExpansion && <td />}
                {columns.map((c, i) => <td key={c.key} className={`${side(c.align)} ${pad} ${align(c.align)} ${stick(c, 'bg-[var(--surface-2)]')}`}>{shownTotal(c, i)}</td>)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-3 py-2 text-xs text-[var(--text-3)]">
        <div className="flex items-center gap-2">
          <span>Rows per page</span>
          <select className="input py-1 text-xs" aria-label="Rows per page" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}>
            {PAGE_SIZES.map((s) => <option key={s} value={s}>{s === -1 ? 'All' : s}</option>)}
          </select>
          {all && rows.length > 2000 && (
            <span className="inline-flex items-center gap-1 text-amber-600"><IconAlert width={13} height={13} /> Rendering all {rows.length.toLocaleString('en-IN')} rows may be slow.</span>
          )}
        </div>
        {!all && totalPages > 1 && (
          <div className="flex items-center gap-1">
            <button className="btn-ghost px-2 py-1" aria-label="Previous page" disabled={curPage === 0} onClick={() => setPage(curPage - 1)}><IconChevron className="rotate-180" width={14} height={14} /></button>
            <span>Page {curPage + 1} / {totalPages}</span>
            <button className="btn-ghost px-2 py-1" aria-label="Next page" disabled={curPage >= totalPages - 1} onClick={() => setPage(curPage + 1)}><IconChevron width={14} height={14} /></button>
          </div>
        )}
      </div>
    </div>
  );
}
