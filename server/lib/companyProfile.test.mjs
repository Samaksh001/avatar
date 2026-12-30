import assert from 'node:assert/strict';
import * as C from './companyProfileCore.mjs';

let n = 0; const t = (name, fn) => { C.resetProfile(); fn(); n += 1; console.log('  ok', name); };
t('brand groups: by the brand word until groups are ticked, then only the ticked ones', () => {
  C.resetProfile();
  C.useProfile({ brand: { mode: 'match', name: 'Orchid', words: ['orchid'], groups: [] } });
  assert.deepEqual(['Orchid LED', 'Norwell Wires', ''].map(C.isOwnBrandGroup), [true, false, false]);
  C.useProfile({ brand: { mode: 'match', name: 'Orchid', words: ['orchid'], groups: ['house range'] } });
  assert.deepEqual(['Orchid LED', 'House Range'].map(C.isOwnBrandGroup), [false, true]);
  C.resetProfile();
});
t('demo firms keep their saved keys, test copy and other years too', () => {
  for (const x of ['Alpha Electricals', 'Alpha Electricals Testing', 'Alpha Electricals 2024-25', 'Alpha Electricals from 1-Apr-25']) assert.equal(C.firmTag(x), 'Alpha');
  assert.equal(C.firmTag('Beta Pipes'), 'BETA'); assert.equal(C.firmTag('__combined__'), '');
});
t('any other names work, and names that start alike stay apart', () => {
  C.setFirmNames(['Quasar Traders', 'Quasar Lights', 'Sharma Stores']);
  assert.deepEqual(C.firmList().map((f) => f.short), ['Quasar Lights', 'Quasar Traders', 'Sharma']);
  assert.notEqual(C.firmTag('Alpha Tools'), C.firmTag('Alpha Pumps'));
});
t('only a book year at the end joins two names: Depot 11 and Depot 12 are two companies', () => {
  C.setFirmNames(['Depot 11', 'Depot 12']);
  assert.deepEqual(C.firmList().map((f) => f.name).sort(), ['Depot 11', 'Depot 12']); assert.notEqual(C.firmTag('Depot 11'), C.firmTag('Depot 12'));
  for (const x of ['Depot 11 2025-26', 'Depot 11 25-26', 'Depot 11 - 26-27', 'Depot 11 (2025-26)']) assert.equal(C.firmTag(x), C.firmTag('Depot 11'), x);
  for (const x of ['Depot 11 25-27', 'Depot 11 26', 'Depot 11-A']) assert.notEqual(C.firmTag(x), C.firmTag('Depot 11'), x);
});
t('short name, order and hiding', () => {
  C.setFirmNames(['Quasar Traders', 'Sharma Stores']);
  assert.ok(C.useProfile({ firms: { 'Sharma Stores': { short: 'SS', order: -0 }, 'Quasar Traders': { short: 'GT', order: 2 } } }).ok);
  assert.deepEqual(C.firmList().map((f) => f.short), ['SS', 'GT']);
  assert.equal(C.useProfile({ firms: { a: { short: 'X' }, b: { short: 'x' } } }).ok, false);
});
t('own brand: match, all, none, special letters', () => {
  // A new company starts with no own brand, and then nothing is left out as another brand.
  assert.equal(C.hasOwnBrand(), false); assert.equal(C.profile().brand.name, '');
  C.useProfile({ brand: { mode: 'match', name: 'Avatar', words: ['avatar'], groups: ['avatar'] } });
  assert.ok(C.mentionsOwnBrand('Fan AVATAR 48"')); assert.ok(!C.mentionsOwnBrand('Avatarish')); assert.ok(C.isOwnBrandGroup(' Avatar '));
  C.useProfile({ brand: { mode: 'match', words: ['c++ (new)'], groups: ['Lamps'] } });
  assert.ok(C.mentionsOwnBrand('my C++ (new) lamp')); assert.ok(!C.mentionsOwnBrand('avatar')); assert.ok(C.isOwnBrandGroup('LAMPS'));
  C.useProfile({ brand: { mode: 'all' } }); assert.ok(C.mentionsOwnBrand('anything'));
  C.useProfile({ brand: { mode: 'none' } }); assert.ok(!C.mentionsOwnBrand('avatar')); assert.ok(!C.hasOwnBrand());
});
t('a chosen voucher class wins', () => { C.useProfile({ voucherClasses: { 'Tax Invoice': 'SALES' } }); assert.equal(C.voucherClassFor('TAX  invoice'), 'SALES'); });
t('bad values are refused and nothing changes', () => {
  for (const bad of [{ app: { accent: 'red' } }, { app: { name: ' ' } }, { app: { logo: 'data:image/svg+xml;base64,AAAA' } }, { service: { slaHours: -1 } }, { money: { creditDays: 'ten' } }, { voucherClasses: { x: 'NOPE' } }, { company: { website: 'javascript:alert(1)' } }, { brand: { mode: 'match', words: [], groups: [] } }]) assert.equal(C.useProfile(bad).ok, false, JSON.stringify(bad));
  assert.equal(C.profile().app.name, 'Avatar');
});
t('pages needed to get back in cannot be switched off', () => { C.useProfile({ modulesOff: ['/company-settings', '/meet', '/'] }); assert.deepEqual(C.profile().modulesOff, ['/meet']); });
t('every setting is kept as given, and one part does not change another', () => {
  const all = {
    app: { name: 'Quasar Traders', tagline: 'HARDWARE', accent: '#15803d', logo: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' },
    company: { legalName: 'Quasar Traders LLP', address: '1 Sample Road', phone: '90000 00001', whatsapp: '+91 90000 00002', email: 'office@quasar.test', website: 'https://quasar.test', state: 'Sample State', trade: 'hardware' },
    brand: { mode: 'match', name: 'Quasar Gold', words: ['gold'], groups: ['gold items'], otherWords: ['silver'], shopsSeeOnlyOwn: true },
    firms: { 'Quasar Traders': { short: 'GT', order: 1, hidden: false } }, voucherClasses: { 'counter slip': 'SALES' },
    tallyOrder: { voucherType: 'Web Order', salesLedger: 'Sales GST', godown: 'Shop', narration: 'Gupta order' },
    money: { creditDays: 45, inactiveDays: 60, minBillValue: 500 },
    service: { visitEveryDays: 30, safetyDays: 10, slaHours: 48, lateDays: 5, feeTown: 300, feeOutside: 450 },
    field: { mapLat: 28.5, mapLng: 77.25, mapZoom: 9, visitRadiusMetres: 150, townShorts: { KTA: 'Kota' } },
    modulesOff: ['/meet'], words: { Retailer: 'Dealer' }, roleNames: { Salesman: 'Field Officer' },
  };
  assert.deepEqual(C.cleanProfile(all).profile, all);
  const next = C.cleanProfile({ money: { creditDays: 0 } }, all).profile;
  assert.deepEqual({ ...next, money: all.money }, all); assert.equal(next.money.creditDays, 0); assert.equal(next.money.inactiveDays, 60);
  assert.equal(C.cleanProfile({ field: { mapLat: null } }, all).profile.field.mapLat, null);
});
t('a number outside its range is refused for every number', () => {
  for (const [part, fields] of Object.entries({ money: ['creditDays', 'inactiveDays', 'minBillValue'], service: ['visitEveryDays', 'safetyDays', 'slaHours', 'lateDays', 'feeTown', 'feeOutside'], field: ['mapLat', 'mapLng', 'mapZoom', 'visitRadiusMetres'] }))
    for (const f of fields) for (const v of [-1e9, 1e9, 'abc']) assert.equal(C.cleanProfile({ [part]: { [f]: v } }).ok, false, `${part}.${f} ${v}`);
});
t('own words in menus and titles, one and many, big and small letters', () => {
  C.useProfile({ words: { Retailer: 'Dealer', Salesman: 'Officer' } });
  assert.equal(C.wordText('Inactive Retailers'), 'Inactive Dealers'); assert.equal(C.wordText('retailer 360'), 'dealer 360'); assert.equal(C.wordText('Salesmen'), 'Officers');
  C.useProfile({ words: {} }); assert.equal(C.wordText('Retailers'), 'Retailers');
});
t('role names are only for showing', () => { C.useProfile({ roleNames: { Salesman: 'Field Officer', Owner: 'x' } }); assert.equal(C.roleText('Salesman'), 'Field Officer'); assert.equal(C.roleText('Admin'), 'Admin'); assert.deepEqual(C.profile().roleNames, { Salesman: 'Field Officer' }); });
t('a page switched off is off in the menu, on the phone and when typed; others stay', () => {
  C.useProfile({ modulesOff: ['/schemes', '/retailer-360'] });
  for (const p of ['/schemes', '/schemes/5', '/schemes?x=1', '/m/schemes', '/m/retailer/abc']) assert.equal(C.pageOff(p), true, p);
  for (const p of ['/schemes-old', '/', '/company-settings', '/stock', '/m/stock']) assert.equal(C.pageOff(p), false, p);
});
t('fixed texts carry the app, firm and brand names; codes and saved marks do not change', () => {
  C.useProfile({ app: { name: 'Quasar Traders' }, brand: { mode: 'match', name: 'Quasar Gold', words: ['gold'] }, company: { legalName: 'Quasar LLP' } });
  assert.equal(C.brandText('Avatar: your bill'), 'Quasar Traders: your bill'); assert.equal(C.brandText('Avatar Sales'), 'Quasar Gold Sales');
  assert.equal(C.brandText('Avatar Electricals'), 'Quasar LLP'); assert.equal(C.brandText('Avatar source order: 5'), 'Avatar source order: 5'); assert.equal(C.brandText('X-Avatar-Agent'), 'X-Avatar-Agent');
  // Who is owed, sells or confirms is the firm, in both languages.
  assert.equal(C.brandText('Avatar has to pay me'), 'Quasar LLP has to pay me'); assert.equal(C.brandText('अवतार को मुझे देना है'), 'Quasar LLP को मुझे देना है'); assert.equal(C.brandText('Order SO-1 is with Avatar.'), 'Order SO-1 is with Quasar LLP.');
  C.useProfile({ brand: { mode: 'none' } }); assert.equal(C.brandText('Avatar Sales'), 'Own brand Sales');
});
console.log(`companyProfile: ${n} passed`);
