import * as Store from './store.mjs';
import { readExpenseWorkbook, HEADS } from './heads.mjs';
import { analyse, placeShop, sheetFirmOf } from './engine.mjs';
import { factsCollector } from './facts.mjs';
import * as Tally from './tallyHeads.mjs';
import { serviceLines, serviceCost, costLines, lineDetail, buyHistory, yearBack, supplierReturns, recoveredOf, exportLists, booksStart } from './serviceCost.mjs';
import * as PriceBookEngine from '../priceBook/engine.mjs';
import { townResolvers, historyRows, appComplaintRows } from '../productHealthStore.mjs';
import { companyOf, mergeComplaints, matchShop, shopCore } from '../productHealth.mjs';
import { ownBrandItems, todayIndiaYmd } from '../util.mjs';
import { SERVICE_COMMON_FIRM } from '../serviceFirm.mjs';
import { askCentreToClose } from './askCentre.mjs';
import { firmChoice, firmKeys, profile, profileVersion } from '../companyProfileCore.mjs';

const by = (req) => req.user?.name || 'admin';
const send = (fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) { if (!e?.status) console.error(e); res.status(e?.status || 500).json({ ok: false, error: String(e?.message || e) }); }
};
const fileOf = (body) => {
  if (!body?.base64) throw Object.assign(new Error('Choose the expense sheet (.xlsx) first.'), { status: 400 });
  const buf = Buffer.from(String(body.base64).replace(/^data:[^,]*,/, ''), 'base64');
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw Object.assign(new Error('That is not an .xlsx file. Save it from Excel as "Excel Workbook (.xlsx)".'), { status: 400 });
  return buf;
};

const factCache = new Map();
const factsComing = new Map(); 
export async function salesFacts(from, to, { teams = Store.structure().teams, firm = null } = {}) {
  const tk = JSON.stringify(teams);
  const keyOf = (f) => `${profileVersion()}|${from}|${to}|${f || ''}|${tk}`;
  const hit = factCache.get(keyOf(firm));
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.facts;
  const k = keyOf(firm);
  if (!factsComing.has(k)) factsComing.set(k, readFacts(from, to, { teams, firm, keyOf }).finally(() => factsComing.delete(k)));
  return factsComing.get(k);
}
async function readFacts(from, to, { teams, firm, keyOf }) {
  const { used } = PriceBookEngine.booksInUse();
  const towns = await townResolvers(used);
  const firms = firmKeys(); if (firm && !firms.includes(firm)) firms.push(firm);
  const c = factsCollector({ from, to, teams, firms, firmOf: companyOf, townOf: (book, party) => towns.townOfParty(book, party) });
  const margins = await PriceBookEngine.marginsInTurns({ from, to, traded: true, onLine: c.onLine });
  let out = null; const at = Date.now();
  for (const f of c.firms) {
    const facts = c.build(f, { books: margins.books, loading: margins.loading });
    if (f === (firm || '')) out = facts;
    if (!margins.loading?.length) { factCache.delete(keyOf(f)); factCache.set(keyOf(f), { at, facts }); }
  }
  while (factCache.size > 12) factCache.delete(factCache.keys().next().value);
  return out;
}

const lastYear = (d) => String(Number(d) - 10000);
export async function tallyAnalysis({ from, to, firm = null } = {}) {
  const { used, loading } = PriceBookEngine.booksInUse();
  const until = PriceBookEngine.bookUntil(used);
  const [facts, prevFacts] = [await salesFacts(from, to, { firm }), await salesFacts(lastYear(from), lastYear(to), { firm })];
  const structure = Store.structure(); const map = Store.ledgerMap();
  const names = [...new Set([...facts.salesmen.map((x) => x.name), ...prevFacts.salesmen.map((x) => x.name),
    ...structure.seniors.map((x) => x.name), ...structure.teams.flatMap((t) => t.members)])].filter((x) => x && !/^\(/.test(x));
  const rows = Tally.readIndirect(used, until, { from, to, companyOf });
  const prevRows = Tally.readIndirect(used, until, { from: lastYear(from), to: lastYear(to), companyOf });
  const ledgers = Tally.headLedgers(rows, map, names); const prevLedgers = Tally.headLedgers(prevRows, map, names);
  const salesOf = (f) => (firm ? f.byFirm?.[firm] || 0 : f.total);
  const statement = Tally.tallyStatement({ ledgers, from, to, sales: salesOf(facts), firm });
  const prev = prevRows.length && salesOf(prevFacts) > 0 ? Tally.tallyStatement({ ledgers: prevLedgers, from: lastYear(from), to: lastYear(to), sales: salesOf(prevFacts), firm }) : null;
  const salesMonths = firm ? facts.byFirmMonth?.[firm] || {} : facts.byMonth;
  const prevSalesMonths = firm ? prevFacts.byFirmMonth?.[firm] || {} : prevFacts.byMonth;
  const months = Tally.monthly(ledgers, salesMonths, firm);
  const prevMonths = Tally.monthly(prevLedgers, prevSalesMonths, firm);
  const expenseByMonth = Object.fromEntries(months.map((m) => [m.month, m.expense]));
  const result = analyse({ statement, prev, facts, settings: Store.settings(), structure, expenseByMonth, today: todayIndiaYmd() });
  const sheet = Store.listStatements()[0] || null;
  let sheetCheck = null;
  if (sheet) {
    const sFirm = sheetFirmOf(sheet);
    const sRows = Tally.readIndirect(used, until, { from: sheet.period_from, to: sheet.as_on, companyOf });
    const sLed = Tally.headLedgers(sRows, map, names);
    sheetCheck = { firm: sFirm || 'both', ...Tally.sheetCheck(sheet, Tally.tallyStatement({ ledgers: sLed, from: sheet.period_from, to: sheet.as_on, sales: sheet.sales, firm: sFirm, withApart: true })) };
  }
  const pick = (l) => ({ key: l.key, firm: l.firm, ledger: l.ledger, group: l.group, amount: l.amount, dr: l.dr, cr: l.cr, head: l.head, salesman: l.salesman, defaultHead: l.defaultHead, edited: l.edited, months: l.months });
  const prevBy = new Map(prevLedgers.map((l) => [l.key, l.amount]));
  return {
    ok: true, source: 'tally', from, to, firm: firm || 'both', loading: [...new Set([...(loading || []), ...(facts.loading || []), ...(prevFacts.loading || [])])],
    books: used.filter((w) => !/testing/i.test(w.name)).map((w) => ({ name: w.name, firm: companyOf(w.name), until: until.get(w.name) === '99991231' ? null : until.get(w.name) })),
    facts: { from: facts.from, to: facts.to, total: facts.total, byFirm: facts.byFirm, byMonth: facts.byMonth, byFirmMonth: facts.byFirmMonth, books: facts.books, loading: facts.loading },
    prevSales: { total: prevFacts.total, byFirm: prevFacts.byFirm },
    statement: { source: 'tally', period_from: from, as_on: to, sales: statement.sales, firm: firm || 'both' },
    months, prevMonths,
    ledgers: ledgers.filter((l) => !firm || l.firm === firm).map((l) => ({ ...pick(l), prevAmount: prevBy.get(l.key) ?? null })),
    groupSummary: Object.fromEntries([...new Set(rows.map((r) => r.firm))].map((f) => [f, Tally.groupSummary(rows, f)])),
    sheetCheck, names,
    ...result,
  };
}

const prevOf = (list, s) => list.filter((x) => x.as_on < s.as_on).sort((a, b) => Math.abs(Number(a.as_on) - (Number(s.as_on) - 10000)) - Math.abs(Number(b.as_on) - (Number(s.as_on) - 10000)))[0] || null;

export function registerExpenseRoutes(app, { requirePerm }) {
  const can = requirePerm('managePricing');
  app.get('/api/expense-ratio', can, send(() => ({ ok: true, settings: Store.settings(), heads: Store.headCatalogue(), statements: Store.listStatements().map(({ lines, salesmen, ...s }) => ({ ...s, heads: lines.length, salesmenEntered: salesmen.length })) })));
  app.get('/api/expense-ratio/analysis', can, send(async (req) => {
    const list = Store.listStatements();
    const s = list.find((x) => x.id === Number(req.query.id)) || list[0];
    if (!s) return { ok: true, empty: true };
    const facts = req.query.facts === '0' ? null : await salesFacts(s.period_from, s.as_on);
    return { ok: true, statement: s, previous: prevOf(list, s), facts: facts && { from: facts.from, to: facts.to, total: facts.total, byFirm: facts.byFirm, byMonth: facts.byMonth, byFirmMonth: facts.byFirmMonth, books: facts.books, loading: facts.loading }, ...analyse({ statement: s, prev: prevOf(list, s), facts, settings: Store.settings(), structure: Store.structure() }) };
  }));
  app.post('/api/expense-ratio/import', can, send(async (req) => {
    const { sheet, statements } = await readExpenseWorkbook(fileOf(req.body));
    return { ok: true, sheet, imported: Store.importStatements(statements, { file: String(req.body.filename || ''), by: by(req), firm: String(req.body.firm || 'combined') }) };
  }));
  app.post('/api/expense-ratio/statement', can, send((req) => ({ ok: true, statement: Store.saveStatement(req.body || {}, { by: by(req) }) })));
  app.post('/api/expense-ratio/statement/:id/delete', can, send((req) => Store.deleteStatement(req.params.id)));
  app.post('/api/expense-ratio/statement/restore', can, send((req) => ({ ok: true, statement: Store.restoreStatement(req.body?.deleted, { by: by(req) }) })));
  app.post('/api/expense-ratio/line', can, send((req) => ({ ok: true, statement: Store.saveLine(req.body || {}, { by: by(req) }) })));
  app.post('/api/expense-ratio/salesmen', can, send((req) => ({ ok: true, statement: Store.saveSalesmanCosts(req.body || {}, { by: by(req) }) })));
  app.get('/api/expense-ratio/structure', can, send(() => ({ ok: true, structure: Store.structure(), defaults: Store.DEFAULT_STRUCTURE })));
  app.post('/api/expense-ratio/structure', can, send((req) => ({ ok: true, structure: Store.saveStructure(req.body || {}) })));
  app.get('/api/expense-ratio/tally', can, send(async (req) => {
    const ok = (v) => { if (!v) return null; if (!Store.realYmd(v)) throw Object.assign(new Error(`"${String(v).slice(0, 20)}" is not a real date.`), { status: 400 }); return String(v); };
    const today = todayIndiaYmd();
    const to = [ok(req.query.to) || today, today].sort()[0];
    const fyStart = `${Number(to.slice(4, 6)) >= 4 ? to.slice(0, 4) : Number(to.slice(0, 4)) - 1}0401`;
    const from = ok(req.query.from) || fyStart;
    if (from > to) throw Object.assign(new Error('From must be before To.'), { status: 400 });
    const firm = firmChoice(req.query.firm) || null;
    return tallyAnalysis({ from, to, firm });
  }));
  app.post('/api/expense-ratio/ledger', can, send((req) => ({ ok: true, map: Store.saveLedgerHead(req.body || {}) })));
  app.post('/api/expense-ratio/settings', can, send((req) => ({ ok: true, settings: Store.saveSettings(req.body || {}) })));

  const ymdOk = (v) => { if (!v) return null; if (!Store.realYmd(v)) throw Object.assign(new Error(`"${String(v).slice(0, 20)}" is not a real date.`), { status: 400 }); return String(v); };
  const datesOf = (q) => {
    const today = todayIndiaYmd();
    const to = ymdOk(q.to) && ymdOk(q.to) < today ? ymdOk(q.to) : today;
    const fyStart = `${Number(to.slice(4, 6)) >= 4 ? to.slice(0, 4) : Number(to.slice(0, 4)) - 1}0401`;
    const from = ymdOk(q.from) || fyStart;
    if (from > to) throw Object.assign(new Error('From must be before To.'), { status: 400 });
    return { from, to, today, company: firmChoice(q.company) || 'all' };
  };
  app.get('/api/service-cost', can, send(async (req) => {
    const { from, to, today, company } = datesOf(req.query);
    const d = await serviceData(from, to);
    const jobs = serviceJobs(d, from, to, company);
    const out = serviceCost(firmLines(d, company), jobs, { from, to, today, costRatioPct: d.costRatioPct, booksFrom: d.starts?.[company] || d.starts?.all || null, recovered: recoveredOf(d.returns, company), running: runningCosts(d, from, to, company), target: Store.serviceTarget(), townOf: d.townOf, salesmanOf: d.salesmanOf });
    return { ok: true, company, loading: d.loading.filter((n) => company === 'all' || companyOf(n) === company), brandItems: ownBrandItems(d.used).own, ...out };
  }));
  app.get('/api/service-cost/detail', can, send(async (req) => {
    const { from, to, company } = datesOf(req.query);
    const d = await serviceData(from, to);
    const item = req.query.item || null; const shop = req.query.shop || null;
    const history = buyHistory(d.used, d.until, { item, shop });
    return { ok: true, ...lineDetail(firmLines(d, company), { item, shop, from, to, townOf: d.townOf, history }) };
  }));
  app.get('/api/service-cost/lists', can, send(async (req) => {
    const { from, to, company } = datesOf(req.query);
    const d = await serviceData(from, to);
    return { ok: true, company, from, to, ...exportLists(firmLines(d, company), serviceJobs(d, from, to, company), { from, to, townOf: d.townOf }) };
  }));
  app.post('/api/service-cost/target', can, send((req) => ({ ok: true, target: Store.saveServiceTarget(req.body?.target) })));
  app.post('/api/service-cost/ask-close', can, send((req) => askCentreToClose({ refs: req.body?.refs, note: req.body?.note, by: by(req) })));
}

const svcCache = new Map();
const firmLines = (d, company) => (company === 'all' ? d.lines : d.lines.filter((l) => l.company === company));
async function serviceData(from, to) {
  const { used, loading } = PriceBookEngine.booksInUse();
  const sig = `${profileVersion()}|${used.map((b) => `${b.name}:${(b.items || []).length}`).join(',')}|${from}|${to}`;
  const hit = svcCache.get(sig);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit;
  const until = PriceBookEngine.bookUntil(used);
  const coster = PriceBookEngine.itemCoster(used, to);
  const lines = serviceLines(used, until, { from, to, coster });
  const returns = supplierReturns(used, until, { from, to, coster });
  const costRatioPct = costLines(lines); 
  const towns = await townResolvers(used);
  const teams = Store.structure().teams;
  const byBook = new Map(used.map((w) => [w.name, w]));
  const memo = (fn) => { const m = new Map(); return (l) => { const k = `${l.book}\u001f${l.party}`; if (!m.has(k)) m.set(k, fn(l)); return m.get(k); }; };
  const townOf = memo((l) => (l.party ? towns.townOfParty(l.book, l.party) || '' : ''));
  const salesmanOf = memo((l) => { const g = byBook.get(l.book)?.ledgerGroupOf?.(l.party); return g ? placeShop(g.path, g.salesmen, teams).name || '' : ''; });
  const firmOfShop = new Map();
  for (const l of lines) if (l.kind === 'SALES' && l.party) { const k = shopCore(l.party); const o = firmOfShop.get(k) || {}; o[l.company] = (o[l.company] || 0) + l.qty; firmOfShop.set(k, o); }
  const firmOfTown = new Map();
  for (const l of lines) if (l.kind === 'SALES') { const t = townOf(l).toLowerCase(); if (!t) continue; const o = firmOfTown.get(t) || {}; o[l.company] = (o[l.company] || 0) + l.qty; firmOfTown.set(t, o); }
  const parties = [...new Map(lines.filter((l) => l.party).map((l) => [`${l.company}|${l.party}`, l])).values()].map((l) => { const core = shopCore(l.party); return { party: l.party, company: l.company, town: townOf(l), core, tokens: new Set(core.split(' ')) }; });
  const starts = booksStart(used);
  const out = { at: Date.now(), lines, returns, costRatioPct, loading: loading || [], used, until, towns, townOf, salesmanOf, firmOfShop, firmOfTown, parties, starts };
  if (!out.loading.length) { svcCache.clear(); svcCache.set(sig, out); }
  return out;
}

function serviceJobs(d, from, to, company) {
  const merged = mergeComplaints(historyRows(SERVICE_COMMON_FIRM), appComplaintRows(SERVICE_COMMON_FIRM), { from: yearBack(from), to });
  const sales = {}; for (const l of d.lines) if (l.kind === 'SALES' && l.inPeriod) sales[l.company] = (sales[l.company] || 0) + l.amt;
  const all = Object.values(sales).reduce((a, b) => a + b, 0);
  const firmOfCentre = (centreTown) => {
    const o = centreTown ? d.firmOfTown?.get(centreTown.toLowerCase()) : null;
    if (!o) return null;
    const tot = Object.values(o).reduce((a, b) => a + b, 0);
    const [top, n] = Object.entries(o).sort((a, b) => b[1] - a[1])[0] || [];
    return tot > 0 && n / tot >= 0.6 ? top : null;
  };
  return merged.rows.map((c) => {
    const town = (c.townResolved ?? d.towns.townOfText(c.town)) || c.town || '';
    const party = c.party || (c.dealer ? matchShop(c.dealer, town, d.parties)?.party || '' : '');
    const bare = String(c.centre || '').replace(/c\/o.*$/i, ' ').replace(/service\s*cent(re|er)|\bcent(re|er)\b|\bs\.?c\.?$/gi, ' ').replace(/\s+/g, ' ').trim();
    const centre = bare ? d.towns.townOfText(bare) || bare : '';
    const f = party ? d.firmOfShop.get(shopCore(party)) : null;
    const firm = firmOfCentre(centre) || (f ? Object.entries(f).sort((a, b) => b[1] - a[1])[0][0] : null);
    const share = company === 'all' ? 1 : firm ? (firm === company ? 1 : 0) : all > 0 ? (sales[company] || 0) / all : 0;
    const units = Math.max(1, Number(c.units) || 1);
    const { feeTown, feeOutside } = profile().service;
    const rate = centre && town && centre.toLowerCase() !== town.toLowerCase() ? feeOutside : feeTown;
    const written = Number.isFinite(c.fee);
    const open = c.status === 'Pending'; // a visit costs money only when the job is done
    const fee = open ? 0 : written ? c.fee : rate * units;
    return { ...c, town, party, company: firm, share, centre, units, fee, rate: written ? null : rate };
  }).filter((c) => c.share > 0);
}

function runningCosts(d, from, to, company) {
  const keys = HEADS.filter((h) => h.service);
  const map = Store.ledgerMap();
  const read = (a, b) => Tally.headLedgers(Tally.readIndirect(d.used, d.until, { from: a, to: b, companyOf }), map, []).filter((l) => company === 'all' || l.firm === company);
  const now = read(from, to); const last = read(yearBack(from), yearBack(to));
  return {
    items: keys.map((h) => {
      const mine = now.filter((l) => l.head === h.key); const byMonth = {};
      for (const l of [...mine, ...last.filter((x) => x.head === h.key)]) for (const [m, a] of Object.entries(l.months || {})) byMonth[m] = (byMonth[m] || 0) + a;
      return { key: h.key, label: h.label, check: h.key === 'service_centre', amount: mine.reduce((s, l) => s + l.amount, 0), last: last.filter((l) => l.head === h.key).reduce((s, l) => s + l.amount, 0), ledgers: mine.map((l) => `${l.firm}: ${l.ledger}`).slice(0, 8), byMonth };
    }).filter((x) => x.amount || x.last),
  };
}
