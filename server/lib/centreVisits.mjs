import { firmKeys, firmList, firmShort, firmTag, profile } from './companyProfileCore.mjs';

export const visitEveryDefault = () => profile().service.visitEveryDays;
const DAY = 86_400_000;
const USAGE_WINDOW_DAYS = 180;

// The two demo companies keep the ids their saved rows already use. Every other company is known by its firm key.
const DEMO_IDS = { Alpha: 'alphademo2', BETA: 'betademo2' };
const idOf = (tag) => DEMO_IDS[tag] || tag;
const tagOf = (id) => Object.keys(DEMO_IDS).find((t) => DEMO_IDS[t] === id) || id;
export const companyKey = (value) => {
  const s = String(value || '').trim();
  if (!s) return null;
  const old = tagOf(s.toLowerCase());
  if (DEMO_IDS[old]) return idOf(old);
  const tag = firmTag(s);
  if (DEMO_IDS[tag]) return idOf(tag);
  if (firmKeys().includes(tag)) return tag;
  const spaced = firmTag(s.replace(/-/g, ' ')); // ids such as beta-pipes
  return DEMO_IDS[spaced] ? idOf(spaced) : null;
};
export const companyLabel = (key) => (key ? firmShort(tagOf(key)) : 'No company set');
/** The companies a centre can belong to, for the buttons. */
export const centreCompanies = (keep = () => true) => firmList().filter((f) => !f.hidden && keep(f)).map((f) => ({ id: idOf(f.key), label: f.short }));

const clean = (v) => String(v ?? '').trim();
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const norm = (v) => clean(v).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim(); // names can be in Hindi

function addColumn(db, table, column, ddl) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

const ensured = new WeakSet();
export function ensureCentreVisitSchema(db) {
  if (ensured.has(db)) return;
  addColumn(db, 'service_centres', 'company', 'company TEXT');
  addColumn(db, 'service_centres', 'tally_ledger', 'tally_ledger TEXT');
  addColumn(db, 'service_centres', 'tally_firm', 'tally_firm TEXT');
  addColumn(db, 'service_centres', 'visit_every_days', 'visit_every_days INTEGER');
  addColumn(db, 'service_centres', 'last_visit_at', 'last_visit_at TEXT');
  addColumn(db, 'service_warehouse_stock', 'used_quantity', 'used_quantity REAL NOT NULL DEFAULT 0');
  const hadBucket = db.prepare('PRAGMA table_info(service_spare_reservations)').all().some((c) => c.name === 'stock_bucket');
  addColumn(db, 'service_spare_reservations', 'stock_bucket', "stock_bucket TEXT NOT NULL DEFAULT 'fresh'");
  if (!hadBucket) db.prepare("UPDATE service_spare_reservations SET stock_bucket='used' WHERE status='Consumed' AND note='Used spare'").run();
  db.exec(`CREATE TABLE IF NOT EXISTS service_centre_visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT NOT NULL, service_centre_id INTEGER NOT NULL, company TEXT,
    visited_by TEXT, visited_by_id TEXT, visited_at TEXT NOT NULL, note TEXT, lines_json TEXT NOT NULL DEFAULT '[]',
    used_collected REAL NOT NULL DEFAULT 0, fresh_given REAL NOT NULL DEFAULT 0, charged REAL NOT NULL DEFAULT 0,
    office_short_json TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL)`);
  db.exec('CREATE INDEX IF NOT EXISTS idx_service_centre_visits_centre ON service_centre_visits(service_centre_id, visited_at)');
  ensured.add(db);
}

export function centreCompany(row) {
  return companyKey(row?.company) || companyKey(row?.tally_firm) || null;
}
export function centreVisibleTo(row, company) {
  if (!company) return true;
  const own = centreCompany(row);
  return !own || own === companyKey(company);
}

function nextVisit(row, now) {
  const every = Math.max(1, Math.round(num(row.visit_every_days)) || visitEveryDefault());
  const base = Date.parse(row.last_visit_at || '') || Date.parse(row.created_at || '') || now;
  const at = base + every * DAY;
  return { every, lastVisitAt: row.last_visit_at ? Date.parse(row.last_visit_at) : null, nextVisitAt: at, daysToVisit: Math.ceil((at - now) / DAY) };
}

function spareHealth(db, centre, visit, now) {
  const created = Date.parse(centre.created_at || '') || now - USAGE_WINDOW_DAYS * DAY;
  const windowDays = Math.max(30, Math.min(USAGE_WINDOW_DAYS, Math.ceil((now - created) / DAY)));
  const since = new Date(now - windowDays * DAY).toISOString();
  const used = new Map();
  for (const r of db.prepare(`SELECT spare_id, sum(quantity) q FROM service_spare_reservations
      WHERE service_centre_id=? AND status='Consumed' AND coalesce(stock_bucket,'fresh')='fresh' AND created_at>=? GROUP BY spare_id`).all(centre.id, since)) {
    used.set(Number(r.spare_id), num(r.q));
  }
  const stock = new Map(db.prepare('SELECT spare_id, quantity, used_quantity FROM service_centre_stock WHERE service_centre_id=?').all(centre.id).map((r) => [Number(r.spare_id), r]));
  const ids = new Set([...used.keys(), ...stock.keys()]);
  const spares = [];
  for (const id of ids) {
    const spare = db.prepare('SELECT id, item_name, item_code, unit_value, active FROM service_spares WHERE id=?').get(id);
    if (!spare) continue;
    const s = stock.get(id);
    const fresh = Math.max(0, num(s?.quantity));
    const usedQty = Math.max(0, num(s?.used_quantity));
    const perDay = (used.get(id) || 0) / windowDays;
    if (!fresh && !usedQty && !perDay) continue;
    const coverDays = Math.max(0, visit.daysToVisit) + profile().service.safetyDays;
    const need = perDay > 0 ? Math.ceil(perDay * coverDays) : 0;
    const runsOutInDays = perDay > 0 ? Math.floor(fresh / perDay) : null;
    const short = perDay > 0 && fresh < need;
    spares.push({
      spareId: id, name: clean(spare.item_name), code: clean(spare.item_code), unitValue: num(spare.unit_value),
      fresh, used: usedQty, perMonth: Math.round(perDay * 30 * 10) / 10, need, runsOutInDays,
      short, out: perDay > 0 && fresh === 0,
      suggestGive: perDay > 0 ? Math.max(0, Math.ceil(perDay * (visit.every + profile().service.safetyDays)) - fresh) : 0,
    });
  }
  spares.sort((a, b) => Number(b.short) - Number(a.short) || (a.runsOutInDays ?? 1e9) - (b.runsOutInDays ?? 1e9) || a.name.localeCompare(b.name));
  return spares;
}

export function centreHealth(db, firm, { company = null, centreId = null, now = Date.now(), withSpares = true } = {}) {
  ensureCentreVisitSchema(db);
  const rows = db.prepare('SELECT * FROM service_centres WHERE firm=? AND active=1 ORDER BY ledger_name').all(firm)
    .filter((r) => (centreId ? Number(r.id) === Number(centreId) : true))
    .filter((r) => centreVisibleTo(r, company));
  return rows.map((row) => {
    const visit = nextVisit(row, now);
    const spares = withSpares ? spareHealth(db, row, visit, now) : [];
    const last = db.prepare('SELECT * FROM service_centre_visits WHERE service_centre_id=? ORDER BY visited_at DESC, id DESC LIMIT 1').get(row.id);
    return {
      id: Number(row.id), name: clean(row.ledger_name), contact: clean(row.contact_name), phone: clean(row.phone),
      address: clean(row.address), city: clean(row.city),
      company: centreCompany(row), companyLabel: companyLabel(centreCompany(row)),
      tallyLedger: clean(row.tally_ledger) || (String(row.ledger_key || '').startsWith('phone-') ? '' : clean(row.ledger_name)),
      tallyFirm: clean(row.tally_firm),
      visitEveryDays: visit.every, lastVisitAt: visit.lastVisitAt, nextVisitAt: visit.nextVisitAt, daysToVisit: visit.daysToVisit,
      due: visit.daysToVisit <= 7, overdue: visit.daysToVisit < 0,
      lastVisit: last ? { at: Date.parse(last.visited_at), by: clean(last.visited_by), usedCollected: num(last.used_collected), freshGiven: num(last.fresh_given), note: clean(last.note) } : null,
      fresh: spares.reduce((a, s) => a + s.fresh, 0), used: spares.reduce((a, s) => a + s.used, 0),
      shortCount: spares.filter((s) => s.short).length, spares,
    };
  }).sort((a, b) => Number(b.shortCount > 0) - Number(a.shortCount > 0) || a.daysToVisit - b.daysToVisit || a.name.localeCompare(b.name));
}

export function centreShortages(db, firm, { company = null, now = Date.now() } = {}) {
  const out = [];
  for (const c of centreHealth(db, firm, { company, now })) {
    for (const s of c.spares.filter((x) => x.short)) {
      out.push({
        centreId: c.id, centre: c.name, company: c.company, spareId: s.spareId, spare: s.name, fresh: s.fresh, perMonth: s.perMonth,
        runsOutInDays: s.runsOutInDays, daysToVisit: c.daysToVisit, out: s.out, suggestGive: s.suggestGive,
        message: s.out
          ? `${c.name}: no fresh ${s.name} left (uses about ${s.perMonth} a month)`
          : `${c.name}: ${s.fresh} fresh ${s.name} left, uses about ${s.perMonth} a month, runs out in about ${s.runsOutInDays} days; next visit in ${Math.max(0, c.daysToVisit)} days`,
      });
    }
  }
  return out.sort((a, b) => Number(b.out) - Number(a.out) || (a.runsOutInDays ?? 0) - (b.runsOutInDays ?? 0));
}

export function setCentreVisitSettings(db, firm, { centreId, company, tallyLedger, tallyFirm, visitEveryDays }) {
  ensureCentreVisitSchema(db);
  const row = db.prepare('SELECT * FROM service_centres WHERE id=? AND firm=?').get(Number(centreId), firm);
  if (!row) return { ok: false, error: 'Service centre not found.' };
  const sets = []; const args = [];
  if (company !== undefined) {
    const key = company === '' || company === null ? null : companyKey(company);
    if (company && !key) return { ok: false, error: `That company is not in these books.${firmKeys().length ? ` Choose ${firmKeys().map((k) => firmShort(k)).join(' or ')}.` : ''}` };
    sets.push('company=?'); args.push(key);
  }
  if (tallyLedger !== undefined) { sets.push('tally_ledger=?'); args.push(clean(tallyLedger) || null); }
  if (tallyFirm !== undefined) { sets.push('tally_firm=?'); args.push(clean(tallyFirm) || null); }
  if (visitEveryDays !== undefined) {
    const days = Math.round(num(visitEveryDays));
    if (days && (days < 7 || days > 365)) return { ok: false, error: 'Visit every 7 to 365 days.' };
    sets.push('visit_every_days=?'); args.push(days || null);
  }
  if (!sets.length) return { ok: true };
  db.prepare(`UPDATE service_centres SET ${sets.join(', ')}, updated_at=? WHERE id=?`).run(...args, new Date().toISOString(), row.id);
  return { ok: true };
}


function moveCentre(db, centreId, spareId, bucket, delta, reason, author, t) {
  const column = bucket === 'used' ? 'used_quantity' : 'quantity';
  let row = db.prepare('SELECT * FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(centreId, spareId);
  if (!row) {
    db.prepare('INSERT INTO service_centre_stock (service_centre_id, spare_id, quantity, reserved_quantity, defective_quantity, used_quantity, updated_at) VALUES (?,?,0,0,0,0,?)').run(centreId, spareId, t);
    row = db.prepare('SELECT * FROM service_centre_stock WHERE service_centre_id=? AND spare_id=?').get(centreId, spareId);
  }
  const next = Math.max(0, num(row[column]) + delta);
  db.prepare(`UPDATE service_centre_stock SET ${column}=?, updated_at=? WHERE id=?`).run(next, t, row.id);
  db.prepare("INSERT INTO service_stock_movements (service_centre_id, spare_id, quantity_delta, resulting_quantity, reason, reference_type, created_by, created_at, movement_type, stock_bucket) VALUES (?,?,?,?,?,'centre_visit',?,?,'visit',?)")
    .run(centreId, spareId, next - num(row[column]), next, reason, author, t, bucket);
}
function moveOffice(db, firm, spareId, bucket, delta, reason, author, t) {
  const column = bucket === 'used' ? 'used_quantity' : 'quantity';
  const log = (godown, change, resulting) => db.prepare("INSERT INTO service_warehouse_movements (firm, spare_id, godown_name, quantity_delta, resulting_quantity, reason, reference_type, created_by, created_at) VALUES (?,?,?,?,?,?,'centre_visit',?,?)")
    .run(firm, spareId, godown, change, resulting, bucket === 'used' ? `[used] ${reason}` : reason, author, t);
  if (delta > 0) {
    const godown = 'Central godown';
    let row = db.prepare('SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? AND godown_name=?').get(firm, spareId, godown);
    if (!row) {
      db.prepare('INSERT INTO service_warehouse_stock (firm, spare_id, godown_name, quantity, updated_at) VALUES (?,?,?,0,?)').run(firm, spareId, godown, t);
      row = db.prepare('SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? AND godown_name=?').get(firm, spareId, godown);
    }
    const next = num(row[column]) + delta;
    db.prepare(`UPDATE service_warehouse_stock SET ${column}=?, updated_at=? WHERE id=?`).run(next, t, row.id);
    log(godown, delta, next);
    return 0;
  }
  let left = -delta;
  for (const row of db.prepare(`SELECT * FROM service_warehouse_stock WHERE firm=? AND spare_id=? AND ${column}>0 ORDER BY ${column} DESC, id`).all(firm, spareId)) {
    if (left <= 0) break;
    const take = Math.min(left, num(row[column]));
    const next = num(row[column]) - take;
    db.prepare(`UPDATE service_warehouse_stock SET ${column}=?, updated_at=? WHERE id=?`).run(next, t, row.id);
    log(row.godown_name, -take, next);
    left -= take;
  }
  return left;
}

export function recordCentreVisit(db, firm, { centreId, lines, note, author, authorId, company = null, chargeCentre = null, now = Date.now() }) {
  ensureCentreVisitSchema(db);
  const centre = db.prepare('SELECT * FROM service_centres WHERE id=? AND firm=?').get(Number(centreId), firm);
  if (!centre || !centre.active) return { ok: false, error: 'Service centre not found.' };
  if (company && !centreVisibleTo(centre, company)) return { ok: false, error: 'This centre belongs to the other company.' };
  const clean_lines = [];
  for (const l of Array.isArray(lines) ? lines : []) {
    const spareId = Number(l?.spareId);
    const usedCollected = Math.round(num(l?.usedCollected));
    const freshGiven = Math.round(num(l?.freshGiven));
    if (!spareId || usedCollected < 0 || freshGiven < 0) return { ok: false, error: 'Each line needs a spare and counts of zero or more.' };
    if (!usedCollected && !freshGiven) continue;
    const spare = db.prepare('SELECT * FROM service_spares WHERE id=? AND firm=?').get(spareId, firm);
    if (!spare) return { ok: false, error: 'A spare on this visit is not on the list.' };
    clean_lines.push({ spare, usedCollected, freshGiven });
  }
  if (!clean_lines.length && !clean(note)) return { ok: false, error: 'Write what was collected or given, or a note.' };
  const t = new Date(now).toISOString();
  const who = clean(author) || 'Pickup staff';
  let visitId = null; let charged = 0; const officeShort = [];
  db.transaction(() => {
    const r = db.prepare('INSERT INTO service_centre_visits (firm, service_centre_id, company, visited_by, visited_by_id, visited_at, note, lines_json, used_collected, fresh_given, charged, office_short_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?)')
      .run(firm, centre.id, centreCompany(centre) || companyKey(company), who, clean(authorId) || null, t, clean(note) || null,
        JSON.stringify(clean_lines.map((l) => ({ spareId: l.spare.id, name: l.spare.item_name, usedCollected: l.usedCollected, freshGiven: l.freshGiven }))),
        clean_lines.reduce((a, l) => a + l.usedCollected, 0), clean_lines.reduce((a, l) => a + l.freshGiven, 0), '[]', t);
    visitId = Number(r.lastInsertRowid);
    const why = `Centre visit by ${who}`;
    for (const l of clean_lines) {
      if (l.usedCollected) {
        moveCentre(db, centre.id, l.spare.id, 'used', -l.usedCollected, `${why}: used spares collected`, who, t);
        moveOffice(db, firm, l.spare.id, 'used', l.usedCollected, `${why}: used spares collected from ${centre.ledger_name}`, who, t);
      }
      if (l.freshGiven) {
        const missing = moveOffice(db, firm, l.spare.id, 'fresh', -l.freshGiven, `${why}: fresh spares given to ${centre.ledger_name}`, who, t);
        if (missing > 0) officeShort.push({ spareId: l.spare.id, name: l.spare.item_name, missing });
        moveCentre(db, centre.id, l.spare.id, 'fresh', l.freshGiven, `${why}: fresh spares given`, who, t);
        const extra = l.freshGiven - Math.min(l.freshGiven, l.usedCollected);
        if (extra > 0 && typeof chargeCentre === 'function') {
          if (chargeCentre(db, firm, centre.id, l.spare, extra, `centre-visit:${visitId}:${l.spare.id}`, `Spares given on a visit: ${extra} × ${l.spare.item_name} (beyond the used ones swapped)`, 'CENTRE_VISIT', String(visitId), who, t)) {
            charged += extra * num(l.spare.unit_value);
          }
        }
      }
    }
    db.prepare('UPDATE service_centre_visits SET charged=?, office_short_json=? WHERE id=?').run(charged, JSON.stringify(officeShort), visitId);
    db.prepare('UPDATE service_centres SET last_visit_at=?, updated_at=? WHERE id=?').run(t, t, centre.id);
  })();
  return { ok: true, visitId, charged, officeShort };
}

export function listCentreVisits(db, firm, centreId, limit = 20) {
  ensureCentreVisitSchema(db);
  return db.prepare('SELECT * FROM service_centre_visits WHERE firm=? AND service_centre_id=? ORDER BY visited_at DESC, id DESC LIMIT ?').all(firm, Number(centreId), limit).map((v) => ({
    id: v.id, at: Date.parse(v.visited_at), by: clean(v.visited_by), note: clean(v.note), usedCollected: num(v.used_collected), freshGiven: num(v.fresh_given),
    charged: num(v.charged), lines: JSON.parse(v.lines_json || '[]'), officeShort: JSON.parse(v.office_short_json || '[]'),
  }));
}


export function tallyCompaniesFor(companies, centre) {
  const list = (companies || []).map((c) => (typeof c === 'string' ? { key: c, name: c } : { key: c?.key || c?.name, name: c?.name || c?.key })).filter((c) => c.key);
  const named = list.find((c) => centre?.tallyFirm && (c.key === centre.tallyFirm || c.name === centre.tallyFirm));
  if (named) return [named.key];
  const want = centre?.company ? tagOf(centre.company) : null;
  const family = want ? list.filter((c) => firmTag(c.name) === want || firmTag(c.key) === want) : list;
  const real = family.filter((c) => !/\btesting\b/i.test(c.name));
  return (real.length ? real : family).map((c) => c.key);
}

export function tallyGivenToCentre(warehouses, ledgerName, spares = []) {
  const want = norm(ledgerName);
  if (!want) return { ok: false, error: 'This centre has no Tally ledger yet.', lines: [], bills: 0 };
  const byItem = new Map(); const bills = new Set(); let lastAt = null;
  for (const wh of warehouses || []) {
    for (const it of wh?.items || []) {
      if (norm(it.party) !== want) continue;
      const out = it.cls === 'SALES' || it.cls === 'DELIVERY_NOTE';
      const back = it.cls === 'CREDIT_NOTE' || it.cls === 'RECEIPT_NOTE';
      if (!out && !back) continue;
      const k = norm(it.name);
      const row = byItem.get(k) || { name: it.name, given: 0, returned: 0, lastAt: null };
      const q = Math.abs(num(it.qty));
      if (out) row.given += q; else row.returned += q;
      row.lastAt = !row.lastAt || it.date > row.lastAt ? it.date : row.lastAt;
      byItem.set(k, row);
      bills.add(`${wh.key || wh.name}|${it.voucherId}`);
      lastAt = !lastAt || it.date > lastAt ? it.date : lastAt;
    }
  }
  const spareByName = new Map(spares.map((s) => [norm(s.item_name || s.name), s]));
  const spareByCode = new Map(spares.filter((s) => clean(s.item_code || s.code)).map((s) => [norm(s.item_code || s.code), s]));
  const lines = [...byItem.values()].map((r) => {
    const spare = spareByName.get(norm(r.name)) || spareByCode.get(norm(r.name)) || null;
    return { item: r.name, given: r.given, returned: r.returned, net: r.given - r.returned, lastAt: r.lastAt, spareId: spare ? Number(spare.id) : null, spare: spare ? clean(spare.item_name || spare.name) : null };
  }).sort((a, b) => Number(!!b.spareId) - Number(!!a.spareId) || b.net - a.net);
  return { ok: true, ledger: ledgerName, bills: bills.size, lastAt, lines };
}

export function tallyLedgerSearch(warehouses, q, limit = 20) {
  const want = norm(q);
  const seen = new Map();
  for (const wh of warehouses || []) {
    for (const v of wh?.vouchers || []) {
      const p = clean(v.party);
      if (!p || seen.has(norm(p))) continue;
      if (want && !norm(p).includes(want)) continue;
      seen.set(norm(p), { name: p, firm: wh.name || wh.key });
      if (seen.size >= limit * 5) break;
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(0, limit);
}
