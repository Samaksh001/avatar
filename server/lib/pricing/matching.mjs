import { normName, isAvatarRootGroup } from '../util.mjs';
import { extractProductCode } from '../productIntelligence.mjs';
import { itemKeyOf, loadProductIntel } from '../marketIntelligence.mjs';
import { openMetaDb } from '../metaDbRuntime.mjs';
import { getProductMapping, upsertProductMapping } from './pricingStore.mjs';

export function mappingKeyOf({ productCode, importedName }) {
  const code = (productCode || '').toString().trim().toUpperCase();
  return code || normName(importedName);
}

function splitAliases(raw) {
  return (raw || '').split(/[,;|]/).map((a) => a.trim()).filter(Boolean);
}

function loadPiAliasMap() {
  const db = openMetaDb();
  const map = new Map(); 
  let rows;
  try {
    rows = db.prepare('SELECT item_key, alias FROM product_aliases').all();
  } catch {
    db.close();
    return map;
  }
  db.close();
  for (const r of rows) {
    if (!map.has(r.item_key)) map.set(r.item_key, new Set());
    map.get(r.item_key).add(normName(r.alias));
  }
  return map;
}

export function buildMatchIndex(whs) {
  const { piByKey, statusByKey } = loadProductIntel();
  const piAliasMap = loadPiAliasMap();
  const index = [];
  for (const wh of whs) {
    for (const [, meta] of wh.itemMeta) {
      const tallyName = meta.name;
      const key = itemKeyOf(wh.firm, tallyName);
      const pi = piByKey.get(key);
      const tallyAliases = splitAliases(meta.aliases).map(normName);
      const piAliases = [...(piAliasMap.get(key) || [])];
      index.push({
        itemKey: key,
        firm: wh.firm,
        tallyName,
        norm: normName(tallyName),
        code: extractProductCode(tallyName),
        aliasNorms: [...new Set([...tallyAliases, ...piAliases])],
        category: meta.category,
        parentStockGroup: meta.parentStockGroup,
        unit: meta.unit,
        hsnCode: meta.hsnCode,
        gstRate: meta.gstRate,
        standardRate: meta.standardRate,
        classification: pi?.classification || (isAvatarRootGroup(meta.rootStockGroup) ? 'Avatar' : 'Wholesale'),
        statuses: statusByKey.get(key) || [],
      });
    }
  }
  return index;
}

function tokenSet(s) {
  return new Set(normName(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1));
}
function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

function buildLookups(index) {
  const byCode = new Map();
  const byName = new Map();
  const byItemKey = new Map();
  for (const rec of index) {
    if (rec.code) { if (!byCode.has(rec.code)) byCode.set(rec.code, []); byCode.get(rec.code).push(rec); }
    if (!byName.has(rec.norm)) byName.set(rec.norm, []);
    byName.get(rec.norm).push(rec);
    for (const a of rec.aliasNorms) { if (!byName.has(a)) byName.set(a, []); byName.get(a).push(rec); }
    byItemKey.set(rec.itemKey, rec);
  }
  return { byCode, byName, byItemKey };
}

const CONFIDENCE_BY_METHOD = {
  remembered: 'High',
  code_exact: 'High',
  code_in_name: 'High',
  name_exact: 'High',
  alias: 'Medium',
  fuzzy_high: 'Medium',
  fuzzy_low: 'Low',
  category_match: 'Medium',
  multiple_matches: 'Low',
  manual: 'High',
  unmatched: 'None',
};

function categoryBonus(importedCategory, rec) {
  if (!importedCategory) return 0;
  const ic = normName(importedCategory);
  if (!ic) return 0;
  if (normName(rec.category || '') === ic || normName(rec.parentStockGroup || '') === ic) return 0.08;
  return 0;
}

export function matchOne({ productCode, importedName, category }, index, lookups, { firm } = {}) {
  const code = (productCode || '').toString().trim().toUpperCase();
  const nameNorm = normName(importedName);
  const { byCode, byName, byItemKey } = lookups;

  if (firm) {
    const remembered = getProductMapping(firm, mappingKeyOf({ productCode, importedName }));
    if (remembered) {
      const rec = byItemKey.get(remembered.matched_item_key);
      if (rec) return finalize(rec, 'remembered', []);
    }
  }
  if (code && byCode.has(code) && byCode.get(code).length === 1) {
    return finalize(byCode.get(code)[0], 'code_exact', []);
  }
  if (code && byCode.has(code) && byCode.get(code).length > 1) {
    const cands = byCode.get(code);
    const ranked = cands.map((c) => ({ c, score: jaccard(tokenSet(importedName), tokenSet(c.tallyName)) })).sort((a, b) => b.score - a.score);
    return finalize(ranked[0].c, 'code_exact', ranked.slice(1, 5).map((r) => r.c));
  }
  if (code) {
    const containing = index.filter((rec) => rec.tallyName.toUpperCase().startsWith(code) || rec.code === code);
    if (containing.length === 1) return finalize(containing[0], 'code_in_name', []);
    if (containing.length > 1) {
      const ranked = containing.map((c) => ({ c, score: jaccard(tokenSet(importedName), tokenSet(c.tallyName)) })).sort((a, b) => b.score - a.score);
      return finalize(ranked[0].c, 'code_in_name', ranked.slice(1, 5).map((r) => r.c));
    }
  }
  if (nameNorm && byName.has(nameNorm)) {
    const cands = byName.get(nameNorm);
    if (cands.length === 1) return finalize(cands[0], 'name_exact', []);
    const byCodeMatch = code ? cands.find((c) => c.code === code) : null;
    if (byCodeMatch) return finalize(byCodeMatch, 'code_exact', cands.filter((c) => c !== byCodeMatch).slice(0, 4));
    return multipleMatches(cands);
  }
  const importedTokens = tokenSet(importedName);
  let best = null, bestScore = 0;
  const runnerUps = [];
  for (const rec of index) {
    const score = jaccard(importedTokens, tokenSet(rec.tallyName)) + categoryBonus(category, rec);
    if (score > bestScore) { if (best) runnerUps.push(best); best = rec; bestScore = score; }
    else if (score > 0.4) runnerUps.push(rec);
  }
  if (best && bestScore >= 0.75) return finalize(best, 'fuzzy_high', runnerUps.slice(0, 4));
  if (best && bestScore >= 0.55) return finalize(best, 'fuzzy_low', runnerUps.slice(0, 4));

  if (category) {
    const catNorm = normName(category);
    const inCategory = index.filter((rec) => normName(rec.category || '') === catNorm || normName(rec.parentStockGroup || '') === catNorm);
    if (inCategory.length === 1) return finalize(inCategory[0], 'category_match', []);
    if (inCategory.length > 1 && !best) return multipleMatches(inCategory.slice(0, 5));
  }

  return {
    matchedItemKey: null, matchedTallyName: null, matchedFirm: null, matchMethod: 'unmatched', matchConfidence: 'None',
    matchedClassification: null, matchedStatuses: [], matchedCategory: null, matchedUnit: null, matchedHsnCode: null, matchedGstRate: null,
    candidates: (best ? [best, ...runnerUps] : runnerUps).slice(0, 5).map(toCandidate),
  };
}

function multipleMatches(cands) {
  return {
    matchedItemKey: null, matchedTallyName: null, matchedFirm: null, matchMethod: 'multiple_matches', matchConfidence: 'Low',
    matchedClassification: null, matchedStatuses: [], matchedCategory: null, matchedUnit: null, matchedHsnCode: null, matchedGstRate: null,
    candidates: cands.slice(0, 5).map(toCandidate),
  };
}
function finalize(rec, method, runnerUps) {
  return {
    matchedItemKey: rec.itemKey, matchedTallyName: rec.tallyName, matchedFirm: rec.firm, matchMethod: method, matchConfidence: CONFIDENCE_BY_METHOD[method],
    matchedClassification: rec.classification, matchedStatuses: rec.statuses, matchedCategory: rec.category, matchedUnit: rec.unit, matchedHsnCode: rec.hsnCode, matchedGstRate: rec.gstRate,
    candidates: runnerUps.slice(0, 4).map(toCandidate),
  };
}
function toCandidate(rec) {
  return { itemKey: rec.itemKey, tallyName: rec.tallyName, firm: rec.firm, classification: rec.classification };
}

export function matchBatch(rows, whs, firm) {
  const index = buildMatchIndex(whs);
  const lookups = buildLookups(index);
  return rows.map((r) => ({ ...r, ...matchOne(r, index, lookups, { firm }) }));
}

export function getIndexForManualMatch(whs) {
  return buildMatchIndex(whs).map((r) => ({ itemKey: r.itemKey, tallyName: r.tallyName, firm: r.firm, classification: r.classification, category: r.category }));
}

export function rememberManualMatch({ firm, productCode, importedName, matchedItemKey, matchedTallyName, updatedBy }) {
  return upsertProductMapping({
    firm, matchKey: mappingKeyOf({ productCode, importedName }),
    matchedItemKey, matchedTallyName, source: 'manual', updatedBy,
  });
}
