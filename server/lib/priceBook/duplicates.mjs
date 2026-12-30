import { normName } from '../util.mjs';

const nameKey = (s) => normName(String(s || '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' '));

export function duplicateKey(r) {
  const code = String(r?.code || '').trim().toUpperCase();
  return code ? `${nameKey(r.sheet)}|${code}|${nameKey(r.name)}` : '';
}

export function findDuplicates(products, linkedIds = new Set()) {
  const groups = new Map();
  for (const p of products || []) {
    const k = duplicateKey(p);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  const out = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const ranked = list.slice().sort((a, b) =>
      (linkedIds.has(b.id) ? 1 : 0) - (linkedIds.has(a.id) ? 1 : 0)
      || (Number(b.rlp) > 0 ? 1 : 0) - (Number(a.rlp) > 0 ? 1 : 0)
      || a.id - b.id);
    out.push({
      sheet: list[0].sheet, code: list[0].code, name: list[0].name, keepId: ranked[0].id, dropIds: ranked.slice(1).map((p) => p.id),
      rows: list.map((p) => ({ id: p.id, rlp: p.rlp ?? null, landing: p.landing ?? null, cost: p.cost ?? null, linked: linkedIds.has(p.id) })),
    });
  }
  return out.sort((a, b) => String(a.sheet).localeCompare(String(b.sheet)) || String(a.code).localeCompare(String(b.code)));
}

export function hiddenDuplicateIds(products, linkedIds = new Set()) {
  return new Set(findDuplicates(products, linkedIds).flatMap((d) => d.dropIds));
}

export function flagIncomingDuplicates(rows) {
  const first = new Map();
  return rows.map((r) => {
    const k = duplicateKey(r);
    if (!k) return r;
    if (!first.has(k)) { first.set(k, r); return r; }
    const was = first.get(k);
    return { ...r, issues: [...(r.issues || []), `Same code and name as ${was.source || 'an earlier row'}${Number(was.rlp) > 0 && !(Number(r.rlp) > 0) ? ', which has the RLP' : ''}: one product written twice.`] };
  });
}
