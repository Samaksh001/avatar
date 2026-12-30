import { createHmac, timingSafeEqual } from 'crypto';

export const WEBHOOK_PATH = '/api/whatsapp/webhook';

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''), 'utf8');
  const b = Buffer.from(String(right || ''), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function isWebhookRequest(req) {
  const url = String(req?.originalUrl || req?.url || '').split('?')[0].replace(/\/+$/, '');
  return url === WEBHOOK_PATH;
}

const RAZORPAY_HOOK = '/api/retailer/razorpay-hook';
export function captureRawBody(req, buffer) {
  const isRazorpay = String(req?.originalUrl || req?.url || '').split('?')[0] === RAZORPAY_HOOK;
  if ((isWebhookRequest(req) || isRazorpay) && Buffer.isBuffer(buffer)) req.rawBody = Buffer.from(buffer);
}

export function verifySubscription(query = {}, expectedToken = '') {
  const mode = String(query['hub.mode'] || '');
  const suppliedToken = String(query['hub.verify_token'] || '');
  const challenge = query['hub.challenge'];
  const ok = mode === 'subscribe' && !!expectedToken && challenge != null && safeEqual(suppliedToken, expectedToken);
  return { ok, challenge: ok ? String(challenge) : '' };
}

export function expectedSignature(rawBody, appSecret) {
  if (!Buffer.isBuffer(rawBody) || !appSecret) return '';
  return `sha256=${createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
}

export function verifySignature(rawBody, suppliedSignature, appSecret) {
  if (!Buffer.isBuffer(rawBody) || !appSecret || !/^sha256=[a-f0-9]{64}$/i.test(String(suppliedSignature || ''))) return false;
  return safeEqual(String(suppliedSignature).toLowerCase(), expectedSignature(rawBody, appSecret).toLowerCase());
}

function messageText(message) {
  return message?.text?.body
    || message?.button?.text
    || message?.interactive?.button_reply?.title
    || message?.interactive?.list_reply?.title
    || message?.image?.caption
    || message?.document?.caption
    || '';
}
function interactiveReplyId(message) {
  return message?.interactive?.button_reply?.id
    || message?.interactive?.list_reply?.id
    || null;
}

export function extractInboundMessages(payload = {}) {
  const rows = [];
  for (const entry of Array.isArray(payload.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const value = change?.value || {};
      const contacts = new Map((Array.isArray(value.contacts) ? value.contacts : []).map((contact) => [String(contact?.wa_id || ''), contact]));
      for (const message of Array.isArray(value.messages) ? value.messages : []) {
        if (!message?.from || !message?.id) continue;
        const contact = contacts.get(String(message.from)) || value.contacts?.[0] || null;
        const cart = message.type === 'order' && Array.isArray(message.order?.product_items) ? {
          catalogId: message.order.catalog_id ? String(message.order.catalog_id) : null,
          note: message.order.text ? String(message.order.text).slice(0, 500) : '',
          items: message.order.product_items.slice(0, 200).map((it) => ({ name: String(it?.product_retailer_id || ''), qty: Number(it?.quantity) || 0 })).filter((it) => it.name && it.qty > 0),
        } : null;
        rows.push({
          from: String(message.from),
          profileName: contact?.profile?.name || null,
          text: cart ? `[WhatsApp cart: ${cart.items.length} item${cart.items.length === 1 ? '' : 's'}]${cart.note ? ` ${cart.note}` : ''}` : messageText(message),
          cart,
          interactiveReplyId: interactiveReplyId(message),
          messageType: String(message.type || 'text'),
          location: message.type === 'location' && Number.isFinite(Number(message.location?.latitude)) ? { lat: Number(message.location.latitude), lng: Number(message.location.longitude), name: message.location.name ? String(message.location.name).slice(0, 120) : null } : null,
          media: (() => { const media = message?.image || message?.document || null; return media?.id ? { id: String(media.id), filename: media.filename || null, mimeType: media.mime_type || null } : null; })(),
          waMessageId: String(message.id),
          sentAt: Number(message.timestamp) > 0 ? Number(message.timestamp) * 1000 : null,
        });
      }
    }
  }
  return rows;
}
function providerError(status) {
  const errors = Array.isArray(status?.errors) ? status.errors : [];
  if (!errors.length) return '';
  return errors.map((error) => [
    error?.code,
    error?.title || error?.message,
    error?.error_data?.details,
  ].filter(Boolean).join(': ')).filter(Boolean).join('; ');
}

export function extractDeliveryStatuses(payload = {}) {
  const rows = [];
  for (const entry of Array.isArray(payload.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const statuses = Array.isArray(change?.value?.statuses) ? change.value.statuses : [];
      for (const status of statuses) {
        if (!status?.id || !status?.status) continue;
        rows.push({
          providerMessageId: String(status.id),
          status: String(status.status).toLowerCase(),
          timestamp: status.timestamp ? String(status.timestamp) : null,
          recipientId: status.recipient_id ? String(status.recipient_id) : null,
          error: providerError(status),
        });
      }
    }
  }
  return rows;
}

export function extractWebhookFields(payload = {}) {
  const fields = new Set();
  for (const entry of Array.isArray(payload.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      if (change?.field) fields.add(String(change.field));
    }
  }
  return [...fields];
}
