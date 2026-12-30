import { isRealDate } from '../realDate.mjs';

export const GROUPS = [
  { key: 'lighting', label: 'Lighting' },
  { key: 'switches', label: 'Switches' },
  { key: 'wire_pipe', label: 'Wire & Pipe' },
  { key: 'appliances', label: 'Appliances' },
  { key: 'signature', label: 'Premium range' },
];
export const GROUP_KEYS = GROUPS.map((g) => g.key);
/** The names this company gave its groups on Meet settings. The keys never change, so old meets keep their group. */
let ownNames = {};
export const useGroupNames = (names) => { ownNames = names || {}; };
export const groupLabel = (k) => ownNames[k] || GROUPS.find((g) => g.key === k)?.label || k;
export const groupList = () => GROUPS.map((g) => ({ key: g.key, label: groupLabel(g.key) }));
export const REGION_NAMES = {
  AN: 'Andaman and Nicobar', AP: 'Andhra Pradesh', AR: 'Arunachal Pradesh', AS: 'Assam', BR: 'Bihar', CH: 'Chandigarh', CG: 'Chhattisgarh',
  DN: 'Dadra, Nagar Haveli, Daman and Diu', DL: 'Delhi', GA: 'Goa', GJ: 'Gujarat', HR: 'Haryana', HP: 'Himachal Pradesh', JK: 'Jammu and Kashmir',
  JH: 'Jharkhand', KA: 'Karnataka', KL: 'Kerala', LA: 'Ladakh', LD: 'Lakshadweep', MP: 'Madhya Pradesh', MH: 'Maharashtra', MN: 'Manipur',
  ML: 'Meghalaya', MZ: 'Mizoram', NL: 'Nagaland', OD: 'Odisha', PY: 'Puducherry', PB: 'Punjab', RJ: 'Rajasthan', SK: 'Sikkim', TN: 'Tamil Nadu',
  TS: 'Telangana', TR: 'Tripura', UP: 'Uttar Pradesh', UK: 'Uttarakhand', WB: 'West Bengal',
};
export const REGIONS = Object.keys(REGION_NAMES);

export const SITE_STAGES = {
  early: 'Foundation / walls',
  conduit: 'Pipes and wiring going in',
  finishing: 'Plaster / finishing',
  fittings: 'Ready for fittings',
};
export const VISIT_OUTCOMES = {
  pending: 'Not visited yet',
  interested: 'Visited - interested',
  met: 'Visited - just looking',
  not_interested: 'Visited - not interested',
  not_met: 'Could not visit / no one there',
};
export const CALL_OUTCOMES = {
  new: 'Not called yet',
  no_answer: 'No answer',
  call_back: 'Call back later',
  interested: 'Interested',
  converted: 'Took products',
  not_interested: 'Not interested',
  wrong_number: 'Wrong number',
};
export const CLOSED_CALLS = new Set(['not_interested', 'wrong_number']);
export const EARNERS = { staff: 'Meet staff who registered the site', electrician: 'The electrician who gave the site', caller: 'Office caller who marked the sale' };

export const DEFAULT_SETTINGS = {
  commissionPerGroup: 250,
  earner: 'staff',
  meetsPerMonthTarget: 50,
  meetCost: 1500,
  minElectricians: 11,
  maxElectricians: 15,
  maxVisitDays: 2,
  defaultVisitDays: 1,
  followUpDays: 2,
  viewerUrls: {
    lighting: 'https://www.example.com/products/lighting/',
    switches: 'https://www.example.com/products/switches/',
    wire_pipe: 'https://www.example.com/products/wires-pipes/',
    appliances: 'https://www.example.com/products/fans-appliances/',
    signature: 'https://www.example.com/products/',
  },
};
const DROPPED_SETTINGS = ['campaignTarget', 'campaignCounts'];

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const isDateStr = isRealDate;
export const isDate = isRealDate;
export const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
export function addDays(ymd, n) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
export function monthRange(month) {
  if (!isMonth(month)) throw err('Month must be YYYY-MM.');
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

const clampInt = (v, lo, hi, dflt) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
const goodUrl = (u) => /^https?:\/\/[^\s]+$/i.test(String(u || '').trim());
const rupees = (v, label, max = 1000000) => {
  const n = Number(v);
  if (v === '' || v == null || !Number.isFinite(n) || n < 0 || n > max) throw err(`${label} must be rupees, 0 to ${max.toLocaleString('en-IN')}.`);
  return Math.round(n * 100) / 100;
};
export function cleanSettings(input = {}, base = DEFAULT_SETTINGS) {
  const s = { ...DEFAULT_SETTINGS, ...base, viewerUrls: { ...DEFAULT_SETTINGS.viewerUrls, ...(base.viewerUrls || {}) } };
  for (const k of DROPPED_SETTINGS) delete s[k];
  if (input.commissionPerGroup !== undefined) s.commissionPerGroup = rupees(input.commissionPerGroup, 'Commission per group', 100000);
  if (input.earner !== undefined) {
    if (!EARNERS[input.earner]) throw err('Who earns the commission: staff, electrician or caller.');
    s.earner = input.earner;
  }
  if (input.meetsPerMonthTarget !== undefined) s.meetsPerMonthTarget = clampInt(input.meetsPerMonthTarget, 0, 1000, s.meetsPerMonthTarget);
  if (input.meetCost !== undefined) s.meetCost = rupees(input.meetCost, 'Money for one meet', 100000);
  if (input.minElectricians !== undefined) s.minElectricians = clampInt(input.minElectricians, 0, 500, s.minElectricians);
  if (input.maxElectricians !== undefined) s.maxElectricians = clampInt(input.maxElectricians, 1, 500, s.maxElectricians);
  if (s.maxElectricians < s.minElectricians) throw err('Most electricians a meet must not be below the fewest.');
  if (input.maxVisitDays !== undefined) s.maxVisitDays = clampInt(input.maxVisitDays, 0, 2, s.maxVisitDays);
  if (input.defaultVisitDays !== undefined) s.defaultVisitDays = clampInt(input.defaultVisitDays, 0, 2, s.defaultVisitDays);
  s.defaultVisitDays = Math.min(s.defaultVisitDays, s.maxVisitDays);
  if (input.followUpDays !== undefined) s.followUpDays = clampInt(input.followUpDays, 0, 60, s.followUpDays);
  s.groupNames = { ...(base.groupNames || {}) };
  if (input.groupNames && typeof input.groupNames === 'object') {
    for (const k of GROUP_KEYS) {
      if (input.groupNames[k] === undefined) continue;
      const name = String(input.groupNames[k] || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (name) s.groupNames[k] = name; else delete s.groupNames[k];
    }
    const shown = GROUP_KEYS.map((k) => (s.groupNames[k] || GROUPS.find((g) => g.key === k).label).toLowerCase());
    if (new Set(shown).size < shown.length) throw err('Two groups cannot have the same name.');
  }
  if (input.viewerUrls && typeof input.viewerUrls === 'object') {
    for (const k of GROUP_KEYS) {
      if (input.viewerUrls[k] === undefined) continue;
      const u = String(input.viewerUrls[k] || '').trim();
      if (u && !goodUrl(u)) throw err(`The ${groupLabel(k)} link must start with http:// or https://.`);
      s.viewerUrls[k] = u || DEFAULT_SETTINGS.viewerUrls[k];
    }
  }
  return s;
}

export function normPhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}
export function cleanGroups(list, { required = false } = {}) {
  const arr = Array.isArray(list) ? list : String(list || '').split(',');
  const out = [];
  for (const g of arr) { const k = String(g || '').trim(); if (GROUP_KEYS.includes(k) && !out.includes(k)) out.push(k); }
  if (required && !out.length) throw err('Tick at least one product group.');
  return GROUP_KEYS.filter((k) => out.includes(k)); 
}
const text = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const yes = (v) => v === true || v === 1 || v === '1' || v === 'true' || v === 'yes' || v === 'on';
export function cleanElectrician(body = {}) {
  const phone = normPhone(body.phone);
  if (!phone) throw err('Phone must be a 10-digit mobile number.');
  const name = text(body.name, 80);
  if (!name) throw err('Write the electrician\'s name.');
  return {
    phone, name,
    town: text(body.town, 60),
    appDownloaded: yes(body.appDownloaded),
    note: text(body.note, 300),
    clientId: text(body.clientId, 64) || null,
  };
}
export function cleanSite(body = {}) {
  const siteName = text(body.siteName ?? body.name, 100);
  if (!siteName) throw err('Write the site or the site owner\'s name.');
  let ownerPhone = null;
  if (String(body.ownerPhone || '').trim()) {
    ownerPhone = normPhone(body.ownerPhone);
    if (!ownerPhone) throw err(`${siteName}: the owner's phone must be a 10-digit mobile number (or leave it blank).`);
  }
  const stage = SITE_STAGES[body.stage] ? body.stage : null;
  return {
    siteName, ownerPhone,
    address: text(body.address ?? body.area, 160),
    town: text(body.town, 60),
    stage,
    groups: cleanGroups(body.groups),
    note: text(body.note, 300),
    clientId: text(body.clientId, 80) || null,
  };
}
export function cleanRegistration(body = {}) {
  const electrician = cleanElectrician(body);
  let rawSites = Array.isArray(body.siteList) ? body.siteList : Array.isArray(body.sites) ? body.sites : null;
  if (!rawSites) {
    const groups = cleanGroups(body.groups);
    rawSites = (groups.length || text(body.area)) ? [{ siteName: text(body.area) ? `Site at ${text(body.area, 80)}` : `${electrician.name}'s site`, address: body.area, town: body.town, groups }] : [];
  }
  const sites = [];
  rawSites.forEach((s, i) => {
    if (!s || (!text(s.siteName ?? s.name) && !text(s.address) && !cleanGroups(s.groups).length && !text(s.ownerPhone))) return; 
    const c = cleanSite(s);
    if (!c.clientId && electrician.clientId) c.clientId = `${electrician.clientId}#${i}`;
    sites.push(c);
  });
  if (sites.length > 50) throw err('At most 50 sites in one go.');
  return { electrician, sites };
}
/** Letters, vowel signs and numbers of any language, so Hindi site names stay different from each other. */
const plainKey = (v) => String(v || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
/** Empty when the name has no letters or numbers: such a site is never called a duplicate. */
export const siteKey = (s) => { const name = plainKey(s.siteName); return name ? `${name}|${plainKey(s.town)}` : ''; };

export const spanOf = (p) => ({ from: p.meetDate, to: addDays(p.meetDate, Number(p.visitDays) || 0) });
export function cleanPlan(body = {}, settings = DEFAULT_SETTINGS) {
  const city = text(body.city, 60);
  if (!city) throw err('Write the city of the meet.');
  if (!isDateStr(body.meetDate)) throw err('Pick the meet date.');
  const visitDays = body.visitDays === undefined || body.visitDays === '' ? settings.defaultVisitDays : Number(body.visitDays);
  if (!Number.isInteger(visitDays) || visitDays < 0) throw err('Visit days must be 0, 1 or 2.');
  if (visitDays > settings.maxVisitDays) throw err(`At most ${settings.maxVisitDays} visit day${settings.maxVisitDays === 1 ? '' : 's'} after the meet, then the next city.`);
  const spend = body.spend === undefined || body.spend === null || body.spend === '' ? settings.meetCost : rupees(body.spend, 'Money spent on the meet', 100000);
  return { city, district: text(body.district, 60), venue: text(body.venue, 120), meetDate: body.meetDate, visitDays, spend, note: text(body.note, 300) };
}
export function planClash(plan, others = []) {
  const a = spanOf(plan);
  for (const o of others) {
    if (o.id && plan.id && Number(o.id) === Number(plan.id)) continue;
    if (o.status === 'cancelled') continue;
    const b = spanOf(o);
    if (a.from <= b.to && b.from <= a.to) return o;
  }
  return null;
}
export const isDone = (p) => p.status === 'done' || (p.attended || 0) > 0 || (p.siteCount || 0) > 0;
export const belowMin = (p, settings = DEFAULT_SETTINGS) => p.status !== 'cancelled' && isDone(p) && (p.attended || 0) < settings.minElectricians;
export const spendOf = (p, settings = DEFAULT_SETTINGS) => (p.status === 'cancelled' || !isDone(p) ? 0 : (p.spend == null ? settings.meetCost : Number(p.spend) || 0));
export function planVsDone(plans = [], staff = [], settings = DEFAULT_SETTINGS) {
  const live = plans.filter((p) => p.status !== 'cancelled');
  const active = staff.filter((s) => s.kind === 'meet' && s.active);
  const perPerson = active.length ? Math.round((settings.meetsPerMonthTarget / active.length) * 10) / 10 : 0;
  const people = active.map((s) => {
    const mine = live.filter((p) => p.staffId === s.id);
    const held = mine.filter(isDone);
    return {
      staffId: s.id, name: s.name, group: s.grp, planned: mine.length, done: held.length, target: perPerson,
      electricians: held.reduce((t, p) => t + (p.attended || 0), 0), sites: held.reduce((t, p) => t + (p.siteCount || 0), 0),
      spend: held.reduce((t, p) => t + spendOf(p, settings), 0), belowMin: held.filter((p) => belowMin(p, settings)).length,
    };
  });
  return { target: settings.meetsPerMonthTarget, planned: live.length, done: live.filter(isDone).length, belowMin: live.filter((p) => belowMin(p, settings)).length, people };
}

export function interestScore(site, today) {
  const age = Math.max(0, daysBetween(String(site.registeredAt).slice(0, 10), today));
  let s = 0;
  s += (site.groups?.length || 0) * 2;
  if (site.visitStatus === 'interested') s += 6;
  else if (site.visitStatus === 'met') s += 2;
  else if (site.visitStatus === 'not_interested') s -= 6;
  if (site.callStatus === 'interested') s += 5;
  if (site.stage === 'conduit') s += 3; 
  else if (site.stage === 'fittings' || site.stage === 'finishing') s += 2;
  if (site.ownerPhone) s += 1;
  s += Math.max(0, 10 - age); 
  return s;
}
export function queueBucket(site, today) {
  if (CLOSED_CALLS.has(site.callStatus)) return 'closed';
  if (site.followUp && site.followUp < today) return 'overdue';
  if (site.followUp && site.followUp === today) return 'today';
  if (site.callStatus === 'new') return 'new';
  if (site.callStatus === 'converted' && !site.followUp) return 'done';
  if (!site.followUp) return 'today'; 
  return 'later';
}
const BUCKET_ORDER = { overdue: 0, today: 1, new: 2, later: 3, done: 4, closed: 5 };
export function sortQueue(sites = [], today) {
  return sites
    .map((l) => ({ ...l, bucket: queueBucket(l, today), score: interestScore(l, today) }))
    .sort((a, b) => BUCKET_ORDER[a.bucket] - BUCKET_ORDER[b.bucket]
      || (a.bucket === 'overdue' || a.bucket === 'later' ? String(a.followUp).localeCompare(String(b.followUp)) : 0)
      || b.score - a.score
      || String(b.registeredAt).localeCompare(String(a.registeredAt)));
}
export function nextFollowUp(outcome, today, settings = DEFAULT_SETTINGS, picked) {
  if (picked) { if (!isDateStr(picked)) throw err('Follow-up must be a date.'); return picked; }
  if (CLOSED_CALLS.has(outcome) || outcome === 'converted') return null;
  if (outcome === 'no_answer') return addDays(today, 1);
  return addDays(today, settings.followUpDays);
}

export const saleCommission = (sale) => (sale.groups?.length || 0) * (Number(sale.perGroup) || 0);
export function earnerOf(sale, site, settings = DEFAULT_SETTINGS) {
  if (settings.earner === 'electrician') return { kind: 'electrician', key: `e:${site.electricianId}`, name: site.electricianName || '(unknown)', phone: site.electricianPhone || '' };
  if (settings.earner === 'caller') return { kind: 'caller', key: `c:${sale.markedBy || '?'}`, name: sale.markedBy || '(unknown)' };
  return { kind: 'staff', key: `s:${site.staffId}`, name: site.staffName || '(unknown)' };
}
export function statement(sales = [], sitesById = new Map(), settings = DEFAULT_SETTINGS) {
  const rows = [];
  const byEarner = new Map();
  const bySite = new Map();
  for (const s of sales) {
    const site = sitesById.get(s.siteId);
    if (!site || site.meetStatus === 'cancelled') continue; // the same rule as the dashboard
    const who = earnerOf(s, site, settings);
    const amount = saleCommission(s);
    rows.push({
      date: s.saleDate, earner: who.name, earnerKind: who.kind, site: site.siteName, siteTown: site.town, address: site.address,
      electrician: site.electricianName, phone: site.electricianPhone, groups: s.groups.map(groupLabel).join(', '), groupCount: s.groups.length,
      perGroup: s.perGroup, amount, note: s.note || '', markedBy: s.markedBy || '', registeredBy: site.staffName || '', meet: site.meetCity || '',
    });
    const e = byEarner.get(who.key) || { earner: who.name, kind: who.kind, phone: who.phone || '', sites: new Set(), groups: 0, amount: 0 };
    e.sites.add(site.id); e.groups += s.groups.length; e.amount += amount;
    byEarner.set(who.key, e);
    const t = bySite.get(site.id) || { siteId: site.id, site: site.siteName, town: site.town, electrician: site.electricianName, phone: site.electricianPhone, earner: who.name, groupKeys: new Set(), groups: 0, amount: 0, registeredBy: site.staffName || '' };
    for (const g of s.groups) t.groupKeys.add(g);
    t.groups += s.groups.length; t.amount += amount;
    bySite.set(site.id, t);
  }
  rows.sort((a, b) => a.earner.localeCompare(b.earner) || a.date.localeCompare(b.date));
  const earners = [...byEarner.values()].map((e) => ({ ...e, sites: e.sites.size })).sort((a, b) => b.amount - a.amount || a.earner.localeCompare(b.earner));
  const sites = [...bySite.values()].map(({ groupKeys, ...t }) => ({ ...t, groupNames: GROUP_KEYS.filter((g) => groupKeys.has(g)).map(groupLabel).join(', ') }))
    .sort((a, b) => b.amount - a.amount || String(a.site).localeCompare(String(b.site)));
  const total = earners.reduce((t, e) => t + e.amount, 0);
  return { rows, earners, bySite: sites, total, groups: earners.reduce((t, e) => t + e.groups, 0), sites: sites.length };
}
export function statementWorkbook(month, st) {
  return [
    {
      name: 'By earner', title: `Electrician meet commission - ${month}`,
      columns: [{ key: 'earner', header: 'EARNER' }, { key: 'kind', header: 'TYPE' }, { key: 'phone', header: 'PHONE' }, { key: 'sites', header: 'SITES' }, { key: 'groups', header: 'GROUPS TAKEN' }, { key: 'amount', header: 'COMMISSION (Rs)' }],
      rows: [...st.earners, { earner: 'TOTAL', kind: '', phone: '', sites: st.sites, groups: st.groups, amount: st.total }],
    },
    {
      name: 'By site', title: `Every site that took products - ${month}`,
      columns: [
        { key: 'site', header: 'SITE' }, { key: 'town', header: 'TOWN' }, { key: 'electrician', header: 'ELECTRICIAN' }, { key: 'phone', header: 'ELECTRICIAN PHONE' },
        { key: 'groupNames', header: 'GROUPS TAKEN' }, { key: 'groups', header: 'NO. OF GROUPS' }, { key: 'amount', header: 'COMMISSION (Rs)' },
        { key: 'earner', header: 'EARNER' }, { key: 'registeredBy', header: 'REGISTERED BY' },
      ],
      rows: [...st.bySite, { site: 'TOTAL', town: '', electrician: '', phone: '', groupNames: '', groups: st.groups, amount: st.total, earner: '', registeredBy: '' }],
    },
    {
      name: 'Detail', title: `Every sale marked by the office - ${month}`,
      columns: [
        { key: 'date', header: 'DATE' }, { key: 'earner', header: 'EARNER' }, { key: 'site', header: 'SITE' }, { key: 'siteTown', header: 'TOWN' },
        { key: 'electrician', header: 'ELECTRICIAN' }, { key: 'phone', header: 'PHONE' }, { key: 'groups', header: 'GROUPS' }, { key: 'groupCount', header: 'NO. OF GROUPS' },
        { key: 'perGroup', header: 'RS PER GROUP' }, { key: 'amount', header: 'COMMISSION (Rs)' }, { key: 'note', header: 'NOTE' },
        { key: 'meet', header: 'MEET' }, { key: 'registeredBy', header: 'REGISTERED BY' }, { key: 'markedBy', header: 'MARKED BY' },
      ],
      rows: st.rows,
    },
  ];
}

const per = (a, b) => (b > 0 ? Math.round((a / b) * 10) / 10 : null);
const money = (a, b) => (b > 0 ? Math.round(a / b) : null);
export function withRatios(r) {
  return {
    ...r,
    electriciansPerMeet: per(r.electricians, r.meetsDone),
    sitesPerMeet: per(r.sites, r.meetsDone),
    costPerElectrician: money(r.spend, r.electricians),
    costPerSite: money(r.spend, r.sites),
    costPerConverted: money(r.spend, r.converted),
  };
}
export function dashboard({ plans = [], sites: allSites = [], sales = [], staff = [], settings = DEFAULT_SETTINGS }) {
  // One rule for a cancelled meet: its electricians, sites, calls and sales do not count.
  // (A meet with a sale cannot be cancelled any more; this is for meets cancelled before that rule.)
  const sites = allSites.filter((l) => l.meetStatus !== 'cancelled');
  sales = sales.filter((s) => (s.site || allSites.find((l) => l.id === s.siteId))?.meetStatus !== 'cancelled');
  const staffName = new Map(staff.map((s) => [s.id, s.name]));
  const blank = () => ({ meetsPlanned: 0, meetsDone: 0, belowMin: 0, spend: 0, electricians: 0, appDownloads: 0, sites: 0, visited: 0, called: 0, converted: 0, groups: 0, commission: 0 });
  const tables = { person: new Map(), city: new Map(), month: new Map() };
  const bump = (table, key, label, field, n = 1) => {
    if (!key) return;
    const m = tables[table];
    const r = m.get(key) || { key, label, ...blank() };
    r[field] += n; m.set(key, r);
  };
  const keys = (staffId, city, ymd) => [
    ['person', String(staffId || '-'), staffName.get(staffId) || '(not set)'],
    ['city', String(city || '-').toUpperCase(), String(city || '(no town)').toUpperCase()],
    ['month', String(ymd || '').slice(0, 7), String(ymd || '').slice(0, 7)],
  ];
  const totals = blank();
  const all = (staffId, city, ymd, field, n = 1) => { for (const [t, k, l] of keys(staffId, city, ymd)) bump(t, k, l, field, n); totals[field] += n; };
  for (const p of plans) {
    if (p.status === 'cancelled') continue;
    all(p.staffId, p.city, p.meetDate, 'meetsPlanned');
    if (!isDone(p)) continue;
    all(p.staffId, p.city, p.meetDate, 'meetsDone');
    all(p.staffId, p.city, p.meetDate, 'spend', spendOf(p, settings));
    all(p.staffId, p.city, p.meetDate, 'electricians', p.attended || 0);
    all(p.staffId, p.city, p.meetDate, 'appDownloads', p.downloads || 0);
    if (belowMin(p, settings)) all(p.staffId, p.city, p.meetDate, 'belowMin');
  }
  const siteById = new Map();
  for (const l of sites) {
    siteById.set(l.id, l);
    const ymd = String(l.registeredAt).slice(0, 10);
    const city = l.meetCity || l.town;
    all(l.staffId, city, ymd, 'sites');
    if (l.visitStatus && l.visitStatus !== 'pending') all(l.staffId, city, ymd, 'visited');
    if (l.callCount > 0) all(l.staffId, city, ymd, 'called');
  }
  const converted = new Set();
  for (const s of sales) {
    const l = s.site || siteById.get(s.siteId);
    if (!l) continue;
    const city = l.meetCity || l.town;
    all(l.staffId, city, s.saleDate, 'groups', s.groups.length);
    all(l.staffId, city, s.saleDate, 'commission', saleCommission(s));
    const ck = `${l.id}|${s.saleDate.slice(0, 7)}`;
    if (!converted.has(ck)) { converted.add(ck); all(l.staffId, city, s.saleDate, 'converted'); }
  }
  const byGroup = GROUP_KEYS.map((g) => ({ key: g, label: groupLabel(g), interested: sites.filter((l) => l.groups?.includes(g)).length, taken: sales.filter((s) => s.groups.includes(g)).length }));
  const list = (t) => [...tables[t].values()].map(withRatios).sort((a, b) => (t === 'month' ? b.key.localeCompare(a.key) : b.sites - a.sites || b.meetsPlanned - a.meetsPlanned || a.label.localeCompare(b.label)));
  const low = plans.filter((p) => belowMin(p, settings)).map((p) => ({ id: p.id, city: p.city, meetDate: p.meetDate, staffName: staffName.get(p.staffId) || '', attended: p.attended || 0 }));
  return { totals: withRatios(totals), byPerson: list('person'), byCity: list('city'), byMonth: list('month'), byGroup, lowMeets: low, settings };
}
