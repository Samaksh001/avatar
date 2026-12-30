let localFirmDbs = null;
let scopedFirmDbs = null;
export function configureLocalFirmDbs(factory) { localFirmDbs = factory; }
export function withScopedFirmDbs(rows, operation) {
  if (!Array.isArray(rows) || !rows.length || typeof operation !== 'function') throw new Error('A scoped source database operation is required');
  if (scopedFirmDbs) throw new Error('Nested source database scopes are not supported');
  scopedFirmDbs = rows;
  try { const result = operation(); if (result && typeof result.then === 'function') throw new Error('Canonical source database operations must be synchronous'); return result; } finally { scopedFirmDbs = null; }
}
export function listFirmDbs(firm) {
  if (scopedFirmDbs) { const selected = (!firm || firm === '__combined__') ? scopedFirmDbs : scopedFirmDbs.filter((row) => row.key === firm || row.firm === firm); if (!selected.length) throw new Error('Company not found'); return selected; }
  if (!localFirmDbs) throw new Error('Local source database runtime is not configured');
  return localFirmDbs(firm);
}