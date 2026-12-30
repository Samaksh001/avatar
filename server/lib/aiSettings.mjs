import {openMetaDb, ensureSchemaOnce} from './metaDbRuntime.mjs';
import { checkSettings } from './settingsCheck.mjs';

function ensureSchema(db) {
  db.exec('CREATE TABLE IF NOT EXISTS system_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT);');
}
let _db = null;
function db() { if (!_db) _db = openMetaDb(); ensureSchemaOnce(_db, ensureSchema); return _db; }
function get(key, fb = null) {
  try { const r = db().prepare('SELECT value FROM system_settings WHERE key = ?').get(key); return r ? r.value : fb; }
  catch { return fb; }
}
function set(key, value) {
  db().prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at')
    .run(key, value == null ? null : String(value), new Date().toISOString());
}

export const AI_DEFAULTS = {
  enabled: true, 
  url: process.env.OLLAMA_URL || 'http://127.0.0.1:11434',
  model: process.env.OLLAMA_MODEL || 'qwen2.5:14b-instruct',
  timeoutMs: Number(process.env.OLLAMA_TIMEOUT_MS || 35000),
  temperature: 0,
};

export function getAiSettings() {
  const en = get('ai.enabled');
  const tmp = get('ai.temperature');
  return {
    enabled: en == null ? AI_DEFAULTS.enabled : (en === '1' || en === 'true'),
    url: get('ai.url') || AI_DEFAULTS.url,
    model: get('ai.model') || AI_DEFAULTS.model,
    timeoutMs: Number(get('ai.timeoutMs')) || AI_DEFAULTS.timeoutMs,
    temperature: tmp == null ? AI_DEFAULTS.temperature : (Number(tmp) || 0),
  };
}

const RULES = {
  enabled: { label: 'Use the local model', type: 'flag' },
  url: { label: 'The Ollama server URL', type: 'url', blank: false },
  model: { label: 'The model name', type: 'text', max: 120, blank: false },
  timeoutMs: { label: 'The timeout', type: 'int', min: 2000, max: 120000 },
  temperature: { label: 'The temperature', type: 'number', min: 0, max: 1 },
};
export function setAiSettings(input = {}) {
  const patch = checkSettings(input, RULES);
  if (patch.enabled !== undefined) set('ai.enabled', patch.enabled ? '1' : '0');
  if (patch.url !== undefined) set('ai.url', String(patch.url).trim());
  if (patch.model !== undefined) set('ai.model', String(patch.model).trim());
  if (patch.timeoutMs !== undefined) set('ai.timeoutMs', String(patch.timeoutMs));
  if (patch.temperature !== undefined) {
    const t = Number(patch.temperature);
    set('ai.temperature', String(Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0));
  }
  return getAiSettings();
}
