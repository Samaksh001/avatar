import * as Retailer from './retailer360.mjs';
import * as Store from './whatsappStore.mjs';
import * as AiWriter from './aiOrderWriter.mjs';
import * as Orders from './orderManagement.mjs';
import { normName, todayIndiaYmd } from './util.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { analyzeRetailerSales } from './whatsappAnalytics.mjs';
import { ORDER_START_REPLY, ORDER_DONE_REPLY, quantityClarification, stripOrderLeadIn } from './whatsappOrderInput.mjs';
import { getRetailerItemPrice } from './pricing/retailerPricing.mjs';
import * as OrderDraftEngine from './orderDraftEngine.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';
import { getOutstanding, getPendingOrders, getDispatchStatus, getShortageItems, getActiveSchemes, appOrdersForIdentity, appOrderStatusText, orderNumberOf } from './whatsappToolsCore.mjs';
import { shopStatusLine } from './dispatchProgress.mjs';

export { getOutstanding, getPendingOrders, getDispatchStatus, getShortageItems, getActiveSchemes };

export const DENIAL_TEXT = 'I can only help with the account linked to this WhatsApp number. For any account change, please contact the Avatar team.';

function guard(identity) {
  if (identity && identity.status === 'linked' && identity.authorizedRetailerLedgerId && identity.authorizedFirm) return null;
  return { ok: false, authorized: false, text: DENIAL_TEXT, data: null };
}

function view(identity) {
  try { return Retailer.getRetailer({ id: identity.authorizedRetailerLedgerId }); }
  catch { return { ok: false, error: 'authorized retailer data is unavailable' }; }
}
const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');

export function getLastBills({ identity, limit = 5 }) {
  const denied = guard(identity); if (denied) return denied;
  const v = view(identity); if (!v.ok) return { ok: false, authorized: true, text: 'No bill history found.', data: null };
  const bills = (v.salesHistory || []).slice(0, limit);
  const text = !bills.length ? 'No recent bills found on your account.'
    : limit === 1 ? `Your latest bill:\n• ${bills[0].no} — ${inr(bills[0].amount)} (${bills[0].date})`
    : 'Your last bills:\n' + bills.map((b) => `• ${b.no} — ${inr(b.amount)} (${b.date})`).join('\n');
  return { ok: true, authorized: true, text, data: { bills } };
}

export function getOrderStatus({ identity, requestedOrderNumber }) {
  const denied = guard(identity); if (denied) return denied;
  const v = view(identity);
  const appOrders = appOrdersForIdentity(identity);
  const all = [...appOrders, ...(v.ok ? (v.orders || []) : []), ...(v.ok ? ((v.pending && v.pending.dispatch) || []) : [])];
  if (requestedOrderNumber) {
    const q = String(requestedOrderNumber).trim().toLowerCase();
    const hit = all.find((order) => orderNumberOf(order).toLowerCase() === q);
    if (!hit) return { ok: true, authorized: true, text: `No order ${requestedOrderNumber} found on your account.`, data: null };
    const status = hit.source === 'app' ? appOrderStatusText(hit) : (shopStatusLine(hit.status, hit.statusLine) || 'on record');
    return { ok: true, authorized: true, text: `Order ${orderNumberOf(hit)}: ${status}.`, data: { order: hit } };
  }
  return getPendingOrders({ identity });
}

export function getPriceList({ identity, query }) {
  const denied = guard(identity); if (denied) return denied;
  if (!query || !String(query).trim()) return { ok: true, authorized: true, text: 'Tell me a product name and I will share its price.', data: null };
  let price = null;
  try {
    price = getRetailerItemPrice({ firm: identity.authorizedFirm, retailerLedgerName: identity.authorizedRetailerName, itemName: query });
  } catch { price = null; }
  if (price && price.ok) {
    const levelNote = price.priceLevel ? ` (your price level: ${price.priceLevel})` : '';
    return { ok: true, authorized: true, text: `${query}: ${inr(price.rate)}${levelNote}.`, data: { price } };
  }
  return { ok: true, authorized: true, text: `I could not find a set price for "${query}". The Avatar team can confirm it for you.`, data: { price } };
}

export function getSalesmanContact({ identity }) {
  const denied = guard(identity); if (denied) return denied;
  const v = view(identity); if (!v.ok) return { ok: false, authorized: true, text: 'No salesman on record.', data: null };
  const sm = v.retailer.salesman || v.retailer.salesmen || null;
  return { ok: true, authorized: true, text: sm ? `Your Avatar contact is ${sm}. The team will reach out for anything you need.` : 'The Avatar team will assist you shortly.', data: { salesman: sm } };
}


function formatYmd(value) {
  const date = String(value || '').replace(/[^0-9]/g, '').slice(0, 8);
  if (date.length !== 8) return value || 'unknown';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${date.slice(6, 8)} ${months[Number(date.slice(4, 6)) - 1] || date.slice(4, 6)} ${date.slice(0, 4)}`;
}

export function getSalesRanking({ identity, dimension = 'brand', rootGroup = '' }) {
  const denied = guard(identity); if (denied) return denied;
  if (!['brand', 'subcategory'].includes(dimension)) {
    return { ok: false, authorized: true, text: 'Please ask for a brand or sub-category ranking.', data: null };
  }
  if (dimension === 'subcategory' && !String(rootGroup || '').trim()) {
    return { ok: true, authorized: true, text: 'Tell me the root stock group, for example: "top sub-category under Avatar".', data: null };
  }

  let analysis;
  try {
    analysis = analyzeRetailerSales({
      warehouses: resolveWarehouses(identity.authorizedFirm),
      retailerName: identity.authorizedRetailerName,
      dimension,
      rootGroup,
    });
  } catch {
    return { ok: false, authorized: true, text: 'I could not read the verified purchase analysis right now. The Avatar team can help you.', data: null };
  }

  if (!analysis.ok) {
    const suggestions = (analysis.suggestions || []).slice(0, 5);
    const suffix = suggestions.length ? ` Available root groups include: ${suggestions.join(', ')}.` : '';
    return { ok: true, authorized: true, text: `I could not match "${rootGroup}" to one verified stock group.${suffix}`, data: analysis };
  }
  if (!analysis.rows.length) {
    const scope = dimension === 'subcategory' ? ` under ${analysis.rootGroup}` : '';
    return {
      ok: true,
      authorized: true,
      text: `I found no Sales or Credit Note item rows for your account${scope} from ${formatYmd(analysis.period.from)} to ${formatYmd(analysis.period.to)}.`,
      data: analysis,
    };
  }

  const top = analysis.rows[0];
  const label = dimension === 'subcategory'
    ? `sub-category under ${analysis.rootGroup}`
    : 'root stock group / brand';
  const next = analysis.rows.slice(1, 3);
  const lines = [
    'I cannot verify what you sell onward. I can verify what your account purchased from us.',
    `Your top ${label} is ${top.name}: INR ${Math.round(top.amount).toLocaleString('en-IN')} net pre-tax.`,
    `Period: ${formatYmd(analysis.period.from)} to ${formatYmd(analysis.period.to)}. Sales less Credit Notes.`,
  ];
  if (next.length) {
    lines.push(`Next: ${next.map((row) => `${row.name} (INR ${Math.round(row.amount).toLocaleString('en-IN')})`).join(', ')}.`);
  }
  return { ok: true, authorized: true, text: lines.join('\n'), data: analysis };
}

export function createOrderDraft({ identity, text, conversationId, messageId }) {
  const denied = guard(identity); if (denied) return denied;
  if (!conversationId) return { ok: false, authorized: true, text: 'I could not attach this order to a conversation. The Avatar team will help you.', data: null };
  const cleanedText = stripOrderLeadIn(text);
  if (!cleanedText) return { ok: true, authorized: true, text: ORDER_START_REPLY, data: { draftId: null, confirmationRequired: false } };

  let preview = [];
  try { preview = AiWriter.parseOrderTextWithPrefix(cleanedText); } catch { preview = []; }
  const hasQuantity = preview.some((line) => Number(line.qty) > 0);
  const missingProductQuantities = preview.filter((line) => line.qty == null && !AiWriter.detectBrand(line.itemText));
  if (!hasQuantity || missingProductQuantities.length) {
    return { ok: true, authorized: true, text: quantityClarification(missingProductQuantities.length ? missingProductQuantities : preview), data: { draftId: null, confirmationRequired: false, missingQuantities: true } };
  }

  const canonical = OrderDraftEngine.createDraftFromText({
    firm: identity.authorizedFirm, retailerLedgerName: identity.authorizedRetailerName, retailerLedgerId: identity.authorizedRetailerLedgerId,
    salesman: null, text: cleanedText, author: 'whatsapp-bot', sourceChannel: 'whatsapp', sourceReference: String(conversationId),
  });
  if (!canonical.ok || !canonical.draft) {
    return { ok: true, authorized: true, text: quantityClarification(preview), data: { draftId: null, confirmationRequired: false, missingQuantities: true } };
  }
  const canonicalDraft = canonical.draft;
  const activeLines = canonicalDraft.lines.filter((l) => !l.removed);
  if (!activeLines.length) return { ok: true, authorized: true, text: quantityClarification(preview), data: { draftId: null, confirmationRequired: false, missingQuantities: true } };

  const matched = activeLines.filter((l) => l.matchedItem);
  const confidence = matched.length === activeLines.length && matched.length > 0 ? 'High' : matched.length ? 'Partial' : 'Low';
  const draftId = Store.addOrderDraft({
    conversationId,
    firm: identity.authorizedFirm,
    retailerLedgerId: identity.authorizedRetailerLedgerId,
    retailerLedgerName: identity.authorizedRetailerName,
    sourceText: cleanedText,
    parsed: [],
    matched: [],
    confidence,
    createdBy: 'bot',
    sourceMessageId: messageId ?? null,
    canonicalDraftId: canonicalDraft.id,
  });

  const itemLines = matched.map((line, index) => {
    const quantity = Number(line.normalizedQty);
    const rate = Number(line.resolvedPrice || 0);
    const amount = quantity * rate;
    const levelNote = line.priceLevel ? ` [${line.priceLevel}]` : '';
    return `${index + 1}. ${line.matchedItem.name} - ${quantity} ${line.unit || line.matchedItem.unit || 'PCS'}${rate > 0 ? ` x ${inr(rate)}${levelNote} = ${inr(amount)}` : ''}`;
  });
  const total = matched.reduce((sum, line) => sum + Number(line.normalizedQty) * Number(line.resolvedPrice || 0), 0);
  const unmatched = activeLines.filter((l) => !l.matchedItem);

  if (confidence !== 'High') {
    const unresolved = unmatched.map((l) => l.originalText || l.interpretedText).filter(Boolean).slice(0, 8);
    const reply = [
      `Order draft #${draftId} needs review.`,
      ...itemLines,
      unresolved.length ? `Could not safely match: ${unresolved.join('; ')}` : 'No items could be matched safely.',
      'I have sent it to the Avatar team. It will not be submitted until the items are corrected.',
    ].join('\n');
    return {
      ok: true,
      authorized: true,
      text: reply,
      data: { draftId, canonicalDraftId: canonicalDraft.id, confidence, matchedCount: matched.length, totalLines: activeLines.length, total, requiresStaffReview: true },
    };
  }

  const reply = [
    `Please confirm order draft #${draftId}:`,
    ...itemLines,
    `Estimated total: ${inr(total)}`,
    '',
    'Reply CONFIRM ORDER to submit it for accountant approval.',
    'Reply CANCEL ORDER to discard it.',
  ].join('\n');
  return {
    ok: true,
    authorized: true,
    text: reply,
    data: { draftId, canonicalDraftId: canonicalDraft.id, confidence, matchedCount: matched.length, totalLines: activeLines.length, total, confirmationRequired: true },
  };
}

function resolvedRate({ firm, retailerLedgerName, line }) {
  try {
    const canonical = getRetailerItemPrice({ firm, retailerLedgerName, itemName: line?.matched?.name });
    if (canonical && canonical.ok) return canonical;
  } catch {  }
  return { ok: false, status: 'price_unavailable', rate: 0, priceLevel: null, source: null, asOf: new Date().toISOString(), reason: 'No price could be determined for this item — staff confirmation required.' };
}

function draftItems(draft) {
  let matched = [];
  try { matched = JSON.parse(draft.matched_json || '[]'); } catch { matched = []; }
  return matched.filter((line) => line?.matched?.name).map((line) => {
    const quantity = Number(line.qty);
    const pricing = line.pricing || resolvedRate({ firm: draft.firm, retailerLedgerName: draft.retailer_ledger_name, line });
    const rate = Number(pricing?.rate || 0);
    return {
      stockItemName: line.matched.name,
      displayProductName: line.matched.name,
      quantity,
      unit: line.unit || line.matched.unit || 'PCS',
      rate,
      amount: quantity * rate,
      priceLevel: pricing?.priceLevel || null,
      priceSource: pricing?.source || null,
    };
  });
}

function latestScopedDraft(identity, conversationId) {
  return Store.latestDraftForConversation({
    conversationId,
    firm: identity.authorizedFirm,
    retailerLedgerId: identity.authorizedRetailerLedgerId,
  });
}

function submitLinkedDraft(draft, author) {
  const detail = Orders.getOrderDetail(draft.linked_order_id);
  if (!detail.ok) return { ok: false, error: 'The linked order could not be found. The Avatar team will review it.' };
  if (detail.order.status === 'Draft') {
    const submitted = Orders.submitOrder(draft.linked_order_id, { author, role: 'Retailer' });
    if (!submitted.ok) return submitted;
  }
  const refreshed = Orders.getOrderDetail(draft.linked_order_id);
  Store.patchOrderDraft(draft.id, {
    status: 'submitted',
    submittedAt: draft.submitted_at || new Date().toISOString(),
    confirmedBy: draft.confirmed_by || author,
    confirmedAt: draft.confirmed_at || new Date().toISOString(),
  });
  return { ok: true, order: refreshed.order };
}

function confirmCanonicalDraft(draft, identity) {
  const canonical = OrderDraftEngine.getDraft(draft.canonical_draft_id);
  if (!canonical) return { ok: false, authorized: true, text: 'This order draft could not be found. The Avatar team will help you.', data: { draftId: draft.id } };
  if (canonical.status === 'submitted' && canonical.linked_order_id) {
    const existing = Orders.getOrderDetail(canonical.linked_order_id);
    Store.patchOrderDraft(draft.id, { status: 'submitted', linkedOrderId: canonical.linked_order_id });
    return {
      ok: true, authorized: true,
      text: existing.ok ? `Order ${existing.order.order_number} is already submitted for accountant approval.` : `Order draft #${draft.id} was already submitted.`,
      data: { draftId: draft.id, orderId: canonical.linked_order_id, alreadySubmitted: true },
    };
  }
  if (canonical.status !== 'ready') {
    return { ok: true, authorized: true, text: `Order draft #${draft.id} still needs item correction by the Avatar team and cannot be submitted yet.`, data: { draftId: draft.id, requiresStaffReview: true } };
  }
  const author = `WhatsApp retailer: ${identity.authorizedRetailerName}`;
  const result = OrderDraftEngine.submitDraft({ draftId: draft.canonical_draft_id, author, role: 'Retailer', acknowledgeWarnings: true });
  if (!result.ok) {
    Store.patchOrderDraft(draft.id, { status: 'needs_correction', note: result.error || 'Order creation failed' });
    return { ok: false, authorized: true, text: 'The order could not be created safely. The Avatar team will review it.', data: { draftId: draft.id } };
  }
  Store.patchOrderDraft(draft.id, { status: 'submitted', linkedOrderId: result.orderId, confirmedBy: author, confirmedAt: new Date().toISOString() });
  return {
    ok: true, authorized: true,
    text: `Order ${result.orderNumber} has been submitted for accountant approval. We will update you after review.`,
    data: { draftId: draft.id, orderId: result.orderId, orderNumber: result.orderNumber, submitted: true },
  };
}

export function confirmLatestOrderDraft({ identity, conversationId }) {
  const denied = guard(identity); if (denied) return denied;
  const draft = latestScopedDraft(identity, conversationId);
  if (!draft) return { ok: true, authorized: true, text: 'There is no order draft waiting for confirmation.', data: null };
  if (draft.status === 'cancelled' || draft.status === 'rejected') {
    return { ok: true, authorized: true, text: `Order draft #${draft.id} is already cancelled.`, data: { draftId: draft.id } };
  }
  if (draft.status === 'submitted' && draft.linked_order_id) {
    const existing = Orders.getOrderDetail(draft.linked_order_id);
    return {
      ok: true,
      authorized: true,
      text: existing.ok
        ? `Order ${existing.order.order_number} is already submitted for accountant approval.`
        : `Order draft #${draft.id} was already submitted.`,
      data: { draftId: draft.id, orderId: draft.linked_order_id, alreadySubmitted: true },
    };
  }
  if (draft.canonical_draft_id) return confirmCanonicalDraft(draft, identity);
  if (draft.confidence !== 'High') {
    return {
      ok: true,
      authorized: true,
      text: `Order draft #${draft.id} still needs item correction by the Avatar team and cannot be submitted yet.`,
      data: { draftId: draft.id, requiresStaffReview: true },
    };
  }

  const author = `WhatsApp retailer: ${identity.authorizedRetailerName}`;
  if (draft.linked_order_id) {
    const linked = submitLinkedDraft(draft, author);
    if (!linked.ok) return { ok: false, authorized: true, text: linked.error || 'The order could not be submitted.', data: { draftId: draft.id } };
    return {
      ok: true,
      authorized: true,
      text: `Order ${linked.order.order_number} has been submitted for accountant approval. We will update you after review.`,
      data: { draftId: draft.id, orderId: linked.order.id, orderNumber: linked.order.order_number, submitted: true },
    };
  }

  const items = draftItems(draft);
  if (!items.length || items.some((item) => !(item.quantity > 0) || !(item.rate > 0))) {
    Store.patchOrderDraft(draft.id, {
      status: 'needs_correction',
      note: 'A confirmed WhatsApp draft had a missing quantity or price.',
    });
    return {
      ok: false,
      authorized: true,
      text: `Order draft #${draft.id} needs a price or quantity correction. The Avatar team will review it; nothing was submitted.`,
      data: { draftId: draft.id, requiresStaffReview: true },
    };
  }

  Store.patchOrderDraft(draft.id, {
    status: 'confirmed',
    confirmedBy: author,
    confirmedAt: new Date().toISOString(),
  });
  const created = Orders.createOrder({
    firm: draft.firm,
    retailerLedgerName: draft.retailer_ledger_name,
    orderDate: todayIndiaYmd(),
    items,
    createdBy: author,
    role: 'Retailer',
  });
  if (!created.ok) {
    Store.patchOrderDraft(draft.id, { status: 'needs_correction', note: created.error || 'Order creation failed' });
    return { ok: false, authorized: true, text: 'The order could not be created safely. The Avatar team will review it.', data: { draftId: draft.id } };
  }
  Store.patchOrderDraft(draft.id, { status: 'approved', linkedOrderId: created.id });
  const submitted = submitLinkedDraft({ ...draft, linked_order_id: created.id }, author);
  if (!submitted.ok) {
    return {
      ok: false,
      authorized: true,
      text: `Order ${created.orderNumber} was saved as a draft but could not be submitted. The Avatar team will review it.`,
      data: { draftId: draft.id, orderId: created.id, orderNumber: created.orderNumber },
    };
  }
  return {
    ok: true,
    authorized: true,
    text: `Order ${submitted.order.order_number} has been submitted for accountant approval. We will update you after review.`,
    data: { draftId: draft.id, orderId: created.id, orderNumber: submitted.order.order_number, submitted: true },
  };
}

export function cancelLatestOrderDraft({ identity, conversationId }) {
  const denied = guard(identity); if (denied) return denied;
  const draft = latestScopedDraft(identity, conversationId);
  if (!draft) return { ok: true, authorized: true, text: 'There is no order draft waiting to cancel.', data: null };
  if (draft.linked_order_id || draft.status === 'submitted') {
    return {
      ok: true,
      authorized: true,
      text: 'That order has already been submitted. Please ask the Avatar team to cancel it.',
      data: { draftId: draft.id, orderId: draft.linked_order_id, requiresStaffAction: true },
    };
  }
  if (draft.canonical_draft_id) {
    const discarded = OrderDraftEngine.discardDraft({ draftId: draft.canonical_draft_id, author: `WhatsApp retailer: ${identity.authorizedRetailerName}`, note: 'Cancelled by linked retailer from WhatsApp.' });
    if (!discarded.ok) return { ok: false, authorized: true, text: discarded.error || 'The order draft could not be cancelled.', data: { draftId: draft.id } };
  }
  Store.patchOrderDraft(draft.id, {
    status: 'cancelled',
    cancelledAt: new Date().toISOString(),
    note: 'Cancelled by linked retailer from WhatsApp.',
  });
  return { ok: true, authorized: true, text: `Order draft #${draft.id} has been cancelled. Nothing was submitted.`, data: { draftId: draft.id, cancelled: true } };
}

export function generateStatement({ identity }) {
  const denied = guard(identity); if (denied) return denied;
  return {
    ok: true,
    authorized: true,
    text: 'I am preparing your private account statement PDF now.',
    data: {
      documentRequested: true,
      documentType: 'ledger_statement',
      retailer: identity.authorizedRetailerName,
      firm: identity.authorizedFirm,
    },
  };
}

export function createServiceComplaint({ identity, text, messageType = 'text', conversationId, kind = 'complaint' }) {
  const denied = guard(identity); if (denied) return denied;
  const warranty = kind === 'warranty';
  const description = String(text || '').trim();
  if (!description) return { ok: false, authorized: true, text: 'Please describe the product problem in a message so I can register the complaint.', data: { requiresStaffReview: false } };
  const created = CustomerOps.createComplaint({
    firm: SERVICE_COMMON_FIRM,
    retailerLedgerName: identity.authorizedRetailerName,
    customerName: identity.authorizedRetailerName,
    phone: identity.phone || null,
    issueText: warranty ? `Warranty claim: ${description}` : description,
    warrantyStatus: warranty ? 'Claimed by retailer' : undefined,
    priority: warranty ? 'High' : undefined,
    sourceChannel: 'whatsapp',
    author: `WhatsApp retailer: ${identity.authorizedRetailerName}`,
  });
  if (!created.ok) return { ok: false, authorized: true, text: 'I could not register the complaint safely. The Avatar team will help you shortly.', data: { requiresStaffReview: true } };
  return {
    ok: true,
    authorized: true,
    text: warranty
      ? `Your warranty claim ${created.reference} has been registered. The Avatar team will check it and update you here.`
      : `Your complaint ${created.reference} has been registered. The Avatar service team will update you here.`,
    data: { complaintId: created.id, complaintReference: created.reference, conversationId, mediaReceived: messageType !== 'text', requiresStaffReview: true },
  };
}
export function uploadOrderForReview({ identity, text, conversationId, messageId }) {
  const denied = guard(identity); if (denied) return denied;
  const body = stripOrderLeadIn(text);
  if (!body) return { ok: true, authorized: true, text: 'I could not see any items in your order. Please write them again.', data: { draftId: null } };
  const canonical = OrderDraftEngine.createDraftFromText({
    firm: identity.authorizedFirm, retailerLedgerName: identity.authorizedRetailerName, retailerLedgerId: identity.authorizedRetailerLedgerId,
    salesman: null, text: body, author: 'whatsapp-bot', sourceChannel: 'whatsapp', sourceReference: String(conversationId ?? ''),
  });
  const lines = (canonical.draft?.lines || []).filter((l) => !l.removed);
  if (!canonical.ok || !lines.length) {
    return { ok: true, authorized: true, text: 'I could not read the items in your order. Please write each item on its own line.', data: { draftId: null } };
  }
  const matched = lines.filter((l) => l.matchedItem).length;
  const draftId = Store.addOrderDraft({
    conversationId, firm: identity.authorizedFirm, retailerLedgerId: identity.authorizedRetailerLedgerId, retailerLedgerName: identity.authorizedRetailerName,
    sourceText: body, parsed: [], matched: [], confidence: matched === lines.length ? 'High' : matched ? 'Partial' : 'Low',
    createdBy: 'bot', sourceMessageId: messageId ?? null, canonicalDraftId: canonical.draft.id,
  });
  return {
    ok: true, authorized: true, text: ORDER_DONE_REPLY,
    data: { draftId, canonicalDraftId: canonical.draft.id, lines: lines.length, matched, uploadedForReview: true },
  };
}

export const TOOLS = {
  getOutstanding, getLastBills, getPendingOrders, getOrderStatus, getDispatchStatus,
  getShortageItems, getActiveSchemes, getPriceList, getSalesmanContact, getSalesRanking, createOrderDraft,
  confirmLatestOrderDraft, cancelLatestOrderDraft, generateStatement, createServiceComplaint, uploadOrderForReview,
};
