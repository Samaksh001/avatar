import assert from 'node:assert/strict';
import {
  ensureWabaSubscription,
  fetchMessageTemplates,
  getMetaHealth,
  normalizeMetaTemplate,
} from './whatsappMetaAdmin.mjs';
import { resolveSecrets } from './whatsappSecrets.mjs';

let assertions = 0;
function check(value, message) { assertions += 1; assert.ok(value, message); }
function equal(actual, expected, message) { assertions += 1; assert.equal(actual, expected, message); }

const baseSecrets = {
  providerMode: 'cloud',
  phoneNumberId: '1260000338357735',
  accessToken: 'secret-token-never-return',
  verifyToken: 'verify',
  appSecret: 'app-secret',
  businessId: '637506082686355',
  wabaId: '1026546413257693',
  appId: '953880961044055',
  graphBase: 'https://graph.facebook.com/v25.0',
};

function response(data, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

{
  const resolved = resolveSecrets({}, {});
  equal(resolved.graphBase, 'https://graph.facebook.com/v25.0', 'current Graph version is the safe default');
}

{
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET' });
    if (String(url).includes('/' + baseSecrets.appId + '/subscriptions')) {
      return response({ data: [{ object: 'whatsapp_business_account', fields: [{ name: 'messages', version: 'v25.0' }, { name: 'message_template_status_update', version: 'v25.0' }] }] });
    }
    if (String(url).includes('/phone_numbers')) {
      return response({ data: [{ id: baseSecrets.phoneNumberId, display_phone_number: '+91 90000 00000', verified_name: 'Avatar', quality_rating: 'GREEN', status: 'CONNECTED' }] });
    }
    if (String(url).includes('/subscribed_apps')) {
      return response({ data: [{ whatsapp_business_api_data: { id: baseSecrets.appId, name: 'Avatar Bi intelligence' } }] });
    }
    return response({ id: baseSecrets.wabaId, name: 'Avatar', account_review_status: 'APPROVED' });
  };
  const health = await getMetaHealth({ secrets: baseSecrets, fetchImpl });
  check(health.ok, 'healthy Meta account is reported as ready');
  check(health.phone.matched, 'production phone belongs to the WABA');
  check(health.app.subscribed, 'expected app subscription is verified');
  check(health.app.messagesFieldSubscribed, 'app-level messages webhook field is verified');
  check(health.app.templateStatusFieldSubscribed, 'template lifecycle webhook field is verified');
  equal(health.phone.displayPhone, '******0000', 'phone is masked');
  check(!JSON.stringify(health).includes(baseSecrets.accessToken), 'health never leaks the access token');
  check(calls.every((call) => !call.url.includes(baseSecrets.accessToken)), 'token is never placed in a URL');
}

{
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes(`/${baseSecrets.appId}/subscriptions`)) return response({ data: [{ object: 'whatsapp_business_account', fields: [{ name: 'message_template_status_update' }] }] });
    if (u.includes('/phone_numbers')) return response({ data: [{ id: baseSecrets.phoneNumberId }] });
    if (u.includes('/subscribed_apps')) return response({ data: [{ whatsapp_business_api_data: { id: baseSecrets.appId, name: 'Avatar Bi intelligence' } }] });
    return response({ id: baseSecrets.wabaId, name: 'Avatar' });
  };
  const health = await getMetaHealth({ secrets: baseSecrets, fetchImpl });
  check(!health.ok, 'WABA subscription alone is not reported healthy when messages field is missing');
  check(health.warnings.some((warning) => warning.includes('messages field')), 'missing messages field has an actionable warning');
}
{
  let subscribed = false;
  let postCount = 0;
  const fetchImpl = async (url, options = {}) => {
    const u = String(url);
    if (u.includes('/' + baseSecrets.appId + '/subscriptions')) return response({ data: [{ object: 'whatsapp_business_account', fields: [{ name: 'messages' }, { name: 'message_template_status_update' }] }] });
    if (u.includes('/phone_numbers')) return response({ data: [{ id: baseSecrets.phoneNumberId }] });
    if (u.includes('/subscribed_apps') && options.method === 'POST') {
      subscribed = true;
      postCount += 1;
      return response({ success: true });
    }
    if (u.includes('/subscribed_apps')) {
      return response({ data: subscribed ? [{ whatsapp_business_api_data: { id: baseSecrets.appId, name: 'Avatar Bi intelligence' } }] : [] });
    }
    return response({ id: baseSecrets.wabaId, name: 'Avatar' });
  };
  const repaired = await ensureWabaSubscription({ secrets: baseSecrets, fetchImpl });
  check(repaired.ok, 'missing WABA subscription is repaired');
  check(repaired.repaired, 'repair is reported');
  equal(postCount, 1, 'repair uses exactly one POST');
  const idempotent = await ensureWabaSubscription({ secrets: baseSecrets, fetchImpl });
  check(idempotent.alreadySubscribed, 'second repair is idempotent');
  equal(postCount, 1, 'already-subscribed state makes no second POST');
}

{
  const normalized = normalizeMetaTemplate({
    id: 'tpl-1',
    name: 'order_ready',
    status: 'APPROVED',
    category: 'UTILITY',
    language: 'en_US',
    components: [{ type: 'BODY', text: 'Your order is ready.' }],
  });
  equal(normalized.status, 'approved', 'template status is normalized');
  equal(normalized.body, 'Your order is ready.', 'body component is extracted');

  let page = 0;
  const fetchImpl = async (url) => {
    if (String(url).includes('/phone_numbers')) return response({ data: [{ id: baseSecrets.phoneNumberId }] });
    page += 1;
    if (page === 1) return response({ data: [{ id: '1', name: 'first', status: 'APPROVED', language: 'en_US', components: [] }], paging: { cursors: { after: 'next' }, next: 'https://example.invalid/next' } });
    return response({ data: [{ id: '2', name: 'second', status: 'PAUSED', language: 'hi', components: [] }] });
  };
  const result = await fetchMessageTemplates({ secrets: baseSecrets, fetchImpl });
  equal(result.rows.length, 2, 'template pagination keeps every provider template');
  equal(result.rows[1].status, 'paused', 'provider lifecycle status is preserved');
}

console.log(`WhatsApp Meta admin tests passed (${assertions} assertions).`);
