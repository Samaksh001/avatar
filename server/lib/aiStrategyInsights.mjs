import * as AiCommand from './aiCommandCentreCore.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { OWNER_IDS } from './ownerQuestions.mjs';

function extractMagnitude(text) {
  const rupee = String(text || '').match(/₹\s*([\d,]+)/);
  if (rupee) { const n = Number(rupee[1].replace(/,/g, '')); if (!Number.isNaN(n)) return n; }
  const count = String(text || '').match(/^(\d+)\s/);
  if (count) return Number(count[1]) * 1000; 
  return 0;
}

const RISK_CATEGORIES = new Set(['Credit Risk', 'Operations', 'Pricing Risk', 'Salesman Performance']);

const CACHE_TTL_MS = 10 * 60 * 1000;
const insightsCache = new Map(); 
function dataStamp(firm) {
  try { return resolveWarehouses(firm || '__combined__').map((wh) => `${wh.firm}@${wh.lastSyncedAt || ''}@${wh.vouchers?.length ?? ''}`).join('|'); }
  catch { return ''; }
}

export const NEEDS_A_SUBJECT = Object.freeze(new Set([
  'compare_entities', 'retailer_brand_share', 'push_in_market', 'market_summary',
  'opportunity_product_in_market', 'top_product_in_market', 'salesman_summary',
  'retailer_lookup', 'retailer_disambiguate', 'product_lookup', ...OWNER_IDS,
]));

/** These add up a period; every other one is about the position now. */
const ADDS_UP_A_PERIOD = new Set(['firm_performance', 'collection_summary', 'top_retailers_firm', 'top_products_firm', 'top_payers', 'wholesale_not_avatar']);

function findingOf(h, firm, range = null) {
  let result = null;
  const dated = ADDS_UP_A_PERIOD.has(h.id);
  try { result = h.handler('', { firm, range: range || undefined }); } catch { result = null; }
  if (!result || result.confidence !== 'High') return null;
  if (!Array.isArray(result.supportingData) || result.supportingData.length === 0) return null;
  return {
    id: h.id, category: h.category, label: dated ? h.label.replace(/ this month/i, '') : h.label,
    dates: !dated ? 'As of now' : range ? AiCommand.periodLabel(range) : 'All dates in the books',
    insight: dated && !range ? `${result.insight} (all dates in the books)` : result.insight, suggestedAction: result.suggestedAction, dataSource: result.dataSource,
    supportingCount: result.supportingData.length, tone: RISK_CATEGORIES.has(h.category) ? 'risk' : 'opportunity',
    magnitude: extractMagnitude(result.insight),
  };
}
const digestHandlers = () => AiCommand.getIntentHandlers().filter((h) => !NEEDS_A_SUBJECT.has(h.id));
function freshHit(key, stamp) {
  const hit = insightsCache.get(key);
  return hit && hit.stamp === stamp && Date.now() - hit.at < CACHE_TTL_MS ? hit : null;
}
function remember(key, stamp, found) {
  found.sort((a, b) => b.magnitude - a.magnitude);
  const entry = { at: Date.now(), stamp, generatedAt: new Date().toISOString(), found };
  if (insightsCache.size >= 40) insightsCache.delete(insightsCache.keys().next().value);
  insightsCache.set(key, entry);
  return entry;
}

export function getTopInsights({ firm, limit = 8, range = null } = {}) {
  const key = `${firm || '__combined__'}${range ? `|${range.from}-${range.to}` : ''}`;
  const stamp = dataStamp(firm);
  const hit = freshHit(key, stamp) || remember(key, stamp, digestHandlers().map((h) => findingOf(h, firm, range)).filter(Boolean));
  return { generatedAt: hit.generatedAt, insights: hit.found.slice(0, limit), totalFound: hit.found.length };
}

const warming = new Map(); 
export function warmTopInsights({ firm, pause = () => new Promise((r) => setTimeout(r, 20)), label = (_name, fn) => fn() } = {}) {
  const key = firm || '__combined__';
  if (warming.has(key)) return warming.get(key);
  const run = (async () => {
    const stamp = dataStamp(firm);
    if (freshHit(key, stamp)) return;
    const found = [];
    for (const h of digestHandlers()) {
      const f = label(`AI insight ${h.id} (${key})`, () => findingOf(h, firm));
      if (f) found.push(f);
      await pause();
    }
    remember(key, stamp, found);
  })().finally(() => warming.delete(key));
  warming.set(key, run);
  return run;
}
