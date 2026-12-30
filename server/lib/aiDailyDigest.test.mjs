import { alreadySentToday, formatMessage } from './aiDailyDigest.mjs';
import { openMetaDb } from './metaDb.mjs';
import * as Iam from './iamStore.mjs';

const TAG = 'TEST-DIGEST-FIRM';
let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '->' + JSON.stringify(detail)); }
}

const db = openMetaDb();
function cleanup() { db.prepare("DELETE FROM notifications WHERE entity_type='ai_daily_digest' AND entity_id LIKE ?").run(`${TAG}%`); }

console.log('\naiDailyDigest: formatMessage renders numbered findings with actions');
{
  const msg = formatMessage([
    { insight: 'Retailer X owes ₹50,000', suggestedAction: 'Follow up' },
    { insight: 'Salesman Y has falling sales', suggestedAction: null },
  ]);
  check('first line is numbered and includes the arrow action', msg.includes('1. Retailer X owes ₹50,000 → Follow up'), msg);
  check('second line has no arrow when there is no suggested action', msg.includes('2. Salesman Y has falling sales') && !msg.includes('Y has falling sales →'), msg);
}

console.log('\naiDailyDigest: alreadySentToday dedup');
try {
  check('no notification yet -> not sent today', alreadySentToday(`${TAG}-fresh`) === false);

  Iam.notify({ roleTarget: 'Admin', firm: null, title: 'test', message: 'x', entityType: 'ai_daily_digest', entityId: `${TAG}-fresh` });
  check('right after sending -> IS sent today', alreadySentToday(`${TAG}-fresh`) === true);

  const yesterdayMs = Date.now() - 26 * 3600 * 1000;
  db.prepare(`INSERT INTO notifications (role_target, firm, title, message, entity_type, entity_id, priority, status, created_at)
    VALUES ('Admin', NULL, 'test', 'x', 'ai_daily_digest', ?, 'Normal', 'Unread', ?)`)
    .run(`${TAG}-yesterday`, new Date(yesterdayMs).toISOString());
  check('a notification from >24h ago (different calendar day) -> NOT counted as sent today',
    alreadySentToday(`${TAG}-yesterday`, Date.now()) === false);
} finally { cleanup(); }

console.log(`\naiDailyDigest: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
