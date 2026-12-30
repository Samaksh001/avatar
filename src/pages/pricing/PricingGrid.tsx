import React, { useMemo, useRef, useState, useCallback, useEffect } from 'react';
import { IconDownload } from '../../components/ui/Icons';
import { exportCsv } from '../../components/export/csv';
import { exportXlsx } from '../../utils/xlsxExport';
import { asOnLabel, downloadLabel } from '../../utils/downloadName';
import { SearchBox } from '../../components/filters/Filters';

export interface GridColumn<T> {
  key: string;
  header: string;
  width?: number;
  editable?: boolean;
  type?: 'text' | 'number' | 'select' | 'boolean';
  options?: string[];
  formula?: boolean; 
  formulaHint?: string;
  sticky?: boolean; 
  align?: 'left' | 'right' | 'center';
  render?: (row: T) => React.ReactNode; 
  cellClassName?: (row: T) => string; 
  rawValue?: (row: T) => string | number | boolean | null; 
  removable?: boolean; 
  searchable?: boolean; 
}

interface Edit { rowId: string | number; field: string; value: any; prevValue?: any }

interface Props<T extends Record<string, any>> {
  rows: T[];
  rowKey: (row: T) => string | number;
  columns: GridColumn<T>[];
  onCommit: (edits: Edit[]) => void; 
  dirtyKeys?: Set<string>; 
  selectedIds?: Set<string | number>;
  onSelectionChange?: (ids: Set<string | number>) => void;
  exportName?: string;
  maxHeight?: number;
  onAddRow?: () => void;
  onAddColumn?: () => void;
  onRenameColumn?: (key: string, label: string) => void;
  onDeleteColumn?: (key: string) => void;
  onReorderColumns?: (orderedKeys: string[]) => void;
  rowActions?: (row: T) => React.ReactNode; 
}

const cellKey = (rowId: string | number, field: string) => `${rowId}::${field}`;

export function PricingGrid<T extends Record<string, any>>({
  rows, rowKey, columns, onCommit, dirtyKeys, selectedIds, onSelectionChange, exportName, maxHeight = 560,
  onAddRow, onAddColumn, onRenameColumn, onDeleteColumn, onReorderColumns, rowActions,
}: Props<T>) {
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set());
  const [showColPicker, setShowColPicker] = useState(false);
  const [sort, setSort] = useState<{ key: string; desc: boolean } | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{ rowId: string | number; field: string } | null>(null);
  const [editValue, setEditValue] = useState('');
  const [active, setActive] = useState<{ rowIdx: number; colIdx: number } | null>(null);
  const [undoStack, setUndoStack] = useState<Edit[][]>([]);
  const [redoStack, setRedoStack] = useState<Edit[][]>([]);
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const tableRef = useRef<HTMLDivElement>(null);
  const shadowScrollRef = useRef<HTMLDivElement>(null);
  const [overflowWidths, setOverflowWidths] = useState({ scrollWidth: 0, clientWidth: 0 });

  const visibleCols = useMemo(() => columns.filter((c) => !hiddenCols.has(c.key)), [columns, hiddenCols]);

  const valueOf = useCallback((row: T, col: GridColumn<T>) => (col.rawValue ? col.rawValue(row) : row[col.key]), []);

  const searched = useMemo(() => {
    if (!search.trim()) return rows;
    const q = search.toLowerCase();
    const searchCols = columns.filter((c) => c.searchable !== false);
    return rows.filter((r) => searchCols.some((c) => String(valueOf(r, c) ?? '').toLowerCase().includes(q)));
  }, [rows, search, columns, valueOf]);

  const sorted = useMemo(() => {
    if (!sort) return searched;
    const col = columns.find((c) => c.key === sort.key);
    return [...searched].sort((a, b) => {
      const av = col ? valueOf(a, col) : a[sort.key]; const bv = col ? valueOf(b, col) : b[sort.key];
      const an = av == null, bn = bv == null;
      if (an && bn) return 0; if (an) return 1; if (bn) return -1;
      const cmp = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv));
      return sort.desc ? -cmp : cmp;
    });
  }, [searched, sort, columns, valueOf]);

  const moveColumn = (key: string, dir: -1 | 1) => {
    if (!onReorderColumns) return;
    const order = columns.map((c) => c.key);
    const i = order.indexOf(key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    onReorderColumns(order);
  };
  const startRename = (c: GridColumn<T>) => { setRenamingKey(c.key); setRenameValue(c.header); };
  const commitRename = () => {
    if (renamingKey && renameValue.trim() && onRenameColumn) onRenameColumn(renamingKey, renameValue.trim());
    setRenamingKey(null);
  };
  const removeColumn = (key: string, header: string) => {
    if (!onDeleteColumn) return;
    if (window.confirm(`Remove column "${header}"? Its data will no longer show in this workbook (existing values aren't deleted from storage).`)) onDeleteColumn(key);
  };

  const commit = useCallback((edits: Edit[]) => {
    if (edits.length === 0) return;
    setUndoStack((s) => [...s, edits]); setRedoStack([]);
    onCommit(edits);
  }, [onCommit]);

  const undo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const last = stack[stack.length - 1];
      const inverse = last.map((e) => ({ rowId: e.rowId, field: e.field, value: e.prevValue }));
      onCommit(inverse);
      setRedoStack((r) => [...r, last]);
      return stack.slice(0, -1);
    });
  }, [onCommit]);

  const redo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0) return stack;
      const last = stack[stack.length - 1];
      onCommit(last.map((e) => ({ rowId: e.rowId, field: e.field, value: e.value })));
      setUndoStack((u) => [...u, last]);
      return stack.slice(0, -1);
    });
  }, [onCommit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo]);

  const startEdit = (row: T, col: GridColumn<T>) => {
    if (!col.editable) return;
    const v = valueOf(row, col);
    setEditing({ rowId: rowKey(row), field: col.key });
    setEditValue(v == null ? '' : String(v));
  };
  const commitEdit = (row: T, col: GridColumn<T>) => {
    if (!editing) return;
    const raw = editValue.trim();
    let value: any = raw;
    if (col.type === 'number') value = raw === '' ? null : Number(raw);
    if (col.type === 'boolean') value = raw === 'true' || raw === '1';
    setEditing(null);
    const current = valueOf(row, col);
    if (String(current ?? '') === String(value ?? '')) return;
    commit([{ rowId: rowKey(row), field: col.key, value, prevValue: current }]);
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (!active) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const grid = text.replace(/\r/g, '').split('\n').filter((l, i, arr) => !(i === arr.length - 1 && l === '')).map((l) => l.split('\t'));
    const edits: Edit[] = [];
    for (let r = 0; r < grid.length; r++) {
      const targetRow = sorted[active.rowIdx + r];
      if (!targetRow) break;
      for (let c = 0; c < grid[r].length; c++) {
        const col = visibleCols[active.colIdx + c];
        if (!col || !col.editable) continue;
        let value: any = grid[r][c];
        if (col.type === 'number') { const n = Number(value); value = value === '' ? null : (Number.isFinite(n) ? n : null); }
        edits.push({ rowId: rowKey(targetRow), field: col.key, value, prevValue: valueOf(targetRow, col) });
      }
    }
    commit(edits);
  };

  const toggleAll = () => {
    if (!onSelectionChange) return;
    const allSelected = sorted.every((r) => selectedIds?.has(rowKey(r)));
    onSelectionChange(allSelected ? new Set() : new Set(sorted.map(rowKey)));
  };
  const toggleOne = (id: string | number) => {
    if (!onSelectionChange || !selectedIds) return;
    const next = new Set(selectedIds);
    next.has(id) ? next.delete(id) : next.add(id);
    onSelectionChange(next);
  };

  const exportRows = () => sorted.map((r) => { const o: any = {}; visibleCols.forEach((c) => { o[c.key] = c.render ? valueOf(r, c) : valueOf(r, c); }); return o; });
  const exportCols = () => visibleCols.map((c) => ({ key: c.key, header: c.header }));
  const label = (ext: 'csv' | 'xlsx') => downloadLabel({ what: exportName || 'pricing-workbook', period: asOnLabel(), ext });
  const doExportCsv = () => { const l = label('csv'); exportCsv(l.fileName, exportCols(), exportRows(), l.title); };
  const doExportXlsx = () => { const l = label('xlsx'); exportXlsx(l.fileName, exportCols(), exportRows(), 'Sheet1', l.title); };

  const measureOverflow = useCallback(() => {
    const el = tableRef.current;
    if (el) setOverflowWidths({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
  }, []);
  useEffect(() => {
    measureOverflow();
    const el = tableRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measureOverflow);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measureOverflow, sorted.length, visibleCols]);

  const onMainScroll = () => {
    if (shadowScrollRef.current && tableRef.current) shadowScrollRef.current.scrollLeft = tableRef.current.scrollLeft;
  };
  const onShadowScroll = () => {
    if (shadowScrollRef.current && tableRef.current) tableRef.current.scrollLeft = shadowScrollRef.current.scrollLeft;
  };
  const hasHorizontalOverflow = overflowWidths.scrollWidth > overflowWidths.clientWidth + 1;

  return (
    <div className="relative">
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="flex items-center gap-2 text-xs text-[var(--text-4)]">
          <span>{sorted.length.toLocaleString('en-IN')}{sorted.length !== rows.length ? ` of ${rows.length.toLocaleString('en-IN')}` : ''} rows</span>
          {dirtyKeys && dirtyKeys.size > 0 && <span className="chip bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">{dirtyKeys.size} unsaved cell{dirtyKeys.size === 1 ? '' : 's'}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-44"><SearchBox value={search} onChange={setSearch} placeholder="Search rows…" /></div>
          <button className="btn-ghost text-xs" disabled={undoStack.length === 0} onClick={undo}>Undo</button>
          <button className="btn-ghost text-xs" disabled={redoStack.length === 0} onClick={redo}>Redo</button>
          {onAddRow && <button className="btn-ghost text-xs" onClick={onAddRow}>+ Row</button>}
          {onAddColumn && <button className="btn-ghost text-xs" onClick={onAddColumn}>+ Column</button>}
          <div className="relative">
            <button className="btn-ghost text-xs" onClick={() => setShowColPicker((s) => !s)}>Columns</button>
            {showColPicker && (
              <div className="absolute right-0 z-20 mt-1 max-h-80 w-72 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 shadow-lg">
                {columns.map((c, i) => (
                  <div key={c.key} className="flex items-center gap-1 px-1.5 py-1 text-xs hover:bg-[var(--surface-2)] rounded">
                    <input type="checkbox" checked={!hiddenCols.has(c.key)} onChange={() => setHiddenCols((s) => { const n = new Set(s); n.has(c.key) ? n.delete(c.key) : n.add(c.key); return n; })} />
                    {renamingKey === c.key ? (
                      <input autoFocus className="input flex-1 px-1 py-0.5 text-xs" value={renameValue} onChange={(e) => setRenameValue(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') commitRename(); if (e.key === 'Escape') setRenamingKey(null); }} onBlur={commitRename} />
                    ) : (
                      <span className="flex-1 truncate">{c.header}</span>
                    )}
                    {onReorderColumns && (
                      <span className="flex shrink-0">
                        <button className="px-1 text-[var(--text-4)] hover:text-[var(--text-2)] disabled:opacity-30" disabled={i === 0} onClick={() => moveColumn(c.key, -1)} title="Move left">↑</button>
                        <button className="px-1 text-[var(--text-4)] hover:text-[var(--text-2)] disabled:opacity-30" disabled={i === columns.length - 1} onClick={() => moveColumn(c.key, 1)} title="Move right">↓</button>
                      </span>
                    )}
                    {c.removable && onRenameColumn && renamingKey !== c.key && (
                      <button className="px-1 text-[var(--text-4)] hover:text-[var(--accent-text)] shrink-0" title="Rename" onClick={() => startRename(c)}>✎</button>
                    )}
                    {c.removable && onDeleteColumn && (
                      <button className="px-1 text-[var(--text-4)] hover:text-red-600 shrink-0" title="Delete column" onClick={() => removeColumn(c.key, c.header)}>×</button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          <button className="btn-outline text-xs" onClick={doExportCsv}><IconDownload width={14} height={14} /> CSV</button>
          <button className="btn-outline text-xs" onClick={doExportXlsx}><IconDownload width={14} height={14} /> Excel</button>
        </div>
      </div>
      <div ref={tableRef} className="overflow-auto" style={{ maxHeight }} onPaste={handlePaste} onScroll={onMainScroll}>
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10">
            <tr className="bg-[var(--surface-2)] border-b border-[var(--border)]">
              {onSelectionChange && (
                <th className="sticky left-0 z-20 bg-[var(--surface-2)] px-2 py-2 w-8">
                  <input type="checkbox" checked={sorted.length > 0 && sorted.every((r) => selectedIds?.has(rowKey(r)))} onChange={toggleAll} />
                </th>
              )}
              {visibleCols.map((c, ci) => (
                <th key={c.key}
                  className={`select-none whitespace-nowrap px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-[var(--text-3)] cursor-pointer ${c.sticky ? 'sticky z-20 bg-[var(--surface-2)]' : ''} ${align(c.align)}`}
                  style={c.sticky ? { left: onSelectionChange ? 32 : 0, minWidth: c.width || 180 } : { minWidth: c.width || 110 }}
                  onClick={() => setSort((s) => (s?.key === c.key ? { key: c.key, desc: !s.desc } : { key: c.key, desc: false }))}
                  title={c.formula ? c.formulaHint : undefined}>
                  <span className="inline-flex items-center gap-1">
                    {c.header}{c.formula && <span className="text-violet-500" title={c.formulaHint}>ƒ</span>}
                    {sort?.key === c.key && <span className="text-[var(--accent)]">{sort.desc ? '▼' : '▲'}</span>}
                  </span>
                </th>
              ))}
              {rowActions && <th className="px-3 py-2 text-right text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {sorted.map((row, ri) => {
              const id = rowKey(row);
              return (
                <tr key={id} className={`border-b border-[var(--border)] last:border-0 ${selectedIds?.has(id) ? 'bg-[var(--accent-soft)]' : ''}`}>
                  {onSelectionChange && (
                    <td className="sticky left-0 z-10 bg-[var(--surface)] px-2 py-1.5">
                      <input type="checkbox" checked={selectedIds?.has(id) || false} onChange={() => toggleOne(id)} />
                    </td>
                  )}
                  {visibleCols.map((c, ci) => {
                    const isEditing = editing && editing.rowId === id && editing.field === c.key;
                    const dirty = dirtyKeys?.has(cellKey(id, c.key));
                    const extraClass = c.cellClassName ? c.cellClassName(row) : '';
                    return (
                      <td key={c.key}
                        className={`px-3 py-1.5 ${align(c.align)} ${/^[-\d.,]+$/.test(String(valueOf(row, c) ?? '')) ? 'tabular-nums' : ''} ${c.sticky ? 'sticky z-10 bg-[var(--surface)]' : ''} ${c.editable ? 'cursor-text' : ''} ${dirty ? 'bg-amber-50 dark:bg-amber-950/20 ring-1 ring-inset ring-amber-300/60' : ''} ${extraClass}`}
                        style={c.sticky ? { left: onSelectionChange ? 32 : 0 } : undefined}
                        tabIndex={c.editable ? 0 : -1}
                        onFocus={() => setActive({ rowIdx: ri, colIdx: ci })}
                        onClick={() => { setActive({ rowIdx: ri, colIdx: ci }); if (c.editable) startEdit(row, c); }}>
                        {isEditing ? (
                          col_input(c, editValue, setEditValue, () => commitEdit(row, c), () => setEditing(null))
                        ) : c.render ? c.render(row) : formatCell(valueOf(row, c))}
                        {dirty && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-amber-500" />}
                      </td>
                    );
                  })}
                  {rowActions && <td className="px-3 py-1.5 text-right whitespace-nowrap">{rowActions(row)}</td>}
                </tr>
              );
            })}
            {sorted.length === 0 && (
              <tr><td colSpan={visibleCols.length + (onSelectionChange ? 1 : 0) + (rowActions ? 1 : 0)} className="px-3 py-10 text-center text-[var(--text-4)]">
                {search.trim() ? 'No rows match your search.' : 'No rows.'}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="border-t border-[var(--border)] px-3 py-1.5 text-[11px] text-[var(--text-4)]">
        Click a cell to edit. Copy a block from Excel and click+paste here to fill multiple cells at once. Ctrl+Z undoes, Ctrl+Y (or Ctrl+Shift+Z) redoes.
      </div>
    </div>
    {hasHorizontalOverflow && (
      <div ref={shadowScrollRef} onScroll={onShadowScroll}
        className="sticky bottom-2 z-30 mx-auto mt-1.5 w-full overflow-x-auto overflow-y-hidden rounded-full border border-[var(--border)] bg-[var(--surface)]/95 shadow-md backdrop-blur-sm"
        style={{ height: 14 }} title="Scroll horizontally — this stays on screen so you don't need to scroll to the bottom of the table to find it.">
        <div style={{ width: overflowWidths.scrollWidth, height: 1 }} />
      </div>
    )}
    </div>
  );
}

function align(a?: string) { return a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left'; }
function formatCell(v: any) {
  if (v == null) return <span className="text-[var(--text-4)]">—</span>;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
}
function col_input<T>(c: GridColumn<T>, value: string, setValue: (v: string) => void, onCommit: () => void, onCancel: () => void) {
  const common = {
    autoFocus: true,
    className: 'w-full min-w-[70px] rounded border border-[var(--accent-border)] bg-white px-1.5 py-0.5 text-sm',
    onBlur: onCommit,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter') { e.preventDefault(); onCommit(); }
      if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
    },
  };
  if (c.type === 'select') {
    return (
      <select value={value} onChange={(e) => setValue(e.target.value)} {...common}>
        <option value="">—</option>
        {(c.options || []).map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  if (c.type === 'boolean') {
    return (
      <select value={value} onChange={(e) => setValue(e.target.value)} {...common}>
        <option value="false">No</option>
        <option value="true">Yes</option>
      </select>
    );
  }
  return <input value={value} onChange={(e) => setValue(e.target.value)} type={c.type === 'number' ? 'number' : 'text'} {...common} />;
}
