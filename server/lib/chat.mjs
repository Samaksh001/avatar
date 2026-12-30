import * as Store from './chatStore.mjs';
import { listRetailers } from './retailer360.mjs';
import { normName, round2 } from './util.mjs';

export const PAYMENT_MODES = ['Cash', 'UPI', 'Cheque', 'Bank Transfer', 'Other'];
export const PAYMENT_STATUSES = ['reported', 'acknowledged', 'recorded', 'disputed'];

const SETTLER_ROLES = new Set(['Accountant', 'Admin']);
export function canSettlePayments(user) {
  return !!user && SETTLER_ROLES.has(user.role);
}

function requireMember(conversationId, user) {
  if (!user?.id) throw new Error('Not signed in');
  if (!Store.isMember(conversationId, user.id)) {
    throw new Error('Conversation not found');
  }
}

export function listConversations({ user }) {
  if (!user?.id) return { rows: [] };
  const rows = Store.listConversationsForUser(user.id).map((c) => ({
    id: c.id,
    kind: c.kind,
    title: c.title,
    unread: c.unread || 0,
    lastKind: c.last_kind || null,
    lastBody: c.last_kind === 'image' ? '📷 Photo' : c.last_kind === 'payment' ? '💰 Payment report' : (c.last_body || ''),
    lastAt: c.last_at || c.created_at,
    members: Store.listMembers(c.id).map((m) => ({ id: m.user_id, name: m.name, role: m.user_role })),
    canDelete: c.kind === 'group' && (user.role === 'Admin' || c.created_by === user.id),
  }));
  for (const r of rows) {
    if (r.kind === 'direct' && !r.title) {
      const other = r.members.find((m) => m.id !== user.id);
      r.title = other ? other.name : 'Direct message';
    }
  }
  return { rows };
}

export function openDirect({ user, otherUserId }) {
  if (!user?.id) throw new Error('Not signed in');
  const other = Number(otherUserId);
  if (!other || other === user.id) throw new Error('Pick someone else to message');
  const conv = Store.createConversation({ kind: 'direct', createdBy: user.id, memberIds: [user.id, other] });
  return { ok: true, conversation: conv };
}

export function createGroup({ user, title, memberIds }) {
  if (!user?.id) throw new Error('Not signed in');
  const name = String(title || '').trim();
  if (!name) throw new Error('Group needs a name');
  const ids = [...new Set([user.id, ...(memberIds || []).map(Number).filter(Boolean)])];
  const conv = Store.createConversation({ kind: 'group', title: name, createdBy: user.id, memberIds: ids });
  Store.insertMessage({ conversationId: conv.id, senderId: user.id, kind: 'system', body: `${user.name || 'Someone'} created “${name}”` });
  return { ok: true, conversation: conv };
}

export function addToGroup({ user, conversationId, userIds }) {
  requireMember(conversationId, user);
  const conv = Store.getConversation(conversationId);
  if (!conv || conv.kind !== 'group') throw new Error('Not a group');
  const added = [];
  for (const id of (userIds || []).map(Number).filter(Boolean)) {
    if (Store.isMember(conversationId, id)) continue;
    Store.addMember(conversationId, id);
    added.push(id);
  }
  if (added.length) {
    const names = Store.listMembers(conversationId).filter((m) => added.includes(m.user_id)).map((m) => m.name).join(', ');
    Store.insertMessage({ conversationId, senderId: user.id, kind: 'system', body: `${user.name || 'Someone'} added ${names}` });
  }
  return { ok: true, added: added.length };
}

export function leaveGroup({ user, conversationId }) {
  requireMember(conversationId, user);
  const conv = Store.getConversation(conversationId);
  if (!conv || conv.kind !== 'group') throw new Error('Not a group');
  Store.insertMessage({ conversationId, senderId: user.id, kind: 'system', body: `${user.name || 'Someone'} left` });
  Store.removeMember(conversationId, user.id);
  return { ok: true };
}

export function deleteGroup({ user, conversationId }) {
  requireMember(conversationId, user);
  const conv = Store.getConversation(conversationId);
  if (!conv || conv.kind !== 'group') throw new Error('Not a group');
  if (!(user.role === 'Admin' || conv.created_by === user.id)) throw new Error('Only the group creator or an Admin can delete this group');
  Store.archiveConversation(conversationId);
  return { ok: true };
}

export function listMessages({ user, conversationId, limit, beforeId }) {
  requireMember(conversationId, user);
  const rows = Store.listMessages(conversationId, { limit, beforeId });
  const out = rows.map((m) => ({
    id: m.id,
    kind: m.kind,
    body: m.deleted ? null : m.body,
    deleted: !!m.deleted,
    senderId: m.sender_id,
    senderName: m.sender_name,
    senderRole: m.sender_role,
    mine: m.sender_id === user.id,
    at: m.created_at,
    replyToId: m.reply_to_id,
    attachment: m.attachment_path && !m.deleted
      ? { url: `/api/chat/attachments/${m.id}`, name: m.attachment_name, mime: m.attachment_mime, size: m.attachment_size }
      : null,
    payment: m.kind === 'payment' ? shapePayment(Store.getPaymentReport(m.id)) : null,
  }));
  if (out.length) Store.markRead(conversationId, user.id, out[out.length - 1].id);
  return { rows: out };
}

export function sendMessage({ user, conversationId, body, replyToId, attachment }) {
  requireMember(conversationId, user);
  const text = String(body || '').trim();
  if (!text && !attachment) throw new Error('Message is empty');
  const msg = Store.insertMessage({
    conversationId, senderId: user.id,
    kind: attachment ? 'image' : 'text',
    body: text || null, attachment, replyToId,
  });
  return { ok: true, message: { id: msg.id, at: msg.created_at } };
}

export function unreadCount({ user }) {
  if (!user?.id) return { unread: 0 };
  return { unread: Store.totalUnreadForUser(user.id) };
}

function shapePayment(p) {
  if (!p) return null;
  return {
    messageId: p.message_id,
    firm: p.firm,
    retailer: p.retailer_ledger_name,
    amount: p.amount,
    mode: p.mode,
    reference: p.reference,
    collectedOn: p.collected_on,
    status: p.status,
    statusNote: p.status_note,
    statusAt: p.status_at,
  };
}

export function resolveRetailer(firm, nameGuess) {
  const q = normName(nameGuess);
  if (!q) return null;
  let all;
  try { all = listRetailers({ firm, limit: 1000000 }).rows || []; } catch { return null; }
  const exact = all.find((r) => normName(r.ledgerName) === q);
  if (exact) return exact.ledgerName;
  const starts = all.find((r) => normName(r.ledgerName).includes(q) && q.length >= 4);
  return starts ? starts.ledgerName : null;
}

export function reportPayment({ user, conversationId, body, firm, retailer, amount, mode, reference, collectedOn, attachment }) {
  requireMember(conversationId, user);
  const text = String(body || '').trim();
  if (!text && !attachment && amount == null) throw new Error('Add a note, an amount, or a photo');

  const amt = amount == null || amount === '' ? null : Number(amount);
  if (amt != null && (!Number.isFinite(amt) || amt <= 0)) throw new Error('Amount must be a positive number');
  if (mode && !PAYMENT_MODES.includes(mode)) throw new Error(`Mode must be one of: ${PAYMENT_MODES.join(', ')}`);

  const resolved = retailer ? resolveRetailer(firm, retailer) : null;

  const msg = Store.insertMessage({
    conversationId, senderId: user.id, kind: 'payment',
    body: text || null, attachment,
  });
  const report = Store.insertPaymentReport(msg.id, {
    firm: firm || null,
    retailerLedgerName: resolved || (retailer ? String(retailer).trim() : null),
    amount: amt == null ? null : round2(amt),
    mode: mode || null,
    reference: reference || null,
    collectedOn: collectedOn || null,
  });
  return {
    ok: true,
    message: { id: msg.id, at: msg.created_at },
    payment: shapePayment(report),
    retailerResolved: !!resolved,
    retailerText: retailer || null,
  };
}

export function settlePayment({ user, messageId, status, note }) {
  if (!canSettlePayments(user)) throw new Error('Only an Accountant or Admin can update a payment report');
  if (!PAYMENT_STATUSES.includes(status)) throw new Error(`Status must be one of: ${PAYMENT_STATUSES.join(', ')}`);
  const existing = Store.getPaymentReport(messageId);
  if (!existing) throw new Error('Payment report not found');
  const updated = Store.setPaymentStatus(messageId, { status, byUserId: user.id, note });
  return { ok: true, payment: shapePayment(updated) };
}

export function paymentInbox({ user, status, firm }) {
  if (!canSettlePayments(user)) throw Object.assign(new Error('Only an Accountant or Admin can see the payment inbox'), { status: 403 });
  const rows = Store.listPaymentReports({ status, firm }).map((p) => ({
    ...shapePayment(p),
    conversationId: p.conversation_id,
    note: p.body,
    reportedBy: p.reported_by_name,
    reportedByRole: p.reported_by_role,
    reportedAt: p.message_at,
    hasPhoto: !!p.attachment_path,
    attachmentUrl: p.attachment_path ? `/api/chat/attachments/${p.message_id}` : null,
  }));
  const totals = Store.paymentTotals({ firm });
  const byStatus = {};
  for (const t of totals) byStatus[t.status] = { count: t.n, total: round2(t.total || 0) };
  return {
    rows,
    totals: byStatus,
    disclaimer: 'These are collections reported by staff. Nothing here is posted to Tally — enter the receipt in Tally, then mark it Recorded.',
  };
}

export function attachmentFor({ user, messageId }) {
  if (!user?.id) return null;
  const msg = Store.getMessageById(messageId);
  if (!msg || !msg.attachment_path || msg.deleted) return null;
  if (!Store.isMember(msg.conversation_id, user.id)) return null;
  return { path: msg.attachment_path, name: msg.attachment_name, mime: msg.attachment_mime };
}
