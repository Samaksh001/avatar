import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveSettings } from '../config.mjs';
import { publicAppUrl } from './account-confirmation/publicPortal.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SETTINGS_FILE = path.join(__dirname, '..', 'settings.json');
const originalRaw = fs.existsSync(SETTINGS_FILE) ? fs.readFileSync(SETTINGS_FILE, 'utf-8') : null;
const originalEnv = process.env.AVATAR_PUBLIC_APP_URL;

try {
  console.log('\npublicAppUrl: settings.json value is used, and validated the same way the env var was');
  delete process.env.AVATAR_PUBLIC_APP_URL;

  saveSettings({ publicAppUrl: 'https://real-tunnel.example.com/' });
  check('a valid https:// value from settings is accepted and trailing slash stripped', publicAppUrl() === 'https://real-tunnel.example.com', publicAppUrl());

  saveSettings({ publicAppUrl: 'http://localhost:5174' });
  check('a localhost value from settings is rejected (same rule as before)', publicAppUrl() === null, publicAppUrl());

  saveSettings({ publicAppUrl: '' });
  check('an empty settings value with no env var falls through to null', publicAppUrl() === null, publicAppUrl());

  console.log('\npublicAppUrl: env var still works as a fallback when settings has nothing');
  process.env.AVATAR_PUBLIC_APP_URL = 'https://env-fallback.example.com';
  check('env var is used when settings.publicAppUrl is empty', publicAppUrl() === 'https://env-fallback.example.com', publicAppUrl());

  saveSettings({ publicAppUrl: 'https://settings-wins.example.com' });
  check('settings.json takes precedence over the env var when both are set', publicAppUrl() === 'https://settings-wins.example.com', publicAppUrl());
} catch (e) {
  fails.push('unexpected throw'); console.log('  FAIL unexpected throw', e);
} finally {
  if (originalEnv === undefined) delete process.env.AVATAR_PUBLIC_APP_URL; else process.env.AVATAR_PUBLIC_APP_URL = originalEnv;
  if (originalRaw === null) { try { fs.unlinkSync(SETTINGS_FILE); } catch {} } else { fs.writeFileSync(SETTINGS_FILE, originalRaw); }
  const restored = fs.existsSync(SETTINGS_FILE) ? fs.readFileSync(SETTINGS_FILE, 'utf-8') : null;
  check('cleanup: settings.json restored to its exact original content', restored === originalRaw, { restored, originalRaw });
}

console.log(`\npublicAppUrlSettings: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
