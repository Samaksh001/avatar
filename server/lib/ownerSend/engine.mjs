import * as Store from './store.mjs';
import { buildAudience, saysZeroButOwes } from './audience.mjs';
import { companyFamily } from '../companyFamily.mjs';
import * as WaStore from '../whatsappStore.mjs';
import * as Provider from '../whatsappProvider.mjs';
import { getSettings as waSettings, listTemplates as waTemplates } from '../whatsappConnect.mjs';

const todayIso = () => new Date().toISOString();
const day = (y) => (y && y.length === 8 ? new Date(`${y.slice(0, 4)}-${y.slice(4, 6)}-${y.slice(6, 8)}`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const inr = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });

export const DEFAULT_RATES = { marketing: 0.8631, utility: 0.115, authentication: 0.115, service: 0.115, freeServicePerMonth: 1000, gstPct: 18, asOf: '2026-10-01' };
export const rates = () => ({ ...DEFAULT_RATES, ...(Store.getSetting('rates', {}) || {}) });
export function saveRates(r) {
  const clean = {};
  for (const k of ['marketing', 'utility', 'authentication', 'service', 'freeServicePerMonth', 'gstPct']) if (r[k] !== undefined && Number.isFinite(Number(r[k])) && Number(r[k]) >= 0) clean[k] = Number(r[k]);
  clean.asOf = String(r.asOf || new Date().toISOString().slice(0, 10));
  Store.setSetting('rates', clean);
  return rates();
}

const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString(); };
const monthKey = () => new Date().toISOString().slice(0, 7);
export const ALERT_EVERY = 500;
export function serviceUsage() {
  const r = rates();
  const sent = WaStore.countServiceSends(monthStart());
  const free = Number(r.freeServicePerMonth) || 0;
  const billable = Math.max(0, sent - free);
  const net = billable * (Number(r.service) || 0);
  const gst = net * ((Number(r.gstPct) || 0) / 100);
  return { month: monthKey(), sent, free, freeLeft: Math.max(0, free - sent), billable, net: Math.round(net * 100) / 100, gst: Math.round(gst * 100) / 100, cost: Math.round((net + gst) * 100) / 100, perMessage: Number(r.service) || 0, gstPct: r.gstPct, ratesAsOf: r.asOf };
}
export function checkServiceAlerts({ notify, admins }) {
  const u = serviceUsage();
  if (u.sent < u.free) return { alerted: [] };
  const key = `serviceAlerts:${u.month}`;
  const done = new Set(Store.getSetting(key, []) || []);
  const steps = [];
  for (let step = u.free; step <= u.sent; step += ALERT_EVERY) if (!done.has(step)) steps.push(step);
  if (!steps.length) return { alerted: [] };
  const top = steps[steps.length - 1];
  const first = top === u.free;
  for (const admin of admins) {
    notify({
      userId: admin.id, priority: 'High', module: 'WhatsApp costs', entityType: 'wa_costs', entityId: u.month,
      title: first ? `⚠ WhatsApp: the ${u.free.toLocaleString('en-IN')} free replies are used up` : `⚠ WhatsApp: ${u.billable.toLocaleString('en-IN')} paid replies this month`,
      message: `${u.sent.toLocaleString('en-IN')} bot and staff replies this month. Every reply now costs ₹${u.perMessage} + ${u.gstPct}% GST: ₹${u.cost.toLocaleString('en-IN', { maximumFractionDigits: 2 })} so far. Open Send on WhatsApp for the count.`,
    });
  }
  Store.setSetting(key, [...done, ...steps]);
  return { alerted: steps, usage: u };
}

export const FIELDS = {
  ledger: { label: 'Retailer name', get: (r) => r.ledger.replace(/^\s*\d+\s+/, '').replace(/\s*\([^)]*\)\s*/g, ' ').trim() },
  firm: { label: 'Our company', get: (r) => r.firm.replace(/\s+testing$/i, '').replace(/\s+from\s+\d+-\w+$/i, '').replace(/\s+\d+$/, '') },
  place: { label: 'Town', get: (r) => r.place },
  salesman: { label: 'Salesman', get: (r) => r.salesman.replace(/\s*\([^)]*\)\s*/g, '').trim() },
  outstanding: { label: 'Outstanding ₹', get: (r) => inr(r.outstanding) },
  overdue: { label: 'Overdue ₹', get: (r) => inr(r.overdue) },
  overdueDays: { label: 'Days overdue', get: (r) => String(r.maxOverdueDays) },
  sales: { label: 'Sales in the period ₹', get: (r) => inr(r.sales) },
  lastBill: { label: 'Last bill date', get: (r) => day(r.lastBill) },
  today: { label: "Today's date", get: () => new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) },
};
export const fieldList = () => Object.entries(FIELDS).map(([key, f]) => ({ key, label: f.label }));

const varCount = (body) => { let n = 0; for (const m of String(body || '').matchAll(/\{\{(\d+)\}\}/g)) n = Math.max(n, Number(m[1])); return n; };
export function templates() {
  return waTemplates().rows.map((t) => ({ name: t.name, language: t.language || 'en', category: String(t.category || 'utility').toLowerCase(), status: String(t.status || '').toLowerCase(), body: t.body || '', vars: varCount(t.body) }));
}
function findTemplate(name, language) {
  return templates().find((t) => t.name === name && (!language || t.language === language)) || null;
}

function fillValue(fill, r) {
  if (!fill) return '';
  if (fill.text != null) return String(fill.text);
  const f = FIELDS[fill.field];
  return f ? String(f.get(r) ?? '') : '';
}
export const render = (body, values) => String(body || '').replace(/\{\{(\d+)\}\}/g, (_, n) => values[n] ?? `{{${n}}}`);

export function buildRecipients({ filters, templateName, language, fills, only }) {
  const tpl = findTemplate(templateName, language);
  let rows = buildAudience(filters || {});
  if (only?.length) {
    const firmOf = (name) => (name === '*' ? '*' : companyFamily(name));
    const want = new Set(only.map((o) => `${firmOf(o.firm)}\u001f${String(o.ledger).toLowerCase()}`));
    rows = rows.filter((r) => want.has(`${firmOf(r.firm)}\u001f${r.ledger.toLowerCase()}`) || want.has(`*\u001f${r.ledger.toLowerCase()}`));
  }
  const seen = new Map();
  const wrongZero = saysZeroButOwes(Object.values(fills || {}).map((f) => f?.field), () => buildAudience({}));
  return rows.map((r) => {
    const values = {};
    for (let i = 1; i <= (tpl?.vars || 0); i++) values[i] = fills?.[i] && (fills[i].field || fills[i].text != null) ? fillValue(fills[i], r) : `{{${i}}}`;
    const base = { firm: r.firm, ledger: r.ledger, phone: r.phone, values, text: tpl ? render(tpl.body, values) : '', facts: { salesman: r.salesman, grade: r.grade, place: r.place, sales: r.sales, outstanding: r.outstanding, overdue: r.overdue, maxOverdueDays: r.maxOverdueDays, lastBill: r.lastBill } };
    if (!r.phone) return { ...base, status: 'skipped', reason: 'no WhatsApp number in Tally' };
    if (r.optedOut) return { ...base, status: 'skipped', reason: 'asked not to be messaged' };
    if (wrongZero(r)) return { ...base, status: 'skipped', reason: 'same number owes our other company' };
    if (seen.has(r.phone)) return { ...base, status: 'skipped', reason: `same number as ${seen.get(r.phone)}` };
    const empty = Object.entries(values).find(([n, v]) => !String(v).trim() && fills?.[n]);
    if (empty) return { ...base, status: 'skipped', reason: `field {{${empty[0]}}} is empty for this retailer` };
    seen.set(r.phone, r.ledger);
    return { ...base, status: 'ready' };
  });
}

export function estimate({ count, category }) {
  const r = rates();
  const cat = ['marketing', 'utility', 'authentication'].includes(category) ? category : 'utility';
  const per = r[cat];
  const net = count * per;
  const gst = net * (r.gstPct / 100);
  return { count, category: cat, perMessage: per, net: Math.round(net * 100) / 100, gst: Math.round(gst * 100) / 100, total: Math.round((net + gst) * 100) / 100, ratesAsOf: r.asOf };
}

export function preview({ filters, templateName, language, fills, only }) {
  const tpl = findTemplate(templateName, language);
  const list = buildRecipients({ filters, templateName, language, fills, only });
  const ready = list.filter((r) => r.status === 'ready');
  const skipped = list.filter((r) => r.status !== 'ready');
  const reasons = {};
  for (const s of skipped) { const k = s.reason.startsWith('same number') ? 'same number as another retailer' : s.reason.startsWith('field') ? 'a template field is empty' : s.reason; reasons[k] = (reasons[k] || 0) + 1; }
  return {
    template: tpl, ready: ready.length, skipped: skipped.length, reasons,
    estimate: estimate({ count: ready.length, category: tpl?.category }),
    sentThisMonth: Store.sentThisMonth('whatsapp'),
    rows: list.slice(0, 1500),
    problems: [
      !tpl ? 'Pick a template.' : null,
      tpl && tpl.status !== 'approved' ? `“${tpl.name}” is ${tpl.status || 'not approved'} at Meta; only approved templates can go.` : null,
      tpl && Array.from({ length: tpl.vars }, (_, i) => i + 1).some((n) => !(fills?.[n]?.field || fills?.[n]?.text)) ? 'Fill every {{n}} of the template before sending.' : null,
      !ready.length ? 'Nobody to send to with these filters.' : null,
    ].filter(Boolean),
  };
}

export function saveDraft({ id, title, filters, templateName, language, fills, only, note, source = 'owner', by }) {
  const tpl = findTemplate(templateName, language);
  const list = buildRecipients({ filters, templateName, language, fills, only });
  const ready = list.filter((r) => r.status === 'ready').length;
  const fields = { title: title || `${tpl?.name || 'WhatsApp'} to ${ready} retailers`, templateName, templateLanguage: tpl?.language || language || 'en', templateCategory: tpl?.category || null, fills: fills || {}, filters: { ...(filters || {}), ...(only?.length ? { only } : {}) }, note, estimate: estimate({ count: ready, category: tpl?.category }) };
  let cid = id;
  if (cid) {
    const c = Store.getCampaign(cid);
    if (!c) throw new Error('That draft is gone.');
    if (!['draft', 'scheduled'].includes(c.status)) throw new Error(`That campaign is ${c.status}; it cannot be changed.`);
    Store.updateCampaign(cid, { ...fields, status: 'draft', scheduledAt: null });
  } else cid = Store.createCampaign({ ...fields, channel: 'whatsapp', source, createdBy: by });
  Store.replaceRecipients(cid, list);
  return { ok: true, id: cid, ready, skipped: list.length - ready };
}

export function campaignDetail(id) {
  const c = Store.getCampaign(id);
  if (!c) return null;
  const rows = Store.listRecipients(id);
  return { ...c, rows, template: c.template_name ? findTemplate(c.template_name, c.template_language) : null, counts: rows.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {}) };
}

function checkSendable(c) {
  if (!c) throw new Error('That campaign is gone.');
  if (c.channel !== 'whatsapp') throw new Error('Not a WhatsApp campaign.');
  if (!['draft', 'scheduled'].includes(c.status)) throw new Error(`That campaign is ${c.status}.`);
  const tpl = findTemplate(c.template_name, c.template_language);
  if (!tpl || tpl.status !== 'approved') throw new Error(`The template “${c.template_name}” is not approved at Meta; it cannot go.`);
  return tpl;
}

export function schedule(id, { at, by }) {
  const c = Store.getCampaign(id);
  checkSendable(c);
  const when = new Date(at);
  if (!Number.isFinite(when.getTime()) || when.getTime() < Date.now() + 60_000) throw new Error('Pick a time at least a minute from now.');
  Store.updateCampaign(id, { status: 'scheduled', scheduledAt: when.toISOString(), decidedBy: by, decidedAt: todayIso() });
  return { ok: true };
}
export function cancel(id, { by }) {
  const c = Store.getCampaign(id);
  if (!c) throw new Error('That campaign is gone.');
  if (!['draft', 'scheduled'].includes(c.status)) throw new Error(`That campaign is ${c.status}.`);
  Store.updateCampaign(id, { status: 'cancelled', decidedBy: by, decidedAt: todayIso() });
  return { ok: true };
}

let sending = false;
export async function sendNow(id, { by }) {
  if (sending) throw new Error('Another campaign is going out; try again in a minute.');
  const c = Store.getCampaign(id);
  const tpl = checkSendable(c);
  sending = true;
  Store.updateCampaign(id, { status: 'sending', decidedBy: c.status === 'scheduled' ? c.decided_by : by, decidedAt: c.status === 'scheduled' ? c.decided_at : todayIso() });
  const tally = { sent: 0, simulated: 0, failed: 0 };
  try {
    const cfg = waSettings();
    for (const r of Store.listRecipients(id)) {
      if (r.status !== 'ready') continue;
      const parameters = Array.from({ length: tpl.vars }, (_, i) => ({ type: 'text', text: String(r.values[i + 1] ?? '') }));
      const send = await Provider.sendTemplate({ to: r.phone, templateName: tpl.name, language: tpl.language, components: parameters.length ? [{ type: 'body', parameters }] : [], cfg });
      Store.markRecipient(r.id, { status: send.status, reason: send.error || null, providerMessageId: send.providerMessageId });
      WaStore.logSend({ recipient: r.phone, messageType: 'template', templateName: tpl.name, status: send.status, error: send.error, providerMessageId: send.providerMessageId, author: by || 'owner', purpose: 'owner_campaign', context: { campaignId: id, ledger: r.ledger }, idempotencyKey: `owner-campaign:${id}:${r.id}` });
      tally[send.status] = (tally[send.status] || 0) + 1;
    }
  } finally {
    Store.updateCampaign(id, { status: 'sent', sentAt: todayIso() });
    sending = false;
  }
  return { ok: true, ...tally };
}

export async function tick() {
  for (const c of Store.dueScheduled(todayIso())) {
    if (c.channel !== 'whatsapp') continue;
    try { await sendNow(c.id, { by: c.decided_by }); } catch (e) {
      Store.updateCampaign(c.id, { status: 'draft', scheduledAt: null, note: `Not sent at the scheduled time: ${e.message}` });
      console.error(`  Owner send: campaign ${c.id} not sent: ${e.message}`);
    }
  }
}
