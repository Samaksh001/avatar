import React, { useState } from 'react';
import { useCompareStore } from '../../app/compareStore';
import { exportMultiSheetXlsx } from '../../utils/xlsxExport';
import { asOnLabel, downloadLabel } from '../../utils/downloadName';
import { IconClose, IconDownload } from '../ui/Icons';

export function CompareTray() {
  const { sheets, removeSheet, renameSheet, clearAll } = useCompareStore();
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  if (sheets.length === 0 && !open) return null;

  const download = () => {
    exportMultiSheetXlsx(downloadLabel({ what: 'Avatar comparison', ext: 'xlsx' }).fileName, sheets.map((s) => ({ name: s.label, columns: s.columns, rows: s.rows, title: s.title || `${s.label} · ${asOnLabel()}` })));
  };

  return (
    <>
      <button
        onClick={() => setOpen((o) => !o)}
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white shadow-pop hover:bg-[var(--accent)]"
      >
        <IconDownload width={16} height={16} />
        Compare Tray
        {sheets.length > 0 && <span className="rounded-full bg-white/25 px-2 py-0.5 text-xs">{sheets.length}</span>}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={() => setOpen(false)} />
          <div className="relative flex h-full w-full max-w-md flex-col bg-[var(--surface)] shadow-pop">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
              <div>
                <p className="label">Super Comparison</p>
                <h3 className="font-semibold text-[var(--text)]">Compare Tray</h3>
              </div>
              <button className="btn-ghost" onClick={() => setOpen(false)}><IconClose /></button>
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto p-4">
              {sheets.length === 0 && (
                <p className="px-1 py-8 text-center text-sm text-[var(--text-4)]">
                  Nothing added yet. Look for "Add to Compare" on any table — select rows first (or leave none
                  selected to add them all), then add as many selections as you like from any module before downloading.
                </p>
              )}
              {sheets.map((s) => (
                <div key={s.id} className="rounded-lg border border-[var(--border)] p-3">
                  <div className="flex items-start justify-between gap-2">
                    {editingId === s.id ? (
                      <input
                        className="input flex-1 text-sm"
                        autoFocus
                        defaultValue={s.label}
                        onBlur={(e) => { renameSheet(s.id, e.target.value || s.label); setEditingId(null); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                      />
                    ) : (
                      <button className="flex-1 text-left text-sm font-medium hover:underline" onClick={() => setEditingId(s.id)} title="Click to rename">
                        {s.label}
                      </button>
                    )}
                    <button className="shrink-0 text-[var(--text-4)] hover:text-red-600" onClick={() => removeSheet(s.id)}><IconClose width={14} height={14} /></button>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-4)]">{s.rows.filter((r) => !r.__bold).length.toLocaleString('en-IN')} rows · {s.columns.length} columns</p>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] px-5 py-3">
              <button className="btn-ghost text-sm" onClick={clearAll} disabled={sheets.length === 0}>Clear all</button>
              <button className="btn-primary text-sm" onClick={download} disabled={sheets.length === 0}>
                <IconDownload width={14} height={14} /> Download Excel ({sheets.length} sheet{sheets.length === 1 ? '' : 's'})
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
