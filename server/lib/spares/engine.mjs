import { firmTag, mentionsOwnBrand, mentionsOtherBrand } from '../companyProfileCore.mjs';

export const DEFAULTS = Object.freeze({ centreLeadDays: 7, centreCycleDays: 30, backLeadDays: 7, backCycleDays: 30, z: 1.65 });
const DAY = 864e5;
const MONTH = 30.4375;
const ms = (s) => Date.UTC(+String(s).slice(0, 4), +String(s).slice(4, 6) - 1, +String(s).slice(6, 8));
export const daysAgo = (asOf, d) => Math.round((ms(asOf) - ms(d)) / DAY);
export const monthIdx = (asOf, d) => Math.floor(daysAgo(asOf, d) / MONTH); 
export const num = (s) => { const v = parseFloat(String(s ?? '').replace(/,/g, '')); return Number.isFinite(v) ? v : 0; };
const sum = (a) => a.reduce((x, y) => x + y, 0);
const r1 = (x) => Math.round(x * 10) / 10;
const dmy = (d) => (d ? `${d.slice(6, 8)}-${d.slice(4, 6)}-${d.slice(0, 4)}` : '');
export { firmTag };

export function family(n) {
  const s = String(n || '').toLowerCase();
  if (/gas geyser|generator box|relay|ring sensor|ignition|cpu/.test(s)) return 'Gas geyser';
  if (/induction|om-?50t|infrared|infra |pcm/.test(s)) return 'Induction';
  if (/geyser|element|thermost|thermal cut|zolta|tank|assembly/.test(s)) return 'Geyser';
  if (/madhani/.test(s)) return 'Madhani';
  if (/g-?coil|hot plate/.test(s)) return 'Hot plate';
  if (/mix|mg |m g |\bmg\b|cupp?ling|coupling|jar/.test(s)) return 'Mixer grinder';
  if (/vento|ventilat|fresh air|trans air|exhaust/.test(s)) return 'Fresh-air / exhaust fan';
  if (/wall fan|a\/p|a \\ p|all purpose|tpw|table fan|pedestal/.test(s)) return 'Wall / table / AP fan';
  if (/yuva/.test(s)) return 'Ceiling fan (Yuva)';
  if (/vaayu|rapido|stator|capa?s?citor|capasitor|bearing|bering|ceiling|c\.fan|fan motor/.test(s)) return 'Ceiling fan';
  if (/heater|haylogen|halogen/.test(s)) return 'Heater';
  if (/farrata/.test(s)) return 'Farrata fan';
  if (/\bled\b|bulb|light|choke|panel|batten/.test(s)) return 'Lighting';
  return 'Product not named';
}
export function part(n) {
  const s = String(n || '').toLowerCase();
  const cap = s.match(/(\d\.\d+)\s*mfd/);
  if (/capa?s?citor|capasitor/.test(s)) return `Capacitor ${cap ? `${cap[1]} MFD` : ''}`.trim();
  if (/bearing|bering/.test(s)) return 'Bearing';
  if (/cupp?ling|coupling/.test(s)) return 'Coupling';
  if (/stator|strator/.test(s)) return /600mm/.test(s) ? 'Stator 600mm' : 'Stator';
  if (/display/.test(s) && !/control/.test(s)) return 'Display';
  if (/pcb|pcm|control/.test(s)) return 'PCB';
  if (/glass/.test(s)) return 'Glass';
  if (/plate/.test(s)) return /g-?coil/.test(s) ? 'G-coil plate' : 'Plate';
  if (/thermal cut/.test(s)) return 'Thermal cut-out';
  if (/thermost/.test(s)) return 'Thermostat';
  if (/element/.test(s)) return 'Element';
  if (/tank/.test(s)) return 'Tank';
  if (/generator box/.test(s)) return 'Generator box';
  if (/relay/.test(s)) return 'Relay';
  if (/ring sensor/.test(s)) return 'Ring sensor';
  if (/cpu|ignition|circuit/.test(s)) return 'Circuit / CPU';
  if (/motor box/.test(s)) return 'Motor box';
  if (/fan/.test(s) && /induction/.test(s)) return 'Fan';
  if (/mot+e?or|moter/.test(s)) return 'Motor';
  if (/g-?coil/.test(s)) return 'G-coil';
  if (/lead wire/.test(s)) return 'Lead wire';
  if (/body|back/.test(s)) return 'Body';
  if (/rotary|switch/.test(s)) return 'Switch';
  if (/jar/.test(s)) return 'Jar';
  if (/starter/.test(s)) return 'Starter';
  if (/assembly/.test(s)) return 'Assembly';
  return String(n || '').replace(/\{closed\}/i, '').replace(/avatar|parts?|spare/gi, '').replace(/^[\s\d-]+/, '').replace(/\s+/g, ' ').trim().slice(0, 40) || String(n || '');
}
export const spareKey = (n) => `${family(n)} – ${part(n)}`;
const famKey = (f) => (f.startsWith('Ceiling fan') ? 'Ceiling fan' : f);
export const looksSpare = (n) => /avatar parts?|\bspare|stator|capa?s?citor|bering|bearing|cupp?ling|coupling|\bpcb\b|pcm|thermost|thermal cut|element|moter|motor|g-?coil|generator box|ring sensor|relay|lead wire|glass parts|induction fan|back body|zolta/i.test(n) && !/cable|\bled\b|floodlight|bulb/i.test(n);

export function isAvatarBrand(name, item, { unknownIs = false } = {}) {
  const n = String(name || '');
  if (mentionsOwnBrand(n)) return true;
  if (mentionsOtherBrand(n)) return false;
  if (item) return !!item.spare || !!item.avatar || mentionsOwnBrand(item.brand);
  return unknownIs;
}
export const BRAND_RULE = 'avatar-only-1218';

export const isOut = (t) => (/^SALES/i.test(t || '') && !/order/i.test(t || '')) || /Delivery Challan|Repalcement of/i.test(t || '');
export const isBack = (t) => /DIS\/ ?REPLACEMENT|CN\/|Credit Note/i.test(t || '');
export const isBuy = (t) => /^Purchase/i.test(t || '') && !/CN\//i.test(t || '');

export function rates(m) {
  const r3 = sum(m.slice(0, 3)) / 3, r6 = sum(m.slice(0, 6)) / 6, r12 = sum(m) / 12;
  const perMonth = 0.5 * r3 + 0.3 * r6 + 0.2 * r12;
  const sd = Math.sqrt(sum(m.map((x) => (x - r12) ** 2)) / 11);
  return { r3, r6, r12, perMonth, sd, monthsUsed: m.filter((x) => x > 0).length };
}
export function levels(m, { lead, cycle, onHand = 0, z = DEFAULTS.z }) {
  const R = rates(m);
  const leadUse = (R.perMonth * lead) / MONTH;
  const cushion = Math.min(z * R.sd * Math.sqrt(lead / MONTH), 2 * Math.max(leadUse, (R.r12 * lead) / MONTH));
  const regular = R.monthsUsed >= 2;
  const keep = regular ? Math.max(1, Math.ceil((R.perMonth * (lead + cycle)) / MONTH + cushion - 1e-9)) : 0;
  const need = regular ? Math.max(0, Math.ceil(keep - Math.max(0, onHand) - 1e-9)) : 0;
  return { ...R, cushion, keep, need, regular };
}
export function spikeOf(m) {
  const before = sum(m.slice(1)) / 11;
  return m[0] >= 3 && m[0] >= 2 * Math.max(before, 0.5);
}

const blank = () => ({ m: new Array(12).fill(0), out12: 0, val12: 0, back12: 0, billed: 0, free: 0, sent45: 0, bought12: 0, toCentres12: 0, lastOut: '', names: new Set() });

export function complaintFamily(f) {
  const map = { 'Storage geyser (6L+)': 'Geyser', 'Exhaust & fresh-air fan': 'Fresh-air / exhaust fan', 'Table/wall/pedestal fan': 'Wall / table / AP fan', 'Mixer grinder': 'Mixer grinder', 'Gas geyser': 'Gas geyser', Induction: 'Induction', 'Ceiling fan': 'Ceiling fan' };
  if (map[f]) return map[f];
  const g = family(`${f || ''} `);
  if (g !== 'Product not named') return famKey(g);
  const s = String(f || '').toLowerCase();
  if (/gas/.test(s)) return 'Gas geyser';
  if (/geyser/.test(s)) return 'Geyser';
  if (/fan/.test(s)) return 'Ceiling fan';
  return 'Other';
}

export function buildModel(input, settingsIn = {}) {
  const S = { ...DEFAULTS, ...(settingsIn || {}) };
  const leadOf = (cid) => Number(S.centreLead?.[cid]) || S.centreLeadDays;
  const asOf = input.asOf;
  const inWindow = (d) => { const a = daysAgo(asOf, d); return a >= 0 && a < 365; };
  const items = input.items || {};
  const isSam = (n) => isAvatarBrand(n, items[n]);
  const isSpare = (n) => !!items[n]?.spare || looksSpare(n);
  const rateOf = (n, r) => num(items[n]?.rate) || Math.abs(num(r)) || 0;

  const centres = (input.centres || []).map((c) => ({ ...c, ledgers: [...new Set((c.ledgers || []).filter(Boolean))] }));
  const byLedger = new Map();
  for (const c of centres) for (const l of c.ledgers) byLedger.set(`${c.firmTag}|${l}`, c);

  const cRows = new Map(); 
  const cBack = new Map(); 
  for (const l of input.centreLines || []) {
    const c = byLedger.get(`${l.tag}|${l.ledger}`); if (!c || !inWindow(l.date) || !isSam(l.item)) continue;
    const q = Math.abs(num(l.qty)); if (!q) continue;
    const rate = rateOf(l.item, l.rate);
    if (isSpare(l.item)) {
      const k = spareKey(l.item);
      const map = cRows.get(c.id) || new Map(); cRows.set(c.id, map);
      const r = map.get(k) || blank(); map.set(k, r); r.names.add(l.item);
      if (isOut(l.type)) {
        r.m[monthIdx(asOf, l.date)] += q; r.out12 += q; r.val12 += q * rate;
        if (/^SALES/i.test(l.type)) r.billed += q; else r.free += q;
        if (l.date > r.lastOut) r.lastOut = l.date;
        if (daysAgo(asOf, l.date) < 45) r.sent45 += q;
      } else if (isBack(l.type)) r.back12 += q;
    } else if (isBack(l.type)) {
      const map = cBack.get(c.id) || new Map(); cBack.set(c.id, map);
      const p = map.get(l.item) || { name: l.item, units: 0, value: 0 }; p.units += q; p.value += q * rate; map.set(l.item, p);
    }
  }

  const comp = new Map(); 
  for (const x of input.complaints || []) {
    if (!x.date || !inWindow(x.date)) continue;
    const map = comp.get(x.centreId) || new Map(); comp.set(x.centreId, map);
    const fam = complaintFamily(x.family);
    const r = map.get(fam) || { m: new Array(12).fill(0), total12: 0, installs: 0, replaced: 0, repaired: 0, parts: {} }; map.set(fam, r);
    const n = Number(x.units) || 1;
    r.m[monthIdx(asOf, x.date)] += n; r.total12 += n;
    if (/install/i.test(x.outcome || '')) r.installs += n;
    if (/replac/i.test(x.outcome || '')) r.replaced += n;
    if (/repair/i.test(x.outcome || '')) r.repaired += n;
    if (x.part) r.parts[x.part] = (r.parts[x.part] || 0) + n;
  }
  const jobsSeries = (cr) => { const share = cr.total12 ? (cr.total12 - cr.installs) / cr.total12 : 1; return cr.m.map((x) => x * share); };
  const netSent = new Map(), netJobs = new Map(), netRate = new Map();
  for (const [cid, map] of cRows) for (const [k, r] of map) { netSent.set(k, (netSent.get(k) || 0) + r.out12); if (r.out12) netRate.set(k, Math.max(netRate.get(k) || 0, r.val12 / r.out12)); }
  for (const [, map] of comp) for (const [fam, cr] of map) netJobs.set(fam, (netJobs.get(fam) || 0) + cr.total12 - cr.installs);
  const netRatio = new Map();
  for (const [k, s] of netSent) { const j = netJobs.get(famKey(k.split(' – ')[0])); if (j > 0 && s > 0) netRatio.set(k, s / j); }

  const appCount = new Map();
  const appCounts = (input.appCounts || []).filter((a) => isAvatarBrand(`${a.spare || ''} ${a.category || ''}`, items[a.spare], { unknownIs: true }));
  for (const a of appCounts) { const k = `${a.centreId}|${spareKey(`${a.spare} ${a.category || ''}`)}`; const o = appCount.get(k) || { qty: 0, value: 0, at: a.updatedAt || '' }; o.qty += Number(a.qty) || 0; o.value += (Number(a.qty) || 0) * (Number(a.unitValue) || 0); if ((a.updatedAt || '') > o.at) o.at = a.updatedAt; appCount.set(k, o); }

  const scopes = [];
  for (const c of centres) {
    const lead = leadOf(c.id), cycle = S.centreCycleDays;
    const map = cRows.get(c.id) || new Map();
    const cmap = comp.get(c.id) || new Map();
    for (const [k, ratio] of netRatio) { const cr = cmap.get(famKey(k.split(' – ')[0])); if (cr && !map.has(k) && ratio * rates(jobsSeries(cr)).perMonth >= 0.25) map.set(k, blank()); }
    const rows = [];
    for (const [k, r] of map) {
      const pace = rates(r.m).perMonth;
      const onHand = Math.max(0, r.sent45 - pace * 1.5);
      const cr = cmap.get(famKey(k.split(' – ')[0]));
      const ratio = netRatio.get(k) || 0;
      const jobsM = cr ? jobsSeries(cr).map((x) => x * ratio) : new Array(12).fill(0);
      const a = levels(r.m, { lead, cycle, onHand, z: S.z });
      const b = levels(jobsM, { lead, cycle, onHand, z: S.z });
      const useB = b.keep > a.keep;
      const L = useB ? { ...b, regular: true } : a;
      const rate = r.out12 ? r.val12 / r.out12 : netRate.get(k) || 0;
      const ac = appCount.get(`${c.id}|${k}`);
      rows.push({
        key: k, family: k.split(' – ')[0], part: k.split(' – ')[1], names: [...r.names].slice(0, 4),
        m3: sum(r.m.slice(0, 3)), m6: sum(r.m.slice(0, 6)), m12: r.out12, billed: r.billed, free: r.free, back12: r.back12,
        perMonth: r1(a.perMonth), perMonthJobs: r1(b.perMonth), basis: useB ? 'complaints' : 'sent', monthsUsed: a.monthsUsed,
        onHand: r1(onHand), appCount: ac ? ac.qty : null, appCountAt: ac ? ac.at : null,
        keep: L.keep, need: L.need, rate: Math.round(rate), needValue: Math.round(L.need * rate), keepValue: Math.round(L.keep * rate),
        last: dmy(r.lastOut), lastYmd: r.lastOut, last30: r.m[0], spike: spikeOf(r.m), regular: L.regular, monthly: [...r.m].reverse(),
      });
    }
    rows.sort((x, y) => y.need - x.need || Math.max(y.perMonth, y.perMonthJobs) - Math.max(x.perMonth, x.perMonthJobs) || y.m12 - x.m12);
    const complaints = [...cmap].map(([fam, cr]) => {
      const spares12 = rows.filter((x) => famKey(x.family) === fam).reduce((s, x) => s + x.m12, 0);
      const jobs = cr.total12 - cr.installs;
      return { family: fam, total12: cr.total12, m3: sum(cr.m.slice(0, 3)), perMonth: r1(rates(cr.m).perMonth), installs: cr.installs, replaced: cr.replaced, repaired: cr.repaired, parts: Object.entries(cr.parts).map(([p, n]) => `${p} ${n}`).join(', '), spares12, sparesPerJob: jobs > 0 ? r1(spares12 / jobs) : null, monthly: [...cr.m].reverse() };
    }).sort((x, y) => y.total12 - x.total12);
    const back = [...(cBack.get(c.id) || new Map()).values()].map((p) => ({ ...p, value: Math.round(p.value) })).sort((x, y) => y.value - x.value);
    let appValue = 0, appIdle = 0;
    for (const a of appCounts.filter((x) => x.centreId === c.id && x.qty > 0)) {
      const v = a.qty * (Number(a.unitValue) || 0); appValue += v;
      const r = map.get(spareKey(`${a.spare} ${a.category || ''}`)); if (!r || sum(r.m.slice(0, 6)) === 0) appIdle += v;
    }
    scopes.push({
      id: `c${c.id}`, kind: 'centre', centreId: c.id, name: c.name, city: c.city || '', firm: c.firmTag, ledgers: c.ledgers, leadDays: lead, cycleDays: cycle,
      rows, complaints, defectiveBack: back,
      totals: {
        sent12: sum(rows.map((x) => x.m12)), sentValue12: Math.round(sum(rows.map((x) => x.m12 * x.rate))), billed12: sum(rows.map((x) => x.billed)), free12: sum(rows.map((x) => x.free)), back12: sum(rows.map((x) => x.back12)),
        complaints12: sum(complaints.map((x) => x.total12)), complaints3: sum(complaints.map((x) => x.m3)),
        kinds: rows.filter((x) => x.regular).length, keepValue: sum(rows.map((x) => x.keepValue)), need: sum(rows.map((x) => x.need)), needValue: sum(rows.map((x) => x.needValue)), needKinds: rows.filter((x) => x.need > 0).length, spikes: rows.filter((x) => x.spike).length,
        appValue: Math.round(appValue), appIdleValue: Math.round(appIdle), lastSent: rows.reduce((m, x) => (x.lastYmd > m ? x.lastYmd : m), ''),
      },
    });
  }

  const bRows = new Map(); 
  const getB = (tag, k) => { const m = bRows.get(tag) || new Map(); bRows.set(tag, m); const r = m.get(k) || { ...blank(), stock: 0, minus: 0, stockValue: 0 }; m.set(k, r); return r; };
  for (const l of input.spareLines || []) {
    if (!inWindow(l.date) || !isSam(l.item)) continue;
    const q = Math.abs(num(l.qty)); if (!q) continue;
    const r = getB(l.tag, spareKey(l.item)); r.names.add(l.item);
    if (isOut(l.type)) { r.m[monthIdx(asOf, l.date)] += q; r.out12 += q; r.val12 += q * rateOf(l.item, l.rate); if (l.date > r.lastOut) r.lastOut = l.date; }
    else if (isBack(l.type)) r.back12 += q;
    else if (isBuy(l.type)) r.bought12 += q;
  }
  for (const c of centres) for (const [k, r] of cRows.get(c.id) || []) if (r.out12) getB(c.firmTag, k).toCentres12 += r.out12;
  for (const s of input.stock || []) {
    const q = num(s.qty); if (!q || !isSam(s.item)) continue;
    const r = getB(s.tag, spareKey(s.item)); r.names.add(s.item);
    if (q < 0) r.minus += q; else { r.stock += q; r.stockValue += q * (num(s.rate) || rateOf(s.item, 0)); }
  }
  for (const [tag, map] of bRows) {
    const rows = [];
    for (const [k, r] of map) {
      const L = levels(r.m, { lead: S.backLeadDays, cycle: S.backCycleDays, onHand: r.stock, z: S.z });
      const rate = r.stock ? r.stockValue / r.stock : r.out12 ? r.val12 / r.out12 : 0;
      const flag = r.stock > 0 && sum(r.m.slice(0, 6)) === 0 ? (r.out12 === 0 ? 'dead' : 'slow') : r.stock > 0 && L.perMonth > 0 && r.stock / L.perMonth > 12 ? 'over12' : '';
      rows.push({
        key: k, family: k.split(' – ')[0], part: k.split(' – ')[1], names: [...r.names].slice(0, 4),
        m3: sum(r.m.slice(0, 3)), m6: sum(r.m.slice(0, 6)), m12: r.out12, toCentres12: r.toCentres12, back12: r.back12, bought12: r.bought12,
        perMonth: r1(L.perMonth), monthsUsed: L.monthsUsed, onHand: r.stock, minus: r.minus, stockValue: Math.round(r.stockValue), monthsCover: L.perMonth > 0 ? r1(r.stock / L.perMonth) : null,
        keep: L.keep, need: L.need, rate: Math.round(rate), needValue: Math.round(L.need * rate), keepValue: Math.round(L.keep * rate), extraValue: Math.round(Math.max(0, r.stock - L.keep) * rate),
        last: dmy(r.lastOut), lastYmd: r.lastOut, last30: r.m[0], spike: spikeOf(r.m), flag, regular: L.regular, monthly: [...r.m].reverse(),
      });
    }
    rows.sort((x, y) => y.need - x.need || y.perMonth - x.perMonth || y.stockValue - x.stockValue);
    scopes.push({
      id: `b-${tag}`, kind: 'backend', name: `Back office – ${tag}`, firm: tag, leadDays: S.backLeadDays, cycleDays: S.backCycleDays, rows,
      totals: {
        out12: sum(rows.map((x) => x.m12)), stockValue: sum(rows.map((x) => x.stockValue)), deadValue: sum(rows.filter((x) => x.flag === 'dead').map((x) => x.stockValue)),
        slowValue: sum(rows.filter((x) => x.flag === 'slow' || x.flag === 'over12').map((x) => x.stockValue)), extraValue: sum(rows.map((x) => x.extraValue)),
        need: sum(rows.map((x) => x.need)), needValue: sum(rows.map((x) => x.needValue)), needKinds: rows.filter((x) => x.need > 0).length, minusKinds: rows.filter((x) => x.minus < 0).length, spikes: rows.filter((x) => x.spike).length,
      },
    });
  }

  const rep = new Map();
  for (const l of input.replLines || []) {
    if (!inWindow(l.date)) continue;
    const q = Math.abs(num(l.qty)); if (!q) continue;
    const key = `${l.tag}|${l.item}`;
    const r = rep.get(key) || { tag: l.tag, product: l.item, m: new Array(12).fill(0), units: 0, value: 0, last: '' };
    r.m[monthIdx(asOf, l.date)] += q; r.units += q; r.value += Math.abs(num(l.value)) || q * rateOf(l.item, 0); if (l.date > r.last) r.last = l.date; rep.set(key, r);
  }
  const replacements = [...rep.values()].map((r) => {
    const L = levels(r.m, { lead: S.backLeadDays, cycle: S.backCycleDays, onHand: 0, z: S.z });
    return { tag: r.tag, product: r.product, brand: items[r.product]?.brand || '', avatar: isSam(r.product), family: complaintFamily(r.product), m3: Math.round(sum(r.m.slice(0, 3))), m6: Math.round(sum(r.m.slice(0, 6))), m12: Math.round(r.units), perMonth: r1(L.perMonth), keepAside: L.keep, value12: Math.round(r.value), rate: r.units ? Math.round(r.value / r.units) : 0, last: dmy(r.last), spike: spikeOf(r.m), monthly: [...r.m].reverse().map((x) => Math.round(x)) };
  }).sort((a, b) => b.value12 - a.value12);

  const months = Array.from({ length: 12 }, (_, i) => new Date(ms(asOf) - (11 - i) * MONTH * DAY).toISOString().slice(0, 7));
  return { ok: true, asOf, months, brandRule: BRAND_RULE, settings: { centreLeadDays: S.centreLeadDays, centreCycleDays: S.centreCycleDays, backLeadDays: S.backLeadDays, backCycleDays: S.backCycleDays, centreLead: S.centreLead || {} }, scopes, replacements };
}

export function alertKeys(model) {
  const out = [];
  for (const s of model.scopes || []) {
    for (const r of s.rows) {
      if (r.names?.length && r.names.every((n) => !isAvatarBrand(n, null, { unknownIs: true }))) continue;
      if (r.need > 0) out.push({ scope: s.id, name: s.name, key: `low:${r.key}`, row: r });
      if (r.spike) out.push({ scope: s.id, name: s.name, key: `spike:${r.key}`, row: r });
    }
  }
  return out;
}
