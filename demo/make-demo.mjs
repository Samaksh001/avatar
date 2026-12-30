// Fills ./data/demo with made-up books for two invented companies, and a few logins.
// Every shop, person, phone number and rupee here is invented. Run: npm run demo:data
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.env.AVATAR_DATA_ROOT || path.join(here, '..', 'data', 'demo'));
const BOOKS = path.join(ROOT, 'companies');
if (fs.existsSync(BOOKS) && !process.argv.includes('--again')) { console.log('Demo books are already there. Add --again to rebuild them.'); process.exit(0); }
fs.rmSync(BOOKS, { recursive: true, force: true });
for (const end of ['', '-wal', '-shm']) fs.rmSync(path.join(ROOT, `avatar_meta.db${end}`), { force: true });
fs.rmSync(path.join(ROOT, 'company-profile.json'), { force: true });
fs.mkdirSync(BOOKS, { recursive: true });

let seed = 20260401;
const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (list) => list[int(0, list.length - 1)];
const r2 = (n) => Math.round(n * 100) / 100;
const f2 = (n) => r2(n).toFixed(2);
const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
const drcr = (n) => (n === 0 ? '0.00' : `${f2(Math.abs(n))} ${n < 0 ? 'Dr' : 'Cr'}`);
const DAY = 86400000;
const ymd = (d) => new Date(d).toISOString().slice(0, 10).replace(/-/g, '');
const today = Date.parse(`${new Date(Date.now() + 19800000).toISOString().slice(0, 10)}T00:00:00Z`);
const now = new Date(today);
const fyYear = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
const start = Date.UTC(fyYear, 3, 1);
const FY = `${fyYear}-${String(fyYear + 1).slice(2)}`;
const stamp = new Date().toISOString();

const TOWNS = [['Jaipur', '302001'], ['Ajmer', '305001'], ['Kota', '324001'], ['Bundi', '323001'], ['Tonk', '304001'], ['Sikar', '332001'], ['Alwar', '301001'], ['Dausa', '303303'], ['Bhilwara', '311001'], ['Nagaur', '341001']];
const FIRST = ['Green Light', 'City', 'New Star', 'Blue Lamp', 'Modern', 'Sunrise', 'Royal', 'Bright Home', 'Power Point', 'Metro', 'Silver Line', 'National', 'Super', 'Galaxy', 'Classic', 'Unique', 'Prime', 'Janta', 'Vision', 'Crystal'];
const LAST = ['Electricals', 'Electric Store', 'Lights', 'Traders', 'Hardware', 'Electric House'];
const FIRMS = [
  { name: 'Alpha Electricals', gstin: '08AAAAA0000A1Z5', men: [['Ravi', ['Monday', 'Tuesday', 'Wednesday']], ['Meena', ['Thursday', 'Friday']], ['Arjun', ['Saturday', 'Monday']]], shops: 72, code: 50001, perDay: 7 },
  { name: 'Beta Pipes', gstin: '08BBBBB0000B1Z4', men: [['Farhan', ['Monday', 'Wednesday']], ['Pooja', ['Tuesday', 'Friday']]], shops: 44, code: 60001, perDay: 4 },
];
// Other companies to try: AVATAR_DEMO_FIRMS="One Traders|Two Cables|Three Lights" and AVATAR_DEMO_BRAND="Own Brand".
const NAMES = String(process.env.AVATAR_DEMO_FIRMS || '').split('|').map((x) => x.trim()).filter(Boolean);
if (NAMES.length) FIRMS.splice(0, FIRMS.length, ...NAMES.map((name, i) => ({ ...FIRMS[i % 2], name, code: 50001 + i * 10000 })));
const OWN_BRAND = String(process.env.AVATAR_DEMO_BRAND || 'Avatar').trim();
// brand, series, [code, name, unit, sale rate, cost rate, HSN]
const RANGE = [
  ['Avatar', 'Avatar Nova Switches', [['30101', 'Nova Switch 6A 1 Way', 'pcs', 32, 21, '85365020'], ['30102', 'Nova Switch 16A 1 Way', 'pcs', 68, 46, '85365020'], ['30103', 'Nova Socket 6A', 'pcs', 58, 39, '85366910'], ['30104', 'Nova Socket 16A', 'pcs', 104, 71, '85366910'], ['30105', 'Nova Fan Regulator', 'pcs', 215, 148, '85365020'], ['30106', 'Nova Bell Push', 'pcs', 49, 33, '85365020']]],
  ['Avatar', 'Avatar Nova Plates', [['30201', 'Nova Plate 3 Module White', 'pcs', 62, 41, '85389000'], ['30202', 'Nova Plate 6 Module White', 'pcs', 96, 65, '85389000'], ['30203', 'Nova Plate 12 Module Grey', 'pcs', 168, 114, '85389000']]],
  ['Avatar', 'Avatar LED', [['31001', 'LED Bulb 9W Cool White', 'pcs', 62, 41, '85395200'], ['31002', 'LED Bulb 12W Cool White', 'pcs', 88, 60, '85395200'], ['31003', 'LED Batten 20W 4 Feet', 'pcs', 172, 118, '94051100'], ['31004', 'Panel Light 15W Round', 'pcs', 246, 171, '94051100'], ['31005', 'Flood Light 50W', 'pcs', 612, 428, '94051100']]],
  ['Avatar', 'Avatar Fans', [['32001', 'Ceiling Fan Breeze 1200mm Brown', 'pcs', 1390, 1010, '84145120'], ['32002', 'Ceiling Fan Breeze 1200mm White', 'pcs', 1390, 1010, '84145120'], ['32003', 'Wall Fan Swift 400mm', 'pcs', 1620, 1195, '84145190'], ['32004', 'Exhaust Fan 250mm', 'pcs', 940, 672, '84145930']]],
  ['Avatar', 'Avatar Water Heaters', [['33001', 'Instant Geyser 3 Litre', 'pcs', 2280, 1660, '85161000'], ['33002', 'Storage Geyser 15 Litre', 'pcs', 5150, 3890, '85161000'], ['33003', 'Immersion Rod 1500W', 'pcs', 385, 262, '85161000']]],
  ['Norwell', 'Norwell Wires', [['41001', 'House Wire 1.0 sqmm Red 90m', 'coil', 1180, 1060, '85444999'], ['41002', 'House Wire 1.5 sqmm Blue 90m', 'coil', 1710, 1545, '85444999'], ['41003', 'House Wire 2.5 sqmm Black 90m', 'coil', 2760, 2495, '85444999']]],
  ['Brightline', 'Brightline Appliances', [['42001', 'Dry Iron 1000W', 'pcs', 640, 552, '85164000'], ['42002', 'Mixer Grinder 500W', 'pcs', 2340, 2050, '85094010'], ['42003', 'Room Heater 2000W', 'pcs', 1490, 1290, '85162900']]],
  ['Tuffline', 'Tuffline Pipes', [['43001', 'PVC Conduit Pipe 20mm', 'pcs', 58, 47, '39172390'], ['43002', 'PVC Conduit Pipe 25mm', 'pcs', 82, 67, '39172390'], ['43003', 'Junction Box 4 Way', 'pcs', 19, 13, '39259010']]],
];
const ITEMS = RANGE.map(([brand, series, list]) => [brand.replace('Avatar', OWN_BRAND), series.replace('Avatar', OWN_BRAND), list]).flatMap(([brand, series, list]) => list.map(([code, name, unit, rate, cost, hsn]) => ({ brand, series, name: `${code} ${name}`, unit, rate, cost, hsn })));
const schema = fs.readFileSync(path.join(here, 'mirror-schema.sql'), 'utf8');

function build(firm) {
  const dir = path.join(BOOKS, firm.name); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'company.json'), JSON.stringify({ companyName: firm.name }));
  const db = new Database(path.join(dir, 'avatar-sync.db')); db.pragma('journal_mode = WAL'); db.exec(schema);
  const cols = new Map(), stmts = new Map(); let guid = 0;
  const put = (table, row) => {
    if (!cols.has(table)) cols.set(table, new Set(db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map((c) => c.name)));
    const has = cols.get(table), full = { ...row }; guid += 1;
    const base = { company_id: 1, company_name: firm.name, created_at: stamp, updated_at: stamp, last_synced_at: stamp, external_key: `${firm.name}|${table}|${guid}`, tally_guid: `demo-${firm.code}-${guid}`, tally_master_id: String(guid), alter_id: String(guid) };
    for (const [k, v] of Object.entries(base)) if (has.has(k) && full[k] === undefined) full[k] = v;
    const keys = Object.keys(full), id = `${table}:${keys.join()}`;
    if (!stmts.has(id)) stmts.set(id, db.prepare(`INSERT INTO ${table} (${keys.join()}) VALUES (${keys.map((k) => `@${k}`).join()})`));
    return { id: Number(stmts.get(id).run(full).lastInsertRowid), key: full.external_key };
  };
  db.exec('BEGIN');
  put('companies', { company_name: firm.name, normalized_name: norm(firm.name), is_connected: 1 });
  for (const [t, p] of [[`Sales ${FY}`, 'Sales'], ['Sales', 'Sales'], ['Receipt', 'Receipt'], ['Payment', 'Payment'], ['Contra', 'Contra'], ['Journal', 'Journal'], [`Purchase-${FY}`, 'Purchase'], ['Purchase', 'Purchase'], ['Credit Note', 'Credit Note'], ['Debit Note', 'Debit Note'], ['Sales Order', 'Sales Order'], ['Purchase Order', 'Purchase Order'], ['Replacement', 'Stock Journal']]) put('voucher_types', { voucher_type_name: t, normalized_name: norm(t), parent_group: p, numbering_method: 'Automatic' });
  put('godowns', { godown_name: 'Main Location', normalized_name: 'main location', parent_group: 'Primary' });

  const groups = new Map();
  const group = (name, parent, revenue = false) => {
    const up = groups.get(parent), trail = up ? [...up.trail, name] : [name];
    groups.set(name, { trail, parent });
    put('ledger_groups', { group_name: name, normalized_name: norm(name), parent_group: parent || 'Primary', primary_group: trail[0], is_revenue: revenue ? 'Yes' : 'No', is_deemed_positive: 'Yes', hierarchy_depth: trail.length - 1, hierarchy_path: trail.join(' > ') });
  };
  for (const [n, p, rev] of [['Capital Account'], ['Current Assets'], ['Current Liabilities'], ['Fixed Assets'], ['Sales Accounts', null, true], ['Purchase Accounts', null, true], ['Direct Expenses', null, true], ['Indirect Expenses', null, true], ['Indirect Incomes', null, true], ['Sundry Debtors', 'Current Assets'], ['Cash-in-Hand', 'Current Assets'], ['Bank Accounts', 'Current Assets'], ['Stock-in-Hand', 'Current Assets'], ['Sundry Creditors', 'Current Liabilities'], ['Duties & Taxes', 'Current Liabilities']]) group(n, p, rev);

  const ledgers = new Map();
  const ledger = (name, parent, opening = 0, more = {}) => ledgers.set(name, { name, parent, opening, bal: opening, dr: 0, cr: 0, ...more });
  ledger('Cash', 'Cash-in-Hand', -48000); ledger('Demo Bank Current A/c', 'Bank Accounts', -1460000); ledger('Owner Capital', 'Capital Account', 6200000);
  for (const n of ['CGST', 'SGST']) ledger(n, 'Duties & Taxes');
  ledger('GST Sales @18%', 'Sales Accounts'); ledger('GST Purchase @18%', 'Purchase Accounts');
  for (const n of ['Freight Outward', 'Packing Material', 'Shop Rent', 'Electricity Bill', 'Staff Salary', 'Phone and Internet', 'Tour Expenses', 'Tea and Snacks']) ledger(n, 'Indirect Expenses');
  const suppliers = [...new Set(ITEMS.map((i) => i.brand))].map((b) => `${b} Industries Supplier`);
  for (const n of suppliers) ledger(n, 'Sundry Creditors', int(80, 260) * 1000, { supplier: true, state: 'Rajasthan', address: 'Industrial Area, Jaipur' });

  const shops = [], used = new Set();
  const beats = firm.men.flatMap(([man, days]) => { group(man, 'Sundry Debtors'); return days.map((d, i) => { const [town, pin] = TOWNS[(firm.code + groups.size + i) % TOWNS.length]; const g = `${d} ${man} (${town})`; group(g, man); return { g, town, pin }; }); });
  for (let i = 0; i < firm.shops; i += 1) {
    const b = beats[i % beats.length]; let n; do n = `${pick(FIRST)} ${pick(LAST)}`; while (used.has(`${n}${b.town}`)); used.add(`${n}${b.town}`);
    const name = `${firm.code + i} ${n} (${b.town})`, size = 0.35 + rnd() ** 2 * 2.4;
    ledger(name, b.g, -r2(int(0, 26) * 1000 * size), { shop: true, state: 'Rajasthan', address: `Shop ${int(1, 90)}, Main Market, ${b.town}`, pin: b.pin, gstin: rnd() < 0.6 ? `08DEMOS${String(1000 + i).slice(-4)}D1Z${i % 10}` : '', mobile: `90000${String(firm.code + i).padStart(5, '0')}` });
    shops.push({ name, size, pays: rnd() < 0.18 ? 0.45 : 0.86 + rnd() * 0.12, stops: rnd() < 0.12 ? start + int(90, 200) * DAY : Infinity });
  }

  const stock = new Map(ITEMS.map((i) => [i.name, { open: 0, in: 0, out: 0, inV: 0, outV: 0 }]));
  const plan = [];
  for (let d = start; d <= today; d += DAY) {
    if (new Date(d).getUTCDay() === 0) continue;
    const month = new Date(d).getUTCMonth(), busy = [1, 1, 1.1, 1.15, 1, 1, 1.05, 1, 1.05, 1.3, 1.15, 1.1][month];
    for (let k = 0, n = Math.max(1, Math.round(firm.perDay * busy * (0.6 + rnd() * 0.8))); k < n; k += 1) {
      const s = pick(shops); if (d > s.stops || rnd() > 0.35 + s.size / 3) continue;
      const lines = new Map();
      for (let j = 0, m = int(2, 7); j < m; j += 1) {
        const it = firm.code === 60001 && rnd() < 0.45 ? pick(ITEMS.filter((x) => x.brand === 'Tuffline')) : pick(ITEMS);
        if (/Geyser|Heater|Immersion/.test(it.name) && month > 2 && month < 8 && rnd() < 0.8) continue;
        const most = it.rate > 2000 ? 2 : it.rate > 800 ? 5 : it.rate > 150 ? 20 : 60;
        lines.set(it.name, { it, qty: Math.max(1, Math.round(int(1, most) * s.size)) });
      }
      if (lines.size) plan.push({ d, s, lines: [...lines.values()].map((l) => ({ ...l, rate: r2(l.it.rate * (0.94 + rnd() * 0.06)) })) });
    }
  }
  const monthOf = (d) => new Date(d).getUTCMonth();
  const sold = new Map(); for (const b of plan) for (const l of b.lines) { const k = `${l.it.name}|${monthOf(b.d)}`; sold.set(k, (sold.get(k) || 0) + l.qty); }
  const months = [...new Set(plan.map((b) => monthOf(b.d)))];
  for (const it of ITEMS) stock.get(it.name).open = Math.ceil((sold.get(`${it.name}|${months[0]}`) || 10) * (1.2 + rnd()));

  let no = { sale: 0, rec: 0, pur: 0, pay: 0, cn: 0, so: 0 }, count = 0;
  const post = ({ type, number, d, party, narration = '', ref = '', entries, items = [] }) => {
    const main = entries.find((e) => e[0] === party), date = ymd(d), l = ledgers.get(party);
    const raw = { DATE: date, VOUCHERTYPENAME: type, VOUCHERNUMBER: number, PARTYLEDGERNAME: party, PARTYMAILINGNAME: party, BASICBUYERNAME: party, PARTYGSTIN: l?.gstin || '', PARTYPINCODE: l?.pin || '', STATENAME: l?.state || '', PLACEOFSUPPLY: 'Rajasthan', CMPGSTIN: firm.gstin, CMPGSTSTATE: 'Rajasthan', NARRATION: narration, REFERENCE: ref, 'ADDRESS.LIST': { ADDRESS: [l?.address || ''] },
      'ALLINVENTORYENTRIES.LIST': items.map((i) => ({ STOCKITEMNAME: i.it.name, GSTHSNNAME: i.it.hsn, RATE: `${f2(i.rate)}/${i.it.unit}`, AMOUNT: f2(i.amount), ACTUALQTY: `${i.qty} ${i.it.unit}`, BILLEDQTY: `${i.qty} ${i.it.unit}`, 'RATEDETAILS.LIST': [{ GSTRATEDUTYHEAD: 'CGST', GSTRATE: '9' }, { GSTRATEDUTYHEAD: 'SGST/UTGST', GSTRATE: '9' }] })),
      'LEDGERENTRIES.LIST': entries.map(([n, a]) => ({ LEDGERNAME: n, AMOUNT: f2(a), ISPARTYLEDGER: n === party ? 'Yes' : 'No', ISDEEMEDPOSITIVE: a < 0 ? 'Yes' : 'No' })) };
    const v = put('vouchers', { voucher_number: number, voucher_type: type, voucher_date: date, party_ledger_name: party, normalized_party_ledger_name: norm(party), amount: f2(main[1]), is_optional: 'No', is_cancelled: 'No', narration, reference_number: ref, raw_json: JSON.stringify(raw) });
    for (const i of items) put('voucher_items', { voucher_id: v.id, voucher_number: number, item_name: i.it.name, normalized_item_name: norm(i.it.name), quantity: `${f2(i.qty)} ${i.it.unit}`, unit: i.it.unit, rate: `${f2(i.rate)}/${i.it.unit}`, amount: f2(i.amount), godown: 'Main Location', voucher_external_key: v.key, voucher_type: type, voucher_date: date });
    for (const [n, a] of entries) { if (!a) continue; const x = ledgers.get(n); x.bal = r2(x.bal + a); if (a < 0) x.dr -= a; else x.cr += a; put('voucher_ledger_entries', { voucher_id: v.id, voucher_external_key: v.key, voucher_number: number, ledger_name: n, amount: f2(a), is_deemed_positive: a < 0 ? 'Yes' : 'No' }); }
    count += 1; return v;
  };
  const gst = (net) => { const c = r2(net * 0.09), total = Math.round(net + 2 * c); return { c, net: r2(total - 2 * c), total }; };

  const days = new Map(); const at = (d, fn) => { if (d > today) return; if (new Date(d).getUTCDay() === 0) d += DAY; if (d <= today) (days.get(d) || days.set(d, []).get(d)).push(fn); };
  for (const b of plan) {
    at(b.d, () => {
      no.sale += 1; const items = b.lines.map((l) => ({ ...l, amount: r2(l.qty * l.rate) })); const g = gst(items.reduce((a, i) => a + i.amount, 0)); const number = `S/${no.sale}`;
      for (const i of items) { const s = stock.get(i.it.name); s.out += i.qty; s.outV += i.amount; }
      const v = post({ type: `Sales ${FY}`, number, d: b.d, party: b.s.name, entries: [[b.s.name, -g.total], ['GST Sales @18%', g.net], ['CGST', g.c], ['SGST', g.c]], items });
      put('bill_references', { voucher_number: number, voucher_type: `Sales ${FY}`, voucher_date: ymd(b.d), party_name: b.s.name, ledger_name: b.s.name, bill_name: number, bill_type: 'New Ref', amount: f2(-g.total), credit_period: '45 Days', due_date: ymd(b.d + 45 * DAY), voucher_external_key: v.key });
      if (rnd() < b.s.pays) { const part = rnd() < 0.2 ? 0.5 : 1; const when = b.d + int(6, 62) * DAY; later.push({ when, shop: b.s.name, amount: Math.round(g.total * part), number }); }
      if (rnd() < 0.045) later.push({ when: b.d + int(4, 30) * DAY, back: items[0], shop: b.s.name });
    });
  }
  const later = [];
  for (const m of months) {
    for (const [bi, brand] of [...new Set(ITEMS.map((i) => i.brand))].entries()) {
      const d = Math.max(start, Date.UTC(m >= 3 ? fyYear : fyYear + 1, m, 4 + bi * 5));
      at(d, () => {
        const items = ITEMS.filter((i) => i.brand === brand).map((it) => ({ it, qty: Math.round((sold.get(`${it.name}|${m}`) || 0) * (0.8 + rnd() * 0.32)), rate: it.cost })).filter((i) => i.qty > 0).map((i) => ({ ...i, amount: -r2(i.qty * i.rate) }));
        if (!items.length) return; for (const i of items) { const s = stock.get(i.it.name); s.in += i.qty; s.inV -= i.amount; }
        const g = gst(-items.reduce((a, i) => a + i.amount, 0)); no.pur += 1; const party = `${brand} Industries Supplier`;
        post({ type: `Purchase-${FY}`, number: String(no.pur), ref: `INV/${1200 + no.pur}`, d, party, entries: [[party, g.total], ['GST Purchase @18%', -g.net], ['CGST', -g.c], ['SGST', -g.c]], items });
        later.push({ when: d + int(18, 40) * DAY, pay: party, amount: Math.round(g.total * (0.88 + rnd() * 0.1)) });
      });
    }
    for (const [n, lo, hi] of [['Shop Rent', 24, 24], ['Staff Salary', 96, 118], ['Electricity Bill', 5, 9], ['Phone and Internet', 2, 3], ['Freight Outward', 9, 22], ['Packing Material', 3, 7], ['Tour Expenses', 8, 19], ['Tea and Snacks', 1, 2]]) later.push({ when: Date.UTC(m >= 3 ? fyYear : fyYear + 1, m, int(3, 26)), pay: n, amount: int(lo * 10, hi * 10) * 100 });
  }
  const dueNow = (d) => { for (let i = later.length - 1; i >= 0; i -= 1) if (later[i].when <= d) { const p = later.splice(i, 1)[0];
    if (p.back) { const qty = Math.max(1, Math.round(p.back.qty * 0.3)), amount = r2(qty * p.back.rate), g = gst(amount); no.cn += 1; const s = stock.get(p.back.it.name); s.out -= qty; s.outV -= amount; post({ type: 'Credit Note', number: `CN/${no.cn}`, d, party: p.shop, narration: 'Goods returned', entries: [[p.shop, g.total], ['GST Sales @18%', -g.net], ['CGST', -g.c], ['SGST', -g.c]], items: [{ it: p.back.it, qty, rate: p.back.rate, amount: -amount }] }); }
    else if (p.pay) { no.pay += 1; const from = p.amount < 5000 ? 'Cash' : 'Demo Bank Current A/c'; post({ type: 'Payment', number: String(no.pay), d, party: p.pay, entries: [[p.pay, -p.amount], [from, p.amount]] }); }
    else { no.rec += 1; const into = p.amount < 9000 && rnd() < 0.6 ? 'Cash' : 'Demo Bank Current A/c'; const v = post({ type: 'Receipt', number: String(no.rec), d, party: p.shop, narration: into === 'Cash' ? 'Cash received' : 'UPI received', entries: [[p.shop, p.amount], [into, -p.amount]] }); put('bill_references', { voucher_number: String(no.rec), voucher_type: 'Receipt', voucher_date: ymd(d), party_name: p.shop, ledger_name: p.shop, bill_name: p.number, bill_type: 'Agst Ref', amount: f2(p.amount), voucher_external_key: v.key }); } } };
  for (let d = start; d <= today; d += DAY) { for (const fn of days.get(d) || []) fn(); if (new Date(d).getUTCDay() !== 0) dueNow(d); }
  // Faulty pieces that came back from shops: 15 replacement notes for each company, on goods that were really sold.
  const backs = plan.filter((b) => b.d <= today - 10 * DAY), step = Math.max(1, Math.floor(backs.length / 15));
  for (let i = 0; i < 15 && i * step < backs.length; i += 1) {
    const b = backs[i * step], l = b.lines[i % b.lines.length], qty = Math.min(l.qty, 1 + (i % 3)), s = stock.get(l.it.name);
    let d = b.d + 8 * DAY; if (new Date(d).getUTCDay() === 0) d += DAY;
    s.in += qty; s.inV -= r2(qty * l.it.cost);
    post({ type: 'Replacement', number: `R/${i + 1}`, d, party: b.s.name, narration: 'Faulty piece came back', entries: [[b.s.name, 0]], items: [{ it: l.it, qty, rate: l.it.cost, amount: -r2(qty * l.it.cost) }] });
  }

  for (const s of [...shops].sort(() => rnd() - 0.5).slice(0, 14)) {
    const d = today - int(0, 6) * DAY, items = [...new Set([pick(ITEMS), pick(ITEMS), pick(ITEMS)])].map((it) => ({ it, qty: int(2, 18) })); no.so += 1; const number = `SO/${no.so}`;
    const o = put('sales_orders', { order_number: number, order_date: ymd(d), party_ledger_name: s.name, amount: f2(-items.reduce((a, i) => a + i.qty * i.it.rate, 0)) });
    items.forEach((i, n) => put('sales_order_items', { sales_order_external_key: o.key, order_number: number, item_name: i.it.name, quantity: `${f2(i.qty)} ${i.it.unit}`, unit: i.it.unit, rate: `${f2(i.it.rate)}/${i.it.unit}`, amount: f2(i.qty * i.it.rate), line_index: n }));
  }

  const span = { from_date: ymd(start), to_date: ymd(today) };
  for (const x of ledgers.values()) {
    const bal = { opening_balance: f2(x.opening), opening_balance_display: drcr(x.opening), closing_balance: f2(x.bal), closing_balance_display: drcr(x.bal) };
    put('ledgers', { ledger_name: x.name, normalized_name: norm(x.name), parent_group: x.parent, mailing_name: x.name, address: x.address || '', state: x.state || '', country: 'India', gstin: x.gstin || '', mobile: x.mobile || '', ...bal, master_opening_balance: f2(x.opening), master_closing_balance: f2(x.bal), balance_from_date: span.from_date, balance_to_date: span.to_date, raw_json: JSON.stringify({ PINCODE: x.pin || '' }) });
    const line = { ledger_name: x.name, normalized_name: norm(x.name), parent_group: x.parent, ...span, ...bal };
    put('ledger_report_balances', line); if (x.shop) put('receivables', line); if (x.supplier) put('payables', line);
    put('trial_balance_lines', { ledger_name: x.name, parent_group: x.parent, debit_amount: f2(x.dr), credit_amount: f2(x.cr), closing_balance: f2(x.bal), ...span });
  }
  for (const [name, g] of groups) {
    const under = [...ledgers.values()].filter((x) => groups.get(x.parent)?.trail.includes(name)), direct = under.filter((x) => x.parent === name), sum = (l, k) => f2(l.reduce((a, x) => a + x[k], 0));
    put('ledger_group_balances', { group_name: name, normalized_name: norm(name), parent_group: g.parent || 'Primary', primary_group: g.trail[0], hierarchy_depth: g.trail.length - 1, ...span, direct_ledger_count: direct.length, descendant_ledger_count: under.length, direct_opening_balance: sum(direct, 'opening'), opening_balance: sum(under, 'opening'), direct_closing_balance: sum(direct, 'bal'), closing_balance: sum(under, 'bal'), is_reconciled: 1 });
  }
  for (const b of new Set(ITEMS.map((i) => i.brand))) put('stock_groups', { group_name: b, normalized_name: norm(b), parent_group: 'Primary' });
  for (const [b, s] of RANGE) put('stock_groups', { group_name: s, normalized_name: norm(s), parent_group: b });
  for (const it of ITEMS) {
    const s = stock.get(it.name); s.open += Math.max(0, 4 - (s.open + s.in - s.out)); const left = s.open + s.in - s.out, q = (n) => `${f2(n)} ${it.unit}`;
    put('stock_items', { item_name: it.name, normalized_name: norm(it.name), parent_group: it.series, stock_category: 'Not Applicable', base_unit: it.unit, hsn_code: it.hsn, gst_rate: '18', opening_balance_qty: q(s.open), closing_balance_qty: q(left), standard_rate: f2(it.rate), last_sales_rate: f2(it.rate), last_purchase_rate: f2(it.cost) });
    put('stock_summary_lines', { item_name: it.name, parent_group: it.series, opening_qty: q(s.open), opening_value: f2(-s.open * it.cost), inward_qty: q(s.in), inward_value: f2(-s.inV), outward_qty: q(s.out), outward_value: f2(s.outV), closing_qty: q(left), closing_value: f2(-left * it.cost), rate: `${f2(it.cost)}/${it.unit}`, snapshot_date: span.to_date });
  }
  for (const e of ['vouchers', 'ledgers', 'stock_items', 'sales_orders']) {
    put('sync_state', { entity_type: e, last_committed_alter_id: guid, temp_alter_id: guid, last_successful_sync_at: stamp });
    put('sync_coverage', { entity_type: e, ...span, status: 'success', record_count: count });
  }
  db.prepare("INSERT INTO sync_runs (company_name, sync_type, status, started_at, finished_at) VALUES (?, 'demo', 'success', ?, ?)").run(firm.name, stamp, stamp);
  db.exec('COMMIT'); db.pragma('wal_checkpoint(TRUNCATE)');
  const sum = r2([...ledgers.values()].reduce((a, x) => a + x.bal - x.opening, 0));
  const low = [...stock.values()].filter((s) => s.open + s.in - s.out < 0).length;
  db.close(); console.log(`${firm.name}: ${shops.length} shops, ${ITEMS.length} items, ${count} vouchers; debits minus credits ${sum}; items below zero ${low}`);
}
for (const f of FIRMS) build(f);

fs.writeFileSync(path.join(ROOT, 'settings.json'), JSON.stringify({ dataPath: BOOKS, nativePhoneApiEnabled: true }, null, 2));
process.env.AVATAR_DATA_ROOT = ROOT;
fs.writeFileSync(path.join(ROOT, 'no-secrets.json'), '{}');
Object.assign(process.env, { AVATAR_WHATSAPP_SECRETS_FILE: path.join(ROOT, 'no-secrets.json'), AVATAR_UNDER_TEST: '1' });
await import('./lock.mjs');
await import('../server/lib/metaDb.mjs');
const Iam = await import('../server/lib/iamStore.mjs');
Iam.db();
// The default demo sells its own brand. A demo with your own names starts like a new company, with nothing set.
if (!NAMES.length && !process.env.AVATAR_DEMO_BRAND) {
  const saved = (await import('../server/lib/companyProfile.mjs')).saveProfile({ brand: { mode: 'match', name: 'Avatar', words: ['avatar'], groups: ['avatar'] } });
  if (!saved.ok) throw new Error(saved.error);
}
(await import('../server/lib/orchestrator.mjs')).setSetting('setupWizardCompleted', 'true');
const firms = FIRMS.map((f) => f.name);
for (const u of [
  { name: 'Ravi', username: 'ravi', role: 'Salesman', firmAccess: [firms[0]], linkedLedgerGroup: 'Ravi' },
  { name: 'Demo Accountant', username: 'accounts', role: 'Accountant', firmAccess: firms },
  { name: 'Demo Dispatch', username: 'dispatch', role: 'Dispatcher', firmAccess: firms },
]) if (!Iam.getUserByUsername(u.username)) { const r = Iam.createUser({ ...u, password: 'demo12345', author: 'demo' }); if (!r.ok) console.log(u.username, r.error); }

// A price list for the same items, so the price pages are not empty. Its price is with GST, and a shop pays 39% less.
const PriceBook = await import('../server/lib/priceBook/store.mjs');
if (!PriceBook.productCount()) {
  // Only the own brand is on the list: Service cost counts a listed item as own.
  const OWN = ITEMS.filter((i) => i.brand === OWN_BRAND);
  const { ids } = PriceBook.addProducts(OWN.map((i) => ({ sheet: i.series, code: i.name.slice(0, 5), name: i.name.slice(6), unit: i.unit, rlp: Math.ceil((i.rate * 1.18) / 0.61), source: 'demo' })), { by: 'demo' });
  for (const firm of firms) OWN.forEach((i, n) => PriceBook.setLink({ firm, tallyName: i.name, productId: ids[n] }, { by: 'demo' }));
}

// A little service-centre work, so those pages are not empty.
const Service = await import('../server/lib/customerOperationsStore.mjs');
const must = (r) => { if (!r?.ok) throw new Error(r?.error || 'Demo service row failed'); return r; };
const { SERVICE_COMMON_FIRM } = await import('../server/lib/serviceFirm.mjs'); // all service work is kept under this one name
if (!Service.listComplaints(SERVICE_COMMON_FIRM).rows.length) {
  const firm = SERVICE_COMMON_FIRM, author = 'demo';
  const centres = [['Jaipur Care Centre', 'Jaipur', ['Jaipur', 'Tonk', 'Dausa', 'Alwar']], ['Kota Repair Point', 'Kota', ['Kota', 'Bundi']], ['Ajmer Service Desk', 'Ajmer', ['Ajmer', 'Nagaur', 'Bhilwara']]]
    .map(([ledgerName, city, areaCoverage], i) => must(Service.createServiceCentre({ firm, ledgerName, ledgerKey: `demo-centre-${i}`, city, areaCoverage, phone: `900001000${i}`, author })).id);
  const techs = ['Imran', 'Suresh', 'Kavita'].map((name, i) => must(Service.createTechnician({ firm, name, serviceCentreId: centres[i], phone: `900002000${i}`, author })).id);
  const spares = [['Geyser heating element', 210], ['Fan capacitor 2.5 mfd', 24], ['LED driver 15W', 58]].map(([itemName, unitValue]) => must(Service.upsertSpare({ firm, itemName, unitValue, minLevel: 10, author })).id);
  // Products the centres repair, each with the spare it needs, spares in the godown, and a first parcel to every centre.
  for (const [itemName, category, spare] of [['32001 Ceiling Fan Breeze 1200mm Brown', 'Ceiling Fans', 1], ['33002 Storage Geyser 15 Litre', 'Geysers', 0], ['31003 LED Batten 20W 4 Feet', 'LED Lights', 2], ['32003 Wall Fan Swift 400mm', 'Wall Fans', 1]]) {
    const productId = must(Service.upsertServiceProduct({ firm, itemCode: itemName.toLowerCase(), itemName, category, warrantyMonths: 24, author })).id;
    must(Service.linkServiceProductSpare({ firm, productId, spareId: spares[spare], author }));
    for (const serviceCentreId of centres) must(Service.addServiceCentreProduct({ firm, serviceCentreId, itemName, itemCode: itemName.toLowerCase(), author }));
  }
  spares.forEach((spareId, i) => {
    must(Service.adjustWarehouseStock({ firm, spareId, quantityDelta: 60 + i * 20, reason: 'Opening stock', author }));
    for (const serviceCentreId of centres) must(Service.dispatchWarehouseStock({ firm, spareId, serviceCentreId, quantity: 4 + i, note: 'First parcel', author }));
  });
  must(Service.createSpareRequest({ firm, serviceCentreId: centres[1], spareId: spares[0], quantity: 5, note: 'Winter stock', idempotencyKey: 'demo-request-1', author }));
  const jobs = [
    ['Storage Geyser 15 Litre', 'Water is not getting hot', 0, ['Assigned', 'Technician Assigned', 'Visit scheduled']], ['Ceiling Fan Breeze 1200mm Brown', 'Fan runs slowly and hums', 0, ['Technician Assigned', 'In progress']],
    ['Instant Geyser 3 Litre', 'Light is on but no heating', 1, ['Assigned']], ['Panel Light 15W Round', 'Flickers after ten minutes', 2, ['Technician Assigned', 'In progress', 'Spare Required']],
    ['Wall Fan Swift 400mm', 'Swing has stopped', 1, []], ['Storage Geyser 15 Litre', 'Leaking from the bottom', 2, []], ['Exhaust Fan 250mm', 'Does not start', 0, ['Assigned']], ['LED Batten 20W 4 Feet', 'Half of the light is dark', 1, []],
    ['Ceiling Fan Breeze 1200mm Brown', 'No speed on two and three', 0, ['Assigned', 'Technician Assigned', 'In progress', 'Finished']], ['Storage Geyser 15 Litre', 'Element burnt', 1, ['Assigned', 'Technician Assigned', 'In progress', 'Finished']],
    ['Wall Fan Swift 400mm', 'Makes noise', 2, ['Assigned', 'Technician Assigned', 'In progress', 'Escalated']], ['Panel Light 15W Round', 'Shop returned the light itself', 1, ['Cancelled']],
  ];
  jobs.forEach(([productName, issueText, c, steps], i) => {
    const id = must(Service.createComplaint({ firm, company: NAMES.length ? undefined : 'alphademo2', customerName: ['Neha', 'Vikram', 'Sana', 'Rohit', 'Anita', 'Deepa', 'Karan', 'Irfan', 'Meera', 'Tarun', 'Pooja', 'Naveen'][i], phone: `90000300${String(i).padStart(2, '0')}`, city: centres.length && ['Jaipur', 'Kota', 'Ajmer'][c], address: `House ${10 + i}, Station Road`, productName, issueText, priority: i % 4 === 0 ? 'High' : 'Normal', warrantyStatus: 'In warranty', serviceCentreId: centres[c], author })).id;
    for (const status of steps) {
      if (status === 'Technician Assigned') must(Service.assignComplaintTechnician({ firm, complaintId: id, technicianId: techs[c], author }));
      else if (status === 'Finished') must(Service.completeComplaint({ firm, complaintId: id, happyCode: Service.complaintCode({ firm, complaintId: id, author, action: 'demo' }).happyCode, idempotencyKey: `demo-done-${id}`, spares: [{ spareId: spares[c === 1 ? 0 : 1], quantity: 1 }], note: 'Spare changed and tested', author }));
      else must(Service.transitionComplaint({ firm, complaintId: id, status, scheduledAt: status === 'Visit scheduled' ? new Date(Date.now() + 26 * 3600000).toISOString() : undefined, note: ['Escalated', 'Cancelled'].includes(status) ? 'Demo step' : undefined, author }));
    }
  });
}

// One service centre's own login for the service app (/s).
{
  const centre = Service.listServiceCentres(SERVICE_COMMON_FIRM).rows.find((c) => c.city === 'Jaipur');
  if (centre && !Iam.getUserByUsername('centre')) {
    const { createServiceLogin } = await import('../server/lib/serviceLogins.mjs');
    const r = createServiceLogin({ name: 'Demo Centre', login: 'centre', password: 'Repair-desk-45', role: 'SERVICE_CENTRE', centreId: centre.id, author: 'demo' });
    if (!r.ok) console.log('centre', r.error);
  }
}

// One shop's own login for the retailer app (/r).
{
  const Portal = await import('../server/lib/retailerPortal.mjs');
  const book = new Database(path.join(BOOKS, firms[0], 'avatar-sync.db'), { readonly: true });
  const shop = book.prepare("SELECT ledger_name FROM ledgers WHERE parent_group LIKE '%Ravi (%' ORDER BY ledger_name LIMIT 1").get()?.ledger_name; book.close();
  const r = Portal.createAccount({ login: 'shop', password: 'Front-counter-27', firm: firms[0], ledgerName: shop, createdBy: 'demo', findLedger: (firm, name) => name });
  if (!r.ok) console.log('shop login', r.error);
}

// Replacement cases and parcels at different steps, so those pages are not empty.
const RepCompany = await import('../server/lib/replacementCompany.mjs');
if (!Service.listReplacementCases(SERVICE_COMMON_FIRM).rows.length) {
  const firm = SERVICE_COMMON_FIRM, author = 'demo';
  const book = new Database(path.join(BOOKS, firms[0], 'avatar-sync.db'), { readonly: true });
  const names = book.prepare("SELECT ledger_name FROM ledgers WHERE parent_group LIKE '%Ravi (%' ORDER BY ledger_name LIMIT 10").all().map((r) => r.ledger_name); book.close();
  const goods = ['32001 Ceiling Fan Breeze 1200mm Brown', '33002 Storage Geyser 15 Litre', '31003 LED Batten 20W 4 Feet', '42001 Dry Iron 1000W', '32003 Wall Fan Swift 400mm'];
  const steps = [[], [], ['Verification'], ['Under review'], ['Verification', 'Approved'], ['Verification', 'Approved'], ['Verification', 'Rejected'], ['Verification', 'Approved', 'Dispatched'], ['Verification', 'Approved', 'Dispatched', 'Received'], ['Verification', 'Approved', 'Dispatched', 'Received', 'Closed']];
  const parcels = [['WITH_PICKUP', []], ['AT_RETAILER', ['At retailer']], ['AT_OFFICE', ['At office']], ['AT_TRANSPORT', ['At transport']]];
  names.forEach((shop, i) => {
    const item = goods[i % goods.length], quantity = 1 + (i % 3);
    const id = must(Service.createReplacementCase({ firm, customerName: shop, retailerLedgerName: shop, requestedItemName: item, quantity, requestedQuantity: quantity, reason: 'Stopped working within the warranty', author })).id;
    RepCompany.setCaseCompany(id, firms[0]);
    for (const status of steps[i]) must(Service.transitionReplacementCase({ firm, replacementId: id, status, note: status === 'Dispatched' ? 'Sent from the shop counter' : 'Demo step', author }));
    if (!parcels[i]) return;
    const [holdingLocation, moves] = parcels[i];
    const bundle = must(Service.createReplacementBundle({ firm, replacementId: id, code: String(4101 + i), partyName: shop, phone: `900004000${i}`, holdingLocation, pickedByName: 'Ravi', items: [{ itemName: item, quantity }], author })).id;
    RepCompany.setBundleCompany(bundle, firms[0]);
    for (const status of moves) must(Service.moveReplacementBundle({ firm, bundleId: bundle, status, holdingLocation, author }));
  });
}
console.log('Demo is ready. Sign in as admin / admin123, or ravi, accounts, dispatch / demo12345. Shop app (/r): shop / Front-counter-27. Service app (/s): centre / Repair-desk-45.');
process.exit(0);
