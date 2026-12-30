import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import { openMetaDb } from './metaDbRuntime.mjs';
import { learnPack, searchAnswers } from './retailerGrowth.mjs';
import { SALES_CONTACTS, regionForShop, salesContactList, salesContactReply } from './whatsappSalesContacts.mjs';
import { websiteUrl } from './webAddress.mjs';

const MAX_REPLIES_PER_DAY = 30;
const NEAR_KM = 40;

const DEALER_FILES = [path.join(DATA_ROOT, 'dealers.json')];
let dealersCache = { file: null, mtime: -1, shops: [] };
export function shops() {
  for (const f of DEALER_FILES) {
    let st = null;
    try { st = fs.statSync(f); } catch { continue; }
    if (dealersCache.file === f && dealersCache.mtime === st.mtimeMs) return dealersCache.shops;
    try {
      const d = JSON.parse(fs.readFileSync(f, 'utf8'));
      const list = (Array.isArray(d) ? d : d.shops || []).filter((s) => s && s.name && Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)));
      dealersCache = { file: f, mtime: st.mtimeMs, shops: list };
      return list;
    } catch {  }
  }
  return dealersCache.shops;
}
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9\u0900-\u097f ]+/g, ' ').replace(/\s+/g, ' ').trim();
function km(a, b) {
  const R = 6371, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
export function placeFromText(text) {
  const t = ` ${norm(text)} `;
  if (!t.trim()) return null;
  const list = shops();
  const hit = list.find((s) => s.town && t.includes(` ${norm(s.town)} `)) || list.find((s) => s.district && t.includes(` ${norm(s.district)} `));
  if (!hit) return null;
  const sameTown = list.filter((s) => norm(s.town) === norm(hit.town));
  return { lat: sameTown.reduce((n, s) => n + Number(s.lat), 0) / sameTown.length, lng: sameTown.reduce((n, s) => n + Number(s.lng), 0) / sameTown.length, town: hit.town, district: hit.district };
}
const RANGE_WORDS = [
  ['fans-appliances', /\b(fan|fans|pankha|geyser|heater|iron|mixer|kettle|cooler|exhaust)\b/],
  ['switches', /\b(switch|switches|socket|mcb|rccb|db|plate|board|changeover|isolator)\b/],
  ['wires-pipes', /\b(wire|wires|cable|cables|taar|pipe|pipes|conduit|casing)\b/],
  ['lighting', /\b(light|lights|panel|bulb|batten|led|downlight|cob|flood|street|strip|rope|lamp)\b/],
];
export function rangeOf(text) { const t = norm(text); return (RANGE_WORDS.find(([, re]) => re.test(t)) || [])[0] || null; }
export function nearestShops(point, { range = null, limit = 3 } = {}) {
  return shops()
    .filter((s) => !range || !Array.isArray(s.ranges) || !s.ranges.length || s.ranges.includes(range))
    .map((s) => ({ ...s, km: km(point, { lat: Number(s.lat), lng: Number(s.lng) }) }))
    .filter((s) => s.km <= NEAR_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, limit);
}
const mapsLink = (s) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([s.name, s.address, s.town].filter(Boolean).join(', '))}`;
function shopsReply(list, where, range, hi) {
  const rangeName = { lighting: 'lighting', switches: 'switches & MCBs', 'fans-appliances': 'fans & appliances', 'wires-pipes': 'wires & pipes' }[range];
  const head = hi ? `${where} ke paas Avatar${rangeName ? ` (${rangeName})` : ''} ki dukaanein:` : `Avatar shops near ${where}${rangeName ? ` for ${rangeName}` : ''}:`;
  const rows = list.map((s, i) => `${i + 1}. *${s.name}*, ${s.town}${s.km != null ? ` (about ${s.km < 1 ? 'under 1' : Math.round(s.km)} km)` : ''}${s.phone ? `\n   📞 ${s.phone}` : ''}\n   ${mapsLink(s)}`);
  const tail = hi ? 'Rate aur stock ke liye dukaan se baat karein.' : 'Call the shop for price and stock.';
  return `${head}\n\n${rows.join('\n\n')}\n\n${tail}`;
}

function familyFor(text) {
  const p = learnPack();
  if (!p) return null;
  const t = ` ${norm(text)} `;
  let best = null;
  for (const f of p.families || []) {
    const names = [f.name, ...(f.keywords || [])].map(norm).filter(Boolean);
    const score = names.reduce((n, k) => (t.includes(` ${k} `) ? Math.max(n, k.length) : n), 0);
    if (score && (!best || score > best.score)) best = { f, score };
  }
  return best?.f || null;
}
/** Links only when the company's website is saved in Company settings; otherwise the line is left out. */
const siteLink = (rest) => { const site = websiteUrl(); return site ? `${site}/products/${rest}` : ''; };
const familyLink = (f) => siteLink(`${f.division}/${f.slug}/`);
const below = (link, gap = '\n\n') => (link ? `${gap}${link}` : '');

export function wantsHindi(text) {
  const t = String(text || '');
  if (/[\u0900-\u097f]/.test(t)) return true;
  return /\b(kya|kaise|kitne|kitna|kahan|kaha|mera|mujhe|hai|hain|chahiye|kaun|wala|wali|dukan|dukaan|batao|bataiye|nahi|accha|bhai|ji)\b/i.test(t);
}

const STATE = new Map();
const TTL = 30 * 60_000;
const getState = (id) => { const s = id != null && STATE.get(id); if (!s || Date.now() - s.at > TTL) { if (id != null) STATE.delete(id); return null; } return s; };
const setState = (id, v) => { if (id != null) STATE.set(id, { ...v, at: Date.now() }); };
const clearState = (id) => { if (id != null) STATE.delete(id); };

const DAILY = new Map();
function overDailyLimit(phone) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `${phone}|${day}`;
  const n = (DAILY.get(key) || 0) + 1;
  DAILY.set(key, n);
  if (DAILY.size > 5000) for (const k of DAILY.keys()) if (!k.endsWith(day)) DAILY.delete(k);
  return n > MAX_REPLIES_PER_DAY;
}

let leadsReady = false;
function leadsDb() {
  const d = openMetaDb();
  if (!leadsReady) {
    d.exec(`CREATE TABLE IF NOT EXISTS wa_customer_leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT, name TEXT, town TEXT, kind TEXT, text TEXT,
      created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', conversation_id INTEGER)`);
    const cols = d.prepare('PRAGMA table_info(wa_customer_leads)').all().map((c) => c.name);
    for (const [c, def] of [['assigned_to', 'TEXT'], ['assigned_by', 'TEXT'], ['assigned_at', 'TEXT'], ['source', "TEXT DEFAULT 'bot'"], ['updated_at', 'TEXT']]) {
      if (!cols.includes(c)) d.exec(`ALTER TABLE wa_customer_leads ADD COLUMN ${c} ${def}`);
    }
    d.exec('CREATE INDEX IF NOT EXISTS idx_wa_leads_conv ON wa_customer_leads(conversation_id)');
    leadsReady = true;
  }
  return d;
}
export function upsertSorterLead({ conversationId, phone, name, town, text }) {
  const d = leadsDb(); const ts = new Date().toISOString();
  const open = d.prepare("SELECT * FROM wa_customer_leads WHERE conversation_id=? AND status NOT IN ('closed','lost','won','converted','spam','not interested') ORDER BY id DESC LIMIT 1").get(conversationId);
  if (open) {
    d.prepare('UPDATE wa_customer_leads SET town=CASE WHEN coalesce(town,\'\')=\'\' THEN ? ELSE town END, text=CASE WHEN coalesce(text,\'\')=\'\' THEN ? ELSE text END, name=CASE WHEN coalesce(name,\'\')=\'\' THEN ? ELSE name END, updated_at=? WHERE id=?')
      .run(String(town || '').slice(0, 120), String(text || '').slice(0, 1000), String(name || '').slice(0, 120), ts, open.id);
    return { id: Number(open.id), created: false };
  }
  const r = d.prepare("INSERT INTO wa_customer_leads (phone, name, town, kind, text, created_at, conversation_id, source, updated_at) VALUES (?,?,?,?,?,?,?,'sorter',?)")
    .run(phone || null, String(name || '').slice(0, 120), String(town || '').slice(0, 120), 'enquiry', String(text || '').slice(0, 1000), ts, conversationId ?? null, ts);
  return { id: Number(r.lastInsertRowid), created: true };
}
export function getLead(id) { return leadsDb().prepare('SELECT * FROM wa_customer_leads WHERE id=?').get(Number(id)) || null; }
export function leadForConversation(conversationId) {
  return leadsDb().prepare('SELECT * FROM wa_customer_leads WHERE conversation_id=? ORDER BY id DESC LIMIT 1').get(conversationId) || null;
}
export function assignLead(id, staff, by) {
  const ts = new Date().toISOString();
  const r = leadsDb().prepare('UPDATE wa_customer_leads SET assigned_to=?, assigned_by=?, assigned_at=?, updated_at=? WHERE id=?')
    .run(String(staff || '').slice(0, 120) || null, by || null, ts, ts, Number(id));
  return r.changes ? { ok: true } : { ok: false, error: 'Lead not found' };
}
export function saveLead({ phone, name, town, kind, text, conversationId }) {
  const r = leadsDb().prepare('INSERT INTO wa_customer_leads (phone, name, town, kind, text, created_at, conversation_id) VALUES (?,?,?,?,?,?,?)')
    .run(phone || null, String(name || '').slice(0, 120), String(town || '').slice(0, 120), kind, String(text || '').slice(0, 1000), new Date().toISOString(), conversationId ?? null);
  return Number(r.lastInsertRowid);
}
export function listLeads(limit = 300) { return leadsDb().prepare('SELECT * FROM wa_customer_leads ORDER BY id DESC LIMIT ?').all(limit); }
export function setLeadStatus(id, status) { leadsDb().prepare('UPDATE wa_customer_leads SET status=? WHERE id=?').run(String(status).slice(0, 30), Number(id)); return { ok: true }; }

export const CUSTOMER_MENU = Object.freeze({
  body: 'Namaste! Welcome to Avatar. How can we help?',
  buttonText: 'Choose',
  sections: [{ title: 'Avatar', rows: [
    { id: 'CUST_SHOP', title: 'Find a shop near me', description: 'Nearest Avatar dealers' },
    { id: 'CUST_PRODUCT', title: 'Product help', description: 'Which product, how to use it' },
    { id: 'CUST_TRADE', title: 'Dealer / electrician', description: 'Become a dealer, projects, BOQ' },
    { id: 'CUST_COMPLAINT', title: 'Complaint / warranty', description: 'A Avatar product has a problem' },
    { id: 'CUST_HUMAN', title: 'Talk to a person', description: 'Our team replies here' },
  ] }],
});
const done = (replyText, intent, extra = {}) => ({ replyText, intent, confidence: 1, modelUsed: 'customer-deterministic', handover: false, toolCalled: null, toolSuccess: true, lowConfidence: false, customer: true, ...extra });

const HELLO = 'hi+|hello+|helo|hlo+|hey|hy|namaste|namastey|namste|namaskar|namaskaar|namskar|namskaar|namaskara|pranam|pranaam|ram ram|radhe radhe|jai shree ram|jai shri ram|sat sri akal|good morning|good afternoon|good evening|gm|menu|help|madad|start';
export const GREETING_RE = new RegExp(`^(${HELLO})\\b`);
const POLITE = '(sir|ji|mam|maam|madam|bhai|bhaiya|sir ji|g|dear|team)';
export const SMALL_TALK_RE = new RegExp(`^(ok+|okay|okk|oky|k|kk|thik hai|theek hai|thik h|theek h|thik|theek|ji|ji haan|ji ha|haan|haan ji|han|ha|hmm+|hm+|accha|acha|achha|achcha|thanks|thank you|thanku|thank u|thnx|thx|ty|dhanyavad|dhanyawad|dhanyavaad|shukriya|good|nice|done|great|welcome|sure|alright|fine|👍|🙏)( ${POLITE})*$`);
export const SHOP_WORD_RE = /\b(electricals?|electric|electronics?|traders?|trading|enterprises?|agency|agencies|hardware|machinery|sanitary|stores?)\b/;
export const INTRO_WORD_RE = /\b(se|from|i am|im|we are|this is|main|mai|me|hum|here)\b/;
export const WARRANTY_RE = /\b(warranty|warrenty|waranty|warrantee|warrnty|guarantee|guaranty|gaurantee|garanti|guarntee)\b/;

const GSTIN_RE = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/i;
export function shopCardFrom(raw) {
  const s = String(raw || '');
  const lines = s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const gst = GSTIN_RE.test(s);
  const pin = /\b[1-9]\d{5}\b/.test(s.replace(/\+?\d{10,13}/g, ' '));
  const addressy = /\b(shop no|shop number|market|road|bazar|bazaar|chowk|near|mohalla|colony|nagar|gali|uttar pradesh|uttarakhand|distt|district)\b/i.test(s);
  const contacty = /\b(mobile|mob|phone|ph|email|gst|gstin)\b/i.test(s);
  if (!(gst || (pin && (addressy || contacty) && lines.length >= 2))) return null;
  const name = (lines.find((l) => !/^(mobile|mob|phone|ph|email|gst|gstin|address)\b/i.test(l) && !/\d{6}/.test(l)) || lines[0] || 'your shop').replace(/[*_~]/g, '').slice(0, 80);
  return { name, town: '' };
}

const CHAT_STOP = new Set(['sir', 'mam', 'maam', 'madam', 'msg', 'raha', 'rha', 'rahe', 'hun', 'main', 'mai', 'mein', 'aap', 'aapka', 'aapke', 'from', 'okay', 'thik', 'theek', 'haan', 'bhi', 'nahi', 'kuch', 'koi', 'batao', 'bata', 'sakte', 'skte', 'kitna', 'kitni', 'kitne', 'bada', 'chahiye', 'wala', 'wali', 'electricals', 'electrical', 'electronics', 'traders', 'enterprises', 'store', 'namaste', 'namaskar', 'hello', 'thanks', 'good', 'morning']);
const HI_EN = { kamra: 'room', kamre: 'room', kamare: 'room', kamron: 'room', pankha: 'fan', pankhe: 'fan', pankhon: 'fan', bijli: 'power', light: 'light', taar: 'wire', tar: 'wire', batti: 'light', ghar: 'house', makan: 'house', rasoi: 'kitchen', bathroom: 'bathroom', nahane: 'bath', garam: 'hot', pani: 'water', paani: 'water', chhat: 'roof', deewar: 'wall', diwar: 'wall', meter: 'meter', board: 'board' };
function mainAnswer(text) {
  const en = norm(text).split(' ').map((w) => HI_EN[w] || w).join(' ');
  const strict = strictAnswer(en);
  if (strict) return strict;
  const words = [...new Set(en.split(' ').filter((w) => w.length > 2 && !/\d/.test(w) && !FB_STOP.has(w) && !CHAT_STOP.has(w)))];
  if (!words.length) return null;
  const need = Math.max(1, Math.ceil(words.length * 0.5));
  for (const a of searchAnswers(en, 6)) {
    const q = ` ${norm(a.q)} ${norm(Array.isArray(a.k) ? a.k.join(' ') : a.k || '')} `;
    const hit = words.filter((w) => q.includes(` ${w}`)).length;
    if (hit >= need) return a;
  }
  return null;
}

export function salesRegionFor(point) {
  const near = point && Number.isFinite(Number(point.lat)) ? nearestShops(point, { limit: 1 }) : [];
  return near.length ? regionForShop(near[0]) : 'other';
}
function salesContactDone(point, hi, { all = false } = {}) {
  if (all) {
    const list = Object.keys(SALES_CONTACTS).map((region) => `${region === 'other' ? (hi ? 'Baaki jagah' : 'Other places') : region[0].toUpperCase() + region.slice(1)}:\n${salesContactList(region)}`).join('\n\n');
    return done(hi ? `Zaroor. Apne area ki sales team se seedha call ya WhatsApp par baat kijiye:\n\n${list}\n\nHamari team yahan bhi jawab degi.` : `Sure. You can call or WhatsApp our sales team for your area directly:\n\n${list}\n\nOur team will also reply here.`, 'customer_human', { handover: true, handoverReason: 'Customer asked for a person; town unknown, bot gave every area\'s numbers', toolCalled: 'salesContacts' });
  }
  const region = salesRegionFor(point);
  const names = (SALES_CONTACTS[region] || []).map((c) => c.name).join(' / ');
  return done(salesContactReply(region, { hi }), 'customer_human', { handover: true, handoverReason: `Customer asked for a person; bot gave ${names}'s number${point?.town ? ` (${point.town})` : ''}`, toolCalled: 'salesContacts' });
}
function knownPlace({ text, history = [], conversationId }) {
  const here = placeFromText(text);
  if (here) return here;
  const earlier = (history || []).filter((m) => m && m.direction === 'inbound' && m.body).map((m) => m.body).reverse();
  for (const b of earlier) { const p = placeFromText(b); if (p) return p; }
  try { const lead = conversationId != null ? leadForConversation(conversationId) : null; if (lead?.town) return placeFromText(lead.town); } catch {  }
  return null;
}

const ASK_PLACE_EN ='Please share your location (📎 → Location), or type your town or city.';
const ASK_PLACE_HI = 'Apni location bhejiye (📎 → Location), ya apne shahar/kasbe ka naam likhiye.';

export async function respond({ text = '', rawText = '', selectionId = '', identity = {}, conversationId = null, messageType = 'text', location = null, history = [] } = {}) {
  const phone = identity?.normalizedPhone || '';
  const t = norm(text);
  const hi = wantsHindi(rawText || text);
  const sel = String(selectionId || '');
  if (overDailyLimit(phone || `conv:${conversationId}`)) {
    const one = mainAnswer(text); const answers = one ? [one] : [];
    const fam = !answers.length ? familyFor(text) : null;
    if (answers.length) return done(hi ? answers[0].hi : answers[0].a, 'customer_answer', { toolCalled: 'learnAnswers' });
    if (fam) return done(`*Avatar ${fam.name}*: ${fam.line}\n${fam.body}${below(familyLink(fam))}`, 'customer_product', { toolCalled: 'family' });
    return done(hi ? 'Aaj ke liye hamari team aapko yahin jawab degi. Product ke sawaal aap ab bhi pooch sakte hain.' : 'Our team will reply here for the rest of today. You can still ask product questions.', 'customer_limit', { handover: true, handoverReason: 'Customer: daily bot limit reached' });
  }
  const state = sel && !/^CUST_MENU$/.test(sel) ? (clearState(conversationId), null) : getState(conversationId);
  const pendingNote = identity?.status === 'needs_review' ? (hi ? '\n\nAapki dukaan ki pushti hamari team jaldi karegi.' : '\n\nA team member will confirm your shop shortly.') : '';

  if (sel === 'CUST_HUMAN' || /\b(agent|human|person|insaan|staff|call me|baat karni|talk to)\b/.test(t)) {
    clearState(conversationId);
    const known = knownPlace({ text, history, conversationId });
    if (known) return salesContactDone(known, hi);
    setState(conversationId, { step: 'human_place', hi });
    return done(hi ? 'Zaroor. Aap kis shahar/kasbe se hain? (ya 📎 → Location bhejiye) Hum aapke area ke sales person ka number denge.' : 'Sure. Which town or city are you in? (or share your location: 📎 → Location) We will give you the number of the sales person for your area.', 'customer_human_place');
  }
  if (sel && state?.step === 'human_place') clearState(conversationId);
  else if (state?.step === 'human_place') {
    const isLoc = location && Number.isFinite(location.lat);
    if (isLoc || (t && !GREETING_RE.test(t) && !SMALL_TALK_RE.test(t))) {
      const hiS = hi || !!state.hi;
      const place = isLoc ? location : placeFromText(text);
      const townLike = t.split(' ').length <= 3 && !/\d/.test(t) && !/\b(number|no|send|bhejo|bhej|phone|mobile|call|price|rate|kya|what|how|please|plz|chahiye|batao|bataiye|nahi|pata)\b/.test(t);
      if (place || townLike) { clearState(conversationId); return salesContactDone(place, hiS); }
      if (!state.retried) {
        setState(conversationId, { step: 'human_place', hi: hiS, retried: true });
        return done(hiS ? 'Number dene ke liye bas apne shahar/kasbe ka naam likhiye, jaise "Jaipur" ya "Ajmer".' : 'To give you the right number, just type your town or city, for example "Jaipur" or "Ajmer".', 'customer_human_place');
      }
      clearState(conversationId);
      return salesContactDone(null, hiS, { all: true });
    }
  }

  if (location && Number.isFinite(location.lat)) {
    const range = state?.range || null;
    clearState(conversationId);
    const list = nearestShops(location, { range });
    if (!list.length) return done(hi ? 'Aapke 40 km ke andar abhi koi dukaan list mein nahi hai. Hamari team aapko sabse paas ke dealer se jodegi.' : 'There is no listed shop within 40 km of you yet. Our team will connect you with the nearest dealer.', 'customer_shop', { handover: true, handoverReason: 'Customer: no shop within 40 km' });
    return done(shopsReply(list, location.name || list[0].town, range, hi), 'customer_shop', { toolCalled: 'nearestShops' });
  }

  if (state?.step === 'place') {
    const place = placeFromText(text);
    if (place) {
      clearState(conversationId);
      const list = nearestShops(place, { range: state.range });
      if (list.length) return done(shopsReply(list, place.town, state.range, hi), 'customer_shop', { toolCalled: 'nearestShops' });
      return done(hi ? `${place.town} ke paas abhi koi dukaan list mein nahi hai. Hamari team aapko jodegi.` : `No listed shop near ${place.town} yet. Our team will connect you.`, 'customer_shop', { handover: true, handoverReason: 'Customer: no shop nearby' });
    }
    if (t && !/\b(menu|hi|hello|help)\b/.test(t)) {
      clearState(conversationId);
      return done(hi ? 'Yeh jagah hamari list mein nahi mili. Hamari team aapko sabse paas ke dealer se jodegi.' : "We couldn't find that place in our shop list. Our team will connect you with the nearest dealer.", 'customer_shop', { handover: true, handoverReason: `Customer: shop finder, place not found ("${String(text).slice(0, 60)}")` });
    }
  }
  if (state?.step === 'lead') {
    const lead = { ...state.lead };
    if (!lead.name) { lead.name = String(rawText || text).trim().slice(0, 120); setState(conversationId, { step: 'lead', lead }); return done(hi ? 'Aap kis shahar se hain?' : 'Which town are you in?', 'customer_lead'); }
    if (!lead.town) { lead.town = String(rawText || text).trim().slice(0, 120); setState(conversationId, { step: 'lead', lead }); return done(hi ? 'Aapko kya chahiye? (dealer banna, project/BOQ, electrician)' : 'What do you need? (become a dealer, a project or BOQ, electrician supplies)', 'customer_lead'); }
    lead.text = String(rawText || text).trim();
    clearState(conversationId);
    const leadId = saveLead({ phone, name: lead.name, town: lead.town, kind: lead.kind || 'enquiry', text: lead.text, conversationId });
    const team = salesContactList(salesRegionFor(placeFromText(lead.town)));
    return done(hi ? `Dhanyavaad ${lead.name} ji! Hamari team ek working day ke andar aapko call karegi. Aap seedha bhi baat kar sakte hain:\n\n${team}` : `Thank you, ${lead.name}! Our team will call you within one working day. You can also call or WhatsApp them directly:\n\n${team}`, 'customer_lead', { toolCalled: 'saveLead', leadId });
  }
  if (state?.step === 'complaint') {
    const c = { ...state.complaint };
    if (messageType === 'image' || messageType === 'document') { c.photos = (c.photos || 0) + 1; setState(conversationId, { step: 'complaint', complaint: c }); if (c.product && c.problem) return finishComplaint(c, conversationId, hi); return done(hi ? 'Photo mil gayi. Ab product ka naam aur kya problem hai likhiye.' : 'Got the photo. Now type the product and what is wrong.', 'customer_complaint'); }
    if (!c.product) { c.product = String(rawText || text).trim().slice(0, 200); setState(conversationId, { step: 'complaint', complaint: c }); return done(hi ? 'Kya problem hai, aur aap kis shahar se hain?' : 'What is the problem, and which town are you in?', 'customer_complaint'); }
    c.problem = String(rawText || text).trim().slice(0, 1000);
    return finishComplaint(c, conversationId, hi);
  }

  const raw = String(rawText || text);

  const card = !sel ? shopCardFrom(raw) : null;
  if (card) {
    const place = placeFromText(raw);
    const leadId = saveLead({ phone, name: card.name, town: place?.town || card.town || '', kind: 'dealer', text: raw, conversationId });
    const team = salesContactList(salesRegionFor(place));
    return done(hi
      ? `Dhanyavaad! ${card.name} ki jaankari hamne note kar li hai. Hamari sales team aapko call karegi; aap seedha bhi baat kar sakte hain:\n\n${team}`
      : `Thank you! We have noted the details of ${card.name}. Our sales team will call you; you can also call or WhatsApp them directly:\n\n${team}`, 'customer_lead', { toolCalled: 'saveLead', leadId });
  }

  const fromSite = raw.match(/question about your (.{2,60}?) range/i);
  if (fromSite) {
    const asked = fromSite[1].trim();
    const pack = learnPack();
    const f = (pack?.families || []).find((x) => norm(x.name) === norm(asked)) || familyFor(asked);
    const div = !f ? (pack?.divisions || []).find((x) => norm(x.name) === norm(asked)) : null;
    const range = f?.division || div?.slug || rangeOf(asked);
    setState(conversationId, { step: 'site_range', range });
    const about = f
      ? `*Avatar ${f.name}*: ${f.line}${below(familyLink(f))}`
      : div ? `*Avatar ${div.name}*: ${div.short}${below(siteLink(`${div.slug}/`))}` : '';
    const ask = hi
      ? `${asked} ke baare mein aap kya jaanna chahte hain? Sawaal likhiye, ya rate aur paas ki dukaan ke liye apna shahar likhiye.`
      : `What would you like to know about our ${asked} range? Type your question, or type your town for prices and the nearest shop.`;
    return done(about ? `Namaste! ${about}\n\n${ask}` : `Namaste! ${ask}`, 'customer_product', { toolCalled: f || div ? 'family' : null });
  }
  if (state?.step === 'site_range') {
    const place = placeFromText(raw);
    if (place && norm(raw).split(' ').length <= 4) {
      clearState(conversationId);
      const list = nearestShops(place, { range: state.range });
      if (list.length) return done(shopsReply(list, place.town, state.range, hi), 'customer_shop', { toolCalled: 'nearestShops' });
    }
  }

  if (SMALL_TALK_RE.test(t)) {
    return done(hi || /\b(ji|thik|theek|dhanyavad|dhanyawad|shukriya|haan|accha|acha|achha)\b/.test(t) ? 'Dhanyavaad ji! Aur kuch madad chahiye to "menu" likhiye.' : 'Thank you! Type "menu" if you need anything else.', 'customer_ack');
  }

  const asksShop = sel === 'CUST_SHOP' || /\b(shop|shops|dukan|dukaan|dealer near|near me|kahan milega|kaha milega|where to buy|where can i buy|nearest|store|outlet)\b/.test(t);
  const asksPrice = /\b(price|prices|rate|rates|kitne ka|kitne ki|kitne mein|kitne rupe|kitne rupaye|kya rate|cost|mrp|availability|available|stock)\b/.test(t);
  const asksSpec = /\b(lumen|lumens|lm|ip ?\d\d|ip rating|efficacy|star rating|bee star|cri)\b/.test(t);
  const asksTrade = sel === 'CUST_TRADE' || /\b(dealer ship|dealership|become a dealer|distributor|distributorship|electrician|contractor|project|boq|builder|bulk|wholesale)\b/.test(t);
  const asksWarranty = WARRANTY_RE.test(t) && /\b(kitni|kitna|kitne|how long|how many|how much|period|kya hai|kya h|rahegi|rhegi|milegi|milti|deti|dete|hai kya|years?|saal|sal|months?|mahine|what is the|whats the)\b/.test(t);
  const complaintWords = /\b(complaint|complain|problem|kharab|kharaab|not working|band ho|replace|repair|defect|fused|jal gaya)\b/.test(t);
  const asksComplaint = sel === 'CUST_COMPLAINT' || complaintWords || (WARRANTY_RE.test(t) && !asksWarranty);
  const asksCatalogue = /\b(catalogue|catalog|brochure|product list)\b/.test(t);
  const greeting = !t || GREETING_RE.test(t) || sel === 'CUST_MENU';

  if (!greeting && !asksPrice && !asksTrade && !asksComplaint && !asksShop && SHOP_WORD_RE.test(t) && INTRO_WORD_RE.test(t) && t.length <= 140) {
    const body = hi || /\b(se|main|mai|hu|hun|raha|rha|rahe)\b/.test(t) ? 'Namaste ji! Aapse jud kar khushi hui. Batayiye, kya madad karein?' : 'Namaste! Good to hear from you. How can we help?';
    const menu = JSON.parse(JSON.stringify(CUSTOMER_MENU)); menu.body = body;
    return { ...done(body, 'customer_menu'), menu };
  }

  const fam0 = asksWarranty ? familyFor(text) : null;
  const warrantyNote = !asksWarranty ? '' : hi || /\b(kitni|rhegi|rahegi|milegi|saal|kya)\b/.test(t)
    ? `Har product ki warranty alag hoti hai; woh pack aur warranty card par likhi hoti hai (claim ke liye bill sambhal kar rakhein). ${fam0 ? `Avatar ${fam0.name} ki` : 'Sahi'} warranty hamari sales team bata degi.`
    : `Warranty differs by product and is printed on the pack and the warranty card (keep the bill for any claim). Our sales team will tell you the exact warranty${fam0 ? ` for Avatar ${fam0.name}` : ''}.`;
  const hiW = hi || (asksWarranty && /\b(kitni|rhegi|rahegi|milegi|saal|kya)\b/.test(t));
  if (asksWarranty && asksTrade) {
    setState(conversationId, { step: 'lead', lead: { kind: /electrician/.test(t) ? 'electrician' : /project|boq|builder|contractor/.test(t) ? 'project' : 'dealer' } });
    return done(`${warrantyNote}\n\n${hiW ? 'Wholesale rate bhi hamari sales team deti hai. Aapka naam kya hai?' : 'Wholesale rates also come from our sales team. May I have your name?'}`, 'customer_lead');
  }
  if (asksWarranty) {
    setState(conversationId, { step: 'human_place', hi: hiW });
    return done(`${warrantyNote}\n\n${hiW ? 'Aap kis shahar se hain? Hum aapke area ki sales team ka number denge.' : 'Which town are you in? We will give you the number of the sales team for your area.'}`, 'customer_warranty', { toolCalled: fam0 ? 'family' : null });
  }

  const asksAccount = /\b(balance|baki|baaki|outstanding|bill|bills|statement|ledger|hisab|hisaab|payment|udhaar|udhar|my order|order status|mera order|dispatch)\b/.test(t);
  if (asksAccount && !asksComplaint) {
    setState(conversationId, { step: 'place', range: null });
    return done(hi
      ? 'Account ki jaankari sirf registered Avatar dukaanon ko unke apne number par milti hai. Agar aapki dukaan hai to "agent" likhiye, hamari team number jod degi.\n\nPaas ki Avatar dukaan chahiye? ' + ASK_PLACE_HI
      : 'Account details are shared only with registered Avatar shops, on their own number. If you have a shop, type "agent" and our team will link it.\n\nLooking for a Avatar shop near you? ' + ASK_PLACE_EN, 'customer_shop');
  }
  if (asksComplaint) {
    setState(conversationId, { step: 'complaint', complaint: {} });
    return done(hi ? 'Maaf kijiye. Kaunsa Avatar product hai? (photo bhi bhej sakte hain)' : 'Sorry about that. Which Avatar product is it? (you can send a photo too)', 'customer_complaint');
  }
  if (asksTrade && !asksShop) {
    setState(conversationId, { step: 'lead', lead: { kind: /electrician/.test(t) ? 'electrician' : /project|boq|builder|contractor/.test(t) ? 'project' : 'dealer' } });
    return done(asksPrice ? (hi ? 'Zaroor! Wholesale rate hamari sales team deti hai. Aapka naam kya hai?' : 'Happy to help! Wholesale rates come from our sales team. May I have your name?') : (hi ? 'Zaroor! Aapka naam kya hai?' : 'Happy to help! May I have your name?'), 'customer_lead');
  }
  if (asksShop || asksPrice) {
    const range = rangeOf(text);
    const place = placeFromText(text);
    if (place) {
      const list = nearestShops(place, { range });
      if (list.length) return done(`${asksPrice ? (hi ? 'Rate aur stock paas ki dukaan batayegi. ' : 'Your nearest shop will give you the price and stock. ') : ''}${shopsReply(list, place.town, range, hi)}`, 'customer_shop', { toolCalled: 'nearestShops' });
    }
    setState(conversationId, { step: 'place', range });
    const lead = asksPrice ? (hi ? 'Rate aur stock aapke paas ki Avatar dukaan batayegi. ' : 'Your nearest Avatar shop will give you the price and stock. ') : '';
    return done(`${lead}${hi ? ASK_PLACE_HI : ASK_PLACE_EN}`, 'customer_shop');
  }
  if (sel === 'CUST_PRODUCT') {
    return done(hi ? 'Product ke baare mein apna sawaal likhiye, jaise "12x14 kamre ke liye kaunsa pankha" ya "geyser ke liye kaunsa wire".' : 'Type your question, for example "which fan for a 12x14 room" or "which wire for a geyser".', 'customer_product');
  }
  if (greeting) {
    return { ...done(`${CUSTOMER_MENU.body}${pendingNote}`, 'customer_menu'), menu: JSON.parse(JSON.stringify(CUSTOMER_MENU)) };
  }

  const fam = familyFor(text);
  if (asksSpec) {
    const link = fam ? below(familyLink(fam)) : '';
    return done(hi ? `Yeh rating product ke dibbe aur datasheet par likhi hoti hai; dukaan aapko dikha degi.${link}` : `That rating is printed on the pack and the datasheet; the shop can show you.${link}`, 'customer_spec');
  }
  const rangeLink = fam ? familyLink(fam) : siteLink('');
  if (asksCatalogue && rangeLink) {
    const link = rangeLink;
    return done(hi ? `Avatar ki poori range yahan dekhiye:\n${link}` : `Here is the Avatar range:\n${link}`, 'customer_catalogue');
  }
  const best = mainAnswer(text); const answers = best ? [best] : [];
  if (answers.length) {
    const a = answers[0];
    const fams = (a.fams || []).map((slug) => (learnPack()?.families || []).find((f) => f.slug === slug)).filter(Boolean);
    const link = (fam || fams[0]) && websiteUrl() ? `\n\n${hi ? 'Avatar products' : 'Avatar products for this'}: ${familyLink(fam || fams[0])}` : '';
    return done(`${hi ? a.hi : a.a}${link}`, 'customer_answer', { toolCalled: 'learnAnswers' });
  }
  if (fam) {
    return done(`*Avatar ${fam.name}*: ${fam.line}\n${fam.body}${below(familyLink(fam))}\n\n${hi ? 'Rate aur stock ke liye "dukan" likhiye, paas ki dukaan bata denge.' : 'For price and stock, type "shop" and we will find the nearest one.'}`, 'customer_product', { toolCalled: 'family' });
  }
  const rangeSlug = rangeOf(text);
  const div = rangeSlug ? (learnPack()?.divisions || []).find((d) => d.slug === rangeSlug) : null;
  if (div) {
    const hiR = hi || /\b(jankari|jaankari|chahiye|caheye|chaiye|mujhe|ke bare|ke baare|bataiye|batao)\b/.test(t);
    setState(conversationId, { step: 'site_range', range: rangeSlug });
    return done(`*Avatar ${div.name}*: ${div.short}${below(siteLink(`${div.slug}/`), '\n')}\n\n${hiR ? 'Rate, size aur poori jaankari ke liye apna shahar likhiye; hum paas ki dukaan batayenge. Sales team se baat karni ho to "agent" likhiye.' : 'For prices, sizes and details, type your town and we will find the nearest shop. To talk to our sales team, type "agent".'}`, 'customer_product', { toolCalled: 'division' });
  }
  return { ...done(hi ? 'Samajh nahi aaya. Neeche se chuniye, ya "agent" likhiye.' : "I didn't get that. Pick an option below, or type \"agent\".", 'customer_menu'), menu: JSON.parse(JSON.stringify(CUSTOMER_MENU)) };
}

function finishComplaint(c, conversationId, hi) {
  clearState(conversationId);
  return done(hi ? 'Dhanyavaad. Aapki shikayat hamari team ko bhej di hai; woh yahin jawab denge.' : 'Thank you. Your complaint has gone to our team; they will reply here.', 'customer_complaint', {
    handover: true, handoverReason: `Customer complaint: ${c.product || 'product'} — ${String(c.problem || '').slice(0, 160)}${c.photos ? ` (${c.photos} photo${c.photos > 1 ? 's' : ''})` : ''}`,
  });
}

const FB_ASKS_SHOP = /\b(shop|shops|dukan|dukaan|dealer near|near me|kahan milega|kaha milega|where to buy|where can i buy|nearest|store|outlet)\b/;
const FB_ASKS_PRICE = /\b(price|prices|rate|rates|kitne ka|kitne ki|kitne mein|kya rate|cost|mrp|availability|available|stock)\b/;
const FB_ASKS_COMPLAINT = /\b(complaint|complain|problem|kharab|kharaab|not working|band ho|warranty|guarantee|replace|repair|defect|fused|jal gaya)\b/;
const FB_ASKS_ACCOUNT = /\b(balance|baki|baaki|outstanding|bill|bills|statement|ledger|hisab|hisaab|payment|udhaar|udhar|my order|order status|mera order|dispatch)\b/;
const FB_ASKS_CATALOGUE = /\b(catalogue|catalog|brochure|product list)\b/;
const FB_PERSON_ONLY = /^(hi+|hello|hey|namaste|namaskar|ok|okay|thanks|thank you|talk to a person|agent|human|staff|call me|menu|help)$/;
const FB_STOP = new Set(['the', 'and', 'for', 'you', 'your', 'have', 'has', 'what', 'which', 'how', 'can', 'are', 'is', 'about', 'with', 'this', 'that', 'question', 'avatar', 'please', 'want', 'need', 'kya', 'hai', 'hain', 'kaise', 'mujhe', 'mera', 'liye', 'ke', 'ki', 'ka', 'bhai', 'ji', 'range', 'product', 'products']);
function strictAnswer(text) {
  const p = learnPack();
  if (!p || !Array.isArray(p.answers)) return null;
  const words = [...new Set(norm(text).split(' ').filter((w) => w.length > 2 && !FB_STOP.has(w)))];
  if (words.length < 2) return null;
  let best = null;
  for (const a of p.answers) {
    const q = norm(a.q);
    const hit = words.filter((w) => q.includes(w)).length;
    if (hit >= 2 && hit / words.length >= 0.6 && (!best || hit > best.hit)) best = { a, hit };
  }
  return best ? best.a : null;
}
export function answerForFallback({ texts = [], earlierTexts = [], knownTown = null, awaitingPlace = false } = {}) {
  const list = (texts || []).map((x) => String(x || '')).filter((x) => x.trim());
  if (!list.length) return null;
  const hi = list.some((x) => wantsHindi(x));
  const before = (earlierTexts || []).map((x) => String(x || ''));
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const raw = list[i];
    const t = norm(raw);
    if (!t || FB_PERSON_ONLY.test(t)) continue;
    const context = [...before, ...list.slice(0, i)].reverse();
    const asksShop = FB_ASKS_SHOP.test(t);
    const asksPrice = FB_ASKS_PRICE.test(t);
    const asksComplaint = FB_ASKS_COMPLAINT.test(t);
    if (FB_ASKS_ACCOUNT.test(t) && !asksComplaint) return null; 
    const placeNow = awaitingPlace && !asksShop && !asksPrice ? placeFromText(raw) : null;
    if (placeNow) {
      const range = context.map(rangeOf).find(Boolean) || null;
      const near = nearestShops(placeNow, { range });
      if (!near.length) return null;
      return { replyText: shopsReply(near, placeNow.town, range, hi), intent: 'customer_shop', toolCalled: 'nearestShops', hi };
    }
    if (asksShop || asksPrice) {
      const range = rangeOf(raw) || context.map(rangeOf).find(Boolean) || null;
      const place = placeFromText(raw) || context.map(placeFromText).find(Boolean) || (knownTown ? placeFromText(knownTown) : null);
      const priceLead = asksPrice ? (hi ? 'Rate aur stock aapke paas ki Avatar dukaan batayegi. ' : 'Your nearest Avatar shop will give you the price and stock. ') : '';
      if (place) {
        const near = nearestShops(place, { range });
        if (!near.length) return null; 
        return { replyText: `${priceLead}${shopsReply(near, place.town, range, hi)}`, intent: 'customer_shop', toolCalled: 'nearestShops', hi };
      }
      return { replyText: `${priceLead}${hi ? ASK_PLACE_HI : ASK_PLACE_EN}`, intent: 'customer_shop', toolCalled: null, awaitingPlace: true, hi };
    }
    if (asksComplaint) {
      return { replyText: hi ? 'Maaf kijiye. Kaunsa Avatar product hai, kya problem hai aur aap kis shahar se hain? Product ki photo bhi yahin bhej dijiye, hamari team shikayat darj karegi.' : 'Sorry about that. Please send the Avatar product name, what is wrong and your town, with a photo of the product if you can. Our team will register the complaint.', intent: 'customer_complaint', toolCalled: null, hi };
    }
    const fam = familyFor(raw);
    const rangeLink = fam ? familyLink(fam) : siteLink('');
    if (FB_ASKS_CATALOGUE.test(t) && rangeLink) {
      const link = rangeLink;
      return { replyText: hi ? `Avatar ki poori range yahan dekhiye:\n${link}` : `Here is the Avatar range:\n${link}`, intent: 'customer_catalogue', toolCalled: null, hi };
    }
    const a = strictAnswer(raw);
    if (a) {
      const fams = (a.fams || []).map((slug) => (learnPack()?.families || []).find((f) => f.slug === slug)).filter(Boolean);
      const link = (fam || fams[0]) && websiteUrl() ? `\n\n${hi ? 'Avatar products' : 'Avatar products for this'}: ${familyLink(fam || fams[0])}` : '';
      return { replyText: `${hi ? a.hi : a.a}${link}`, intent: 'customer_answer', toolCalled: 'learnAnswers', hi };
    }
    if (fam && !/\b(question|query|sawal|sawaal|poochna|puchna)\b/.test(t)) {
      return { replyText: `*Avatar ${fam.name}*: ${fam.line}\n${fam.body}${below(familyLink(fam))}\n\n${hi ? 'Rate aur stock ke liye paas ki dukaan se baat karein.' : 'For price and stock, ask your nearest Avatar shop.'}`, intent: 'customer_product', toolCalled: 'family', hi };
    }
  }
  return null;
}
