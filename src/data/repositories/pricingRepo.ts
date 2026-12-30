import { getToken } from './iamRepo';
import type {
  PricingOverview, ListSheetsResponse, ParseSheetResponse, ColumnMapResponse, MatchedImportRow, PricingVersion,
  WorkbookResponse, CostsResponse, ProfitabilityResponse, ProfitabilityAllResponse, SimulateResponse, SimulateOverrides,
  SuggestionsResponse, ApprovalResponse, CompetitorRow, CompetitorComparisonResponse,
  DiagnosticsResponse, AuditLogRow, LockedRowSummary, VersionCompareRow, HelpResponse, RowEdit,
  TypedImportRow, ReviewDecision, MatchCandidate, WorkbookColumn, PriceListSummary, CoverageGapsResponse,
} from '../../types/pricing';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  return { ...(extra || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() };
}

const BASE = '/api/pricing';

async function get<T>(path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const res = await fetch(`${BASE}${path}${qs ? '?' + qs : ''}`, { headers: authHeaders() });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}
async function post<T>(path: string, body: any): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body) });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

interface Base { firm: string }
interface VersionScoped extends Base { versionId?: number }

export const pricingRepo = {
  firms: () => get<{ key: string; name: string }[]>('/firms'),
  overview: (p: Base) => get<PricingOverview>('/overview', p),
  help: () => get<HelpResponse>('/help'),

  listImportSheets: (payload: { base64: string; filename: string; mimeType: string }) => post<ListSheetsResponse>('/import/sheets', payload),
  parseImportSheet: (payload: { base64: string; filename: string; mimeType: string; sheetIndex: number; headerRowIndex?: number }) => post<ParseSheetResponse>('/import/sheet', payload),
  columnMap: (payload: { columns: string[]; rows: string[][]; mapping: Record<string, string> }) => post<ColumnMapResponse>('/column-map', payload),
  runMatching: (payload: { rows: TypedImportRow[]; firm: string; category?: string }) => post<MatchedImportRow[]>('/matching', payload),
  matchCandidates: (p: Base & { search?: string }) => get<(MatchCandidate & { category: string | null })[]>('/matching/candidates', p),
  saveManualMatch: (payload: { rowId?: number; firm: string; productCode?: string; importedName: string; matchedItemKey: string; matchedTallyName: string; updatedBy?: string }) =>
    post<{ ok: boolean; error?: string }>('/matching/save', payload),
  coverageGaps: (firm: string) => get<CoverageGapsResponse>('/coverage-gaps', { firm }),

  priceLists: (firm: string) => get<PriceListSummary[]>('/price-lists', { firm }),
  priceList: (p: Base & { category: string }) => get<WorkbookResponse>('/price-list', p),
  importIntoPriceList: (payload: { firm: string; category: string; rows: MatchedImportRow[]; sourceFilename?: string; importedBy?: string }) =>
    post<{ ok: boolean; listId?: number; updatedCount?: number; insertedCount?: number; totalRows?: number; category?: string; error?: string }>('/price-list/import', payload),
  profitabilityAll: (firm: string) => get<ProfitabilityAllResponse>('/profitability-all', { firm }),

  versions: (firm: string) => get<PricingVersion[]>('/versions', { firm }),
  versionDetail: (id: number) => get<{ version: PricingVersion; rows: any[] }>('/versions/detail', { id }),
  createVersion: (payload: { firm: string; importedBy?: string; effectiveDate?: string; sourceFilename?: string; changeSummary?: string; rows: MatchedImportRow[]; skippedRowCount?: number }) =>
    post<{ ok: boolean; versionId?: number; versionNumber?: number; error?: string }>('/versions', payload),
  activateVersion: (id: number) => post<{ ok: boolean; error?: string }>('/versions/activate', { id }),
  archiveVersion: (id: number) => post<{ ok: boolean }>('/versions/archive', { id }),
  duplicateVersion: (id: number, importedBy?: string) => post<{ ok: boolean; versionId?: number; versionNumber?: number }>('/versions/duplicate', { id, importedBy }),
  compareVersions: (oldId: number, newId: number) => get<VersionCompareRow[]>('/versions/compare', { oldId, newId }),

  workbook: (p: VersionScoped & { from?: string; to?: string }) => get<WorkbookResponse>('/workbook', p),
  saveWorkbook: (edits: RowEdit[], changedBy?: string) => post<{ ok: boolean; count?: number; error?: string }>('/workbook/save', { edits, changedBy }),
  lockRow: (rowId: number, lockedCost: number | null, changedBy?: string) => post<{ ok: boolean; error?: string }>('/rows/lock', { rowId, lockedCost, changedBy }),
  unlockRow: (rowId: number, changedBy?: string) => post<{ ok: boolean }>('/rows/unlock', { rowId, changedBy }),
  locks: (versionId: number) => get<LockedRowSummary[]>('/locks', { versionId }),
  auditLog: (p: { versionId?: number; rowId?: number }) => get<AuditLogRow[]>('/audit-log', p),

  workbookColumns: (versionId: number) => get<WorkbookColumn[]>('/workbook/columns', { versionId }),
  addColumn: (versionId: number, label: string, dataType?: 'text' | 'number') => post<{ ok: boolean; colKey?: string; error?: string }>('/workbook/columns/add', { versionId, label, dataType }),
  renameColumn: (versionId: number, colKey: string, label: string) => post<{ ok: boolean }>('/workbook/columns/rename', { versionId, colKey, label }),
  deleteColumn: (versionId: number, colKey: string) => post<{ ok: boolean }>('/workbook/columns/delete', { versionId, colKey }),
  reorderColumns: (versionId: number, orderedColKeys: string[]) => post<{ ok: boolean }>('/workbook/columns/reorder', { versionId, orderedColKeys }),

  addRow: (versionId: number, fields?: { productCode?: string; importedName?: string }) => post<{ ok: boolean; rowId?: number; error?: string }>('/workbook/rows/add', { versionId, fields }),
  deleteRow: (rowId: number) => post<{ ok: boolean; error?: string }>('/workbook/rows/delete', { rowId }),
  duplicateRow: (rowId: number) => post<{ ok: boolean; rowId?: number; error?: string }>('/workbook/rows/duplicate', { rowId }),

  bulkApply: (rowIds: number[], patch: Record<string, any>, changedBy?: string) => post<{ ok: boolean; count?: number }>('/workbook/bulk-apply', { rowIds, patch, changedBy }),

  costs: (p: VersionScoped) => get<CostsResponse>('/costs', p),
  updateCostSettings: (rowId: number, patch: Record<string, any>, changedBy?: string) => post<{ ok: boolean; error?: string }>('/cost-settings', { rowId, patch, changedBy }),
  margins: (p: VersionScoped) => get<WorkbookResponse>('/margins', p),
  profitability: (p: VersionScoped & { from?: string; to?: string }) => get<ProfitabilityResponse>('/profitability', p),

  simulate: (rowId: number, overrides: SimulateOverrides) => post<SimulateResponse>('/simulate', { rowId, overrides }),

  suggestions: (p: VersionScoped) => get<SuggestionsResponse>('/suggestions', p),
  createSuggestion: (payload: { versionId: number; rowId: number; note?: string; decidedBy?: string }) => post<{ ok: boolean; error?: string }>('/suggestions', payload),
  approvalQueue: (p: VersionScoped & { status?: ReviewDecision }) => get<ApprovalResponse>('/approval', p),
  decide: (payload: { versionId: number; rowId: number; decision: ReviewDecision; note?: string; decidedBy?: string }) => post<{ ok: boolean; error?: string }>('/approval', payload),

  competitors: (p: { itemKey?: string; firm?: string }) => get<CompetitorRow[]>('/competitors', p),
  addCompetitor: (payload: { itemKey: string; firm: string; competitorBrand?: string; competitorProduct?: string; competitorPrice: number; source?: string; market?: string; note?: string }) =>
    post<{ ok: boolean; error?: string }>('/competitors', payload),
  deleteCompetitor: (id: number) => post<{ ok: boolean }>('/competitors/delete', { id }),
  competitorComparison: (p: VersionScoped) => get<CompetitorComparisonResponse>('/competitors/comparison', p),

  diagnostics: (p: VersionScoped) => get<DiagnosticsResponse>('/diagnostics', p),
};
