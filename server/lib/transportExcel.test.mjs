import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { splitByPayer } from './transportExpenses.mjs';

let pass = 0; const fails = [];
const eq = (name, a, e) => { if (JSON.stringify(a) === JSON.stringify(e)) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, JSON.stringify({ a, e })); } };
const entry = fileURLToPath(new URL('../../src/pages/expenses/TransportSplit.tsx', import.meta.url));
const out = await build({ entryPoints: [entry], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', logLevel: 'error', loader: { '.css': 'empty', '.svg': 'dataurl', '.png': 'dataurl' }, define: { 'import.meta.env': '{}' } });
globalThis.window ??= globalThis; globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const mod = { exports: {} };
const { createRequire } = await import('node:module');
new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, createRequire(import.meta.url));
const { transportWiseSheets } = mod.exports;

const bill = (key, transporter, station, payer, value, freight, more = {}) => ({ firm: 'F', key, no: key, date: '20261201', party: `Shop ${key}`, company: 'BETA', transporter, station, payer, value, freight, bilty: 30, nag: 2, rate: 50, status: 'done', ...more });
const rows = [
  bill('1', 'Swift Cargo', 'Alwar', 'we', 10000, 200), bill('2', 'Swift Cargo', 'Alwar', 'we', 5000, 130), bill('3', 'Swift Cargo', 'Kota', 'we', 8000, 240),
  bill('4', 'Ganga', 'Etah', 'we', 4000, 100), bill('5', 'Ganga', 'Etah', 'party', 2000, 90), bill('6', '', '', '', 9999, null, { status: 'pending' }),
];
const make = (list) => transportWiseSheets({ kind: 'sales', split: splitByPayer(list), bucket: 'we', rows: list, title: 'T' });
const sheets = make(rows);
const sheet = (name) => sheets.find((s) => s.name === name);
eq('sheets', sheets.map((s) => s.name), ['Who pays', 'Transporter x city', 'Bills by transporter', 'Swift Cargo', 'Ganga']);
eq('no subtotal row on any sheet', sheets.flatMap((s) => s.rows).filter((r) => /sub-?\s?total/i.test(JSON.stringify(r))).length, 0);
for (const s of sheets) eq(`${s.name}: both columns`, s.columns.filter((c) => ['value', 'pct'].includes(c.key)).map((c) => c.header), ['Bill value ₹', 'Transport % of bill value']);
const vp = (r) => [r.total, r.value, r.pct];
const x = sheet('Transporter x city').rows.filter((r) => r.transporter);
eq('city and total rows', x.map((r) => [r.transporter, ...vp(r)]), [['Swift Cargo', 330, 15000, 2.2], ['Swift Cargo', 240, 8000, 3], ['Swift Cargo total', 570, 23000, 2.48], ['Ganga', 100, 4000, 2.5], ['Ganga total', 100, 4000, 2.5], ['GRAND TOTAL', 670, 27000, 2.48]]);
const b = sheet('Bills by transporter').rows.filter((r) => r.transporter);
eq('bills: 4 bills + 2 totals + grand total', b.map((r) => [r.transporter, ...vp(r)]), [['Swift Cargo', 200, 10000, 2], ['Swift Cargo', 130, 5000, 2.6], ['Swift Cargo', 240, 8000, 3], ['Swift Cargo total', 570, 23000, 2.48], ['Ganga', 100, 4000, 2.5], ['Ganga total', 100, 4000, 2.5], ['GRAND TOTAL', 670, 27000, 2.48]]);
eq('transporter sheet: bills + one total', sheet('Swift Cargo').rows.map((r) => r.transporter), ['Swift Cargo', 'Swift Cargo', 'Swift Cargo', 'Swift Cargo total']);
const who = sheet('Who pays').rows;
eq('who pays: we, party, all', [who[0], who[1], who.at(-1)].map(vp), [[670, 27000, 2.48], [90, 2000, 4.5], [760, 29000, 2.62]]);
const d = make(rows.map((r) => ({ ...r, value: null })));
eq('no bill value sent: no value columns', d.flatMap((s) => s.columns).filter((c) => ['value', 'pct'].includes(c.key)).length, 0);
console.log(`\ntransportExcel: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
