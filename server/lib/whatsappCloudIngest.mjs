import { loadSettings } from '../config.mjs';
import { cloudSendingEnabled } from './cloudSwitch.mjs';
import { openMetaDb } from './metaDbRuntime.mjs';
import * as Store from './whatsappStore.mjs';
import { companyIdFromName, signBridgeRequest, randomSecret } from '../../cloud/shared/bridgeProtocol.mjs';

const INGEST_PATH = '/api/native/bridge/whatsapp/ingest-event';
const MAX_IMMEDIATE_ATTEMPTS = 2;
const MAX_OUTBOX_ATTEMPTS = 20;

export function config() {
  const settings = loadSettings();
  const baseUrl = String(settings.nativeCloudBaseUrl || process.env.NATIVE_CLOUD_BASE_URL || '').trim().replace(/\/+$/, '');
  const secret = String(settings.nativeCloudSyncSecret || process.env.NATIVE_PREVIEW_SYNC_SECRET || '').trim();
  const singleCompanyId = String(settings.nativeCloudCompanyId || process.env.NATIVE_CLOUD_COMPANY_ID || '').trim();
  const companyMap = (settings.nativeCloudCompanyMap && typeof settings.nativeCloudCompanyMap === 'object' && !Array.isArray(settings.nativeCloudCompanyMap))
    ? settings.nativeCloudCompanyMap : {};
  const configured = cloudSendingEnabled() && !!(baseUrl && secret && (singleCompanyId || Object.keys(companyMap).length));
  return { baseUrl, secret, singleCompanyId, companyMap, configured };
}

export function companyIdForFirm(firm, cfg) {
  if (firm && cfg.companyMap[firm]) return String(cfg.companyMap[firm]).trim();
  if (firm) { try { return companyIdFromName(firm); } catch {  } }
  if (cfg.companyMap.default) return String(cfg.companyMap.default).trim();
  return cfg.singleCompanyId;
}

let outboxDb = null;
function db() {
  if (outboxDb) return outboxDb;
  outboxDb = openMetaDb();
  outboxDb.exec(`
    CREATE TABLE IF NOT EXISTS wa_cloud_ingest_outbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_json TEXT NOT NULL,
      company_id TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      created_at TEXT NOT NULL,
      sent_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_wa_cloud_outbox_pending ON wa_cloud_ingest_outbox(sent_at, attempts);
  `);
  const cols = outboxDb.prepare("PRAGMA table_info(wa_cloud_ingest_outbox)").all().map((c) => c.name);
  if (!cols.includes('company_id')) outboxDb.exec('ALTER TABLE wa_cloud_ingest_outbox ADD COLUMN company_id TEXT');
  return outboxDb;
}

async function postEvent(event, companyId, { baseUrl, secret }) {
  const rawBody = JSON.stringify({ companyId, event });
  const timestamp = String(Date.now());
  const nonce = randomSecret(20);
  const signature = await signBridgeRequest({ secret, method: 'POST', path: INGEST_PATH, timestamp, nonce, rawBody });
  const response = await fetch(`${baseUrl}${INGEST_PATH}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-avatar-timestamp': timestamp, 'x-avatar-nonce': nonce, 'x-avatar-signature': signature },
    body: rawBody,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok === false) throw new Error(payload?.error || `Cloud ingestion returned HTTP ${response.status}`);
  return payload;
}

function buildEventFromLocalState({ phoneNormalized, eventId }) {
  const inbound = Store.getMessageByProviderId(eventId);
  if (!inbound) return null;
  const conv = Store.getConversation(inbound.conversation_id);
  if (!conv) return null;
  const identity = conv.identity_status && conv.identity_status !== 'unknown'
    ? { status: conv.identity_status, authorizedFirm: conv.firm, authorizedRetailerLedgerId: conv.retailer_ledger_id, authorizedRetailerName: conv.retailer_ledger_name }
    : null;
  const outboundReplies = Store.listMessages(conv.id)
    .filter((m) => m.direction === 'outbound' && m.in_reply_to === inbound.id)
    .slice(0, 5)
    .map((m) => ({ body: m.body, author: m.author || 'bot' }));
  const draft = Store.getOrderDraftBySourceMessage(inbound.id);
  return {
    eventId,
    phoneNormalized,
    phoneRaw: conv.phone_raw || null,
    profileName: conv.profile_name || null,
    identity,
    inboundBody: inbound.body || '',
    inboundMessageType: inbound.message_type || 'text',
    outboundReplies,
    orderIntentText: draft ? draft.source_text : null,
  };
}

export async function pushInboundEventToCloud({ phoneNormalized, eventId }) {
  const cfg = config();
  if (!cfg.configured) return; 
  let event;
  try { event = buildEventFromLocalState({ phoneNormalized, eventId }); }
  catch (error) { console.error('[whatsapp cloud ingest] could not read back local state', error); return; }
  if (!event) return;
  const companyId = companyIdForFirm(event.identity?.authorizedFirm, cfg);
  if (!companyId) {
    console.warn(`[whatsapp cloud ingest] no cloud company mapping for firm "${event.identity?.authorizedFirm || '(unlinked)'}" -- skipping cloud push for this event; add it to nativeCloudCompanyMap (or set a "default")`);
    return;
  }

  for (let attempt = 0; attempt < MAX_IMMEDIATE_ATTEMPTS; attempt += 1) {
    try { await postEvent(event, companyId, cfg); return; }
    catch (error) {
      if (attempt === MAX_IMMEDIATE_ATTEMPTS - 1) {
        try {
          db().prepare('INSERT INTO wa_cloud_ingest_outbox (event_json, company_id, attempts, last_error, created_at) VALUES (?,?,0,?,?)')
            .run(JSON.stringify(event), companyId, String(error?.message || error), new Date().toISOString());
        } catch (queueError) { console.error('[whatsapp cloud ingest] could not queue event to the local outbox', queueError); }
      } else {
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  }
}

export async function drainCloudIngestOutbox({ limit = 20 } = {}) {
  const cfg = config();
  if (!cfg.configured) return { drained: 0 };
  let rows;
  try { rows = db().prepare('SELECT * FROM wa_cloud_ingest_outbox WHERE sent_at IS NULL AND attempts < ? ORDER BY id ASC LIMIT ?').all(MAX_OUTBOX_ATTEMPTS, limit); }
  catch (error) { console.error('[whatsapp cloud ingest] could not read the local outbox', error); return { drained: 0 }; }
  let drained = 0;
  for (const row of rows) {
    let event;
    try { event = JSON.parse(row.event_json); } catch { db().prepare('UPDATE wa_cloud_ingest_outbox SET sent_at=?, last_error=? WHERE id=?').run(new Date().toISOString(), 'Corrupt outbox row, discarded', row.id); continue; }
    const companyId = row.company_id || companyIdForFirm(event.identity?.authorizedFirm, cfg);
    if (!companyId) { db().prepare('UPDATE wa_cloud_ingest_outbox SET attempts=attempts+1, last_error=? WHERE id=?').run('No cloud company mapping for this event\'s firm', row.id); continue; }
    try {
      await postEvent(event, companyId, cfg);
      db().prepare('UPDATE wa_cloud_ingest_outbox SET sent_at=?, attempts=attempts+1 WHERE id=?').run(new Date().toISOString(), row.id);
      drained += 1;
    } catch (error) {
      db().prepare('UPDATE wa_cloud_ingest_outbox SET attempts=attempts+1, last_error=? WHERE id=?').run(String(error?.message || error), row.id);
    }
  }
  return { drained, checked: rows.length };
}
