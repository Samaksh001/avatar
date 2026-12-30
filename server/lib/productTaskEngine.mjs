import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { resolveWarehouses, shopNamesJson, todayShop } from './warehouseRuntime.mjs';
import { normName, todayIndiaYmd as todayYmd } from './util.mjs';
import * as Iam from './iamDirectory.mjs';
import * as Points from './pointsLedger.mjs';
import * as Goals from './smartTaskGoals.mjs';

export const TARGET_TYPES = ['item', 'multi_item', 'category', 'range', 'any'];
export const GOALS = Goals.GOALS;
export const STATUSES = ['Active', 'Completed', 'Expired', 'Cancelled'];

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS product_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      target_type TEXT NOT NULL,
      target_items_json TEXT,
      target_category TEXT,
      target_quantity REAL NOT NULL,
      points_value INTEGER NOT NULL,
      assigned_to_user_id INTEGER,
      assigned_to_name TEXT NOT NULL,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      completed_at TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_product_tasks_firm ON product_tasks(firm);
    CREATE INDEX IF NOT EXISTS idx_product_tasks_assignee ON product_tasks(assigned_to_user_id);
    CREATE INDEX IF NOT EXISTS idx_product_tasks_status ON product_tasks(status);

    CREATE TABLE IF NOT EXISTS product_task_confirmations (
      task_id INTEGER NOT NULL,
      party TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      first_date TEXT,
      value REAL,
      decided_by TEXT,
      decided_at TEXT,
      note TEXT,
      created_at TEXT NOT NULL,
      PRIMARY KEY (task_id, party)
    );

    CREATE TABLE IF NOT EXISTS product_task_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      action TEXT NOT NULL,
      task_id INTEGER,
      note TEXT,
      author TEXT,
      created_at TEXT NOT NULL
    );
  `);
  const cols = db.prepare('PRAGMA table_info(product_tasks)').all().map((c) => c.name);
  if (!cols.includes('goal')) db.exec("ALTER TABLE product_tasks ADD COLUMN goal TEXT NOT NULL DEFAULT 'qty'");
  if (!cols.includes('scope_type')) db.exec('ALTER TABLE product_tasks ADD COLUMN scope_type TEXT');
  if (!cols.includes('scope_json')) db.exec('ALTER TABLE product_tasks ADD COLUMN scope_json TEXT');
  if (!cols.includes('options_json')) db.exec('ALTER TABLE product_tasks ADD COLUMN options_json TEXT');
  if (!cols.includes('batch_id')) db.exec('ALTER TABLE product_tasks ADD COLUMN batch_id TEXT');
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
export function _useDb(d) { _db = d; ensureSchema(_db); }
function now() { return new Date().toISOString(); }

function audit({ firm, action, taskId, note, author }) {
  db().prepare('INSERT INTO product_task_audit_log (firm, action, task_id, note, author, created_at) VALUES (?,?,?,?,?,?)')
    .run(firm || null, action, taskId || null, note || null, author || null, now());
}
export function listAudit(limit = 300) { return db().prepare('SELECT * FROM product_task_audit_log ORDER BY created_at DESC LIMIT ?').all(limit); }

function rowOut(row) {
  if (!row) return null;
  let targetItems = []; let scope = {}; let options = {};
  try { targetItems = JSON.parse(row.target_items_json || '[]'); } catch {  }
  try { scope = JSON.parse(row.scope_json || '{}') || {}; } catch {  }
  try { options = JSON.parse(row.options_json || '{}') || {}; } catch {  }
  return { ...row, goal: row.goal || 'qty', targetItems, scope, options };
}
const isSmart = (task) => (task.goal && task.goal !== 'qty') || ['range', 'any'].includes(task.scope_type);

export function createTaskForMany({ assignees, ...fields }) {
  if (!Array.isArray(assignees) || !assignees.length) return { ok: false, error: 'Pick at least one salesman.' };
  const batchId = `t${Date.now().toString(36)}`;
  const made = []; const errors = [];
  for (const a of assignees) {
    const r = createProductTask({ ...fields, assignedToUserId: a.id, assignedToName: a.name, batchId });
    if (r.ok) made.push(r.task); else errors.push(`${a.name}: ${r.error}`);
  }
  return { ok: errors.length === 0, tasks: made, error: errors.join('; ') || undefined };
}

export function createProductTask({ firm, title, description, targetType, targetItems, targetCategory, targetQuantity, pointsValue, assignedToUserId, assignedToName, periodStart, periodEnd, createdBy, goal = 'qty', scopeType, scope, options, batchId }) {
  if (!Goals.GOALS[goal]) return { ok: false, error: `goal must be one of ${Object.keys(Goals.GOALS).join(', ')}` };
  if (scopeType) {
    if (!Goals.SCOPES.includes(scopeType)) return { ok: false, error: 'Pick what the task covers.' };
    if (scopeType === 'items' && !(scope?.items?.length)) return { ok: false, error: 'Pick at least one item.' };
    if (scopeType === 'category' && !scope?.category) return { ok: false, error: 'Pick a stock group.' };
    if (scopeType === 'range' && !scope?.sheet) return { ok: false, error: 'Pick a Price Book sheet or range.' };
    targetType = scopeType === 'items' ? ((scope.items.length > 1) ? 'multi_item' : 'item') : scopeType;
    targetItems = scopeType === 'items' ? scope.items : [];
    targetCategory = scopeType === 'category' ? scope.category : null;
  }
  if (goal === 'new_retailers') options = { accountantConfirms: true, ...(options || {}) };
  if (!title) title = autoTitle({ goal, targetQuantity, scopeType, scope, targetItems, targetCategory });
  if (!firm || !title || !assignedToName) return { ok: false, error: 'firm, title and assignedToName are required' };
  if (firm === '__combined__') return { ok: false, error: 'Pick a specific firm before creating a product task -- it cannot be created under "All Firms (Combined)".' };
  if (!TARGET_TYPES.includes(targetType)) return { ok: false, error: `targetType must be one of ${TARGET_TYPES.join(', ')}` };
  if (!scopeType && (targetType === 'range' || targetType === 'any')) return { ok: false, error: 'Use a scope for range or any-item tasks.' };
  if ((targetType === 'item' || targetType === 'multi_item') && (!Array.isArray(targetItems) || !targetItems.length)) return { ok: false, error: 'targetItems is required for item/multi_item tasks' };
  if (targetType === 'category' && !targetCategory) return { ok: false, error: 'targetCategory is required for category tasks' };
  if (!(Number(targetQuantity) > 0)) return { ok: false, error: 'targetQuantity must be greater than 0' };
  if (!(Number(pointsValue) > 0)) return { ok: false, error: 'pointsValue must be greater than 0' };
  if (!periodStart || !periodEnd || periodStart > periodEnd) return { ok: false, error: 'a valid periodStart/periodEnd is required' };
  const ts = now();
  const info = db().prepare(`INSERT INTO product_tasks
    (firm, title, description, target_type, target_items_json, target_category, target_quantity, points_value,
     assigned_to_user_id, assigned_to_name, period_start, period_end, status, created_by, created_at, updated_at,
     goal, scope_type, scope_json, options_json, batch_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'Active',?,?,?,?,?,?,?,?)`)
    .run(firm, title, description || null, targetType, JSON.stringify(targetType === 'category' ? [] : (targetItems || [])),
      targetType === 'category' ? targetCategory : null, Number(targetQuantity), Math.round(Number(pointsValue)),
      assignedToUserId || null, assignedToName, periodStart, periodEnd, createdBy || 'admin', ts, ts,
      goal, scopeType || null, scope ? JSON.stringify(scope) : null, options ? JSON.stringify(options) : null, batchId || null);
  const row = getProductTask(info.lastInsertRowid);
  audit({ firm, action: `Task assigned: ${title} (${targetQuantity} ${goalUnit(goal)} -> ${pointsValue} pts)`, taskId: row.id, author: createdBy });
  if (row.assigned_to_user_id) {
    try { Iam.notify({ userId: row.assigned_to_user_id, firm, title: 'New task for you', message: `${title} — ${pointsValue} points`, module: 'ProductTask', entityType: 'product_task', entityId: row.id, priority: 'Normal' }); } catch {  }
  }
  return { ok: true, task: row };
}

const goalUnit = (goal) => (goal === 'value' ? 'rupees' : Goals.countsRetailers(goal) ? 'retailers' : 'units');
function scopeWords({ scopeType, scope, targetItems, targetCategory }) {
  if (scopeType === 'any') return '';
  if (scopeType === 'range') return scope.section ? `${scope.section}` : `the ${scope.sheet} range`;
  if (scopeType === 'category' || targetCategory) return scope?.category || targetCategory;
  const items = scope?.items || targetItems || [];
  return items.length === 1 ? items[0] : `${items.length} items`;
}
function autoTitle(t) {
  const n = Number(t.targetQuantity) || 0;
  const what = scopeWords(t);
  switch (t.goal) {
    case 'value': return `Sell ₹${n.toLocaleString('en-IN')} of ${what || 'anything'}`;
    case 'buyers': return `Sell ${what || 'anything'} to ${n} retailers`;
    case 'new_buyers': return `Sell ${what} to ${n} retailers who never bought it`;
    case 'new_retailers': return `Open ${n} new retailers`;
    case 'reactivate': return `Bring back ${n} retailers who stopped buying`;
    default: return `Sell ${n} units of ${what}`;
  }
}

export function listConfirmations({ taskId, status } = {}) {
  let sql = 'SELECT c.*, t.title, t.assigned_to_name, t.firm FROM product_task_confirmations c JOIN product_tasks t ON t.id = c.task_id';
  const where = []; const args = [];
  if (taskId) { where.push('c.task_id = ?'); args.push(taskId); }
  if (status) { where.push('c.status = ?'); args.push(status); }
  if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
  return db().prepare(`${sql} ORDER BY c.created_at DESC`).all(...args).map((c) => ({ ...c, party: todayShop(c.firm, c.party) }));
}
export function decideConfirmation({ taskId, party, status, note, author }) {
  if (!['confirmed', 'rejected', 'pending'].includes(status)) return { ok: false, error: 'Confirm or reject.' };
  const task = getProductTask(taskId), names = shopNamesJson(task?.firm, party);
  const row = db().prepare('SELECT * FROM product_task_confirmations WHERE task_id = ? AND party IN (SELECT value FROM json_each(?))').get(taskId, names);
  if (!row) return { ok: false, error: 'That retailer is not waiting on this task.' };
  db().prepare('UPDATE product_task_confirmations SET status = ?, note = ?, decided_by = ?, decided_at = ? WHERE task_id = ? AND party IN (SELECT value FROM json_each(?))')
    .run(status, note || null, author || null, now(), taskId, names);
  audit({ firm: task?.firm, action: `New retailer ${status}: ${party}`, taskId, note, author });
  return { ok: true };
}
function syncConfirmations(task, progress) {
  if (!task.options?.accountantConfirms) return;
  const ins = db().prepare('INSERT OR IGNORE INTO product_task_confirmations (task_id, party, status, first_date, value, created_at) VALUES (?,?,?,?,?,?)');
  const has = new Set(listConfirmations({ taskId: task.id }).map((c) => c.party)); 
  for (const c of progress.counted || []) if (!has.has(c.party)) ins.run(task.id, c.party, 'pending', c.date || null, c.value ?? null, now());
}

const companyKey = (s) => String(s || '').toLowerCase().replace(/testing/g, '').replace(/\bfrom\b.*$/, '').replace(/\s-\s*\d+\s*$/, '').replace(/[^a-z]+/g, '');
export function priceBookIdsForFirm(links, firm) {
  const want = companyKey(firm);
  const ids = new Set();
  for (const l of links || []) if (companyKey(l.firm) === want) ids.add(l.product_id);
  return ids;
}

export function taskSuggestions(id) {
  const task = getProductTask(id);
  if (!task) return { error: 'task not found' };
  return Goals.suggestions(task);
}

export function getProductTask(id) { return rowOut(db().prepare('SELECT * FROM product_tasks WHERE id = ?').get(id)); }

export function listProductTasks({ firm, assignedToUserId, status } = {}) {
  let rows = db().prepare('SELECT * FROM product_tasks ORDER BY period_end ASC, created_at DESC').all();
  if (firm && firm !== '__combined__') rows = rows.filter((t) => t.firm === firm);
  if (assignedToUserId) rows = rows.filter((t) => t.assigned_to_user_id === Number(assignedToUserId));
  if (status) rows = rows.filter((t) => t.status === status);
  return rows.map(rowOut);
}

export function cancelProductTask(id, { author, reason } = {}) {
  const task = db().prepare('SELECT * FROM product_tasks WHERE id = ?').get(id);
  if (!task) return { ok: false, error: 'task not found' };
  if (task.status !== 'Active') return { ok: false, error: `cannot cancel a task in status "${task.status}"` };
  db().prepare('UPDATE product_tasks SET status = ?, updated_at = ? WHERE id = ?').run('Cancelled', now(), id);
  audit({ firm: task.firm, action: `Task cancelled: ${task.title}`, taskId: id, note: reason, author });
  return { ok: true, task: getProductTask(id) };
}

export function computeProgress(task) {
  if (isSmart(task)) {
    const progress = Goals.goalProgress(task, { confirmations: listConfirmations({ taskId: task.id }) });
    syncConfirmations(task, progress);
    return progress;
  }
  const whs = resolveWarehouses(task.firm);
  const itemNames = new Set((task.targetItems || []).map((n) => normName(n)));
  const categoryNorm = task.target_category ? normName(task.target_category) : null;
  const assigneeNorm = normName(task.assigned_to_name || '');
  let soldQty = 0;
  for (const wh of whs) {
    for (const it of wh.items) {
      if (it.cls !== 'SALES') continue;
      if (it.date < task.period_start || it.date > task.period_end) continue;
      if (task.target_type === 'category') {
        const directMatch = it.directStockGroup && normName(it.directStockGroup) === categoryNorm;
        const rootMatch = it.rootStockGroup && normName(it.rootStockGroup) === categoryNorm;
        if (!directMatch && !rootMatch) continue;
      } else if (!itemNames.has(normName(it.name))) {
        continue;
      }
      if (assigneeNorm) {
        const salesman = wh.ledgerGroupOf(it.party)?.salesmen;
        if (normName(salesman || '') !== assigneeNorm) continue;
      }
      soldQty += Number(it.qty) || 0;
    }
  }
  soldQty = Math.round(soldQty * 100) / 100;
  const targetQty = Number(task.target_quantity) || 0;
  const percent = targetQty > 0 ? Math.min(100, Math.round((soldQty / targetQty) * 1000) / 10) : 0;
  return { soldQty, targetQty, percent, done: targetQty > 0 && soldQty >= targetQty };
}

export function refreshActiveTasks(firm) {
  const today = todayYmd();
  let tasks = db().prepare('SELECT * FROM product_tasks WHERE status = ?').all('Active');
  if (firm && firm !== '__combined__') tasks = tasks.filter((t) => t.firm === firm);
  const updated = [];
  for (const raw of tasks) {
    const task = rowOut(raw);
    let progress;
    try { progress = computeProgress(task); } catch (e) { if (e?.code === 'BOOKS_LOADING') continue; throw e; }
    if (progress.done) {
      db().prepare('UPDATE product_tasks SET status = ?, completed_at = ?, updated_at = ? WHERE id = ?').run('Completed', now(), now(), task.id);
      audit({ firm: task.firm, action: `Task completed: ${task.title} (${progress.soldQty}/${progress.targetQty} units)`, taskId: task.id, author: 'system' });
      if (task.assigned_to_user_id) {
        const pointsResult = Points.recordPoints({
          userId: task.assigned_to_user_id, firm: task.firm, eventType: 'task_completed',
          sourceType: 'product_task', sourceId: task.id, pointsImpact: task.points_value,
          reason: `Completed: ${task.title}`, author: 'system',
        });
        try { Iam.notify({ userId: task.assigned_to_user_id, firm: task.firm, title: 'Task completed!', message: `${task.title} — you earned ${task.points_value} points`, module: 'ProductTask', entityType: 'product_task', entityId: task.id, priority: 'Normal' }); } catch {  }
        updated.push({ ...task, status: 'Completed', progress, pointsAwarded: pointsResult.ok && !pointsResult.duplicate ? task.points_value : 0 });
      } else {
        updated.push({ ...task, status: 'Completed', progress, pointsAwarded: 0 });
      }
    } else if (task.period_end < today && !(progress.waiting > 0)) {
      db().prepare('UPDATE product_tasks SET status = ?, updated_at = ? WHERE id = ?').run('Expired', now(), task.id);
      audit({ firm: task.firm, action: `Task expired: ${task.title} (${progress.soldQty}/${progress.targetQty} units)`, taskId: task.id, author: 'system' });
      updated.push({ ...task, status: 'Expired', progress });
    }
  }
  return updated;
}

export function listCategories(firm) {
  const whs = resolveWarehouses(firm || '__combined__');
  const set = new Set();
  for (const wh of whs) for (const meta of wh.itemMeta.values()) if (meta.directStockGroup && meta.directStockGroup !== '(Ungrouped)') set.add(meta.directStockGroup);
  return [...set].sort();
}
