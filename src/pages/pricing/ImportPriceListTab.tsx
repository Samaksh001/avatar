import React, { useEffect, useRef, useState } from 'react';
import { priceListName } from '../../app/company';
import { DataTable } from '../../components/tables/DataTable';
import { asOnLabel } from '../../utils/downloadName';
import { IconBox } from '../../components/ui/Icons';
import { SectionCard, RiskBadge } from './PricingComponents';
import type { ImportWizard } from './useImportWizard';

const CATEGORIES = ['LED', 'Wire & Pipe', 'Accessories', 'Appliances'] as const;

export default function ImportPriceListTab({ wizard, onNavigate }: { wizard: ImportWizard; onNavigate?: (tab: string) => void }) {
  const { state, setCategory, upload, selectSheet, reset, dismissError } = wizard;
  const [dragOver, setDragOver] = useState(false);
  const [headerOverride, setHeaderOverride] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const onFile = (f: File | undefined | null) => { if (f) upload(f); };

  useEffect(() => {
    if (state.sheetsResult && state.sheetsResult.sheets.length === 1 && !state.parseResult && !state.parsingSheet) {
      selectSheet(0);
    }
  }, [state.sheetsResult]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setHeaderOverride(state.parseResult ? String(state.parseResult.headerRowIndex + 1) : ''); }, [state.parseResult?.sheetName, state.parseResult?.headerRowIndex]);

  const previewRows = (state.parseResult?.rows || []).slice(0, 8).map((r, i) => {
    const o: Record<string, string> = { _i: String(i + 1) };
    (state.parseResult?.columns || []).forEach((c, ci) => { o[c] = r[ci] ?? ''; });
    return o;
  });

  const reparseWithHeader = () => {
    const n = Number(headerOverride);
    if (!Number.isFinite(n) || n < 1) return;
    selectSheet(state.selectedSheetIndex, n - 1);
  };

  return (
    <div className="space-y-4">
      <SectionCard title="1. Which Price List Is This For?">
        <p className="text-sm text-[var(--text-3)] mb-3">
          Pick the category this file belongs to. Importing updates that live price list in place — matched products (by code, then name) get
          their cost/price columns refreshed, new products are added, and anything already in the list but missing from this file is left untouched.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button key={c} onClick={() => setCategory(c)}
              className={`chip cursor-pointer text-sm ${state.category === c ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-2)]'}`}>
              {priceListName(c)}
            </button>
          ))}
        </div>
      </SectionCard>

      {state.category && (
      <>
      <SectionCard title="2. Import the File">
        <p className="text-sm text-[var(--text-3)] mb-3">
          Upload as <span className="font-medium">.xlsx</span> or <span className="font-medium">.csv</span> — into the <span className="font-medium">{state.category}</span> price list.
          Multi-sheet workbooks let you pick which sheet to import below.
        </p>
        <div
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); onFile(e.dataTransfer.files?.[0]); }}
          className={`flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${dragOver ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)]'}`}>
          <IconBox width={32} height={32} className="text-[var(--text-4)]" />
          <div>
            <p className="text-sm font-medium text-[var(--text-2)]">Drag a .xlsx or .csv file here, or</p>
            <button className="btn-outline mt-2" disabled={state.uploading} onClick={() => inputRef.current?.click()}>
              {state.uploading ? 'Reading file…' : 'Browse for file'}
            </button>
            <input ref={inputRef} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        </div>
        {state.error && (
          <div className="mt-3 flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
            <span>{state.error}</span>
            <button className="text-xs underline shrink-0" onClick={dismissError}>Dismiss</button>
          </div>
        )}
      </SectionCard>

      {state.sheetsResult && (
        <SectionCard title="3. Choose a Sheet"
          action={<button className="btn-ghost text-xs" onClick={reset}>Start over with a different file</button>}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 mb-3 text-sm">
            <div><p className="text-[var(--text-4)] text-xs">Filename</p><p className="font-medium truncate">{state.filename}</p></div>
            <div><p className="text-[var(--text-4)] text-xs">Format</p><p className="font-medium uppercase">{state.sheetsResult.format}</p></div>
            <div><p className="text-[var(--text-4)] text-xs">Sheets found</p><p className="font-medium">{state.sheetsResult.sheets.length}</p></div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {state.sheetsResult.sheets.map((s) => (
              <button key={s.index} disabled={state.parsingSheet} onClick={() => selectSheet(s.index)}
                className={`chip cursor-pointer text-xs ${state.selectedSheetIndex === s.index && state.parseResult ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-2)]'}`}>
                {s.name}
              </button>
            ))}
          </div>
          {state.parsingSheet && <p className="text-xs text-[var(--text-4)] mt-2">Reading sheet…</p>}
        </SectionCard>
      )}

      {state.parseResult && (
        <SectionCard title="4. Confirm Header Row & Preview">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 mb-3 text-sm">
            <div><p className="text-[var(--text-4)] text-xs">Sheet</p><p className="font-medium truncate">{state.parseResult.sheetName}</p></div>
            <div><p className="text-[var(--text-4)] text-xs">Data Rows</p><p className="font-medium">{state.parseResult.rowCount.toLocaleString('en-IN')}</p></div>
            <div><p className="text-[var(--text-4)] text-xs">Columns</p><p className="font-medium">{state.parseResult.columns.length}</p></div>
            <div><p className="text-[var(--text-4)] text-xs">Total Sheet Rows</p><p className="font-medium">{state.parseResult.totalGridRows.toLocaleString('en-IN')}</p></div>
            <div className="flex items-end gap-1.5">
              <label className="text-xs text-[var(--text-4)] flex-1">Header Row #
                <input className="input w-full mt-0.5" type="number" min={1} value={headerOverride} onChange={(e) => setHeaderOverride(e.target.value)} />
              </label>
              <button className="btn-outline text-xs" onClick={reparseWithHeader}>Re-parse</button>
            </div>
          </div>
          {state.parseResult.warning && (
            <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              <RiskBadge tone="amber" label="Warning" />
              <span>{state.parseResult.warning}</span>
            </div>
          )}
          <p className="text-xs text-[var(--text-4)] mb-2">Preview — first {previewRows.length} of {state.parseResult.rowCount} rows, all original columns shown as-is</p>
          <DataTable
            exportName="pricing-import-preview"
            exportPeriod={asOnLabel()}
            rowKey={(r) => r._i}
            rows={previewRows}
            columns={[
              { key: '_i', header: '#', width: 40 },
              ...(state.parseResult.columns.map((c) => ({ key: c, header: c })) as any),
            ]}
          />
          <div className="mt-4 flex justify-end">
            <button className="btn-primary" onClick={() => { wizard.goToStep('mapping'); onNavigate?.('mapping'); }}>
              Continue to Column Mapping →
            </button>
          </div>
        </SectionCard>
      )}
      </>
      )}
    </div>
  );
}
