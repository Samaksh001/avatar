import { Worker } from 'node:worker_threads';
import * as Store from './store.mjs';
import { buildModel, alertKeys, firmTag, complaintFamily, BRAND_RULE } from './engine.mjs';
import { listCompanies } from '../warehouseRuntime.mjs';
import { succession } from '../companySuccession.mjs';
import { isTestingCompany } from '../companyFamily.mjs';
import * as Iam from '../iamDirectory.mjs';
import { todayIndiaYmd } from '../util.mjs';
import { firmKeys } from '../companyProfileCore.mjs';
import { companyKey as centreCompanyKey } from '../centreVisits.mjs';

const DAY = 864e5;
const ymdAdd = (ymd, n) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)) + n * DAY).toISOString().slice(0, 10).replace(/-/g, '');
const istHour = (t = Date.now()) => new Date(t + 5.5 * 3600e3).getUTCHours();
const inr = (n) => `Rs ${Math.round(n || 0).toLocaleString('en-IN')}`;
const by = (req) => req.user?.name || 'admin';
const send = (fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) { if (!e?.status || e.status >= 500) console.error(e); res.status(e?.status && e.status < 600 ? e.status : 500).json({ ok: false, error: String(e?.message || e) }); }
};
const gate = (req, res, next) => {
  if (!req.user) return res.status(401).json({ ok: false, error: 'Please sign in again.' });
  if (req.user.role !== 'Admin') return res.status(403).json({ ok: false, error: 'Only the owner can open Spares for now.' });
  next();
};

/** Which firm a service centre belongs to: its Tally book, else the company set on it, else the first firm. */
const centreTag = (c) => {
  const keys = firmKeys();
  const book = firmTag(c.tally_firm || '');
  if (book && (!keys.length || keys.includes(book))) return book;
  const id = centreCompanyKey(c.company || '');
  const set = id === 'alphademo2' ? 'Alpha' : id === 'betademo2' ? 'BETA' : id;
  return set && (!keys.length || keys.includes(set)) ? set : keys[0] || 'Alpha';
};

export function planBooks(companies, succ, today = todayIndiaYmd()) {
  const real = companies
    .filter((c) => !isTestingCompany(c.name) && !String(c.dbPath || '').startsWith('durable-object'))
    .map((c) => ({ name: c.name, dbPath: c.dbPath, mtime: c.mtime || 0, tag: firmTag(c.name), first: succ.get(c.name)?.first || '', last: succ.get(c.name)?.last || '' }))
    .filter((c) => c.first && c.tag);
  const out = [];
  for (const tag of [...new Set(real.map((c) => c.tag))].sort()) {
    const list = real.filter((c) => c.tag === tag).sort((a, b) => a.first.localeCompare(b.first));
    list.forEach((c, i) => out.push({ ...c, to: list[i + 1]?.first || '99999999', current: i === list.length - 1 }));
  }
  const lastOfCurrent = out.filter((b) => b.current).map((b) => b.last).sort().pop() || today;
  const asOf = lastOfCurrent < today ? lastOfCurrent : today;
  const from = ymdAdd(asOf, -400);
  return { asOf, books: out.filter((b) => b.to > from).map((b) => ({ ...b, from })) };
}

function runWorker(books, linkedLedgers, { timeoutMs = 15 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./collectWorker.mjs', import.meta.url), { workerData: { books, linkedLedgers } });
    const timer = setTimeout(() => { w.terminate(); reject(new Error('Reading the books took too long.')); }, timeoutMs);
    w.once('message', (m) => { clearTimeout(timer); resolve(m); });
    w.once('error', (e) => { clearTimeout(timer); reject(e); });
    w.once('exit', (code) => { clearTimeout(timer); if (code !== 0) reject(new Error(`spares reader stopped with code ${code}`)); });
  });
}

export function engineInput(asOf, reads, service, cfg) {
  const alias = cfg.ledgerAlias || {};
  const centres = service.centres.map((c) => {
    const tag = centreTag(c);
    const main = c.tally_ledger || c.ledger_name;
    const extra = Object.entries(alias).filter(([, to]) => to === main).map(([from]) => from);
    const place = String(c.city || '').trim();
    return { id: c.id, name: `${c.ledger_name}${c.tally_ledger ? ` – ${c.tally_ledger}` : ''}`, city: place ? place[0].toUpperCase() + place.slice(1) : '', firmTag: tag, ledgers: [main, ...extra] };
  });
  const covered = new Set(centres.flatMap((c) => c.ledgers.map((l) => `${c.firmTag}|${l}`)));
  const centreLines = reads.flatMap((r) => r.centreLines || []);
  const withLines = new Set(centreLines.map((l) => `${l.tag}|${l.ledger}`));
  for (const r of reads) for (const l of r.centreLedgers || []) {
    const k = `${l.tag}|${l.ledger}`;
    if (!covered.has(k) && withLines.has(k)) { covered.add(k); centres.push({ id: `L-${l.tag}-${l.ledger}`.slice(0, 60), name: `${l.ledger} (not linked to a service centre)`, city: '', firmTag: l.tag, ledgers: [l.ledger] }); }
  }
  const p5 = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '').slice(0, 5);
  const centreOfName = (name) => { const k = p5(name); return k ? service.centres.find((c) => p5(c.city) === k || p5(c.ledger_name) === k) : null; };
  const complaints = [];
  const regEnd = new Map();
  for (const h of service.history) {
    const c = centreOfName(h.centre); if (!c || !/^\d{8}$/.test(String(h.date))) continue;
    complaints.push({ centreId: c.id, date: String(h.date), family: h.family, units: h.units, outcome: h.outcome, part: h.part });
    if (String(h.date) > (regEnd.get(c.id) || '')) regEnd.set(c.id, String(h.date));
  }
  for (const a of service.app) { if (String(a.date) <= (regEnd.get(a.cid) || '')) continue; complaints.push({ centreId: a.cid, date: String(a.date), family: complaintFamily(a.product || ''), units: a.n }); }
  const items = {};
  for (const r of [...reads].sort((a, b) => Number(!!a.current) - Number(!!b.current))) for (const [n, v] of Object.entries(r.items || {})) items[n] = { ...items[n], ...v, rate: v.rate || items[n]?.rate || 0, avatar: !!(items[n]?.avatar || items[n]?.spare || v.avatar || v.spare) };
  return {
    asOf, centres, centreLines, complaints, items,
    spareLines: reads.flatMap((r) => r.spareLines || []),
    replLines: reads.flatMap((r) => r.replLines || []),
    stock: reads.flatMap((r) => r.stock || []),
    appCounts: service.counts.map((x) => ({ centreId: x.cid, spare: x.spare, category: x.category, qty: x.qty, unitValue: x.unit_value, updatedAt: x.updated_at })),
  };
}

const planSettings = (cfg) => ({ centreLead: cfg.centreLead || {}, ...(cfg.centreCycleDays ? { centreCycleDays: cfg.centreCycleDays } : {}), ...(cfg.backLeadDays ? { backLeadDays: cfg.backLeadDays } : {}), ...(cfg.backCycleDays ? { backCycleDays: cfg.backCycleDays } : {}) });

let building = null;
let lastError = null;
export function buildNow() {
  if (building) return building;
  building = (async () => {
    const t0 = Date.now();
    const { companies } = listCompanies();
    const { asOf, books } = planBooks(companies || [], succession());
    if (!books.length) throw new Error('No Tally books are synced on this server.');
    const cfg = Store.settings();
    const service = Store.serviceData();
    const linkedLedgers = Object.fromEntries(books.map((b) => [b.tag, Object.keys(cfg.ledgerAlias || {})]));
    for (const c of service.centres) if (c.tally_ledger) linkedLedgers[centreTag(c)]?.push(c.tally_ledger);
    const reads = [], toRead = [];
    for (const b of books) {
      const c = b.current ? null : Store.bookCache(b.name);
      if (c && c.mtime === b.mtime && c.from <= b.from && c.to === b.to) reads.push({ ...c.data, cached: true, current: false });
      else toRead.push(b);
    }
    if (toRead.length) {
      const got = await runWorker(toRead.map(({ name, dbPath, tag, from, to, current }) => ({ name, dbPath, tag, from, to, current })), linkedLedgers);
      for (const g of got) {
        if (g.error) throw new Error(`${g.book}: ${g.error}`);
        const b = toRead.find((x) => x.name === g.book);
        if (b && !b.current) Store.saveBookCache(b.name, { mtime: b.mtime, from: b.from, to: b.to, data: g });
        reads.push({ ...g, current: !!b?.current });
      }
    }
    const input = engineInput(asOf, reads, service, cfg);
    const model = buildModel(input, planSettings(cfg));
    model.books = books.map((b) => ({ name: b.name, tag: b.tag, from: b.from, to: b.to === '99999999' ? null : b.to, current: b.current, cached: !!reads.find((r) => r.book === b.name)?.cached }));
    model.replVouchers = reads.reduce((m, r) => { m[r.tag] = (m[r.tag] || 0) + (r.replVouchers || 0); return m; }, {});
    const id = Store.saveSnapshot({ asOf, tookMs: Date.now() - t0, model, raw: input });
    lastError = null;
    return { ok: true, id, tookMs: Date.now() - t0 };
  })().catch((e) => { lastError = { at: new Date().toISOString(), message: String(e?.message || e) }; console.error('spares build', e?.message || e); throw e; })
    .finally(() => { building = null; });
  return building;
}

export function replan() {
  const snap = Store.latestSnapshot({ withRaw: true });
  if (!snap?.raw) return { ok: true, replanned: false };
  const model = buildModel(snap.raw, planSettings(Store.settings()));
  model.books = snap.model.books; model.replVouchers = snap.model.replVouchers;
  Store.replaceModel(snap.id, model);
  return { ok: true, replanned: true };
}

export function runAlerts({ day = todayIndiaYmd(), force = false } = {}) {
  if (!force && Store.alertRunDone(day)) return { ok: true, skipped: 'done today' };
  const snap = Store.latestSnapshot();
  if (!snap) return { ok: true, skipped: 'no plan yet' };
  const keys = alertKeys(snap.model);
  const fresh = [];
  for (const s of snap.model.scopes) {
    const mine = keys.filter((k) => k.scope === s.id);
    const newKeys = new Set(Store.rollAlerts(s.id, mine.map((k) => k.key), day));
    const low = mine.filter((k) => newKeys.has(k.key) && k.key.startsWith('low:'));
    const jump = mine.filter((k) => newKeys.has(k.key) && k.key.startsWith('spike:'));
    if (low.length || jump.length) fresh.push({ s, low, jump });
  }
  Store.markAlertRun(day);
  if (!fresh.length) return { ok: true, told: 0 };
  const place = (s) => (s.kind === 'centre' ? (s.city || s.name.split(' – ')[0]) : s.name);
  const parts = fresh.map(({ s, low, jump }) => {
    const lows = low.sort((a, b) => b.row.needValue - a.row.needValue);
    const v = lows.reduce((a, k) => a + k.row.needValue, 0);
    const list = lows.slice(0, 3).map((k) => `${k.row.key} x${k.row.need}`).join(', ');
    const more = lows.length > 3 ? ` +${lows.length - 3} more` : '';
    const jumps = jump.slice(0, 2).map((k) => `${k.row.key} used ${k.row.last30} in 30 days`).join(', ');
    return `${place(s)}: ${lows.length ? `${s.kind === 'centre' ? 'send' : 'buy'} ${list}${more} (${inr(v)})` : ''}${lows.length && jumps ? '; ' : ''}${jumps ? `use jumped: ${jumps}` : ''}`;
  });
  const needPlaces = fresh.filter((f) => f.low.length).length;
  Iam.notify({
    roleTarget: 'Admin',
    title: needPlaces ? `Spares: ${needPlaces} place${needPlaces === 1 ? '' : 's'} below the spares to keep` : 'Spares: use jumped',
    message: `${parts.slice(0, 6).join(' · ')}${parts.length > 6 ? ` · and ${parts.length - 6} more` : ''}. Open Spares for the full list.`,
    module: 'Spares', entityType: 'spares_low', entityId: `spares-${day}`, priority: 'Normal',
  });
  return { ok: true, told: fresh.length };
}

export function registerSparesRoutes(app) {
  app.get('/api/spares', gate, send(() => {
    const snap = Store.latestSnapshot();
    const since = Store.alertSince();
    return { ok: true, status: { builtAt: snap?.builtAt || null, asOf: snap?.asOf || null, tookMs: snap?.tookMs || null, building: !!building, lastError }, settings: Store.settings(), alertSince: Object.fromEntries(since), model: snap?.model || null };
  }));
  app.post('/api/spares/rebuild', gate, send(() => {
    if (building) return { ok: true, started: false, building: true };
    buildNow().then(() => runAlerts()).catch(() => {});
    return { ok: true, started: true };
  }));
  app.post('/api/spares/settings', gate, send((req) => { Store.saveSettings(req.body || {}, { by: by(req) }); return replan(); }));
}

export function startSparesJobs() {
  const tick = () => {
    try {
      const h = istHour();
      let snap = Store.latestSnapshot();
      if (snap && snap.model?.brandRule !== BRAND_RULE) { replan(); snap = Store.latestSnapshot(); }
      const old = !snap || Date.now() - Date.parse(snap.builtAt) > 20 * 3600e3;
      if (!building && old && (h >= 22 || h < 7)) buildNow().catch(() => {});
      if (h >= 10 && snap) runAlerts();
    } catch (e) { console.error('spares jobs', e?.message || e); }
  };
  if (process.env.SPARES_BUILD_ON_START === '1') setTimeout(() => buildNow().catch(() => {}), 60_000).unref?.();
  setTimeout(tick, 6 * 60_000).unref?.();
  setInterval(tick, 30 * 60_000).unref?.();
}
