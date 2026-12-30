// Small hand-drawn SVG charts for the admin overview. No library: thin marks,
// one axis, round numbers on the axis, values only where they help, and a
// tooltip on every mark. Text is always ink; only the marks carry colour.
import { esc, look } from './app.js';

// Mark colours follow the look (read at draw time; admin redraws on a look change).
const PAL = {
  showroom: { ink: '#f2f2f5', muted: '#a3a3ad', grid: '#26262c', main: '#E31E24', soft: '#5a2a2c', copper: '#f0a04b', ok: '#b48cff', bad: '#ff5a52' },
  poster: { ink: '#0c1b3a', muted: '#5b6577', grid: '#e1e6ee', main: '#123a8f', soft: '#bccbea', copper: '#b8620f', ok: '#6a35c9', bad: '#c92a1d' },
  // The admin back office is always light, whatever look the phones use.
  admin: { ink: '#18181b', muted: '#6b6b76', grid: '#eeeef1', main: '#6a2c91', soft: '#d9c9e8', copper: '#b45309', ok: '#15803d', bad: '#b91c1c' },
  passbook: { ink: '#111111', muted: '#6b7280', grid: '#eef0f3', main: '#6a35c9', soft: '#d9c8f5', copper: '#b8620f', ok: '#6a35c9', bad: '#c92a1d' },
};
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
// The main colour is always the company's own (lib/brand.mjs sets --accent on every page).
const P = () => { const p = document.documentElement.dataset.app === 'admin' ? PAL.admin : PAL[look()] || PAL[document.documentElement.dataset.look] || PAL.showroom; return { ...p, main: css('--accent') || p.main, soft: css('--accent-line') || p.soft }; };
let INK, MUTED, GRID; // set by palette() at the start of every chart
const palette = () => { ({ ink: INK, muted: MUTED, grid: GRID } = P()); };
export const C = { get main() { return P().main; }, get soft() { return P().soft; }, get copper() { return P().copper; }, get ok() { return P().ok; }, get bad() { return P().bad; } };
const fmt = (n) => Number(n).toLocaleString('en-IN');

// 0, a round step, ... up to just above the largest value.
function ticks(max, want = 3) {
  if (max <= 0) return [0, 1];
  const raw = max / want, pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) || 10 * pow;
  const out = []; for (let v = 0; v < max + step - 1e-9; v += step) out.push(Math.round(v * 100) / 100);
  return out;
}
const tip = (html) => ` data-tip="${esc(html)}"`;
// A column: square at the baseline, 4px round at the data end.
function col(x, y, w, h, fill, extra = '') {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  return `<path d="M${x} ${y + h}V${y + r}a${r} ${r} 0 0 1 ${r} ${-r}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}V${y + h}z" fill="${fill}"${extra}/>`;
}

// One series over days. rows: [{label, value, tip}], xLabels: indexes to label.
export function columns(rows, { height = 200, color = C.main, empty = '', width = 720 } = {}) {
  palette();
  const W = width, H = height, L = 34, R = 8, T = 12, B = 26;
  const max = Math.max(...rows.map((r) => r.value), 0), tk = ticks(max), top = tk[tk.length - 1];
  const band = (W - L - R) / rows.length, bw = Math.min(24, Math.max(3, band - 2));
  const y = (v) => T + (H - T - B) * (1 - v / top);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img">`;
  for (const t of tk) s += `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="${GRID}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end" class="ax">${fmt(t)}</text>`;
  const every = Math.ceil(rows.length / 6);
  rows.forEach((r, i) => {
    const x = L + i * band + (band - bw) / 2;
    s += `<g class="hit"${tip(r.tip || `${r.label}: ${fmt(r.value)}`)}><rect x="${L + i * band}" y="${T}" width="${band}" height="${H - T - B}" fill="transparent"/>${col(x, y(r.value), bw, y(0) - y(r.value), color)}</g>`;
    if (i % every === 0 || i === rows.length - 1) s += `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" class="ax">${esc(r.label)}</text>`;
  });
  if (max === 0 && empty) s += `<text x="${(W + L) / 2}" y="${H / 2}" text-anchor="middle" class="empty-note">${esc(empty)}</text>`;
  return s + '</svg>';
}

// Two measures in the same unit, side by side per group (printed vs scanned).
export function pairs(rows, { a, b, height = 220 } = {}) {
  palette();
  const W = 720, H = height, L = 44, R = 8, T = 18, B = 26;
  const max = Math.max(...rows.flatMap((r) => [r[a.key], r[b.key]]), 0), tk = ticks(max), top = tk[tk.length - 1];
  const band = (W - L - R) / rows.length, bw = Math.min(24, band / 2 - 6);
  const y = (v) => T + (H - T - B) * (1 - v / top);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img">`;
  for (const t of tk) s += `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="${GRID}"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end" class="ax">${fmt(t)}</text>`;
  rows.forEach((r, i) => {
    const cx = L + i * band + band / 2, xa = cx - bw - 1, xb = cx + 1;
    s += `<g class="hit"${tip(`${r.label}: ${fmt(r[a.key])} ${a.name.toLowerCase()}, ${fmt(r[b.key])} ${b.name.toLowerCase()}`)}><rect x="${L + i * band}" y="${T}" width="${band}" height="${H - T - B}" fill="transparent"/>
      ${col(xa, y(r[a.key]), bw, y(0) - y(r[a.key]), a.color)}${col(xb, y(r[b.key]), bw, y(0) - y(r[b.key]), b.color)}</g>`;
    if (r[a.key]) s += `<text x="${xa + bw / 2}" y="${y(r[a.key]) - 5}" text-anchor="middle" class="val">${fmt(r[a.key])}</text>`;
    if (r[b.key]) s += `<text x="${xb + bw / 2}" y="${y(r[b.key]) - 5}" text-anchor="middle" class="val">${fmt(r[b.key])}</text>`;
    s += `<text x="${cx}" y="${H - 8}" text-anchor="middle" class="ax">${esc(r.label)}</text>`;
  });
  return s + '</svg>';
}
export const legend = (items) => `<div class="lg">${items.map((i) => `<span><i style="background:${i.color}"></i>${esc(i.name)}</span>`).join('')}</div>`;

// Horizontal bars with the value at the tip. rows: [{label, value, note}]
export function bars(rows, { color = C.main, max, colorOf } = {}) {
  const top = max ?? Math.max(...rows.map((r) => r.value), 1);
  return `<div class="hb">${rows.map((r, i) => `<div class="hb-row"${tip(r.tip || `${r.label}: ${fmt(r.value)}`)}>
    <span class="hb-l">${esc(r.label)}</span>
    <span class="hb-t"><i style="width:${Math.max(r.value ? 1.2 : 0, (r.value / top) * 100)}%;background:${colorOf ? colorOf(r, i) : color}"></i></span>
    <b class="hb-v">${fmt(r.value)}</b>${r.note !== undefined ? `<span class="hb-n">${esc(r.note)}</span>` : ''}</div>`).join('')}</div>`;
}

// One tooltip for the whole page.
export function wireTips(root) {
  let t = document.getElementById('tip');
  if (!t) { t = document.createElement('div'); t.id = 'tip'; t.className = 'tip'; t.hidden = true; document.body.appendChild(t); }
  root.addEventListener('pointermove', (e) => {
    const el = e.target.closest('[data-tip]');
    if (!el) { t.hidden = true; return; }
    t.textContent = el.dataset.tip; t.hidden = false;
    const w = t.offsetWidth, x = Math.min(window.innerWidth - w - 8, Math.max(8, e.clientX - w / 2));
    t.style.left = `${x}px`; t.style.top = `${e.clientY - t.offsetHeight - 14 < 4 ? e.clientY + 18 : e.clientY - t.offsetHeight - 14}px`;
  });
  root.addEventListener('pointerleave', () => { t.hidden = true; });
}
