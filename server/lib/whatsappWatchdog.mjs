import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import * as Secrets from './whatsappSecrets.mjs';
import { notify } from './iamDirectory.mjs';
import { safeFetch } from './testRun.mjs';
import { SET_ADDRESS_FIRST, whatsappWebhookUrl } from './webAddress.mjs';

const EVERY_MS = 30 * 60_000;
const FIRST_AFTER_MS = 2 * 60_000;
const TIMEOUT_MS = 12_000;
const TOKEN_WARN_DAYS = 14;
const STATE_FILE = path.join(DATA_ROOT, 'whatsapp-watchdog.json');

let last = null; 

async function getJson(url, fetchImpl) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body?.error) throw new Error(body?.error?.message || `HTTP ${res.status}`);
  return body;
}

export async function checkWhatsAppLink({ secrets = Secrets.loadSecrets(), fetchImpl = globalThis.fetch } = {}) {
  fetchImpl = safeFetch(fetchImpl);
  const checkedAt = new Date().toISOString();
  if (secrets.providerMode !== 'cloud') return { ok: true, skipped: 'WhatsApp is not switched on', problems: [], checkedAt };
  const problems = [];
  const add = (key, text) => problems.push({ key, text });
  const scrub = (e) => {
    let m = String(e?.message || e);
    for (const v of [secrets.accessToken, secrets.appSecret, secrets.verifyToken]) if (v) m = m.split(v).join('[hidden]');
    return m;
  };
  const graph = secrets.graphBase || 'https://graph.facebook.com/v25.0';
  const expected = whatsappWebhookUrl(secrets);
  if (!expected) add('address', SET_ADDRESS_FIRST);
  const appToken = encodeURIComponent(`${secrets.appId}|${secrets.appSecret}`);

  if (!secrets.accessToken || !secrets.phoneNumberId) add('keys', 'The WhatsApp keys are missing. Enter them in WhatsApp Connect, Settings.');
  if (!secrets.appId || !secrets.appSecret) add('keys', 'The Meta app id or app secret is missing, so the webhook cannot be checked.');

  if (secrets.accessToken && secrets.appId && secrets.appSecret) {
    try {
      const d = (await getJson(`${graph}/debug_token?input_token=${encodeURIComponent(secrets.accessToken)}&access_token=${appToken}`, fetchImpl)).data || {};
      if (!d.is_valid) add('token', `Meta says the WhatsApp token no longer works${d.error?.message ? ` (${d.error.message})` : ''}. Make a new system-user token in Meta and save it in WhatsApp Connect, Settings.`);
      else if (d.expires_at) {
        const days = Math.floor((d.expires_at * 1000 - Date.now()) / 86_400_000);
        if (days <= TOKEN_WARN_DAYS) add('token', `The WhatsApp token expires in ${days} day(s). Make a permanent system-user token in Meta.`);
      }
    } catch (e) { add('meta', `Could not ask Meta about the token: ${scrub(e)}`); }

    try {
      const subs = (await getJson(`${graph}/${secrets.appId}/subscriptions?access_token=${appToken}`, fetchImpl)).data || [];
      const wa = subs.find((s) => s.object === 'whatsapp_business_account');
      if (!wa) add('webhook', 'Meta has no webhook for WhatsApp at all, so no message reaches the bot.');
      else {
        if (expected && String(wa.callback_url || '').replace(/\/+$/, '') !== expected) add('webhook', `Meta sends WhatsApp messages to ${wa.callback_url}, not to this server (${expected}). Messages are being lost.`);
        if (wa.active === false) add('webhook', 'The WhatsApp webhook is switched off in Meta.');
        if (!(wa.fields || []).some((f) => (f?.name || f) === 'messages')) add('webhook', 'The WhatsApp webhook in Meta is not subscribed to "messages".');
      }
    } catch (e) { add('meta', `Could not ask Meta about the webhook: ${scrub(e)}`); }
  }

  if (secrets.accessToken && secrets.phoneNumberId) {
    try {
      const p = await getJson(`${graph}/${secrets.phoneNumberId}?fields=status,quality_rating&access_token=${encodeURIComponent(secrets.accessToken)}`, fetchImpl);
      if (p.status && p.status !== 'CONNECTED') add('phone', `Meta shows the WhatsApp number as ${p.status}, not CONNECTED.`);
      if (p.quality_rating === 'RED') add('phone', 'Meta rates the WhatsApp number RED: shops are blocking or reporting it.');
    } catch {  }
  }

  if (secrets.verifyToken && expected) {
    try {
      const u = `${expected}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(secrets.verifyToken)}&hub.challenge=watchdog`;
      const res = await fetchImpl(u, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      const text = await res.text();
      if (!res.ok || text.trim() !== 'watchdog') add('address', `${expected} does not answer Meta's check (HTTP ${res.status}). Check that your web address opens from a phone outside the office.`);
    } catch (e) { add('address', `${expected} cannot be reached: ${scrub(e)}`); }
  }

  return { ok: problems.length === 0, problems, checkedAt };
}

function readState() { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch { return {}; } }
function writeState(s) { try { fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); } catch {  } }

function report(result) {
  const state = readState();
  const today = result.checkedAt.slice(0, 10);
  const sent = state.sent || {};
  for (const p of result.problems) {
    const id = `${p.key}:${p.text.slice(0, 80)}`;
    if (sent[id] === today) continue;
    sent[id] = today;
    console.warn(`  WhatsApp watchdog: ${p.text}`);
    notify({ roleTarget: 'Admin', title: 'WhatsApp bot is not receiving messages', message: p.text, module: 'WhatsApp', entityType: 'whatsapp_link', entityId: p.key, priority: 'High' });
  }
  if (result.ok && state.failing) {
    console.log('  WhatsApp watchdog: link is healthy again');
    notify({ roleTarget: 'Admin', title: 'WhatsApp bot is receiving messages again', message: 'Meta, the token and the webhook address all check out.', module: 'WhatsApp', entityType: 'whatsapp_link', entityId: 'ok', priority: 'Normal' });
  }
  writeState({ sent: result.ok ? {} : sent, failing: !result.ok, lastCheck: result.checkedAt, lastOk: result.ok, problems: result.problems });
}

export function status() { return last || { checked: false }; }

export function startWhatsAppWatchdog() {
  const run = () => checkWhatsAppLink()
    .then((r) => { last = r; if (!r.skipped) report(r); })
    .catch((e) => console.warn(`  WhatsApp watchdog warning: ${e.message}`));
  setTimeout(run, FIRST_AFTER_MS).unref();
  setInterval(run, EVERY_MS).unref();
}
