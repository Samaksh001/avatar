import * as Store from './accountConfirmationStore.mjs';
import * as Retailer360 from '../retailer360.mjs';
import { resolveRetailerPhone } from './phoneResolver.mjs';

function matchRetailers(firm, filter) {
  const { rows } = Retailer360.listRetailers({ ...(filter || {}), firm, limit: 5000 });
  return rows;
}

export function createCampaign(c) {
  if (!c.firm || c.firm === '__combined__') return { ok: false, error: 'A specific real firm is required for a campaign — a statement is always issued by one real company.' };
  if (!c.name || !String(c.name).trim()) return { ok: false, error: 'A campaign name is required.' };
  if (!c.cutoffDate) return { ok: false, error: 'A statement cutoff date is required.' };
  const reminderSchedule = Array.isArray(c.reminderSchedule) && c.reminderSchedule.length
    ? c.reminderSchedule.map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b)
    : [3, 7, 14];
  const campaignId = Store.createCampaign({ ...c, reminderSchedule });
  return { ok: true, campaignId };
}
export function listCampaigns(firm) { return Store.listCampaigns(firm && firm !== '__combined__' ? firm : undefined); }
export function getCampaignDetail(id) {
  const campaign = Store.getCampaign(id);
  if (!campaign) return { ok: false, error: 'Campaign not found.' };
  return { ok: true, campaign, requests: Store.listRequestsForCampaign(id) };
}

export function previewCampaign({ firm, filter }) {
  if (!firm || firm === '__combined__') return { ok: false, error: 'A specific real firm is required.' };
  const matched = matchRetailers(firm, filter);
  const rows = matched.map((r) => {
    const existing = Store.getOpenRequestForRetailer(firm, r.ledgerName);
    const phone = resolveRetailerPhone(firm, r.ledgerName);
    const skipReason = existing ? `Already has an open confirmation request (status: ${existing.status})` : (!phone.ok ? (phone.ambiguous ? 'Ambiguous phone on file — needs staff resolution' : 'No usable phone on file') : null);
    return { retailerLedgerName: r.ledgerName, outstanding: r.outstanding, salesman: r.salesman || null, phoneOk: phone.ok, willSkip: !!skipReason, skipReason };
  });
  return { ok: true, total: rows.length, eligible: rows.filter((r) => !r.willSkip).length, rows };
}

export { matchRetailers };

export function campaignReminderSchedule(campaignId, settings) {
  const parse = (json) => { try { const arr = JSON.parse(json); return Array.isArray(arr) && arr.length ? arr.map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b) : null; } catch { return null; } };
  if (campaignId) {
    const campaign = Store.getCampaign(campaignId);
    const fromCampaign = campaign ? parse(campaign.reminder_schedule_json) : null;
    if (fromCampaign) return fromCampaign;
  }
  return parse(settings.reminder_schedule_days) || [3, 7, 14];
}
