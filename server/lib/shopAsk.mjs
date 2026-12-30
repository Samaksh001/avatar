import { round2 } from './util.mjs';

export const asksLastTime = (q) => /\b(pichli|pichhli|pichle|last|pehle|liya|li thi|aaya|aya|kharida|paid|bought|did i pay)\b/i.test(String(q || ''));

const flat = (s) => ` ${String(s || '').toLowerCase()
  .replace(/([a-z])\./g, '$1 ').replace(/\.(?!\d)/g, ' ').replace(/(?<!\d)\.(?=\d)/g, '0.').replace(/\d+\.\d+/g, (n) => String(Number(n)))
  .replace(/(\d)\s*(?:w|watts?)\b/g, '$1w').replace(/(\d)\s*(?:sq\s*)?mm\b/g, '$1mm').replace(/(\d)\s*k\b/g, '$1k')
  .replace(/[^a-z0-9.]+/g, ' ')} `;
const splitWords = (text) => flat(text).trim().split(' ').filter((w) => w.length > 1);
const ALSO = { geyser: [' water heater '], fan: [' c f '] };
const wholeWord = (text, w) => (/^\d/.test(w)
  ? new RegExp(`(?<![0-9.])${w.replace(/\./g, '\\.')}(?![0-9.])`).test(text)
  : [` ${w} `, ` ${w}s `, ` ${w.replace(/s$/, '')} `, ...(ALSO[w.replace(/s$/, '')] || [])].some((x) => text.includes(x)));
const joined = (text, w) => wholeWord(text, w) || (w.length > 2 && !/\d/.test(w) && new RegExp(`${w}(?:light|lights|lighter)? `).test(text));
const groupSays = (group, words) => !/[&/+]/.test(String(group || '')) && (flat(group).match(/ (?:spares?|parts?|box|boxes|drivers?|stands?|sheets?|covers?|accessor\w*)(?= )/g) || []).every((x) => words.includes(x.trim()));

export function productFit(name, group, words) {
  if (!words.length) return 0;
  const n = flat(name);
  if (words.every((w) => wholeWord(n, w))) return 3;
  if (words.every((w) => joined(n, w))) return 2;
  if (!groupSays(group, words)) return 0;
  const both = `${n}${flat(group)}`;
  return words.every((w) => wholeWord(both, w)) ? 1 : 0;
}
const GENERIC = new Set(['light', 'lights', 'led', 'item', 'items', 'product', 'products', 'size']);
const best = (rows) => { const top = rows.reduce((m, r) => Math.max(m, r.fit), 0); return top ? rows.filter((r) => r.fit === top) : []; };

export function nameFirst(items, words, { name = (i) => i.n, group = (i) => `${i.c || ''} ${i.g || ''}` } = {}) {
  const ws = splitWords(words.join(' '));
  return items.map((i, at) => ({ i, at, fit: productFit(name(i), group(i), ws) })).sort((a, b) => b.fit - a.fit || a.at - b.at).map((x) => x.i);
}

export function paidLines(sales, text, { limit = 25 } = {}) {
  const words = splitWords(text);
  if (!words.length) return null;
  const find = (ws) => best(sales.map((i) => ({ i, fit: productFit(i.name, i.group, ws) })));
  let rows = find(words);
  if (!rows.length) rows = find(words.filter((w) => !GENERIC.has(w)));
  const free = (i) => Math.abs(Number(i.qty) || 0) > 0 && !Number(i.signed);
  if (rows.some((r) => !free(r.i))) rows = rows.filter((r) => !free(r.i));
  return rows
    .sort((a, b) => String(b.i.date).localeCompare(String(a.i.date)))
    .slice(0, limit)
    .map(({ i }) => {
      const qty = Math.abs(Number(i.qty) || 0); const amount = Math.abs(Number(i.signed) || 0);
      const paid = round2(qty > 0 ? amount / qty : Math.abs(i.rate));
      return { date: i.date, bill: i.voucherNo, item: i.name, qty: round2(qty), unit: i.unit, paidPerPieceBeforeGst: paid, listRate: round2(Math.abs(i.rate)), amountBeforeGst: round2(amount), ...(free(i) ? { free: true } : {}) };
    });
}

const short = (n) => String(n).replace(/^\s*\d{5}\s+/, '').replace(/\s+avatar\s*$/i, '').trim();
const rs = (v) => `Rs ${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (v) => { const s = String(v || '').replace(/-/g, ''); return s.length < 8 ? '' : `${Number(s.slice(6, 8))} ${MONTHS[Number(s.slice(4, 6)) - 1]} ${s.slice(0, 4)}`; };

export function lastPaidReply(lines, { hi = false, isAvatar = () => false, anyBrand = false } = {}) {
  const ours = anyBrand ? [] : (lines || []).filter((l) => isAvatar(l.item));
  const from = ours.length ? ours : lines || [];
  const seen = new Map();
  for (const l of from) if (!seen.has(l.item)) seen.set(l.item, l);
  const pick = [...seen.values()].slice(0, 4);
  if (!pick.length) return null;
  const line = (l) => `${isAvatar(l.item) && !/avatar/i.test(short(l.item)) ? 'Avatar ' : ''}${short(l.item)}: ${l.free ? 'free' : `${rs(l.paidPerPieceBeforeGst)}/${(l.unit || 'pc').replace(/\.$/, '')}`} (${day(l.date)}, bill ${l.bill})`;
  return {
    reply: `${hi ? 'Pichli baar aapke bill par:' : 'Last time, on your own bills:'}\n${pick.map((l) => `• ${line(l)}`).join('\n')}\n\n${hi ? 'Ye rate discount ke baad hai, GST alag.' : 'Rates are after discount, before GST.'}`,
    products: pick.map((l) => l.item),
  };
}
export const notBoughtLine = (what, since, hi) => (hi
  ? `${since ? `${day(since)} se ab tak ` : ''}aapke bill par "${what}" nahi mila. Aaj ka rate:`
  : `"${what}" is not on your bills${since ? ` since ${day(since)}` : ''}. Today's rates:`).replace(/^a/, 'A');

export function holdWords(hold, hi) {
  const why = String(hold?.reason || '').trim().replace(/[.\s]+$/, '');
  const amount = Number(hold?.amount) > 0 ? `₹${Math.round(Number(hold.amount)).toLocaleString('en-IN')}` : '';
  if (hi) return `payment ke liye ruka hai${why ? ` (${why})` : ''}. ${amount ? `${amount} dijiye, payment aate hi bhej denge` : 'Payment aate hi bhej denge'}`;
  return `on payment hold${why ? ` (${why})` : ''}. ${amount ? `Please pay ${amount}; it will be sent once the payment is in` : 'It will be sent once the payment is in'}`;
}
