// The picture of a product: its own photo, or a plain drawn box with its first letters (lib/brand.mjs).
export const picFor = (p) => p.photo || `/looks/box.svg?n=${encodeURIComponent(String(p.name || '').slice(0, 60))}`;

// item code -> picture, for the screens that know only the code
let served = null, servedAt = 0;
export function fullMap(d, maxAgeMs = 10 * 60 * 1000) {
  if (!served || Date.now() - servedAt >= maxAgeMs) {
    const rows = d.prepare("SELECT item_code, name, photo FROM products WHERE trim(item_code)<>''").all();
    served = JSON.stringify({ codes: Object.fromEntries(rows.map((p) => [String(p.item_code).trim(), picFor(p)])) }); servedAt = Date.now();
  }
  return served;
}
export const forgetMap = () => { served = null; };
