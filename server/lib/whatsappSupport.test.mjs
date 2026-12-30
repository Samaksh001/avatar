import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-wa-support-test-'));
process.env.AVATAR_DATA_ROOT = tmpRoot;
await import('./metaDb.mjs');
const { respond, classify } = await import('./whatsappBot.mjs');
const CustomerOps = await import('./customerOperationsStore.mjs');
const { SERVICE_COMMON_FIRM } = await import('./serviceFirm.mjs');
const complaintsOfShop = () => ({ rows: CustomerOps.listComplaints(SERVICE_COMMON_FIRM).rows.filter((row) => row.retailer_ledger_name === identity.authorizedRetailerName) });

let pass = 0; const fails = [];
const check = (name, cond) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } };
const FIRM = 'Alpha Electricals Testing';
const identity = { status: 'linked', authorizedFirm: FIRM, authorizedRetailerLedgerId: 1, authorizedRetailerName: 'Verified Retailer', phone: '919999999999' };
const settings = { menuEnabled: true, naturalReplies: false };
const say = (text, conversationId, extra = {}) => respond({ text, identity, conversationId, settings, ...extra });

console.log('\nA bare request asks before registering anything');
{
  const r = await say('complaint', 1);
  check('"complaint" asks which product and what is wrong', r.intent === 'complaint' && r.toolCalled === null && /which product/i.test(r.replyText));
  const w = await say('warranty', 2);
  check('"warranty" asks for the bill number or purchase date', w.intent === 'warranty' && w.toolCalled === null && /bill number or purchase date/i.test(w.replyText));
  const row = await respond({ text: 'Warranty claim', selectionId: 'SAM_MENU_WARRANTY', identity, conversationId: 3, settings });
  check('the Warranty claim menu row starts a claim', row.intent === 'warranty' && row.toolCalled === null);
  const c = await say('cancel', 3);
  check('cancel registers nothing', /nothing was registered/i.test(c.replyText) && complaintsOfShop().rows.length === 0);
  const unlinked = await respond({ text: 'Warranty claim', selectionId: 'SAM_MENU_WARRANTY', identity: { status: 'unknown' }, conversationId: 4, settings });
  check('an unlinked number cannot start a claim on a shop account', unlinked.customer === true && unlinked.intent === 'customer_complaint' && complaintsOfShop().rows.length === 0);
}

console.log('\nThe details register a complaint; a photo afterwards joins it');
{
  const r = await say('2 fans not working, bought last month on bill OCT/359', 2);
  check('the warranty details register a claim', r.toolCalled === 'createServiceComplaint' && r.toolSuccess && /warranty claim SC/i.test(r.replyText));
  const rows = complaintsOfShop().rows;
  check('one complaint for the office, marked as a warranty claim', rows.length === 1 && /^Warranty claim: 2 fans/.test(rows[0].issue_text) && rows[0].warranty_status === 'Claimed by retailer' && rows[0].source_channel === 'whatsapp');
  const photo = await say('', 2, { messageType: 'image' });
  check('a photo afterwards is tied to that complaint', photo.toolData?.complaintId === rows[0].id && /photo is added/i.test(photo.replyText));
  const other = await say('mera balance kitna hai', 2);
  check('an account question afterwards is answered normally', other.intent !== 'complaint' && other.intent !== 'warranty');
}

console.log('\nA detailed first message registers straight away');
{
  const r = await say('complaint: 20W LED batten flickering since installation', 5);
  check('registered at once', r.toolCalled === 'createServiceComplaint' && r.toolSuccess && /complaint SC/i.test(r.replyText));
  check('"fan kharab hai replacement chahiye" reads as a warranty claim', (await classify('fan kharab hai replacement chahiye')).intent === 'warranty');
}

try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {  }
console.log(`\nwhatsappSupport: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
process.exit(0);
