// One rule for every /api route: a login without all-firm rights never reads or changes another company,
// also when the company is left out, sent under another name, or hidden behind a record number.
import { openMetaDb } from './metaDbRuntime.mjs';
import { normalPath, isFirmRead } from './readAccess.mjs';
import { decodeRetailerId } from './retailer360FactsCore.mjs';
import { firmTag } from './companyProfileCore.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';

export const NO_COMPANY = Object.freeze({ status: 403, error: 'No company is ticked for your login. Ask the owner to tick one.' });
export const PICK_FIRST = Object.freeze({ status: 403, error: 'Pick a company first.' });
export const ALL_ONLY = Object.freeze({ status: 403, error: 'This page adds up every company, and your login opens only some of them. Ask the owner.' });
export const CLOSED = Object.freeze({ status: 403, error: 'Firm access denied' });
const ALL = '__combined__';

// These work over every company when no company is sent.
const COMPANY_READS = [
  /^\/dispatch\/(?!bilty-photo\/|purchase-bills)/, /^\/shortages(\/|$)/,
  /^\/sales-targets(\/(salesmen|cities|brands|excel|closed-periods))?$/,
  /^\/retailers\/(overview|celebrations|formula-history|formula-snapshots|formula-export)(\/|$)/,
  /^\/credit-control\/(overview|outstanding-risk|payment-holds|promises|reliability|collection-target)$/,
  /^\/orders\/(stock-items|catalog|pick-catalogue|overview|price-lookup|product-status|tally-order)(\/|$)/,
  /^\/pricing\/(overview|versions|matching\/candidates|coverage-gaps|price-lists?|profitability(-all)?|workbook|costs|margins|suggestions|approval|competitors(\/comparison)?|diagnostics)$/,
  /^\/(price-levels|replacement-ratio|ai-order-writer\/reports|sales-orders|sales-order-lines|purchase-orders|transport-rates|points\/leaderboard)$/,
  /^\/retailer-prestige\/(tiers|assignments|dashboard|movement|overrides|score-components)$/,
  /^\/advanced-analytics\/(?!meta$)/, /^\/product-strategy\/(report|stock-risk|retailer-depth|salesman-execution)$/,
  /^\/collections\/(who-to-call|dashboard|queue|campaigns|contact-preferences)$/, /^\/outstanding\/ageing$/, /^\/inactive-customers\/lost$/,
  /^\/(schemes|advertisement|field-force|tasks)\/overview$/, /^\/advertisement\/reports$/, /^\/schemes\/retailer-items$/,
  /^\/ai-command-centre\/insights$/, /^\/account-confirmation\/(salesmen|reconciliation\/queue)$/,
  /^\/iam\/retailer-assignments(\/diagnostics)?$/, /^\/(iam\/audit-logs|audit\/unified)$/, /^\/chat\/payments$/, /^\/sync\/(queue|reports|needs-action)$/,
];
const COMPANY_WRITES = [
  /^\/dispatch\/(bills|pending-bills)\//, /^\/dispatch\/[^/]+\/(status|transport|packing|save|undo)$/, /^\/shortages\/status$/,
  /^\/sales-targets$/, /^\/sales-targets\/(sync-tally-ledger|periods\/(close|reopen))$/,
  /^\/credit-control\/(payment-holds|promises|promises\/check|collection-target)$/,
  /^\/retailers\/(formula-recalculate|score-weights\/preview)$/, /^\/retailer-prestige\/recalculate$/,
  /^\/iam\/retailer-assignments\/(assign|bulk-assign|refresh)$/, /^\/orders(\/price-lookup-batch)?$/, /^\/order-drafts(\/(paste-chat|preview))?$/,
  /^\/ai-order-writer\/(parse|parse-chat)$/, /^\/ai-command-centre\/(ask|interpret|report|insights\/explain)$/,
  /^\/price-levels\/rates$/, /^\/collections\/(queue|campaigns|contact-preferences)$/, /^\/points\/adjust$/,
  /^\/account-confirmation\/(campaigns|campaigns\/preview|reminders\/run|snapshots\/generate)$/,
];

// These add up the books of every company, whatever company is asked for. They open only for a login that opens every company.
const EVERY_COMPANY = [
  /^\/price-book\/(links|links\/auto|tally-items|books|inter-company|levers|purchase-check|tally-margins|margins|running-costs|products\/from-tally)$/,
  /^\/expense-ratio(\/|$)/, /^\/service-cost(\/|$)/, /^\/distribution-scheme(\/(?!mine$)|$)/, /^\/product-link(\/|$)/, 
  /^\/invoice-letterheads$/, /^\/retailer-insights(\/|$)/,
];

const one = (table, id = 'id', cols = 'firm') => `SELECT ${cols} FROM ${table} WHERE ${id} = ?`;
const byChat = (table) => `SELECT c.firm FROM ${table} d JOIN wa_conversations c ON c.id = d.conversation_id WHERE d.id = ?`;
const byRequest = (table) => `SELECT r.firm FROM ${table} d JOIN account_confirmation_requests r ON r.id = d.request_id WHERE d.id = ?`;
const RECORDS = {
  order: one('orders', 'id', 'firm, tally_company_name'), draft: one('canonical_order_drafts'), visit: one('retailer_visits'),
  hold: one('payment_holds'), promise: one('collection_promises'), chatPayment: one('chat_payment_reports', 'message_id'),
  target: one('sales_targets'), targetEvent: one('sales_target_events'),
  notice: one('scheme_notices'), schemeItem: one('scheme_items'), scheme: one('schemes'), ad: one('ad_requests'),
  task: one('tasks'), productTask: one('product_tasks'), gift: one('gifts'), redemption: one('gift_redemptions'), point: one('points_ledger'),
  call: one('collection_call_queue'), campaign: one('collection_campaigns'), prestigeOverride: one('retailer_tier_overrides'),
  scoreBatch: one('score_override_batches', 'batch_id'), competitor: one('field_competitor_reports'),
  acSnapshot: one('account_statement_snapshots'), acRequest: one('account_confirmation_requests'), acCampaign: one('account_confirmation_campaigns'),
  acDispute: byRequest('account_confirmation_disputes'),
  acFile: 'SELECT r.firm FROM account_dispute_attachments a JOIN account_confirmation_disputes d ON d.id = a.dispute_id JOIN account_confirmation_requests r ON r.id = d.request_id WHERE a.id = ?',
  waConversation: one('wa_conversations'), waDraft: one('wa_order_drafts'), waDocument: one('wa_documents'),
  waHandover: byChat('wa_handovers'), waIntent: byChat('wa_intent_log'), waMessage: byChat('wa_messages'), shopReport: one('competitor_reports'), aiParse: one('ai_order_parse_log'),
  priceVersion: one('pricing_versions'), priceRow: one('pricing_rows'), queued: one('offline_sync_queue'), biltyPhoto: one('dispatches', 'bilty_photo'),
};
// First match wins, so the longer paths come first.
const PATH_RECORDS = [
  [/^\/orders\/([^/]+)/, 'order'], [/^\/order-drafts\/([^/]+)/, 'draft'], [/^\/field-force\/visits\/([^/]+)/, 'visit'],
  [/^\/credit-control\/payment-holds\/([^/]+)/, 'hold'], [/^\/credit-control\/promises\/([^/]+)/, 'promise'], [/^\/chat\/payments\/([^/]+)/, 'chatPayment'],
  [/^\/sales-targets\/ledger-events\/([^/]+)/, 'targetEvent'], [/^\/sales-targets\/([^/]+)/, 'target'],
  [/^\/schemes\/notices\/([^/]+)/, 'notice'], [/^\/schemes\/items\/([^/]+)/, 'schemeItem'], [/^\/schemes\/([^/]+)/, 'scheme'],
  [/^\/advertisement\/requests\/([^/]+)/, 'ad'], [/^\/tasks\/([^/]+)/, 'task'], [/^\/product-tasks\/([^/]+)/, 'productTask'],
  [/^\/gifts\/([^/]+)/, 'gift'], [/^\/gift-redemptions\/([^/]+)/, 'redemption'], [/^\/points\/([^/]+)\/undo$/, 'point'],
  [/^\/collections\/queue\/([^/]+)/, 'call'], [/^\/collections\/campaigns\/([^/]+)/, 'campaign'],
  [/^\/retailer-prestige\/overrides\/([^/]+)/, 'prestigeOverride'], [/^\/retailers\/bulk-formula\/rollback\/([^/]+)/, 'scoreBatch'],
  [/^\/field-competitor\/([^/]+)/, 'competitor'],
  [/^\/account-confirmation\/(?:evidence\/snapshot|snapshots)\/([^/]+)/, 'acSnapshot'], [/^\/account-confirmation\/(?:evidence\/bundle|requests)\/([^/]+)/, 'acRequest'],
  [/^\/account-confirmation\/disputes\/([^/]+)/, 'acDispute'], [/^\/account-confirmation\/attachments\/([^/]+)/, 'acFile'], [/^\/account-confirmation\/campaigns\/([^/]+)/, 'acCampaign'],
  [/^\/whatsapp\/conversations\/([^/]+)/, 'waConversation'], [/^\/whatsapp\/drafts\/([^/]+)/, 'waDraft'], [/^\/whatsapp\/documents\/([^/]+)/, 'waDocument'],
  [/^\/whatsapp\/handovers\/([^/]+)/, 'waHandover'], [/^\/whatsapp\/intents\/([^/]+)/, 'waIntent'], [/^\/whatsapp\/messages\/([^/]+)/, 'waMessage'],
  [/^\/competitor-reports\/([^/]+)/, 'shopReport'],
  [/^\/ai-order-writer\/log\/([^/]+)/, 'aiParse'], [/^\/sync\/queue\/([^/]+)/, 'queued'], [/^\/dispatch\/bilty-photo\/([^/]+)/, 'biltyPhoto'],
];
const PRICE_KEYS = { versionid: 'priceVersion', oldid: 'priceVersion', newid: 'priceVersion', rowid: 'priceRow', rowids: 'priceRow' };
const KEY_RECORDS = { orderid: 'order', orderids: 'order', draftid: 'draft', holdid: 'hold', schemeid: 'scheme' };
const keysFor = (path) => (path.startsWith('/pricing/') ? PRICE_KEYS : path.startsWith('/customer-operations') ? {} : KEY_RECORDS);
const COMPANY_KEY = /^(firm|firms|firmaccess|company|companies|companyname|tally_?company(_?name)?|matched_?firm)$/i;
const RETAILER_KEY = /^(id|ids|retailer_?ids?)$/i;

const listOf = (v) => (Array.isArray(v) ? v.flat(5) : [v]);
function* fieldsOf(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 4) return;
  if (Array.isArray(value)) { for (const v of value.slice(0, 5000)) yield* fieldsOf(v, depth + 1); return; }
  for (const [k, v] of Object.entries(value)) {
    yield [k, v];
    if (v && typeof v === 'object') yield* fieldsOf(v, depth + 1);
  }
}

/** companies(): [{key,name}]; companyOpen(user, names); viewsAll(user); named(user); orderInScope(user, id); draftInScope(user, id) */
export function createCompanyBoundary({ companies, companyOpen, viewsAll, named, orderInScope = () => true, draftInScope = () => true, db = openMetaDb, tagOf = firmTag }) {
  let known = null, knownAt = 0, short = new Map();
  // Written any way ("ZENITH CABLES", extra spaces) it is still the same company. Its name -> the real names behind it.
  const plain = (v) => String(v).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  const put = (map, as, name) => { if (as) map.set(plain(as), [...(map.get(plain(as)) || []), name]); };
  const knownNames = () => {
    if (known && Date.now() - knownAt < 30_000) return known;
    try {
      const full = new Map(), tags = new Map();
      for (const c of companies() || []) for (const n of [c.key, c.name]) if (n) { put(full, n, n); put(tags, n, n); put(tags, tagOf(n), n); }
      known = full; short = tags;
    } catch { known = known || new Map(); }
    knownAt = Date.now();
    return known;
  };
  const closed = (user, names) => {
    const list = listOf(names).filter((n) => typeof n === 'string' && n && n !== ALL);
    return list.length > 0 && !companyOpen(user, list);
  };
  const allClosed = (user, names) => !!names && names.every((n) => closed(user, [n]));
  const closedKnown = (user, name) => typeof name === 'string' && allClosed(user, knownNames().get(plain(name)));
  // In a company field the short firm key means the company too.
  const closedAsked = (user, name) => typeof name === 'string' && (closedKnown(user, name) || allClosed(user, short.get(plain(name))));
  const rowOf = (kind, raw) => {
    const n = Number(raw);
    const id = String(raw ?? '').trim() !== '' && Number.isFinite(n) ? n : String(raw ?? '');
    try { return db().prepare(RECORDS[kind]).get(id) || null; } catch (e) { if (/no such (table|column)/i.test(String(e?.message))) return null; throw e; }
  };
  function recordRefusal(user, kind, raw) {
    const row = rowOf(kind, raw);
    if (!row) return null;
    if (closed(user, Object.values(row))) return CLOSED;
    if (kind === 'order' && !orderInScope(user, raw)) return { status: 403, error: 'Not permitted to open this order' };
    if (kind === 'draft' && !draftInScope(user, raw)) return { status: 403, error: 'This order draft is not yours.' };
    return null;
  }
  const shopIdClosed = (user, value) => {
    if (typeof value !== 'string' || value.length < 8) return false;
    const d = decodeRetailerId(value);
    return !!d?.firm && closed(user, [d.firm]);
  };

  /** What the request names: a company, a shop number or a record number of a closed company. */
  function refusal(req) {
    const user = req.user;
    if (!user || user.role === 'Admin') return null;
    const path = normalPath(req.path), limited = !viewsAll(user);
    const byPath = PATH_RECORDS.find(([re]) => re.test(path));
    if (byPath) {
      let id = byPath[0].exec(path)[1];
      if (byPath[1] === 'scoreBatch') id = decodeURIComponent(String(req.path).split('/').filter(Boolean).pop());
      const bad = recordRefusal(user, byPath[1], id);
      if (bad) return bad;
    }
    const keys = keysFor(path);
    // What a phone saved offline comes in one parcel: each item is checked by itself (syncQueueCore), so one refused item never holds back the rest.
    const body = path === '/sync/batch' ? null : req.body;
    for (const [key, value] of [...fieldsOf(req.query), ...fieldsOf(body)]) {
      const kind = keys[key.toLowerCase()];
      if (kind) for (const v of listOf(value).slice(0, 2000)) if (v != null && typeof v !== 'object') { const bad = recordRefusal(user, kind, v); if (bad) return bad; }
      if (!limited) continue;
      if (COMPANY_KEY.test(key) && listOf(value).some((v) => closedAsked(user, v))) return CLOSED;
      if (RETAILER_KEY.test(key) && listOf(value).some((v) => shopIdClosed(user, v))) return CLOSED;
    }
    if (!limited) return null;
    if (EVERY_COMPANY.some((re) => re.test(path)) && (!named(user).length || [...knownNames().values()].some((names) => allClosed(user, names)))) return ALL_ONLY;
    for (const part of String(req.path || '').split('/')) {
      let p = part; try { p = decodeURIComponent(part); } catch { /* sent as it is */ }
      if (closedKnown(user, p) || shopIdClosed(user, p)) return CLOSED;
    }
    return missing(req, path, user);
  }

  /** No company sent: one ticked company is filled in, otherwise the person must pick. Never all companies. */
  function missing(req, path, user) {
    const read = req.method === 'GET' || req.method === 'HEAD';
    if (read ? req.query?.firm : (req.body?.firm || req.query?.firm)) return null;
    const mine = named(user);
    const over = (read ? COMPANY_READS : COMPANY_WRITES).some((re) => re.test(path)) || (read && !mine.length && isFirmRead(req.method, path));
    if (!over) return null;
    if (!mine.length) return NO_COMPANY;
    if (mine.length > 1) return PICK_FIRST;
    if (read) req.query.firm = mine[0];
    else req.body = { ...(req.body && typeof req.body === 'object' ? req.body : {}), firm: mine[0] };
    return null;
  }

  const companyIn = (row) => (row && typeof row === 'object' && !Array.isArray(row) ? row.firm ?? row.tally_company_name ?? row.tallyCompanyName ?? row.company : null);
  const isServiceCase = (row) => companyIn(row) === SERVICE_COMMON_FIRM && Object.keys(row).some((k) => /complaint|replacement|spare/i.test(k));
  const rowClosed = (user, row) => closedKnown(user, companyIn(row)) && !isServiceCase(row);
  // A list of company names, or figures kept per company, without the closed ones.
  const NAME_LIST = /^(firms?|firmaccess|compan(y|ies)|books|loading)$/i;
  /** The answer without rows of a closed company. Copies only what it changes, because answers may be kept in memory. */
  function cleaned(user, value, depth = 0, names = false) {
    if (!value || typeof value !== 'object' || depth > 5) return value;
    if (Array.isArray(value)) {
      let changed = false; const out = [];
      for (const v of value) {
        if (rowClosed(user, v) || (names && closedKnown(user, v))) { changed = true; continue; }
        const c = cleaned(user, v, depth + 1);
        if (c !== v) changed = true;
        out.push(c);
      }
      return changed ? out : value;
    }
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value;
    let out = value;
    for (const [k, v] of Object.entries(value)) {
      if (closedKnown(user, k)) { if (out === value) out = { ...value }; delete out[k]; continue; }
      const c = cleaned(user, v, depth + 1, NAME_LIST.test(k));
      if (c !== v) { if (out === value) out = { ...value }; out[k] = c; }
    }
    return out;
  }
  // Handovers and intents carry only the number of their chat.
  const ofOpenChats = (user, path, body) => (/^\/whatsapp\/(handovers|intents)$/.test(normalPath(path)) && Array.isArray(body?.rows)
    ? { ...body, rows: body.rows.filter((r) => r?.conversationId == null || !recordRefusal(user, 'waConversation', r.conversationId)) } : body);
  const answerClosed = (user, body) => !!body && typeof body === 'object' && !Array.isArray(body)
    && (rowClosed(user, body) || Object.values(body).some((v) => v && typeof v === 'object' && !Array.isArray(v) && rowClosed(user, v)));

  function middleware(req, res, next) {
    const user = req.user;
    if (!user || user.role === 'Admin') return next();
    let bad;
    try { bad = refusal(req); } catch (e) {
      if (e?.code === 'BOOKS_LOADING') return res.status(503).json({ ok: false, code: 'BOOKS_LOADING', error: 'The books are still loading. Try again in a minute.' });
      console.error(e);
      return res.status(500).json({ ok: false, error: 'Could not check your companies just now. Try again in a minute.' });
    }
    if (bad) return res.status(bad.status).json({ ok: false, error: bad.error });
    if (!viewsAll(user) && !normalPath(req.path).startsWith('/customer-operations')) {
      const json = res.json.bind(res), asked = req.path; // Express changes req.path before the answer is sent
      res.json = (body) => {
        if (res.statusCode < 400 && (req.method === 'GET' || req.method === 'HEAD') && answerClosed(user, body)) { res.status(403); return json({ ok: false, error: CLOSED.error }); }
        return json(cleaned(user, ofOpenChats(user, asked, body)));
      };
    }
    return next();
  }
  /** For uploads: their fields are read only after the first check. */
  function formFields(req, res, next) {
    const user = req.user;
    if (!user || viewsAll(user)) return next();
    const firm = req.body?.firm;
    if (firm === ALL || (firm && closed(user, [firm]))) return res.status(403).json({ ok: false, error: CLOSED.error });
    if (!firm) {
      const mine = named(user);
      if (mine.length !== 1) { const m = mine.length ? PICK_FIRST : NO_COMPANY; return res.status(m.status).json({ ok: false, error: m.error }); }
      req.body = { ...(req.body || {}), firm: mine[0] };
    }
    return next();
  }
  return { middleware, formFields, refusal, cleaned };
}
