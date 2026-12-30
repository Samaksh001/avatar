import * as WaStore from '../whatsappStore.mjs';
import * as Engine from './engine.mjs';

let pass = 0, fail = 0;
const check = (name, ok, extra) => { if (ok) pass++; else { fail++; console.log(`  FAILED: ${name}`, extra ?? ''); } };

Engine.saveRates({ ...Engine.rates(), freeServicePerMonth: 3, service: 0.115, gstPct: 18 });
const conv = WaStore.upsertConversation({ phoneNormalized: '919900000001', phoneRaw: '9900000001', profileName: 'Reply count test' });
const convId = conv.id ?? conv;
const reply = (status = 'sent', messageType = 'text') => WaStore.addMessage({ conversationId: convId, direction: 'outbound', body: 'ok', author: 'bot', status, messageType });

const before = Engine.serviceUsage().sent;
const notices = [];
const admins = [{ id: 1 }, { id: 2 }];
const run = () => Engine.checkServiceAlerts({ notify: (n) => notices.push(n), admins });

reply(); reply();
reply('failed');                
reply('sent', 'template');      
WaStore.addMessage({ conversationId: convId, direction: 'inbound', body: 'hi', author: 'retailer', status: 'received', messageType: 'text' });
let u = Engine.serviceUsage();
check('only sent free-form replies are counted', u.sent - before === 2, u);

Engine.saveRates({ ...Engine.rates(), freeServicePerMonth: u.sent + 2 });
check('under the free allowance: no notice', run().alerted.length === 0 && notices.length === 0);
u = Engine.serviceUsage();
check('free left is shown', u.freeLeft === 2 && u.billable === 0 && u.cost === 0, u);

reply(); reply();
let r = run();
check('the free replies are used up: one notice to each Admin', r.alerted.length === 1 && notices.length === 2, { r, notices: notices.length });
check('the notice is high priority and not a WhatsApp', notices.every((n) => n.priority === 'High' && n.module === 'WhatsApp costs'), notices[0]);
check('it says the free ones are used up', /free replies are used up/.test(notices[0].title), notices[0].title);
check('same step again: no second notice', run().alerted.length === 0 && notices.length === 2);

reply();
u = Engine.serviceUsage();
check('past the allowance each reply costs the rate + GST', u.billable === 1 && Math.abs(u.cost - 0.14) < 0.006, u);
check('one reply past 1,000 is not yet the next step', run().alerted.length === 0);

for (let i = 1; i < Engine.ALERT_EVERY; i++) reply();
r = run();
check('every 500 after: another notice, with the money so far', r.alerted.length >= 1 && notices.length >= 4 && /₹/.test(notices[notices.length - 1].message), { r, last: notices[notices.length - 1] });

console.log(`ownerSend serviceAlerts: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
