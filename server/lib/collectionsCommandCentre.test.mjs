import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Collections from './collectionsCommandCentre.mjs';
import * as CreditStore from './creditControlStore.mjs';
import * as VoiceCalls from './voiceCallEngine.mjs';

Collections.configureCollectionVoiceStarter(VoiceCalls.start);

let failed = 0;
const check = (label, value) => { if (!value) { failed++; console.error(`FAIL ${label}`); } else console.log(`PASS ${label}`); };
const firm = 'Alpha Electricals Testing';
const later = new Date(Date.now() + 60 * 60 * 1000).toISOString();
const promiseDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const scheduled = Collections.schedule({ firm, retailerLedgerName: 'Collections Test Retailer', phone: '9555555555', scheduledAt: later, attempts: 3, script: 'Approved test reminder', author: 'test' });
check('schedules a firm-scoped collection call', scheduled.ok && Collections.listQueue({ firm }).rows.some((row) => row.id === scheduled.id));
check('does not expose the queue item to another firm', !Collections.listQueue({ firm: 'Beta Pipes Testing' }).rows.some((row) => row.id === scheduled.id));
const retry = Collections.recordDisposition({ firm, queueId: scheduled.id, disposition: 'unanswered', note: 'test no answer' });
check('creates the next retry attempt after no answer', retry.ok && retry.retryScheduled && Collections.listQueue({ firm }).rows.some((row) => row.id === retry.retryQueueId && row.attempt_no === 2));
const dispute = Collections.recordDisposition({ firm, queueId: retry.retryQueueId, disposition: 'dispute', note: 'Customer disputes invoice' });
check('opens dispute review and stops scheduled retries', dispute.ok && dispute.collectionsPaused && Collections.listQueue({ firm }).rows.some((row) => row.id === retry.retryQueueId && row.status === 'Needs review'));

const promiseQueue = Collections.schedule({ firm, retailerLedgerName: 'Promise Test Retailer', phone: '9666666666', scheduledAt: later, attempts: 3, script: 'Approved promise test', author: 'test' });
const promise = Collections.recordDisposition({ firm, queueId: promiseQueue.id, disposition: 'promise', note: 'Captured from test call', promise: { amount: 25000, date: promiseDate } });
check('creates a pending canonical promise and completes the call queue', promise.ok && promise.promiseId && CreditStore.getPromise(promise.promiseId)?.approval_status === 'Pending' && Collections.listQueue({ firm }).rows.some((row) => row.id === promiseQueue.id && row.status === 'Completed'));

Collections.upsertContactPreference({ firm, retailerLedgerName: 'DNC Test Retailer', doNotCall: true, author: 'test' });
check('blocks scheduling for do-not-call customer', !Collections.schedule({ firm, retailerLedgerName: 'DNC Test Retailer', phone: '9777777777', scheduledAt: later, author: 'test' }).ok);
Collections.upsertContactPreference({ firm, retailerLedgerName: 'WhatsApp Preferred Retailer', preferredChannel: 'whatsapp', author: 'test' });
check('blocks voice scheduling when WhatsApp is preferred', !Collections.schedule({ firm, retailerLedgerName: 'WhatsApp Preferred Retailer', phone: '9888888888', scheduledAt: later, author: 'test' }).ok);

const callQueue = Collections.schedule({ firm, retailerLedgerName: 'Call Now Test Retailer', phone: '9999999999', scheduledAt: later, script: 'Approved call-now simulation', author: 'test' });
const called = await Collections.callNow({ firm, id: callQueue.id, author: 'test' });
check('starts only a simulated provider session from Call now', called.ok && called.voiceCallId && Collections.listQueue({ firm }).rows.some((row) => row.id === callQueue.id && row.status === 'In progress'));

const dialQueue = Collections.schedule({ firm, retailerLedgerName: 'Dialled By Staff Retailer', phone: '9777777777', scheduledAt: later, author: 'test' });
const dialled = Collections.callNow({ firm, id: dialQueue.id, author: 'test', dialled: true });
const dialledRow = Collections.listQueue({ firm }).rows.find((row) => row.id === dialQueue.id);
check('records a staff-dialled call without starting any voice session', dialled.ok && dialled.dialled && !dialled.voiceCallId && dialledRow?.status === 'In progress' && !dialledRow?.voice_call_id);
check('a dialled call cannot be dialled twice', !Collections.callNow({ firm, id: dialQueue.id, author: 'test', dialled: true }).ok);

const campaign = Collections.createCampaign({ firm, name: 'Scheduled Collection Test', filters: { minOverdue: 1e15 }, scheduledAt: new Date(Date.now() - 1000).toISOString(), autoLaunch: true, author: 'test' });
const scheduler = Collections.runScheduledCampaigns();
check('auto-launches only an explicitly scheduled campaign', campaign.ok && scheduler.launched >= 1 && Collections.listCampaigns({ firm }).rows.some((row) => row.id === campaign.id && row.status === 'Active' && row.last_launch_at));
check('rejects cross-firm queue mutation', !Collections.pauseQueue({ firm: 'Beta Pipes Testing', id: callQueue.id, reason: 'cross-firm test', author: 'test' }).ok);
if (failed) process.exit(1);
