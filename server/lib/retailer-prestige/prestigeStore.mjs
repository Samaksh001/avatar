import {openMetaDb, ensureSchemaOnce} from '../metaDbRuntime.mjs';
import * as FormulaHistory from '../formulaHistory.mjs';
import { onePerShop, shopNamesJson, todayShop } from '../warehouseRuntime.mjs';

const scoreComponentsFormulaKey = (firm) => `prestige_components:${firm}`;
const tierDefinitionsFormulaKey = (firm) => `prestige_tiers:${firm}`;

let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
function now() { return new Date().toISOString(); }

function ensureSchema(d) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS retailer_tier_definitions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      tier_key TEXT NOT NULL,
      tier_order INTEGER NOT NULL,
      name TEXT NOT NULL,
      short_label TEXT,
      description TEXT,
      icon TEXT,
      visual_token TEXT,
      min_score REAL NOT NULL,
      max_score REAL NOT NULL,
      min_relationship_months INTEGER DEFAULT 0,
      gates_json TEXT,
      benefit_keys_json TEXT,
      review_frequency_days INTEGER DEFAULT 30,
      active INTEGER DEFAULT 1,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, tier_key)
    );
    CREATE INDEX IF NOT EXISTS idx_ptd_firm ON retailer_tier_definitions(firm);

    CREATE TABLE IF NOT EXISTS retailer_tier_score_components (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      component_key TEXT NOT NULL,
      label TEXT NOT NULL,
      max_points REAL NOT NULL,
      min_points REAL NOT NULL DEFAULT 0,
      period TEXT NOT NULL DEFAULT 'trailing_12m',
      config_json TEXT,
      active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, component_key)
    );
    CREATE INDEX IF NOT EXISTS idx_ptsc_firm ON retailer_tier_score_components(firm);

    -- One row per calculation run per retailer — the historical record.
    -- Append-only in practice (engine only ever inserts); never edited.
    -- rule_scope: which tier ladder/gates were used to calculate this row —
    -- either the retailer's own real firm (their "Alpha tier"/"BETA tier")
    -- or '__combined__' (their "Combined relationship tier"). A retailer can
    -- legitimately hold snapshots under BOTH scopes at once (spec Part 3's
    -- "a retailer may have a Alpha tier, BETA tier, AND combined tier").
    CREATE TABLE IF NOT EXISTS retailer_prestige_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      rule_scope TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      retailer_id TEXT NOT NULL,
      calculated_at TEXT NOT NULL,
      period_start TEXT,
      period_end TEXT,
      period_label TEXT,
      total_score REAL NOT NULL,
      component_scores_json TEXT NOT NULL,
      calculated_tier_key TEXT,
      gates_passed_json TEXT,
      gates_failed_json TEXT,
      data_coverage_json TEXT,
      sync_freshness_json TEXT,
      engine_version TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pps_retailer ON retailer_prestige_snapshots(firm, rule_scope, retailer_ledger_name, calculated_at);

    -- Current state per retailer PER RULE SCOPE (upserted — one row per
    -- firm::ledgerName::ruleScope, so a retailer can hold an own-firm
    -- assignment and a '__combined__' assignment side by side).
    CREATE TABLE IF NOT EXISTS retailer_tier_assignments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      rule_scope TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      retailer_id TEXT NOT NULL,
      calculated_tier_key TEXT,
      approved_tier_key TEXT,
      score REAL,
      previous_tier_key TEXT,
      movement TEXT,
      tier_effective_date TEXT,
      next_review_date TEXT,
      override_id INTEGER,
      last_snapshot_id INTEGER,
      last_calculated_at TEXT,
      consecutive_periods_next_tier INTEGER DEFAULT 0,
      consecutive_periods_below_tier INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(firm, rule_scope, retailer_ledger_name)
    );
    CREATE INDEX IF NOT EXISTS idx_pta_firm ON retailer_tier_assignments(firm, rule_scope);
    CREATE INDEX IF NOT EXISTS idx_pta_tier ON retailer_tier_assignments(rule_scope, approved_tier_key);

    -- Append-only: one row per ACTUAL tier change (not per calculation).
    CREATE TABLE IF NOT EXISTS retailer_tier_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      rule_scope TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      retailer_id TEXT NOT NULL,
      from_tier_key TEXT,
      to_tier_key TEXT NOT NULL,
      movement_type TEXT NOT NULL,
      score_at_change REAL,
      reason TEXT NOT NULL,
      note TEXT,
      changed_by TEXT,
      changed_at TEXT NOT NULL,
      snapshot_id INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_pth_retailer ON retailer_tier_history(firm, retailer_ledger_name, changed_at);

    CREATE TABLE IF NOT EXISTS retailer_tier_overrides (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      rule_scope TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      retailer_id TEXT NOT NULL,
      override_tier_key TEXT NOT NULL,
      reason TEXT NOT NULL,
      note TEXT,
      start_date TEXT NOT NULL,
      expiry_date TEXT NOT NULL,
      approved_by TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      revoked_at TEXT,
      revoked_by TEXT,
      revoked_reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_pto_retailer ON retailer_tier_overrides(firm, rule_scope, retailer_ledger_name, status);

    CREATE TABLE IF NOT EXISTS retailer_tier_benefits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      benefit_key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT,
      requires_approval INTEGER DEFAULT 0,
      firm_applicability TEXT DEFAULT '__combined__',
      active INTEGER DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Schema-complete now; usage-recording is wired by whichever module
    -- actually grants the benefit (scheme invites, dealer meets, etc.) —
    -- not yet called anywhere. See RETAILER_PRESTIGE_CONFIRMATION_AUDIT.md.
    CREATE TABLE IF NOT EXISTS retailer_benefit_eligibility (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      benefit_key TEXT NOT NULL,
      tier_key_at_grant TEXT,
      granted_at TEXT NOT NULL,
      used_count INTEGER DEFAULT 0,
      last_used_at TEXT,
      notes TEXT
    );

    CREATE TABLE IF NOT EXISTS retailer_internal_flags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      retailer_ledger_name TEXT NOT NULL,
      flag_key TEXT NOT NULL,
      active INTEGER DEFAULT 1,
      reason TEXT,
      set_by TEXT,
      set_at TEXT NOT NULL,
      cleared_by TEXT,
      cleared_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_pif_retailer ON retailer_internal_flags(firm, retailer_ledger_name, active);

    CREATE TABLE IF NOT EXISTS account_confirmation_audit_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      prev_event_hash TEXT,
      event_hash TEXT NOT NULL,
      statement_id TEXT,
      actor_type TEXT NOT NULL,
      actor_id TEXT,
      action TEXT NOT NULL,
      metadata_json TEXT,
      source_ip TEXT,
      request_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_acae_statement ON account_confirmation_audit_events(statement_id, created_at);
  `);
}

export function listTierDefinitions(firm) {
  return db().prepare('SELECT * FROM retailer_tier_definitions WHERE firm = ? ORDER BY tier_order').all(firm);
}
export function getTierDefinition(firm, tierKey) {
  return db().prepare('SELECT * FROM retailer_tier_definitions WHERE firm = ? AND tier_key = ?').get(firm, tierKey) || null;
}
export function upsertTierDefinition(row) {
  const existing = getTierDefinition(row.firm, row.tierKey);
  FormulaHistory.recordVersion(tierDefinitionsFormulaKey(row.firm), listTierDefinitions(row.firm), { author: row.author, note: row.note });
  const ts = now();
  if (existing) {
    db().prepare(`UPDATE retailer_tier_definitions SET tier_order=?, name=?, short_label=?, description=?, icon=?, visual_token=?,
      min_score=?, max_score=?, min_relationship_months=?, gates_json=?, benefit_keys_json=?, review_frequency_days=?, active=?, updated_at=?
      WHERE id=?`).run(row.tierOrder, row.name, row.shortLabel || null, row.description || null, row.icon || null, row.visualToken || null,
      row.minScore, row.maxScore, row.minRelationshipMonths || 0, JSON.stringify(row.gates || {}), JSON.stringify(row.benefitKeys || []),
      row.reviewFrequencyDays || 30, row.active === false ? 0 : 1, ts, existing.id);
    return { ok: true, id: existing.id, created: false };
  }
  const info = db().prepare(`INSERT INTO retailer_tier_definitions
    (firm, tier_key, tier_order, name, short_label, description, icon, visual_token, min_score, max_score, min_relationship_months, gates_json, benefit_keys_json, review_frequency_days, active, created_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(row.firm, row.tierKey, row.tierOrder, row.name, row.shortLabel || null, row.description || null, row.icon || null, row.visualToken || null,
      row.minScore, row.maxScore, row.minRelationshipMonths || 0, JSON.stringify(row.gates || {}), JSON.stringify(row.benefitKeys || []),
      row.reviewFrequencyDays || 30, row.active === false ? 0 : 1, row.createdBy || null, ts, ts);
  return { ok: true, id: info.lastInsertRowid, created: true };
}
export function listTierDefinitionsHistory(firm, limit) { return FormulaHistory.listVersions(tierDefinitionsFormulaKey(firm), limit); }
export function rollbackTierDefinitions(firm, versionId, author) {
  const version = FormulaHistory.getVersion(versionId);
  if (!version || version.formulaKey !== tierDefinitionsFormulaKey(firm)) return { ok: false, error: 'version not found' };
  FormulaHistory.recordVersion(tierDefinitionsFormulaKey(firm), listTierDefinitions(firm), { author, note: `Rolled back to version #${versionId} (${version.createdAt})` });
  const ts = now();
  const tx = db().transaction(() => {
    for (const t of version.snapshot) {
      db().prepare(`UPDATE retailer_tier_definitions SET tier_order=?, name=?, short_label=?, description=?, icon=?, visual_token=?,
        min_score=?, max_score=?, min_relationship_months=?, gates_json=?, benefit_keys_json=?, review_frequency_days=?, active=?, updated_at=?
        WHERE firm=? AND tier_key=?`).run(t.tier_order, t.name, t.short_label, t.description, t.icon, t.visual_token,
        t.min_score, t.max_score, t.min_relationship_months, t.gates_json, t.benefit_keys_json, t.review_frequency_days, t.active, ts, firm, t.tier_key);
    }
  });
  tx();
  return { ok: true };
}

export function listScoreComponents(firm) {
  return db().prepare('SELECT * FROM retailer_tier_score_components WHERE firm = ? AND active = 1').all(firm);
}
function listAllScoreComponentsRaw(firm) {
  return db().prepare('SELECT * FROM retailer_tier_score_components WHERE firm = ?').all(firm);
}
export function upsertScoreComponent(row) {
  const existing = db().prepare('SELECT id FROM retailer_tier_score_components WHERE firm = ? AND component_key = ?').get(row.firm, row.componentKey);
  FormulaHistory.recordVersion(scoreComponentsFormulaKey(row.firm), listAllScoreComponentsRaw(row.firm), { author: row.author, note: row.note });
  const ts = now();
  if (existing) {
    db().prepare('UPDATE retailer_tier_score_components SET label=?, max_points=?, min_points=?, period=?, config_json=?, active=?, updated_at=? WHERE id=?')
      .run(row.label, row.maxPoints, row.minPoints || 0, row.period || 'trailing_12m', JSON.stringify(row.config || {}), row.active === false ? 0 : 1, ts, existing.id);
    return { ok: true, id: existing.id, created: false };
  }
  const info = db().prepare(`INSERT INTO retailer_tier_score_components (firm, component_key, label, max_points, min_points, period, config_json, active, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(row.firm, row.componentKey, row.label, row.maxPoints, row.minPoints || 0, row.period || 'trailing_12m', JSON.stringify(row.config || {}), row.active === false ? 0 : 1, ts, ts);
  return { ok: true, id: info.lastInsertRowid, created: true };
}
export function listScoreComponentsHistory(firm, limit) { return FormulaHistory.listVersions(scoreComponentsFormulaKey(firm), limit); }
export function rollbackScoreComponents(firm, versionId, author) {
  const version = FormulaHistory.getVersion(versionId);
  if (!version || version.formulaKey !== scoreComponentsFormulaKey(firm)) return { ok: false, error: 'version not found' };
  FormulaHistory.recordVersion(scoreComponentsFormulaKey(firm), listAllScoreComponentsRaw(firm), { author, note: `Rolled back to version #${versionId} (${version.createdAt})` });
  const ts = now();
  const tx = db().transaction(() => {
    for (const c of version.snapshot) {
      db().prepare(`UPDATE retailer_tier_score_components SET label=?, max_points=?, min_points=?, period=?, config_json=?, active=?, updated_at=? WHERE firm=? AND component_key=?`)
        .run(c.label, c.max_points, c.min_points, c.period, c.config_json, c.active, ts, firm, c.component_key);
    }
  });
  tx();
  return { ok: true };
}

export function insertSnapshot(s) {
  const ts = now();
  const info = db().prepare(`INSERT INTO retailer_prestige_snapshots
    (firm, rule_scope, retailer_ledger_name, retailer_id, calculated_at, period_start, period_end, period_label, total_score, component_scores_json,
     calculated_tier_key, gates_passed_json, gates_failed_json, data_coverage_json, sync_freshness_json, engine_version)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(s.firm, s.ruleScope, s.retailerLedgerName, s.retailerId, s.calculatedAt || ts, s.periodStart || null, s.periodEnd || null, s.periodLabel || null,
      s.totalScore, JSON.stringify(s.componentScores || []), s.calculatedTierKey || null,
      JSON.stringify(s.gatesPassed || []), JSON.stringify(s.gatesFailed || []), JSON.stringify(s.dataCoverage || {}), JSON.stringify(s.syncFreshness || {}), s.engineVersion);
  return info.lastInsertRowid;
}
export function getLatestSnapshot(firm, ruleScope, retailerLedgerName) {
  return db().prepare('SELECT * FROM retailer_prestige_snapshots WHERE firm = ? AND rule_scope = ? AND retailer_ledger_name IN (SELECT value FROM json_each(?)) ORDER BY calculated_at DESC LIMIT 1').get(firm, ruleScope, shopNamesJson(firm, retailerLedgerName)) || null;
}
export function listSnapshotHistory(firm, ruleScope, retailerLedgerName, limit = 24) {
  return db().prepare('SELECT * FROM retailer_prestige_snapshots WHERE firm = ? AND rule_scope = ? AND retailer_ledger_name IN (SELECT value FROM json_each(?)) ORDER BY calculated_at DESC LIMIT ?').all(firm, ruleScope, shopNamesJson(firm, retailerLedgerName), limit);
}

export function getAssignment(firm, ruleScope, retailerLedgerName) {
  return db().prepare('SELECT * FROM retailer_tier_assignments WHERE firm = ? AND rule_scope = ? AND retailer_ledger_name IN (SELECT value FROM json_each(?)) ORDER BY retailer_ledger_name = ? DESC, updated_at DESC LIMIT 1')
    .get(firm, ruleScope, shopNamesJson(firm, retailerLedgerName), todayShop(firm, retailerLedgerName)) || null;
}
export function listAssignmentsForRetailer(firm, retailerLedgerName) {
  const scopes = db().prepare('SELECT DISTINCT rule_scope s FROM retailer_tier_assignments WHERE firm = ? AND retailer_ledger_name IN (SELECT value FROM json_each(?))').all(firm, shopNamesJson(firm, retailerLedgerName));
  return scopes.map(({ s }) => getAssignment(firm, s, retailerLedgerName));
}
export function listAssignments(firm, ruleScope) {
  return onePerShop(db().prepare('SELECT * FROM retailer_tier_assignments WHERE firm = ? AND rule_scope = ?').all(firm, ruleScope));
}
export function listAssignmentsByScope(ruleScope) {
  return onePerShop(db().prepare('SELECT * FROM retailer_tier_assignments WHERE rule_scope = ?').all(ruleScope));
}
export function upsertAssignment(a) {
  const ts = now();
  const existing = getAssignment(a.firm, a.ruleScope, a.retailerLedgerName);
  if (existing) {
    db().prepare(`UPDATE retailer_tier_assignments SET calculated_tier_key=?, approved_tier_key=?, score=?, previous_tier_key=?, movement=?,
      tier_effective_date=?, next_review_date=?, override_id=?, last_snapshot_id=?, last_calculated_at=?,
      consecutive_periods_next_tier=?, consecutive_periods_below_tier=?, updated_at=? WHERE id=?`)
      .run(a.calculatedTierKey, a.approvedTierKey, a.score, a.previousTierKey || null, a.movement,
        a.tierEffectiveDate || null, a.nextReviewDate || null, a.overrideId || null, a.lastSnapshotId || null, a.lastCalculatedAt || ts,
        a.consecutivePeriodsNextTier || 0, a.consecutivePeriodsBelowTier || 0, ts, existing.id);
    return { ok: true, id: existing.id };
  }
  const info = db().prepare(`INSERT INTO retailer_tier_assignments
    (firm, rule_scope, retailer_ledger_name, retailer_id, calculated_tier_key, approved_tier_key, score, previous_tier_key, movement, tier_effective_date,
     next_review_date, override_id, last_snapshot_id, last_calculated_at, consecutive_periods_next_tier, consecutive_periods_below_tier, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(a.firm, a.ruleScope, a.retailerLedgerName, a.retailerId, a.calculatedTierKey, a.approvedTierKey, a.score, a.previousTierKey || null, a.movement,
      a.tierEffectiveDate || null, a.nextReviewDate || null, a.overrideId || null, a.lastSnapshotId || null, a.lastCalculatedAt || ts,
      a.consecutivePeriodsNextTier || 0, a.consecutivePeriodsBelowTier || 0, ts, ts);
  return { ok: true, id: info.lastInsertRowid };
}

export function insertHistory(h) {
  const info = db().prepare(`INSERT INTO retailer_tier_history
    (firm, rule_scope, retailer_ledger_name, retailer_id, from_tier_key, to_tier_key, movement_type, score_at_change, reason, note, changed_by, changed_at, snapshot_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(h.firm, h.ruleScope, h.retailerLedgerName, h.retailerId, h.fromTierKey || null, h.toTierKey, h.movementType, h.scoreAtChange ?? null,
      h.reason, h.note || null, h.changedBy || null, h.changedAt || now(), h.snapshotId || null);
  return info.lastInsertRowid;
}
export function listHistory(firm, ruleScope, retailerLedgerName, limit = 50) {
  return db().prepare('SELECT * FROM retailer_tier_history WHERE firm = ? AND rule_scope = ? AND retailer_ledger_name IN (SELECT value FROM json_each(?)) ORDER BY changed_at DESC LIMIT ?').all(firm, ruleScope, shopNamesJson(firm, retailerLedgerName), limit);
}

export function getActiveOverride(firm, ruleScope, retailerLedgerName) {
  return db().prepare(`SELECT * FROM retailer_tier_overrides WHERE firm = ? AND rule_scope = ? AND retailer_ledger_name IN (SELECT value FROM json_each(?)) AND status = 'active' ORDER BY created_at DESC LIMIT 1`).get(firm, ruleScope, shopNamesJson(firm, retailerLedgerName)) || null;
}
export function listOverrides(firm, { status } = {}) {
  if (status) return db().prepare('SELECT * FROM retailer_tier_overrides WHERE firm = ? AND status = ? ORDER BY created_at DESC').all(firm, status);
  return db().prepare('SELECT * FROM retailer_tier_overrides WHERE firm = ? ORDER BY created_at DESC').all(firm);
}
export function listExpiredActiveOverrides(asOfDate) {
  return db().prepare(`SELECT * FROM retailer_tier_overrides WHERE status = 'active' AND expiry_date < ?`).all(asOfDate);
}
export function createOverride(o) {
  const ts = now();
  const info = db().prepare(`INSERT INTO retailer_tier_overrides
    (firm, rule_scope, retailer_ledger_name, retailer_id, override_tier_key, reason, note, start_date, expiry_date, approved_by, status, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,'active',?)`)
    .run(o.firm, o.ruleScope, o.retailerLedgerName, o.retailerId, o.overrideTierKey, o.reason, o.note || null, o.startDate, o.expiryDate, o.approvedBy, ts);
  return info.lastInsertRowid;
}
export function revokeOverride(id, { revokedBy, reason }) {
  db().prepare(`UPDATE retailer_tier_overrides SET status='revoked', revoked_at=?, revoked_by=?, revoked_reason=? WHERE id=?`).run(now(), revokedBy, reason || null, id);
}
export function expireOverride(id) {
  db().prepare(`UPDATE retailer_tier_overrides SET status='expired' WHERE id=?`).run(id);
}

export function listBenefits() { return db().prepare('SELECT * FROM retailer_tier_benefits WHERE active = 1').all(); }
export function upsertBenefit(b) {
  const existing = db().prepare('SELECT id FROM retailer_tier_benefits WHERE benefit_key = ?').get(b.benefitKey);
  const ts = now();
  if (existing) {
    db().prepare('UPDATE retailer_tier_benefits SET name=?, description=?, category=?, requires_approval=?, firm_applicability=?, active=?, updated_at=? WHERE id=?')
      .run(b.name, b.description || null, b.category || null, b.requiresApproval ? 1 : 0, b.firmApplicability || '__combined__', b.active === false ? 0 : 1, ts, existing.id);
    return existing.id;
  }
  const info = db().prepare(`INSERT INTO retailer_tier_benefits (benefit_key, name, description, category, requires_approval, firm_applicability, active, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(b.benefitKey, b.name, b.description || null, b.category || null, b.requiresApproval ? 1 : 0, b.firmApplicability || '__combined__', 1, ts, ts);
  return info.lastInsertRowid;
}

export function listActiveFlags(firm, retailerLedgerName) {
  return db().prepare('SELECT * FROM retailer_internal_flags WHERE firm = ? AND retailer_ledger_name IN (SELECT value FROM json_each(?)) AND active = 1').all(firm, shopNamesJson(firm, retailerLedgerName));
}
export function listAllActiveFlags(firm) {
  return db().prepare('SELECT * FROM retailer_internal_flags WHERE firm = ? AND active = 1').all(firm);
}
export function setFlag({ firm, retailerLedgerName, flagKey, reason, setBy }) {
  const existing = db().prepare('SELECT id FROM retailer_internal_flags WHERE firm=? AND retailer_ledger_name IN (SELECT value FROM json_each(?)) AND flag_key=? AND active=1').get(firm, shopNamesJson(firm, retailerLedgerName), flagKey);
  if (existing) return existing.id;
  const info = db().prepare(`INSERT INTO retailer_internal_flags (firm, retailer_ledger_name, flag_key, active, reason, set_by, set_at) VALUES (?,?,?,1,?,?,?)`)
    .run(firm, retailerLedgerName, flagKey, reason || null, setBy || 'system', now());
  return info.lastInsertRowid;
}
export function clearFlag({ firm, retailerLedgerName, flagKey, clearedBy }) {
  db().prepare('UPDATE retailer_internal_flags SET active=0, cleared_by=?, cleared_at=? WHERE firm=? AND retailer_ledger_name IN (SELECT value FROM json_each(?)) AND flag_key=? AND active=1')
    .run(clearedBy || 'system', now(), firm, shopNamesJson(firm, retailerLedgerName), flagKey);
}
