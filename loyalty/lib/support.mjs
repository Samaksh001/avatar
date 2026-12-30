// Help: tickets and common questions (FAQ). A help ticket is a row in the
// same `complaints` table as a customer's service request (kind 'ticket', no
// product), so both live on one admin page and share one reply thread.
import { sqlNow, audit } from './db.mjs';
import { httpErr } from './rules.mjs';

const STAFF = ['admin', 'godown'];
export const TOPICS = [
  { id: 'points', en: 'Points or scans', hi: 'पॉइंट या स्कैन', who: ['retailer', 'electrician', 'partner', 'stockist'] },
  { id: 'cashout', en: 'Cash-out', hi: 'पैसे निकालना', who: ['retailer', 'electrician', 'partner', 'stockist'] },
  { id: 'gift', en: 'A gift', hi: 'गिफ्ट', who: ['retailer', 'electrician', 'partner', 'stockist'] },
  { id: 'warranty', en: 'Warranty', hi: 'वारंटी', who: ['customer'] },
  { id: 'product', en: 'A product', hi: 'प्रोडक्ट', who: ['customer', 'retailer', 'electrician', 'partner', 'stockist'] },
  { id: 'app', en: 'This app', hi: 'ऐप', who: ['customer', 'retailer', 'electrician', 'partner', 'stockist'] },
  { id: 'other', en: 'Something else', hi: 'कुछ और', who: ['customer', 'retailer', 'electrician', 'partner', 'stockist'] },
];
export const LIMITS = { open: 3, perDay: 5, text: 1000, replies: 40 };
const STATUS = {
  service: { new: 'Received', sent_to_service: 'With service centre', closed: 'Closed' },
  ticket: { new: 'Waiting for %FIRM%', answered: 'Answered', closed: 'Closed' },
};

export const topicsFor = (role) => TOPICS.filter((t) => t.who.includes(role)).map(({ id, en, hi }) => ({ id, en, hi }));
export const reference = (row) => `${row.kind === 'ticket' ? 'HD' : 'SC'}-${String(row.id).padStart(5, '0')}`;
const topicName = (id) => TOPICS.find((t) => t.id === id)?.en || '';
const text = (v) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim();

function member(user) {
  if (!user) throw httpErr(401, 'Please sign in.');
  if (STAFF.includes(user.role)) throw httpErr(403, 'Staff answer help questions from the admin page.');
  if (user.deleted_at) throw httpErr(403, 'This account was deleted.');
  return user;
}
function view(d, row, { replies = false } = {}) {
  const last = d.prepare('SELECT from_admin, body, created_at FROM complaint_replies WHERE complaint_id=? ORDER BY id DESC LIMIT 1').get(row.id);
  const out = {
    id: row.id, reference: reference(row), kind: row.kind, topic: row.topic, topicName: row.kind === 'service' ? 'Service' : topicName(row.topic),
    text: row.problem, status: row.status, statusName: STATUS[row.kind]?.[row.status] || row.status, hasPhoto: !!row.photo,
    code: row.code || null, createdAt: row.created_at, updatedAt: row.updated_at || row.created_at, closedAt: row.closed_at || null,
    replies: d.prepare('SELECT COUNT(*) n FROM complaint_replies WHERE complaint_id=?').get(row.id).n,
    lastFromOffice: !!last?.from_admin,
  };
  if (replies) out.thread = d.prepare('SELECT id, from_admin, body, created_at FROM complaint_replies WHERE complaint_id=? ORDER BY id').all(row.id)
    .map((r) => ({ id: r.id, fromOffice: !!r.from_admin, body: r.body, at: r.created_at }));
  return out;
}

export function openTicket(d, user, { topic, text: body, now = Date.now() } = {}) {
  member(user);
  if (!topicsFor(user.role).some((t) => t.id === topic)) throw httpErr(400, 'Pick what it is about.');
  const t = text(body);
  if (t.length < 10) throw httpErr(400, 'Tell us a little more (at least 10 letters).');
  if (t.length > LIMITS.text) throw httpErr(400, `Keep it under ${LIMITS.text} letters.`);
  const open = d.prepare("SELECT COUNT(*) n FROM complaints WHERE customer_id=? AND kind='ticket' AND status<>'closed'").get(user.id).n;
  if (open >= LIMITS.open) throw httpErr(409, `You already have ${open} open questions. %FIRM% will answer them first.`);
  const today = d.prepare("SELECT COUNT(*) n FROM complaints WHERE customer_id=? AND kind='ticket' AND created_at>=?").get(user.id, sqlNow(now - 86400000)).n;
  if (today >= LIMITS.perDay) throw httpErr(429, 'That is a lot of questions for one day. Try again tomorrow.');
  const at = sqlNow(now);
  const id = d.prepare("INSERT INTO complaints(code, customer_id, problem, kind, topic, status, created_at, updated_at) VALUES (NULL,?,?,'ticket',?,'new',?,?)").run(user.id, t, topic, at, at).lastInsertRowid;
  return { ok: true, id, reference: reference({ id, kind: 'ticket' }) };
}

function own(d, user, id) {
  member(user);
  const row = d.prepare('SELECT * FROM complaints WHERE id=? AND customer_id=?').get(+id || 0, user.id);
  if (!row) throw httpErr(404, 'No such question.');
  return row;
}

/** One photo on one's own open ticket. `save()` writes the file (after every check). */
export function attachPhoto(d, user, id, save) {
  const row = own(d, user, id);
  if (row.kind !== 'ticket') throw httpErr(400, 'Add the photo to a help question.');
  if (row.status === 'closed') throw httpErr(409, 'This question is closed.');
  if (row.photo) throw httpErr(409, 'This question already has a photo.');
  const name = save();
  d.prepare('UPDATE complaints SET photo=?, updated_at=? WHERE id=?').run(name, sqlNow(), row.id);
  return { ok: true };
}
export function photoOf(d, user, id) {
  const row = own(d, user, id);
  if (!row.photo) throw httpErr(404, 'No photo.');
  return row.photo;
}

/** Service requests and help questions of one person, newest first. */
export function myTickets(d, userId) {
  return d.prepare("SELECT * FROM complaints WHERE customer_id=? ORDER BY CASE WHEN status='closed' THEN 1 ELSE 0 END, id DESC LIMIT 50").all(userId).map((r) => view(d, r));
}
export function myTicket(d, user, id) { return view(d, own(d, user, id), { replies: true }); }

export function memberReply(d, user, id, { body, now = Date.now() } = {}) {
  const row = own(d, user, id);
  if (row.status === 'closed') throw httpErr(409, 'This question is closed. Ask a new one if you need more help.');
  const t = text(body);
  if (t.length < 2) throw httpErr(400, 'Type your reply.');
  if (t.length > LIMITS.text) throw httpErr(400, `Keep it under ${LIMITS.text} letters.`);
  if (d.prepare('SELECT COUNT(*) n FROM complaint_replies WHERE complaint_id=?').get(row.id).n >= LIMITS.replies) throw httpErr(409, 'This thread is full. Ask a new question.');
  const at = sqlNow(now);
  d.transaction(() => {
    d.prepare('INSERT INTO complaint_replies(complaint_id, from_admin, who, body, created_at) VALUES (?,0,?,?,?)').run(row.id, `user:${user.id}`, t, at);
    d.prepare(`UPDATE complaints SET updated_at=?${row.kind === 'ticket' ? ", status='new'" : ''} WHERE id=?`).run(at, row.id);
  })();
  return { ok: true };
}

// ---------- admin ----------
export function adminList(d, { open = false } = {}) {
  return d.prepare(`SELECT k.*, u.name, u.phone, u.town, u.role, u.shop_name, p.name product, c.batch_id batch, w.started_on,
      (SELECT COUNT(*) FROM complaint_replies r WHERE r.complaint_id=k.id) replies
    FROM complaints k JOIN users u ON u.id=k.customer_id LEFT JOIN codes c ON c.code=k.code LEFT JOIN products p ON p.id=c.product_id LEFT JOIN warranties w ON w.code=k.code
    ${open ? "WHERE k.status<>'closed'" : ''}
    ORDER BY CASE k.status WHEN 'new' THEN 0 WHEN 'closed' THEN 2 ELSE 1 END, k.id DESC LIMIT 300`).all()
    .map((r) => ({ ...r, reference: reference(r), topicName: r.kind === 'service' ? 'Service' : topicName(r.topic), statusName: STATUS[r.kind]?.[r.status] || r.status, hasPhoto: !!r.photo }));
}
export function adminThread(d, id) {
  const row = d.prepare('SELECT * FROM complaints WHERE id=?').get(+id || 0);
  if (!row) throw httpErr(404, 'No such request.');
  return { ...view(d, row, { replies: true }), photo: row.photo || null, serviceRef: row.service_ref };
}

/** Admin: reply, and/or change the status (per kind), and/or the service centre's reference. */
export function adminUpdate(d, id, { status, reply, ref, by = 'admin', now = Date.now() } = {}) {
  const row = d.prepare('SELECT * FROM complaints WHERE id=?').get(+id || 0);
  if (!row) throw httpErr(404, 'No such request.');
  const t = text(reply);
  if (reply !== undefined && reply !== null && reply !== '' && t.length < 2) throw httpErr(400, 'Type the reply.');
  if (t.length > LIMITS.text) throw httpErr(400, `Keep the reply under ${LIMITS.text} letters.`);
  let st = status || null;
  if (st && !(st in STATUS[row.kind])) throw httpErr(400, 'Pick a status.');
  if (!st && !t && !ref) throw httpErr(400, 'Pick a status or type a reply.');
  if (t && !st && row.kind === 'ticket' && row.status !== 'closed') st = 'answered';
  const at = sqlNow(now);
  d.transaction(() => {
    if (t) d.prepare('INSERT INTO complaint_replies(complaint_id, from_admin, who, body, created_at) VALUES (?,1,?,?,?)').run(row.id, String(by), t, at);
    d.prepare(`UPDATE complaints SET status=?, service_ref=COALESCE(NULLIF(?,''), service_ref), updated_at=?, closed_at=? WHERE id=?`)
      .run(st || row.status, String(ref || '').slice(0, 40), at, (st || row.status) === 'closed' ? (row.closed_at || at) : null, row.id);
  })();
  audit(by, 'help desk', { id: row.id, status: st, replied: !!t }, d);
  return { ok: true, status: st || row.status };
}

// ---------- FAQ ----------
export function listFaq(d, { all = false } = {}) {
  return d.prepare(`SELECT id, q, q_hi, a, sort, active FROM faq ${all ? '' : 'WHERE active=1'} ORDER BY sort, id`).all()
    .map((f) => ({ id: f.id, q: f.q, qHi: f.q_hi, a: f.a, sort: f.sort, active: !!f.active }));
}
export function saveFaq(d, { id, q, qHi, a, sort, active } = {}, by = 'admin') {
  const old = id ? d.prepare('SELECT * FROM faq WHERE id=?').get(+id) : null;
  if (id && !old) throw httpErr(404, 'No such question.');
  const Q = q === undefined && old ? old.q : text(q), A = a === undefined && old ? old.a : text(a);
  const H = qHi === undefined ? (old?.q_hi || '') : text(qHi);
  if (Q.length < 5 || Q.length > 160) throw httpErr(400, 'The question: 5 to 160 letters.');
  if (A.length < 5 || A.length > 1000) throw httpErr(400, 'The answer: 5 to 1000 letters.');
  if (H.length > 160) throw httpErr(400, 'The Hindi line: up to 160 letters.');
  const S = sort === undefined || sort === '' ? (old ? old.sort : (d.prepare('SELECT MAX(sort) m FROM faq').get().m || 0) + 10) : Math.round(+sort);
  if (!Number.isFinite(S)) throw httpErr(400, 'Order: a number.');
  const on = active === undefined ? (old ? old.active : 1) : active ? 1 : 0;
  if (!old && d.prepare('SELECT COUNT(*) n FROM faq').get().n >= 60) throw httpErr(400, 'Up to 60 questions. Remove an old one first.');
  const fid = old
    ? (d.prepare("UPDATE faq SET q=?, q_hi=?, a=?, sort=?, active=?, updated_at=datetime('now') WHERE id=?").run(Q, H, A, S, on, old.id), old.id)
    : d.prepare('INSERT INTO faq(q, q_hi, a, sort, active) VALUES (?,?,?,?,?)').run(Q, H, A, S, on).lastInsertRowid;
  audit(by, old ? 'edit faq' : 'add faq', { id: fid }, d);
  return { ok: true, id: fid };
}
export function deleteFaq(d, id, by = 'admin') {
  if (!d.prepare('DELETE FROM faq WHERE id=?').run(+id || 0).changes) throw httpErr(404, 'No such question.');
  audit(by, 'delete faq', { id: +id }, d);
  return { ok: true };
}
