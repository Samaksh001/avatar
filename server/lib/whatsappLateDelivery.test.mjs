import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-wa-late-'));
process.env.AVATAR_DATA_ROOT = tmpRoot;
await import('./metaDb.mjs');
const Security = await import('./whatsappWebhookSecurity.mjs');
const Store = await import('./whatsappStore.mjs');
const WA = await import('./whatsappConnect.mjs');

let pass = 0; const fails = [];
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, extra); } };

console.log('\n--- Meta\'s send time is kept ---');
const sec = Math.floor(Date.now() / 1000) - 3600;
const rows = Security.extractInboundMessages({ entry: [{ changes: [{ value: { contacts: [{ wa_id: '919999900011', profile: { name: 'T' } }], messages: [{ from: '919999900011', id: 'wamid.late1', timestamp: String(sec), type: 'text', text: { body: 'Hi' } }] } }] }] });
check('sentAt is the message timestamp in ms', rows[0]?.sentAt === sec * 1000, JSON.stringify(rows[0]));
const noTs = Security.extractInboundMessages({ entry: [{ changes: [{ value: { messages: [{ from: '919999900011', id: 'wamid.x', type: 'text', text: { body: 'Hi' } }] } }] }] });
check('no timestamp -> sentAt null (treated as fresh)', noTs[0]?.sentAt === null);

const outbound = (conversationId) => Store.listMessages(conversationId).filter((m) => m.direction === 'outbound');

console.log('\n--- a message 4 days late ---');
const old = await WA.ingestInbound({ from: '+919999900012', text: 'Hi.', waMessageId: 'wamid.friday', sentAt: Date.now() - 4 * 86400_000 });
check('not answered by the bot', old.botReplied === false && old.late === true && old.intent === 'late_delivery');
check('kept in the inbox', Store.listMessages(old.conversationId).some((m) => m.direction === 'inbound' && m.body === 'Hi.'));
check('nothing sent', outbound(old.conversationId).length === 0);
check('no handover (past WhatsApp\'s 24-hour window)', !Store.pendingHandoverForConversation(old.conversationId));

console.log('\n--- a message 3 hours late ---');
const hours = await WA.ingestInbound({ from: '+919999900013', text: 'rate batao', waMessageId: 'wamid.3h', sentAt: Date.now() - 3 * 3600_000 });
check('not answered by the bot', hours.botReplied === false && hours.late === true);
check('nothing sent', outbound(hours.conversationId).length === 0);
check('handed to a person (still inside the 24-hour window)', !!Store.pendingHandoverForConversation(hours.conversationId));

console.log('\n--- retried within 15 minutes (a restart) ---');
const restart = await WA.ingestInbound({ from: '+919999900014', text: 'Hi', waMessageId: 'wamid.restart', sentAt: Date.now() - 4 * 60_000 });
check('answered normally', !restart.late && restart.intent !== 'late_delivery');

console.log('\n--- a message with no send time ---');
const plain = await WA.ingestInbound({ from: '+919999900015', text: 'Hi', waMessageId: 'wamid.nots' });
check('answered normally', !plain.late && plain.intent !== 'late_delivery');

console.log(`\n${pass} passed, ${fails.length} failed`);
try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {  }
process.exit(fails.length ? 1 : 0);
