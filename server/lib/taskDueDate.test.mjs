import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-task-date-test-'));
process.env.AVATAR_DATA_ROOT = tmpRoot;
const { openMetaDb } = await import('./metaDb.mjs');

let pass = 0; const fails = [];
const check = (name, cond) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } };
const india = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const today = india(); const tomorrow = india(1); const lastWeek = india(-7);

const d = openMetaDb();
d.exec(`CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, task_type TEXT NOT NULL, firm TEXT NOT NULL, assigned_to_user_id INTEGER, assigned_to_name TEXT, target_retailer_ledger_name TEXT, target_product_name TEXT, target_product_filter_type TEXT DEFAULT 'item', frequency TEXT NOT NULL DEFAULT 'Once', due_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Assigned', progress_note TEXT, completed_at TEXT, failed_reason TEXT, notes TEXT, created_by TEXT DEFAULT 'admin', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS task_audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, firm TEXT, module TEXT NOT NULL DEFAULT 'Task', action TEXT NOT NULL, entity_id INTEGER, note TEXT, author TEXT DEFAULT 'admin', created_at TEXT NOT NULL);`);
const ts = new Date().toISOString();
const add = (title, due, status) => d.prepare("INSERT INTO tasks (title, task_type, firm, due_date, status, created_at, updated_at) VALUES (?, 'Visit retailer', 'F', ?, ?, ?, ?)").run(title, due, status, ts, ts).lastInsertRowid;
const auditRow = (id, action, at) => d.prepare("INSERT INTO task_audit_log (firm, action, entity_id, author, created_at) VALUES ('F', ?, ?, 'system', ?)").run(action, id, at);
const bugged = add('failed on its day', today, 'Failed'); auditRow(bugged, 'Task auto-marked Failed (past due, no signal)', ts);
const late = add('really late', lastWeek, 'Failed'); auditRow(late, 'Task auto-marked Failed (past due, no signal)', ts);
const byHand = add('failed by a person', tomorrow, 'Failed'); auditRow(byHand, 'Task failed (manual)', ts);

const Tasks = await import('./taskEngine.mjs');
const byId = (id) => Tasks.getTask(Number(id));
Tasks.listTasks({});

console.log('\nThe one-time repair');
check('a task failed on its own due day goes back to Assigned', byId(bugged).status === 'Assigned' && byId(bugged).due_date === today.replace(/-/g, ''));
check('a task failed a week after its due date stays Failed', byId(late).status === 'Failed' && byId(late).due_date === lastWeek.replace(/-/g, ''));
check('a task failed by a person stays Failed', byId(byHand).status === 'Failed');

console.log('\nNew tasks');
const t1 = Tasks.createTask({ title: 'due today, dashes', taskType: 'Visit retailer', firm: 'F', dueDate: today, targetRetailerLedgerName: 'Nobody' });
check('a date written with dashes is saved as YYYYMMDD', t1.due_date === today.replace(/-/g, ''));
check('a task due today is not failed when checked', Tasks.refreshTaskProgress(t1.id).status !== 'Failed');
const t2 = Tasks.createTask({ title: 'due last week', taskType: 'Visit retailer', firm: 'F', dueDate: lastWeek.replace(/-/g, ''), targetRetailerLedgerName: 'Nobody' });
check('a task past its due date with nothing done is failed', Tasks.refreshTaskProgress(t2.id).status === 'Failed');

try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {  }
console.log(`\ntaskDueDate: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
process.exit(0);
