import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Gifts from './giftStore.mjs';
import * as Points from './pointsLedger.mjs';
import * as Iam from './iamStore.mjs';
import { openMetaDb } from './metaDb.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const FIRM = 'Alpha Electricals Testing';
const uid = () => `gs_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const madeUserIds = []; const madeGiftIds = [];

function makeUser(name) {
  const r = Iam.createUser({ name, username: uid(), password: 'Test12345!', role: 'Salesman', active: true, firmAccess: [FIRM], author: 'gift-store-test' });
  if (r.ok) madeUserIds.push(r.id);
  return r.id;
}
function award(userId, points, tag) {
  Points.recordPoints({ userId, firm: FIRM, eventType: 'task_completed', sourceType: 'product_task', sourceId: `gs_seed_${tag}_${userId}`, pointsImpact: points, reason: 'seed for gift test' });
}
function db_countRedemptions(userId, giftId) {
  return openMetaDb().prepare("SELECT COUNT(*) c FROM gift_redemptions WHERE user_id = ? AND gift_id = ? AND status = 'Requested'").get(userId, giftId).c;
}

async function main() {
  console.log('\ngiftStore: creation validation for all 3 real reward types');
  {
    const single = Gifts.createGift({ firm: FIRM, name: 'GS Test Single Product', pointsCost: 100, rewardType: 'single_product', items: ['011020 BAJAJ BATTEN HOLDER NAVO PLUS'], createdBy: 'test' });
    check('single_product gift created with exactly one item', single.ok && single.gift.items.length === 1, single);
    madeGiftIds.push(single.gift.id);

    const badSingle = Gifts.createGift({ firm: FIRM, name: 'GS Bad Single', pointsCost: 100, rewardType: 'single_product', items: ['A', 'B'], createdBy: 'test' });
    check('single_product with more than one item is rejected', badSingle.ok === false, badSingle);

    const choice = Gifts.createGift({ firm: FIRM, name: 'GS Test Choice', pointsCost: 150, rewardType: 'choice_of_products', items: ['Item A', 'Item B', 'Item C'], createdBy: 'test' });
    check('choice_of_products gift created with all real listed options', choice.ok && choice.gift.items.length === 3, choice);
    madeGiftIds.push(choice.gift.id);

    const category = Gifts.createGift({ firm: FIRM, name: 'GS Test Category', pointsCost: 200, rewardType: 'category', categoryName: 'Anchor Metro P.C', createdBy: 'test' });
    check('category gift created with a real category name, no item rows needed', category.ok && category.gift.items.length === 0 && category.gift.category_name === 'Anchor Metro P.C', category);
    madeGiftIds.push(category.gift.id);

    const missingCategory = Gifts.createGift({ firm: FIRM, name: 'GS Bad Category', pointsCost: 100, rewardType: 'category', createdBy: 'test' });
    check('a category gift with no categoryName is rejected', missingCategory.ok === false, missingCategory);
  }

  console.log('\ngiftStore: requestRedemption refuses insufficient balance, never lets a deficit through');
  {
    const u = makeUser('GS Poor Salesman');
    award(u, 50, 'poor');
    const gift = Gifts.listGifts({ firm: FIRM }).find((g) => g.name === 'GS Test Single Product');
    const attempt = Gifts.requestRedemption({ giftId: gift.id, userId: u, firm: FIRM });
    check('a request costing more than the real balance is refused', attempt.ok === false && /insufficient/i.test(attempt.error), attempt);
    check('balance is untouched by a refused request', Points.getBalance(u) === 50, Points.getBalance(u));
  }

  console.log('\ngiftStore: full single_product redemption lifecycle -- request deducts, approve keeps deducted, fulfil closes it out');
  {
    const u = makeUser('GS Full Lifecycle Salesman');
    award(u, 500, 'lifecycle');
    const gift = Gifts.listGifts({ firm: FIRM }).find((g) => g.name === 'GS Test Single Product');
    const req = Gifts.requestRedemption({ giftId: gift.id, userId: u, firm: FIRM });
    check('request succeeds with sufficient balance', req.ok, req);
    check('the real single item is auto-filled as chosen_item_name', req.redemption.chosen_item_name === '011020 BAJAJ BATTEN HOLDER NAVO PLUS', req.redemption);
    check('points are deducted immediately at REQUEST time, not at approval', Points.getBalance(u) === 400, Points.getBalance(u));
    check('status starts Requested', req.redemption.status === 'Requested', req.redemption.status);

    const approve = Gifts.decideRedemption({ redemptionId: req.redemption.id, decision: 'Approved', decidedBy: 'admin' });
    check('approval succeeds', approve.ok && approve.redemption.status === 'Approved', approve);
    check('balance stays deducted after approval (points were already spent at request time)', Points.getBalance(u) === 400, Points.getBalance(u));

    const fulfil = Gifts.markFulfilled({ redemptionId: req.redemption.id, fulfilledBy: 'dispatch' });
    check('fulfilment succeeds on an Approved redemption', fulfil.ok && fulfil.redemption.status === 'Fulfilled', fulfil);
    check('fulfilled_at is a real timestamp', !!fulfil.redemption.fulfilled_at, fulfil.redemption);

    const cannotFulfilTwice = Gifts.markFulfilled({ redemptionId: req.redemption.id, fulfilledBy: 'dispatch' });
    check('fulfilling an already-Fulfilled redemption is rejected', cannotFulfilTwice.ok === false, cannotFulfilTwice);
  }

  console.log('\ngiftStore: a REJECTED redemption refunds the real points via a linked reversal, never edits the deduction');
  {
    const u = makeUser('GS Rejected Salesman');
    award(u, 300, 'rejected');
    const gift = Gifts.listGifts({ firm: FIRM }).find((g) => g.name === 'GS Test Category');
    const req = Gifts.requestRedemption({ giftId: gift.id, userId: u, firm: FIRM, chosenItemName: '011020 BAJAJ BATTEN HOLDER NAVO PLUS' });
    check('category redemption requires and accepts a chosen real item', req.ok, req);
    check('balance deducted at request time', Points.getBalance(u) === 100, Points.getBalance(u));
    const reject = Gifts.decideRedemption({ redemptionId: req.redemption.id, decision: 'Rejected', decidedBy: 'admin', note: 'out of stock' });
    check('rejection succeeds', reject.ok && reject.redemption.status === 'Rejected', reject);
    check('the real points are refunded back to the full original balance', Points.getBalance(u) === 300, Points.getBalance(u));
    const cannotFulfilRejected = Gifts.markFulfilled({ redemptionId: req.redemption.id, fulfilledBy: 'dispatch' });
    check('a Rejected redemption can never be fulfilled', cannotFulfilRejected.ok === false, cannotFulfilRejected);
  }

  console.log('\ngiftStore: choice_of_products requires choosing one of the REAL listed options, not an arbitrary string');
  {
    const u = makeUser('GS Choice Salesman');
    award(u, 500, 'choice');
    const gift = Gifts.listGifts({ firm: FIRM }).find((g) => g.name === 'GS Test Choice');
    const badChoice = Gifts.requestRedemption({ giftId: gift.id, userId: u, firm: FIRM, chosenItemName: 'Something Not In The Real List' });
    check('an invented choice is rejected', badChoice.ok === false, badChoice);
    check('balance is untouched by a rejected choice', Points.getBalance(u) === 500, Points.getBalance(u));
    const goodChoice = Gifts.requestRedemption({ giftId: gift.id, userId: u, firm: FIRM, chosenItemName: 'Item B' });
    check('a real listed option is accepted', goodChoice.ok && goodChoice.redemption.chosen_item_name === 'Item B', goodChoice);
  }

  console.log('\ngiftStore: an inactive gift cannot be redeemed, and listGifts activeOnly filters correctly');
  {
    const gift = Gifts.listGifts({ firm: FIRM }).find((g) => g.name === 'GS Test Single Product');
    const deactivated = Gifts.updateGift(gift.id, { active: false });
    check('deactivation succeeds', deactivated.ok && deactivated.gift.active === false, deactivated);
    const activeList = Gifts.listGifts({ firm: FIRM, activeOnly: true });
    check('the deactivated gift is excluded from an activeOnly listing', !activeList.find((g) => g.id === gift.id), activeList.map((g) => g.id));
    const u = makeUser('GS Inactive Salesman');
    award(u, 500, 'inactive');
    const attempt = Gifts.requestRedemption({ giftId: gift.id, userId: u, firm: FIRM });
    check('requesting a deactivated gift is refused', attempt.ok === false && /no longer available/i.test(attempt.error), attempt);
    Gifts.updateGift(gift.id, { active: true }); 
  }

  console.log('\ngiftStore: a retried requestRedemption (dropped response, double-tap) never double-deducts');
  {
    const u = makeUser('GS Retry Salesman');
    award(u, 500, 'retry');
    const gift = Gifts.listGifts({ firm: FIRM }).find((g) => g.name === 'GS Test Single Product');
    const first = Gifts.requestRedemption({ giftId: gift.id, userId: u, firm: FIRM });
    check('first request succeeds', first.ok && !first.alreadyRequested, first);
    check('balance deducted once', Points.getBalance(u) === 400, Points.getBalance(u));
    const retry = Gifts.requestRedemption({ giftId: gift.id, userId: u, firm: FIRM });
    check('retry is recognized, not a second insert', retry.ok && retry.alreadyRequested === true, retry);
    check('retry returns the SAME redemption row as the first request', retry.redemption.id === first.redemption.id, { first: first.redemption.id, retry: retry.redemption.id });
    check('balance is still only deducted once after the retry', Points.getBalance(u) === 400, Points.getBalance(u));
    const rows = db_countRedemptions(u, gift.id);
    check('exactly one Requested redemption row exists, not two', rows === 1, rows);
    const approve = Gifts.decideRedemption({ redemptionId: first.redemption.id, decision: 'Approved', decidedBy: 'admin' });
    check('the single redemption can still be approved normally', approve.ok, approve);
    const afterApproval = Gifts.requestRedemption({ giftId: gift.id, userId: u, firm: FIRM });
    check('once Approved (no longer Requested), a fresh request is a real new one, not misdetected as a retry', afterApproval.ok && !afterApproval.alreadyRequested, afterApproval);
    check('the real second request deducts again (100 more)', Points.getBalance(u) === 300, Points.getBalance(u));
  }

  const db = openMetaDb();
  for (const id of madeUserIds) {
    db.prepare('DELETE FROM points_ledger WHERE user_id = ?').run(id);
    const redemptions = db.prepare('SELECT id FROM gift_redemptions WHERE user_id = ?').all(id);
    for (const r of redemptions) db.prepare('DELETE FROM gift_redemptions WHERE id = ?').run(r.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }
  for (const id of madeGiftIds) {
    db.prepare('DELETE FROM gift_items WHERE gift_id = ?').run(id);
    db.prepare('DELETE FROM gifts WHERE id = ?').run(id);
  }
  const leftover = db.prepare(`SELECT COUNT(*) c FROM gifts WHERE id IN (${madeGiftIds.map(() => '?').join(',') || 'NULL'})`).get(...madeGiftIds).c;
  check('all test gifts cleaned up', leftover === 0, leftover);
}

main()
  .then(() => {
    console.log(`\n${pass} passed, ${fails.length} failed`);
    if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1); }
  })
  .catch((e) => { console.error('giftStore.test.mjs crashed:', e); process.exit(1); });
