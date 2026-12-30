import * as Store from '../../../server/lib/orderDraftStore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse, resolveWarehouses } from '../../../server/lib/warehouseRuntime.mjs';
import { createOrderDraftEngine } from '../../../server/lib/orderDraftEngineCore.mjs';
import { parseAndMatchOrder, parseWhatsAppChat, logCorrection } from '../../../server/lib/aiOrderWriterCore.mjs';
import { extractProductCode } from '../../../server/lib/productIntelligence.mjs';
import * as Orders from '../../../server/lib/orderManagement.mjs';
import * as Iam from '../../../server/lib/iamDirectory.mjs';
import { getRetailerItemPrice, getItemPriceAtLevelFromWarehouse } from '../../../server/lib/pricing/retailerPricingCore.mjs';
import { encodeShardId, decodeShardId } from './shardIdCodec.mjs';
import { actorHasCapability, resolveLegacyActor } from './legacyPermissionBridge.mjs';

const READ = new Set(['/api/order-drafts']);
export const isOrderDraftReadPath = (pathname) => READ.has(pathname) || /^\/api\/order-drafts\/\d+$/.test(pathname) || /^\/api\/order-drafts\/\d+\/audit$/.test(pathname);
const WRITE = new Set(['/api/order-drafts', '/api/order-drafts/paste-chat']);
export const isOrderDraftWritePath = (pathname) => WRITE.has(pathname)
  || /^\/api\/order-drafts\/\d+\/lines\/[^/]+\/correct$/.test(pathname)
  || /^\/api\/order-drafts\/\d+\/retailer$/.test(pathname)
  || /^\/api\/order-drafts\/\d+\/submit$/.test(pathname)
  || /^\/api\/order-drafts\/\d+\/discard$/.test(pathname);

export const cloudEngine = createOrderDraftEngine({
  parseAndMatchOrder, parseWhatsAppChat, logCorrection, extractProductCode,
  getRetailerItemPrice,
  getItemPriceAtLevel: ({ firm, itemName, priceLevel }) => getItemPriceAtLevelFromWarehouse(firm, { itemName, priceLevel }),
  createOrder: Orders.createOrder,
  submitOrder: Orders.submitOrder,
  auditFn: Iam.audit,
  resolveWarehouses,
  store: Store,
});

export function queryOrderDraftWrite({ database, warehouse, pathname, body, actor }) {
  if (!isOrderDraftWritePath(pathname)) return undefined;
  if (!actorHasCapability(actor, 'createOrders')) throw new Error('Not permitted');
  const author = actor?.name || actor?.email || 'cloud-user';
  const role = resolveLegacyActor(actor)?.role;
  return withScopedMetaDb(database, () => withScopedWarehouse(warehouse, () => {
    if (pathname === '/api/order-drafts') {
      return cloudEngine.createDraftFromText({
        firm: body?.firm, retailerLedgerName: body?.retailerLedgerName, retailerLedgerId: body?.retailerLedgerId,
        salesman: body?.salesman, text: body?.text, author, sourceChannel: body?.sourceChannel || 'desktop_manual', sourceReference: body?.sourceReference,
      });
    }
    if (pathname === '/api/order-drafts/paste-chat') {
      return cloudEngine.createDraftsFromPastedChat({ firm: body?.firm, text: body?.text, author, sourceChannel: body?.sourceChannel || 'desktop_paste', sourceReference: body?.sourceReference });
    }
    const correct = pathname.match(/^\/api\/order-drafts\/(\d+)\/lines\/([^/]+)\/correct$/);
    if (correct) {
      return cloudEngine.correctLine({
        draftId: Number(correct[1]), lineId: Number(correct[2]), chosenItemName: body?.chosenItemName,
        quantity: body?.quantity, unit: body?.unit, remove: !!body?.remove, restore: !!body?.restore, author, remember: body?.remember,
      });
    }
    const retailerMatch = pathname.match(/^\/api\/order-drafts\/(\d+)\/retailer$/);
    if (retailerMatch) return cloudEngine.setDraftRetailer({ draftId: Number(retailerMatch[1]), retailerLedgerName: body?.retailerLedgerName, retailerLedgerId: body?.retailerLedgerId, author });
    const submitMatch = pathname.match(/^\/api\/order-drafts\/(\d+)\/submit$/);
    if (submitMatch) return cloudEngine.submitDraft({ draftId: Number(submitMatch[1]), author, role, acknowledgeWarnings: !!body?.acknowledgeWarnings, quick: body?.quick === true });
    const discardMatch = pathname.match(/^\/api\/order-drafts\/(\d+)\/discard$/);
    if (discardMatch) return cloudEngine.discardDraft({ draftId: Number(discardMatch[1]), author, note: body?.note });
    return undefined;
  }));
}

export function queryOrderDraftRead({ database, url, actor, shardId }) {
  if (!isOrderDraftReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (url.pathname === '/api/order-drafts') {
      const rows = Store.listDrafts({ firm: url.searchParams.get('firm') || undefined, status: url.searchParams.get('status') || undefined, createdBy: url.searchParams.get('mine') === '1' ? (actor?.name || actor?.email) : undefined, sourceChannel: url.searchParams.get('sourceChannel') || undefined });
      if (shardId) for (const row of rows) if (row?.id != null) row.id = encodeShardId(shardId, row.id);
      return { rows };
    }
    const auditMatch = url.pathname.match(/^\/api\/order-drafts\/(\d+)\/audit$/);
    if (auditMatch) { const decoded = decodeShardId(auditMatch[1]); return { rows: decoded ? Store.listAudit(decoded.localId) : [] }; }
    const idMatch = url.pathname.match(/^\/api\/order-drafts\/(\d+)$/);
    const decoded = decodeShardId(idMatch[1]);
    const draft = decoded ? Store.getDraft(decoded.localId) : null;
    if (draft && shardId) draft.id = encodeShardId(shardId, draft.id);
    return draft ? { ok: true, draft } : { ok: false, error: 'draft not found' };
  });
}
