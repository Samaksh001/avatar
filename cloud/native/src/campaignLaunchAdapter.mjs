import * as Store from '../../../server/lib/account-confirmation/accountConfirmationStore.mjs';
import { matchRetailers, campaignReminderSchedule } from '../../../server/lib/account-confirmation/campaignReadCore.mjs';
import { createInvitationCore, reissueInvitationTokenCore } from '../../../server/lib/account-confirmation/publicPortalCore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorHasCapability, resolveLegacyActor } from './legacyPermissionBridge.mjs';

export const LAUNCH_BATCH_SIZE = 8;
export const REMINDER_BATCH_SIZE = 8;

function requireAuthor(actor) {
  if (!actorHasCapability(actor, 'manageAccountConfirmation')) throw new Error('Not permitted');
  const legacy = resolveLegacyActor(actor);
  return legacy?.name || String(actor?.name || actor?.email || 'cloud-user').slice(0, 160);
}

export function prepareCampaignLaunch({ database, warehouse, campaignId, actor }) {
  return withScopedWarehouse(warehouse, () => withScopedMetaDb(database, () => {
    requireAuthor(actor);
    const campaign = Store.getCampaign(campaignId);
    if (!campaign) return { ok: false, error: 'Campaign not found.' };
    if (campaign.status !== 'Draft') return { ok: false, error: `This campaign has already been launched (status: ${campaign.status}).` };
    const filter = JSON.parse(campaign.filter_json || '{}');
    const matched = matchRetailers(campaign.firm, filter);
    const settings = Store.getSettings();
    const toProcess = [];
    const skipped = [];
    for (const r of matched) {
      const existing = Store.getOpenRequestForRetailer(campaign.firm, r.ledgerName);
      if (existing) skipped.push({ retailer: r.ledgerName, reason: `Already has an open request (status: ${existing.status})` });
      else toProcess.push({ retailer: r.ledgerName });
    }
    return {
      ok: true, firm: campaign.firm, cutoffDate: campaign.cutoff_date, channel: campaign.channel || 'whatsapp',
      total: matched.length, toProcess, skipped, campaignWhatsappEnabled: !!settings.campaign_whatsapp_enabled,
    };
  }));
}

export function campaignLaunchInviteStep({ database, actor, firm, retailerLedgerName, snapshotId, campaignId, channel, publicAppUrl }) {
  return withScopedMetaDb(database, () => {
    const author = requireAuthor(actor);
    const invite = createInvitationCore({ firm, retailerLedgerName, snapshotId, createdBy: author, channel: channel || 'whatsapp', campaignId, publicAppUrl });
    if (!invite.ok) return invite;
    const snapshot = Store.getSnapshot(snapshotId);
    return { ...invite, statementNumber: snapshot?.statement_number || null, closingBalancePaise: snapshot?.closing_balance_paise ?? null };
  });
}

export function campaignLogCommunication({ database, actor, requestId, channel, template, recipient, status, providerMessageId }) {
  return withScopedMetaDb(database, () => {
    requireAuthor(actor);
    Store.logCommunication({ requestId, channel, template, recipient, status, providerMessageId });
    return { ok: true };
  });
}

export function finalizeCampaignLaunchBatch({ database, actor, campaignId }) {
  return withScopedMetaDb(database, () => {
    requireAuthor(actor);
    Store.updateCampaignStatus(campaignId, 'Active');
    return { ok: true };
  });
}

export function prepareDueReminders({ database, actor, campaignId, firm }) {
  return withScopedMetaDb(database, () => {
    requireAuthor(actor);
    const settings = Store.getSettings();
    const opts = {};
    if (firm) opts.firm = firm;
    if (campaignId !== undefined) opts.campaignId = campaignId;
    const openRequests = Store.listOpenRequests(opts);
    const nowMs = Date.now();
    const due = [];
    const results = [];
    for (const req of openRequests) {
      if (req.invitation_expires_at && new Date(req.invitation_expires_at).getTime() < nowMs) {
        Store.updateRequest(req.id, { status: 'Expired' });
        results.push({ requestId: req.id, retailer: req.retailer_ledger_name, action: 'expired' });
        continue;
      }
      const sentAt = req.sent_at || req.created_at;
      if (!sentAt) continue;
      const daysSinceSent = Math.floor((nowMs - new Date(sentAt).getTime()) / 86_400_000);
      const schedule = campaignReminderSchedule(req.campaign_id, settings);
      const thresholdsPassed = schedule.filter((d) => daysSinceSent >= d).length;
      if (thresholdsPassed <= req.reminder_count) { results.push({ requestId: req.id, retailer: req.retailer_ledger_name, action: 'not_due', daysSinceSent }); continue; }
      if (!req.phone_normalized) { results.push({ requestId: req.id, retailer: req.retailer_ledger_name, action: 'skipped_no_phone' }); continue; }
      due.push({ requestId: req.id, retailer: req.retailer_ledger_name, daysSinceSent, reminderCount: req.reminder_count });
    }
    return { ok: true, total: openRequests.length, due, preResults: results, campaignWhatsappEnabled: !!settings.campaign_whatsapp_enabled };
  });
}

export function reminderReissueStep({ database, actor, requestId, publicAppUrl }) {
  return withScopedMetaDb(database, () => {
    const author = requireAuthor(actor);
    const reissue = reissueInvitationTokenCore(requestId, author, publicAppUrl);
    if (!reissue.ok) return reissue;
    const request = Store.getRequest(requestId);
    const snapshot = request?.snapshot_id ? Store.getSnapshot(request.snapshot_id) : null;
    return { ...reissue, statementNumber: snapshot?.statement_number || null };
  });
}

export function reminderLogStep({ database, actor, requestId, channel, template, recipient, status, providerMessageId, reminderCount }) {
  return withScopedMetaDb(database, () => {
    requireAuthor(actor);
    Store.logCommunication({ requestId, channel, template, recipient, status, providerMessageId });
    Store.updateRequest(requestId, { last_reminder_at: new Date().toISOString(), reminder_count: reminderCount });
    return { ok: true };
  });
}
