import { shopTokens } from './shopSearch.mjs';
import { ORDER_ASK, PRICE_ASK, latin, productWordsOf, quantityIn } from './shopCounter.mjs';

const BRAND = new Set(['avatar', 'old', 'led']);
const tokensOf = (n) => [...new Set(shopTokens(String(n).replace(/^\s*\d{5}\s+/, '')).filter((w) => !BRAND.has(w)))];
const codeOf = (n) => (String(n).match(/^\s*(\d{5})\b/) || [])[1] || '';

export function namedIn(text, names) {
  const said = latin(String(text || ''));
  const codes = new Set(said.match(/(?<!\d)\d{5}(?!\d)/g) || []);
  const list = [...new Set(names)].map((n) => ({ n, code: codeOf(n), words: tokensOf(n) }));
  const out = [];
  const add = (n) => { if (!out.includes(n)) out.push(n); };
  for (const part of said.split(/\n|[.?!](?=\s)|;/)) {
    const has = new Set(shopTokens(part));
    const own = list.filter((x) => x.code && codes.has(x.code) && part.includes(x.code));
    own.forEach((x) => add(x.n));
    if (own.length) continue;
    const hit = list.filter((x) => x.words.length > 1 && x.words.every((w) => has.has(w)));
    for (const x of hit) if (!hit.some((y) => y !== x && y.words.length > x.words.length && x.words.every((w) => y.words.includes(w)))) add(x.n);
  }
  return out;
}

const nameTokens = new WeakMap(); 
const plain = (t) => String(t || '').toLowerCase().replace(/^\s*\d{5}\s+/, '').replace(/avatar/g, '').replace(/[^a-z0-9.]+/g, '');
export function isJustAName(text, items, typed = text) {
  const letters = plain(typed);
  const same = letters.length > 5 ? items.filter((i) => plain(i.n) === letters) : [];
  if (same.length) return same;
  const said = [...new Set(shopTokens(latin(String(text || '')).replace(/^\s*\d{5}\s+/, '')).filter((w) => !BRAND.has(w)))];
  if (said.length < 2) return [];
  return items.filter((i) => { let t = nameTokens.get(i); if (!t) nameTokens.set(i, t = tokensOf(i.n)); return t.length === said.length && said.every((w) => t.includes(w)); });
}

export function focusOf(messages, cat) {
  if (!cat?.items) return [];
  const by = new Map(cat.items.filter((i) => i.s).map((i) => [i.n, i]));
  const answers = (messages || []).filter((m) => m?.role === 'assistant').slice(-3).reverse();
  for (const [back, m] of answers.entries()) {
    const shown = (Array.isArray(m.products) ? m.products : []).slice(0, 12).map((n) => by.get(String(n))).filter(Boolean);
    const list = shown.length ? shown : namedIn(m.content, [...by.keys()]).slice(0, 6).map((n) => by.get(n));
    if (list.length) return back ? Object.assign(list, { old: true }) : list;
  }
  return [];
}

export const WHERE_ASK = /\b(kab|kahan|kaha|kidhar|status|track\w*|dispatch\w*|delivery|raste|raaste|nikla|nikli|pahunch\w*|pahuch\w*|pending|lr|where|when|(?:mera|meri|mere|my|last|pichla|pichle) (?:last |pichla |pichle )?orders?|orders? (?:aaya|aya|mila|nahi|diya|kiya|di thi|tha)|arrive\w*|reach\w*)\b/i;
const NUMBER = { ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, dus: 10, barah: 12, pandrah: 15, bees: 20, bis: 20, pachis: 25, pachees: 25, tees: 30, chalis: 40, pachas: 50, pachaas: 50, sau: 100, dozen: 12, darjan: 12, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, twenty: 20, fifty: 50, hundred: 100 };
const PIECE = '(?:pcs?|pces?|pieces?|piece|nag|nos?|peece|pis)';
export function howMany(text) {
  const t = latin(text).toLowerCase().trim();
  const q = quantityIn(t); if (q) return q;
  const w = new RegExp(`\\b(${Object.keys(NUMBER).join('|')})\\s+(?:${PIECE}|dozen|darjan)\\b`).exec(t);
  if (w) return NUMBER[w[1]] * (/dozen|darjan/.test(w[0]) && !/^(dozen|darjan)/.test(w[1]) ? 12 : 1);
  const d = /(?<![\d.])(\d{1,3})\s*(?:dozen|darjan)\b/.exec(t); if (d) return Number(d[1]) * 12;
  const bare = t.replace(/[,.!]/g, ' ').replace(/\b(haan|han|ha|ji|ok|okay|theek hai|bas|sirf|only|please|pls|bhai|bhaiya|sir|yes|abhi|isko|isme|inme|usme|inmein|ismein|isse|ise|iska|iske|ye|yeh|isme|wala|add|order|cart|mein|me|kar\w*|kr\w*|do|de\w*|dij\w*|bhej\w*|likh\w*|laga\w*|daal|dal|chahiye|chaiye|chahie|mangwa\w*|book|it|them|this|i want|i need|send|note|aur)\b/g, ' ').trim();
  const n = /^(\d{1,4})$/.exec(bare);
  return n && Number(n[1]) > 0 ? Number(n[1]) : null;
}
const ORDERED = /\b(tha|thi|the|kiya|diya|di thi|ho gaya|hua|placed|given)\b/i;
export const wantsOrder = (q) => ORDER_ASK.test(q) && !WHERE_ASK.test(q) && !ORDERED.test(q);
const YES = /^(haan|han|ha|haa|ji|ji haan|haan ji|yes|yes please|ok|okay|theek hai|thik hai|kar do|kardo|kar dijiye|bilkul|sahi hai|done|order karo|confirm)(\s+(ji|bhai|bhaiya|sir|kar do|kardo|order karo|karna hai|chahiye|please))*[.! ]*$/i;
const ALL = /\b(dono|teeno|sab|sabhi|saare|sare|all|both)\b/i;
const NTH = [[/\b(pehla|pahla|pehle wal[aei]|first|1st|upar wal[aei])\b/i, 0], [/\b(dusra|doosra|dusri|dusre wal[aei]|second|2nd)\b/i, 1], [/\b(teesra|tisra|teesri|third|3rd)\b/i, 2], [/\b(aakhri wal[aei]|last wal[aei]|last one)\b/i, -1]];

const TALK = new RegExp(`^(?:${Object.keys(NUMBER).join('|')}|kar\\w*|kr\\w*|di[jy]\\w*|dena|bhej\\w*|bhij\\w*|likh\\w*|laga\\w*|daal\\w*|dal\\w*|mangwa\\w*|manga\\w*|cart|basket|jaldi|turant|isko|isme|inme|usme|inmein|ismein|isse|ise|inko|usko|ye|inka|inke|iske|uske|pehl\\w*|pahl\\w*|dusr\\w*|doosr\\w*|tees\\w*|tisr\\w*|first|second|third|1st|2nd|3rd|upar|neeche|one|these|them|all|both|dono|teeno|saare|sare|latest|aakhri|akhri|recent\\w*|kons\\w*|kauns\\w*|lag|lagi|abhi|aap|bas|sirf|only|total|quantity|qty|just|also|send|book|pack|peece|pis|naya|nayi|final|pakka|confirm\\w*|same|wahi|itna|itne|utna|sast\\w*|sabse|cheapest|kam|box|carton|peti|aate|aata|aati|hot[aei]|hain?|kitn\\w*|aay[ai]|aye|mujhe|humko|pe|par|main|yar|yaar|bhaiyya|sahab)$`);

export const otherWords = (text) => productWordsOf(latin(text).toLowerCase().replace(new RegExp(`\\b\\d+\\s*${PIECE}\\b`, 'g'), ' ').split(/\s+/).filter((w) => !TALK.test(w.replace(/[^a-z0-9]/g, ''))).join(' ')).filter((w) => !TALK.test(w));

const LIGHT = Object.fromEntries([['white safed safaid cool cw', /^(white|wh|cw|6k|6000k|6500k|6\.5k)$/], ['warm peeli peela pila yellow ww', /^(warm|ww|yellow|3k|3000k|2700k)$/], ['natural neutral nw', /^(nw|natural|neutral|4k|4000k|4500k)$/]].flatMap(([ws, re]) => ws.split(' ').map((w) => [w, re])));
export function pickFrom(text, focus) {
  if (!focus.length) return null;
  const t = latin(text).toLowerCase();
  const code = (t.match(/(?<!\d)\d{5}(?!\d)/g) || []).map((c) => focus.find((i) => codeOf(i.n) === c)).filter(Boolean);
  if (code.length) return code;
  const words = otherWords(t).filter((w) => !/^\d+$/.test(w) || focus.some((i) => tokensOf(i.n).some((x) => x === w || x === `${w}w`)));
  const bareSizes = words.map((w) => (/^\d+$/.test(w) && focus.some((i) => tokensOf(i.n).includes(`${w}w`)) ? `${w}w` : w)).filter((w) => !BRAND.has(w));
  if (bareSizes.length) {
    const hit = focus.filter((i) => { const have = tokensOf(i.n); return bareSizes.every((w) => have.includes(w) || (LIGHT[w] && have.some((h) => LIGHT[w].test(h)))); });
    if (!hit.length) return [];
    return hit;
  }
  for (const [re, at] of NTH) if (re.test(t)) { const i = focus.at(at); return i ? [i] : null; }
  return null;
}

export const BEST_ASK = /\b(sabse\s+)?(ac+h+[aei]|badhiya|best|sahi|better|behtar)\b/i;
const CHEAP_ASK = /\b(sabse sast\w*|sast[aei] wal[aei]|sast[aei]|cheapest|lowest|sabse kam)\b/i;
const PACK_ASK = /\b(box|carton|peti|pack\w*)\s+(?:mein|me|main|ke andar|ki|kitn\w*)\b.*|\bkitn\w+\b.*\b(?:box|carton|peti)\s+(?:mein|me|main)\b/i;
const ASKED_BACK = /haan likh dijiye|reply yes/i;
export function askBack(q, focus, { hi = true, name = (n) => n } = {}) {
  const n = howMany(q) || Number((latin(q).match(/(?<![\d.])(\d{1,4})(?![\d.]|\s*(?:w|watt|mm|way|amp|a|k|l|ltr)\b)/i) || [])[1]) || null;
  if (!focus.length || WHERE_ASK.test(q) || ORDERED.test(q) || !(n || ORDER_ASK.test(q)) || /\b(nahi|nahin|mat|cancel|not|no)\b/i.test(q)) return null;
  if (focus.length > 1) return hi ? `Inme se kaunsa likh doon${n ? `, ${n} piece` : ''}? Kuch aur chahiye to product ka naam likh dijiye.` : `Which of these shall I note${n ? `, ${n} pieces` : ''}? For something else, write its name.`;
  return hi ? `Kya aapko ${name(focus[0].n)}${n ? ` ke ${n} piece` : ''} chahiye? Haan likh dijiye. Kuch aur chahiye to product ka naam likh dijiye.` : `Do you want ${n ? `${n} pieces of ` : ''}${name(focus[0].n)}? Reply yes. For something else, write its name.`;
}

export function followUp(messages, q, focus, { lastTime = false } = {}) {
  if (!focus.length) return null;
  const picked = pickFrom(q, focus);
  if (picked && !picked.length) return null; 
  const items = picked || focus;
  const qty = howMany(q);
  const users = (messages || []).filter((m) => m?.role === 'user');
  const lastSaid = String([...(messages || [])].reverse().find((m) => m?.role === 'assistant')?.content || '');
  const order = wantsOrder(q) || (qty && !PACK_ASK.test(q) && !PRICE_ASK.test(q) && !WHERE_ASK.test(q));
  const before = latin(users[users.length - 2]?.content || '');
  const waiting = !qty && picked && !PRICE_ASK.test(q) && /kaunsa|which of these/i.test(lastSaid) ? howMany(before) : null;
  if (order || waiting) {
    const n = qty || waiting;
    if (!n) return { kind: items.length === 1 ? 'ask-qty' : 'ask-which', items, qty: null };
    return items.length === 1 || (ALL.test(q) && items.length <= 6) ? { kind: 'order', items, qty: n } : { kind: 'ask-which', items, qty: n };
  }
  if (YES.test(q.trim()) && ASKED_BACK.test(lastSaid) && howMany(before)) return { kind: items.length === 1 ? 'order' : 'ask-which', items, qty: howMany(before) };
  if (YES.test(q.trim()) && /\?\s*$/.test(lastSaid.trim()) && /order|piece|likh|kitne|chahiye|how many|want/i.test(lastSaid.split('\n').pop())) return { kind: items.length === 1 ? 'ask-qty' : 'ask-which', items, qty: null };
  if (lastTime && !WHERE_ASK.test(q)) return { kind: 'last', items };
  if (PACK_ASK.test(q) && (picked || !otherWords(q).length)) return { kind: 'pack', items };
  if (BEST_ASK.test(q) && items.length > 1 && (!otherWords(q.replace(BEST_ASK, ' ')).length)) return { kind: 'best', items };
  if (CHEAP_ASK.test(q) && items.length > 1 && (picked || !otherWords(q).length)) return { kind: 'cheapest', items };
  if (picked && /\bwal[aei]\b/i.test(latin(q)) && !WHERE_ASK.test(q) && !ORDERED.test(q)) return { kind: 'rate', items };
  if (PRICE_ASK.test(q) && (picked || !otherWords(q).length) && !/\b(balance|baaki|baki|bakaya|due|udhaar|udhar|credit)\b/i.test(q)) return { kind: 'rate', items };
  return null;
}
