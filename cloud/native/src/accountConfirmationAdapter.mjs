import * as AcctSnapshot from '../../../server/lib/account-confirmation/statementReadCore.mjs';
import * as AcctDashboard from '../../../server/lib/account-confirmation/dashboardService.mjs';
import * as CampaignEngine from '../../../server/lib/account-confirmation/campaignReadCore.mjs';
import * as PublicPortalCore from '../../../server/lib/account-confirmation/publicPortalCore.mjs';
import { createInvitationCore, reissueInvitationTokenCore } from '../../../server/lib/account-confirmation/publicPortalCore.mjs';
import * as AcctConfirm from '../../../server/lib/account-confirmation/accountConfirmationStore.mjs';
import * as Reconciliation from '../../../server/lib/account-confirmation/reconciliationService.mjs';
import { getManualRelayCode } from '../../../server/lib/account-confirmation/otpVerificationCore.mjs';
import { getPrivacyNotice } from '../../../server/lib/account-confirmation/privacyNotice.mjs';
import { decodeRetailerId } from '../../../server/lib/retailer360.mjs';
import { encodeShardId } from './shardIdCodec.mjs';
import { resolveRetailerPhone } from '../../../server/lib/account-confirmation/phoneResolver.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { withScopedFirmDbs } from '../../../server/lib/sourceDbRuntime.mjs';
import { actorHasCapability, resolveLegacyActor } from './legacyPermissionBridge.mjs';
import { verifyChain } from '../../../server/lib/account-confirmation/auditChainCore.mjs';
import { sha256Hex } from '../../shared/syncSha256.mjs';
import { getFile } from './fileStore.mjs';

const warehouseScope = (database, warehouse, run) => withScopedWarehouse(warehouse, () => withScopedFirmDbs([{ key: warehouse.key, firm: warehouse.name, db: database }], run));

const READ_CAPS = {
  '/api/account-confirmation/snapshots': 'manageAccountConfirmation',
  '/api/account-confirmation/reconciliation/queue': 'manageAccountConfirmation',
  '/api/account-confirmation/campaigns': 'manageAccountConfirmation',
  '/api/account-confirmation/requests': 'viewAccountConfirmation',
  '/api/account-confirmation/requests/latest-per-retailer': 'viewAccountConfirmation',
  '/api/account-confirmation/salesmen': 'viewAccountConfirmation',
  '/api/account-confirmation/disputes': 'manageAccountConfirmation',
};
const WRITE_CAPS = {
  '/api/account-confirmation/campaigns/preview': 'manageAccountConfirmation',
  '/api/account-confirmation/campaigns': 'manageAccountConfirmation',
};

export const isAccountConfirmationPublicPath = (pathname) => pathname === '/api/public/account-confirmation/privacy-notice';
export const isAccountConfirmationReadPath = (pathname) => Object.hasOwn(READ_CAPS, pathname)
  || /^\/api\/account-confirmation\/retailers\/[^/]+\/snapshots$/.test(pathname)
  || /^\/api\/account-confirmation\/snapshots\/\d+$/.test(pathname)
  || /^\/api\/account-confirmation\/retailers\/[^/]+\/phone$/.test(pathname)
  || /^\/api\/account-confirmation\/campaigns\/\d+$/.test(pathname)
  || /^\/api\/account-confirmation\/requests\/\d+$/.test(pathname)
  || /^\/api\/account-confirmation\/requests\/\d+\/relay-code$/.test(pathname)
  || /^\/api\/account-confirmation\/disputes\/\d+$/.test(pathname)
  || pathname === '/api/account-confirmation/evidence/chain';
export const isAccountConfirmationWritePath = (pathname) => Object.hasOwn(WRITE_CAPS, pathname)
  || /^\/api\/account-confirmation\/disputes\/\d+\/resolve$/.test(pathname)
  || /^\/api\/account-confirmation\/snapshots\/\d+\/invite$/.test(pathname)
  || /^\/api\/account-confirmation\/requests\/\d+\/(?:reissue|expire)$/.test(pathname);

export function queryAccountConfirmationPublic(pathname) {
  if (pathname !== '/api/public/account-confirmation/privacy-notice') return undefined;
  return { ok: true, ...getPrivacyNotice() };
}

const ROWS_ID_ENCODED_PATHS = new Set([
  '/api/account-confirmation/snapshots', '/api/account-confirmation/reconciliation/queue',
  '/api/account-confirmation/disputes', '/api/account-confirmation/campaigns',
  '/api/account-confirmation/requests', '/api/account-confirmation/requests/latest-per-retailer',
]);
function encodeIds(result, pathname, shardId) {
  if (!result || !shardId) return result;
  const enc = (id) => (id == null ? id : encodeShardId(shardId, id));
  if (ROWS_ID_ENCODED_PATHS.has(pathname) && Array.isArray(result.rows)) { for (const row of result.rows) if (row?.id != null) row.id = enc(row.id); return result; }
  if (result.campaign) { if (result.campaign.id != null) result.campaign.id = enc(result.campaign.id); if (Array.isArray(result.requests)) for (const r of result.requests) if (r?.id != null) r.id = enc(r.id); }
  if (result.request) { if (result.request.id != null) result.request.id = enc(result.request.id); if (Array.isArray(result.disputes)) for (const d of result.disputes) if (d?.id != null) d.id = enc(d.id); }
  if (result.dispute) { if (result.dispute.id != null) result.dispute.id = enc(result.dispute.id); if (Array.isArray(result.attachments)) for (const a of result.attachments) if (a?.id != null) a.id = enc(a.id); }
  if (/^\/api\/account-confirmation\/snapshots\/\d+$/.test(pathname) && result.id != null && result.entries) result.id = enc(result.id);
  return result;
}
export function queryAccountConfirmationRead({ database, warehouse, url, actor, shardId }) {
  const pathname = url.pathname;
  if (!isAccountConfirmationReadPath(pathname)) return undefined;
  return encodeIds(withScopedMetaDb(database, () => {
    const search = url.searchParams;
    const retailerSnapshotsMatch = pathname.match(/^\/api\/account-confirmation\/retailers\/([^/]+)\/snapshots$/);
    if (retailerSnapshotsMatch) {
      if (!actorHasCapability(actor, 'viewAccountConfirmation')) throw new Error('Not permitted');
      const decoded = decodeRetailerId(decodeURIComponent(retailerSnapshotsMatch[1]));
      if (!decoded) return { rows: [] };
      return { rows: AcctSnapshot.listSnapshotsForRetailer(decoded.firm, decoded.ledgerName) };
    }
    const snapshotDetailMatch = pathname.match(/^\/api\/account-confirmation\/snapshots\/(\d+)$/);
    if (snapshotDetailMatch) {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      const snap = AcctSnapshot.getSnapshotWithEntries(Number(snapshotDetailMatch[1]));
      return snap || { ok: false, error: 'Snapshot not found' };
    }
    const retailerPhoneMatch = pathname.match(/^\/api\/account-confirmation\/retailers\/([^/]+)\/phone$/);
    if (retailerPhoneMatch) {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      const decoded = decodeRetailerId(decodeURIComponent(retailerPhoneMatch[1]));
      if (!decoded) return { ok: false, error: 'Invalid retailer id' };
      return resolveRetailerPhone(decoded.firm, decoded.ledgerName);
    }
    const campaignDetailMatch = pathname.match(/^\/api\/account-confirmation\/campaigns\/(\d+)$/);
    if (campaignDetailMatch) {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      return CampaignEngine.getCampaignDetail(Number(campaignDetailMatch[1]));
    }
    const relayCodeMatch = pathname.match(/^\/api\/account-confirmation\/requests\/(\d+)\/relay-code$/);
    if (relayCodeMatch) {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      const req = AcctConfirm.getRequest(Number(relayCodeMatch[1]));
      if (!req) return { ok: false, error: 'Request not found' };
      return { ok: true, relay: getManualRelayCode(req.id, req.phone_normalized) };
    }
    const requestDetailMatch = pathname.match(/^\/api\/account-confirmation\/requests\/(\d+)$/);
    if (requestDetailMatch) {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      const req = AcctConfirm.getRequest(Number(requestDetailMatch[1]));
      if (!req) return { ok: false, error: 'Request not found' };
      const acceptances = AcctConfirm.listAcceptancesForRequest(req.id);
      const disputes = AcctConfirm.listDisputes({}).filter((d) => d.request_id === req.id).map((d) => ({ ...d, items: AcctConfirm.listDisputeItems(d.id) }));
      return { ok: true, request: req, acceptances, disputes };
    }
    const disputeDetailMatch = pathname.match(/^\/api\/account-confirmation\/disputes\/(\d+)$/);
    if (disputeDetailMatch) {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      const dispute = AcctConfirm.getDispute(Number(disputeDetailMatch[1]));
      if (!dispute) return { ok: false, error: 'Dispute not found' };
      const items = AcctConfirm.listDisputeItems(dispute.id);
      const attachments = AcctConfirm.listAttachments(dispute.id);
      const req = AcctConfirm.getRequest(dispute.request_id);
      return { ok: true, dispute, items, attachments, request: req };
    }
    if (pathname === '/api/account-confirmation/evidence/chain') {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      const requestId = search.get('requestId');
      if (!requestId) return { ok: false, error: 'requestId is required.' };
      return verifyChain(Number(requestId));
    }
    if (!actorHasCapability(actor, READ_CAPS[pathname])) throw new Error('Not permitted');

    if (pathname === '/api/account-confirmation/snapshots') return { rows: AcctSnapshot.listSnapshotsForRetailer(search.get('firm'), search.get('retailerLedgerName')) };
    if (pathname === '/api/account-confirmation/reconciliation/queue') return { rows: AcctConfirm.listDisputes({ firm: search.get('firm'), status: search.get('status') || 'Open' }) };
    if (pathname === '/api/account-confirmation/disputes') return { rows: AcctConfirm.listDisputes({ firm: search.get('firm'), status: search.get('status') }) };
    if (pathname === '/api/account-confirmation/campaigns') return { rows: CampaignEngine.listCampaigns(search.get('firm')) };
    if (pathname === '/api/account-confirmation/requests') return { rows: PublicPortalCore.listRequestsForRetailer(search.get('firm'), search.get('retailerLedgerName')) };
    if (pathname === '/api/account-confirmation/requests/latest-per-retailer') return warehouseScope(database, warehouse, () => ({ rows: AcctDashboard.listDashboardRequests({ firm: search.get('firm'), user: resolveLegacyActor(actor) }) }));
    if (pathname === '/api/account-confirmation/salesmen') return warehouseScope(database, warehouse, () => ({ rows: AcctDashboard.listSalesmenForFirm(search.get('firm'), resolveLegacyActor(actor)) }));
    return undefined;
  }), pathname, shardId);
}

export function queryAccountConfirmationWrite({ database, warehouse, pathname, body, actor, publicAppUrl }) {
  if (!isAccountConfirmationWritePath(pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    const legacy = resolveLegacyActor(actor);
    const author = legacy?.name || String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);

    const resolveMatch = pathname.match(/^\/api\/account-confirmation\/disputes\/(\d+)\/resolve$/);
    if (resolveMatch) {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      return Reconciliation.resolveDispute({ disputeId: Number(resolveMatch[1]), decision: body?.decision, note: body?.note, performedBy: author });
    }
    const inviteMatch = pathname.match(/^\/api\/account-confirmation\/snapshots\/(\d+)\/invite$/);
    if (inviteMatch) {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      const snapshot = AcctConfirm.getSnapshot(Number(inviteMatch[1]));
      if (!snapshot) return { ok: false, error: 'Snapshot not found' };
      return createInvitationCore({
        firm: snapshot.firm, retailerLedgerName: snapshot.retailer_ledger_name, snapshotId: snapshot.id,
        createdBy: author, channel: body?.channel || 'manual', publicAppUrl,
      });
    }
    const reissueMatch = pathname.match(/^\/api\/account-confirmation\/requests\/(\d+)\/reissue$/);
    if (reissueMatch) {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      return reissueInvitationTokenCore(Number(reissueMatch[1]), author, publicAppUrl);
    }
    const expireMatch = pathname.match(/^\/api\/account-confirmation\/requests\/(\d+)\/expire$/);
    if (expireMatch) {
      if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
      return PublicPortalCore.expireInvitation(Number(expireMatch[1]), author);
    }
    if (!actorHasCapability(actor, WRITE_CAPS[pathname])) throw new Error('Not permitted');
    if (pathname === '/api/account-confirmation/campaigns/preview') return warehouseScope(database, warehouse, () => CampaignEngine.previewCampaign({ firm: body?.firm, filter: body?.filter || {} }));
    if (pathname === '/api/account-confirmation/campaigns') {
      return CampaignEngine.createCampaign({
        name: body?.name, firm: body?.firm, cutoffDate: body?.cutoffDate, filter: body?.filter || {},
        channel: body?.channel, reminderSchedule: body?.reminderSchedule, expiryDate: body?.expiryDate, owner: body?.owner, createdBy: author,
      });
    }
    return undefined;
  });
}

const ATTACHMENT_MAGIC_CHECKS = [
  (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, 
  (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47, 
  (b) => b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46, 
  (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d, 
  (b) => { const s = String.fromCharCode(...b.slice(8, 12)); return b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 && ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'].includes(s); },
];
export const BAD_ATTACHMENT_FILE_TYPE_ERROR = 'That file does not look like a supported image or PDF (JPEG/PNG/WebP/HEIC/PDF). It may be renamed or corrupted -- please upload the original file.';
export function looksLikeAllowedAttachmentBytes(bytes) {
  if (!bytes || bytes.length < 12) return false;
  return ATTACHMENT_MAGIC_CHECKS.some((test) => test(bytes));
}

export function createDisputeAttachmentWithFile({ database, disputeId, disputeItemId, actor, file }) {
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
    const dispute = AcctConfirm.getDispute(disputeId);
    if (!dispute) return { ok: false, error: 'Dispute not found.' };
    const legacy = resolveLegacyActor(actor);
    const id = AcctConfirm.insertAttachment({
      disputeId: dispute.id, disputeItemId: disputeItemId != null ? Number(disputeItemId) : null,
      originalFileName: file.filename, storedPath: file.key, mimeType: file.mimeType, sizeBytes: file.size,
      uploadedByType: 'staff', uploadedBy: legacy?.name || actor?.name || null,
    });
    return { ok: true, id };
  });
}

export function getAttachmentForStaffDownloadRecord({ database, attachmentId }) {
  return withScopedMetaDb(database, () => AcctConfirm.getAttachment(attachmentId));
}

export function createAccountConfirmationSnapshot({ database, actor, snapshot, entries, pdfR2Key }) {
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
    const snapshotId = AcctConfirm.insertSnapshot({ ...snapshot, pdfR2Key, pdfPath: null });
    AcctConfirm.insertEntries(snapshotId, entries);
    return { ok: true, snapshotId };
  });
}

export function getSnapshotForPdfDownload({ database, id }) {
  return withScopedMetaDb(database, () => AcctConfirm.getSnapshot(id));
}

function canonicalize(obj) { return JSON.stringify(sortKeysDeep(obj)); }
function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) sorted[key] = sortKeysDeep(value[key]);
    return sorted;
  }
  return value;
}
export function gatherSnapshotForVerify({ database, id, actor, skipCapabilityCheck = false }) {
  return withScopedMetaDb(database, () => {
    if (!skipCapabilityCheck && !actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
    const snapshot = AcctConfirm.getSnapshot(Number(id));
    if (!snapshot) return { ok: false, error: 'Snapshot not found.' };
    const entries = AcctConfirm.listEntries(snapshot.id);
    return { ok: true, snapshot, entries };
  });
}
export async function finishSnapshotVerify({ env, snapshot, entries }) {
  const contentForHash = canonicalize({
    firm: snapshot.firm, retailerLedgerName: snapshot.retailer_ledger_name,
    cutoffDate: snapshot.cutoff_date, periodStart: snapshot.period_start,
    openingBalancePaise: snapshot.opening_balance_paise, closingBalancePaise: snapshot.closing_balance_paise,
    totalDebitPaise: snapshot.total_debit_paise, totalCreditPaise: snapshot.total_credit_paise,
    entries: entries.map((e) => ({
      seq: e.seq, entryDate: e.entry_date, voucherType: e.voucher_type, voucherNumber: e.voucher_number, description: e.description,
      debitPaise: e.debit_paise, creditPaise: e.credit_paise, runningBalancePaise: e.running_balance_paise,
    })),
  });
  const recomputedContentHash = sha256Hex(contentForHash);
  const contentIntact = recomputedContentHash === snapshot.content_hash;

  let pdfIntact = null; let recomputedPdfHash = null;
  if (snapshot.pdf_r2_key) {
    const stored = await getFile(env.AVATAR_FILES, snapshot.pdf_r2_key);
    if (stored) { recomputedPdfHash = sha256Hex(stored.bytes); pdfIntact = recomputedPdfHash === snapshot.pdf_hash; }
    else pdfIntact = false; 
  }

  return {
    ok: true, snapshotId: snapshot.id, statementNumber: snapshot.statement_number,
    contentIntact, storedContentHash: snapshot.content_hash, recomputedContentHash,
    pdfIntact, storedPdfHash: snapshot.pdf_hash, recomputedPdfHash,
    fullyIntact: contentIntact && pdfIntact !== false,
  };
}
export function gatherEvidenceBundle({ database, requestId, actor }) {
  return withScopedMetaDb(database, () => {
    if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
    const request = AcctConfirm.getRequest(Number(requestId));
    if (!request) return { ok: false, error: 'Request not found.' };
    const snapshot = request.snapshot_id ? AcctConfirm.getSnapshot(request.snapshot_id) : null;
    const entries = snapshot ? AcctConfirm.listEntries(snapshot.id) : null;
    const acceptances = AcctConfirm.listAcceptancesForRequest(request.id);
    const disputes = AcctConfirm.listDisputes({}).filter((d) => d.request_id === request.id)
      .map((d) => ({ ...d, items: AcctConfirm.listDisputeItems(d.id), attachments: AcctConfirm.listAttachments(d.id) }));
    const reconciliation = AcctConfirm.listReconciliationActions(request.id);
    const chain = verifyChain(request.id);
    return {
      ok: true, request, snapshot, entries, acceptances, disputes, reconciliation,
      auditChain: chain.events, chainIntact: chain.chainIntact,
    };
  });
}
export async function finishEvidenceBundle({ env, gathered }) {
  const { entries, ...rest } = gathered;
  const snapshotIntegrity = gathered.snapshot ? await finishSnapshotVerify({ env, snapshot: gathered.snapshot, entries }) : null;
  return { ...rest, snapshotIntegrity };
}
