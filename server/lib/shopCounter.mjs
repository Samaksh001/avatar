import { shopIndex, shopSearch, shopTokens } from './shopSearch.mjs';
import { latin } from './hindiLatin.mjs';

const rs = (v) => `Rs ${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export const shortName = (n) => String(n).replace(/^\s*(?:\d{5}|SIG-\s*\d+|FLT-\s*\w+|MRV-\s*\w+|\d)\s+/i, '').replace(/\bavatar\b/ig, '').replace(/\bimm\s+rod\b/i, 'Immersion Rod').replace(/\bc\.\s*fan\b/i, 'Ceiling Fan').replace(/\s+/g, ' ').trim();
const day = (ymd) => { const s = String(ymd || '').replace(/-/g, ''); return s.length < 8 ? '' : new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
const cap = (t) => String(t).replace(/^./, (x) => x.toUpperCase());
const unitOf = (u) => (String(u || 'pc').replace(/\.$/, '').toLowerCase().replace(/^pcs$/, 'pc') || 'pc');

export { latin };

export const PRICE_ASK = /\b(rate|rates|ret|price|prize|prices|kitne|kitna|kitni|kitane|bhav|bhaav|daam|dam|mrp|cost|keemat|kimat|padega|padta|padti|lagega|lagta|padegi)\b/i;
export const HAVE_ASK = /\b(mil|milega|milegi|milta|milti|milenge|jayga|jaygi|jayega|jayegi|jaega|jaegi|available|avail|hai kya|hoga|hogi|rakhte|rakhi|stock|dikhao|dikhaiye|dikha|chahiye|chaiye|chahie|chahiy|lena|have|got|sell|show|need|want)\b/i;
export const ORDER_ASK = /\b(orders? (?:kar|kr|de|laga|likh|book|place)\w*|order (?:them|it|this)|place (?:the |an |my )?order|(?:bhej|bhijwa|daal|dal|add|likh|laga|book|pack)\s*(?:do|de|dena|dijiye|dijie|kar\w*|kr\w*|lo|lijiye)\b|bhejo|bhejiye|bhijwa\w*|mangwa\w*|place|bill karva\w*|bill kar do)\b/i;
export const HOW_ASK = /\b(kyu|kyun|kyon|kaise|kese|why|how to|kaam nahi|kharab|kharaab|warranty|guarantee|flicker|jal gay|band ho|farak|fark|difference|compare|better|best|kaunsa|konsa|kaunsi|kaunse|konsi|which|sahi|suggest|kis ke liye|ke liye|complaint|matlab|fayda|install|connection|lagane|lagaye|earthing|safe)\b/i;
const FREIGHT_ASK = /\b(freight|bhada|bhaada|bhara|kiraya|transport (?:ka )?(?:kharcha|charge|kaun|paisa|free)|delivery (?:charge|free)|f\.o\.r)\b/i;
const CHAT = new Set(('mujhe muje mujhko mera meri mere aapka aapki aapke apna apne aap hum hume hame humko tum ka ki ke ko kya kia hai hain h tha the thi ho hoga hogi hona aata aati aaya aya aate rate rates ret price prize prices mrp cost keemat kimat kitne kitna kitni kitane batao bataiye bata btao bataye bataiyega please pls plz '
  + 'wala wali wale vala vali mein me main m liya lena leni lene le lo de do dena dedo chahiye chaiye chahie chahiy avatar rs rupees rupaye rupay piece pieces pc pcs nag per ek se aur or and bhi abhi aaj kal today last pichli pichhli pichle baar bhav bhaav daam dam '
  + 'what is are the of my for a an to how much i you your u it this that there any some can will with in on at padega padegi padta padti lagega lagta lagegi milega milegi milta milti milenge mil mile sakta sakti sakte jayga jaygi jayega jayegi jaega jaegi jaye jaayega jaayegi gi ga ge '
  + 'available avail stock dikhao dikhaiye dikha show have got sell need want koi kuch kuchh sab sabhi bhai bhaiya bhaiyya sir ji jii sahab ok okay haan han ha nahi nahin nhi na no yes theek thik accha acha achha order karo kar karna kr karva karwa karde kardo bhej bhejo bhejdo bhijwa bhijwao mangwa mangwana book daal dal add place likh laga '
  + 'yeh ye yah wo woh voh iska iski iske uska uski jo jaise aise kaun kab tak pata check dekho dekhna dekh balance baaki baki bakaya outstanding due dues udhaar udhar credit limit owe order orders status delivery dispatch kahan kaha short missing scheme schemes offer offers yojana bill bills statement khata hisab payment paisa paise mahine mahina month gst tax total line hello hi hey namaste rakhte rakhi range model models type types item items product products maal saman samaan dono teen nt net rakho batana bolo chalega chahte latest naya naye nayi new electricals electrical shop dukan dukaan best karne karta karti them these those machine kapde kapda').split(/\s+/));

const indexCache = new Map();
export function indexOf(cat, fams = null) {
  const items = cat?.items || [];
  const key = `${cat?.company || ''}|${items.length}|${items[0]?.n || ''}|${items[items.length - 1]?.n || ''}`;
  const hit = indexCache.get(key);
  if (hit && Date.now() - hit.at < 600_000) return hit.index;
  const index = shopIndex(items.filter((i) => i.s), fams ? (i) => fams.get(i.f) || '' : null);
  indexCache.set(key, { at: Date.now(), index });
  while (indexCache.size > 12) indexCache.delete(indexCache.keys().next().value);
  return index;
}

export function productWordsOf(text) {
  const said = latin(text).toLowerCase().replace(/\bi\.?\s*rod\b/g, 'immersion rod').replace(/\bkapd[ea]\s+(?:ki\s+)?(?:press|pres|prees)\b/g, 'iron').replace(/(\d+)\s*(?:pcs?|pces?|pieces?|piece|nag|peti|box(?:es)?|dozen|darjan)\b/g, ' ');
  return shopTokens(said.split(/\s+/).filter((w) => !CHAT.has(w.replace(/[^a-z0-9]/g, ''))).join(' ')).filter((w) => !CHAT.has(w));
}
export const plainWords = (text) => latin(text).toLowerCase().replace(/\d+\s*(?:pcs?|pces?|pieces?|piece|nag|nos?)\b/g, ' ').split(/[^a-z0-9.]+/).filter((w) => w && !CHAT.has(w)).join(' ');
const isSize = (w) => /^\d/.test(w);
const COLOURS = new Set(['black', 'white', 'red', 'blue', 'green', 'yellow', 'brown', 'silver', 'golden', 'round', 'square', 'tricolor', 'waterproof', 'light', 'led']);

export function findFor(text, before, index, drop = []) {
  const words = productWordsOf(text);
  if (!words.length) return null;
  const onlyDetail = words.every((w) => isSize(w) || COLOURS.has(w));
  if (onlyDetail && before) {
    const was = productWordsOf(before);
    const nouns = was.filter((w) => !isSize(w));
    if (nouns.length) { const r = shopSearch(index, [...nouns, ...words], { drop }); if (r.kind !== 'none') return { ...r, said: words, carried: nouns }; }
  }
  const r = shopSearch(index, words, { drop });
  return { ...r, said: words };
}

function choices(items) {
  const count = new Map();
  for (const i of items) for (const w of new Set(shopTokens(String(i.n).replace(/^\s*\d{5}\s+/, '')))) if (/^\d+(?:\.\d+)?(w|mm|l|a|m|in)$/.test(w)) count.set(w, (count.get(w) || 0) + 1);
  const byUnit = new Map();
  for (const w of count.keys()) { const u = w.replace(/[\d.]+/, ''); byUnit.set(u, [...(byUnit.get(u) || []), w]); }
  const list = [...byUnit.values()].sort((a, b) => b.reduce((s, w) => s + count.get(w), 0) - a.reduce((s, w) => s + count.get(w), 0))[0] || [];
  const pick = list.sort((a, b) => count.get(b) - count.get(a)).slice(0, 6).sort((a, b) => parseFloat(a) - parseFloat(b));
  return pick.length > 1 ? pick : [];
}

export async function productAnswer(found, { prices, history, hi, showRates = true, dropped = [], qty = null, also = [] }) {
  if (!found || found.kind === 'none' || !found.hits.length) return null;
  const first = found.hits.slice(0, 12);
  const [pr, hist] = await Promise.all([prices(first.map((i) => i.n)), history(found.said.join(' '))]);
  const rate = pr?.prices || {}; const gst = pr?.gst || {};
  const pick = [...first].sort((a, b) => (Number(b.a !== 0) - Number(a.a !== 0)) || (Number(rate[b.n] > 0) - Number(rate[a.n] > 0)) || (Number(!!b.p) - Number(!!a.p))).slice(0, found.total > 4 ? 4 : 5);
  const paid = new Map();
  for (const l of hist?.lines || []) if (!l.free && !paid.has(l.item)) paid.set(l.item, l);
  const line = (i) => {
    const p = Number(rate[i.n]); const g = Number(gst[i.n]); const h = paid.get(i.n);
    const now = p > 0 ? `${rs(p)}/${unitOf(i.u)}${g > 0 ? ` + ${g}% GST = ${rs(Math.round(p * (100 + g)) / 100)}` : ' + GST'}` : (hi ? 'rate office batayega' : 'the office will tell the rate');
    const last = h ? (hi ? ` (pichli baar ${rs(h.paidPerPieceBeforeGst)}, ${day(h.date)}, bill ${h.bill})` : ` (last time ${rs(h.paidPerPieceBeforeGst)}, ${day(h.date)}, bill ${h.bill})`) : '';
    const out = i.a === 0 ? (hi ? ' (abhi khatam, order likh sakte hain)' : ' (out just now, can be ordered)') : '';
    return `${shortName(i.n)}${showRates ? `: ${now}${last}` : ''}${out}`;
  };
  const gone = new Set(dropped.map((w) => String(w).toLowerCase()));
  const asked = [...new Set([...(found.carried || []), ...found.said].filter((w) => !gone.has(w) && !found.unknown.includes(w)).map((w) => (found.read || {})[w] || w))].join(' ');
  const brand = dropped.length ? (hi ? `${cap(dropped.join(' '))} is app mein nahi hai, par Avatar ka hai. ` : `${cap(dropped.join(' '))} is not in this app, but Avatar has it. `) : '';
  let head;
  if (found.kind === 'size') head = hi ? `${(found.missingSize || []).join(' ')} mein abhi nahi hai. Sabse paas ye hain:` : `Not in ${(found.missingSize || []).join(' ')} just now. The nearest are:`;
  else if (found.kind === 'close') head = hi ? 'Bilkul wahi nahi mila, par ye milte-julte hain:' : 'Not exactly that, but these are close:';
  else if (pick.length === 1) head = hi ? 'Haan ji, mil jayega:' : 'Yes, we have it:';
  else head = hi ? `Haan ji, Avatar mein ${asked} mil jayega${found.total > pick.length ? `, ${found.total} tarah ke hain. Ye dekhiye:` : ':'}` : `Yes, Avatar has ${asked}${found.total > pick.length ? `, ${found.total} kinds. Some of them:` : ':'}`;
  const body = pick.map((i) => `• ${line(i)}`).join('\n') + (also.length ? (hi ? `\nAas paas ke size bhi hain: ${also.join(', ')}.` : `\nOther sizes near it: ${also.join(', ')}.`) : '');
  const sizes = found.kind === 'all' && found.total > 5 && !found.said.some((w) => isSize(w)) ? choices(found.hits) : [];
  const ask = qty > 0 && pick.length > 1 ? (hi ? `${qty} piece ke liye inme se kaunsa likh doon?` : `Which of these shall I note for ${qty} pieces?`)
    : sizes.length ? (hi ? `Kaunsa size chahiye: ${sizes.join(', ')}?` : `Which size: ${sizes.join(', ')}?`)
    : (hi ? 'Kitne piece likh doon?' : 'How many shall I note?');
  return { reply: `${brand}${head}\n${body}\n\n${ask}`, parts: { lead: brand.trim(), head, body, ask, exact: found.kind === 'all', hi }, products: pick.map((i) => i.n), names: pick, rates: rate, gst };
}

export function nearSizes(found, index) {
  if (!found || found.kind !== 'all' || found.total > 2) return [];
  const size = found.said.find((w) => /^\d+(?:\.\d+)?(w|mm|l|a)$/.test(w));
  const nouns = [...(found.carried || []), ...found.said].filter((w) => !isSize(w));
  if (!size || !nouns.length) return [];
  const unit = size.replace(/[\d.]+/, ''); const n = parseFloat(size);
  const have = new Set();
  const r = shopSearch(index, nouns);
  if (r.kind !== 'all') return [];
  for (const i of r.hits) for (const w of shopTokens(i.n)) if (/^\d+(?:\.\d+)?[a-z]+$/.test(w) && w.replace(/[\d.]+/, '') === unit && w !== size) have.add(w);
  return [...have].sort((a, b) => Math.abs(parseFloat(a) - n) - Math.abs(parseFloat(b) - n)).slice(0, 3).sort((a, b) => parseFloat(a) - parseFloat(b));
}

export function quantityIn(text) {
  const t = latin(text).toLowerCase();
  const m = /(\d+)\s*(pcs?|pces?|pieces?|piece|nag|nos?)\b/.exec(t) || /\b(?:qty|quantity)\s*(\d+)/.exec(t);
  return m ? Number(m[1]) : null;
}

export function withPieces(q) {
  if (quantityIn(q)) return q;
  const order = ORDER_ASK.test(q) || /\b(i want|i need|chahiye|chaiye|chahie)\b/i.test(q);
  if (!order) return q;
  const unit = '(?:w|watts?|mm|sq|amps?|a|k|l|ltr|lit\\w*|inch\\w*|in|ft|feet|m|mtr|meters?|way|core|module|mod|pole|rod|hole|led)\\b';
  const lead = new RegExp(`^((?:mujhe|hame|humko|i want|i need|please|order)?\\s*)(\\d{1,4})\\s+(?:of\\s+(?:the\\s+)?)?(?=[a-z])(?!${unit})`, 'i');
  if (lead.test(q)) return q.replace(lead, '$1$2 pc ');
  return q.replace(/(?<![\d.])(\d{1,4})\s+(?=(?:bhej|order kar|likh lo|daal do|dal do|mangwa))/i, '$1 pc ');
}

export function smallTalk(text, { hi = true, shop = '' } = {}) {
  const t = latin(text).toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  const name = shortShop(shop);
  if (/^(hi+|hello+|hey+|namaste|namaskar|ram ram|jai shri ram|radhe radhe|good (morning|evening|afternoon)|salaam|salam)( (ji|sir|bhai|bhaiya|avatar))*$/.test(t)) return `Namaste${name ? ` ${name} ji` : ' ji'}! Bataiye, kya chahiye? Product ka naam ya size likh dijiye, rate turant bata dunga.`;
  if (/^(thanks?|thank you|thx|shukriya|dhanyavad|dhanyawad)( (ji|sir|bhai|bhaiya|so much))*$/.test(t)) return hi ? 'Aapka swagat hai ji. Aur kuch chahiye to likh dijiye.' : 'You are welcome. Tell me if you need anything else.';
  if (/^(kya haal|kaise ho|kese ho|kaise hain|how are you)/.test(t) && t.split(' ').length <= 5) return hi ? 'Sab badhiya ji, aap bataiye. Kis product ka rate ya order dekhna hai?' : 'All well, thank you. Which product or order can I help with?';
  if (/^(ok+|okay|theek hai|thik hai|accha|acha|achha|haan|han|ji|hmm*)( (ji|sir|bhai|bhaiya|hai))*$/.test(t)) return 'Ji, theek hai. Aur kisi product ka rate ya order dekhna ho to likh dijiye.';
  return null;
}
const shortShop = (s) => String(s || '').replace(/^\s*\d{4,6}\s+/, '').replace(/[({].*$/, '').replace(/,.*$/, '').trim().slice(0, 40);

const COVER = /\b(warranty|waranty|warrenty|guarantee|guaranty|garanti|garranty|garantee|varanti)\b/i;
const HOW_COVER = /\b(kaise|kese|kaisa|process|claim|kya kar\w*|kaam kar\w*|how|procedure|milegi|milega|badal\w*|replace\w*|repair|service|point\w*)\b/i;
const GAVE_OTHER = /\b(dusr[aei]|doosr[aei]|other|another|different)\b.*\b(brand|company|kampani)\b/i;
export function coverAnswer(q, hi) {
  if (!(COVER.test(q) && HOW_COVER.test(q)) && !(GAVE_OTHER.test(q) && /\b(diya|dia|di|de diya|gave|given|replace\w*|badal\w*)\b/i.test(q))) return null;
  return hi ? `Pehle Loyalty mein Warranty check khol kar kharab piece scan kijiye, wahan bachi hui warranty dikh jayegi.
• Badalne wala product (jaise LED light): naya Avatar piece scan kijiye. Purane ki bachi hui guarantee naye par chalti hai, points nahi milte.
• Service wala product (jaise geyser, press): "Send it for service" dabaiye. Wahi piece theek hota hai aur warranty apni purani tareekh tak chalti rehti hai.
• Hamara maal aapke paas nahi tha aur doosri company ka diya: "I gave another brand" dabaiye aur brand likh dijiye.
Kharab piece sambhal kar rakhiye, Avatar wala le jayega.`
    : `Open Warranty check in Loyalty and scan the faulty piece: it shows the cover that is left.
• A product we exchange (like LED lights): scan the new Avatar piece. It carries on the old one's remaining guarantee, and earns no points.
• A product we repair (like geysers, irons): tap "Send it for service". The same piece is repaired and its warranty runs to its old date.
• Ours was out of stock and you gave another company's: tap "I gave another brand" and write the brand.
Keep the faulty piece: Avatar collects it.`;
}

export function freightAnswer(text, { forShop, hi = true }) {
  const said = String(text || '');
  if (!(FREIGHT_ASK.test(latin(said)) || (/\bFOR\b/.test(said) && /[a-z]/.test(said)))) return null;
  if (forShop) return hi ? 'Aapka account FOR hai, matlab transport ka kharcha Avatar ka.' : 'Your account is FOR: Avatar pays the transport.';
  return hi ? 'Aapke account par FOR nahi likha hai. Transport ka kharcha kaun dega, ye Chat mein Avatar office se pakka kar lijiye.' : 'Your account is not marked FOR. Please confirm with the Avatar office in Chat who pays the transport.';
}

const numbersOf = (s) => (latin(String(s || '')).replace(/(\d),(?=\d)/g, '$1').match(/\d+(?:\.\d+)?/g) || []).map((n) => String(Number(n)));
export function onlyKnownNumbers(reply, given) {
  const ok = new Set(numbersOf(given));
  return numbersOf(reply).every((n) => ok.has(n));
}
export function moneyIsKnown(reply, lookedUp, asked = '') {
  const said = [...latin(reply).replace(/(\d),(?=\d)/g, '$1').matchAll(/(?:rs\.?|₹|inr)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:rs\b|₹|rupees?\b|rupay\w*|\/-)/gi)].map((m) => Number(m[1] || m[2])).filter((n) => n > 0);
  if (!said.length) return true;
  const known = [...new Set(numbersOf(`${lookedUp} ${asked}`).map(Number))].filter((n) => n > 0);
  const times = [1, ...new Set(numbersOf(`${asked} ${reply}`).map(Number))].filter((n) => Number.isInteger(n) && n > 0 && n <= 5000 && (n === 1 || new RegExp(`\\b${n}\\s*(?:pcs?|pces?|pieces?|piece|nag|nos?|x|×|coils?|box)`, 'i').test(`${asked} ${reply}`)));
  return said.every((n) => known.some((k) => times.some((q) => [1, 1.05, 1.12, 1.18, 1.28, 1.4].some((g) => Math.abs(k * q * g - n) <= Math.max(0.51, n * 0.0005)))));
}
export function ratesFitCodes(reply, rates, asked = '') {
  const t = latin(reply).replace(/(\d),(?=\d)/g, '$1');
  for (const m of t.matchAll(/(?<![\d.])(\d{5})(?![\d.])([^\n]{0,70}?)(?:rs\.?|₹)\s*(\d+(?:\.\d+)?)/gi)) {
    if (/(?<![\d.])\d{5}(?![\d.])/.test(m[2])) continue;
    if (!rates.has(m[1]) || !moneyIsKnown(`Rs ${m[3]}`, rates.get(m[1]).join(' '), `${asked} ${reply}`.replace(/(?:rs\.?|₹)\s*[\d,.]+/gi, ' ').replace(/(?<![\d.])\d{5}(?![\d.])/g, ' '))) return false;
  }
  return true;
}
export const SAYS_ORDERED = /\b(confirm\s+(?:button|dab\w*|kar\w*|press)|press\s+confirm|order\s+(?:is\s+|ka\s+)?(?:ready|taiyar|tayar|placed|likh\w*|ho gaya|kar diya|laga diya|bhej diya)|likh (?:diya|liya))\b/i;
const SPEAK_A_MINUTE = Number(process.env.AVATAR_SHOP_SPEAK_PER_MINUTE) || 12;
let spoke = [];
export const PROMISE = /\b(free|muft|discount|chhoot|offer|scheme|deliver\w*|bhej(?:te|ta|ti|enge|unga| d\w*| rah\w*| diy\w*)|likh (?:diya|liya)|order (?:kar|le) (?:diya|liya)|aaj hi|kal tak|guarantee|warranty|sast[aei]|cheap\w*|lowest|best price|order (?:ho gaya|placed|confirm))\b/i;
const CLAIMS = /\b(stainless|steel|coat(?:ed|ing)s?|rust\w*|corrosion|isi|bis|bee|ip\s?\d{2}|[1-5]\s?star|certifi\w*|waterproof|fire\s?proof|shock\s?proof|copper|aluminium|\d+\s?(?:saal|sal|years?|months?|mahine)\b(?=.{0,20}(?:warranty|guarantee|garanti|chal)))/gi;
export function claimsAreKnown(reply, known, asked = '') {
  const have = latin(`${known} ${asked}`).toLowerCase().replace(/\s+/g, '');
  return (latin(reply).toLowerCase().match(CLAIMS) || []).every((w) => have.includes(w.replace(/\s+/g, '')));
}
export function spokenParts(text, { parts, question }) {
  const clean = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/[*_#`]/g, '').trim();
  const [open, ...rest] = clean.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const close = rest[rest.length - 1] || '';
  if (!open || rest.length !== 1 || open.length > 260 || close.length > 200) return null;
  const said = `${open} ${close}`;
  const given = `${parts.lead || ''} ${parts.head} ${parts.body} ${parts.ask}`;
  if (/(?:rs\.?|₹|rupee|rupay|%)\s*\d|\d\s*(?:rs\b|₹|rupee|rupay|%|\/-)/i.test(latin(said))) return null;
  if (!onlyKnownNumbers(said, `${given} ${question}`)) return null;
  if (PROMISE.test(latin(said))) return null;
  const denies = /\b(nahi|nahin|nai|not|no|don't|isn't|khatam|unavailable)\b/i.test(latin(said));
  if (parts.exact === denies) return null;
  return { open: denies && parts.head ? parts.head : open, close };
}
export async function speak({ chat, question, parts, history = [], shop = '' }) {
  const now = Date.now();
  spoke = spoke.filter((t) => now - t < 60_000);
  if (spoke.length >= SPEAK_A_MINUTE) return null;
  spoke.push(now);
  const system = `You work at the counter of Avatar Electricals and are chatting with a shopkeeper you know (${shortShop(shop) || 'a shop'}). The product lines with rates are already written and will be shown between your two lines.
Write exactly two lines and nothing else${/[\u0900-\u097F]/.test(question) ? ', in Hindi written in Devanagari script' : ''}:
Line 1: answer what was asked, warmly and directly, like a helpful person on WhatsApp. If the HEAD says the exact thing or size is not there, say that honestly.
Line 2: one short question that helps them choose or tells you the quantity.
Rules: same language and script as the shopkeeper (Hinglish in English letters, Hindi in Devanagari, or English)${parts.hi === false ? ': this shopkeeper writes English, so write English' : ''}. Say "ji" or "aap", never "tum". No rates or rupees, no stock quantity, no offer, no delivery promise, no product or size that is not below. No emoji, no bold, never mention AI. Never say the same thing in both lines.
Examples of the tone:
Shop: pankha hai? -> "Haan ji, ceiling, table aur exhaust sab tarah ke pankhe hain." / "Ghar ke liye chahiye ya dukaan ke liye?"
Shop: 9w bulb -> "Ji bilkul, 9w mein ye hain." / "White light chahiye ya warm, aur kitne piece?"
Shop: 20w batten -> "20w abhi nahi hai ji, 22w wali sabse paas hai." / "Ye chal jayegi?"`;
  const convo = history.slice(-4).map((m) => `${m.role === 'user' ? 'Shop' : 'You'}: ${String(m.content).slice(0, 160)}`).join('\n');
  const user = `${convo ? `Chat so far:\n${convo}\n\n` : ''}Shopkeeper: ${String(question).slice(0, 300)}\n\nHEAD: ${parts.lead ? `${parts.lead} ` : ''}${parts.head}\nLINES:\n${parts.body}\nASK: ${parts.ask}`;
  const r = await chat({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }], private: true, temperature: 0.6, maxTokens: 500, budgetMs: 4500, only: ['groq', 'cerebras', 'sambanova'], effort: 'low' });
  if (!r.ok) return null;
  const say = spokenParts(r.message?.content, { parts, question });
  return { reply: say ? `${parts.lead ? `${parts.lead}\n` : ''}${say.open}\n${parts.body}\n\n${say.close}` : null, usage: r.usage, provider: r.provider, model: r.model };
}
