import { parseLedgerLocation } from './geoMarket/addressParser.mjs';
import townTable from './geoMarket/townTable.mjs';

const PIN_RE = /\b(\d{6})\b/;
const TABLE = new Map(Object.entries(townTable?.pincodes || {}).map(([p, t]) => [String(p).trim(), String(t || '').trim()]));

export function pincodeOf(ledger) {
  return (String(ledger?.pincode || '').match(PIN_RE) || String(ledger?.address || '').match(PIN_RE) || [])[1] || '';
}

export function townOfPincode(pin) {
  return TABLE.get(String(pin || '').trim()) || '';
}

export function resolveShopTown(ledger, master, override) {
  const parsed = parseLedgerLocation(ledger, master);
  const pincode = pincodeOf(ledger);
  const keep = { pincode, normalizedAddress: parsed.normalizedAddress, addressParts: parsed.addressParts };
  if (override && (override.override_city || override.override_district || override.override_state || override.override_market_label)) {
    const city = override.override_city || parsed.city;
    const district = override.override_district || parsed.district || (city && master.cityRecord(city, override.override_state)?.district) || '';
    const state = override.override_state || (city && master.cityRecord(city)?.state) || parsed.state;
    const rec = (city && master.cityRecord(city, state)) || (district && master.districtRecord(district, state));
    return {
      city, district, state,
      marketLabel: override.override_market_label || city || district || '(Unknown Market)',
      lat: rec?.lat ?? parsed.lat, lng: rec?.lng ?? parsed.lng,
      ...keep, confidence: 'High', source: 'manual_override', unresolvedReason: '',
    };
  }
  const town = townOfPincode(pincode);
  if (town) {
    const rec = master.cityRecord(town, parsed.state);
    return {
      city: rec?.city || town, district: rec?.district || '', state: rec?.state || parsed.state,
      marketLabel: rec?.city || town,
      lat: rec?.lat ?? parsed.lat, lng: rec?.lng ?? parsed.lng,
      ...keep, confidence: 'High', source: 'pincode', unresolvedReason: '',
    };
  }
  return { ...parsed, pincode };
}
