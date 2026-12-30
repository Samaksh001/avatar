import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { catalogue, OWN_PHOTO_DIR } from './priceBook/catalogue.mjs';
import { normName } from './util.mjs';
import { mentionsOwnBrand, isOwnBrandGroup, hasOwnBrand, ownBrandName, profile, profileVersion } from './companyProfile.mjs';
import { publicAppUrl, websiteUrl } from './webAddress.mjs';
import { loyaltyLink, loyaltySecret, loyaltyStatus, setLoyalty } from './loyaltyRunner.mjs';

/** { secret, url, call }: the shared key, the address people open, and the address this server calls. */
export const scanConfig = loyaltyLink;

function secretOk(req, secret) {
  const got = Buffer.from(String(req.headers['x-scan-secret'] || ''));
  const want = Buffer.from(secret);
  return got.length === want.length && timingSafeEqual(got, want);
}

export function signScanLink(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

export const RETAILER_SSO_TTL_S = 120;
export function makeRetailerSsoToken(shop, secret, { now = Date.now(), nonce = randomBytes(16).toString('base64url') } = {}) {
  const iat = Math.floor(now / 1000);
  const mobile = String(shop.mobile || '').replace(/\D/g, '').slice(-10);
  return signScanLink({
    v: 1, ledger: String(shop.ledger || ''), firm: String(shop.firm || ''), name: String(shop.name || shop.ledger || ''),
    mobile, town: String(shop.town || ''), iat, exp: iat + RETAILER_SSO_TTL_S, nonce,
  }, secret);
}
export function retailerSsoUrl(shop, opts = {}, cfg = scanConfig()) {
  if (!cfg.secret || !cfg.url) return { ok: false, status: 503, error: 'Loyalty is not set up yet.' };
  if (!shop?.ledger || !shop?.firm) return { ok: false, status: 400, error: 'This login has no shop.' };
  const t = makeRetailerSsoToken(shop, cfg.secret, opts);
  return { ok: true, url: `${cfg.url}/sso?t=${encodeURIComponent(t)}&next=${encodeURIComponent('/me')}` };
}

let shopCache = { at: 0, rows: null };
let stockCache = { at: 0, rows: null, look: -1 };

const SKIP_GROUP = /\b(old|closed|discontinued|discontinue)\b/i;
const SERVICE = /\bservices?\b/i;
const JUST_BRAND = / (group|products?|items?|goods)$/i;
/** Every stock item of the company's own brand, or every item when it has no brand of its own. */
export function scanStockItems(warehouses, pbRows = []) {
  const rlpByCode = new Map();
  for (const r of pbRows) if (r?.code && !rlpByCode.has(String(r.code))) rlpByCode.set(String(r.code), r.rlp ?? null);
  const out = new Map();
  for (const wh of warehouses) {
    for (const m of wh?.itemMeta?.values?.() || []) {
      const name = String(m.name || '').trim();
      const direct = String(m.directStockGroup || m.group || '');
      const path = String(m.stockGroupPath || direct);
      const segs = path.split(' / ').map((s) => s.trim()).filter(Boolean);
      const own = (s) => mentionsOwnBrand(s) || isOwnBrandGroup(s);
      if (!name || (hasOwnBrand() && !own(name) && !segs.some(own) && !own(direct))) continue;
      if (/\(\s*closed\s*\)/i.test(name)) continue;
      if (segs.some((s) => SKIP_GROUP.test(s)) || SKIP_GROUP.test(direct)) continue;
      if (segs.some((s) => SERVICE.test(s)) || SERVICE.test(direct)) continue;
      const unit = String(m.unit || '').trim();
      if (!unit || /^not applicable$/i.test(unit)) continue;
      const i = profile().brand.mode === 'match' ? segs.findIndex(own) : -1; // the group right under the brand's own group
      let root = segs[0] || direct;
      if (i >= 0) root = (normName(segs[i].replace(JUST_BRAND, '')) === normName(ownBrandName()) && segs[i + 1]) ? segs[i + 1] : segs[i];
      const code = (String(m.aliases || '').match(/(?<!\d)\d{5}(?!\d)/) || [])[0] || '';
      const key = normName(name);
      const row = { key, name, group: direct, root, unit, code, rlp: code && rlpByCode.has(code) ? rlpByCode.get(code) : null, hsn: m.hsnCode || '', gst: m.gstRate ?? null };
      const prev = out.get(key);
      if (!prev || (!prev.code && row.code)) out.set(key, row);
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function mountScanBridge(app, deps) {
  const guard = (req, res, next) => {
    const secret = loyaltySecret();
    if (!secret) return res.status(503).json({ ok: false, error: 'Loyalty is not set up on this server.' });
    if (!secretOk(req, secret)) return res.status(401).json({ ok: false, error: 'Wrong key.' });
    next();
  };

  // The company's own name, colour, logo and phone, so the loyalty app looks like the company's.
  app.get('/api/scan-bridge/profile', guard, (req, res) => {
    const { app: a, company: c, brand: b } = profile();
    res.json({ ok: true, profile: { app: a.name, firm: c.legalName || a.name, brand: ownBrandName(), brandWords: b.words, accent: a.accent, logo: a.logo, phone: c.phone, whatsapp: c.whatsapp, email: c.email, address: c.address, website: websiteUrl(), appUrl: publicAppUrl() || '' } });
  });

  app.get('/api/scan-bridge/products', guard, (req, res) => {
    const c = catalogue();
    res.json({ ok: true, version: c.version, rows: c.rows.map((r) => ({ id: r.id, code: r.code || '', name: r.name, sheet: r.sheet, section: r.section, unit: r.unit, rlp: r.rlp, photo: r.photo || null })) });
  });

  app.get('/api/scan-bridge/photo', guard, (req, res) => {
    const p = String(req.query.path || '');
    if (!p.startsWith('/pbp/')) return res.status(404).end();
    const file = path.join(OWN_PHOTO_DIR, path.basename(p));
    if (!existsSync(file)) return res.status(404).end();
    res.sendFile(file);
  });

  app.get('/api/scan-bridge/shops', guard, async (req, res) => {
    try {
      if (shopCache.rows && Date.now() - shopCache.at < 10 * 60e3) return res.json({ ok: true, rows: shopCache.rows, cached: true });
      const names = new Set(deps.combinedCompanyNames());
      const companies = (deps.listCompanies()?.companies || []).filter((c) => names.has(c.name));
      const loaded = companies.filter((c) => deps.isCompanyLoaded(c.key));
      if (!loaded.length) return res.status(503).json({ ok: false, error: 'The books are still loading. Try again in a few minutes.' });
      const [{ loadLocationMaster }, { resolveShopTown }, geo] = await Promise.all([
        import('./geoMarket/locationMaster.mjs'), import('./townOfShop.mjs'), import('./geoMarket/geoStore.mjs'),
      ]);
      let aliases = []; let overrides = new Map();
      try { aliases = geo.loadAliases(); } catch {  }
      try { overrides = geo.loadOverridesByFirm(); } catch {  }
      const master = loadLocationMaster(aliases);
      const rows = [];
      for (const c of loaded) {
        const wh = deps.getWarehouse(c.key);
        for (const l of wh.ledgersArr || []) {
          if (!l.isCustomer || l.isSupplier) continue;
          let town = '';
          try { const r = resolveShopTown(l, master, overrides.get?.(wh.firm || wh.name)?.get?.(normName(l.name))); town = r.city || r.district || ''; } catch {  }
          rows.push({ ledger: l.name, firm: c.name, town, address: String(l.address || '').slice(0, 200), mobile: l.mobile || l.phone || '', gstin: l.gstin || '' });
        }
      }
      shopCache = { at: Date.now(), rows };
      res.json({ ok: true, rows, companies: loaded.map((c) => c.name), missing: companies.filter((c) => !loaded.includes(c)).map((c) => c.name) });
    } catch (e) { console.error(e); res.status(500).json({ ok: false, error: 'Could not read the shops.' }); }
  });

  app.get('/api/scan-bridge/stock-items', guard, (req, res) => {
    try {
      if (stockCache.rows && stockCache.look === profileVersion() && Date.now() - stockCache.at < 10 * 60e3) {
        res.set('X-Item-Count', String(stockCache.rows.length));
        return res.json({ ok: true, count: stockCache.rows.length, rows: stockCache.rows, cached: true });
      }
      const names = new Set(deps.combinedCompanyNames());
      const companies = (deps.listCompanies()?.companies || []).filter((c) => names.has(c.name));
      const loaded = companies.filter((c) => deps.isCompanyLoaded(c.key));
      if (!loaded.length) return res.status(503).json({ ok: false, error: 'The books are still loading. Try again in a few minutes.' });
      let pb = [];
      try { pb = catalogue().rows || []; } catch { pb = []; }
      const rows = scanStockItems(loaded.map((c) => deps.getWarehouse(c.key)), pb);
      stockCache = { at: Date.now(), rows, look: profileVersion() };
      res.set('X-Item-Count', String(rows.length));
      res.json({ ok: true, count: rows.length, rows, companies: loaded.map((c) => c.name), missing: companies.filter((c) => !loaded.includes(c)).map((c) => c.name) });
    } catch (e) { console.error(e); res.status(500).json({ ok: false, error: 'Could not read the stock items.' }); }
  });

  // ---- the Loyalty page (Admin only) ----
  const adminOnly = [deps.requireAuth, (req, res, next) => (req.user?.role === 'Admin' ? next() : res.status(403).json({ ok: false, error: 'Only an Admin can do this.' }))];
  const seen = () => { const { secret, url } = scanConfig(); return { ok: true, ...loyaltyStatus(), configured: !!(secret && url), url: url || null }; };
  app.get('/api/scan/info', adminOnly, (req, res) => res.json(seen()));
  app.post('/api/scan/settings', adminOnly, async (req, res) => {
    try { await setLoyalty({ on: req.body?.on, webAddress: req.body?.webAddress }); res.json(seen()); }
    catch (e) { if (!e.status) console.error(e); res.status(e.status || 500).json({ ok: false, error: e.status ? e.message : 'Could not save this. Try again.' }); }
  });
  app.post('/api/scan/open', adminOnly, (req, res) => {
    const { secret, url } = scanConfig();
    if (!secret || !url) return res.status(503).json({ ok: false, error: 'Loyalty is not running. Switch it on first.' });
    const now = Date.now();
    const t = signScanLink({ kind: 'admin', name: req.user.name || req.user.username || 'Admin', bi: String(req.user.id ?? req.user.username ?? 'admin'), iat: now, exp: now + 120e3, nonce: randomBytes(16).toString('base64url') }, secret);
    res.json({ ok: true, url: `${url}/sso?t=${encodeURIComponent(t)}` });
  });
}
