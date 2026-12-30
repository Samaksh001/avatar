
export const FOLDERS = Object.freeze([
  { key: 'lead', label: 'New lead / enquiry', short: 'Leads' },
  { key: 'order', label: 'Order', short: 'Orders' },
  { key: 'payment', label: 'Payment & balance', short: 'Payments' },
  { key: 'service', label: 'Service centre / repair / replacement', short: 'Service' },
  { key: 'complaint', label: 'Complaint', short: 'Complaints' },
  { key: 'dispatch', label: 'Dispatch & delivery', short: 'Dispatch' },
  { key: 'scheme', label: 'Scheme & price', short: 'Scheme & price' },
  { key: 'staff', label: 'Staff / internal', short: 'Staff' },
  { key: 'other', label: 'Spam / other', short: 'Other' },
]);
export const FOLDER_KEYS = Object.freeze(FOLDERS.map((f) => f.key));
export const isFolder = (k) => FOLDER_KEYS.includes(String(k || ''));
const SPAM = 'spam'; 

const PRIORITY = ['service', 'complaint', 'payment', 'dispatch', 'order', 'scheme', 'lead', 'staff', SPAM, 'other'];

const K = {
  order: [
    [3, ['place order', 'new order', 'order karna', 'order karo', 'order kar do', 'order le lo', 'order likho', 'order bhej raha', 'maal bhejo', 'maal bhej do', 'saman bhejo', 'samaan bhejo']],
    [2, ['order', 'ordr', 'chahiye', 'chaiye', 'chahie', 'chaahiye', 'chahiyea', 'bhejo', 'bhej do', 'bhej dena', 'bhejna', 'mangwana', 'mangana', 'mangwa do', 'book karo', 'book kar do', 'peti', 'petti', 'need', 'want', 'send me', 'requirement']],
    [1, ['pcs', 'pc', 'nos', 'packet', 'pkt', 'dabba', 'box', 'qty', 'quantity', 'carton', 'bundle', 'coil', 'roll', 'dozen', 'darjan', 'piece', 'pieces']],
    [3, ['ऑर्डर', 'आर्डर', 'माल भेजो', 'माल भेज दो']],
    [2, ['चाहिए', 'चाहिये', 'भेजो', 'भेज दो', 'भेज देना', 'पेटी', 'मंगवाना']],
  ],
  payment: [
    [3, ['payment', 'paymnt', 'pement', 'outstanding', 'balance', 'baki', 'baaki', 'bakaya', 'bakki', 'hisab', 'hisaab', 'statement', 'ledger', 'khata', 'account statement', 'payment kar diya', 'payment kar di', 'paise bhej', 'paisa bhej', 'amount bhej', 'jama kar', 'jama kiya', 'upi', 'neft', 'rtgs', 'imps', 'cheque', 'chq', 'gpay', 'google pay', 'phonepe', 'phone pe', 'paytm', 'transferred', 'credit note', 'debit note', 'bill bhejo', 'bill bhej do', 'bill bhejna', 'invoice bhejo', 'invoice bhej do', 'statement bhejo', 'copy of bill', 'bill copy']],
    [2, ['pay', 'paid', 'paise', 'paisa', 'amount', 'due', 'dues', 'transfer', 'jama', 'receipt', 'screenshot', 'utr']],
    [1, ['bill', 'bills', 'invoice', 'parchi', 'purchi']],
    [3, ['भुगतान', 'पेमेंट', 'बाकी', 'बकाया', 'हिसाब', 'खाता', 'चेक', 'बैलेंस', 'स्टेटमेंट', 'पैसे भेज', 'जमा कर']],
    [2, ['पैसे', 'पैसा', 'जमा', 'बिल']],
  ],
  service: [
    [3, ['kharab', 'kharaab', 'kharabi', 'kharab ho gaya', 'kharab hai', 'not working', 'no working', 'stopped working', 'nahi chal', 'nahi chal raha', 'nahi chalta', 'chal nahi', 'chalta nahi', 'kaam nahi kar', 'band ho gaya', 'band pada', 'jal gaya', 'jal gya', 'jala hua', 'burnt', 'burned', 'fused', 'short circuit', 'repair', 'warranty', 'waranty', 'warrenty', 'guarantee', 'gaurantee', 'guaranty', 'guarranty', 'replacement', 'replace', 'badal do', 'badalna', 'badal ke', 'defective', 'damaged', 'damage', 'broken', 'toot gaya', 'tut gaya', 'toota', 'tuta', 'faulty', 'service centre', 'service center', 'technician', 'mechanic', 'mistri']],
    [2, ['service', 'theek karo', 'thik karo', 'theek kar', 'thik kar', 'sahi karo', 'dead', 'noise', 'awaz', 'aawaz', 'garam ho', 'heating', 'blinking', 'flicker', 'flickering', 'fuse', 'spark', 'smoke', 'dhuan', 'not on', 'on nahi']],
    [3, ['खराब', 'ख़राब', 'चल नहीं', 'नहीं चल', 'बंद हो गया', 'जल गया', 'रिपेयर', 'वारंटी', 'गारंटी', 'बदल दो', 'बदलना', 'टूट गया', 'टूटा', 'रिप्लेसमेंट', 'सर्विस सेंटर']],
    [2, ['सर्विस', 'ठीक करो', 'ठीक कर']],
  ],
  complaint: [
    [3, ['complaint', 'complain', 'shikayat', 'sikayat', 'shikaayat', 'galat maal', 'galat item', 'wrong item', 'wrong product', 'wrong bill', 'galat bill', 'kam aaya', 'kam aya', 'kam mila', 'kam bheja', 'short aaya', 'short mila', 'missing', 'rude', 'badtameez', 'cheating', 'dhokha', 'worst', 'very bad', 'bekar service', 'bad service', 'not received', 'refund']],
    [2, ['galat', 'wrong', 'short', 'late', 'delay', 'der se', 'bahut der', 'angry', 'gussa', 'disappointed', 'unhappy', 'return', 'wapas', 'wapis', 'problem', 'issue']],
    [3, ['शिकायत', 'गलत माल', 'कम आया', 'कम मिला', 'कम भेजा']],
    [2, ['गलत', 'देर', 'वापस', 'समस्या', 'परेशानी']],
  ],
  dispatch: [
    [3, ['dispatch', 'dispatched', 'delivery', 'deliver', 'delivered', 'kab aayega', 'kab ayega', 'kab aaega', 'kab milega', 'kab tak milega', 'kab tak aayega', 'kab bhejoge', 'kab bhejenge', 'bheja kya', 'bhej diya kya', 'nahi pahuncha', 'nahi pahucha', 'pahuncha kya', 'transport', 'transporter', 'bilty', 'builty', 'lr number', 'lr no', 'tracking', 'courier', 'gaadi', 'gadi', 'truck', 'tempo', 'shipment']],
    [2, ['bhej diya', 'bheja', 'pahuncha', 'pahucha', 'aaya nahi', 'aya nahi', 'nahi aaya', 'nahi aya', 'kab tak', 'status', 'track']],
    [3, ['डिलीवरी', 'डिस्पैच', 'कब आएगा', 'कब मिलेगा', 'गाड़ी', 'गाडी', 'बिल्टी', 'ट्रांसपोर्ट', 'नहीं पहुंचा', 'नहीं आया']],
    [2, ['भेजा', 'पहुंचा', 'कब तक']],
  ],
  scheme: [
    [3, ['scheme', 'schemes', 'skim', 'scheem', 'yojana', 'offer', 'offers', 'discount', 'cashback', 'cash back', 'incentive', 'price list', 'rate list', 'pricelist', 'ratelist', 'net rate', 'kya rate', 'rate kya', 'kitne ka', 'kitne ki', 'kitne me', 'kitne mein', 'kitna ka', 'kitne ka hai', 'mrp', 'dlp', 'rlp', 'kimat', 'keemat', 'daam', 'bhav', 'bhaav']],
    [2, ['rate', 'rates', 'price', 'prices', 'pricing', 'margin', 'disc', 'gift', 'target', 'cost', 'new launch', 'catalogue', 'catalog']],
    [3, ['स्कीम', 'योजना', 'ऑफर', 'छूट', 'डिस्काउंट', 'रेट लिस्ट', 'कितने का', 'कितने की', 'कीमत', 'दाम', 'भाव']],
    [2, ['रेट', 'प्राइस']],
  ],
  lead: [
    [3, ['dealer', 'dealership', 'distributor', 'distributorship', 'franchise', 'agency', 'enquiry', 'inquiry', 'quotation', 'quote', 'boq', 'where to buy', 'kahan milega', 'kaha milega', 'kahan se milega', 'kaha se milega', 'shop near', 'nearest shop', 'nearest dealer', 'dukaan kholni', 'dukan kholni', 'new shop', 'become a dealer', 'interested in']],
    [2, ['interested', 'details', 'detail', 'information', 'jankari', 'jaankari', 'contractor', 'electrician', 'builder', 'project', 'site', 'sample', 'website', 'avatar products', 'your products', 'aapke product']],
    [3, ['डीलर', 'डीलरशिप', 'डिस्ट्रीब्यूटर', 'कहाँ मिलेगा', 'कहां मिलेगा', 'कोटेशन']],
    [2, ['जानकारी', 'ठेकेदार', 'इलेक्ट्रीशियन']],
  ],
  staff: [
    [2, ['attendance', 'leave', 'chutti', 'chhutti', 'salary', 'advance salary', 'duty', 'meeting', 'office aa', 'visit report', 'beat plan', 'daily report', 'route plan', 'sir aaj', 'madam aaj']],
    [2, ['छुट्टी', 'हाजिरी', 'सैलरी', 'मीटिंग']],
  ],
  [SPAM]: [
    [3, ['lottery', 'jackpot', 'you have won', 'you won', 'winner', 'congratulations', 'prize', 'kbc', 'claim now', 'click here', 'click the link', 'loan approved', 'instant loan', 'personal loan', 'investment plan', 'crypto', 'bitcoin', 'forex', 'trading tips', 'earn money', 'earn daily', 'work from home', 'part time job', 'part-time job', 'followers', 'subscribe', 'seo services', 'website design', 'digital marketing', 'free recharge', 'free gift', 'kyc update', 'account blocked', 'otp share']],
    [3, ['लॉटरी', 'इनाम जीता', 'लोन']],
  ],
};

const PRODUCT_WORDS = ['fan', 'fans', 'pankha', 'ceiling fan', 'exhaust', 'geyser', 'heater', 'iron', 'mixer', 'kettle', 'cooler', 'switch', 'switches', 'socket', 'mcb', 'rccb', 'isolator', 'changeover', 'db', 'distribution board', 'plate', 'modular', 'wire', 'wires', 'cable', 'cables', 'taar', 'pipe', 'conduit', 'light', 'lights', 'led', 'bulb', 'batten', 'tubelight', 'tube light', 'panel', 'downlight', 'cob', 'flood light', 'street light', 'strip', 'rope light', 'lamp', 'spotlight', 'product', 'products', 'avatar',
  'पंखा', 'स्विच', 'तार', 'बल्ब', 'लाइट', 'गीजर', 'वायर'];

const FILLER = /^(hi+|hello+|hey|hii+|namaste|namaskar|ram ram|jai shree ram|good (morning|evening|night|afternoon)|gm|gn|ok+|okay|okk+|k|thanks?|thank you|thx|ty|ji|haan|han|ha|yes|no|nahi|hmm+|done|theek hai|thik hai|accha|acha|sir|madam|bhai|\W*)$/i;

const INTENT_FOLDER = {
  outstanding: 'payment', bills: 'payment', statement: 'payment',
  order_status: 'dispatch', dispatch: 'dispatch',
  shortage: 'complaint',
  restricted: 'scheme', catalogue: 'scheme',
  place_order: 'order', confirm_order: 'order', cancel_order: 'order', cart_order: 'order', order_upload: 'order',
  complaint: 'service', warranty: 'service',
  customer_lead: 'lead', customer_shops: 'lead', customer_product: 'lead', customer_learn: 'lead',
};

export function normText(s) {
  return ` ${String(s || '').toLowerCase()
    .replace(/[‘’']/g, '')
    .replace(/[^a-z0-9ऀ-ॿ]+/g, ' ')
    .replace(/\s+/g, ' ').trim()} `;
}
const isDeva = (w) => /[ऀ-ॿ]/.test(w);
function hits(t, words) {
  const out = [];
  for (const w of words) {
    if (isDeva(w) ? t.includes(w) : t.includes(` ${w} `)) out.push(w);
  }
  return out;
}

const QTY_RE = /(\b\d{1,4}\s*(pcs?|nos?|peti|petti|box(es)?|pkt|packets?|dabba|carton|coil|rolls?|mtr|meter|metre|dozen|darjan|set|sets|pc)\b)|(\bx\s*\d{1,4}\b)|(\b\d{1,4}\s*x\b)/i;
const LINK_RE = /https?:\/\/|www\.|bit\.ly|wa\.me\//i;
const MONEY_RE = /(₹|rs\.?|inr)\s*\d|(\d[\d,]{3,})\s*(rs|rupees?|rupay|rupaye|\/-)/i;

export function scoreText(text) {
  const t = normText(text);
  const raw = String(text || '');
  const scores = {}; const words = {};
  const add = (cat, n, w) => { scores[cat] = (scores[cat] || 0) + n; (words[cat] = words[cat] || []).push(w); };
  for (const [cat, groups] of Object.entries(K)) {
    for (const [weight, list] of groups) {
      for (const w of hits(t, list)) add(cat, weight, w);
    }
  }
  const lines = raw.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const qtyLines = lines.filter((l) => QTY_RE.test(l)).length;
  if (qtyLines >= 2) add('order', 4, `${qtyLines} item lines`);
  else if (qtyLines === 1) add('order', 2, 'item with a quantity');
  if (MONEY_RE.test(raw)) add('payment', 1, 'an amount');
  if (LINK_RE.test(raw) && (scores[SPAM] || 0) > 0) add(SPAM, 2, 'a link');
  return { scores, words, productWords: hits(t, PRODUCT_WORDS), filler: FILLER.test(String(text || '').trim()) };
}

function rank(scores) {
  return Object.entries(scores)
    .filter(([, v]) => v > 0)
    .sort((a, b) => (b[1] - a[1]) || (PRIORITY.indexOf(a[0]) - PRIORITY.indexOf(b[0])));
}
const round2 = (n) => Math.round(n * 100) / 100;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const label = (key) => (FOLDERS.find((f) => f.key === key) || { label: key }).label;
const quoteWords = (ws) => [...new Set(ws || [])].slice(0, 3).map((w) => `"${w}"`).join(', ');

const HISTORY_MS = 3 * 24 * 3600_000;
const GENERIC_COMPLAINT = new Set(['problem', 'issue', 'complaint', 'complain', 'shikayat', 'sikayat', 'shikaayat', 'समस्या', 'परेशानी', 'शिकायत']);
const MEDIA = new Set(['image', 'video', 'document', 'sticker', 'audio', 'voice']);

export function sortByRules({ text = '', messageType = 'text', linked = false, isStaff = false, history = [], now = Date.now() } = {}) {
  const cur = scoreText(text);
  const total = { ...cur.scores };
  const evidence = { ...cur.words };
  const reasons = [];
  const type = String(messageType || 'text').toLowerCase();

  if (MEDIA.has(type)) {
    if ((cur.scores.service || 0) > 0) { total.service = (total.service || 0) + 3; reasons.push(`a ${type} with ${quoteWords(cur.words.service)}`); }
    else if ((cur.scores.payment || 0) > 0) { total.payment = (total.payment || 0) + 2; reasons.push(`a ${type} about payment`); }
    else if ((cur.scores.complaint || 0) > 0) { total.complaint = (total.complaint || 0) + 1; }
    else if (type === 'document' && linked) { total.payment = (total.payment || 0) + 0.5; }
    else if (type === 'image' && linked && !String(text || '').trim()) { total.order = (total.order || 0) + 0.5; }
  }
  if (type === 'order' || type === 'cart') { total.order = (total.order || 0) + 5; reasons.push('a WhatsApp cart'); }

  const earlier = (history || []).filter((m) => {
    if (!m) return false;
    const at = Date.parse(m.at || m.created_at || '');
    return !Number.isFinite(at) || now - at <= HISTORY_MS;
  }).slice(-8);
  let w = 0.5; let historyUsed = false;
  for (let i = earlier.length - 1; i >= 0 && w >= 0.06; i--) {
    const m = earlier[i];
    const folderFromIntent = m.intent && INTENT_FOLDER[m.intent];
    if (folderFromIntent) { total[folderFromIntent] = (total[folderFromIntent] || 0) + 1.5 * w; historyUsed = true; }
    if (m.direction === 'inbound') {
      const s = scoreText(m.body);
      for (const [cat, v] of Object.entries(s.scores)) { total[cat] = (total[cat] || 0) + v * w; historyUsed = true; }
      if (MEDIA.has(String(m.messageType || m.message_type || '').toLowerCase()) && (s.scores.service || 0) > 0) total.service = (total.service || 0) + 1.5 * w;
      w /= 2;
    }
  }

  if (isStaff) {
    return { category: 'staff', confidence: 0.95, reason: 'This number belongs to a staff login', scores: roundAll(total), lead: null };
  }

  let ranked = rank(total);
  const curRanked = rank(cur.scores);
  let [top, topScore] = ranked[0] || [null, 0];
  const second = ranked[1]?.[1] || 0;

  if (top === SPAM) {
    if (topScore >= 3) {
      return { category: 'other', confidence: clamp(0.55 + 0.1 * topScore, 0, 0.95), reason: `Looks like spam: ${quoteWords(evidence[SPAM])}`, scores: roundAll(total), lead: null, spam: true };
    }
    ranked = ranked.filter(([k]) => k !== SPAM);
    [top, topScore] = ranked[0] || [null, 0];
  }

  if (top === 'complaint' && cur.productWords.length > 0 && (evidence.complaint || []).every((x) => GENERIC_COMPLAINT.has(x))) {
    total.service = Math.max(total.service || 0, topScore + 0.5);
    evidence.service = [...(evidence.complaint || []), ...cur.productWords];
    cur.scores.service = total.service;
    ranked = rank(total).filter(([k]) => k !== SPAM);
    [top, topScore] = ranked[0];
  }

  const productAsk = cur.productWords.length > 0 || earlier.some((m) => m.direction === 'inbound' && scoreText(m.body).productWords.length > 0);
  const askingAbout = top === 'scheme' || top === 'order' || top === 'lead' || (top == null && productAsk && !cur.filler);

  if (!linked && askingAbout) {
    const why = top === 'scheme' ? `asks about price/scheme (${quoteWords(evidence.scheme)})`
      : top === 'order' ? 'wants to buy'
      : top === 'lead' ? `${quoteWords(evidence.lead)}`
      : `asks about ${quoteWords(cur.productWords)}`;
    const confidence = clamp(0.6 + 0.06 * (topScore || 1) + (productAsk ? 0.1 : 0), 0.55, 0.93);
    return { category: 'lead', confidence: round2(confidence), reason: `Unknown number ${why}`, scores: roundAll(total), lead: leadFrom({ text, history: earlier }) };
  }

  if (!top) {
    if (!linked) return { category: 'lead', confidence: 0.35, reason: 'Unknown number, no clear ask yet', scores: roundAll(total), lead: null };
    return { category: 'other', confidence: 0.3, reason: cur.filler ? 'Greeting or short reply, nothing to sort on' : 'No clear topic yet', scores: roundAll(total), lead: null };
  }

  const fromCurrent = curRanked[0]?.[0] === top;
  let confidence = 0.45 + 0.08 * Math.min(topScore, 6) + 0.06 * Math.min(topScore - second, 5);
  if (!fromCurrent) confidence *= historyUsed ? 0.8 : 1;
  confidence = round2(clamp(confidence, 0.3, 0.97));
  const words = quoteWords(evidence[top]);
  let reason = fromCurrent
    ? `${label(top)}: ${words || 'message content'}`
    : `${label(top)}: from the recent messages${words ? ` (${words})` : ''}`;
  if (reasons.length) reason += `; ${reasons.join('; ')}`;
  return { category: top, confidence, reason, scores: roundAll(total), lead: null };
}
function roundAll(o) { const r = {}; for (const [k, v] of Object.entries(o)) if (v > 0) r[k] = round2(v); return r; }

const TOWN_RES = [
  /\b(?:from|in|at|near)\s+([a-z][a-z]{2,20})(?:\s|$|[,.!?])/i,
  /\b([a-z][a-z]{2,20})\s+(?:se|say)\s+(?:hu|hoon|hun|hai|hain|bol|baat)\b/i,
  /\b([a-z][a-z]{2,20})\s+(?:me|mein|mai)\s+(?:dukaan|dukan|shop)\b/i,
];
const NOT_TOWNS = new Set(['the', 'your', 'you', 'our', 'my', 'this', 'that', 'there', 'here', 'home', 'shop', 'site', 'stock', 'market', 'india', 'bhai', 'sir', 'aap', 'hum', 'main', 'mai', 'ghar', 'kal', 'aaj']);
export function townFromText(text) {
  const s = String(text || '');
  for (const re of TOWN_RES) {
    const m = s.match(re);
    if (m && !NOT_TOWNS.has(m[1].toLowerCase())) return m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  }
  return null;
}
export function leadFrom({ text = '', history = [] } = {}) {
  const inbound = [...(history || []).filter((m) => m && m.direction === 'inbound').map((m) => m.body), text].filter((b) => String(b || '').trim());
  const asks = inbound.filter((b) => !FILLER.test(String(b).trim()));
  const whatAsked = (asks[asks.length - 1] || inbound[inbound.length - 1] || '').trim().slice(0, 300);
  let town = null;
  for (let i = inbound.length - 1; i >= 0 && !town; i--) town = townFromText(inbound[i]);
  return { whatAsked, town };
}

export const MODEL_CONSULT_BELOW = 0.75; 
export function buildModelPrompt({ messages = [], linked = false }) {
  const list = FOLDERS.map((f) => `${f.key} = ${f.label}`).join('\n');
  const convo = messages.slice(-8).map((m) => `${m.direction === 'inbound' ? 'Customer' : 'Avatar'}: ${String(m.body || `[${m.messageType || 'media'}]`).slice(0, 300)}`).join('\n');
  return [
    'You sort WhatsApp chats for Avatar, an electrical goods distributor in India (fans, lights, switches, wires).',
    'Customers write in Hindi, English or Hinglish.',
    `The sender is ${linked ? 'a known retailer of ours' : 'an unknown number (not a known retailer)'}.`,
    'Pick exactly ONE folder for this chat:',
    list,
    'Rules: a product that stopped working, needs repair or replacement = service. A grievance about wrong/short goods, late delivery or behaviour = complaint. An unknown number asking about products, prices or dealership = lead.',
    '',
    convo,
    '',
    'Answer with JSON only: {"folder":"<one key from the list>","why":"<under 12 words>"}',
  ].join('\n');
}
export function parseModelAnswer(raw) {
  const s = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!s) return null;
  const m = s.match(/\{[\s\S]*?\}/);
  if (m) {
    try {
      const j = JSON.parse(m[0]);
      const folder = String(j.folder || j.category || '').trim().toLowerCase();
      if (isFolder(folder)) return { category: folder, why: String(j.why || j.reason || '').slice(0, 140) };
    } catch {  }
  }
  const word = s.toLowerCase().match(/\b(lead|order|payment|service|complaint|dispatch|scheme|staff|other)\b/);
  return word ? { category: word[1], why: '' } : null;
}

export function decide({ stored = null, rules, model = null }) {
  const base = {
    rule_category: rules.category, rule_confidence: rules.confidence, rule_reason: rules.reason,
    model_category: model?.category || null, model_reason: model ? (model.why || '') : null,
  };
  if (stored && stored.source === 'person') {
    return { ...base, category: stored.category, confidence: 1, reason: stored.reason, source: 'person' };
  }
  if (model && rules.confidence < MODEL_CONSULT_BELOW) {
    if (model.category === rules.category) {
      return { ...base, category: rules.category, confidence: round2(Math.max(rules.confidence, 0.8)), reason: `${rules.reason} (model agrees)`, source: 'rule' };
    }
    if (rules.confidence < 0.6) {
      return { ...base, category: model.category, confidence: 0.7, reason: `Model: ${model.why || label(model.category)}`, source: 'model' };
    }
  }
  return { ...base, category: rules.category, confidence: rules.confidence, reason: rules.reason, source: 'rule' };
}
