import { brandText, profile } from './companyProfileCore.mjs';
import * as Tools from './whatsappTools.mjs';
import * as Customer from './whatsappCustomer.mjs';
import * as Ollama from './ollamaAdapter.mjs';
import { normName } from './util.mjs';
import { buildFactSet, verifyGrounded } from './aiAnswerSynthesizer.mjs';
import { isOrderStartCommand, ORDER_START_REPLY, ORDER_MORE_REPLY, ORDER_CONTINUE_REPLY, ORDER_NOTHING_REPLY, ORDER_CANCELLED_REPLY } from './whatsappOrderInput.mjs';
import * as Session from './whatsappOrderSession.mjs';
import { orderPageLink, placeCartOrder, ORDER_LINK_DAYS } from './whatsappOrderLink.mjs';

const INTENTS = {
  greeting: { tool: null, needsAuth: false, keywords: ['hi', 'hello', 'hey', 'namaste', 'namaskar', 'ram ram', 'gm', 'good morning', 'good evening', 'menu', 'help', 'madad', 'start'] },
  outstanding: { tool: 'getOutstanding', needsAuth: true, keywords: ['outstanding', 'balance', 'baki', 'bakaya', 'baaki', 'due', 'hisab', 'hisaab', 'kitna baki', 'kitna due', 'ledger balance'] },
  bills: { tool: 'getLastBills', needsAuth: true, keywords: ['bill', 'invoice', 'last bill', 'purchi', 'parchi', 'receipt', 'bills'] },
  statement: { tool: 'generateStatement', needsAuth: true, keywords: ['statement', 'khata', 'account statement', 'ledger statement', 'full ledger'] },
  order_status: { tool: 'getOrderStatus', needsAuth: true, keywords: ['order status', 'my order', 'order kaha', 'where is my order', 'order number', 'track order', 'order update'] },
  dispatch: { tool: 'getDispatchStatus', needsAuth: true, keywords: ['dispatch', 'delivery', 'deliver', 'bhej', 'kab aayega', 'kab milega', 'transport', 'gaadi', 'gadi', 'shipment'] },
  shortage: { tool: 'getShortageItems', needsAuth: true, keywords: ['shortage', 'short', 'kam mila', 'kam aaya', 'missing item', 'kam bheja'] },
  restricted: { tool: null, needsAuth: false, keywords: ['price', 'rate', 'kitne ka', 'daam', 'mrp', 'kimat', 'keemat', 'rate list', 'price list', 'scheme', 'offer', 'discount', 'yojana', 'skim', 'schemes', 'offers', 'stock', 'available', 'availability', 'maal hai', 'in stock'] },
  confirm_order: { tool: 'confirmLatestOrderDraft', needsAuth: true, keywords: ['confirm order', 'order confirm', 'yes confirm', 'haan confirm', 'confirm karo'] },
  cancel_order: { tool: 'cancelLatestOrderDraft', needsAuth: true, keywords: ['cancel order', 'order cancel', 'cancel karo', 'nahi chahiye'] },
  place_order: { tool: 'createOrderDraft', needsAuth: true, keywords: ['order', 'chahiye', 'chaiye', 'bhejo', 'bhej do', 'book', 'mangwana', 'need', 'want', 'send me', 'place order'] },
  complaint: { tool: 'createServiceComplaint', needsAuth: true, keywords: ['complaint', 'complain', 'problem', 'issue', 'sikayat', 'shikayat', 'fan nahi chal', 'not working', 'repair', 'product problem', 'support'] },
  warranty: { tool: 'createServiceComplaint', needsAuth: true, keywords: ['warranty', 'waranty', 'guarantee', 'gaurantee', 'guarranty', 'replacement', 'replace', 'badal do', 'badalna', 'defective', 'kharab', 'kharaab', 'kharab maal', 'warranty claim'] },
  human: { tool: null, needsAuth: false, keywords: ['human', 'agent', 'staff', 'baat karni', 'baat karo', 'talk to'] },
};

export const RESTRICTED_REPLY = 'I can help with your account statement, balance, bills, order status and placing an order. For prices, stock or offers, please speak to your salesman.';

const DEFAULTS = {
  confidenceThreshold: 0.5,
  handoverKeywords: ['human', 'agent', 'complaint', 'sikayat', 'shikayat', 'manager'],
  unknownNumberReply: 'Hello! This number is not yet linked to a Avatar account. Please share your shop name, or contact the Avatar team to get connected.',
  menuEnabled: true,
  botMode: 'bot',
  naturalReplies: true, 
};

export function chooseGroundedReply({ raw, facts }) {
  const clean = String(raw || '').replace(/^["']|["']$/g, '').trim();
  if (!clean || clean.length > 900) return null;
  const factSet = buildFactSet(facts);
  return verifyGrounded(clean, factSet).ok ? clean : null;
}

function historyBlock(history) {
  if (!Array.isArray(history) || !history.length) return '';
  const lines = history.slice(-14).map((m) => `${m.direction === 'inbound' ? 'Customer' : 'You'}: ${String(m.body || '').slice(0, 200)}`);
  return `\nRecent conversation:\n${lines.join('\n')}\n`;
}

const botPersona = () => `You are the WhatsApp assistant of ${profile().company.legalName || brandText('Avatar Electricals')}, an Indian ${profile().company.trade || 'electrical-goods'} distributor. `
  + 'Reply in the SAME language style the customer used (Hindi, English, or Hinglish). Be warm, brief (under 80 words), and natural like a helpful human — no robotic menus unless asked. ';

const HINGLISH_WORDS = /\b(hai|hain|kya|kab|kitna|kitne|kitni|mera|meri|mere|mujhe|hamara|humara|chahiye|bhai|bhaiya|ji|aap|apna|nahi|nahin|haan|dikha|dikhao|batao|bata|bhejo|bhej|karo|kar|aayega|aaya|wala|wali|abhi|kal|aaj|peti|bandal|maal|paisa|baki|baaki|bakaya|hisaab|hisab)\b/i;
export function replyLanguage(text) {
  const s = String(text || '');
  if (/[ऀ-ॿ]/.test(s)) return 'Hindi written in Devanagari script';
  if (HINGLISH_WORDS.test(s)) return 'Hinglish: Hindi words written in Roman (English) letters, the way the customer wrote';
  return 'simple English';
}

async function naturalizeReply({ text, identity, history, facts }) {
  const language = replyLanguage(text);
  const prompt = botPersona()
    + 'This reply reports real account data (balance, bills, orders, dispatch, etc.) — stay strictly on that topic. Do not add festival greetings, personal remarks, or small talk unrelated to the data, especially alongside an outstanding balance. '
    + `The customer is ${identity?.authorizedRetailerName || 'a shop owner'}. `
    + 'Below are the VERIFIED FACTS from our accounting system for THIS customer only. Use ONLY these facts — copy every amount, date and number EXACTLY as written, never invent or change any figure, and do not mention any other customer.\n\n'
    + `VERIFIED FACTS:\n${facts}\n`
    + historyBlock(history)
    + `\nCustomer's message: ${text}\n\nWrite the reply in ${language}, whatever language earlier messages used. Write only the reply message, nothing else:`;
  const out = await Ollama.generateText(prompt).catch(() => null);
  let reply = out && chooseGroundedReply({ raw: out, facts });
  if (!reply && out) {
    const factSet = buildFactSet(facts);
    const v = verifyGrounded(String(out).trim(), factSet);
    if (v.offenders.length) {
      const retryPrompt = `${prompt}\n\nYour previous attempt was: "${out}"\nThat used ${JSON.stringify(v.offenders)}, which is NOT in the verified facts. Rewrite using ONLY the exact figures given above — do not introduce any other number.`;
      const retryOut = await Ollama.generateText(retryPrompt).catch(() => null);
      reply = retryOut && chooseGroundedReply({ raw: retryOut, facts });
      if (!reply) {
        const wordyPrompt = `${prompt}\n\nWrite the reply WITHOUT any numbers at all except ones copied exactly from the verified facts. Where you are unsure a figure is listed, describe it in words instead and write no digits for it.`;
        const wordyOut = await Ollama.generateText(wordyPrompt).catch(() => null);
        reply = wordyOut && chooseGroundedReply({ raw: wordyOut, facts });
      }
    }
  }
  return keepsLanguage(reply, language) ? reply : null;
}

export function keepsLanguage(reply, language) {
  if (!reply || reply.includes('�')) return false;
  return !(language === 'simple English' && /[ऀ-ॿ]/.test(reply));
}


function currentAnalyticsRequest(text) {
  const clean = String(text || '').replace(/\*+$/g, '').trim();
  const asksRanking = /\b(most|top|best|highest|maximum|sell|sold|sales|buy|bought|purchase|purchased)\b/i.test(clean);
  const asksBrand = /\b(brand|brands|company|companies)\b/i.test(clean);
  const asksSubcategory = /\b(sub\s*[- ]?\s*categor(?:y|ies)|subcategory|categories)\b/i.test(clean);
  if (asksBrand && asksRanking) return { dimension: 'brand', rootGroup: '' };
  if (asksSubcategory && (asksRanking || /\b(which|what)\b/i.test(clean))) {
    const root = clean.match(/\b(?:in|under|within|of)\s+(.+?)\s*[?!.]*$/i)?.[1]?.trim() || '';
    return { dimension: 'subcategory', rootGroup: root };
  }
  return null;
}

export function detectSalesAnalyticsRequest(text, history = []) {
  const direct = currentAnalyticsRequest(text);
  if (direct) return direct;
  const raw = String(text || '').trim();
  const clean = raw.replace(/\*+$/g, '').trim();
  if (!/^[A-Za-z0-9 &().'-]{2,50}\*?$/.test(raw)) return null;
  if (/\b(?:hi+|hello|hey|namaste|how\s*(?:are|r)\s*(?:you|u)|hru|order|want|need|statement|bill|balance|price|rate|scheme|agent|help)\b/i.test(clean)) return null;

  const previousInbound = [...(Array.isArray(history) ? history : [])]
    .reverse()
    .find((message) => message.direction === 'inbound');
  const previous = currentAnalyticsRequest(previousInbound?.body);
  const looksLikeCorrection = raw.endsWith('*') || clean.split(/\s+/).length <= 3;
  return looksLikeCorrection && previous?.dimension === 'subcategory'
    ? { dimension: 'subcategory', rootGroup: clean }
    : null;
}

const SELF_SERVICE_MENU = Object.freeze({
  body: 'Choose what you need. We only show details for this verified account.',
  buttonText: 'Choose an option',
  sections: [
    { title: 'My account', rows: [
      { id: 'SAM_MENU_OUTSTANDING', title: 'Outstanding balance', description: 'Check your current balance' },
      { id: 'SAM_MENU_BILLS', title: 'Recent bills', description: 'See your latest invoices' },
      { id: 'SAM_MENU_STATEMENT', title: 'Account statement', description: 'Get your ledger statement PDF' },
    ] },
    { title: 'Orders and delivery', rows: [
      { id: 'SAM_MENU_ORDER_STATUS', title: 'My order status', description: 'Check order progress' },
      { id: 'SAM_MENU_DISPATCH', title: 'Dispatch status', description: 'Track delivery progress' },
      { id: 'SAM_MENU_PLACE_ORDER', title: 'Place an order', description: 'Send items and quantities' },
      { id: 'SAM_MENU_CATALOGUE', title: 'Order from catalogue', description: 'Pick items from our product list' },
    ] },
    { title: 'Help', rows: [
      { id: 'SAM_MENU_SUPPORT', title: 'Product problem', description: 'Report a fault for service' },
      { id: 'SAM_MENU_WARRANTY', title: 'Warranty claim', description: 'Replacement under warranty' },
      { id: 'SAM_MENU_AGENT', title: 'Talk to the team', description: 'Ask for a person' },
    ] },
  ],
});

const QUICK_ACTIONS = Object.freeze({
  body: 'Namaste! What would you like to do?',
  buttons: [
    { id: 'SAM_QUICK_BALANCE', title: 'My balance' },
    { id: 'SAM_QUICK_ORDER', title: 'Place order' },
    { id: 'SAM_QUICK_MORE', title: 'More options' },
  ],
});

const MEDIA_LABELS = {
  image: 'photo', video: 'video', audio: 'voice note', voice: 'voice note',
  document: 'file', sticker: 'sticker', location: 'location', contacts: 'contact card', unsupported: 'attachment',
};

const MENU_COMMANDS = new Map([
  ['SAM_QUICK_BALANCE', 'outstanding balance'],
  ['SAM_QUICK_ORDER', 'i want to place an order'],
  ['SAM_QUICK_MORE', '__show_self_service_menu__'],
  ['SAM_MENU_OUTSTANDING', 'outstanding balance'],
  ['SAM_MENU_BILLS', 'recent bills'],
  ['SAM_MENU_STATEMENT', 'account statement'],
  ['SAM_MENU_ORDER_STATUS', 'my order status'],
  ['SAM_MENU_DISPATCH', 'dispatch status'],
  ['SAM_MENU_SHORTAGE', 'shortage'],
  ['SAM_MENU_PLACE_ORDER', 'i want to place an order'],
  ['SAM_MENU_CATALOGUE', '__order_catalogue__'],
  ['SAM_MENU_PRICES', 'product price'],
  ['SAM_MENU_SCHEMES', 'active schemes'],
  ['SAM_MENU_AGENT', 'agent'],
  ['SAM_MENU_SUPPORT', '__support_complaint__'],
  ['SAM_MENU_WARRANTY', '__support_warranty__'],
]);

export function getSelfServiceMenu() {
  return JSON.parse(JSON.stringify(SELF_SERVICE_MENU));
}

export function getQuickActions() {
  return JSON.parse(JSON.stringify(QUICK_ACTIONS));
}

export function menuCommandForReply(value) {
  return MENU_COMMANDS.get(String(value || '').trim()) || null;
}

export function selfServiceMenuText() {
  return 'Choose what you need:\n1. Outstanding balance\n2. Recent bills\n3. Account statement\n4. My order status\n5. Dispatch status\n6. Place an order\n7. Order from catalogue\n8. Product problem\n9. Warranty claim\n10. Talk to the team';
}

const CATALOGUE_REQUEST = /\b(?:catalog(?:ue)?s?|catlog|product\s*list|products\s*list|items?\s*list|order\s*(?:page|link)|(?:saman|maal|item)\s*(?:ki|ka)\s*list|list\s*(?:bhejo|bhej\s*do|dikhao|dikha\s*do))\b/i;
export function isCatalogueRequest(text) {
  return String(text || '') === '__order_catalogue__' || CATALOGUE_REQUEST.test(String(text || ''));
}
export function catalogueReply(link) {
  return `Here is your order page. Search or pick items, set quantities and press Send. Avatar will confirm your order here.\n\n${link}\n\nThe link is only for your shop and works for ${ORDER_LINK_DAYS} days.`;
}
async function orderPageLinkFor(identity) {
  try { return await orderPageLink(identity); } catch { return null; }
}

function keywordScore(text, keywords) {
  const t = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  let score = 0;
  for (const k of keywords) {
    const phrase = String(k).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!phrase) continue;
    const escaped = phrase.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    if (new RegExp('(?:^|\\s)' + escaped + '(?:$|\\s)', 'i').test(t)) score += phrase.includes(' ') ? 2 : 1;
  }
  return score;
}

function looksLikeOrderList(text) {
  const lines = text.split(/\n/).filter((l) => l.trim());
  const qtyish = /\b\d+\s*(pc|pcs|pce|pces|box|bundle|nos|dozen|pkt|piece|coil|mtr|kg|set)\b/i;
  return lines.length >= 2 || qtyish.test(text);
}

export function wantsSingleLatest(text) {
  return /\b(latest|last\s*one|newest|abhi\s*ka|aakhri|akhri|naya|nayi)\b.*\b(bill|invoice)\b|\b(bill|invoice)\b.*\b(latest|last\s*one|newest|aakhri|akhri|naya|nayi)\b/i.test(String(text || ''));
}

export function extractOrderNumber(text) {
  const m = text.match(/order\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\-]{2,})/i);
  if (m) return m[1];
  const m2 = text.match(/\b([A-Z]{2,}-?\d{2,}[A-Za-z0-9\-]*)\b/);
  return m2 ? m2[1] : null;
}

export async function classify(text, settings = {}) {
  const command = String(text || '').trim().toLowerCase().replace(/[.!]+$/g, '').trim();
  if (/^(?:hi+|hello|hey|namaste|namaskar|ram ram|how\s*(?:are|r)\s*(?:you|u)|hru|kaise ho|kese ho)$/.test(command)) {
    return { intent: 'greeting', confidence: 1, modelUsed: 'deterministic-small-talk' };
  }
  if (isOrderStartCommand(command)) {
    return { intent: 'place_order', confidence: 1, modelUsed: 'deterministic-order-start' };
  }
  if (/^(confirm order|order confirm|yes confirm|haan confirm|confirm karo)$/.test(command)) {
    return { intent: 'confirm_order', confidence: 1, modelUsed: 'deterministic-command' };
  }
  if (/^(cancel order|order cancel|cancel karo|nahi chahiye)$/.test(command)) {
    return { intent: 'cancel_order', confidence: 1, modelUsed: 'deterministic-command' };
  }
  const scores = Object.entries(INTENTS)
    .filter(([id]) => id !== 'confirm_order' && id !== 'cancel_order')
    .map(([id, def]) => ({ id, score: keywordScore(text, def.keywords) }));
  scores.sort((a, b) => b.score - a.score);
  let top = scores[0];
  if (top.id === 'place_order' || top.id === 'order_status') {
    if (extractOrderNumber(text) || /\b(status|kaha|where|kab|update|track)\b/i.test(text)) top = { id: 'order_status', score: Math.max(top.score, 2) };
    else if (looksLikeOrderList(text)) top = { id: 'place_order', score: Math.max(top.score, 2) };
  }
  let confidence = top.score >= 2 ? 0.9 : top.score === 1 ? 0.6 : 0;
  let intent = top.score > 0 ? top.id : null;
  let modelUsed = 'keyword';

  if ((!intent || confidence < 0.6) && looksLikeOrderList(text) && !/\b(status|kaha|where|kab|balance|baki|bill|price|rate|scheme)\b/i.test(text)) {
    intent = 'place_order'; confidence = 0.8; modelUsed = 'keyword-shape';
  }

  if ((!intent || confidence < 0.8) && await Ollama.isAvailable().catch(() => false)) {
    try {
      const list = Object.keys(INTENTS).map((id) => ({ id, label: id.replace('_', ' ') }));
      const picked = await Ollama.classifyIntent(text, list);
      if (picked && picked !== 'confirm_order' && picked !== 'cancel_order') {
        intent = picked;
        confidence = Math.max(confidence, 0.7);
        modelUsed = Ollama.config().model;
      }
    } catch {  }
  }
  return { intent, confidence, modelUsed };
}

const ACCOUNT_QUESTION = /\b(balance|baki|baaki|bakaya|outstanding|dues?|hisa+b|statement|khata|ledger|bills?|invoice|parchi|purchi|order status|my order|where is my order|order kaha|kab aayega|kab milega|dispatch|delivery|agent|human|staff|complaint|shikayat|sikayat|price|rate|daam|mrp|stock|scheme|offer|discount)\b/i;

function orderReply(replyText, extra = {}) {
  return { replyText, intent: 'place_order', confidence: 1, modelUsed: 'deterministic-order', handover: false, toolCalled: null, toolSuccess: true, draftId: null, lowConfidence: false, ...extra };
}

function continueOrder({ text, session, identity, conversationId, messageId }) {
  if (Session.isCancelReply(text)) { Session.closeSession(conversationId); return orderReply(ORDER_CANCELLED_REPLY, { intent: 'cancel_order' }); }
  if (Session.isDoneReply(text)) {
    Session.closeSession(conversationId);
    if (!session.text.trim()) return orderReply(ORDER_NOTHING_REPLY);
    let result;
    try { result = Tools.TOOLS.uploadOrderForReview({ identity, text: session.text, conversationId, messageId }); }
    catch (e) { result = { ok: false, text: 'Something went wrong while saving your order. The Avatar team will help you shortly.', error: String(e.message || e) }; }
    return orderReply(result.text, { toolCalled: 'uploadOrderForReview', toolSuccess: !!result.ok, draftId: result.data?.draftId || null, toolData: result.data || null, handover: !result.ok });
  }
  if (Session.isMoreReply(text)) return orderReply(ORDER_CONTINUE_REPLY);
  if (ACCOUNT_QUESTION.test(text) && !/\d/.test(text)) return null;
  Session.appendLines(conversationId, text);
  return orderReply(ORDER_MORE_REPLY);
}

const SUPPORT_MINUTES = 30;
const PRODUCT_FAULT = /\b(complaint|complain|problem|issue|warranty|guarantee|replace|repair|kharab|kharaab|defective|not working|nahi chal|band|broken|toot|fault|faulty|burn|burnt|jal|fuse|fused|flicker|flickering|noise|spark|dead)\b/i;
const supportPending = new Map(); 
const SUPPORT_ASK = {
  complaint: 'Please tell us which product, what the problem is, and roughly when it was bought. You can send a photo of the product and the bill too.',
  warranty: 'For a warranty claim, please send the product name, what is wrong with it, and the bill number or purchase date. A photo of the product (and its serial number, if it has one) helps us check it faster.',
};
function supportGet(conversationId) {
  const p = supportPending.get(conversationId);
  if (!p) return null;
  if (Date.now() - p.at > SUPPORT_MINUTES * 60_000) { supportPending.delete(conversationId); return null; }
  return p;
}
function supportReply(replyText, extra = {}) {
  return { replyText, intent: 'complaint', confidence: 1, modelUsed: 'deterministic-support', handover: false, toolCalled: null, toolSuccess: true, lowConfidence: false, ...extra };
}
function supportDetail(text) {
  const left = stripKeywords(String(text || ''), [...INTENTS.complaint.keywords, ...INTENTS.warranty.keywords, 'have', 'want', 'register', 'karna', 'karni', 'chahiye', 'mera']);
  return left.split(/\s+/).filter((w) => w.length > 1).length >= 3 ? text : '';
}
async function registerSupport({ kind, text, identity, conversationId, messageType }) {
  let result;
  try { result = await Tools.TOOLS.createServiceComplaint({ identity, text, messageType, conversationId, kind }); }
  catch (e) { result = { ok: false, text: 'Something went wrong. The Avatar team will help you shortly.', error: String(e.message || e) }; }
  if (result.ok && conversationId != null) supportPending.set(conversationId, { kind, complaintId: result.data?.complaintId, reference: result.data?.complaintReference, at: Date.now() });
  else if (conversationId != null) supportPending.delete(conversationId);
  return supportReply(result.ok && messageType === 'text' ? `${result.text} You can send photos of the product and the bill here.` : result.text, {
    intent: kind, toolCalled: 'createServiceComplaint', toolSuccess: !!result.ok, toolData: result.data || null, handover: !!result.data?.requiresStaffReview,
  });
}
function startSupport({ kind, text, identity, conversationId, messageType }) {
  const detail = messageType !== 'text' ? (String(text || '').trim() || 'Photo sent on WhatsApp') : supportDetail(text);
  if (detail) return registerSupport({ kind, text: detail, identity, conversationId, messageType });
  if (conversationId != null) supportPending.set(conversationId, { kind, complaintId: null, at: Date.now() });
  return supportReply(SUPPORT_ASK[kind] || SUPPORT_ASK.complaint, { intent: kind });
}
async function continueSupport({ text, pending, identity, conversationId, messageType }) {
  const body = String(text || '').trim();
  if (Session.isCancelReply(body)) { supportPending.delete(conversationId); return supportReply('Okay, nothing was registered.'); }
  if (pending.complaintId) {
    if (messageType !== 'text' && !body) {
      pending.at = Date.now();
      return supportReply(`Thank you, the photo is added to ${pending.reference || 'your complaint'}.`, { intent: pending.kind, toolData: { complaintId: pending.complaintId, complaintReference: pending.reference } });
    }
    return null;
  }
  if (!body && messageType === 'text') return null;
  if (body && ACCOUNT_QUESTION.test(body) && !PRODUCT_FAULT.test(body) && body.split(/\s+/).length <= 6) { supportPending.delete(conversationId); return null; }
  return registerSupport({ kind: pending.kind, text: body || 'Photo sent on WhatsApp', identity, conversationId, messageType });
}

function hasHandoverKeyword(text, settings) {
  const kws = (settings.handoverKeywords && settings.handoverKeywords.length ? settings.handoverKeywords : DEFAULTS.handoverKeywords);
  const t = text.toLowerCase();
  return kws.some((k) => t.includes(String(k).toLowerCase()));
}

export async function respond({ text, selectionId = '', identity, settings = {}, history = [], conversationId = null, messageId = null, messageType = 'text', cart = null, waMessageId = null, location = null, profileName = null }) {
  const s = { ...DEFAULTS, ...settings };
  const threshold = s.confidenceThreshold ?? DEFAULTS.confidenceThreshold;
  const linked = identity && identity.status === 'linked';
  const selectedCommand = menuCommandForReply(selectionId) || menuCommandForReply(text);
  const effectiveText = selectedCommand || String(text || '');
  const menuSelection = !!selectedCommand;
  const conversational = s.naturalReplies !== false && !menuSelection;

  if (!linked && identity?.status !== 'blocked' && s.customerBot !== false) {
    const out = await Customer.respond({ text: effectiveText, rawText: String(text || ''), selectionId, identity, conversationId, messageType, location, profileName, history });
    if (out) return out;
  }

  if (effectiveText === '__show_self_service_menu__') {
    const menu = linked && s.menuEnabled ? getSelfServiceMenu() : null;
    return {
      replyText: menu ? 'Choose another option.' : selfServiceMenuText(),
      intent: 'self_service_menu', confidence: 1, modelUsed: 'deterministic-menu',
      handover: false, toolCalled: null, toolSuccess: true, lowConfidence: false, menu,
    };
  }

  if (cart) {
    if (!linked) return { replyText: s.unknownNumberReply, intent: 'cart_order', confidence: 1, modelUsed: 'deterministic-cart', handover: true, toolCalled: null, unauthorized: true };
    const placed = await placeCartOrder(identity, cart, waMessageId);
    return {
      replyText: placed.ok
        ? `Thank you! Your order ${placed.orderNumber} with ${placed.lines} item${placed.lines === 1 ? '' : 's'} has been sent. Avatar will check prices and stock and confirm it here.`
        : `Sorry, your cart could not be sent as an order: ${placed.error} Please type your order here, or type "agent" to reach our team.`,
      intent: 'cart_order', confidence: 1, modelUsed: 'deterministic-cart', handover: !placed.ok, toolCalled: 'placeCartOrder', toolSuccess: placed.ok, lowConfidence: false,
    };
  }

  if (linked && conversationId != null && !menuSelection) {
    const pending = supportGet(conversationId);
    if (pending) {
      const step = await continueSupport({ text: effectiveText, pending, identity, conversationId, messageType });
      if (step) return step;
    }
  }
  if (effectiveText === '__support_complaint__' || effectiveText === '__support_warranty__') {
    if (!linked) return { replyText: s.unknownNumberReply, intent: 'complaint', confidence: 1, modelUsed: 'deterministic-menu', handover: true, toolCalled: null, unauthorized: true };
    return startSupport({ kind: effectiveText === '__support_warranty__' ? 'warranty' : 'complaint', text: '', identity, conversationId, messageType: 'text' });
  }

  if (!effectiveText.trim() && messageType !== 'text' && !menuSelection) {
    const label = MEDIA_LABELS[messageType] || 'attachment';
    if (!linked) {
      return { replyText: s.unknownNumberReply, intent: 'unsupported_media', confidence: 1, modelUsed: 'deterministic-media', handover: true, toolCalled: null, unauthorized: true };
    }
    return {
      replyText: `I received your ${label}, but I can only read text messages right now. Please type your question, or send your order as text (e.g. "10 PCS 1mm KEI wire black"). Type "agent" to reach our team.`,
      intent: 'unsupported_media', confidence: 1, modelUsed: 'deterministic-media', handover: false, toolCalled: null, toolSuccess: true, lowConfidence: false,
    };
  }

  if (hasHandoverKeyword(effectiveText, s) && !/\b(complaint|complain|problem|issue|sikayat|shikayat|repair|warranty|guarantee|replacement)\b/i.test(effectiveText)) {
    return { replyText: 'Sure — I am connecting you with the Avatar team. Someone will reply here shortly.', intent: 'human', confidence: 1, modelUsed: 'keyword', handover: true, toolCalled: null };
  }

  if (isCatalogueRequest(effectiveText)) {
    if (!linked) {
      return { replyText: s.unknownNumberReply, intent: 'catalogue', confidence: 1, modelUsed: 'deterministic-catalogue', handover: true, toolCalled: null, unauthorized: true };
    }
    const link = await orderPageLinkFor(identity);
    return {
      replyText: link ? catalogueReply(link) : 'The product list is not available right now. You can type your order here instead, for example "10 PCS 1mm KEI wire black".',
      intent: 'catalogue', confidence: 1, modelUsed: 'deterministic-catalogue', handover: false, toolCalled: 'orderPageLink', toolSuccess: !!link, lowConfidence: false,
    };
  }

  if (isOrderStartCommand(effectiveText)) {
    if (!linked) {
      return { replyText: s.unknownNumberReply, intent: 'place_order', confidence: 1, modelUsed: 'deterministic-order-start', handover: true, toolCalled: null, unauthorized: true };
    }
    if (conversationId != null) Session.openSession(conversationId);
    const link = await orderPageLinkFor(identity);
    const replyText = link ? `${ORDER_START_REPLY}\n\nOr pick items from our product list:\n${link}` : ORDER_START_REPLY;
    return { replyText, intent: 'place_order', confidence: 1, modelUsed: 'deterministic-order-start', handover: false, toolCalled: null, toolSuccess: true, draftId: null, lowConfidence: false };
  }

  if (linked && conversationId != null && !menuSelection) {
    const session = Session.getSession(conversationId);
    if (session) {
      const step = continueOrder({ text: effectiveText, session, identity, conversationId, messageId });
      if (step) return step;
    }
  }


  const { intent, confidence, modelUsed } = await classify(effectiveText, s);
  const lowConfidence = !intent || confidence < threshold;

  if (intent === 'greeting') {
    const quickActions = linked && s.menuEnabled ? getQuickActions() : null;
    return {
      replyText: quickActions ? quickActions.body : (s.menuEnabled ? selfServiceMenuText() : 'Namaste! How can we help you today?'),
      intent,
      confidence,
      modelUsed: quickActions ? 'deterministic-menu' : modelUsed,
      handover: false,
      toolCalled: null,
      quickActions,
    };
  }
  if (intent === 'human') return { replyText: 'Connecting you to the Avatar team now.', intent, confidence, modelUsed, handover: true, toolCalled: null };
  if (intent === 'restricted') return { replyText: RESTRICTED_REPLY, intent, confidence, modelUsed, handover: false, toolCalled: null, toolSuccess: true, lowConfidence: false };

  const def = intent ? INTENTS[intent] : null;

  if (def && def.needsAuth && !linked) {
    return { replyText: s.unknownNumberReply, intent, confidence, modelUsed, handover: true, toolCalled: null, unauthorized: true };
  }

  if (!def) {
    const menu = linked && s.menuEnabled ? getSelfServiceMenu() : null;
    return {
      replyText: menu ? 'I did not understand that request. Please choose an option below.' : (s.menuEnabled ? `I did not understand that request.\n\n${selfServiceMenuText()}` : 'Could you rephrase that? Or type "agent" to reach our team.'),
      intent: intent || 'unknown',
      confidence,
      modelUsed: menu ? 'deterministic-menu' : modelUsed,
      handover: false,
      toolCalled: null,
      lowConfidence: true,
      menu,
    };
  }

  if (def.tool === 'createServiceComplaint') return startSupport({ kind: intent === 'warranty' ? 'warranty' : 'complaint', text: effectiveText, identity, conversationId, messageType });

  const args = { identity, conversationId, messageType };
  if (intent === 'order_status' || intent === 'dispatch') args.requestedOrderNumber = extractOrderNumber(effectiveText);
  if (intent === 'place_order') {
    if (linked && conversationId != null) {
      Session.appendLines(conversationId, text);
      return orderReply(ORDER_MORE_REPLY, { confidence, modelUsed });
    }
    args.text = text; args.messageId = messageId;
  }
  if (intent === 'bills' && wantsSingleLatest(effectiveText)) args.limit = 1;
  let result;
  try { result = await Tools.TOOLS[def.tool](args); } catch (e) { result = { ok: false, authorized: true, text: 'Something went wrong. The Avatar team will help you shortly.', error: String(e.message || e) }; }

  let replyText = result.text;
  let usedModel = modelUsed;
  if (linked && conversational && result.ok && !['place_order', 'confirm_order', 'cancel_order', 'statement'].includes(intent)) {
    const pretty = await naturalizeReply({ text, identity, history, facts: result.text });
    if (pretty) { replyText = pretty; usedModel = 'llm-natural'; }
  }

  return {
    replyText, intent, confidence, modelUsed: usedModel,
    handover: !!result.data?.requiresStaffReview,
    toolCalled: def.tool,
    toolSuccess: !!result.ok,
    draftId: result.data?.draftId || null,
    toolData: result.data || null,
    lowConfidence,
  };
}

function stripKeywords(text, keywords) {
  let t = text;
  for (const k of keywords) t = t.replace(new RegExp(k, 'ig'), ' ');
  return t.replace(/\b(kya|hai|ka|ki|please|plz|bhai|ji)\b/gi, ' ').replace(/\s+/g, ' ').trim();
}

export { DEFAULTS };
