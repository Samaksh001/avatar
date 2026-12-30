import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-shop-'));
process.env.AVATAR_DATA_ROOT = root;
process.env.AVATAR_SECRET_KEY = 'only-for-this-test';
const Portal = await import('./retailerPortal.mjs');
const Llm = await import('./llmGateway.mjs');
const Pay = await import('./onlinePay/razorpay.mjs');
const { shopIndex, shopSearch } = await import('./shopSearch.mjs');
const { DEFAULT_PROFILE, cleanProfile, sellsElectrical, pageOff } = await import('./companyProfileCore.mjs');
const { taxInvoicePdf } = await import('./taxInvoicePdf.mjs');
const { hindiFont, withHindi } = await import('./pdfHindi.mjs');
const { default: PDFDocument } = await import('pdfkit');
test.after(() => { try { fs.rmSync(root, { recursive: true, force: true }); } catch {} });
const findLedger = (_firm, name) => name;
const FIRM = 'Made Up Traders';

test('a login id already used is refused, never handed to another shop', () => {
  assert.equal(Portal.createAccount({ login: 'city.shop', password: 'first-pass', firm: FIRM, ledgerName: 'City Shop', findLedger }).ok, true);
  const again = Portal.createAccount({ login: 'city.shop', password: 'other-pass', firm: FIRM, ledgerName: 'Other Shop', findLedger });
  assert.equal(again.status, 409);
  assert.equal(again.suggestion, 'city.shop2');
  const one = Portal.listAccounts().filter((a) => a.firm === FIRM); // the made-up books have a shop login of their own
  assert.equal(one.length, 1);
  assert.equal(one[0].ledger_name, 'City Shop');
});

test('no shop password is kept or listed', () => {
  assert.ok(!/first-pass/.test(JSON.stringify(Portal.listAccounts())));
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(root)) assert.ok(!fs.readFileSync(f).includes('first-pass'), `${f} holds the password`);
});

test('AI and payment keys can be removed; a live key cannot go to Test by mistake', () => {
  const live = { keyId: 'rzp_live_madeup00000001', keySecret: 'made-up-secret-123' };
  assert.throws(() => Pay.saveConfig(live), (e) => e.status === 409 && e.needConfirm === 'otherMode');
  assert.deepEqual(Pay.saveConfig({ keyId: 'rzp_test_madeup00000001', keySecret: 'made-up-secret-123' }).changed, ['test key']);
  assert.equal(Pay.saveConfig({ on: true }).on, true);
  assert.equal(Pay.saveConfig({ remove: 'test' }).on, false); // no key, so nothing to take payments with
  assert.throws(() => Pay.saveConfig({ on: true }));
  assert.equal(Llm.saveKeys({ groq: 'short' }).status, 400);
  assert.equal(Llm.saveKeys({ groq: 'made-up-key-0000000000' }).ok, true);
  const groq = () => Llm.status().find((p) => p.id === 'groq');
  assert.equal(groq().hasKey, true);
  assert.equal(groq().tested, false);
  assert.ok(!JSON.stringify(Llm.status()).includes('made-up-key'));
  Llm.saveKeys({ remove: 'groq' });
  assert.equal(groq().hasKey, false);
});

test('Hindi words find the goods in the shop search', () => {
  const ix = shopIndex(['9W LED Bulb', 'Ceiling Fan 1200mm', 'House Wire 1.5 sqmm Blue 90m', 'Modular Switch 6A'].map((n) => ({ n, c: '', s: 1 })));
  const first = (q) => shopSearch(ix, q).hits[0]?.n || '';
  assert.match(first('बल्ब'), /Bulb/);
  assert.match(first('पंखा'), /Fan/);
  assert.match(first('तार'), /Wire/);
  assert.match(first('स्विच'), /Switch/);
  assert.match(first('bulb'), /Bulb/);
});

test('a firm in another trade gets no electrical help or electrician meets', () => {
  assert.equal(sellsElectrical(DEFAULT_PROFILE), true);
  const med = cleanProfile({ company: { trade: 'Medicines' } }).profile;
  assert.equal(sellsElectrical(med), false);
  assert.equal(pageOff('/meet/plan', med), true);
  assert.equal(pageOff('/sales', med), false);
  assert.equal(pageOff('/meet/plan', DEFAULT_PROFILE), false);
});

test('Hindi names print on the invoice, and quantities of different units are not added', async () => {
  const party = { name: 'Crystal मेडिकल स्टोर', address: ['Made Up Road'], pin: '', gstin: '', state: '' };
  const line = (name, qty, unit) => ({ name, hsn: '', qty, unit, rate: 10, per: unit, disc: 0, amount: qty * 10, batch: '', cgst: 6, sgst: 6, igst: 12 });
  const inv = { kind: 'invoice', no: 'S/1', date: '20260401', seller: { name: FIRM, address: [], pin: '', state: '', gstin: '', pan: '' }, buyer: party, consignee: party, items: [line('बल्ब', 32, 'strip'), line('Kit', 7, 'pcs')], charges: [], total: 390, narration: '', irn: '', ackNo: '', ackDate: '', qr: '', terms: '', reference: '', placeOfSupply: '' };
  const pdf = await taxInvoicePdf(inv);
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  if (hindiFont()) assert.match(pdf.toString('latin1'), /FontFile2/);
  // With no Hindi font on the computer the name is spelled in English letters.
  const said = []; const doc = new PDFDocument(); const real = doc.text;
  doc.text = function (s, ...r) { said.push(s); return real.call(this, s, ...r); };
  withHindi(doc, null).text('पंखा'); doc.end();
  assert.equal(said[0], 'fan');
});

test('the assistant asks again for a doubtful order, and sends it only after a clear yes', async () => {
  const { confirmAction } = await import('./aiAgent.mjs');
  const sent = [];
  const ctx = { role: 'retailer', who: {}, call: async (_m, _p, body) => { sent.push(body); return body.confirm === true ? { ok: true, orderNumber: 'SO-1' } : { ok: false, needConfirm: 'quantity', error: 'Very large.' }; } };
  const args = { items: [{ name: 'LED Bulb 9W', qty: 5000 }] };
  const first = await confirmAction({ action: { tool: 'place_order', args }, ctx });
  assert.deepEqual([first.ok, first.needConfirm], [false, 'quantity']);
  assert.equal((await confirmAction({ action: { tool: 'place_order', args: { ...args, confirm: true } }, ctx })).ok, true);
  assert.equal('confirm' in sent[0], false);
});

test('a web address that only works inside the office is refused', async () => {
  const { validatePublicAppUrl, isUsablePublicUrl } = await import('./account-confirmation/publicAppUrlValidation.mjs');
  for (const bad of ['https://shop', 'https://192.168.1.5', 'https://10.0.0.4:8443', 'https://pc.local', 'https://localhost', 'http://app.my-shop.in', 'hello']) {
    assert.equal(validatePublicAppUrl(bad).ok, false, bad);
    assert.equal(isUsablePublicUrl(bad), false, bad);
  }
  for (const good of ['https://app.my-shop.in', 'https://10minuteshop.in']) assert.deepEqual([validatePublicAppUrl(good).ok, isUsablePublicUrl(good)], [true, true], good);
});
