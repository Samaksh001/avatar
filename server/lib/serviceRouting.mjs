import { loadLocationMaster, geoNorm } from './geoMarket/locationMaster.mjs';
import { parseLedgerLocation } from './geoMarket/addressParser.mjs';

export const NEAR_KM = 80;

let master = null;
const geo = () => { if (!master) { try { master = loadLocationMaster(); } catch { master = null; } } return master; };

const km = (a, b) => {
  if (![a?.lat, a?.lng, b?.lat, b?.lng].every((v) => Number.isFinite(Number(v)) && v !== null)) return null;
  const r = Math.PI / 180; const dLat = (b.lat - a.lat) * r; const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
};

export function placeOf({ city = '', area = '', address = '', name = '' } = {}) {
  const m = geo();
  const text = geoNorm([area, city, address, name].filter(Boolean).join(' '));
  let rec = null;
  if (m && city) rec = m.cityRecord(city) || (m.districtRecord(city) ? { city: '', ...m.districtRecord(city) } : null);
  if (m && !rec && (address || name || area)) {
    const p = parseLedgerLocation({ address: [area, address].filter(Boolean).join(', '), name }, m);
    if (p.city || p.district) rec = { city: p.city, district: p.district, lat: p.lat, lng: p.lng };
  }
  return { city: rec?.city || (rec ? '' : String(city || '').trim()), district: rec?.district || '', lat: rec?.lat ?? null, lng: rec?.lng ?? null, text };
}

export function routeToCentre(centres, place) {
  if (!place || (!place.text && !place.city && !place.district)) return null;
  const load = (c) => Number(c.open_jobs || 0);
  const pick = (rows, why) => (rows.length ? { centre: rows.slice().sort((a, b) => load(a) - load(b))[0], why } : null);
  const coverOf = (c) => { try { return JSON.parse(c.area_coverage_json || '[]').map((v) => geoNorm(v)).filter((v) => v.length >= 3); } catch { return []; } };
  const padded = ` ${place.text} `;
  const covered = centres.filter((c) => coverOf(c).some((v) => padded.includes(` ${v} `)));
  if (covered.length) return pick(covered, 'covers the shop\'s area');
  const where = centres.map((c) => ({ c, p: placeOf({ city: c.city || '', address: c.address || '', name: c.ledger_name || '' }) }));
  const town = place.city ? geoNorm(place.city) : '';
  if (town) { const same = where.filter((x) => x.p.city && geoNorm(x.p.city) === town).map((x) => x.c); if (same.length) return pick(same, `in ${place.city}`); }
  const dist = place.district ? geoNorm(place.district) : '';
  if (dist) { const same = where.filter((x) => x.p.district && geoNorm(x.p.district) === dist).map((x) => x.c); if (same.length) return pick(same, `in ${place.district} district`); }
  const near = where.map((x) => ({ c: x.c, d: km(place, x.p) })).filter((x) => x.d != null && x.d <= NEAR_KM).sort((a, b) => a.d - b.d);
  if (near.length) return { centre: near[0].c, why: `nearest, about ${Math.round(near[0].d)} km` };
  return null;
}
