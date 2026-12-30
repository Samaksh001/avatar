import { fill } from './brand.mjs';
import ExcelJS from 'exceljs';
import { settings, audit, assignGroups } from './db.mjs';
import { effective, pointsFor, warrantyMonthsOf, guaranteeMonthsOf } from './rules.mjs';

export const HEADERS = ['Product code', 'Product name', 'Group', 'Sub-group', 'Price', 'Retailer points', 'Electrician points', 'Warranty months', 'Active', 'Show in app'];
const KEYS = ['code', 'name', 'group', 'subGroup', 'price', 'retailerPts', 'electricianPts', 'warranty', 'active', 'inApp'];
const LABEL = Object.fromEntries(KEYS.map((k, i) => [k, HEADERS[i]]));
const MAX_ROWS = 10000;
const low = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// The code a product is found by: its item code, or its Tally key when it has none.
const codeOf = (p) => String(p.item_code || '').trim() || String(p.tally_key || '').trim();

function groupsOf(d) {
  const all = d.prepare('SELECT id, name, parent_id FROM product_groups ORDER BY parent_id IS NOT NULL, sort, name').all();
  const byId = new Map(all.map((g) => [g.id, g]));
  return { all, byId, top: (name) => all.find((g) => !g.parent_id && low(g.name) === low(name)), sub: (parent, name) => all.find((g) => g.parent_id === parent && low(g.name) === low(name)) };
}

// What the page and the Excel file show for one product.
function view(d, p, s, G) {
  const e = effective(d, p), pts = pointsFor(e, s);
  return {
    id: p.id, code: codeOf(p), itemCode: p.item_code || '', tallyKey: p.tally_key || '', name: p.name,
    groupId: p.group_id ?? null, subGroupId: p.sub_group_id ?? null,
    group: G.byId.get(p.group_id)?.name || '', subGroup: G.byId.get(p.sub_group_id)?.name || '',
    price: p.rlp ?? null, retailerPts: pts.retailer, electricianPts: pts.electrician, warranty: warrantyMonthsOf(e, s), guarantee: guaranteeMonthsOf(e, s),
    active: p.active ? 1 : 0, inApp: p.in_app ? 1 : 0, newFromTally: p.needs_review ? 1 : 0,
  };
}
export function listProducts(d) {
  const s = settings(d), G = groupsOf(d);
  const rows = d.prepare("SELECT * FROM products ORDER BY active DESC, CASE WHEN trim(item_code)='' THEN 1 ELSE 0 END, item_code, name").all().map((p) => view(d, p, s, G));
  return { rows, groups: G.all };
}
export function productOne(d, id) {
  const p = d.prepare('SELECT * FROM products WHERE id=?').get(+id);
  return p ? view(d, p, settings(d), groupsOf(d)) : null;
}

// ---------- Excel ----------
function sheet(wb) {
  const ws = wb.addWorksheet('Products', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = HEADERS.map((h, i) => ({ header: h, key: KEYS[i], width: [16, 40, 20, 22, 12, 15, 17, 16, 9, 12][i], style: i === 0 ? { numFmt: '@' } : {} }));
  const head = ws.getRow(1);
  head.font = { bold: true }; head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4EEFA' } };
  return ws;
}
export async function exportXlsx(d) {
  const wb = new ExcelJS.Workbook(); wb.creator = fill('%APP% Loyalty');
  const ws = sheet(wb);
  for (const r of listProducts(d).rows) {
    ws.addRow({ code: r.code, name: r.name, group: r.group, subGroup: r.subGroup, price: r.price ?? '', retailerPts: r.retailerPts, electricianPts: r.electricianPts, warranty: r.warranty, active: r.active ? 'Yes' : 'No', inApp: r.inApp ? 'Yes' : 'No' });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
export async function templateXlsx() {
  const wb = new ExcelJS.Workbook(); wb.creator = fill('%APP% Loyalty');
  sheet(wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const cellText = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return cellText(v.result);
    if (v.text != null) return String(v.text);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
  }
  return String(v);
};
export async function readXlsx(buf) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { throw Object.assign(new Error('That is not an Excel (.xlsx) file. Download the blank template and fill that.'), { status: 400 }); }
  const ws = wb.worksheets[0];
  if (!ws) throw Object.assign(new Error('The file has no sheet.'), { status: 400 });
  // the header row: the first of the top 5 rows that has "Product code"
  let headRow = 0, col = {};
  for (let r = 1; r <= Math.min(5, ws.rowCount) && !headRow; r++) {
    const found = {};
    ws.getRow(r).eachCell({ includeEmpty: false }, (c, i) => { const k = HEADERS.findIndex((h) => low(h) === low(cellText(c.value))); if (k >= 0) found[KEYS[k]] = i; });
    if (found.code && found.name) { headRow = r; col = found; }
  }
  if (!headRow) throw Object.assign(new Error(`This is not the %BRAND% product file: the first row must have the columns ${HEADERS.join(', ')}. Download the blank template.`), { status: 400 });
  const missing = KEYS.filter((k) => !col[k]).map((k) => LABEL[k]);
  const rows = [];
  for (let r = headRow + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r), o = { row: r };
    for (const k of KEYS) o[k] = col[k] ? cellText(row.getCell(col[k]).value).trim() : '';
    if (KEYS.every((k) => !o[k])) continue;
    rows.push(o);
    if (rows.length > MAX_ROWS) throw Object.assign(new Error(`Up to ${MAX_ROWS} rows in one file.`), { status: 400 });
  }
  return { rows, missing };
}

const yesNo = (v) => { const t = low(v); if (['yes', 'y', '1', 'true', 'on'].includes(t)) return 1; if (['no', 'n', '0', 'false', 'off'].includes(t)) return 0; return null; };
const wholeNum = (v, max) => { const n = Number(String(v).replace(/,/g, '')); return Number.isFinite(n) && n >= 0 && n <= max && Number.isInteger(n) ? n : null; };

export function planImport(d, rows) {
  const s = settings(d), G = groupsOf(d);
  const byCode = d.prepare("SELECT * FROM products WHERE trim(item_code)<>'' AND lower(trim(item_code))=? ORDER BY bi_id IS NULL, id LIMIT 1");
  const byKey = d.prepare("SELECT * FROM products WHERE trim(item_code)='' AND lower(trim(tally_key))=? ORDER BY id LIMIT 1");
  const byBareName = d.prepare("SELECT * FROM products WHERE trim(item_code)='' AND trim(COALESCE(tally_key,''))='' AND lower(trim(name))=? LIMIT 2");
  const seen = new Map();
  const out = [];
  for (const r of rows) {
    const err = (reason) => out.push({ row: r.row, code: r.code, name: r.name, kind: 'error', reason });
    // a product with no code and no Tally key (a few Price Book rows) is found by its exact name
    const nameless = !r.code && r.name ? byBareName.all(low(r.name)) : [];
    if (!r.code && nameless.length !== 1) { err(nameless.length > 1 ? `Product code is empty, and ${nameless.length} products are called "${r.name}".` : 'Product code is empty.'); continue; }
    if (r.code.length > 200) { err('Product code is too long.'); continue; }
    const fileKey = r.code ? low(r.code) : `name:${low(r.name)}`;
    if (seen.has(fileKey)) { err(`${r.code ? `Product code ${r.code}` : `"${r.name}"`} is also on row ${seen.get(fileKey)}.`); continue; }
    seen.set(fileKey, r.row);
    const p = r.code ? byCode.get(low(r.code)) || byKey.get(low(r.code)) : nameless[0];
    const cur = p ? view(d, p, s, G) : null;
    const set = {}, diffs = [];
    const change = (field, from, to, cols) => { if (String(from ?? '') === String(to ?? '')) return; diffs.push({ field: LABEL[field], from: from ?? '', to: to ?? '' }); Object.assign(set, cols); };
    const bad = [];
    const ownName = p && [p.short_name, p.tally_name].some((n) => n && low(n) === low(r.name));
    if (r.name && !ownName) { if (r.name.length > 120) bad.push('Product name: up to 120 letters.'); else change('name', cur?.name, r.name, { name: r.name, name_set: 1 }); } // a typed name is never rebuilt (lib/names.mjs)
    else if (!p) bad.push('Product name is empty (a new product needs one).');
    // group and sub-group: by name, only ones on the Groups page
    let gid = cur?.groupId ?? null;
    if (r.group) {
      const g = G.top(r.group);
      if (!g) bad.push(`Group "${r.group}" is not on the Groups page. Add it there first, or fix the spelling.`);
      else if (g.id !== cur?.groupId) { gid = g.id; change('group', cur?.group, g.name, { group_id: g.id, sub_group_id: null }); }
    }
    if (r.subGroup) {
      const sg = gid ? G.sub(gid, r.subGroup) : null;
      if (!sg) bad.push(gid ? `Sub-group "${r.subGroup}" is not under ${G.byId.get(gid)?.name || 'that group'}.` : `Sub-group "${r.subGroup}" needs a group.`);
      else if (sg.id !== cur?.subGroupId || set.group_id !== undefined) change('subGroup', set.group_id !== undefined ? '' : cur?.subGroup, sg.name, { sub_group_id: sg.id });
    }
    if (r.price) {
      const n = Number(String(r.price).replace(/[₹,\s]/g, ''));
      if (!Number.isFinite(n) || n < 0 || n > 1e8) bad.push(`Price "${r.price}" is not a number.`);
      else change('price', cur?.price, Math.round(n * 100) / 100, { rlp: Math.round(n * 100) / 100 });
    }
    for (const [k, colName, max] of [['retailerPts', 'retailer_pts', 1e6], ['electricianPts', 'electrician_pts', 1e6], ['warranty', 'warranty_months', 240]]) {
      if (!r[k]) continue;
      const n = wholeNum(r[k], max);
      if (n == null) { bad.push(`${LABEL[k]} "${r[k]}" must be a whole number${k === 'warranty' ? ' from 0 to 240' : ''}.`); continue; }
      if (!p || n !== cur[k]) change(k, cur?.[k], n, { [colName]: n });
    }
    for (const [k, colName] of [['active', 'active'], ['inApp', 'in_app']]) {
      if (!r[k]) continue;
      const v = yesNo(r[k]);
      if (v == null) { bad.push(`${LABEL[k]} must be Yes or No, not "${r[k]}".`); continue; }
      change(k, cur ? (cur[k] ? 'Yes' : 'No') : '', v ? 'Yes' : 'No', { [colName]: v });
    }
    if (bad.length) { err(bad.join(' ')); continue; }
    if (!p) out.push({ row: r.row, code: r.code, name: r.name, kind: 'new', diffs, set: { item_code: r.code.slice(0, 30), ...set } });
    else if (diffs.length) out.push({ row: r.row, code: r.code, name: cur.name, id: p.id, kind: 'changed', diffs, set });
    else out.push({ row: r.row, code: r.code, name: cur.name, id: p.id, kind: 'same' });
  }
  if (out.some((x) => x.kind === 'new' && x.code.length > 30)) for (const x of out) if (x.kind === 'new' && x.code.length > 30) Object.assign(x, { kind: 'error', reason: 'A new product code is up to 30 letters.', set: undefined, diffs: undefined });
  const count = (k) => out.filter((x) => x.kind === k).length;
  return { counts: { new: count('new'), changed: count('changed'), same: count('same'), errors: count('error'), rows: rows.length }, rows: out };
}

export const previewOf = (plan) => ({ counts: plan.counts, rows: plan.rows.filter((x) => x.kind !== 'same').map(({ set, ...x }) => x) });

export function applyImport(d, plan, who, file = '') {
  const done = { new: 0, changed: 0 };
  d.transaction(() => {
    for (const x of plan.rows) {
      if (x.kind === 'new') {
        const cols = Object.keys(x.set);
        d.prepare(`INSERT INTO products(${cols.join(', ')}, updated_at) VALUES (${cols.map((c) => `@${c}`).join(', ')}, datetime('now'))`).run(x.set);
        done.new++;
      } else if (x.kind === 'changed') {
        const cols = Object.keys(x.set);
        const extra = 'active' in x.set ? ', needs_review=0' : '';
        d.prepare(`UPDATE products SET ${cols.map((c) => `${c}=@${c}`).join(', ')}${extra}, updated_at=datetime('now') WHERE id=@id`).run({ ...x.set, id: x.id });
        done.changed++;
      }
    }
    audit(who, 'product import', { file: String(file).slice(0, 120), ...done, errors: plan.counts.errors, same: plan.counts.same,
      changes: plan.rows.filter((x) => x.kind === 'changed' || x.kind === 'new').slice(0, 300).map((x) => ({ row: x.row, code: x.code, kind: x.kind, diffs: x.diffs })) }, d);
  })();
  if (done.new) assignGroups(d); // a new product without a group goes into "Other"
  return { ...done, errors: plan.counts.errors, same: plan.counts.same };
}

// ---------- the edit form and Add product ----------
// The same fields as the list. Points and warranty are written only when they differ from
// what the product already gets (so an untouched form keeps following its group).
export function saveProduct(d, id, b, who) {
  const fail = (m, status = 400) => { throw Object.assign(new Error(m), { status }); };
  const cells = (code) => ({ row: 0, ...Object.fromEntries(KEYS.map((k) => [k, b[k] == null ? '' : String(b[k]).trim()])), code });
  const want = String(b.code ?? '').trim();
  if (!id) {
    if (!want) fail('Type the product code.');
    const x = planImport(d, [cells(want)]).rows[0];
    if (x.kind === 'error') fail(x.reason);
    if (x.kind !== 'new') fail(`Product code ${want} is already ${x.name}.`);
    applyImport(d, { counts: { errors: 0, same: 0 }, rows: [x] }, who, 'add product');
    return { ok: true, id: d.prepare('SELECT id FROM products WHERE item_code=? ORDER BY id DESC LIMIT 1').get(x.set.item_code)?.id };
  }
  const p = d.prepare('SELECT * FROM products WHERE id=?').get(+id);
  if (!p) fail('No such product.', 404);
  const x = planImport(d, [cells(codeOf(p))]).rows[0];
  if (x.kind === 'error') fail(x.reason);
  if (x.id !== p.id) fail('This product shares its code with another one; fix it on the old product page.');
  const set = { ...(x.set || {}) }, diffs = [...(x.diffs || [])];
  if (want && low(want) !== low(codeOf(p))) {
    if (want.length > 30) fail('A product code is up to 30 letters.');
    const other = d.prepare("SELECT name FROM products WHERE id<>? AND ((trim(item_code)<>'' AND lower(trim(item_code))=?) OR (trim(item_code)='' AND lower(trim(tally_key))=?))").get(p.id, low(want), low(want));
    if (other) fail(`Product code ${want} is already ${other.name}.`);
    set.item_code = want; diffs.push({ field: 'Product code', from: p.item_code, to: want });
  }
  if (diffs.length) applyImport(d, { counts: { errors: 0, same: 0 }, rows: [{ ...x, kind: 'changed', id: p.id, set, diffs }] }, who, 'edit form');
  return { ok: true, id: p.id, changed: diffs.length };
}
