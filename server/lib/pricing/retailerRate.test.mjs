import Database from 'better-sqlite3';
import { configureLocalMetaDb } from '../metaDbRuntime.mjs';
import { withScopedWarehouse } from '../warehouseRuntime.mjs';
import { getRetailerItemPrice } from './retailerPricingCore.mjs';
import { lastBilledRate, lastBilledRateAny } from '../lastBilledRate.mjs';
import { normName } from '../util.mjs';

const mem = new Database(':memory:');
configureLocalMetaDb(() => mem);

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const ledger = (name, priceLevel = '') => [normName(name), { name, priceLevel }];
const sale = (party, name, qty, rate, mag, date, voucherNo) => ({ cls: 'SALES', party, name, qty, rate, mag, date, voucherNo });
const wh = {
  key: 'test-co', name: 'Test Co', firm: 'Test Co',
  ledgers: new Map([ledger('LEVEL SHOP', 'Dealer'), ledger('BILLED SHOP'), ledger('NEW SHOP')]),
  itemPriceLevelRate: new Map([[`${normName('WIRE 1.5MM')}::dealer`, { rate: 1499.333 }]]),
  items: [
    sale('BILLED SHOP', 'WIRE 1.5MM', 2, 2942, 3000, '20261001', 'S-10'),
    sale('BILLED SHOP', 'WIRE 1.5MM', 3, 2942, 4563, '20261120', 'S-55'),
    sale('BILLED SHOP', 'WIRE 1.5MM', 1, 2942, 0, '20261125', 'S-60'),
    sale('LEVEL SHOP', '3W COB', 10, 134, 817.4, '20261115', 'S-50'),
  ],
};

withScopedWarehouse(wh, () => {
  console.log('Bills');
  const own = lastBilledRate(wh, 'billed shop', 'wire 1.5mm');
  check('own last bill = value / qty of the newest line with a value', own?.rate === 1521 && own.date === '20261120', own);
  const any = lastBilledRateAny(wh, '3W COB');
  check('any-shop bill is net too (₹81.74, not the ₹134 list)', any?.rate === 81.74 && any.party === 'LEVEL SHOP', any);

  console.log('Order of rates');
  const lvl = getRetailerItemPrice({ firm: 'Test Co', retailerLedgerName: 'LEVEL SHOP', itemName: 'WIRE 1.5MM' });
  check('1. the shop\'s Tally price level wins, rounded to paise', lvl.ok && lvl.rate === 1499.33 && lvl.source === 'tally_price_level' && lvl.priceLevel === 'Dealer', lvl);
  const billed = getRetailerItemPrice({ firm: 'Test Co', retailerLedgerName: 'BILLED SHOP', itemName: 'WIRE 1.5MM' });
  check('2. no level: the shop\'s own last bill, net of discount', billed.ok && billed.rate === 1521 && billed.source === 'last_billed_rate', billed);
  const other = getRetailerItemPrice({ firm: 'Test Co', retailerLedgerName: 'NEW SHOP', itemName: '3W COB' });
  check('4. no level, no own bill, no list rate: another shop\'s latest net bill, marked to check', other.ok && other.rate === 81.74 && other.source === 'recent_billed_rate' && /check/i.test(other.reason || ''), other);
  const none = getRetailerItemPrice({ firm: 'Test Co', retailerLedgerName: 'NEW SHOP', itemName: 'NEVER SOLD ITEM' });
  check('no rate anywhere: not ok, no made-up rate', !none.ok && none.rate == null, none);
  const lost = getRetailerItemPrice({ firm: 'Test Co', retailerLedgerName: 'NOT A SHOP', itemName: 'WIRE 1.5MM' });
  check('a party not in the books (typed name) still gets the item\'s own billed rate, marked to check', lost.ok && lost.source === 'recent_billed_rate' && lost.rate === 1521, lost);
});

console.log('Token bills');
const tokens = {
  key: 'token-co', name: 'Token Co', firm: 'Token Co', itemPriceLevelRate: new Map(),
  ledgers: new Map([ledger('A S ELEC'), ledger('OTHER SHOP'), ledger('FREE ONLY')]),
  items: [
    sale('OTHER SHOP', 'MICROWAVE', 1, 5400, 5398.31, '20260801', 'S-1'),
    ...[1, 2, 3, 4, 5].map((i) => sale('A S ELEC', 'MICROWAVE', 1, 0.85, 0.85, `2026110${i}`, `S-1${i}`)),
    sale('A S ELEC', 'BULB 9W', 20, 60, 1100, '20260901', 'S-20'),
    sale('OTHER SHOP', 'BULB 9W', 10, 60, 560, '20260902', 'S-21'),
    sale('A S ELEC', 'BULB 9W', 210, 0.014, 3.02, '20261101', 'S-22'),
    sale('OTHER SHOP', 'SWITCH', 2, 700, 1357.64, '20260901', 'S-30'),
    sale('A S ELEC', 'SWITCH', 1, 18.64, 18.64, '20261101', 'S-31'),
    sale('OTHER SHOP', 'CLIP', 1000, 0.6, 600, '20260901', 'S-40'),
    sale('A S ELEC', 'CLIP', 500, 0.6, 300, '20260905', 'S-41'),
    sale('A S ELEC', 'CLIP', 10, 0.62, 6.2, '20261101', 'S-42'),
    sale('OTHER SHOP', 'HEATER', 1, 3000, 3000, '20260901', 'S-50'),
    sale('A S ELEC', 'HEATER', 1, 2000, 2000, '20261101', 'S-51'),
    sale('FREE ONLY', 'CALENDAR', 1, 0.01, 0.01, '20261101', 'S-60'),
  ],
};
withScopedWarehouse(tokens, () => {
  const ask = (shop, itemName) => getRetailerItemPrice({ firm: 'Token Co', retailerLedgerName: shop, itemName });
  const micro = ask('A S ELEC', 'MICROWAVE');
  check('five token lines of six: his rate is the real bill to another shop, marked to check, not 0.85', micro.rate === 5398.31 && micro.source === 'recent_billed_rate', micro);
  const bulb = ask('A S ELEC', 'BULB 9W');
  check('a token bill after his real one: his real one, Rs 55', bulb.rate === 55 && bulb.source === 'last_billed_rate' && bulb.asOfDate === '20260901', bulb);
  check('the same for a shop that never bought it (any shop\'s latest real bill)', ask('FREE ONLY', 'BULB 9W').rate === 56, ask('FREE ONLY', 'BULB 9W'));
  const sw = ask('A S ELEC', 'SWITCH');
  check('above Rs 1 but under a fifth of the usual rate: skipped too', sw.rate === 678.82 && sw.source === 'recent_billed_rate', sw);
  const clip = ask('A S ELEC', 'CLIP');
  check('an item that really costs 60 paise keeps its price, the newest bill first', clip.rate === 0.62 && clip.source === 'last_billed_rate', clip);
  check('a third off is a price', ask('A S ELEC', 'HEATER').rate === 2000);
  const free = ask('FREE ONLY', 'CALENDAR');
  check('only ever given away: no rate, the office sets it', !free.ok && free.rate == null, free);
});

{
  const coil = { firm: 'Test Co', items: [
    { cls: 'SALES', party: 'COIL SHOP', name: 'Cable 6mm', qty: 2, mag: 3600, date: '20261101', voucherNo: 'A1', unit: 'Coil', lineUnit: 'Coil' },
    { cls: 'SALES', party: 'COIL SHOP', name: 'Cable 6mm', qty: 90, mag: 1890, date: '20261210', voucherNo: 'A2', unit: 'Coil', lineUnit: 'Coil of Mtrs' },
  ] };
  const r = lastBilledRate(coil, 'COIL SHOP', 'Cable 6mm');
  check('a coil billed in metres is skipped; the coil bill before it is the rate', r?.rate === 1800 && r.date === '20261101', r);
  const same = { firm: 'Test Co', items: [{ cls: 'SALES', party: 'P', name: 'Bulb', qty: 10, mag: 500, date: '20261101', voucherNo: 'B1', unit: 'Pcs', lineUnit: 'pcs.' }] };
  check('the same unit written differently (Pcs / pcs.) still counts', lastBilledRate(same, 'P', 'Bulb')?.rate === 50);
}
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
