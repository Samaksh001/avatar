// Runs Avatar in an installed copy. The setup program starts it like this:
//   node serve.mjs <own|demo> <data folder> <port> <phones: yes|no>
// It ends when the setup program says "stop", or when that program is gone.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [mode, data, port, phones] = process.argv.slice(2);
const home = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(home);
const leave = () => process.exit(0);
process.stdin.on('data', (text) => { if (String(text).includes('stop')) leave(); });
process.stdin.on('end', leave);
process.stdin.on('error', leave);

Object.assign(process.env, { NODE_ENV: 'production', PORT: port, AVATAR_LISTEN: phones === 'yes' ? '0.0.0.0' : '127.0.0.1' });

if (mode === 'demo') {
  const root = path.join(data, 'demo');
  // The made-up books take a moment to write. If that was cut short last time, start again.
  const ready = path.join(root, 'books-are-ready.txt');
  if (!fs.existsSync(ready)) fs.rmSync(root, { recursive: true, force: true });
  process.env.AVATAR_DEMO_ROOT = root;
  await import('../demo/start-demo.mjs');
  fs.writeFileSync(ready, 'yes');
} else {
  const { ownBooks } = await import('./own-books.mjs');
  ownBooks(data);
  const { needsPassword } = await import('./first-login.mjs');
  if (await needsPassword()) { console.error('No password has been chosen yet.'); process.exit(3); }
  await import('../server/index.mjs');
}
