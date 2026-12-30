import { create } from 'zustand';
import { getToken } from '../data/repositories/iamRepo';
import {
  DEFAULT_PROFILE, brandText, firmShort, firmTag, roleText, sellsElectrical, setBookNames, setFirmNames, useProfile as applyProfile, wordText,
  type CompanyProfile, type FirmRow,
} from '../../server/lib/companyProfileCore.mjs';

/** The company's own settings (names, brand, colour, words). One copy for the whole app. */
interface CompanyState { profile: CompanyProfile; firms: FirmRow[]; loaded: boolean }
export const useCompany = create<CompanyState>()(() => ({ profile: DEFAULT_PROFILE, firms: [], loaded: false }));

type Rgb = [number, number, number];
const rgb = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as Rgb;
const css = (c: Rgb) => `rgb(${c.join(' ')})`;
const light = ([r, g, b]: Rgb) => {
  const f = [r, g, b].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
};
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
/** Darkens a colour until white text on it can be read (4.5 to 1). */
export function readable(hex: string): Rgb {
  let c = rgb(hex);
  for (let i = 0; i < 30 && 1.05 / (light(c) + 0.05) < 4.5; i += 1) c = mix(c, BLACK, 0.06);
  return c;
}
const STEPS: Record<string, [Rgb, number]> = {
  50: [WHITE, 0.95], 100: [WHITE, 0.89], 200: [WHITE, 0.77], 300: [WHITE, 0.58], 400: [WHITE, 0.36], 500: [WHITE, 0.15],
  600: [BLACK, 0], 700: [BLACK, 0.17], 800: [BLACK, 0.31], 900: [BLACK, 0.42], 950: [BLACK, 0.64],
};
export function paintAccent(hex: string) {
  let tag = document.getElementById('company-accent');
  if (!hex) { tag?.remove(); return; }
  if (!tag) { tag = document.createElement('style'); tag.id = 'company-accent'; document.head.appendChild(tag); }
  const base = readable(hex);
  const at = (k: string) => mix(base, STEPS[k][0], STEPS[k][1]);
  const scale = Object.keys(STEPS).map((k) => `--brand-${k}:${at(k).join(' ')};--plum-${k}:${at(k).join(' ')};`).join('');
  const soft = (a: number) => `rgb(${base.join(' ')} / ${a})`;
  tag.textContent = `:root:root{${scale}--accent:${css(base)};--accent-hover:${css(at('700'))};--accent-soft:${css(at('50'))};--accent-soft-2:${css(at('100'))};--accent-line:${css(at('200'))};--accent-text:${css(at('700'))};`
    + `--sig:linear-gradient(135deg,${css(at('500'))} 0%,${css(at('700'))} 55%,${css(at('900'))} 100%);--sig-soft:linear-gradient(135deg,${soft(0.14)},${soft(0.08)});`
    + `--aurora:radial-gradient(120% 150% at 8% -30%,${soft(0.2)},transparent 58%);--viz-1:${css(base)};--viz-1-soft:${css(at('100'))};--viz-1-ink:${css(at('700'))};--sh-focus:0 0 0 3px ${soft(0.22)};}`
    + `:root.dark{--accent:${css(at('300'))};--accent-hover:${css(at('200'))};--accent-soft:${soft(0.22)};--accent-soft-2:${soft(0.34)};--accent-line:${soft(0.55)};--accent-text:${css(at('200'))};}`
    // The shop app and the service app have their own theme files, so they follow the company colour here.
    + `:root:root .r-app,:root:root .s-app{--accent:${css(base)};--accent-hover:${css(at('700'))};--accent-text:${css(at('700'))};--accent-soft:${css(at('50'))};--accent-soft-2:${css(at('100'))};--accent-line:${css(at('200'))};--glow:${css(at('100'))};--band-1:${css(at('500'))};--band-2:${css(at('900'))};}`
    + `:root:root.dark .r-app,:root:root.dark .s-app{--accent:${css(at('300'))};--accent-hover:${css(at('200'))};--accent-text:${css(at('200'))};--accent-soft:${soft(0.22)};--accent-soft-2:${soft(0.34)};--accent-line:${soft(0.55)};--band-1:${css(at('700'))};--band-2:${css(at('950'))};}`;
}

function take(profile: CompanyProfile, firms?: FirmRow[]) {
  applyProfile(profile);
  if (firms) setFirmNames(firms.map((f) => f.name));
  paintAccent(profile.app.accent);
  document.title = profile.app.name;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', profile.app.accent || '#7a4788');
  useCompany.setState({ profile, ...(firms ? { firms, loaded: true } : {}) });
}

async function ask(path: string, body?: unknown) {
  const token = getToken();
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.ok === false) throw Object.assign(new Error(out.error || 'Could not reach the server. Try again.'), { status: res.status });
  return out;
}

type PublicBrand = Pick<CompanyProfile, 'app' | 'company' | 'words'> & { brand: Pick<CompanyProfile['brand'], 'mode' | 'name'> };
const takePublic = (p: PublicBrand) => take({ ...DEFAULT_PROFILE, ...p, brand: { ...DEFAULT_PROFILE.brand, ...p.brand } });
/** Name, logo and colour, before anybody signs in. */
export async function loadPublicBrand() {
  try { const r = await ask('/api/public/brand'); if (!useCompany.getState().loaded) takePublic(r.profile); } catch { /* keep the standard look */ }
}
// The server puts the names in the page itself, so the first thing on screen is already right.
const inPage = (globalThis as { __brand?: PublicBrand }).__brand;
if (inPage) takePublic(inPage);
export async function loadCompany() {
  try { const r = await ask('/api/company-profile'); setBookNames(r.bookNames || []); take(r.profile, r.firms); } catch { /* keep the standard look */ }
}
/** The visit fees and late days, which the service app gets after sign in. */
export type ServiceRules = Partial<Pick<CompanyProfile['service'], 'feeTown' | 'feeOutside' | 'lateDays'>>;
export function takeServiceRules(rules?: ServiceRules) {
  const { profile } = useCompany.getState();
  if (rules && JSON.stringify({ ...profile.service, ...rules }) !== JSON.stringify(profile.service)) take({ ...profile, service: { ...profile.service, ...rules } });
}
export type CompanyPatch = { [K in keyof CompanyProfile]?: Partial<CompanyProfile[K]> };
const alike = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// These lists are saved as a whole. In every other part each box is saved by itself.
const WHOLE: string[] = ['firms', 'voucherClasses', 'modulesOff', 'words', 'roleNames'];
/** From a full patch only what is different from `seen`, and the values that were seen in those places. */
function changedOnly(patch: CompanyPatch, seen: CompanyProfile) {
  const send: Record<string, unknown> = {}, was: Record<string, unknown> = {};
  for (const [part, next] of Object.entries(patch)) {
    const old = seen[part as keyof CompanyProfile] as unknown as Record<string, unknown>;
    if (WHOLE.includes(part) || !next || typeof next !== 'object') { if (!alike(next, old)) { send[part] = next; was[part] = old; } continue; }
    const fields = Object.entries(next as Record<string, unknown>).filter(([f, v]) => !alike(v, old?.[f]));
    if (fields.length) { send[part] = Object.fromEntries(fields); was[part] = Object.fromEntries(fields.map(([f]) => [f, old?.[f] ?? null])); }
  }
  return { profile: send, was };
}
/**
 * Saves only the parts given, for example { app: { name: 'X' } }. Throws with a plain message.
 * With `seen` (the settings as they were when the page was opened) only the changed boxes are sent, and the
 * server refuses when somebody else changed one of them meanwhile.
 */
export async function saveCompany(patch: CompanyPatch, seen?: CompanyProfile) {
  try {
    const r = await ask('/api/company-profile', seen ? changedOnly(patch, seen) : { profile: patch });
    setBookNames(r.bookNames || []);
    take(r.profile, r.firms);
    return r.changed as string[];
  } catch (e) {
    if ((e as { status?: number }).status === 409) await loadCompany();
    throw e;
  }
}

export { brandText, firmShort, firmTag };
/** The name people know the own brand by, for page texts. */
export const ownBrand = () => { const b = useCompany.getState().profile.brand; return (b.mode === 'none' ? '' : b.name) || 'Own brand'; };
export type { CompanyProfile, FirmRow };

/** Buttons for "all firms / firm A / firm B". Empty when there is only one firm, so the page hides them. */
export function useFirmButtons(allLabel = 'All firms'): { key: string; label: string }[] {
  const firms = useCompany((s) => s.firms).filter((f) => !f.hidden);
  return firms.length < 2 ? [] : [{ key: 'all', label: allLabel }, ...firms.map((f) => ({ key: f.key, label: f.short }))];
}
/** The company's own word for a business word, for example useWord('Retailer') gives 'Dealer'. */
export function useWord() {
  const profile = useCompany((s) => s.profile);
  return (label: string) => wordText(brandText(label), profile);
}
/** Turns a role into the name this company uses for it. For showing only; rights go by the real role. */
export function useRoleName() {
  const profile = useCompany((s) => s.profile);
  return (role?: string | null) => roleText(role, profile);
}
/** True for a figure card about the own brand when the company has no brand of its own: the card is not drawn. */
export const noOwnBrandCard = (label: unknown) => useCompany.getState().profile.brand.mode === 'none' && /\b(Avatar|own brand)\b/i.test(String(label));
/** Electrical help, tools and sample questions are only for firms in that trade. */
export const useElectrical = () => useCompany((s) => sellsElectrical(s.profile));
/** The four price lists keep their codes; a firm outside the electrical trade reads neutral names. */
export const priceListName = (code: string) => (sellsElectrical(useCompany.getState().profile) ? code : ({ LED: 'List 1', 'Wire & Pipe': 'List 2', Accessories: 'List 3', Appliances: 'List 4' } as Record<string, string>)[code] || code);
/** A text that names the own brand, or the other one when the company has no brand of its own. */
export const ownOr = (withBrand: string, without = '') => (useCompany.getState().profile.brand.mode === 'none' ? without : withBrand);
export const useHasOwnBrand = () => useCompany((s) => s.profile.brand.mode !== 'none');
