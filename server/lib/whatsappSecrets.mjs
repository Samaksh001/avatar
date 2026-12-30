import fs from 'fs';
import path from 'path';
import { DATA_ROOT } from '../appPaths.mjs';
import { isLocked, lock, unlock } from './secretBox.mjs';

// Keys typed in the app are saved in the secrets folder. An older file in the data folder is still read until then.
export const DEFAULT_SECRETS_PATH = path.join(DATA_ROOT, 'secrets', 'whatsapp.json');
const OLD_SECRETS_PATH = path.join(DATA_ROOT, 'whatsapp-secrets.json');
const CONFIG_ERROR = 'The saved WhatsApp keys cannot be read. Save them again in WhatsApp Connect, Settings.';
const LOCKED = ['accessToken', 'appSecret', 'verifyToken'];
function defaultPath(env = process.env) {
  if (env.AVATAR_WHATSAPP_SECRETS_FILE) return env.AVATAR_WHATSAPP_SECRETS_FILE;
  return !fs.existsSync(DEFAULT_SECRETS_PATH) && fs.existsSync(OLD_SECRETS_PATH) ? OLD_SECRETS_PATH : DEFAULT_SECRETS_PATH;
}
const DEFAULT_GRAPH_BASE = 'https://graph.facebook.com/v25.0';

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function first(...values) {
  for (const value of values) {
    const cleaned = text(value);
    if (cleaned) return cleaned;
  }
  return '';
}

export function resolveSecrets(fileConfig = {}, env = process.env) {
  const cfg = fileConfig && typeof fileConfig === 'object' ? fileConfig : {};
  const providerMode = first(env.WHATSAPP_PROVIDER, cfg.providerMode, 'off').toLowerCase();
  return {
    providerMode: providerMode === 'cloud' ? 'cloud' : 'off',
    phoneNumberId: first(env.WHATSAPP_PHONE_ID, cfg.phoneNumberId),
    accessToken: first(env.WHATSAPP_TOKEN, cfg.accessToken),
    verifyToken: first(env.WHATSAPP_VERIFY_TOKEN, cfg.verifyToken),
    appSecret: first(env.WHATSAPP_APP_SECRET, cfg.appSecret),
    businessId: first(env.WHATSAPP_BUSINESS_ID, cfg.businessId),
    wabaId: first(env.WHATSAPP_WABA_ID, cfg.wabaId),
    appId: first(env.WHATSAPP_APP_ID, cfg.appId),
    publicWebhookUrl: first(env.WHATSAPP_PUBLIC_WEBHOOK_URL, cfg.publicWebhookUrl).replace(/\/+$/, ''),
    graphBase: first(env.WHATSAPP_GRAPH_BASE, cfg.graphBase, DEFAULT_GRAPH_BASE).replace(/\/+$/, ''),
  };
}

export function readSecretsFile(filePath = defaultPath()) {
  if (!fs.existsSync(filePath)) return {};
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') {
    throw new Error('WhatsApp secret file must contain one JSON object');
  }
  for (const key of LOCKED) {
    if (!isLocked(parsed[key])) continue;
    parsed[key] = unlock(parsed[key]);
    if (!parsed[key]) throw new Error('locked with another key');
  }
  return parsed;
}
function writeSecretsFile(filePath, config) {
  const out = { ...config };
  for (const key of LOCKED) if (out[key]) out[key] = lock(out[key]);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(`${filePath}.tmp`, `${JSON.stringify(out, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(`${filePath}.tmp`, filePath);
}

export function loadSecrets({ filePath, env = process.env } = {}) {
  const resolvedPath = filePath || defaultPath(env);
  try {
    // After "remove the keys" the file stays, but holds no key.
    const file = readSecretsFile(resolvedPath);
    return { ...resolveSecrets(file, env), configError: '', secretsFilePresent: LOCKED.some((key) => !!text(file[key])) };
  } catch {
    // Never pass the reader's own message on: it can hold a piece of a token.
    return {
      ...resolveSecrets({}, env),
      configError: CONFIG_ERROR,
      secretsFilePresent: fs.existsSync(resolvedPath),
    };
  }
}

export function safeStatus(secrets = loadSecrets()) {
  const configured = secrets.providerMode === 'cloud' && !!secrets.phoneNumberId && !!secrets.accessToken;
  return {
    mode: secrets.providerMode,
    configured,
    phoneNumberId: secrets.phoneNumberId ? `****${secrets.phoneNumberId.slice(-4)}` : '',
    hasAccessToken: !!secrets.accessToken,
    hasVerifyToken: !!secrets.verifyToken,
    hasAppSecret: !!secrets.appSecret,
    hasBusinessId: !!secrets.businessId,
    hasWabaId: !!secrets.wabaId,
    hasAppId: !!secrets.appId,
    publicWebhookUrl: secrets.publicWebhookUrl,
    secretsFilePresent: !!secrets.secretsFilePresent,
    configError: secrets.configError || '',
  };
}

export function saveMetaMetadata(metadata = {}, filePath = defaultPath()) {
  const allowed = ['businessId', 'wabaId', 'appId', 'graphBase'];
  const current = readSecretsFile(filePath);
  const next = { ...current };
  const changed = [];
  for (const key of allowed) {
    const value = text(metadata[key]);
    if (value && text(next[key]) !== value) {
      next[key] = value;
      changed.push(key);
    }
  }
  if (!changed.length) return { ok: true, saved: [], changed: false };
  writeSecretsFile(filePath, next);
  return { ok: true, saved: changed, changed: true };
}

const FIELDS = {
  phoneNumberId: [/^\d{8,20}$/, 'The Phone number ID is a long number, without spaces.'],
  wabaId: [/^\d{8,20}$/, 'The WhatsApp Business account ID is a long number, without spaces.'],
  appId: [/^\d{8,20}$/, 'The App ID is a long number, without spaces.'],
  accessToken: [/^[A-Za-z0-9_-]{40,800}$/, 'The access token looks wrong. Copy all of it, without spaces.'],
  appSecret: [/^[0-9a-f]{32}$/i, 'The app secret has 32 letters and numbers.'],
  verifyToken: [/^[A-Za-z0-9._-]{8,120}$/, 'The verify token needs 8 or more letters and numbers, without spaces.'],
};
const NAMES = { phoneNumberId: 'the Phone number ID', wabaId: 'the WhatsApp Business account ID', appId: 'the App ID', accessToken: 'the access token', appSecret: 'the app secret', verifyToken: 'the verify token' };
const ENV_NAMES = ['WHATSAPP_PROVIDER', 'WHATSAPP_PHONE_ID', 'WHATSAPP_TOKEN', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET', 'WHATSAPP_WABA_ID', 'WHATSAPP_APP_ID'];

/** What the key form may show: the three ids and which secrets are saved. Never a token or a secret. */
export function keyForm(secrets = loadSecrets()) {
  return {
    on: secrets.providerMode === 'cloud',
    phoneNumberId: secrets.phoneNumberId, wabaId: secrets.wabaId, appId: secrets.appId,
    saved: { accessToken: !!secrets.accessToken, appSecret: !!secrets.appSecret, verifyToken: !!secrets.verifyToken },
    configError: secrets.configError || '',
    fromServer: ENV_NAMES.some((n) => text(process.env[n])),
  };
}
/** Saves the keys typed in the app. An empty box keeps the saved value. { remove: true } takes all keys away. */
export function saveKeys(input = {}, filePath = process.env.AVATAR_WHATSAPP_SECRETS_FILE || DEFAULT_SECRETS_PATH) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  if (body.remove === true) {
    writeSecretsFile(filePath, { providerMode: 'off' });
    return { ok: true, changed: ['removed'] };
  }
  let current = {};
  try { current = readSecretsFile(); } catch { current = {}; }
  const next = { ...current };
  const changed = [];
  for (const [key, [rule, problem]] of Object.entries(FIELDS)) {
    if (body[key] !== undefined && typeof body[key] !== 'string') return { ok: false, status: 400, field: key, error: problem };
    const value = text(body[key]);
    if (!value) continue;
    if (!rule.test(value)) return { ok: false, status: 400, field: key, error: problem };
    if (value !== text(current[key])) { next[key] = value; changed.push(key); }
  }
  const missing = Object.keys(FIELDS).filter((key) => !text(next[key]));
  if (missing.length) return { ok: false, status: 400, field: missing[0], error: `Fill in ${missing.map((key) => NAMES[key]).join(', ')}.` };
  next.providerMode = 'cloud';
  writeSecretsFile(filePath, next);
  return { ok: true, changed };
}
