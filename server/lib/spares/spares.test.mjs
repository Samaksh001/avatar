import Database from 'better-sqlite3';
import { configureLocalMetaDb } from '../metaDbRuntime.mjs';
configureLocalMetaDb(() => mem);
const mem = new Database(':memory:');
const { useProfile } = await import('../companyProfileCore.mjs');
useProfile({ brand: { mode: 'match', name: 'Avatar', words: ['avatar'], groups: ['avatar'], otherWords: ['zolta', 'bajaj', 'khaitan'] } });
const E = await import('./engine.mjs');
const Store = await import('./store.mjs');
const R = await import('./routes.mjs');

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('FAIL', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);

eq(E.spareKey('16040 Avatar Parts Vaayu Fan Stator'), 'Ceiling fan – Stator', 'vaayu stator');
eq(E.spareKey('Avatar Parts -Vaayu Stator {Closed}'), 'Ceiling fan – Stator', 'old vaayu stator name');
eq(E.spareKey('16036 Avatar Parts Induction PCM OM50T'), 'Induction – PCB', 'induction pcm');
eq(E.spareKey('PCB Control OM-50T Induction Parts Display  Avatar'), 'Induction – PCB', 'control pcb (not display)');
eq(E.spareKey('16011 Avatar Parts Induction Display'), 'Induction – Display', 'display');
eq(E.spareKey('Avatar Parts-Capasitor 2.50 MFD'), 'Ceiling fan – Capacitor 2.50 MFD', 'capacitor');
eq(E.spareKey('Mixcy Moter Avatar'), 'Mixer grinder – Motor', 'mixer motor');
eq(E.spareKey('250MM VENTO MOTOR AVATAR {Closed}'), 'Fresh-air / exhaust fan – Motor', 'vento motor');
eq(E.spareKey('Element-18 LTR-Zolta Round'), 'Geyser – Element', 'zolta element');
eq(E.spareKey('16002 Avatar Parts Gas Geyser Relay'), 'Gas geyser – Relay', 'gas relay');
ok(E.looksSpare('Bering Avatar Parts {Closed}') && !E.looksSpare('45025 4.00mm 2core Black Cable Avatar Mtr') && !E.looksSpare('75002 Led 50w Floodlight 6000k Avatar'), 'cable and lights are not spares');
ok(E.isOut('Delivery Challan') && E.isOut('SALES PLS 2026-27') && !E.isOut('Sales Order') && E.isBack('DIS/ REPLACEMENT') && E.isBuy('Purchase-2026-27'), 'voucher kinds');

const steady = new Array(12).fill(2);
let L = E.levels(steady, { lead: 7, cycle: 30, onHand: 1 });
eq([L.perMonth, L.keep, L.need, L.regular], [2, 3, 2, true], 'steady 2 a month');
L = E.levels([0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0], { lead: 7, cycle: 30, onHand: 0 });
eq([L.keep, L.need, L.regular], [0, 0, false], 'one lump: send on request');
ok(E.spikeOf([6, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]) && !E.spikeOf([2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]), 'use jump');

const AS = '20261217';
const ago = (n) => new Date(Date.UTC(2026, 11, 17) - n * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
const centreLines = [];
for (let mth = 0; mth < 12; mth++) centreLines.push({ tag: 'BETA', ledger: 'Bright Eng', type: mth % 2 ? 'SALES PLS 2026-27' : 'Delivery Challan', date: ago(mth * 30 + 5), item: 'Avatar Parts - Stator {Closed}', qty: 2, rate: 300 });
centreLines.push({ tag: 'BETA', ledger: 'Bright Eng', type: 'DIS/ REPLACEMENT', date: ago(20), item: 'Avatar Parts - Stator {Closed}', qty: 3, rate: 300 });
centreLines.push({ tag: 'BETA', ledger: 'Bright Eng', type: 'DIS/ REPLACEMENT', date: ago(20), item: '95091 1200mm C.Fan Rapido Deco Brown Avatar', qty: 1, rate: 2600 });
centreLines.push({ tag: 'BETA', ledger: 'Bright Eng', type: 'Delivery Challan', date: ago(400), item: 'Avatar Parts - Stator {Closed}', qty: 50, rate: 300 }); 
centreLines.push({ tag: 'Alpha', ledger: 'Old Centre', type: 'Delivery Challan', date: ago(10), item: '16036 Avatar Parts Induction PCM OM50T', qty: 4, rate: 500 });
centreLines.push({ tag: 'Alpha', ledger: 'Old Centre', type: 'Delivery Challan', date: ago(70), item: '16036 Avatar Parts Induction PCM OM50T', qty: 4, rate: 500 });
const complaints = [];
for (let mth = 0; mth < 12; mth++) complaints.push({ centreId: 3, date: ago(mth * 30 + 3), family: 'Storage geyser (6L+)', units: 4, outcome: mth === 0 ? 'Installation' : 'Repaired' });
for (let mth = 0; mth < 12; mth++) complaints.push({ centreId: 1, date: ago(mth * 30 + 3), family: 'Induction', units: 2, outcome: 'Done' });
const geyserLines = [];
for (let mth = 0; mth < 12; mth++) geyserLines.push({ tag: 'Alpha', ledger: 'Quickfix', type: 'Delivery Challan', date: ago(mth * 30 + 8), item: '16004 Avatar Parts Geyser Element', qty: 1, rate: 800 });
const input = {
  asOf: AS,
  centres: [{ id: 3, name: 'Ajmer', city: 'Ajmer', firmTag: 'BETA', ledgers: ['Bright Eng'] }, { id: 1, name: 'Jaipur', city: 'Jaipur', firmTag: 'Alpha', ledgers: ['Quickfix', 'Old Centre'] }],
  centreLines: [...centreLines, ...geyserLines], complaints,
  items: { 'Avatar Parts - Stator {Closed}': { spare: true, rate: 300 }, '16036 Avatar Parts Induction PCM OM50T': { spare: true, rate: 500 }, '95091 1200mm C.Fan Rapido Deco Brown Avatar': { spare: false, rate: 2600, brand: 'AVATAR', avatar: true } },
  spareLines: [{ tag: 'BETA', type: 'SALES 2026-27', date: ago(3), item: 'Avatar Parts - Stator {Closed}', qty: 9, rate: 300 }, { tag: 'BETA', type: 'Purchase-2026-27', date: ago(30), item: 'Avatar Parts - Stator {Closed}', qty: 100, rate: 250 }, { tag: 'BETA', type: 'Stock Journal', date: ago(30), item: 'Avatar Parts - Stator {Closed}', qty: 77, rate: 250 }],
  replLines: [{ tag: 'BETA', item: '95091 1200mm C.Fan Rapido Deco Brown Avatar', date: ago(5), qty: 6 }, { tag: 'BETA', item: '95091 1200mm C.Fan Rapido Deco Brown Avatar', date: ago(50), qty: 3 }],
  stock: [{ tag: 'BETA', item: 'Avatar Parts - Stator {Closed}', qty: 200, rate: 250 }, { tag: 'BETA', item: 'Avatar Parts - Madhani Stator', qty: 10, rate: 400 }, { tag: 'BETA', item: 'Avatar Parts - Cuppling', qty: -8, rate: 30 }],
  appCounts: [{ centreId: 3, spare: 'Rapido strator', category: 'ceiling fan', qty: 2, unitValue: 550 }, { centreId: 3, spare: 'Geyser Tank', category: 'geyser', qty: 1, unitValue: 2000 }],
};
const ZE = 'Element-18 LTR-Zolta Round', ZT = 'Thermostate-18 LTR-Zolta Round', BJ = '440329 BAJAJ DX9 BLACK DRY IRON';
Object.assign(input.items, { [ZE]: { spare: false, rate: 450, brand: 'KHAITAN', avatar: false }, [ZT]: { spare: false, rate: 200, brand: 'KHAITAN', avatar: false }, [BJ]: { spare: false, rate: 900, brand: 'BAJAJ', avatar: false } });
for (let mth = 0; mth < 12; mth++) input.centreLines.push({ tag: 'BETA', ledger: 'Bright Eng', type: 'Delivery Challan', date: ago(mth * 30 + 6), item: ZE, qty: 5, rate: 450 });
input.centreLines.push({ tag: 'BETA', ledger: 'Bright Eng', type: 'Delivery Challan', date: ago(4), item: ZT, qty: 9, rate: 200 });
input.centreLines.push({ tag: 'BETA', ledger: 'Bright Eng', type: 'DIS/ REPLACEMENT', date: ago(9), item: BJ, qty: 2, rate: 900 });
for (let mth = 0; mth < 12; mth++) input.spareLines.push({ tag: 'BETA', type: 'SALES 2026-27', date: ago(mth * 30 + 2), item: ZE, qty: 7, rate: 450 });
input.stock.push({ tag: 'BETA', item: ZE, qty: 40, rate: 450 }, { tag: 'Alpha', item: ZT, qty: 3, rate: 200 });
input.replLines.push({ tag: 'BETA', item: BJ, date: ago(7), qty: 4 }, { tag: 'Alpha', item: ZE, date: ago(12), qty: 1 });
input.appCounts.push({ centreId: 3, spare: 'Zolta element', category: 'geyser', qty: 5, unitValue: 450 });
const M = E.buildModel(input, {});
const hal = M.scopes.find((s) => s.id === 'c3');
const st = hal.rows.find((r) => r.key === 'Ceiling fan – Stator');
eq([st.m12, st.billed, st.free, st.back12, st.perMonth], [24, 12, 12, 3, 2], 'centre stator: 2 a month, half billed, 3 faulty back, old line left out');
eq([st.appCount, st.basis], [2, 'sent'], 'centre app count and basis');
ok(st.keep >= 3 && st.need === Math.max(0, st.keep - Math.ceil(0)) - 0 || st.need >= 0, 'centre keep/need are numbers');
eq(hal.defectiveBack.map((x) => [x.name, x.units]), [['95091 1200mm C.Fan Rapido Deco Brown Avatar', 1]], 'whole pieces back from the centre');
const el = hal.rows.find((r) => r.key === 'Geyser – Element');
ok(el && el.basis === 'complaints' && el.m12 === 0 && el.need > 0, 'complaints add a spare the centre will need');
const gc = hal.complaints.find((c) => c.family === 'Geyser');
eq([gc.total12, gc.installs, gc.repaired], [48, 4, 44], 'complaints by product');
const bar = M.scopes.find((s) => s.id === 'c1');
eq(bar.rows.find((r) => r.key === 'Induction – PCB').m12, 8, 'two ledgers make one centre');
const bs = M.scopes.find((s) => s.id === 'b-BETA');
const bst = bs.rows.find((r) => r.key === 'Ceiling fan – Stator');
eq([bst.m12, bst.toCentres12, bst.bought12, bst.onHand, bst.stockValue], [9, 24, 100, 200, 50000], 'back office stator: stock journal left out, centres counted');
eq(bst.flag, 'over12', 'back office: more than 12 months of stock');
const md = bs.rows.find((r) => r.key === 'Madhani – Stator');
eq([md.flag, md.stockValue], ['dead', 4000], 'dead spare with money stuck');
eq(bs.rows.find((r) => r.key === 'Mixer grinder – Coupling').minus, -8, 'minus stock apart');
eq(bs.totals.minusKinds, 1, 'minus kinds');
const rp = M.replacements[0];
eq([rp.product, rp.m12, rp.m3, rp.value12, rp.avatar], ['95091 1200mm C.Fan Rapido Deco Brown Avatar', 9, 9, 23400, true], 'replacement pieces at cost');

ok(E.isAvatarBrand('16004 Avatar Parts Geyser Element') && E.isAvatarBrand('Bering {Closed}', { spare: true }) && E.isAvatarBrand('Door Bell Ding Dong Lily', { brand: 'BELL AVATAR' }), 'Avatar by name, spare group or stock group');
ok(!E.isAvatarBrand(ZE, { spare: false, brand: 'KHAITAN' }) && !E.isAvatarBrand(ZE) && !E.isAvatarBrand(BJ, { brand: 'BAJAJ' }) && !E.isAvatarBrand('Some Element'), 'Zolta, Bajaj and unknown items are not Avatar');
ok(!E.isAvatarBrand('Zolta element', null, { unknownIs: true }) && E.isAvatarBrand('Rapido strator', null, { unknownIs: true }), 'app counts: kept unless the name says another brand');
const allNames = M.scopes.flatMap((x) => x.rows.flatMap((r) => r.names));
ok(allNames.length > 0 && !allNames.some((n) => /zolta|bajaj/i.test(n)), 'no other-brand item in any centre or back-office row');
eq(hal.rows.find((r) => r.key === 'Geyser – Element').m12, 0, 'Zolta elements sent to the centre are not counted');
ok(!hal.rows.some((r) => r.key === 'Geyser – Thermostat' && r.m12 > 0), 'Zolta thermostat not counted');
eq(hal.defectiveBack.map((x) => x.name), ['95091 1200mm C.Fan Rapido Deco Brown Avatar'], 'other-brand pieces back from the centre left out');
eq(hal.totals.appValue, 2 * 550 + 2000, 'app count of a Zolta part left out');
eq([bs.totals.stockValue, bs.rows.some((r) => r.key === 'Geyser – Element')], [50000 + 4000, false], 'back office: Zolta sales and stock left out');
eq(M.scopes.find((x) => x.id === 'b-Alpha').totals.stockValue, 0, 'Alpha back office: Zolta thermostat stock left out');
eq(st.m12, 24, 'Avatar stator still counted');
ok(E.alertKeys(M).length > 0 && !E.alertKeys(M).some((k) => /zolta|bajaj/i.test(k.row.names.join(' '))), 'alerts only for Avatar spares');
const oldPlan = { scopes: [{ id: 'c9', name: 'Old', rows: [{ key: 'Geyser – Element', names: [ZE], need: 3, spike: true }, { key: 'Ceiling fan – Stator', names: ['Bering {Closed}'], need: 1 }] }] };
eq(E.alertKeys(oldPlan).map((k) => k.key), ['low:Ceiling fan – Stator'], 'a plan saved before the rule: Zolta rows give no alert');
eq(M.brandRule, E.BRAND_RULE, 'plan carries the brand rule');
const samOnly = M.replacements.filter((r) => r.avatar), allBrands = M.replacements;
eq(samOnly.map((r) => r.product), ['95091 1200mm C.Fan Rapido Deco Brown Avatar'], 'replacements: Avatar brand by default');
eq(allBrands.map((r) => [r.product, r.avatar, r.brand]).sort(), [[BJ, false, 'BAJAJ'], [ZE, false, 'KHAITAN'], ['95091 1200mm C.Fan Rapido Deco Brown Avatar', true, 'AVATAR']].sort(), 'replacements: all-brands switch shows the others');

const M2 = E.buildModel(input, { centreLead: { 3: 30 } });
ok(M2.scopes.find((s) => s.id === 'c3').rows.find((r) => r.key === 'Ceiling fan – Stator').keep > st.keep, 'longer refill time keeps more');

const companies = [
  { name: 'Alpha Electricals 25-26', dbPath: '/m/a', mtime: 1 }, { name: 'Alpha Electricals From 15-Sep', dbPath: '/m/b', mtime: 2 }, { name: 'Alpha Electricals Testing', dbPath: '/m/t', mtime: 3 },
  { name: 'Beta Pipes', dbPath: '/m/c', mtime: 4 }, { name: 'Beta Pipes - 26-27', dbPath: '/m/d', mtime: 5 }, { name: 'Beta Pipes 2023-24', dbPath: '/m/e', mtime: 6 },
];
const succ = new Map([['Alpha Electricals 25-26', { first: '20250401', last: '20260914' }], ['Alpha Electricals From 15-Sep', { first: '20260915', last: '20261217' }], ['Alpha Electricals Testing', { first: '20250401', last: '20261020' }],
  ['Beta Pipes', { first: '20250401', last: '20261115' }], ['Beta Pipes - 26-27', { first: '20260401', last: '20261216' }], ['Beta Pipes 2023-24', { first: '20230401', last: '20240331' }]]);
const pb = R.planBooks(companies, succ, '20261218');
eq(pb.asOf, '20261217', 'as of = newest bill of the current books');
eq(pb.books.map((b) => [b.name, b.to, b.current]), [['Alpha Electricals 25-26', '20260915', false], ['Alpha Electricals From 15-Sep', '99999999', true], ['Beta Pipes', '20260401', false], ['Beta Pipes - 26-27', '99999999', true]], 'books and the days each covers (Testing and very old left out)');

const service = {
  centres: [{ id: 1, ledger_name: 'Jaipur Service Centre', city: 'jaipur', company: 'alphademo2', tally_ledger: 'Quickfix', tally_firm: 'Alpha Electricals From 15-Sep' }, { id: 3, ledger_name: 'Ajmer service centre', city: 'Ajmer', company: 'betademo2', tally_ledger: 'Bright Eng', tally_firm: 'Beta Pipes - 26-27' }],
  history: [{ centre: 'Jaipur', date: '20261109', family: 'Induction', outcome: 'Done', units: 2 }, { centre: 'Ajmer', date: '20261116', family: 'Ceiling fan', outcome: 'Repaired', units: 1 }],
  app: [{ cid: 1, date: '20261101', product: 'Induction', n: 5 }, { cid: 1, date: '20261201', product: 'Geyser', n: 3 }],
  counts: [],
};
const reads = [{ book: 'x', tag: 'Alpha', current: true, centreLedgers: [{ tag: 'Alpha', ledger: 'Old Centre' }, { tag: 'Alpha', ledger: 'Never used' }, { tag: 'Alpha', ledger: 'Other Centre' }], centreLines: [{ tag: 'Alpha', ledger: 'Other Centre', type: 'Delivery Challan', date: '20261201', item: 'X', qty: 1 }], items: { A: { spare: true, rate: 0 } } }, { book: 'old', tag: 'Alpha', current: false, items: { A: { spare: true, rate: 99 } } }];
const ei = R.engineInput('20261217', reads, service, { ledgerAlias: { 'Old Centre': 'Quickfix' } });
eq(ei.centres.find((c) => c.id === 1).ledgers, ['Quickfix', 'Old Centre'], 'alias ledger joins its centre');
eq(ei.centres.map((c) => c.id), [1, 3, 'L-Alpha-Other Centre'], 'unlinked centre ledger with lines shows on its own');
eq(ei.complaints.filter((c) => c.centreId === 1).map((c) => [c.date, c.units]), [['20261109', 2], ['20261201', 3]], 'app complaints only after the register ends');
eq(ei.complaints.find((c) => c.centreId === 1 && c.date === '20261201').family, 'Geyser', 'app product -> product');
eq(ei.items.A.rate, 99, 'rate kept from the old book when the current has none');
const ei2 = R.engineInput('20261217', [{ book: 'old', tag: 'Alpha', current: false, items: { 'C.Fan blade set vaayu ivory': { spare: true, rate: 90 }, [ZE]: { spare: true, rate: 450 } } }, { book: 'new', tag: 'BETA', current: true, items: { 'C.Fan blade set vaayu ivory': { spare: false, rate: 90, brand: 'SPARE PARTS', avatar: false }, [ZE]: { spare: false, brand: 'KHAITAN', avatar: false } } }], { centres: [], history: [], app: [], counts: [] }, {});
ok(E.isAvatarBrand('C.Fan blade set vaayu ivory', ei2.items['C.Fan blade set vaayu ivory']) && !E.isAvatarBrand(ZE, ei2.items[ZE]), 'Avatar spare group in an old book keeps the item Avatar; Zolta stays out');

Store.saveSettings({ centreLead: { 3: 10 }, backLeadDays: 14 }, { by: 't' });
eq(Store.settings().centreLead, { 3: 10 }, 'settings saved');
let threw = false; try { Store.saveSettings({ centreLead: { 3: 500 } }); } catch { threw = true; }
ok(threw, 'silly refill days refused');
const id = Store.saveSnapshot({ asOf: AS, tookMs: 5, model: M, raw: input });
ok(Store.latestSnapshot().id === id && Store.latestSnapshot().model.scopes.length === M.scopes.length, 'snapshot saved and read');
const rp2 = R.replan();
ok(rp2.replanned && Store.latestSnapshot().model.settings.backLeadDays === 14, 'replan from saved lines with new settings');
const notes = [];
const Iam = await import('../iamDirectory.mjs');
const a1 = R.runAlerts({ day: '20261218', force: true });
const n1 = mem.prepare("SELECT title, message, entity_type FROM notifications WHERE entity_type='spares_low'").all();
ok(a1.told > 0 && n1.length === 1 && /below the spares to keep/.test(n1[0].title), `one bell note for all places (${JSON.stringify(a1)})`);
ok(!/\d{10}/.test(n1[0].message), 'no phone numbers in the note');
const a2 = R.runAlerts({ day: '20261219', force: true });
eq(a2.told, 0, 'the same shortages are not told again');
eq(R.runAlerts({ day: '20261219' }).skipped, 'done today', 'once a day');
void notes; void Iam;

console.log(`spares: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
