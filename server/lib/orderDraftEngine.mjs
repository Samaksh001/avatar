import * as AiWriter from './aiOrderWriter.mjs';
import * as Orders from './orderManagement.mjs';
import * as RetailerPricing from './pricing/retailerPricing.mjs';
import * as PriceLevels from './pricing/priceLevels.mjs';
import * as PI from './productIntelligence.mjs';
import * as Iam from './iamDirectory.mjs';
import * as Store from './orderDraftStore.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { queueReview } from './orderAiReview.mjs';
import { createOrderDraftEngine, PARSE_VERSION as CORE_PARSE_VERSION } from './orderDraftEngineCore.mjs';

export const PARSE_VERSION = CORE_PARSE_VERSION;

const engine = createOrderDraftEngine({
  parseAndMatchOrder: AiWriter.parseAndMatchOrder,
  parseWhatsAppChat: AiWriter.parseWhatsAppChat,
  logCorrection: AiWriter.logCorrection,
  reviewOrderLine: AiWriter.reviewOrderLine,
  extractProductCode: PI.extractProductCode,
  getRetailerItemPrice: RetailerPricing.getRetailerItemPrice,
  getItemPriceAtLevel: PriceLevels.getItemPriceAtLevel,
  createOrder: Orders.createOrder,
  submitOrder: Orders.submitOrder,
  creditAhead: Orders.creditAhead,
  auditFn: Iam.audit,
  resolveWarehouses,
  store: Store,
});

export const {
  createDraftFromText, createDraftsFromPastedChat, getDraft, listDrafts, listAudit,
  correctLine, setDraftRetailer, overrideLinePrice, discardDraft, previewText,
} = engine;

export function submitDraft(args) {
  const r = engine.submitDraft(args);
  if (r?.ok && !r.alreadyCreated && args?.quick) {
    try { const d = engine.getDraft(args.draftId); queueReview(r.orderId, d?.raw_input || ''); } catch {  }
  }
  // A second click gets the number of the order the first one made.
  if (r?.ok && r.orderId && !r.orderNumber) {
    try { r.orderNumber = Orders.getOrderDetail(r.orderId).order?.order_number || undefined; } catch {  }
  }
  return r;
}
