import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import { applyManualDecision } from './productIntelligence.mjs';

let failed = 0;
const check = (label, value) => { if (!value) { failed++; console.error(`FAIL ${label}`); } else console.log(`PASS ${label}`); };

const review = (decision, extra = {}) => ({ manual_decision: decision, reviewed_by: 'Owner', reviewed_at: '2026-11-28T10:00:00Z', decision_notes: null, ...extra });
const needsReview = { weeklyAction: 'Manual Review Needed', weeklyScore: 40, riskLevel: 'Medium', confidence: 'Low', weeklyReason: 'Avatar product not yet classified.', reviewReasonTag: 'unclassified', stockPressure: 'Normal' };

check('no decision leaves the rules alone', applyManualDecision(needsReview, null, []) === needsReview);

const push = applyManualDecision(needsReview, review('Approve Push'), []);
check('Approve Push puts it on the push list', push.weeklyAction === 'Push This Week' && push.weeklyScore >= 70 && push.reviewReasonTag === null);
check('the rules\' own answer is kept', push.autoAction === 'Manual Review Needed' && push.autoReason === needsReview.weeklyReason);
check('the reason names the decision and who made it', /Approve Push/.test(push.weeklyReason) && /Owner/.test(push.weeklyReason));

check('Hold maps to Hold', applyManualDecision(needsReview, review('Hold'), []).weeklyAction === 'Hold');
check('Do Not Push maps to Do Not Push', applyManualDecision(needsReview, review('Do Not Push'), []).weeklyAction === 'Do Not Push');
check('Keep Range maps to Keep Range Only', applyManualDecision(needsReview, review('Keep Range'), []).weeklyAction === 'Keep Range Only');
check('Clear Slowly maps to Clear Slowly', applyManualDecision(needsReview, review('Clear Slowly'), []).weeklyAction === 'Clear Slowly');
check('Ignore keeps it on Hold, not pushed', applyManualDecision(needsReview, review('Ignore'), []).weeklyAction === 'Hold');

const blocked = { ...needsReview, weeklyAction: 'Do Not Push', weeklyScore: 5, weeklyReason: 'Active complaint issue.' };
const overruled = applyManualDecision(blocked, review('Approve Push'), ['Complaint Issue']);
check('a complaint flag beats an earlier Approve Push', overruled.weeklyAction === 'Do Not Push' && /does not apply/.test(overruled.weeklyReason));

const reclass = applyManualDecision(needsReview, review('Reclassify'), []);
check('Reclassify keeps it in review until reclassified', reclass.weeklyAction === 'Manual Review Needed' && reclass.reviewReasonTag === 'reclassify');
const scoredNow = { ...needsReview, weeklyAction: 'Watch', weeklyScore: 60, reviewReasonTag: null };
check('Reclassify stops applying once the product is scored normally', applyManualDecision(scoredNow, review('Reclassify'), []).weeklyAction === 'Watch');

if (failed) process.exit(1);
