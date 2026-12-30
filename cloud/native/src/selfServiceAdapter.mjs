import * as Iam from '../../../server/lib/iamDirectory.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { resolveLegacyActor } from './legacyPermissionBridge.mjs';

const READ = new Set(['/api/notifications', '/api/me/preferences']);
export const isSelfServiceReadPath = (pathname) => READ.has(pathname);
export const isSelfServiceWritePath = (pathname) => pathname === '/api/me/preferences' || /^\/api\/notifications\/\d+\/read$/.test(pathname);

export function querySelfServiceRead({ database, url, actor }) {
  if (!isSelfServiceReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    const legacy = resolveLegacyActor(actor);
    if (url.pathname === '/api/notifications') {
      if (!legacy) return [];
      return Iam.listNotifications(legacy.id, legacy.role);
    }
    if (!legacy) return { ok: true, preferences: {}, unbridged: true };
    return { ok: true, preferences: Iam.getPreferences(legacy.id) };
  });
}

export function querySelfServiceWrite({ database, pathname, body, actor }) {
  if (!isSelfServiceWritePath(pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    const legacy = resolveLegacyActor(actor);
    if (!legacy) throw new Error('This account is not in the staff directory yet, so personal settings cannot be saved for it. An administrator can add it from the Team page.');
    if (pathname === '/api/me/preferences') return { ok: true, preferences: Iam.setPreferences(legacy.id, body || {}) };
    const notificationId = Number(pathname.split('/')[3]);
    return Iam.markNotificationRead(notificationId, legacy.id);
  });
}
