import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import ExcelJS from 'exceljs';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';

const db = new Database(':memory:');
configureLocalMetaDb(() => db);
const L = await import('./complaintSheetLink.mjs');
const Store = await import('./productHealthStore.mjs');

let pass = 0;
const eq = (a, b, name) => { assert.deepEqual(a, b, name); pass++; };
const throwsLike = async (fn, re, name) => { await assert.rejects(fn, (e) => re.test(e.message), name); pass++; };

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
eq(L.downloadUrls(`https://docs.google.com/spreadsheets/d/${ID}/edit?usp=sharing`).urls[0], `https://docs.google.com/spreadsheets/d/${ID}/export?format=xlsx`, 'a Google Sheet is exported as .xlsx');
eq(L.downloadUrls(`https://docs.google.com/spreadsheets/u/1/d/${ID}/edit#gid=0`).id, ID, 'a signed-in /u/1/ link');
eq(L.downloadUrls(`https://drive.google.com/file/d/${ID}/view?usp=drive_link`).urls[0], `https://drive.usercontent.google.com/download?id=${ID}&export=download&confirm=t`, 'an Excel file kept on Drive is downloaded');
eq(L.downloadUrls(`https://drive.google.com/open?id=${ID}`).id, ID, 'an open?id= link');
for (const [link, why] of [['http://docs.google.com/spreadsheets/d/' + ID, 'not https'], ['https://evil.example/spreadsheets/d/' + ID, 'not Google'], ['https://docs.google.com.evil.example/spreadsheets/d/' + ID, 'a look-alike host'], ['https://docs.google.com/document/d/x', 'no file id'], ['not a link', 'not a link']]) {
  assert.throws(() => L.downloadUrls(link), undefined, why); pass++;
}

async function sheet(n) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Ajmer');
  ws.addRow(['Division', 'DATE', 'Contact Number', 'CUSTOMER NAME', 'Dealer Shop Name', 'TOWN', 'STATE', 'COMPLAINT NO.', 'Installation', 'RESOLVE DATE', 'INSTALLATION/COMPLAINT', 'PRODUCT MODEL ', 'Status', 'Happy Code', 'Concern Person', 'Remarks']);
  for (let i = 0; i < n; i++) ws.addRow(['Ajmer', `${1 + (i % 28)}.10.2026`, `98370${String(10000 + i)}`, `C${i}`, 'Shop', 'Ajmer', 'UK', i === 0 ? 'AJM/1.10.26/ 2 Geyser Repair' : `AJM/${i}.10.26/Induction`, null, null, null, i === 0 ? 'Geyser' : 'INDUCTION', 'Done', null, null, 'PCB changed']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const file = await sheet(60);

let served = file; let calls = [];
const google = async (url, init) => {
  calls.push(url); assert.equal(init.redirect, 'manual', 'redirects are followed by hand');
  const u = new URL(url);
  if (u.pathname.endsWith('/export')) return new Response(null, { status: 307, headers: { location: 'https://doc-0g-sheets.googleusercontent.com/export/abc' } });
  if (u.hostname === 'doc-0g-sheets.googleusercontent.com') return new Response(served, { status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } });
  return new Response('<html>no</html>', { status: 200, headers: { 'content-type': 'text/html' } });
};

const FIRM = 'Alpha Electricals Testing';
L.saveLink({ firm: FIRM, url: `https://docs.google.com/spreadsheets/d/${ID}/edit`, author: 'owner' });
const r1 = await L.syncSheetLink(FIRM, { fetchImpl: google });
eq([r1.imported, r1.fromLink, Store.historyInfo(FIRM).n], [60, true, 60], 'the linked sheet is loaded');
eq(Store.historyRows(FIRM).find((r) => r.ref.includes('2 Geyser')).units, 2, 'pieces from the complaint number');
eq(L.linkStatus(FIRM).lastRows, 60, 'the status says how many');
const r2 = await L.syncSheetLink(FIRM, { fetchImpl: google });
eq(r2.unchanged, true, 'the same file is not loaded again');

served = await sheet(20);
await throwsLike(() => L.syncSheetLink(FIRM, { fetchImpl: google }), /cut short/, 'a sheet with under half the complaints is refused');
eq(Store.historyInfo(FIRM).n, 60, 'and the old copy is kept');
eq(/cut short/.test(L.linkStatus(FIRM).lastError), true, 'the failure is shown');

served = await sheet(64);
eq((await L.syncSheetLink(FIRM, { fetchImpl: google })).imported, 64, 'a grown sheet replaces the copy');
eq(L.linkStatus(FIRM).lastError, null, 'the error clears');

const priv = async (url) => (new URL(url).hostname === 'accounts.google.com' ? new Response('login') : new Response(null, { status: 302, headers: { location: 'https://accounts.google.com/ServiceLogin?continue=x' } }));
await throwsLike(() => L.syncSheetLink(FIRM, { fetchImpl: priv }), /Anyone with the link/, 'a private sheet says how to share it');
const off = async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/x.xlsx' } });
await throwsLike(() => L.fetchBytes(`https://docs.google.com/spreadsheets/d/${ID}/export?format=xlsx`, { fetchImpl: off }), /not Google/, 'a redirect off Google is never followed');
const html = async () => new Response('<html>sign in</html>', { status: 200, headers: { 'content-type': 'text/html' } });
await throwsLike(() => L.syncSheetLink(FIRM, { fetchImpl: html }), /Anyone with the link/, 'a web page instead of the file');
await throwsLike(() => L.fetchBytes('https://drive.usercontent.google.com/download?id=x', { fetchImpl: async () => new Response(Buffer.alloc(2048)), maxBytes: 1024 }), /over/, 'a file over the limit stops');
eq(Store.historyInfo(FIRM).n, 64, 'nothing above changed the stored copy');

eq(L.removeLink(FIRM).ok && L.getLink(FIRM), null, 'the link can be forgotten');
eq(Store.historyInfo(FIRM).n, 64, 'forgetting the link keeps the complaints');
assert.ok(calls.every((u) => /^https:\/\/(docs\.google\.com|[a-z0-9-]+\.googleusercontent\.com)\//.test(u))); pass++;

console.log(`complaintSheetLink: ${pass} checks passed`);
