import Database from 'better-sqlite3';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as TE from './transportExpenses.mjs';
import { todayIndiaYmd } from './util.mjs';

let pass = 0; const fails = [];
const eq = (name, a, e) => { if (JSON.stringify(a) === JSON.stringify(e)) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, JSON.stringify({ a, e })); } };
const T = todayIndiaYmd();
const bill = (id, party, mag) => ({ id, no: `S/${id}`, type: 'SALES', cls: 'SALES', date: T, party, mag, externalKey: `s${id}` });
const pbill = (id, party, mag) => ({ id: 100 + id, no: `P/${id}`, type: 'PURCHASE', cls: 'PURCHASE', date: T, party, mag, externalKey: `p${id}` });
const wh = {
  name: 'Beta Pipes - 26-27', ledgersArr: [],
  vouchers: [bill(1, 'Shop A', 10000), bill(2, 'Shop B', 8000), bill(3, 'Shop C', 6000), bill(4, 'Shop D', 4000), bill(5, 'Shop E', 3000), bill(6, 'Shop F', 2000), bill(7, 'Shop G', 1000), bill(8, 'Shop H', 1500),
    pbill(1, 'Maker X', 50000), pbill(2, 'Maker Y', 20000), pbill(3, 'Maker Z', 9000)],
  items: [], ledgerEntries: [{ voucherId: 102, ledger: 'Freight Inward', amount: -400 }, { voucherId: 102, ledger: 'Maker Y', amount: 20000 }],
};
const wh2 = { name: 'Alpha Electricals - 26-27', ledgersArr: [], vouchers: [bill(9, 'Shop I', 7000)], items: [], ledgerEntries: [] };
const sumOf = (list, k) => Math.round(list.reduce((s, x) => s + (Number(x[k]) || 0), 0) * 100) / 100;

const run = () => {
  for (const company of ['Alpha', 'BETA']) TE.saveRates({ company, rates: [{ name: 'Swift Cargo', station: 'Alwar', perNag: 50, bilty: 30 }, { name: 'Swift Cargo', station: 'Kota', perNag: 80, bilty: 30 }, { name: 'Ganga', perNag: 35 }], author: 'Owner' });
  const save = (w, key, body) => TE.saveTransport([w], { kind: 'sales', key, author: 'Disp', ...body });
  save(wh, 's1', { transporter: 'Swift Cargo', station: 'Alwar', nag: '4', freight: '', payer: 'we' });          
  save(wh, 's2', { transporter: 'swift cargo ', station: 'ALWAR', nag: '2', freight: '150', payer: 'we' });      
  save(wh, 's3', { transporter: 'Swift Cargo', station: 'Kota', nag: '3', freight: '', payer: 'party' });        
  save(wh, 's4', { transporter: 'Ganga', station: 'Etah', nag: '5', freight: '', payer: 'we' });             
  save(wh, 's5', { transporter: '', nag: '6', freight: '500', payer: 'own', vehicle: 'uk06ab1' });           
  save(wh, 's6', { transporter: 'Ganga', nag: '1', freight: '90', payer: '' });                              
  save(wh2, 's9', { transporter: 'Ganga', station: 'Etah', nag: '2', freight: '', payer: 'party' });         

  const r = TE.listTransport([wh, wh2], { kind: 'sales', from: T, to: T });
  const t = r.totals; const s = r.split;
  eq('every bill lands in one bucket', s.we.bills + s.party.bills + s.own.bills + s.pending.bills, t.bills);
  eq('pending count = old pending', s.pending.bills, t.pending);
  eq('we + party + own = old freight total', Math.round((s.we.total + s.party.total + s.own.total) * 100) / 100, t.freight);
  eq('we + own = old "freight we pay"', Math.round((s.we.total + s.own.total) * 100) / 100, t.ourFreight);
  eq('party = old "party pays"', s.party.total, t.partyFreight);
  eq('nag adds back', s.we.nag + s.party.nag + s.own.nag, t.nag);
  eq('should-cost adds back', Math.round((s.we.expected + s.party.expected + s.own.expected) * 100) / 100, t.expected);
  eq('extra adds back', Math.round((s.we.extra + s.party.extra + s.own.extra) * 100) / 100, t.extra);
  eq('we pay figures', [s.we.bills, s.we.nag, s.we.total, s.we.unmarked], [4, 12, 645, 1]);
  eq('party pays figures', [s.party.bills, s.party.nag, s.party.total], [2, 5, 340]);
  eq('own vehicle figures', [s.own.bills, s.own.nag, s.own.total], [1, 6, 500]);
  for (const b of ['we', 'party', 'own']) {
    const g = s[b];
    eq(`${b}: transporters add to bucket`, [sumOf(g.transporters, 'total'), sumOf(g.transporters, 'nag'), sumOf(g.transporters, 'bills')], [g.total, g.nag, g.bills]);
    for (const tr of g.transporters) eq(`${b}/${tr.name}: cities add to transporter`, [sumOf(tr.stations, 'total'), sumOf(tr.stations, 'nag'), sumOf(tr.stations, 'bills'), tr.cities], [tr.total, tr.nag, tr.bills, tr.stations.length]);
  }
  const gw = s.we.transporters.find((x) => x.name === 'Swift Cargo');
  eq('we/Swift Cargo: names match loosely, one city Alwar', [gw.bills, gw.nag, gw.total, gw.bilty, gw.cities, gw.stations[0].name, gw.stations[0].rate], [2, 6, 380, 60, 1, 'Alwar', 50]);
  eq('we/Swift Cargo/Alwar bills listed', gw.stations[0].keys.sort(), [`${wh.name}|s1`, `${wh.name}|s2`]);
  eq('we/Swift Cargo should vs spent', [gw.expected, gw.extra], [360, 20]);
  const gg = s.we.transporters.find((x) => x.name === 'Ganga');
  eq('we/Ganga: Etah + no city', gg.stations.map((x) => [x.name, x.bills, x.total]), [['Etah', 1, 175], [TE.NO_CITY, 1, 90]]);
  eq('largest transporter first', s.we.transporters.map((x) => x.name), ['Swift Cargo', 'Ganga']);
  eq('party: Swift Cargo Kota + Ganga Etah (both firms)', s.party.transporters.map((x) => [x.name, x.stations.map((c) => c.name)]), [['Swift Cargo', ['Kota']], ['Ganga', ['Etah']]]);
  eq('own vehicle with no transporter', s.own.transporters.map((x) => x.name), [TE.NO_TRANSPORTER]);
  const sk = TE.listTransport([wh, wh2], { kind: 'sales', from: T, to: T, company: 'Alpha' });
  eq('firm switch: Alpha only', [sk.split.party.bills, sk.split.party.total, sk.split.we.bills], [1, 70, 0]);
  const sp = TE.listTransport([wh, wh2], { kind: 'sales', from: T, to: T, show: 'pending' });
  eq('split ignores the show filter', sp.split.we.total, s.we.total);

  TE.saveTransport([wh], { kind: 'purchase', key: 'p1', transporter: 'Bharat', nag: '10', freight: '1500', payer: 'we', author: 'Owner' });
  TE.saveTransport([wh], { kind: 'purchase', key: 'p3', transporter: 'Bharat', nag: '3', freight: '600', payer: 'party', author: 'Owner' });
  const p = TE.listTransport([wh], { kind: 'purchase', from: T, to: T });
  eq('purchase: Tally freight line -> we pay', [p.split.we.bills, p.split.we.total, p.split.we.unmarked], [2, 1900, 0]);
  eq('purchase: split adds to totals', [Math.round((p.split.we.total + p.split.party.total + p.split.own.total) * 100) / 100, p.split.we.total + p.split.own.total, p.split.party.total], [p.totals.freight, p.totals.ourFreight, p.totals.partyFreight]);
};
withScopedMetaDb(new Database(':memory:'), run);
console.log(`\ntransportSplit: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
