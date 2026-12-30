import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-notification-scope-test-'));
process.env.AVATAR_DATA_ROOT = tmpRoot;
const { openMetaDb } = await import('./metaDb.mjs');
const Iam = await import('./iamDirectory.mjs');
const { notificationsMuted } = await import('./notificationScope.mjs');

let pass = 0; const fails = [];
const check = (name, cond) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } };

console.log('\nWhich companies are muted');
for (const firm of ['Alpha Electricals Testing', 'Beta Pipes Testing', 'alpha-electricals-testing', 'Alpha Electricals 15', 'alpha-electricals-15', 'TestFirm', 'Test Firm 2']) {
  check(`${firm}: muted`, notificationsMuted(firm) === true);
}
for (const firm of ['Alpha Electricals From 15-Sep', 'Beta Pipes', 'Avatar Lighting 2027', 'Latest Lights', 'Contest Traders', '', null]) {
  check(`${firm || '(no company)'}: notifies`, notificationsMuted(firm) === false);
}

console.log('\nIam.notify and the bell');
const USER = 7;
const count = () => openMetaDb().prepare('SELECT count(*) n FROM notifications').get().n;
Iam.listNotifications(USER, 'Admin'); 
const bellBefore = Iam.listNotifications(USER, 'Admin').length;
const before = count();
Iam.notify({ userId: USER, firm: 'Alpha Electricals Testing', title: 'Daily digest', module: 'AI Command Centre' });
Iam.notify({ userId: USER, firm: 'Alpha Electricals 15', title: 'Daily digest', module: 'AI Command Centre' });
check('a Testing copy and the old books add nothing', count() === before);
Iam.notify({ userId: USER, firm: 'Alpha Electricals From 15-Sep', title: 'Bill ready', module: 'Dispatch' });
Iam.notify({ userId: USER, firm: 'Beta Pipes', title: 'Bill ready', module: 'Dispatch' });
Iam.notify({ userId: USER, firm: 'Avatar Lighting 2027', title: 'New task', module: 'Task' });
Iam.notify({ userId: USER, firm: null, title: 'WhatsApp link check', module: 'WhatsApp' });
check('the real companies, a new company and company-less notices all arrive', count() === before + 4);
openMetaDb().prepare("INSERT INTO notifications (user_id, firm, title, message, status, created_at) VALUES (?, 'Beta Pipes Testing', 'Old digest', '', 'Unread', ?)").run(USER, new Date().toISOString());
openMetaDb().prepare("INSERT INTO notifications (role_target, firm, title, message, status, created_at) VALUES ('Admin', 'TestFirm', 'Bill held for payment risk', 'JUL/4 · Retailer E: Overdue bills', 'Unread', ?)").run(new Date().toISOString());
const bell = Iam.listNotifications(USER, 'Admin');
check('the bell hides a Testing notification made before the rule', !bell.some((n) => /Testing/.test(n.firm || '')));
check('the bell hides an old TestFirm alert sent to the whole role', !bell.some((n) => n.firm === 'TestFirm'));
check('the bell still shows the four real ones', bell.length === bellBefore + 4);

console.log(`\nnotificationScope: ${pass} passed, ${fails.length} failed`);
try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {  }
if (fails.length) process.exit(1);
