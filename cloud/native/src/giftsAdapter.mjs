import * as Gifts from '../../../server/lib/giftStore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { actorHasCapability, resolveLegacyActor } from './legacyPermissionBridge.mjs';

const READ = new Set(['/api/gifts', '/api/gift-redemptions']);
export const isGiftReadPath = (pathname) => READ.has(pathname);
export const isGiftWritePath = (pathname) =>
  pathname === '/api/gifts' ||
  /^\/api\/gifts\/\d+$/.test(pathname) ||
  /^\/api\/gifts\/\d+\/redeem$/.test(pathname) ||
  /^\/api\/gift-redemptions\/\d+\/(?:decide|fulfill)$/.test(pathname);

const id = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new Error('Invalid gift identifier'); return n; };

export function queryGiftRead({ database, url, actor }) {
  if (!isGiftReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    const privileged = actorHasCapability(actor, 'manageGifts');
    if (url.pathname === '/api/gifts') {
      return { rows: Gifts.listGifts({ firm: url.searchParams.get('firm') || undefined, activeOnly: !privileged || url.searchParams.get('activeOnly') !== '0' }) };
    }
    const legacy = resolveLegacyActor(actor);
    const requestedUserId = url.searchParams.get('userId') ? Number(url.searchParams.get('userId')) : null;
    const userId = privileged && requestedUserId ? requestedUserId : (privileged && url.searchParams.get('all') === '1' ? undefined : legacy?.id);
    if (!privileged && !legacy) throw new Error('No recognized staff account for this session yet');
    return { rows: Gifts.listRedemptions({ userId, firm: url.searchParams.get('firm') || undefined, status: url.searchParams.get('status') || undefined }) };
  });
}

export function queryGiftWrite({ database, pathname, body, actor }) {
  if (!isGiftWritePath(pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    const legacy = resolveLegacyActor(actor);
    if (!legacy) throw new Error('No recognized staff account for this session yet');
    if (pathname === '/api/gifts') {
      if (!actorHasCapability(actor, 'manageGifts')) throw new Error('Not permitted');
      return Gifts.createGift({ ...body, createdBy: legacy.name });
    }
    const redeemMatch = pathname.match(/^\/api\/gifts\/(\d+)\/redeem$/);
    if (redeemMatch) return Gifts.requestRedemption({ giftId: id(redeemMatch[1]), userId: legacy.id, firm: body?.firm, chosenItemName: body?.chosenItemName, note: body?.note });
    const decideMatch = pathname.match(/^\/api\/gift-redemptions\/(\d+)\/decide$/);
    if (decideMatch) {
      if (!actorHasCapability(actor, 'manageGifts')) throw new Error('Not permitted');
      return Gifts.decideRedemption({ redemptionId: id(decideMatch[1]), decision: body?.decision, decidedBy: legacy.name, note: body?.note });
    }
    const fulfillMatch = pathname.match(/^\/api\/gift-redemptions\/(\d+)\/fulfill$/);
    if (fulfillMatch) {
      if (!actorHasCapability(actor, 'manageGifts')) throw new Error('Not permitted');
      return Gifts.markFulfilled({ redemptionId: id(fulfillMatch[1]), fulfilledBy: legacy.name });
    }
    if (!actorHasCapability(actor, 'manageGifts')) throw new Error('Not permitted');
    return Gifts.updateGift(id(pathname.split('/')[3]), body);
  });
}
