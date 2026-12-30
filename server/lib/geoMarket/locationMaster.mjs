import seed from './locationMasterSeed.mjs';
import { COMMON_WORDS } from './indiaTowns.mjs';

export function geoNorm(s) {
  return (s || '').toLowerCase().replace(/[^a-z]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const _cache = new Map();
const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Changes when any place added by the company changes. */
export const aliasVersionOf = (aliases = []) => aliases.map((a) => [a.alias, a.city, a.district, a.state, a.lat, a.lng].join('~')).join('|');

export function loadLocationMaster(extraAliases = []) {
  const version = aliasVersionOf(extraAliases);
  if (_cache.has(version)) return _cache.get(version);

  const stateCodes = seed.stateCodes || {};
  const stateIndex = new Map();
  for (const s of seed.states || []) {
    stateIndex.set(geoNorm(s.name), s.name);
    for (const a of s.aliases || []) stateIndex.set(geoNorm(a), s.name);
  }
  for (const name of Object.values(stateCodes)) stateIndex.set(geoNorm(name), name);
  const stateName = (s) => stateIndex.get(geoNorm(s)) || String(s || '').trim();

  // Several towns can share one name (Pratapgarh in Rajasthan and in Uttar Pradesh), so each name keeps a list.
  const places = new Map();
  const cityByName = new Map();
  let cities = 0;
  const addPlace = (phrase, rec, first = false) => {
    if (!phrase) return;
    const list = places.get(phrase) || [];
    if (list.includes(rec)) return;
    places.set(phrase, first ? [rec, ...list] : [...list, rec]);
  };
  const addCity = (rec, own = false) => {
    const record = {
      city: rec.name, district: rec.district || '', state: rec.state ? stateName(rec.state) : '',
      lat: num(rec.lat), lng: num(rec.lng), ...(own ? { own: true } : {}),
    };
    const key = geoNorm(rec.name);
    if (own || !cityByName.has(key)) cityByName.set(key, record);
    addPlace(key, record, own);
    for (const a of rec.aliases || []) addPlace(geoNorm(a), record, own);
    cities++;
    return record;
  };
  for (const c of seed.cities || []) addCity(c);

  const inState = (list, state) => (state ? list?.find((r) => r.state === stateName(state)) : null) || null;
  const cityRecord = (name, state) => {
    const k = geoNorm(name);
    return k ? inState(places.get(k), state) || cityByName.get(k) || places.get(k)?.[0] || null : null;
  };

  const districtByName = new Map();
  const districtPlaces = new Map();
  const addDistrict = (d) => {
    const key = geoNorm(d.name);
    if (districtPlaces.get(key)?.some((r) => r.state === d.state)) return;
    const record = { district: d.name, state: d.state || '', lat: num(d.lat), lng: num(d.lng) };
    if (!districtByName.has(key)) districtByName.set(key, record);
    for (const k of [d.name, ...(d.aliases || [])].map(geoNorm)) districtPlaces.set(k, [...(districtPlaces.get(k) || []), record]);
  };
  for (const d of seed.districts || []) addDistrict(d);
  for (const c of seed.cities || []) if (c.district) addDistrict({ name: c.district, state: c.state, lat: c.lat, lng: c.lng });
  const districtRecord = (name, state) => { const k = geoNorm(name); return inState(districtPlaces.get(k), state) || districtByName.get(k) || null; };

  const applyAlias = (a) => {
    const phrase = geoNorm(a.alias);
    if (!phrase) return;
    const known = a.city ? cityRecord(a.city, a.state) : null;
    const knownFits = known && (!a.state || known.state === stateName(a.state));
    if (knownFits && num(a.lat) == null) {
      addPlace(phrase, { ...known, own: true }, true);
    } else if (a.city) {
      const near = a.district ? districtRecord(a.district, a.state) : null;
      const rec = addCity({
        name: a.city, district: a.district || (knownFits ? known.district : ''), state: a.state || (knownFits ? known.state : '') || near?.state || '',
        lat: a.lat ?? near?.lat, lng: a.lng ?? near?.lng,
      }, true);
      addPlace(phrase, rec, true);
    } else if (a.district && districtRecord(a.district, a.state)) {
      districtPlaces.set(phrase, [{ ...districtRecord(a.district, a.state), own: true }]);
    } else if (a.state) {
      stateIndex.set(phrase, stateName(a.state));
    }
  };
  for (const a of seed.aliases || []) applyAlias(a);
  for (const a of extraAliases) applyAlias(a);

  const longest = (map) => Math.max(1, ...[...map.keys()].map((k) => k.split(' ').length));
  const master = {
    version, stateCodes, stateIndex, places, districtPlaces,
    longestName: Math.max(longest(places), longest(districtPlaces), longest(stateIndex)),
    commonWords: COMMON_WORDS,
    cityByName, districtByName, cityRecord, districtRecord,
    stateFromGstin(gstin) {
      if (!gstin || gstin.length < 2) return '';
      return stateCodes[gstin.slice(0, 2)] || '';
    },
    stateFromField(stateText) {
      const k = geoNorm(stateText);
      return stateIndex.get(k) || (stateText && stateText !== 'Not Applicable' ? stateText : '');
    },
    /** The town closest to a point, or null when none is near. */
    nearestTown(lat, lng, withinKm = 25) {
      let best = null, bestKm = withinKm;
      const across = Math.cos((lat * Math.PI) / 180);
      for (const list of places.values()) for (const p of list) {
        if (p.lat == null || p.lng == null) continue;
        const d = Math.hypot((p.lat - lat) * 111.2, (p.lng - lng) * 111.2 * across);
        if (d < bestKm) { best = p; bestKm = d; }
      }
      return best;
    },
    counts: { cities, districts: districtByName.size, states: new Set(stateIndex.values()).size },
  };
  if (_cache.size >= 4) _cache.delete(_cache.keys().next().value);
  _cache.set(version, master);
  return master;
}
