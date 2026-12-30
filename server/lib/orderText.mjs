// Reads one typed, pasted or spoken order line: what is a count, what is a size, a rate, a list number or a return.
// Pure text only: the books come in through `opts`, so the phone can use the same rules with no signal.
//   opts.isBookCode(token)        true when the token is an item code in the books
//   opts.isBookUnit(token)        true when the books sell something in this unit ("bag", "ream")
//   opts.isBookSize(number, word) true when a product name says exactly this ("75 gsm", "200 pages")
//   opts.sizeOf(nouns, number)    true when a product with these words comes in this size
import { PIECE_SPELLINGS, DOZEN_SPELLINGS } from './orderUnits.mjs';
import { plainOrderText, latinDigits } from './orderWords.mjs';
import { SHOP_WORDS } from './shopWords.mjs';

const PIECE_SET = new Set(PIECE_SPELLINGS);
export const UNIT_WORDS = new Set([
  ...PIECE_SPELLINGS, ...DOZEN_SPELLINGS,
  'bundle', 'bundles', 'box', 'boxes', 'bx', 'packet', 'packets', 'pkt',
  'roll', 'rolls', 'coil', 'coils', 'mtr', 'mtrs', 'meter', 'meters', 'metre', 'metres', 'kg', 'kgs', 'set', 'sets',
  'pair', 'pairs', 'case', 'cases', 'carton', 'cartons', 'ctn', 'nos', 'no', 'unit', 'units', 'gross', 'peti', 'petis', 'eti',
  'bandal', 'bandals', 'bandle', 'bandles', 'pkts',
  'dibba', 'dibbe', 'dibbi', 'dabba', 'dabbe', 'dabbi', 'nag', 'nug',
]);
const NON_UNIT_SUFFIXES = new Set(['w', 'watt', 'watts', 'k', 'a', 'amp', 'amps', 'v', 'volt', 'volts', 'mm', 'ts', 'x', 'f']);
export const SPEC_WORDS = new Set([
  'core', 'cores', 'way', 'ways', 'pin', 'pins', 'hole', 'holes', 'module', 'modules', 'gang',
  'yard', 'yards', 'sqmm', 'burner', 'burners', 'star', 'blade', 'blades',
  'ltr', 'ltrs', 'litre', 'litres', 'liter', 'liters', 'lt', 'lts', 'l',
  'w', 'wt', 'wts', 'watt', 'watts', 'wat', 'wats', 'a', 'amp', 'amps', 'ampere', 'v', 'volt', 'volts', 'mm', 'cm', 'sq', 'k', 'modular',
  'hp', 'kva', 'ton', 'tons', 'inch', 'inches', 'ft', 'feet', 'foot', 'fit',
]);
export const COLOURS = new Set(['white', 'black', 'red', 'green', 'blue', 'yellow', 'grey', 'gray', 'silver', 'gold', 'golden', 'ivory', 'brown', 'pink', 'orange', 'purple', 'rose', 'copper', 'chrome', 'warm', 'cool', 'cold', 'day', 'daylight', 'natural', 'neutral', 'cw', 'ww', 'nw', 'dl', 'rgb']);
export const VARIANT_WORDS = new Set([
  ...COLOURS, 'light', 'matt', 'matte', 'glossy', 'colour', 'color', 'mm', 'sqmm', 'watt', 'inch', 'ft',
  'sq', 'square', 'rd', 'round', 'oval', 'flat', 'dome', 'small', 'big', 'large', 'medium', 'mini', 'jumbo',
]);
/** The word that says what the thing is. A line that says "socket" can never be a switch. */
export const NOUNS = new Set(['plate', 'switch', 'socket', 'regulator', 'indicator', 'fan', 'rod', 'heater', 'bulb', 'batten', 'panel', 'wire', 'cable', 'mcb', 'geyser', 'iron', 'mixer', 'grinder', 'tape', 'pipe', 'clip', 'holder', 'downlight', 'strip', 'bell', 'plug', 'tube', 'lamp', 'motor', 'pump', 'cooler', 'fuse', 'induction', 'driver', 'streetlight', 'chimney', 'kettle', 'toaster']);
export const nounOf = (word) => {
  const w = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
  const t = SHOP_WORDS.get(w) || w;
  return [t, t.replace(/e?s$/, ''), t.replace(/s$/, '')].find((x) => NOUNS.has(x)) || null;
};
const FAN_SWEEPS = new Set(['600', '900', '1050', '1200', '1400']);
const WIRE_SIZES = new Set(['0.5', '0.75', '1', '1.5', '2.5', '4', '6', '10', '16', '25', '35']);

const isUnit = (w) => UNIT_WORDS.has(String(w || '').toLowerCase());
const isSpecWord = (w) => SPEC_WORDS.has(String(w || '').toLowerCase());
export const plainLine = (line, opts = {}) => plainOrderText(line, { isUnit, isSpec: isSpecWord, ...opts })
  .replace(/(\d)\s*sq\.?\s*mm\b\.?/gi, '$1 sqmm')
  .replace(/^(?=.*\b(?:wires?|cables?|taar)\b)(.*\d)\s*sq\b\.?/i, '$1 sqmm');

// ---- things that are said, but are not the product and not the count ----
const word = (list) => `(?<![\\p{L}\\p{M}\\p{N}])(?:${list})(?![\\p{L}\\p{M}\\p{N}])`;
const NUM = '(\\d+(?:\\.\\d+)?)';
const CUR = '(?:₹|rs\\.?|inr|rupees?|rupaya|rupay|rupaye|rupiya|रु\\.?|रुपये|रुपए|रुपया|रूपये)';
const RATE = '(?:rate|net|nett|price|prise|bhav|bhaav|daam|mrp|amount|amt|cost|रेट|भाव|दाम|कीमत|मूल्य)';
const OF = '(?:\\s*(?:ka|ke|ki|का|के|की|wala|wale|wali|वाला|वाले|वाली|par|pe|पर|में|me|mein|hai|है))';
const PER = '(?:\\s*\\/-?|\\s*=)?(?:\\s*(?:per|prati|प्रति|each|\\/)\\s*[\\p{L}]*)?';
const LESS = '(?:discount|discunt|dicount|disc|dis|less|off|chhoot|chhut|choot|chhoot|छूट|डिस्काउंट|कम)';
const re = (s) => new RegExp(s, 'giu');
const RATES = [
  re(`(?:@|(?<![\\p{L}\\p{M}\\p{N}])(?:${RATE}|at))\\s*(?:is|hai|ka|है)?\\s*[:=@-]?\\s*${CUR}?\\s*${NUM}(?!\\.?\\d)\\s*${CUR}?${PER}${OF}?(?:\\s*${RATE})?(?!\\p{L})`),
  re(`(?<![\\p{L}\\p{M}\\p{N}])(?!(?<=\\d\\s*)(?:rup|रुप|रूप))${CUR}\\s*${NUM}(?!\\.?\\d)${PER}${OF}?(?:\\s*${RATE})?(?!\\p{L})`),
  re(`(?<![\\p{L}\\p{N}.])${NUM}\\s*(?:${CUR}|\\/-|\\/=)(?![\\p{L}\\p{M}\\p{N}])${PER}${OF}?(?:\\s*${RATE})?(?!\\p{L})`),
  re(`(?<![\\p{L}\\p{N}.])${NUM}${OF}\\s*${RATE}(?!\\p{L})`),
  re(`(?<![\\p{L}\\p{N}.])${NUM}\\s*(?:(?:per\\s+|\\/\\s*)(?:pcs?|piece|nos|unit|box|coil|dozen|peti|mtr)|each)(?!\\p{L})`),
];
const RATE_AFTER = re(`(?<![\\p{L}\\p{N}.])${NUM}\\s*${RATE}(?!\\p{L})`);
const DISCOUNTS = [
  re(`(?<![\\p{L}\\p{M}\\p{N}])${LESS}\\s*(?:of|is|ka|hai)?\\s*[:=-]?\\s*${NUM}(?!\\.?\\d)\\s*(?:%|percent|pratishat|प्रतिशत)?(?!\\p{L})`),
  re(`(?<![\\p{L}\\p{N}.])${NUM}\\s*(?:%|percent|pratishat|प्रतिशत)${OF}?(?:\\s*(?:${LESS}|gst|tax))?(?!\\p{L})`),
  re(`(?<![\\p{L}\\p{N}.])${NUM}${OF}?\\s*(?:discount|discunt|disc|off|chhoot|chhut|छूट|डिस्काउंट)(?!\\p{L})`),
];
const RETURNS = re(word('r\\s*/\\s*t|rtn|retn|retd|returned|returns|return|retun|ritarn|wapas|wapis|waapas|waapis|vapas|vapis|waps|vaapas|cancelled|canceled|cancel|cancil|cansal|radd|replacement|replace|exchange|kharab|defective|damaged|damage|minus|mat\\s+bhej\\p{L}*|nahi|nahin|nhi|not|hata\\s+do|hatao|hata\\s+dena|वापस|वापिस|वापसी|रिटर्न|कैंसिल|कैंसल|रद्द|नहीं|नही|मत|खराब|ख़राब|हटाओ|हटा\\s+दो'));

// Words of courtesy. They say nothing about the product, so they are read past.
const GIVE_DO = 'bhej|bhijwa|bhijva|de|kar|likh|daal|dal|laga|rakh|bana|bata|pahucha|भेज|भिजवा|दे|कर|लिख|डाल|लगा';
const POLITE = re(word([
  `(?:${GIVE_DO})\\s*(?:do|dena|dijiye|dijie|dijiyega|dijiega|dijiyo|dein|den|de|दो|देना|दीजिए|दीजिये|दें)`,
  'thank\\s+you', 'good\\s+(?:morning|afternoon|evening)', 'ram\\s+ram', 'jai\\s+\\p{L}+\\s+ki',
  'bhaiya|bhaiyya|bhaiyaa|bhayya|bhai|bhaisahab|bhaisaab|saab|sahab|sir|ji|madam|dada|uncle|hello|hey|hi|namaste|namaskar|thanks|dhanyawad|shukriya',
  'please|pls|plz|kindly|kripya|kripaya|zara|jara|bhejna|bhejo|bhejiye|bhejiyega|bhejdo|bhejdena|bhej|bhijwana|bhijwao|bhijwado|dena|dijiye|dijiyega|dedo|dedena|dede|dein|chahiye|chaiye|chahie|chahiyen|chaheye|chahiey|chaahiye|lagega|lagenge|lagenga|likhna|likho|likhlo|karna|karo|kardo|kijiye|mangwana|manga|mangta',
  'hai|hain|he|mujhe|hume|hamko|humko|mera|mere|hamara|ko|ka|ki|ke|aur|or|and|also|bhi|the|of|for|me|mein|we|i|need|want|wants|required|send|give|order|total|qty|qnty|quantity|only|sirf|bas|ok|okay|wala|wale|wali|ye|yeh|x',
  'भैया|भाई|भाईसाहब|सर|जी|साहब|नमस्ते|नमस्कार|धन्यवाद|कृपया|भेजना|भेजो|भेजिए|भेजिये|भेज|देना|दीजिए|दीजिये|चाहिए|चाहिये|लगेगा|लगेंगे|लिखो|लिखना|करना|करो|है|हैं|मुझे|हमें|को|का|की|के|और|भी|में|वाला|वाले|वाली|यह|ये|ऑर्डर|आर्डर|कुल|मात्रा|सिर्फ',
].join('|')));
// These also say nothing about the product, but the office should see them.
const DAY = '(?:0?[1-9]|[12]\\d|3[01])'; const MONTH = '(?:0?[1-9]|1[0-2])';
const DATED = '(?:(?:date|dated|dt|tarikh|दिनांक|तारीख)\\s*[.:-]*\\s*)';
const WHEN = re(word(`${DATED}?${DAY}([/.-])${MONTH}\\1(?:20)?\\d\\d|${DATED}${DAY}(?:[/.-]${MONTH})?`
  + `|${DAY}\\s*(?:st|nd|rd|th)?\\s*(?:january|february|march|april|june|july|august|september|october|november|december|jan|feb|apr|jun|jul|aug|sept?|oct|nov|dec)(?:\\s*,?\\s*20\\d\\d)?`
  + '|(?:(?:by|before|at)\\s+)?\\d{1,2}(?:[:.]\\d\\d)?\\s*(?:am|pm|baje|bje|बजे)(?:\\s*(?:tak|से|तक))?|\\d{1,2}:\\d\\d'
  + '|(?:within\\s+)?\\d{1,2}\\s*(?:din|days?|ghante|ghanta|hours?|hrs?|दिन|घंटे)(?:\\s+(?:me|mein|में|baad|tak|ke\\s+andar))?'
  + '|kal|aaj|abhi|parso|parson|subah|shaam|sham|dopahar|urgent|urgently|jaldi|asap|today|tomorrow|tonight|कल|आज|अभी|परसों|सुबह|शाम|जल्दी|तुरंत|अर्जेंट|अर्जेन्ट'));

// "10 ya 20" is a question for the office, not a count.
const EITHER = /(?<![\p{L}\d./-])(\d{1,4}(?:\s*(?:pcs?|pieces?|nos|coils?|box|peti|dozen))?)\s*(?:ya|yaa|या|or|to|se|से)\s*\d{1,4}(?![\d.]|\s*(?:\p{L}*\d|w\b|watts?\b|a\b|amps?\b|mm\b|sqmm\b|way\b|modules?\b|ltr\b|lit|feet\b|ft\b))/giu;
const CODE_WORD = /(?<!\p{L})(?:item\s*)?code\s*(?:no\.?)?\s*[:.-]?\s*(?=\p{L}{0,4}-?\d)/giu;
const tidy = (s) => s.replace(/\s+/g, ' ').trim();

/** The line without its rate, discount, return words and courtesy; each of the first three is kept as something to check. */
export function takeApart(plain, { dashIsMinus = true } = {}) {
  const checks = [];
  let isReturn = false;
  const when = [];
  let text = ` ${plain} `.replace(WHEN, (m) => { when.push(m); return ' '; });
  for (const r of DISCOUNTS) text = text.replace(r, (m) => { checks.push({ kind: 'rate', text: `he wrote "${tidy(m)}"` }); return ' '; });
  const rate = (m, n) => { checks.push({ kind: 'rate', text: `he wrote rate ${Number(n)}`, rate: Number(n) }); return ' '; };
  for (const r of RATES) text = text.replace(r, rate);
  text = text.replace(RATE_AFTER, (m, n, at, all) => (/(?<![\p{L}\d.])\d{1,3}(?![\p{L}\d.])/u.test(all.slice(0, at) + all.slice(at + m.length)) ? rate(m, n) : m));
  text = text.replace(RETURNS, (m) => { isReturn = true; checks.push({ kind: 'return', text: `he wrote "${tidy(m)}", so this may not be a new order` }); return ' '; });
  if (dashIsMinus && (text.match(/[-–−]\s?\d/g) || []).length === 1) {
    const minus = /(?<=^\s*|[^\s\-–−]\s+|\()[-–−](\d{1,4})(?![\d.]*\s*(?:\p{L}*\s*[-–−]|core|way|pin|module|mm|sqmm|w\b|a\b))/u.exec(text);
    if (minus) checks.push({ kind: 'qty', text: `he wrote "${minus[0]}": is it a minus?` });
  }
  text = text.replace(EITHER, (m, first) => { checks.push({ kind: 'qty', text: `he wrote "${tidy(m)}": how many?` }); return first; });
  text = tidy(text.replace(CODE_WORD, ' ').replace(POLITE, ' '));
  // "wall fan do" is two fans, "wall fan 2 do" is "give two".
  const two = /\s(?:do|दो)$/iu.exec(text);
  if (two) {
    text = text.slice(0, two.index);
    const t = text.split(/\s+/);
    if (!t.some((w, i) => /^\d{1,3}$/.test(w) && !isSpecWord(t[i + 1]))) { text += ' 2'; checks.push({ kind: 'qty', text: `by "${two[0].trim()}", did he mean 2?` }); }
  }
  if (/^[\s!?.,:;'"()\-–]*$/.test(text)) text = '';
  return { text, checks, isReturn, when };
}

export function stripQuotedRate(line) {
  return String(line || '').replace(/\s*@\s*\d+(?:\.\d+)?\s*(?:\/-|\/-?\s*)?/gi, ' ').trim();
}

// ---- list numbers ----
const MARKED = /^\s*(?:(?:(?:s\.?\s*no|sr\.?\s*no|sl\.?\s*no|sr|sl)[\s.:]*|#\s*)(\d{1,3})(?:\s*[)\].:-]|(?=\s))|(\d{1,3})\s*[/>](?=\s)|(\d{1,3})\s*[)\]:]|(\d{1,3})\s*\.(?=\s|\d{4,6}(?!\d)|\p{L})|(?:[a-h]|i{1,3}|iv|vi{0,3}|ix|x)\s*\))\s*(?=\S)/iu;
const BRACKETED = /^\s*[([]\s*(\d{1,2})\s*[)\]]\s*(?=\S)/;
const BARE = /^\s*#?(\d{1,2})(?:\s*[-–]\s*|\s+)(?=\S)/;
const hasCount = (body, opts) => splitParts(body).some((p) => parseText(takeApart(plainLine(p, { endNumbers: true })).text, opts).some((s) => s.qty != null));

/** A copied chat line starts with its time and who sent it: "[28/12, 10:15 am] Ramesh: 31001 10". That is no part of the order. */
export function withoutStamp(raw) {
  const s = String(raw ?? '');
  const m = /^\s*(?:\[[^\]]*\d{1,2}[:.]\d{2}[^\]]*\]\s*|\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4},?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:[ap]\.?\s?m\.?)?\s*[-–]\s*)(?:([^:\n]{1,60}):\s*)?/iu.exec(s);
  return m ? { text: s.slice(m[0].length), sender: (m[1] || '').trim() } : { text: s, sender: '' };
}

/** Each line without its bullet or list number. A bare "1 ", "2 ", "3 " is a list number only when the lines count up and still have a count of their own. */
export function withoutListNumbers(lines, opts = {}) {
  const out = lines.map((raw) => {
    const line = latinDigits(withoutStamp(raw).text).replace(/^\s*(?:[•●▪‣◦·→➤✓*>]+|[-–]+(?=\s))\s*(?=\S)/u, '');
    const m = MARKED.exec(line);
    if (m) return { body: line.slice(m[0].length), listed: true, checks: [] };
    const b = BRACKETED.exec(line);
    if (b && hasCount(line.slice(b[0].length), opts)) return { body: line.slice(b[0].length), listed: true, checks: [] };
    return { body: line.trim(), listed: false, checks: [] };
  });
  let run = [];
  const close = () => {
    if (run.length >= 2) {
      const counted = run.filter((r) => hasCount(r.rest, opts)).length;
      for (const r of run) {
        if (counted) Object.assign(out[r.i], { body: r.rest, listed: true });
        else out[r.i].checks.push({ kind: 'qty', text: `is "${r.n}" the quantity or only the number of the line?` });
      }
    }
    run = [];
  };
  out.forEach((o, i) => {
    if (!o.body) return;
    const m = o.listed ? null : BARE.exec(o.body);
    const rest = m ? o.body.slice(m[0].length) : '';
    const n = m && !isUnit(rest.split(/[\s.]/)[0]) && !isSpecWord(rest.split(/[\s.]/)[0]) ? Number(m[1]) : null;
    if (n !== null && n === run.length + 1) { run.push({ i, n, rest }); return; }
    close();
    if (n === 1) run.push({ i, n, rest });
  });
  close();
  return out;
}

// ---- several items on one line ----
/** Cuts a line at commas and joining words. "1,000" stays one number. */
export function splitParts(line) {
  let s = String(line || '').replace(/\b(hundred|thousand)\s+and\s+(?=(?:[a-z]+(?:ty|teen|en)|one|two|three|four|five|six|eight|nine|twelve)(?:\s+(?:one|two|three|four|five|six|seven|eight|nine))?\s*(?:$|[,;]|pcs?\b|pieces?\b|nos\b))/gi, '$1 ')
    .replace(/(?<![\d,])\d{1,3}(?:,\d{2,3})*,\d{3}(?![\d,]\d)(?!\d)/g, (n) => n.replace(/,/g, ''));
  if (/^\s*1\)|\s2\)\s*\S/.test(s)) s = s.replace(/\s+\d{1,2}\)\s*(?=\S)/g, ' , ');
  else if (/^\s*1\.\s|\s2\.\s+\S/.test(s)) s = s.replace(/\s+\d{1,2}\.\s+(?=\S)/g, ' , ');
  s = s.replace(MARKED, '');
  // "bulb 9w 10 rate 55 batten 5 rate 170": a rate closes its item when a new item with a count comes after it.
  for (const r of [...DISCOUNTS, ...RATES]) {
    s = s.replace(r, (m, ...a) => {
      const all = a[a.length - 1]; const at = a[a.length - 2]; const rest = all.slice(at + m.length);
      const opens = /^\s*(?:\d{4,6}(?!\d)|(?!disc|less|rate|off)\p{L}{3,}.*\d)/iu.test(rest);
      return opens && /(?:^|\s)\d{1,4}\s*(?:pcs?|pieces?|nos|coils?|box|peti|dozen)?\s*$/i.test(all.slice(0, at)) && /[\p{L}\d]\s*\d/u.test(all.slice(0, at)) ? `${m} , ` : m;
    });
  }
  const out = [];
  for (const p of s.split(/[,;،、।|\n]+/)) {
    // "x aur y" is two items only when both sides have a number, so a name with "&" in it stays whole.
    const bits = p.split(/(\s+(?:aur|and|tatha|evam|plus|और|तथा|एवं|&)\s+|\s+\+\s*(?=\p{L}|\d{4,6}(?!\d)))/iu);
    let cur = bits[0];
    for (let i = 1; i < bits.length; i += 2) {
      if (numberSaid(cur) && numberSaid(bits[i + 1])) { out.push(cur); cur = bits[i + 1]; } else cur += bits[i] + bits[i + 1];
    }
    out.push(cur);
  }
  return out.map(tidy).filter(Boolean);
}
const numberSaid = (s) => /\d|\s(?:do|दो)$/iu.test(plainLine(s, { endNumbers: true, loose: true }));

function normalizePunctuation(line) {
  return line.replace(/(?<!\d)\.(?!\d)/g, ' ').replace(/\.(?=\s|$)/g, ' ').replace(/[,()[\]{}_:;!?"“”]/g, ' ').replace(/(?<=\p{L})\s*[*×]\s*(?=\d)|(?<=\d)[*×](?=\d)|(?<=\p{L}{2})\/(?=\d)/gu, ' ').replace(/[-–−]/g, ' ')
    .replace(/(^|[^\d\s]\s+|\d{4,6}\s+|\d\p{L}+\s+)[x*×]\s*(?=\d)/giu, '$1').replace(/\s+/g, ' ').trim();
}
function splitGluedUnit(token) {
  const m = token.match(/^(\d+(?:\.\d+)?)([a-zA-Z]+)$/);
  if (!m) return [token];
  const suffix = m[2].toLowerCase();
  return NON_UNIT_SUFFIXES.has(suffix) || !UNIT_WORDS.has(suffix) ? [token] : [m[1], m[2]];
}
const isNumber = (t) => /^\d+(\.\d+)?$/.test(t || '');

/** What a size or colour word is about, so a new one can take the place of the old one. */
function variantKinds(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i].toLowerCase();
    const glued = /^(\d+(?:\.\d+)?)([a-z]+)$/.exec(t);
    if (glued && (SPEC_WORDS.has(glued[2]) || glued[2] === 'm')) out.push({ at: [i], kind: specKind(glued[2]), size: true });
    else if (isNumber(t) && isSpecWord(tokens[i + 1])) { out.push({ at: [i, i + 1], kind: specKind(tokens[i + 1].toLowerCase()), size: true }); i += 1; }
    else if (/^\d+\/\d+$/.test(t)) out.push({ at: [i], kind: 'bare', size: true });
    else if (isNumber(t)) out.push({ at: [i], kind: /^\d{4,}$/.test(t) && !FAN_SWEEPS.has(t) ? 'code' : 'bare', size: true });
    else if (COLOURS.has(t)) out.push({ at: [i], kind: 'colour' });
    else if (VARIANT_WORDS.has(t) || SPEC_WORDS.has(t)) out.push({ at: [i], kind: 'shape' });
    else out.push({ at: [i], kind: 'word' });
  }
  return out;
}
export function specKind(u) {
  const s = String(u).toLowerCase();
  if (/^(w|wts?|wats?|watts?)$/.test(s)) return 'w';
  if (/^(a|amps?|ampere)$/.test(s)) return 'a';
  if (/^(l|lts?|ltrs?|lit(re|er)s?)$/.test(s)) return 'l';
  if (/^(ft|feet|foot|fit)$/.test(s)) return 'ft';
  if (/^(inch|inches|in)$/.test(s)) return 'inch';
  if (/^(sqmm|sq)$/.test(s)) return 'sqmm';
  if (/^(m|modules?|modular)$/.test(s)) return 'module';
  if (/^volts?$|^v$/.test(s)) return 'v';
  return s.replace(/s$/, '');
}
export const isVariantOnly = (text) => {
  const tokens = tidy(String(text || '')).split(' ').filter(Boolean);
  const kinds = variantKinds(tokens);
  return tokens.length > 0 && kinds.every((k) => k.kind !== 'word' && k.kind !== 'code') && !(tokens.length === 1 && tokens[0].toLowerCase() === 'light');
};
/** "led bulb 9w" + "12w" = "led bulb 12w"; "ceiling fan brown" + "white" = "ceiling fan white". */
export function carryOver(base, own) {
  const b = tidy(String(base || '')).split(' ').filter(Boolean); const o = tidy(String(own || '')).split(' ').filter(Boolean);
  if (!b.length) return o.join(' ');
  const mine = variantKinds(o);
  const kinds = new Set(mine.map((k) => k.kind));
  const drop = new Set(variantKinds(b).filter((k) => k.kind === 'code' || kinds.has(k.kind)
    || (kinds.has('bare') && k.size) || (k.kind === 'bare' && mine.some((m) => m.size))).flatMap((k) => k.at));
  return [...b.filter((_, i) => !drop.has(i)), ...o].join(' ');
}

const FREE = /\b(?:foc|free|muft|scheme)\b|(?<![\p{L}\p{M}])(?:फ्री|मुफ्त|स्कीम)(?![\p{L}\p{M}])/iu;

/** Items and counts of one cleaned part of a line. Each has `said`, its own piece of the text. */
export function parseText(input, opts = {}) {
  let line = String(input || '').trim();
  if (!line) return [];
  const { isBookCode = null, sizeOf = () => false, isBookUnit = () => false, isBookSize = () => false } = opts;
  const isUnit = (w) => UNIT_WORDS.has(String(w || '').toLowerCase()) || (!!w && isBookUnit(w));
  let focQty = 0, focNote = null;
  const checks = [];
  const free = FREE.test(line);
  const gift = line.match(/(?<![\p{L}\d.])(\d{1,3})\s*(pcs?|pce|pec|piece|box|bx|peti)?\s*(?:with\s+)?(\d{1,3})\s*(?:pcs?|pce|pec|piece)?\s*(?:foc|free|muft|फ्री|मुफ्त)(?!\p{L})/iu);
  if (gift) line = `${line.slice(0, gift.index)} ${gift[1]}+${gift[3]} ${gift[2] || ''} free ${line.slice(gift.index + gift[0].length)}`;
  const plus = line.match(/(\d+)\s*\+\s*(\d+)\s*(pcs?|pce|pec|piece|box|bx|peti)?\s*(?=(?:with\s+)?(?:foc|free|muft|scheme|फ्री|मुफ्त|स्कीम)|$)/iu);
  if (plus && (free || plus.index > 0)) {
    focQty = Number(plus[2]);
    focNote = `+${focQty} FOC`;
    line = `${line.slice(0, plus.index)} ${plus[1]}${plus[3] ? ` ${plus[3]}` : ''} ${line.slice(plus.index + plus[0].length)}`;
    checks.push({ kind: 'rate', text: `he wrote "${tidy(plus[0])}": ${focQty} free` });
  } else if (free) {
    focNote = 'FOC (free of cost)';
    checks.push({ kind: 'rate', text: `he wrote "${tidy(FREE.exec(line)[0])}"` });
  }
  if (free) line = line.replace(/\bwith\s+scheme\b/i, ' ').replace(FREE, ' ');
  const done = (segs) => segs.map((s, i, all) => ({ raw: input, itemText: '', qty: null, unit: null, checks: [], ...s, itemText: tidy(s.itemText || ''), focQty: i === all.length - 1 ? focQty : 0, focNote: i === all.length - 1 ? focNote : null }))
    .map((s, i, all) => ({ ...s, checks: [...(s.checks || []), ...(i === all.length - 1 ? checks : [])] }));

  const paren = line.match(/\((\d+)\)/);
  // "Jwala Max 2 (10)" is ten; when a count stands outside the brackets too, the number in them is read like any other.
  const outside = paren ? `${line.slice(0, paren.index)} \u0000 ${line.slice(paren.index + paren[0].length)}` : '';
  const counted = /\u0000\s*\d+(?![\d.]|\s*\p{L})/u.test(outside) || /(?<![\p{L}\d])\d{4,6}\s+\d{1,3}(?![\d.])/u.test(outside) || outside.split(/\s+/).some((t, i, all) => isNumber(t) && isUnit(all[i + 1]));
  const forced = paren && paren[1].length <= 3 && !counted ? Number(paren[1]) : null;
  if (isBookCode) line = line.split(/\s+/).map((t) => (/\d/.test(t) && t.includes('-') && isBookCode(t) ? t.replace(/-/g, '\u2011') : t)).join(' ');
  const tokens = normalizePunctuation(line).split(/\s+/).filter(Boolean).flatMap((t) => (t.includes('\u2011') ? [t.replace(/\u2011/g, '-')] : splitGluedUnit(t)));
  if (!tokens.length) return [];
  const without = (...idx) => tokens.filter((_, i) => !idx.includes(i)).join(' ');
  const unitAfter = (i) => isUnit(tokens[i + 1]);
  if (forced != null) {
    const at = tokens.findIndex((t) => /^\d+$/.test(t) && Number(t) === forced);
    const u = at >= 0 && unitAfter(at) ? at + 1 : -1;
    return done([{ itemText: without(at, u), qty: forced, unit: u >= 0 ? tokens[u] : null }]);
  }

  const known = (t) => (isBookCode ? !!isBookCode(t) : null);
  const codeAt = tokens.map((t, i) => {
    if (isSpecWord(tokens[i + 1]) || (unitAfter(i) && !(known(t) === true && !tokens.some((o, k) => k !== i && isNumber(o))))) return false;
    if (/^\d{4,}$/.test(t)) return !(FAN_SWEEPS.has(t) && known(t) !== true);
    return /\d/.test(t) && (t.length >= 3 && known(t) === true || (i > 0 && known(`${tokens[i - 1]}-${t}`) === true));
  });
  // A big round number after the product is a count, unless the books say it is a code or a size.
  const nounsIn = (from, to) => tokens.slice(from, to).map(nounOf).filter(Boolean);
  tokens.forEach((t, i) => {
    if (!codeAt[i] || known(t) !== false || Number(t) % 50 || t.length > 5 || (i !== 0 && i !== tokens.length - 1)) return;
    if (tokens.some((o, k) => k !== i && known(o))) codeAt[i] = false;
    else if (i === 0) return;
    else if (!sizeOf(nounsIn(0, i), t)) { codeAt[i] = false; checks.push({ kind: 'qty', text: `is ${t} the quantity?` }); }
  });

  const codes = tokens.map((_, i) => i).filter((i) => codeAt[i]);
  if (codes.length > 1 && codes[0] === 0) {
    return done(codes.flatMap((from, k) => {
      const seg = tokens.slice(from, codes[k + 1] ?? tokens.length).join(' ');
      return parseText(seg, opts).map((s) => ({ ...s, said: seg }));
    }));
  }

  const isMetre = (i) => /^m(e?t(er|re)?|tr)s?$/i.test(tokens[i + 1] || '');
  let nums = tokens.map((_, i) => i).filter((i) => isNumber(tokens[i]) && !codeAt[i] && !isSpecWord(tokens[i + 1]) && !(tokens[i + 1] && isBookSize(tokens[i], tokens[i + 1])));
  // A number with a point and no unit is a size ("wire 1.5"), and so is a fan sweep.
  nums = nums.filter((i) => unitAfter(i) || !(/\./.test(tokens[i]) || (FAN_SWEEPS.has(tokens[i]) && nounsIn(0, tokens.length).includes('fan'))));
  // A bare number that is a size of the product, with a count still to come, is the size.
  nums = nums.filter((i, k) => {
    if (unitAfter(i) || k === nums.length - 1) return true;
    const from = k ? nums[k - 1] + 1 : 0;
    const own = tokens.slice(from, i); const next = tokens.slice(i + 1, nums[k + 1]);
    if (own.some((t) => /\d/.test(t)) || next.some((t) => /\d/.test(t))) return true;
    const before = own.map(nounOf).filter(Boolean); const after = next.map(nounOf).filter(Boolean);
    if (before.length && after.length) return true;
    if (!before.length && !after.length) return true;
    const nouns = before.length ? before : after;
    if (after.length && k === 0 && i === 0 && !unitAfter(nums[k + 1]) && nums[k + 1] !== tokens.length - 1) return true;
    if (sizeOf(nouns, tokens[i])) return false;
    return !((nouns.includes('wire') || nouns.includes('cable')) && WIRE_SIZES.has(tokens[i]) && (nounOf(tokens[i - 1]) || nounOf(tokens[i + 1])));
  });
  if (nums.length === 0) {
    const at = [tokens.length - 1, 0].find((i) => tokens.length > 1 && PIECE_SET.has(tokens[i].toLowerCase()));
    if (at !== undefined && !tokens.some((t) => /^(per|rate|each)$/i.test(t))) return done([{ itemText: without(at), unit: tokens[at] }]);
    return done([{ itemText: tokens.join(' ') }]);
  }
  const single = (i) => {
    const u = unitAfter(i) ? i + 1 : i > 0 && isUnit(tokens[i - 1]) ? i - 1 : -1;
    const half = !Number.isInteger(Number(tokens[i])) && !/^(kg|kgs|m\w*|doz\w*|d[az]\w*|dar\w*|der\w*|gross)$/i.test(tokens[u] || '');
    return done([{ itemText: without(i, u), qty: Number(tokens[i]), unit: u >= 0 ? tokens[u] : null, bare: u < 0, checks: half ? [{ kind: 'qty', text: `is ${tokens[i]} the quantity or a size?` }] : [] }]);
  };
  const endsWithCount = tokens.slice(nums[nums.length - 1] + 1).every(isUnit);
  const extra = [];
  // Two counts with nothing between them ("bulb 9 100 pcs", "5 coil 90 mtr") are one product: the last is the count, unless it is a length.
  // After a code, a size or a count with its unit, one more bare number ("31001 10 55") is a rate or a doubt, never the count.
  for (let k = nums.length - 2; k >= 0; k--) {
    const [a, b] = [nums[k], nums[k + 1]];
    if (tokens.slice(a + 1, b).some((t, j) => !isUnit(t) && !(isNumber(t) && !codeAt[a + 1 + j]))) continue;
    const after = tokens[b + (unitAfter(b) ? 2 : 1)];
    if (a > 0 && after && !isNumber(after) && !isSpecWord(after)) continue; // a new product starts at b
    if (isMetre(b) && !isMetre(a) && unitAfter(a)) { nums.splice(k + 1, 1); continue; }
    const from = k ? nums[k - 1] + 1 : 0;
    if (!unitAfter(b) && (unitAfter(a) || (Number(tokens[b]) >= 500 && Number(tokens[b]) >= 20 * Number(tokens[a])) || (a > from && tokens.slice(from, a).some((t) => /\d/.test(t))))) {
      checks.push({ kind: 'qty', text: `he also wrote ${tokens[b]}: is it the rate or the quantity?` });
      nums.splice(k + 1, 1); extra.push(b);
    } else nums.splice(k, 1);
  }
  if (extra.length) return parseText(tokens.filter((_, i) => !extra.includes(i)).join(' '), opts).map((s, i, all) => ({ ...s, raw: input, focQty: i === all.length - 1 ? focQty : 0, focNote: i === all.length - 1 ? focNote : null, checks: [...s.checks, ...(i === all.length - 1 ? checks : [])] }));
  if (nums.length > 1 && nums[0] === 0 && endsWithCount) {
    if (!unitAfter(0)) nums.shift(); // it stays in the name, where a number that fits nothing is shown
    else if (nums.length === 2 && !unitAfter(nums[1])) return single(0);
  }
  if (nums.length === 1) return single(nums[0]);

  const segs = [];
  if (nums[0] === 0 && !endsWithCount) {
    for (let k = 0; k < nums.length; k += 1) {
      const i = nums[k]; const to = nums[k + 1] ?? tokens.length;
      const u = unitAfter(i) ? tokens[i + 1] : null;
      segs.push({ itemText: tokens.slice(i + (u ? 2 : 1), to).join(' '), qty: Number(tokens[i]), unit: u, bare: !u, said: tokens.slice(i, to).join(' ') });
    }
  } else {
    let from = 0;
    for (let k = 0; k < nums.length; k += 1) {
      const i = nums[k]; const u = unitAfter(i) ? tokens[i + 1] : null;
      const to = k === nums.length - 1 ? tokens.length : i + (u ? 2 : 1);
      const lead = !u && i > from && isUnit(tokens[i - 1]) ? i - 1 : -1;
      const own = tokens.slice(from, to).filter((_, j) => from + j !== i && from + j !== (u ? i + 1 : lead));
      segs.push({ itemText: own.join(' '), qty: Number(tokens[i]), unit: u || (lead >= 0 ? tokens[lead] : null), bare: !u && lead < 0, said: tokens.slice(from, to).join(' ') });
      from = to;
    }
  }
  let base = '';
  for (const s of segs) {
    if (base && s.itemText && isVariantOnly(s.itemText)) { s.said = `${base} › ${s.said}`; s.itemText = carryOver(base, s.itemText); }
    if (!s.itemText) s.checks = [{ kind: 'qty', text: `${s.qty} of what?` }];
    base = s.itemText || base;
  }
  return done(segs);
}

/** One line cut into its parts, each cleaned, with what was taken out. */
export function readParts(body, { dashIsMinus = true, split = true } = {}) {
  const parts = [];
  for (const raw of split ? splitParts(body) : [String(body || '').trim()]) {
    const plain = plainLine(raw, { endNumbers: true, loose: split });
    const part = { raw, plain, ...takeApart(plain, { dashIsMinus }) };
    if (/\bsath\b/i.test(raw) && !/\bsath\b/i.test(plain)) part.checks.push({ kind: 'qty', text: 'is "sath" 60 or 7?' });
    const prev = parts[parts.length - 1];
    if (!part.text && part.checks.length && prev?.text) { prev.checks.push(...part.checks); prev.isReturn ||= part.isReturn; prev.raw += `, ${raw}`; continue; }
    parts.push(part);
  }
  return parts;
}

/** The items of one line, part by part: a part that only gives a size or colour is about the product before it. */
export function readItems(parts, opts = {}) {
  const out = [];
  let base = '';
  for (const p of parts) {
    if (!p.text) continue;
    const segs = parseText(p.text, opts);
    const many = segs.length > 1;
    for (const s of segs.length ? segs : [{ raw: p.text, itemText: p.text, qty: null, unit: null, focQty: 0, focNote: null, checks: [] }]) {
      const prev = out[out.length - 1];
      let said = many && s.said ? s.said : p.raw;
      if (!many && prev && parts.length > 1) {
        if (!prev.itemText && prev.qty != null && s.itemText && s.qty == null && !p.isReturn) {
          Object.assign(prev, { ...s, qty: prev.qty, unit: prev.unit, bare: prev.bare, raw: `${prev.raw}, ${said}`, checks: [...prev.checks.filter((c) => !/ of what\?$/.test(c.text)), ...p.checks, ...(s.checks || [])] });
          base = prev.itemText; continue;
        }
        if (!s.itemText && s.qty != null && prev.qty != null && !prev.isReturn && !p.isReturn) {
          Object.assign(prev, { raw: `${prev.raw}, ${said}`, checks: [...prev.checks, ...p.checks, { kind: 'qty', text: `he also wrote ${s.qty}${s.unit ? ` ${s.unit}` : ''}: is it the rate or the quantity?` }, ...(s.checks || []).filter((c) => !/ of what\?$/.test(c.text))] }); continue;
        }
        if (!s.itemText && s.qty != null && prev.qty == null) { Object.assign(prev, { qty: s.qty, unit: s.unit, bare: s.bare, raw: `${prev.raw}, ${said}`, checks: [...prev.checks, ...p.checks, ...s.checks] }); continue; }
        if (s.itemText && isVariantOnly(s.itemText)) {
          if (s.qty == null && !s.unit) { Object.assign(prev, { itemText: `${prev.itemText} ${s.itemText}`, raw: `${prev.raw}, ${said}`, checks: [...prev.checks, ...p.checks, ...s.checks] }); base = prev.itemText; continue; }
          if (prev.qty == null && prev.part === out.length - 1 && !prev.isReturn) out.pop();
          said = `${base} › ${said}`;
          s.itemText = carryOver(base, s.itemText);
        }
      }
      const item = { ...s, raw: said, checks: [...(s.checks || []), ...(many && s !== segs[segs.length - 1] ? p.checks.filter((c) => c.kind === 'return') : p.checks)], isReturn: p.isReturn, part: out.length };
      if (!item.itemText && item.qty != null) item.checks.push({ kind: 'qty', text: `${item.qty} of what?` });
      if (item.isReturn) Object.assign(item, { returned: item.qty, qty: null });
      out.push(item);
      if (item.itemText) base = item.itemText;
    }
  }
  return out;
}
