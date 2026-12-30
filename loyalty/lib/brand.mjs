// The company's own name, logo, colour and phone. They come from Avatar's Company settings (lib/bridge.mjs
// asks for them) and are kept in the data folder, so the pages stay right when Avatar is off.
// Pages, messages and files write %APP%, %BRAND%, %FIRM%, ... and fill() puts the real words in.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db.mjs';

const BASE = '#7a4788';                       // the colour the pages are drawn in
const FILE = () => path.join(DATA_DIR, 'brand.json');
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

// Letters that could end a piece of code or a tag never get into a page.
const safe = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>`\\$%]+/g, ' ').replace(/"/g, '”').replace(/'/g, '’').replace(/\s+/g, ' ').trim().slice(0, n);
const web = (v) => { try { const u = new URL(String(v || '')); return /^https?:$/.test(u.protocol) && !u.username ? u.href.replace(/["'`<>\\]/g, '').replace(/\/+$/, '') : ''; } catch { return ''; } };
const ten = (v) => { const d = String(v || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, ''); return /^[6-9]\d{9}$/.test(d) ? d : ''; };

export function cleanBrand(j = {}) {
  const app = safe(j.app, 40) || 'Avatar', firm = safe(j.firm) || app;
  return {
    app, firm, brand: safe(j.brand, 40) || firm,
    brandWords: (Array.isArray(j.brandWords) ? j.brandWords : []).map((w) => safe(w, 40).toLowerCase()).filter(Boolean).slice(0, 40),
    accent: /^#[0-9a-f]{6}$/i.test(j.accent || '') ? j.accent.toLowerCase() : '',
    logo: LOGO.test(j.logo || '') && j.logo.length < 450_000 ? j.logo : '',
    phone: safe(j.phone, 20), whatsapp: safe(j.whatsapp, 20), phone10: ten(j.phone) || ten(j.whatsapp),
    email: safe(j.email), address: safe(j.address, 300), website: web(j.website), appUrl: web(j.appUrl),
  };
}

let now = null, version = 0;
export function brand() {
  if (!now) { try { now = cleanBrand(JSON.parse(readFileSync(FILE(), 'utf8'))); } catch { now = cleanBrand(); } }
  return now;
}
export const brandVersion = () => version;
/** Keeps what Avatar sent. Returns true when something changed. */
export function setBrand(j) {
  const next = cleanBrand(j);
  if (JSON.stringify(next) === JSON.stringify(brand())) return false;
  now = next; version++;
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(`${FILE()}.tmp`, JSON.stringify(next)); renameSync(`${FILE()}.tmp`, FILE());
  return true;
}

const contact = (b) => [b.address, b.phone && `Phone ${b.phone}`, b.email && `Email ${b.email}`].filter(Boolean).join('. ') || 'Ask the office for the phone number and address';
const WORDS = { APP: (b) => b.app, BRAND: (b) => b.brand, FIRM: (b) => b.firm, CONTACT: contact, APP_URL: (b) => b.appUrl, WEBSITE: (b) => b.website };
export function fill(text) {
  if (typeof text !== 'string' || !text.includes('%')) return text;
  const b = brand();
  return text.replace(/\b([Aa])( (?:genuine |real )?)%(APP|BRAND|FIRM)%/g, (_, a, gap, k) => `${a}${!gap.trim() && /^[aeiou]/i.test(WORDS[k](b)) ? 'n' : ''}${gap}${WORDS[k](b)}`)
    .replace(/%(APP_URL|APP|BRAND|FIRM|CONTACT|WEBSITE)%/g, (_, k) => WORDS[k](b));
}

// ---------- colour ----------
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const hex = (c) => `#${c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('')}`;
function hsl(h) {
  const [r, g, b] = rgb(h), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  return [60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4), d / (1 - Math.abs(2 * l - 1)), l];
}
const fromHsl = (h, s, l) => hex([0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }));
const light = (h) => { const [r, g, b] = rgb(h).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** The company colour, made darker when white letters on it could not be read. */
export function accent() {
  let [h, s, l] = hsl(brand().accent || BASE), c = brand().accent || BASE;
  while (1.05 / (light(c) + 0.05) < 4.5) { l -= 0.02; c = fromHsl(h, s, l); }
  return c;
}
// Every shade of the drawn colour in the pages, each moved to the same shade of the company colour.
const SHADES = /#(?:7a4788|653a70|4e2c57|f4edf6|ece0f0|e1cfe6|3f2a6b|8f5a9d|6e3f7d|9b6aaa|6a2c91|6b3fa0|6a35c9|efe8f7|efe8fb|fbf8fc|efe6f4|cfc8dc|cfc6e6|d9c9e8|d9c8f5)\b/gi;
export function recolour(text) {
  const to = accent(); if (to === BASE) return text;
  const [h, s] = hsl(to), baseS = hsl(BASE)[1];
  return text.replace(SHADES, (m) => { const [, ms, ml] = hsl(m.toLowerCase()); return m.toLowerCase() === BASE ? to : fromHsl(h, Math.min(1, ms * (s / baseS)), ml); });
}

// ---------- pictures ----------
const xml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const first = (s) => (/[\p{L}\p{N}]/u.exec(s)?.[0] || 'A').toUpperCase();
const FONT = 'font-family="Archivo,Segoe UI,Noto Sans Devanagari,Arial,sans-serif" font-weight="800"';
export function iconSvg() {
  const b = brand();
  const inside = b.logo ? `<rect width="512" height="512" rx="112" fill="#fff"/><image href="${b.logo}" x="56" y="56" width="400" height="400" preserveAspectRatio="xMidYMid meet"/>`
    : `<rect width="512" height="512" rx="112" fill="${accent()}"/><text x="256" y="352" text-anchor="middle" ${FONT} font-size="280" fill="#fff">${xml(first(b.app))}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${inside}</svg>`;
}
/** The logo picture, when there is one, and the app's name. `onDark` = white letters. */
export function logoSvg(onDark = false) {
  const b = brand(), w = Math.round([...b.app].length * 20 + 8), x = b.logo ? 50 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x + w} 40">${b.logo ? `<rect width="40" height="40" rx="9" fill="#fff"/><image href="${b.logo}" x="3" y="3" width="34" height="34" preserveAspectRatio="xMidYMid meet"/>` : ''}<text x="${x}" y="31" ${FONT} font-size="33" textLength="${w - 4}" lengthAdjust="spacingAndGlyphs" fill="${onDark ? '#fff' : accent()}">${xml(b.app)}</text></svg>`;
}
/** A product with no photo of its own: a plain box with the first letters of its name. Never someone else's photo. */
export function boxSvg(name) {
  const words = String(name || '').replace(/[^\p{L}\p{N} ]+/gu, ' ').split(/\s+/).filter((w) => /\p{L}/u.test(w));
  const letters = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || 'A').slice(0, 2)).toUpperCase();
  const [h, s] = hsl(accent()), c = (l) => fromHsl(h, Math.min(s, 0.45), l);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><path d="M120 28 204 70v98l-84 44-84-44V70z" fill="${c(0.93)}"/><path d="m36 70 84 42v100l-84-44z" fill="${c(0.86)}"/><path d="m204 70-84 42v100l84-44z" fill="${c(0.8)}"/><path d="m78 49 84 42v26l-14 7V98L64 56z" fill="${c(0.7)}"/><text x="78" y="164" transform="skewY(27) translate(0 -40)" text-anchor="middle" ${FONT} font-size="40" fill="${c(0.38)}">${xml(letters)}</text></svg>`;
}
