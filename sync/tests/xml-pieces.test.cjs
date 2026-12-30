// Reading a long Tally list in pieces must give exactly what one parse gives.
const test = require("node:test");
const assert = require("node:assert/strict");
const { XMLParser } = require("fast-xml-parser");
const { parseInPieces, parseXmlSync, sanitizeXml } = require("../dist/main/tally/xmlParseCore.js");

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", textNodeName: "#text", trimValues: true, parseTagValue: false });
const doc = (records, attrs = ' ISMSTDEP="Yes"') => `<ENVELOPE>\r\n<HEADER><STATUS>1</STATUS></HEADER><BODY><DESC><CMPINFO><STOCKITEM>0</STOCKITEM></CMPINFO></DESC><DATA><COLLECTION${attrs}>${records}\r\n</COLLECTION></DATA></BODY></ENVELOPE>`;
const item = (i) => `\r\n <STOCKITEM NAME="Item &amp; ${i}" RESERVEDNAME=""><PARENT TYPE="String">Fans</PARENT><RATE/><LANGUAGENAME.LIST><NAME.LIST TYPE="String"><NAME>Item ${i}</NAME>${i % 3 ? "" : "<NAME>Other</NAME>"}</NAME.LIST></LANGUAGENAME.LIST></STOCKITEM>`;
const same = (xml, size) => {
  const got = parseInPieces(xml, size);
  assert.notEqual(got, undefined, "was read in pieces");
  assert.deepStrictEqual(got, parser.parse(xml));
};

test("same result for one kind of record, at any piece size", () => {
  const xml = doc(Array.from({ length: 60 }, (_, i) => item(i)).join(""));
  for (const size of [1, 300, 1500, 5000]) same(xml, size);
});
test("same result for mixed records, empty records and records inside records", () => {
  const mixed = Array.from({ length: 40 }, (_, i) => item(i) + (i % 5 ? "" : `<GROUP NAME="${i}"/>`) + (i === 7 ? "<LEDGER>only one</LEDGER>" : "") + `<VOUCHER><VOUCHER>in ${i}</VOUCHER><VOUCHER/></VOUCHER>`).join("");
  for (const size of [1, 200, 2000]) same(doc(mixed, ""), size);
});
test("unusual documents are left to the ordinary parse", () => {
  const many = Array.from({ length: 30 }, (_, i) => item(i)).join("");
  assert.equal(parseInPieces(doc(many + "<!-- <STOCKITEM> -->"), 100), undefined);
  assert.equal(parseInPieces(doc(many + "loose words"), 100), undefined);
  assert.equal(parseInPieces("<A>" + many + "</A>", 100), undefined);
  assert.equal(parseInPieces(doc(""), 1), undefined);
  assert.equal(parseInPieces(doc(many) + "", 1e6), undefined);
});
test("ten thousand big records are quick, and broken XML is still refused", () => {
  const xml = doc(Array.from({ length: 10000 }, (_, i) => item(i).replace("<RATE/>", `<RATE/>${"<A.LIST TYPE=\"String\"><B>1</B></A.LIST>".repeat(30)}`)).join(""));
  const from = Date.now();
  const got = parseXmlSync(xml);
  assert.equal(got.ENVELOPE.BODY.DATA.COLLECTION.STOCKITEM.length, 10000);
  assert.ok(Date.now() - from < 20000, `took ${Date.now() - from} ms`);
  assert.throws(() => parseXmlSync(xml.replace("</STOCKITEM>", "")), /Invalid Tally XML/);
  assert.equal(sanitizeXml("a & b"), "a &amp; b");
});
