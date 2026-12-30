import * as Store from '../../../server/lib/whatsappStore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { cloudEngine } from './orderDraftsAdapter.mjs';

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function nonEmptyText(value, label, maximum = 4000) {
  const result = String(value ?? '').trim();
  if (!result || result.length > maximum) fail(`Invalid ${label}`);
  return result;
}

export function ingestWhatsAppEventCore(payload) {
  const eventId = nonEmptyText(payload?.eventId, 'event id', 160);
  const phoneNormalized = nonEmptyText(payload?.phoneNormalized, 'phone', 32);

  const existingMessage = Store.getMessageByProviderId(eventId);
  if (existingMessage) {
    return { ok: true, idempotent: true, conversationId: existingMessage.conversation_id, messageId: existingMessage.id };
  }

  const conv = Store.upsertConversation({
    phoneNormalized,
    phoneRaw: payload?.phoneRaw ?? null,
    profileName: payload?.profileName ?? null,
  });

  const identity = payload?.identity && payload.identity.status ? payload.identity : null;
  if (identity) Store.applyIdentityToConversation(conv.id, identity);

  const inboundBody = String(payload?.inboundBody ?? '').slice(0, 4000);
  const inboundMessageId = Store.addMessage({
    conversationId: conv.id, direction: 'inbound', body: inboundBody,
    messageType: payload?.inboundMessageType || 'text', waMessageId: eventId, author: 'retailer',
  });
  Store.bumpConversationOnMessage(conv.id, { direction: 'inbound', body: inboundBody });

  const outboundReplies = Array.isArray(payload?.outboundReplies) ? payload.outboundReplies.slice(0, 10) : [];
  for (const reply of outboundReplies) {
    const body = String(reply?.body ?? '').slice(0, 4000);
    if (!body) continue;
    Store.addMessage({
      conversationId: conv.id, direction: 'outbound', body, messageType: 'text',
      author: reply?.author || 'bot', inReplyTo: inboundMessageId,
    });
    Store.bumpConversationOnMessage(conv.id, { direction: 'outbound', body });
  }

  let waDraftId = null;
  let canonicalDraftId = null;
  const orderIntentText = payload?.orderIntentText ? String(payload.orderIntentText).slice(0, 4000) : null;
  if (orderIntentText && identity?.status === 'linked' && identity.authorizedFirm && identity.authorizedRetailerLedgerId) {
    const created = cloudEngine.createDraftFromText({
      firm: identity.authorizedFirm,
      retailerLedgerName: identity.authorizedRetailerName,
      retailerLedgerId: identity.authorizedRetailerLedgerId,
      text: orderIntentText,
      author: 'whatsapp-bot',
      sourceChannel: 'whatsapp',
      sourceReference: eventId,
    });
    if (created.ok) {
      canonicalDraftId = created.draftId;
      const activeLines = (created.draft?.lines || []).filter((l) => !l.removed);
      const matchedCount = activeLines.filter((l) => l.matchedItem).length;
      const confidence = matchedCount === activeLines.length && matchedCount > 0 ? 'High' : matchedCount ? 'Partial' : 'Low';
      waDraftId = Store.addOrderDraft({
        conversationId: conv.id, firm: identity.authorizedFirm, retailerLedgerId: identity.authorizedRetailerLedgerId,
        retailerLedgerName: identity.authorizedRetailerName, sourceText: orderIntentText, confidence,
        createdBy: 'whatsapp-bot', sourceMessageId: inboundMessageId, canonicalDraftId,
      });
    }
  }

  return { ok: true, idempotent: false, conversationId: conv.id, messageId: inboundMessageId, draftId: waDraftId, canonicalDraftId };
}

export function ingestWhatsAppEvent({ database, warehouse, payload }) {
  return withScopedMetaDb(database, () => withScopedWarehouse(warehouse, () => ingestWhatsAppEventCore(payload)));
}

export function approveOrderDraftCore({ database, warehouse, id, author, priceLevel }) {
  return withScopedMetaDb(database, () => withScopedWarehouse(warehouse, () => {
    const draft = Store.getOrderDraft(id);
    if (!draft) return { ok: false, error: 'draft not found' };
    const alreadySubmitted = draft.status === 'submitted' || draft.status === 'sent';
    if (!draft.canonical_draft_id) return { ok: false, error: 'This draft predates the cloud ingestion pipeline and has no canonical order-draft to approve.' };
    const canonical = cloudEngine.getDraft(draft.canonical_draft_id);
    if (!canonical) return { ok: false, error: 'canonical draft not found' };

    if (canonical.status === 'submitted' && canonical.linked_order_id) {
      Store.patchOrderDraft(id, { status: 'submitted', linkedOrderId: canonical.linked_order_id, reviewedBy: author, submittedAt: draft.submitted_at || new Date().toISOString() });
      return { ok: true, orderId: canonical.linked_order_id, alreadyCreated: true, notify: alreadySubmitted ? null : { conversationId: draft.conversation_id, purpose: 'order_draft_submitted', orderId: canonical.linked_order_id } };
    }

    if (priceLevel) cloudEngine.overrideLinePrice({ draftId: draft.canonical_draft_id, priceLevel, author });
    const result = cloudEngine.submitDraft({ draftId: draft.canonical_draft_id, author, role: 'Accountant', acknowledgeWarnings: true });
    if (!result.ok) {
      Store.patchOrderDraft(id, { status: 'needs_correction', reviewedBy: author, note: (result.blockingErrors || []).join('; ') || result.error || 'Every order line needs a matched product, quantity, and price before submission.' });
      return { ok: false, error: result.error || 'correct every product and quantity before submission', blockingErrors: result.blockingErrors };
    }
    Store.patchOrderDraft(id, {
      status: 'submitted', linkedOrderId: result.orderId, reviewedBy: author,
      confirmedBy: draft.confirmed_by || author, confirmedAt: draft.confirmed_at || new Date().toISOString(), submittedAt: new Date().toISOString(),
    });
    return { ok: true, orderId: result.orderId, orderNumber: result.orderNumber, notify: alreadySubmitted ? null : { conversationId: draft.conversation_id, purpose: 'order_draft_submitted', orderNumber: result.orderNumber } };
  }));
}

export function rejectOrderDraftCore({ database, warehouse, id, author, note }) {
  return withScopedMetaDb(database, () => withScopedWarehouse(warehouse, () => {
    const draft = Store.getOrderDraft(id);
    if (!draft) return { ok: false, error: 'draft not found' };
    const alreadyRejected = draft.status === 'rejected';
    if (draft.canonical_draft_id) { try { cloudEngine.discardDraft({ draftId: draft.canonical_draft_id, author, note }); } catch {  } }
    Store.patchOrderDraft(id, { status: 'rejected', reviewedBy: author, note });
    return { ok: true, notify: alreadyRejected ? null : { conversationId: draft.conversation_id, purpose: 'order_draft_rejected', note } };
  }));
}

export function correctOrderDraftLineCore({ database, warehouse, draftId, logId, chosenItemName, quantity, author, remember = true }) {
  return withScopedMetaDb(database, () => withScopedWarehouse(warehouse, () => {
    const draft = Store.getOrderDraft(draftId);
    if (!draft) return { ok: false, error: 'draft not found' };
    if (['submitted', 'rejected', 'cancelled'].includes(draft.status)) return { ok: false, error: 'this draft is already closed' };
    if (!draft.canonical_draft_id) return { ok: false, error: 'This draft predates the cloud ingestion pipeline and has no canonical order-draft to correct.' };
    const result = cloudEngine.correctLine({ draftId: draft.canonical_draft_id, lineId: logId, chosenItemName, quantity, author, remember });
    if (!result.ok) return result;
    const canonical = cloudEngine.getDraft(draft.canonical_draft_id);
    const activeLines = (canonical?.lines || []).filter((l) => !l.removed);
    const matchedCount = activeLines.filter((l) => l.matchedItem).length;
    const confidence = matchedCount === activeLines.length && matchedCount > 0 ? 'High' : matchedCount ? 'Partial' : 'Low';
    const readyForApproval = canonical?.status === 'ready';
    const status = readyForApproval ? 'pending' : 'needs_correction';
    Store.patchOrderDraft(draftId, { confidence, status, note: readyForApproval ? 'Ready for staff approval.' : 'Every order line needs a matched product and positive quantity.' });
    return { ok: true, confidence, status, readyForApproval };
  }));
}
