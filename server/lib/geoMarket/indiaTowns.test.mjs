// Shops anywhere in India land on the right town. Run: node server/lib/geoMarket/indiaTowns.test.mjs
import towns from './indiaTowns.mjs';
import { loadLocationMaster } from './locationMaster.mjs';
import { parseLedgerLocation } from './addressParser.mjs';
import { resolveShopTown } from '../townOfShop.mjs';

let passed = 0; const failed = [];
const check = (name, ok, seen) => { if (ok) passed++; else { failed.push(name); console.log('  FAIL', name, seen ?? ''); } };
const master = loadLocationMaster([]);
const at = (address, state = '', name = 'Test Shop', m = master) => parseLedgerLocation({ name, address, state, gstin: '' }, m);
const town = (want, ...a) => { const r = at(...a); check(`${a[0] || a[2]} -> ${want || 'not placed'}`, r.city === want, r.city || r.source); return r; };

check('over 1,000 towns', towns.length > 1000, towns.length);
check('every state and union territory', new Set(towns.map((t) => t.state)).size === 37, new Set(towns.map((t) => t.state)).size);
check('every state name is one the GSTIN codes use', towns.every((t) => Object.values(master.stateCodes).includes(t.state)));
check('every place is inside India', towns.every((t) => t.lat > 6 && t.lat < 36 && t.lng > 68 && t.lng < 98));

town('Ajmer', 'Shop 12, Main Market, Ajmer', 'Rajasthan');
town('Kochi', '4 Broadway, Ernakulam', 'Kerala');
town('Coimbatore', 'Cross Cut Road, Gandhipuram, Coimbatore - 641012', 'Tamil Nadu');
town('Bhilwara', 'Ajmer Road, Bhilwara', 'Rajasthan');
town('Kotputli', 'Bus Stand, Kotputli, Jaipur', 'Rajasthan');
town('Guwahati', 'Fancy Bazar, Guwahati, Assam');
check('a town in two states follows the shop\'s state', at('Main Road, Pratapgarh', 'Rajasthan').state === 'Rajasthan' && at('Main Road, Pratapgarh', 'Uttar Pradesh').state === 'Uttar Pradesh');
town('', 'Main Road, Pratapgarh');
town('Jaipur', 'Anand Nagar, Sagar Colony, Jaipur', 'Rajasthan');
town('Anand', 'Station Area, Anand', 'Gujarat');
town('', '', 'Rajasthan', 'Anand Electricals');
town('', '', 'Rajasthan', 'Agra Sweets and Lights');
town('Bundi', '', 'Rajasthan', 'Verma Traders Bundi');
town('', 'Village Nowhere', 'Rajasthan');

const own = loadLocationMaster([{ alias: 'testpur', city: 'Testpur', state: 'Rajasthan', lat: 26.5, lng: 75.1 }, { alias: 'jpr', city: 'Jaipur', state: 'Rajasthan' }]);
const added = at('Main Market, Testpur', 'Rajasthan', 'Test Shop', own);
check('a town the company adds is found, with its place', added.city === 'Testpur' && added.lat === 26.5, added);
check('a short name the company adds is found', at('MI Road, JPR', 'Rajasthan', 'Test Shop', own).city === 'Jaipur');
check('and does not leak to the plain list', at('Main Market, Testpur', 'Rajasthan').city === '');
check('a shop is placed by its saved location', master.nearestTown(26.46, 74.63)?.city === 'Ajmer' && master.nearestTown(15, 68.5) === null);
const fixed = resolveShopTown({ name: 'x', address: '', state: '' }, master, { override_city: 'Pratapgarh', override_state: 'Uttar Pradesh' });
check('a hand-set town uses the place in the hand-set state', Math.abs(fixed.lat - 25.9) < 0.1, fixed);

console.log(`indiaTowns: ${passed} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
