import { normName, round2 } from './util.mjs';
import { todayNorm } from './ledgerIdentity.mjs';

const CHEAP_RATE = 1, REAL_MONEY = 10, TOKEN_SHARE = 0.2;
function usualRate(lines) {
  const real = lines.filter((l) => l.each > CHEAP_RATE || l.value >= REAL_MONEY).map((l) => l.each).sort((a, b) => a - b);
  return real.length ? real[Math.floor(real.length / 2)] : null; 
}

const unitKey = (u) => String(u || '').toLowerCase().replace(/[^a-z]/g, '');
const otherUnit = (it) => !!it.lineUnit && !!it.unit && unitKey(it.lineUnit) !== unitKey(it.unit);

const indexes = new WeakMap();

const newer = (it, prev) => !prev || String(it.date) > prev.date || (String(it.date) === prev.date && String(it.voucherNo || '') > prev.no);

function indexOf(wh) {
  let idx = indexes.get(wh);
  if (idx) return idx;
  const byParty = new Map(); const byItem = new Map();
  const linesOf = new Map();
  for (const it of wh?.items || []) {
    if (it.cls !== 'SALES') continue;
    const qty = Math.abs(Number(it.qty) || 0);
    const value = Math.abs(Number(it.mag) || 0);
    if (!(qty > 0) || !(value > 0)) continue;
    if (otherUnit(it)) continue;
    const key = normName(it.name);
    if (!linesOf.has(key)) linesOf.set(key, []);
    linesOf.get(key).push({ it, value, each: value / qty });
  }
  for (const [key, lines] of linesOf) {
    const usual = usualRate(lines);
    if (usual == null) continue;
    for (const { it, each } of lines) {
      if (each < TOKEN_SHARE * usual) continue;
      const entry = { rate: round2(each), date: String(it.date), no: String(it.voucherNo || ''), party: it.party || '', item: it.name };
      const party = normName(it.party);
      if (!byParty.has(party)) byParty.set(party, new Map());
      const items = byParty.get(party);
      if (newer(it, items.get(key))) items.set(key, entry);
      if (newer(it, byItem.get(key))) byItem.set(key, entry);
    }
  }
  idx = { byParty, byItem };
  indexes.set(wh, idx);
  return idx;
}

export function lastBilledRate(wh, ledger, itemName) {
  if (!wh || !ledger || !itemName) return null;
  return indexOf(wh).byParty.get(todayNorm(wh, ledger))?.get(normName(itemName)) || null;
}

export function itemsBilledTo(wh, ledger) {
  if (!wh || !ledger) return [];
  return [...(indexOf(wh).byParty.get(todayNorm(wh, ledger))?.values() || [])].map((e) => e.item);
}

export function lastBilledRateAny(wh, itemName) {
  if (!wh || !itemName) return null;
  return indexOf(wh).byItem.get(normName(itemName)) || null;
}
