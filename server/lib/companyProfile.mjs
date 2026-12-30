import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import * as Core from './companyProfileCore.mjs';

export * from './companyProfileCore.mjs';
export const PROFILE_FILE = path.join(DATA_ROOT, 'company-profile.json');

export function loadProfile() {
  let saved = null;
  try { saved = JSON.parse(fs.readFileSync(PROFILE_FILE, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') console.warn('[company] company-profile.json cannot be read, using the standard settings:', e.message); }
  // An older version saved any logo and email. One such value must not switch off all the other settings.
  if (saved) { let r = Core.useProfile(saved); if (!r.ok) r = Core.useProfile({ ...saved, app: { ...saved.app, logo: '' }, company: { ...saved.company, email: '' } }); if (!r.ok) console.warn('[company] company-profile.json has a wrong value, using the standard settings:', r.error); }
  return Core.profile();
}

const CHANGED_MEANWHILE = 'Someone else changed this while you had it open. Your change is not saved. Press Undo changes to see the new values, then make your change again.';
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const WHOLE = ['firms', 'voucherClasses', 'modulesOff', 'words', 'roleNames'];

/**
 * Saves only the parts given. Returns { ok, profile, changed } or { ok: false, error }.
 * `was` holds the values the person saw for the same parts. If one of them is different by now, nothing is saved.
 */
export function saveProfile(patch, was = null, shown = Core.profile()) {
  const before = Core.profile();
  if (was && typeof was === 'object') for (const [part, old] of Object.entries(was)) {
    const now = shown[part];
    if (now === undefined) continue;
    const ok = WHOLE.includes(part) || !old || typeof old !== 'object' ? same(old, now) : Object.entries(old).every(([f, v]) => same(v, now[f]));
    if (!ok) return { ok: false, status: 409, changedMeanwhile: true, error: CHANGED_MEANWHILE };
  }
  const r = Core.cleanProfile(patch, before);
  if (!r.ok) return r;
  if (patch?.firms && Core.sameShortNames(r.profile) && !Core.sameShortNames(before)) { const error = 'Two companies have the same short name.'; return { ok: false, error, errors: [error] }; }
  const changed = Object.keys(r.profile).filter((k) => JSON.stringify(r.profile[k]) !== JSON.stringify(before[k]));
  if (!changed.length) return { ok: true, profile: before, changed };
  fs.mkdirSync(path.dirname(PROFILE_FILE), { recursive: true });
  const tmp = `${PROFILE_FILE}.new`;
  fs.writeFileSync(tmp, JSON.stringify(r.profile, null, 2));
  fs.renameSync(tmp, PROFILE_FILE);
  Core.useProfile(r.profile);
  return { ok: true, profile: Core.profile(), changed };
}

loadProfile();
