import fs from 'node:fs';
import path from 'node:path';
import { openMetaDb } from './metaDb.mjs';
import { DATA_ROOT } from '../appPaths.mjs';
import { underTest } from './testRun.mjs';
import * as Provider from './whatsappProvider.mjs';
import * as Store from './whatsappStore.mjs';
import * as SS from './staffSilentFallback.mjs';
import * as LeadAlert from './ownerLeadAlert.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass += 1; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } };

console.log('\nGuard: this run cannot send for real');
check('the run is marked as a test', underTest() === true);
check('the real WhatsApp provider reports not configured', Provider.isConfigured({}) === false);
check('the data root is a throw-away test root', !/[\\/]avatar-bi[\\/]data$/i.test(DATA_ROOT) && fs.existsSync(path.join(DATA_ROOT, '.avatar-test-root-marker.json')), DATA_ROOT);
if (fails.length) { console.log('Refusing to go on: guard failed.'); process.exit(1); }

fs.writeFileSync(path.join(DATA_ROOT, 'dealers.json'), JSON.stringify({ shops: [
  { name: 'Test Lights Pushkar', town: 'Pushkar', district: 'Ajmer', lat: 29.3446, lng: 79.5530, phone: '0000000001', ranges: ['lighting', 'wires-pipes'] },
  { name: 'Test Wires Ajmer', town: 'Ajmer', district: 'Ajmer', lat: 29.2183, lng: 79.5130, phone: '0000000002', ranges: ['wires-pipes'] },
] }));

const db = openMetaDb();
const MIN = 60_000;
const NOW = Date.now();
let seq = 0;
function chat(lines, { phone, linked = false, mode = 'human', status = 'pending_human' } = {}) {
  seq += 1;
  const ph = phone || `+9190000${String(10000 + seq).slice(-5)}`;
  const conv = Store.upsertConversation({ phoneNormalized: ph, phoneRaw: ph, profileName: `Test ${seq}` });
  Store.patchConversation(conv.id, { mode, status });
  if (linked) db.prepare("UPDATE wa_conversations SET identity_status='linked', firm='Test Firm', retailer_ledger_id='L1', retailer_ledger_name='Test Shop' WHERE id=?").run(conv.id);
  Store.addHandover({ conversationId: conv.id, reason: 'Customer asked for a person', priority: 'Normal', createdBy: 'customer-bot' });
  for (const l of lines) {
    const id = Store.addMessage({ conversationId: conv.id, direction: l.out ? 'outbound' : 'inbound', body: l.text, author: l.out ? (l.author || 'bot') : 'retailer', status: l.out ? 'sent' : 'received' });
    db.prepare('UPDATE wa_messages SET created_at=? WHERE id=?').run(new Date(NOW - l.ago * MIN).toISOString(), id);
  }
  return Store.getConversation(conv.id);
}
function fakes(extra = {}) {
  const sent = []; const alerts = [];
  return {
    sent, alerts,
    deps: {
      send: async (o) => { sent.push(o); return { status: 'simulated', providerMessageId: null }; },
      staffPhones: () => new Set(['+919000099999']),
      optedOut: () => new Set(['9000088888']),
      resolveIdentity: (p) => ({ status: 'unknown', normalizedPhone: p, suggested: [] }),
      alertWaiting: async (a) => { alerts.push(a); return { ok: true }; },
      flushDigest: async () => ({ sent: false }),
      ...extra,
    },
  };
}
const S = { staffSilentFallbackEnabled: true, staffSilentFallbackMinutes: 60, autoReplyEnabled: true, botMode: 'bot' };
const run = (conv, f, settings = S, now = NOW) => SS.considerConversation(Store.getConversation(conv.id), { settings, now, deps: f.deps });
const handoverPriority = (id) => Store.pendingHandoverForConversation(id)?.priority;

const owner = (ago) => chat([
  { text: 'Hi Avatar, I have a question about your Wires & Pipes range', ago: ago + 3 },
  { text: 'Talk to a person', ago: ago + 2 },
  { out: true, text: 'Sure, our team will reply here shortly.', ago: ago + 2 },
  { text: 'Find a shop near me', ago },
]);

console.log('\n59 minutes: no reply yet; 61 minutes: the bot answers once');
{
  const f = fakes();
  const c59 = owner(59);
  const r59 = await run(c59, f);
  check('59 min with no staff reply -> nothing sent yet', r59.outcome === 'not_yet' && f.sent.length === 0, r59);
  check('59 min -> the inbox knows when the bot will answer', !!SS.chatState(Store.getConversation(c59.id), { settings: S, now: NOW }).autoAnswerAt);
  const c61 = owner(61);
  const r61 = await run(c61, f);
  check('61 min -> one reply sent', r61.outcome === 'replied' && f.sent.length === 1, r61);
  const body = f.sent[0]?.body || '';
  check('it goes to the customer\'s own number', f.sent[0]?.to === c61.phone_normalized);
  check('it starts "(Auto-reply while our team is busy)"', body.startsWith(SS.PREFIX_EN), body);
  check('it ends "Our team will still get back to you."', body.trim().endsWith(SS.SUFFIX_EN), body);
  check('it answers the shop question (asks the town, no figures)', /location|town or city/i.test(body) && !/₹|\d{3,}/.test(body.replace(/📎/g, '')), body);
  const msgs = Store.listMessages(c61.id);
  const reply = msgs[msgs.length - 1];
  check('the inbox shows it as "bot · staff-silent fallback"', reply.author === 'bot · staff-silent fallback' && reply.direction === 'outbound');
  check('it is tied to the customer message it answered', reply.in_reply_to === msgs[msgs.length - 2].id);
  const after = Store.getConversation(c61.id);
  check('the chat stays with a person (human / needs a person)', after.mode === 'human' && after.status === 'pending_human', after);
  check('the hand-over is raised to High (still waiting for a person)', handoverPriority(c61.id) === 'High');
  check('the owner hears once that the chat waited 1h+', f.alerts.length === 1 && f.alerts[0].autoAnswered === true);
  check('the "Waiting 1h+" badge stays on after the bot answer', SS.chatState(after, { settings: S, now: NOW }).waiting1h === true);

  const id = Store.addMessage({ conversationId: c61.id, direction: 'inbound', body: 'Pushkar', author: 'retailer', status: 'received' });
  db.prepare('UPDATE wa_messages SET created_at=? WHERE id=?').run(new Date(NOW - 1 * MIN).toISOString(), id);
  const rTown = await run(c61, f);
  check('the town the bot asked for gets the shop list at once', rTown.outcome === 'replied' && /Test Lights Pushkar|Test Wires Ajmer/.test(f.sent[1]?.body || ''), rTown);
  check('the shop list uses the range said earlier (wires & pipes)', /wires & pipes/i.test(f.sent[1]?.body || ''), f.sent[1]?.body);
  check('no second owner alert for the follow-up', f.alerts.length === 1);
}

console.log('\nStaff replied after the customer -> no auto-answer');
{
  const f = fakes();
  const c = chat([{ text: 'Find a shop near me in Pushkar', ago: 90 }, { out: true, text: 'Hello, Ramesh here, checking for you', author: 'Ramesh', ago: 80 }]);
  const r = await run(c, f);
  check('a staff message after it -> nothing sent', r.outcome === 'answered' && f.sent.length === 0, r);
  check('staff replied -> no "Waiting 1h+"', SS.chatState(Store.getConversation(c.id), { settings: S, now: NOW }).waiting1h === false);
}

console.log('\nAlready answered -> never twice (also after a restart)');
{
  const f = fakes();
  const c = chat([{ text: 'Talk to a person', ago: 200 }, { out: true, text: 'Sure, our team will reply here shortly.', ago: 200 }, { text: 'shop near me in Ajmer', ago: 120 }]);
  const r1 = await run(c, f);
  db.prepare("DELETE FROM wa_messages WHERE conversation_id=? AND author='bot · staff-silent fallback'").run(c.id);
  const r2 = await run(c, f);
  const r3 = await SS.runStaffSilentTick({ settings: S, now: NOW, deps: f.deps });
  check('first pass replies', r1.outcome === 'replied');
  check('second pass for the same customer message -> "already", nothing sent', r2.outcome === 'already' && f.sent.length === 1, r2);
  check('the minute tick does not send it again either', f.sent.length === 1 && r3.results.every((x) => x.id !== c.id || x.outcome === 'already'));
}

console.log('\nOutside the free 24-hour window -> no message, flag only');
{
  const f = fakes();
  const c = chat([{ text: 'Find a shop near me in Pushkar', ago: 25 * 60 }]);
  const r = await run(c, f);
  check('25 h old -> nothing sent', f.sent.length === 0 && r.outcome === 'flagged' && r.reason === 'outside_24h_window', r);
  check('the chat is flagged (hand-over High)', handoverPriority(c.id) === 'High');
  const c2 = chat([{ text: 'Find a shop near me in Pushkar', ago: 24 * 60 - 5 }]);
  const r2 = await run(c2, f);
  check('in the last 10 minutes of the window -> still nothing sent', f.sent.length === 0 && r2.reason === 'outside_24h_window', r2);
}

console.log('\nNot confident -> flag only, owner told once');
{
  const f = fakes();
  const c = chat([{ text: 'Talk to a person', ago: 100 }, { out: true, text: 'Sure, our team will reply here shortly.', ago: 100 }, { text: 'Can someone call me about the thing we discussed', ago: 70 }]);
  const r = await run(c, f);
  check('nothing sent', f.sent.length === 0 && r.outcome === 'flagged' && r.reason === 'not_confident', r);
  check('hand-over raised to High', handoverPriority(c.id) === 'High');
  check('one owner alert, marked not auto-answered', f.alerts.length === 1 && f.alerts[0].autoAnswered === false);
  check('"Waiting 1h+" shows', SS.chatState(Store.getConversation(c.id), { settings: S, now: NOW }).waiting1h === true);
  await run(c, f);
  check('the next minute: no second alert', f.alerts.length === 1);
  const cAcc = chat([{ text: 'mera balance kitna baki hai', ago: 70 }]);
  const rAcc = await run(cAcc, f);
  check('an unknown number asking for a balance -> flag only, no data', rAcc.outcome === 'flagged' && f.sent.length === 0, rAcc);
}

console.log('\nLinked retailer: dues only from his own tool, only to his own number');
{
  const calls = [];
  const tools = { getOutstanding: async (a) => { calls.push(a); return { ok: true, authorized: true, text: 'Your outstanding with Test Firm is ₹12,345 as of today.' }; } };
  const c = chat([{ text: 'kitna baki hai mera outstanding', ago: 75 }], { linked: true });
  const f = fakes({ tools, resolveIdentity: (p) => ({ status: 'linked', normalizedPhone: p, authorizedRetailerLedgerId: 'L1', authorizedRetailerName: 'Test Shop', authorizedFirm: 'Test Firm' }) });
  const r = await run(c, f);
  check('linked retailer on his own number -> replied with the tool text', r.outcome === 'replied' && (f.sent[0]?.body || '').includes('₹12,345'), r);
  check('the tool got the retailer\'s own identity', calls[0]?.identity?.authorizedRetailerLedgerId === 'L1' && calls[0]?.identity?.normalizedPhone === c.phone_normalized);
  check('Hinglish chat -> Hinglish prefix and ending', (f.sent[0]?.body || '').startsWith(SS.PREFIX_HI) && (f.sent[0]?.body || '').trim().endsWith(SS.SUFFIX_HI), f.sent[0]?.body);

  const calls2 = [];
  const c2 = chat([{ text: 'kitna baki hai mera outstanding', ago: 75 }], { linked: true });
  const f2 = fakes({ tools: { getOutstanding: async (a) => { calls2.push(a); return { ok: true, text: '₹99,999' }; } }, resolveIdentity: () => ({ status: 'linked', normalizedPhone: '+919111111111', authorizedRetailerLedgerId: 'L1' }) });
  const r2 = await run(c2, f2);
  check('identity of ANOTHER number -> no send, no tool call', f2.sent.length === 0 && calls2.length === 0 && r2.outcome === 'flagged', r2);
  const c3 = chat([{ text: 'kitna baki hai mera outstanding', ago: 75 }], { linked: true });
  const f3 = fakes({ tools: { getOutstanding: async () => ({ ok: true, text: '₹1' }) }, resolveIdentity: (p) => ({ status: 'linked', normalizedPhone: p, authorizedRetailerLedgerId: 'OTHER' }) });
  const r3 = await run(c3, f3);
  check('linked to a DIFFERENT retailer than the chat -> no send', f3.sent.length === 0 && r3.outcome === 'flagged', r3);
  const c4 = chat([{ text: 'kitna baki hai mera outstanding', ago: 75 }], { linked: true });
  const f4 = fakes({ tools: { getOutstanding: async () => ({ ok: false, text: 'Books are loading' }) }, resolveIdentity: (p) => ({ status: 'linked', normalizedPhone: p, authorizedRetailerLedgerId: 'L1' }) });
  const r4 = await run(c4, f4);
  check('the tool fails -> nothing made up, flag only', f4.sent.length === 0 && r4.outcome === 'flagged', r4);
}

console.log('\nSwitched off -> no auto-answer');
{
  const f = fakes();
  const c = owner(90);
  const r = await run(c, f, { ...S, staffSilentFallbackEnabled: false });
  check('setting off -> nothing sent', r.outcome === 'off' && f.sent.length === 0, r);
  const rBot = await run(c, f, { ...S, botMode: 'off' });
  check('bot switched off -> flag only', rBot.outcome === 'flagged' && rBot.reason === 'bot_switched_off' && f.sent.length === 0, rBot);
  const c2 = owner(90);
  SS.setAutoAnswerOff({ conversationId: c2.id, off: true, author: 'test' });
  const st = SS.chatState(Store.getConversation(c2.id), { settings: S, now: NOW });
  const r2 = await run(c2, f);
  check('"Don\'t auto-answer this chat" -> flag only', r2.outcome === 'flagged' && r2.reason === 'staff_turned_off_for_chat' && f.sent.length === 0, r2);
  check('the chat line has no auto-answer time when switched off', st.autoAnswerOff === true && st.autoAnswerAt === null, st);
  check('minutes setting is read (default 60, 90 honoured)', SS.settingsOf({}).minutes === 60 && SS.settingsOf({ staffSilentFallbackMinutes: 90 }).minutes === 90);
}

console.log('\nStaff, opted-out and odd numbers -> never');
{
  const f = fakes();
  const cs = chat([{ text: 'Find a shop near me in Pushkar', ago: 90 }], { phone: '+919000099999' });
  check('a staff number -> skipped', (await run(cs, f)).outcome === 'skipped' && f.sent.length === 0);
  const co = chat([{ text: 'Find a shop near me in Pushkar', ago: 90 }], { phone: '+919000088888' });
  check('an opted-out number -> skipped', (await run(co, f)).reason === 'opted_out' && f.sent.length === 0);
  const cstop = chat([{ text: 'Find a shop near me in Pushkar', ago: 95 }, { text: 'STOP', ago: 90 }]);
  check('"STOP" in the unanswered lines -> skipped', (await run(cstop, f)).reason === 'opted_out' && f.sent.length === 0);
  const cg = chat([{ text: 'Find a shop near me in Pushkar', ago: 90 }], { phone: '120363000000000000@g.us' });
  check('a group id -> skipped', (await run(cg, f)).reason === 'not_a_customer_number' && f.sent.length === 0);
  const cb = chat([{ text: 'Find a shop near me in Pushkar', ago: 90 }], { mode: 'bot', status: 'open' });
  check('a chat the bot still runs -> not touched', (await run(cb, f)).outcome === 'not_handed_over');
}

console.log('\nOwner lead alert: bell + one SMS per lead, digest past 5 in 10 minutes');
{
  const bells = []; const sms = [];
  const deps = { notify: (n) => bells.push(n), sendSms: async (o) => { sms.push(o); return { status: 'queued' }; }, users: [{ role: 'Admin', active: 1, mobile: '9000077777' }] };
  const settings = { ownerLeadAlertEnabled: true, ownerLeadAlertPhone: '' };
  const T0 = NOW + 100 * 24 * 60 * MIN; 
  const address = process.env.AVATAR_PUBLIC_APP_URL;
  delete process.env.AVATAR_PUBLIC_APP_URL;
  check('no web address saved: the alert says where to look, no broken link', LeadAlert.inboxLink(42) === 'WhatsApp Connect in the app', LeadAlert.inboxLink(42));
  process.env.AVATAR_PUBLIC_APP_URL = 'https://app.test-shop.in';
  const lead = { id: 900001, name: 'Sohan singh', town: 'Pushkar ajmer', kind: 'dealer', text: 'Retailer', phone: '+919000066666' };
  const a1 = await LeadAlert.alertNewLead({ lead, conversationId: 42, phone: '+919000066666', settings, now: T0, deps });
  const a2 = await LeadAlert.alertNewLead({ lead, conversationId: 42, phone: '+919000066666', settings, now: T0 + 1000, deps });
  check('first alert: bell + SMS', a1.bell === true && a1.sms === 'queued' && bells.length === 1 && sms.length === 1, a1);
  check('same lead again -> nothing more (1 SMS per lead)', a2.already === true && sms.length === 1 && bells.length === 1);
  check('the SMS says name, town, need, number and the inbox link', /New lead: Sohan singh, Pushkar ajmer, wants Retailer/.test(sms[0].body) && sms[0].body.includes('+919000066666') && sms[0].body.includes('https://app.test-shop.in/whatsapp-connect?c=42'), sms[0].body);
  check('the SMS goes to the Admin login\'s mobile (no number in code)', sms[0].to === '+919000077777');
  check('the bell is High, for Admin', bells[0].roleTarget === 'Admin' && bells[0].priority === 'High');
  for (let i = 2; i <= 7; i += 1) await LeadAlert.alertNewLead({ lead: { ...lead, id: 900000 + i, name: `Lead ${i}` }, conversationId: 42, settings, now: T0 + i * MIN, deps });
  check('7 leads in 10 minutes -> 5 SMS, the rest held', sms.length === 5 && bells.length === 7, { sms: sms.length, bells: bells.length });
  const early = await LeadAlert.flushDigest({ settings, now: T0 + 7 * MIN, deps });
  check('the digest waits for the burst to end', early.sent === false && sms.length === 5);
  const dig = await LeadAlert.flushDigest({ settings, now: T0 + 30 * MIN, deps });
  check('then one quiet digest SMS for the 2 held', dig.sent === true && dig.count === 2 && sms.length === 6 && /2 more new leads/.test(sms[5].body), dig);
  const again = await LeadAlert.flushDigest({ settings, now: T0 + 40 * MIN, deps });
  check('the digest is not sent twice', again.sent === false && sms.length === 6);
  const off = await LeadAlert.alertNewLead({ lead: { ...lead, id: 900099 }, settings: { ownerLeadAlertEnabled: false }, now: T0 + 50 * MIN, deps });
  check('switched off -> nothing', off.skipped === 'off' && sms.length === 6);
  const nophone = await LeadAlert.alertNewLead({ lead: { ...lead, id: 900098 }, settings, now: T0 + 60 * MIN, deps: { ...deps, users: [] } });
  check('no owner phone anywhere -> bell only, SMS marked no_phone', nophone.sms === 'no_phone' && sms.length === 6);
  check('a phone in the setting wins over the Admin login', LeadAlert.ownerPhone({ ownerLeadAlertPhone: '9000055555' }, deps.users) === '+919000055555');
  const w = await LeadAlert.alertChatWaiting({ conv: { id: 7, phone_normalized: '+919000044444', profile_name: 'Asha' }, messageId: 990001, waitedMinutes: 61, preview: 'Find a shop near me', autoAnswered: true, settings, now: T0 + 200 * MIN, deps });
  check('a chat waiting 1h+ -> one alert with the inbox link', w.sms === 'queued' && /waiting 61\+ min/.test(sms[6].body) && sms[6].body.includes('https://app.test-shop.in/whatsapp-connect?c=7'), sms[6]?.body);
  if (address === undefined) delete process.env.AVATAR_PUBLIC_APP_URL; else process.env.AVATAR_PUBLIC_APP_URL = address;

  const day0 = Math.floor((T0 + 10 * 24 * 60 * MIN) / 86_400_000) * 86_400_000; 
  const o1 = await LeadAlert.alertChatWaiting({ conv: { id: 8, phone_normalized: '+919000033333', profile_name: 'Old One' }, messageId: 990101, waitedMinutes: 7860, settings, now: day0, deps });
  const o2 = await LeadAlert.alertChatWaiting({ conv: { id: 8, phone_normalized: '+919000033333', profile_name: 'Old One' }, messageId: 990102, waitedMinutes: 7700, settings, now: day0 + MIN, deps });
  const o3 = await LeadAlert.alertChatWaiting({ conv: { id: 9, phone_normalized: '+919000022222', profile_name: 'Old Two' }, messageId: 990103, waitedMinutes: 1500, settings, now: day0 + 2 * MIN, deps });
  check('chats waiting over a day -> no SMS of their own', o1.sms === 'old' && o2.sms === 'old' && o3.sms === 'old' && sms.length === 7, { o1, n: sms.length });
  const before10 = await LeadAlert.flushOldDigest({ settings, now: day0 + 60 * MIN, deps }); 
  check('before 10 AM IST -> the summary waits', before10.sent === false && sms.length === 7, before10);
  const at10 = await LeadAlert.flushDigest({ settings, now: day0 + 280 * MIN, deps }); 
  check('from 10 AM -> one summary SMS naming 2 chats', sms.length === 8 && /2 WhatsApp chats waiting over a day/.test(sms[7].body) && /Old One/.test(sms[7].body) && /Old Two/.test(sms[7].body), sms[7]?.body);
  await LeadAlert.flushDigest({ settings, now: day0 + 300 * MIN, deps });
  check('the summary is not sent twice', sms.length === 8);
  const o4 = await LeadAlert.alertChatWaiting({ conv: { id: 10, phone_normalized: '+919000011111', profile_name: 'Old Three' }, messageId: 990104, waitedMinutes: 2000, settings, now: day0 + 320 * MIN, deps });
  await LeadAlert.flushOldDigest({ settings, now: day0 + 330 * MIN, deps });
  check('a later old chat the same day waits for tomorrow', o4.sms === 'old' && sms.length === 8);
  const next = await LeadAlert.flushOldDigest({ settings, now: day0 + 24 * 60 * MIN + 280 * MIN, deps });
  check('next day -> it goes in that summary', next.sent === true && sms.length === 9 && /1 WhatsApp chat waiting/.test(sms[8].body) && /Old Three/.test(sms[8].body), sms[8]?.body);
  const fresh = await LeadAlert.alertChatWaiting({ conv: { id: 11, phone_normalized: '+919000066666', profile_name: 'New' }, messageId: 990105, waitedMinutes: 90, settings, now: day0 + 2000 * MIN, deps });
  check('a chat waiting under a day still SMSes at once', fresh.sms === 'queued' && sms.length === 10);
}

console.log(`\nstaffSilentFallback: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
process.exit(0);
