import { firmTag, hasOwnBrand, isOwnBrandGroup, mentionsOwnBrand, sellsElectrical } from './companyProfileCore.mjs';
import { ownFirmTest } from './ownParties.mjs';
import { saleQty, saleValue } from './salesValue.mjs';

const ymd = (v) => String(v || '').replace(/[^0-9]/g, '').slice(0, 8);
const ms = (d) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
const round = (n) => Math.round(Number(n) || 0);
const r1 = (n) => Math.round(n * 10) / 10;
export const DEFAULT_FEE = 250;

export const isReplacementType = (t) => /replac|repalc/i.test(String(t || ''));
export const companyOf = (bookName) => firmTag(bookName);

/** Our own goods, by the brand in Company settings. A company with no brand of its own looks at all its goods. */
const ownGoods = (path, name) => !hasOwnBrand() || mentionsOwnBrand(name) || String(path || '').split(' / ').some(isOwnBrandGroup) || isOwnBrandGroup(path);

/** The kind of product, and whether it is a spare. A product of no known kind goes under its own stock group. */
export function familyOfItem(path, name) {
  if (!ownGoods(path, name)) return null;
  const p = String(path || '').toUpperCase(), n = String(name || '').toUpperCase();
  const spare = /SPARE|\bPARTS\b/.test(p);
  const plain = !sellsElectrical() || (!spare && (/ROD AND CLAMP|FAN BOX|CONCEAL|FAN SHEET|ROUND SHEET|FAN ACCESS|REGULATOR|BHOLDER|GATE LIGHT|\bLED\b|WIRE|PIPE|SWITCH|MODULAR/.test(p) || /CEILING ROSE/.test(n)));
  // The name says more than the group: an immersion rod in the geyser group is an immersion rod.
  const family = (!plain && (kindOf(n, p) || kindOf(p, n))) || String(path || '').split(' / ').pop().trim() || 'Other products';
  return { family, spare };
}
function kindOf(s, more = '') {
  let f = null;
  if (/INDUC|INFRARED/.test(s)) f = 'Induction';
  else if (/GAS GEYSER/.test(s)) f = 'Gas geyser';
  else if (/GEYSER|WATER HEATER|HEATING ELEMENT|THERMOST/.test(s)) f = /LESSTHAN 6L|LESS THAN 6L|PORTABLE|INSTANT|3LTR/.test(`${s} | ${more}`) ? 'Instant geyser (<6L)' : 'Storage geyser (6L+)';
  else if (/FARRATA|FARTTA|COOLER BLADE/.test(s)) f = 'Farrata fan';
  else if (/TPW|TABLE FAN|PEDESTAL|WALL FAN|ALL PURPOSE/.test(s)) f = 'Table/wall/pedestal fan';
  else if (/EXHAUST|V\. ?AIR|FRESH AIR|VENTILAT|VENTO|AVENGER/.test(s)) f = 'Exhaust & fresh-air fan';
  else if (/AXIAL|AXIL|BETA FAN/.test(s)) f = 'Axial fan';
  else if (/C\.FAN|CEILING|BASIC FAN|CLOSED FAN|PREMIUM FAN|STATOR|FAN MOTOR|FAN SPARE/.test(s)) f = 'Ceiling fan';
  else if (/\bMG\b|MIXER|MIXCY|GRINDER/.test(s)) f = 'Mixer grinder';
  else if (/IRON/.test(s)) f = 'Iron';
  else if (/HEATER|BLOWER|HAYLOGEN|HALOGEN|QUARTZ|HOT PLATE/.test(s)) f = 'Room heater';
  else if (/KETTLE/.test(s)) f = 'Kettle';
  else if (/IMM ROD|IMMERSION/.test(s)) f = 'Immersion rod';
  else if (/MADHANI/.test(s)) f = 'Madhani';
  else if (/PUMP/.test(s)) f = 'Pump';
  return f;
}

export function familyOfText(text) {
  const s = String(text || '').toUpperCase();
  if (/INDUC|INFRA/.test(s)) return 'Induction';
  if (/GAS|GES /.test(s)) return 'Gas geyser';
  if (/PORTABLE|INSTANT|3 ?L(TR)?\b|1 ?L(TR)?\b/.test(s) && /GEY|HEATER/.test(s)) return 'Instant geyser (<6L)';
  if (/GEY|WATER HEATER|KIYA|KYA|SULTAN|ICONIC|GLASSLINE/.test(s)) return 'Storage geyser (6L+)';
  if (/^\s*\d*\s*M ?G\b|MIX|GRIND/.test(s)) return 'Mixer grinder';
  if (/MADH/.test(s)) return 'Madhani';
  if (/FARRATA|FARATA/.test(s)) return 'Farrata fan';
  if (/FRESH|VENT|EXHAUST|CABIN/.test(s)) return 'Exhaust & fresh-air fan';
  if (/WALL|TABLE|PEDESTAL|ALL PURPOSE/.test(s)) return 'Table/wall/pedestal fan';
  if (/IRON/.test(s)) return 'Iron';
  if (/KETTLE/.test(s)) return 'Kettle';
  if (/HEATER|BLOWER/.test(s)) return 'Room heater';
  if (/C(E|EI)L+ING|FAN|RAPIDO|VAAYU|VAYU/.test(s)) return 'Ceiling fan';
  return 'Other / not given';
}

export function unitsOfText(text) {
  const t = String(text || '').trim();
  const m = t.match(/^(\d{1,3})(?!\s*(?:l\b|lit|ltr|litre|liter|mm\b|cm\b|w\b|watt|inch|kg\b|jar|ft\b|v\b|volt|"))(?:\s*(?:pcs?|nos?|pieces?)\b|\s)/i) || t.match(/\s(\d{1,2})$/)
    || t.match(/\((\d{1,2})\s*(?:p|pcs?|pieces?|nos?)\)/i); 
  return m ? Math.max(1, Math.min(Number(m[1]), 20)) : 1;
}
export function unitsOfRef(ref) {
  const s = String(ref || '');
  const rest = s.replace(/^.*?\d{1,2}[.\-/]\d{1,2}[.\-/]\d{2,4}\s*\/?/, '');
  return rest === s ? 1 : unitsOfText(rest);
}
export const unitsOfComplaint = (product, ref) => Math.max(unitsOfText(product), unitsOfRef(ref));
export const isInstallText = (s) => /inst\w{0,3}l+at|install/i.test(String(s || ''));

export const OUTCOMES = ['Replaced (tag)', 'Repaired', 'Installation', 'Fixed outside', 'Not reached / cancelled', 'Glass/jar or no warranty', 'Pending', 'Done (no detail)'];
export function outcomeOfRemark(remark, { install = false, status = '' } = {}) {
  const r = String(remark || '').toLowerCase();
  if (/cancel|resolved (him|her)self|customer resolved|call not|calls not|not receiv|switched off|out of city|site not ready|wrong area/.test(r) && !/tag no/.test(r)) return { outcome: 'Not reached / cancelled' };
  if (/outside|out side|out site|other brand|by himself|by outside/.test(r)) return { outcome: 'Fixed outside' };
  if (/tag|pc changed|pc replaced|(induction|geyser|product|unit|mixer|mixi|mg|madhani) replace|replaced the product|^replaced|product change|fan replaced|pic to pic|cn done|changed product|pc returned/.test(r)) return { outcome: 'Replaced (tag)' };
  const part = /pcb|pc ?b\b|card/.test(r) ? 'PCB' : /motor|moter/.test(r) ? 'Motor' : /stator|strator/.test(r) ? 'Stator' : /capa|capi|caps/.test(r) ? 'Capacitor' : /bearing/.test(r) ? 'Bearing' : /element/.test(r) ? 'Element' : /thermostat/.test(r) ? 'Thermostat' : null;
  if (part) return { outcome: 'Repaired', part };
  if (/glass|jar|warrant|chargable|chargeable/.test(r)) return { outcome: 'Glass/jar or no warranty' };
  if (install) return { outcome: 'Installation' };
  if (/pend/i.test(status)) return { outcome: 'Pending' };
  return { outcome: 'Done (no detail)' };
}

const parseSheetDate = (v) => {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10).replace(/-/g, '');
  const s = String(v ?? '').trim(); if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}${m[2]}${m[3]}`;
  m = s.match(/^(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})$/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3].length === 3 ? '20' + m[3].slice(1) : m[3]; const mo = +m[2], d = +m[1]; if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}${String(mo).padStart(2, '0')}${String(d).padStart(2, '0')}`; }
  return null;
};
const HEADERS = {
  division: /^division|^centre|^center/, date: /^date$|complaint date/, phone: /contact|mobile|phone/, customer: /cust?o?mer name|^customer/,
  dealer: /dealer|shop/, town: /^town|^city/, state: /^state/, ref: /compl?e?a?i?n?t no|complent no|^ref/, installCol: /^installation$/,
  resolved: /resolve|reslove/, kind: /installation\/complaint|installation \/ complaint/, product: /product/, status: /status|stetus/, remark: /remark/, concern: /concern/,
};
export function parseComplaintSheet(rows) {
  const at = rows.findIndex((r) => (r || []).some((c) => /product/i.test(String(c ?? ''))) && (r || []).some((c) => /date/i.test(String(c ?? ''))));
  if (at < 0) return { rows: [], skipped: rows.length, error: 'No header row with DATE and PRODUCT MODEL was found.' };
  const head = rows[at].map((c) => String(c ?? '').trim().toLowerCase());
  const col = {};
  for (const [k, re] of Object.entries(HEADERS)) { const i = head.findIndex((h, j) => re.test(h) && !Object.values(col).includes(j)); if (i >= 0) col[k] = i; }
  const get = (r, k) => (col[k] == null ? '' : r[col[k]]);
  const out = []; let skipped = 0;
  for (const r of rows.slice(at + 1)) {
    if (!r || r.filter((x) => x != null && String(x).trim() !== '').length < 3) continue;
    const date = parseSheetDate(get(r, 'date'));
    const product = String(get(r, 'product') ?? '').trim();
    if (!date || !product) { skipped++; continue; }
    const remark = String(get(r, 'remark') ?? '').trim();
    const status = String(get(r, 'status') ?? '').trim();
    const install = isInstallText(`${get(r, 'installCol')} ${get(r, 'kind')} ${product} ${get(r, 'ref')}`);
    const o = outcomeOfRemark(remark, { install, status });
    out.push({
      date, resolved: parseSheetDate(get(r, 'resolved')), centre: String(get(r, 'division') ?? '').trim(),
      phone: String(get(r, 'phone') ?? '').replace(/\D/g, '').slice(-10), customer: String(get(r, 'customer') ?? '').trim(),
      dealer: String(get(r, 'dealer') ?? '').trim(), town: String(get(r, 'town') ?? '').trim().replace(/\s+/g, ' '),
      ref: String(get(r, 'ref') ?? '').trim(), product, family: familyOfText(product), units: unitsOfComplaint(product, get(r, 'ref')), install,
      status: /pend/i.test(status) ? 'Pending' : /close/i.test(status) ? 'Closed' : 'Done', outcome: o.outcome, part: o.part || null, remark,
    });
  }
  return { rows: out, skipped };
}

export const shopCore = (s) => String(s || '').toLowerCase().replace(/^\d+\s*/, '').replace(/\{[^}]*\}|\([^)]*\)/g, ' ').replace(/[^a-z ]+/g, ' ')
  .replace(/\b(electricals?|electronics?|elec|traders?|enterprises?|store|stores|brothers?|bro|and|co|house|the|shri|shree|sri|new|m s|ms|agency|centre|center|works?)\b/g, ' ')
  .replace(/\s+/g, ' ').trim();
export function matchShop(dealer, town, parties) {
  const dc = shopCore(dealer); if (!dc) return null;
  const toks = dc.split(' ');
  let best = null, bs = 0;
  for (const p of parties) {
    const hit = toks.filter((t) => p.tokens.has(t)).length; if (!hit) continue;
    let sc = hit / toks.length; if (town && p.town === town) sc += 0.5; if (p.core.startsWith(dc)) sc += 0.3;
    if (sc > bs) { bs = sc; best = p; }
  }
  return best && bs >= 1.3 ? best : null;
}

export const UNDO_DAYS = 45;
export function undoNotes(lines) {
  const gather = (want) => {
    const m = new Map();
    for (const l of lines) {
      if (!want(l)) continue;
      const k = `${l.book}|${l.vid}`; let v = m.get(k);
      if (!v) m.set(k, v = { party: l.party, d: l.d, parts: [], units: 0 });
      v.parts.push(`${l.item}#${l.qty}#${round(l.amt)}`); v.units += l.qty;
    }
    for (const v of m.values()) v.sig = v.parts.sort().join('|');
    return m;
  };
  const notes = gather((l) => l.kind === 'REPL');
  const shops = new Set([...notes.values()].map((v) => v.party));
  const bills = new Map(); 
  for (const v of gather((l) => l.kind === 'SALES' && shops.has(l.party)).values()) { const k = `${v.party}\u001f${v.sig}`; if (!bills.has(k)) bills.set(k, []); bills.get(k).push(v.d); }
  const out = new Set();
  for (const [k, v] of notes) if (v.units >= 3 && (bills.get(`${v.party}\u001f${v.sig}`) || []).some((d) => Math.abs(ms(d) - ms(v.d)) <= UNDO_DAYS * 864e5)) out.add(k);
  return out;
}

export function prepare(books, until, { from, to, company = 'all', townOfParty = () => '', townOfText = (t) => t, isOwnFirm = ownFirmTest() } = {}) {
  const famCache = new Map();
  const famOf = (f) => { const k = `${f.stockGroupPath}\u001f${f.name}`; if (!famCache.has(k)) famCache.set(k, familyOfItem(f.stockGroupPath, f.name)); return famCache.get(k); };
  const lines = []; const used = []; const ownCompany = { pieces: 0, value: 0 };
  for (const wh of books || []) {
    const co = companyOf(wh.name);
    if (company !== 'all' && co !== company) continue;
    const last = until?.get?.(wh.name) || '99991231';
    used.push({ name: wh.name, company: co, until: last === '99991231' ? null : last });
    for (const f of wh.items || []) {
      const d = ymd(f.date);
      if (d > last || (from && d < from) || (to && d > to)) continue;
      const repl = isReplacementType(f.voucherType);
      if (repl && Number(f.signed) > 0) continue;
      if (!repl && f.cls !== 'SALES') continue;
      const fam = famOf(f); if (!fam) continue;
      const qty = repl ? Math.abs(Number(f.qty) || 0) : saleQty(f); const amt = repl ? Math.abs(Number(f.mag) || 0) : saleValue(f);
      if (isOwnFirm(f.party)) { if (!fam.spare) { ownCompany.pieces += qty; ownCompany.value += amt; } continue; }
      lines.push({ book: wh.name, company: co, d, vid: f.voucherId, vno: f.voucherNo, type: f.voucherType, kind: repl ? 'REPL' : 'SALES', party: f.party || '', item: f.name, fam: fam.family, spare: fam.spare, qty, amt });
    }
  }
  const corrections = undoNotes(lines);
  const townCache = new Map();
  for (const l of lines) {
    l.correction = l.kind === 'REPL' && corrections.has(`${l.book}|${l.vid}`);
    const tk = `${l.book}\u001f${l.party}`;
    if (!townCache.has(tk)) townCache.set(tk, l.party ? (townOfParty(l.book, l.party) || '') : '');
    l.town = townCache.get(tk);
  }
  return { lines, used, townOfText, ownCompany: { pieces: ownCompany.pieces, value: round(ownCompany.value) } };
}

export function mergeComplaints(sheetRows, appRows, { from, to } = {}) {
  const inRange = (c) => c.date && (!from || c.date >= from) && (!to || c.date <= to);
  const byPhone = new Map();
  for (const s of sheetRows || []) if (s.phone?.length === 10) { if (!byPhone.has(s.phone)) byPhone.set(s.phone, []); byPhone.get(s.phone).push(s); }
  const out = (sheetRows || []).filter(inRange).map((s) => ({ ...s, source: 'sheet' }));
  let dup = 0;
  for (const a of appRows || []) {
    const same = a.phone?.length === 10 && (byPhone.get(a.phone) || []).some((s) => s.family === a.family && Math.abs(ms(s.date) - ms(a.date)) <= 20 * 864e5);
    if (same) { dup++; continue; }
    if (inRange(a)) out.push({ ...a, source: 'app' });
  }
  return { rows: out, duplicatesSkipped: dup };
}

const blank = (key) => ({ key, soldQ: 0, soldV: 0, replQ: 0, replV: 0, jobs: 0, units: 0, installs: 0, swapped: 0, repaired: 0, pending: 0, fees: 0, installFees: 0 });
const finish = (o) => {
  const cost = o.replV + o.fees;
  return {
    ...o, soldV: round(o.soldV), replV: round(o.replV), fees: round(o.fees), installFees: round(o.installFees || 0), cost: round(cost),
    replPer100: o.soldQ ? r1(o.replQ / o.soldQ * 100) : null, complaintsPer100: o.soldQ && o.units ? r1(o.units / o.soldQ * 100) : (o.units ? null : 0),
    costPerPiece: o.soldQ ? round(cost / o.soldQ) : null, costPctOfSales: o.soldV ? r1(cost / o.soldV * 100) : null, avgPrice: o.soldQ ? round(o.soldV / o.soldQ) : null,
  };
};

/** Only a finished job costs a fee. An open one is shown apart, as what it is expected to cost. */
export function feesOf(c, rate) {
  if (c.status === 'Pending') return { fee: 0, expectedFee: Number.isFinite(c.expectedFee) ? c.expectedFee : Number.isFinite(c.fee) ? c.fee : rate * (c.units || 1) };
  if (!c.install && c.outcome === 'Not reached / cancelled') return { fee: 0, expectedFee: 0 };
  return { fee: Number.isFinite(c.fee) ? c.fee : rate * (c.units || 1), expectedFee: 0 };
}

export function productHealth(prepared, complaints, { fee = DEFAULT_FEE, focus = null } = {}) {
  const { lines, used, townOfText, ownCompany = { pieces: 0, value: 0 } } = prepared;
  const goods = lines.filter((l) => !l.spare);
  const sales = goods.filter((l) => l.kind === 'SALES');
  const repl = goods.filter((l) => l.kind === 'REPL' && !l.correction);
  const corr = goods.filter((l) => l.kind === 'REPL' && l.correction);

  const parties = new Map();
  for (const l of [...sales, ...repl]) if (l.party && !parties.has(`${l.company}|${l.party}`)) { const core = shopCore(l.party); parties.set(`${l.company}|${l.party}`, { party: l.party, company: l.company, town: l.town, core, tokens: new Set(core.split(' ')) }); }
  const partyList = [...parties.values()];
  const centreCache = new Map();
  const centreOf = (name) => {
    const raw = String(name || '').replace(/service\s*cent(re|er)|\bcent(re|er)\b|\bs\.?c\.?$/gi, ' ').replace(/\s+/g, ' ').trim();
    if (!raw) return '';
    if (!centreCache.has(raw)) centreCache.set(raw, townOfText(raw) || raw.replace(/\b\w/g, (x) => x.toUpperCase()));
    return centreCache.get(raw);
  };
  const jobs = (complaints || []).map((c) => {
    const town = (c.townResolved ?? townOfText(c.town)) || c.town || '';
    let party = c.party || '';
    if (!party && c.dealer) party = matchShop(c.dealer, town, partyList)?.party || '';
    return { ...c, town, party, centre: centreOf(c.centre), ...feesOf(c, fee) };
  });

  const want = (dim) => (focus && focus.kind === dim ? (k) => k === focus.key : null);
  const tables = { family: new Map(), model: new Map(), town: new Map(), shop: new Map(), centre: new Map() };
  const put = (t, k, f) => { if (!k) return; let o = tables[t].get(k); if (!o) tables[t].set(k, o = blank(k)); f(o); };
  for (const l of sales) {
    const f = (o) => { o.soldQ += l.qty; o.soldV += l.amt; };
    put('family', l.fam, f); put('model', l.item, (o) => { o.family = l.fam; f(o); }); put('town', l.town || '(town not known)', (o) => { f(o); (o.shopSet ||= new Set()).add(l.party); });
    put('shop', l.party, (o) => { o.company = l.company; o.town = l.town; f(o); });
  }
  for (const l of repl) {
    const f = (o) => { o.replQ += l.qty; o.replV += l.amt; };
    put('family', l.fam, f); put('model', l.item, (o) => { o.family ||= l.fam; f(o); }); put('town', l.town || '(town not known)', f);
    put('shop', l.party || '(no shop on the note)', (o) => { o.company ||= l.company; o.town ||= l.town; f(o); });
  }
  for (const c of jobs) {
    const f = (o) => {
      if (c.install) { o.installs += c.units; o.installFees += c.fee; return; }
      o.fees += c.fee;
      o.jobs++; o.units += c.units;
      if (c.outcome === 'Replaced (tag)') o.swapped += c.units;
      if (c.outcome === 'Repaired') o.repaired += c.units;
      if (c.status === 'Pending' || c.outcome === 'Pending') o.pending++;
      if (c.date && c.resolved && c.resolved >= c.date) (o.days ||= []).push((ms(c.resolved) - ms(c.date)) / 864e5);
      (o.famCount ||= {})[c.family] = (o.famCount[c.family] || 0) + c.units;
    };
    put('family', c.family, f); put('town', c.town || '(town not known)', f); put('centre', c.centre || '(no centre)', f);
    if (c.party) put('shop', c.party, f);
  }
  const median = (a) => { if (!a?.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const top2 = (o) => (o.famCount ? Object.entries(o.famCount).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([f, n]) => `${f} ${n}`).join(', ') : '');
  const list = (t, extra = () => ({})) => [...tables[t].values()].map((o) => { const { famCount, days, shopSet, ...rest } = o; return { ...finish(rest), ...extra(o) }; });

  const families = list('family').sort((a, b) => b.cost - a.cost);
  const models = list('model').filter((r) => r.replQ > 0 || r.soldQ >= 10).sort((a, b) => b.replV - a.replV);
  const towns = list('town', (o) => ({ shops: o.shopSet ? o.shopSet.size : 0, mostly: top2(o) })).sort((a, b) => b.cost - a.cost);
  const shops = list('shop', (o) => ({ mostly: top2(o) })).filter((r) => r.replQ > 0 || r.units > 0).sort((a, b) => b.cost - a.cost);
  const centres = list('centre', (o) => ({ medianDays: median(o.days), closedIn3Days: o.days?.length ? round(o.days.filter((d) => d <= 3).length / o.days.length * 100) : null, swapShare: o.units ? round(o.swapped / o.units * 100) : null, mostly: top2(o) })).sort((a, b) => b.jobs - a.jobs);

  const months = new Map();
  const mput = (m, fam, k, n) => { const key = `${m}|${fam}`; let o = months.get(key); if (!o) months.set(key, o = { month: m, family: fam, sold: 0, replaced: 0, complaints: 0 }); o[k] += n; };
  for (const l of sales) mput(l.d.slice(0, 6), l.fam, 'sold', l.qty);
  for (const l of repl) mput(l.d.slice(0, 6), l.fam, 'replaced', l.qty);
  for (const c of jobs) if (!c.install && c.date) mput(c.date.slice(0, 6), c.family, 'complaints', c.units);
  const outcomes = new Map();
  for (const c of jobs) if (!c.install) { const k = `${c.family}|${c.outcome}${c.part ? `|${c.part}` : ''}`; outcomes.set(k, (outcomes.get(k) || 0) + c.units); }

  const sum = (a, k) => a.reduce((s, x) => s + x[k], 0);
  const soldV = sum(sales, 'amt'), replV = sum(repl, 'amt'), fees = jobs.filter((c) => !c.install).reduce((s, c) => s + c.fee, 0), installFees = jobs.filter((c) => c.install).reduce((s, c) => s + c.fee, 0);
  const result = {
    books: used,
    total: {
      soldQ: sum(sales, 'qty'), soldV: round(soldV), replQ: sum(repl, 'qty'), replV: round(replV),
      jobs: jobs.filter((c) => !c.install).length, units: jobs.filter((c) => !c.install).reduce((s, c) => s + c.units, 0), installs: jobs.filter((c) => c.install).reduce((s, c) => s + c.units, 0),
      fees: round(fees), installFees: round(installFees), expectedFees: round(sum(jobs, 'expectedFee')), cost: round(replV + fees), costPctOfSales: soldV ? r1((replV + fees) / soldV * 100) : null,
      replPctOfSales: soldV ? r1(replV / soldV * 100) : null,
      fromSheet: jobs.filter((c) => c.source === 'sheet').length, fromApp: jobs.filter((c) => c.source === 'app').length,
      shopsMatched: jobs.filter((c) => c.party).length, jobsWithShop: jobs.filter((c) => c.party || c.dealer).length,
      piecesTownUnknown: sum(sales.filter((l) => !l.town), 'qty'),
      ownCompanyPieces: ownCompany.pieces, ownCompanyValue: ownCompany.value,
    },
    corrections: { notes: new Set(corr.map((l) => `${l.book}|${l.vid}`)).size, units: sum(corr, 'qty'), value: round(sum(corr, 'amt')), list: [...new Map(corr.map((l) => [`${l.book}|${l.vid}`, { date: l.d, company: l.company, note: l.vno, shop: l.party }])).values()].slice(0, 50) },
    families, models, towns, shops, centres,
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
    outcomes: [...outcomes].map(([k, units]) => { const [family, outcome, part] = k.split('|'); return { family, outcome, part: part || null, units }; }).sort((a, b) => b.units - a.units),
    spares: [...lines.filter((l) => l.spare && l.kind === 'SALES').reduce((m, l) => { const o = m.get(l.item) || { item: l.item, family: l.fam, qty: 0, value: 0 }; o.qty += l.qty; o.value += l.amt; return m.set(l.item, o); }, new Map()).values()].map((o) => ({ ...o, value: round(o.value) })).sort((a, b) => b.value - a.value).slice(0, 40),
    fee,
  };
  if (focus) result.detail = detail({ sales, repl, jobs }, focus);
  return result;
}

function detail({ sales, repl, jobs }, { kind, key }) {
  const lineHit = { family: (l) => l.fam === key, model: (l) => l.item === key, town: (l) => (l.town || '(town not known)') === key, shop: (l) => (l.party || '(no shop on the note)') === key, centre: () => false }[kind] || (() => false);
  const jobHit = { family: (c) => c.family === key, model: () => false, town: (c) => (c.town || '(town not known)') === key, shop: (c) => c.party === key, centre: (c) => (c.centre || '(no centre)') === key }[kind] || (() => false);
  const replacements = repl.filter(lineHit).sort((a, b) => b.d.localeCompare(a.d)).slice(0, 300).map((l) => ({ date: l.d, company: l.company, note: l.vno, type: l.type, shop: l.party, town: l.town, item: l.item, qty: l.qty, value: round(l.amt) }));
  const topBy = (arr, k) => [...arr.reduce((m, l) => m.set(l[k] || '—', (m.get(l[k] || '—') || 0) + l.qty), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, qty]) => ({ name, qty }));
  const s = sales.filter(lineHit);
  return {
    replacements,
    soldByShop: kind === 'shop' ? [] : topBy(s, 'party'), soldByModel: kind === 'model' ? [] : topBy(s, 'item'), replacedByModel: kind === 'model' ? [] : topBy(repl.filter(lineHit), 'item'),
    jobs: jobs.filter(jobHit).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 300).map((c) => ({ date: c.date, resolved: c.resolved || null, source: c.source, centre: c.centre, customer: c.customer, shop: c.party || c.dealer || '', town: c.town, product: c.product, units: c.units, install: !!c.install, outcome: c.outcome, part: c.part || null, status: c.status, remark: c.remark || '', ref: c.ref || '' })),
  };
}

const SUGGEST = [
  [/rapido/i, (i) => /RAPIDO/i.test(i.item)],
  [/vaayu|vayu/i, (i) => /VAAYU|VAYU/i.test(i.item)],
  [/infra/i, (i) => i.family === 'Induction' && /INFRA/i.test(i.item)],
  [/induction/i, (i) => i.family === 'Induction' && !/INFRA/i.test(i.item)],
  [/gas/i, (i) => i.family === 'Gas geyser'],
  [/geyser|water heater/i, (i) => i.family === 'Storage geyser (6L+)' || i.family === 'Instant geyser (<6L)'],
  [/mix|grind|\bm ?g\b/i, (i) => i.family === 'Mixer grinder'],
  [/madh/i, (i) => i.family === 'Madhani'],
  [/all ?purpose/i, (i) => /ALL PURPOSE/i.test(i.item)],
  [/table/i, (i) => /\bTABLE FAN/i.test(i.item)], 
  [/wall/i, (i) => /WALL FAN/i.test(i.item)],
  [/pedestal/i, (i) => /PEDESTAL/i.test(i.item)],
  [/fresh/i, (i) => /FRESH AIR|F ?AIR/i.test(i.item)],
  [/ventil|ventilayor/i, (i) => /V\.? ?AIR|VENTILA|VENTO/i.test(i.item)],
  [/exhaust/i, (i) => /EXHAUST/i.test(i.item)],
  [/hot ?plate/i, (i) => /HOT PLATE/i.test(i.item)],
  [/farrata|faratta/i, (i) => i.family === 'Farrata fan'],
  [/kettle/i, (i) => i.family === 'Kettle'],
  [/iron/i, (i) => i.family === 'Iron'],
  [/heater|blower/i, (i) => i.family === 'Room heater'],
];
const nameWords = (s) => String(s || '').toLowerCase().replace(/(\d)\s*(?:litres?|liters?|ltrs?|lit|l)\b/g, '$1l').replace(/(\d)\s*(?:watts?|w)\b/g, '$1w').match(/[\p{L}\p{M}\p{N}]+/gu) || [];
export function suggestItemsFor(product, items) {
  // The Tally item the product was made from is the answer; names are only compared when there is none.
  const code = String(product.tally_item_code || '').trim().toLowerCase();
  const made = code ? items.filter((i) => { const n = i.item.trim().toLowerCase(); return n === code || n.startsWith(`${code} `); }) : [];
  if (made.length) return made.map((i) => i.item);
  const words = [...new Set(nameWords(product.item_name || product.name))];
  if (words.length > 1) {
    const scored = items.map((i) => { const has = new Set(nameWords(i.item)); return { item: i.item, n: words.filter((w) => has.has(w)).length }; });
    const best = Math.max(0, ...scored.map((x) => x.n));
    if (best > 1 && best >= words.length - 1) return scored.filter((x) => x.n === best).map((x) => x.item);
  }
  const text = `${product.item_name || product.name || ''} ${product.category || ''}`;
  const rule = SUGGEST.find(([re]) => re.test(product.item_name || product.name || '')) || SUGGEST.find(([re]) => re.test(text));
  if (rule) return items.filter(rule[1]).map((i) => i.item);
  const fam = familyOfText(text);
  return fam === 'Other / not given' ? [] : items.filter((i) => i.family === fam).map((i) => i.item);
}

export function itemChoices(prepared) {
  const m = new Map();
  for (const l of prepared.lines) {
    if (l.spare || l.correction) continue;
    let o = m.get(l.item); if (!o) m.set(l.item, o = { item: l.item, family: l.fam, sold: 0, replaced: 0 });
    if (l.kind === 'SALES') o.sold += l.qty; else o.replaced += l.qty;
  }
  return [...m.values()].sort((a, b) => a.family.localeCompare(b.family) || b.sold - a.sold);
}

export function serviceProductHealth(prepared, products, jobs, links, { fee = DEFAULT_FEE, from = null, to = null, focusId = null } = {}) {
  const choices = itemChoices(prepared);
  const goods = prepared.lines.filter((l) => !l.spare && !l.correction);
  const inRange = (d) => d && (!from || d >= from) && (!to || d <= to);
  const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
  const rows = [];
  let focus = null;
  for (const p of products) {
    const saved = links.get(p.id) || [];
    const linked = saved.length ? saved : suggestItemsFor(p, choices);
    const set = new Set(linked);
    const mine = goods.filter((l) => set.has(l.item));
    const sold = mine.filter((l) => l.kind === 'SALES'); const repl = mine.filter((l) => l.kind === 'REPL');
    const pj = jobs.filter((j) => j.productId === p.id && inRange(j.date));
    const real = pj.filter((j) => !j.install);
    const soldQ = sold.reduce((s, l) => s + l.qty, 0), soldV = sold.reduce((s, l) => s + l.amt, 0);
    const replQ = repl.reduce((s, l) => s + l.qty, 0), replV = repl.reduce((s, l) => s + l.amt, 0);
    const units = real.reduce((s, j) => s + (j.units || 1), 0);
    const feeOf = (j) => feesOf(j, fee).fee;
    const fees = real.filter((j) => j.outcome !== 'Not reached / cancelled').reduce((s, j) => s + feeOf(j), 0);
    const installFees = pj.filter((j) => j.install).reduce((s, j) => s + feeOf(j), 0);
    const days = real.filter((j) => j.resolved && j.resolved >= j.date).map((j) => (ms(j.resolved) - ms(j.date)) / 864e5);
    const row = {
      id: p.id, key: String(p.id), name: p.item_name, category: p.category || '', model: p.model || '',
      linked, suggested: !saved.length, soldQ, soldV: round(soldV), replQ, replV: round(replV),
      replPer100: soldQ ? r1(replQ / soldQ * 100) : null,
      jobs: real.length, units, swapped: real.filter((j) => j.outcome === 'Replaced (tag)').reduce((s, j) => s + (j.units || 1), 0),
      repaired: real.filter((j) => j.outcome === 'Repaired').length, pending: real.filter((j) => j.status === 'Pending').length,
      complaintsPer100: soldQ && units ? r1(units / soldQ * 100) : (units ? null : 0), medianDays: median(days),
      fees: round(fees), installs: pj.filter((j) => j.install).reduce((s, j) => s + (j.units || 1), 0), installFees: round(installFees), cost: round(replV + fees), costPerPiece: soldQ ? round((replV + fees) / soldQ) : null, costPctOfSales: soldV ? r1((replV + fees) / soldV * 100) : null,
    };
    rows.push(row);
    if (focusId != null && Number(focusId) === p.id) {
      focus = {
        replacements: repl.sort((a, b) => b.d.localeCompare(a.d)).slice(0, 300).map((l) => ({ date: l.d, company: l.company, note: l.vno, type: l.type, shop: l.party, town: l.town, item: l.item, qty: l.qty, value: round(l.amt) })),
        soldByModel: [...sold.reduce((m, l) => m.set(l.item, (m.get(l.item) || 0) + l.qty), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, qty]) => ({ name, qty })),
        soldByShop: [...sold.reduce((m, l) => m.set(l.party, (m.get(l.party) || 0) + l.qty), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, qty]) => ({ name, qty })),
        replacedByModel: [...repl.reduce((m, l) => m.set(l.item, (m.get(l.item) || 0) + l.qty), new Map())].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, qty]) => ({ name, qty })),
        jobs: pj.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 300).map((c) => ({ date: c.date, resolved: c.resolved || null, source: 'app', centre: c.centre, customer: c.customer, shop: c.party || c.dealer || '', town: c.town, product: c.product, units: c.units, install: !!c.install, outcome: c.outcome, part: c.part || null, status: c.status, remark: c.remark || '', ref: c.ref || '' })),
      };
    }
  }
  rows.sort((a, b) => b.jobs - a.jobs || b.soldQ - a.soldQ);
  return { rows, choices, detail: focus };
}
