import { safeFetch } from './testRun.mjs';

const REQUEST_TIMEOUT_MS = 12_000;
const MAX_TEMPLATE_PAGES = 20;

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function mask(value) {
  const cleaned = text(value);
  return cleaned ? `****${cleaned.slice(-4)}` : '';
}

function maskPhone(value) {
  const cleaned = text(value).replace(/\D/g, '');
  return cleaned ? `******${cleaned.slice(-4)}` : '';
}

function safeError(error, sensitive = []) {
  let message = String(error?.message || error || 'Unknown Meta Graph error');
  const values = Array.isArray(sensitive) ? sensitive : [sensitive];
  for (const value of values.map(text).filter(Boolean)) message = message.split(value).join('[redacted]');
  return message;
}

async function graphRequest(pathOrUrl, {
  method = 'GET',
  body,
  secrets,
  authorizationToken,
  fetchImpl = globalThis.fetch,
} = {}) {
  const cfg = secrets;
  const token = text(authorizationToken) || cfg.accessToken;
  if (!token) throw new Error('WhatsApp access token is not configured');
  if (typeof fetchImpl !== 'function') throw new Error('Fetch is not available');
  fetchImpl = safeFetch(fetchImpl);

  const url = /^https?:\/\//i.test(pathOrUrl)
    ? pathOrUrl
    : `${cfg.graphBase}/${String(pathOrUrl).replace(/^\/+/, '')}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      method,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = data?.error?.message || data?.error?.error_user_msg || `Meta Graph HTTP ${response.status}`;
      throw new Error(detail);
    }
    return data;
  } catch (error) {
    if (error?.name === 'AbortError') throw new Error('Meta Graph request timed out');
    throw new Error(safeError(error, [token, cfg.accessToken, cfg.appSecret]));
  } finally {
    clearTimeout(timeout);
  }
}

async function listOwnedWabas({ secrets, fetchImpl }) {
  if (!secrets.businessId) return [];
  const data = await graphRequest(
    `${secrets.businessId}/owned_whatsapp_business_accounts?fields=id,name,account_review_status,business_verification_status&limit=100`,
    { secrets, fetchImpl },
  );
  return Array.isArray(data?.data) ? data.data : [];
}

async function listPhoneNumbers(wabaId, { secrets, fetchImpl }) {
  const data = await graphRequest(
    `${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,quality_rating,status&limit=100`,
    { secrets, fetchImpl },
  );
  return Array.isArray(data?.data) ? data.data : [];
}

export async function resolveWaba({ secrets, fetchImpl = globalThis.fetch }) {
  if (secrets.wabaId) {
    const phones = await listPhoneNumbers(secrets.wabaId, { secrets, fetchImpl });
    return { wabaId: secrets.wabaId, phones, discovered: false };
  }
  const accounts = await listOwnedWabas({ secrets, fetchImpl });
  for (const account of accounts) {
    const phones = await listPhoneNumbers(account.id, { secrets, fetchImpl });
    if (!secrets.phoneNumberId || phones.some((phone) => String(phone.id) === String(secrets.phoneNumberId))) {
      return { wabaId: String(account.id), phones, discovered: true };
    }
  }
  return { wabaId: '', phones: [], discovered: false };
}

async function subscriptionRows(wabaId, { secrets, fetchImpl }) {
  const data = await graphRequest(`${wabaId}/subscribed_apps`, { secrets, fetchImpl });
  return (Array.isArray(data?.data) ? data.data : []).map((row) => {
    const nested = row?.whatsapp_business_api_data;
    if (!nested || typeof nested !== 'object' || Array.isArray(nested)) return row;
    return {
      ...row,
      id: text(nested.id),
      name: text(nested.name),
    };
  });
}

async function appWebhookStatus({ secrets, fetchImpl }) {
  if (!secrets.appId || !secrets.appSecret) {
    return { checked: false, messagesFieldSubscribed: null, templateStatusFieldSubscribed: null, error: 'Meta App ID or App Secret is not configured' };
  }
  try {
    const appToken = `${secrets.appId}|${secrets.appSecret}`;
    const data = await graphRequest(`${secrets.appId}/subscriptions`, { secrets, fetchImpl, authorizationToken: appToken });
    const subscriptions = Array.isArray(data?.data) ? data.data : [];
    const waRows = subscriptions.filter((row) => String(row?.object) === 'whatsapp_business_account');
    const fields = new Set(waRows.flatMap((row) => (Array.isArray(row?.fields) ? row.fields : []))
      .map((field) => text(typeof field === 'string' ? field : field?.name)).filter(Boolean));
    return {
      checked: true,
      messagesFieldSubscribed: fields.has('messages'),
      templateStatusFieldSubscribed: fields.has('message_template_status_update'),
      error: '',
    };
  } catch (error) {
    return { checked: false, messagesFieldSubscribed: null, templateStatusFieldSubscribed: null, error: safeError(error, [secrets.accessToken, secrets.appSecret]) };
  }
}

export async function getMetaHealth({
  secrets,
  fetchImpl = globalThis.fetch,
}) {
  const checkedAt = new Date().toISOString();
  const base = {
    ok: false,
    configured: secrets.providerMode === 'cloud' && !!secrets.phoneNumberId && !!secrets.accessToken,
    checkedAt,
    waba: { configured: !!secrets.wabaId, discovered: false, id: mask(secrets.wabaId), name: '' },
    phone: { configured: !!secrets.phoneNumberId, matched: false, id: mask(secrets.phoneNumberId), displayPhone: '', verifiedName: '', status: '', qualityRating: '' },
    app: { configured: !!secrets.appId, subscribed: false, messagesFieldSubscribed: null, templateStatusFieldSubscribed: null, id: mask(secrets.appId), name: '', fieldCheckError: '' },
    subscriptionCount: 0,
    canRepair: false,
    warnings: [],
    error: '',
  };
  if (!base.configured) return { ...base, error: 'WhatsApp Cloud API credentials are incomplete' };
  try {
    const resolved = await resolveWaba({ secrets, fetchImpl });
    if (!resolved.wabaId) return { ...base, error: 'Could not resolve the WhatsApp Business Account for the configured phone number' };
    const wabaInfo = await graphRequest(
      `${resolved.wabaId}?fields=id,name,account_review_status,business_verification_status`,
      { secrets, fetchImpl },
    );
    const phones = resolved.phones.length ? resolved.phones : await listPhoneNumbers(resolved.wabaId, { secrets, fetchImpl });
    const phone = phones.find((row) => String(row.id) === String(secrets.phoneNumberId)) || null;
    const subscriptions = await subscriptionRows(resolved.wabaId, { secrets, fetchImpl });
    const app = secrets.appId ? subscriptions.find((row) => String(row.id) === String(secrets.appId)) : null;
    const webhook = await appWebhookStatus({ secrets, fetchImpl });
    const warnings = [];
    if (!phone) warnings.push('The configured phone-number ID is not attached to this WABA.');
    if (!secrets.appId) warnings.push('The Meta App ID is not saved, so the exact app subscription cannot be verified.');
    if (secrets.appId && !app) warnings.push('The Avatar Meta app is not subscribed to this WABA.');
    if (webhook.error) warnings.push(`Could not verify the app-level webhook fields: ${webhook.error}`);
    if (webhook.checked && !webhook.messagesFieldSubscribed) warnings.push('The Meta app webhook is not subscribed to the messages field.');
    return {
      ...base,
      ok: !!phone && !!app && webhook.messagesFieldSubscribed === true,
      waba: {
        configured: !!secrets.wabaId,
        discovered: resolved.discovered,
        id: mask(resolved.wabaId),
        name: text(wabaInfo?.name),
        accountReviewStatus: text(wabaInfo?.account_review_status),
        businessVerificationStatus: text(wabaInfo?.business_verification_status),
      },
      phone: {
        configured: true,
        matched: !!phone,
        id: mask(secrets.phoneNumberId),
        displayPhone: maskPhone(phone?.display_phone_number),
        verifiedName: text(phone?.verified_name),
        status: text(phone?.status),
        qualityRating: text(phone?.quality_rating),
      },
      app: {
        configured: !!secrets.appId,
        subscribed: !!app,
        messagesFieldSubscribed: webhook.messagesFieldSubscribed,
        templateStatusFieldSubscribed: webhook.templateStatusFieldSubscribed,
        id: mask(secrets.appId),
        name: text(app?.name),
        fieldCheckError: webhook.error,
      },
      subscriptionCount: subscriptions.length,
      canRepair: !!resolved.wabaId && !!secrets.appId && !!phone && !app,
      warnings,
      error: '',
      resolvedIds: { wabaId: resolved.wabaId },
    };
  } catch (error) {
    return { ...base, error: safeError(error, [secrets.accessToken, secrets.appSecret]) };
  }
}

function publicHealth(health) {
  const { resolvedIds, ...safe } = health || {};
  return safe;
}

export async function ensureWabaSubscription({
  secrets,
  fetchImpl = globalThis.fetch,
}) {
  const before = await getMetaHealth({ secrets, fetchImpl });
  const wabaId = before?.resolvedIds?.wabaId || secrets.wabaId;
  if (!wabaId) return { ok: false, repaired: false, health: publicHealth(before), error: before.error || 'WABA is not configured' };
  if (!secrets.appId) return { ok: false, repaired: false, health: publicHealth(before), error: 'Meta App ID is not configured' };
  if (!before.phone?.matched) return { ok: false, repaired: false, health: publicHealth(before), error: 'The configured phone-number ID is not attached to this WABA; refusing to subscribe the wrong account.' };
  if (before.app?.subscribed) return { ok: !!before.ok, repaired: false, alreadySubscribed: true, health: publicHealth(before), error: before.ok ? '' : 'The WABA is subscribed, but the app-level messages webhook field is not healthy.' };
  try {
    await graphRequest(`${wabaId}/subscribed_apps`, { method: 'POST', body: {}, secrets, fetchImpl });
    const after = await getMetaHealth({ secrets: { ...secrets, wabaId }, fetchImpl });
    return {
      ok: !!after.ok,
      repaired: !!after.app?.subscribed,
      alreadySubscribed: false,
      health: publicHealth(after),
      error: after.ok ? '' : (after.app?.subscribed
        ? 'The WABA subscription was repaired, but the app-level messages webhook field is not healthy.'
        : (after.error || 'Meta accepted the request but the app subscription was not visible afterward')),
      resolvedMetadata: { wabaId },
    };
  } catch (error) {
    return { ok: false, repaired: false, health: publicHealth(before), error: safeError(error, [secrets.accessToken, secrets.appSecret]) };
  }
}

export function normalizeMetaTemplate(row) {
  const components = Array.isArray(row?.components) ? row.components : [];
  const body = components.find((component) => String(component?.type).toUpperCase() === 'BODY');
  return {
    providerTemplateId: text(row?.id),
    name: text(row?.name),
    category: text(row?.category).toLowerCase() || 'utility',
    language: text(row?.language) || 'en',
    status: text(row?.status).toLowerCase() || 'pending',
    body: text(body?.text),
    rejectionReason: text(row?.rejection_reason || row?.reason),
    variables: components,
  };
}

export async function fetchMessageTemplates({
  secrets,
  fetchImpl = globalThis.fetch,
}) {
  const resolved = await resolveWaba({ secrets, fetchImpl });
  if (!resolved.wabaId) throw new Error('Could not resolve the WhatsApp Business Account');
  const rows = [];
  let after = '';
  let complete = false;
  for (let page = 0; page < MAX_TEMPLATE_PAGES; page += 1) {
    const query = new URLSearchParams({
      fields: 'id,name,status,category,language,components',
      limit: '100',
      ...(after ? { after } : {}),
    });
    const data = await graphRequest(`${resolved.wabaId}/message_templates?${query}`, { secrets, fetchImpl });
    rows.push(...(Array.isArray(data?.data) ? data.data : []));
    const next = text(data?.paging?.next);
    after = text(data?.paging?.cursors?.after);
    if (!next) { complete = true; break; }
    if (!after) throw new Error('Meta template pagination returned a next page without a cursor');
  }
  if (!complete) throw new Error(`Meta template sync exceeded the ${MAX_TEMPLATE_PAGES}-page safety limit; no local lifecycle state was changed`);
  return {
    ok: true,
    complete: true,
    wabaId: resolved.wabaId,
    rows: rows.map(normalizeMetaTemplate).filter((row) => row.providerTemplateId && row.name),
  };
}

export function redactHealth(health) {
  return publicHealth(health);
}
