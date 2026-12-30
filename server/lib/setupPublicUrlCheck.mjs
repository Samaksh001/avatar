import { pointsToPrivate } from './privateAddress.mjs';
import { validatePublicAppUrl } from './account-confirmation/publicAppUrlValidation.mjs';

/** The first setup uses the same rules as Settings, and then looks whether the address answers. */
export async function checkSetupPublicUrl(raw) {
  if (!String(raw || '').trim()) return { ok: true, deferred: true, warning: null };
  const check = validatePublicAppUrl(raw);
  if (!check.ok) return { ok: false, error: check.errors[0] };
  if (await pointsToPrivate(new URL(check.value).hostname)) return { ok: false, error: 'This address points to a PC inside an office or home. A shop\'s phone cannot reach it.' };
  let reachable = null;
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(check.value, { signal: ctrl.signal, method: 'GET', redirect: 'manual' });
    clearTimeout(t);
    reachable = r.status < 500;
  } catch { reachable = false; }
  return {
    ok: true, deferred: false, reachable,
    warning: check.warnings.length ? 'This is a temporary address. It can change or stop working. It is fine for a test, but get your own address before you send links to shops.' : null,
  };
}
