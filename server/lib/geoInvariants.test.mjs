import { haversineM } from './fieldForce.mjs';
import { getGeoOpportunities, ledgerLocationIndex } from './geoMarket/engine.mjs';
import { isAvatarRootGroup, normName } from './util.mjs';
import { resolveShopTown as resolveLedgerLocation } from './townOfShop.mjs';
import { loadLocationMaster } from './geoMarket/locationMaster.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import './warehouse.mjs';
import './metaDb.mjs';
import { useProfile } from './companyProfileCore.mjs';

// These books belong to a company whose own brand is Avatar; a new company has no own brand.
useProfile({ brand: { mode: 'match', name: 'Avatar', words: ['avatar'], groups: ['avatar'] } });

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : ' -> ' + JSON.stringify(detail)); }
}
const within = (name, actual, expected, tolerance) =>
  check(`${name} (${Math.round(actual)}m, expected about ${Math.round(expected)}m)`, Math.abs(actual - expected) <= tolerance, { actual, expected });

console.log('\n--- 1. distances between places whose separation is known ---');
{
  within('one degree of latitude', haversineM(28, 79, 29, 79), 111_320, 500);

  within('one degree of longitude at 28.5 N', haversineM(28.5, 79, 28.5, 80), 111_320 * Math.cos(28.5 * Math.PI / 180), 600);

  within('Jaipur to Ajmer', haversineM(26.92, 75.79, 26.45, 74.64), 125_600, 3_000);

  check('the same point is zero metres away', haversineM(26.92, 75.79, 26.92, 75.79) === 0);

  within('roughly 100 metres', haversineM(26.92, 75.79, 26.9209, 75.79), 100, 15);
}

console.log('\n--- 2. a swapped pair is not a small error ---');
{
  const real = { lat: 26.92, lng: 75.79 };
  const swapped = { lat: 75.79, lng: 26.92 };
  const wrongBy = haversineM(real.lat, real.lng, swapped.lat, swapped.lng);
  check('a swapped pair lands thousands of kilometres away', wrongBy > 5_000_000, { metres: Math.round(wrongBy) });
  check('and it is still two perfectly valid numbers, which is the danger',
    Math.abs(swapped.lat) <= 90 && Math.abs(swapped.lng) <= 180);
}

console.log('\n--- 3. the visit rule can actually tell near from far ---');
{
  const MAX = 300; 
  const shop = { lat: 26.9200, lng: 75.7900 };
  const atTheCounter = haversineM(shop.lat, shop.lng, 26.92005, 75.79005);
  const downTheStreet = haversineM(shop.lat, shop.lng, 26.9215, 75.7915);
  const acrossTown = haversineM(shop.lat, shop.lng, 28.3900, 79.4500);
  check('standing at the counter is inside the rule', atTheCounter < MAX, Math.round(atTheCounter));
  check('down the street is still inside it', downTheStreet < MAX, Math.round(downTheStreet));
  check('across town is outside it', acrossTown > MAX, Math.round(acrossTown));
}

console.log('\n--- 4. a location is resolved from data, never from a guess ---');
{
  const master = loadLocationMaster([]);

  const withAddress = resolveLedgerLocation({ name: '101 Lotus Agencies', address: 'Civil Lines, Jaipur', state: 'Rajasthan', gstin: '' }, master, null);
  check('a retailer with a real address resolves to a city', !!withAddress?.city, withAddress);

  check('and says so: the address is what placed it', withAddress.source === 'address_city_match', withAddress.source);
  check('at high confidence', withAddress.confidence === 'High', withAddress.confidence);

  const nameOnly = resolveLedgerLocation({ name: 'Jaipur Traders Nowhere', address: '', state: '', gstin: '' }, master, null);
  check('a retailer with no address is placed from its name', !!nameOnly?.city, nameOnly);
  check('but labelled as a NAME match, not an address one', nameOnly.source === 'name_city_match', nameOnly.source);
  check('and demoted to Medium confidence', nameOnly.confidence === 'Medium', nameOnly.confidence);
  check('so the two are distinguishable downstream', nameOnly.source !== withAddress.source && nameOnly.confidence !== withAddress.confidence);

  const overridden = resolveLedgerLocation(
    { name: 'Anything', address: 'Civil Lines, Jaipur', state: 'Rajasthan', gstin: '' },
    master,
    { override_city: 'Ajmer', override_district: 'Ajmer', override_state: 'Rajasthan' });
  check('an explicit override beats the parsed address', /ajmer/i.test(String(overridden?.city || '')), overridden);
  check('and is labelled as the human decision it is', overridden.source === 'manual_override', overridden.source);
  check('with the overridden city\'s own coordinates, not the old ones',
    overridden.lat !== withAddress.lat || overridden.lng !== withAddress.lng, { overridden: [overridden.lat, overridden.lng], parsed: [withAddress.lat, withAddress.lng] });

  const nothing = resolveLedgerLocation({ name: 'Zzqx Enterprises', address: '', state: '', gstin: '' }, master, null);
  check('a retailer with nothing recognisable is left unplaced', !nothing?.city, nothing);
  check('and records why, rather than silently vanishing from the map', typeof nothing?.unresolvedReason === 'string', nothing);
}

console.log('\nAn estimated potential shows its working, and is never negative');
{
  // In the demo books every shop buys the own brand, so there is nothing to win. Three towns are made weak here:
  // in each, one shop still buys it; in the second that shop only sends goods back; the third buys more of the others.
  const demo = resolveWarehouses('__combined__')[0];
  const townOf = ledgerLocationIndex(demo);
  const shopsOf = new Map();
  for (const it of demo.items) {
    const town = townOf.get(normName(it.party))?.city;
    if (town && it.cls === 'SALES') (shopsOf.get(town) || shopsOf.set(town, new Set()).get(town)).add(it.party);
  }
  const weak = [...shopsOf].filter(([, shops]) => shops.size >= 4).slice(0, 3).map(([town, shops]) => ({ town, buyer: [...shops][0] }));
  check('the demo books have three towns with four shops or more', weak.length === 3, [...shopsOf].map(([town, shops]) => [town, shops.size]));
  const items = demo.items.flatMap((it) => {
    const i = weak.findIndex((w) => w.town === townOf.get(normName(it.party))?.city);
    if (i < 0) return [it];
    if (!isAvatarRootGroup(it.rootStockGroup)) return i === 2 ? [it, it] : [it];
    if (it.party !== weak[i].buyer || (i === 1 && it.cls !== 'SALES')) return [];
    return [i === 1 ? { ...it, cls: 'CREDIT_NOTE' } : it];
  });
  const weakBooks = Object.create(demo, { items: { value: items, enumerable: true } });
  const opportunities = getGeoOpportunities([weakBooks], {});
  const rows = opportunities.rows || [];
  check('there are real opportunity rows to check', rows.length > 0, { rows: rows.length });
  const kinds = (town) => rows.filter((row) => row.market === town).map((row) => row.potentialBasis.method);
  check('the town with one buyer is estimated from what a buying shop spends', kinds(weak[0].town).includes('average-per-buying-shop'), kinds(weak[0].town));
  check('the town with only returns is listed with no estimate', kinds(weak[1].town).includes('none') && rows.some((row) => row.market === weak[1].town && Number(row.currentAvatarSales) < 0), rows.filter((row) => row.market === weak[1].town));
  check('the town that buys the other brands is estimated as a share of them', kinds(weak[2].town).includes('share-of-wholesale'), kinds(weak[2].town));
  check('no estimate is negative', rows.every((row) => Number(row.estimatedPotential) >= 0),
    rows.filter((row) => Number(row.estimatedPotential) < 0).map((row) => ({ market: row.market, estimate: row.estimatedPotential })).slice(0, 3));
  check('every row carries the basis it was computed from',
    rows.every((row) => row.potentialBasis && typeof row.potentialBasis.method === 'string' && typeof row.potentialBasis.note === 'string'),
    rows.filter((row) => !row.potentialBasis?.method).slice(0, 2));

  const averaged = rows.filter((row) => row.potentialBasis.method === 'average-per-buying-shop');
  check('an average-per-shop estimate carries the shop counts and the average it used',
    averaged.every((row) => Number.isFinite(row.potentialBasis.avgPerBuyingRetailer) && Number.isFinite(row.potentialBasis.retailersBuying)),
    averaged.filter((row) => !Number.isFinite(row.potentialBasis.avgPerBuyingRetailer)).slice(0, 2));
  check('and its arithmetic reproduces the figure in the table',
    averaged.every((row) => {
      const expected = Number(row.potentialBasis.avgPerBuyingRetailer) * Number(row.potentialBasis.missingRetailers);
      return Math.abs(expected - Number(row.estimatedPotential)) <= Math.max(1, Math.abs(expected) * 0.0001);
    }),
    averaged.map((row) => ({ market: row.market, shown: row.estimatedPotential, recomputed: row.potentialBasis.avgPerBuyingRetailer * row.potentialBasis.missingRetailers })).slice(0, 3));

  const share = rows.filter((row) => row.potentialBasis.method === 'share-of-wholesale');
  check('a share-of-wholesale estimate names the share it assumed',
    share.every((row) => Number(row.potentialBasis.sharePercent) > 0), share.slice(0, 2).map((row) => row.potentialBasis));

  const netNegative = rows.filter((row) => Number(row.currentAvatarSales) < 0 && row.potentialBasis.method !== 'share-of-wholesale');
  check('a market with net-negative sales gets no estimate at all',
    netNegative.every((row) => Number(row.estimatedPotential) === 0),
    netNegative.map((row) => ({ market: row.market, estimate: row.estimatedPotential })).slice(0, 3));
  check('and says that is why, rather than claiming a projection it did not make',
    netNegative.every((row) => row.potentialBasis.method === 'none' && /net-negative/.test(row.potentialBasis.note)),
    netNegative.map((row) => ({ market: row.market, method: row.potentialBasis.method })).slice(0, 3));
}

console.log(`\ngeoInvariants: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const name of fails) console.log('  FAILED:', name); process.exit(1); }

