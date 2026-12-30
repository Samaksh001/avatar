import { effective, pointsFor, coverOf, httpErr } from './rules.mjs';
import { settings } from './db.mjs';
import { bonusFor } from './boosts.mjs';
import { safeVideoUrl, listDocs } from './catalogue.mjs';
import { brand } from './brand.mjs';
import { picFor } from './looks.mjs';
import { mediaFor } from './productMedia.mjs';

const SHOPS = ['retailer', 'partner', 'stockist'];
const OFFICE = ['admin', 'godown'];
const clean = (s, n = 60) => String(s ?? '').trim().slice(0, n);

export function findProduct(d, { id, code, unit } = {}) {
  const n = Math.round(Number(id));
  if (n > 0) return d.prepare('SELECT * FROM products WHERE id=?').get(n);
  const c = clean(code, 40);
  if (c) return d.prepare('SELECT * FROM products WHERE item_code=? ORDER BY active DESC, in_app DESC, id LIMIT 1').get(c);
  const u = clean(unit, 40).toUpperCase();
  if (u) return d.prepare('SELECT p.* FROM codes c JOIN products p ON p.id=c.product_id WHERE c.code=?').get(u);
  return null;
}

export function productPage(d, ref, user, { now = Date.now() } = {}) {
  const raw = findProduct(d, ref);
  if (!raw) throw httpErr(404, 'This product is not in the %BRAND% list.');
  const p = effective(d, raw);
  const s = settings(d);
  const role = user?.role || '';
  const shop = SHOPS.includes(role), office = OFFICE.includes(role), elec = role === 'electrician';
  const pts = pointsFor(p, s);
  const mine = elec ? 'electrician' : shop && role !== 'stockist' ? 'retailer' : null;
  const base = mine ? pts[mine] || 0 : 0;
  const bonus = mine && base > 0 ? bonusFor(d, { role: mine, user, product: p, base, when: now }) : { amount: 0, boosts: [] };
  const media = mediaFor(p);
  const photos = [];
  if (raw.photo) photos.push({ src: raw.photo, big: raw.photo, own: true });
  photos.push(...media.photos);
  if (!photos.length) { const f = picFor(raw); photos.push({ src: f, big: f, cut: true }); }
  const family = p.sub_group_name || p.group_name || p.category || '';
  // the same sub-group of the company's own items: other sizes and colours
  const siblings = raw.sub_group_id ? d.prepare('SELECT id, name, item_code FROM products WHERE active=1 AND in_app=1 AND id<>? AND sub_group_id=? ORDER BY name LIMIT 24')
    .all(raw.id, raw.sub_group_id).map((r) => ({ id: r.id, name: r.name, code: r.item_code, chip: '' })) : [];
  const docs = user ? listDocs(d).filter((x) => x.family && [p.group_name, p.sub_group_name, p.category].filter(Boolean).some((f) => f.toLowerCase() === String(x.family).toLowerCase()))
    .slice(0, 6).map((x) => ({ kind: x.kind, title: x.title, url: x.url })) : [];
  return {
    ok: true,
    product: {
      id: raw.id, name: raw.name, code: raw.item_code || '', family, unit: raw.unit || '',
      sold: !!(raw.active && raw.in_app),
      rlp: (shop || office) && Number(raw.rlp) > 0 ? Number(raw.rlp) : null,
      points: {
        mine: mine ? base : null, who: mine,
        retailer: shop || office ? pts.retailer || 0 : null,
        electrician: shop || office || elec ? pts.electrician || 0 : null,
        bonus: bonus.amount, bonusNames: bonus.boosts.map((b) => b.name),
      },
      cover: coverOf(p, s),
      howTo: raw.how_to || '', video: safeVideoUrl(raw.video_url),
      photos, models: media.models, site: brand().website,
      siblings, docs,
    },
  };
}
