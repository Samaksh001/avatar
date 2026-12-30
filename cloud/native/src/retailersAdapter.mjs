import * as Retailer from '../../../server/lib/retailer360.mjs';
import * as Perm from '../../../server/lib/permissions.mjs';
import * as Assignment from '../../../server/lib/retailerAssignment.mjs';
import * as BulkFormula from '../../../server/lib/bulkFormulaEditor.mjs';
import * as FormulaImportExport from '../../../server/lib/formulaImportCore.mjs';
import * as Iam from '../../../server/lib/iamDirectory.mjs';
import { decodeRetailerId } from '../../../server/lib/retailer360FactsCore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { withScopedFirmDbs } from '../../../server/lib/sourceDbRuntime.mjs';
import { actorHasAnyCapability, resolveLegacyActor } from './legacyPermissionBridge.mjs';

const pureScope = (database, run) => withScopedMetaDb(database, run);

export const isFormulaExportReportPath = (pathname) => /^\/api\/retailers\/formula-export\/[^/]+$/.test(pathname);
export const isFormulaExportTemplateReportPath = (pathname) => /^\/api\/retailers\/formula-export\/[^/]+\/template$/.test(pathname);

export function queryFormulaExportReportSync({ database, warehouse, url, actor }) {
  if (!isFormulaExportReportPath(url.pathname)) return undefined;
  const field = url.pathname.match(/^\/api\/retailers\/formula-export\/([^/]+)$/)[1];
  return pureScope(database, () => {
    if (!actorHasAnyCapability(actor, ['viewFormulaCalculationDetails', 'manageCreditControl'])) return { ok: false, error: 'Not permitted', status: 403 };
    return withScopedWarehouse(warehouse, () => {
      const result = FormulaImportExport.buildExportRows({ field, firm: url.searchParams.get('firm') });
      if (!result.ok) return { ok: false, error: result.error, status: 422 };
      const filenameBase = `${result.label.replace(/\s+/g, '-')}-export-${new Date().toISOString().slice(0, 10)}`;
      if (url.searchParams.get('format') === 'csv') return { ok: true, format: 'csv', text: FormulaImportExport.toCsv(result.rows), filename: `${filenameBase}.csv` };
      return { ok: true, format: 'xlsx', field, rows: result.rows, label: result.label, filename: `${filenameBase}.xlsx` };
    });
  });
}

export const isFormulaHistoryExportReportPath = (pathname) => pathname === '/api/retailers/formula-history/export';
export function queryFormulaHistoryExportReportSync({ database, url, actor }) {
  if (!isFormulaHistoryExportReportPath(url.pathname)) return undefined;
  return pureScope(database, () => {
    if (!actorHasAnyCapability(actor, ['viewFormulaCalculationDetails', 'manageCreditControl'])) return { ok: false, error: 'Not permitted', status: 403 };
    const result = Retailer.listFormulaHistory({
      firm: url.searchParams.get('firm'), ledgerName: url.searchParams.get('ledgerName'), field: url.searchParams.get('field'),
      dateFrom: url.searchParams.get('dateFrom'), dateTo: url.searchParams.get('dateTo'), limit: url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : 5000,
    });
    if (url.searchParams.get('format') === 'xlsx') return { ok: true, format: 'xlsx', rows: result.rows, filename: 'formula-history.xlsx' };
    return { ok: true, format: 'csv', text: FormulaImportExport.historyToCsv(result.rows), filename: 'formula-history.csv' };
  });
}
const range = (url) => { const from = url.searchParams.get('from'); const to = url.searchParams.get('to'); return (!from && !to) ? null : { from: from || '00000000', to: to || '99999999' }; };
const decodeRetailerIds = (ids) => (ids || []).map((id) => decodeRetailerId(id)).filter(Boolean);

const READ_CAPS = {
  '/api/retailers/formula-history': ['viewFormulaCalculationDetails', 'manageCreditControl'],
  '/api/retailers/formula-snapshots': ['viewFormulaCalculationDetails', 'manageCreditControl'],
  '/api/retailers/formula-snapshots/as-of': ['viewFormulaCalculationDetails', 'manageCreditControl'],
  '/api/retailers/score-weights': ['manageCreditControl'],
  '/api/retailers/bulk-formula/batches': ['viewFormulaCalculationDetails', 'manageCreditControl'],
  '/api/retailers/formula-import-export/log': ['viewFormulaCalculationDetails', 'manageCreditControl'],
};
export const IDENTITY_OWNED_RETAILERS_READ_PATHS = new Set(['/api/retailers/score-weights/history']);
const WRITE_CAPS = {
  '/api/retailers/score-weights/preview': ['viewFormulaCalculationDetails', 'manageCreditControl'],
  '/api/retailers/bulk-formula/preview': ['applyBulkOverride', 'manageCreditControl'],
  '/api/retailers/formula-recalculate': ['publishFormulas', 'manageCreditControl'],
  '/api/retailers/score-override/bulk': ['applyBulkOverride', 'manageCreditControl'],
  '/api/retailers/bulk-formula/apply': ['applyBulkOverride', 'manageCreditControl'],
  '/api/retailers/score-weights': ['publishFormulas', 'manageCreditControl'],
  '/api/retailers/score-weights/rollback': ['rollbackFormulaVersions', 'manageCreditControl'],
};
export const IDENTITY_OWNED_RETAILERS_WRITE_PATHS = new Set(['/api/retailers/score-weights', '/api/retailers/score-weights/rollback']);
const RESERVED_RETAILER_PATHS = new Set([
  'overview', 'celebrations', 'score-weights', 'formula-history', 'formula-snapshots',
]);

export const isRetailersReadPath = (pathname) => {
  if (Object.hasOwn(READ_CAPS, pathname)) return true;
  const idMatch = pathname.match(/^\/api\/retailers\/([^/]+)$/);
  if (idMatch && !RESERVED_RETAILER_PATHS.has(idMatch[1])) return true;
  return /^\/api\/retailers\/[^/]+\/score-override$/.test(pathname);
};
export const isRetailersWritePath = (pathname) =>
  Object.hasOwn(WRITE_CAPS, pathname)
  || /^\/api\/retailers\/[^/]+\/profile$/.test(pathname)
  || /^\/api\/retailers\/[^/]+\/notes$/.test(pathname)
  || /^\/api\/retailers\/[^/]+\/tags$/.test(pathname)
  || /^\/api\/retailers\/[^/]+\/tags\/delete$/.test(pathname)
  || /^\/api\/retailers\/[^/]+\/score-override$/.test(pathname)
  || /^\/api\/retailers\/[^/]+\/score-override\/clear$/.test(pathname)
  || /^\/api\/retailers\/bulk-formula\/rollback\/[^/]+$/.test(pathname)
  || /^\/api\/retailers\/formula-import\/[^/]+\/apply$/.test(pathname)
  || /^\/api\/retailers\/formula-import\/[^/]+\/validate$/.test(pathname);

export function queryRetailersRead({ database, warehouse, url, actor }) {
  if (!isRetailersReadPath(url.pathname)) return undefined;
  return pureScope(database, () => {
    if (Object.hasOwn(READ_CAPS, url.pathname) && !actorHasAnyCapability(actor, READ_CAPS[url.pathname])) throw new Error('Not permitted');
    if (url.pathname === '/api/retailers/formula-history') return Retailer.listFormulaHistory({ firm: url.searchParams.get('firm'), ledgerName: url.searchParams.get('ledgerName'), field: url.searchParams.get('field'), dateFrom: url.searchParams.get('dateFrom'), dateTo: url.searchParams.get('dateTo'), limit: url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined });
    if (url.pathname === '/api/retailers/formula-snapshots') return Retailer.listFormulaSnapshots({ firm: url.searchParams.get('firm'), ledgerName: url.searchParams.get('ledgerName'), field: url.searchParams.get('field'), dateFrom: url.searchParams.get('dateFrom'), dateTo: url.searchParams.get('dateTo'), limit: url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined });
    if (url.pathname === '/api/retailers/formula-snapshots/as-of') {
      const firm = url.searchParams.get('firm'), ledgerName = url.searchParams.get('ledgerName'), field = url.searchParams.get('field'), asOf = url.searchParams.get('asOf');
      if (!firm || !ledgerName || !field || !asOf) return { ok: false, error: 'firm, ledgerName, field, and asOf are all required.' };
      return Retailer.getFormulaSnapshotAsOf({ firm, ledgerName, field, asOf });
    }
    if (url.pathname === '/api/retailers/score-weights') return Retailer.getScoreWeights();
    if (url.pathname === '/api/retailers/bulk-formula/batches') return { ok: true, batches: BulkFormula.listBatches(url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined), fields: BulkFormula.BULK_FIELDS, operations: BulkFormula.BULK_OPERATIONS };
    if (url.pathname === '/api/retailers/formula-import-export/log') return { ok: true, rows: FormulaImportExport.listImportExportLog(url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined) };
    const scoreOverrideMatch = url.pathname.match(/^\/api\/retailers\/([^/]+)\/score-override$/);
    if (scoreOverrideMatch) { if (!actorHasAnyCapability(actor, ['viewFormulaScores', 'manageCreditControl'])) throw new Error('Not permitted'); return Retailer.getScoreOverride(scoreOverrideMatch[1]); }
    const id = url.pathname.split('/').at(-1);
    return withScopedWarehouse(warehouse, () => withScopedFirmDbs([{ key: warehouse.key, firm: warehouse.name, db: database }], () => {
      const detail = Retailer.getRetailer({ id, range: range(url) });
      const legacy = resolveLegacyActor(actor);
      if (legacy && detail.ok) {
        const visibleIds = Perm.visibleSalesmanUserIds(legacy);
        if (visibleIds !== null) { const [scoped] = Assignment.filterRowsBySalesmanScope([detail.retailer], visibleIds); if (!scoped) return { ok: false, error: 'Not permitted to view this retailer' }; }
      }
      return detail;
    }));
  });
}

export function queryRetailersWrite({ database, warehouse, pathname, body, actor }) {
  if (!isRetailersWritePath(pathname)) return undefined;
  if (IDENTITY_OWNED_RETAILERS_WRITE_PATHS.has(pathname)) {
    throw new Error(`${pathname} must be handled by hotStore.mjs's identity-DO bridge, not queryRetailersWrite`);
  }
  return pureScope(database, () => {
    const legacy = resolveLegacyActor(actor);
    const author = legacy?.name || String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
    const auditActor = { userId: legacy?.id, userName: author, role: legacy?.role };
    if (Object.hasOwn(WRITE_CAPS, pathname) && !actorHasAnyCapability(actor, WRITE_CAPS[pathname])) throw new Error('Not permitted');
    if (pathname === '/api/retailers/score-weights/preview') return withScopedWarehouse(warehouse, () => Retailer.previewScoreWeights({ firm: body?.firm, weights: body?.weights || {}, limit: body?.limit }));
    if (pathname === '/api/retailers/bulk-formula/preview') return withScopedWarehouse(warehouse, () => BulkFormula.previewBulkAdjustment({ items: decodeRetailerIds(body?.ids), field: body?.field, operation: body?.operation, amount: body?.amount }));
    if (pathname === '/api/retailers/score-override/bulk') return Retailer.bulkSetScoreOverride(body?.ids || [], body?.patch || {}, author);
    if (pathname === '/api/retailers/bulk-formula/apply') {
      return withScopedWarehouse(warehouse, () => {
        const result = BulkFormula.applyBulkAdjustment({ items: decodeRetailerIds(body?.ids), field: body?.field, operation: body?.operation, amount: body?.amount, note: body?.note, author });
        if (result.ok) Iam.audit({ ...auditActor, module: 'Formula Bulk Editor', action: `Bulk ${body?.operation} on ${body?.field}`, entityType: 'score_override_batch', entityId: result.batchId, after: { field: result.field, operation: result.operation, count: result.count } });
        return result;
      });
    }
    const profileMatch = pathname.match(/^\/api\/retailers\/([^/]+)\/profile$/);
    if (profileMatch) return Retailer.updateProfile(profileMatch[1], body || {});
    const notesMatch = pathname.match(/^\/api\/retailers\/([^/]+)\/notes$/);
    if (notesMatch) return Retailer.addNote(notesMatch[1], body?.note, author);
    const tagsMatch = pathname.match(/^\/api\/retailers\/([^/]+)\/tags$/);
    if (tagsMatch) return Retailer.addTag(tagsMatch[1], body?.tag);
    const tagsDeleteMatch = pathname.match(/^\/api\/retailers\/([^/]+)\/tags\/delete$/);
    if (tagsDeleteMatch) return Retailer.removeTag(tagsDeleteMatch[1], body?.tag);
    const scoreOverrideClearMatch = pathname.match(/^\/api\/retailers\/([^/]+)\/score-override\/clear$/);
    if (scoreOverrideClearMatch) {
      if (!actorHasAnyCapability(actor, ['applyIndividualOverride', 'manageCreditControl'])) throw new Error('Not permitted');
      return Retailer.clearScoreOverride(scoreOverrideClearMatch[1], body?.fields, author);
    }
    const scoreOverrideMatch = pathname.match(/^\/api\/retailers\/([^/]+)\/score-override$/);
    if (scoreOverrideMatch) {
      if (!actorHasAnyCapability(actor, ['applyIndividualOverride', 'manageCreditControl'])) throw new Error('Not permitted');
      return Retailer.setScoreOverride(scoreOverrideMatch[1], body || {}, author);
    }
    const bulkFormulaRollbackMatch = pathname.match(/^\/api\/retailers\/bulk-formula\/rollback\/([^/]+)$/);
    if (bulkFormulaRollbackMatch) {
      if (!actorHasAnyCapability(actor, ['rollbackFormulaVersions', 'manageCreditControl'])) throw new Error('Not permitted');
      return withScopedWarehouse(warehouse, () => {
        const result = BulkFormula.rollbackBatch(bulkFormulaRollbackMatch[1], author);
        if (result.ok) Iam.audit({ ...auditActor, module: 'Formula Bulk Editor', action: 'Rollback bulk batch', entityType: 'score_override_batch', entityId: bulkFormulaRollbackMatch[1], after: { count: result.count } });
        return result;
      });
    }
    const formulaImportApplyMatch = pathname.match(/^\/api\/retailers\/formula-import\/([^/]+)\/apply$/);
    if (formulaImportApplyMatch) {
      if (!actorHasAnyCapability(actor, ['applyBulkOverride', 'manageCreditControl'])) throw new Error('Not permitted');
      return withScopedWarehouse(warehouse, () => {
        const revalidated = FormulaImportExport.validateImportRows({ field: formulaImportApplyMatch[1], rawRows: body?.rows || [] });
        if (!revalidated.ok) return revalidated;
        const result = FormulaImportExport.applyImportBatch({ field: formulaImportApplyMatch[1], validatedRows: revalidated.rows, author });
        if (result.ok) Iam.audit({ ...auditActor, module: 'Formula Import', action: `Import applied for ${formulaImportApplyMatch[1]}`, entityType: 'score_override_batch', entityId: result.batchId, after: { field: result.field, count: result.count } });
        return result;
      });
    }
    const formulaImportValidateMatch = pathname.match(/^\/api\/retailers\/formula-import\/([^/]+)\/validate$/);
    if (formulaImportValidateMatch) {
      if (!actorHasAnyCapability(actor, ['applyBulkOverride', 'manageCreditControl'])) throw new Error('Not permitted');
      return withScopedWarehouse(warehouse, () => FormulaImportExport.validateImportRows({ field: formulaImportValidateMatch[1], rawRows: body?.rows || [] }));
    }
    return withScopedWarehouse(warehouse, () => {
      const result = Retailer.snapshotAllFormulaValues({ firm: body?.firm, trigger: 'manual_recalculate', author, reason: body?.reason || 'Manual recalculate' });
      if (result.ok) Iam.audit({ ...auditActor, module: 'Formula History', action: 'Manual recalculate & snapshot', after: { firm: body?.firm, retailerCount: result.retailerCount } });
      return result;
    });
  });
}
