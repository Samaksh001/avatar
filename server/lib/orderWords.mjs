// How a typed or spoken order line is cleaned before it is read: Hindi digits, Hindi words and number words.

const PLAIN = {
  // units
  पीस: 'pcs', पीसेस: 'pcs', पिस: 'pcs', नग: 'nag', दर्जन: 'dozen', दर्ज़न: 'dozen', डज़न: 'dozen', डजन: 'dozen', पेटी: 'peti', पेटियां: 'peti',
  डिब्बा: 'dibba', डिब्बे: 'dibba', डब्बा: 'dabba', डब्बे: 'dabba', बॉक्स: 'box', बाक्स: 'box', पैकेट: 'packet', पैकिट: 'packet', बंडल: 'bundle', रोल: 'roll', कॉइल: 'coil', सेट: 'set', जोड़ी: 'pair', जोड़ी: 'pair',
  मीटर: 'meter', किलो: 'kg', वाट: 'watt', वॉट: 'watt', लीटर: 'litre', एमएम: 'mm', एम्पियर: 'amp', एंपियर: 'amp', इंच: 'inch',
  // products
  एलईडी: 'led', बल्ब: 'bulb', बैटन: 'batten', बैटेन: 'batten', बेटन: 'batten', पैनल: 'panel', ट्यूब: 'tube', लाइट: 'light', लाईट: 'light', पंखा: 'fan', पंखे: 'fan', फैन: 'fan', फेन: 'fan', सीलिंग: 'ceiling',
  टेबल: 'table', दीवार: 'wall', वॉल: 'wall', एग्जॉस्ट: 'exhaust', रेगुलेटर: 'regulator', रेग्युलेटर: 'regulator', स्विच: 'switch', सॉकेट: 'socket', साकेट: 'socket', प्लग: 'plug', होल्डर: 'holder', प्लेट: 'plate', तार: 'wire', वायर: 'wire', केबल: 'cable',
  एमसीबी: 'mcb', गीजर: 'geyser', गीज़र: 'geyser', प्रेस: 'iron', पाइप: 'pipe', टेप: 'tape', क्लिप: 'clip', नोवा: 'nova', टॉप: 'top',
  // colours
  सफेद: 'white', सफ़ेद: 'white', व्हाइट: 'white', वाइट: 'white', काला: 'black', ब्लैक: 'black', भूरा: 'brown', ब्राउन: 'brown', लाल: 'red', रेड: 'red', हरा: 'green', ग्रीन: 'green', नीला: 'blue', ब्लू: 'blue', पीला: 'yellow', येलो: 'yellow', वार्म: 'warm', कूल: 'cool',
};
const HINDI = new Map(Object.entries(PLAIN).map(([k, v]) => [k.normalize('NFC'), v]));

const NUMBERS = new Map(Object.entries({
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5, che: 6, chhe: 6, chah: 6, chhah: 6, saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, das: 10, dus: 10,
  gyarah: 11, gyara: 11, barah: 12, baarah: 12, terah: 13, chaudah: 14, choudah: 14, pandrah: 15, pandra: 15, solah: 16, satrah: 17, atharah: 18, attharah: 18, unnis: 19, bees: 20, bis: 20,
  ikkis: 21, bais: 22, baees: 22, teis: 23, chaubis: 24, chobis: 24, pachees: 25, pachis: 25, chhabbis: 26, sattais: 27, atthais: 28, untis: 29, tees: 30, tis: 30, battis: 32, paintis: 35, chhattis: 36, chalis: 40, chalees: 40,
  bayalis: 42, paintalis: 45, adtalis: 48, pachas: 50, pachaas: 50, pachpan: 55, saath: 60, sath: 60, painsath: 65, sattar: 70, bahattar: 72, pachhattar: 75, pachattar: 75, assi: 80, pachasi: 85, nabbe: 90, pachanve: 95, ninyanve: 99,
  chabbis: 26, satais: 27, athais: 28, attais: 28, unatis: 29, untees: 29, ikattis: 31, iktis: 31, battees: 32, tentis: 33, taintis: 33, chautis: 34, chauntis: 34, saintis: 37, adtis: 38, artis: 38, untalis: 39, unchalis: 39,
  iktalis: 41, bayalees: 42, tentalis: 43, taintalis: 43, chavalis: 44, chauvalis: 44, paintalees: 45, chhiyalis: 46, saintalis: 47, artalis: 48, unchas: 49, unanchas: 49, ikyavan: 51, ikyawan: 51, bavan: 52, bawan: 52, tirpan: 53, tirepan: 53, chauvan: 54, chauwan: 54,
  chhappan: 56, chappan: 56, sattavan: 57, sattawan: 57, athavan: 58, atthavan: 58, unsath: 59, iksath: 61, basath: 62, tirsath: 63, chausath: 64, chhiyasath: 66, sadsath: 67, sarsath: 67, adsath: 68, arsath: 68, unhattar: 69, ikhattar: 71, tihattar: 73, chauhattar: 74, chhihattar: 76, satattar: 77, athattar: 78, unasi: 79,
  ikyasi: 81, bayasi: 82, tirasi: 83, chaurasi: 84, chhiyasi: 86, satasi: 87, athasi: 88, navasi: 89, ikyanve: 91, bayanve: 92, tiranve: 93, chauranve: 94, chhiyanve: 96, sattanve: 97, athanve: 98, ninyanbe: 99, seventeen: 17, nineteen: 19,
  sau: 100, lakh: 100000, lac: 100000, hazar: 1000, hazaar: 1000, hajar: 1000, hajaar: 1000,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, eighteen: 18, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000,
  एक: 1, दो: 2, तीन: 3, चार: 4, पांच: 5, पाँच: 5, छह: 6, छः: 6, छ: 6, छे: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12, तेरह: 13, चौदह: 14, पंद्रह: 15, पन्द्रह: 15, सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19, बीस: 20,
  इक्कीस: 21, बाईस: 22, तेईस: 23, चौबीस: 24, पच्चीस: 25, छब्बीस: 26, सत्ताईस: 27, अट्ठाईस: 28, उनतीस: 29, तीस: 30, इकतीस: 31, तैंतीस: 33, चौंतीस: 34, सैंतीस: 37, अड़तीस: 38, उनतालीस: 39, इकतालीस: 41, बयालीस: 42, तैंतालीस: 43, चौवालीस: 44, छियालीस: 46, सैंतालीस: 47, उनचास: 49, इक्यावन: 51, बावन: 52, तिरपन: 53, चौवन: 54, छप्पन: 56, सत्तावन: 57, अट्ठावन: 58, उनसठ: 59, बासठ: 62, चौंसठ: 64, पैंसठ: 65, चौरासी: 84, पचासी: 85, पंचानवे: 95, निन्यानवे: 99, लाख: 100000, बत्तीस: 32, पैंतीस: 35, छत्तीस: 36, चालीस: 40, पैंतालीस: 45, अड़तालीस: 48, पचास: 50, पचपन: 55, साठ: 60, सत्तर: 70, बहत्तर: 72, पचहत्तर: 75, अस्सी: 80, नब्बे: 90, सौ: 100, हज़ार: 1000, हजार: 1000,
}).map(([k, v]) => [k.normalize('NFC'), v]));
const TIMES = new Set([100, 1000, 100000]);
// "dhai sau" is 250 and "dedh sau" 150; "sava", "paune" and "sadhe" change the number after them: "paune do sau" is 175.
const PARTS = new Map(Object.entries({ dhai: 2.5, dhaai: 2.5, adhai: 2.5, dedh: 1.5, derh: 1.5, ded: 1.5, dhed: 1.5, aadha: 0.5, adha: 0.5, half: 0.5, ढाई: 2.5, ढाइ: 2.5, अढ़ाई: 2.5, डेढ़: 1.5, डेढ: 1.5, आधा: 0.5 }).map(([k, v]) => [k.normalize('NFC'), v]));
const SHIFTS = new Map(Object.entries({ sava: 0.25, sawa: 0.25, savaa: 0.25, paune: -0.25, pone: -0.25, pauna: -0.25, sadhe: 0.5, saadhe: 0.5, sade: 0.5, saade: 0.5, sarhe: 0.5, सवा: 0.25, पौने: -0.25, पौना: -0.25, साढ़े: 0.5, साढे: 0.5 }).map(([k, v]) => [k.normalize('NFC'), v]));
// These are also ordinary words ("bhej do", "sath me"), so alone they count only before a unit, or at the start of the line.
const DOUBTFUL = new Set(['do', 'tin', 'sat', 'saath', 'sath', 'che', 'one', 'bais', 'दो'].map((w) => w.normalize('NFC')));

export const latinDigits = (text) => String(text ?? '').normalize('NFC').replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x0966));
export const hasHindi = (text) => /[\u0900-\u097f]/.test(String(text || ''));

/** The number said from words[i] on: { value, end, sum } or null. A code such as 30101 is never joined with "sau". */
function numberFrom(words, i, isUnitAt, isCountUnitAt) {
  const key = (k) => (words[k] === undefined ? '' : words[k].toLowerCase().replace(/[,.]+$/, ''));
  const small = (k) => { const n = NUMBERS.get(key(k)); return n !== undefined && !TIMES.has(n) ? n : undefined; };
  const times = (k) => { const n = NUMBERS.get(key(k)); return TIMES.has(n) ? n : undefined; };
  const digits = (k) => (/^\d{1,3}(\.\d+)?$/.test(key(k)) ? Number(key(k)) : undefined);
  let value; let end = i;
  if (PARTS.has(key(i))) value = PARTS.get(key(i));
  else if (SHIFTS.has(key(i))) {
    const by = SHIFTS.get(key(i)); const n = small(i + 1) ?? digits(i + 1);
    if (n !== undefined) { value = n + by; end = i + 1; } else if (times(i + 1) && by !== 0.5) value = 1 + by; else return null;
  } else if (small(i) !== undefined) {
    value = small(i);
    const next = small(i + 1);
    if (value >= 20 && value % 10 === 0 && /^[a-z]+ty$/.test(key(i)) && next < 10 && !DOUBTFUL.has(key(i + 1))) { value += next; end = i + 1; }
  } else if (times(i)) value = 1;
  else if (digits(i) !== undefined && times(i + 1)) value = digits(i);
  else return null;
  let scale = times(i) && value === 1 && end === i && small(i) === undefined && !PARTS.has(key(i)) ? times(i) : undefined;
  if (scale) value = scale; else if (times(end + 1)) { scale = times(end + 1); value *= scale; end += 1; }
  if (scale && times(end + 1) > scale) { value *= times(end + 1); scale = times(end + 1); end += 1; }
  // "do sau pachas" = 250, "ek hazar do sau" = 1200
  if (scale && small(end + 1) !== undefined && !(DOUBTFUL.has(key(end + 1)) && !times(end + 2) && !isUnitAt(end + 2))) {
    const rest = numberFrom(words, end + 1, isUnitAt, isCountUnitAt);
    if (rest && rest.value < scale) { value += rest.value; end = rest.end; }
  }
  // "1 hazar 200 pcs" = 1200, but "do sau 16 amp" is not 216
  else if (scale && digits(end + 1) < scale && isCountUnitAt(end + 2)) { value += digits(end + 1); end += 1; }
  return { value: Math.round(value * 100) / 100, end, sum: end > i || PARTS.has(key(i)) };
}

/** Same line with Latin digits and, where we know them, plain words. Safe to run twice.
 *  loose: also reads a clear number word in the middle of a line ("das bulb"), for text that is surely an order. */
export function plainOrderText(line, { isUnit = () => false, isSpec = () => false, endNumbers = false, loose = false } = {}) {
  let s = latinDigits(line).replace(/[\u200b-\u200d\ufeff]/g, '');
  if (hasHindi(s)) {
    s = s.replace(/(\d)(?=[\u0900-\u097f])/g, '$1 ').replace(/([\u0900-\u097f])(?=\d)/g, '$1 ').replace(/।/g, ' ')
      .split(/(\s+)/).map((w) => HINDI.get(w.replace(/[,.:;]+$/, '')) || w).join('');
  }
  s = s.replace(/\b\d{1,3}(?:,\d{2,3})*,\d{3}\b(?!,)/g, (n) => n.replace(/,/g, ''))
    .replace(/(\d{4,6})\s*[x*×=]\s*(?=\d)/gi, '$1 ')
    .replace(/(\d)\s*[x*×=]\s*(?=\d{4,6}\b)/gi, '$1 ')
    .replace(/[=×–—]/g, ' ');
  const words = s.split(/\s+/).filter(Boolean);
  const out = [];
  let changed = false;
  for (let i = 0; i < words.length; i += 1) {
    const unitAt = (k) => words[k] !== undefined && (isUnit(words[k].toLowerCase().replace(/[^a-z]/g, '')) || isSpec(words[k].toLowerCase().replace(/[^a-z]/g, '')));
    const n = numberFrom(words, i, unitAt, (k) => words[k] !== undefined && isUnit(words[k].toLowerCase().replace(/[^a-z]/g, '')) && !isSpec(words[k].toLowerCase().replace(/[^a-z]/g, '')));
    if (!n) { out.push(words[i]); continue; }
    const doubtful = !n.sum && DOUBTFUL.has(words[i].toLowerCase().replace(/[,.]+$/, ''));
    const next = words[n.end + 1];
    const ok = unitAt(n.end + 1) || (next === undefined ? endNumbers && !doubtful : loose && (!doubtful || i === 0));
    if (ok) { out.push(String(n.value)); changed = true; i = n.end; } else out.push(words[i]);
  }
  return changed ? out.join(' ') : s;
}
