import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Points from './pointsLedger.mjs';
import * as Iam from './iamStore.mjs';
import { openMetaDb } from './metaDb.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const FIRM = 'Alpha Electricals Testing';
const uid = () => `pl_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const madeUserIds = [];

function makeUser(name) {
  const r = Iam.createUser({ name, username: uid(), password: 'Test12345!', role: 'Salesman', active: true, firmAccess: [FIRM], author: 'points-ledger-test' });
  if (r.ok) madeUserIds.push(r.id);
  return r.id;
}

async function main() {
  console.log('\npointsLedger: recordPoints is idempotent and getBalance is a live sum');
  {
    const u1 = makeUser('PL Test Salesman One');
    check('a user with no ledger rows has balance 0', Points.getBalance(u1) === 0, Points.getBalance(u1));
    const a1 = Points.recordPoints({ userId: u1, firm: FIRM, eventType: 'task_completed', sourceType: 'product_task', sourceId: 999001, pointsImpact: 50, reason: 'test award' });
    check('first award succeeds', a1.ok && !a1.duplicate, a1);
    check('balance reflects the award', Points.getBalance(u1) === 50, Points.getBalance(u1));
    const a1dup = Points.recordPoints({ userId: u1, firm: FIRM, eventType: 'task_completed', sourceType: 'product_task', sourceId: 999001, pointsImpact: 50, reason: 'test award (retry)' });
    check('re-recording the SAME real-world event is a no-op, not a duplicate', a1dup.ok && a1dup.duplicate === true, a1dup);
    check('balance is unchanged after the duplicate attempt', Points.getBalance(u1) === 50, Points.getBalance(u1));
    const a2 = Points.recordPoints({ userId: u1, firm: FIRM, eventType: 'task_completed', sourceType: 'product_task', sourceId: 999002, pointsImpact: 30, reason: 'second real award' });
    check('a genuinely different event (different sourceId) is recorded separately', a2.ok && !a2.duplicate, a2);
    check('balance sums both real awards', Points.getBalance(u1) === 80, Points.getBalance(u1));
  }

  console.log('\npointsLedger: reversePoints refunds via a linked negative row, never edits the original');
  {
    const u2 = makeUser('PL Test Salesman Two');
    const award = Points.recordPoints({ userId: u2, firm: FIRM, eventType: 'gift_redeemed', sourceType: 'gift_redemption', sourceId: 999003, pointsImpact: -40, reason: 'redeemed a gift' });
    check('a deduction (negative impact) is recorded correctly', award.ok && Points.getBalance(u2) === -40, Points.getBalance(u2));
    const refund = Points.reversePoints(award.entry.id, { reason: 'redemption rejected', author: 'admin' });
    check('reversal succeeds', refund.ok, refund);
    check('balance is restored to 0 after the refund', Points.getBalance(u2) === 0, Points.getBalance(u2));
    const originalStillThere = openMetaDb().prepare('SELECT * FROM points_ledger WHERE id = ?').get(award.entry.id);
    check('the ORIGINAL deduction row is untouched (insert-only, never edited)', originalStillThere.points_impact === -40, originalStillThere);
    const refundAgain = Points.reversePoints(award.entry.id, { reason: 'retry', author: 'admin' });
    check('reversing the same entry twice is idempotent (no double-refund)', refundAgain.ok && refundAgain.duplicate === true, refundAgain);
    check('balance is still 0, not +40 from a double-refund', Points.getBalance(u2) === 0, Points.getBalance(u2));
  }

  console.log('\npointsLedger: getLeaderboard ranks real users by points earned, salesman-role only');
  {
    const uHigh = makeUser('PL Leaderboard High Scorer');
    const uLow = makeUser('PL Leaderboard Low Scorer');
    const uAdmin = Iam.createUser({ name: 'PL Leaderboard Admin (should be excluded)', username: uid(), password: 'Test12345!', role: 'Admin', active: true, firmAccess: [FIRM], author: 'points-ledger-test' });
    if (uAdmin.ok) madeUserIds.push(uAdmin.id);
    Points.recordPoints({ userId: uHigh, firm: FIRM, eventType: 'task_completed', sourceType: 'product_task', sourceId: 999010, pointsImpact: 200, reason: 'big win' });
    Points.recordPoints({ userId: uLow, firm: FIRM, eventType: 'task_completed', sourceType: 'product_task', sourceId: 999011, pointsImpact: 20, reason: 'small win' });
    Points.recordPoints({ userId: uAdmin.id, firm: FIRM, eventType: 'manual_adjustment', sourceType: 'manual', sourceId: 999012, pointsImpact: 500, reason: 'admin should never appear on a salesman leaderboard' });
    const board = Points.getLeaderboard({ firm: FIRM });
    const highEntry = board.find((r) => r.userId === uHigh);
    const lowEntry = board.find((r) => r.userId === uLow);
    const adminEntry = board.find((r) => r.userId === uAdmin.id);
    check('the high scorer appears with the right points', highEntry && highEntry.pointsEarned === 200, highEntry);
    check('the low scorer appears with the right points', lowEntry && lowEntry.pointsEarned === 20, lowEntry);
    check('the high scorer ranks above the low scorer', highEntry && lowEntry && highEntry.rank < lowEntry.rank, { highEntry, lowEntry });
    check('an Admin never appears on the leaderboard even with a real ledger row', !adminEntry, adminEntry);
  }

  console.log('\npointsLedger: listLedger returns real history, scoped by user');
  {
    const u3 = makeUser('PL Test Salesman Three');
    Points.recordPoints({ userId: u3, firm: FIRM, eventType: 'task_completed', sourceType: 'product_task', sourceId: 999020, pointsImpact: 10, reason: 'a' });
    Points.recordPoints({ userId: u3, firm: FIRM, eventType: 'task_completed', sourceType: 'product_task', sourceId: 999021, pointsImpact: 15, reason: 'b' });
    const history = Points.listLedger({ userId: u3 });
    check('both real entries are returned for this user', history.length === 2, history.length);
    check('entries carry the real reason text', history.some((h) => h.reason === 'a') && history.some((h) => h.reason === 'b'), history);
  }

  const db = openMetaDb();
  for (const id of madeUserIds) {
    db.prepare('DELETE FROM points_ledger WHERE user_id = ?').run(id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }
  const leftover = db.prepare(`SELECT COUNT(*) c FROM points_ledger WHERE user_id IN (${madeUserIds.map(() => '?').join(',') || 'NULL'})`).get(...madeUserIds).c;
  check('all test ledger rows cleaned up', leftover === 0, leftover);
}

main()
  .then(() => {
    console.log(`\n${pass} passed, ${fails.length} failed`);
    if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1); }
  })
  .catch((e) => { console.error('pointsLedger.test.mjs crashed:', e); process.exit(1); });
