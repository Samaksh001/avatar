import fs from 'node:fs';
import path from 'node:path';
import * as Store from './store.mjs';
import { photoFor } from '../retailerPhotos.mjs';
import { DATA_ROOT } from '../../appPaths.mjs';
import { orderPriceForProduct } from './orderPrice.mjs';
import { hiddenDuplicateIds } from './duplicates.mjs';
import { effectivePack } from './packs.mjs';
import { getActivePriceForItem } from '../pricing/activePriceLookup.mjs';
import { itemGstRate } from '../itemGst.mjs';
import { withoutGst } from '../gstRate.mjs';

const sitePhoto = (p) => (/^\d{5}$/.test(String(p.code || '').trim()) ? photoFor(`${String(p.code).trim()} ${p.name || ''}`) : null);

export const OWN_PHOTO_DIR = path.join(DATA_ROOT, 'price-book-photos');
const MAX_BYTES = 1_500_000;

function orderRateOf(p, mainLink, gst) {
  const fromBook = orderPriceForProduct(p.id);
  if (fromBook) return fromBook.withGst === false ? fromBook.price : Math.round(withoutGst(fromBook.price, gst) * 100) / 100;
  if (!mainLink) return null;
  if (effectivePack(mainLink, { name: mainLink.tally_name }, p) !== 1) return null;
  const old = Number(getActivePriceForItem(mainLink.tally_name)?.sellingPrice) || 0;
  return old > 0 ? Math.round(old * 100) / 100 : null;
}

export function catalogue({ orderRates = false } = {}) {
  const hidden = hiddenDuplicateIds(Store.listProducts(), new Set(Store.listLinks().map((l) => l.product_id)));
  // A row just added on the grid waits here until it has a real name.
  const unnamed = (p) => p.name === 'New product';
  const products = Store.listProducts().filter((p) => !hidden.has(p.id) && !unnamed(p));
  const own = new Map(Store.listPhotos().map((p) => [p.product_id, p]));
  const mainLink = new Map(Store.listMainLinks().map((l) => [l.product_id, l]));
  const firstId = new Map();
  for (const p of products) if (!firstId.has(p.sheet) || p.id < firstId.get(p.sheet)) firstId.set(p.sheet, p.id);
  const sheets = [...firstId.keys()].sort((a, b) => firstId.get(a) - firstId.get(b));
  const order = new Map(sheets.map((s, i) => [s, i]));
  let version = '';
  const rows = products
    .slice()
    .sort((a, b) => order.get(a.sheet) - order.get(b.sheet) || a.sort_no - b.sort_no || a.id - b.id)
    .map((p) => {
      const mine = own.get(p.id);
      const g = itemGstRate(mainLink.get(p.id)?.tally_name, { sheetPct: p.gst_pct });
      if (p.updated_at > version) version = p.updated_at;
      if (mine && mine.updated_at > version) version = mine.updated_at;
      const site = mine ? null : sitePhoto(p);
      return {
        id: p.id, code: p.code, name: p.name, sheet: p.sheet, section: p.section, unit: p.unit,
        rlp: p.rlp, gst: g.rate, gstAssumed: g.assumed,
        ...(orderRates ? { orderRate: orderRateOf(p, mainLink.get(p.id), g) } : {}),
        photo: mine ? `/pbp/${mine.file}` : site, ownPhoto: !!mine,
      };
    });
  return { version, sheets, rows, withPhoto: rows.filter((r) => r.photo).length };
}

export function savePhoto(productId, dataUrl, { by } = {}) {
  const p = Store.getProduct(productId);
  if (!p) throw new Error('That product is not in the Price Book.');
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('Send the photo as a JPEG, PNG or WebP picture.');
  const bytes = Buffer.from(m[2], 'base64');
  if (!bytes.length) throw new Error('That photo is empty.');
  if (bytes.length > MAX_BYTES) throw new Error('That photo is too large (1.5 MB at most).');
  fs.mkdirSync(OWN_PHOTO_DIR, { recursive: true });
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const file = `${productId}-${Date.now().toString(36)}.${ext}`;
  fs.writeFileSync(path.join(OWN_PHOTO_DIR, file), bytes);
  Store.setPhoto(productId, file, { by });
  return { ok: true, photo: `/pbp/${file}` };
}

export function removePhoto(productId) {
  const old = Store.getPhoto(productId);
  if (!old) return { ok: true };
  Store.removePhoto(productId); 
  const p = Store.getProduct(productId);
  return { ok: true, photo: p ? sitePhoto(p) : null };
}
