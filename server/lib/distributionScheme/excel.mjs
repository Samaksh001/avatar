import ExcelJS from 'exceljs';
import * as PbStore from '../priceBook/store.mjs';
import * as PbEngine from '../priceBook/engine.mjs';
import * as Scheme from './engine.mjs';
import { brandText } from '../companyProfileCore.mjs';
import { firmCore } from '../ownFirm.mjs';

const PRODUCTS_SHEET = 'Product markup';
const RULES_SHEET = 'Rules';
const RULES = [
  ['topN', 'Number of top shops'],
  ['growthPct', 'Growth target % over the usual month'],
  ['baseMonths', 'Months that make the usual month'],
  ['rankMonths', 'Months used to rank the top shops'],
  ['payOn', 'Bonus paid on: all = all markup sales, extra = only the growth'],
  ['baseMode', 'Usual month: lastYear = same month last year (3-month average when empty), avg = 3-month average'],
];
const CUSTOM = [['Custom target', 'target'], ['Custom growth %', 'growthPct'], ['Custom bonus', 'bonus']];
const keyOf = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
const fail = (msg) => Object.assign(new Error(msg), { status: 400 });
const cellText = (c) => {
  const v = c?.value;
  if (v == null) return '';
  if (typeof v === 'object') return String(v.result ?? v.text ?? (v.richText ? v.richText.map((t) => t.text).join('') : ''));
  return String(v);
};
const ymLabel = (ym) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(4, 6)) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

function sheetOf(wb, name, columns) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns.map(([header, key, width, numFmt]) => ({ header, key, width: width || 14, style: numFmt ? { numFmt } : {} }));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDE7F6' } };
  return ws;
}
const RS = '#,##0';

export async function exportWorkbook({ month, firm = 'all' } = {}) {
  const r = Scheme.schemeReport({ month, firm });
  const wb = new ExcelJS.Workbook();
  wb.creator = brandText('Avatar BI');

  const top = sheetOf(wb, `Top ${r.settings.topN} shops`, [
    ['Rank', 'rank', 6], ['Company', 'firm', 24], ['Shop', 'party', 40], ['Salesman', 'salesman', 18],
    ['target created from', 'basisText', 24], ['Avg sale', 'usual', 12, RS], ['Target', 'target', 12, RS],
    ['till now sales', 'sales', 13, RS], ['Growth %', 'growthPct', 10, '0.0'], ['target-sales done', 'toGo', 16, RS], ['Status', 'status', 10],
    ['', 'gap', 3],
    ['Bonus', 'bonus', 11, RS], ['Bonus if target met', 'bonusIfMet', 16, RS],
    ['Custom target', 'cTarget', 14, RS], ['Custom growth %', 'cGrowth', 14, '0.0'], ['Custom bonus', 'cBonus', 13, RS], ['Month', 'month', 9],
  ]);
  for (const t of r.top) {
    top.addRow({
      ...t, firm: t.book || t.firm, month: r.month, basisText: t.basis === 'lastYear' ? `${ymLabel(t.lastYearMonth)} (last year)` : `${r.settings.baseMonths}-month average`,
      cTarget: t.custom?.target ?? null, cGrowth: t.custom?.growthPct ?? null, cBonus: t.custom?.bonus ?? null,
      status: t.qualified ? 'Earned' : t.onPace ? 'On pace' : t.newShop ? 'New shop' : 'Not yet',
    });
  }
  for (const k of ['cTarget', 'cGrowth', 'cBonus']) top.getColumn(k).eachCell((c, i) => { if (i > 1 && i <= r.top.length + 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF8E1' } }; });
  top.addRow({});
  top.addRow({ party: 'Fill the yellow Custom columns to set a shop\'s own target, growth % or bonus for this month; leave blank to follow the rules. Import this file back.' });
  top.addRow({ party: `${ymLabel(r.month)} -- ${r.totals.qualified} of ${r.totals.topShops} shops earned it`, bonus: r.totals.bonus, markup: r.totals.topMarkup });

  const bud = sheetOf(wb, 'Salesman budget', [
    ['Salesman', 'salesman', 22], ['Shops', 'shops', 8], ['Markup sales', 'eligible', 16, RS], ['Budget', 'budget', 14, RS],
  ]);
  for (const s of r.salesmen) bud.addRow(s);
  bud.addRow({});
  bud.addRow({ salesman: 'Total', shops: r.totals.otherShops, eligible: r.totals.otherEligible, budget: r.totals.budget });

  const shops = sheetOf(wb, 'Budget by shop', [['Salesman', 'salesman', 22], ['Company', 'firm', 24], ['Shop', 'party', 40], ['Markup sales', 'eligible', 16, RS], ['Budget', 'budget', 14, RS]]);
  for (const s of r.salesmen) for (const p of s.topShops) shops.addRow({ salesman: s.salesman, ...p, firm: p.book || p.firm });

  const dist = Scheme.distributionIndex();
  const prod = sheetOf(wb, PRODUCTS_SHEET, [['Product ID', 'id', 11], ['Sheet', 'sheet', 18], ['Code', 'code', 12], ['Product', 'name', 46], ['Distribution %', 'pct', 15, '0.00']]);
  for (const p of PbStore.listProducts()) prod.addRow({ id: p.id, sheet: p.sheet, code: p.code, name: p.name, pct: dist.map.get(p.id) || 0 });
  prod.getColumn('pct').eachCell((c, i) => { if (i > 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF8E1' } }; });
  prod.addRow({});
  prod.addRow({ name: 'Change the yellow Distribution % column and import this file back. 0 leaves a product out of the scheme. Do not change Product ID.' });

  const rules = sheetOf(wb, RULES_SHEET, [['Setting', 'label', 58], ['Value', 'value', 12], ['Key (do not change)', 'key', 18]]);
  for (const [key, label] of RULES) rules.addRow({ label, value: r.settings[key], key });

  return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), name: `Distribution scheme ${ymLabel(r.month)}${firm !== 'all' ? ` ${firm}` : ''}.xlsx` };
}

export async function importWorkbook(buffer, { by } = {}) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw fail('That file could not be read as an Excel workbook.'); }
  const prodWs = wb.worksheets.find((w) => keyOf(w.name) === keyOf(PRODUCTS_SHEET));
  const rulesWs = wb.worksheets.find((w) => keyOf(w.name) === keyOf(RULES_SHEET));
  if (!prodWs && !rulesWs && !wb.worksheets.some((w) => /^top \d+ shops$/i.test(w.name.trim()))) return { ok: true, kind: 'price-sheet', ...Scheme.fillFromWorkbook(buffer, { by }) };

  const out = { ok: true, kind: 'scheme-export', products: { read: 0, changed: 0, unknown: 0, bad: [] }, rules: null, shops: null };
  const topWs = wb.worksheets.find((w) => /^top \d+ shops$/i.test(w.name.trim()));
  if (topWs) {
    const col = {};
    topWs.getRow(1).eachCell((c, i) => { col[keyOf(cellText(c))] = i; });
    if (col.month && col.company && col.shop && CUSTOM.some(([h]) => col[keyOf(h)])) {
      let changed = 0; const bad = [];
      const plan = [];
      topWs.eachRow((row, i) => {
        if (i === 1) return;
        const ym = cellText(row.getCell(col.month)).trim(); const firm = firmCore(cellText(row.getCell(col.company))); const party = cellText(row.getCell(col.shop)).trim();
        if (!/^\d{6}$/.test(ym) || !firm || !party) return;
        const patch = {};
        for (const [h, f] of CUSTOM) {
          if (!col[keyOf(h)]) continue;
          const raw = cellText(row.getCell(col[keyOf(h)])).replace(/[,\s₹%]/g, '');
          if (raw !== '' && !(Number(raw) >= 0)) { if (bad.length < 5) bad.push(`row ${i} ${h}: "${raw}"`); continue; }
          patch[f] = raw === '' ? null : Number(raw);
        }
        plan.push({ ym, firm, party, patch });
      });
      if (bad.length) throw fail(`Custom target, growth % and bonus must be numbers of 0 or more -- check ${bad.join(', ')}. Nothing was changed.`);
      for (const p of plan) {
        const before = JSON.stringify(Scheme.getOverrides(p.ym)[Scheme.overrideKey(p.firm, p.party)] || {});
        const after = JSON.stringify(Scheme.setOverride(p.ym, p.firm, p.party, p.patch));
        if (before !== after) changed++;
      }
      out.shops = { read: plan.length, changed };
    }
  }
  if (prodWs) {
    const head = prodWs.getRow(1);
    let idCol = 0; let pctCol = 0;
    head.eachCell((c, i) => { const k = keyOf(cellText(c)); if (k === 'product id') idCol = i; if (/distribut/.test(k)) pctCol = i; });
    if (!idCol || !pctCol) throw fail(`The "${PRODUCTS_SHEET}" sheet needs its "Product ID" and "Distribution %" columns.`);
    const known = new Set(PbStore.listProducts().map((p) => p.id));
    const now = Scheme.distributionIndex().map;
    const edits = [];
    prodWs.eachRow((row, i) => {
      if (i === 1) return;
      const id = Number(cellText(row.getCell(idCol)).trim());
      if (!Number.isInteger(id) || id <= 0) return;
      out.products.read++;
      if (!known.has(id)) { out.products.unknown++; return; }
      const raw = cellText(row.getCell(pctCol)).replace(/[%\s,]/g, '');
      const pct = raw === '' ? 0 : Number(raw);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) { if (out.products.bad.length < 5) out.products.bad.push(`row ${i}: "${raw}"`); return; }
      if (Math.abs((now.get(id) || 0) - pct) < 1e-9) return;
      edits.push({ productId: id, value: String(Math.round(pct * 10000) / 10000) });
    });
    if (out.products.bad.length) throw fail(`Distribution % must be a number from 0 to 100 -- check ${out.products.bad.join(', ')}. Nothing was changed.`);
    if (edits.length) {
      let col = PbStore.listColumns().find((c) => keyOf(c.label) === keyOf(PbEngine.DIST_COLUMN));
      const colId = col ? col.id : PbStore.addColumn({ label: PbEngine.DIST_COLUMN, kind: 'number' }, { by });
      PbStore.applyEdits(edits.map((e) => ({ productId: e.productId, field: `col:${colId}`, value: e.value })), { by, label: 'Distribution % from the scheme Excel' });
    }
    out.products.changed = edits.length;
  }
  if (rulesWs) {
    const want = {};
    rulesWs.eachRow((row, i) => {
      if (i === 1) return;
      const key = cellText(row.getCell(3)).trim();
      if (RULES.some(([k]) => k === key)) want[key] = cellText(row.getCell(2)).trim();
    });
    const before = Scheme.getSettings();
    const changed = Object.keys(want).filter((k) => String(before[k]) !== String(want[k]));
    if (changed.length) { const s = Scheme.saveSettings({ ...before, ...want }); out.rules = { changed, settings: s }; }
    else out.rules = { changed: [] };
  }
  Scheme.clearCache();
  return out;
}
