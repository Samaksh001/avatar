import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { ALL_TEST_USERS } from './testUsersData.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { hash, salt };
}

export function provisionE2EDataRoot() {
  const raw = execFileSync(process.execPath, [resolve(root, 'scripts', 'create-test-data-root.mjs')], { cwd: root, encoding: 'utf8' });
  const jsonStart = raw.indexOf('{');
  const jsonEnd = raw.indexOf('}\n', jsonStart) + 1;
  const provision = JSON.parse(raw.slice(jsonStart, jsonEnd));
  if (provision.integrity !== 'ok') throw new Error(`Test data root integrity check failed: ${provision.integrity}`);

  const dbPath = resolve(provision.testRoot, 'avatar_meta.db');
  const db = new Database(dbPath);
  try {
    const at = new Date().toISOString();
    const insertUser = db.prepare(`INSERT INTO users (name, email, mobile, username, password_hash, password_salt, role, active, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,1,?,?)`);
    const insertFirm = db.prepare('INSERT OR IGNORE INTO user_firm_access (user_id, firm) VALUES (?,?)');
    const tx = db.transaction(() => {
      for (const user of ALL_TEST_USERS) {
        const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(user.username);
        if (existing) throw new Error(`Unexpected pre-existing username "${user.username}" in a fresh clone -- refusing to overwrite.`);
        const { hash, salt } = hashPassword(user.password);
        const info = insertUser.run(user.name, `${user.username}@e2e.avatar.test`, '', user.username, hash, salt, user.role, at, at);
        for (const firm of user.firmAccess) insertFirm.run(info.lastInsertRowid, firm);
      }
    });
    tx();
  } finally {
    db.close();
  }

  return { testRoot: provision.testRoot };
}
