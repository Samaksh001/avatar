import { openMetaDb, ensureSchemaOnce } from './metaDbRuntime.mjs';
import { createHash } from 'node:crypto';
import { parseComplaintSheet, familyOfText, unitsOfText, unitsOfComplaint, isInstallText, outcomeOfRemark, prepare, productHealth, mergeComplaints, serviceProductHealth } from './productHealth.mjs';
import { normName } from './util.mjs';
import { keepOpen } from './serviceCompany.mjs';
import { firmChoice, profile, profileVersion } from './companyProfileCore.mjs';

let cached;
function ensureSchema(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS service_complaint_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, row_key TEXT NOT NULL,
    date TEXT NOT NULL, resolved TEXT, centre TEXT, phone TEXT, customer TEXT, dealer TEXT, town TEXT, ref TEXT,
    product TEXT, family TEXT, units INTEGER NOT NULL DEFAULT 1, install INTEGER NOT NULL DEFAULT 0,
    status TEXT, outcome TEXT, part TEXT, remark TEXT, source_file TEXT, imported_by TEXT, imported_at TEXT NOT NULL,
    UNIQUE(firm,row_key));
    CREATE INDEX IF NOT EXISTS idx_service_complaint_history_scope ON service_complaint_history(firm,date);
    CREATE TABLE IF NOT EXISTS service_product_item_links (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, product_id INTEGER NOT NULL, item_name TEXT NOT NULL, linked_by TEXT, linked_at TEXT NOT NULL, UNIQUE(firm,product_id,item_name));`);
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }

async function workbookSheets(buffer) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const value = (v) => {
    if (v == null) return null;
    if (v instanceof Date) return v;
    if (typeof v === 'object') return v.result ?? v.text ?? (Array.isArray(v.richText) ? v.richText.map((t) => t.text).join('') : null);
    return v;
  };
  return wb.worksheets.map((ws) => {
    const rows = [];
    ws.eachRow({ includeEmpty: true }, (row) => { rows.push((row.values || []).slice(1).map(value)); });
    return { name: ws.name, rows };
  });
}

export async function readComplaintWorkbook(buffer) {
  if (!buffer?.length) throw Object.assign(new Error('Choose the complaint sheet (.xlsx) to upload.'), { status: 400 });
  let sheets;
  try { sheets = await workbookSheets(buffer); } catch { throw Object.assign(new Error('That file could not be read as an Excel sheet (.xlsx).'), { status: 400 }); }
  const parsed = sheets.map((s) => ({ name: s.name, ...parseComplaintSheet(s.rows) })).sort((a, b) => b.rows.length - a.rows.length);
  const best = parsed[0];
  if (!best || !best.rows.length) throw Object.assign(new Error(best?.error || 'No complaints were found in that file.'), { status: 400 });
  return best;
}

export async function importComplaintSheet({ firm, buffer, filename = '', author = '' }) {
  const best = await readComplaintWorkbook(buffer);
  return saveComplaintHistory({ firm, best, filename, author });
}

export function saveComplaintHistory({ firm, best, filename = '', author = '' }) {
  if (!firm) throw Object.assign(new Error('A firm is required.'), { status: 400 });
  const t = new Date().toISOString();
  const seen = new Map();
  const d = db();
  const ins = d.prepare(`INSERT OR REPLACE INTO service_complaint_history (firm,row_key,date,resolved,centre,phone,customer,dealer,town,ref,product,family,units,install,status,outcome,part,remark,source_file,imported_by,imported_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const before = d.prepare('SELECT count(*) n FROM service_complaint_history WHERE firm=?').get(firm).n;
  d.transaction(() => {
    d.prepare('DELETE FROM service_complaint_history WHERE firm=?').run(firm);
    for (const r of best.rows) {
      const base = createHash('sha256').update([r.date, r.phone, r.ref, r.product, r.customer, r.centre].join('\u001f')).digest('hex').slice(0, 24);
      const n = (seen.get(base) || 0) + 1; seen.set(base, n); 
      ins.run(firm, `${base}:${n}`, r.date, r.resolved, r.centre, r.phone, r.customer, r.dealer, r.town, r.ref, r.product, r.family, r.units, r.install ? 1 : 0, r.status, r.outcome, r.part, r.remark, filename, author, t);
    }
  })();
  return { ok: true, sheet: best.name, imported: best.rows.length, skipped: best.skipped, replaced: before, from: best.rows.reduce((m, r) => (r.date < m ? r.date : m), '99999999'), to: best.rows.reduce((m, r) => (r.date > m ? r.date : m), '') };
}

export function historyInfo(firm) {
  const r = db().prepare('SELECT count(*) n, min(date) "from", max(date) "to", max(imported_at) importedAt, max(imported_by) importedBy, max(source_file) file FROM service_complaint_history WHERE firm=?').get(firm);
  return r?.n ? r : { n: 0 };
}

export function historyRows(firm) {
  return db().prepare('SELECT * FROM service_complaint_history WHERE firm=? ORDER BY date').all(firm).map((r) => {
    const install = !!r.install || isInstallText(r.ref);
    const outcome = r.outcome || 'Done (no detail)';
    return {
      date: r.date, resolved: r.resolved, centre: r.centre || '', phone: r.phone || '', customer: r.customer || '', dealer: r.dealer || '', town: r.town || '',
      ref: r.ref || '', product: r.product || '', family: r.family || familyOfText(r.product), units: Math.max(r.units || 1, unitsOfComplaint(r.product, r.ref)), install,
      status: r.status || 'Done', outcome: install && !r.install && outcome === 'Done (no detail)' ? 'Installation' : outcome, part: r.part || null, remark: r.remark || '',
    };
  });
}

const isoYmd = (v) => (v ? String(v).slice(0, 10).replace(/-/g, '') : null);
export function appComplaintRows(firm) {
  const d = db();
  let rows;
  try {
    rows = d.prepare(`SELECT c.id, c.reference, c.legacy_reference, c.created_at, c.completed_at, c.closed_at, c.resolved_at, c.phone, c.customer_name, c.retailer_ledger_name,
      c.product_name, c.product_category, c.model, c.issue_text, c.service_product_id, c.city, c.area, c.status, c.service_fee, c.completion_note, c.address, s.ledger_name centre, s.city centre_city
      FROM service_complaints c LEFT JOIN service_centres s ON s.id = c.service_centre_id WHERE c.firm = ? AND c.archived_at IS NULL`).all(firm);
  } catch { return []; }
  const tags = new Set(); const repl = new Set(); const parts = new Map();
  try { for (const t of d.prepare("SELECT complaint_id FROM service_tag_requests WHERE firm=? AND upper(status) <> 'REJECTED'").all(firm)) tags.add(t.complaint_id); } catch {  }
  const paid = new Map();
  try { for (const t of d.prepare("SELECT source_id, sum(CASE WHEN entry_type='credit' THEN amount ELSE -amount END) amount FROM service_centre_ledger_entries WHERE firm=? AND source_type='complaint' GROUP BY source_id").all(firm)) paid.set(String(t.source_id), Number(t.amount) || 0); } catch {  }
  const legacy = new Map();
  try { for (const t of d.prepare("SELECT json_extract(payload_json,'$.complaintNumber') n, json_extract(payload_json,'$.serviceFee') fee, json_extract(payload_json,'$.issueDescription') issue, json_extract(payload_json,'$.serviceRemarks') sr, json_extract(payload_json,'$.finalRemarks') fr FROM service_legacy_records WHERE firm=? AND collection_name='complaints'").all(firm)) if (t.n) legacy.set(String(t.n), t); } catch {  }
  try { for (const t of d.prepare('SELECT complaint_id FROM replacement_cases WHERE firm=? AND complaint_id IS NOT NULL').all(firm)) repl.add(t.complaint_id); } catch {  }
  try { for (const t of d.prepare("SELECT r.complaint_id, s.item_name FROM service_spare_reservations r JOIN service_spares s ON s.id = r.spare_id WHERE r.firm=? AND r.status='Consumed'").all(firm)) if (!parts.has(t.complaint_id)) parts.set(t.complaint_id, t.item_name); } catch {  }
  return rows.map((c) => {
    const product = c.product_name || c.product_category || c.model || '';
    const old = legacy.get(String(c.legacy_reference || '')) || null;
    const words = `${c.issue_text || ''} ${c.product_category || ''} ${product} ${c.address || ''} ${old ? `${old.issue || ''} ${old.sr || ''} ${old.fr || ''}` : ''}`;
    const install = isInstallText(words);
    const many = install ? words.match(/(?:^|[^\d])(\d{1,2})\s*(?:geysers|gysers|pcs|pieces)\s*instal/i) : null;
    const oldFee = old && old.fee != null && old.fee !== '' ? Number(old.fee) : NaN;
    const agreed = c.service_fee != null ? Number(c.service_fee) : Number.isFinite(oldFee) ? oldFee : undefined;
    const status = /cancel|reject/i.test(c.status) ? 'Cancelled' : /closed|resolved|completed/i.test(c.status) ? 'Done' : 'Pending';
    // Done: what the centre's account says. An open job has only an expected fee. A done job with no centre cost no fee.
    const fee = status === 'Pending' ? undefined : paid.has(String(c.id)) ? paid.get(String(c.id)) : agreed !== undefined ? agreed : c.centre ? undefined : 0;
    const said = outcomeOfRemark(c.completion_note || '');
    const fromWords = ['Replaced (tag)', 'Repaired', 'Fixed outside'].includes(said.outcome) ? said : null;
    const outcome = tags.has(c.id) || repl.has(c.id) ? 'Replaced (tag)' : parts.has(c.id) ? 'Repaired' : install ? 'Installation' : status === 'Cancelled' ? 'Not reached / cancelled' : fromWords ? fromWords.outcome : status === 'Pending' ? 'Pending' : 'Done (no detail)';
    return {
      id: c.id, date: isoYmd(c.created_at), resolved: isoYmd(c.completed_at || c.resolved_at || c.closed_at), centre: c.centre || '', phone: String(c.phone || '').replace(/\D/g, '').slice(-10),
      customer: c.customer_name || '', party: c.retailer_ledger_name || '', dealer: '', town: c.city || c.area || c.centre_city || '', ref: c.legacy_reference || c.reference || '',
      product, family: familyOfText(product), units: many ? Math.max(1, Math.min(Number(many[1]), 50)) : unitsOfComplaint(product, c.legacy_reference || c.reference || ''), install, status, outcome, part: parts.get(c.id) || (fromWords && !parts.has(c.id) ? fromWords.part || null : null), remark: c.completion_note || '',
      fee, expectedFee: status === 'Pending' ? agreed : undefined, productId: c.service_product_id == null ? null : Number(c.service_product_id),
    };
  }).filter((c) => c.date);
}

export async function townResolvers(books) {
  const [{ loadLocationMaster }, { parseLedgerLocation }, { resolveShopTown }, geo] = await Promise.all([
    import('./geoMarket/locationMaster.mjs'), import('./geoMarket/addressParser.mjs'), import('./townOfShop.mjs'), import('./geoMarket/geoStore.mjs'),
  ]);
  let aliases = []; let overrides = new Map();
  try { aliases = geo.loadAliases(); } catch {  }
  try { overrides = geo.loadOverridesByFirm(); } catch {  }
  const master = loadLocationMaster(aliases);
  const byBook = new Map(books.map((wh) => [wh.name, wh]));
  const ledgerIndex = new Map();
  const towns = new Map(); 
  const townOfParty = (bookName, party) => {
    let known = towns.get(bookName); if (!known) towns.set(bookName, known = new Map());
    let town = known.get(party);
    if (town === undefined) known.set(party, town = readTown(bookName, party));
    return town;
  };
  const readTown = (bookName, party) => {
    const wh = byBook.get(bookName); if (!wh) return '';
    if (!ledgerIndex.has(bookName)) ledgerIndex.set(bookName, new Map((wh.ledgersArr || []).map((l) => [normName(l.name), l])));
    const ledger = ledgerIndex.get(bookName).get(normName(party)) || { name: party };
    const r = resolveShopTown(ledger, master, overrides.get?.(wh.firm || wh.name)?.get?.(normName(party)));
    return r.city || r.district || '';
  };
  const textCache = new Map();
  const townOfText = (text) => {
    const t = String(text || '').trim(); if (!t) return '';
    if (!textCache.has(t)) { const r = parseLedgerLocation({ name: '', address: t }, master); textCache.set(t, r.city || r.district || t.replace(/\b\w/g, (c) => c.toUpperCase())); }
    return textCache.get(t);
  };
  return { townOfParty, townOfText };
}

const ymdOk = (v) => (/^\d{8}$/.test(String(v || '')) ? String(v) : null);
const cache = new Map();
export async function report({ books, until, firm, from, to, company = 'all', fee = null, focus = null, families = null }) {
  from = ymdOk(from) || '20250401'; to = ymdOk(to) || '99991231';
  company = firmChoice(company) || 'all';
  const sig = `${books.map((b) => `${b.name}:${(b.items || []).length}`).join(',')}|${from}|${to}|${company}|${profileVersion()}`;
  let hit = cache.get(sig);
  if (!hit || Date.now() - hit.at > 5 * 60_000) {
    const towns = await townResolvers(books);
    hit = { at: Date.now(), prepared: prepare(books, until, { from, to, company, ...towns }) };
    cache.clear(); cache.set(sig, hit);
  }
  // The old complaint sheet has no company on it, so a login that opens only some companies counts the app's own complaints.
  const history = families ? [] : historyRows(firm);
  const appRows = keepOpen(appComplaintRows(firm), families, 'complaint');
  const merged = mergeComplaints(history, appRows, { from, to: to === '99991231' ? null : to });
  const feeN = fee == null || fee === '' ? NaN : Number(fee);
  const feeOk = Number.isFinite(feeN) && feeN >= 0 && feeN <= 5000 ? feeN : profile().service.feeTown;
  const out = productHealth(hit.prepared, merged.rows, { fee: feeOk, focus: focus && focus.kind !== 'serviceProduct' ? focus : null });
  const sp = serviceProductHealth(hit.prepared, serviceProducts(firm), appRows, productLinks(firm), { fee: feeOk, from, to: to === '99991231' ? null : to, focusId: focus?.kind === 'serviceProduct' ? focus.key : null });
  if (focus?.kind === 'serviceProduct') out.detail = sp.detail;
  return { ok: true, from, to: to === '99991231' ? null : to, company, ...out, serviceProducts: sp.rows, itemChoices: sp.choices, sheet: historyInfo(firm), duplicatesSkipped: merged.duplicatesSkipped };
}

export function serviceProducts(firm) {
  try {
    return db().prepare("SELECT id, item_name, category, model, tally_item_code FROM service_products WHERE firm=? AND active=1 AND item_name NOT LIKE '[Archived%' AND item_name NOT LIKE 'E2E %' ORDER BY item_name").all(firm);
  } catch { return []; }
}
export function productLinks(firm) {
  const m = new Map();
  for (const r of db().prepare('SELECT product_id, item_name FROM service_product_item_links WHERE firm=? ORDER BY item_name').all(firm)) {
    if (!m.has(r.product_id)) m.set(r.product_id, []);
    m.get(r.product_id).push(r.item_name);
  }
  return m;
}
export function saveProductLinks({ firm, productId, items, author = '' }) {
  const id = Number(productId);
  if (!firm || !Number.isInteger(id) || id <= 0) throw Object.assign(new Error('Choose a product.'), { status: 400 });
  if (!serviceProducts(firm).some((p) => p.id === id)) throw Object.assign(new Error('That product is not in the Service list.'), { status: 404 });
  const list = [...new Set((Array.isArray(items) ? items : []).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 300);
  const d = db(); const t = new Date().toISOString();
  d.transaction(() => {
    d.prepare('DELETE FROM service_product_item_links WHERE firm=? AND product_id=?').run(firm, id);
    const ins = d.prepare('INSERT INTO service_product_item_links (firm,product_id,item_name,linked_by,linked_at) VALUES (?,?,?,?,?)');
    for (const item of list) ins.run(firm, id, item, author, t);
  })();
  return { ok: true, productId: id, linked: list.length };
}
