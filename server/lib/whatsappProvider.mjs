import fs from 'node:fs';
import path from 'node:path';
import { brandText } from './companyProfileCore.mjs';
import * as Secrets from './whatsappSecrets.mjs';
import { underTest } from './testRun.mjs';

function resolve(cfg = {}) {
  const local = Secrets.loadSecrets();
  return {
    mode: cfg.providerMode || local.providerMode || 'off',
    phoneNumberId: cfg.phoneNumberId || local.phoneNumberId || '',
    token: cfg.accessToken || local.accessToken || '',
    verifyToken: cfg.verifyToken || local.verifyToken || '',
    graphBase: cfg.graphBase || local.graphBase,
    configError: local.configError || '',
  };
}

export function isConfigured(cfg) {
  if (underTest()) return false; 
  const c = resolve(cfg);
  return c.mode === 'cloud' && !!c.phoneNumberId && !!c.token;
}

export function status(cfg) {
  const c = resolve(cfg);
  const secretStatus = Secrets.safeStatus(Secrets.loadSecrets());
  return {
    ...secretStatus,
    mode: c.mode,
    configured: isConfigured(cfg),
    phoneNumberId: c.phoneNumberId ? `****${c.phoneNumberId.slice(-4)}` : '',
    hasAccessToken: !!c.token,
    hasToken: !!c.token,
    configError: c.configError,
  };
}

export async function sendText({ to, body: written, cfg }) {
  const body = brandText(written);
  if (!isConfigured(cfg)) return { status: 'simulated', providerMessageId: null };
  const c = resolve(cfg);
  try {
    const res = await fetch(`${c.graphBase}/${c.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.token}` },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: String(to).replace('+', ''), type: 'text', text: { body } }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 'failed', error: data?.error?.message || `HTTP ${res.status}` };
    return { status: 'sent', providerMessageId: data?.messages?.[0]?.id || null };
  } catch (error) {
    return { status: 'failed', error: String(error?.message || error) };
  }
}

function validateInteractiveList(menu) {
  const sections = Array.isArray(menu?.sections) ? menu.sections : [];
  const rows = sections.flatMap((section) => Array.isArray(section?.rows) ? section.rows : []);
  const body = String(menu?.body || '').trim();
  const buttonText = String(menu?.buttonText || '').trim();
  if (!body || !buttonText) return 'Interactive menu needs body text and a button label.';
  if (body.length > 1024) return 'Interactive menu body must be 1024 characters or fewer.';
  if (buttonText.length > 20) return 'Interactive menu button label must be 20 characters or fewer.';
  if (!rows.length || rows.length > 10) return 'WhatsApp interactive lists require between 1 and 10 rows.';
  const ids = new Set();
  for (const section of sections) {
    if (String(section?.title || '').trim().length > 24) return 'Interactive menu section titles must be 24 characters or fewer.';
    for (const row of (Array.isArray(section?.rows) ? section.rows : [])) {
      const id = String(row?.id || '').trim();
      const title = String(row?.title || '').trim();
      if (!id || !title || ids.has(id)) return 'Interactive menu rows need unique IDs and titles.';
      if (id.length > 200) return 'Interactive menu row IDs must be 200 characters or fewer.';
      if (title.length > 24) return 'Interactive menu row titles must be 24 characters or fewer.';
      if (String(row?.description || '').trim().length > 72) return 'Interactive menu row descriptions must be 72 characters or fewer.';
      ids.add(id);
    }
  }
  return null;
}

function validateInteractiveButtons(buttons) {
  const rows = Array.isArray(buttons?.buttons) ? buttons.buttons : [];
  const body = String(buttons?.body || '').trim();
  if (!body) return 'Interactive buttons need body text.';
  if (body.length > 1024) return 'Interactive button body must be 1024 characters or fewer.';
  if (!rows.length || rows.length > 3) return 'WhatsApp interactive buttons require between 1 and 3 actions.';
  const ids = new Set();
  for (const row of rows) {
    const id = String(row?.id || '').trim();
    const title = String(row?.title || '').trim();
    if (!id || !title || ids.has(id)) return 'Interactive buttons need unique IDs and titles.';
    if (id.length > 256) return 'Interactive button IDs must be 256 characters or fewer.';
    if (title.length > 20) return 'Interactive button titles must be 20 characters or fewer.';
    ids.add(id);
  }
  return null;
}

// A menu text with the company's own names, cut at a whole word when the name makes it longer than WhatsApp allows.
const named = (value, max) => {
  const before = String(value ?? '').trim(), after = brandText(before).trim();
  if (after === before || after.length <= max) return after;
  return after.slice(0, max + 1).replace(/\s+\S*$/, '').slice(0, max).trim();
};
const namedRow = (row, title) => ({ ...row, title: named(row?.title, title), ...(row?.description ? { description: named(row.description, 72) } : {}) });

export async function sendInteractiveButtons({ to, buttons: written, cfg }) {
  const buttons = written && { ...written, body: named(written.body, 1024), buttons: Array.isArray(written.buttons) ? written.buttons.map((b) => namedRow(b, 20)) : written.buttons };
  const validationError = validateInteractiveButtons(buttons);
  if (validationError) return { status: 'failed', error: validationError };
  if (!isConfigured(cfg)) return { status: 'simulated', providerMessageId: null };
  const c = resolve(cfg);
  try {
    const res = await fetch(`${c.graphBase}/${c.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.token}` },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: String(to).replace('+', ''),
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: String(buttons.body).trim() },
          action: { buttons: buttons.buttons.map((button) => ({ type: 'reply', reply: { id: String(button.id).trim(), title: String(button.title).trim() } })) },
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 'failed', error: data?.error?.message || `HTTP ${res.status}` };
    return { status: 'sent', providerMessageId: data?.messages?.[0]?.id || null };
  } catch (error) {
    return { status: 'failed', error: String(error?.message || error) };
  }
}

export async function sendInteractiveList({ to, menu: written, cfg }) {
  const menu = written && { ...written, body: named(written.body, 1024), buttonText: named(written.buttonText, 20),
    sections: Array.isArray(written.sections) ? written.sections.map((s) => ({ ...s, title: named(s?.title, 24), rows: Array.isArray(s?.rows) ? s.rows.map((r) => namedRow(r, 24)) : s?.rows })) : written.sections };
  const validationError = validateInteractiveList(menu);
  if (validationError) return { status: 'failed', error: validationError };
  if (!isConfigured(cfg)) return { status: 'simulated', providerMessageId: null };
  const c = resolve(cfg);
  try {
    const res = await fetch(`${c.graphBase}/${c.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.token}` },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: String(to).replace('+', ''),
        type: 'interactive',
        interactive: {
          type: 'list',
          body: { text: String(menu.body).trim() },
          action: {
            button: String(menu.buttonText).trim(),
            sections: menu.sections.map((section) => ({
              title: String(section.title || '').trim(),
              rows: section.rows.map((row) => ({
                id: String(row.id).trim(),
                title: String(row.title).trim(),
                ...(String(row.description || '').trim() ? { description: String(row.description).trim() } : {}),
              })),
            })),
          },
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 'failed', error: data?.error?.message || `HTTP ${res.status}` };
    return { status: 'sent', providerMessageId: data?.messages?.[0]?.id || null };
  } catch (error) {
    return { status: 'failed', error: String(error?.message || error) };
  }
}

export async function sendTemplate({ to, templateName, language = 'en', components = [], cfg }) {
  if (!isConfigured(cfg)) return { status: 'simulated', providerMessageId: null };
  const c = resolve(cfg);
  try {
    const res = await fetch(`${c.graphBase}/${c.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.token}` },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: String(to).replace('+', ''),
        type: 'template',
        template: {
          name: templateName,
          language: { code: language },
          ...(components.length ? { components: components.map((part) => (Array.isArray(part?.parameters)
            ? { ...part, parameters: part.parameters.map((x) => (typeof x?.text === 'string' ? { ...x, text: brandText(x.text) } : x)) } : part)) } : {}),
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 'failed', error: data?.error?.message || `HTTP ${res.status}` };
    return { status: 'sent', providerMessageId: data?.messages?.[0]?.id || null };
  } catch (error) {
    return { status: 'failed', error: String(error?.message || error) };
  }
}



export async function downloadMedia({ mediaId, cfg, maxBytes = 10 * 1024 * 1024 }) {
  if (!isConfigured(cfg)) return { ok: false, error: 'WhatsApp Cloud API is not configured.' };
  const c = resolve(cfg);
  try {
    const metaRes = await fetch(`${c.graphBase}/${encodeURIComponent(String(mediaId))}`, { headers: { Authorization: `Bearer ${c.token}` } });
    const meta = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok || !meta?.url) return { ok: false, error: meta?.error?.message || `Media lookup HTTP ${metaRes.status}` };
    const bytesRes = await fetch(meta.url, { headers: { Authorization: `Bearer ${c.token}` } });
    const length = Number(bytesRes.headers.get('content-length') || 0);
    if (!bytesRes.ok) return { ok: false, error: `Media download HTTP ${bytesRes.status}` };
    if (length > maxBytes) return { ok: false, error: 'Media exceeds the 10 MB complaint attachment limit.' };
    const bytes = Buffer.from(await bytesRes.arrayBuffer());
    if (bytes.length > maxBytes) return { ok: false, error: 'Media exceeds the 10 MB complaint attachment limit.' };
    return { ok: true, bytes, mimeType: String(meta.mime_type || bytesRes.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() };
  } catch (error) { return { ok: false, error: String(error?.message || error) }; }
}

export async function sendDocument({ to, filePath, filename, caption = '', cfg }) {
  if (!isConfigured(cfg)) return { status: 'simulated', providerMessageId: null, mediaId: null };
  const c = resolve(cfg);
  try {
    const bytes = fs.readFileSync(filePath);
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('file', new Blob([bytes], { type: 'application/pdf' }), filename || path.basename(filePath));
    const upload = await fetch(`${c.graphBase}/${c.phoneNumberId}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${c.token}` },
      body: form,
    });
    const uploadData = await upload.json().catch(() => ({}));
    if (!upload.ok || !uploadData?.id) {
      return { status: 'failed', error: uploadData?.error?.message || `Media upload HTTP ${upload.status}` };
    }
    const res = await fetch(`${c.graphBase}/${c.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.token}` },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: String(to).replace('+', ''),
        type: 'document',
        document: {
          id: uploadData.id,
          filename: filename || path.basename(filePath),
          ...(caption ? { caption: brandText(caption) } : {}),
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 'failed', error: data?.error?.message || `HTTP ${res.status}`, mediaId: uploadData.id };
    return { status: 'sent', providerMessageId: data?.messages?.[0]?.id || null, mediaId: uploadData.id };
  } catch (error) {
    return { status: 'failed', error: String(error?.message || error) };
  }
}
