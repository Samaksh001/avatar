import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../../appPaths.mjs';
import * as Store from './store.mjs';
import { buildAudience, saysZeroButOwes } from './audience.mjs';
import { sendSms, isConfigured } from '../smsProviderCore.mjs';
import { normalizePhone } from '../whatsappIdentity.mjs';
import { FIELDS } from './engine.mjs';

const SECRET = path.join(DATA_ROOT, 'sms-gateway.json');
const MAX_CHARS = 480; 
function gateway() { try { return JSON.parse(fs.readFileSync(SECRET, 'utf8')); } catch { return null; } }
export function gatewayStatus() {
  const g = gateway();
  return { configured: isConfigured(g), from: g?.fromNumber ? `…${String(g.fromNumber).slice(-4)}` : null };
}

const TOKENS = { name: 'ledger', firm: 'firm', town: 'place', salesman: 'salesman', outstanding: 'outstanding', overdue: 'overdue', overdueDays: 'overdueDays', lastBill: 'lastBill', today: 'today' };
export const tokenList = () => Object.keys(TOKENS);
export function renderSms(body, row) {
  return String(body || '').replace(/\{(\w+)\}/g, (m, k) => (TOKENS[k] && row ? String(FIELDS[TOKENS[k]].get(row) ?? '') : m));
}

export function saveSmsDraft({ id, title, body, recipients, note, source = 'staff', by }) {
  const list = Array.isArray(recipients) ? recipients.slice(0, 500) : [];
  if (!list.length) throw new Error('Add at least one recipient.');
  if (!String(body || '').trim() && !list.every((r) => r.text)) throw new Error('Write the message.');
  const optedOut = new Set(Store.listOptOuts().map((o) => o.phone));
  const audience = buildAudience({});
  const byLedger = new Map(audience.map((r) => [`${r.firm}\u001f${r.ledger.toLowerCase()}`, r]));
  const byName = new Map([...audience].sort((a, b) => a.outstanding - b.outstanding).map((r) => [r.ledger.toLowerCase(), r]));
  const wrongZero = saysZeroButOwes([...String(body || '').matchAll(/\{(\w+)\}/g)].map((m) => m[1]), () => audience);
  const seen = new Set();
  const rows = list.map((x) => {
    const ledger = String(x.ledger || '').trim();
    const fact = ledger ? (byLedger.get(`${x.firm}\u001f${ledger.toLowerCase()}`) || byName.get(ledger.toLowerCase())) : null;
    const ph = normalizePhone(x.phone || fact?.phone || '');
    const text = String(x.text || renderSms(body, fact)).trim();
    const base = { firm: fact?.firm || x.firm || null, ledger: fact?.ledger || ledger || null, phone: ph.valid ? ph.normalized : '', text, values: {} };
    if (!ph.valid) return { ...base, status: 'skipped', reason: 'no mobile number' };
    if (optedOut.has(ph.normalized)) return { ...base, status: 'skipped', reason: 'asked not to be messaged' };
    if (fact && !x.text && wrongZero(fact, ph.normalized)) return { ...base, status: 'skipped', reason: 'same number owes our other company' };
    if (seen.has(ph.normalized)) return { ...base, status: 'skipped', reason: 'same number twice' };
    if (/\{\w+\}/.test(text)) return { ...base, status: 'skipped', reason: 'a {field} could not be filled for this retailer' };
    if (text.length > MAX_CHARS) return { ...base, status: 'skipped', reason: `longer than ${MAX_CHARS} characters` };
    seen.add(ph.normalized);
    return { ...base, status: 'ready' };
  });
  const ready = rows.filter((r) => r.status === 'ready').length;
  let cid = id;
  if (cid) {
    const c = Store.getCampaign(cid);
    if (!c || c.channel !== 'sms') throw new Error('That SMS draft is gone.');
    if (c.status !== 'draft') throw new Error(`That SMS is ${c.status}.`);
    Store.updateCampaign(cid, { title: title || c.title, body: body || null, note: note ?? c.note });
  } else cid = Store.createCampaign({ channel: 'sms', title: title || `SMS to ${ready} people`, source, createdBy: by, body: body || null, note: note || null });
  Store.replaceRecipients(cid, rows);
  return { ok: true, id: cid, ready, skipped: rows.length - ready };
}

let sending = false;
export async function sendSmsNow(id, { by }) {
  const c = Store.getCampaign(id);
  if (!c || c.channel !== 'sms') throw new Error('That SMS draft is gone.');
  if (c.status !== 'draft') throw new Error(`That SMS is ${c.status}.`);
  const cfg = gateway();
  if (!isConfigured(cfg)) throw new Error('The phone SMS gateway is not set up on this server yet. Nothing was sent.');
  if (sending) throw new Error('Another SMS batch is going out; try again in a minute.');
  sending = true;
  Store.updateCampaign(id, { status: 'sending', decidedBy: by, decidedAt: new Date().toISOString() });
  const tally = { sent: 0, simulated: 0, failed: 0 };
  try {
    for (const r of Store.listRecipients(id)) {
      if (r.status !== 'ready') continue;
      const s = await sendSms({ to: r.phone, body: r.text, cfg });
      Store.markRecipient(r.id, { status: s.status, reason: s.error || null, providerMessageId: s.messageId || null });
      tally[s.status] = (tally[s.status] || 0) + 1;
    }
  } finally {
    Store.updateCampaign(id, { status: 'sent', sentAt: new Date().toISOString() });
    sending = false;
  }
  return { ok: true, ...tally };
}
