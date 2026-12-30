import { createHmac } from 'crypto';
import * as Secrets from './whatsappSecrets.mjs';
import * as Security from './whatsappWebhookSecurity.mjs';

let passed = 0;
const failures = [];
function check(name, condition) {
  if (condition) { passed++; console.log('  PASS', name); }
  else { failures.push(name); console.log('  FAIL', name); }
}

const challenge = Security.verifySubscription({ 'hub.mode': 'subscribe', 'hub.verify_token': 'right', 'hub.challenge': '12345' }, 'right');
check('valid GET challenge', challenge.ok && challenge.challenge === '12345');
check('wrong GET token denied', !Security.verifySubscription({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '12345' }, 'right').ok);
check('empty configured token denied', !Security.verifySubscription({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': '12345' }, '').ok);

const raw = Buffer.from('{"object":"whatsapp_business_account"}', 'utf8');
const signature = `sha256=${createHmac('sha256', 'app-secret').update(raw).digest('hex')}`;
check('valid POST signature', Security.verifySignature(raw, signature, 'app-secret'));
check('tampered body denied', !Security.verifySignature(Buffer.from('{}'), signature, 'app-secret'));
check('missing app secret denied', !Security.verifySignature(raw, signature, ''));
check('malformed signature denied', !Security.verifySignature(raw, 'sha256=nope', 'app-secret'));

const req = { originalUrl: '/api/whatsapp/webhook?hub.mode=subscribe' };
Security.captureRawBody(req, raw);
check('raw body captured only for exact webhook', Buffer.isBuffer(req.rawBody) && req.rawBody.equals(raw));
const otherReq = { originalUrl: '/api/dashboard' };
Security.captureRawBody(otherReq, raw);
check('other request body not retained', !otherReq.rawBody);

const messages = Security.extractInboundMessages({ entry: [
  { changes: [{ value: { contacts: [{ wa_id: '111', profile: { name: 'A' } }], messages: [{ id: 'm1', from: '111', type: 'text', text: { body: 'hello' } }, { id: 'm2', from: '222', type: 'button', button: { text: 'Menu' } }] } }] },
  { changes: [{ value: { contacts: [{ wa_id: '333', profile: { name: 'C' } }], messages: [{ id: 'm3', from: '333', type: 'interactive', interactive: { list_reply: { id: 'SAM_MENU_OUTSTANDING', title: 'Outstanding' } } }] } }] },
] });
check('all bundled messages extracted', messages.length === 3);
check('contact profile matched by phone', messages[0].profileName === 'A');
check('button and list text extracted', messages[1].text === 'Menu' && messages[2].text === 'Outstanding');
check('list reply preserves durable opaque row ID', messages[2].interactiveReplyId === 'SAM_MENU_OUTSTANDING');
const mediaMessages = Security.extractInboundMessages({ entry: [{ changes: [{ value: { messages: [
  { id: 'img-1', from: '111', type: 'image', image: { id: 'meta-image-id', mime_type: 'image/jpeg', caption: 'My fan is not working' } },
  { id: 'doc-1', from: '111', type: 'document', document: { id: 'meta-doc-id', mime_type: 'application/pdf', filename: 'bill.pdf', caption: 'Invoice attached' } },
] } }] }] });
check('image media ID and caption extracted without bytes', mediaMessages[0].media?.id === 'meta-image-id' && mediaMessages[0].text === 'My fan is not working');
check('document media filename and MIME extracted without bytes', mediaMessages[1].media?.filename === 'bill.pdf' && mediaMessages[1].media?.mimeType === 'application/pdf');

const callbackPayload = { entry: [{ changes: [
  { field: 'messages', value: { statuses: [
    { id: 'wamid.1', status: 'sent', timestamp: '1710000000', recipient_id: '919999999999' },
    { id: 'wamid.1', status: 'read', timestamp: '1710000002', recipient_id: '919999999999' },
    { id: 'wamid.2', status: 'failed', errors: [{ code: 131026, title: 'Message undeliverable', error_data: { details: 'Recipient unavailable' } }] },
  ] } },
  { field: 'message_template_status_update', value: {} },
] }] };
const statuses = Security.extractDeliveryStatuses(callbackPayload);
check('all bundled delivery statuses extracted', statuses.length === 3);
check('delivery status keeps provider id and recipient', statuses[1].providerMessageId === 'wamid.1' && statuses[1].recipientId === '919999999999');
check('provider failure is summarized safely', statuses[2].error.includes('131026') && statuses[2].error.includes('Recipient unavailable'));
const fields = Security.extractWebhookFields(callbackPayload);
check('webhook fields are distinct and complete', fields.length === 2 && fields.includes('messages') && fields.includes('message_template_status_update'));
const resolved = Secrets.resolveSecrets({ providerMode: 'cloud', phoneNumberId: 'file-phone', accessToken: 'file-token' }, { WHATSAPP_PHONE_ID: 'env-phone' });
check('environment overrides local secret file', resolved.phoneNumberId === 'env-phone' && resolved.accessToken === 'file-token');
const safe = Secrets.safeStatus({ ...resolved, appSecret: 'secret', verifyToken: 'verify', secretsFilePresent: true });
check('status is redacted', safe.phoneNumberId === '****hone' && safe.hasAccessToken && !JSON.stringify(safe).includes('file-token'));

console.log(`\n${passed} passed, ${failures.length} failed${failures.length ? ': ' + failures.join(', ') : ''}`);
process.exit(failures.length ? 1 : 0);
