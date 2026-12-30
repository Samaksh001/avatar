import { loadSettings } from '../config.mjs';
import { sealOrderLink, ORDER_LINK_DAYS } from '../../cloud/shared/orderLink.mjs';
import { companyIdForFirm, config as cloudConfig } from './whatsappCloudIngest.mjs';
import { safeFetch } from './testRun.mjs';
import { publicAppUrl } from './webAddress.mjs';

export { ORDER_LINK_DAYS };

export async function placeCartOrder(identity, cart, messageId) {
  if (identity?.status !== 'linked') return { ok: false, error: 'not linked' };
  if (!cart?.items?.length) return { ok: false, error: 'The cart was empty.' };
  const link = await orderPageLink(identity);
  if (!link) return { ok: false, error: 'Orders from the catalogue are not set up yet.' };
  const { origin, pathname } = new URL(link);
  const token = pathname.replace(/^\/o\//, '');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`wa-cart|${messageId || JSON.stringify(cart.items)}`));
  const requestId = [...new Uint8Array(digest)].slice(0, 20).map((b) => b.toString(16).padStart(2, '0')).join('');
  try {
    const res = await safeFetch()(`${origin}/api/public/order-link/place`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-avatar-order-link': token },
      body: JSON.stringify({ requestId, items: cart.items, note: cart.note ? `WhatsApp cart: ${cart.note}` : 'WhatsApp cart' }),
      signal: AbortSignal.timeout(30000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return { ok: false, error: data?.error || `The order could not be saved (HTTP ${res.status}).` };
    return { ok: true, orderNumber: data.orderNumber, lines: data.lines ?? cart.items.length };
  } catch (error) {
    return { ok: false, error: 'The order could not reach Avatar right now.', detail: String(error?.message || error) };
  }
}

export async function orderPageLink(identity) {
  if (identity?.status !== 'linked' || !identity.authorizedFirm || !identity.authorizedRetailerName) return null;
  const cfg = cloudConfig();
  if (!cfg.secret) return null;
  const base = String(loadSettings().orderPageBaseUrl || publicAppUrl() || cfg.baseUrl || '').trim().replace(/\/+$/, '');
  if (!/^https:\/\//.test(base)) return null;
  const companyId = companyIdForFirm(identity.authorizedFirm, cfg);
  if (!companyId) return null;
  const token = await sealOrderLink({ companyId, ledger: identity.authorizedRetailerName }, cfg.secret);
  return `${base}/o/${token}`;
}
