// The one place that knows the address people outside the office use to open this app.
// Settings > Public web address comes first, then AVATAR_PUBLIC_APP_URL.
import { loadSettings } from '../config.mjs';
import { profile } from './companyProfile.mjs';
import { isUsablePublicUrl } from './account-confirmation/publicAppUrlValidation.mjs';

export const SET_ADDRESS_FIRST = 'Set your web address first (Settings, Public web address).';
export const WHATSAPP_HOOK_PATH = '/api/whatsapp/webhook';

/** https://shop.example without a last slash, or null when none is saved or it cannot work from outside. */
export function publicAppUrl() {
  const fromSettings = String(loadSettings().publicAppUrl || '').trim();
  const raw = (fromSettings || String(process.env.AVATAR_PUBLIC_APP_URL || '')).trim().replace(/\/+$/, '');
  return isUsablePublicUrl(raw) ? new URL(raw).origin : null;
}
/** The address Meta must send WhatsApp messages to, or '' when no web address is saved. */
export function whatsappWebhookUrl(secrets = {}) {
  if (secrets.publicWebhookUrl) return secrets.publicWebhookUrl;
  const base = publicAppUrl();
  return base ? `${base}${WHATSAPP_HOOK_PATH}` : '';
}
/** The company's own website from Company settings, or ''. */
export const websiteUrl = () => String(profile().company.website || '').trim().replace(/\/+$/, '');
