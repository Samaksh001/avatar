// Same cleaning as the server (lib/codes.mjs normalize), for the browser.
export function normalize(input) {
  let s = String(input || '').trim();
  const m = s.match(/\/q\/([A-Za-z0-9 -]+)/);
  if (m) s = m[1];
  return s.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
}
export function codeFromText(raw) {
  const s = String(raw || '').trim();
  if (s.includes('/q/')) { const c = normalize(s); return c.length >= 8 ? c : ''; }
  if (/[:/?&@]/.test(s)) return '';
  const flat = s.replace(/[\s-]/g, '');
  if (flat.length < 8 || flat.length > 16 || !/^[A-Za-z0-9*~$=]+$/.test(flat)) return '';
  const ours = normalize(s);
  return ours.length === 9 ? ours : flat;
}
