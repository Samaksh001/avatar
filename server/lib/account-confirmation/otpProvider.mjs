import * as WaProvider from '../whatsappProvider.mjs';
import { normalizePhone } from '../whatsappIdentity.mjs';
import { profile } from '../companyProfileCore.mjs';

const SMS_MODE = process.env.AVATAR_SMS_PROVIDER_MODE || 'off';

export function isSmsConfigured() {
  return SMS_MODE !== 'off';
}

async function sendSms(phone, text) {
  return { status: 'failed', error: 'No SMS provider configured' };
}

export async function sendOtp({ phone, code, waSettings, whatsappEnabled }) {
  const text = `Your ${profile().app.name} account confirmation code is ${code}. It expires shortly. Do not share this code with anyone.`;

  if (isSmsConfigured()) {
    const sms = await sendSms(phone, text);
    if (sms.status === 'sent') return { status: 'sent', channel: 'sms', providerMessageId: sms.providerMessageId || null, devCode: null };
  }

  if (whatsappEnabled && WaProvider.isConfigured(waSettings)) {
    const n = normalizePhone(phone);
    const wa = await WaProvider.sendText({ to: n.normalized || phone, body: text, cfg: waSettings });
    if (wa.status === 'sent') return { status: 'sent', channel: 'whatsapp', providerMessageId: wa.providerMessageId || null, devCode: null };
  }

  return { status: 'manual_relay', channel: 'manual', providerMessageId: null, devCode: code };
}
