import { openMetaDb } from './metaDbRuntime.mjs';
import * as Iam from './iamDirectory.mjs';
import * as AiInsights from './aiStrategyInsights.mjs';
import { listCompanies } from './warehouseRuntime.mjs';
import { combinedCompanyNames } from './companySuccession.mjs';

const ENTITY_TYPE = 'ai_daily_digest';
const TOP_N = 3;

function db() { return openMetaDb(); }
const today = (now) => new Date(now).toISOString().slice(0, 10);

export function alreadySentToday(firm, now = Date.now()) {
  const row = db().prepare(
    "SELECT created_at FROM notifications WHERE entity_type = ? AND entity_id = ? ORDER BY id DESC LIMIT 1"
  ).get(ENTITY_TYPE, firm || '__combined__');
  return !!row && String(row.created_at).slice(0, 10) === today(now);
}

export function formatMessage(insights) {
  return insights
    .map((ins, i) => `${i + 1}. ${ins.insight}${ins.suggestedAction ? ` → ${ins.suggestedAction}` : ''}`)
    .join('\n');
}

function digestFirms() {
  let companies = [];
  try { companies = listCompanies().companies || []; } catch {  }
  let current = null;
  try { current = new Set(combinedCompanyNames().map((n) => String(n).toLowerCase())); } catch { current = null; }
  if (current && current.size) companies = companies.filter((c) => current.has(String(c.key).toLowerCase()) || current.has(String(c.name || '').toLowerCase()));
  const firms = companies.map((c) => c.key);
  firms.push('__combined__');
  return firms;
}

const checkedOn = new Map();
export async function runDailyDigest(now = Date.now()) {
  let sent = 0;
  const firms = digestFirms();
  for (const firm of firms) {
    if (checkedOn.get(firm) === today(now)) continue;
    if (alreadySentToday(firm, now)) { checkedOn.set(firm, today(now)); continue; }
    checkedOn.set(firm, today(now));
    let digest = null;
    try { await AiInsights.warmTopInsights({ firm }); digest = AiInsights.getTopInsights({ firm, limit: TOP_N }); } catch { digest = null; }
    const insights = digest?.insights || [];
    if (insights.length === 0) continue; 
    Iam.notify({
      roleTarget: 'Admin',
      firm: firm === '__combined__' ? null : firm,
      title: `Today's top ${insights.length} findings${firm === '__combined__' ? '' : ` — ${firm}`}`,
      message: formatMessage(insights),
      module: 'AI Command Centre',
      entityType: ENTITY_TYPE,
      entityId: firm,
      priority: insights.some((i) => i.tone === 'risk') ? 'High' : 'Normal',
    });
    sent++;
  }
  return { firmsChecked: firms.length, sent };
}

const CHECK_INTERVAL_MS = 60 * 60 * 1000;
let _timer = null;
export function startDailyDigest() {
  if (_timer) return;
  const run = () => { runDailyDigest().catch(() => {  }); };
  run();
  _timer = setInterval(run, CHECK_INTERVAL_MS);
}
