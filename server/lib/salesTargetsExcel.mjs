import ExcelJS from 'exceljs';
import { periodBooks } from './warehouseRuntime.mjs';
import { firmCore } from './priceBook/firms.mjs';
import { brandText, firmShort, hasOwnBrand, ownBrandName } from './companyProfileCore.mjs';
import { normName, round2 } from './util.mjs';
import * as SalesTargets from './salesTargets.mjs';

const MONTHS = ['APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC', 'JAN', 'FEB', 'MAR'];
const FULL = { APRIL: 'APR', JUNE: 'JUN', JULY: 'JUL', AUGUST: 'AUG', SEPTEMBER: 'SEP', SEPT: 'SEP', OCTOBER: 'OCT', NOVEMBER: 'NOV', DECEMBER: 'DEC', JANUARY: 'JAN', FEBRUARY: 'FEB', MARCH: 'MAR' };
const pad = (n) => String(n).padStart(2, '0');
const lastDay = (y, m) => new Date(y, m, 0).getDate();
const todayYmd = () => { const d = new Date(Date.now() + 5.5 * 3600e3); return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`; };
export const fyNow = () => { const t = todayYmd(); const y = +t.slice(0, 4); return +t.slice(4, 6) >= 4 ? y : y - 1; };

export function monthRange(fy, i) {
  const m = ((i + 3) % 12) + 1; const y = i < 9 ? fy : fy + 1;
  return { from: `${y}${pad(m)}01`, to: `${y}${pad(m)}${pad(lastDay(y, m))}`, label: `${MONTHS[i]} ${String(y).slice(2)}` };
}
const shift = (r, years) => ({ from: `${+r.from.slice(0, 4) + years}${r.from.slice(4)}`, to: `${+r.to.slice(0, 4) + years}${r.to.slice(4, 6)}${pad(lastDay(+r.to.slice(0, 4) + years, +r.to.slice(4, 6)))}` });
const short = (name) => firmShort(name);

export function firmBooks() {
  let whs = [];
  try { whs = periodBooks('__combined__'); } catch { whs = []; }
  const loading = [...(whs.booksLoading || [])];
  const byFirm = new Map();
  for (const wh of whs) {
    const firm = wh.periodOf || wh.name;
    if (!byFirm.has(firm)) byFirm.set(firm, []);
    byFirm.get(firm).push(wh);
  }
  const firms = [...byFirm].map(([firm, books]) => ({ firm, label: short(firm), spans: books }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return { firms, loading };
}

function salesmanFigures(spans, range) {
  const out = new Map();
  const add = (name, k, v) => { const key = normName(name); const r = out.get(key) || { name, total: 0, avatar: 0, collection: 0 }; r[k] += v || 0; out.set(key, r); };
  for (const wh of spans) {
    for (const s of SalesTargets.allSalesmanFigures([wh], range).values()) { add(s.name, 'total', s.total); add(s.name, 'avatar', s.avatar); add(s.name, 'collection', s.collection); }
  }
  return out;
}
const k = (v) => (v == null ? null : round2((Number(v) || 0) / 1000));

export async function exportMonthly({ fy = fyNow() } = {}) {
  const { firms, loading } = firmBooks();
  const targets = SalesTargets.listWithProgress({}).rows || [];
  const wb = new ExcelJS.Workbook();
  wb.creator = brandText('Avatar BI');
  const today = todayYmd();
  const meaning = hasOwnBrand() ? `SALE and TARGET = ${ownBrandName()} sales (TOTAL = all brands). ` : '';
  const COLS = ['SALES PARTNER', `${String(fy - 1).slice(2)} SALE`, `${String(fy).slice(2)} TARGET`, `${String(fy).slice(2)} SALE`, 'GROWTH', 'GROWTH %', 'ACHIEVED %', 'TOTAL TARGET', 'TOTAL SALE', 'COLLECTION TARGET', 'COLLECTION'];
  const W = COLS.length + 1;
  for (let i = 0; i < 12; i++) {
    const mr = monthRange(fy, i);
    const ws = wb.addWorksheet(mr.label);
    ws.getCell(1, 1).value = `Month-wise targets and achievement, ${mr.label}. ${meaning}Money in Rs thousands. Export ${today}${loading.length ? `; still loading: ${loading.join(', ')}` : ''}. Fill the TARGET columns and import this file back.`;
    ws.getCell(1, 1).font = { italic: true, size: 9, color: { argb: 'FF666666' } };
    firms.forEach((f, fi) => {
      const c0 = fi * W + 1;
      const cur = mr.from > today ? new Map() : salesmanFigures(f.spans, { from: mr.from, to: mr.to < today ? mr.to : today });
      const last = salesmanFigures(f.spans, shift(mr, -1));
      const tgt = (name, metric) => targets.find((t) => t.scopeType === 'salesman' && t.metric === metric && normName(t.scopeValue) === normName(name) && firmCore(t.firm) === firmCore(f.firm) && t.periodStart === mr.from && t.periodEnd === mr.to)?.targetAmount;
      const names = new Map();
      for (const m of [cur, last]) for (const [key, r] of m) if (r.total || r.collection) names.set(key, r.name);
      for (const t of targets) if (t.scopeType === 'salesman' && firmCore(t.firm) === firmCore(f.firm) && t.periodStart === mr.from) names.set(normName(t.scopeValue), t.scopeValue);
      const title = ws.getCell(2, c0); title.value = `${f.label} (SALES PARTNER WISE)`; title.font = { bold: true };
      COLS.forEach((h, j) => { const c = ws.getCell(3, c0 + j); c.value = h; c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: /TARGET/.test(h) ? 'FFFFF2CC' : 'FFEDEDED' } }; });
      let r = 4;
      const sorted = [...names.entries()].sort((a, b) => ((last.get(b[0])?.avatar || 0) - (last.get(a[0])?.avatar || 0)));
      for (const [key, name] of sorted) {
        const L = last.get(key); const C = cur.get(key);
        const col = (j) => ws.getCell(r, c0 + j);
        const A = (j) => col(j).address;
        col(0).value = name;
        col(1).value = k(L?.avatar) ?? 0;
        col(2).value = k(tgt(name, 'avatar_sales'));
        col(3).value = mr.from > today ? null : (k(C?.avatar) ?? 0);
        col(4).value = { formula: `IF(${A(3)}="","",${A(3)}-${A(1)})` };
        col(5).value = { formula: `IF(OR(${A(3)}="",${A(1)}=0),"",ROUND((${A(3)}-${A(1)})/${A(1)}*100,1))` };
        col(6).value = { formula: `IF(OR(${A(3)}="",${A(2)}="",${A(2)}=0),"",ROUND(${A(3)}/${A(2)}*100,1))` };
        col(7).value = k(tgt(name, 'total_sales'));
        col(8).value = mr.from > today ? null : (k(C?.total) ?? 0);
        col(9).value = k(tgt(name, 'collection'));
        col(10).value = mr.from > today ? null : (k(C?.collection) ?? 0);
        r++;
      }
      const sum = (j) => { const c = ws.getCell(r, c0 + j); const a = ws.getCell(4, c0 + j).address; const b = ws.getCell(Math.max(4, r - 1), c0 + j).address; c.value = { formula: `SUM(${a}:${b})` }; c.font = { bold: true }; };
      ws.getCell(r, c0).value = 'total'; ws.getCell(r, c0).font = { bold: true };
      [1, 2, 3, 7, 8, 9, 10].forEach(sum);
      ws.getColumn(c0).width = 22;
      for (let j = 1; j < COLS.length; j++) ws.getColumn(c0 + j).width = 12;
    });
    ws.views = [{ state: 'frozen', ySplit: 3 }];
  }
  return { buffer: Buffer.from(await wb.xlsx.writeBuffer()), filename: `Targets month-wise FY ${fy}-${String(fy + 1).slice(2)}.xlsx` };
}

const cellText = (c) => { const v = c?.value; if (v && typeof v === 'object') { if ('result' in v) return v.result; if (v.richText) return v.richText.map((t) => t.text).join(''); } return v; };
export function sheetMonth(name, fy) {
  const s = String(name).toUpperCase();
  const word = (s.match(/[A-Z]+/g) || []).map((w) => FULL[w] || w.slice(0, 3)).find((w) => MONTHS.includes(w));
  if (!word) return null;
  const i = MONTHS.indexOf(word);
  const yy = s.match(/\b(\d{2}|\d{4})\b/);
  let year = null;
  if (yy) { year = +yy[1]; if (year < 100) year += 2000; }
  const mr = monthRange(fy, i);
  if (year && year !== +mr.from.slice(0, 4)) { const fy2 = i < 9 ? year : year - 1; return monthRange(fy2, i); }
  return mr;
}
function matchSalesman(raw, names) {
  const n = normName(raw).replace(/\(.*?\)/g, '').trim();
  if (!n) return null;
  const exact = names.find((x) => normName(x) === n);
  if (exact) return exact;
  const starts = names.filter((x) => normName(x).startsWith(n) || n.startsWith(normName(x)));
  if (starts.length === 1) return starts[0];
  const first = n.split(' ')[0];
  const byFirst = names.filter((x) => normName(x).split(' ')[0] === first);
  return byFirst.length === 1 ? byFirst[0] : null;
}

export async function importMonthly({ buffer, fy = fyNow(), apply = false, keys = null, author }) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const { firms } = firmBooks();
  const today = todayYmd();
  const existing = SalesTargets.listWithProgress({}).rows || [];
  const salesmenOf = new Map(firms.map((f) => [f.firm, SalesTargets.listSalesmen(f.firm)]));
  const plan = []; const unmatched = []; const skipped = [];
  for (const ws of wb.worksheets) {
    const mr = sheetMonth(ws.name, fy);
    if (!mr) continue;
    const monthOver = mr.to < today;
    for (let r = 1; r <= Math.min(ws.rowCount, 12); r++) {
      const row = ws.getRow(r);
      for (let c = 1; c <= ws.columnCount; c++) {
        const t = String(cellText(row.getCell(c)) ?? '').toUpperCase();
        if (!/SALES ?PARTNER/.test(t) || /\(/.test(t)) continue;
        const heads = [];
        for (let j = c; j <= Math.min(ws.columnCount, c + 14); j++) heads.push(String(cellText(row.getCell(j)) ?? '').toUpperCase().trim());
        if (!heads.slice(1).some((h) => /(\d{2}|\d{4})\s*SALE|TARGET|^20\d\d$/.test(h))) continue;
        let titleText = '';
        for (let up = r - 1; up >= 1 && !titleText; up--) titleText = String(cellText(ws.getRow(up).getCell(c)) ?? '');
        const title = titleText.toUpperCase();
        const firm = [...firms].sort((a, b) => b.label.length - a.label.length).find((f) => title.includes(f.label)) || (firms.length === 1 ? firms[0] : null);
        if (!firm) { skipped.push(`${ws.name}: a block with no firm name above it`); continue; }
        const at = (re, not) => { const j = heads.findIndex((h, idx) => idx > 0 && re.test(h) && !(not && not.test(h))); return j < 0 ? null : c + j; };
        // A sheet may also name the own brand: "AVATAR TARGET", or the brand's name from Company settings.
        const own = ['AVATAR', ownBrandName().toUpperCase()], ofBrand = { test: (h) => own.some((n) => h.includes(n)) };
        let totalCol = at(/TARGET/, { test: (h) => /TOTAL|COLLECTION/.test(h) || ofBrand.test(h) }) || at({ test: (h) => ofBrand.test(h) && /TARGET/.test(h) });
        if (!totalCol && !monthOver) {
          const yearCols = heads.map((h, j) => ({ h, j })).filter(({ h, j }) => j > 0 && /(\d{2}|\d{4})\s*SALE|^20\d\d$/.test(h));
          const cur = yearCols.sort((a, b) => +(b.h.match(/\d+/)[0] % 100) - +(a.h.match(/\d+/)[0] % 100))[0];
          if (cur) totalCol = c + cur.j;
        }
        const cols = [['avatar_sales', totalCol], ['total_sales', at(/TOTAL TARGET/)], ['collection', at(/COLLECTION TARGET/)]].filter(([, col]) => col);
        if (!cols.length) { if (monthOver) skipped.push(`${ws.name} ${firm.label}: month is over and the sheet has no TARGET column`); continue; }
        for (let rr = r + 1; rr <= ws.rowCount; rr++) {
          const nameRaw = String(cellText(ws.getRow(rr).getCell(c)) ?? '').trim();
          if (!nameRaw || /^total$/i.test(nameRaw) || /growth|alpha|beta/i.test(nameRaw)) { if (!nameRaw) continue; else if (/^total$/i.test(nameRaw)) break; else continue; }
          const who = matchSalesman(nameRaw, salesmenOf.get(firm.firm) || []);
          for (const [metric, col] of cols) {
            const v = Number(cellText(ws.getRow(rr).getCell(col)));
            if (!(v > 0)) continue;
            if (!who) { unmatched.push(`${ws.name} ${firm.label}: "${nameRaw}"`); break; }
            const amount = Math.round(v * 1000);
            const old = existing.find((t) => t.scopeType === 'salesman' && t.metric === metric && normName(t.scopeValue) === normName(who) && firmCore(t.firm) === firmCore(firm.firm) && t.periodStart === mr.from && t.periodEnd === mr.to);
            plan.push({ key: `${mr.from}|${firm.label}|${who}|${metric}`, month: mr.label, firm: firm.firm, firmLabel: firm.label, wrote: nameRaw, salesman: who, metric, amount, from: mr.from, to: mr.to, action: !old ? 'new' : Number(old.targetAmount) === amount ? 'same' : 'change', oldAmount: old ? Number(old.targetAmount) : null, id: old?.id || null });
          }
        }
      }
    }
  }
  const uniq = [...new Set(unmatched)];
  let made = 0, changed = 0; const errors = [];
  if (apply) {
    for (const p of plan) {
      if (p.action === 'same') continue;
      if (Array.isArray(keys) && !keys.includes(p.key)) continue;
      const r = p.id ? SalesTargets.updateTarget(p.id, { targetAmount: p.amount, author })
        : SalesTargets.createTarget({ firm: p.firm, scopeType: 'salesman', scopeValue: p.salesman, metric: p.metric, periodStart: p.from, periodEnd: p.to, targetAmount: p.amount, setBy: author, note: 'Imported from Excel' });
      if (r?.ok === false) errors.push(`${p.month} ${p.salesman}: ${r.error}`); else if (p.id) changed++; else made++;
    }
  }
  return {
    ok: true, applied: !!apply, made, changed, errors,
    counts: { new: plan.filter((p) => p.action === 'new').length, change: plan.filter((p) => p.action === 'change').length, same: plan.filter((p) => p.action === 'same').length },
    plan: plan.filter((p) => p.action !== 'same').slice(0, 600), unmatched: uniq, skipped: [...new Set(skipped)],
  };
}
