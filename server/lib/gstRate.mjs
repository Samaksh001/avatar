
export const ASSUMED_GST_RATE = 18;
export const GST_SLABS = [5, 12, 18, 28];
export const ASSUMED_NOTE = 'GST rate assumed 18%: Tally has no rate for this item';

const r2 = (n) => Math.round(n * 100) / 100;
const isSlab = (n) => GST_SLABS.includes(n);

export function tallyColumnRate(v) {
  const n = Number(v);
  if (!(n > 0)) return null;
  if (isSlab(r2(n * 2))) return r2(n * 2);
  if (isSlab(n)) return n;
  return null;
}

export function snapToSlab(pct) {
  if (!(pct > 0)) return null;
  let best = null;
  for (const s of GST_SLABS) if (Math.abs(pct - s) <= 1 && (best == null || Math.abs(pct - s) < Math.abs(pct - best))) best = s;
  return best;
}

export function billGstRates(lines, taxOf, itemsOf, known = new Map(), keep = 12) {
  const byVoucher = new Map();
  for (const l of lines) { if (!byVoucher.has(l.voucherId)) byVoucher.set(l.voucherId, []); byVoucher.get(l.voucherId).push(l); }
  const votes = (pass) => {
    const seen = new Map();
    const vote = (l, slab) => { if (!seen.has(l.name)) seen.set(l.name, []); seen.get(l.name).push({ date: String(l.date || ''), slab }); };
    for (const [vid, ls] of byVoucher) {
      const base = itemsOf(vid); const tax = taxOf(vid);
      if (!(base > 0) || !(tax > 0)) continue;
      const names = new Set(ls.map((l) => l.name));
      if (pass === 1 || pass === 3) {
        if (pass === 1 && names.size !== 1) continue;
        const slab = snapToSlab((tax / base) * 100);
        if (slab != null) for (const l of ls) vote(l, slab);
        continue;
      }
      if (names.size < 2) continue;
      let knownTax = 0; let rest = 0; const unknown = [];
      for (const l of ls) { const r = known.get(l.name); if (r != null) knownTax += (Number(l.value) || 0) * r / 100; else { rest += Number(l.value) || 0; unknown.push(l); } }
      if (!unknown.length || !(rest > 0)) continue;
      const scale = base / ls.reduce((a, l) => a + (Number(l.value) || 0), 0);
      if (!(scale > 0.97 && scale < 1.03)) continue;
      const slab = snapToSlab(((tax - knownTax * scale) / (rest * scale)) * 100);
      if (slab != null) for (const l of unknown) vote(l, slab);
    }
    return seen;
  };
  const decide = (seen) => {
    const out = new Map();
    for (const [name, list] of seen) {
      list.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      const count = new Map();
      for (const x of list.slice(0, keep)) count.set(x.slab, (count.get(x.slab) || 0) + 1);
      let best = null; let n = 0;
      for (const [slab, c] of count) if (c > n) { best = slab; n = c; }
      out.set(name, { rate: best, bills: n });
    }
    return out;
  };
  const first = decide(votes(1));
  const out = new Map(first);
  for (const [name, x] of first) if (!known.has(name)) known.set(name, x.rate);
  for (let round = 0; round < 6; round++) {
    let added = 0;
    for (const [name, x] of decide(votes(2))) {
      if (out.has(name) || known.has(name)) continue;
      out.set(name, x); known.set(name, x.rate); added++;
    }
    if (!added) break;
  }
  for (const [name, x] of decide(votes(3))) if (!out.has(name) && !known.has(name)) out.set(name, x);
  return out;
}

export function gstRateOf(meta, { sheetPct = null } = {}) {
  const tally = tallyColumnRate(meta?.gstRate);
  if (tally != null) return { rate: tally, source: 'tally_item', assumed: false, note: null };
  const bills = Number(meta?.gstRateBills);
  if (isSlab(bills)) return { rate: bills, source: 'tally_bills', assumed: false, note: null };
  const sheet = Number(sheetPct);
  if (sheetPct != null && sheet >= 0 && sheet <= 28) return { rate: sheet, source: 'price_book_sheet', assumed: false, note: null };
  return { rate: ASSUMED_GST_RATE, source: 'assumed', assumed: true, note: ASSUMED_NOTE };
}

export function rateOf(item) {
  if (item == null) return ASSUMED_GST_RATE;
  if (typeof item === 'number') return Number.isFinite(item) && item >= 0 ? item : ASSUMED_GST_RATE;
  const r = Number(item.rate ?? item.gstRate ?? item.gst_pct);
  return Number.isFinite(r) && r >= 0 ? r : ASSUMED_GST_RATE;
}

export function withoutGst(price, item) {
  if (price == null || !Number.isFinite(Number(price))) return null;
  return Number(price) / (1 + rateOf(item) / 100);
}

export function withGst(price, item) {
  if (price == null || !Number.isFinite(Number(price))) return null;
  return Number(price) * (1 + rateOf(item) / 100);
}
