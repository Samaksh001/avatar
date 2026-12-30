import { openMetaDb } from './metaDbRuntime.mjs';

const isTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
const hasColumn = (db, table, column) => isTable(db, table) && db.prepare(`PRAGMA table_info("${table}")`).all().some((c) => c.name === column);

const OWNED = [
  ['user_firm_access', 'user_id'],
  ['user_brand_access', 'user_id'],
  ['salesman_profiles', 'user_id'],
  ['senior_salesman_mappings', 'senior_user_id'],
  ['senior_salesman_mappings', 'junior_user_id'],
  ['session_logs', 'user_id'],
  ['native_phone_sessions', 'user_id'],
  ['native_phone_refresh_tokens', 'user_id'],
  ['native_phone_user_profiles', 'user_id'],
  ['user_preferences', 'user_id'],
  ['notification_reads', 'user_id'],
  ['cloud_user_map', 'office_user_id'],
];
const CLEARED = [
  ['retailer_salesman_mappings', 'assigned_salesman_user_id'],
  ['retailer_salesman_mappings', 'assigned_senior_salesman_user_id'],
  ['users', 'senior_salesman_id'],
];

const OPEN_TASKS = "status NOT IN ('Completed','Failed')";
/** tasksTo: the login that takes over the open tasks; none = they wait without a person. */
export function deleteUser(id, { by, tasksTo = null, canTakeTasks = () => true, db = openMetaDb(), audit = () => {} } = {}) {
  const userId = Number(id);
  const row = db.prepare('SELECT id, name, username, role, active FROM users WHERE id = ?').get(userId);
  if (!row) return { ok: false, error: 'That login does not exist (already deleted?).' };
  if (by?.id && Number(by.id) === userId) return { ok: false, error: 'You cannot delete the login you are signed in with.' };
  if (row.role === 'Admin' && row.active) {
    const admins = db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'Admin' AND active = 1").get().n;
    if (admins <= 1) return { ok: false, error: 'This is the last Admin who can sign in. Make another Admin first.' };
  }
  const tasks = hasColumn(db, 'tasks', 'assigned_to_user_id') ? db.prepare(`SELECT firm FROM tasks WHERE assigned_to_user_id = ? AND ${OPEN_TASKS}`).all(userId) : [];
  let heir = null;
  if (tasksTo) {
    heir = Number(tasksTo) === userId ? null : db.prepare('SELECT id, name FROM users WHERE id = ? AND active = 1').get(Number(tasksTo));
    if (!heir || !canTakeTasks(heir.id)) return { ok: false, error: 'Pick a person who can sign in for the open tasks.' };
    const firms = new Set(db.prepare('SELECT firm FROM user_firm_access WHERE user_id = ?').all(heir.id).map((r) => r.firm).filter((f) => f && f !== '__combined__'));
    const closed = firms.size ? tasks.find((t) => t.firm !== '__combined__' && !firms.has(t.firm)) : null;
    if (closed) return { ok: false, error: `${heir.name} does not work in ${closed.firm}, and an open task is there. Pick someone else.` };
  }
  const removed = {};
  db.transaction(() => {
    for (const [table, column] of OWNED) {
      if (!hasColumn(db, table, column)) continue;
      const n = db.prepare(`DELETE FROM "${table}" WHERE "${column}" = ?`).run(userId).changes;
      if (n) removed[table] = (removed[table] || 0) + n;
    }
    for (const [table, column] of CLEARED) {
      if (!hasColumn(db, table, column)) continue;
      db.prepare(`UPDATE "${table}" SET "${column}" = NULL WHERE "${column}" = ?`).run(userId);
    }
    if (tasks.length) db.prepare(`UPDATE tasks SET assigned_to_user_id = ?, assigned_to_name = ?, updated_at = ? WHERE assigned_to_user_id = ? AND ${OPEN_TASKS}`).run(heir?.id ?? null, heir?.name ?? null, new Date().toISOString(), userId);
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  })();
  audit({ userName: by?.name || by?.username || 'admin', role: by?.role, module: 'User Management', action: 'User deleted', entityType: 'user', entityId: userId, before: { name: row.name, username: row.username, role: row.role, active: !!row.active }, after: { removed } });
  return { ok: true, id: userId, name: row.name, removed, openTasks: tasks.length, tasksTo: heir };
}
