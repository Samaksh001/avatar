import { parseOrderLine, detectBrand, splitIntoOrderBlocks, parseOrderTextWithPrefix } from './aiOrderWriter.mjs';
import { matchItem } from './aiOrderWriterCore.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '->' + JSON.stringify(detail)); }
}
const one = (line) => parseOrderLine(line)[0] || {};

console.log('\nReal order lines: quantity and unit must come out right');
const QTY_CASES = [
  ['Herculo iron. 4pec', 4, 'pec'],
  ['Ninja elegance. 2pec', 2, 'pec'],
  ['Jx4neo. 1pec', 1, 'pec'],
  ['15w. LED 10pc', 10, 'pc'],
  ['40 PC CHARGING BULB', 40, 'pc'],
  ['2 PC DX9 BLACK', 2, 'pc'],
  ['2 PC MX4 STEAM IRON', 2, 'pc'],
  ['1 PETI 15M MIX COLOUR', 1, 'peti'],
  ['1 PETI 6M MIX COLOUR', 1, 'peti'],
  ['50w. Bulb 1peti', 1, 'peti'],
  ['30w bulb 1 peti', 1, 'peti'],
  ['15W. LED 5pc', 5, 'pc'],
  ['1 PC 402372', 1, 'pc'],
  ['2 PC 402361', 2, 'pc'],
  ['1 PC 6WAY TPN', 1, 'pc'],
  ['10 base frame track black', 10, null],
  ['10 flood 60w rgb w remote', 10, null],
  ['50 driver 5a metal body z series', 50, null],
  ['4 insta breze bajaj', 4, null],
  ['6 geyser 15ltr crest plus', 6, null],
  ['100 angle holdar avatar sade wale', 100, null],
  ['8 INDUCTION 1400W BAJAJ', 8, null],
  ['4 INDUCTION 1900W/2000W BAJAJ', 4, null],
];
for (const [line, qty, unit] of QTY_CASES) {
  const r = one(line);
  const okQty = r.qty === qty;
  const okUnit = unit === null || String(r.unit || '').toLowerCase() === unit;
  check(`${JSON.stringify(line)} -> qty ${qty}${unit ? ' ' + unit : ''}`, okQty && okUnit, { got: { qty: r.qty, unit: r.unit } });
}

console.log('\nThe item description must survive (a qty with no item is useless)');
for (const [line] of QTY_CASES) {
  const r = one(line);
  check(`${JSON.stringify(line)} keeps an item description`, !!(r.itemText && r.itemText.trim().length > 0), { itemText: r.itemText });
}

console.log('\nThe number must not be eaten out of the description');
check('"10 flood 60w rgb w remote" keeps 60w in the item', /60w/i.test(one('10 flood 60w rgb w remote').itemText || ''));
check('"8 INDUCTION 1400W BAJAJ" keeps 1400W in the item', /1400w/i.test(one('8 INDUCTION 1400W BAJAJ').itemText || ''));
check('"15w. LED 10pc" keeps 15w in the item', /15w/i.test(one('15w. LED 10pc').itemText || ''));
check('"6 geyser 15ltr crest plus" keeps 15ltr in the item', /15ltr/i.test(one('6 geyser 15ltr crest plus').itemText || ''));

console.log('\nProduct codes are never mistaken for quantities');
{
  const a = one('10 75683');
  check('"10 75683" bills 10, not 75683', a.qty === 10, { qty: a.qty });
  check('"10 75683" keeps the code as the item', String(a.itemText).includes('75683'), { itemText: a.itemText });

  const b = one('1 PC 402372');
  check('"1 PC 402372" is not dropped', !!b.raw, { got: b });
  check('"1 PC 402372" bills 1', b.qty === 1, { qty: b.qty });
  check('"1 PC 402372" keeps the code as the item', String(b.itemText).includes('402372'), { itemText: b.itemText });

  const c = one('1000 pc bulb');
  check('"1000 pc bulb" still bills 1000 (unit disambiguates)', c.qty === 1000, { qty: c.qty });

  const d = one('75408 9w High Beam');
  check('"75408 9w High Beam" invents no quantity', d.qty === null, { qty: d.qty });
  check('"75408 9w High Beam" keeps the code', String(d.itemText).includes('75408'), { itemText: d.itemText });
}

console.log('\nFree-of-cost is never folded into the billed quantity');
{
  const r = one('30w. Bulb 9+ 1 With Scheme.');
  check('"9+ 1" does not silently bill 10', r.qty !== 10, { qty: r.qty, foc: r.focNote });
}
{
  const r = one('45+5 pc foc');
  check('"45+5 pc foc" bills 45, not 50', r.qty === 45, { qty: r.qty });
  check('"45+5 pc foc" records the 5 free separately', r.focQty === 5, { focQty: r.focQty });
  check('"45+5 pc foc" notes it for the human', !!r.focNote, { focNote: r.focNote });
}

console.log('\nBrand headers from the real messages resolve');
const BRAND_CASES = [
  ['Avatar', 'avatar'], ['Bajaj', 'bajaj'], ['BAJAJ', 'bajaj'], ['AVATAR', 'avatar'],
  ['LEGRAND DIZLY MCB BOX & TPN', 'legrand'],
  ['1CS 1.5KW CROMPTON IMMERSION WATER PROOF', 'crompton'],
  ['2 cs 10w bulb rr. Signature', 'rr'],
  ['4 insta breze bajaj', 'bajaj'],
  ['100 angle holdar avatar sade wale', 'avatar'],
  ['GRATE WHITE TAPE', 'greatwhite'],
  ['Greatwhite', 'greatwhite'],
  ['great white tape', 'greatwhite'],
];
for (const [text, brand] of BRAND_CASES) {
  check(`detectBrand(${JSON.stringify(text)}) -> ${brand}`, detectBrand(text) === brand, { got: detectBrand(text) });
}

console.log('\nBrand detection does not over-trigger');
check('"Gopal Cheese Grater" is not Greatwhite', detectBrand('Gopal Cheese Grater') === null);
check('a plain description has no brand', detectBrand('10 base frame track black') === null);
check('gwe stays its own brand, not Greatwhite', detectBrand('Table Lamp Gwe') === 'gwe');
check('empty text -> null', detectBrand('') === null);
check('null text -> null', detectBrand(null) === null);

console.log('\nA multi-brand message splits into blocks without losing lines');
{
  const msg = ['Herculo iron. 4pec', 'Ninja elegance. 2pec', 'Avatar', '15w. LED 10pc', 'Bajaj', '15W. LED 5pc'].join('\n');
  const blocks = splitIntoOrderBlocks(msg);
  const items = blocks.flatMap((b) => b.items || []);
  check('every product line survives the split', items.length >= 4, { got: items.length });
  check('no item loses its quantity', items.every((i) => typeof i.qty === 'number' && i.qty > 0), { qtys: items.map((i) => i.qty) });
}

console.log('\nBrand-then-sizes: "Kei" / "1mm 5pc" / "1.5mm 3pc" / "2.5mm 2pc" (owner-reported real pattern)');
{
  const blocks = splitIntoOrderBlocks('Kei\n1mm 5pc\n1.5mm 3pc\n2.5mm 2pc');
  const items = blocks.flatMap((b) => b.items || []);
  check('brand-then-sizes: all 3 size lines survive', items.length === 3, { got: items.length });
  check('brand-then-sizes: every item carries the Kei prefix', items.every((i) => i.prefix === 'Kei'), { prefixes: items.map((i) => i.prefix) });
  check('brand-then-sizes: quantities are not lost', items.every((i, idx) => i.qty === [5, 3, 2][idx]), { qtys: items.map((i) => i.qty) });

  const b2 = splitIntoOrderBlocks('Bajaj Traders Tonk\n1mm 5pc');
  check('"Bajaj Traders Tonk" is still a retailer name, not a brand prefix', b2[0]?.retailerNameGuess === 'Bajaj Traders Tonk', { got: b2[0]?.retailerNameGuess });
}
{
  const lines = parseOrderTextWithPrefix('Kei\n1mm 5pc\n1.5mm 3pc\n2.5mm 2pc');
  const sized = lines.filter((l) => l.qty != null);
  check('flat parser: all 3 size lines still get a qty', sized.length === 3, { got: sized.length });
  check('flat parser: every sized line carries the Kei prefix', sized.every((l) => l.prefix === 'Kei'), { prefixes: sized.map((l) => l.prefix) });
}


console.log('\nProduct header + colour variants retain the brand and base product');
{
  const lines = parseOrderTextWithPrefix('Greatwhite 6w Rubi Downlight @62/-\nWhite - 200pc\nW/White - 80pc\nGreen - 40pc\nPink - 40pc\nBlue - 40pc');
  check('rate annotation is never parsed as an order quantity', lines.length === 5, { lines });
  check('every colour carries the Rubi Downlight base', lines.every((line) => line.prefix === 'Greatwhite 6w Rubi Downlight'), { prefixes: lines.map((line) => line.prefix) });
  check('colour quantities remain exact', lines.map((line) => line.qty).join(',') === '200,80,40,40,40', { quantities: lines.map((line) => line.qty) });
}

console.log('\nA short line naming its own product is not a variant of the line above');
{
  const lines = parseOrderTextWithPrefix('duke 7w 100 pc\n9w high beam 50\n1mm wire 5 bundle');
  check('the sample order keeps three separate products', lines.length === 3 && lines.every((line) => line.prefix === null), { prefixes: lines.map((line) => line.prefix) });
  const sizes = parseOrderTextWithPrefix('Polycab wire 1.5mm 10 bundle\n2.5mm 5 bundle\nWarm White 20pc');
  check('a size or colour row still continues the product above it', sizes[1].prefix === 'Polycab wire 1.5mm' && sizes[2].prefix === 'Polycab wire 1.5mm', { prefixes: sizes.map((line) => line.prefix) });
}

console.log('\nUniversal product-family and brand-only order context');
{
  const generic = parseOrderTextWithPrefix('AnyBrand Nova Panel 12w @99/-\nWarm White 10pc\nCool White 20pc\nRed 5pc');
  check('any product header is retained as the colour-family base', generic.every((line) => line.prefix === 'AnyBrand Nova Panel 12w'), { prefixes: generic.map((line) => line.prefix) });
  check('all generic colour variants become order lines', generic.length === 3, { generic });
  const avatar = parseOrderTextWithPrefix('Avatar\nBatten 22w -10case\nBulb 9w-2000pc\nFlood light 36w-40pc\n40w batten-2case\nButton holder -1box\nButton holder fancy -1box\nTape 15m-1case\nTape 7m-1case');
  check('brand-only header is carried to every following Avatar line', avatar.length === 8 && avatar.every((line) => line.prefix === 'Avatar'), { prefixes: avatar.map((line) => line.prefix) });
}
console.log('\nRetailer note, brand and product-family context from a messy order');
{
  const lines = parseOrderTextWithPrefix('Sunrise electronic barmer\n6mm cable black. 1ktta\nAvatar immersion sadhi\n1000w. 12pc\n1500w. 12pc\nIron deep juction 20mm. 5bx\nAvatar 3pin top6a. 6bx\nG. W p. Combind with box. 2hole. 2bx\n4hole. 2bx\nG. W nova shocket6a. 4bx\nIron metal box gp.\n3m. 25pc\n6m. 25pc\n8m sq. 25pc\nOrder no. 1234');
  check('messy order ignores retailer/order-number metadata and retains all real product lines', lines.length === 10 && !lines.some((line) => /Order no/i.test(line.raw)), { lines });
  check('Avatar immersion ratings inherit their product family', lines[0]?.prefix === 'Avatar immersion sadhi' && lines[1]?.prefix === 'Avatar immersion sadhi', { first: lines[0], second: lines[1] });
  check('Greatwhite continuation carries the preceding family context', lines[5]?.prefix === 'G W p Combind with box' && lines[6]?.prefix == null, { fourHole: lines[5], socket: lines[6] });
  check('metal-box size variants inherit their product family', lines[7]?.prefix === 'Iron metal box gp.' && lines[8]?.prefix === 'Iron metal box gp.' && lines[9]?.prefix === 'Iron metal box gp.', { threeMetre: lines[7], sixMetre: lines[8], eightMetre: lines[9] });
}

console.log('\nA WhatsApp order: bracketed codes and the units retailers actually write');
{
  const [clip] = parseOrderLine('Casing clip flat(45082)-5 packet');
  check('a bracketed product code is not the quantity', clip.qty === 5 && clip.unit === 'packet', clip);
  check('and the code stays in the description, where it helps the match', /45082/.test(clip.itemText), clip);
  const [pati] = parseOrderLine('Casing pati non ISI (45050) 20mm-1 bandal');
  check('a bundle written "bandal" is a unit', pati.qty === 1 && pati.unit === 'bandal', pati);
  const [light] = parseOrderLine('UpDown  light Bajaj-5wt6k-62 pic');
  check('"pic" is pieces, and the wattage stays in the description', light.qty === 62 && light.unit === 'pic' && /5wt6k/.test(light.itemText), light);
  const [amp] = parseOrderLine('32 amp (1) box');
  check('a small bracketed number is still a deliberate quantity', amp.qty === 1 && amp.unit === 'box' && amp.itemText === '32 amp', amp);
}

console.log('\nThe same order: brand leak, codes, headings, specs');
{
  const REAL = 'Breeze225mm- 1 peti\nZephyr 200mm-1 peti \nZephyr 250mm-1 peti \nUpDown  light Bajaj-5wt6k-62 pic \n\n *Avtar*\nAlmunium cable yellow 2 core\n10mm-2 bandal\n6mm-2 bandal\n\nCasing clip flat(45082)-5 packet\n\nSandal\n20mm-5 packet \n25mm-5 packet \n\nCasing pati non ISI (45050) 20mm-1 bandal\n\nPlastic gitti(45106)-5 packet \n\nPower stripe singhture \n2+2-5 yard -5 pic\n3+3-5 yard -5 pic\n\nAvtar extension cord apple -10 pic\n\nMultiCore wire copper 2.5mm -2 core-1 bandal\n\nOrder no.5678';
  check('the house brand, misspelt the way retailers write it, is still Avatar', detectBrand('*Avtar*') === 'avatar' && detectBrand('avtar 15w') === 'avatar', { heading: detectBrand('*Avtar*'), line: detectBrand('avtar 15w') });
  const [heading] = parseOrderLine('Almunium cable yellow 2 core');
  check('"2 core" describes the cable -- the heading orders nothing', heading.qty == null, heading);
  const strip = parseOrderLine('2+2-5 yard -5 pic');
  check('"2+2-5 yard -5 pic" is ONE line of 5 pieces, not two', strip.length === 1 && strip[0].qty === 5 && strip[0].unit === 'pic' && /yard/.test(strip[0].itemText), strip);
  const wire = parseOrderLine('MultiCore wire copper 2.5mm -2 core-1 bandal');
  check('"-2 core-1 bandal" is 1 bundle of 2-core wire, not two lines', wire.length === 1 && wire[0].qty === 1 && wire[0].unit === 'bandal' && /2 core/.test(wire[0].itemText), wire);
  const lines = parseOrderTextWithPrefix(REAL);
  check('the order is 15 product lines, as written -- no duplicates, no order number', lines.length === 15, lines.map((l) => l.itemText));
  const before = lines.filter((l) => /Breeze|Zephyr|UpDown/.test(l.itemText));
  const after = lines.filter((l) => /45082|45106|10mm|apple/.test(l.itemText));
  check('rows above the "*Avtar*" heading carry no section brand', before.length === 4 && before.every((l) => l.brandContext == null), before.map((l) => [l.itemText, l.brandContext]));
  check('every row below it is in the Avatar section', after.length === 4 && after.every((l) => l.brandContext === 'avatar'), after.map((l) => [l.itemText, l.brandContext]));
  const tenMm = lines.find((l) => l.itemText === '10mm');
  check('a size row keeps its heading', tenMm?.prefix === 'Almunium cable yellow 2 core', tenMm);
  const kei = parseOrderTextWithPrefix('Kei\n1mm 5pc\n1.5mm 3pc');
  check('a brand heading on its own line still reaches its size rows (Kei / 1mm / 1.5mm)', kei.length === 2 && kei.every((l) => l.brandContext === 'kei'), kei);
}

console.log('\nMatching against a small catalogue: codes are trusted, sizes and decimals are exact');
{
  const item = (name) => ({ name, firm: 'Test', group: '', category: '', unit: '', closingQty: 1, rate: 0, aliases: [] });
  const catalogue = [
    item('45082 Pvc Casing Clip Flat Avatar'), item('Flat Casing Clip Avatar (Closed)'),
    item('45042 1.5mm 2 Core Multi Core Wire Black Avatar'), item('45044 2.5mm 2 Core Multi Core Wire Black Avatar'),
    item('2500 Watt Room Heater Bajaj'), item('EX FAN BREEZE 225MM MAT GREY'), item('070001 Ex Fan Breeze 300mm Mt Grey Bajaj'),
  ];
  const clip = matchItem({ firm: 'Test', itemText: 'Casing clip flat 45082', candidates: catalogue });
  check('a written item code is a certain match to that item', clip.matchQuality === 'High' && clip.method === 'code_exact' && clip.candidates[0]?.name === '45082 Pvc Casing Clip Flat Avatar', clip);
  const stray = matchItem({ firm: 'Test', itemText: 'Geyser 2500 15 litre', candidates: catalogue });
  check('a number that happens to be an item code, with no word in common, is not trusted', stray.method !== 'code_exact', stray);
  const wire = matchItem({ firm: 'Test', itemText: 'MultiCore wire copper 2.5mm 2 core', candidates: catalogue });
  check('2.5mm is not 1.5mm -- a decimal is compared whole', wire.candidates[0]?.name === '45044 2.5mm 2 Core Multi Core Wire Black Avatar', wire.candidates.map((c) => [c.name, c.score]));
  const breeze = matchItem({ firm: 'Test', itemText: 'Breeze225mm', candidates: catalogue });
  check('"Breeze225mm" is read as "Breeze 225mm"', breeze.candidates[0]?.name === 'EX FAN BREEZE 225MM MAT GREY' && breeze.matchQuality === 'High', breeze.candidates.map((c) => [c.name, c.score]));
}

console.log('\nThe order\'s brand carries to later lines as a nudge, not a penalty');
{
  const item = (name) => ({ name, firm: 'Test', group: '', category: '', unit: '', closingQty: 1, rate: 0, aliases: [] });
  const gw = detectBrand('Great white 6wt rubi down light');
  const catalogue = [item('LED Batten 20W Bajaj'), item('LED Batten 20W Greatwhite'), item('2500 Watt Room Heater Bajaj')];
  const plain = matchItem({ firm: 'Test', itemText: 'Batten 20w', candidates: catalogue });
  const carried = matchItem({ firm: 'Test', itemText: 'Batten 20w', candidates: catalogue, brandCarry: gw });
  check('the order\'s brand puts its own batten first among equal matches', gw && carried.candidates[0]?.name === 'LED Batten 20W Greatwhite' && plain.candidates[0]?.name === 'LED Batten 20W Bajaj', { gw, plain: plain.candidates.map((c) => c.name), carried: carried.candidates.map((c) => c.name) });
  const other = matchItem({ firm: 'Test', itemText: 'room heater 2500 watt', candidates: catalogue, brandCarry: gw });
  check('a carried brand never hides the product a line clearly names', other.candidates[0]?.name === '2500 Watt Room Heater Bajaj' && other.candidates[0].score >= 0.7, other.candidates.map((c) => [c.name, c.score]));
  const written = matchItem({ firm: 'Test', itemText: 'Bajaj batten 20w', candidates: catalogue, brandCarry: gw });
  check('a brand written on the line beats the carried one', written.candidates[0]?.name === 'LED Batten 20W Bajaj', written.candidates.map((c) => c.name));
}

console.log('\nHindi counting words and closed items (T27, 3 Dec 2026)');
{
  const [batten] = parseOrderLine('20w batten luminous 6k 2 dibba');
  check('"2 dibba" is 2 of a box unit, not part of the name', batten.qty === 2 && batten.unit === 'dibba' && !/dibba/.test(batten.itemText), batten);
  const [fan] = parseOrderLine('bajaj pankha 1200 2 nag');
  check('"2 nag" is 2 pieces', fan.qty === 2 && fan.unit === 'nag', fan);
  const item = (name) => ({ name, firm: 'Test', group: '', category: '', unit: 'PCS', closingQty: 1, rate: 0, aliases: [] });
  const closedOnly = matchItem({ firm: 'Test', itemText: 'falcon fan 1200mm bajaj', candidates: [item('1200MM C.F FALCON EEC W Bajaj ( Closed)'), item('2500 Watt Room Heater Bajaj')] });
  check('a closed item alone is never a sure match or a guess', closedOnly.confidence === 'Low' && !closedOnly.matched, closedOnly);
  const both = matchItem({ firm: 'Test', itemText: 'falcon fan 1200mm bajaj', candidates: [item('1200MM C.F FALCON EEC W Bajaj ( Closed)'), item('1200MM C.F FALCON EEC Bajaj')] });
  check('a live item close to a closed one is put first', both.candidates[0]?.name === '1200MM C.F FALCON EEC Bajaj', both.candidates.map((c) => [c.name, c.score]));
  check('the closed one is not offered at all, only named', closedOnly.closedMatch === '1200MM C.F FALCON EEC W Bajaj ( Closed)' && ![...closedOnly.candidates, ...both.candidates].some((c) => /closed/i.test(c.name)) && both.closedMatch === null, { closedOnly, both });
}

console.log('\nThe shop\'s word for a fan finds the fans (8 Dec 2026)');
{
  const item = (name) => ({ name, firm: 'Test', group: '', category: '', unit: 'PCS', closingQty: 1, rate: 0, aliases: [] });
  const catalogue = ['Bajaj Power Strip 4+1', 'Bajaj Extension Reel 10mtr', '1200MM C.F FALCON EEC W Bajaj', '1200mm C. FAN REO FESTA HAVELLS', '900mm C/F Bajaj Zephyr', 'C.F.L 15w Bajaj'].map(item);
  const of = (itemText) => matchItem({ firm: 'Test', itemText, candidates: catalogue }).candidates.map((c) => c.name);
  check('"bajaj pankha" offers Bajaj fans first, not power strips', of('bajaj pankha').slice(0, 2).every((n) => /C[./]F /.test(n) && /Bajaj/.test(n)), of('bajaj pankha'));
  check('"bajaj pankha 1200" is the 1200mm one', of('bajaj pankha 1200')[0] === '1200MM C.F FALCON EEC W Bajaj', of('bajaj pankha 1200'));
  check('"C. FAN" in a name is a fan too', of('havells pankha 1200')[0] === '1200mm C. FAN REO FESTA HAVELLS', of('havells pankha 1200'));
  check('a C.F.L is a lamp, not a fan', !of('pankha').includes('C.F.L 15w Bajaj'), of('pankha'));
}

console.log(`\naiOrderParsing: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }