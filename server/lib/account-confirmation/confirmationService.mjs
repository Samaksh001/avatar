import * as Store from './accountConfirmationStore.mjs';
import { resolvePortalSession } from './otpVerificationCore.mjs';
import * as Iam from '../iamDirectory.mjs';

function loadContext(sessionToken) {
  const session = resolvePortalSession(sessionToken);
  if (!session) return { error: { ok: false, error: 'Your session has expired. Please verify your phone number again.' } };
  const request = Store.getRequest(session.request_id);
  if (!request) return { error: { ok: false, error: 'Confirmation request not found.' } };
  if (request.status === 'Confirmed' || request.status === 'Disputed') {
    return { error: { ok: false, error: `This statement has already been responded to (status: ${request.status}). Contact the Avatar office if you need to change your response.` } };
  }
  const snapshot = Store.getSnapshot(request.snapshot_id);
  if (!snapshot) return { error: { ok: false, error: 'Statement not found.' } };
  const terms = Store.getActiveTerms('en');
  if (!terms) return { error: { ok: false, error: 'No confirmation terms are configured. Please contact the Avatar office.' } };
  return { session, request, snapshot, terms };
}

function validateAuthority({ authorizedName, authorizedDesignation }) {
  if (!authorizedName || !String(authorizedName).trim()) return 'Please enter the name of the person confirming this statement.';
  if (!authorizedDesignation || !String(authorizedDesignation).trim()) return 'Please select your capacity (e.g. Owner, Manager, Accountant).';
  return null;
}

export function getTermsForSession(sessionToken) {
  const session = resolvePortalSession(sessionToken);
  if (!session) return { ok: false, error: 'Your session has expired. Please verify your phone number again.' };
  const terms = Store.getActiveTerms('en');
  if (!terms) return { ok: false, error: 'No confirmation terms are configured.' };
  return { ok: true, terms: { id: terms.id, version: terms.version, title: terms.title, content: terms.content, legalReviewStatus: terms.legal_review_status } };
}

export function submitFullConfirmation(sessionToken, body, meta) {
  const ctx = loadContext(sessionToken);
  if (ctx.error) return ctx.error;
  const { request, snapshot, terms } = ctx;

  const authorityError = validateAuthority(body);
  if (authorityError) return { ok: false, error: authorityError };
  if (!body.termsAccepted) return { ok: false, error: 'Please confirm you have read and agree to the terms shown.' };

  const acceptanceId = Store.insertAcceptance({
    requestId: request.id, snapshotId: snapshot.id, responseType: 'full',
    confirmedAmountPaise: snapshot.closing_balance_paise, disputedAmountPaise: 0,
    termsId: terms.id, termsContentHash: terms.content_hash,
    authorizedName: body.authorizedName.trim(), authorizedDesignation: body.authorizedDesignation.trim(),
    authorityDeclaration: 'I declare that I am authorized to confirm this statement on behalf of the business named in it.',
    authorizedMobile: body.authorizedMobile || null, authorizedEmail: body.authorizedEmail || null, gstinConfirmation: body.gstinConfirmation || null,
    ipAddress: meta.ipAddress, userAgent: meta.userAgent, deviceId: body.deviceId || null,
  });
  Store.updateRequest(request.id, { status: 'Confirmed', resolved_at: new Date().toISOString() });
  logAudit(request.id, 'retailer', body.authorizedName.trim(), 'confirmed_full', { acceptanceId, amountPaise: snapshot.closing_balance_paise });
  notifyStaff({ firm: request.firm, title: 'Statement confirmed', message: `${request.retailer_ledger_name} confirmed ${snapshot.statement_number} in full`, entityId: request.id, priority: 'Normal' });

  return { ok: true, acceptanceId, status: 'Confirmed' };
}

export function submitPartialConfirmation(sessionToken, body, meta) {
  const ctx = loadContext(sessionToken);
  if (ctx.error) return ctx.error;
  const { request, snapshot, terms } = ctx;

  const authorityError = validateAuthority(body);
  if (authorityError) return { ok: false, error: authorityError };
  if (!body.termsAccepted) return { ok: false, error: 'Please confirm you have read and agree to the terms shown.' };

  const items = Array.isArray(body.disputedItems) ? body.disputedItems : [];
  if (items.length === 0) return { ok: false, error: 'Please identify at least one specific item you are disputing, or use "Confirm in full" instead.' };

  const validEntryIds = new Set(Store.listEntries(snapshot.id).map((e) => e.id));
  for (const it of items) {
    if (it.entryId != null && !validEntryIds.has(Number(it.entryId))) return { ok: false, error: `Entry ${it.entryId} does not belong to this statement.` };
  }
  const disputedAmountPaise = items.reduce((sum, it) => sum + Math.max(0, Math.round(Number(it.disputedAmountPaise) || 0)), 0);
  if (disputedAmountPaise <= 0) return { ok: false, error: 'Each disputed item needs a disputed amount greater than zero.' };
  if (disputedAmountPaise > Math.abs(snapshot.closing_balance_paise)) {
    return { ok: false, error: 'The total disputed amount cannot exceed the statement balance.' };
  }
  const confirmedAmountPaise = snapshot.closing_balance_paise - Math.sign(snapshot.closing_balance_paise || 1) * disputedAmountPaise;

  const acceptanceId = Store.insertAcceptance({
    requestId: request.id, snapshotId: snapshot.id, responseType: 'partial',
    confirmedAmountPaise, disputedAmountPaise,
    termsId: terms.id, termsContentHash: terms.content_hash,
    authorizedName: body.authorizedName.trim(), authorizedDesignation: body.authorizedDesignation.trim(),
    authorityDeclaration: 'I declare that I am authorized to confirm this statement on behalf of the business named in it.',
    authorizedMobile: body.authorizedMobile || null, authorizedEmail: body.authorizedEmail || null, gstinConfirmation: body.gstinConfirmation || null,
    ipAddress: meta.ipAddress, userAgent: meta.userAgent, deviceId: body.deviceId || null,
  });

  const disputeId = Store.createDispute({ requestId: request.id, acceptanceId, scope: 'specific_items' });
  for (const it of items) {
    Store.insertDisputeItem({
      disputeId, entryId: it.entryId != null ? Number(it.entryId) : null,
      category: it.category || 'other', disputedAmountPaise: Math.round(Number(it.disputedAmountPaise) || 0),
      expectedAmountPaise: it.expectedAmountPaise != null ? Math.round(Number(it.expectedAmountPaise)) : null,
      explanation: it.explanation || null, paymentDate: it.paymentDate || null, paymentMode: it.paymentMode || null, reference: it.reference || null,
    });
  }

  Store.updateRequest(request.id, { status: 'Disputed', resolved_at: new Date().toISOString() });
  logAudit(request.id, 'retailer', body.authorizedName.trim(), 'confirmed_partial_disputed', { acceptanceId, disputeId, disputedAmountPaise, itemCount: items.length });
  notifyStaff({ firm: request.firm, title: 'Dispute raised on statement', message: `${request.retailer_ledger_name} disputed ${money(disputedAmountPaise)} on ${snapshot.statement_number} — needs review`, entityId: disputeId, priority: 'High' });

  return { ok: true, acceptanceId, disputeId, status: 'Disputed' };
}

export function recordAnswer({ request, snapshot, termsId, ok, by, as, note, saidPaise, meta = {}, deviceId = null }) {
  const terms = Store.getTermsById(termsId);
  const closing = snapshot.closing_balance_paise;
  const diff = ok || saidPaise == null ? 0 : Math.abs(closing - saidPaise);
  const acceptanceId = Store.insertAcceptance({
    requestId: request.id, snapshotId: snapshot.id, responseType: ok ? 'full' : 'partial',
    confirmedAmountPaise: ok ? closing : saidPaise, disputedAmountPaise: diff,
    termsId: terms.id, termsContentHash: terms.content_hash, authorizedName: by, authorizedDesignation: as,
    authorityDeclaration: 'I declare that I am authorized to confirm this statement on behalf of the business named in it.',
    ipAddress: meta.ipAddress, userAgent: meta.userAgent, deviceId,
  });
  let disputeId = null;
  if (!ok) {
    disputeId = Store.createDispute({ requestId: request.id, acceptanceId, scope: 'whole_balance' });
    Store.insertDisputeItem({ disputeId, entryId: null, category: 'other', disputedAmountPaise: diff, expectedAmountPaise: saidPaise, explanation: note || null });
  }
  const status = ok ? 'Confirmed' : 'Disputed';
  Store.updateRequest(request.id, { status, resolved_at: new Date().toISOString() });
  logAudit(request.id, 'retailer', by, ok ? 'confirmed_full' : 'confirmed_partial_disputed', { acceptanceId, disputeId, amountPaise: closing, saidPaise, via: 'shop app' });
  notifyStaff({ firm: request.firm, title: ok ? 'Balance confirmed' : 'Balance not agreed', message: `${request.retailer_ledger_name} ${ok ? 'confirmed' : 'does not agree with'} ${money(closing)} (${snapshot.statement_number})`, entityId: disputeId || request.id, priority: ok ? 'Normal' : 'High' });
  return { acceptanceId, disputeId, status };
}

function money(paise) { return `Rs.${(Math.abs(Math.round(Number(paise || 0))) / 100).toLocaleString('en-IN')}`; }
function notifyStaff({ firm, title, message, entityId, priority }) {
  try {
    Iam.notify({ roleTarget: 'Accountant', firm, title, message, module: 'Account Confirmation', entityType: 'confirmation_request', entityId, priority });
    Iam.notify({ roleTarget: 'Admin', firm, title, message, module: 'Account Confirmation', entityType: 'confirmation_request', entityId, priority });
  } catch {  }
}

function logAudit(requestId, actorType, actorId, action, metadata) {
  Store.appendAuditEvent({ requestId, actorType, actorId, action, metadata });
}
