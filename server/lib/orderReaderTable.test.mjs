// What a shop types, line by line, and exactly what the office must see: product, quantity, rate, sure or "please check".
// Each row: [text, item, item...]; an item is "code qty" plus "check" when it must not pass as sure. "?" = the office picks the product.
// "-" for the quantity = none was read. Books: the made-up catalogue below.
import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import { parseAndMatchOrder } from './aiOrderWriterCore.mjs';
import { createOrderDraftEngine } from './orderDraftEngineCore.mjs';
import { extractProductCode } from './productIntelligence.mjs';
import { reviewOrderLine } from './aiOrderWriterCore.mjs';

const FIRM = 'Table Test Traders';
const booksOf = (text) => text.trim().split('\n').map((l) => { const [name, rate, unit] = l.split('|'); return { name, rate: Number(rate), unit }; });
const ELECTRICAL = booksOf(`30101 Nova Switch 6A 1 Way|31.7|pcs
30102 Nova Switch 16A 1 Way|62|pcs
30103 Nova Socket 6A|44|pcs
30104 Nova Socket 16A|88|pcs
30105 Nova Fan Regulator|210|pcs
30106 Nova Bell Push|39|pcs
30201 Nova Plate 3 Module White|55|pcs
30202 Nova Plate 6 Module White|80|pcs
30203 Nova Plate 12 Module Grey|140|pcs
31001 LED Bulb 9W Cool White|59.44|pcs
31002 LED Bulb 12W Cool White|79|pcs
31003 LED Batten 20W 4 Feet|175|pcs
31004 Panel Light 15W Round|240|pcs
31005 Flood Light 50W|690|pcs
32001 Ceiling Fan Breeze 1200mm Brown|1450|pcs
32002 Ceiling Fan Breeze 1200mm White|1450|pcs
32003 Wall Fan Swift 400mm|1300|pcs
32004 Exhaust Fan 250mm|980|pcs
33001 Instant Geyser 3 Litre|2300|pcs
33002 Storage Geyser 15 Litre|5200|pcs
33003 Immersion Rod 1500W|410|pcs
41001 House Wire 1.0 sqmm Red 90m|1112|coil
41002 House Wire 1.5 sqmm Blue 90m|1580|coil
41003 House Wire 2.5 sqmm Black 90m|2490|coil
42001 Dry Iron 1000W|620|pcs
42002 Mixer Grinder 500W|1900|pcs
42003 Room Heater 2000W|1250|pcs
43001 PVC Conduit Pipe 20mm|48|pcs
43002 PVC Conduit Pipe 25mm|66|pcs
43003 Junction Box 4 Way|22|pcs`);
// Another trade: no item codes, other sizes, other units, names in Hindi.
const GENERAL = booksOf(`
CPVC Pipe 1/2 Inch 3 Mtr|120|pcs
CPVC Elbow 1/2 Inch|12|pcs
CPVC Elbow 3/4 Inch|18|pcs
CPVC Tee 1 Inch|25|pcs
OP-1HP Orchid Monoblock Pump 1 HP|5200|pcs
OP-05HP Orchid Monoblock Pump 0.5 HP|3900|pcs
OP-2 Orchid Submersible Pump 2 HP|9900|pcs
Bib Cock Brass 15mm|240|pcs
Angle Valve|190|pcs
WC Seat Cover White|650|pcs
WC Seat Cover Ivory|650|pcs
Teflon Tape 12mm|15|pcs
Solvent Cement 100 ml|60|pcs
Solvent Cement 250 ml|130|pcs
Basmati Chawal 25 Kg|1900|bag
Basmati Chawal 5 Kg|420|bag
नीम साबुन 100g|32|pcs
नीम साबुन 75g|25|pcs
Notebook 200 Pages|45|pcs
SKF 6204 Bearing|210|pcs
SKF 6205 Bearing|240|pcs
A4 Paper 75 GSM|280|ream
M8 Nut|2|pcs
M10 Nut|3|pcs`);
const readerOf = (BOOKS) => {
const candidates = BOOKS.map((b) => ({ name: b.name, firm: FIRM, group: 'Norwell', category: '', unit: b.unit, closingQty: 5000, aliases: [], root: '', isFan: false }));
const wh = { name: FIRM, firm: FIRM, stockSummary: BOOKS.map((b) => ({ name: b.name, closingQty: 5000 })), itemMeta: new Map() };
const engine = createOrderDraftEngine({
  parseAndMatchOrder: (o) => parseAndMatchOrder({ ...o, candidates, retailerLedgerName: null, log: false }),
  extractProductCode, reviewOrderLine, resolveWarehouses: () => [wh],
  getRetailerItemPrice: ({ itemName }) => ({ ok: true, rate: BOOKS.find((b) => b.name === itemName).rate, source: 'test' }),
});
const read = (text) => {
  const r = engine.previewText({ firm: FIRM, retailerLedgerName: 'Test Shop', text });
  if (!r.ok) throw new Error(r.error);
  return r;
};
return read;
};
const readers = new Map([ELECTRICAL, GENERAL].map((b) => [b, readerOf(b)]));

const T = [];
const group = (name, rows, books = ELECTRICAL) => T.push(...rows.map((r) => [name, books, ...r]));

group('code and count', [
  ['31001 10', '31001 10'], ['31001 10 pcs', '31001 10'], ['10 31001', '31001 10'], ['10 pcs 31001', '31001 10'], ['31001 - 10 pcs', '31001 10'], ['31001-10', '31001 10'],
  ['31001: 10', '31001 10'], ['31001 = 10', '31001 10'], ['31001 x 10', '31001 10'], ['31001x10', '31001 10'], ['31001 10pcs', '31001 10'], ['31001 10nos', '31001 10'], ['31001 1000 pcs', '31001 1000'],
  ['31001 1,000 pcs', '31001 1000'], ['31001 1000', '31001 1000'], ['31001 LED Bulb 9W 25', '31001 25'], ['1 31001 LED Bulb 9W Cool White', '31001 1'],
  ['31001', '31001 - check'], ['99999 10 pcs', '? 10 check'], ['31001 batten 10', '31001 10 check'], ['bulb 31001 10 pcs', '31001 10'], ['31001 pcs', '31001 - check'],
]);
group('names', [
  ['LED bulb 9w 100 pcs', '31001 100'], ['bulb 9 watt 20', '31001 20'], ['bulb 9 100 pcs', '31001 100'], ['12w bulb 40', '31002 40'], ['socket 16A 5', '30104 5'], ['Nova Socket 6A 12 pcs', '30103 12'],
  ['switch 6 amp 25', '30101 25'], ['fan regulator 4', '30105 4'], ['bell push 30 pcs', '30106 30'], ['wall fan 3', '32003 3'], ['exhaust fan 250mm 2', '32004 2'], ['ceiling fan white 2', '32002 2'],
  ['ceiling fan 1200mm brown 6 pcs', '32001 6'], ['panel light 15w 8', '31004 8'], ['flood light 50w 4', '31005 4'], ['batten 20w 4 feet 10', '31003 10'], ['batten 4 feet 10 pcs', '31003 10'],
  ['junction box 4 way 50 pcs', '43003 50'], ['iron 1000w 3', '42001 3'], ['mixer 500w 2 pcs', '42002 2'], ['room heater 2000w 2', '42003 2'], ['immersion rod 1500w 12', '33003 12'],
  ['plate 6 module 20', '30202 20'], ['12 module plate 5', '30203 5'], ['conduit pipe 25mm 100', '43002 100'], ['pipe 20 mm 60 pcs', '43001 60'], ['geyser 15 litre 2', '33002 2'], ['3 ltr geyser 4', '33001 4'], ['geyser 15l 1', '33002 1'],
]);
group('several products fit', [
  ['fan 2', '? 2 check'], ['pankha 20', '? 20 check'], ['fan 20', '? 20 check'], ['पंखा 20', '? 20 check'], ['geyser 5', '? 5 check'], ['bulb 100', '? 100 check'], ['switch 100', '? 100 check'],
  ['plate 10', '? 10 check'], ['ceiling fan 2', '? 2 check'], ['wire 5 coil', '? 5 check'], ['pipe 10 pcs', '? 10 check'], ['bulb', '? - check'],
]);
group('the name does not fit', [
  ['Nova Socket 16A 1 Way 50', '? 50 check'], ['bulb 15w 10 pcs', '* 10 check'], ['xyz pump 2', '? 2 check'], ['socket 32A 5', '* 5 check'], ['31001 zigzag 10', '31001 10 check'],
]);
group('wire and other sizes', [
  ['house wire 1.5 blue 5 coil', '41002 5'], ['wire 2.5 black 3 coil', '41003 3'], ['1.5 wire 5 coil', '41002 5'], ['wire 1.5 blue 10', '41002 10'], ['1.5 wire red 5', '* 5 check'], ['wire 1.5 sqmm 4 coil', '41002 4'],
  ['wire 1.5sqmm 4', '41002 4'], ['2.5 sqmm wire 3 coil', '41003 3'], ['wire 1.5', '41002 - check'], ['5 coil wire 2.5', '41003 5'], ['taar 1.5 5 coil', '41002 5'], ['wire 1.5mm 5 coil', '41002 5'], ['wire 4 black 3 coil', '* 3 check'], ['तार 1.5 5 कॉइल', '41002 5'],
  ['wire red 90m 2 coil', '41001 2'], ['batten 20 watt 6', '31003 6'], ['bulb 9', '? 9 check'], ['batten 20', '31003 20 check'], ['geyser 3', '? 3 check'], ['fan 1200 brown 2', '32001 2'],
]);
group('list numbers', [
  ['1) 31001 10', '31001 10'], ['1. 31001 10', '31001 10'], ['1.31001 10', '31001 10'], ['१. 31001 10', '31001 10'], ['(1) 31001 10', '31001 10'], ['1) 31001 10\n2) 31003 5\n3) 32001 2', '31001 10', '31003 5', '32001 2'],
  ['1 31001 10\n2 31003 5\n3 32001 2', '31001 10', '31003 5', '32001 2'], ['1. LED bulb 9w 10 pcs', '31001 10'], ['1. LED bulb 9w 10 pcs\n2. wall fan 3', '31001 10', '32003 3'], ['1- 31001 10 pcs\n2- 31003 5 pcs', '31001 10', '31003 5'],
  ['1) 31001 10 2) 31003 5', '31001 10', '31003 5'], ['१) 31001 १०\n२) 31003 ५', '31001 10', '31003 5'], ['a) 31001 10\nb) 31003 5', '31001 10', '31003 5'], ['• 31001 10\n• 31003 5', '31001 10', '31003 5'], ['- 31001 10 pcs', '31001 10'],
  ['1 wall fan\n2 fan regulator', '32003 1 check', '30105 2 check'], ['10) 31001 5', '31001 5'], ['1. 31001', '31001 - check'], ['5 31001\n10 31003', '31001 5', '31003 10'],
]);
group('several items on one line', [
  ['10 pcs 9w bulb, 5 pcs batten, 2 fan white', '31001 10', '31003 5', '32002 2'], ['10 pcs 9w bulb 5 pcs batten', '31001 10', '31003 5'], ['bulb 9w 10, batten 5', '31001 10', '31003 5'], ['31001 10 pcs, 31003', '31001 10', '31003 - check'],
  ['31001 10, 31003 5, 32001 2', '31001 10', '31003 5', '32001 2'], ['31001 10 31003 5 pcs', '31001 10', '31003 5'], ['31001 10 pcs 31003', '31001 10', '31003 - check'], ['31001 10; 31003 5', '31001 10', '31003 5'], ['31001 10 aur 31003 5', '31001 10', '31003 5'],
  ['31001 10 and 31003 5', '31001 10', '31003 5'], ['31001 10 और 31003 5', '31001 10', '31003 5'], ['31001 10 + 31003 5', '31001 10', '31003 5'], ['ceiling fan brown 2 white 3', '32001 2', '32002 3'], ['ceiling fan brown 2, white 3', '32001 2', '32002 3'],
  ['bulb 9w 50, 12w 30', '31001 50', '31002 30'], ['led bulb 9w 100 pcs, 12w 50 pcs', '31001 100', '31002 50'], ['instant geyser 3l 2, storage 15l 4', '33001 2', '33002 4'], ['geyser 3l 2, 15l 4', '33001 2', '33002 4'], ['bulb 9w 50 12w 30', '31001 50', '31002 30'],
  ['LED bulb 9w, cool white, 10 pcs', '31001 10'], ['wire 1.5 blue 5, 2.5 black 3', '41002 5', '41003 3'], ['switch 6a 10, 16a 20', '30101 10', '30102 20'], ['31001,31003,32001', '31001 - check', '31003 - check', '32001 - check'], ['wall fan, 3 pcs', '32003 3'],
  ['plate 3 module 10, 6 module 5, 12 module 2', '30201 10', '30202 5', '30203 2'], ['10 bulb 9w 5 batten 2 wall fan', '31001 10', '31003 5', '32003 2'],
]);
group('rate and discount', [
  ['30101 100 rate 28', '30101 100 check rate 28'], ['30105 10 rate 200', '30105 10 check rate 200'], ['30101 100 pcs @ rs 28', '30101 100 check rate 28'], ['30101 10 rs 28', '30101 10 check rate 28'], ['30101 10 pcs discount 5', '30101 10 check discount 5'],
  ['31001 10 pcs @ 55', '31001 10 check rate 55'], ['31001 10 pcs @55', '31001 10 check rate 55'], ['31001 10 pcs rate 55', '31001 10 check rate 55'], ['31001 @32 10', '31001 10 check rate 32'], ['31001 10 pcs 32 ka rate', '31001 10 check rate 32'],
  ['31001 10 pcs 10% off', '31001 10 check 10% off'], ['31001 10 pcs ₹55', '31001 10 check rate 55'], ['31001 10 pcs 55/-', '31001 10 check rate 55'], ['31001 10 pcs 55 rs', '31001 10 check rate 55'], ['31001 10 pcs, rate 55', '31001 10 check rate 55'],
  ['31001 10 rate 55 per pcs', '31001 10 check rate 55'], ['rate 55 31001 10', '31001 10 check rate 55'], ['31001 10 भाव 55', '31001 10 check rate 55'], ['31001 10 pcs less 2%', '31001 10 check less 2%'], ['31001 10 pcs rate 59.44', '31001 10'], ['31001 10+1', '31001 10 check 1 free'],
  ['31001 10 pcs 55 each', '31001 10 check rate 55'], ['31001 10 pcs mrp 120', '31001 10 check rate 120'], ['wall fan @1200 2 pcs', '32003 2 check rate 1200'],
]);
group('number words', [
  ['30101 dhai sau pcs', '30101 250'], ['30101 dedh sau pcs', '30101 150'], ['30101 dedh sau', '30101 150'], ['30101 sava sau pcs', '30101 125'], ['30101 paune do sau pcs', '30101 175'], ['30101 sadhe teen sau pcs', '30101 350'], ['30101 sau pcs', '30101 100'],
  ['30101 do sau pachas', '30101 250'], ['30101 do sau pcs', '30101 200'], ['30101 paanch sau pcs', '30101 500'], ['30101 ढाई सौ पीस', '30101 250'], ['30101 डेढ़ सौ पीस', '30101 150'], ['30101 सवा सौ पीस', '30101 125'], ['30101 पौने दो सौ पीस', '30101 175'], ['30101 साढ़े तीन सौ', '30101 350'],
  ['30101 ek hazar pcs', '30101 1000'], ['30101 ek hazar do sau pcs', '30101 1200'], ['30101 2 sau pcs', '30101 200'], ['31001 das pcs', '31001 10'], ['31001 bees', '31001 20'], ['das bulb 9w', '31001 10'], ['do wall fan', '32003 2'], ['31001 twenty five pcs', '31001 25'],
  ['३१००१ १० पीस', '31001 10'], ['एलईडी बल्ब 9 वाट बीस पीस', '31001 20'], ['31001 kuchh pcs', '31001 - check'], ['31001 paintalis pcs', '31001 45'], ['31001 dedh hazar', '31001 1500'],
]);
group('packs', [
  ['31001 2 darjan', '31001 24'], ['31001 2 dozen', '31001 24'], ['31001 dedh darjan', '31001 18'], ['31001 दो दर्जन', '31001 24'], ['31001 1 peti', '31001 1 check'], ['31001 2 box', '31001 2 check'], ['41002 5 coil', '41002 5'], ['41002 5 roll', '41002 5'], ['30101 10 dibba', '30101 10 check'], ['31001 aadha darjan', '31001 6'],
]);
group('returns and minus', [
  ['30101 -5 pcs', '30101 5 check'], ['30101 5 pcs return', '? - check return'], ['30101 50 pcs cancel', '? - check cancel'], ['30101 5 pcs wapas', '? - check wapas'], ['30101 5 pcs वापस', '? - check वापस'], ['return 31001 2', '? - check return'],
  ['31001 5 nahi chahiye', '? - check nahi'], ['31001 minus 5', '? - check minus'], ['31001 10, 30101 5 return', '31001 10', '? - check return'],
]);
group('polite words', [
  ['31001 10 pcs bhejna', '31001 10'], ['bhaiya 31001 10 pcs', '31001 10'], ['bulb 9 watt 20 piece bhej do', '31001 20'], ['bhai 31001 10 pcs bhej dena please', '31001 10'], ['31001 10 pcs kal bhej dena', '31001 10'], ['please send 31001 10 pcs', '31001 10'],
  ['31001 10 pcs chahiye', '31001 10'], ['sir ji wall fan 2 pcs dena', '32003 2'], ['31001 10 पीस भेज दो', '31001 10'], ['भैया 31001 10 पीस चाहिए', '31001 10'], ['mujhe 31001 ke 10 pcs chahiye', '31001 10'], ['bhai 9w bulb ke 100 pc aur batten ke 50 bhej dena', '31001 100', '31003 50'], ['31001 10 pcs jaldi', '31001 10'],
  ['कल भेजना'], ['namaste ji\n31001 10', '31001 10'], ['31003 2\nकल भेजना', '31003 2'],
]);

group('one more number after the count', [
  ['31001 10 55', '31001 10 check also wrote 55'], ['31001 | 10 | 55', '31001 10 check also wrote 55'], ['31001 10 55 550', '31001 10 check also wrote 550'], ['31001 10 pcs net 55', '31001 10 check rate 55'], ['31001 10 pc 55 wala', '31001 10 check also wrote 55'],
  ['31001 10 pcs for 550', '31001 10 check also wrote 550'], ['31001 10 pcs, total 550', '31001 10 check also wrote 550'], ['31001 10pcs/55', '31001 10 check also wrote 55'], ['31001 10 pcs 55/pc', '31001 10 check rate 55'], ['31001 10*55', '31001 10 check also wrote 55'],
  ['wire 1.5 sqmm blue 5 coil 1500', '41002 5 check 1500'], ['31001 1 box of 100', '31001 1 check also wrote 100'], ['31001 10 pcs (5)', '31001 10 check also wrote 5'], ['bulb (9) 10', '31001 10'], ['LED bulb 9w (10)', '31001 10'], ['wall fan 2 terah sau wala', '32003 2 check 1300'],
  ['31001 10 ya 20', '31001 10 check 10 ya 20'], ['31001 pachpan rupaye 10 pcs', '31001 10 check rate 55'], ['31001 10 pcs 2 free', '31001 10 check 2 free'], ['31001 10 with 1 foc', '31001 10 check 1 free'],
  ['wall fan 2 pcs 5 batten', '32003 2', '31003 5'], ['31001 5 pcs 31003 10', '31001 5', '31003 10'], ['4 junction box', '43003 4 check size'], ['10 pcs, bulb 9w', '31001 10'], ['41002 5 coil 90 mtr', '41002 5'],
  ['31001 (-10)', '31001 10 check minus'], ['31001 5 r/t', '? - check r/t'], ['wire 1.5 r 5', '* 5 check'],
]);
group('each item keeps its own rate', [
  ['bulb 9w 100 pcs rate 55 batten 20w 50 pcs rate 170', '31001 100 check rate 55', '31003 50 check rate 170'], ['31001 10 @55 31003 5 @170', '31001 10 check rate 55', '31003 5 check rate 170'],
  ['bulb 9w 10 discount 5% batten 5', '31001 10 check 5%', '31003 5'], ['31001 rate 55 10 pcs', '31001 10 check rate 55'],
]);
group('dates, times, totals and copied chats', [
  ['Date 28-12-2026\n31001 10 pcs', '31001 10'], ['order dated 28/12\n31001 10', '31001 10'], ['28/12/26 31001 10 pcs', '31001 10'], ['31001 10 pcs by 5 pm', '31001 10'], ['31001 10 pcs 2 din me', '31001 10'], ['31001 10\nTotal 10 pcs', '31001 10'], ['31001 10\ngrand total 550', '31001 10'],
  ['[28/12, 10:15 AM] Ramesh: 31001 10 pcs', '31001 10'], ['28/12/2026, 10:15 - +91 98765 43210: 31001 10 pcs\n28/12/2026, 10:16 - +91 98765 43210: 31003 5', '31001 10', '31003 5'],
  ['S.No 1 31001 10', '31001 10'], ['#1 31001 10', '31001 10'], ['i) 31001 10\nii) 31003 5', '31001 10', '31003 5'], ['item code: 31001 10', '31001 10'], ['31001 {10}', '31001 10'], ['31001_10', '31001 10'],
]);
group('more number words', [
  ['31001 two hundred and fifty pcs', '31001 250'], ['31001 1 sau 50 pcs', '31001 150'], ['31001 1 hazar 200 pcs', '31001 1200'], ['31001 unchas pcs', '31001 49'], ['31001 sath pcs', '31001 60 check 60 or 7'], ['31001 saat pcs', '31001 7'], ['31001 इक्यावन पीस', '31001 51'],
  ['wall fan do', '32003 2 check did he mean 2'], ['wall fan 2 do', '32003 2'], ['wall fan bhej do', '32003 - check'], ['31001 do sau 16', '31001 200 check also wrote 16'],
]);
group('sq mm', [['wire 1.5 sq mm 5', '41002 5'], ['wire 1.5 sq.mm 5 coil', '41002 5'], ['wire 1.5 sq 5', '41002 5'], ['wire 1.5 sqmm*5', '41002 5']]);
group('another trade', [
  ['cpvc pipe 1/2 inch 10', 'CPVC_Pipe_1/2_Inch_3_Mtr 10'], ['1/2 inch elbow 50', 'CPVC_Elbow_1/2_Inch 50'], ['elbow 3/4 50 pcs, 1/2 100 pcs', 'CPVC_Elbow_3/4_Inch 50', 'CPVC_Elbow_1/2_Inch 100'], ['cpvc elbow 10', '? 10 check'],
  ['OP-1HP 2', 'OP-1HP_Orchid_Monoblock_Pump_1_HP 2'], ['0.5 hp monoblock 1', 'OP-05HP_Orchid_Monoblock_Pump_0.5_HP 1'], ['pump 2', '? 2 check'], ['bib cock 6', 'Bib_Cock_Brass_15mm 6'], ['angle valve 12 pcs rate 180', 'Angle_Valve 12 check rate 180'],
  ['seat cover 2', '? 2 check'], ['seat cover ivory 2', 'WC_Seat_Cover_Ivory 2'], ['teflon tape 12', 'Teflon_Tape_12mm 12 check size'], ['solvent 250 ml 10 pcs', 'Solvent_Cement_250_ml 10'], ['chawal 25 kg 4', 'Basmati_Chawal_25_Kg 4'], ['chawal 25kg 4 bag', 'Basmati_Chawal_25_Kg 4'],
  ['chawal 100 kg', '? 100 check'], ['नीम साबुन 100g 24', 'नीम_साबुन_100g 24'], ['साबुन 75g दो दर्जन', 'नीम_साबुन_75g 24'], ['notebook 200', 'Notebook_200_Pages 200 check size'], ['notebook 200 pages 50', 'Notebook_200_Pages 50'], ['a4 paper 75 gsm 5', 'A4_Paper_75_GSM 5'],
  ['skf 6204 10 pcs 6205 5 pcs', 'SKF_6204_Bearing 10', 'SKF_6205_Bearing 5'], ['m8 500 m10 200', 'M8_Nut 500', 'M10_Nut 200'], ['nut 500', '? 500 check'],
], GENERAL);

let failed = 0; let lines = 0;
for (const [name, BOOKS, text, ...want] of T) {
  const codeOf = (l) => (!l.product ? '?' : BOOKS === ELECTRICAL ? extractProductCode(l.product) : l.product.replace(/\s/g, '_'));
  const r = readers.get(BOOKS)(text);
  const got = r.lines;
  lines += 1;
  const wrong = [];
  if (got.length !== want.length) wrong.push(`${want.length} items expected, ${got.length} read`);
  want.forEach((w, i) => {
    const l = got[i]; if (!l) return;
    const [, code, qty, check, tells] = /^(\S+) (\S+)(?: (check))?(?: (.+))?$/.exec(w);
    if (code !== '*' && codeOf(l) !== code) wrong.push(`${code} expected, ${l.product || 'no product'}`);
    const none = l.flags.some((f) => /^How many/.test(f)) || (l.qty === 1 && l.flags.some((f) => /may not be a new order/.test(f)));
    if (qty === '-' ? !none : none || l.qty !== Number(qty)) wrong.push(`quantity ${qty} expected, ${none ? 'none' : l.qty}`);
    if (l.sure !== !check) wrong.push(check ? 'must be marked to check' : 'must be sure');
    if (tells && !l.flags.join(' ').includes(tells)) wrong.push(`must say "${tells}"`);
    const book = BOOKS.find((b) => b.name === l.product);
    if (book && l.rate && l.rate !== book.rate) wrong.push(`rate ${book.rate} expected, ${l.rate}`);
    if (!l.product && l.rate) wrong.push('no product, no rate');
  });
  if (wrong.length) { failed += 1; console.error(`FAIL [${name}] ${JSON.stringify(text)}: ${wrong.join('; ')}\n       ${got.map((l) => `${l.product || '?'} x${l.qty}${l.flags.length ? ` {${l.flags.join(' | ')}}` : ''}`).join('\n       ')}`); }
}
console.log(failed ? `\n${failed} of ${lines} FAILED` : `\nall ${lines} order texts read as they should be`);
process.exit(failed ? 1 : 0);
