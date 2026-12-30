import { ownBrand, ownOr } from '../../app/company';
import { exportMultiSheetXlsx, type XlsxSheet } from '../../utils/xlsxExport';
import { call, dmy, type Row } from './api';
import { monthShort } from './look';


type Col = [key: string, header: string];
const sheet = (name: string, cols: Col[], rows: Row[]): XlsxSheet => ({ name, columns: cols.map(([key, header]) => ({ key, header })), rows });
const n2 = (v: any) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);
const yes = (b: any) => (b ? 'Yes' : '');
const date = (s?: string | null) => (s && s.length === 8 ? dmy(s) : '');
const sum = (rows: Row[], key: string) => n2(rows.reduce((a, r) => a + (Number(r[key]) || 0), 0));
const rateNote = (r: Row) => (r.spare ? 'spare: a cost of its product' : r.older ? 'sold earlier' : r.replPer100 == null && (r.baseQ ?? 0) < 20 ? 'few sold' : '');

export function serviceCostSheets(d: Row, lists: Row | null, firmLabel: string): XlsxSheet[] {
  const a = d.answer || {}; const parts = a.parts || {}; const t = d.total || {}; const s = d.service || {}; const inst = d.installation || {};
  const per = d.period || {};
  const pt: Row = d.products?.total || t;
  const running: Row[] = d.running?.items || [];
  const centrePaid = running.find((x) => x.check);
  const notes: Row[] = lists?.notes || []; const jobs: Row[] = lists?.jobs || [];
  const counted = notes.filter((n) => n.counted);
  const repairs = jobs.filter((j) => j.kind === 'Repair'); const installs = jobs.filter((j) => j.kind === 'Installation');
  const out: XlsxSheet[] = [];

  out.push(sheet('Summary', [['what', 'Figure'], ['value', 'Value'], ['note', 'How it is made']], [
    { what: 'Dates', value: `${date(per.from)} to ${date(per.to)}` },
    { what: 'Firm', value: firmLabel, note: ownOr(`${ownBrand()} items only`, 'All items') },
    { what: `${ownOr(`${ownBrand()} sales`, 'Sales')}, ₹ before GST, returns not taken off`, value: n2(a.sales) },
    { what: 'Faults cost, ₹', value: n2(a.value), note: 'replacements + repair visits + freight & staff − got back' },
    { what: 'Faults cost, % of sales', value: n2(a.pct) },
    { what: 'Replacements at your cost, ₹', value: n2(parts.replacements), note: `${t.replQ ?? 0} pieces; the "Replacement notes" sheet, Counted = Yes` },
    { what: 'Replacement notes at the shop\'s price, ₹', value: n2(parts.billValue), note: 'shown apart, not in the cost' },
    { what: 'Repair visits, ₹', value: n2(parts.serviceFees), note: `${s.pieces ?? s.jobs ?? 0} pieces on ${s.jobs ?? 0} jobs; the "Jobs" sheet, Kind = Repair` },
    { what: 'Freight & staff from Tally, ₹', value: n2(parts.running), note: 'the "Tally expenses" sheet, Counted = Yes' },
    { what: 'Got back from suppliers, ₹', value: parts.recovered ? -n2(parts.recovered)! : 0, note: 'the "Got back" sheet' },
    { what: 'Installations, ₹ (not in the cost)', value: n2(inst.fees), note: `${inst.units ?? 0} pieces on ${inst.jobs ?? 0} visits; the "Jobs" sheet, Kind = Installation` },
    { what: 'Same dates last year: faults cost, ₹', value: n2(a.last?.value) },
    { what: 'Same dates last year: % of sales', value: n2(a.last?.pct) },
    { what: 'By 31 March at this pace, ₹', value: n2(a.forecast?.value), note: a.forecast ? 'the cost so far spread over the days since 1 April' : 'only when the dates start on 1 April' },
    { what: 'Your target, % of sales', value: n2(a.target) },
    { what: 'Pieces sold', value: n2(pt.soldQ), note: 'spares sold not counted' },
    { what: 'Pieces replaced', value: n2(pt.replQ) },
    { what: 'Pieces back per 100 sold', value: n2(pt.replPer100), note: Number(per.before ?? 12) > 0 ? `per month, against pieces sold per month over these dates and the ${per.before ?? 12} months before (${n2(pt.prevQ)} pieces)` : 'pieces back ÷ pieces sold in these dates × 100; the books have no earlier months' },
    { what: 'Pieces back per 100 sold, these dates alone', value: n2(pt.periodPer100), note: 'pieces back ÷ pieces sold in these dates × 100, as the Replacement ratio report counts' },
    { what: 'Tally paid the centres, ₹ (a check, not added)', value: n2(centrePaid?.amount) },
    ...(lists ? [
      { what: 'Check: the "Replacement notes" sheet adds up to, ₹', value: sum(counted, 'cost'), note: `${counted.length} lines counted, ${notes.length - counted.length} left out (they only undo a wrong bill)` },
      { what: 'Check: the "Jobs" sheet repairs add up to, ₹', value: sum(repairs, 'counted'), note: `${repairs.length} repair jobs, ${sum(repairs, 'units')} pieces` },
      { what: 'Check: the "Jobs" sheet installations add up to, ₹', value: sum(installs, 'counted'), note: `${installs.length} installation visits` },
    ] : []),
  ]));

  out.push(sheet('Month by month', [['month', 'Month'], ['part', 'Month not over'], ['sales', ownOr(`${ownBrand()} sales before returns`, 'Sales before returns')], ['repl', 'Replacements'], ['back', 'Less got back from suppliers'], ['fees', 'Repair visits'], ['running', 'Freight & staff'], ['cost', 'Faults cost'], ['pct', '% of sales'], ['soldQ', 'Pieces sold'], ['replQ', 'Pieces replaced'], ['lastCost', 'Last year faults cost'], ['lastPct', 'Last year % of sales']],
    (d.trend || []).map((m: Row) => ({ month: monthShort(m.month), part: yes(m.part), sales: n2(m.sales), repl: n2(m.repl), back: n2(m.back), fees: n2(m.fees), running: n2(m.running), cost: n2(m.cost), pct: n2(m.pct), soldQ: n2(m.soldQ), replQ: n2(m.replQ), lastCost: n2(m.last?.cost), lastPct: n2(m.last?.pct) }))));

  out.push(sheet('Worth acting on', [['item', 'Item'], ['path', 'Group'], ['replQ', 'Back'], ['soldQ', 'Sold'], ['prevQ', 'Sold the year before'], ['per100', 'Back per 100'], ['groupPer100', 'Its group per 100'], ['cost', 'Cost to you'], ['fell', 'Sales fell']],
    (d.act || []).map((x: Row) => ({ item: x.item, path: (x.path || []).join(' › '), replQ: n2(x.replQ), soldQ: n2(x.soldQ), prevQ: n2(x.prevQ), per100: n2(x.replPer100), groupPer100: n2(x.groupPer100), cost: n2(x.cost), fell: yes(x.salesFell) }))));

  const prod = d.products;
  if (prod) {
    const priceCols: Col[] = [['section', 'Section'], ['product', 'Product'], ['item', 'Item'], ['soldQ', 'Sold'], ['prevQ', 'Sold the year before'], ['visits', 'Repair visits'], ['visitPer100', 'Repaired /100'], ['replQ', 'Replaced'], ['replPer100', 'Replaced /100'], ['avgBuy', 'Buy price'], ['avgSell', 'Sells at'], ['perPiece', 'Faults a piece'], ['faultCost', 'Faults in all'], ['raiseBy', 'Raise by'], ['pctOfBuy', '% of buy price'], ['pctOfMargin', '% of margin'], ['note', 'Note']];
    const priceRow = (section: string, product: string, item: string, r: Row) => ({
      section, product, item, soldQ: n2(r.spare ? r.spareQ ?? r.soldQ : r.soldQ), prevQ: n2(r.prevQ), visits: n2(r.visits), visitPer100: n2(r.visitPer100), replQ: n2(r.replQ), replPer100: n2(r.replPer100),
      avgBuy: n2(r.avgBuy), avgSell: n2(r.avgSell), perPiece: n2(r.perPiece), faultCost: n2(r.faultCost), raiseBy: n2(r.raiseBy), pctOfBuy: n2(r.pctOfBuy), pctOfMargin: n2(r.pctOfMargin), note: rateNote(r),
    });
    const priceRows: Row[] = [];
    for (const r of prod.rows || []) {
      const section = r.family ? 'Product' : `Other ${ownOr(ownBrand() + ' ')}items`;
      priceRows.push(priceRow(section, r.key, '', r));
      for (const i of r.items || []) priceRows.push(priceRow(section, r.key, i.item, i));
    }
    const pt = prod.total || {};
    priceRows.push(priceRow(ownOr(`All ${ownBrand()}`, 'All items'), 'All', '', pt));
    out.push(sheet('Price rise per product', priceCols, priceRows));

    const monthRows: Row[] = [];
    for (const r of prod.rows || []) for (const m of r.months || []) monthRows.push({ product: r.key, month: monthShort(m.month), soldQ: n2(m.soldQ), replQ: n2(m.replQ), visits: n2(m.visits) });
    out.push(sheet('Sold vs replaced by month', [['product', 'Product'], ['month', 'Month'], ['soldQ', 'Sold'], ['replQ', 'Replaced'], ['visits', 'Repair visits']], monthRows));

    out.push(sheet('Buy prices to check', [['item', 'Item'], ['product', 'Product'], ['avgBuy', 'Buy price'], ['avgSell', 'Sells at'], ['soldQ', 'Sold'], ['replQ', 'Replaced'], ['cost', 'Replaced at this price']],
      (prod.checkBuy || []).map((c: Row) => ({ item: c.item, product: c.product, avgBuy: n2(c.avgBuy), avgSell: n2(c.avgSell), soldQ: n2(c.soldQ), replQ: n2(c.replQ), cost: n2(c.cost) }))));
  }

  const groupRows: Row[] = [];
  const walk = (rs: Row[], path: string[], depth: number) => rs.forEach((r) => {
    const level = depth === 0 ? 'Group' : r.children ? 'Sub-group' : 'Item';
    if (!(r.key === '—' && r.children)) groupRows.push({ level, group: path[0] ?? r.key, sub: depth === 0 ? '' : depth === 1 && r.children ? r.key : path[1] ?? '', item: level === 'Item' ? r.key : '', soldQ: n2(r.soldQ), replQ: n2(r.replQ), per100: n2(r.replPer100), note: rateNote(r), cost: n2(r.cost), noteValue: n2(r.replV) });
    if (r.children) walk(r.children, r.key === '—' ? path : [...path, r.key], depth + 1);
  });
  walk(d.groups || [], [], 0);
  out.push(sheet('Groups & items', [['level', 'Level'], ['group', 'Group'], ['sub', 'Sub-group'], ['item', 'Item'], ['soldQ', 'Sold'], ['replQ', 'Back'], ['per100', 'Back per 100'], ['note', 'Note'], ['cost', 'Cost to you'], ['noteValue', 'On the notes']], groupRows));

  const shops: Row[] = d.shops || [];
  out.push(sheet(shops.length >= 60 ? 'Shops (top 60)' : 'Shops', [['shop', 'Shop'], ['town', 'Town'], ['salesman', 'Salesman'], ['company', 'Firm'], ['soldQ', 'Bought'], ['replQ', 'Back'], ['per100', 'Back per 100'], ['note', 'Note'], ['cost', 'Cost to you'], ['high', 'Claims a lot']],
    shops.map((x) => ({ shop: x.shop, town: x.town, salesman: x.salesman, company: x.company, soldQ: n2(x.soldQ), replQ: n2(x.replQ), per100: n2(x.replPer100), note: rateNote(x), cost: n2(x.cost), high: yes(x.high) }))));
  const roll = (name: string, label: string, rows: Row[]) => out.push(sheet(name, [['key', label], ['shops', 'Shops'], ['replQ', 'Back'], ['per100', 'Back per 100'], ['note', 'Note'], ['cost', 'Cost to you']],
    rows.map((x) => ({ key: x.key, shops: n2(x.shops), replQ: n2(x.replQ), per100: n2(x.replPer100), note: rateNote(x), cost: n2(x.cost) }))));
  roll((d.towns || []).length >= 30 ? 'Towns (top 30)' : 'Towns', 'Town', d.towns || []);
  roll('Salesmen', 'Salesman', d.salesmen || []);

  out.push(sheet('Service centres', [['centre', 'Centre'], ['jobs', 'Repair jobs'], ['pieces', 'Pieces'], ['fees', 'Repair fees'], ['perPiece', '₹ a piece'], ['repaired', 'Repaired'], ['swapped', 'Swapped'], ['pending', 'Pending'], ['other', 'Other'], ['days', 'Days (middle)'], ['installs', 'Install visits'], ['installPieces', 'Install pieces'], ['installFees', 'Install fees']],
    (d.centres || []).map((c: Row) => ({ centre: c.centre, jobs: n2(c.jobs), pieces: n2(c.pieces ?? c.jobs), fees: n2(c.fees), perPiece: n2(c.perPiece ?? c.perJob), repaired: n2(c.repaired), swapped: n2(c.swapped), pending: n2(c.pending), other: n2(c.other), days: n2(c.medianDays), installs: n2(c.installs), installPieces: n2(c.installPieces), installFees: n2(c.installFees) }))));

  const reasonRows: Row[] = [];
  for (const r of d.reasons || []) for (const w of r.what || []) reasonRows.push({ family: r.family, jobs: n2(r.jobs), pieces: n2(r.pieces), what: w.what, n: n2(w.n) });
  out.push(sheet('What the centres did', [['family', 'Product'], ['jobs', 'Visits'], ['pieces', 'Pieces'], ['what', 'What was done'], ['n', 'Jobs']], reasonRows));

  out.push(sheet('Installations', [['key', 'Product'], ['jobs', 'Visits'], ['units', 'Pieces'], ['fees', 'Fees']],
    [...(inst.byFamily || []).map((x: Row) => ({ key: x.key, jobs: n2(x.jobs), units: n2(x.units), fees: n2(x.fees) })), { key: 'All', jobs: n2(inst.jobs), units: n2(inst.units), fees: n2(inst.fees) }]));

  out.push(sheet('Got back', [['date', 'Date'], ['note', 'Debit note'], ['company', 'Firm'], ['party', 'Supplier'], ['items', 'Items'], ['narration', 'Narration'], ['pieces', 'Pieces'], ['value', 'Value']],
    (d.recovered?.notes || []).map((x: Row) => ({ date: date(x.date), note: x.note, company: x.company, party: x.party, items: (x.items || []).join(', '), narration: x.narration || '', pieces: n2(x.pieces), value: n2(x.value) }))));

  out.push(sheet('Tally expenses', [['label', 'Head'], ['ledgers', 'Ledgers'], ['amount', 'These dates'], ['last', 'Same dates last year'], ['counted', 'Counted']],
    running.map((x) => ({ label: x.label, ledgers: (x.ledgers || []).join(', '), amount: n2(x.amount), last: n2(x.last), counted: x.check ? 'No: a check, the visit fees paid out' : 'Yes' }))));

  if (lists) {
    out.push(sheet('Replacement notes', [['date', 'Date'], ['note', 'Note no.'], ['company', 'Firm'], ['book', 'Tally book'], ['shop', 'Shop'], ['town', 'Town'], ['item', 'Item'], ['group', 'Group'], ['sub', 'Sub-group'], ['product', 'Product'], ['spare', 'Spare'], ['qty', 'Pieces'], ['value', 'On the note'], ['unitCost', 'Cost a piece'], ['cost', 'Cost to you'], ['costFrom', 'Cost from'], ['counted', 'Counted']],
      notes.map((x) => ({ ...x, date: date(x.date), spare: yes(x.spare), counted: x.counted ? 'Yes' : 'No: only undoes a wrong bill' }))));
    out.push(sheet('Jobs', [['date', 'Date'], ['ref', 'Complaint no.'], ['kind', 'Kind'], ['product', 'Product written'], ['family', 'Product'], ['units', 'Pieces'], ['rate', '₹ a piece (own town / out of town)'], ['written', 'Fee written on the job'], ['fee', 'Job fee'], ['share', 'Share for this firm'], ['counted', 'Fee counted'], ['centre', 'Centre'], ['town', 'Town'], ['shop', 'Shop'], ['customer', 'Customer'], ['outcome', 'What was done'], ['status', 'Status'], ['resolved', 'Done on'], ['company', 'Firm'], ['source', 'From']],
      jobs.map((j) => ({ ...j, date: date(j.date), resolved: date(j.resolved), source: j.source === 'sheet' ? 'Complaint sheet' : j.source === 'app' ? 'Service app' : j.source }))));
  }
  return out;
}

export async function downloadServiceCostExcel(d: Row, company: string, firmLabel: string) {
  const per = d.period || {};
  const lists = await call(`/service-cost/lists?from=${per.from}&to=${per.to}&company=${company}`);
  const name = `Service cost ${firmLabel} ${date(per.from)} to ${date(per.to)}.xlsx`;
  exportMultiSheetXlsx(name, serviceCostSheets(d, lists, firmLabel));
}

export function downloadDetailExcel(det: Row, label: string, isItem: boolean, fromYmd: string, toYmd: string) {
  const rows: Row[] = det.rows || []; const notes: Row[] = det.notes || [];
  exportMultiSheetXlsx(`${label} ${date(fromYmd)} to ${date(toYmd)}.xlsx`, [
    sheet(isItem ? 'Shops' : 'Items', [['key', isItem ? 'Shop' : 'Item'], ['town', 'Town'], ['company', 'Firm'], ['soldQ', 'Bought in these dates'], ['beforeQ', 'Bought before'], ['otherQ', 'Other ledger'], ['replQ', 'Back'], ['cost', 'Cost to you'], ['last', 'Last bought']],
      rows.map((r) => ({ key: r.key, town: r.town || '', company: r.company, soldQ: n2(r.soldQ), beforeQ: n2(r.beforeQ), otherQ: n2(r.otherQ), replQ: n2(r.replQ), cost: n2(r.cost), last: r.lastBought ? `${date(r.lastBought.date)} ${r.lastBought.party} · ${r.lastBought.company}` : '' }))),
    sheet('Notes', [['date', 'Date'], ['note', 'Note no.'], ['company', 'Firm'], ['shop', 'Shop'], ['town', 'Town'], ['items', 'Items'], ['qty', 'Pieces'], ['value', 'On the note'], ['cost', 'Cost to you']],
      notes.map((n) => ({ date: date(n.date), note: n.note, company: n.company, shop: n.shop, town: n.town || '', items: (n.items || []).join(', '), qty: n2(n.qty), value: n2(n.value), cost: n2(n.cost) }))),
  ]);
}
