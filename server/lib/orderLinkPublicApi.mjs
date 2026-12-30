import crypto from 'node:crypto';
import { loadSettings } from '../config.mjs';
import { openOrderLink } from '../../cloud/shared/orderLink.mjs';
import { companyIdFromName } from '../../cloud/shared/bridgeProtocol.mjs';
import { listCompanies as runtimeListCompanies } from './warehouseRuntime.mjs';
import * as RateLimit from './rateLimit.mjs';

export const ORDER_LINK_API_PREFIX = '/api/public/order-link';
export const ORDER_LINK_HEADER = 'x-avatar-order-link';
export const ORDER_LINK_CATALOGUE_PATH = `${ORDER_LINK_API_PREFIX}/catalogue`;
export const ORDER_LINK_PLACE_PATH = `${ORDER_LINK_API_PREFIX}/place`;
export const PUBLIC_ORDER_LINK_PATHS = Object.freeze(['/public/order-link/catalogue', '/public/order-link/place']);
export const MAX_BODY_BYTES = 64 * 1024; 

/** Only the two demo ids need a table. Every other link finds its company in the company list by its name. */
export const DEFAULT_COMPANY_FIRMS = Object.freeze({
  alphademo2: 'Alpha Electricals Testing',
  betademo2: 'Beta Pipes Testing',
});

export const ORDER_LINK_RATE_LIMITS = Object.freeze({
  catalogueIp: Object.freeze({ windowMs: 60_000, max: 240 }),
  placeIp: Object.freeze({ windowMs: 60_000, max: 60 }),
  catalogueLink: Object.freeze({ windowMs: 60_000, max: 30 }),
  placeLink: Object.freeze({ windowMs: 60_000, max: 10 }),
  invalidIp: Object.freeze({ windowMs: 15 * 60_000, max: 60 }),
});

export const ORDER_LINK_MESSAGES = Object.freeze({
  methodNotAllowed: 'Method not allowed',
  notFound: 'Not found',
  notValidAnyMore: 'This order link is not valid any more. Ask the office for a new one.',
  unreadable: 'The order could not be read',
  tooLarge: 'Order is too large',
  refresh: 'Please refresh the page and send the order again.',
  addItem: 'Add at least one item.',
  busy: 'Too many requests. Please wait and try again.',
  notSetUp: 'Orders from this link are not set up yet. Please message the office.',
  failed: 'Something went wrong. Please try again.',
});

const REQUEST_ID_FORMAT = /^[A-Za-z0-9_-]{8,64}$/;


function tableFrom(overrides) {
  const table = new Map(Object.entries(DEFAULT_COMPANY_FIRMS).map(([slug, firm]) => [slug.toLowerCase(), firm]));
  const entries = overrides instanceof Map ? [...overrides.entries()] : Object.entries(overrides || {});
  for (const [slug, firm] of entries) {
    const key = String(slug || '').trim().toLowerCase();
    if (!key) continue;
    if (firm == null || String(firm).trim() === '') table.delete(key); 
    else table.set(key, String(firm).trim());
  }
  return table;
}

export function resolveOrderLinkFirm(companyId, { companyFirms, listCompanies = runtimeListCompanies } = {}) {
  const id = String(companyId ?? '').trim();
  if (!id || id === '__combined__') return null;
  let companies = [];
  try { const listed = listCompanies(); companies = Array.isArray(listed?.companies) ? listed.companies : []; } catch { return null; }
  const known = new Map();
  for (const company of companies) {
    for (const label of [company?.key, company?.name]) if (label) known.set(String(label).trim().toLowerCase(), company);
  }
  const lower = id.toLowerCase();
  const wanted = tableFrom(companyFirms).get(lower);
  let match = wanted ? known.get(wanted.toLowerCase()) : (known.get(lower) || null);
  if (!wanted && !match) {
    for (const company of companies) {
      for (const label of [company?.name, company?.key]) {
        if (!label) continue;
        let slug = '';
        try { slug = companyIdFromName(label); } catch {  }
        if (slug && slug === lower) { match = company; break; }
      }
      if (match) break;
    }
  }
  return match ? { firm: match.key || match.name, name: match.name || match.key } : null;
}

export function linkScopedRequestId(firm, ledger, requestId) {
  const shop = String(ledger || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  const digest = crypto.createHash('sha256').update(`order-link|${firm}|${shop}|${requestId}`).digest('hex');
  return `ol${digest.slice(0, 40)}`;
}


function defaultSecret() {
  return String(loadSettings().nativeCloudSyncSecret || process.env.NATIVE_PREVIEW_SYNC_SECRET || '').trim();
}

function bodyStatus(error) { return error?.status === 413 ? 413 : 400; }

export function createOrderLinkPublicApi(deps = {}) {
  const getSecret = deps.getSecret || defaultSecret;
  const listCompanies = deps.listCompanies || runtimeListCompanies;
  const clock = deps.now || (() => Date.now());
  const log = deps.log || console;
  const limits = { ...ORDER_LINK_RATE_LIMITS, ...(deps.rateLimits || {}) };
  const rateStore = deps.rateStore || RateLimit.createStore();
  const cacheMs = deps.catalogueCacheMs ?? 60_000;
  const cacheMax = deps.catalogueCacheMax ?? 40;
  const catalogueCache = new Map(); 
  let libPromise = null;
  const lib = async () => {
    if (deps.orderLink) return deps.orderLink;
    libPromise ??= import('./orderLink.mjs');
    return libPromise;
  };

  const send = (res, status, body, headers = {}) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    return res.status(status).json(body);
  };
  const fail = (res, status, error, extra = {}, headers = {}) => send(res, status, { ok: false, ...extra, error }, headers);
  const describe = (req) => `${req.method} ${String(req.path || '').slice(0, 40)}`;

  function allow(key, limit, now) {
    if (Math.random() < 0.01) RateLimit.sweep(rateStore, now);
    return RateLimit.consume(rateStore, key, limit, now);
  }
  function tooBusy(res, decision) {
    return fail(res, 429, ORDER_LINK_MESSAGES.busy, { retryAfterSec: decision.retryAfterSec }, { 'Retry-After': String(decision.retryAfterSec) });
  }

  function routeOf(req) {
    const route = String(req.path || '/').split('?')[0].replace(/\/+$/, '').toLowerCase();
    if (route === '/catalogue') return 'catalogue';
    if (route === '/place') return 'place';
    return null;
  }

  async function admit(req, res, route) {
    const placing = route === 'place';
    if (req.method !== (placing ? 'POST' : 'GET')) {
      send(res, 405, { ok: false, error: ORDER_LINK_MESSAGES.methodNotAllowed }, { Allow: placing ? 'POST' : 'GET' });
      return null;
    }
    const now = clock();
    const ip = RateLimit.clientIp(req);
    const ipDecision = allow(`olink:ip:${route}:${ip}`, placing ? limits.placeIp : limits.catalogueIp, now);
    if (!ipDecision.allowed) { tooBusy(res, ipDecision); return null; }

    const secret = getSecret();
    if (!secret) {
      log.warn?.('  Order link: no sync secret is configured, so no link can be opened');
      fail(res, 503, ORDER_LINK_MESSAGES.notSetUp);
      return null;
    }
    const supplied = req.headers[ORDER_LINK_HEADER];
    const token = typeof supplied === 'string' ? supplied : '';
    const link = await openOrderLink(token, secret, { now });
    if (!link.ok) {
      const bad = allow(`olink:bad:${ip}`, limits.invalidIp, now);
      if (!bad.allowed) { tooBusy(res, bad); return null; }
      fail(res, 401, link.error, { expired: !!link.expired });
      return null;
    }
    const linkKey = crypto.createHash('sha256').update(token).digest('hex').slice(0, 24);
    const perLink = allow(`olink:tok:${route}:${linkKey}`, placing ? limits.placeLink : limits.catalogueLink, now);
    if (!perLink.allowed) { tooBusy(res, perLink); return null; }
    return { link, now };
  }

  async function readBody(req) {
    const declared = Number(req.headers['content-length'] || 0);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw Object.assign(new Error('too large'), { status: 413 });
    if (req.headers['content-length'] === '0') throw Object.assign(new Error('unreadable'), { status: 400 });
    let parsed;
    if (req._body === true) {
      parsed = req.body;
      if (Buffer.byteLength(JSON.stringify(parsed ?? null)) > MAX_BODY_BYTES) throw Object.assign(new Error('too large'), { status: 413 });
    } else {
      const raw = await new Promise((resolve, reject) => {
        const chunks = []; let size = 0; let settled = false;
        const timer = setTimeout(() => settle(reject, new Error('timed out')), 15_000);
        const settle = (fn, value) => { if (!settled) { settled = true; clearTimeout(timer); fn(value); } };
        if (req.readableEnded) { settle(resolve, ''); return; }
        req.on('data', (chunk) => {
          if (settled) return;
          size += chunk.length;
          if (size > MAX_BODY_BYTES) { settle(reject, Object.assign(new Error('too large'), { status: 413 })); return; }
          chunks.push(chunk);
        });
        req.on('end', () => settle(resolve, Buffer.concat(chunks).toString('utf8')));
        req.on('error', (error) => settle(reject, error));
        req.on('aborted', () => settle(reject, new Error('aborted')));
      });
      try { parsed = JSON.parse(raw); } catch { throw Object.assign(new Error('unreadable'), { status: 400 }); }
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Object.assign(new Error('unreadable'), { status: 400 });
    return parsed;
  }

  async function catalogue(req, res, { link, now }) {
    const office = resolveOrderLinkFirm(link.companyId, { companyFirms: deps.companyFirms, listCompanies });
    if (!office) return fail(res, 404, ORDER_LINK_MESSAGES.notValidAnyMore);
    const cacheKey = `${office.firm}\u0000${link.ledger}`;
    const hit = catalogueCache.get(cacheKey);
    if (hit && cacheMs > 0 && now - hit.at < cacheMs) return send(res, 200, hit.body);
    const result = (await lib()).catalogueFor({ firm: office.firm, ledger: link.ledger, now: new Date(now) });
    if (!result?.ok) return fail(res, result?.loading ? 503 : 404, result?.error || ORDER_LINK_MESSAGES.notValidAnyMore);
    const body = { ok: true, shop: result.shop, company: result.company, items: result.items, usual: result.usual, brands: result.brands };
    if (cacheMs > 0) {
      catalogueCache.set(cacheKey, { at: now, body });
      while (catalogueCache.size > cacheMax) catalogueCache.delete(catalogueCache.keys().next().value);
    }
    return send(res, 200, body);
  }

  async function place(req, res, { link, now }) {
    let body;
    try { body = await readBody(req); } catch (error) {
      return fail(res, bodyStatus(error), bodyStatus(error) === 413 ? ORDER_LINK_MESSAGES.tooLarge : ORDER_LINK_MESSAGES.unreadable);
    }
    const office = resolveOrderLinkFirm(link.companyId, { companyFirms: deps.companyFirms, listCompanies });
    if (!office) return fail(res, 400, ORDER_LINK_MESSAGES.notValidAnyMore);

    const requestId = typeof body.requestId === 'string' ? body.requestId.trim() : '';
    if (!REQUEST_ID_FORMAT.test(requestId)) return fail(res, 400, ORDER_LINK_MESSAGES.refresh);
    if (!Array.isArray(body.items)) return fail(res, 400, ORDER_LINK_MESSAGES.addItem);
    if (body.items.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) return fail(res, 400, ORDER_LINK_MESSAGES.unreadable);
    if (body.note != null && typeof body.note !== 'string') return fail(res, 400, ORDER_LINK_MESSAGES.unreadable);

    const items = body.items.map((row) => ({ name: row.name, qty: row.qty }));
    const result = (await lib()).placeOrder({
      firm: office.firm, ledger: link.ledger, requestId: linkScopedRequestId(office.firm, link.ledger, requestId),
      items, note: body.note || '', now: new Date(now),
    });
    if (!result?.ok) return fail(res, result?.loading ? 503 : 400, result?.error || ORDER_LINK_MESSAGES.failed);
    if (!result.repeated) log.log?.(`  Order link: order ${result.orderNumber} placed for ${office.name} (${result.lines} line${result.lines === 1 ? '' : 's'})`);
    return send(res, 200, result.repeated
      ? { ok: true, orderNumber: result.orderNumber, repeated: true }
      : { ok: true, orderNumber: result.orderNumber, lines: result.lines, submitted: result.submitted !== false });
  }

  async function handle(req, res) {
    try {
      const route = routeOf(req);
      if (!route) return fail(res, 404, ORDER_LINK_MESSAGES.notFound);
      const admitted = await admit(req, res, route);
      if (!admitted) return undefined;
      return route === 'place' ? await place(req, res, admitted) : await catalogue(req, res, admitted);
    } catch (error) {
      log.error?.(`  Order link: ${describe(req)} failed: ${String(error?.message || error)}`);
      if (!res.headersSent) return fail(res, 500, ORDER_LINK_MESSAGES.failed);
      return undefined;
    }
  }

  async function handleError(err, req, res, next) {
    const type = typeof err?.type === 'string' ? err.type : '';
    if (res.headersSent || !/^(entity|encoding|charset|request|stream)\./.test(type)) return next(err);
    try {
      const route = routeOf(req);
      if (!route) return fail(res, 404, ORDER_LINK_MESSAGES.notFound);
      const admitted = await admit(req, res, route);
      if (!admitted) return undefined;
      return fail(res, type === 'entity.too.large' ? 413 : 400, type === 'entity.too.large' ? ORDER_LINK_MESSAGES.tooLarge : ORDER_LINK_MESSAGES.unreadable);
    } catch (error) {
      log.error?.(`  Order link: ${describe(req)} failed: ${String(error?.message || error)}`);
      return res.headersSent ? undefined : fail(res, 500, ORDER_LINK_MESSAGES.failed);
    }
  }

  return { handle, handleError, rateStore, catalogueCache, resolveFirm: (companyId) => resolveOrderLinkFirm(companyId, { companyFirms: deps.companyFirms, listCompanies }) };
}

export function mountOrderLinkPublicApi(app, deps = {}) {
  const api = createOrderLinkPublicApi(deps);
  app.use(ORDER_LINK_API_PREFIX, (req, res) => { void api.handle(req, res); });
  app.use(ORDER_LINK_API_PREFIX, (err, req, res, next) => { void api.handleError(err, req, res, next); });
  return api;
}
