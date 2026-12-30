import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import * as Tasks from './taskEngine.mjs';
import * as Iam from './iamDirectory.mjs';
import * as Retailer from './retailerPortal.mjs';
import { listFirmDbs } from './sourceDbRuntime.mjs';
import { normName } from './util.mjs';
import { shopKey } from './warehouseRuntime.mjs';
import * as OwnerSend from './ownerSend/engine.mjs';
import * as OwnerSendStore from './ownerSend/store.mjs';
import * as RetailerUpdates from './retailerUpdates.mjs';
import { officeHandover } from './handoverNotice.mjs';
import * as FieldCompetitor from './fieldCompetitor.mjs';
import * as OwnerSms from './ownerSend/sms.mjs';
import * as ProductLink from './productLink.mjs';

export const OFFICE = 'Collections office';
export const LIMITS = Object.freeze({ itemsPerRequest: 15, tasksPerDay: 250, notesPerDay: 150, noteGapDays: 7, requestsPerMinute: 30, dueWithinDays: 45, noteChars: 500 });
const TOKEN_FILE = path.join(DATA_ROOT, 'office-bridge-token.txt');

let tokenSource = () => process.env.AVATAR_OFFICE_TOKEN || (fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, 'utf8').trim() : '');
export function configureOfficeBridge({ token } = {}) { if (typeof token === 'function') tokenSource = token; }

export function checkToken(header) {
  const token = String(tokenSource() || '');
  if (token.length < 32) return { ok: false, status: 503, error: 'The office bridge is not set up on this server.' };
  const got = Buffer.from(String(header || '').replace(/^Bearer\s+/i, ''));
  const want = Buffer.from(token);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return { ok: false, status: 401, error: 'Wrong office token.' };
  return { ok: true };
}

const minuteHits = [];
function withinRate(now = Date.now()) {
  while (minuteHits.length && now - minuteHits[0] > 60_000) minuteHits.shift();
  if (minuteHits.length >= LIMITS.requestsPerMinute) return false;
  minuteHits.push(now);
  return true;
}

const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const startOfTodayIso = () => new Date(`${istToday()}T00:00:00+05:30`).toISOString();
const stripTags = (s) => normName(String(s || '').replace(/\([^)]*\)/g, ' '));

function firmIds(firm) {
  try {
    const rows = listFirmDbs(firm);
    return { key: rows[0]?.key || firm, all: new Set(rows.flatMap((r) => [r.key, r.firm]).filter(Boolean)) };
  } catch { return { key: firm, all: new Set([firm]) }; }
}

export function salesmanForGroup(group, firm) {
  const g = normName(group);
  if (!g) return { ok: false, error: 'no salesman group given' };
  const profiles = Iam.listSalesmanProfiles().filter((p) => p.active && p.userId && p.linkedLedgerGroup);
  let hits = profiles.filter((p) => normName(p.linkedLedgerGroup) === g);
  if (!hits.length) hits = profiles.filter((p) => stripTags(p.linkedLedgerGroup) === stripTags(group));
  if (hits.length > 1 && firm) {
    const ids = firmIds(firm).all;
    const narrowed = hits.filter((p) => (p.firmAccess || []).some((f) => ids.has(f)));
    if (narrowed.length) hits = narrowed;
  }
  if (!hits.length) return { ok: false, error: `No salesman login is linked to the ledger group "${group}". Link it in BI (Users, salesman profile).` };
  if (hits.length > 1) return { ok: false, error: `More than one salesman login is linked to "${group}". Keep one.` };
  const user = Iam.listUsers().find((u) => u.id === hits[0].userId);
  if (user && user.active === false) return { ok: false, error: `The salesman login linked to "${group}" is switched off.` };
  return { ok: true, userId: hits[0].userId, name: user?.name || hits[0].salesmanName || group };
}

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

export function createCollectionTasks(body = {}) {
  const firm = clean(body.firm, 120);
  const items = Array.isArray(body.items) ? body.items : [];
  if (!firm) return { ok: false, status: 400, error: 'firm is required' };
  if (!items.length) return { ok: false, status: 400, error: 'items are required' };
  if (items.length > LIMITS.itemsPerRequest) return { ok: false, status: 400, error: `at most ${LIMITS.itemsPerRequest} parties in one request` };
  const today = istToday();
  const lastDue = new Date(Date.parse(`${today}T00:00:00+05:30`) + LIMITS.dueWithinDays * 86_400_000).toISOString().slice(0, 10);
  for (const it of items) {
    if (!clean(it?.ledger, 200)) return { ok: false, status: 400, error: 'every item needs a ledger' };
    if (!isIsoDate(it.dueDate) || it.dueDate < today || it.dueDate > lastDue) return { ok: false, status: 400, error: `due date for ${it.ledger} must be between ${today} and ${lastDue}` };
  }
  const all = Tasks.listTasks({});
  const createdToday = all.filter((t) => t.created_by === OFFICE && t.created_at >= startOfTodayIso()).length;
  if (createdToday + items.length > LIMITS.tasksPerDay) return { ok: false, status: 429, error: `the daily limit of ${LIMITS.tasksPerDay} office tasks would be passed (${createdToday} today)` };
  const who = salesmanForGroup(body.salesmanGroup, firm);
  if (!who.ok) return { ok: false, status: 422, error: who.error };
  const ids = firmIds(firm), keyOf = shopKey(ids.key);
  const open = new Set(all.filter((t) => t.task_type === 'Collect payment' && t.status !== 'Completed' && t.status !== 'Failed' && ids.all.has(t.firm))
    .map((t) => keyOf(t.target_retailer_ledger_name)));
  const created = [];
  const skipped = [];
  for (const it of items) {
    const ledger = clean(it.ledger, 200);
    if (open.has(keyOf(ledger))) { skipped.push({ ledger, why: 'already has an open payment task' }); continue; }
    const t = Tasks.createTask({
      title: clean(it.title, 160) || `Collect payment: ${ledger}`, taskType: 'Collect payment', firm: ids.key,
      assignedToUserId: who.userId, assignedToName: who.name, targetRetailerLedgerName: ledger, dueDate: it.dueDate,
      notes: clean(it.notes, 600) || null, points: 0, frequency: 'Once', createdBy: OFFICE,
    });
    if (t?.ok === false) { skipped.push({ ledger, why: t.error }); continue; }
    open.add(keyOf(ledger));
    created.push({ ledger, taskId: t.id });
  }
  return { ok: true, salesman: who.name, created, skipped };
}

export function sendRetailerNote(body = {}) {
  const firm = clean(body.firm, 120);
  const ledger = clean(body.ledger, 200);
  const title = clean(body.title, 80) || 'Payment due';
  const text = clean(body.body, LIMITS.noteChars + 1);
  const link = clean(body.link, 120);
  if (!firm || !ledger) return { ok: false, status: 400, error: 'firm and ledger are required' };
  if (!text) return { ok: false, status: 400, error: 'body is required' };
  if (text.length > LIMITS.noteChars) return { ok: false, status: 400, error: `a note is at most ${LIMITS.noteChars} characters` };
  if (link && !/^\/r(\/[\w/-]*)?$/.test(link)) return { ok: false, status: 400, error: 'a link must be a page of the retailer app (/r/...)' };
  if (Retailer.notesSentToday(OFFICE) >= LIMITS.notesPerDay) return { ok: false, status: 429, error: `the daily limit of ${LIMITS.notesPerDay} office notes is reached` };
  const accounts = Retailer.accountsOf(firm, ledger);
  if (!accounts.length) return { ok: true, sent: 0, skipped: 'this shop has no retailer-app login' };
  const since = new Date(Date.now() - LIMITS.noteGapDays * 86_400_000).toISOString();
  const fresh = accounts.filter((a) => Retailer.notesSentSince({ accountId: a.id, createdBy: OFFICE, sinceIso: since }) === 0);
  if (!fresh.length) return { ok: true, sent: 0, skipped: `this shop already had an office note in the last ${LIMITS.noteGapDays} days` };
  const r = Retailer.sendNotification({ title, body: text, link: link || null, accountIds: fresh.map((a) => a.id), createdBy: OFFICE, audienceLabel: `Payment note: ${ledger}` });
  return r.ok ? { ok: true, sent: r.sent } : { ok: false, status: 400, error: r.error };
}

export function sendRetailerNotes(body = {}) {
  const notes = Array.isArray(body.notes) ? body.notes : [];
  if (!notes.length) return { ok: false, status: 400, error: 'notes are required' };
  if (notes.length > LIMITS.itemsPerRequest) return { ok: false, status: 400, error: `at most ${LIMITS.itemsPerRequest} notes in one request` };
  const results = [];
  for (const n of notes) {
    const r = sendRetailerNote({ ...n, firm: body.firm });
    if (r.status === 429) return { ok: false, status: 429, error: r.error, results };
    results.push({ ledger: clean(n?.ledger, 200), ...(r.ok ? { sent: r.sent, ...(r.skipped ? { skipped: r.skipped } : {}) } : { error: r.error }) });
  }
  return { ok: true, sent: results.reduce((a, r) => a + (r.sent || 0), 0), results };
}

export function createReviewTasks(body = {}) {
  const firm = clean(body.firm, 120);
  const items = Array.isArray(body.items) ? body.items : [];
  if (!firm) return { ok: false, status: 400, error: 'firm is required' };
  if (!items.length) return { ok: false, status: 400, error: 'items are required' };
  if (items.length > LIMITS.itemsPerRequest) return { ok: false, status: 400, error: `at most ${LIMITS.itemsPerRequest} shops in one request` };
  const today = istToday();
  const lastDue = new Date(Date.parse(`${today}T00:00:00+05:30`) + LIMITS.dueWithinDays * 86_400_000).toISOString().slice(0, 10);
  for (const it of items) {
    if (!clean(it?.ledger, 200)) return { ok: false, status: 400, error: 'every item needs a ledger' };
    if (!isIsoDate(it.dueDate) || it.dueDate < today || it.dueDate > lastDue) return { ok: false, status: 400, error: `due date for ${it.ledger} must be between ${today} and ${lastDue}` };
  }
  const all = Tasks.listTasks({});
  const createdToday = all.filter((t) => t.created_by === OFFICE && t.created_at >= startOfTodayIso()).length;
  if (createdToday + items.length > LIMITS.tasksPerDay) return { ok: false, status: 429, error: `the daily limit of ${LIMITS.tasksPerDay} office tasks would be passed (${createdToday} today)` };
  const who = salesmanForGroup(body.salesmanGroup, firm);
  if (!who.ok) return { ok: false, status: 422, error: who.error };
  const ids = firmIds(firm), keyOf = shopKey(ids.key);
  const open = new Set(all.filter((t) => t.task_type === 'Ask for a Google review' && t.status !== 'Completed' && t.status !== 'Failed' && ids.all.has(t.firm)).map((t) => keyOf(t.target_retailer_ledger_name)));
  const created = []; const skipped = [];
  for (const it of items) {
    const ledger = clean(it.ledger, 200);
    if (open.has(keyOf(ledger))) { skipped.push({ ledger, why: 'already has an open review task' }); continue; }
    const t = Tasks.createTask({
      title: clean(it.title, 160) || `Ask for a Google review: ${ledger}`, taskType: 'Ask for a Google review', firm: ids.key,
      assignedToUserId: who.userId, assignedToName: who.name, targetRetailerLedgerName: ledger, dueDate: it.dueDate,
      notes: clean(it.notes, 600) || 'Show the shop the QR card (Tasks > this task > Show QR card) and mark it done.', points: 0, frequency: 'Once', createdBy: OFFICE,
    });
    if (t?.ok === false) skipped.push({ ledger, why: t.error }); else { created.push({ ledger, id: t?.task?.id ?? t?.id ?? null }); open.add(keyOf(ledger)); }
  }
  return { ok: true, created, skipped };
}

export function leaveSmsDraft(body = {}) {
  const today = startOfTodayIso();
  const made = OwnerSendStore.listCampaigns({ channel: 'sms' }).filter((c) => c.source === 'office' && c.created_at >= today).length;
  if (made >= DRAFTS_PER_DAY) return { ok: false, status: 429, error: `at most ${DRAFTS_PER_DAY} office SMS drafts a day` };
  const recipients = (Array.isArray(body.recipients) ? body.recipients : []).slice(0, 500).map((r) => ({ firm: clean(r?.firm, 120), ledger: clean(r?.ledger, 200), phone: clean(r?.phone, 20), text: clean(r?.text, 480) }));
  try {
    const r = OwnerSms.saveSmsDraft({ title: clean(body.title, 120) || undefined, body: clean(body.body, 480), recipients, note: clean(body.note, 500) || null, source: 'office', by: OFFICE });
    return { ok: true, draftId: r.id, ready: r.ready, skipped: r.skipped, sent: 0, note: 'Saved as a draft. Only the owner can send it.' };
  } catch (e) { return { ok: false, status: 400, error: String(e.message || e) }; }
}

export const DRAFTS_PER_DAY = 20;
export function leaveWhatsAppDraft(body = {}) {
  const today = startOfTodayIso();
  const made = OwnerSendStore.listCampaigns({ channel: 'whatsapp' }).filter((c) => c.source === 'office' && c.created_at >= today).length;
  if (made >= DRAFTS_PER_DAY) return { ok: false, status: 429, error: `at most ${DRAFTS_PER_DAY} office drafts a day` };
  const templateName = clean(body.templateName, 120);
  if (!templateName) return { ok: false, status: 400, error: 'templateName is required' };
  const recipients = Array.isArray(body.recipients) ? body.recipients.slice(0, 2000).map((r) => ({ firm: clean(r?.firm, 120) || '*', ledger: clean(r?.ledger, 200) })).filter((r) => r.ledger) : null;
  if (!recipients?.length && !(body.filters && typeof body.filters === 'object')) return { ok: false, status: 400, error: 'give filters or recipients' };
  const r = OwnerSend.saveDraft({
    title: clean(body.title, 120) || undefined, templateName, language: clean(body.language, 10) || undefined,
    fills: body.fills && typeof body.fills === 'object' ? body.fills : {}, filters: recipients?.length ? {} : body.filters, only: recipients || undefined,
    note: clean(body.note, 500) || null, source: 'office', by: OFFICE,
  });
  return { ok: true, draftId: r.id, ready: r.ready, skipped: r.skipped, sent: 0, note: 'Saved as a draft. Only the owner can send it.' };
}

export const UPDATES_PER_DAY = 300;
export function postRetailerUpdates(body = {}) {
  const list = Array.isArray(body.updates) ? body.updates : [body];
  if (!list.length) return { ok: false, status: 400, error: 'updates are required' };
  if (list.length > LIMITS.itemsPerRequest) return { ok: false, status: 400, error: `at most ${LIMITS.itemsPerRequest} updates in one request` };
  if (RetailerUpdates.postedToday(OFFICE) + list.length > UPDATES_PER_DAY) return { ok: false, status: 429, error: `the daily limit of ${UPDATES_PER_DAY} office updates would be passed` };
  const results = list.map((u) => {
    const firm = firmIds(clean(u?.firm, 120)).key;
    const r = RetailerUpdates.postUpdate({ ...u, firm }, { source: OFFICE, by: OFFICE });
    return { ledger: clean(u?.ledger, 200), ...(r.ok ? { id: r.id } : { error: r.error }) };
  });
  return { ok: results.every((r) => r.id), posted: results.filter((r) => r.id).length, results };
}

export function mountOfficeBridge(app) {
  const guard = (fn) => (req, res) => {
    const a = checkToken(req.headers.authorization);
    if (!a.ok) return res.status(a.status).json({ ok: false, error: a.error });
    if (!withinRate()) return res.status(429).json({ ok: false, error: `at most ${LIMITS.requestsPerMinute} requests a minute` });
    try {
      const out = fn(req.body && typeof req.body === 'object' ? req.body : {});
      const { status, ...rest } = out;
      return res.status(status || 200).json(rest);
    } catch (e) {
      console.error(`  Office bridge: ${e?.message || e}`);
      return res.status(500).json({ ok: false, error: 'the office bridge failed; nothing more was done' });
    }
  };
  app.get('/api/office/ping', guard(() => ({ ok: true, limits: LIMITS })));
  app.post('/api/office/tasks', guard(createCollectionTasks));
  app.post('/api/office/retailer-notes', guard(sendRetailerNotes));
  app.post('/api/office/whatsapp-drafts', guard(leaveWhatsAppDraft));
  app.post('/api/office/sms-drafts', guard(leaveSmsDraft));
  app.post('/api/office/retailer-updates', guard(postRetailerUpdates));
  app.post('/api/office/handover', guard(officeHandover));
  app.post('/api/office/review-tasks', guard(createReviewTasks));
  app.get('/api/office/field-competitor', (req, res) => {
    const a = checkToken(req.headers.authorization);
    if (!a.ok) return res.status(a.status).json({ ok: false, error: a.error });
    if (!withinRate()) return res.status(429).json({ ok: false, error: `at most ${LIMITS.requestsPerMinute} requests a minute` });
    const rows = FieldCompetitor.listReports({ since: req.query.since, limit: req.query.limit }).map((r) => ({ ...r, photoUrl: r.hasPhoto ? `/api/office/field-competitor/${r.id}/photo` : null }));
    return res.json({ ok: true, rows });
  });
  app.get('/api/office/product-link', async (req, res) => {
    const a = checkToken(req.headers.authorization);
    if (!a.ok) return res.status(a.status).json({ ok: false, error: a.error });
    if (!withinRate()) return res.status(429).json({ ok: false, error: `at most ${LIMITS.requestsPerMinute} requests a minute` });
    try { return res.json({ ok: true, ...(await ProductLink.buildLinks()) }); } catch { return res.status(500).json({ ok: false, error: 'the product link failed' }); }
  });
  app.get('/api/office/field-competitor/:id/photo', (req, res) => {
    const a = checkToken(req.headers.authorization);
    if (!a.ok) return res.status(a.status).json({ ok: false, error: a.error });
    const p = FieldCompetitor.photo(req.params.id);
    if (!p) return res.status(404).json({ ok: false, error: 'no photo' });
    res.setHeader('Content-Type', p.mime); return res.sendFile(p.file);
  });
}
