export const PIECE_SPELLINGS = ['pc', 'pcs', 'pca', 'pce', 'pces', 'pcc', 'pcse', 'psc', 'pec', 'pecs', 'piece', 'pieces', 'peice', 'peices', 'peace', 'peaces', 'piec', 'piecs', 'pic', 'pics', 'pice', 'pices', 'pis', 'pcz'];
export const DOZEN_SPELLINGS = ['dozen', 'dozens', 'dz', 'dzn', 'doz', 'dozan', 'darjan', 'darjen', 'darzan', 'darjhan', 'derjan', 'dajan', 'dazan'];
const FAMILIES = [
  ['pcs', [...PIECE_SPELLINGS, 'no', 'nos', 'number', 'numbers', 'unit', 'units', 'each']],
  ['bundle', ['bundle', 'bundles', 'bandal', 'bandals', 'bandle', 'bandles', 'bnd', 'bnds', 'bdl', 'bdls']],
  ['coil', ['coil', 'coils', 'roll', 'rolls', 'rl']],
  ['box', ['box', 'boxes', 'bx', 'bxs', 'carton', 'cartons', 'ctn', 'ctns', 'case', 'cases', 'peti', 'petis']],
  ['packet', ['packet', 'packets', 'pkt', 'pkts', 'pack', 'packs']],
  ['dozen', DOZEN_SPELLINGS],
  ['gross', ['gross']],
  ['metre', ['m', 'mtr', 'mtrs', 'meter', 'meters', 'metre', 'metres']],
  ['set', ['set', 'sets']],
  ['pair', ['pair', 'pairs', 'pr']],
  ['kg', ['kg', 'kgs', 'kilo', 'kilos']],
];
const FAMILY = new Map();
for (const [family, words] of FAMILIES) for (const w of words) FAMILY.set(w, family);

export function unitFamily(unit) {
  const key = String(unit || '').toLowerCase().replace(/[^a-z]/g, '');
  return key ? FAMILY.get(key) || null : null;
}

export function unitsDiffer(written, billed) {
  const a = unitFamily(written); const b = unitFamily(billed);
  return !!(a && b && a !== b);
}

export function unitMismatchNote({ qty, written, billed, rate }) {
  const per = Number(rate) > 0 ? ` at ₹${Math.round(Number(rate) * 100) / 100} a ${billed}` : '';
  return `Written as ${qty} ${written}, but this item is billed per ${billed}${per}. Set the quantity in ${billed} and the rate.`;
}
export function withoutUnitNote(note) {
  return String(note || '').replace(/\s*Written as .+?, but this item is billed per .+? and the rate\./g, '').trim();
}

const PIECE_WORDS = new RegExp(`^(${PIECE_SPELLINGS.join('|')}|nos|no|nag|nug|unit|units)$`, 'i');
const PACK_WORDS = { box: 'Box', boxes: 'Box', bx: 'Box', dibba: 'Box', dibbe: 'Box', dibbi: 'Box', dabba: 'Box', dabbe: 'Box', dabbi: 'Box', carton: 'Carton', cartons: 'Carton', ctn: 'Carton', case: 'Case', cases: 'Case', peti: 'Peti', petis: 'Peti', eti: 'Peti', packet: 'Packet', packets: 'Packet', pkt: 'Packet', pkts: 'Packet', ...Object.fromEntries(DOZEN_SPELLINGS.map((w) => [w, 'Dozen'])), bundle: 'Bundle', bundles: 'Bundle', bandal: 'Bundle', bandals: 'Bundle', bandle: 'Bundle', bandles: 'Bundle', gross: 'Gross' };
export function unitForLine(written, productUnit) {
  const own = String(productUnit || '').trim() || 'PCS';
  const w = String(written || '').trim().toLowerCase();
  if (!w || PIECE_WORDS.test(w)) return { unit: own, check: null };
  const pack = PACK_WORDS[w];
  if (!pack) return { unit: own, check: null };
  if (own.toLowerCase().startsWith(pack.toLowerCase()) || PACK_WORDS[own.toLowerCase()] === pack) return { unit: own, check: null };
  return { unit: own, check: `he wrote "${written}" (${pack.toLowerCase()}), the rate is per ${own} -- set how many ${own}.` };
}

// A dozen and a gross are fixed counts, so for an item billed per piece the count is certain.
const FIXED_COUNT = { dozen: 12, gross: 144 };
export function inPieces(qty, written, billed) {
  const family = unitFamily(written);
  const each = FIXED_COUNT[family];
  if (!each || !(Number(qty) > 0) || unitFamily(billed) !== 'pcs') return null;
  const pieces = Math.round(Number(qty) * each * 100) / 100;
  return { qty: pieces, unit: billed, note: `${Number(qty)} ${family} = ${pieces} ${String(billed).toLowerCase()}` };
}
