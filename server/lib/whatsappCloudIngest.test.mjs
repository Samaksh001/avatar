import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';

const root = mkdtempSync(resolve(tmpdir(), 'avatar-wa-cloud-ingest-'));
process.env.AVATAR_DATA_ROOT = root;
writeFileSync(resolve(root, 'settings.json'), JSON.stringify({ nativeCloudEnabled: true }));
const { configureLocalMetaDb } = await import('./metaDbRuntime.mjs');
const dbPath = resolve(root, 'test-meta.db');
let db = null;
configureLocalMetaDb(() => { if (!db) db = new Database(dbPath); return db; });

const { pushInboundEventToCloud, drainCloudIngestOutbox } = await import('./whatsappCloudIngest.mjs');
const Store = await import('./whatsappStore.mjs');

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const originalFetch = global.fetch;
function mockFetchAlwaysFails() { global.fetch = async () => { throw new Error('simulated network failure'); }; }
function mockFetchAlwaysSucceeds() {
  global.fetch = async () => new Response(JSON.stringify({ ok: true, idempotent: false, conversationId: 1, messageId: 1 }), { status: 200, headers: { 'content-type': 'application/json' } });
}
function restoreFetch() { global.fetch = originalFetch; }

try {
  console.log('\nwhatsappCloudIngest: complete no-op when unconfigured');
  let fetchCalled = false;
  global.fetch = async () => { fetchCalled = true; throw new Error('should never be called'); };
  await pushInboundEventToCloud({ phoneNormalized: '+919000000099', eventId: 'wamid.unconfigured' });
  check('no fetch attempted while nativeCloudBaseUrl/CompanyId/SyncSecret are unset', fetchCalled === false);
  restoreFetch();

  process.env.NATIVE_CLOUD_BASE_URL = 'https://cloud.invalid.test';
  process.env.NATIVE_CLOUD_COMPANY_ID = 'TestCo';
  process.env.NATIVE_PREVIEW_SYNC_SECRET = 'test-secret-value';

  const conv = Store.upsertConversation({ phoneNormalized: '+919123450000', phoneRaw: '9123450000', profileName: 'Test Retailer' });
  const eventId = 'wamid.offline-retry-test';
  Store.addMessage({ conversationId: conv.id, direction: 'inbound', body: 'hello', messageType: 'text', waMessageId: eventId, author: 'retailer' });

  console.log('\nwhatsappCloudIngest: a failed push falls back to the durable local outbox');
  mockFetchAlwaysFails();
  await pushInboundEventToCloud({ phoneNormalized: '+919123450000', eventId });
  restoreFetch();
  const outboxRows = db.prepare('SELECT * FROM wa_cloud_ingest_outbox WHERE sent_at IS NULL').all();
  check('exactly one queued outbox row after a fully-failed push', outboxRows.length === 1, outboxRows);
  check('the queued event carries the real eventId', outboxRows[0] && JSON.parse(outboxRows[0].event_json).eventId === eventId, outboxRows[0]);

  console.log('\nwhatsappCloudIngest: a later successful drain delivers the queued event');
  mockFetchAlwaysSucceeds();
  const drained = await drainCloudIngestOutbox();
  restoreFetch();
  check('drainCloudIngestOutbox reports the row as drained', drained.drained === 1, drained);
  const remaining = db.prepare('SELECT * FROM wa_cloud_ingest_outbox WHERE sent_at IS NULL').all();
  check('no pending rows remain after a successful drain', remaining.length === 0, remaining);
  const sentRow = db.prepare('SELECT * FROM wa_cloud_ingest_outbox WHERE sent_at IS NOT NULL').get();
  check('the drained row is marked sent, not deleted (real audit trail)', !!sentRow, sentRow);

  console.log('\nwhatsappCloudIngest: a row that keeps failing stays queued, never silently dropped');
  const eventId2 = 'wamid.offline-retry-test-2';
  Store.addMessage({ conversationId: conv.id, direction: 'inbound', body: 'hello again', messageType: 'text', waMessageId: eventId2, author: 'retailer' });
  mockFetchAlwaysFails();
  await pushInboundEventToCloud({ phoneNormalized: '+919123450000', eventId: eventId2 });
  const firstDrainAttempt = await drainCloudIngestOutbox();
  restoreFetch();
  check('a still-failing drain reports zero drained, not a false success', firstDrainAttempt.drained === 0, firstDrainAttempt);
  const stillPending = db.prepare('SELECT * FROM wa_cloud_ingest_outbox WHERE sent_at IS NULL').all();
  check('the still-failing row remains queued with its attempt count and last error recorded', stillPending.length === 1 && stillPending[0].attempts > 0 && !!stillPending[0].last_error, stillPending[0]);
} finally {
  restoreFetch();
  delete process.env.NATIVE_CLOUD_BASE_URL;
  delete process.env.NATIVE_CLOUD_COMPANY_ID;
  delete process.env.NATIVE_PREVIEW_SYNC_SECRET;
  try { db?.close(); } catch {  }
  try { rmSync(root, { recursive: true, force: true }); } catch {  }
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('Failed:', fails.join(', ')); process.exitCode = 1; }
