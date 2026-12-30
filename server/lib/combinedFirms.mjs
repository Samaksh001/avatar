import { resolveWarehouses } from './warehouseRuntime.mjs';

export function inCombinedScope(firm) {
  if (firm && firm !== '__combined__') return () => true;
  let whs = [];
  try { whs = resolveWarehouses('__combined__') || []; } catch { whs = []; }
  if (!whs.length) return () => true;
  const names = new Set();
  for (const wh of whs) {
    if (wh?.key) names.add(String(wh.key));
    if (wh?.name) names.add(String(wh.name));
  }
  return (rowFirm) => names.has(String(rowFirm || ''));
}
