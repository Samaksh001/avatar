import { FIELD_LABELS } from './reports.mjs';

export function badInput(message) {
  const e = new Error(message);
  e.status = 400; e.code = 'BAD_INPUT';
  return e;
}

const OPEN_FROM = '00000000', OPEN_TO = '99999999';
function realDay(s) {
  if (!/^\d{8}$/.test(s)) return false;
  const y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
const plainDay = (s) => `${s.slice(6, 8)}-${s.slice(4, 6)}-${s.slice(0, 4)}`;
function day(value, name, open) {
  const s = String(value ?? '').trim();
  if (s === open) return s;
  if (!realDay(s)) throw badInput(`"${name}" must be a date written YYYYMMDD, for example 20261130 (got "${s.slice(0, 20)}").`);
  return s;
}

export function readRange(query = {}) {
  const hasFrom = query.from != null && String(query.from).trim() !== '';
  const hasTo = query.to != null && String(query.to).trim() !== '';
  if (!hasFrom && !hasTo) return null;
  const from = hasFrom ? day(query.from, 'from', OPEN_FROM) : OPEN_FROM;
  const to = hasTo ? day(query.to, 'to', OPEN_TO) : OPEN_TO;
  if (from > to) throw badInput(`The start date (${plainDay(from)}) is after the end date (${plainDay(to)}). Pick a start date on or before the end date.`);
  return { from, to };
}

export function readFilters(query = {}) {
  const raw = query.filters;
  if (raw == null || String(raw).trim() === '') return [];
  let arr;
  try { arr = JSON.parse(raw); } catch { throw badInput('"filters" must be a JSON list like [{"field":"ledger","values":["..."]}].'); }
  if (!Array.isArray(arr)) throw badInput('"filters" must be a JSON list like [{"field":"ledger","values":["..."]}].');
  return arr.filter((f) => f && f.field && Array.isArray(f.values));
}

const GROUPINGS = new Set([...Object.keys(FIELD_LABELS), 'directStockGroup', 'costCenter', 'costCategory']);
export function readGroupBy(query = {}, fallback = 'ledger') {
  const g = query.groupBy == null || String(query.groupBy).trim() === '' ? fallback : String(query.groupBy).trim();
  if (!GROUPINGS.has(g)) throw badInput(`"groupBy=${g.slice(0, 40)}" is not a grouping this report knows. Use one of: ${[...GROUPINGS].join(', ')}.`);
  return g;
}
