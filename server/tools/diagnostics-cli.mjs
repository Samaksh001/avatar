import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DATA_ROOT, SETTINGS_FILE } from '../appPaths.mjs';
import { META_DB } from '../lib/metaDb.mjs';
import { checkDatabaseIntegrity, checkJsonFile, checkWritePermission } from '../lib/dbHealthCheck.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INSTALL_ROOT = path.resolve(__dirname, '..', '..', '..');

const REDACT_KEYS = /password|otp|token|secret|cookie|apikey|api_key|accesstoken/i;
function redact(obj) {
  if (Array.isArray(obj)) return obj.map(redact);
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) out[k] = REDACT_KEYS.test(k) ? '[REDACTED]' : redact(v);
    return out;
  }
  return obj;
}

function safeJsonRead(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf-8')); } catch { return null; }
}

async function buildHealthSnapshot() {
  const manifest = safeJsonRead(path.join(INSTALL_ROOT, 'build-manifest.json'));
  const dbCheck = checkDatabaseIntegrity(META_DB);
  const settingsCheck = checkJsonFile(SETTINGS_FILE);
  const dataWritable = checkWritePermission(DATA_ROOT);

  let biHealth = { reachable: false };
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 3000);
    const res = await fetch('http://127.0.0.1:5174/', { signal: ctrl.signal });
    clearTimeout(t);
    biHealth = { reachable: res.status < 500, status: res.status };
  } catch (e) { biHealth = { reachable: false, error: String(e.message || e) }; }

  return {
    checkedAt: new Date().toISOString(),
    versions: {
      productVersion: manifest?.version || null,
      bridgePackaged: manifest?.bridgePackaged || false,
      bridgeVersion: manifest?.bridgeVersion || null,
      bridgeElectronVersion: manifest?.bridgeElectronVersion || null,
      nodeVersion: process.version,
      platform: `${process.platform} ${process.arch}`,
    },
    paths: { installRoot: INSTALL_ROOT, dataRoot: DATA_ROOT, dbPath: META_DB, settingsPath: SETTINGS_FILE },
    database: dbCheck,
    settingsJson: settingsCheck,
    dataFolderWritable: dataWritable,
    biHealth,
  };
}

async function main() {
  const cmd = process.argv[2] || 'health';
  if (cmd === 'health') {
    const snapshot = await buildHealthSnapshot();
    console.log(JSON.stringify(snapshot, null, 2));
    process.exit(snapshot.database.ok && snapshot.settingsJson.ok && snapshot.dataFolderWritable.ok ? 0 : 1);
  } else if (cmd === 'export') {
    const snapshot = await buildHealthSnapshot();
    console.log(JSON.stringify(redact(snapshot), null, 2));
    process.exit(0);
  } else {
    console.error(`Unknown command: ${cmd}. Use "health" or "export".`);
    process.exit(2);
  }
}

main();
