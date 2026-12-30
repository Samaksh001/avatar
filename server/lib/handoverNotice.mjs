import * as Iam from './iamDirectory.mjs';
import * as Store from './whatsappStore.mjs';
import { salesmanUserIdsFor } from './partyNotify.mjs';
import { normalizePhone } from './whatsappIdentity.mjs';

export function announceHandover({ firm, ledger, phone, reason, conversationId, priority = 'High' }) {
  const who = ledger || phone || 'A retailer';
  const base = {
    firm: firm || null, module: 'WhatsApp Connect', title: 'WhatsApp chat handed to a person',
    message: `${who}: ${reason || 'needs a person'}. Reply from WhatsApp Connect.`,
    entityType: 'wa_conversation', entityId: conversationId ?? null, priority,
  };
  let salesmen = [];
  try { salesmen = firm && ledger ? salesmanUserIdsFor(firm, ledger) : []; } catch { salesmen = []; }
  try {
    for (const userId of salesmen) Iam.notify({ ...base, userId });
    Iam.notify({ ...base, roleTarget: 'Accountant' });
    Iam.notify({ ...base, roleTarget: 'Admin' });
  } catch {  }
  return { salesmen: salesmen.length, accountant: true, owner: true };
}

export function handOver({ conversationId, firm, ledger, phone, reason, priority = 'Normal', createdBy }) {
  if (conversationId && Store.pendingHandoverForConversation(conversationId)) return { ok: true, already: true };
  const id = conversationId ? Store.addHandover({ conversationId, reason, priority, createdBy }) : null;
  const told = announceHandover({ firm, ledger, phone, reason, conversationId, priority: priority === 'High' ? 'High' : 'Normal' });
  return { ok: true, handoverId: id != null ? Number(id) : null, told };
}

export function officeHandover(body = {}) {
  const reason = String(body.reason || '').trim().slice(0, 300);
  if (!reason) return { ok: false, status: 400, error: 'reason is required' };
  const ph = body.phone ? normalizePhone(body.phone) : null;
  const conv = ph?.valid ? Store.getConversationByPhone(ph.normalized) : null;
  if (conv && !Store.pendingHandoverForConversation(conv.id)) Store.patchConversation(conv.id, { mode: 'human', status: 'pending_human' });
  const firm = String(body.firm || conv?.firm || '').slice(0, 120) || null;
  const ledger = String(body.ledger || conv?.retailer_ledger_name || '').slice(0, 200) || null;
  if (!ledger && !ph?.valid) return { ok: false, status: 400, error: 'give the phone or the firm and ledger' };
  return handOver({ conversationId: conv?.id ?? null, firm, ledger, phone: ph?.normalized || null, reason, priority: body.priority === 'High' ? 'High' : 'Normal', createdBy: 'Collections office' });
}
