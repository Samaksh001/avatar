import fs from 'fs';
import { SETTINGS_FILE } from './appPaths.mjs';
import { checkSettings } from './lib/settingsCheck.mjs';

export const DEFAULT_DATA_PATH = './data/companies';

const READ_AGAIN_MS = 1000;
let keep = false;
let kept = null; 
export function keepSettingsBriefly(on) { keep = !!on; kept = null; }
const copyOf = (value) => {
  if (Array.isArray(value)) return value.map(copyOf);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const k in value) { const v = value[k]; out[k] = v && typeof v === 'object' ? copyOf(v) : v; }
  return out;
};
export function loadSettings() {
  if (!keep) return readSettings();
  const now = performance.now();
  if (!kept || now - kept.at >= READ_AGAIN_MS) kept = { at: now, settings: readSettings() };
  return copyOf(kept.settings);
}
function readSettings() {
  try {
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf-8');
    const s = JSON.parse(raw);
    if (!s.dataPath) s.dataPath = DEFAULT_DATA_PATH;
    return s;
  } catch {
    return { dataPath: DEFAULT_DATA_PATH };
  }
}

const RULES = {
  publicAppUrl: { label: 'The public address', type: 'url' },
  orderPageBaseUrl: { label: 'The order page address', type: 'url' },
  googleReviewUrl: { label: 'The Google review address', type: 'url' },
  retailerOrderWhatsApp: { label: 'The WhatsApp order number', type: 'phone' },
  nativePhoneApiEnabled: { label: 'Phone apps', type: 'flag' },
  nativeCloudEnabled: { label: 'Cloud for phone apps', type: 'flag' },
  offlineBundleEnabled: { label: 'Offline copy', type: 'flag' },
};
export function saveSettings(patch) {
  const current = readSettings();
  const next = { ...current, ...checkSettings(patch, RULES, { keepOthers: true }) };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
  kept = null;
  return next;
}

export const PORT = Number(process.env.PORT) || 5174;
