import { normName } from './util.mjs';
import { setFirmNames } from './companyProfileCore.mjs';
import { todayName, todayNorm } from './ledgerIdentity.mjs';
let localWarehouse = null;
let currentWarehouse = null;
let currentCombinedWarehouses = null;
export function configureLocalWarehouse(factory) { localWarehouse = factory; }
export function withScopedWarehouse(warehouse, operation) {
  if (!warehouse || typeof operation !== 'function') throw new Error('A scoped warehouse operation is required');
  if (currentWarehouse) throw new Error('Nested warehouse scopes are not supported');
  currentWarehouse = warehouse;
  try { const result = operation(); if (result && typeof result.then === 'function') throw new Error('Canonical warehouse operations must be synchronous'); return result; } finally { currentWarehouse = null; }
}
export function withScopedCombinedWarehouses(warehouses, operation) {
  if (!Array.isArray(warehouses) || typeof operation !== 'function') throw new Error('Scoped combined warehouses are required');
  if (currentCombinedWarehouses) throw new Error('Nested combined warehouse scopes are not supported');
  currentCombinedWarehouses = warehouses;
  try { const result = operation(); if (result && typeof result.then === 'function') throw new Error('Canonical warehouse operations must be synchronous'); return result; } finally { currentCombinedWarehouses = null; }
}
function loadedBook(firm) {
  try {
    const mine = currentCombinedWarehouses || (currentWarehouse ? [currentWarehouse] : null);
    if (mine) return mine.find((w) => w.key === firm || w.name === firm) || null;
    return (localWarehouse.loadedBook || localWarehouse.getWarehouse)(firm) || null;
  } catch { return null; }
}
export const todayShop = (firm, name) => todayName(loadedBook(firm), name);
export const nameShared = (firm, name) => !!loadedBook(firm)?.ledgerShared?.has(normName(name));
export function shopKey(firm) { const wh = loadedBook(firm); return (name) => todayNorm(wh, name); }
export function isShop(firm, name) { const key = shopKey(firm); const want = key(name); return (other) => normName(other) === normName(name) || key(other) === want; }
export function shopNames(firm, name) {
  const wh = loadedBook(firm);
  return [...new Set([name, todayName(wh, name), ...(wh?.ledgerOldNames?.get(todayNorm(wh, name)) || [])])];
}
export const shopNamesJson = (firm, name) => JSON.stringify(shopNames(firm, name));
export function onePerShop(rows) {
  const m = new Map();
  for (const r of rows) {
    const name = todayShop(r.firm, r.retailer_ledger_name), k = `${r.firm}::${normName(name)}`;
    if (!m.has(k) || name === r.retailer_ledger_name) m.set(k, { ...r, retailer_ledger_name: name });
  }
  return [...m.values()];
}
export function townsByShop(rows) {
  const byFirm = new Map();
  for (const r of rows) (byFirm.get(r.firm) || byFirm.set(r.firm, new Map()).get(r.firm)).set(r.ledger_key, r);
  for (const r of [...rows].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))) {
    const m = byFirm.get(r.firm), k = shopKey(r.firm)(r.ledger_name);
    if (!m.has(k)) m.set(k, r);
  }
  return byFirm;
}
export function sharedShopNames(firm, name) {
  const wh = loadedBook(firm); const key = todayNorm(wh, name);
  return [...(wh?.ledgerShared || [])].filter(([, seen]) => seen.some((x) => normName(x.name) === key)).map(([k]) => k);
}
function requireLocal() { if (!localWarehouse) throw new Error('Local warehouse runtime is not configured'); return localWarehouse; }
export function listCompanies() {
  if (currentCombinedWarehouses) return { ok: true, companies: currentCombinedWarehouses.map((w) => ({ key: w.key, name: w.name, sizeBytes: 0, dbPath: 'durable-object://private' })) };
  return currentWarehouse ? { ok: true, companies: [{ key: currentWarehouse.key, name: currentWarehouse.name, sizeBytes: 0, dbPath: 'durable-object://private' }] } : localCompanies();
}
// Every server page learns the firm list from here.
function localCompanies() { const r = requireLocal().listCompanies(); setFirmNames((r?.companies || []).map((c) => c.name)); return r; }
export function getWarehouse(key) {
  if (currentCombinedWarehouses) { const match = currentCombinedWarehouses.find((w) => w.key === key || w.name === key); if (!match) throw Object.assign(new Error('Company not found'), { status: 400, code: 'UNKNOWN_COMPANY' }); return match; }
  if (currentWarehouse) { if (key !== currentWarehouse.key && key !== currentWarehouse.name) throw Object.assign(new Error('Company not found'), { status: 400, code: 'UNKNOWN_COMPANY' }); return currentWarehouse; }
  return requireLocal().getWarehouse(key);
}
export function resolveWarehouses(firm) {
  if (currentCombinedWarehouses) {
    if (!firm || firm === '__combined__') return currentCombinedWarehouses.some((w) => w.isPeriodView) ? currentCombinedWarehouses.filter((w) => !w.isPeriodView) : currentCombinedWarehouses;
    const match = currentCombinedWarehouses.find((w) => w.key === firm || w.name === firm);
    if (match) return [match];
    throw Object.assign(new Error('Company not found'), { status: 400, code: 'UNKNOWN_COMPANY' });
  }
  if (currentWarehouse) { if (!firm || firm === '__combined__' || firm === currentWarehouse.key || firm === currentWarehouse.name) return [currentWarehouse]; throw Object.assign(new Error('Company not found'), { status: 400, code: 'UNKNOWN_COMPANY' }); }
  return requireLocal().resolveWarehouses(firm);
}
export function tallyLevelRate(args) {
  if (currentCombinedWarehouses || currentWarehouse || !localWarehouse?.levelRate) return undefined;
  return localWarehouse.levelRate(args);
}
export function periodBooks(firm) {
  const current = resolveWarehouses(firm);
  if (currentCombinedWarehouses) {
    const names = new Set(current.map((w) => w.name));
    return [...current, ...currentCombinedWarehouses.filter((w) => w.isPeriodView && names.has(w.periodOf))];
  }
  if (currentWarehouse) return current;
  return requireLocal().addOlderBooks ? requireLocal().addOlderBooks(current) : current;
}