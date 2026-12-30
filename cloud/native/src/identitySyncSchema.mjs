export const IDENTITY_SYNC_SCHEMA_VERSION = 'legacy-iam-mirror-v1';

export const IDENTITY_SYNC_TABLES = [
  'users',
  'user_firm_access',
  'role_permission_matrix',
  'role_page_access',
  'salesman_profiles',
  'senior_salesman_mappings',
  'security_settings',
  'session_logs',
  'audit_logs',
];

export const IDENTITY_SYNC_TABLE_COLUMNS = {
  users: ['id', 'name', 'email', 'mobile', 'username', 'password_hash', 'password_salt', 'role', 'active', 'senior_salesman_id', 'created_at', 'updated_at', 'last_login_at'],
  user_firm_access: ['id', 'user_id', 'firm'],
  role_permission_matrix: ['id', 'role', 'permissions_json', 'updated_at'],
  role_page_access: ['id', 'role', 'paths_json', 'updated_at'],
  salesman_profiles: ['id', 'user_id', 'salesman_name', 'linked_ledger_group', 'linked_route', 'linked_tally_name', 'senior_salesman_id', 'firm_access_json', 'active', 'created_at', 'updated_at'],
  senior_salesman_mappings: ['id', 'senior_user_id', 'junior_user_id', 'created_at'],
  security_settings: ['id', 'session_expiry_hours', 'min_password_length', 'updated_at'],
  session_logs: ['id', 'user_id', 'username', 'token', 'action', 'device', 'created_at', 'expires_at'],
  audit_logs: ['id', 'timestamp', 'user_id', 'user_name', 'role', 'firm', 'module', 'action', 'entity_type', 'entity_id', 'before_json', 'after_json', 'note', 'device'],
};
