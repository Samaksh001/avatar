import { useCallback, useState } from 'react';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import type { ListSheetsResponse, ParseSheetResponse, TypedImportRow, ValidationResult, MatchedImportRow, MatchCandidate } from '../../types/pricing';

export type WizardStep = 'upload' | 'sheets' | 'mapping' | 'matching' | 'review';

export interface ImportWizardState {
  step: WizardStep;
  category: string;
  base64: string; filename: string; mimeType: string;
  sheetsResult: ListSheetsResponse | null;
  selectedSheetIndex: number;
  parseResult: ParseSheetResponse | null;
  mapping: Record<string, string>;
  mappedRows: TypedImportRow[];
  validation: ValidationResult | null;
  matchedRows: MatchedImportRow[];
  uploading: boolean; parsingSheet: boolean; validating: boolean; matching: boolean; creating: boolean;
  error: string | null;
  importResult: { listId: number; category: string; updatedCount: number; insertedCount: number; totalRows: number } | null;
}

const initial: ImportWizardState = {
  step: 'upload', category: '', base64: '', filename: '', mimeType: '', sheetsResult: null, selectedSheetIndex: 0, parseResult: null,
  mapping: {}, mappedRows: [], validation: null, matchedRows: [],
  uploading: false, parsingSheet: false, validating: false, matching: false, creating: false, error: null, importResult: null,
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = () => reject(reader.error || new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

export function useImportWizard() {
  const [state, setState] = useState<ImportWizardState>(initial);

  const setCategory = useCallback((category: string) => setState((s) => ({ ...s, category })), []);

  const upload = useCallback(async (file: File) => {
    setState((s) => ({ ...s, uploading: true, error: null }));
    try {
      const base64 = await fileToBase64(file);
      const res = await pricingRepo.listImportSheets({ base64, filename: file.name, mimeType: file.type || '' });
      setState((s) => ({
        ...s, uploading: false, base64, filename: file.name, mimeType: file.type || '', sheetsResult: res,
        selectedSheetIndex: 0, step: 'sheets', parseResult: null, mapping: {}, mappedRows: [], validation: null,
        matchedRows: [], importResult: null,
      }));
    } catch (e: any) {
      setState((s) => ({ ...s, uploading: false, error: e.message || String(e) }));
    }
  }, []);

  const selectSheet = useCallback(async (sheetIndex: number, headerRowIndex?: number) => {
    setState((s) => ({ ...s, parsingSheet: true, error: null, selectedSheetIndex: sheetIndex }));
    try {
      const { base64, filename, mimeType } = state;
      const res = await pricingRepo.parseImportSheet({ base64, filename, mimeType, sheetIndex, headerRowIndex });
      setState((s) => ({ ...s, parsingSheet: false, parseResult: res, mapping: { ...res.suggestedMapping }, step: 'mapping' }));
    } catch (e: any) {
      setState((s) => ({ ...s, parsingSheet: false, error: e.message || String(e) }));
    }
  }, [state]);

  const setMapping = useCallback((column: string, field: string) => {
    setState((s) => ({ ...s, mapping: { ...s.mapping, [column]: field } }));
  }, []);

  const runValidation = useCallback(async () => {
    setState((s) => ({ ...s, validating: true, error: null }));
    try {
      const { parseResult, mapping } = state;
      if (!parseResult) throw new Error('Select a sheet first.');
      const res = await pricingRepo.columnMap({ columns: parseResult.columns, rows: parseResult.rows, mapping });
      setState((s) => ({ ...s, validating: false, mappedRows: res.rows, validation: res.validation, step: 'matching', matchedRows: [] }));
    } catch (e: any) {
      setState((s) => ({ ...s, validating: false, error: e.message || String(e) }));
    }
  }, [state]);

  const runMatching = useCallback(async (firm: string, includeErrorRows: boolean) => {
    setState((s) => ({ ...s, matching: true, error: null }));
    try {
      const { mappedRows, validation, category } = state;
      const errorRowIdx = new Set((validation?.issues || []).filter((i) => i.severity === 'error').map((i) => i.rowIndex));
      const rows = includeErrorRows ? mappedRows : mappedRows.filter((_, i) => !errorRowIdx.has(i));
      const matched = await pricingRepo.runMatching({ rows, firm, category: category || undefined });
      setState((s) => ({ ...s, matching: false, matchedRows: matched, step: 'review' }));
    } catch (e: any) {
      setState((s) => ({ ...s, matching: false, error: e.message || String(e) }));
    }
  }, [state]);

  const setManualMatch = useCallback((index: number, candidate: MatchCandidate) => {
    setState((s) => {
      const rows = [...s.matchedRows];
      const row = rows[index];
      if (!row) return s;
      rows[index] = {
        ...row, matchedItemKey: candidate.itemKey, matchedTallyName: candidate.tallyName, matchedFirm: candidate.firm,
        matchMethod: 'manual', matchConfidence: 'High', matchedClassification: candidate.classification,
      };
      return { ...s, matchedRows: rows };
    });
  }, []);

  const clearMatch = useCallback((index: number) => {
    setState((s) => {
      const rows = [...s.matchedRows];
      const row = rows[index];
      if (!row) return s;
      rows[index] = { ...row, matchedItemKey: null, matchedTallyName: null, matchedFirm: null, matchMethod: 'unmatched', matchConfidence: 'None', matchedClassification: null };
      return { ...s, matchedRows: rows };
    });
  }, []);

  const importIntoList = useCallback(async (firm: string, meta: { importedBy?: string } = {}) => {
    setState((s) => ({ ...s, creating: true, error: null }));
    try {
      const { matchedRows, parseResult, category } = state;
      if (!category) throw new Error('Pick which price list (LED / Wire & Pipe / Accessories / Appliances) this file belongs to first.');
      if (matchedRows.length === 0) throw new Error('No matched rows to save — run matching first.');
      const res = await pricingRepo.importIntoPriceList({
        firm, category, importedBy: meta.importedBy,
        sourceFilename: parseResult ? `${parseResult.filename} — ${parseResult.sheetName}` : undefined, rows: matchedRows,
      });
      if (!res.ok || res.listId == null) throw new Error(res.error || 'Could not import into the price list.');
      const importResult = { listId: res.listId, category: res.category || category, updatedCount: res.updatedCount || 0, insertedCount: res.insertedCount || 0, totalRows: res.totalRows || 0 };
      setState((s) => ({ ...s, creating: false, importResult }));
      return importResult;
    } catch (e: any) {
      setState((s) => ({ ...s, creating: false, error: e.message || String(e) }));
      return null;
    }
  }, [state]);

  const goToStep = useCallback((step: WizardStep) => setState((s) => ({ ...s, step })), []);
  const reset = useCallback(() => setState(initial), []);
  const dismissError = useCallback(() => setState((s) => ({ ...s, error: null })), []);

  return { state, setCategory, upload, selectSheet, setMapping, runValidation, runMatching, setManualMatch, clearMatch, importIntoList, goToStep, reset, dismissError };
}
export type ImportWizard = ReturnType<typeof useImportWizard>;
