import { openMetaDb } from './metaDbRuntime.mjs';

const clean = (value, max) => String(value ?? '').trim().slice(0, max);

export function notFoundShops({ days = 30, query = '' } = {}) {
  const span = Math.min(365, Math.max(1, Number(days) || 30));
  const since = new Date(Date.now() - span * 86400_000).toISOString();
  const q = clean(query, 80).toLowerCase();
  let rows = [];
  try {
    rows = openMetaDb().prepare(`SELECT query, account_id, max(at) last FROM retailer_searches
      WHERE at >= ? AND results = 0 ${q ? 'AND query = ?' : ''}
      GROUP BY query, account_id ORDER BY last DESC LIMIT 5000`).all(...(q ? [since, q] : [since]));
  } catch (e) {
    if (/no such table/i.test(String(e?.message || e))) return { ok: true, byQuery: {} };
    throw e;
  }
  const byQuery = {};
  for (const r of rows) (byQuery[r.query] ||= []).push({ accountId: Number(r.account_id), last: r.last });
  return { ok: true, byQuery };
}
