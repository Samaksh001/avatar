// The first password of the company's own copy.
//   node first-login.mjs check <data folder>   prints "needed" or "done"
//   node first-login.mjs set <data folder>     reads the new password from the input, prints "done" or what is wrong with it
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NOT_CHOSEN = 'not-chosen-'; // marks a password nobody knows, until the owner chooses one

/** True until the owner has chosen a password. The one every new copy starts with is replaced at once by one nobody knows. */
export async function needsPassword() {
  const { Iam, admin } = await open();
  if (!admin) return false;
  if (Iam.usesFirstPassword(admin.id)) {
    const { hash, salt } = Iam.hashPassword(crypto.randomBytes(32).toString('hex'), NOT_CHOSEN + crypto.randomBytes(16).toString('hex'));
    Iam.db().prepare("UPDATE users SET password_hash = ?, password_salt = ?, password_algo = 'scrypt' WHERE id = ?").run(hash, salt, admin.id);
  }
  return Iam.db().prepare('SELECT password_salt FROM users WHERE id = ?').get(admin.id).password_salt.startsWith(NOT_CHOSEN);
}
async function open() {
  await import('../server/lib/metaDb.mjs');
  const Iam = await import('../server/lib/iamStore.mjs');
  return { Iam, admin: Iam.listUsers().find((u) => u.username === 'admin' && u.role === 'Admin') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , what, data] = process.argv;
  const { ownBooks } = await import('./own-books.mjs');
  ownBooks(data);
  const needed = await needsPassword();
  if (what === 'check') console.log(needed ? 'needed' : 'done');
  else if (!needed) console.log('done');
  else {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const password = Buffer.concat(chunks).toString('utf8');
    const { weakPasswordError } = await import('../server/lib/passwordRules.mjs');
    const { Iam, admin } = await open();
    const wrong = weakPasswordError(password, { username: admin.username });
    const saved = wrong ? { ok: false, error: wrong } : Iam.updateUser(admin.id, { password, author: 'Setup' });
    console.log(saved.ok ? 'done' : saved.error);
  }
  process.exit(0);
}
