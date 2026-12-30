import { listSheets, parseSheetGrid } from '../pricing/xlsxParser.mjs';

const clean = (v) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim());
const up = (v) => clean(v).toUpperCase();
const num = (v) => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[,₹\s]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
};
const r2 = (n) => (n == null ? null : Math.round(n * 100) / 100);

const RULES = [
  ['code', (l) => l === 'CODE' || l === 'CODES' || l === 'ITEM CODE' || l === 'PRODUCT CODE'],
  ['name', (l) => /^(PRODUCT|PRODUCTS|PRODCUTS|ITEM|ITEMS|ITEM NAME|PRODUCT NAME)$/.test(l)],
  ['rlp', (l) => /^RLP\b/.test(l) || l === 'MRP' || /^LIST PRICE/.test(l)],
  ['actual', (l) => /^ACTUAL S[E]+LL?ING/.test(l)],
  ['selling', (l) => /^SELLING( PRICES?)?$/.test(l) || l === 'NET BILLLING' || l === 'NET BILLING'],
  ['margin', (l) => /MARGIN/.test(l)],
  ['fixed', (l) => /^FIXED CO/.test(l)],
  ['scheme', (l) => /SCHEME|COUPON|OPERT SCH|^INCR|^ADD MARGIN|^DISC|^DIFF/.test(l) && !/FREIGHT|FRIEGHT/.test(l)],
  ['old', (l) => /^OLD|^CUR PRICE|^PREVIOUS/.test(l)],
  ['chain', (l) => /^GST|WITH GST|FREIGHT|FRIEGHT|^FINAL|^TOTAL$|^NET$|^PKG|PACKING|^LANDING TOTAL/.test(l)],
  ['cost', (l) => /^BILLING|^LANDING|^SRV$|^PRE TAX|^UPDATED|^SURAT BILLING|^NEW LANDING|^PURCHASE|^RATE$|^COASTING|^MAHAVEER/.test(l)],
];

function labelKind(label) {
  const l = up(label);
  if (!l) return null;
  for (const [kind, test] of RULES) if (test(l)) return kind;
  return null;
}

function isHeaderRow(cells) {
  let labels = 0; let nums = 0;
  for (const c of cells) {
    if (num(c) != null) { nums++; continue; }
    if (labelKind(c)) labels++;
  }
  return labels >= 3 && nums <= 1;
}
const labelCount = (cells) => cells.filter((c) => labelKind(c)).length;

function mapColumns(header, inherit) {
  const kinds = header.map((c) => labelKind(c));
  const at = (k) => kinds.findIndex((x) => x === k);
  const all = (k) => kinds.map((x, i) => (x === k ? i : -1)).filter((i) => i >= 0);
  const m = {};
  m.code = at('code');
  m.name = at('name');
  if (m.code === 0 && m.name < 0) m.name = 1;
  if (m.name < 0) m.name = 0;
  if (m.code < 0) m.code = m.name === 0 ? 1 : -1;
  const firstMargin = at('margin');
  m.margin = firstMargin;
  m.priceStart = firstMargin >= 0 ? firstMargin : header.length;
  m.cost = kinds.findIndex((k, i) => k === 'cost' && i < m.priceStart && i !== m.name && i !== m.code);
  m.chain = [];
  for (let i = Math.max(m.cost, m.code, m.name) + 1; i < m.priceStart; i++) if (kinds[i] === 'chain' || (!kinds[i] && !clean(header[i]))) m.chain.push(i);
  m.landing = [...m.chain].reverse().find((i) => kinds[i] === 'chain') ?? -1;
  m.header = header;
  m.fixed = at('fixed');
  m.actual = at('actual');
  m.selling = kinds.findIndex((k, i) => k === 'selling' && i > (firstMargin >= 0 ? firstMargin - 1 : -1));
  if (m.selling < 0) m.selling = at('selling');
  if (m.selling < 0 && firstMargin >= 0) {
    const after = header.findIndex((c, i) => i > firstMargin && /^FINAL/.test(up(c)));
    if (after >= 0) m.selling = after;
  }
  m.dist = header.findIndex((c) => /DISTRIBUT/.test(up(c)));
  m.rlp = all('rlp');
  m.rlpCalc = m.rlp.length && m.rlp[0] > 0 && !kinds[m.rlp[0] - 1] && !clean(header[m.rlp[0] - 1]) ? m.rlp[0] - 1 : -1;
  if (inherit) {
    if (m.cost < 0 && inherit.cost >= 0) m.cost = inherit.cost;
    if (m.code < 0 && inherit.code >= 0) m.code = inherit.code;
    if (m.landing < 0 && inherit.landing >= 0) { m.landing = inherit.landing; m.chain = inherit.chain; }
    if (m.dist < 0 && inherit.dist >= 0 && !clean(header[inherit.dist])) m.dist = inherit.dist;
  }
  if (!m.rlp.length && inherit?.rlp?.length && inherit.rlp.every((i) => !kinds[i] && !clean(header[i]))) {
    m.rlp = inherit.rlp; m.rlpCalc = inherit.rlpCalc; m.rlpInherited = true;
  }
  m.after = [];
  for (let i = Math.max(m.cost, m.code, m.name) + 1; i < header.length; i++) {
    if (!m.rlp.includes(i) && kinds[i] !== 'old' && kinds[i] !== 'fixed' && kinds[i] !== 'code') m.after.push(i);
  }
  return m;
}

const looksLikeCode = (v) => { const s = clean(v); return /^\d{4,6}$/.test(s) || /^[A-Z]{2,5}-?\d{2,6}$/i.test(s); };
function sniffNameCode(m, rows) {
  const sample = rows.filter((r) => (r || []).some((c) => clean(c))).slice(0, 30);
  if (sample.length < 2) return;
  const share = (i, test) => sample.filter((r) => test((r || [])[i])).length / sample.length;
  const isText = (v) => { const s = clean(v); return Boolean(s) && num(s) == null && !looksLikeCode(s); };
  if (share(m.name, looksLikeCode) > 0.6 && share(m.name + 1, isText) > 0.6) {
    m.code = m.name; m.name += 1;
    m.chain = m.chain.filter((i) => i > m.name);
    m.after = m.after.filter((i) => i > m.name);
  }
}

const letter = (i) => { let s = ''; let n = i + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
function describe(header, m) {
  const col = (i) => (i >= 0 ? `${letter(i)}${clean(header[i]) ? ` "${clean(header[i])}"` : ''}` : null);
  return {
    name: col(m.name), code: col(m.code), cost: col(m.cost), landing: col(m.landing), fixed: col(m.fixed),
    selling: [m.actual >= 0 ? col(m.actual) : null, m.selling >= 0 ? col(m.selling) : null, m.margin >= 0 ? col(m.margin) : null].filter(Boolean).join(' → else ') || null,
    rlp: m.rlp.length ? m.rlp.map(col).join(' / ') : null,
  };
}

const KNOWN_DISCOUNTS = [39, 49, 40, 38, 35, 45, 50, 30, 25];
function findDiscount(rlpBase, candidates) {
  if (!(rlpBase > 0)) return null;
  for (const d of KNOWN_DISCOUNTS) {
    for (const c of candidates) {
      if (!(c.v > 0)) continue;
      const implied = (1 - c.v / rlpBase) * 100;
      if (Math.abs(implied - d) < 0.35) return { discount: d, from: c };
    }
  }
  return null;
}

function readRow(cells, m) {
  const name = clean(cells[m.name]);
  if (!name || num(name) != null) return null;
  const codeRaw = m.code >= 0 ? cells[m.code] : null;
  const codeNum = num(codeRaw);
  const code = codeNum != null && codeNum > 0 ? String(Math.round(codeNum)) : (looksLikeCode(codeRaw) ? clean(codeRaw).toUpperCase() : '');
  const pos = (i) => { const n = i >= 0 ? num(cells[i]) : null; return n != null && n > 0 ? n : null; };
  const cost = pos(m.cost);
  let landing = null; let landingCol = -1;
  if (m.forceLanding >= 0) { landing = pos(m.forceLanding); landingCol = landing != null ? m.forceLanding : -1; }
  else for (let k = m.chain.length - 1; k >= 0; k--) {
    const v = pos(m.chain[k]);
    if (v != null && (cost == null || v >= cost)) { landing = v; landingCol = m.chain[k]; break; }
  }
  if (landing == null && cost != null) { landing = cost; landingCol = m.cost; }
  const fixed = pos(m.fixed);
  let schemePct = 0;
  if (landingCol > m.cost && m.header) {
    for (let i = Math.max(m.cost, 0) + 1; i <= landingCol; i++) {
      const h = up(m.header[i]);
      if (!/SCHEME|SCHEEME/.test(h)) continue;
      const nums = [...h.matchAll(/(\d+(?:\.\d+)?)\s*%/g)].map((x) => Number(x[1]));
      const s = Number((h.match(/(\d+(?:\.\d+)?)\s*%\s*SCHE+ME/) || h.match(/SCHE+ME\s*-*\s*(\d+(?:\.\d+)?)\s*%/) || [])[1]);
      if (!(s > 0 && s < 30)) continue;
      const all = nums.reduce((a, b) => a + b, 0);
      let prev = null; for (let j = i - 1; j >= 0 && prev == null; j--) prev = pos(j);
      const here = pos(i);
      if (!(prev > 0 && here > 0) || Math.abs(here / prev - (1 + all / 100)) > 0.003) continue;
      schemePct += (s / (100 + all)) * 100;
    }
  }

  let planned = null; let plannedFrom = -1;
  if (pos(m.actual) != null) { planned = pos(m.actual); plannedFrom = m.actual; }
  else if (pos(m.selling) != null) { planned = pos(m.selling); plannedFrom = m.selling; }
  else if (pos(m.margin) != null) { planned = pos(m.margin); plannedFrom = m.margin; }

  let rlp = null; let rlpFirst = null;
  for (const i of m.rlp) { const v = pos(i); if (v != null) { if (rlpFirst == null) rlpFirst = v; rlp = v; } }
  const rlpCalc = pos(m.rlpCalc) ?? rlpFirst;
  const candidates = m.after.filter((i) => i !== m.rlpCalc).map((i) => ({ i, v: pos(i) }));
  let found = findDiscount(rlpCalc, candidates) || (rlp !== rlpCalc ? findDiscount(rlp, candidates) : null);
  if (rlp == null && m.selling >= 0 && m.margin >= 0) {
    const hit = findDiscount(pos(m.selling), [{ i: m.margin, v: pos(m.margin) }]);
    if (hit) { rlp = pos(m.selling); found = hit; }
  }
  if (found) { planned = found.from.v; plannedFrom = found.from.i; }
  if (m.rlpInherited && !found) rlp = null;
  if (cost == null && landing == null && planned == null && rlp == null) return null;

  const discount = found ? found.discount : null;
  let distPct = null;
  if (m.dist > 0) {
    const withDist = pos(m.dist); const before = pos(m.dist - 1);
    distPct = withDist != null && before != null ? Math.max(0, Math.round((withDist / before - 1) * 10000) / 100) : 0;
  }
  const issues = [];
  if (rlp == null) issues.push('no RLP');
  if (landing == null) issues.push('no landing cost');
  if (rlp != null && discount == null) issues.push('dealer discount not found in the row -- 39% assumed');
  const dealer = rlp != null ? rlp * (1 - (discount ?? 39) / 100) : null;
  const totalCost = landing != null ? landing + (fixed || 0) : null;
  if (dealer != null && totalCost != null && dealer < totalCost) issues.push('dealer price is below cost');
  if (cells.some((c) => /^#(VALUE|REF|DIV\/0|N\/A|NAME)/.test(clean(c)))) issues.push('Excel error in the row');
  return {
    name, code,
    cost: r2(cost), landing: r2(landing), fixed: r2(fixed), rlp: r2(rlp), discount: discount ?? 39, discountFound: discount != null,
    selling: r2(planned), dealer: r2(dealer), distPct, schemePct: Math.round(schemePct * 100) / 100,
    used: { landing: landingCol >= 0 ? letter(landingCol) : null, selling: plannedFrom >= 0 ? letter(plannedFrom) : null },
    issues,
  };
}

function settleDiscounts(rows) {
  const counts = new Map();
  for (const r of rows) if (r.discountFound) counts.set(r.discount, (counts.get(r.discount) || 0) + 1);
  const [main, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0];
  for (const r of rows) {
    if (r.rlp == null) continue;
    if (!r.discountFound && main != null) {
      r.discount = main;
      r.issues = r.issues.filter((i) => !i.startsWith('dealer discount not found'));
      r.discountFrom = 'block';
    } else if (r.discountFound && main != null && r.discount !== main && n >= 3) {
      r.issues.push(`discount ${r.discount}% while the rest of the block is ${main}%`);
    }
    r.dealer = r2(r.rlp * (1 - r.discount / 100));
    const totalCost = r.landing != null ? r.landing + (r.fixed || 0) : null;
    r.issues = r.issues.filter((i) => i !== 'dealer price is below cost');
    if (totalCost != null && r.dealer < totalCost) r.issues.push('dealer price is below cost');
  }
}

function sheetLooksLikePrices(blocks) {
  const rows = blocks.reduce((n, b) => n + b.rows.length, 0);
  const priced = blocks.reduce((n, b) => n + b.rows.filter((r) => r.rlp != null || r.selling != null).length, 0);
  return rows >= 3 && priced / rows >= 0.4;
}

export const colIndex = (L) => { const s = String(L || '').trim().toUpperCase(); if (!/^[A-Z]{1,3}$/.test(s)) return -1; let n = 0; for (const c of s) n = n * 26 + (c.charCodeAt(0) - 64); return n - 1; };
export function applyOverride(map, o) {
  if (!o) return map;
  const m = { ...map };
  const L = colIndex(o.landing); if (L >= 0) m.forceLanding = L;
  const S = colIndex(o.selling); if (S >= 0) { m.actual = S; m.selling = -1; m.margin = -1; }
  const R = colIndex(o.rlp); if (R >= 0) { m.rlp = [R]; m.rlpCalc = R; m.rlpInherited = false; }
  return m;
}
export function readSheet(grid, sheetName, overrides = {}) {
  const starts = [];
  for (let r = 0; r < grid.length; r++) if (isHeaderRow(grid[r] || [])) starts.push(r);
  const blocks = [];
  let prevMap = null;
  let lastTitle = '';
  starts.forEach((start, k) => {
    const end = k + 1 < starts.length ? starts[k + 1] : grid.length;
    const header = grid[start] || [];
    const continues = labelCount(header) < 5;
    const guessed = mapColumns(header, continues ? prevMap : { rlp: prevMap?.rlp, rlpCalc: prevMap?.rlpCalc, cost: -1, code: -1, landing: -1 });
    sniffNameCode(guessed, grid.slice(start + 1, end));
    const chosen = overrides[`${sheetName}!${start + 1}`];
    const map = applyOverride(guessed, chosen);
    const lead = clean(header[0]);
    const own = lead && !labelKind(lead) ? lead : '';
    const title = own || (continues ? lastTitle : '') || sheetName;
    lastTitle = title;
    const block = { id: `${sheetName}!${start + 1}`, sheet: sheetName, headerRow: start + 1, title, header: header.map(clean), rows: [], skipped: 0 };
    let subTitle = '';
    for (let r = start + 1; r < end; r++) {
      const cells = grid[r] || [];
      const row = readRow(cells, map);
      if (!row) {
        const texts = cells.map(clean).filter((c) => c && num(c) == null);
        const nums = cells.filter((c) => num(c) != null);
        if (texts.length === 1 && nums.length === 0 && texts[0].length <= 40) subTitle = texts[0];
        else if (texts.length || nums.length) block.skipped++;
        continue;
      }
      block.rows.push({ ...row, section: subTitle ? `${title} · ${subTitle}` : title, sourceRow: r + 1 });
    }
    settleDiscounts(block.rows);
    block.columns = describe(header, map);
    if (map.forceLanding >= 0) block.columns.landing = `${letter(map.forceLanding)}${clean(header[map.forceLanding]) ? ` "${clean(header[map.forceLanding])}"` : ''}`;
    block.chosen = chosen || null;
    block.options = header.map((h, i) => ({ col: letter(i), label: clean(h) })).filter((x, i) => x.label || (grid[start + 1] || [])[i] != null);
    blocks.push(block);
    prevMap = guessed;
  });
  return { name: sheetName, blocks, isPriceSheet: sheetLooksLikePrices(blocks) };
}

export function readWorkbook(buffer, overrides = {}) {
  const out = [];
  for (const s of listSheets(buffer)) {
    const grid = parseSheetGrid(buffer, s.file || s.sheetFile || s.path);
    out.push(readSheet(grid, s.name, overrides));
  }
  return out;
}

export function productsFromWorkbook(sheets, { onlySheets, skipBlocks = [] } = {}) {
  const rows = [];
  for (const s of sheets) {
    if (onlySheets ? !onlySheets.includes(s.name) : !s.isPriceSheet) continue;
    for (const b of s.blocks) {
      if (skipBlocks.includes(b.id)) continue;
      for (const r of b.rows) rows.push({ ...r, sheet: s.name, block: b.id });
    }
  }
  return rows;
}
