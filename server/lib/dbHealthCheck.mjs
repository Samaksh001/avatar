import Database from 'better-sqlite3';
import fs from 'fs';

export const EXPECTED_TABLES = [
  'account_communication_logs', 'account_confirmation_acceptances', 'account_confirmation_audit_events',
  'account_confirmation_campaigns', 'account_confirmation_disputes', 'account_confirmation_requests',
  'account_confirmation_settings', 'account_confirmation_terms', 'account_dispute_attachments',
  'account_dispute_items', 'account_otp_challenges', 'account_portal_sessions', 'account_reconciliation_actions',
  'account_statement_entries', 'account_statement_snapshots', 'ad_audit_log', 'ad_item_types', 'ad_requests',
  'ai_command_log', 'ai_order_parse_log', 'ai_report_log', 'api_usage_daily', 'attendance', 'audit_logs',
  'bill_confirmations', 'bill_holds', 'bill_lifecycle_audit_log', 'bill_snapshots', 'chat_conversations',
  'chat_members', 'chat_messages', 'chat_payment_reports', 'classification_rules', 'collection_promises',
  'credit_audit_log', 'credit_control_settings', 'dispatch_shortage_audit_log', 'dispatches',
  'field_force_audit_log', 'field_force_settings', 'formula_versions', 'geo_ledger_resolution',
  'geo_location_aliases', 'geo_location_overrides', 'geo_resolution_logs', 'manual_reviews', 'market_notes',
  'market_overrides', 'market_tags', 'notification_reads', 'notifications', 'offline_sync_queue',
  'order_audit_log', 'order_items', 'order_status_history', 'orders', 'payment_holds', 'product_aliases',
  'product_intelligence', 'product_rollup_map', 'product_status_history', 'product_statuses',
  'product_strategy_audit_log', 'product_strategy_overrides', 'product_strategy_settings',
  'retailer_activity_timeline', 'retailer_benefit_eligibility', 'retailer_internal_flags', 'retailer_notes',
  'retailer_prestige_snapshots', 'retailer_profiles', 'retailer_salesman_mappings', 'retailer_score_overrides',
  'retailer_tags', 'retailer_tier_assignments', 'retailer_tier_benefits', 'retailer_tier_definitions',
  'retailer_tier_history', 'retailer_tier_overrides', 'retailer_tier_score_components', 'retailer_visits',
  'role_permission_matrix', 'sales_targets', 'sales_targets_audit_log', 'salesman_profiles', 'scheme_audit_log',
  'scheme_items', 'scheme_notice_acks', 'scheme_notices', 'schemes', 'score_override_batches', 'score_weights',
  'security_settings', 'senior_salesman_mappings', 'session_logs', 'shortage_status', 'sync_history',
  'system_settings', 'task_audit_log', 'tasks', 'user_brand_access', 'user_firm_access', 'user_preferences', 'users',
  'wa_conversations', 'wa_documents', 'wa_handovers', 'wa_intent_log', 'wa_messages', 'wa_order_drafts',
  'wa_payment_reminders', 'wa_phone_index', 'wa_retailer_links', 'wa_send_log', 'wa_settings', 'wa_templates',
  'wholesale_category_map',
];

export function checkDatabaseIntegrity(dbPath) {
  if (!fs.existsSync(dbPath)) return { ok: false, exists: false, error: 'Database file does not exist yet (expected on a genuinely fresh install before first use).' };
  let db;
  try {
    db = new Database(dbPath, { readonly: true, fileMustExist: true });
    const integrity = db.pragma('integrity_check');
    const integrityOk = integrity.length === 1 && integrity[0].integrity_check === 'ok';
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name);
    const missingTables = EXPECTED_TABLES.filter((t) => !tables.includes(t));
    const sizeBytes = fs.statSync(dbPath).size;
    return {
      ok: integrityOk && missingTables.length === 0,
      exists: true,
      integrityOk,
      integrityDetail: integrityOk ? 'ok' : integrity,
      tableCount: tables.length,
      missingTables,
      sizeBytes,
    };
  } catch (e) {
    return { ok: false, exists: true, error: String(e.message || e) };
  } finally {
    if (db) db.close();
  }
}

export function checkJsonFile(filePath) {
  if (!fs.existsSync(filePath)) return { ok: true, exists: false };
  try {
    JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return { ok: true, exists: true };
  } catch (e) {
    return { ok: false, exists: true, error: `Invalid JSON: ${String(e.message || e)}` };
  }
}

export function checkWritePermission(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probe = `${dirPath}/.avatar-write-test-${Date.now()}`;
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return { ok: true, path: dirPath };
  } catch (e) {
    return { ok: false, path: dirPath, error: String(e.message || e) };
  }
}
