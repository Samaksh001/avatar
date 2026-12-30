import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : ' -> ' + JSON.stringify(detail)); }
}

const storeSource = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), 'whatsappStore.mjs'), 'utf8');

console.log('\n--- 1. the guarantee is in the schema, not only in the code path ---');
check('wa_messages has a unique index on the provider message id',
  /CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_msg_provider ON wa_messages\(wa_message_id\)/.test(storeSource));
check('and it is partial, so many messages may legitimately have no id',
  /idx_wa_msg_provider[\s\S]{0,200}WHERE wa_message_id IS NOT NULL AND wa_message_id <> ''/.test(storeSource));
check('the insert does not throw on a duplicate, it does nothing',
  /ON CONFLICT\(wa_message_id\)[\s\S]{0,120}DO NOTHING/.test(storeSource));
check('and hands back the id of the message that already exists',
  /r\.changes === 0 && m\.waMessageId/.test(storeSource));

console.log('\n--- 2. what the constraint actually does ---');
{
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE wa_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      direction TEXT NOT NULL,
      body TEXT,
      wa_message_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX idx_wa_msg_provider ON wa_messages(wa_message_id)
      WHERE wa_message_id IS NOT NULL AND wa_message_id <> '';
  `);
  const insert = db.prepare(`INSERT INTO wa_messages (conversation_id, direction, body, wa_message_id, created_at)
    VALUES (?,?,?,?,?)
    ON CONFLICT(wa_message_id) WHERE wa_message_id IS NOT NULL AND wa_message_id <> '' DO NOTHING`);

  const WAMID = 'wamid.HBgMOTE5ODc2NTQzMjEwFQIAEhgU';
  const first = insert.run(1, 'inbound', '20 ind 12w', WAMID, new Date().toISOString());
  const second = insert.run(1, 'inbound', '20 ind 12w', WAMID, new Date().toISOString());

  check('the first delivery is stored', first.changes === 1);
  check('the redelivery stores nothing', second.changes === 0, second);
  check('one message, not two', db.prepare('SELECT COUNT(*) n FROM wa_messages').get().n === 1);

  const existing = db.prepare('SELECT id FROM wa_messages WHERE wa_message_id=?').get(WAMID);
  check('and the caller can still find the message it was handed', existing?.id === Number(first.lastInsertRowid));

  insert.run(1, 'outbound', 'queued, never sent', null, new Date().toISOString());
  insert.run(1, 'outbound', 'also never sent', null, new Date().toISOString());
  check('messages with no provider id are not constrained against each other',
    db.prepare('SELECT COUNT(*) n FROM wa_messages WHERE wa_message_id IS NULL').get().n === 2);

  insert.run(1, 'inbound', 'a second real message', `${WAMID}2`, new Date().toISOString());
  check('a genuinely new message is still stored', db.prepare('SELECT COUNT(*) n FROM wa_messages').get().n === 4);

  console.log('\n--- 3. finding a provider id no longer reads every message ---');
  const plan = db.prepare(`EXPLAIN QUERY PLAN SELECT * FROM wa_messages
    WHERE wa_message_id = ? AND wa_message_id IS NOT NULL AND wa_message_id <> ''`).all('x')
    .map((r) => r.detail).join(' | ');
  check('the duplicate check uses the index rather than scanning', /USING INDEX idx_wa_msg_provider/.test(plan), plan);

  db.close();
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(' | ')); process.exit(1); }
