import { tapRoute } from './lib/taps.mjs';
import express from 'express';
import QRCode from 'qrcode';
import path from 'node:path';
import { mkdirSync, writeFileSync, existsSync, readFileSync, unlinkSync } from 'node:fs';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { open, settings, setSetting, DEFAULT_SETTINGS, DATA_DIR, audit, sqlNow, assignGroups } from './lib/db.mjs';
import * as R from './lib/rules.mjs';
import * as G from './lib/rewards.mjs';
import * as H from './lib/support.mjs';
import * as Cat from './lib/catalogue.mjs';
import * as A from './lib/auth.mjs';
import { isReviewPhone, reviewMay, REVIEW_NO } from './lib/review.mjs';
import * as Rep from './lib/reports.mjs';
import * as Sms from './lib/smsPhone.mjs';
import { saveSms, smsChoice } from './lib/smsSettings.mjs';
import * as Lab from './lib/labels.mjs';
import * as T from './lib/tables.mjs';
import * as K from './lib/kyc.mjs';
import { analytics, sleepingMembers } from './lib/analytics.mjs';
import { normalize, pretty, isWellFormed } from './lib/codes.mjs';
import { syncFromBi, startBridge, bridgeStatus, upsertShops, upsertProducts } from './lib/bridge.mjs';
import * as X from './lib/adminx.mjs';
import * as S from './lib/sales.mjs';
import * as V from './lib/gaps.mjs';
import * as P from './lib/products.mjs';
import * as Bo from './lib/boosts.mjs';
import * as Pk from './lib/pickup.mjs';
import * as Hd from './lib/razorpayx.mjs';
import { fullMap, forgetMap } from './lib/looks.mjs';
import * as PP from './lib/productPage.mjs';
import { mediaFile } from './lib/productMedia.mjs';
import { fill } from './lib/brand.mjs';
import { filledFiles, finish, pictures, sendPage } from './lib/pages.mjs';
import { refreshNames } from './lib/names.mjs';
import { shopList } from './lib/whereToBuy.mjs';
import { TEXT_SETTINGS, SETTING_RANGES } from './lib/db.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(here, 'public');
const UPLOADS = path.join(DATA_DIR, 'uploads');
const CATALOGUES = path.join(DATA_DIR, 'catalogues');
mkdirSync(UPLOADS, { recursive: true });
const PUBLIC_URL = (process.env.SCAN_PUBLIC_URL || `http://localhost:${process.env.PORT || 5400}`).replace(/\/$/, '');
const db = open();
Hd.ensure(db); Hd.startPolling(db);
X.ensure(db); // admin v3: label jobs, help desk unread/assign
A.checkOtpConfig();

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback'); // only a web tunnel on this same PC may say who the visitor is
app.set('json replacer', (k, v) => (typeof v === 'string' ? fill(v) : v)); // %FIRM% and the like become the company's words
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=()',
  });
  next();
});
// RazorpayX signs the exact bytes it sends: keep them for its webhook only.
app.use('/api', express.json({ limit: '64kb', verify: (req, _res, buf) => { if (req.originalUrl.startsWith('/api/razorpayx/payout-hook')) req.rawBody = Buffer.from(buf); } }));

// ---------- helpers ----------
const COOKIE = 'loy_session';
const cookieOf = (req) => (req.headers.cookie || '').split(';').map((s) => s.trim()).find((s) => s.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
function setCookie(req, res, token) {
  const secure = req.secure || PUBLIC_URL.startsWith('https');
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${180 * 86400}${secure ? '; Secure' : ''}`);
}
const userOf = (req) => (req._user !== undefined ? req._user : (req._user = V.actingUser(db, A.userForToken(cookieOf(req), db))));
const wrap = (fn) => async (req, res) => {
  try { const out = await fn(req, res); if (!res.headersSent) res.json(out ?? { ok: true }); }
  catch (e) { if (!e.status) console.error(e); res.status(e.status || 500).json({ ok: false, error: e.status ? e.message : 'Something went wrong. Try again.' }); }
};
// JSON or raw uploads only: a form posted from another site can't reach the API.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET') return next();
  const t = String(req.headers['content-type'] || '');
  if (t.startsWith('application/json') || t.startsWith('application/octet-stream') || t.startsWith('image/') || t.startsWith('application/pdf')) return next();
  res.status(415).json({ ok: false, error: 'Send JSON.' });
});
const REJECTED_MAY = new Set(['GET /api/my/distributors', 'POST /api/my/resubmit', 'GET /api/my/notices', 'POST /api/my/notices/read', 'POST /api/my/delete']);
const need = (...roles) => (req) => {
  const u = userOf(req);
  if (!u) throw R.httpErr(401, 'Please sign in.');
  const no = A.signInRefusal(u);
  if (no) throw R.httpErr(403, no);
  if (u.status === 'rejected' && !REJECTED_MAY.has(`${req.method} ${req.originalUrl.split('?')[0]}`)) throw R.httpErr(403, 'Your details need a fix first. Open the app to see what to change.');
  if (roles.length && !roles.includes(u.role)) throw R.httpErr(403, 'This is not open to your account.');
  return u;
};
app.use('/api', (req, res, next) => {
  const u = userOf(req);
  if (u && isReviewPhone(u.phone) && !reviewMay(req.method, req.originalUrl.split('?')[0])) return res.status(403).json({ ok: false, error: REVIEW_NO });
  next();
});
// Staff: only sales, warranty check, the shop's numbers and the bell. Never cash-out, KYC or staff.
app.use('/api', (req, res, next) => {
  const u = userOf(req); const p = req.originalUrl.split('?')[0];
  if (u && (u.staff || u.role === 'staff') && !(u.staff && V.staffMay(req.method, p)) && !(req.method === 'GET' && p === '/api/me') && !(req.method === 'POST' && p === '/api/logout')) {
    return res.status(403).json({ ok: false, error: u.staff ? 'Only the shop owner can do this.' : 'Your shop is not active in %APP% Loyalty. Ask the shop owner.' });
  }
  next();
});
const publicStaff = (u) => ({
  staff: { id: u.staff.id, name: u.staff.name, phone: u.staff.phone },
  id: u.id, role: u.role, name: u.shop_name || u.name, phone: u.staff.phone || '', status: u.status, pin: '', town: u.town,
  shopName: u.shop_name, upi: '', hasPan: false, consentOffers: false, referralCode: null, referredBy: false, profile: {},
});
const publicUser = (u) => u && (u.staff ? publicStaff(u) : {
  ...(u.role === 'admin' ? { adminLevel: u.admin_level === 'owner' ? 'owner' : 'staff' } : {}),
  ...(u.status === 'rejected' && u.note ? { rejectReason: u.note } : {}),
  id: u.id, role: u.role, name: u.name, phone: u.phone.startsWith('bi-') ? '' : u.phone, status: u.status, pin: u.pin, town: u.town,
  shopName: u.shop_name, upi: u.upi, hasPan: !!u.pan, consentOffers: !!u.consent_offers, referralCode: u.referral_code, referredBy: !!u.referred_by,
  profile: JSON.parse(u.profile || '{}'),
});
const geoOf = (b) => (Number.isFinite(+b?.lat) && Number.isFinite(+b?.lng) && b.lat !== null && b.lat !== '' ? { lat: +b.lat, lng: +b.lng, acc: b.acc != null && b.acc !== '' && Number.isFinite(+b.acc) ? +b.acc : null } : null);
const clip = (v, n = 80) => String(v ?? '').trim().slice(0, n);

// Wrong codes and OTP asks, per IP, in memory.
const hits = new Map();
function limit(key, max, windowMs) {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now - h.start > windowMs) { hits.set(key, { start: now, n: 1 }); return; }
  if (++h.n > max) throw R.httpErr(429, 'Too many tries. Wait a few minutes.');
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.start > 3600e3) hits.delete(k); }, 600e3).unref();
app.post('/t/tap', express.text({ type: () => true, limit: '1kb' }), tapRoute(path.join(DATA_DIR, 'wa-taps.json'), limit));

app.get('/.well-known/assetlinks.json', (req, res) => {
  try { // a company with its own Android app puts its assetlinks.json in the data folder
    const body = readFileSync(path.join(DATA_DIR, 'assetlinks.json'), 'utf8');
    JSON.parse(body);
    res.set('Cache-Control', 'public, max-age=300').type('application/json').send(body);
  } catch { res.status(404).json([]); }
});

// ---------- pages ----------
const page = (file) => (req, res) => sendPage(res, file);
pictures(app);
app.get('/', page('index.html'));
app.get('/q/:code', page('q.html'));
app.get(['/scan', '/login', '/join', '/me', '/rewards', '/privacy', '/terms', '/check', '/sales', '/pending', '/notices', '/staff', '/replacements', '/products'], (req, res) => sendPage(res, req.path.replace(/\W/g, '') + '.html'));
app.get(['/admin', '/admin/*'], (req, res, next) => (req.path.startsWith('/admin/labels/') ? next() : sendPage(res, 'admin.html')));
app.use('/photos', express.static(path.join(DATA_DIR, 'photos'), { maxAge: '7d' }));
app.get('/media/:code/:file', (req, res) => {
  const f = mediaFile(req.params.code, req.params.file);
  if (!f) return res.status(404).type('text').send('Not found');
  res.set('Cache-Control', 'public, max-age=86400').type(f.endsWith('.glb') ? 'model/gltf-binary' : path.extname(f)).sendFile(f, { dotfiles: 'allow' });
});
// The 3D viewer page: the models are Draco-packed, and the decoder runs as WebAssembly in a worker,
// so this one page (and nothing else) also allows wasm and a blob: worker.
app.get('/view3d', (req, res) => {
  res.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  sendPage(res, 'view3d.html');
});
// Every product code with its picture (lib/looks.mjs): no product without a picture.
app.get('/looks/map.json', (req, res) => res.type('json').set('Cache-Control', 'public, max-age=600').send(fullMap(db)));
const LOOK_NAMES = ['showroom', 'poster', 'passbook', 'shop', 'site'];
const SKINS = { shop: 'passbook', site: 'passbook' };
export const roleLook = (role) => (role === 'electrician' ? 'site' : ['retailer', 'partner', 'stockist', 'staff'].includes(role) ? 'shop' : null);
app.get('/js/look.js', (req, res) => {
  const u = userOf(req);
  const who = u ? roleLook(u.staff ? 'staff' : u.role) : null;
  const def = who || LOOK_NAMES[(Math.round(Number(settings(db).look)) || 1) - 1] || 'showroom';
  res.type('js').set('Cache-Control', 'no-cache').set('Vary', 'Cookie, User-Agent').send(`(function(){var L=${JSON.stringify(LOOK_NAMES)},K=${JSON.stringify(SKINS)},d=${JSON.stringify(def)},m=${who ? 1 : 0},q=(location.search.match(/[?&]look=([a-z]+)/)||[])[1],s;
if(/AvatarShopApp/.test(navigator.userAgent))s='shop';else{
try{if(m&&!localStorage.getItem('loy.look.m2')){if(localStorage.getItem('loy.look')==='showroom')localStorage.removeItem('loy.look');localStorage.setItem('loy.look.m2','1')}
if(L.indexOf(q)>=0)localStorage.setItem('loy.look',q);s=localStorage.getItem('loy.look')}catch(e){s=q}}
s=L.indexOf(s)>=0?s:d;var h=document.documentElement;h.dataset.look=K[s]||s;h.dataset.skin=s;})();`);
});
app.use(filledFiles);
app.use(express.static(PUB, { maxAge: process.env.SCAN_DEV === '1' ? 0 : '1h', index: false,
  setHeaders: (res, file) => { if (/\.(m?js|css)$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); } }));
app.get('/healthz', (req, res) => {
  const at = new Date().toISOString();
  res.set('Cache-Control', 'no-store');
  try {
    db.prepare('SELECT 1 FROM settings LIMIT 1').get();
    const otp = A.otpConfig();
    res.json({ ok: true, at, db: true, otp: { mode: otp.mode || null, ok: !otp.problem }, ...(otp.mode === 'phone' ? { smsPhone: Sms.health(db) } : {}) });
  } catch (e) { console.error('[healthz] database:', e.message); res.status(503).json({ ok: false, at, db: false }); }
});

const fromBi = (req) => {
  const want = process.env.SCAN_BRIDGE_SECRET;
  if (!want) throw R.httpErr(503, 'The link with %APP% is not set up on this server.');
  const a = createHash('sha256').update(String(req.headers['x-scan-secret'] || '')).digest();
  const b = createHash('sha256').update(want).digest();
  if (!timingSafeEqual(a, b)) throw R.httpErr(401, 'Wrong key.');
};
app.get('/api/bridge/replacements', wrap((req) => { fromBi(req); return Pk.waitingCounts(db); }));
app.post('/api/bridge/sms-notice', wrap((req) => { fromBi(req); const b = req.body || {}; return Sms.notify(db, { to: String(b.to || '').replace(/\D/g, '').slice(-10), body: String(b.body || ''), kind: 'owner_alert' }); }));
app.get('/api/bridge/sms-notice/status', wrap((req) => { fromBi(req); return { ok: true, rows: Sms.noticeStatus(db, String(req.query.ids || '').split(',')) }; }));
app.get('/api/bridge/replacements/shop', wrap((req) => { fromBi(req); return Pk.waitingFor(db, req.query.key); }));
app.post('/api/bridge/replacements/collect', wrap((req) => {
  fromBi(req); const b = req.body || {};
  return Pk.collect(db, { key: b.key, ids: b.ids, cn: b.cn, parcel: b.parcel, by: b.by, lat: b.lat, lng: b.lng });
}));

// ---------- sign-in ----------
app.get('/api/me', wrap((req) => {
  const s = settings(db);
  return { ok: true, user: publicUser(userOf(req)), rules: pickRules(s), dev: A.showCodes() };
}));
const pickRules = (s) => ({ defaultWarrantyMonths: s.defaultWarrantyMonths, defaultGuaranteeMonths: s.defaultGuaranteeMonths, saleBackdateDays: s.saleBackdateDays, minPayout: s.minPayout, retailerNowPct: s.retailerNowPct, electricianNowPct: s.electricianNowPct, holdDays: s.holdDays, holdPoints: Number(s.holdPoints) === 1 ? 1 : 0, claimMode: Number(s.claimMode) === 1 ? 1 : 0, officePhone: /^\d{10}$/.test(String(s.officePhone)) ? String(s.officePhone) : '', approvalTime: String(s.approvalTime || '') });

app.post('/api/otp', wrap(async (req, res) => {
  limit(`otp:${req.ip}`, 20, 3600e3);
  try { return await A.sendOtp(req.body?.phone, db); }
  catch (e) {
    // Too soon or too many for this number (lib/auth.mjs): haveCode = the code already sent still works.
    if (e.status === 429 && e.retryInSec) { res.status(429).json({ ok: false, error: e.message, haveCode: !!e.haveCode, retryInSec: e.retryInSec }); return; }
    throw e;
  }
}));

const ROLES_SELF = ['retailer', 'electrician', 'stockist', 'partner'];
app.post('/api/login', wrap((req, res) => {
  const b = req.body || {};
  const phone = A.checkOtp(b.phone, b.otp, db, Date.now(), { consume: false });
  const want = isReviewPhone(phone) ? 'electrician' : ROLES_SELF.includes(b.role) ? b.role : null;
  const all = db.prepare("SELECT * FROM users WHERE phone=? AND deleted_at IS NULL AND role<>'customer'").all(phone);
  const mine = all.filter((u) => !A.signInRefusal(u));
  const shut = (want ? all.filter((u) => u.role === want) : all).find((u) => A.signInRefusal(u));
  if (shut && (want || !mine.length)) throw R.httpErr(403, A.signInRefusal(shut));
  let user = want ? mine.find((u) => u.role === want) : mine.length === 1 ? mine[0] : null;
  if (!user && !want && mine.length > 1) {
    // Several accounts on one phone: sign in to the busiest kind first.
    user = ['admin', 'godown', 'electrician', 'retailer', 'partner', 'stockist', 'staff'].map((r) => mine.find((u) => u.role === r)).find(Boolean);
  }
  if (!user && isReviewPhone(phone)) throw R.httpErr(404, 'The demo account is not set up.'); // never joins by itself
  if (!user) {
    if (!want) throw R.httpErr(404, 'No %BRAND% account on this number. Join as a shop or an electrician. Shop staff: ask your shop owner to add you.');
    const role = want;
    const j = b.join || {};
    if (!clip(j.name)) throw R.httpErr(400, 'Fill in your name first.');
    if (j.consent !== true) throw R.httpErr(400, 'Please tick that you agree to how we use your details.');
    const profile = role === 'electrician'
      ? { years: clip(j.years, 10), team: clip(j.team, 10), jobs: (Array.isArray(j.jobs) ? j.jobs : []).map((x) => clip(x, 30)).slice(0, 6), brands: (Array.isArray(j.brands) ? j.brands : []).map((x) => clip(x, 30)).slice(0, 8), areas: clip(j.areas, 120) }
      : R.SHOP_ROLES.includes(role) ? { gstin: clip(j.gstin, 20).toUpperCase(), counter: clip(j.counter, 40) } : {};
    const geo = geoOf(j);
    A.useOtp(phone, b.otp, db);
    const id = db.prepare(`INSERT INTO users(role, phone, name, status, pin, town, shop_name, lat, lng, profile, consent_offers, referral_code)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(role, phone, clip(j.name, 60), 'pending', clip(j.pin, 6), clip(j.town, 40), clip(j.shopName, 80),
      geo?.lat ?? null, geo?.lng ?? null, JSON.stringify(profile), j.offers ? 1 : 0, null).lastInsertRowid;
    user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    if (R.SHOP_ROLES.includes(role) && Array.isArray(j.distributors) && j.distributors.length) V.setMemberDistributors(db, user, j.distributors.slice(0, 5), `user:${id}`);
    audit(`user:${id}`, 'joined', { role });
  } else A.useOtp(phone, b.otp, db);
  setCookie(req, res, A.startSession(user.id, db));
  return { ok: true, user: publicUser(V.actingUser(db, user)), others: mine.filter((u) => u.id !== user.id).map((u) => u.role) };
}));
app.post('/api/logout', wrap((req, res) => { A.endSession(cookieOf(req), db); res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0`); return { ok: true }; }));

const safeNext = (n) => (typeof n === 'string' && /^\/(?![\/\\])[\w\-./?=&#%]*$/.test(n) && !n.includes('//') ? n : null);
function ssoRetailer(p, now = Date.now()) {
  const ledger = clip(p.ledger, 120), firm = clip(p.firm, 60);
  if (!ledger) throw R.httpErr(400, 'This sign-in link has no shop.');
  const key = `${firm}|${ledger}`;
  const mobile = A.cleanPhone(p.mobile);
  let u = db.prepare("SELECT * FROM users WHERE role='retailer' AND shop_key=? AND deleted_at IS NULL ORDER BY id LIMIT 1").get(key)
    || (mobile && db.prepare("SELECT * FROM users WHERE role='retailer' AND phone=? AND deleted_at IS NULL").get(mobile));
  if (u?.status === 'blocked') throw R.httpErr(403, 'This shop is blocked in %APP% Loyalty. Call %FIRM%.');
  if (!u) {
    const phone = mobile || `shop-${createHash('sha256').update(key).digest('hex').slice(0, 16)}`;
    const id = db.prepare("INSERT INTO users(role, phone, name, status, town, shop_name, shop_key, approved_by, approved_at, profile) VALUES ('retailer',?,?,'approved',?,?,?,'%APP%',?,'{}')")
      .run(phone, clip(p.name || ledger, 60), clip(p.town, 40), ledger, key, sqlNow(now)).lastInsertRowid;
    u = db.prepare('SELECT * FROM users WHERE id=?').get(id);
    audit('sso', 'joined', { role: 'retailer', id, shopKey: key });
  } else {
    if (!u.shop_key) db.prepare('UPDATE users SET shop_key=? WHERE id=?').run(key, u.id);
    if (u.status !== 'approved') R.approve(db, u.id, '%APP%', { shopKey: key, now });
    u = db.prepare('SELECT * FROM users WHERE id=?').get(u.id);
  }
  audit(`user:${u.id}`, 'sso.login', { shopKey: key });
  return u;
}
// A failed link shows a plain page with the reason and a way back, never raw error text.
const htmlEsc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const ssoErrorPage = (msg) => finish(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>%APP% Loyalty</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;padding:40px 16px;background:#f6f5f1;color:#1c1b19}main{max-width:420px;margin:0 auto}h1{font-size:20px}a{color:#0b5cad}</style></head>
<body><main><h1>Could not sign you in</h1><p>${htmlEsc(msg)}</p><p><a href="/">Open %APP% Loyalty</a></p></main></body></html>`);
// A company with its own Android apps puts them in <data>/apps under these names.
const APP_FILES = ['shop.apk', 'loyalty.apk'];
const appFile = (f) => { const p = APP_FILES.includes(f) ? path.join(DATA_DIR, 'apps', f) : ''; return p && existsSync(p) ? p : ''; };
app.get('/get/:file', (req, res) => {
  const file = appFile(req.params.file);
  if (!file) return res.status(404).type('text').set('Cache-Control', 'no-store').send('Not found');
  res.set('Cache-Control', 'no-cache').type('application/vnd.android.package-archive');
  res.download(file, req.params.file, { dotfiles: 'allow' });
});
const getAppPage = (again) => finish(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#7a4788"><title>Get the new %APP% shop app</title>
<style>@font-face{font-family:Archivo;src:url(/fonts/archivo-latin.woff2) format("woff2");font-weight:100 900;font-display:swap}
body{margin:0;background:#f3f4f8;color:#1c1d24;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.band{background:linear-gradient(135deg,#8f5a9d,#3f2a6b);color:#fff;padding:28px 20px 60px;border-radius:0 0 28px 28px}
.band h1{font:800 24px/1.2 Archivo,system-ui,sans-serif;margin:0 auto;max-width:440px}.band p{margin:10px auto 0;max-width:440px;opacity:.92}
main{max-width:440px;margin:-38px auto 32px;padding:0 16px}.card{background:#fff;border-radius:18px;padding:20px;box-shadow:0 1px 2px rgba(28,29,36,.06),0 8px 24px rgba(28,29,36,.07)}
ol{margin:0;padding-left:22px}li{margin:0 0 12px}.hi{display:block;color:#5b5e6b;font-size:14px}
.btn{display:flex;align-items:center;justify-content:center;text-decoration:none;font-weight:700;border-radius:14px;padding:12px 16px;margin-top:12px;min-height:50px;box-sizing:border-box;text-align:center}
.go{background:#7a4788;color:#fff}.line{border:1.5px solid #cfc8dc;color:#3f2a6b;background:#fff}.small{font-size:13px;color:#5b5e6b;margin:14px 0 0}
a:focus-visible{outline:3px solid #3f2a6b;outline-offset:2px}</style></head><body>
<header class="band"><h1>Open Loyalty inside the %APP% shop app</h1><p>Your app is an older version, so Loyalty opened in Chrome. Install the new app once, and points, sales and warranty checks open right inside it.<span class="hi" style="color:#efe6f4">आपका ऐप पुराना है। नया ऐप एक बार डालें, फिर Loyalty ऐप के अंदर ही खुलेगा।</span></p></header>
<main><div class="card"><ol>
<li>Tap <b>Get the new app</b>.<span class="hi">नीचे "नया ऐप लें" दबाएँ।</span></li>
<li>When it has downloaded, open the file and tap <b>Update</b>. If the phone asks, allow installs from Chrome.<span class="hi">डाउनलोड होने पर फ़ाइल खोलें और "अपडेट" दबाएँ।</span></li>
<li>Open <b>%APP% shop</b> and tap <b>Loyalty</b> again.<span class="hi">%APP% shop खोलें और फिर से Loyalty दबाएँ।</span></li></ol>
<a class="btn go" href="/get/shop.apk">Get the new app · नया ऐप लें</a>
<a class="btn line" href="${htmlEsc(again)}">Continue in Chrome this time</a>
<p class="small">The update keeps your sign-in and your orders. The Chrome link works for 2 minutes.</p></div></main></body></html>`);
app.get('/sso', (req, res) => {
  try {
    const p = A.verifySso(req.query.t, process.env.SCAN_BRIDGE_SECRET);
    const ua = String(req.headers['user-agent'] || '');
    if (p.kind === 'retailer' && req.query.here !== '1' && /Android/i.test(ua) && !/AvatarShopApp/i.test(ua) && appFile('shop.apk')) {
      const q = new URLSearchParams({ t: String(req.query.t) });
      if (req.query.next) q.set('next', String(req.query.next));
      q.set('here', '1');
      return res.type('html').set('Cache-Control', 'no-store').send(getAppPage(`/sso?${q}`));
    }
    A.useSsoOnce(db, p);
    if (p.kind === 'retailer') {
      const u = ssoRetailer(p);
      setCookie(req, res, A.startSession(u.id, db));
      return res.redirect(safeNext(req.query.next) || '/me');
    }
    const phone = `bi-${String(p.bi).replace(/[^\w-]/g, '').slice(0, 40)}`;
    let u = db.prepare("SELECT * FROM users WHERE role='admin' AND phone=?").get(phone);
    if (!u) { db.prepare("INSERT INTO users(role, phone, name, status, approved_by, approved_at, admin_level) VALUES ('admin',?,?,'approved','%APP%',?,'owner')").run(phone, clip(p.name, 60), sqlNow()); u = db.prepare("SELECT * FROM users WHERE role='admin' AND phone=?").get(phone); }
    else if (u.status !== 'approved') throw R.httpErr(403, 'This admin was blocked.');
    setCookie(req, res, A.startSession(u.id, db));
    res.redirect('/admin');
  } catch (e) {
    if (!e.status) console.error('[sso]', e);
    res.status(e.status || 500).type('html').set('Cache-Control', 'no-store').send(ssoErrorPage(e.status ? e.message : 'Something went wrong. Open %APP% Loyalty from the app again.'));
  }
});

app.post('/api/profile', wrap((req) => {
  const u = need()(req); const b = req.body || {};
  const upi = b.upi !== undefined ? clip(b.upi, 60) : u.upi;
  if (upi && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upi)) throw R.httpErr(400, 'A UPI ID looks like name@bank.');
  if (b.name !== undefined && !clip(b.name, 60).trim()) throw R.httpErr(400, 'Type your name.');
  const pan = b.pan !== undefined ? clip(b.pan, 10).toUpperCase() : u.pan;
  if (pan && !/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) throw R.httpErr(400, 'A PAN looks like ABCDE1234F.');
  db.prepare('UPDATE users SET name=?, pin=?, town=?, upi=?, pan=?, consent_offers=? WHERE id=?')
    .run(b.name !== undefined ? clip(b.name, 60) : u.name, b.pin !== undefined ? clip(b.pin, 6) : u.pin, b.town !== undefined ? clip(b.town, 40) : u.town, upi, pan, b.offers !== undefined ? (b.offers ? 1 : 0) : u.consent_offers, u.id);
  K.profileChanged(db, u.id, { upi, pan });
  return { ok: true, user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)) };
}));

// Delete my data (DPDP): personal details are wiped; counts stay without a name.
app.post('/api/my/delete', wrap((req, res) => {
  const u = need()(req);
  if (u.role === 'admin') throw R.httpErr(400, 'Admins are removed from the admin page.');
  db.transaction(() => {
    db.prepare(`UPDATE users SET name='', phone=?, pin='', town='', shop_name='', lat=NULL, lng=NULL, profile='{}', upi='', pan='', consent_offers=0, deleted_at=? WHERE id=?`).run(`deleted-${u.id}`, sqlNow(), u.id);
    db.prepare("UPDATE warranties SET answers='{}', bill_photo=NULL, install_photo=NULL, lat=NULL, lng=NULL WHERE customer_id=?").run(u.id);
    db.prepare('UPDATE scans SET lat=NULL, lng=NULL, ip=\'\', ua=\'\' WHERE user_id=?').run(u.id);
    db.prepare("UPDATE gift_orders SET ship_name='', ship_phone='', address='' WHERE user_id=?").run(u.id);
    db.prepare("DELETE FROM complaint_replies WHERE complaint_id IN (SELECT id FROM complaints WHERE customer_id=? AND kind='ticket')").run(u.id);
    db.prepare("UPDATE complaints SET problem='(deleted)', photo=NULL WHERE customer_id=? AND kind='ticket'").run(u.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    db.prepare('DELETE FROM member_notes WHERE user_id=?').run(u.id);
    K.wipe(db, u.id); // the KYC row and every KYC photo
  })();
  audit(`user:${u.id}`, 'deleted own data');
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0`);
  return { ok: true };
}));

// ---------- scanning ----------
app.post('/api/scan', wrap((req) => {
  const b = req.body || {};
  const u = userOf(req);
  if (!u) limit(`guest:${req.ip}`, 60, 60e3);
  const code = R.resolveCode(db, b.code);
  if (!isWellFormed(code) || !db.prepare('SELECT 1 FROM codes WHERE code=?').get(code)) limit(`bad:${req.ip}`, 30, 600e3);
  const out = R.scan(db, { raw: b.code, user: u, geo: geoOf(b), pin: clip(b.pin, 6), ua: req.headers['user-agent'] || '', ip: req.ip });
  if (u?.staff) db.prepare('UPDATE scans SET staff_id=? WHERE id=(SELECT MAX(id) FROM scans WHERE user_id=?)').run(u.staff.id, u.id);
  return { ok: true, ...out, pretty: out.printed || (out.code && isWellFormed(out.code) ? pretty(out.code) : out.code), user: publicUser(u) };
}));

// A photo from the phone: only JPG, PNG or WebP, saved under a random name.
function checkImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 500) throw R.httpErr(400, 'Choose a photo.');
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8, isPng = buf[0] === 0x89 && buf[1] === 0x50, isWebp = buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  if (!isJpg && !isPng && !isWebp) throw R.httpErr(400, 'Send a JPG, PNG or WebP photo.');
  return { ext: isJpg ? 'jpg' : isPng ? 'png' : 'webp', hash: createHash('sha256').update(buf).digest('hex') };
}
function saveImage(buf, prefix, ext = checkImage(buf).ext) {
  const name = `${prefix}-${randomBytes(16).toString('hex')}.${ext}`;
  writeFileSync(path.join(UPLOADS, name), buf);
  return { name };
}
const owner = (req) => { const u = need(...R.SHOP_ROLES)(req); if (u.staff) throw R.httpErr(403, 'Only the shop owner can do this.'); return u; };
app.get('/api/my/staff', wrap((req) => { const u = owner(req); return { ok: true, staff: V.listStaff(db, u.id), max: V.STAFF_MAX }; }));
// Add staff: step 1 sends an OTP to the staff phone (the usual OTP path), step 2 checks it.
app.post('/api/my/staff/otp', wrap(async (req) => {
  const u = owner(req); limit(`staffotp:${u.id}`, 15, 3600e3);
  const phone = V.checkNewStaff(db, u, req.body || {});
  const r = await A.sendOtp(phone, db);
  return { ok: true, phone, ...(r.devOtp ? { devOtp: r.devOtp } : {}) };
}));
app.post('/api/my/staff', wrap((req) => {
  const u = owner(req); const b = req.body || {};
  V.checkNewStaff(db, u, b);
  A.checkOtp(b.phone, b.otp, db);
  return V.addStaff(db, u, b);
}));
app.post('/api/my/staff/:id', wrap((req) => V.renameStaff(db, owner(req), req.params.id, req.body?.name)));
app.post('/api/my/staff/:id/remove', wrap((req) => V.removeStaff(db, owner(req), req.params.id)));

app.get('/api/distributors', wrap((req) => { limit(`dist:${req.ip}`, 120, 3600e3); return { ok: true, rows: V.listDistributors(db).map(({ id, name, code, town, district }) => ({ id, name, code, town, district })) }; }));
app.get('/api/where-to-buy', wrap((req, res) => { limit(`wtb:${req.ip}`, 60, 3600e3); res.set('Cache-Control', 'private, max-age=1800'); return { ok: true, ...shopList() }; }));
app.get('/api/my/distributors', wrap((req) => ({ ok: true, rows: V.memberDistributors(db, need(...R.SHOP_ROLES)(req).id) })));
app.post('/api/my/distributors', wrap((req) => { const u = owner(req); return V.setMemberDistributors(db, u, req.body?.ids, `user:${u.id}`); }));

app.post('/api/stock', wrap((req) => { const u = need('stockist')(req); limit(`stock:${u.id}`, 300, 3600e3); return V.receiveStock(db, u, req.body?.codes ?? req.body?.code); }));
app.get('/api/my/stock', wrap((req) => V.myStock(db, need('stockist')(req))));

app.get('/api/my/banners', wrap((req) => ({ ok: true, rows: V.myBanners(db, need(...R.EARNER_ROLES)(req)) })));
app.get('/api/banner/:id/image', (req, res) => {
  try {
    need()(req);
    const b = db.prepare("SELECT image FROM banners WHERE id=? AND image<>''").get(+req.params.id);
    const f = b && path.join(UPLOADS, path.basename(b.image));
    if (!f || !existsSync(f)) return res.status(404).send('Not found');
    res.set('Cache-Control', 'private, max-age=86400'); res.sendFile(f);
  } catch (e) { res.status(e.status || 500).send(e.status ? e.message : 'Error'); }
});
app.get('/api/my/notices', wrap((req) => V.myNotices(db, need(...R.EARNER_ROLES)(req))));
app.post('/api/my/notices/read', wrap((req) => V.markRead(db, need(...R.EARNER_ROLES)(req), req.body?.ids ?? 'all')));

// Pending or rejected: edit the details and send them again.
app.post('/api/my/resubmit', wrap((req) => {
  const u = need(...R.EARNER_ROLES)(req); limit(`resub:${u.id}`, 20, 3600e3);
  const out = V.resubmit(db, u, req.body || {});
  return { ok: true, user: publicUser(out.user) };
}));

// ---------- sales and warranty (the shop records the sale) ----------
const retailer = need(...R.SHOP_ROLES); // retailer, channel partner, stockist (sales.mjs checks who may sell)
app.post('/api/sale/check', wrap((req) => S.checkUnit(db, retailer(req), req.body?.code)));
app.post('/api/sale', wrap((req) => {
  const u = retailer(req); const b = req.body || {};
  limit(`sale:${u.id}`, 120, 3600e3);
  return S.recordSale(db, u, { codes: b.codes, code: b.code, phone: b.phone, phone2: b.phone2, name: b.name, saleDate: b.saleDate, remarks: b.remarks, geo: geoOf(b) }, { ua: req.headers['user-agent'] || '', ip: req.ip });
}));
app.get('/api/my/replacements', wrap((req) => Pk.myLines(db, need(...R.SELLER_ROLES)(req))));
app.get('/api/my/replacements/products', wrap((req) => { need(...R.SELLER_ROLES)(req); return { ok: true, products: Pk.replaceableProducts(db) }; }));
app.post('/api/my/replacements', wrap((req) => { const u = need(...R.SELLER_ROLES)(req); limit(`repl:${u.id}`, 60, 3600e3); const b = req.body || {}; return Pk.addHandLines(db, u, { items: b.items, writtenOn: b.writtenOn, note: b.note, otherBrand: b.otherBrand }); }));
app.post('/api/my/replacements/given/check', wrap((req) => S.checkGiven(db, need(...R.SELLER_ROLES)(req), req.body?.code)));
app.post('/api/my/replacements/given', wrap((req) => { const u = need(...R.SELLER_ROLES)(req); limit(`repl:${u.id}`, 60, 3600e3); const b = req.body || {}; return S.recordGiven(db, u, { codes: b.codes, writtenOn: b.writtenOn, note: b.note }); }));
app.post('/api/my/replacements/:id/remove', wrap((req) => Pk.removeLine(db, need(...R.SELLER_ROLES)(req), req.params.id)));
app.post('/api/replace', wrap((req) => S.replace(db, need(...R.SELLER_ROLES, 'admin')(req), { old: req.body?.old, neu: req.body?.new, remarks: req.body?.remarks })));
app.post('/api/replace/other', wrap((req) => { const u = need(...R.SELLER_ROLES)(req); limit(`repl:${u.id}`, 60, 3600e3); return S.replaceOther(db, u, { old: req.body?.old, brand: req.body?.brand, remarks: req.body?.remarks }); }));
app.get('/api/warranty-check', wrap((req) => {
  const u = need(...R.SELLER_ROLES, 'admin')(req);
  limit(`wcheck:${u.id}`, 300, 3600e3);
  return S.lookup(db, u, { code: req.query.code, phone: req.query.phone });
}));
app.get('/api/my/warranties', wrap((req) => S.history(db, retailer(req), { status: req.query.status, q: req.query.q, from: req.query.from, to: req.query.to, view: req.query.view })));
app.get('/api/my/dashboard', wrap((req) => S.dashboard(db, retailer(req), req.query.month)));

// ---------- my pages ----------
app.get('/api/my/wallet', wrap((req) => {
  const u = need(...R.EARNER_ROLES)(req); const k = K.rowOf(db, u.id);
  return { ok: true, status: u.status, ...R.wallet(db, u.id), kyc: { status: k?.status || 'none', reason: k?.reason || '', pref: k?.pref || '', needed: Number(settings(db).kycForPayout) === 1, block: K.payoutBlock(db, u) },
    // A shop may take money (not only a bill credit) once RazorpayX payouts are live.
    money: u.role === 'electrician' || Hd.live(), dest: k?.pref === 'bank' && k.account_no ? `${k.bank_name || 'Bank'} ${K.maskTail(k.account_no)}` : k?.upi || u.upi || '' };
}));
// KYC & payout details (lib/kyc.mjs). Photos go one by one as they are picked; the form is sent last.
app.get('/api/my/kyc', wrap((req) => {
  const u = need(...R.EARNER_ROLES)(req);
  return { ok: true, needed: Number(settings(db).kycForPayout) === 1, upi: u.upi || '', hasPan: !!u.pan, kyc: K.view(K.rowOf(db, u.id)), consent: { text: K.CONSENT_TEXT, hi: K.CONSENT_HI, ver: K.CONSENT_VER }, name: u.name };
}));
app.post('/api/my/kyc/photo', express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' }), wrap((req) => {
  const u = need(...R.EARNER_ROLES)(req); limit(`kycphoto:${u.id}`, 40, 3600e3);
  return K.savePhoto(db, u.id, String(req.query.kind || ''), req.body);
}));
// The short way: only where to pay (the account's name is not checked: RazorpayX charges for it).
app.post('/api/my/payto', wrap(async (req) => {
  const u = need(...R.EARNER_ROLES)(req); limit(`payto:${u.id}`, 10, 3600e3);
  K.savePayTo(db, u, req.body || {});
  const bank = await Hd.checkName(db, u.id).catch(() => null);
  return { ok: true, bank, kyc: K.view(K.rowOf(db, u.id)) };
}));
app.post('/api/my/kyc', wrap((req) => { const u = need(...R.EARNER_ROLES)(req); limit(`kyc:${u.id}`, 20, 3600e3); return K.submit(db, u, req.body || {}); }));
app.get('/api/my/kyc-file/:name', (req, res) => {
  try {
    const u = need(...R.EARNER_ROLES)(req);
    if (!K.ownsFile(db, u.id, req.params.name)) return res.status(K.filePath(req.params.name) ? 403 : 404).send('Not yours');
    const f = K.filePath(req.params.name);
    if (!f) return res.status(404).send('Not found');
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.sendFile(f);
  } catch (e) { res.status(e.status || 500).send(e.status ? e.message : 'Error'); }
});
app.post('/api/my/payout', wrap(async (req) => {
  const u = need(...R.EARNER_ROLES)(req); const how = req.body?.how === 'money' ? 'money' : '';
  if (how && u.role !== 'electrician' && !Hd.live()) throw R.httpErr(409, 'Payment to UPI or bank is not open yet. Use the bill credit.');
  if ((how || u.role === 'electrician') && K.rowOf(db, u.id)?.bank_check === '') await Hd.checkName(db, u.id).catch(() => null);
  if (db.prepare("SELECT 1 FROM payouts WHERE user_id=? AND status IN ('requested','approved','on_hold')").get(u.id)) throw R.httpErr(409, 'Your last cash-out is still being paid. Ask again after it is done.');
  return R.requestPayout(db, u, Date.now(), { how });
}));
app.get('/api/my/claims', wrap((req) => {
  const u = need(...R.EARNER_ROLES)(req); const s = settings(db);
  return { ok: true, claimMode: Number(s.claimMode) === 1 ? 1 : 0, maxQty: s.claimMaxQty, products: R.claimProducts(db, u.role, s), rows: R.myClaims(db, u.id) };
}));
app.post('/api/my/claims', express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' }), wrap((req) => {
  const u = need(...R.EARNER_ROLES)(req);
  limit(`claim:${u.id}`, 30, 3600e3);
  const q = req.query || {};
  const img = checkImage(req.body);
  // The file is written only once every check has passed (no orphan photos).
  return R.submitClaim(db, u, { productId: q.productId, qty: q.qty, shop: clip(q.shop, 80), billNo: clip(q.billNo, 40), photoHash: img.hash, savePhoto: () => saveImage(req.body, `claim-${u.id}`, img.ext).name });
}));
// Gifts, badges, leaderboard and the points calculator (lib/rewards.mjs): every
// number is worked out here; the phone only says which gift or product.
app.get('/api/my/gifts', wrap((req) => {
  const u = need(...R.EARNER_ROLES)(req);
  return { ok: true, status: u.status, available: R.wallet(db, u.id).available, gifts: G.listGifts(db), orders: G.myGifts(db, u.id), name: u.shop_name || u.name, phone: u.phone.startsWith('bi-') ? '' : u.phone, pin: u.pin };
}));
app.post('/api/my/gifts', wrap((req) => {
  const u = need(...R.EARNER_ROLES)(req); const b = req.body || {};
  limit(`gift:${u.id}`, 20, 3600e3);
  return G.requestGift(db, u, { giftId: b.giftId, shipName: clip(b.name, 60), shipPhone: clip(b.phone, 15), address: clip(b.address, 300), pin: clip(b.pin, 6) });
}));
app.get('/api/my/badges', wrap((req) => { const u = need(...R.EARNER_ROLES)(req); return { ok: true, badges: G.badges(db, u) }; }));
app.get('/api/my/leaderboard', wrap((req) => G.leaderboard(db, need(...R.EARNER_ROLES)(req))));
app.get('/api/my/calc', wrap((req) => { const u = need(...R.EARNER_ROLES)(req); const s = settings(db); return { ok: true, products: G.calcProducts(db, u.role, s), claimMode: Number(s.claimMode) === 1 ? 1 : 0 }; }));
app.post('/api/my/calc', wrap((req) => { const u = need(...R.EARNER_ROLES)(req); return G.calculate(db, u.role, req.body?.items); }));
// ---------- help (tickets + FAQ) and the catalogue ----------
app.get('/api/my/help', wrap((req) => {
  const u = need()(req);
  if (['admin', 'godown'].includes(u.role)) throw R.httpErr(403, 'Staff use the Help desk in admin.');
  return { ok: true, topics: H.topicsFor(u.role), faq: H.listFaq(db), tickets: H.myTickets(db, u.id), limits: H.LIMITS };
}));
app.get('/api/my/help/:id', wrap((req) => ({ ok: true, ticket: H.myTicket(db, need()(req), req.params.id) })));
app.post('/api/my/help', wrap((req) => { const u = need()(req); limit(`help:${u.id}`, 20, 3600e3); return H.openTicket(db, u, { topic: req.body?.topic, text: req.body?.text }); }));
app.post('/api/my/help/:id', wrap((req) => H.memberReply(db, need()(req), req.params.id, { body: req.body?.reply })));
app.post('/api/my/help/:id/photo', express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' }), wrap((req) => {
  const u = need()(req); const img = checkImage(req.body);
  return H.attachPhoto(db, u, req.params.id, () => saveImage(req.body, `help-${u.id}`, img.ext).name);
}));
app.get('/api/my/help/:id/photo', (req, res) => {
  try {
    const f = path.join(UPLOADS, path.basename(H.photoOf(db, need()(req), req.params.id)));
    if (!existsSync(f)) return res.status(404).send('Not found');
    res.set('Cache-Control', 'private, max-age=3600'); res.sendFile(f);
  } catch (e) { res.status(e.status || 500).send(e.status ? e.message : 'Error'); }
});
// One product's page, from any list (lib/productPage.mjs). Open to everyone: what a viewer sees
// depends on who they are (RLP and points only for members, never the shop price for an electrician).
app.get(['/api/product', '/api/product/:id'], wrap((req) => PP.productPage(db, { id: req.params.id, code: req.query.code, unit: req.query.unit }, userOf(req))));
app.get('/api/my/catalogue', wrap((req) => { const u = need(...R.EARNER_ROLES)(req); return { ok: true, ...Cat.browse(db, u.role, { q: req.query.q, family: req.query.family }), docs: Cat.listDocs(db) }; }));
app.get('/api/my/catalogue/:id/file', (req, res) => {
  try {
    const u = need()(req);
    const { file, name } = Cat.pdfFor(db, req.params.id, { staff: u.role === 'admin' });
    const f = path.join(CATALOGUES, path.basename(file));
    if (!existsSync(f)) return res.status(404).send('Not found');
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${name.replace(/"/g, '')}"`, 'Cache-Control': 'private, max-age=3600' });
    res.sendFile(f);
  } catch (e) { res.status(e.status || 500).send(e.status ? e.message : 'Error'); }
});
app.get('/api/my/sites', wrap((req) => ({ ok: true, rows: db.prepare('SELECT * FROM sites WHERE electrician_id=? ORDER BY id DESC').all(need('electrician')(req).id) })));
app.post('/api/my/sites', wrap((req) => {
  const u = need('electrician')(req); const b = req.body || {};
  if (!clip(b.name)) throw R.httpErr(400, 'Give the site a name (e.g. "Sharma house, Civil Lines").');
  const g = geoOf(b);
  db.prepare('INSERT INTO sites(electrician_id, name, kind, stage, rooms, pin, lat, lng) VALUES (?,?,?,?,?,?,?,?)').run(u.id, clip(b.name), clip(b.kind, 30), clip(b.stage, 30), Number.isFinite(+b.rooms) ? Math.round(+b.rooms) : null, clip(b.pin, 6), g?.lat ?? null, g?.lng ?? null);
  return { ok: true };
}));
app.get('/api/my/sites/:id/quote', wrap((req) => {
  const u = need('electrician')(req);
  const site = db.prepare('SELECT * FROM sites WHERE id=? AND electrician_id=?').get(req.params.id, u.id);
  if (!site) throw R.httpErr(404, 'No such site.');
  const rooms = Math.max(1, site.rooms || 3);
  const pick = (re) => db.prepare("SELECT id, name, rlp, unit FROM products WHERE active=1 AND (category LIKE ? OR section LIKE ? OR name LIKE ?) AND rlp IS NOT NULL ORDER BY rlp LIMIT 1").get(re, re, re);
  const lines = [['%LED%', rooms * 3, 'Lights'], ['%FAN%', rooms, 'Fans'], ['%WIRE%', rooms * 2, 'Wire coils'], ['%SWITCH%', rooms * 6, 'Switches'], ['%MCB%', Math.ceil(rooms / 2), 'MCBs']]
    .map(([re, qty, label]) => { const p = pick(re); return p ? { label, product: p.name, qty, rate: p.rlp, amount: Math.round(p.rlp * qty) } : null; }).filter(Boolean);
  return { ok: true, site, lines, total: lines.reduce((n, l) => n + l.amount, 0) };
}));

// ---------- admin ----------
const admin = need('admin');
const staff = need('admin', 'godown');
const ownerAdmin = (req) => { const a = admin(req); if (a.admin_level !== 'owner') throw R.httpErr(403, 'Only an owner can do this. Ask the owner.'); return a; };
const isOwner = (a) => a?.admin_level === 'owner';
function approveMember(id, by, { shopKey = null, note } = {}) {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(+id);
  if (!u || u.deleted_at) throw R.httpErr(404, 'No such person.');
  let key = shopKey || null, suggestions = [];
  if (R.SHOP_ROLES.includes(u.role) && !key && !u.shop_key) {
    suggestions = X.suggestShops(db, u) || [];
    const same = suggestions.filter((s) => s.why === 'same mobile');
    if (same.length === 1) key = same[0].key;
  }
  const out = ['retailer', 'electrician', 'godown', 'admin', 'stockist', 'partner'].includes(u.role)
    ? R.approve(db, u.id, by, { shopKey: key })
    : (db.prepare("UPDATE users SET status='approved', approved_by=?, approved_at=? WHERE id=?").run(by, sqlNow(), u.id), audit(by, 'approve', { userId: u.id, role: u.role }), { ok: true, counted: 0 });
  if (note !== undefined) db.prepare('UPDATE users SET note=? WHERE id=?').run(clip(note, 200), u.id);
  // The welcome goes once: only on the first approval, not on an unblock or a second click.
  if (!u.approved_at) V.personalNotice(db, u.id, 'approved', 'Your account is approved', 'Welcome to %APP% Loyalty. Your scans now earn points.', by);
  return { ...out, shopKey: key || u.shop_key || null, ...(!key && !u.shop_key && suggestions.length ? { suggestions } : {}) };
}
app.get('/api/admin/distributors', wrap((req) => { admin(req); return { ok: true, rows: V.listDistributors(db, { all: true }) }; }));
app.post('/api/admin/distributors', wrap((req) => { const a = admin(req); return V.saveDistributor(db, req.body || {}, byOf(a)); }));
app.get('/api/admin/distributors/:id/members', wrap((req) => { admin(req); return { ok: true, rows: V.distributorMembers(db, req.params.id) }; }));
app.post('/api/admin/member/:id/distributors', wrap((req) => { const a = admin(req); return V.setMemberDistributors(db, memberRow(req.params.id), req.body?.ids, byOf(a)); }));
app.get('/api/admin/banners', wrap((req) => { admin(req); return { ok: true, rows: V.listBanners(db) }; }));
app.post('/api/admin/banners', wrap((req) => { const a = admin(req); return V.saveBanner(db, req.body || {}, byOf(a)); }));
app.post('/api/admin/banners/:id/photo', express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' }), wrap((req) => {
  const a = admin(req); const { name } = saveImage(req.body, 'banner');
  return V.setBannerImage(db, req.params.id, name, byOf(a));
}));
app.get('/api/admin/notices', wrap((req) => { admin(req); return { ok: true, rows: V.adminNotices(db) }; }));
// Read-only: who a draft announcement reaches, and the states/districts members have (for the pickers).
app.get('/api/admin/notices/reach', wrap((req) => { admin(req); return V.noticeReach(db, req.query || {}); }));
app.post('/api/admin/notices', wrap((req) => { const a = admin(req); return V.postNotice(db, req.body || {}, byOf(a)); }));
app.post('/api/admin/notices/:id/withdraw', wrap((req) => { const a = admin(req); return V.withdrawNotice(db, req.params.id, byOf(a)); }));
app.get('/api/admin/overview', wrap((req) => { admin(req); return { ok: true, ...Rep.overview(db), bridge: bridgeStatus(), publicUrl: PUBLIC_URL }; }));
app.get('/api/admin/analytics', wrap((req) => { admin(req); return { ok: true, ...analytics(db), bridge: bridgeStatus(), publicUrl: PUBLIC_URL }; }));
app.get('/api/admin/sleeping.csv', (req, res) => {
  try { admin(req); } catch { return res.status(401).send('Sign in'); }
  const rows = sleepingMembers(db);
  res.type('text/csv').attachment('members-who-never-scanned.csv').send(String.fromCharCode(0xfeff) + ['Type,Name,Shop,Mobile,Town,Joined', ...rows.map((r) => [r.role, r.name, r.shop, r.phone, r.town, String(r.joined ?? '').slice(0, 10)].map(T.csvCell).join(','))].join(String.fromCharCode(10)));
});
app.get('/api/admin/people', wrap((req) => {
  admin(req);
  const where = ["u.deleted_at IS NULL AND u.role<>'customer'"]; const args = [];
  if (req.query.status) { where.push('u.status=?'); args.push(req.query.status); }
  if (req.query.role) { where.push('u.role=?'); args.push(req.query.role); }
  if (req.query.q) { where.push('(u.name LIKE ? OR u.phone LIKE ? OR u.shop_name LIKE ? OR u.town LIKE ?)'); const q = `%${clip(req.query.q, 40)}%`; args.push(q, q, q, q); }
  const rows = db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM scans s WHERE s.user_id=u.id) scans,
      (SELECT COALESCE(SUM(amount),0) FROM points p WHERE p.user_id=u.id AND p.status IN ('pending','available','requested','paid')) earned
    FROM users u WHERE ${where.join(' AND ')} ORDER BY CASE u.status WHEN 'pending' THEN 0 ELSE 1 END, u.id DESC LIMIT 300`).all(...args);
  return { ok: true, rows: rows.map((u) => ({ ...publicUser(u), phone: u.phone.startsWith('bi-') ? '(from %APP%)' : u.phone, created: u.created_at, approvedBy: u.approved_by, shopKey: u.shop_key, lat: u.lat, lng: u.lng, scans: u.scans, earned: u.earned, pan: u.pan ? `••••••${u.pan.slice(-4)}` : '' })) };
}));
app.post('/api/admin/people/:id/:action', wrap((req) => {
  const a = admin(req); const by = a.name || 'admin'; const id = +req.params.id;
  const act = req.params.action;
  const target = db.prepare('SELECT id, role, admin_level FROM users WHERE id=?').get(id);
  if (target?.role === 'admin' && !isOwner(a)) throw R.httpErr(403, 'Only an owner can change an admin.');
  if (act === 'level') {
    if (!isOwner(a)) throw R.httpErr(403, 'Only an owner can do this. Ask the owner.');
    if (target?.role !== 'admin') throw R.httpErr(400, 'Only an admin has a level.');
    const level = req.body?.level === 'owner' ? 'owner' : req.body?.level === 'staff' ? 'staff' : null;
    if (!level) throw R.httpErr(400, 'Pick owner or staff.');
    const owners = db.prepare("SELECT COUNT(*) n FROM users WHERE role='admin' AND admin_level='owner' AND status='approved' AND deleted_at IS NULL").get().n;
    if (level === 'staff' && target.admin_level === 'owner' && owners <= 1) throw R.httpErr(400, 'Keep at least one owner.');
    db.prepare('UPDATE users SET admin_level=? WHERE id=?').run(level, id);
    audit(by, 'admin level', { id, from: target.admin_level, to: level });
    return { ok: true, adminLevel: level };
  }
  if (act === 'approve') return approveMember(id, by, { shopKey: req.body?.shopKey || null });
  const status = { reject: 'rejected', block: 'blocked', unblock: 'approved' }[act];
  if (!status) throw R.httpErr(404, 'Unknown action.');
  if (id === a.id) throw R.httpErr(400, 'You cannot change your own account.');
  if (status === 'approved') { const out = approveMember(id, by, { note: req.body?.note }); audit(by, act, { id }); return out; }
  db.prepare('UPDATE users SET status=?, note=? WHERE id=?').run(status, clip(req.body?.note, 200), id);
  if (status === 'blocked') db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
  audit(by, act, { id, reason: clip(req.body?.note, 200) });
  if (status === 'rejected') V.personalNotice(db, id, 'rejected', 'Your details need a fix', clip(req.body?.note, 200) || 'Open the app to see what to change.', by);
  return { ok: true };
}));
// Add godown staff or another admin by phone (they sign in by OTP).
app.post('/api/admin/people', wrap((req) => {
  const a = admin(req); const b = req.body || {};
  const phone = A.cleanPhone(b.phone); if (!phone) throw R.httpErr(400, 'Type a 10-digit mobile number.');
  const role = b.role === 'admin' ? 'admin' : 'godown';
  if (role === 'admin' && !isOwner(a)) throw R.httpErr(403, 'Only an owner can add an admin.');
  db.prepare("INSERT INTO users(role, phone, name, status, approved_by, approved_at, admin_level) VALUES (?,?,?,'approved',?,?,'staff') ON CONFLICT(role, phone) DO UPDATE SET status='approved', name=excluded.name")
    .run(role, phone, clip(b.name, 60), a.name || 'admin', sqlNow());
  audit(a.name, 'add staff', { role, phone });
  return { ok: true };
}));

app.get('/api/admin/shops', wrap((req) => {
  staff(req);
  const q = `%${clip(req.query.q, 40)}%`;
  return { ok: true, rows: db.prepare('SELECT key, ledger, firm, town, mobile FROM shops WHERE ledger LIKE ? OR town LIKE ? OR mobile LIKE ? ORDER BY ledger LIMIT 30').all(q, q, q) };
}));

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const xlsxBody = express.raw({ type: 'application/octet-stream', limit: '8mb' });
app.get('/api/admin/products/simple', wrap((req) => { staff(req); return { ok: true, ...P.listProducts(db) }; }));
app.get('/api/admin/products/simple/:id', wrap((req) => { staff(req); const p = P.productOne(db, req.params.id); if (!p) throw R.httpErr(404, 'No such product.'); return { ok: true, product: p }; }));
app.post('/api/admin/products/simple', wrap((req) => { const a = admin(req); return P.saveProduct(db, null, req.body || {}, a.name); }));
app.post('/api/admin/products/simple/:id', wrap((req) => { const a = admin(req); return P.saveProduct(db, +req.params.id || -1, req.body || {}, a.name); }));
const sendXlsx = (make, name) => async (req, res) => {
  try { admin(req); } catch (e) { return res.status(e.status || 401).json({ ok: false, error: e.message }); }
  try { res.set('Cache-Control', 'no-store').type(XLSX_TYPE).attachment(name()).send(await make()); } catch (e) { console.error(e); res.status(500).json({ ok: false, error: 'Something went wrong. Try again.' }); }
};
app.get('/api/admin/products/export.xlsx', sendXlsx(() => P.exportXlsx(db), () => `loyalty-products-${sqlNow().slice(0, 10)}.xlsx`));
app.get('/api/admin/products/template.xlsx', sendXlsx(() => P.templateXlsx(), () => 'loyalty-products-template.xlsx'));
const readImport = async (req) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw R.httpErr(400, 'Pick the Excel file.');
  const { rows } = await P.readXlsx(req.body);
  if (!rows.length) throw R.httpErr(400, 'The file has no product rows under the headings.');
  return P.planImport(db, rows);
};
app.post('/api/admin/products/import/preview', xlsxBody, wrap(async (req) => { admin(req); return { ok: true, ...P.previewOf(await readImport(req)) }; }));
app.post('/api/admin/products/import/apply', xlsxBody, wrap(async (req) => {
  const a = admin(req); const plan = await readImport(req);
  return { ok: true, ...P.applyImport(db, plan, a.name, clip(req.query.file, 120)) };
}));

app.get('/api/admin/products', wrap((req) => {
  staff(req); const s = settings(db);
  const rows = db.prepare(`SELECT p.*, COALESCE(n.codes, 0) codes, COALESCE(n.registered, 0) registered
    FROM products p LEFT JOIN (SELECT c.product_id, COUNT(*) codes, COUNT(w.code) registered FROM codes c LEFT JOIN warranties w ON w.code=c.code GROUP BY c.product_id) n ON n.product_id=p.id
    ORDER BY p.active DESC, p.category, p.name`).all();
  const groups = db.prepare('SELECT * FROM product_groups ORDER BY parent_id IS NOT NULL, sort, name').all();
  return { ok: true, groups, rows: rows.map((p) => { const e = R.effective(db, p); return { ...p, points: R.pointsFor(e, s), warranty: R.warrantyMonthsOf(e, s), warrantyOwn: p.warranty_months, guarantee: R.guaranteeMonthsOf(e, s), guaranteeOwn: p.guarantee_months }; }) };
}));
app.post('/api/admin/products', wrap((req) => {
  const a = admin(req); const b = req.body || {};
  if (!clip(b.name)) throw R.httpErr(400, 'Type the product name.');
  const id = db.prepare('INSERT INTO products(name, item_code, category, rlp, name_set) VALUES (?,?,?,?,1)').run(clip(b.name, 120), clip(b.itemCode, 30), clip(b.category, 60), Number.isFinite(+b.rlp) && b.rlp !== '' ? +b.rlp : null).lastInsertRowid;
  assignGroups(db);
  audit(a.name, 'add product', { id });
  return { ok: true, id };
}));
app.post('/api/admin/products/:id', wrap((req) => {
  const a = admin(req); const b = req.body || {};
  const num = (v) => (v === '' || v === null ? null : Number.isFinite(+v) && +v >= 0 ? Math.round(+v) : undefined);
  const sets = [], args = [];
  for (const [k, col] of [['retailerPts', 'retailer_pts'], ['electricianPts', 'electrician_pts'], ['warrantyMonths', 'warranty_months'], ['guaranteeMonths', 'guarantee_months']]) {
    if (b[k] === undefined) continue; const v = num(b[k]); if (v === undefined) throw R.httpErr(400, 'Numbers only.');
    if (/Months$/.test(k) && v > 240) throw R.httpErr(400, 'At most 240 months (20 years).');
    if (/Pts$/.test(k) && v > 100000) throw R.httpErr(400, 'At most ₹1,00,000 a code.');
    sets.push(`${col}=?`); args.push(v);
  }
  if (b.video !== undefined && clip(b.video, 300) && !Cat.safeVideoUrl(b.video)) throw R.httpErr(400, 'Paste the full video link, starting with https://');
  if (b.video !== undefined) b.video = Cat.safeVideoUrl(b.video);
  for (const [k, col, n] of [['howTo', 'how_to', 600], ['video', 'video_url', 300]]) if (b[k] !== undefined) { sets.push(`${col}=?`); args.push(clip(b[k], n)); }
  if (b.active !== undefined) { sets.push('active=?', 'needs_review=0'); args.push(b.active ? 1 : 0); }
  // the name members see: a typed name stays (name_set=1); an empty box goes back to the built name
  let rebuild = false;
  if (b.name !== undefined) {
    const cur = db.prepare('SELECT name, name_set FROM products WHERE id=?').get(+req.params.id);
    if (!cur) throw R.httpErr(404, 'No such product.');
    const nm = clip(b.name, 120);
    if (!nm) { if (cur.name_set) { sets.push('name_set=0'); rebuild = true; } }
    else if (nm !== cur.name) { if (nm.length < 3) throw R.httpErr(400, 'Give the product a name of at least 3 letters.'); sets.push('name=?', 'name_set=1'); args.push(nm); }
  }
  if (b.groupId !== undefined || b.subGroupId !== undefined) {
    const p = db.prepare('SELECT group_id, sub_group_id FROM products WHERE id=?').get(+req.params.id);
    if (!p) throw R.httpErr(404, 'No such product.');
    let g = b.groupId !== undefined ? +b.groupId || null : p.group_id;
    let sg = b.subGroupId !== undefined ? +b.subGroupId || null : (b.groupId !== undefined && +b.groupId !== p.group_id ? null : p.sub_group_id);
    if (sg) { const row = db.prepare('SELECT parent_id FROM product_groups WHERE id=? AND parent_id IS NOT NULL').get(sg); if (!row) throw R.httpErr(400, 'No such sub-group.'); g = row.parent_id; }
    if (g && !db.prepare('SELECT 1 FROM product_groups WHERE id=? AND parent_id IS NULL').get(g)) throw R.httpErr(400, 'No such group.');
    sets.push('group_id=?', 'sub_group_id=?'); args.push(g, sg);
  }
  if (!sets.length) return { ok: true };
  db.prepare(`UPDATE products SET ${sets.join(', ')}, updated_at=datetime('now') WHERE id=?`).run(...args, +req.params.id);
  if (rebuild || b.name !== undefined) { refreshNames(db); forgetMap(); }
  audit(a.name, 'edit product', { id: +req.params.id, ...b });
  return { ok: true };
}));

// ---------- groups and sub-groups (warranty and points defaults) ----------
const groupRow = (id) => db.prepare('SELECT * FROM product_groups WHERE id=?').get(+id);
app.get('/api/admin/groups', wrap((req) => {
  staff(req); const s = settings(db);
  const rows = db.prepare(`SELECT g.*, (SELECT COUNT(*) FROM products p WHERE (p.group_id=g.id AND g.parent_id IS NULL) OR p.sub_group_id=g.id) products,
      (SELECT COUNT(*) FROM products p WHERE ((p.group_id=g.id AND g.parent_id IS NULL) OR p.sub_group_id=g.id) AND p.warranty_months IS NOT NULL) own,
      (SELECT COUNT(*) FROM products p WHERE ((p.group_id=g.id AND g.parent_id IS NULL) OR p.sub_group_id=g.id) AND p.guarantee_months IS NOT NULL) own_guarantee
    FROM product_groups g ORDER BY g.sort, g.name`).all();
  return { ok: true, rows, defaultWarrantyMonths: s.defaultWarrantyMonths, defaultGuaranteeMonths: s.defaultGuaranteeMonths };
}));
const optNum = (v) => (v === '' || v === null || v === undefined ? null : Number.isFinite(+v) && +v >= 0 && +v <= 1e6 ? Math.round(+v) : NaN);
app.post('/api/admin/groups', wrap((req) => {
  const a = admin(req); const b = req.body || {};
  const name = clip(b.name, 60); if (!name) throw R.httpErr(400, 'Type the group name.');
  const parent = b.parentId ? groupRow(b.parentId) : null;
  if (b.parentId && (!parent || parent.parent_id)) throw R.httpErr(400, 'A sub-group goes under a group.');
  const sort = (db.prepare('SELECT MAX(sort) m FROM product_groups WHERE COALESCE(parent_id,0)=?').get(parent?.id || 0).m || 0) + 10;
  const id = db.prepare('INSERT INTO product_groups(name, parent_id, sort) VALUES (?,?,?)').run(name, parent?.id || null, sort).lastInsertRowid;
  audit(a.name, 'add group', { id, name, parent: parent?.id || null });
  return { ok: true, id };
}));
app.post('/api/admin/groups/:id', wrap((req) => {
  const a = admin(req); const b = req.body || {}; const g = groupRow(req.params.id);
  if (!g) throw R.httpErr(404, 'No such group.');
  const sets = [], args = [];
  if (b.name !== undefined) { const n = clip(b.name, 60); if (!n) throw R.httpErr(400, 'Type the group name.'); sets.push('name=?'); args.push(n); }
  for (const [k, col] of [['warrantyMonths', 'warranty_months'], ['guaranteeMonths', 'guarantee_months'], ['retailerPts', 'retailer_pts'], ['electricianPts', 'electrician_pts'], ['sort', 'sort']]) {
    if (b[k] === undefined) continue; const v = optNum(b[k]); if (Number.isNaN(v) || (/Months$/.test(k) && v > 240)) throw R.httpErr(400, 'Numbers only.');
    sets.push(`${col}=?`); args.push(k === 'sort' ? v || 0 : v);
  }
  if (b.active !== undefined) { sets.push('active=?'); args.push(b.active ? 1 : 0); }
  // Move a sub-group to another group (its products follow).
  if (b.parentId !== undefined && g.parent_id) {
    const to = groupRow(b.parentId); if (!to || to.parent_id) throw R.httpErr(400, 'Move it under a group.');
    sets.push('parent_id=?'); args.push(to.id);
    db.prepare('UPDATE products SET group_id=? WHERE sub_group_id=?').run(to.id, g.id);
  }
  if (sets.length) db.prepare(`UPDATE product_groups SET ${sets.join(', ')} WHERE id=?`).run(...args, g.id);
  audit(a.name, 'edit group', { id: g.id, ...b });
  return { ok: true, group: groupRow(g.id) };
}));
// "Set warranty for all products in this group": every product's own value is set (or cleared to follow the group).
app.post('/api/admin/groups/:id/warranty', wrap((req) => {
  const a = admin(req); const g = groupRow(req.params.id);
  if (!g) throw R.httpErr(404, 'No such group.');
  // kind 'guarantee' sets the piece-to-piece guarantee, else the repair warranty.
  const col = req.body?.kind === 'guarantee' ? 'guarantee_months' : 'warranty_months';
  const v = optNum(req.body?.months); if (Number.isNaN(v) || v > 240) throw R.httpErr(400, `Type the months (0 for no ${col === 'guarantee_months' ? 'guarantee' : 'warranty'}).`);
  const r = db.prepare(`UPDATE products SET ${col}=?, updated_at=datetime('now') WHERE ${g.parent_id ? 'sub_group_id' : 'group_id'}=?`).run(v, g.id);
  audit(a.name, col === 'guarantee_months' ? 'group guarantee' : 'group warranty', { id: g.id, months: v, products: r.changes });
  return { ok: true, products: r.changes };
}));

// ---------- Boosts: extra points for a time, a place, a member, a group or a product ----------
app.get('/api/admin/boosts', wrap((req) => {
  staff(req);
  const groups = db.prepare('SELECT g.id, g.name, p.name parent FROM product_groups g LEFT JOIN product_groups p ON p.id=g.parent_id ORDER BY COALESCE(p.sort, g.sort), COALESCE(p.name, g.name), g.parent_id IS NOT NULL, g.name').all();
  const places = db.prepare("SELECT town t, COUNT(*) n FROM users WHERE deleted_at IS NULL AND status='approved' AND TRIM(COALESCE(town,'')) != '' GROUP BY LOWER(TRIM(town)) ORDER BY n DESC LIMIT 60").all().map((r) => r.t.trim());
  return { ok: true, rows: Bo.list(db), groups, places };
}));
app.get('/api/admin/boosts/members', wrap((req) => {
  staff(req); const q = clip(req.query.q, 40);
  if (q.length < 2) return { ok: true, rows: [] };
  const like = `%${q}%`;
  const rows = db.prepare(`SELECT id, role, name, shop_name, town FROM users WHERE deleted_at IS NULL AND role IN ('retailer','partner','electrician')
    AND (name LIKE ? OR shop_name LIKE ? OR town LIKE ? OR phone LIKE ?) ORDER BY status='approved' DESC, name LIMIT 12`).all(like, like, like, like);
  return { ok: true, rows: rows.map((u) => ({ id: u.id, role: u.role, label: `${u.shop_name || u.name}${u.shop_name && u.name ? ` (${u.name})` : ''}`, town: u.town || '' })) };
}));
app.post('/api/admin/boosts', wrap((req) => { const a = ownerAdmin(req); return { ...Bo.save(db, req.body || {}, { by: a.name }), ok: true }; }));
app.post('/api/admin/boosts/:id/on', wrap((req) => { const a = req.body?.on ? ownerAdmin(req) : admin(req); Bo.setActive(db, +req.params.id, !!req.body?.on, a.name); return { ok: true }; }));
app.get('/api/my/boosts', wrap((req) => ({ ok: true, rows: Bo.forMemberNow(db, need(...R.EARNER_ROLES)(req)) })));

app.get('/api/admin/batches', wrap((req) => {
  staff(req);
  return { ok: true, rows: db.prepare(`SELECT b.*, p.name product, (SELECT COUNT(*) FROM codes c WHERE c.batch_id=b.id AND c.dispatched_at IS NOT NULL) dispatched,
    (SELECT COUNT(*) FROM warranties w JOIN codes c ON c.code=w.code WHERE c.batch_id=b.id) registered FROM batches b JOIN products p ON p.id=b.product_id ORDER BY b.id DESC LIMIT 200`).all() };
}));
app.post('/api/admin/batches', wrap((req) => { const a = admin(req); const b = req.body || {}; return R.makeBatch(db, { productId: +b.productId, qty: b.qty, supplier: clip(b.supplier, 60), batchNo: clip(b.batchNo, 40), madeOn: clip(b.madeOn, 10), note: clip(b.note, 200), by: a.name || 'admin' }); }));
app.get('/api/admin/batches/:id/codes.csv', (req, res) => {
  try { staff(req); } catch (e) { return res.status(e.status).send(e.message); }
  const rows = db.prepare('SELECT c.code, p.name, p.item_code FROM codes c JOIN products p ON p.id=c.product_id WHERE c.batch_id=? ORDER BY c.rowid').all(req.params.id);
  res.type('text/csv').attachment(`loyalty-codes-batch-${req.params.id}.csv`);
  res.send('code,printed_code,qr_link,product,item_code\n' + rows.map((r) => [r.code, pretty(r.code), `${PUBLIC_URL}/q/${r.code}`, `"${r.name.replace(/"/g, '""')}"`, r.item_code].join(',')).join('\n'));
});

const MAX_LABELS_PER_FILE = 2000;
function labelJob(req) {
  if (/^j\d+$/.test(req.params.id)) return jobFile(req);
  const batch = db.prepare('SELECT b.*, p.name product, p.item_code FROM batches b JOIN products p ON p.id=b.product_id WHERE b.id=?').get(req.params.id);
  if (!batch) throw R.httpErr(404, 'No such batch.');
  const L = Lab.layoutFrom(V.withLabelCalibration(db, req.query)); // a plain PDF link prints with the saved calibration
  const bad = Lab.problems(L);
  if (bad.length) throw R.httpErr(400, bad[0]);
  const from = Math.max(1, Math.round(+req.query.from || 1));
  const to = Math.min(batch.qty, Math.round(+req.query.to || batch.qty), from + MAX_LABELS_PER_FILE - 1);
  const codes = db.prepare('SELECT code FROM codes WHERE batch_id=? ORDER BY rowid LIMIT ? OFFSET ?').all(batch.id, Math.max(0, to - from + 1), from - 1);
  const places = Lab.placements(codes.length, L);
  const pages = [];
  codes.forEach((c, i) => {
    const url = `${PUBLIC_URL}/q/${c.code}`;
    (pages[places[i].page] ||= []).push({ url, place: places[i], qr: Lab.qrPath(url), text: Lab.labelText(batch.product, pretty(c.code)) });
  });
  for (let i = 0; i < pages.length; i++) pages[i] ||= [];
  return { batch, L, from, to, pages, base: `loyalty-batch-${batch.id}-${from}-${to}` };
}
function jobFile(req) {
  const job = X.labelJob(db, req.params.id.slice(1));
  const L = Lab.layoutFrom(V.withLabelCalibration(db, req.query));
  const bad = Lab.problems(L);
  if (bad.length) throw R.httpErr(400, bad[0]);
  const groups = X.jobGroups(db, job);
  const total = groups.reduce((a, g) => a + g.codes.length, 0);
  const from = Math.max(1, Math.round(+req.query.from || 1));
  const to = Math.min(total, Math.round(+req.query.to || total), from + X.JOB_MAX_LABELS - 1);
  let skip = from - 1, left = Math.max(0, to - from + 1);
  const cut = [];
  for (const g of groups) { const c = g.codes.slice(skip, skip + left); skip = Math.max(0, skip - g.codes.length); left -= c.length; if (c.length) cut.push({ ...g, codes: c }); }
  const pages = Lab.pagesFor(cut, L, (c) => `${PUBLIC_URL}/q/${c}`, pretty);
  const names = [...new Set(job.items.map((i) => i.product))];
  const batch = { id: req.params.id, product: names.length === 1 ? names[0] : `${names.length} products`, qty: total, batch_no: `label job ${job.id}` };
  return { batch, L, from, to, pages, base: `loyalty-label-job-${job.id}-${from}-${to}`, job };
}
// Codes with this computer's own address open on no phone: the label pages say so before anything is printed.
const ONLY_HERE = /^http:\/\/(localhost|127\.)/.test(PUBLIC_URL);
app.get('/admin/labels/:id', (req, res) => { try { staff(req); } catch { return res.redirect('/login?next=/admin'); } sendPage(res, 'labels.html'); });
app.get('/api/admin/batches/:id/labels', wrap((req) => {
  staff(req);
  const j = labelJob(req);
  const page = Math.min(j.pages.length, Math.max(1, +req.query.page || 1));
  return { ok: true, onlyHere: ONLY_HERE, batch: { id: j.batch.id, product: j.batch.product, qty: j.batch.qty, batchNo: j.batch.batch_no }, presets: Lab.PRESETS, layout: j.L,
    from: j.from, to: j.to, maxPerFile: j.job ? X.JOB_MAX_LABELS : MAX_LABELS_PER_FILE, job: j.job || null, pages: j.pages.length, perPage: Lab.perPage(j.L), page, svg: Lab.svgPage(j.pages[page - 1] || [], j.L) };
}));
app.get('/admin/labels/:id/file', async (req, res) => {
  try {
    staff(req);
    const j = labelJob(req);
    const title = j.job ? `%FIRM% labels · label job ${j.job.id} · ${j.job.items.map((i) => `${i.product} × ${i.qty}`).join(', ')}`.slice(0, 300) : `%FIRM% labels · batch ${j.batch.id} · ${j.batch.product} · ${j.from}–${j.to}`;
    const fmt = String(req.query.fmt || 'pdf');
    if (fmt === 'pdf') { res.type('application/pdf').attachment(j.base + '.pdf').send(await Lab.pdf(j.pages, j.L, title)); }
    else if (fmt === 'docx') { res.type('application/vnd.openxmlformats-officedocument.wordprocessingml.document').attachment(j.base + '.docx').send(await Lab.docx(j.pages, j.L, title)); }
    else if (fmt === 'svg') { res.type('application/zip').attachment(j.base + '-coreldraw.zip').send(await Lab.svgZip(j.pages, j.L, j.base)); }
    else if (fmt === 'print') {
      res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/[<>&]/g, '')}</title><style>@page{size:${j.L.paperW}mm ${j.L.paperH}mm;margin:0}html,body{margin:0;background:#fff}svg{display:block;page-break-after:always;break-after:page}</style></head><body>${j.pages.map((p) => Lab.svgPage(p, j.L, { forPrint: true })).join('')}<script src="/js/autoprint.js"></script></body></html>`);
    } else throw R.httpErr(400, 'Unknown file type.');
    audit(userOf(req)?.name || 'staff', 'labels', `batch ${j.batch.id} ${fmt} ${j.from}-${j.to}`);
  } catch (e) {
    if (e.status === 401) return res.redirect('/login?next=/admin');
    if (!e.status) console.error(e);
    res.status(e.status || 500).type('text').send(e.status ? e.message : 'Could not make the file. Try again.');
  }
});
app.get('/api/admin/qr', wrap(async (req) => { staff(req); return { ok: true, svg: await QRCode.toString(`${PUBLIC_URL}/q/${normalize(req.query.code)}`, { type: 'svg', margin: 0 }) }; }));

// ---------- admin v3: circulation pages, label jobs, approvals, overview, inbox (lib/adminx.mjs) ----------
app.get('/api/admin/home', wrap((req) => { admin(req); return { ok: true, ...X.home(db), bridge: bridgeStatus(), publicUrl: PUBLIC_URL }; }));
app.get('/api/admin/products/search', wrap((req) => { staff(req); return { ok: true, rows: X.productSearch(db, req.query.q) }; }));
app.get('/api/admin/label-jobs', wrap((req) => { staff(req); return { ok: true, onlyHere: ONLY_HERE, rows: X.listLabelJobs(db), max: X.JOB_MAX_LABELS }; }));
app.post('/api/admin/label-jobs', wrap((req) => { const a = admin(req); const b = req.body || {}; return X.makeLabelJob(db, { items: b.items, supplier: clip(b.supplier, 60), batchNo: clip(b.batchNo, 40), madeOn: clip(b.madeOn, 10), by: a.name || 'admin' }); }));
app.get('/api/admin/code/:code', wrap((req) => { admin(req); return { ok: true, ...X.codePage(db, req.params.code) }; }));
app.get('/api/admin/product/:id', wrap((req) => { admin(req); return { ok: true, ...X.productPage(db, req.params.id) }; }));
app.get('/api/admin/batch/:id', wrap((req) => { staff(req); return { ok: true, ...X.batchPage(db, req.params.id) }; }));
app.get('/api/admin/shop/:key', wrap((req) => { admin(req); return { ok: true, ...X.shopPage(db, req.params.key) }; }));
app.get('/api/admin/approvals', wrap((req) => { admin(req); return { ok: true, ...X.approvals(db) }; }));
app.get('/api/admin/inbox', wrap((req) => { admin(req); const q = req.query; return { ok: true, ...X.inbox(db, { box: q.box, q: q.q, kind: q.kind, topic: q.topic, from: q.from, to: q.to }), topics: H.TOPICS.map((t) => ({ id: t.id, en: t.en })) }; }));
app.post('/api/admin/complaints/:id/assign', wrap((req) => { const a = admin(req); return X.assign(db, req.params.id, req.body?.to, a.name || 'admin'); }));
app.get('/api/admin/t/:name/groups', wrap((req) => { admin(req); return { ok: true, groups: T.groupCounts(db, req.params.name, req.query, String(req.query.by || '').split(',').slice(0, 6)) }; }));

app.post('/api/admin/dispatch', wrap((req) => { const u = staff(req); const b = req.body || {}; return { ok: true, ...R.dispatch(db, { codes: Array.isArray(b.codes) ? b.codes.slice(0, 2000) : [], shopKey: b.shopKey, billNo: b.billNo, by: u.name || u.phone }) }; }));

app.get('/api/admin/payouts', wrap((req) => {
  admin(req);
  const per = Math.min(500, Math.max(1, Math.round(Number(req.query.limit)) || 300));
  const page = Math.max(1, Math.round(Number(req.query.page)) || 1);
  const st = ['requested', 'approved', 'on_hold', 'paid', 'rejected'].includes(req.query.status) ? req.query.status : null;
  const where = st ? 'WHERE p.status=?' : '', args = st ? [st] : [];
  const total = db.prepare(`SELECT COUNT(*) n FROM payouts p ${where}`).get(...args).n;
  const rows = db.prepare(`SELECT p.*, u.name, u.role, u.phone, u.shop_name, u.pan != '' hasPan, u.upi member_upi,
      COALESCE(k.status,'none') kyc_status, COALESCE(k.pref,'') kyc_pref, COALESCE(k.upi,'') kyc_upi, COALESCE(k.bank_name,'') bank_name,
      CASE WHEN COALESCE(k.account_no,'') != '' THEN '••••' || substr(k.account_no, -4) ELSE '' END account, COALESCE(k.ifsc,'') ifsc, COALESCE(k.bank_holder,'') bank_holder, COALESCE(k.name_at_bank,'') name_at_bank
    FROM payouts p JOIN users u ON u.id=p.user_id LEFT JOIN kyc k ON k.user_id=p.user_id ${where}
    ORDER BY CASE p.status WHEN 'requested' THEN 0 WHEN 'on_hold' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END, p.id DESC LIMIT ? OFFSET ?`).all(...args, per, (page - 1) * per);
  const hc = Hd.config();
  for (const r of rows) { r.send = Hd.view(Hd.lastSend(db, r.id)); if (hc.on && hc.mode === 'test') r.test = Hd.view(Hd.lastSend(db, r.id, 'test')); }
  return { ok: true, rows, total, page, pages: Math.max(1, Math.ceil(total / per)), limit: per, payouts: { on: hc.on, mode: hc.mode } };
}));
app.get('/api/admin/razorpayx', wrap((req) => { ownerAdmin(req); return { ok: true, ...Hd.publicConfig(PUBLIC_URL) }; }));
app.post('/api/admin/razorpayx', wrap((req) => { const a = ownerAdmin(req); Hd.saveConfig(req.body || {}, a.name || 'admin'); return { ok: true, ...Hd.publicConfig(PUBLIC_URL) }; }));
app.post('/api/admin/razorpayx/check', wrap((req) => { const a = ownerAdmin(req); limit(`rzpx:${a.id}`, 20, 3600e3); return Hd.checkConnection(); }));
app.post('/api/admin/razorpayx/test', wrap((req) => { const a = ownerAdmin(req); limit(`rzpt:${a.id}`, 20, 3600e3); return req.body?.look ? Hd.probeRefresh() : Hd.testPay(a.name || 'admin'); }));
app.post('/api/admin/payouts/:id/razorpayx', wrap((req) => { const a = ownerAdmin(req); return Hd.pay(db, +req.params.id, a.name || 'admin'); }));
// RazorpayX's knock: its signature on the raw body is checked, then the status is read from RazorpayX.
app.post('/api/razorpayx/payout-hook', wrap((req) => { limit(`hook:${req.ip}`, 600, 60e3); if (!Hd.hookAllowed(req.rawBody, req.headers['x-razorpay-signature'])) throw R.httpErr(401, 'No.'); return Hd.hook(db, req.body); }));
app.post('/api/admin/payouts/:id', wrap((req) => { const a = ownerAdmin(req); const b = req.body || {}; return R.decidePayout(db, +req.params.id, { status: b.status, ref: clip(b.ref, 80), reason: clip(b.reason, 200), utr: clip(b.utr, 40), paidOn: clip(b.paidOn, 10), by: a.name || 'admin' }); }));

app.get('/api/admin/claims', wrap((req) => {
  admin(req); const s = settings(db);
  const rows = db.prepare(`SELECT c.*, u.name, u.phone, u.shop_name, u.town, p.name product, p.rlp, p.retailer_pts, p.electrician_pts FROM claims c JOIN users u ON u.id=c.user_id JOIN products p ON p.id=c.product_id
    ORDER BY CASE c.status WHEN 'pending' THEN 0 ELSE 1 END, c.id DESC LIMIT 300`).all();
  return { ok: true, claimMode: Number(s.claimMode) === 1 ? 1 : 0, rows: rows.map(({ rlp, retailer_pts, electrician_pts, photo_hash, ...c }) => ({ ...c, reference: R.claimRef(c.id), rateNow: R.claimRate({ rlp, retailer_pts, electrician_pts }, c.role, s) })) };
}));
app.post('/api/admin/claims/:id', wrap((req) => { const a = admin(req); const b = req.body || {}; return R.decideClaim(db, +req.params.id, { status: b.status, qty: b.qty, note: clip(b.note, 200), by: a.name || 'admin' }); }));

// Gift catalogue and gift requests.
app.get('/api/admin/gifts', wrap((req) => { admin(req); return { ok: true, gifts: G.listGifts(db, { all: true }), orders: G.adminGiftOrders(db) }; }));
app.post('/api/admin/gifts', wrap((req) => { const a = admin(req); const b = req.body || {}; return G.saveGift(db, { id: b.id ? +b.id : null, name: b.name, photo: b.photo, points: b.points, active: b.active, note: b.note }, a.name || 'admin'); }));
app.post('/api/admin/gifts/:id/photo', express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' }), wrap((req) => {
  const a = admin(req);
  if (!db.prepare('SELECT 1 FROM gifts WHERE id=?').get(+req.params.id)) throw R.httpErr(404, 'No such gift.');
  const img = checkImage(req.body);
  const dir = path.join(DATA_DIR, 'photos'); mkdirSync(dir, { recursive: true });
  const name = `gift-${+req.params.id}-${randomBytes(4).toString('hex')}.${img.ext}`;
  writeFileSync(path.join(dir, name), req.body);
  return G.saveGift(db, { id: +req.params.id, photo: `/photos/${name}` }, a.name || 'admin');
}));
app.post('/api/admin/gift-orders/:id', wrap((req) => { const a = admin(req); const b = req.body || {}; return G.decideGift(db, +req.params.id, { status: b.status, courier: clip(b.courier, 40), tracking: clip(b.tracking, 40), note: clip(b.note, 200), by: a.name || 'admin' }); }));

app.get('/api/admin/flags', wrap((req) => {
  admin(req);
  return { ok: true, rows: db.prepare(`SELECT f.*, u.name, u.role, u.phone,
      (SELECT COUNT(*) FROM points p WHERE p.status='held' AND (p.flag_id=f.id OR (f.kind IN ('inside_shop','no_location') AND p.flag_id IS NULL AND p.user_id=f.user_id AND p.code=f.code))) held_rows,
      (SELECT COALESCE(SUM(amount),0) FROM points p WHERE p.status='held' AND (p.flag_id=f.id OR (f.kind IN ('inside_shop','no_location') AND p.flag_id IS NULL AND p.user_id=f.user_id AND p.code=f.code))) held_points
    FROM flags f LEFT JOIN users u ON u.id=f.user_id ORDER BY CASE f.status WHEN 'open' THEN 0 ELSE 1 END, f.id DESC LIMIT 300`).all() };
}));
app.post('/api/admin/flags/:id', wrap((req) => {
  const a = admin(req);
  const status = req.body?.status === 'confirmed' ? 'confirmed' : 'cleared';
  return R.decideFlag(db, +req.params.id, { status, by: a.name || 'admin' });
}));

// Help desk: customers' service requests and members' help questions, one list.
app.get('/api/admin/complaints', wrap((req) => { admin(req); return { ok: true, rows: H.adminList(db, { open: req.query.open === '1' }) }; }));
app.get('/api/admin/complaints/:id', wrap((req) => { admin(req); const ticket = H.adminThread(db, req.params.id); X.markSeen(db, req.params.id); return { ok: true, ticket }; }));
app.post('/api/admin/complaints/:id', wrap((req) => { const a = admin(req); const b = req.body || {}; return H.adminUpdate(db, req.params.id, { status: b.status, reply: b.reply, ref: clip(b.ref, 40), by: a.name || 'admin' }); }));
app.get('/api/admin/faq', wrap((req) => { admin(req); return { ok: true, faq: H.listFaq(db, { all: true }) }; }));
app.post('/api/admin/faq', wrap((req) => { const a = admin(req); const b = req.body || {}; return H.saveFaq(db, { id: b.id ? +b.id : null, q: b.q, qHi: b.qHi, a: b.a, sort: b.sort, active: b.active }, a.name || 'admin'); }));
app.post('/api/admin/faq/:id/delete', wrap((req) => { const a = admin(req); return H.deleteFaq(db, req.params.id, a.name || 'admin'); }));

app.get('/api/admin/catalogue', wrap((req) => { admin(req); return { ok: true, docs: Cat.listDocs(db, { all: true }), maxMb: Cat.MAX_PDF / 1024 / 1024 }; }));
app.post('/api/admin/catalogue/pdf', express.raw({ type: ['application/pdf', 'application/octet-stream'], limit: Cat.MAX_PDF + 1024 }), wrap((req) => {
  const a = admin(req);
  return Cat.addPdf(db, { title: req.query.title, family: req.query.family, buf: req.body, by: a.name || 'admin', save: (buf) => {
    mkdirSync(CATALOGUES, { recursive: true });
    const name = `cat-${randomBytes(8).toString('hex')}.pdf`;
    writeFileSync(path.join(CATALOGUES, name), buf);
    return name;
  } });
}));
app.post('/api/admin/catalogue/video', wrap((req) => { const a = admin(req); const b = req.body || {}; return Cat.addVideo(db, { title: b.title, family: b.family, url: b.url, by: a.name || 'admin' }); }));
app.post('/api/admin/catalogue/:id', wrap((req) => {
  const a = admin(req); const b = req.body || {};
  const r = Cat.updateDoc(db, req.params.id, { title: b.title, family: b.family, active: b.active, remove: !!b.remove }, a.name || 'admin');
  if (r.removed) { try { unlinkSync(path.join(CATALOGUES, path.basename(r.removed))); } catch { /* already gone */ } }
  return { ok: true };
}));
app.get('/api/admin/file/:name', (req, res) => {
  try { admin(req); } catch (e) { return res.status(e.status).send(e.message); }
  const name = path.basename(req.params.name);
  const f = path.join(UPLOADS, name);
  if (!existsSync(f)) return res.status(404).send('Not found');
  res.sendFile(f);
});

const REPORTS = { realSales: Rep.realSales, sellThrough: Rep.sellThrough, moved: Rep.movedBetweenShops, electricians: Rep.electricians, failures: Rep.failures, counterfeits: Rep.counterfeits, households: Rep.households, sites: Rep.sites };
app.get('/api/admin/report/:name', wrap((req) => { admin(req); const f = REPORTS[req.params.name]; if (!f) throw R.httpErr(404, 'No such report.'); return { ok: true, data: f(db) }; }));
// One table engine (lib/tables.mjs): the same filters for the screen, Excel and CSV.
app.get('/api/admin/t/:name', wrap((req) => { admin(req); return { ok: true, ...T.queryTable(db, req.params.name, req.query) }; }));
app.get('/api/admin/t/:name/export.:ext(xlsx|csv)', async (req, res) => {
  try { admin(req); } catch (e) { return res.status(e.status || 401).json({ ok: false, error: e.message }); }
  try {
    const name = req.params.name; T.specOf(name);
    res.set('Cache-Control', 'no-store');
    if (req.params.ext === 'csv') return res.type('text/csv; charset=utf-8').attachment(T.fileName(name, 'csv')).send(T.exportCsv(db, name, req.query));
    const buf = await T.exportXlsx(db, name, req.query);
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(T.fileName(name, 'xlsx')).send(buf);
  } catch (e) { if (!e.status) console.error(e); res.status(e.status || 500).json({ ok: false, error: e.status ? e.message : 'Something went wrong. Try again.' }); }
});
app.get('/api/admin/settings', wrap((req) => { admin(req); return { ok: true, settings: settings(db), defaults: DEFAULT_SETTINGS, ranges: SETTING_RANGES }; }));
app.post('/api/admin/settings', wrap((req) => {
  const a = ownerAdmin(req);
  const before = settings(db), next = [];
  for (const [k, v] of Object.entries(req.body || {})) {
    if (!(k in DEFAULT_SETTINGS) || k === 'claimMode') continue;
    if (TEXT_SETTINGS.has(k)) {
      const t = clip(v, 60); const ph = t.replace(/\D/g, '').slice(-10);
      if (k === 'officePhone' && t && !/^[6-9]\d{9}$/.test(ph)) throw R.httpErr(400, 'officePhone: a 10-digit mobile number.');
      next.push([k, k === 'officePhone' ? (t ? ph : '') : t]); continue;
    }
    const n = v === '' || v === null || typeof v === 'boolean' ? NaN : Number(v);
    if (!Number.isFinite(n)) throw R.httpErr(400, `${k}: a number please.`);
    if (k === 'look' && ![1, 2, 3, 4, 5].includes(n)) throw R.httpErr(400, 'look: 1 to 5.');
    if (k === 'kycForPayout' && ![0, 1].includes(n)) throw R.httpErr(400, `${k}: 0 (off) or 1 (on).`);
    const [lo, hi] = SETTING_RANGES[k] || [0, 1e9];
    if (n < lo || n > hi) throw R.httpErr(400, `${k}: ${lo.toLocaleString('en-IN')} to ${hi.toLocaleString('en-IN')}.`);
    next.push([k, n]);
  }
  const changes = next.filter(([k, v]) => String(before[k]) !== String(v)).map(([k, v]) => ({ key: k, from: before[k], to: v }));
  db.transaction(() => { for (const [k, v] of next) setSetting(k, v, db); })();
  if (changes.length) audit(a.name, 'settings', { changes });
  return { ok: true, settings: settings(db), changed: changes.map((c) => c.key) };
}));
// One label calibration for every label file (the studio saves it; plain PDF links use it).
app.get('/api/admin/labels/calibration', wrap((req) => { staff(req); return V.labelCalibration(db); }));
app.put('/api/admin/labels/calibration', wrap((req) => { const a = staff(req); return V.saveLabelCalibration(db, req.body || {}, a.name || a.phone || 'staff'); }));
app.post('/api/admin/sync', wrap(async (req) => { admin(req); return syncFromBi(db); }));

// ---------- Member 360 (one member, everything) ----------
const byOf = (a) => a.name || a.phone || 'admin';
const memberRow = (id) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(+id);
  if (!u || u.deleted_at) throw R.httpErr(404, 'No such member.');
  return u;
};
const profOf = (u) => { try { return JSON.parse(u.profile || '{}') || {}; } catch { return {}; } };
const PROFILE_KEYS = { district: 60, state: 60, address: 200, email: 80, dob: 10, anniversary: 10, firmMobile: 10 };
const maskPan = (p) => (p ? `••••••${String(p).slice(-4)}` : '');
const kycMasked = (v) => (v && v.pan ? { ...v, pan: maskPan(v.pan), hasPan: true } : v);
const kycOut = (out) => (out && out.kyc ? { ...out, kyc: kycMasked(out.kyc) } : out);
const memberView = (u) => {
  const p = profOf(u);
  const shop = u.shop_key ? db.prepare('SELECT key, ledger, firm, town, mobile, gstin FROM shops WHERE key=?').get(u.shop_key) : null;
  const ref = u.referred_by ? db.prepare('SELECT id, name, shop_name, role FROM users WHERE id=?').get(u.referred_by) : null;
  return {
    id: u.id, role: u.role, name: u.name, phone: /^(bi-|deleted-)/.test(u.phone) ? '' : u.phone, status: u.status, pin: u.pin, town: u.town,
    shopName: u.shop_name, shopKey: u.shop_key || '', shop, lat: u.lat, lng: u.lng, upi: u.upi, pan: maskPan(u.pan), hasPan: !!u.pan, note: u.note,
    referralCode: u.referral_code, referredBy: ref, approvedBy: u.approved_by, approvedAt: u.approved_at, createdAt: u.created_at, consentOffers: !!u.consent_offers,
    district: p.district || '', state: p.state || '', address: p.address || '', email: p.email || '', dob: p.dob || '', anniversary: p.anniversary || '', firmMobile: p.firmMobile || '',
    oldId: p.oldId || '', oldKyc: p.kyc || '', importedFrom: p.importedFrom || '',
  };
};
app.get('/api/admin/member/:id', wrap((req) => {
  admin(req); const u = memberRow(req.params.id); R.releaseDue(db, Date.now(), { userId: u.id });
  const sum = {}; for (const r of db.prepare("SELECT status, SUM(amount) n FROM points WHERE user_id=? AND NOT (part='adjust' AND status='pending' AND release_at IS NULL) GROUP BY status").all(u.id)) sum[r.status] = r.n;
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const kpi = {
    available: sum.available || 0, pending: (sum.pending || 0) + (sum.waiting || 0), held: sum.held || 0, requested: sum.requested || 0,
    earned: one("SELECT COALESCE(SUM(amount),0) n FROM points WHERE user_id=? AND amount > 0 AND status != 'void' AND part NOT IN ('change','refund') AND NOT (part='adjust' AND status='pending' AND release_at IS NULL)", u.id).n,
    redeemed: one("SELECT COALESCE(SUM(amount),0) n FROM payouts WHERE user_id=? AND status='paid'", u.id).n + one("SELECT COALESCE(SUM(points),0) n FROM gift_orders WHERE user_id=? AND status!='rejected'", u.id).n,
    scans: one('SELECT COUNT(*) n FROM scans WHERE user_id=?', u.id).n, lastScan: one('SELECT MAX(at) t FROM scans WHERE user_id=?', u.id).t,
    warranties: u.role === 'electrician' ? one('SELECT COUNT(*) n FROM warranties WHERE electrician_id=?', u.id).n : one('SELECT COUNT(*) n FROM warranties WHERE customer_id=?', u.id).n,
    referrals: one('SELECT COUNT(*) n FROM referrals WHERE referrer_id=?', u.id).n,
    firstSeen: u.created_at, lastLogin: one('SELECT MAX(created_at) t FROM sessions WHERE user_id=?', u.id).t,
    notes: one('SELECT COUNT(*) n FROM member_notes WHERE user_id=?', u.id).n,
    ledger: one('SELECT COUNT(*) n FROM points WHERE user_id=?', u.id).n,
    redemptions: one('SELECT COUNT(*) n FROM payouts WHERE user_id=?', u.id).n + one('SELECT COUNT(*) n FROM gift_orders WHERE user_id=?', u.id).n,
  };
  const dots = db.prepare("SELECT lat, lng, CASE WHEN result IN ('earned','held','registered') THEN 'customer' ELSE 'electrician' END kind FROM scans WHERE user_id=? AND lat IS NOT NULL ORDER BY id DESC LIMIT 1000").all(u.id);
  const parent = u.role === 'staff' && u.parent_id ? db.prepare("SELECT id, role, COALESCE(NULLIF(shop_name,''), name) name FROM users WHERE id=?").get(u.parent_id) : null;
  const links = { staff: R.SHOP_ROLES.includes(u.role) ? V.listStaff(db, u.id, { removed: true }) : [], parent, distributors: V.memberDistributors(db, u.id), canHaveDistributors: R.SHOP_ROLES.includes(u.role) };
  return { ok: true, member: memberView(u), kyc: kycMasked(K.view(K.rowOf(db, u.id))), kpi, dots, reasons: K.REJECT_REASONS, links };
}));
// Save only what changed; one audit row per field, before -> after.
app.post('/api/admin/member/:id/edit', wrap((req) => {
  const a = admin(req); const by = byOf(a); const u = memberRow(req.params.id);
  const c = req.body?.changes || {}; const reason = clip(req.body?.reason, 200);
  if (u.id === a.id && (c.status !== undefined || c.role !== undefined)) throw R.httpErr(400, 'You cannot change your own account.');
  const prof = profOf(u); const cols = {}; const pset = {}; const log = [];
  const put = (field, from, to) => { if (String(from ?? '') !== String(to ?? '')) log.push({ field, from: from ?? '', to: to ?? '' }); };
  if (c.name !== undefined) { cols.name = clip(c.name, 60); put('name', u.name, cols.name); }
  if (c.phone !== undefined) {
    const ph = A.cleanPhone(c.phone); if (!ph) throw R.httpErr(400, 'Type a 10-digit mobile number.');
    if (ph !== u.phone && db.prepare('SELECT 1 FROM users WHERE role=? AND phone=? AND id!=?').get(c.role || u.role, ph, u.id)) throw R.httpErr(409, `Another ${c.role || u.role} already has ${ph}.`);
    cols.phone = ph; put('phone', u.phone, ph);
  }
  if (c.role !== undefined) {
    if (!['retailer', 'electrician', 'customer', 'stockist', 'partner'].includes(c.role) || ['admin', 'godown', 'staff'].includes(u.role)) throw R.httpErr(400, 'Pick retailer, electrician, stockist, channel partner or customer.');
    if (c.role !== u.role && db.prepare('SELECT 1 FROM users WHERE role=? AND phone=? AND id!=?').get(c.role, cols.phone || u.phone, u.id)) throw R.httpErr(409, `This mobile already has a ${c.role} account.`);
    cols.role = c.role; put('role', u.role, c.role);
  }
  if (c.status !== undefined) {
    if (!['pending', 'approved', 'rejected', 'blocked'].includes(c.status)) throw R.httpErr(400, 'Unknown status.');
    if (c.status !== u.status) { if (u.role === 'admin' && !isOwner(a)) throw R.httpErr(403, 'Only an owner can change an admin.'); cols.status = c.status; put('status', u.status, c.status); }
  }
  for (const [k, n] of [['town', 40], ['pin', 6], ['shop_name', 80], ['note', 300]]) if (c[k] !== undefined) { cols[k] = clip(c[k], n); put(k, u[k], cols[k]); }
  if (c.pin !== undefined && cols.pin && !/^\d{6}$/.test(cols.pin)) throw R.httpErr(400, 'A pin code has 6 digits.');
  if (c.shop_key !== undefined) {
    const key = clip(c.shop_key, 200) || null;
    if (key && !db.prepare('SELECT 1 FROM shops WHERE key=?').get(key)) throw R.httpErr(400, 'Pick the shop from the Tally list.');
    cols.shop_key = key; put('shop_key', u.shop_key, key);
  }
  if (c.upi !== undefined) { const v = clip(c.upi, 60); if (v && !K.UPI_RE.test(v)) throw R.httpErr(400, 'A UPI ID looks like name@bank.'); cols.upi = v; put('upi', u.upi, v); }
  if (c.pan !== undefined) { const v = clip(c.pan, 10).toUpperCase(); if (v && !K.PAN_RE.test(v)) throw R.httpErr(400, 'A PAN looks like ABCDE1234F.'); cols.pan = v; put('pan', u.pan, v); }
  for (const [k, n] of Object.entries(PROFILE_KEYS)) if (c[k] !== undefined) {
    const v = clip(c[k], n);
    if ((k === 'dob' || k === 'anniversary') && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw R.httpErr(400, 'Pick a date.');
    if (k === 'email' && v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw R.httpErr(400, 'That email does not look right.');
    if (k === 'firmMobile' && v && !/^\d{10}$/.test(v)) throw R.httpErr(400, 'The firm mobile has 10 digits.');
    pset[k] = v; put(k, prof[k], v);
  }
  if (!log.length) return { ok: true, changed: 0, member: memberView(u) };
  if (log.some((l) => ['role', 'status', 'shop_key'].includes(l.field)) && reason.length < 3) throw R.httpErr(400, 'Say why (a few words): it goes in the audit log.');
  let approved = null;
  db.transaction(() => {
    const keys = Object.keys(cols).filter((k) => log.some((l) => l.field === k) && !(k === 'status' && cols.status === 'approved'));
    if (keys.length) db.prepare(`UPDATE users SET ${keys.map((k) => `${k}=?`).join(', ')} WHERE id=?`).run(...keys.map((k) => cols[k]), u.id);
    if (Object.keys(pset).length) db.prepare('UPDATE users SET profile=? WHERE id=?').run(JSON.stringify({ ...prof, ...pset }), u.id);
    if (cols.status === 'blocked') db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
    const k = K.rowOf(db, u.id);
    const money = log.some((l) => l.field === 'upi') || log.some((l) => l.field === 'pan');
    if (k && money) db.prepare("UPDATE kyc SET upi=?, pan=?, status=CASE WHEN status='approved' THEN 'submitted' ELSE status END, updated_at=? WHERE user_id=?").run(cols.upi ?? u.upi, cols.pan ?? u.pan, sqlNow(), u.id);
    if (log.some((l) => l.field === 'pan') && cols.pan) K.samePanCheck(db, u.id);
    for (const l of log) audit(by, 'member.edit', { id: u.id, field: l.field, from: l.from, to: l.to, ...(reason ? { reason } : {}) });
    if (cols.status === 'approved') approved = approveMember(u.id, by, { shopKey: cols.shop_key || null });
  })();
  return { ok: true, changed: log.length, member: memberView(memberRow(u.id)), ...(approved ? { approved } : {}) };
}));
app.get('/api/admin/member/:id/referrals', wrap((req) => {
  admin(req); const u = memberRow(req.params.id);
  const by = u.referred_by ? db.prepare('SELECT id, name, shop_name, role, phone FROM users WHERE id=?').get(u.referred_by) : null;
  const list = db.prepare(`SELECT r.id, r.status, r.done_code, r.created_at, u.id user_id, u.name, u.shop_name, u.role, u.town FROM referrals r JOIN users u ON u.id=r.referee_id
    WHERE r.referrer_id=? ORDER BY r.id DESC LIMIT 500`).all(u.id);
  return { ok: true, by, list, code: u.referral_code };
}));
app.get('/api/admin/member/:id/notes', wrap((req) => { admin(req); const u = memberRow(req.params.id); return { ok: true, rows: db.prepare('SELECT * FROM member_notes WHERE user_id=? ORDER BY id DESC').all(u.id) }; }));
app.post('/api/admin/member/:id/notes', wrap((req) => {
  const a = admin(req); const u = memberRow(req.params.id); const body = clip(req.body?.body, 2000);
  if (body.length < 2) throw R.httpErr(400, 'Write the note first.');
  const id = db.prepare('INSERT INTO member_notes(user_id, who, body) VALUES (?,?,?)').run(u.id, byOf(a), body).lastInsertRowid;
  audit(byOf(a), 'member.note', { id: u.id, noteId: id });
  return { ok: true, id };
}));
const MEMBER_WHATS = "('approve','reject','block','unblock','deleted own data') OR a.what LIKE 'member.%' OR a.what LIKE 'kyc.%' OR a.what LIKE 'points.%' OR a.what LIKE 'payout %'";
app.get('/api/admin/member/:id/activity', wrap((req) => {
  admin(req); const u = memberRow(req.params.id);
  const audits = db.prepare(`SELECT 'audit' kind, a.at, a.who, a.what, a.detail FROM audit a
    WHERE (a.what IN ${MEMBER_WHATS}) AND json_valid(a.detail) AND (json_extract(a.detail,'$.id')=? AND a.what NOT LIKE 'payout %' OR json_extract(a.detail,'$.userId')=?)
    ORDER BY a.id DESC LIMIT 400`).all(u.id, u.id).concat(db.prepare("SELECT 'audit' kind, at, who, what, detail FROM audit WHERE who=? ORDER BY id DESC LIMIT 200").all(`user:${u.id}`));
  const scans = db.prepare("SELECT 'scan' kind, s.at, s.code, s.result, COALESCE(pr.name,'') product, s.ua FROM scans s LEFT JOIN codes c ON c.code=s.code LEFT JOIN products pr ON pr.id=c.product_id WHERE s.user_id=? ORDER BY s.id DESC LIMIT 300").all(u.id);
  const payouts = db.prepare("SELECT 'payout' kind, created_at at, id, amount, status, kind pkind FROM payouts WHERE user_id=? ORDER BY id DESC LIMIT 100").all(u.id);
  const gifts = db.prepare("SELECT 'gift' kind, created_at at, id, gift_name, points, status FROM gift_orders WHERE user_id=? ORDER BY id DESC LIMIT 100").all(u.id);
  const notes = db.prepare("SELECT 'note' kind, created_at at, who, body FROM member_notes WHERE user_id=? ORDER BY id DESC LIMIT 100").all(u.id);
  const seen = new Set();
  const rows = [...audits, ...scans, ...payouts, ...gifts, ...notes].filter((r) => { if (r.kind !== 'audit') return true; const k = `${r.at}|${r.what}|${r.detail}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((x, y) => String(y.at).localeCompare(String(x.at))).slice(0, 600);
  return { ok: true, rows };
}));
// Proof for an adjustment (photo or PDF), kept with the KYC files: admin only.
app.post('/api/admin/member/:id/proof', express.raw({ type: ['image/*', 'application/pdf', 'application/octet-stream'], limit: '6mb' }), wrap((req) => {
  admin(req); memberRow(req.params.id);
  return { ok: true, name: K.saveFile(req.body, { pdf: true }) };
}));
app.post('/api/admin/member/:id/adjust', wrap((req) => {
  const a = ownerAdmin(req); const b = req.body || {}; const u = memberRow(req.params.id);
  const proof = b.proof ? (K.filePath(b.proof) ? path.basename(String(b.proof)) : null) : '';
  if (proof === null) throw R.httpErr(400, 'Upload the proof again.');
  return R.adjustPoints(db, u.id, { amount: b.amount, reason: b.reason, allowNegative: !!b.allowNegative, proof, by: byOf(a), byId: a.id });
}));
app.get('/api/admin/adjustments', wrap((req) => {
  admin(req);
  return { ok: true, rows: db.prepare(`SELECT p.id, p.user_id, p.code, p.amount, p.reason, p.proof, p.made_by, p.created_at, u.name, u.shop_name, u.role, m.name made_by_name
    FROM points p JOIN users u ON u.id=p.user_id LEFT JOIN users m ON CAST(m.id AS TEXT)=p.made_by
    WHERE p.part='adjust' AND p.status='pending' AND p.release_at IS NULL ORDER BY p.id DESC LIMIT 200`).all() };
}));
app.post('/api/admin/adjustments/:id', wrap((req) => {
  const a = ownerAdmin(req); const b = req.body || {};
  return R.decideAdjustment(db, +req.params.id, { status: b.status, by: byOf(a), byId: a.id, allowNegative: !!b.allowNegative });
}));
app.post('/api/admin/member/:id/credit', wrap((req) => { const a = admin(req); const u = memberRow(req.params.id); return R.creditCode(db, u.id, clip(req.body?.code, 60), { by: byOf(a), reason: clip(req.body?.reason, 200) }); }));
app.post('/api/admin/codes/reopen', wrap((req) => { const a = admin(req); const b = req.body || {}; return R.reopenCode(db, clip(b.code, 60), { role: b.role, reason: b.reason, by: byOf(a) }); }));
// Who earned from one code (for the Reopen box on Codes).
app.get('/api/admin/codes/:code/earners', wrap((req) => {
  admin(req); const code = R.resolveCode(db, req.params.code);
  return { ok: true, code, rows: db.prepare(`SELECT p.role, p.user_id, COALESCE(NULLIF(u.name,''), u.shop_name) name, SUM(p.amount) amount, GROUP_CONCAT(p.status) statuses, MIN(p.created_at) at
    FROM points p JOIN users u ON u.id=p.user_id WHERE p.code=? AND p.reopened_at IS NULL GROUP BY p.role, p.user_id`).all(code),
    // Reopening the retailer's points deletes this customer warranty (rules.reopenCode); the screen warns first.
    sale: db.prepare("SELECT retailer_id retailerId, started_on startedOn FROM warranties WHERE code=? AND status='active' AND replaces IS NULL").get(code) || null };
}));
// Status tab counts above the Members table.
app.get('/api/admin/members/counts', wrap((req) => {
  admin(req);
  const c = { all: 0, pending: 0, approved: 0, rejected: 0, blocked: 0 };
  for (const r of db.prepare('SELECT status, COUNT(*) n FROM users WHERE deleted_at IS NULL GROUP BY status').all()) { c[r.status] = r.n; c.all += r.n; }
  const k = { none: 0, submitted: 0, approved: 0, rejected: 0 };
  for (const r of db.prepare("SELECT COALESCE(k.status,'none') s, COUNT(*) n FROM users u LEFT JOIN kyc k ON k.user_id=u.id WHERE u.deleted_at IS NULL AND u.role IN ('retailer','electrician') GROUP BY s").all()) k[r.s] = r.n;
  return { ok: true, status: c, kyc: k };
}));
app.get('/api/admin/shops/search', wrap((req) => {
  admin(req); const q = `%${clip(req.query.q, 40)}%`;
  return { ok: true, rows: db.prepare('SELECT key, ledger, firm, town, mobile FROM shops WHERE ledger LIKE ? OR town LIKE ? OR mobile LIKE ? ORDER BY ledger LIMIT 20').all(q, q, q) };
}));

// ---------- KYC (admin) ----------
app.get('/api/admin/kyc/:id', wrap((req) => { admin(req); const u = memberRow(req.params.id); return { ok: true, kyc: kycMasked(K.view(K.rowOf(db, u.id))), reasons: K.REJECT_REASONS }; }));
app.post('/api/admin/kyc/:id', wrap((req) => { const a = admin(req); const u = memberRow(req.params.id); return kycOut(K.adminEdit(db, u.id, req.body || {}, byOf(a))); }));
app.post('/api/admin/kyc/:id/decide', wrap((req) => { const a = admin(req); const u = memberRow(req.params.id); const b = req.body || {}; return kycOut(K.decide(db, u.id, { status: b.status, reason: b.reason, by: byOf(a) })); }));
app.post('/api/admin/kyc/:id/reveal', wrap((req) => { const a = admin(req); const u = memberRow(req.params.id); return K.reveal(db, u.id, byOf(a), req.body?.field === 'pan' ? 'pan' : 'account_no'); }));
app.post('/api/admin/kyc/:id/photo', express.raw({ type: ['image/*', 'application/octet-stream'], limit: '6mb' }), wrap((req) => {
  const a = admin(req); const u = memberRow(req.params.id);
  return K.savePhoto(db, u.id, String(req.query.kind || ''), req.body, { by: byOf(a), admin: true });
}));
app.get('/api/admin/kyc-file/:name', (req, res) => {
  try { admin(req); } catch (e) { return res.status(e.status || 401).send(e.message); }
  const f = K.filePath(req.params.name);
  if (!f) return res.status(404).send('Not found');
  res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.sendFile(f);
});

const phoneOf = (req) => {
  const p = Sms.phoneForToken(db, String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
  if (!p) throw R.httpErr(401, 'This phone is not paired. Pair it again from the admin page.');
  return p;
};
app.post('/api/sms-phone/pair', wrap((req) => {
  limit(`pair:${req.ip}`, 10, 3600e3);
  const out = Sms.pair(db, req.body || {});
  audit('sms-phone', 'sms phone paired', { id: out.phoneId, name: out.name });
  return out;
}));
// Long wait: answers as soon as a message is queued, or after 25 s with nothing.
app.post('/api/sms-phone/next', wrap(async (req) => {
  let p = phoneOf(req);
  Sms.heartbeat(db, p, req.body || {});
  let jobs = Sms.take(db, p);
  if (!jobs.length) {
    await Sms.waitForWork(Math.min(25000, Math.max(0, +(req.body?.waitMs ?? 25000))));
    p = phoneOf(req);
    jobs = Sms.take(db, p);
  }
  return { ok: true, jobs };
}));
app.post('/api/sms-phone/done', wrap((req) => Sms.done(db, phoneOf(req), req.body || {})));
app.get('/api/admin/sms', wrap((req) => { admin(req); const c = A.otpConfig(); return { ok: true, mode: c.mode || null, modeProblem: c.problem, ...smsChoice(), ...Sms.status(db) }; }));
app.post('/api/admin/sms/choice', wrap((req) => { const a = ownerAdmin(req);
  saveSms(req.body || {}); A.checkOtpConfig(); audit(a.name, 'sms choice', String(req.body?.mode || 'off')); return { ok: true }; }));
app.post('/api/admin/sms/pair-code', wrap((req) => { const a = ownerAdmin(req);
  audit(a.name, 'sms pair code'); return { ok: true, ...Sms.newPairCode(db), server: PUBLIC_URL }; }));
app.post('/api/admin/sms/:id/remove', wrap((req) => { const a = ownerAdmin(req);
  const removed = Sms.revoke(db, req.params.id); audit(a.name, 'sms phone removed', req.params.id); return { ok: true, removed }; }));
app.post('/api/admin/sms/test', wrap((req) => {
  const a = admin(req);
  const to = A.cleanPhone(req.body?.phone);
  if (!to) throw R.httpErr(400, 'Type a 10-digit mobile number.');
  limit(`smstest:${a.id}`, 5, 3600e3);
  Sms.enqueue(db, { to, body: 'Test from %APP% Loyalty: the SMS phone works.', kind: 'test' });
  audit(a.name, 'sms test', to);
  return { ok: true };
}));

if (process.env.SCAN_SEED_FILE && existsSync(process.env.SCAN_SEED_FILE)) {
  const seed = JSON.parse(readFileSync(process.env.SCAN_SEED_FILE, 'utf8'));
  if (seed.products) upsertProducts(db, seed.products);
  if (seed.shops) upsertShops(db, seed.shops);
}
// The first admin(s): phones in SCAN_ADMIN_PHONES can sign in by OTP as admin.
for (const p of String(process.env.SCAN_ADMIN_PHONES || '').split(',').map(A.cleanPhone).filter(Boolean)) {
  db.prepare("INSERT OR IGNORE INTO users(role, phone, name, status, approved_by, approved_at, admin_level) VALUES ('admin',?,'Owner','approved','setup',?,'owner')").run(p, sqlNow());
}

// A body over the limit (photo, PDF) or broken JSON answers in JSON, so the phone can say why.
app.use((err, req, res, next) => {
  if (!err || res.headersSent) return next(err);
  if (err.type === 'entity.too.large') return res.status(413).json({ ok: false, error: 'That file is too big.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: 'Send JSON.' });
  return next(err);
});
app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'Not found' }));
app.use((req, res) => sendPage(res.status(404), 'index.html'));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = +process.env.PORT || 5400;
  const server = app.listen(port, process.env.HOST || '127.0.0.1', () => { console.log(fill(`%APP% Loyalty on http://localhost:${port}  (codes point to ${PUBLIC_URL})`)); process.send?.({ ready: true }); });
  server.on('error', (e) => { console.error(e.message); if (process.send) process.send({ portBusy: e.code === 'EADDRINUSE' }, () => process.exit(1)); else process.exit(1); });
  if (process.send) process.on('disconnect', () => { try { db.close(); } finally { process.exit(0); } }); // Avatar closed: close too
  startBridge();
}
