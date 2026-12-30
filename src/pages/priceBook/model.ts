
export interface PbList {
  id: number; name: string; note: string; base: 'none' | 'rlp' | 'landing' | 'cost' | 'list'; base_list_id: number | null;
  op: 'less' | 'plus'; pct: number | null; use_product_discount: number; round_to: number; sort_no: number; rule: string;
}
export interface PbColumn { id: number; label: string; kind: 'text' | 'number'; sort_no: number }
export interface PbLink { firm: string; tallyName: string; pack: number; method: string; confirmed: boolean }
export interface PbProduct {
  id: number; sheet: string; section: string; sort_no: number; code: string; name: string; unit: string; gst_pct: number;
  cost: number | null; landing: number | null; fixed: number | null; rlp: number | null; discount_pct: number; planned: number | null;
  notes: string; source: string; updated_at: string; updated_by: string | null;
  gst?: { rate: number; source: 'tally_item' | 'tally_bills' | 'price_book_sheet' | 'assumed'; assumed: boolean };
  prices: Record<number, { price: number | null; typed: boolean }>;
  cells: Record<number, string>; links: PbLink[];
}
export interface PbDuplicate { sheet: string; code: string; name: string; keepId: number; dropIds: number[]; rows: { id: number; rlp: number | null; landing: number | null; cost: number | null; linked: boolean }[] }
export interface PbBook { lists: PbList[]; columns: PbColumn[]; products: PbProduct[]; sheets: string[]; settings: { ordersUseList: number | null }; duplicates?: PbDuplicate[] }

export const r2 = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);
export const totalCost = (p: Pick<PbProduct, 'landing' | 'fixed'>) => (p.landing == null && p.fixed == null ? null : (Number(p.landing) || 0) + (Number(p.fixed) || 0));
const roundTo = (v: number, step: number) => (step > 0 ? r2(Math.round(v / step) * step) : r2(v));

export interface Priced { price: number | null; typed: boolean; how: string }

export function makePricer(lists: PbList[], typed: Map<string, number>) {
  const byId = new Map(lists.map((l) => [l.id, l]));
  return function price(p: PbProduct, listId: number, depth = 0): Priced {
    const key = `${p.id}:${listId}`;
    const l = byId.get(listId);
    if (typed.has(key)) return { price: typed.get(key)!, typed: true, how: `Typed in. Clear the cell to go back to the rule (${l?.rule || 'none'}).` };
    if (!l || l.base === 'none' || depth > 8) return { price: null, typed: false, how: 'This list has no rule yet. Type a price, or set a rule under Lists.' };
    let base: number | null = null; let from = '';
    if (l.base === 'rlp') { base = p.rlp; from = `RLP ${fmt(p.rlp)}`; }
    else if (l.base === 'landing') { base = totalCost(p); from = `total cost ${fmt(totalCost(p))}`; }
    else if (l.base === 'cost') { base = p.cost; from = `purchase cost ${fmt(p.cost)}`; }
    else if (l.base === 'list' && l.base_list_id) { const b = price(p, l.base_list_id, depth + 1); base = b.price; from = `${byId.get(l.base_list_id)?.name || 'list'} ${fmt(b.price)}`; }
    if (base == null) return { price: null, typed: false, how: `No ${l.base === 'rlp' ? 'RLP' : l.base === 'list' ? 'base price' : 'cost'} for this product yet.` };
    const pct = l.use_product_discount ? Number(p.discount_pct ?? 39) + (Number(l.pct) || 0) : Number(l.pct) || 0;
    const v = l.op === 'plus' ? base * (1 + pct / 100) : base * (1 - pct / 100);
    const out = roundTo(v, Number(l.round_to));
    const what = pct ? `${l.op === 'plus' ? 'plus' : 'less'} ${pct}%${l.use_product_discount ? ' (this product’s dealer discount)' : ''}` : 'as it is';
    return { price: out, typed: false, how: `${from} ${what}${Number(l.round_to) > 0 ? `, rounded to ₹${l.round_to}` : ''} = ${fmt(out)}` };
  };
}

export const fmt = (n: number | null | undefined, dp = 2) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp })}`);
export const fmtNum = (n: number | null | undefined, dp = 2) => (n == null ? '' : Number(n).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: dp }));
export const fmtPct = (n: number | null | undefined, dp = 1) => (n == null ? '—' : `${Number(n).toFixed(dp)}%`);


export type Kind = 'text' | 'money' | 'pct' | 'count';
export interface Col {
  key: string; label: string; band: string; kind: Kind; width: number;
  field?: string;            
  get: (p: PbProduct) => string | number | null;
  typed?: (p: PbProduct) => boolean;  
  how?: (p: PbProduct) => string;     
  tone?: (p: PbProduct) => 'bad' | 'warn' | 'ok' | null;
  frozen?: boolean; optional?: boolean;
}

export const gstRateOf = (p: Pick<PbProduct, 'gst' | 'gst_pct'>) => p.gst?.rate ?? (Number(p.gst_pct) || 18);
const GST_FROM: Record<string, string> = { tally_item: 'the Tally item', tally_bills: 'its Tally bills', price_book_sheet: 'your sheet', assumed: 'GST rate assumed: Tally has none for this item' };
export const gstHow = (p: Pick<PbProduct, 'gst' | 'gst_pct'>) => `GST ${gstRateOf(p)}%, from ${GST_FROM[p.gst?.source || 'price_book_sheet']}.`;
export function listWithGst(l: PbList, lists: PbList[], depth = 0): boolean {
  if (l.base === 'cost') return false;
  if (l.base === 'list' && l.base_list_id && depth < 8) { const b = lists.find((x) => x.id === l.base_list_id); return b ? listWithGst(b, lists, depth + 1) : true; }
  return true;
}

const markupTone = (m: number | null) => (m == null ? null : m < 0 ? 'bad' : m < 10 ? 'warn' : 'ok');

export function buildColumns(book: PbBook, price: ReturnType<typeof makePricer>): Col[] {
  const cols: Col[] = [
    { key: 'code', label: 'Code', band: 'Product', kind: 'text', width: 84, field: 'code', get: (p) => p.code, frozen: true },
    { key: 'name', label: 'Product', band: 'Product', kind: 'text', width: 340, field: 'name', get: (p) => p.name, frozen: true },
    { key: 'section', label: 'Section', band: 'Product', kind: 'text', width: 170, field: 'section', get: (p) => p.section, optional: true },
    { key: 'unit', label: 'Unit', band: 'Product', kind: 'text', width: 64, field: 'unit', get: (p) => p.unit, optional: true },
    { key: 'cost', label: 'Purchase without GST', band: 'Cost', kind: 'money', width: 92, field: 'cost', get: (p) => p.cost },
    { key: 'landing', label: 'Landing with GST', band: 'Cost', kind: 'money', width: 92, field: 'landing', get: (p) => p.landing },
    { key: 'fixed', label: 'Fixed', band: 'Cost', kind: 'money', width: 76, field: 'fixed', get: (p) => p.fixed },
    { key: 'total', label: 'Total cost with GST', band: 'Cost', kind: 'money', width: 96, get: (p) => r2(totalCost(p)), how: (p) => `Landing ${fmt(p.landing)} + fixed ${fmt(p.fixed ?? 0)} = ${fmt(totalCost(p))}` },
    { key: 'gst_pct', label: 'GST % (sheet)', band: 'Cost', kind: 'pct', width: 66, field: 'gst_pct', get: (p) => p.gst_pct, optional: true },
    { key: 'gst_rate', label: 'GST % (Tally)', band: 'Cost', kind: 'pct', width: 70, get: (p) => gstRateOf(p), optional: true, how: gstHow },
    { key: 'rlp', label: 'RLP with GST', band: 'RLP', kind: 'money', width: 96, field: 'rlp', get: (p) => p.rlp },
    { key: 'discount_pct', label: 'Dealer disc.', band: 'RLP', kind: 'pct', width: 84, field: 'discount_pct', get: (p) => p.discount_pct },
    { key: 'planned', label: 'Sheet selling with GST', band: 'RLP', kind: 'money', width: 96, field: 'planned', get: (p) => p.planned, optional: true,
      how: (p) => { const tc = totalCost(p); return p.planned != null && tc ? `The selling price your sheet planned: ${((p.planned / tc - 1) * 100).toFixed(1)}% over total cost` : 'The selling price your sheet planned'; } },
  ];
  for (const l of book.lists) {
    cols.push({
      key: `list:${l.id}`, label: `${l.name} ${listWithGst(l, book.lists) ? 'with' : 'without'} GST`, band: l.name, kind: 'money', width: 100, field: `list:${l.id}`,
      get: (p) => price(p, l.id).price, typed: (p) => price(p, l.id).typed && l.base !== 'none', how: (p) => price(p, l.id).how,
    });
    if (listWithGst(l, book.lists)) cols.push({
      key: `listEx:${l.id}`, label: `${l.name} without GST`, band: l.name, kind: 'money', width: 100,
      get: (p) => { const v = price(p, l.id).price; return v == null ? null : r2(v / (1 + gstRateOf(p) / 100)); },
      how: (p) => { const v = price(p, l.id).price; return v == null ? 'No price on this list yet.' : `${l.name} ${fmt(v)} with GST ÷ ${(1 + gstRateOf(p) / 100).toFixed(2)} = ${fmt(r2(v / (1 + gstRateOf(p) / 100)))}. ${gstHow(p)}`; },
    });
    cols.push({
      key: `markup:${l.id}`, label: 'Markup', band: l.name, kind: 'pct', width: 74,
      get: (p) => { const v = price(p, l.id).price; const tc = totalCost(p); return v != null && tc ? r2((v / tc - 1) * 100) : null; },
      how: (p) => { const v = price(p, l.id).price; const tc = totalCost(p); return v != null && tc ? `${l.name} ${fmt(v)} ÷ total cost ${fmt(tc)} − 1 = ${((v / tc - 1) * 100).toFixed(2)}%  (your sheet’s “MARGIN 25” means 25% here)` : 'Needs a price and a cost'; },
      tone: (p) => { const v = price(p, l.id).price; const tc = totalCost(p); return markupTone(v != null && tc ? (v / tc - 1) * 100 : null); },
    });
  }
  cols.push({ key: 'tally', label: 'Tally', band: 'Tally', kind: 'count', width: 70, get: (p) => p.links.length || null,
    how: (p) => (p.links.length ? p.links.map((l) => `${l.firm}: ${l.tallyName}${l.pack !== 1 ? ` (1 = ${+l.pack.toFixed(4)} of these)` : ''}`).join('  ·  ') : 'Not linked to a Tally item yet -- see Tally links') });
  for (const c of book.columns) cols.push({ key: `col:${c.id}`, label: c.label, band: 'Your columns', kind: c.kind === 'number' ? 'money' : 'text', width: c.kind === 'number' ? 96 : 140, field: `col:${c.id}`, get: (p) => (c.kind === 'number' ? (p.cells[c.id] != null && p.cells[c.id] !== '' ? Number(p.cells[c.id]) : null) : p.cells[c.id] ?? '') });
  cols.push({ key: 'notes', label: 'Notes', band: 'Your columns', kind: 'text', width: 200, field: 'notes', get: (p) => p.notes });
  return cols;
}

export function display(col: Col, v: string | number | null): string {
  if (v == null || v === '') return '';
  if (col.kind === 'money') return Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (col.kind === 'pct') return `${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 1 })}%`;
  return String(v);
}

export function clip(col: Col, v: string | number | null): string {
  if (v == null) return '';
  return typeof v === 'number' ? String(v) : String(v).replace(/[\t\n]/g, ' ');
}

export const colName = (i: number) => { let s = ''; let n = i + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
