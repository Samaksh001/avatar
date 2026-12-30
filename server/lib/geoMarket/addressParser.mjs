import { geoNorm } from './locationMaster.mjs';

const PINCODE_RE = /\b(\d{6})\b/;
const PHONE_RUN_RE = /\+?\d[\d\s-]{6,}\d/g;
// "Ajmer Road" and "Anand Nagar" are streets and colonies, not the towns Ajmer and Anand.
const STREET_AFTER = new Set(['road', 'rd', 'marg', 'highway', 'bypass', 'nagar', 'colony', 'vihar', 'enclave', 'puram', 'garden', 'chowk', 'gate', 'darwaza', 'tower', 'complex', 'plaza', 'gali', 'mohalla', 'chungi']);
const DISTRICT_BEFORE = new Set(['dist', 'distt', 'district', 'zila', 'jila']);

const addressParts = (text) => String(text || '').replace(PHONE_RUN_RE, ' ').replace(/[^\S\n]+/g, ' ').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

/** Every place named in the text, longest name first at each word, in the order written. */
function findPlaces(text, index, longest) {
  const found = [];
  for (const part of addressParts(text)) {
    const words = geoNorm(part).split(' ').filter(Boolean);
    for (let i = 0; i < words.length;) {
      let n = Math.min(longest, words.length - i);
      while (n > 0 && !index.has(words.slice(i, i + n).join(' '))) n--;
      if (!n) { i++; continue; }
      const phrase = words.slice(i, i + n).join(' ');
      found.push({ phrase, hit: index.get(phrase), street: STREET_AFTER.has(words[i + n]), district: DISTRICT_BEFORE.has(words[i - 1]) });
      i += n;
    }
  }
  return found;
}

/** The states this shop can be in: its GSTIN, its Tally state and any state written in the address. */
function statesOf(address, gstState, fieldState, master) {
  const states = new Set([gstState, fieldState].filter(Boolean));
  if (!states.size) for (const f of findPlaces(address, master.stateIndex, master.longestName)) {
    if (!f.street && !master.places.has(f.phrase) && (f.phrase.length > 5 || /^[umh] p$/.test(f.phrase))) states.add(f.hit);
  }
  return states;
}

/** The town this text puts the shop in, or null. inName: the text is a shop name, where a place word is a weaker sign. */
function pickTown(text, states, master, { inName = false } = {}) {
  const found = findPlaces(text, master.places, master.longestName).filter((f) => !f.street);
  const districts = new Set(findPlaces(text, master.districtPlaces, master.longestName).map((f) => f.phrase));
  const hits = [];
  for (const f of found) {
    const own = f.hit.find((r) => r.own);
    const home = f.hit.filter((r) => states.has(r.state));
    const common = master.commonWords.has(f.phrase);
    let rec = own || null;
    if (!rec && common && (inName || !home.length)) continue;
    if (!rec && home.length) rec = home.find((r) => districts.has(geoNorm(r.district)) && geoNorm(r.district) !== f.phrase) || home[0];
    if (!rec && inName && states.size) continue;
    if (!rec && f.hit.length === 1) rec = f.hit[0];
    if (rec) hits.push({ rec, sure: !!own || home.length > 0 || !states.size, district: f.district });
  }
  const sure = hits.filter((h) => h.sure);
  const list = sure.length ? sure : hits;
  const towns = list.filter((h) => !h.district);
  let best = (towns.length ? towns : list).at(-1);
  if (!best) return null;
  // "Kotputli, Jaipur" is the town Kotputli in Jaipur district.
  const inside = towns.filter((h) => h.rec !== best.rec && geoNorm(h.rec.district) === geoNorm(best.rec.city)).at(-1);
  if (inside) best = inside;
  return best;
}

function pickDistrict(text, states, master, inName = false) {
  for (const f of findPlaces(text, master.districtPlaces, master.longestName).filter((x) => !x.street).reverse()) {
    const own = f.hit.find((r) => r.own) || f.hit.find((r) => states.has(r.state));
    if (own && !(inName && master.commonWords.has(f.phrase))) return own;
    if (!states.size && f.hit.length === 1 && !master.commonWords.has(f.phrase)) return f.hit[0];
  }
  return null;
}

export function parseLedgerLocation(ledger, master) {
  const out = {
    city: '', district: '', state: '', marketLabel: '', pincode: '',
    normalizedAddress: '', addressParts: [], confidence: 'Unknown', source: 'unknown', unresolvedReason: '',
    lat: null, lng: null,
  };
  const address = ledger.address || '';
  const name = ledger.name || '';
  const mailing = ledger.mailingName || '';

  const pin = (address.match(PINCODE_RE) || [])[1] || '';
  out.pincode = pin;

  out.addressParts = addressParts(address);
  out.normalizedAddress = out.addressParts.join(', ');

  const gstState = master.stateFromGstin(ledger.gstin);
  const fieldState = master.stateFromField(ledger.state);
  const states = statesOf(address, gstState, fieldState, master);

  const finalize = (rec, source, confidence) => {
    out.city = rec.city || '';
    out.district = rec.district || '';
    out.state = rec.state || gstState || fieldState || '';
    out.lat = rec.lat ?? null;
    out.lng = rec.lng ?? null;
    out.marketLabel = out.city || out.district || '(Unknown Market)';
    out.source = source;
    out.confidence = confidence;
    return out;
  };

  const inAddress = pickTown(address, states, master);
  if (inAddress) return finalize(inAddress.rec, 'address_city_match', inAddress.sure ? 'High' : 'Medium');

  const inName = pickTown(name, states, master, { inName: true }) || pickTown(mailing, states, master, { inName: true });
  if (inName) return finalize(inName.rec, 'name_city_match', 'Medium');

  let rec = pickDistrict(address, states, master);
  if (rec) return finalize({ city: '', ...rec }, 'address_district_match', 'Medium');

  rec = pickDistrict(name, states, master, true);
  if (rec) return finalize({ city: '', ...rec }, 'name_district_match', 'Low');

  const stateOnly = gstState || fieldState || [...states][0] || '';
  if (stateOnly) {
    out.state = stateOnly;
    out.marketLabel = '(Unknown Market)';
    out.source = 'state_only';
    out.confidence = 'Low';
    out.unresolvedReason = address ? 'City/district not found in location master — only state resolved.' : 'No address text — state resolved from GSTIN/state field only.';
    return out;
  }

  const routePlace = parseRouteForPlace(ledger.directLedgerGroup) || parseRouteForPlace(ledger.salesmen);
  if (routePlace) {
    const routeRec = master.cityRecord(routePlace);
    if (routeRec) return finalize(routeRec, 'route_fallback', 'Low');
    out.marketLabel = routePlace;
    out.source = 'route_fallback';
    out.confidence = 'Low';
    out.state = stateOnly || '';
    out.unresolvedReason = 'Resolved only from ledger-group / route name, not a recognized address.';
    return out;
  }

  out.marketLabel = '(Unknown Market)';
  out.source = 'unknown';
  out.confidence = 'Unknown';
  out.unresolvedReason = address ? 'Address present but no recognizable city/district/state.' : 'No address on file.';
  return out;
}

function parseRouteForPlace(groupName) {
  if (!groupName) return '';
  const m = String(groupName).match(/\(([^)]+)\)/);
  if (m && m[1] && !/^\d+$/.test(m[1].trim())) return titleCase(m[1].trim());
  return '';
}

function titleCase(s) {
  return (s || '').toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}
