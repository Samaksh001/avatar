import { metaDb } from './orderManagementStore.mjs';
import * as Iam from './iamDirectory.mjs';

const PUSHABLE_STATUSES = ['Approved', 'Partially Approved', 'Sent to Dispatch'];
const STUCK_THRESHOLD_MS = 2 * 60 * 60 * 1000;

const db = metaDb;

export function listStuckExports(now = Date.now()) {
  const placeholders = PUSHABLE_STATUSES.map(() => '?').join(',');
  const rows = db().prepare(`
    SELECT id, order_number, firm, retailer_ledger_name, status, tally_export_status, approved_at, updated_at
    FROM orders
    WHERE status IN (${placeholders}) AND (tally_export_status IS NULL OR tally_export_status != 'Exported')
  `).all(...PUSHABLE_STATUSES);
  return rows
    .map((r) => ({ ...r, sinceMs: Date.parse(r.approved_at || r.updated_at || '') }))
    .filter((r) => Number.isFinite(r.sinceMs) && (now - r.sinceMs) >= STUCK_THRESHOLD_MS)
    .sort((a, b) => a.sinceMs - b.sinceMs);
}

function alreadyNotified(orderId) {
  return !!db().prepare("SELECT id FROM notifications WHERE entity_type = 'order_tally_export' AND entity_id = ? LIMIT 1").get(String(orderId));
}

export function checkStuckExports(now = Date.now()) {
  const stuck = listStuckExports(now);
  let notified = 0;
  for (const o of stuck) {
    if (alreadyNotified(o.id)) continue;
    const hours = Math.round((now - o.sinceMs) / 3_600_000);
    Iam.notify({
      roleTarget: 'Admin',
      firm: o.firm,
      title: 'Order waiting on Tally export',
      message: `${o.order_number || `Order #${o.id}`} for ${o.retailer_ledger_name} was approved ~${hours}h ago but hasn't reached Tally yet — the bridge may have been down when it was tried. Open it and retry the push.`,
      module: 'Order Management',
      entityType: 'order_tally_export',
      entityId: o.id,
      party: o.retailer_ledger_name,
      priority: hours >= 24 ? 'High' : 'Normal',
    });
    notified++;
  }
  return { checkedStuck: stuck.length, notified };
}

const CHECK_INTERVAL_MS = 30 * 60 * 1000;
let _timer = null;
export function startWatcher() {
  if (_timer) return;
  try { checkStuckExports(); } catch {  }
  _timer = setInterval(() => { try { checkStuckExports(); } catch {  } }, CHECK_INTERVAL_MS);
}
