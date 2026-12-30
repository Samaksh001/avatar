import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Lifecycle from './formulaLifecycle.mjs';
import * as Store from './retailerStore.mjs';
import * as PrestigeStore from './retailer-prestige/prestigeEngine.mjs';
import { listCompanies } from './warehouse.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const { companies } = listCompanies();
const FIRM = companies?.[0]?.name;
check('found a real firm to test prestige against', !!FIRM, companies);
PrestigeStore.ensureDefaults(FIRM);

console.log('\nformulaLifecycle: unknown system is a graceful ok:false, never a throw/500');
{
  const r = Lifecycle.getActive({ system: 'nonsense' });
  check('unknown system returns ok:false with a helpful message', r.ok === false && /Unknown formula system/.test(r.error), r);
}

console.log('\nformulaLifecycle: risk/opportunity/credit are aliases of ONE shared draft (never three conflicting ones)');
{
  const before = Store.getScoreWeights();
  const d1 = Lifecycle.saveDraft({ system: 'risk', payload: { riskOutstandingMaxPts: 44 }, author: 'test', note: 'alias test' });
  check('save draft under risk ok', d1.ok, d1);
  const viaOpportunity = Lifecycle.getDraft({ system: 'opportunity' });
  check('the SAME draft is visible under the opportunity alias', viaOpportunity.ok && viaOpportunity.draft?.payload?.riskOutstandingMaxPts === 44, viaOpportunity);
  const viaCredit = Lifecycle.getDraft({ system: 'credit' });
  check('the SAME draft is visible under the credit alias', viaCredit.ok && viaCredit.draft?.payload?.riskOutstandingMaxPts === 44, viaCredit);
  check('saving under a second alias name updates the SAME row, not a new one', viaOpportunity.draft?.id === viaCredit.draft?.id, { opp: viaOpportunity.draft?.id, credit: viaCredit.draft?.id });

  const disc = Lifecycle.discardDraft({ system: 'credit', author: 'test' });
  check('discard ok', disc.ok, disc);
  const afterDiscard = Lifecycle.getDraft({ system: 'risk' });
  check('discarded draft no longer shows as open under ANY alias', afterDiscard.ok && afterDiscard.draft === null, afterDiscard);
  Store.setScoreWeights(before, 'test-cleanup', 'restore after alias test');
}

console.log('\nformulaLifecycle: score_weights draft -> preview -> publish -> active -> history -> rollback');
{
  const before = Store.getScoreWeights();
  const saved = Lifecycle.saveDraft({ system: 'risk', payload: { riskOutstandingMaxPts: 77 }, author: 'test', note: 'lifecycle e2e' });
  check('draft saved', saved.ok, saved);

  const preview = Lifecycle.preview({ system: 'risk', payload: { riskOutstandingMaxPts: 77 } });
  check('preview computes real before/after rows without writing anything', preview.ok && Array.isArray(preview.rows), preview);
  const stillOldAfterPreview = Store.getScoreWeights();
  check('preview did not mutate the live weights', stillOldAfterPreview.riskOutstandingMaxPts === before.riskOutstandingMaxPts, { before: before.riskOutstandingMaxPts, afterPreview: stillOldAfterPreview.riskOutstandingMaxPts });

  const published = Lifecycle.publish({ system: 'risk', author: 'test', note: 'lifecycle e2e publish' }); 
  check('publish (from draft, no explicit payload) ok', published.ok, published);
  const active = Lifecycle.getActive({ system: 'opportunity' }); 
  check('ACTIVE reflects the published value, read via a different alias name', active.ok && active.active.riskOutstandingMaxPts === 77, active);

  const draftAfterPublish = Lifecycle.getDraft({ system: 'credit' });
  check('the draft is no longer OPEN after publish (marked published, not left dangling)', draftAfterPublish.ok && draftAfterPublish.draft === null, draftAfterPublish);

  const history = Lifecycle.listHistory({ system: 'risk', limit: 5 });
  check('history has rows after publish', history.ok && history.rows.length > 0, history);
  const versionId = history.rows[0].id;

  const rb = Lifecycle.rollback({ system: 'risk', versionId, author: 'test' });
  check('rollback ok', rb.ok, rb);
  const activeAfterRollback = Lifecycle.getActive({ system: 'risk' });
  check('ACTIVE after rollback matches the pre-publish value', activeAfterRollback.active.riskOutstandingMaxPts === before.riskOutstandingMaxPts, { expected: before.riskOutstandingMaxPts, got: activeAfterRollback.active.riskOutstandingMaxPts });

  const mostRecentSnap = Store.listFormulaSnapshots({ field: 'risk', limit: 1 })[0];
  check('the rollback itself produced its own snapshot (trigger_type=rollback), not silently skipped', mostRecentSnap?.trigger_type === 'rollback', mostRecentSnap);

  Store.setScoreWeights(before, 'test-cleanup', 'restore after lifecycle e2e');
}

if (FIRM) {
  console.log('\nformulaLifecycle: PARTIAL draft (only a name, no score bounds) publishes correctly -- untouched fields come from the live row, not lost (regression: upsertTierDefinition/upsertScoreComponent require a FULL row, unlike setScoreWeights)');
  {
    const liveTier = PrestigeStore.listTierDefinitions(FIRM)[0];
    Lifecycle.saveDraft({ system: 'prestige', scope: FIRM, payload: { tiers: [{ tierKey: liveTier.tier_key, name: 'Partial Patch Name' }] }, author: 'test' });
    const pub = Lifecycle.publish({ system: 'prestige', scope: FIRM, author: 'test', note: 'partial tier patch' });
    check('partial tier draft (name only) publishes successfully', pub.ok, pub);
    const after = PrestigeStore.listTierDefinitions(FIRM).find((t) => t.tier_key === liveTier.tier_key);
    check('name was updated', after?.name === 'Partial Patch Name', after?.name);
    check('untouched min_score/max_score survived from the live row (not wiped/rejected)', after?.min_score === liveTier.min_score && after?.max_score === liveTier.max_score, { before: [liveTier.min_score, liveTier.max_score], after: [after?.min_score, after?.max_score] });
    Lifecycle.saveDraft({ system: 'prestige', scope: FIRM, payload: { tiers: [{ tierKey: liveTier.tier_key, name: liveTier.name }] }, author: 'test-cleanup' });
    Lifecycle.publish({ system: 'prestige', scope: FIRM, author: 'test-cleanup', note: 'restore after partial patch test' });

    const liveComponent = PrestigeStore.listScoreComponents(FIRM)[0];
    if (liveComponent) {
      Lifecycle.saveDraft({ system: 'prestige', scope: FIRM, payload: { components: [{ componentKey: liveComponent.component_key, label: 'Partial Patch Label' }] }, author: 'test' });
      const pubC = Lifecycle.publish({ system: 'prestige', scope: FIRM, author: 'test', note: 'partial component patch' });
      check('partial component draft (label only) publishes successfully', pubC.ok, pubC);
      const afterC = PrestigeStore.listScoreComponents(FIRM).find((c) => c.component_key === liveComponent.component_key);
      check('untouched max_points survived from the live row', afterC?.max_points === liveComponent.max_points, { before: liveComponent.max_points, after: afterC?.max_points });
      Lifecycle.saveDraft({ system: 'prestige', scope: FIRM, payload: { components: [{ componentKey: liveComponent.component_key, label: liveComponent.label }] }, author: 'test-cleanup' });
      Lifecycle.publish({ system: 'prestige', scope: FIRM, author: 'test-cleanup', note: 'restore after partial patch test' });
    }
  }

  console.log('\nformulaLifecycle: prestige tiers draft -> preview -> publish -> history -> rollback (independent track from components)');
  {
    const liveTiersBefore = PrestigeStore.listTierDefinitions(FIRM);
    check('firm has real tier definitions to work with', liveTiersBefore.length > 0, liveTiersBefore.length);
    const target = liveTiersBefore[0];

    const draftPayload = { tiers: [{ tierKey: target.tier_key, tierOrder: target.tier_order, minScore: target.min_score, maxScore: target.max_score, name: target.name + ' (draft)' }] };
    const saved = Lifecycle.saveDraft({ system: 'prestige', scope: FIRM, payload: draftPayload, author: 'test', note: 'tier draft test' });
    check('prestige tier draft saved', saved.ok, saved);
    const got = Lifecycle.getDraft({ system: 'prestige', scope: FIRM });
    check('prestige tier draft round-trips', got.ok && got.draft?.payload?.tiers?.[0]?.tierKey === target.tier_key, got);

    const published = Lifecycle.publish({ system: 'prestige', scope: FIRM, author: 'test', note: 'tier publish test' });
    check('prestige tier publish (from draft) ok', published.ok, published);
    const activeAfter = Lifecycle.getActive({ system: 'prestige', scope: FIRM });
    const updated = activeAfter.active.tiers.find((t) => t.tier_key === target.tier_key);
    check('published name change is reflected in ACTIVE', updated?.name === target.name + ' (draft)', updated);

    const hist = Lifecycle.listHistory({ system: 'prestige', scope: FIRM, part: 'tiers', limit: 5 });
    check('tier history has rows (a real, previously-missing capability)', hist.ok && hist.rows.length > 0, hist);
    const componentHistBeforeRollback = Lifecycle.listHistory({ system: 'prestige', scope: FIRM, part: 'components', limit: 1 });
    check('component history track is independent (still queryable, unaffected)', componentHistBeforeRollback.ok, componentHistBeforeRollback);

    const rb = Lifecycle.rollback({ system: 'prestige', scope: FIRM, versionId: hist.rows[0].id, author: 'test', part: 'tiers' });
    check('tier rollback ok', rb.ok, rb);
    const activeAfterRollback = Lifecycle.getActive({ system: 'prestige', scope: FIRM });
    const restored = activeAfterRollback.active.tiers.find((t) => t.tier_key === target.tier_key);
    check('name restored to original after rollback', restored?.name === target.name, restored);

    const badPart = Lifecycle.rollback({ system: 'prestige', scope: FIRM, versionId: hist.rows[0].id, author: 'test' });
    check('rollback without part is a graceful ok:false, not a crash', badPart.ok === false, badPart);
  }

  console.log('\nformulaLifecycle: prestige tier PREVIEW never writes (read-only guarantee)');
  {
    const before = PrestigeStore.listTierDefinitions(FIRM);
    const preview = Lifecycle.preview({ system: 'prestige', scope: FIRM, payload: { tiers: [{ tierKey: before[0].tier_key, minScore: 0, maxScore: 5 }] } });
    check('tier preview returns a real, shaped result', preview.ok && preview.tiers && typeof preview.tiers.changedCount === 'number', preview);
    const after = PrestigeStore.listTierDefinitions(FIRM);
    check('tier definitions in the DB are byte-identical after preview (nothing written)', JSON.stringify(before) === JSON.stringify(after));
  }
}

console.log(`\nformulaLifecycle: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
