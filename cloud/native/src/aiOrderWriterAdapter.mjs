import * as AiWriter from '../../../server/lib/aiOrderWriterCore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorHasCapability } from './legacyPermissionBridge.mjs';
import { encodeShardId } from './shardIdCodec.mjs';

const READ = new Set(['/api/ai-order-writer/reports', '/api/ai-training/products', '/api/ai-training']);
export const isAiOrderWriterReadPath = (pathname) => READ.has(pathname);
const WRITE = new Set(['/api/ai-order-writer/parse', '/api/ai-order-writer/parse-chat', '/api/ai-training/alias', '/api/ai-training/note']);
export const isAiOrderWriterWritePath = (pathname) => WRITE.has(pathname) || /^\/api\/ai-order-writer\/log\/\d+\/correct$/.test(pathname) || /^\/api\/ai-training\/[^/]+\/[^/]+$/.test(pathname);

export function queryAiOrderWriterRead({ database, warehouse, url, actor, shardId }) {
  if (!isAiOrderWriterReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (url.pathname === '/api/ai-order-writer/reports') {
      if (!actorHasCapability(actor, 'viewAuditLogs')) throw new Error('Not permitted');
      return AiWriter.getReports({ firm: url.searchParams.get('firm') || undefined });
    }
    if (!actorHasCapability(actor, 'manageUsers')) throw new Error('Not permitted');
    if (url.pathname === '/api/ai-training/products') return withScopedWarehouse(warehouse, () => AiWriter.listTrainingProductCandidates({ firm: url.searchParams.get('firm'), query: url.searchParams.get('q') }));
    const result = AiWriter.listManualTraining({ firm: url.searchParams.get('firm'), query: url.searchParams.get('q') });
    if (shardId && result?.ok) {
      for (const a of result.aliases || []) if (a?.id != null) a.id = encodeShardId(shardId, a.id);
      for (const n of result.notes || []) if (n?.id != null) n.id = encodeShardId(shardId, n.id);
    }
    return result;
  });
}

export function queryAiOrderWriterWrite({ database, warehouse, pathname, body, actor }) {
  if (!isAiOrderWriterWritePath(pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    const author = actor?.name || actor?.email || 'cloud-user';
    if (pathname === '/api/ai-order-writer/parse') {
      return withScopedWarehouse(warehouse, () => AiWriter.parseAndMatchOrder({ firm: body?.firm, text: body?.text, retailerLedgerName: body?.retailerLedgerName, salesman: body?.salesman, author }));
    }
    if (pathname === '/api/ai-order-writer/parse-chat') {
      return withScopedWarehouse(warehouse, () => AiWriter.parseWhatsAppChat({ firm: body?.firm, text: body?.text, author }));
    }
    const correct = pathname.match(/^\/api\/ai-order-writer\/log\/(\d+)\/correct$/);
    if (correct) return AiWriter.logCorrection(Number(correct[1]), { chosenItemName: body?.chosenItemName, author, remember: body?.remember });
    if (!actorHasCapability(actor, 'manageUsers')) throw new Error('Not permitted');
    if (pathname === '/api/ai-training/alias') return withScopedWarehouse(warehouse, () => AiWriter.addManualAlias({ firm: body?.firm, alias: body?.alias, itemName: body?.itemName, author, orderLine: body?.orderLine === true }));
    if (pathname === '/api/ai-training/note') return AiWriter.addManualTrainingNote({ firm: body?.firm, scope: body?.scope, instruction: body?.instruction, author });
    const del = pathname.match(/^\/api\/ai-training\/([^/]+)\/([^/]+)$/);
    return AiWriter.deleteManualTraining({ type: del[1], id: del[2] });
  });
}
