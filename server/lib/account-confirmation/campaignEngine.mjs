import * as Store from './accountConfirmationStore.mjs';
import * as StatementService from './statementSnapshotService.mjs';
import * as PublicPortal from './publicPortal.mjs';
import { publicAppUrl } from './publicPortal.mjs'; 
import * as Delivery from './campaignDelivery.mjs';
import * as WhatsAppConnect from '../whatsappConnect.mjs';
import { createCampaign, listCampaigns, getCampaignDetail, previewCampaign, matchRetailers, campaignReminderSchedule } from './campaignReadCore.mjs';
export { createCampaign, listCampaigns, getCampaignDetail, previewCampaign };

export async function launchCampaign({ campaignId, performedBy }) {
  const campaign = Store.getCampaign(campaignId);
  if (!campaign) return { ok: false, error: 'Campaign not found.' };
  if (campaign.status !== 'Draft') return { ok: false, error: `This campaign has already been launched (status: ${campaign.status}).` };

  const filter = JSON.parse(campaign.filter_json || '{}');
  const matched = matchRetailers(campaign.firm, filter);
  const settings = Store.getSettings();
  const waSettings = WhatsAppConnect.getSettings();
  const baseUrl = publicAppUrl();
  const canAutoSend = !!settings.campaign_whatsapp_enabled && !!baseUrl;

  const results = [];
  for (const r of matched) {
    const existing = Store.getOpenRequestForRetailer(campaign.firm, r.ledgerName);
    if (existing) { results.push({ retailer: r.ledgerName, ok: false, skipped: true, reason: `Already has an open request (status: ${existing.status})` }); continue; }

    const snap = await StatementService.generateSnapshot({ firm: campaign.firm, retailerLedgerName: r.ledgerName, cutoffDate: campaign.cutoff_date, generatedBy: performedBy });
    if (!snap.ok) { results.push({ retailer: r.ledgerName, ok: false, skipped: false, reason: snap.error }); continue; }

    const invite = PublicPortal.createInvitation({ firm: campaign.firm, retailerLedgerName: r.ledgerName, snapshotId: snap.snapshotId, createdBy: performedBy, channel: campaign.channel || 'whatsapp', campaignId });
    if (!invite.ok) { results.push({ retailer: r.ledgerName, ok: false, skipped: false, reason: invite.error, ambiguous: invite.ambiguous || false }); continue; }

    let delivery = { status: 'ready_for_manual_send', channel: 'manual', providerMessageId: null };
    if (invite.link) {
      const snapshotRow = Store.getSnapshot(snap.snapshotId);
      delivery = await Delivery.sendInvitationLink({ phone: invite.phone, link: invite.link, statementNumber: snap.statementNumber, closingBalancePaise: snapshotRow.closing_balance_paise, waSettings, whatsappEnabled: canAutoSend, firm: campaign.firm, ledger: r.ledgerName });
    }
    Store.logCommunication({ requestId: invite.requestId, channel: delivery.channel, template: 'campaign_invitation', recipient: invite.phone, status: delivery.status, providerMessageId: delivery.providerMessageId });
    results.push({ retailer: r.ledgerName, ok: true, skipped: false, requestId: invite.requestId, statementNumber: snap.statementNumber, deliveryStatus: delivery.status, deliveryChannel: delivery.channel, ...(delivery.noRetailerApp ? { noRetailerApp: true } : {}) });
  }

  const anySucceeded = results.some((r) => r.ok);
  if (anySucceeded) Store.updateCampaignStatus(campaignId, 'Active');
  return {
    ok: true, campaignId, total: matched.length, campaignStatus: anySucceeded ? 'Active' : 'Draft',
    sent: results.filter((r) => r.ok && r.deliveryStatus === 'sent').length,
    toRetailerApp: results.filter((r) => r.ok && r.deliveryChannel === 'retailer_app').length,
    noRetailerApp: results.filter((r) => r.ok && r.noRetailerApp).map((r) => r.retailer),
    readyForManualSend: results.filter((r) => r.ok && r.deliveryStatus === 'ready_for_manual_send').length,
    skipped: results.filter((r) => r.skipped).length,
    failed: results.filter((r) => !r.ok && !r.skipped).length,
    autoSendWasEnabled: canAutoSend,
    results,
  };
}

export async function runDueReminders({ campaignId, firm, performedBy } = {}) {
  const settings = Store.getSettings();
  const waSettings = WhatsAppConnect.getSettings();
  const baseUrl = publicAppUrl();
  const canAutoSend = !!settings.campaign_whatsapp_enabled && !!baseUrl;

  const opts = {};
  if (firm) opts.firm = firm;
  if (campaignId !== undefined) opts.campaignId = campaignId;
  const openRequests = Store.listOpenRequests(opts);

  const nowMs = Date.now();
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

    const reissue = PublicPortal.reissueInvitationToken(req.id, performedBy);
    if (!reissue.ok) { results.push({ requestId: req.id, retailer: req.retailer_ledger_name, action: 'failed', reason: reissue.error }); continue; }

    let delivery = { status: 'ready_for_manual_send', channel: 'manual', providerMessageId: null };
    if (reissue.link) {
      const snapshot = Store.getSnapshot(req.snapshot_id);
      delivery = await Delivery.sendReminder({ phone: req.phone_normalized, link: reissue.link, statementNumber: snapshot?.statement_number, daysSinceSent, waSettings, whatsappEnabled: canAutoSend, firm: req.firm, ledger: req.retailer_ledger_name });
    }
    Store.logCommunication({ requestId: req.id, channel: delivery.channel, template: 'campaign_reminder', recipient: req.phone_normalized, status: delivery.status, providerMessageId: delivery.providerMessageId });
    Store.updateRequest(req.id, { last_reminder_at: new Date().toISOString(), reminder_count: req.reminder_count + 1 });
    results.push({ requestId: req.id, retailer: req.retailer_ledger_name, action: 'reminded', reminderNumber: req.reminder_count + 1, deliveryStatus: delivery.status, deliveryChannel: delivery.channel });
  }

  return {
    ok: true, total: openRequests.length, autoSendWasEnabled: canAutoSend,
    reminded: results.filter((r) => r.action === 'reminded').length,
    expired: results.filter((r) => r.action === 'expired').length,
    notDue: results.filter((r) => r.action === 'not_due').length,
    skippedOrFailed: results.filter((r) => r.action === 'skipped_no_phone' || r.action === 'failed').length,
    results,
  };
}
