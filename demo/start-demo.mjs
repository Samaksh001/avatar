// Starts Avatar on the made-up books only: no Tally, no WhatsApp, no outside AI.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const home = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(process.env.AVATAR_DEMO_ROOT || path.join(home, 'data', 'demo'));
process.chdir(home);
fs.mkdirSync(root, { recursive: true });
const secrets = path.join(root, 'no-secrets.json');
fs.writeFileSync(secrets, '{}');
Object.assign(process.env, {
  AVATAR_DATA_ROOT: root,
  AVATAR_SYNC_DATA: path.join(root, 'companies'),
  AVATAR_DATA_PATH: path.join(root, 'companies'),
  AVATAR_WHATSAPP_SECRETS_FILE: secrets,
  AVATAR_SYNC_BRIDGE_URL: 'http://127.0.0.1:9',
  CODEX_HOME: path.join(root, 'none'),
  OLLAMA_URL: 'http://127.0.0.1:9',
  AVATAR_UNDER_TEST: '1',
  AVATAR_ORDER_AI_CLAUDE_BIN: path.join(root, 'none'),
  AVATAR_ORDER_AI_CODEX_BIN: path.join(root, 'none'),
  PORT: process.env.PORT || '5290',
  AVATAR_LOYALTY_PORT: process.env.AVATAR_LOYALTY_PORT || '5291',
});
if (!fs.existsSync(path.join(root, 'companies'))) spawnSync(process.execPath, ['demo/make-demo.mjs'], { stdio: 'inherit' });

// Loyalty is a second program: it starts before the lock closes, and gets the same lock itself.
if (process.env.AVATAR_LOYALTY !== 'off') {
  spawnSync(process.execPath, ['demo/make-loyalty.mjs'], { stdio: 'inherit' });
  (await import('../server/lib/loyaltyRunner.mjs')).startLoyalty({ demo: true });
}

await import('./lock.mjs');
await import('../server/index.mjs');
