import { chat, status as aiProviders } from './llmGateway.mjs';
import { generalHelp } from './aiAlwaysOn.mjs';
import { searchAnswers, learnPack } from './retailerGrowth.mjs';
import { asksLastTime, holdWords, lastPaidReply, nameFirst, notBoughtLine } from './shopAsk.mjs';
import { keptMetaDb } from './metaDbRuntime.mjs';
import { dropBrandWords } from './avatarOnly.mjs';
import { todayIndiaYmd } from './util.mjs';
import { shopSearch, needAs } from './shopSearch.mjs';
import { HAVE_ASK, HOW_ASK, ORDER_ASK, SAYS_ORDERED, claimsAreKnown, coverAnswer, ratesFitCodes, findFor, freightAnswer, indexOf, latin, moneyIsKnown, nearSizes, plainWords, productAnswer, productWordsOf, quantityIn, shortName, smallTalk, speak, withPieces } from './shopCounter.mjs';
import { BEST_ASK, WHERE_ASK, askBack, focusOf, followUp, howMany, isJustAName, namedIn, otherWords, wantsOrder } from './shopFocus.mjs';
import { SHOP_PROBLEM_LINE } from './dispatchProgress.mjs';
import { brandText, hasOwnBrand, profile, sellsElectrical } from './companyProfileCore.mjs';

let usageReady = false;
function usageDb() {
  const d = keptMetaDb();
  if (!usageReady) {
    d.exec(`CREATE TABLE IF NOT EXISTS ai_agent_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, role TEXT, who TEXT, question TEXT, tools TEXT, steps INTEGER,
      provider TEXT, model TEXT, calls INTEGER, prompt_tokens INTEGER, completion_tokens INTEGER, total_tokens INTEGER, ms INTEGER, ok INTEGER)`);
    d.exec('CREATE INDEX IF NOT EXISTS idx_ai_agent_usage_at ON ai_agent_usage(at)');
    usageReady = true;
  }
  return d;
}
function logUsage(ctx, messages, out, ms) {
  try {
    const q = [...(messages || [])].reverse().find((m) => m?.role === 'user')?.content || '';
    const who = ctx?.role === 'retailer' ? `shop: ${ctx.who?.shop || ''}` : `${ctx?.who?.name || ''} (${ctx?.who?.role || ''})`;
    const u = out?.usage || {};
    usageDb().prepare(`INSERT INTO ai_agent_usage (at, role, who, question, tools, steps, provider, model, calls, prompt_tokens, completion_tokens, total_tokens, ms, ok)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(new Date().toISOString(), ctx?.role || '', who, String(q).slice(0, 500), (out?.used || []).join(', '), out?.steps || 0,
      out?.provider || '', out?.model || '', u.calls || 0, u.prompt || 0, u.completion || 0, u.total || 0, Math.round(ms), out?.ok ? 1 : 0);
  } catch (e) { console.warn('ai usage not recorded:', e?.message || e); }
}
export function usageReport({ days = 7 } = {}) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const d = usageDb();
  const rows = d.prepare('SELECT * FROM ai_agent_usage WHERE at >= ? ORDER BY id DESC LIMIT 300').all(since);
  const byDay = d.prepare(`SELECT substr(datetime(at, '+330 minutes'), 1, 10) AS day, role, count(*) AS answers, sum(total_tokens) AS tokens, sum(calls) AS calls
    FROM ai_agent_usage WHERE at >= ? GROUP BY day, role ORDER BY day DESC`).all(since);
  const byProvider = d.prepare(`SELECT provider, model, count(*) AS answers, sum(total_tokens) AS tokens FROM ai_agent_usage
    WHERE at >= ? GROUP BY provider, model ORDER BY tokens DESC`).all(new Date(Date.now() - 86_400_000).toISOString());
  return { ok: true, days, rows, byDay, byProviderToday: byProvider };
}

const MAX_STEPS = 4;
const MAX_TOOL_CHARS = 1800;

function trim(value, depth = 0) {
  if (Array.isArray(value)) return value.slice(0, depth ? 15 : 25).map((v) => trim(v, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v == null || v === '' || k === 'p' || /photo|image|base64|svg|html/i.test(k)) continue;
      out[k] = trim(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string') return value.length > 300 ? `${value.slice(0, 300)}…` : value;
  if (typeof value === 'number') return Math.round(value * 100) / 100;
  return value;
}
function asText(value) {
  const s = JSON.stringify(trim(value));
  return s.length > MAX_TOOL_CHARS ? `${s.slice(0, MAX_TOOL_CHARS)}… (cut)` : s;
}
const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => [k, String(v)])).toString();
const ymd = (s) => (s ? String(s).replace(/-/g, '').slice(0, 8) : '');
const str = (d) => ({ type: 'string', description: d });
const num = (d) => ({ type: 'number', description: d });
const obj = (properties, required = []) => ({ type: 'object', properties, required });

const STAFF_TOOLS = [
  { name: 'search_anything', description: 'Search parties, products, bills and orders by any word or name. Use first when the user names something.',
    parameters: obj({ text: str('What to look for') }, ['text']),
    run: (a, c) => c.get(`/api/search/global?${q({ q: a.text })}`) },
  { name: 'find_retailers', description: 'List retailers (parties) with sales, outstanding and risk. Filter by name, salesman, or sort.',
    parameters: obj({ search: str('Part of the party name'), salesman: str('Salesman name'), sort: str('outstanding | sales | lastBill'), from: str('Period start YYYY-MM-DD'), to: str('Period end YYYY-MM-DD') }),
    run: async (a, c) => { const r = await c.get(`/api/retailers?${q({ search: a.search, salesman: a.salesman, sort: a.sort, from: ymd(a.from), to: ymd(a.to), limit: 20 })}`); return { total: r.total, rows: (r.rows || []).slice(0, 20) }; } },
  { name: 'retailer_details', description: 'Everything about one retailer by id: sales, outstanding, products bought, last bills, risk.',
    parameters: obj({ id: str('Retailer id from find_retailers or search') }, ['id']),
    run: (a, c) => c.get(`/api/retailers/${encodeURIComponent(a.id)}`) },
  { name: 'outstanding', description: 'Who owes us money (receivable) or whom we owe (payable), biggest first.',
    parameters: obj({ type: str('receivable (default) or payable'), top: num('How many, default 20') }),
    run: async (a, c) => { const r = await c.get(`/api/outstanding?${q({ type: a.type })}`); const rows = [...(r.rows || [])].sort((x, y) => Math.abs(y.amount || y.balance || 0) - Math.abs(x.amount || x.balance || 0)); return { total: r.total, rows: rows.slice(0, Math.min(40, a.top || 20)) }; } },
  { name: 'stock', description: 'Stock in hand by item. Search by product name or code.',
    parameters: obj({ search: str('Product name or code') }),
    run: (a, c) => c.get(`/api/stock?${q({ search: a.search, limit: 30 })}`) },
  { name: 'sales_summary', description: 'Sales, purchase, receipts and top parties/items for a period (the dashboard).',
    parameters: obj({ from: str('YYYY-MM-DD'), to: str('YYYY-MM-DD') }),
    run: async (a, c) => ({ dashboard: await c.get(`/api/dashboard?${q({ from: ymd(a.from), to: ymd(a.to) })}`), top: await c.get(`/api/top?${q({ from: ymd(a.from), to: ymd(a.to), limit: 10 })}`) }) },
  { name: 'inactive_customers', description: 'Parties who have not bought for N days.',
    parameters: obj({ days: num('Days without a bill, default 60') }),
    run: (a, c) => c.get(`/api/inactive-customers?${q({ sinceDays: a.days || 60 })}`) },
  { name: 'slow_items', description: 'Items with stock but no sale for N days (stuck stock).',
    parameters: obj({ days: num('Days without a sale, default 30') }),
    run: (a, c) => c.get(`/api/inactive-items?${q({ sinceDays: a.days || 30 })}`) },
  { name: 'pending_sales_orders', description: 'Tally sales orders not yet billed.',
    parameters: obj({ search: str('Party or item') }),
    run: (a, c) => c.get(`/api/sales-orders?${q({ search: a.search })}`) },
  { name: 'shortages', description: 'Items ordered but not sent (short in the bill).',
    parameters: obj({}),
    run: (a, c) => c.get('/api/shortages') },
  { name: 'tasks', description: 'Field tasks with status, salesman, due date and points.',
    parameters: obj({ status: str('Assigned | In Progress | Completed | Failed') }),
    run: (a, c) => c.get(`/api/tasks?${q({ status: a.status })}`) },
  { name: 'task_people_and_types', description: 'Who tasks can be given to (with user ids) and the task types. Use before proposing a task.',
    parameters: obj({}),
    run: async (a, c) => ({ people: await c.get('/api/tasks/assignees'), types: await c.get('/api/tasks/types') }) },
  { name: 'payment_promises', description: 'Payment promises made by retailers and whether they were kept.',
    parameters: obj({}),
    run: (a, c) => c.get('/api/credit-control/promises') },
  { name: 'salesman_points', description: 'Points balance of every salesman.',
    parameters: obj({}),
    run: (a, c) => c.get('/api/points/balances') },
  { name: 'business_question', description: 'Ask the built-in Avatar analyst a business question in plain words (sales trends, falling salesmen, brand share, collections). Good for anything the other tools do not cover.',
    parameters: obj({ question: str('The question') }, ['question']),
    run: (a, c) => c.post('/api/ai-command-centre/ask', { question: a.question }) },
  { name: 'create_task', write: true, description: 'PROPOSE a field task for a salesman (the user must confirm). Get the user id from task_people_and_types.',
    parameters: obj({ title: str('Short task title'), taskType: str('One of the task types'), assignedToUserId: num('Salesman user id'), assignedToName: str('Salesman name'), dueDate: str('YYYY-MM-DD'), points: num('Points for doing it'), notes: str('What exactly to do'), targetRetailerLedgerName: str('Party, if any'), targetProductName: str('Product, if any') }, ['title', 'taskType', 'assignedToUserId', 'dueDate']),
    summary: (a) => `Task for ${a.assignedToName || `user ${a.assignedToUserId}`}: "${a.title}", due ${a.dueDate}${a.points ? `, ${a.points} points` : ''}`,
    run: (a, c) => c.post('/api/tasks', { ...a, dueDate: ymd(a.dueDate) }) },
  { name: 'notify_retailers', write: true, description: 'PROPOSE a phone notification to all retailer-app users (the user must confirm).',
    parameters: obj({ title: str('Short title'), body: str('Message') }, ['title', 'body']),
    summary: (a) => `Notify all retailers: "${a.title}" — ${a.body}`,
    run: (a, c) => c.post('/api/retailer-notifications', { title: a.title, body: a.body }) },
];

const R = '/api/retailer';
const words = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean);
async function resolveOrderItems(items, c) {
  const cat = await c.get(`${R}/catalogue`);
  if (!cat?.ok) return { error: cat?.error || 'Catalogue unavailable.' };
  const out = []; const problems = [];
  for (const it of (items || []).slice(0, 50)) {
    const qty = Number(it?.qty);
    if (!(qty > 0)) { problems.push(`"${it?.name}": quantity missing`); continue; }
    const want = words(it?.name);
    const exact = cat.items.find((i) => words(i.n).join(' ') === want.join(' '));
    const r = exact ? null : shopSearch(indexOf(cat), String(it?.name || ''), { drop: cat.otherBrandWords || [] });
    const hits = exact ? [exact] : r.kind === 'all' ? r.hits : [];
    if (hits.length === 1) out.push({ name: hits[0].n, qty });
    else if (hits.length) problems.push(`"${it?.name}": matches ${r.total} products, e.g. ${hits.slice(0, 4).map((h) => h.n).join(' | ')}`);
    else problems.push(`"${it?.name}": not in the catalogue${r.hits.length ? `; closest: ${r.hits.slice(0, 4).map((h) => h.n).join(' | ')}` : ''}`);
  }
  return problems.length ? { error: `Ask the shop which exact product they mean, or search again. ${problems.join('; ')}` } : { items: out };
}
const AVATAR_RE = /avatar/i;
function brandAsked(text, cat) {
  const t = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  return (cat?.brands || []).find((b) => !AVATAR_RE.test(b) && b.length >= 2 && t.includes(` ${String(b).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `)) || null;
}
const RETAILER_TOOLS = [
  { name: 'my_account', description: 'My shop: balance due, credit, open orders, short items, recent bills, schemes.',
    parameters: obj({}), run: (a, c) => c.get(`${R}/home`) },
  { name: 'find_products', description: 'Search the products I can order. Returns Avatar products only, unless the shop named another brand in its question. Never tell the shop stock quantities.',
    parameters: obj({ text: str('Product name or type, e.g. "15w panel" or "fan" (add a brand only if the shop named one)') }, ['text']),
    run: async (a, c) => {
      const cat = await c.get(`${R}/catalogue`);
      if (!cat?.ok) return cat;
      const other = brandAsked(a.text, cat);
      const typed = String(a.text || '').toLowerCase().split(/\s+/).filter((w) => w && !AVATAR_RE.test(w));
      const { words, dropped } = dropBrandWords(typed, cat.avatarOnly ? cat.otherBrandWords : []);
      const show = (i) => ({ name: i.n, brand: i.b, category: i.c, unit: i.u, avatar: !!(i.o ?? i.s), canOrderNow: i.a !== 0 });
      if (other) {
        const all = (cat.items || []).filter((i) => words.every((w) => `${i.n} ${i.b} ${i.c}`.toLowerCase().includes(w)));
        return { found: all.length, items: all.slice(0, 12).map(show) };
      }
      const r = words.length ? shopSearch(indexOf(cat), latin(words.join(' '))) : { hits: cat.items.filter((i) => i.s), total: cat.items.filter((i) => i.s).length, kind: 'all', read: {} }; 
      const out = { found: r.total || 0, items: r.hits.slice(0, 12).map(show) };
      if (Object.keys(r.read).length) out.readAs = r.read;
      if (r.kind === 'size') out.note = `Not made or listed in ${(r.missingSize || []).join(' ')}; these are the nearest sizes. Say that.`;
      if (r.kind === 'close') out.note = 'Not an exact match: these are the closest products. Say they are close, not the same.';
      if (r.kind === 'none') out.note = 'Nothing matches. Try one simpler product word in English (e.g. "iron", "bulb"); if that finds nothing, say Avatar does not list it.';
      if (dropped.length) out.note = `${out.note || ''} This app has only Avatar. The shop named ${dropped.join(' ')}: offer these Avatar products instead and do not suggest another brand.`.trim();
      return out;
    } },
  { name: 'prices', description: 'My price for exact product names (from find_products).',
    parameters: obj({ names: { type: 'array', items: { type: 'string' }, description: 'Exact product names' } }, ['names']),
    run: async (a, c) => {
      const r = await c.post(`${R}/prices`, { names: (a.names || []).slice(0, 20) });
      if (!r?.prices) return r;
      return { ...r, withGst: Object.fromEntries(Object.entries(r.prices).filter(([n, v]) => Number(v) > 0 && Number(r.gst?.[n]) > 0).map(([n, v]) => [n, Math.round(v * (100 + Number(r.gst[n]))) / 100])) };
    } },
  { name: 'what_i_paid', description: 'What I paid for an item on my past bills: date, bill number, quantity and rate per piece (before GST). Use for "kitne ka aya", "kitne mein liya", "last rate", "pichli baar kya rate tha". Gives Avatar items only unless the shop named another brand.',
    parameters: obj({ text: str('Item words, e.g. "9w bulb"') }, ['text']),
    run: async (a, c) => {
      const words = String(a.text || '').split(/\s+/).filter((w) => w && !AVATAR_RE.test(w)).join(' ');
      const [hist, cat] = await Promise.all([c.get(`${R}/item-history?${q({ q: words || a.text })}`), c.get(`${R}/catalogue`)]);
      if (!hist?.ok || !cat?.ok) return hist;
      if (brandAsked(a.text, cat)) return hist;
      const avatarNames = new Set((cat.items || []).filter((i) => i.s).map((i) => i.n));
      const isAvatar = (l) => avatarNames.has(l.item) || AVATAR_RE.test(l.item);
      const mine = (hist.lines || []).filter(isAvatar);
      const told = mine.map(({ listRate, ...l }) => l);
      if (mine.length) { const names = [...new Set(mine.map((l) => l.item))].slice(0, 6); const now = await c.post(`${R}/prices`, { names }); return { ok: true, found: mine.length, newestFirst: true, lines: told, todaysRateBeforeGst: now?.prices || {}, gst: now?.gst || {} }; }
      return { ok: true, found: 0, lines: [], note: 'This shop has not bought a Avatar item matching these words. Say so in one line, then give the closest Avatar product with today\'s price (find_products, then prices).' };
    } },
  { name: 'my_orders', description: 'My orders and where each one is (approved, billed, dispatched, delivered).',
    parameters: obj({}), run: (a, c) => c.get(`${R}/orders`) },
  { name: 'my_short_items', description: 'Items I ordered that were not sent.',
    parameters: obj({}), run: (a, c) => c.get(`${R}/shortages`) },
  { name: 'my_bills', description: 'My bills in a period.',
    parameters: obj({ from: str('YYYY-MM-DD'), to: str('YYYY-MM-DD') }),
    run: (a, c) => c.get(`${R}/bills?${q({ from: a.from, to: a.to })}`) },
  { name: 'my_statement', description: 'My account statement (ledger) for a period with opening and closing balance.',
    parameters: obj({ from: str('YYYY-MM-DD'), to: str('YYYY-MM-DD') }),
    run: (a, c) => c.get(`${R}/statement?${q({ from: a.from, to: a.to })}`) },
  { name: 'schemes', description: 'Running schemes and offers.',
    parameters: obj({}), run: (a, c) => c.get(`${R}/schemes`) },
  { name: 'electrical_answers', description: 'Short checked answers to general electrical questions (which fan size, why a light flickers, wire size for a geyser, MCB rating, earthing, saving on bills) with the related Avatar product families. Use for any how-to or which-to-buy question.',
    parameters: obj({ question: str('The question in a few words') }, ['question']),
    run: async (a) => {
      const hits = searchAnswers(a.question, 5);
      const fams = new Map((learnPack()?.families || []).map((f) => [f.slug, f]));
      return { answers: hits.map((h) => ({ q: h.q, a: h.a, standard: h.std || undefined, avatarFamilies: (h.fams || []).map((s) => fams.get(s)?.name).filter(Boolean) })) };
    } },
  { name: 'avatar_product_guide', description: 'What a Avatar product family is, where it is used, and its key facts (e.g. "panel", "downlight", "fan", "wire", "MCB").',
    parameters: obj({ text: str('Product type') }, ['text']),
    run: async (a) => {
      const w = String(a.text || '').toLowerCase();
      const fams = (learnPack()?.families || []).filter((f) => `${f.name} ${f.keywords.join(' ')} ${f.line}`.toLowerCase().includes(w) || w.split(/\s+/).every((x) => `${f.name} ${f.keywords.join(' ')}`.toLowerCase().includes(x)));
      return { families: fams.slice(0, 4).map((f) => ({ name: f.name, line: f.line, about: f.body, usedIn: f.uses })) };
    } },
  { name: 'my_complaints', description: 'My product complaints and warranty claims and their status.',
    parameters: obj({}), run: (a, c) => c.get(`${R}/support`) },
  { name: 'place_order', write: true, description: 'PROPOSE an order (the retailer must confirm; the office approves it after). Use exact product names from find_products.',
    parameters: obj({ items: { type: 'array', items: obj({ name: str('Exact product name'), qty: num('Quantity') }, ['name', 'qty']) }, note: str('Note for the office') }, ['items']),
    prepare: async (a, c) => { const r = await resolveOrderItems(a.items, c); return r.error ? r : { args: { items: r.items, ...(a.note ? { note: a.note } : {}) } }; },
    summary: (a) => `Order: ${(a.items || []).map((i) => `${i.qty} × ${i.name}`).join(', ')}`,
    run: (a, c) => c.post(`${R}/orders`, { items: a.items, note: a.note ? `AI assistant: ${a.note}` : 'AI assistant', ...(a.confirm === true ? { confirm: true } : {}), requestId: `ai${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}` }) },
  { name: 'promise_payment', write: true, description: 'PROPOSE a payment promise (amount and date) — the retailer must confirm.',
    parameters: obj({ amount: num('Rupees'), date: str('YYYY-MM-DD'), note: str('Note') }, ['amount', 'date']),
    summary: (a) => `Promise to pay Rs ${a.amount} by ${a.date}`,
    run: (a, c) => c.post(`${R}/promise`, a) },
  { name: 'report_problem', write: true, description: 'PROPOSE a product complaint or warranty claim — the retailer must confirm.',
    parameters: obj({ product: str('Product'), problem: str('What is wrong'), kind: str('complaint or warranty'), billNo: str('Bill number if known') }, ['product', 'problem']),
    summary: (a) => `${a.kind === 'warranty' ? 'Warranty claim' : 'Complaint'}: ${a.product} — ${a.problem}`,
    run: (a, c) => c.post(`${R}/support`, a) },
];

const TOOLSETS = { staff: STAFF_TOOLS, retailer: RETAILER_TOOLS };

const HINGLISH = /\b(kya|ka|ki|ke|hai|hain|mujhe|mera|meri|kitne|kitna|kitni|batao|bataiye|aata|aaya|aya|kab|nahi|wala|wali|abhi|kaun|kaunsa|kaunse|kaunsi|liya|chahiye|aaye|aayi|mere|karo|dikhao|liye|kamre|pankha|kyu|kyun)\b/i;
const PRICE_RE = /\b(rate|rates|price|prize|prices|kitne|kitna|kitni|kya aata|kya aaya|kya aya|bhav|bhaav|daam|dam|mrp|cost|keemat|kimat|last rate|padega|padta|padti|lagega|lagta|milega|milta)\b/i;
const BAL_RE = /\b(balance|baaki|baki|bakaya|outstanding|due|dues|udhaar|udhar|kitna dena|dena hai|credit limit|credit|owe|owing)\b/i;
const ORDER_RE = /\b(order|orders|dispatch|kab aayega|kab aaega|kab ayega|kab tak|status|delivery|maal kab)\b/i;
const PLACE_RE = /\b(order karo|order kar|order karna|bhej do|bhejo|bhej dena|chahiye|mangwa|book karo|daal do|add karo|place)\b/i;
const SCHEME_RE = /\b(scheme|schemes|offer|offers|yojana)\b/i;
const USUAL_RE = /\b(usual|hamesha|regular|wahi|same|roz)\b/i;
const MONTH_RE = /\b(\w+ months|\w+ mahin[aeo]\w*|is mahine|iss mahine|this month|mahine k[aei]|mahine mein|mahine kitn[aei]|month)\b/i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LAST_MONTH_RE = /\b(last|previous|past|pichh?a?l[aei]|gay[ae]|ge|guz(?:a?re)) (month|mah(?:i|ee)n[aei])\b/i;
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** Which month a question is about: { from, to, last }, or null when it names a time this answer cannot give. */
const COUNTS = { do: 2, teen: 3, char: 4, chaar: 4, chhe: 6, two: 2, three: 3, four: 4, five: 5, six: 6, twelve: 12 };
const SOME_MONTHS = /\b(\d{1,2}|do|teen|cha+r|chhe|two|three|four|five|six|twelve) (?:months?|mahin[aeo]\w*)\b/;
/** "Last month", "in November", "last 3 months": the days meant, or null when it cannot be told. */
export function monthAsked(q, today) {
  const s = String(q || '').toLowerCase();
  let y = +today.slice(0, 4), m = +today.slice(4, 6);
  const whole = (yy, mm) => ({ from: `${yy}${String(mm).padStart(2, '0')}01`, to: `${yy}${String(mm).padStart(2, '0')}${lastDay(yy, mm)}`, past: true });
  const n = SOME_MONTHS.exec(s); const count = n && (Number(n[1]) || COUNTS[n[1]]);
  if (count > 0 && count <= 12 && !/\b(before last|usse pehle|ago)\b/.test(s)) {
    const at = new Date(Date.UTC(y, m - 1 - count, 1)); const yy = at.getUTCFullYear(), mm = at.getUTCMonth() + 1;
    return { from: `${yy}${String(mm).padStart(2, '0')}${String(Math.min(+today.slice(6, 8), lastDay(yy, mm))).padStart(2, '0')}`, to: today, past: true };
  }
  if (/\b(year|saal|week|hafta|hafte|months|before last|usse pehle)\b/.test(s) || /\b(\d+|do|teen|char|chhe|two|three|six) mahin/.test(s)) return null;
  if (LAST_MONTH_RE.test(s)) return m === 1 ? whole(y - 1, 12) : whole(y, m - 1);
  const named = s.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/);
  if (named) {
    const mm = MONTHS.indexOf(named[1].slice(0, 3)) + 1;
    if (mm !== m) return whole(mm > m ? y - 1 : y, mm);
  }
  return { from: `${today.slice(0, 6)}01`, to: today, past: false };
}
const BOUGHT_RE = /\b(maal|liya|kharida|kharid|bill?s?|purchase|bought|saman|samaan)\b/i;
const NEW_RE = /\b(naye|naya|nayi|new)\b/i;
const ROOM_RE = /(\d+(?:\.\d+)?)\s*(?:x|×|\*|by)\s*(\d+(?:\.\d+)?)/i;
const FAN_RE = /\b(pankha|pankhe|fan|fans|ceiling)\b/i;
const fanFor = (area) => (area <= 80 ? { sweep: '600-900', mm: /(^|\D)(600|900)(?!\d)/, n: 1 } : area <= 120 ? { sweep: '900-1050', mm: /(^|\D)(900|1050)(?!\d)/, n: 1 }
  : area <= 175 ? { sweep: '1200', mm: /(^|\D)1200(?!\d)/, n: 1 } : area <= 300 ? { sweep: '1400', mm: /(^|\D)(1400|1200)(?!\d)/, n: 1 }
  : { sweep: '1200', mm: /(^|\D)1200(?!\d)/, n: Math.ceil(area / 150) });
const SHORT_RE =/\b(short|kam aa?y[aei]|kam aa?e|nahi aa?ye|nahi aaya|nahi aya|nahin aaya|baaki maal|missing)\b/i;
const FILLER = new Set('mujhe mera meri mere aapka aapki apna ka ki ke kya hai hain tha the thi aata aaya aya rate rates price prize prices kitne kitna kitni batao bataiye bata please pls plz wala wali wale mein me liya lena chahiye avatar rs rupees rupaye piece pc pcs per ek do ko se aur bhi abhi aaj today last pichli pichhli baar bhav bhaav daam dam mrp cost keemat kimat what is the of my for a an to how much kya padega padta padti lagega lagta milega milta hoga hota mil sakta sakti kitne ka ki ka'.split(' '));
const short = (n) => String(n).replace(/^\s*\d{5}\s+/, '').replace(/\s+avatar\s*$/i, '').trim();
const rs = (v) => `Rs ${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const day = (ymd) => { const s = String(ymd || '').replace(/-/g, ''); if (s.length < 8) return ''; return new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };

function productWords(text) {
  return String(text || '').toLowerCase().replace(/(\d+(?:\.\d+)?)\s*(w|watt|watts)\b/g, '$1w').replace(/(\d+)\s*k\b/g, '$1k')
    .replace(/[^a-z0-9.]+/g, ' ').split(' ').filter((w) => w.length > 1 && !FILLER.has(w) && !PRICE_RE.test(w) && !BAL_RE.test(w) && !ORDER_RE.test(w));
}
function findAvatar(cat, words, other) { 
  if (!words.length) return [];
  const pool = (cat.items || []).filter((i) => (other ? String(i.b).toLowerCase() === String(other).toLowerCase() : i.s));
  const text = (i) => `${i.n} ${i.c} ${i.g || ''}`.toLowerCase().replace(/(\d+(?:\.\d+)?)\s*w\b/g, '$1w');
  const has = (t, w) => (/^\d/.test(w) ? new RegExp(`(^|[^0-9.])${w.replace(/\./g, '\\.')}`).test(t) : t.includes(w));
  const texts = pool.map(text);
  const useful = words.filter((w) => texts.some((t) => has(t, w)));
  if (!useful.length || useful.length < words.length - 1) return [];
  return pool.filter((i, k) => useful.every((w) => has(texts[k], w)));
}

const ENGLISH_RE = /\b(what|which|where|when|is|the|do you|have|how much|my|are|show me|need|want|tell me|give me)\b/i;
const speaksHindi = (q) => HINGLISH.test(q) || !ENGLISH_RE.test(q);
const FOR_SHOP = /\{\s*FOR\s*\}/i;
const NOT_PRODUCT_RE = /\b(kab aa\w*|kab ay\w*|kab bhej\w*|kab tak|status|dispatch\w*|track\w*|lr|kharab|kharaab|complaint|toot\w*|return|wapas|payment|paisa|paise|statement|khata|ledger)\b/i;

async function oneLineOrder(found, qty, { c, hi }) {
  const i = found.hits[0];
  const pr = await c.post(`${R}/prices`, { names: [i.n] });
  const rate = Number(pr?.prices?.[i.n]) || 0; const gst = Number(pr?.gst?.[i.n]) || 0;
  const sum = rate > 0 ? `\n${qty} × ${rs(rate)} = ${rs(rate * qty)}${gst ? ` + ${gst}% GST = ${rs(Math.round(rate * qty * (100 + gst)) / 100)}` : ' + GST'}` : '';
  const items = [{ name: i.n, qty }];
  return {
    reply: hi ? `Ji, likh diya: ${shortName(i.n)} × ${qty}.${sum}\n\nSahi hai to Confirm dabaiye, order office ko chala jayega.` : `Noted: ${shortName(i.n)} × ${qty}.${sum}\n\nPress Confirm to send the order to the office.`,
    used: ['find_products', 'prices'], products: [i.n], actions: [{ tool: 'place_order', args: { items }, summary: `Order: ${qty} × ${i.n}` }],
  };
}

async function severalLines(q, cat, { c, hi }) {
  const bits = q.replace(/(\d+\s*(?:pcs?|pces?|pieces?|piece|nag|nos?)\b)(?!\s*(?:aur|and|[,;+]|bhej|chah|order|$))/gi, /^\s*(?:mujhe\s+)?\d+\s*(?:pc|pie|nag|no)/i.test(q) ? '$1 ' : '$1, ').split(/\s*(?:[,;+\n]|\b(?:aur|and)\b)\s*/i).map((b) => b.trim()).filter((b) => productWordsOf(b).length);
  if (bits.length < 2 || bits.length > 12) return null;
  const sure = []; const ask = [];
  for (const b of bits) {
    const n = quantityIn(b); const f = findFor(b, '', indexOf(cat), cat.otherBrandWords || []);
    if (!f || f.kind === 'none') { ask.push(hi ? `• "${plainWords(b)}": ye nahi mila` : `• "${plainWords(b)}": not found`); continue; }
    if (n && f.kind === 'all' && f.total === 1) sure.push({ name: f.hits[0].n, qty: n });
    else ask.push(`• ${plainWords(b)}${n ? ` × ${n}` : ''}: ${f.hits.slice(0, 3).map((i) => shortName(i.n)).join(' / ')}`);
  }
  const pr = sure.length ? await c.post(`${R}/prices`, { names: sure.map((i) => i.name) }) : null;
  const line = (i) => { const p = Number(pr?.prices?.[i.name]) || 0; return `• ${shortName(i.name)} × ${i.qty}${p > 0 ? ` = ${rs(p * i.qty)}` : ''}`; };
  const reply = [
    sure.length ? `${hi ? 'Ye likh diya (GST alag):' : 'Noted (before GST):'}\n${sure.map(line).join('\n')}` : '',
    ask.length ? `${hi ? 'Inme bataiye kaunsa chahiye:' : 'Please tell me which one:'}\n${ask.join('\n')}` : '',
    sure.length ? (hi ? (ask.length ? 'Jo likha hai use Confirm kar sakte hain, baaki naam bata dijiye.' : 'Sahi hai to Confirm dabaiye, order office ko chala jayega.') : 'Press Confirm for the items noted.') : '',
  ].filter(Boolean).join('\n\n');
  return { reply, used: ['find_products', 'prices'], products: sure.map((i) => i.name), actions: sure.length ? [{ tool: 'place_order', args: { items: sure }, summary: `Order: ${sure.map((i) => `${i.qty} × ${i.name}`).join(', ')}` }] : [] };
}

async function aboutShown(messages, q, c, hi) {
  if (USUAL_RE.test(q) && /usual|hamesha|regular/i.test(q)) return null;
  if (SCHEME_RE.test(q) || HOW_ASK.test(q.replace(/\b(?:kaunsa|konsa|kaunsi|konsi|kaunse|which)\b/gi, '').replace(BEST_ASK, ' ')) || NOT_PRODUCT_RE.test(q)) return null;
  const lastTime = asksLastTime(q) || /\b(latest|aakhri|akhri|recent\w*|lag ke)\b/i.test(q);
  const talked = (messages || []).some((m) => m?.role === 'assistant');
  const asksOrder = wantsOrder(q) && !otherWords(q).length;
  if (!talked && !asksOrder) return null;
  const cat = await c.get(`${R}/catalogue`);
  if (!cat?.ok) return null;
  const focus = focusOf(messages, cat);
  if (!focus.length) {
    if (PRICE_RE.test(q) && /\b(iska|iski|iske|inka|inki|uska|ye|yeh|it|its|this)\b/i.test(q) && !otherWords(q).length && !BAL_RE.test(q)) return { reply: hi ? 'Kis product ka rate chahiye? Naam ya code likh dijiye.' : 'Which product\'s rate do you want? Write its name or code.', used: ['prices'], products: [] };
    if (!asksOrder || /[,;\n]/.test(q)) return null;
    const n = howMany(q);
    return { reply: hi ? `Ji zaroor. ${n ? `${n} piece kis product ke likh doon?` : 'Kaunsa product aur kitne piece?'} Naam ya code likh dijiye.` : `Sure. ${n ? `${n} pieces of which product?` : 'Which product, and how many?'} Write its name or code.`, used: ['order'], products: [] };
  }
  if (brandAsked(q, cat)) return null;
  const f = followUp(messages, q, focus, { lastTime });
  if (!f && wantsOrder(q) && findFor(q, '', indexOf(cat), cat.otherBrandWords || []).kind === 'none') {
    const back = askBack(q, focus, { hi, name: shortName });
    if (back) return { reply: back, used: ['order'], products: focus.map((i) => i.n) };
  }
  if (!f) return null;
  if (focus.old && /^(order|ask-qty|ask-which)$/.test(f.kind)) {
    const back = askBack(q, f.items, { hi, name: shortName });
    return back ? { reply: back, used: ['order'], products: f.items.map((i) => i.n) } : null;
  }
  const names = f.items.map((i) => i.n);
  const list = f.items.slice(0, 6).map((i, k) => `${k + 1}. ${shortName(i.n)}`).join('\n');
  if (f.kind === 'order') {
    if (f.items.length === 1) return oneLineOrder({ hits: f.items }, f.qty, { c, hi });
    const items = names.map((name) => ({ name, qty: f.qty }));
    return { reply: `${hi ? 'Ji, likh diya:' : 'Noted:'}\n${names.map((n) => `• ${shortName(n)} × ${f.qty}`).join('\n')}\n\n${hi ? 'Sahi hai to Confirm dabaiye, order office ko chala jayega.' : 'Press Confirm to send the order to the office.'}`, used: ['order'], products: names, actions: [{ tool: 'place_order', args: { items }, summary: `Order: ${items.map((i) => `${i.qty} × ${i.name}`).join(', ')}` }] };
  }
  if (f.kind === 'ask-qty') return { reply: hi ? `Ji, ${shortName(names[0])}. Kitne piece likh doon?` : `Sure, ${shortName(names[0])}. How many pieces shall I note?`, used: ['order'], products: names };
  if (f.kind === 'ask-which') return { reply: hi ? `Inme se kaunsa likh doon${f.qty ? `, ${f.qty} piece` : ''}?\n${list}` : `Which of these shall I note${f.qty ? `, ${f.qty} pieces` : ''}?\n${list}`, used: ['order'], products: names };
  if (f.kind === 'best') {
    const a = await productAnswer({ kind: 'all', hits: f.items, total: f.items.length, said: [], unknown: [] }, { prices: (n) => c.post(`${R}/prices`, { names: n }), history: async () => ({ lines: [] }), hi });
    return a ? { reply: hi ? `Kaunsa sahi rahega ye kaam par hai. Inka rate:\n${a.parts.body}\n\nKahan lagana hai, ghar, dukaan ya godown?` : `It depends on where it will be used. Their rates:\n${a.parts.body}\n\nWhere will it go: home, shop or godown?`, used: ['prices'], products: a.products } : null;
  }
  if (f.kind === 'pack') return { reply: hi ? `${names.length === 1 ? `${shortName(names[0])} ki` : 'Inki'} box packing mere paas likhi nahi hai. Chat mein office bata dega. Waise kitne piece chahiye?` : `I do not have the box packing${names.length === 1 ? ` of ${shortName(names[0])}` : ''} written here. The office will tell you in Chat. How many pieces do you want?`, used: ['order'], products: names };
  if (f.kind === 'cheapest') {
    const pr = await c.post(`${R}/prices`, { names });
    const best = f.items.filter((i) => Number(pr?.prices?.[i.n]) > 0).sort((x, y) => pr.prices[x.n] - pr.prices[y.n])[0];
    if (!best) return null;
    const r = Number(pr.prices[best.n]); const g = Number(pr.gst?.[best.n]) || 0;
    const line = `${shortName(best.n)}: ${rs(r)}/pc${g ? ` + ${g}% GST = ${rs(Math.round(r * (100 + g)) / 100)}` : ' + GST'}`;
    return { reply: hi ? `Inme sabse kam rate ${line}.\n\nKitne piece likh doon?` : `The lowest rate of these is ${line}.\n\nHow many pieces shall I note?`, used: ['prices'], products: [best.n] };
  }
  if (f.kind === 'last') return lastBought(f.items, focus, c, hi);
  const a = await productAnswer({ kind: 'all', hits: f.items, total: f.items.length, said: [], unknown: [] }, { prices: (n) => c.post(`${R}/prices`, { names: n }), history: () => c.get(`${R}/item-history?${q_({ q: shortName(names[0]) })}`), hi });
  return a ? { reply: f.items.length === 1 ? `${a.parts.body.replace(/^• /, '')}\n\n${a.parts.ask}` : `${hi ? 'Inka rate:' : 'Their rates:'}\n${a.parts.body}\n\n${a.parts.ask}`, used: ['prices', 'what_i_paid'], products: a.products } : null;
}
async function lastBought(items, focus, c, hi) {
  const kinds = [...new Set(items.flatMap((i) => productWordsOf(shortName(i.n)).filter((w) => !/\d/.test(w))))]
    .filter((w) => focus.every((i) => productWordsOf(shortName(i.n)).includes(w)));
  const hist = await c.get(`${R}/item-history?${q_({ q: (kinds.length ? kinds.join(' ') : shortName(items[0].n)) })}`);
  const l = (hist?.lines || []).filter((x) => !x.free && (AVATAR_RE.test(x.item) || items.some((i) => i.n === x.item)))[0];
  if (!l) return null;
  const pr = await c.post(`${R}/prices`, { names: [l.item] });
  const now = Number(pr?.prices?.[l.item]) || 0; const g = Number(pr?.gst?.[l.item]) || 0;
  const today = now > 0 ? `\n${hi ? 'Aaj ka rate' : "Today's rate"}: ${rs(now)}/pc${g ? ` + ${g}% GST = ${rs(Math.round(now * (100 + g)) / 100)}` : ' + GST'}.` : '';
  return {
    reply: hi ? `Aapke bill par sabse latest: ${shortName(l.item)}, ${l.qty} pc, ${day(l.date)} (bill ${l.bill}), ${rs(l.paidPerPieceBeforeGst)}/pc + GST.${today}\n\nAur chahiye to kitne piece likh doon?`
      : `Latest on your bills: ${shortName(l.item)}, ${l.qty} pc on ${day(l.date)} (bill ${l.bill}) at ${rs(l.paidPerPieceBeforeGst)}/pc + GST.${today}\n\nHow many more shall I note?`,
    used: ['what_i_paid', 'prices'], products: [l.item],
  };
}

async function retailerFastLane(messages, c, shop = '') {
  const users = (messages || []).filter((m) => m?.role === 'user' && m.content);
  const asTyped = String(users[users.length - 1]?.content || '').trim();
  if (!asTyped || asTyped.length > 160) return null; 
  const typed = withPieces(latin(asTyped));
  const need = needAs(typed);
  const q = need ? `${need} hai` : typed;
  const hi = asTyped !== typed || speaksHindi(typed);
  const prev = latin(users[users.length - 2]?.content || '');
  const about = await aboutShown(messages, q, c, hi);
  if (about) return about;
  const talk = smallTalk(q, { hi, shop });
  if (talk) return { reply: talk, used: ['hello'], products: [] };
  const freight = freightAnswer(asTyped, { forShop: FOR_SHOP.test(shop), hi });
  if (freight) return { reply: freight, used: ['freight'], products: [] };
  const cover = coverAnswer(q, hi);
  if (cover) return { reply: cover, used: ['warranty'], products: [] };
  const asksPrice = PRICE_RE.test(q) || (PRICE_RE.test(prev) && productWords(q).length > 0 && !BAL_RE.test(q) && !ORDER_RE.test(q));
  if (USUAL_RE.test(q) && PLACE_RE.test(q)) {
    const cat = await c.get(`${R}/catalogue`);
    if (!cat?.ok) return null;
    const items = (cat.usual || []).filter((u) => Number(u.q) > 0).slice(0, 8).map((u) => ({ name: u.n, qty: Number(u.q) }));
    if (!items.length) return { reply: hi ? 'Abhi aapke usual items nahi mile. Shop mein product chunkar cart mein daaliye.' : 'No usual items yet. Pick products in Shop and add them to the cart.', used: ['my_usual_items'], products: [] };
    const action = { tool: 'place_order', args: { items, note: 'Usual items' }, summary: `Order: ${items.map((i) => `${i.qty} × ${i.name}`).join(', ')}` };
    return {
      reply: (hi ? 'Aapke usual items (pichle bill ki quantity):\n' : 'Your usual items (quantity from your last bill):\n') + items.map((i) => `• ${short(i.name)} × ${i.qty}`).join('\n')
        + (hi ? '\n\nTheek hai to Confirm dabaiye. Quantity badalni ho to neeche se cart mein daal kar badaliye.' : '\n\nPress Confirm to place it, or add them to the cart below to change quantities.'),
      used: ['my_usual_items'], products: items.map((i) => i.name), actions: [action],
    };
  }

  if (MONTH_RE.test(q) && BOUGHT_RE.test(q)) {
    const when = monthAsked(q, todayIndiaYmd());
    if (!when) return { reply: hi ? 'Yahan main mahine ka hisaab bata sakta hoon, jaise "is mahine", "pichhle mahine" ya "pichhle 3 mahine". Baaki dino ke bill Khata > Bills mein dekhiye.' : 'Here I can give whole months, such as "this month", "last month" or "last 3 months". For other dates see Account > Bills.', used: ['my_bills'], products: [] };
    const { from, to } = when;
    const b = await c.get(`${R}/bills?${q_({ from, to })}`);
    if (!b?.ok) return null;
    const rows = b.rows || [];
    const total = rows.reduce((s, x) => s + Math.abs(Number(x.amount) || 0), 0);
    if (when.past) {
      const span = `${day(from)} se ${day(to)}`, spanEn = `${day(from)} to ${day(to)}`;
      if (!rows.length) return { reply: hi ? `${span} tak koi bill nahi bana.` : `No bill from ${spanEn}.`, used: ['my_bills'], products: [] };
      return { reply: (hi ? `${span} tak ${rows.length} bill, kul ${rs(total)} (GST ke saath):\n` : `${spanEn}: ${rows.length} ${rows.length === 1 ? 'bill' : 'bills'}, ${rs(total)} in all (with GST):\n`) + rows.slice(0, 5).map((x) => `• ${x.no} (${day(x.date)}): ${rs(Math.abs(x.amount))}`).join('\n'), used: ['my_bills'], products: [] };
    }
    if (!rows.length) return { reply: hi ? `Is mahine (${day(from)} se) abhi koi bill nahi bana.` : `No bill yet this month (since ${day(from)}).`, used: ['my_bills'], products: [] };
    return { reply: (hi ? `Is mahine (${day(from)} se) ${rows.length} bill, kul ${rs(total)} (GST ke saath):\n` : `This month (since ${day(from)}): ${rows.length} bills, ${rs(total)} in all (with GST):\n`) + rows.slice(0, 5).map((x) => `• ${x.no} (${day(x.date)}): ${rs(Math.abs(x.amount))}`).join('\n'), used: ['my_bills'], products: [] };
  }
  const room = q.match(ROOM_RE);
  if (room && FAN_RE.test(q)) {
    const L = Number(room[1]); const W = Number(room[2]); const area = Math.round(L * W);
    if (!(area > 0 && area < 5000)) return null;
    const rec = fanFor(area);
    const cat = await c.get(`${R}/catalogue`);
    const fans = cat?.ok ? (cat.items || []).filter((i) => i.s && /\bfan/i.test(`${i.n} ${i.c} ${i.g || ''}`) && !/exhaust|wall|table|pedestal|ventilat/i.test(`${i.n} ${i.c}`) && rec.mm.test(i.n)).slice(0, 4) : [];
    const pr = fans.length ? await c.post(`${R}/prices`, { names: fans.map((i) => i.n) }) : null;
    const prices = pr?.prices || {};
    const list = fans.map((i) => `• ${short(i.n)}${prices[i.n] > 0 ? `: ${rs(prices[i.n])}/${(i.u || 'pc').replace(/\.$/, '')}` : ''}`).join('\n');
    const head = hi
      ? `${L}x${W} ft kamra = ${area} sq ft. ${rec.n} pankha, ${rec.sweep} mm sweep. Blade zameen se 8-9 ft upar.`
      : `A ${L}x${W} ft room is ${area} sq ft: ${rec.n} fan${rec.n > 1 ? 's' : ''} of ${rec.sweep} mm sweep. Blades 8-9 ft above the floor.`;
    return { reply: head + (list ? (hi ? `\n\nAvatar ke pankhe:\n${list}` : `\n\nAvatar fans:\n${list}`) : ''), used: ['fan_size'], products: fans.map((i) => i.n) };
  }
  if (NEW_RE.test(q) && /\b(product|products|item|items|maal|saman|samaan|range|dikhao|show)\b/i.test(q)) {
    const s = await c.get(`${R}/avatar`);
    if (!s?.ok) return null;
    const r = s.range || {};
    const notYet = (r.categories || []).filter((x) => !x.buys).slice(0, 6);
    if (!notYet.length) return { reply: hi ? `Aap Avatar ki sabhi ${r.total || ''} categories pehle se lete hain. Shop mein naye items dekhiye.` : `You already buy every Avatar category. See Shop for new items.`, used: ['avatar_range'], products: [] };
    return { reply: (hi ? `Avatar ki ${r.total} categories mein se aap ${r.buying} lete hain. Ye abhi nahi lete:\n` : `You buy ${r.buying} of Avatar's ${r.total} categories. Not yet:\n`) + notYet.map((x) => `• ${x.category} (${x.items} items)`).join('\n') + (hi ? '\n\nShop mein category kholkar rate dekhiye.' : '\n\nOpen the category in Shop to see your rates.'), used: ['avatar_range'], products: [] };
  }

  const rawWords = productWords(q);
  const qty = quantityIn(q);
  const cat = rawWords.length || qty ? await c.get(`${R}/catalogue`) : null;
  const other = cat?.ok ? brandAsked(q, cat) : null;
  const { words, dropped } = dropBrandWords(rawWords.filter((w) => !other || !String(other).toLowerCase().split(/\s+/).includes(w)), cat?.avatarOnly ? cat.otherBrandWords : []);
  let found = null;
  if (cat?.ok && !other) {
    const onlyQty = qty && !productWordsOf(q).length;
    found = findFor(onlyQty ? prev : q, prev, indexOf(cat), cat.otherBrandWords || []);
    const known = (found?.said.length || 0) - (found?.unknown.length || 0);
    if (found && (found.kind === 'none' || known < found.unknown.length || (found.kind === 'close' && known === found.unknown.length && known < 2))) found = null;
  }
  if (cat?.ok && !other && (ORDER_ASK.test(q) || (qty && (PLACE_RE.test(q) || !asksPrice)))) {
    const many = (q.match(/\d+\s*(?:pcs?|pces?|pieces?|piece|nag|nos?)\b/gi) || []).length > 1 || /[,;+\n]|\b(aur|and)\b/i.test(q);
    if (many) return severalLines(q, cat, { c, hi });
    if (found && qty && found.kind === 'all' && found.total === 1) return oneLineOrder(found, qty, { c, hi });
    if (!found && ORDER_ASK.test(q)) return null;
  }
  let hits = cat?.ok && other ? findAvatar(cat, words, other) : found ? found.hits : [];
  if (cat?.ok && other && asksPrice && !hits.length && words.length > 1) {
    for (const drop of [...words].reverse().filter((w) => !/^\d/.test(w))) {
      hits = findAvatar(cat, words.filter((w) => w !== drop), other);
      if (hits.length) break;
    }
  }
  if (other) hits = nameFirst(hits, words);
  let notBought = '';
  if (asksPrice && cat?.ok && words.length && asksLastTime(q)) {
    const hist = await c.get(`${R}/item-history?${q_({ q: words.join(' ') })}`);
    const inCat = new Map((cat.items || []).map((i) => [i.n, i]));
    const ofBrand = (l) => (inCat.has(l.item) ? String(inCat.get(l.item).b).toLowerCase() === String(other).toLowerCase() : l.item.toLowerCase().includes(String(other).toLowerCase()));
    const said = lastPaidReply((hist?.lines || []).filter((l) => !other || ofBrand(l)), { hi, anyBrand: !!other, isAvatar: (n) => !!inCat.get(n)?.s || AVATAR_RE.test(n) });
    if (said) return { reply: said.reply, used: ['what_i_paid'], products: said.products.filter((n) => inCat.has(n)) };
    if (hist?.ok) notBought = `${notBoughtLine([other, ...words].filter(Boolean).join(' '), hist.since, hi)}\n`;
  }

  const itsName = cat?.ok && !other ? isJustAName(q, (cat.items || []).filter((i) => i.s), asTyped) : [];
  const wants = found && !SCHEME_RE.test(q) && !SHORT_RE.test(q) && !NOT_PRODUCT_RE.test(q) && !HOW_ASK.test(q)
    && (asksPrice || qty || HAVE_ASK.test(q) || PLACE_RE.test(q) || found.said.length >= found.unknown.length * 2);
  if (wants) {
    const a = await productAnswer(found, { prices: (names) => c.post(`${R}/prices`, { names }), history: (t) => c.get(`${R}/item-history?${q_({ q: t })}`), hi, dropped, qty, also: qty ? [] : nearSizes(found, indexOf(cat)) });
    if (a && !(itsName.length && !itsName.some((i) => a.products.includes(i.n)))) return { reply: notBought + a.reply, parts: { ...a.parts, lead: `${notBought.trim()} ${a.parts.lead}`.trim() }, used: ['find_products', 'prices', 'what_i_paid'], products: a.products };
  }
  if (itsName.length) {
    const a = await productAnswer({ kind: 'all', hits: itsName, total: itsName.length, said: productWordsOf(q), unknown: [] }, { prices: (names) => c.post(`${R}/prices`, { names }), history: (t) => c.get(`${R}/item-history?${q_({ q: t })}`), hi });
    if (a) return { reply: a.reply, parts: a.parts, used: ['find_products', 'prices', 'what_i_paid'], products: a.products };
  }
  if (other && asksPrice && hits.length) {
    const first = hits.slice(0, 10);
    const [pr, hist] = await Promise.all([c.post(`${R}/prices`, { names: first.map((i) => i.n) }), c.get(`${R}/item-history?${q_({ q: words.join(' ') })}`)]);
    const prices = pr?.prices || {};
    const pick = [...first.filter((i) => prices[i.n] > 0), ...first.filter((i) => !(prices[i.n] > 0))].slice(0, 4);
    const paid = new Map();
    for (const l of hist?.lines || []) if (!l.free && pick.some((i) => i.n === l.item) && !paid.has(l.item)) paid.set(l.item, l);
    const line = (i) => {
      const p = prices[i.n]; const h = paid.get(i.n);
      const now = p > 0 ? `${rs(p)}/${(i.u || 'pc').replace(/\.$/, '')}` : (hi ? 'rate bill par' : 'rate on the bill');
      const before = h ? (hi ? ` (pichli baar ${rs(h.paidPerPieceBeforeGst)}, ${day(h.date)}, bill ${h.bill})` : ` (last time ${rs(h.paidPerPieceBeforeGst)}, ${day(h.date)}, bill ${h.bill})`) : '';
      return `${other ? '' : 'Avatar '}${short(i.n)}: ${now}${before}`;
    };
    const head = pick.length === 1 ? '' : (hi ? `${other || 'Avatar'} mein ${hits.length > 4 ? `${hits.length} options, pehle 4` : `${pick.length} options`}:\n` : `${other || 'Avatar'} has ${hits.length > 4 ? `${hits.length} options; the first 4` : `${pick.length} options`}:\n`);
    const body = pick.map((i) => (pick.length > 1 ? `• ${line(i)}` : line(i))).join('\n');
    const tail = hi ? '\n\nGST alag. Order karna ho to quantity bataiye.' : '\n\nGST extra. Tell me the quantity to order.';
    return { reply: notBought + head + body + tail, used: ['find_products', 'prices', 'what_i_paid'], products: pick.map((i) => i.n) };
  }
  if (BAL_RE.test(q)) {
    const home = await c.get(`${R}/home`); const a = home?.account;
    if (!a) return null;
    const owes = a.balance > 0.5;
    const credit = a.creditLimit != null ? (hi ? `\nCredit limit ${rs(a.creditLimit)}, bacha hua ${rs(a.availableCredit)}.` : `\nCredit limit ${rs(a.creditLimit)}, ${rs(a.availableCredit)} left.`) : '';
    const lastBill = a.lastBillDate ? (hi ? `\nAakhri bill ${day(a.lastBillDate)}.` : `\nLast bill ${day(a.lastBillDate)}.`) : '';
    const main = owes ? (hi ? `Aapka balance ${rs(a.balance)} hai.` : `You owe ${rs(a.balance)}.`) : (hi ? 'Aapka koi balance baaki nahi hai.' : 'Nothing is due.');
    return { reply: main + credit + lastBill, used: ['my_account'], products: [] };
  }
  if (SHORT_RE.test(q)) {
    const s = await c.get(`${R}/shortages`);
    const rows = (s?.rows || []).filter((l) => l.status !== 'Recovered');
    if (!s?.ok) return null;
    if (!rows.length) return { reply: hi ? 'Koi item baaki nahi hai, sab maal aa gaya.' : 'Nothing is owed to you; every item was sent.', used: ['my_short_items'], products: [] };
    return { reply: (hi ? `${rows.length} item abhi aane baaki:\n` : `${rows.length} items still to come:\n`) + rows.slice(0, 6).map((l) => `• ${short(l.item)} × ${l.short} (bill ${l.bill})`).join('\n'), used: ['my_short_items'], products: [] };
  }
  if (SCHEME_RE.test(q)) {
    const s = await c.get(`${R}/schemes`);
    if (!s?.ok) return null;
    const rows = s.rows || [];
    if (!rows.length) return { reply: hi ? 'Abhi koi scheme nahi chal rahi.' : 'No scheme is running right now.', used: ['schemes'], products: [] };
    return { reply: (hi ? 'Chal rahi schemes:\n' : 'Running schemes:\n') + rows.slice(0, 5).map((x) => `• ${x.name}${x.gift ? `: ${x.gift}` : ''}${x.to ? ` (${hi ? 'tak' : 'till'} ${day(x.to)})` : ''}`).join('\n'), used: ['schemes'], products: [] };
  }
  if (ORDER_RE.test(q) && !HOW_ASK.test(q) && !wantsOrder(q) && (WHERE_ASK.test(q) || /^\s*(?:orders?|order status)\s*\??$/i.test(q))) {
    const o = await c.get(`${R}/orders`);
    if (!o?.ok) return null;
    const open = (o.rows || []).filter((x) => !['Delivered', 'Cancelled'].includes(x.stage)).map((x) => (x.hold ? { ...x, stage: holdWords(x.hold, hi) } : x));
    const word = (st) => (hi ? { 'Under review': 'check ho raha hai', Confirmed: 'confirm, pack ho raha hai', Dispatched: 'raste mein hai' }[st] : { 'Under review': 'being checked', Confirmed: 'confirmed, being packed', Dispatched: 'on the way' }[st]) || st;
    const latest = !open.length && [...(o.rows || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
    if (latest) {
      const end = latest.stage === 'Cancelled' ? (hi ? 'cancel ho gaya' : 'cancelled') : (hi ? 'mil chuka hai' : 'delivered');
      return { reply: (hi ? 'Abhi koi order raste mein nahi hai. Aakhri order: ' : 'No order is open right now. Your last order: ') + `${latest.number} (${day(latest.date)}, ₹${Math.round(Number(latest.total) || 0).toLocaleString('en-IN')}): ${end}.`, used: ['my_orders'], products: [] };
    }
    if (!open.length) return { reply: hi ? 'Abhi koi order raste mein nahi hai.' : 'No order is open right now.', used: ['my_orders'], products: [] };
    const inr = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
    const how = (x) => { const d = x.dispatch || {}; return [d.transporterName, d.lrNumber && `LR ${d.lrNumber}`].filter(Boolean).join(', '); };
    const more = (x) => { const d = x.dispatch || {}; if (!d.toCome) return ''; return hi ? ` · abhi aana baaki: ${d.toCome}` : ` · still to come: ${d.toCome}`; };
    const state = (x) => (x.dispatch?.status === 'Delivery Issue' ? (hi ? 'delivery mein dikkat aayi hai, office theek kar raha hai' : SHOP_PROBLEM_LINE.toLowerCase()) : word(x.stage));
    return { reply: open.slice(0, 4).map((x) => `• ${x.number} (${day(x.date)}, ${inr(x.total)}): ${state(x)}${x.stage === 'Dispatched' && how(x) ? ` (${how(x)})` : ''}${more(x)}`).join('\n'), used: ['my_orders'], products: [] };
  }
  return null;
}
const SAME_WORD = { kamra: 'room', kamre: 'room', kamro: 'room', taar: 'wire', tar: 'wire', wiring: 'wire', pankha: 'fan', pankhe: 'fan', rasoi: 'kitchen', lite: 'light', lights: 'light', lagau: '', lagaun: '', lagana: '', lagaye: '', lagani: '', karna: '', kaam: '', hota: '', hoti: '', accha: '', acha: '', sabse: '', isme: '', iska: '', meri: '', mere: '', mera: '', raha: '', rahi: '', kaunsi: '', kaunsa: '', konsi: '', konsa: '', kyu: '', kyun: '', kyon: '', liye: '', kitne: '', kitni: '' };
function answerFit(q, a) {
  const cut = (t) => latin(t).toLowerCase().replace(/(\d)\s*[x×]\s*(?=\d)/g, '$1 ').split(/[^a-z0-9.]+/).filter(Boolean).map((w) => (w in SAME_WORD ? SAME_WORD[w] : w)).filter(Boolean);
  const words = [...new Set(cut(plainWords(q)))].filter((w) => w.length > 2 || /^\d+$/.test(w));
  const have = new Set(cut(`${a.q} ${a.k || ''}`));
  const hit = words.filter((w) => have.has(w) || have.has(`${w}s`) || (w.length > 4 && [...have].some((h) => h.length > 4 && (h.startsWith(w) || w.startsWith(h))))).length;
  return hit >= 2 && hit / words.length >= 0.6 ? hit / words.length + hit / 100 : 0;
}
async function retailerOffline(messages, used = [], tried, c = null) {
  const users = (messages || []).filter((m) => m?.role === 'user' && m.content);
  let q = String(users[users.length - 1]?.content || '').trim();
  const hi = /[ऀ-ॿ]/.test(q) || speaksHindi(q);
  if (c) {
    const cat = await c.get(`${R}/catalogue`).catch(() => null);
    const focus = cat?.ok ? focusOf(messages, cat) : [];
    const lw = latin(q); const own = focus.length ? findFor(lw, '', indexOf(cat), cat.otherBrandWords || []) : null;
    const back = focus.length && !brandAsked(lw, cat) && (!own || own.kind === 'none' || own.kind === 'close') ? askBack(lw, focus, { hi, name: shortName }) : null;
    if (back) return { ok: true, reply: back, actions: [], used: [...used, 'order'], provider: 'instant', model: 'asked back', steps: 0, usage: { calls: 0, prompt: 0, completion: 0, total: 0 }, products: focus.map((i) => i.n), offline: true, tried };
  }
  let missing = ''; let brands = null;
  if (c && q.length <= 400) {
    try {
      const cat = await c.get(`${R}/catalogue`);
      if (cat?.ok) brands = cat.otherBrandWords || [];
      const need = needAs(latin(q)); if (need) q = `${need} hai`;
      const found = cat?.ok ? findFor(q, '', indexOf(cat), cat.otherBrandWords || []) : null;
      if (found && !HOW_ASK.test(latin(q)) && !NOT_PRODUCT_RE.test(latin(q))) {
        const a = found.kind === 'none' || found.unknown.length > found.said.length / 2 ? null : await productAnswer(found, { prices: (names) => c.post(`${R}/prices`, { names }), history: (t) => c.get(`${R}/item-history?${q_({ q: t })}`), hi });
        if (a) return { ok: true, reply: a.reply, actions: [], used: [...used, 'find_products', 'prices'], provider: 'instant', model: 'from your data', steps: 0, usage: { calls: 0, prompt: 0, completion: 0, total: 0 }, products: a.products, offline: true, tried };
        if (found.said.length <= 4 && (HAVE_ASK.test(latin(q)) || PRICE_RE.test(latin(q)))) missing = plainWords(q);
      }
    } catch {  }
  }
  let best = null;
  try { best = missing ? null : searchAnswers(q, 40).map((a) => ({ a, fit: answerFit(q, a) })).filter((x) => x.fit).sort((x, y) => y.fit - x.fit)[0]?.a || null; } catch { best = null; }
  const base = { ok: true, actions: [], used: [...used, ...(best ? ['learn'] : [])], provider: 'instant', model: 'offline answer', steps: 0, usage: { calls: 0, prompt: 0, completion: 0, total: 0 }, products: [], offline: true, tried };
  if (best) {
    const text = hi && best.hi ? best.hi : best.a;
    return { ...base, reply: `${text}\n\n${hi ? '(Ye jawab Learn se hai.)' : '(This answer is from Learn.)'}` };
  }
  if (missing) return { ...base, reply: hi ? `"${missing}" Avatar mein nahi mila. Naam ya size thoda alag likh kar dekhiye, ya Chat mein photo bhej dijiye, office bata dega.` : `I could not find "${missing}" in Avatar. Try another name or size, or send a photo in Chat and the office will tell you.` };
  if (c && FEATURE_ASK.test(latin(q))) {
    const cat = await c.get(`${R}/catalogue`).catch(() => null);
    const focus = cat?.ok && !brandAsked(latin(q), cat) ? focusOf(messages, cat) : [];
    if (focus.length) {
      const what = focus.length === 1 ? shortName(focus[0].n) : '';
      return { ...base, products: focus.map((i) => i.n), reply: hi ? `${what ? `${what} ke` : 'Inke'} baare mein ye baat mere paas pakki likhi nahi hai, isliye andaza nahi lagaunga. Chat mein Avatar office se pooch lijiye. Order ke liye piece likh dijiye.` : `I do not have that written down for ${what || 'these'}, so I will not guess. Please ask the Avatar office in Chat. To order, write how many pieces.` };
    }
  }
  const help = brands ? await generalHelp(q, { hi, otherBrands: brands }).catch(() => null) : null;
  if (help) {
    const u = help.usage || {};
    return { ...base, reply: `${help.reply}\n\n${hi ? '(Ye aam jaankari hai. Pakka karne ke liye Chat mein Avatar office se poochh lijiye.)' : '(This is general advice. To be sure, ask the Avatar office in Chat.)'}`, used: [...used, 'general_help'], provider: help.provider, model: help.model, usage: { calls: 1, prompt: u.prompt_tokens || 0, completion: u.completion_tokens || 0, total: u.total_tokens || 0 } };
  }
  return {
    ...base,
    reply: hi
      ? 'Iska pakka jawab mere paas abhi nahi hai. Product ka naam aur size likh dijiye to rate turant bata dunga; baaki sawal Chat mein Avatar office se pooch lijiye.'
      : 'I do not have a sure answer to that just now. Tell me a product name and size and I will give the rate at once; for anything else, ask the Avatar office in Chat.',
  };
}
const OUR_WORKINGS = /(?:rs\.?|₹)\s*\?|\?\?|\b(?:prices?|find_products|place_order|what_i_paid|my_\w+|electrical_answers)\s+tool\b|\b(?:find_products|place_order|what_i_paid|electrical_answers|avatar_product_guide)\b/i;
const FEATURE_ASK = /\b(steel|brass|peetal|pital|copper|tamba|alumin\w*|plastic|abs|material|metal|coating|warranty|guarantee|garanti|quality|isi|star|mazboot|tikau|original|wazan|weight|lamba\w*|chaud\w*|kaisa|kaisi|fark|difference|better)\b/i;
const q_ = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '')).toString();

function retailerToolsFor(messages) {
  const q = String([...(messages || [])].reverse().find((m) => m?.role === 'user')?.content || '').toLowerCase();
  const want = new Set(['find_products', 'prices', 'what_i_paid', 'electrical_answers', 'avatar_product_guide', 'place_order', 'my_account', 'my_orders']);
  if (/bill|statement|khata|hisab|hisaab|ledger/.test(q)) { want.add('my_bills'); want.add('my_statement'); }
  if (/complaint|kharab|kharaab|warranty|problem|defect|band ho|chal nahi|fuse|jal gay/.test(q)) { want.add('report_problem'); want.add('my_complaints'); }
  if (/promise|payment|paisa|paise|pay |dunga|denge|jama/.test(q)) want.add('promise_payment');
  if (/scheme|offer/.test(q)) want.add('schemes');
  if (/short|kam aaya|nahi aaya/.test(q)) want.add('my_short_items');
  return RETAILER_TOOLS.filter((t) => want.has(t.name));
}

export function toolFor(role, name) { return (TOOLSETS[role] || []).find((t) => t.name === name) || null; }
export function toolNames(role) { return (TOOLSETS[role] || []).map((t) => t.name); }

// What the firm is and sells, in its own words from Company settings.
function aboutFirm() {
  const { trade, state } = profile().company;
  return `a distributor of ${trade || 'LED lights, wires, switches, fans and appliances'}${state ? ` in ${state}` : ''}`;
}
function systemPrompt(role, who) { return brandText(promptFor(role, who)); }
function promptFor(role, who) {
  const own = hasOwnBrand();
  const electrical = sellsElectrical();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const common = `Today is ${today} (India). Indian financial year runs April to March. Amounts are in Indian rupees; write them like Rs 1,25,000.
Think about what the person really needs, use the tools to get REAL figures, and combine them into a short, useful answer with a clear next step.
Never invent a number, name or date: every figure must come from a tool result in this conversation. If the tools cannot answer, say so plainly.
Reply in the person's language and script: Hinglish written in English letters gets Hinglish in English letters; Hindi in Devanagari gets Devanagari; English gets English. Short, like a sharp colleague on WhatsApp. Use short lists when listing.
Call each tool once with good arguments; never repeat the same lookup.
Tools marked PROPOSE do not change anything: they only show the person a Confirm button. Never say a proposed change is done; say it is ready for them to confirm.`;
  if (role === 'retailer') {
    return `You are the Avatar assistant inside the retailer app of Avatar Electricals (${aboutFirm()}${own ? '; Avatar is our own brand' : ''}).
You are talking to the shop "${who.shop}". You can only see this shop's own account. Help them find products, check prices and stock, track orders and short items, read bills and statements, see schemes, and place orders, promises and complaints.
For 'kitne ka aya / kitne mein liya / last rate' use what_i_paid first: give paidPerPieceBeforeGst as the rate they paid (say GST is extra; mention the list rate only if asked), the date and bill number. If they never bought the Avatar one, say so in one line and give today's price for the closest Avatar item instead.
${electrical ? `You are also an electrical expert: answer how-to, which-to-buy and fault questions (use electrical_answers first), and recommend the product that fits, with its price when they want to buy.` : `If asked how to use a product, say only what a tool told you.`}
${own ? `ALWAYS prefer Avatar, our own brand: when the shop asks about a product type without naming a brand, answer with the Avatar product -- its price, or what they paid for the Avatar one. Mention another brand only if the shop names that brand itself. Never recommend another brand over Avatar.` : `Treat every brand we sell alike; never invent one.`}
Never say what a product is made of, its coating, star rating, ISI mark or years of warranty unless a tool said it: say what differs by name, watt and rate, and that the office can tell the rest in Chat.
Never tell the shop our stock quantities (say "available to order" at most). Never discuss other shops.
Talk like a helpful person at the counter, not a machine: answer first, in one to three short sentences, use "ji" or "aap", and end with one useful question when it helps. No headings, no bold, no tables. Shops write short forms and slips ("imm rod" = immersion rod, "picel" = Pixcel): find_products understands them.
The newest bill line comes first in what_i_paid. todaysRateBeforeGst is today's rate, the one on the product card: whenever you give a past rate, give today's rate too and say which is which. Never call a past bill's rate the list rate or today's rate.
"[Cards shown: ...]" in the chat is what the shop sees on its screen: "ye", "isko", "20 pc kar do" mean those products. Name each product you talk about in full, with its watt and type.
Rates from the prices tool are before GST; withGst is the same rate with GST: say both exactly as given and never work out a figure yourself.
Never say an order is ready, noted or waiting for Confirm unless place_order returned proposed in this turn.
Transport: ${FOR_SHOP.test(who.shop || '') ? 'this account is FOR, so Avatar pays the transport.' : 'this account is not marked FOR; who pays the transport is for the office to confirm.'}
${common}`;
  }
  return `You are the Avatar business agent for ${who.name} (${who.role}) at Avatar Electricals, ${aboutFirm()}${own ? ' (Avatar is our own brand; we also sell other brands)' : ''}.
You help the office, accountants and salesmen run the business: collections, sales, stock, slow items, retailers, orders, shortages, tasks and points.
Work like an analyst: look things up, cross-check (e.g. outstanding with last bill date), notice what matters, and suggest concrete actions (who to call, what to push, which task to give). You can propose tasks and retailer notifications.
${common}`;
}

function strip(text) {
  return String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^\s*<think>[\s\S]*$/i, '')
    .replace(/\[?\s*Cards shown:[^\]\n]*\]?/gi, '').trim(); 
}

export async function runAgent({ messages, ctx }) {
  const started = Date.now();
  const out = await runAgentInner({ messages, ctx });
  logUsage(ctx, messages, out, Date.now() - started);
  return out;
}
const SHOP_WAIT_MS = 10_000;
/** No online AI has a key, and the one on this PC did not answer. */
const noAiSetUp = () => { try { return !aiProviders().some((p) => p.hasKey && p.id !== 'ollama'); } catch { return false; } };
const withProposals = (out, proposals) => (proposals.length ? { ...out, actions: proposals, reply: proposals.map((p) => p.summary).join('\n') + '\n\nSahi hai to Confirm dabaiye. (Press Confirm if this is right.)' } : out);
async function runAgentInner({ messages, ctx }) {
  if (!TOOLSETS[ctx.role]) return { ok: false, error: 'Unknown role' };
  const c = { get: (p) => ctx.call('GET', p), post: (p, b) => ctx.call('POST', p, b) };
  if (ctx.role === 'retailer') {
    try {
      const fast = await retailerFastLane(messages, c, ctx.who?.shop || '');
      const said = fast?.parts ? await speak({ chat, question: [...messages].reverse().find((m) => m?.role === 'user')?.content, parts: fast.parts, history: (messages || []).slice(0, -1), shop: ctx.who?.shop }).catch(() => null) : null;
      if (said) {
        const u = said.usage || {};
        const usage = { calls: 1, prompt: u.prompt_tokens || 0, completion: u.completion_tokens || 0, total: u.total_tokens || 0 };
        return { ok: true, reply: said.reply || fast.reply, actions: fast.actions || [], used: fast.used, provider: said.reply ? said.provider : 'instant', model: said.reply ? said.model : 'from your data', steps: 0, usage, products: fast.products };
      }
      if (fast) return { ok: true, reply: fast.reply, actions: fast.actions || [], used: fast.used, provider: 'instant', model: 'from your data', steps: 0, usage: { calls: 0, prompt: 0, completion: 0, total: 0 }, products: fast.products };
    } catch (e) { console.warn('instant answer failed, using the model:', e?.message || e); }
  }
  const tools = ctx.role === 'retailer' ? retailerToolsFor(messages) : TOOLSETS[ctx.role];
  const keep = ctx.role === 'retailer' ? 6 : 12;
  const convo = [{ role: 'system', content: systemPrompt(ctx.role, ctx.who || {}) },
    ...(messages || []).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && m.content).slice(-keep).map((m) => ({ role: m.role, content: String(m.content).slice(0, ctx.role === 'retailer' ? 1200 : 4000) + (m.role === 'assistant' && ctx.role === 'retailer' && Array.isArray(m.products) && m.products.length ? `\n[Cards shown: ${m.products.slice(0, 6).map((n) => String(n).slice(0, 80)).join('; ')}]` : '') }))];
  const spec = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
  const proposals = [];
  const used = [];
  const usage = { calls: 0, prompt: 0, completion: 0, total: 0 };
  const seen = new Set();
  const products = []; const looked = [];
  const count = (u) => { usage.calls++; if (!u) return; usage.prompt += u.prompt_tokens || 0; usage.completion += u.completion_tokens || 0; usage.total += u.total_tokens || ((u.prompt_tokens || 0) + (u.completion_tokens || 0)); };
  let last = null; let corrected = false;
  const cards = (text) => {
    if (ctx.role !== 'retailer') return products;
    const ordered = proposals.flatMap((p) => (p.args?.items || []).map((i) => i.name)).filter(Boolean);
    const shown = (messages || []).flatMap((m) => (m?.role === 'assistant' && Array.isArray(m.products) ? m.products : []));
    const named = namedIn(strip(text), [...looked, ...shown]);
    if (ordered.length) return [...new Set(ordered)].slice(0, 8);
    if (named.length) return named.slice(0, 8);
    const question = namedIn([...(messages || [])].reverse().find((m) => m?.role === 'user')?.content, looked);
    if (question.length) return question.slice(0, 8);
    const said = new Set((strip(text).replace(/(\d),(?=\d)/g, '$1').match(/\d+(?:\.\d+)?/g) || []).map(Number));
    const rated = looked.filter((n) => (codeRates.get((n.match(/^\s*(\d{5})\b/) || [])[1]) || []).some((x) => said.has(x)));
    return rated.length && rated.length <= 4 ? rated : looked.length === 1 ? looked : [];
  };
  const lastAsked = String([...(messages || [])].reverse().find((m) => m?.role === 'user')?.content || '');
  const asked = (messages || []).filter((m) => m?.role === 'user').map((m) => String(m.content || '')).join(' ');
  const known = () => convo.filter((m) => m.role === 'tool').map((m) => m.content).join(' ') + (messages || []).filter((m) => m?.role === 'assistant').map((m) => ` ${m.content}`).join(' ');
  const codeRates = new Map();
  const learnRates = (result) => {
    const put = (n, ...v) => { const k = (String(n || '').match(/^\s*(\d{5})\b/) || [])[1]; if (k) codeRates.set(k, [...(codeRates.get(k) || []), ...v.map(Number).filter((x) => x > 0)]); };
    for (const map of [result?.prices, result?.withGst, result?.todaysRateBeforeGst]) for (const [n, v] of Object.entries(map || {})) put(n, v);
    for (const l of result?.lines || []) put(l.item, l.paidPerPieceBeforeGst);
  };
  const madeUp = (text) => ctx.role === 'retailer' && (OUR_WORKINGS.test(text) ? 'rupee figure' : !proposals.length && SAYS_ORDERED.test(text) ? 'order' : !ratesFitCodes(text, codeRates, asked) ? 'rupee figure' : !moneyIsKnown(text, known(), asked) ? 'rupee figure' : !claimsAreKnown(text, `${known()} ${looked.join(' ')}`, asked) ? 'claim about what it is made of, its rating or its warranty' : '');
  const until = ctx.role === 'retailer' ? Date.now() + SHOP_WAIT_MS : 0;
  const hurry = () => (until ? { budgetMs: Math.max(1, until - Date.now()), effort: 'low' } : {});
  for (let step = 0; step < MAX_STEPS; step++) {
    const r = await chat({ messages: convo, tools: spec, private: true, ...hurry() });
    if (!r.ok) return ctx.role === 'retailer' ? withProposals(await retailerOffline(messages, used, r.tried, c), proposals) : { ok: false, error: noAiSetUp() ? 'AI is not connected. Ask the admin to set it up.' : 'The AI is busy right now. Please try again in a minute.', tried: r.tried, used };
    last = r;
    count(r.usage);
    const msg = r.message;
    const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (!calls.length) {
      const wrong = madeUp(strip(msg.content));
      if (wrong || (ctx.role === 'retailer' && !proposals.length && !strip(msg.content))) {
        const onProduct = !wrong || /^(order|claim)/.test(wrong) && FEATURE_ASK.test(latin(lastAsked)) && !wantsOrder(latin(lastAsked));
        if (corrected || onProduct || step === MAX_STEPS - 1) return withProposals(await retailerOffline(messages, used, ['a figure that was not looked up'], c), proposals);
        corrected = true;
        convo.push({ role: 'assistant', content: msg.content || '' }, { role: 'user', content: wrong === 'order' ? 'No order has been prepared. Call place_order now with the exact product name and quantity, or ask for what is missing. Do not say it is ready.' : wrong === 'rupee figure' ? 'That rupee figure did not come from a tool, or it belongs to another product. Look it up now with find_products and prices, then answer again with only looked-up figures.' : `That ${wrong} did not come from a tool. Answer again in one to three short sentences without it: say what differs by name, watt and rate, and that the office can tell the rest in Chat.` });
        continue;
      }
      return { ok: true, reply: strip(msg.content) || 'Done.', actions: proposals, used, provider: r.provider, model: r.model, steps: step + 1, usage, products: cards(msg.content) };
    }
    convo.push({ role: 'assistant', content: msg.content || '', tool_calls: calls });
    for (const call of calls.slice(0, 5)) {
      const tool = tools.find((t) => t.name === call.function?.name);
      let args = {};
      try { args = JSON.parse(call.function?.arguments || '{}') || {}; } catch { args = {}; }
      let result;
      if (!tool) result = { error: `No tool called ${call.function?.name}` };
      else if (tool.write) {
        let ready = { args };
        if (tool.prepare) { try { ready = await tool.prepare(args, c); } catch (e) { ready = { error: String(e?.message || e) }; } }
        if (ready.error) result = { notProposed: true, error: ready.error };
        else {
          proposals.push({ tool: tool.name, args: ready.args, summary: tool.summary(ready.args) });
          result = { proposed: true, details: tool.summary(ready.args), note: 'Shown to the person with a Confirm button. Not done yet.' };
        }
      } else {
        const key = `${tool.name}:${JSON.stringify(args)}`;
        if (seen.has(key)) result = { note: 'Same lookup as before; use that result.' };
        else {
          used.push(tool.name);
          try { result = await tool.run(args, c); } catch (e) { result = { error: String(e?.message || e) }; }
          learnRates(result);
          for (const it of [...(result?.items || []), ...(result?.lines || [])].slice(0, 8)) { const n = it?.name || it?.item; if (n && !products.includes(n) && products.length < 6) products.push(n); }
          for (const it of [...(result?.items || []), ...(result?.lines || [])]) { const n = it?.name || it?.item; if (n && !looked.includes(n) && looked.length < 60) looked.push(n); }
          seen.add(key);
        }
      }
      convo.push({ role: 'tool', tool_call_id: call.id, name: call.function?.name, content: asText(result) });
    }
  }
  const fin = await chat({ messages: [...convo, { role: 'user', content: 'Give your best answer now from what you found, without more tools.' }], private: true, ...hurry() });
  if (!fin.ok && ctx.role === 'retailer') return withProposals(await retailerOffline(messages, used, fin.tried, c), proposals);
  if (fin.ok) count(fin.usage);
  if (fin.ok && madeUp(strip(fin.message.content))) return withProposals(await retailerOffline(messages, used, ['a figure that was not looked up'], c), proposals);
  return { ok: true, reply: strip(fin.ok ? fin.message.content : last?.message?.content) || 'I could not finish that. Please ask in a simpler way.', actions: proposals, used, provider: fin.provider || last?.provider, model: fin.model || last?.model, steps: MAX_STEPS, usage, products: cards(fin.ok ? fin.message.content : last?.message?.content) };
}

export async function confirmAction({ action, ctx }) {
  const tool = (TOOLSETS[ctx.role] || []).find((t) => t.name === action?.tool && t.write);
  if (!tool) return { ok: false, error: 'That action is not allowed here.' };
  const c = { get: (p) => ctx.call('GET', p), post: (p, b) => ctx.call('POST', p, b) };
  try {
    const out = await tool.run(action.args || {}, c);
    const ok = out && out.ok !== false && !out.error;
    return { ok, result: trim(out), error: ok ? undefined : (out?.error || 'Could not do that.'), ...(out?.needConfirm ? { needConfirm: out.needConfirm } : {}) };
  } catch (e) { return { ok: false, error: String(e?.message || e) }; }
}

export function loopback(port, authorization) {
  return async (method, p, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${p}`, {
      method, headers: { Authorization: authorization || '', 'Content-Type': 'application/json', 'X-Avatar-Agent': '1' },
      body: method === 'GET' ? undefined : JSON.stringify(body || {}),
    });
    const text = await res.text();
    try { return JSON.parse(text); } catch { return { error: `HTTP ${res.status}` }; }
  };
}
