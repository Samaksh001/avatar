export * from './aiOrderWriterCore.mjs';
import { matchItem, parseAndMatchOrder, parseWhatsAppChat, buildCandidateIndex, getManualTrainingContext } from './aiOrderWriterCore.mjs';
import { normName } from './util.mjs';
import * as Ollama from './ollamaAdapter.mjs';

async function enhanceUnmatched({ firm, lines, retailerLedgerName, candidates, historySet, trainingContext = '' }) {
  if (!lines.some((l) => l.confidence !== 'High')) return lines;
  if (!(await Ollama.isAvailable())) return lines;
  const rank = { High: 3, Medium: 2, Low: 1, None: 0 };
  let budget = 16;
  for (const line of lines) {
    if (budget <= 0) break;
    if (line.confidence === 'High') continue;
    budget--;
    let norm = null;
    try { norm = await Ollama.normaliseOrderLine(line.raw, { trainingContext }); } catch { norm = null; }
    if (!norm || !norm.product || normName(norm.product) === normName(line.itemText || '')) continue;
    const unit = line.unit || norm.unit || null;
    const m = matchItem({ firm, itemText: norm.product, unit, retailerLedgerName, candidates, historySet });
    if (rank[m.confidence] > rank[line.confidence]) {
      Object.assign(line, { ...m, itemText: norm.product, llmAssisted: true });
      if (line.qty == null && norm.qty != null) line.qty = norm.qty;
      if (!line.unit && norm.unit) line.unit = norm.unit;
    }
  }
  return lines;
}

export async function parseAndMatchOrderAsync(args) {
  const res = parseAndMatchOrder(args);
  const candidates = buildCandidateIndex(args.firm);
  res.lines = await enhanceUnmatched({ firm: args.firm, lines: res.lines, retailerLedgerName: args.retailerLedgerName, candidates, trainingContext: getManualTrainingContext({ firm: args.firm, scope: 'order_parsing' }) });
  return res;
}
export async function parseWhatsAppChatAsync(args) {
  const res = parseWhatsAppChat(args);
  const candidates = buildCandidateIndex(args.firm);
  for (const block of res.blocks) {
    block.items = await enhanceUnmatched({ firm: args.firm, lines: block.items, retailerLedgerName: block.retailerMatch?.name, candidates, trainingContext: getManualTrainingContext({ firm: args.firm, scope: 'order_parsing' }) });
  }
  return res;
}
