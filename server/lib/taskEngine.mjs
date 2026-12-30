import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { isShop, resolveWarehouses, todayShop } from './warehouseRuntime.mjs';
import { todayNorm } from './ledgerIdentity.mjs';
import { normName } from './util.mjs';
import { realYmd } from './realDate.mjs';
import { isTestingCompany } from './companyFamily.mjs';
import * as FieldForce from './fieldForce.mjs';
import * as SchemeStore from './schemeStore.mjs';
import * as DispatchStore from './dispatchShortageStore.mjs';
import * as Iam from './iamDirectory.mjs';
import * as Points from './pointsLedger.mjs';
import { paidSince } from './tallyPayments.mjs';
import { shopOwnerResolver } from './partyNotify.mjs';
import { getProfile } from './retailerStore.mjs';

export const TASK_TYPES = [
  'Push specific Avatar product', 'Push Range Keeper product', 'Avoid Complaint Issue product',
  'Clear wholesale stock', 'Follow up shortage', 'Visit inactive retailer', 'Convert wholesale buyer to Avatar buyer',
  'Collect payment', 'Open new retailer', 'Visit retailer', 'Follow up scheme product', 'Promote new launch',
  'Move dead stock carefully',
  'Push a brand',
  'Ask for a Google review',
  'Other work',
];
const AUTO_TRACKED = new Set([
  'Push specific Avatar product', 'Push Range Keeper product', 'Promote new launch',
  'Visit inactive retailer', 'Visit retailer', 'Follow up shortage', 'Follow up scheme product', 'Collect payment',
  'Push a brand',
]);
export const isAutoTrackable = (taskType) => AUTO_TRACKED.has(taskType);

function ensureSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      task_type TEXT NOT NULL,
      firm TEXT NOT NULL,
      assigned_to_user_id INTEGER,
      assigned_to_name TEXT,
      target_retailer_ledger_name TEXT,
      target_product_name TEXT,
      target_product_filter_type TEXT DEFAULT 'item',
      frequency TEXT NOT NULL DEFAULT 'Once',
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Assigned',
      progress_note TEXT,
      completed_at TEXT,
      failed_reason TEXT,
      notes TEXT,
      created_by TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_firm ON tasks(firm);
    CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON tasks(assigned_to_user_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);

    CREATE TABLE IF NOT EXISTS task_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firm TEXT,
      module TEXT NOT NULL DEFAULT 'Task',
      action TEXT NOT NULL,
      entity_id INTEGER,
      note TEXT,
      author TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL
    );
  `);
  if (!db.prepare('PRAGMA table_info(tasks)').all().some((c) => c.name === 'points')) {
    db.exec('ALTER TABLE tasks ADD COLUMN points INTEGER NOT NULL DEFAULT 0');
    const open = db.prepare("SELECT id, task_type FROM tasks WHERE status NOT IN ('Completed','Failed')").all();
    const set = db.prepare('UPDATE tasks SET points = ? WHERE id = ?');
    for (const t of open) set.run(defaultPoints(t.task_type), t.id);
  }
  const cols = new Set(db.prepare('PRAGMA table_info(tasks)').all().map((c) => c.name));
  for (const col of ['review_status', 'reviewed_by', 'reviewed_at', 'review_note']) {
    if (!cols.has(col)) db.exec(`ALTER TABLE tasks ADD COLUMN ${col} TEXT`);
  }
  repairDashedDueDates(db);
  repairMisfiledTasks(db);
}

const DEFAULT_POINTS = {
  'Push specific Avatar product': 50, 'Push a brand': 50, 'Push Range Keeper product': 40, 'Promote new launch': 40,
  'Collect payment': 30, 'Convert wholesale buyer to Avatar buyer': 40, 'Open new retailer': 40, 'Clear wholesale stock': 30,
  'Move dead stock carefully': 30, 'Follow up shortage': 20, 'Follow up scheme product': 20, 'Visit inactive retailer': 20, 'Visit retailer': 10,
};
export const defaultPoints = (taskType) => DEFAULT_POINTS[taskType] ?? 20;
const pointsOf = (v, taskType) => (v === undefined || v === null || v === '' ? defaultPoints(taskType) : Math.max(0, Math.min(10000, Math.round(Number(v) || 0))));

function awardTaskPoints(task) {
  if (!task?.assigned_to_user_id || !(task.points > 0)) return;
  try {
    Points.awardFor({ userId: task.assigned_to_user_id, firm: task.firm, sourceType: 'weekly_task', sourceId: task.id, pointsImpact: task.points, reason: `Task done: ${task.title}`, author: 'system' });
  } catch (e) { console.warn(`  Task points not recorded for task ${task.id}: ${e.message}`); }
}
/** A task that is no longer done gives its points back. */
const takeBackTaskPoints = (task, why, author) => Points.takeBackFor({ sourceType: 'weekly_task', sourceId: task.id, reason: `${why}: ${task.title}`, author });
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
const now = () => new Date().toISOString();
const todayYmd = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).replace(/-/g, '');
const ymd = (d) => String(d || '').replace(/-/g, '');

function repairDashedDueDates(d) {
  const dashed = d.prepare("SELECT id, due_date, status, updated_at FROM tasks WHERE due_date LIKE '____-__-__'").all();
  if (!dashed.length) return;
  const autoFailedAt = d.prepare("SELECT created_at FROM task_audit_log WHERE entity_id = ? AND action = 'Task auto-marked Failed (past due, no signal)' ORDER BY id DESC LIMIT 1");
  const ts = new Date().toISOString();
  d.transaction(() => {
    for (const t of dashed) {
      const due = ymd(t.due_date);
      let status = t.status;
      if (t.status === 'Failed') {
        const at = autoFailedAt.get(t.id)?.created_at;
        const failedOn = at ? new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).replace(/-/g, '') : null;
        if (failedOn && failedOn <= due) status = 'Assigned';
      }
      d.prepare('UPDATE tasks SET due_date = ?, status = ?, updated_at = ? WHERE id = ?').run(due, status, ts, t.id);
      if (status !== t.status) {
        d.prepare('INSERT INTO task_audit_log (firm, module, action, entity_id, note, author, created_at) SELECT firm, ?, ?, id, ?, ?, ? FROM tasks WHERE id = ?')
          .run('Task', 'Task reopened (was failed by a date mix-up)', 'Failed before its due date because the date was saved as YYYY-MM-DD', 'system', ts, t.id);
      }
    }
  })();
}

const crossesTesting = (from, to) => isTestingCompany(from) || isTestingCompany(to);
export function taskFirmFor(firm, assignedToUserId) {
  const asked = String(firm || '').trim();
  const id = Number(assignedToUserId);
  if (!id) return { firm: asked };
  let person = null;
  try { person = Iam.listUsers().find((u) => Number(u.id) === id) || null; } catch { person = null; }
  const firms = (person?.firmAccess || []).filter(Boolean);
  if (!firms.length || firms.includes(asked) || isTestingCompany(asked)) return { firm: asked };
  if (firms.length === 1) {
    if (asked && asked !== '__combined__' && crossesTesting(asked, firms[0])) return { firm: asked };
    return { firm: firms[0], moved: !!asked && asked !== firms[0] };
  }
  if (asked === '__combined__') return { firm: asked };
  return { error: `${person?.name || 'This person'} works in ${firms.join(' and ')}. Pick one of those companies at the top first.` };
}

export function repairMisfiledTasks(d) {
  let users = [];
  try { users = Iam.listUsers(); } catch { return; }
  const onlyFirm = new Map(users.filter((u) => (u.firmAccess || []).length === 1).map((u) => [Number(u.id), u.firmAccess[0]]));
  if (!onlyFirm.size) return;
  const rows = d.prepare("SELECT id, firm, assigned_to_user_id FROM tasks WHERE status IN ('Assigned','Pending') AND assigned_to_user_id IS NOT NULL AND firm <> '__combined__'").all();
  const wrong = rows.filter((t) => onlyFirm.has(Number(t.assigned_to_user_id)) && onlyFirm.get(Number(t.assigned_to_user_id)) !== t.firm
    && !crossesTesting(t.firm, onlyFirm.get(Number(t.assigned_to_user_id))));
  if (!wrong.length) return;
  const ts = new Date().toISOString();
  d.transaction(() => {
    for (const t of wrong) {
      const to = onlyFirm.get(Number(t.assigned_to_user_id));
      d.prepare('UPDATE tasks SET firm = ?, updated_at = ? WHERE id = ?').run(to, ts, t.id);
      d.prepare('INSERT INTO task_audit_log (firm, module, action, entity_id, note, author, created_at) VALUES (?,?,?,?,?,?,?)')
        .run(to, 'Task', 'Task moved to the company of the person who does it', t.id, `Was under ${t.firm}`, 'system', ts);
    }
  })();
}

export function audit(entry) {
  db().prepare(`INSERT INTO task_audit_log (firm, module, action, entity_id, note, author, created_at) VALUES (?,?,?,?,?,?,?)`)
    .run(entry.firm || null, entry.module || 'Task', entry.action, entry.entityId || null, entry.note || null, entry.author || 'admin', now());
}
export function listAudit(limit = 300) { return db().prepare('SELECT * FROM task_audit_log ORDER BY created_at DESC LIMIT ?').all(limit); }

export const isVisitTask = (taskType) => /visit/i.test(String(taskType || ''));
export function visitProofFor(task) {
  if (!task) return null;
  const since = String(task.created_at || '').slice(0, 10).replace(/-/g, '');
  const shop = String(task.target_retailer_ledger_name || '').trim().toLowerCase();
  const visits = FieldForce.listVisits({ firm: task.firm }) || [];
  return visits.find((v) => String(v.visit_date || '') >= since && v.time_in
    && (!task.assigned_to_user_id || Number(v.user_id) === Number(task.assigned_to_user_id))
    && (!shop || String(v.retailer_ledger_name || '').trim().toLowerCase() === shop)) || null;
}
const refused = (error) => ({ ok: false, status: 400, error });
const noPerson = (v) => v === undefined || v === null || v === '' || Number(v) === 0;
const activePerson = (id) => Iam.listUsers().find((u) => Number(u.id) === Number(id) && u.active) || null;
/** Such a task closes from the books, so its shop must be in them. While the books are not open, the name is taken as it is. */
/** A shop that is not in the books yet can still be visited once its card is saved. Money can only be collected from a shop in the books. */
function shopInBooks(firm, shop, cardIsEnough) {
  if (cardIsEnough) { try { if (getProfile(firm, String(shop).trim())) return true; } catch { } }
  try { const whs = resolveWarehouses(firm); return !whs.length || whs.some((wh) => wh.ledgers.has(normName(String(shop).trim()))); } catch { return true; }
}
const PICK_PERSON = 'This person is not in your team list. Pick the person from the list.';
export function createTask(input) {
  if (!String(input.title || '').trim()) return refused('Write the task title.');
  if (!input.taskType) return refused('Pick the task type.');
  if (!TASK_TYPES.includes(input.taskType)) return refused('Pick the task type from the list.');
  if (!String(input.dueDate || '').trim()) return refused('Pick the due date.');
  if (!realYmd(input.dueDate)) return refused('This due date is not a real date. Pick it again.');
  if (!noPerson(input.assignedToUserId)) {
    const person = activePerson(input.assignedToUserId);
    if (!person) return refused(PICK_PERSON);
    input = { ...input, assignedToUserId: person.id, assignedToName: String(input.assignedToName || '').trim() || person.name };
  }
  const placed = taskFirmFor(input.firm, input.assignedToUserId);
  if (placed.error) return { ok: false, error: placed.error };
  if (!placed.firm) return refused('Pick the company this task is for.');
  input = { ...input, title: String(input.title).trim(), firm: placed.firm };
  if (isVisitTask(input?.taskType) && !String(input?.targetRetailerLedgerName || '').trim()) {
    return { ok: false, error: 'A visit task needs the shop to visit. Pick the shop.' };
  }
  if (input?.taskType === 'Collect payment' && !String(input?.targetRetailerLedgerName || '').trim()) {
    return { ok: false, error: 'Pick the shop to collect from.' };
  }
  if ((isVisitTask(input.taskType) || input.taskType === 'Collect payment') && !shopInBooks(input.firm, input.targetRetailerLedgerName, isVisitTask(input.taskType))) {
    return refused(`There is no shop "${String(input.targetRetailerLedgerName).trim().slice(0, 80)}" in the books of this company. Search the shop and pick it.`);
  }
  const ts = now();
  const r = db().prepare(`INSERT INTO tasks (title, task_type, firm, assigned_to_user_id, assigned_to_name, target_retailer_ledger_name,
    target_product_name, target_product_filter_type, frequency, due_date, status, notes, created_by, created_at, updated_at, points)
    VALUES (?,?,?,?,?,?,?,?,?,?,'Assigned',?,?,?,?,?)`)
    .run(input.title, input.taskType, input.firm, input.assignedToUserId || null, input.assignedToName || null,
      input.targetRetailerLedgerName || null, (input.targetBrand || input.targetProductName) || null,
      input.targetBrand || input.taskType === 'Push a brand' ? 'brand' : (input.targetProductFilterType || 'item'),
      input.frequency || 'Once', realYmd(input.dueDate), input.notes || null, input.createdBy || 'admin', ts, ts, pointsOf(input.points, input.taskType));
  const row = getTask(r.lastInsertRowid);
  audit({ firm: input.firm, action: `Task assigned: ${input.title}`, entityId: row.id, author: input.createdBy });
  if (input.assignedToUserId) {
    try { Iam.notify({ userId: input.assignedToUserId, firm: input.firm, title: row.points ? `New task: ${row.points} points` : 'New task assigned', message: input.title, module: 'Task', entityType: 'task', entityId: row.id, priority: 'Normal' }); } catch {  }
  }
  return placed.moved ? { ...row, movedTo: placed.firm } : row;
}
export function getTask(id) { return db().prepare('SELECT * FROM tasks WHERE id = ?').get(id) || null; }
export function listTasks({ firm, status, assignedToUserId, taskType } = {}) {
  let rows = db().prepare('SELECT * FROM tasks ORDER BY due_date ASC, created_at DESC').all();
  if (firm && firm !== '__combined__') rows = rows.filter((t) => t.firm === firm || t.firm === '__combined__');
  if (status) rows = rows.filter((t) => t.status === status);
  if (assignedToUserId) rows = rows.filter((t) => t.assigned_to_user_id === Number(assignedToUserId));
  if (taskType) rows = rows.filter((t) => t.task_type === taskType);
  return rows;
}
export function markManualStatus(id, { status, note, author, role, userId, byOffice } = {}) {
  const cur = getTask(id);
  if (!cur) return { ok: false, error: 'task not found' };
  if (!['Completed', 'Failed', 'Pending'].includes(status)) return { ok: false, error: 'invalid status' };
  // His own task always waits for someone else's check, also when he may give tasks to others.
  const own = !!userId && Number(cur.assigned_to_user_id) === Number(userId);
  const office = role === 'Admin' || role == null || (byOffice === true && !own);
  if (!office && cur.status === 'Completed' && cur.review_status !== 'Waiting') {
    return { ok: false, status: 409, error: 'This task is done and checked. Ask the office if it must change.' };
  }
  if (!office && userId && cur.assigned_to_user_id && Number(cur.assigned_to_user_id) !== Number(userId)) {
    return { ok: false, error: 'Only the person this task is given to can mark it.' };
  }
  // An older payment task without a shop can never close from the books: it is closed by hand.
  if (cur.task_type === 'Collect payment' && cur.target_retailer_ledger_name && role !== 'Admin') {
    return { ok: false, paymentTask: true, error: 'A payment task closes by itself when Tally shows the shop\'s payment. Save a note, or record the shop\'s promise, instead.' };
  }
  let proof = null;
  if (status === 'Completed' && isVisitTask(cur.task_type) && (role === 'Salesman' || role === 'Senior Salesman')) {
    proof = visitProofFor(cur);
    if (!proof) {
      const shop = cur.target_retailer_ledger_name;
      return { ok: false, error: shop
        ? `Visit ${shop} first: start a visit there on the Visits tab. Then tap Complete.`
        : 'Start a visit at the shop first on the Visits tab. Then tap Complete.' };
    }
  }
  const proofNote = proof ? `Visited ${proof.retailer_ledger_name} on ${String(proof.visit_date).slice(6, 8)}/${String(proof.visit_date).slice(4, 6)}/${String(proof.visit_date).slice(0, 4)}` : null;
  const waits = status === 'Completed' && !office && cur.points > 0;
  const review = status === 'Completed' ? (waits ? 'Waiting' : 'Accepted') : null;
  db().prepare('UPDATE tasks SET status = ?, progress_note = ?, completed_at = ?, updated_at = ?, review_status = ?, reviewed_by = ?, reviewed_at = ?, review_note = NULL WHERE id = ?')
    .run(status, [note, proofNote].filter(Boolean).join(' · ') || cur.progress_note, status === 'Completed' ? now() : null, now(), review,
      review === 'Accepted' && office ? (author || null) : null, review === 'Accepted' && office ? now() : null, id);
  audit({ firm: cur.firm, action: `Task ${status.toLowerCase()} (manual)${waits ? ', points wait for a check' : ''}`, entityId: id, note, author });
  if (status === 'Completed' && !waits) awardTaskPoints(getTask(id));
  if (status !== 'Completed') takeBackTaskPoints(cur, `Task marked ${status === 'Failed' ? 'not done' : 'open again'}`, author);
  if (waits) notifyReviewers(getTask(id), author);
  const task = getTask(id);
  return { ok: true, task, pointsAdded: status === 'Completed' && !waits ? task.points || 0 : 0, pointsWaiting: waits ? task.points || 0 : 0 };
}

function notifyReviewers(task, author) {
  const message = `${author || task.assigned_to_name || 'Salesman'}: ${task.title} · +${task.points} points wait for your check${task.progress_note ? ` · "${String(task.progress_note).slice(0, 120)}"` : ''}`;
  try { Iam.notify({ roleTarget: 'Admin', firm: task.firm, title: 'Task done: check it', message, module: 'Task', entityType: 'task', entityId: task.id, priority: 'Normal' }); } catch {  }
  try {
    const senior = Iam.listUsers().find((u) => Number(u.id) === Number(task.assigned_to_user_id))?.seniorSalesmanId;
    if (senior) Iam.notify({ userId: senior, firm: task.firm, title: 'Task done: check it', message, module: 'Task', entityType: 'task', entityId: task.id, priority: 'Normal' });
  } catch {  }
}

export function reviewTask(id, { decision, note, author, userId, role } = {}) {
  const cur = getTask(id);
  if (!cur) return { ok: false, error: 'task not found' };
  if (role !== 'Admin' && userId && Number(cur.assigned_to_user_id) === Number(userId)) return { ok: false, status: 403, error: 'Someone else must check your own task.' };
  if (cur.status !== 'Completed' || cur.review_status !== 'Waiting') return { ok: false, error: 'This task is not waiting for a check.' };
  const why = String(note || '').trim();
  if (decision === 'accept') {
    db().prepare("UPDATE tasks SET review_status = 'Accepted', reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ? WHERE id = ?").run(author || null, now(), why || null, now(), id);
    audit({ firm: cur.firm, action: `Task accepted: ${cur.title}`, entityId: id, note: why, author });
    awardTaskPoints(getTask(id));
    try { Iam.notify({ userId: cur.assigned_to_user_id, firm: cur.firm, title: `+${cur.points} points added`, message: `${cur.title} · checked by ${author || 'the office'}`, module: 'Task', entityType: 'task', entityId: id, priority: 'Normal' }); } catch {  }
    return { ok: true, task: getTask(id), pointsAdded: cur.points || 0 };
  }
  if (decision === 'send_back') {
    if (!why) return { ok: false, error: 'Write what is still missing, so he knows what to do.' };
    db().prepare("UPDATE tasks SET status = 'Assigned', completed_at = NULL, review_status = 'Sent back', reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ? WHERE id = ?").run(author || null, now(), why, now(), id);
    audit({ firm: cur.firm, action: `Task sent back: ${cur.title}`, entityId: id, note: why, author });
    try { Iam.notify({ userId: cur.assigned_to_user_id, firm: cur.firm, title: 'Task sent back', message: `${cur.title}: ${why}`, module: 'Task', entityType: 'task', entityId: id, priority: 'Normal' }); } catch {  }
    return { ok: true, task: getTask(id) };
  }
  return { ok: false, error: 'Accept it or send it back.' };
}

export function addProgressNote(id, { note, author } = {}) {
  const cur = getTask(id);
  if (!cur) return { ok: false, error: 'task not found' };
  const text = String(note || '').trim();
  if (!text) return { ok: false, error: 'Write the note first.' };
  const stamp = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'Asia/Kolkata' });
  const next = `${stamp}: ${text.slice(0, 500)}${cur.progress_note ? `\n${cur.progress_note}` : ''}`.slice(0, 2000);
  db().prepare('UPDATE tasks SET progress_note = ?, updated_at = ? WHERE id = ?').run(next, now(), id);
  audit({ firm: cur.firm, action: 'Task note added', entityId: id, note: text.slice(0, 500), author });
  return { ok: true, task: getTask(id) };
}

export function editTask(id, input = {}, author) {
  const cur = getTask(id);
  if (!cur) return { ok: false, error: 'task not found' };
  if (input.dueDate && !realYmd(input.dueDate)) return refused('This due date is not a real date. Pick it again.');
  if (input.taskType !== undefined && input.taskType !== cur.task_type) return refused('The task type cannot be changed. Make a new task.');
  const moved = input.assignedToUserId !== undefined && Number(input.assignedToUserId || 0) !== Number(cur.assigned_to_user_id || 0);
  const person = moved && !noPerson(input.assignedToUserId) ? activePerson(input.assignedToUserId) : null;
  if (moved && !noPerson(input.assignedToUserId) && !person) return refused(PICK_PERSON);
  if (person) input = { ...input, assignedToName: String(input.assignedToName || '').trim() || person.name };
  if (cur.status === 'Completed' && (moved || (input.points !== undefined && pointsOf(input.points, cur.task_type) !== cur.points))) {
    return refused('This task is done. Open it again first to change the person or the points.');
  }
  const next = {
    title: String(input.title ?? cur.title).trim() || cur.title,
    due_date: input.dueDate ? realYmd(input.dueDate) : cur.due_date,
    points: input.points === undefined ? cur.points : pointsOf(input.points, cur.task_type),
    notes: input.notes === undefined ? cur.notes : (String(input.notes).trim() || null),
    assigned_to_user_id: input.assignedToUserId === undefined ? cur.assigned_to_user_id : (Number(input.assignedToUserId) || null),
    assigned_to_name: input.assignedToUserId === undefined ? cur.assigned_to_name : (input.assignedToName || null),
  };
  const status = cur.status === 'Failed' && next.due_date >= todayYmd() && next.due_date !== cur.due_date ? 'Assigned' : cur.status;
  db().prepare('UPDATE tasks SET title=?, due_date=?, points=?, notes=?, assigned_to_user_id=?, assigned_to_name=?, status=?, updated_at=? WHERE id=?')
    .run(next.title, next.due_date, next.points, next.notes, next.assigned_to_user_id, next.assigned_to_name, status, now(), id);
  audit({ firm: cur.firm, action: `Task edited: ${next.title}`, entityId: id, note: JSON.stringify({ from: { due: cur.due_date, points: cur.points, to: cur.assigned_to_name }, to: { due: next.due_date, points: next.points, to: next.assigned_to_name } }), author });
  return { ok: true, task: getTask(id) };
}

export function deleteTask(id, author) {
  const cur = getTask(id);
  if (!cur) return { ok: false, error: 'task not found' };
  db().prepare('DELETE FROM tasks WHERE id = ?').run(id);
  takeBackTaskPoints(cur, 'Task deleted', author);
  audit({ firm: cur.firm, action: `Task deleted: ${cur.title}`, entityId: id, note: JSON.stringify(cur), author });
  return { ok: true };
}

function checkProductSignal(task) {
  const sinceDate = task.created_at.slice(0, 10).replace(/-/g, '');
  const whs = resolveWarehouses(task.firm);
  let owner = null;
  if (task.assigned_to_user_id) { try { owner = shopOwnerResolver(task.firm); } catch { owner = null; } }
  for (const wh of whs) {
    const shop = task.target_retailer_ledger_name ? todayNorm(wh, task.target_retailer_ledger_name) : '';
    for (const it of wh.items) {
      if (it.cls !== 'SALES' || it.date < sinceDate) continue;
      const byBrand = task.target_product_filter_type === 'brand';
      if (normName(byBrand ? it.rootStockGroup || '' : it.name) !== normName(task.target_product_name || '')) continue;
      if (shop && normName(it.party) !== shop) continue;
      if (task.assigned_to_name) {
        const salesman = wh.ledgerGroupOf(it.party)?.salesmen;
        const his = normName(salesman || '') === normName(task.assigned_to_name) || (owner && owner(it.party).includes(Number(task.assigned_to_user_id)));
        if (!his) continue;
      }
      return { done: true, evidence: `Real sale: ${it.qty} units${byBrand ? ` of ${it.name}` : ''} on ${it.date} to ${it.party}` };
    }
  }
  return { done: false };
}
function checkVisitSignal(task) {
  const sinceDate = task.created_at.slice(0, 10).replace(/-/g, '');
  const visits = FieldForce.listVisits({ firm: task.firm, retailer: task.target_retailer_ledger_name || undefined });
  const match = visits.find((v) => v.visit_date >= sinceDate && v.time_out
    && (!task.assigned_to_user_id || v.user_id === task.assigned_to_user_id));
  return match ? { done: true, evidence: `Visited ${match.retailer_ledger_name} on ${match.visit_date}` } : { done: false };
}
function checkShortageSignal(task) {
  const rows = DispatchStore.listShortageStatuses(task.firm);
  const match = rows.find((r) => r.assigned_to && normName(r.assigned_to) === normName(task.assigned_to_name || '')
    && ['Restocked', 'Recovered'].includes(r.recovery_status) && r.updated_at >= task.created_at);
  return match ? { done: true, evidence: `Shortage resolved: ${match.item_name} (${match.recovery_status})` } : { done: false };
}
function checkSchemeSignal(task) {
  const mine = isShop(task.firm, task.target_retailer_ledger_name);
  const items = SchemeStore.listSchemeItems({ salesman: task.assigned_to_name || undefined, status: 'Fully Verified' });
  const match = items.find((i) => i.updated_at >= task.created_at
    && (!task.target_retailer_ledger_name || mine(i.retailer_ledger_name)));
  return match ? { done: true, evidence: `Scheme item fully verified: ${match.item_name} @ ${match.retailer_ledger_name}` } : { done: false };
}
function checkPaymentSignal(task) {
  if (!task.target_retailer_ledger_name) return { done: false };
  const since = new Date(Date.parse(task.created_at) + 5.5 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, '');
  let paid;
  try { paid = paidSince(task.firm, task.target_retailer_ledger_name, since); } catch { return { done: false }; }
  if (!(paid.amount > 0)) return { done: false };
  const on = paid.firstDate ? ` (first on ${paid.firstDate.slice(6, 8)}-${paid.firstDate.slice(4, 6)}-${paid.firstDate.slice(0, 4)})` : '';
  return { done: true, evidence: `Tally shows ₹${paid.amount.toLocaleString('en-IN')} received from the shop since the task was made${on}` };
}

const SIGNAL_CHECKERS = {
  'Push specific Avatar product': checkProductSignal, 'Push Range Keeper product': checkProductSignal, 'Promote new launch': checkProductSignal,
  'Push a brand': checkProductSignal,
  'Visit inactive retailer': checkVisitSignal, 'Visit retailer': checkVisitSignal,
  'Follow up shortage': checkShortageSignal, 'Follow up scheme product': checkSchemeSignal, 'Collect payment': checkPaymentSignal,
};

export function refreshTaskProgress(id) {
  const task = getTask(id);
  if (!task || task.status === 'Completed' || task.status === 'Failed') return task;
  const checker = SIGNAL_CHECKERS[task.task_type];
  if (!checker) return task; 
  const result = checker(task);
  if (result.done) {
    db().prepare('UPDATE tasks SET status = ?, progress_note = ?, completed_at = ?, updated_at = ? WHERE id = ?')
      .run('Completed', result.evidence, now(), now(), id);
    audit({ firm: task.firm, action: `Task auto-completed: ${result.evidence}`, entityId: id, author: 'system' });
    awardTaskPoints(getTask(id));
  } else if (ymd(task.due_date) < todayYmd() && task.status !== 'Pending') {
    db().prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?').run('Failed', now(), id);
    audit({ firm: task.firm, action: 'Task auto-marked Failed (past due, no signal)', entityId: id, author: 'system' });
  }
  return getTask(id);
}
export function refreshAllOpenTasks(firm) {
  const open = listTasks({ firm }).filter((t) => t.status !== 'Completed' && t.status !== 'Failed');
  for (const t of open) refreshTaskProgress(t.id);
  return listTasks({ firm });
}

export function getOverview({ firm, only = (rows) => rows } = {}) {
  const tasks = only(refreshAllOpenTasks(firm));
  const bySalesman = new Map();
  for (const t of tasks) {
    const k = t.assigned_to_name || '(Unassigned)';
    let a = bySalesman.get(k);
    if (!a) { a = { salesman: k, assigned: 0, completed: 0, failed: 0, pending: 0 }; bySalesman.set(k, a); }
    a.assigned++;
    if (t.status === 'Completed') a.completed++;
    else if (t.status === 'Failed') a.failed++;
    else a.pending++;
  }
  const byProduct = new Map();
  for (const t of tasks.filter((t) => t.target_product_name)) {
    let p = byProduct.get(t.target_product_name);
    if (!p) { p = { product: t.target_product_name, assigned: 0, completed: 0 }; byProduct.set(t.target_product_name, p); }
    p.assigned++; if (t.status === 'Completed') p.completed++;
  }
  const byRetailer = new Map();
  for (const t of tasks.filter((t) => t.target_retailer_ledger_name)) {
    const shop = todayShop(t.firm, t.target_retailer_ledger_name);
    let r = byRetailer.get(shop);
    if (!r) { r = { retailer: shop, assigned: 0, completed: 0 }; byRetailer.set(shop, r); }
    r.assigned++; if (t.status === 'Completed') r.completed++;
  }
  return {
    cards: {
      totalAssigned: tasks.length,
      pending: tasks.filter((t) => t.status === 'Assigned' || t.status === 'Pending').length,
      completed: tasks.filter((t) => t.status === 'Completed').length,
      failed: tasks.filter((t) => t.status === 'Failed').length,
      overdue: tasks.filter((t) => t.status !== 'Completed' && t.status !== 'Failed' && ymd(t.due_date) < todayYmd()).length,
    },
    bySalesman: [...bySalesman.values()].sort((a, b) => b.assigned - a.assigned),
    productWise: [...byProduct.values()],
    retailerWise: [...byRetailer.values()],
  };
}
