export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const rupees = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
export const dateText = (s) => { if (!s) return ''; const d = new Date(String(s).length <= 10 ? s + 'T00:00:00' : String(s).replace(' ', 'T') + 'Z'); return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); };

export async function api(path, body, { method, raw } = {}) {
  const opts = { method: method || (body !== undefined || raw ? 'POST' : 'GET'), headers: {}, credentials: 'same-origin' };
  if (raw) { opts.body = raw; opts.headers['Content-Type'] = raw.type || 'application/octet-stream'; }
  else if (body !== undefined) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  let res, data = null;
  try { res = await fetch(path, opts); } catch { throw new Error('No internet. Check your connection and try again.'); }
  try { data = await res.json(); } catch { /* not json */ }
  if (!res.ok || data?.ok === false) {
    const e = new Error(data?.error || `Something went wrong (${res.status}).`); e.status = res.status; e.data = data || {};
    // A rejected member may only fix and resend their details: take them there, not to a blank error.
    if (res.status === 403 && /need a fix/i.test(e.message) && location.pathname !== '/pending') location.replace('/pending');
    throw e;
  }
  return data;
}

let meCache;
export const me = async (fresh = false) => (meCache && !fresh ? meCache : (meCache = api('/api/me')));

export function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), ms);
}

// Location with a short timeout; never blocks the scan if refused.
export function locate(timeout = 6000) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    const done = (v) => { clearTimeout(t); resolve(v); };
    const t = setTimeout(() => resolve(null), timeout + 500);
    navigator.geolocation.getCurrentPosition(
      (p) => done({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), acc: Math.round(p.coords.accuracy) }),
      () => done(null), { enableHighAccuracy: true, timeout, maximumAge: 60000 });
  });
}

export async function geoNow(timeout = 4000) {
  try { const g = JSON.parse(sessionStorage.getItem('loy.geo') || 'null'); if (g?.geo && Date.now() - g.at < 5 * 60e3) return g.geo; } catch { /* none */ }
  const geo = await locate(timeout);
  if (geo) { try { sessionStorage.setItem('loy.geo', JSON.stringify({ geo, at: Date.now() })); } catch { /* private mode */ } }
  return geo;
}

const ROLE_NAME = { customer: 'Customer (old)', retailer: 'Retailer', electrician: 'Electrician', stockist: 'Stockist', partner: 'Channel partner', staff: 'Shop staff', godown: 'Godown', admin: 'Admin' };
// Shops that sell to customers (warranty starts), shops of any kind, and everyone who earns.
export const SELLERS = ['retailer', 'partner'];
export const SHOPS = ['retailer', 'partner', 'stockist'];
export const EARNERS = ['retailer', 'electrician', 'partner', 'stockist'];
export const isSeller = (u) => !!u && SELLERS.includes(u.role) && u.status === 'approved';
export const roleName = (r) => ROLE_NAME[r] || r;

// Line icons (drawn, not emoji: emoji look different on every phone).
const ICONS = {
  x: '<path d="M7 7l10 10M17 7 7 17"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M15 9V6.5A2.5 2.5 0 0 0 12.5 4h-6A2.5 2.5 0 0 0 4 6.5v6A2.5 2.5 0 0 0 6.5 15H9"/>',
  cube: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9L12 3z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.7 3.9 5.7 3.9 9s-1.3 6.3-3.9 9c-2.6-2.7-3.9-5.7-3.9-9S9.4 5.7 12 3z"/>',
  tag: '<path d="M3 12V4.5A1.5 1.5 0 0 1 4.5 3H12l9 9-9 9-9-9z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  torch: '<path d="M8 3h8l-1 6H9z"/><path d="M9 9l1 12h4l1-12"/><path d="M12 13v2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
  tool: '<path d="M14.5 6.5a4 4 0 0 0 5 5L11 20a2.1 2.1 0 0 1-3-3l8.500-8.500M14.500 6.500 17 4"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>',
  bolt: '<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/>',
  shop: '<path d="M3.5 9 5 4.5h14L20.5 9"/><path d="M3.5 9h17v1.5a3 3 0 0 1-5.7 1.2 3 3 0 0 1-5.6 0A3 3 0 0 1 3.5 10.5z"/><path d="M5 13v7.5h14V13"/><path d="M10 20.5v-4.5h4v4.5"/>',
  scan: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M4 12h16"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="4" y="7.5" width="16.5" height="12" rx="2.5"/><path d="M16 13.5h2"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  users: '<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5c.6-3.3 3-5.2 6-5.2s5.4 1.9 6 5.2"/><path d="M15.5 5.6a3.2 3.2 0 0 1 0 6M17.5 14.6c1.6.7 2.7 2.4 3 4.9"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.5 3.2 8 7.5 9.5 4.3-1.5 7.5-5 7.5-9.5V6z"/><path d="m8.8 12 2.3 2.3 4.3-4.6"/>',
  gift: '<rect x="3.5" y="8.5" width="17" height="4" rx="1"/><path d="M5 12.5v8h14v-8M12 8.5v12"/><path d="M12 8.5S10.5 4 8 4.5 7 8.5 12 8.5zM12 8.5s1.5-4.5 4-4 1 4-4 4z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  medal: '<circle cx="12" cy="14.5" r="5.5"/><path d="M8.5 10 6 3.5h4l2 4 2-4h4L15.5 10"/><path d="m12 12 .9 1.8 2 .3-1.4 1.4.3 2-1.8-1-1.8 1 .3-2-1.4-1.4 2-.3z"/>',
  trophy: '<path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 6H4.5a3 3 0 0 0 3 4M16.5 6h3a3 3 0 0 1-3 4M12 13.5V17M8.5 20.5h7M9.5 17h5v3.5h-5z"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8 7h8M8.5 11.5h1M11.5 11.5h1M14.5 11.5h1M8.5 15h1M11.5 15h1M14.5 15h1M8.5 18h1M11.5 18h4"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.1-2.4 3.7"/><path d="M12 17h.01"/>',
  book: '<path d="M4.5 5.5A1.5 1.5 0 0 1 6 4h5.5v15.5H6a1.5 1.5 0 0 0-1.5 1.5z"/><path d="M19.5 5.5A1.5 1.5 0 0 0 18 4h-5.5v15.5H18a1.5 1.5 0 0 1 1.5 1.5z"/>',
  play: '<circle cx="12" cy="12" r="8.5"/><path d="m10 8.8 5 3.2-5 3.2z"/>',
  file: '<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4M9 13h6M9 16.5h6"/>',
  out: '<path d="M14 4.5h5.5V10M19.5 4.5 11 13"/><path d="M17 14v5.5H4.5V7H10"/>',
  box: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/>',
  whatsapp: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9 9.5c.3 2.2 2.3 4.3 4.5 4.8l1.2-1.2 1.8.8-.3 1.6c-3.4.4-7.3-3.4-7-6.9l1.6-.3.8 1.8z"/>',
  'f-cash': '<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>',
  'f-gift': '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  'f-trophy': '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.7V17c0 .6-.5 1-1 1.2C7.9 18.8 7 20.2 7 22"/><path d="M14 14.7V17c0 .6.5 1 1 1.2 1.1.6 2 2 2 3.8"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  'f-badge': '<circle cx="12" cy="8" r="6"/><path d="M15.5 12.9 17 22l-5-3-5 3 1.5-9.1"/>',
  'f-calc': '<rect width="16" height="20" x="4" y="2" rx="2"/><path d="M8 6h8"/><path d="M16 14v4"/><path d="M16 10h.01"/><path d="M12 10h.01"/><path d="M8 10h.01"/><path d="M12 14h.01"/><path d="M8 14h.01"/><path d="M12 18h.01"/><path d="M8 18h.01"/>',
  'f-book': '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/><path d="M8 7h8"/><path d="M8 11h6"/>',
  'f-pin': '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  'f-nav': '<path d="m3 11 19-9-9 19-2-8z"/>',
  'f-help': '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
  'f-home': '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  'f-passbook': '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8H8"/><path d="M16 12H8"/><path d="M13 16H8"/>',
  'f-scan': '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>',
  'f-user': '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  'f-back': '<path d="M19 12H5"/><path d="m11 18-6-6 6-6"/>',
  'f-bell': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  'f-crown': '<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7z"/><path d="M5 20h14"/>',
  'f-check': '<path d="M20 6 9 17l-5-5"/>',
  'f-torch': '<path d="M18 6c0 2-2 2-2 4v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V10c0-2-2-2-2-4V2h12z"/><path d="M6 6h12"/><path d="M12 12v1"/>',
  'f-keypad': '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M10 14h4"/>',
  'f-share': '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  'f-call': '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  'f-bank': '<path d="M3 21h18"/><path d="M5 21V10M19 21V10M9 21V10M15 21V10"/><path d="m12 3 9 5H3z"/>',
  'f-out': '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  'f-card': '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="12" r="2"/><path d="M13 10h5M13 14h3"/>',
  'f-lang': '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
  'f-flag': '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  'f-lock': '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  'f-star': '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
};
export const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

export const LOOKS = [
  ['showroom', 'Showroom', 'Retired'],
  ['poster', 'Poster', 'Retired'],
  ['passbook', 'Passbook', 'The one look'],
  ['shop', 'Shop', 'Retired'],
  ['site', 'Site', 'Retired'],
];
export const look = () => 'passbook';
export const logo = () => '<img class="logo logo-r" src="/looks/logo.svg" alt="%APP%"><img class="logo logo-w" src="/looks/logo-white.svg" alt="%APP%">';

export const inApp = () => {
  const ua = navigator.userAgent || '';
  return /AvatarLoyaltyApp/i.test(ua) || (/AvatarShopApp/i.test(ua) && typeof window.AvatarNative?.openAppSettings === 'function');
};
export function openAppSettings(what = 'app') {
  try {
    const n = window.AvatarNative, k = window.__appKey;
    if (n && k) { if (what === 'location') n.openLocationSettings(k); else n.openAppSettings(k); return true; }
  } catch { /* an older app */ }
  return false;
}

export function once(btn, fn) {
  return async (...args) => {
    if (!btn || btn.dataset.busy) return undefined;
    btn.dataset.busy = '1'; btn.classList.add('busy'); btn.setAttribute('aria-busy', 'true');
    try { return await fn(...args); }
    finally { delete btn.dataset.busy; btn.classList.remove('busy'); btn.removeAttribute('aria-busy'); }
  };
}

export async function session({ fresh = false } = {}) {
  try { return await me(fresh); }
  catch (e) {
    meCache = null;
    document.body.classList.remove('has-hero');
    const main = document.querySelector('main') || document.body;
    main.innerHTML = `<div class="stuck" role="alert"><h1>Could not reach %FIRM%</h1>
      <p>${esc(e.message || 'Check your internet.')} <span class="hi">इंटरनेट देखें और फिर से कोशिश करें।</span></p>
      <button type="button" class="btn" id="stuckRetry">Try again <span class="hi">फिर से</span></button></div>`;
    main.querySelector('#stuckRetry').onclick = () => location.reload();
    return new Promise(() => {});
  }
}

export function pullToRefresh() {
  if (window.__ptr) return; window.__ptr = true;
  let y0 = null, dy = 0; const el = document.createElement('div');
  el.className = 'ptr'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<svg class="ic" viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4"/></svg>';
  document.body.appendChild(el);
  const busy = () => document.querySelector('video') || document.activeElement?.matches?.('input,textarea,select');
  addEventListener('touchstart', (e) => { y0 = scrollY <= 0 && !busy() ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  addEventListener('touchmove', (e) => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); el.style.transform = `translate(-50%, ${Math.min(dy, 120) - 60}px)`; }, { passive: true });
  addEventListener('touchend', () => { if (y0 == null) return; if (dy > 90) { el.classList.add('go'); location.reload(); } else el.style.transform = ''; y0 = null; });
}

export const SHOP_APP = '%APP_URL%/r';
export const embedded = () => /AvatarShopApp/i.test(navigator.userAgent || '');
export const APP_START = '%APP_URL%/start';
try { if (/[?&]from=app(&|$)/.test(location.search)) sessionStorage.setItem('loy.inApp', '1'); } catch { /* private mode: no switch link */ }
// The chooser asks the language first and passes it on (?lang=hi|en): Scan starts in it.
try { const m = /[?&]lang=(hi|en)(&|$)/.exec(location.search); if (m) localStorage.setItem('loy.lang', m[1]); } catch { /* private mode */ }
export const inShopApp = () => { try { return sessionStorage.getItem('loy.inApp') === '1'; } catch { return false; } };
const EMBED_MENU = [['shop', 'Back to the shop app', 'home'], ['/scan?mode=sell', 'Record a sale', 'scan'], ['/products', 'Products', 'book'], ['/check', 'Warranty check', 'shield'], ['/sales', 'My warranties', 'list'], ['/me#wallet', 'Wallet', 'wallet', 1],
  ['/me#history', 'History', 'file', 1], ['/me#gifts', 'Gifts', 'gift', 1], ['/me#kyc', 'KYC', 'lock', 1], ['/staff', 'My staff', 'users', 1], ['/notices', 'Notices', 'bell'], ['/me#top', 'Top 30', 'trophy']];
export function goShop(e) {
  e?.preventDefault?.();
  try {
    const nav = window.navigation, list = nav?.entries?.(), cur = nav?.currentEntry;
    if (list?.length && cur && cur.index >= list[0].index) {
      const t = setTimeout(() => location.assign(SHOP_APP), 1500);
      addEventListener('pagehide', () => clearTimeout(t), { once: true });
      history.go(-(cur.index - list[0].index + 1));
      return;
    }
  } catch { /* fall through to a plain load */ }
  location.assign(SHOP_APP);
}
// The bell: unread notices, filled in after paint (one small request).
const bellHTML = () => `<a class="bell" href="/notices" aria-label="Notices">${icon('bell')}<i class="dot" hidden></i></a>`;
export async function paintBell(root = document) {
  const el = root.querySelector('.bell .dot'); if (!el) return;
  try { const r = await api('/api/my/notices?count=1'); el.hidden = !r.unread; el.textContent = r.unread > 9 ? '9+' : String(r.unread || ''); el.parentElement.setAttribute('aria-label', r.unread ? `Notices, ${r.unread} new` : 'Notices'); } catch { /* not signed in */ }
}
const wantsBell = (u) => !!u && (EARNERS.includes(u.role)) && u.status !== 'blocked';
const EMBED_TITLES = { '/products': 'Products', '/replacements': 'Replacements', '/check': 'Warranty check', '/sales': 'My sales', '/notices': 'Notices', '/staff': 'My staff' };
const embedTitle = () => {
  const p = location.pathname.replace(/\/+$/, '') || '/';
  if (p === '/scan') { const m = new URLSearchParams(location.search).get('mode'); return m === 'sell' ? 'Record a sale' : m === 'given' ? 'Replacement given' : 'Scan a code'; }
  return EMBED_TITLES[p] || 'Loyalty';
};
const shopLabel = (u) => String(u?.shopName || u?.name || '').replace(/^\d+\s+/, '').trim();
let shopClickWired = false;
function embedBar(user, tabs = true) {
  document.body.classList.add('embedded');
  // Sections rise in once as the page opens; later redraws (a scan added, a tab switched) stay still.
  if (!embedBar.t) embedBar.t = setTimeout(() => document.body.classList.add('settled'), 1600);
  let el = document.querySelector('header.ebar');
  if (!el) { el = document.createElement('header'); el.className = 'ebar'; document.body.prepend(el); }
  const shop = shopLabel(user);
  el.innerHTML = `<a class="eback" href="${SHOP_APP}" data-shop aria-label="Back to the shop app">${icon('back')}</a>
    <div class="ehead"><b class="etitle">${esc(embedTitle())}</b><span class="esub">${shop ? esc(shop) : '%APP% Loyalty'}</span></div>
    ${wantsBell(user) ? bellHTML() : ''}<details class="emenu"><summary aria-label="Menu">${icon('menu')}</summary><nav>${EMBED_MENU.filter(([h, , , own]) => !(own && user?.staff) && (user || h === 'shop' || h === '/check')).map(([h, t, i]) => h === 'shop' ? `<a href="${SHOP_APP}" data-shop>${icon(i)}<span>${t}</span></a>` : `<a href="${h}">${icon(i)}<span>${t}</span></a>`).join('')}</nav></details>`;
  if (wantsBell(user) && !user.guess) paintBell(el);
  if (tabs) embedTabs(user);
  else { document.querySelector('.etabs')?.remove(); document.body.classList.remove('has-etabs'); }
  if (!shopClickWired) { shopClickWired = true; document.addEventListener('click', (e) => { const a = e.target.closest?.('a[data-shop]'); if (a) goShop(e); }); }
}
// The bottom bar in the Retailer app's own pattern: Home (back to the app), then Loyalty's
// everyday jobs, Sell raised in the middle.
function embedTabs(user) {
  const p = location.pathname, h = location.hash.slice(1).split('?')[0];
  const own = !!user && !user.staff;
  const items = [[SHOP_APP, 'Home', 'home', false, 'shop'],
    user && ['/products', 'Products', 'book', p === '/products'],
    user && ['/scan?mode=sell', 'Sell', 'scan', p === '/scan', 'scan'],
    ['/check', 'Check', 'shield', p === '/check'],
    own ? ['/me#wallet', 'Wallet', 'wallet', p === '/me'] : user && ['/sales', 'Sales', 'list', p === '/sales']].filter(Boolean);
  let t = document.querySelector('.etabs');
  if (!t) { t = document.createElement('div'); t.className = 'tabbar etabs'; document.body.appendChild(t); }
  t.innerHTML = `<nav aria-label="Loyalty" style="grid-template-columns:repeat(${items.length},1fr)">${items.map(([href, label, ic, on, kind]) => kind === 'scan'
    ? `<a href="${href}" class="scan${on ? ' on' : ''}"${on ? ' aria-current="page"' : ''}><span class="ring">${icon(ic)}</span><span>${label}</span></a>`
    : `<a href="${href}"${kind === 'shop' ? ' data-shop' : ''} class="${on ? 'on' : ''}"${on ? ' aria-current="page"' : ''}><span class="eic">${icon(ic)}</span>${label}</a>`).join('')}</nav>`;
  document.body.classList.add('has-etabs');
}
export function bar(user, { wide = false, tabs = true, fam = false } = {}) {
  if (embedded() && (!user || SHOPS.includes(user.role))) return embedBar(user, tabs);
  if (embedded()) { document.querySelector('header.ebar')?.remove(); document.querySelector('.etabs')?.remove(); document.body.classList.remove('embedded', 'has-etabs'); }
  // Electrician screens draw their own family header (band or white header with back).
  if (fam && isElec(user)) { document.body.classList.add('fam'); if (tabs) tabbar(user); return; }
  const el = document.createElement('header');
  el.className = `bar${wide ? ' wide' : ''}`;
  el.innerHTML = `<a class="brand" href="/" aria-label="%APP% Loyalty home">${logo()}<small class="lbl">Loyalty</small></a>
    <span class="row" style="gap:10px;min-width:0"><span class="who">${user ? `<a href="/me">${esc(user.staff?.name || user.name || roleName(user.role))}</a><span class="who-role"> · ${user.staff ? `Staff of ${esc(user.shopName || user.name || 'the shop')}` : roleName(user.role)}</span>${wantsBell(user) ? bellHTML() : ''}` : location.pathname === '/login' ? '' : '<a class="signin" href="/login">Sign in</a>'}</span></span>`;
  document.body.prepend(el);
  if (wantsBell(user)) paintBell(el);
  if (tabs && user && !['admin', 'godown'].includes(user.role)) tabbar(user);
}

let artMap, artReady = null;
const loadArt = () => (artMap ||= fetch('/looks/map.json').then((r) => r.json()).catch(() => ({ codes: {} })).then((m) => (artReady = m)));
loadArt();
function artNow(p) {
  const m = artReady; if (!m || !p) return {};
  return { cut: p.photo || p.pic || m.codes[p.itemCode] || null };
}
export async function art(p) { if (!p) return {}; await loadArt(); return artNow(p); }
function fillArt() {
  for (const el of document.querySelectorAll('[data-art]')) {
    const c = artNow({ itemCode: el.dataset.art }).cut;
    if (c) el.outerHTML = `<img src="${esc(c)}" alt="" loading="lazy">`;
  }
}

const TICK = { ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', bad: '<path d="M7 7l10 10M17 7 7 17"/>', wait: '<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8"/>', checking: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>' };
const KIND_WORD = { ok: 'Genuine · असली', bad: 'Not genuine · नकली', wait: 'Needs a check · जाँच बाकी', checking: 'Checking · जाँच' };

// The verdict at the top of a scan. h = { kind: ok|bad|wait|checking, title, sub, product, amount, art }
export function heroHTML(h) {
  const p = h.product, a = h.art || {};
  const pic = (src) => src ? `<img src="${esc(src)}" alt="">` : `<span class="letter">${esc((p?.name || 'S').slice(0, 1))}</span>`;
  const name = p ? esc(p.name) : '';
  return `<div class="lh lh-passbook ${esc(h.kind)}"><div class="head"><div class="tick ${h.kind === 'checking' ? 'wait-pulse' : ''}"><svg viewBox="0 0 24 24">${TICK[h.kind] || TICK.ok}</svg></div>
      <h1>${h.amount ? `${rupees(h.amount)} added` : esc(h.title)}</h1><p>${esc(h.sub || '')}</p></div>
      ${p ? `<div class="slip">${pic(a.cut)}<div><b>${name}</b><span>${esc(KIND_WORD[h.kind] || '')}${p.warrantyMonths ? ` · ${esc(p.warrantyMonths)} months warranty` : ''}</span></div></div>` : ''}</div>`;
}

export async function mountHero(el, h) {
  el._hero = h;
  document.body.classList.add('has-hero');
  const draw = () => { el.innerHTML = heroHTML(el._hero); };
  draw();
  if (h.product && !h.art) { h.art = await art(h.product); if (el._hero === h) draw(); }
}

export function lang() { try { const l = localStorage.getItem('loy.lang'); if (l === 'hi' || l === 'en') return l; } catch { /* private mode */ } return 'en'; }
export function setLang(l) { try { localStorage.setItem('loy.lang', l === 'hi' ? 'hi' : 'en'); } catch { /* private mode */ } document.documentElement.lang = l === 'hi' ? 'hi' : 'en'; }
export const tr = (T) => T[lang()] || T.en;
export const isElec = (u) => !!u && u.role === 'electrician' && !embedded();
document.documentElement.lang = lang();

const asDate = (s) => (s instanceof Date ? s : new Date(String(s).length <= 10 ? s + 'T00:00:00' : String(s).replace(' ', 'T') + (/[zZ+]/.test(String(s).slice(10)) ? '' : 'Z')));
export const dayText = (s, withDay = false) => { if (!s) return ''; const d = asDate(s); return d.toLocaleDateString(lang() === 'hi' ? 'hi-IN' : 'en-IN', withDay ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' }); };
export const timeText = (s) => { if (!s) return ''; return asDate(s).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase(); };
export const sameDay = (s, ref = new Date()) => { const d = asDate(s); return d.toDateString() === ref.toDateString(); };
export const istMonth = (s = Date.now()) => new Date(asDate(typeof s === 'number' ? new Date(s) : s).getTime() + 5.5 * 3600e3).toISOString().slice(0, 7);

// White header with a round back button (Rewards, Passbook, Notices…).
// plain: no white bar, a square back button on the grey page (Wallet and Join boards).
export function famHead({ title, sub = '', back = '/', backLabel = 'Back', right = '', plain = false }) {
  return `<header class="f-head${plain ? ' plain' : ''}"><div class="f-head-row"><a class="f-back" href="${esc(back)}" aria-label="${esc(backLabel)}">${icon('f-back')}</a>
    <span class="f-head-t">${title ? `<b>${title}</b>` : ''}${sub ? `<span>${sub}</span>` : ''}</span>${right}</div></header>`;
}

// Money that rolls into place once (digit drums). Respects reduced motion.
export function rollMoney(n) {
  const txt = Math.round(Number(n) || 0).toLocaleString('en-IN');
  const drums = [...txt].map((c) => /\d/.test(c)
    ? `<span class="drum" aria-hidden="true"><span class="strip" data-d="${c}">${'0123456789'.split('').map((d) => `<span>${d}</span>`).join('')}</span></span>`
    : `<span class="drum sep" aria-hidden="true">${c}</span>`).join('');
  return `<span class="roll" aria-label="₹${txt}"><span aria-hidden="true">₹</span>${drums}</span>`;
}
export function startRoll(root = document) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const go = () => root.querySelectorAll('.roll .strip').forEach((s) => { s.style.transform = `translateY(${-Number(s.dataset.d) * 1.125}em)`; });
  if (still) { root.querySelectorAll('.roll').forEach((r) => r.classList.add('still')); go(); } else setTimeout(go, 350);
}

// Home · Passbook · Scan · Rewards · Account for electricians; Home · Scan · Mine for shops.
export function tabbar(user) {
  if (document.querySelector('.tabbar')) return;
  if (isElec(user) && user.status === 'approved') return famTabbar();
  const here = location.pathname;
  const mine = user.staff ? 'Shop' : 'Wallet';
  const t = document.createElement('div');
  t.className = 'tabbar';
  t.innerHTML = `<nav aria-label="Main">
    <a href="/" class="${here === '/' ? 'on' : ''}">${icon('home')}Home</a>
    <a href="/scan" class="scan ${here === '/scan' ? 'on' : ''}"><span class="ring">${icon('scan')}</span><span class="lbl-scan">Scan</span></a>
    <a href="/me" class="${here === '/me' ? 'on' : ''}">${icon(user.staff ? 'shop' : 'wallet')}${mine}</a></nav>`;
  document.body.appendChild(t);
  document.body.classList.add('has-tabbar');
}
function famTabbar() {
  const T = tr({ en: { home: 'Home', passbook: 'Passbook', scan: 'Scan', rewards: 'Rewards', account: 'Account' },
    hi: { home: 'होम', passbook: 'पासबुक', scan: 'स्कैन', rewards: 'इनाम', account: 'खाता' } });
  const p = location.pathname, h = location.hash.slice(1).split('?')[0];
  const acct = ['account', 'profile', 'edit', 'kyc', 'orders', 'help', 'buy'].includes(h);
  const on = p === '/' ? 'home' : p === '/scan' ? 'scan' : p === '/rewards' ? 'rewards' : p === '/me' ? (acct ? 'account' : 'passbook') : '';
  const tab = (k, href, ic) => `<a href="${href}" class="${on === k ? 'on' : ''}"${on === k ? ' aria-current="page"' : ''}><span class="pill">${icon(ic)}</span>${T[k]}</a>`;
  const t = document.createElement('div');
  t.className = 'tabbar fam';
  t.innerHTML = `<nav aria-label="Main">${tab('home', '/', 'f-home')}${tab('passbook', '/me#wallet', 'f-passbook')}
    <a href="/scan" class="scan ${on === 'scan' ? 'on' : ''}"><span class="ring">${icon('f-scan')}</span>${T.scan}</a>
    ${tab('rewards', '/rewards', 'f-gift')}${tab('account', '/me#account', 'f-user')}</nav>`;
  document.body.appendChild(t);
  document.body.classList.add('has-tabbar', 'has-fam-tabs');
  // /me switches between Passbook and Account by hash: keep the pill on the right tab.
  if (p === '/me') addEventListener('hashchange', () => { t.remove(); document.body.classList.remove('has-fam-tabs'); famTabbar(); }, { once: true });
}
export const isMember = (u) => !!u && EARNERS.includes(u.role);

// Phone photos are big: shrink to ~1600px JPEG before sending.
export async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob((b) => res(b), 'image/jpeg', 0.82));
  } catch { return file; }
}

export function productCard(p, extra = '') {
  if (!p) return '';
  const src = p.photo || artNow(p).cut;
  const photo = src ? `<img src="${esc(src)}" alt="" loading="lazy">` : `<span class="ph" data-art="${esc(p.itemCode || '')}">${esc((p.category || p.name || 'S').slice(0, 1))}</span>`;
  if (!src && !artReady) loadArt().then(fillArt);
  return `<div class="product"><div class="thumb">${photo}</div><div class="grow">
    <div class="name">${esc(p.name)}</div>
    <div class="muted small">${esc([p.category, p.section].filter(Boolean).join(' · '))}${p.itemCode ? ` · Code ${esc(p.itemCode)}` : ''}</div>
    <div class="row" style="margin-top:8px;flex-wrap:wrap;gap:6px"><span class="chip">${esc(p.warrantyMonths)} months warranty</span>${p.rlp ? `<span class="chip ghost">List ₹${Math.round(p.rlp).toLocaleString('en-IN')}</span>` : ''}</div>${extra}
  </div></div>`;
}

// The stamp: GENUINE / NOT GENUINE / CHECKING, pressed onto the ticket.
export function seal(kind = 'ok') {
  const words = kind === 'bad' ? 'NOT GENUINE · NOT GENUINE · ' : kind === 'wait' ? 'CHECKING · जाँच · CHECKING · जाँच · ' : 'GENUINE · असली · %BRAND% · ';
  const mark = kind === 'bad' ? '<path class="mark" d="M50 50 78 78M78 50 50 78"/>' : kind === 'wait' ? '' : '<path class="mark" d="M47 65 58 76 81 52"/>';
  return `<div class="seal-wrap"><svg class="seal ${kind}" viewBox="0 0 128 128" role="img" aria-label="${kind === 'bad' ? 'Not genuine' : kind === 'wait' ? 'Checking' : 'Genuine'}">
    <defs><path id="sp-${kind}" d="M64 64m-46 0a46 46 0 1 1 92 0a46 46 0 1 1-92 0"/></defs>
    <circle class="r1" cx="64" cy="64" r="60"/><circle class="r2" cx="64" cy="64" r="35"/>
    <text><textPath href="#sp-${kind}" textLength="285">${words}</textPath></text>${mark}</svg></div>`;
}

export function showError(where, e, retry) {
  const box = typeof where === 'string' ? $(where) : where;
  if (box) {
    box.innerHTML = `<div class="err" role="alert">${esc(e?.message || e)}${retry ? '<div><button type="button" class="btn small ghost retry">Try again <span class="hi">फिर से</span></button></div>' : ''}</div>`;
    if (retry) box.querySelector('.retry').onclick = retry;
  } else toast(e?.message || String(e));
}

export function choices(el, options, { multi = false, value } = {}) {
  let picked = multi ? new Set(value || []) : value ?? null;
  el.innerHTML = options.map((o) => `<button type="button" data-v="${esc(o)}">${esc(o)}</button>`).join('');
  const paint = () => $$('button', el).forEach((b) => { const on = multi ? picked.has(b.dataset.v) : picked === b.dataset.v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (multi) { picked.has(b.dataset.v) ? picked.delete(b.dataset.v) : picked.add(b.dataset.v); } else picked = picked === b.dataset.v ? null : b.dataset.v;
    paint();
  });
  paint();
  return { get: () => (multi ? [...picked] : picked) };
}

export const BRANDS = ['Nothing (new)', 'Havells', 'Philips', 'Syska', 'Bajaj', 'Crompton', 'Wipro', 'Anchor', 'Polycab', 'Orient', 'Usha', 'Local brand', 'Other'];

if (embedded() && document.body) {
  try {
    embedBar({ role: 'retailer', status: 'approved', guess: true });
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const st = document.createElement('style'); st.textContent = '@view-transition { navigation: auto; }'; document.head.appendChild(st);
    }
  } catch { /* the real bar comes with the session */ }
}

const PRODUCT_SEL = '[data-product],[data-item],[data-unit]';
const refOf = (el) => ({ id: el.dataset.product || '', code: el.dataset.item || '', unit: el.dataset.unit || '', name: el.dataset.name || '' });
const openRef = (ref, opt) => import('./product.js').then((m) => m.openProduct(ref, opt));
document.addEventListener('click', (e) => {
  const el = e.target.closest?.(PRODUCT_SEL);
  if (!el || e.defaultPrevented) return;
  const inner = e.target.closest('button, a, input, select, textarea, label, summary');
  if (inner && inner !== el && el.contains(inner)) return;
  e.preventDefault();
  openRef(refOf(el));
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target.closest?.(PRODUCT_SEL);
  if (!el || el !== e.target || /^(A|BUTTON)$/.test(el.tagName)) return;
  e.preventDefault(); openRef(refOf(el));
});
try { const s = history.state?.pd; if (s && (s.id || s.code || s.unit)) openRef(s, { restore: true }); } catch { /* no state */ }
// A product row is a button for the keyboard and screen readers too.
// Marks any element as "opens this product". A row that holds its own buttons (+ Add, a fold) passes
// bare, so it is not a button around buttons; its picture or name is then the keyboard way in.
export const tapProduct = (p, bare = false) => (p?.id ? `data-product="${p.id}"` : p?.itemCode || p?.code ? `data-item="${esc(p.itemCode || p.code)}"` : '') + ` data-name="${esc(p?.name || '')}"` + (bare ? '' : ' tabindex="0" role="button"');
// A product's picture as a button that opens its page (for rows with their own buttons).
export const tapPic = (p, inner) => `<button type="button" class="cat-pic tap-pic" ${tapProduct(p, true)} aria-label="${esc(p?.name || 'Product')}: photos and details">${inner}</button>`;
