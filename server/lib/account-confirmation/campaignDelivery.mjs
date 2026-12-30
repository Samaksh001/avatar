import * as WaProvider from '../whatsappProvider.mjs';
import { normalizePhone } from '../whatsappIdentity.mjs';
import { profile } from '../companyProfileCore.mjs';
import { toRetailerApp } from '../freeDelivery.mjs';

function money(paise) { return `Rs.${(Math.abs(Math.round(Number(paise || 0))) / 100).toLocaleString('en-IN')}`; }

async function viaRetailerApp({ firm, ledger, title, text }) {
  if (!ledger) return null;
  const app = await toRetailerApp({ firm, ledger, kind: 'note', title, body: text, by: 'Account confirmation' }).catch(() => null);
  return app?.delivered === 'retailer_app' ? { status: 'sent', channel: 'retailer_app', providerMessageId: null } : null;
}

export async function sendInvitationLink({ phone, link, statementNumber, closingBalancePaise, waSettings, whatsappEnabled, firm, ledger }) {
  const balancePhrase = closingBalancePaise < 0 ? `an outstanding balance of ${money(closingBalancePaise)}` : `a credit balance of ${money(closingBalancePaise)}`;
  const text = `${profile().app.name}: Your account statement ${statementNumber} shows ${balancePhrase}. Please review and confirm it here: ${link}\nThis link is personal to your business — please do not forward it.`;

  const app = await viaRetailerApp({ firm, ledger, title: 'Please confirm your account statement', text });
  if (app) return app;

  if (whatsappEnabled && WaProvider.isConfigured(waSettings)) {
    const n = normalizePhone(phone);
    const wa = await WaProvider.sendText({ to: n.normalized || phone, body: text, cfg: waSettings });
    if (wa.status === 'sent') return { status: 'sent', channel: 'whatsapp', providerMessageId: wa.providerMessageId || null };
  }

  return { status: 'ready_for_manual_send', channel: 'manual', providerMessageId: null, noRetailerApp: true };
}

export async function sendReminder({ phone, link, statementNumber, daysSinceSent, waSettings, whatsappEnabled, firm, ledger }) {
  const text = `${profile().app.name}: Reminder — your account statement ${statementNumber} is still awaiting your confirmation (sent ${daysSinceSent} day(s) ago). Please review and confirm here: ${link}`;

  const app = await viaRetailerApp({ firm, ledger, title: 'Reminder: confirm your account statement', text });
  if (app) return app;

  if (whatsappEnabled && WaProvider.isConfigured(waSettings)) {
    const n = normalizePhone(phone);
    const wa = await WaProvider.sendText({ to: n.normalized || phone, body: text, cfg: waSettings });
    if (wa.status === 'sent') return { status: 'sent', channel: 'whatsapp', providerMessageId: wa.providerMessageId || null };
  }

  return { status: 'ready_for_manual_send', channel: 'manual', providerMessageId: null, noRetailerApp: true };
}
