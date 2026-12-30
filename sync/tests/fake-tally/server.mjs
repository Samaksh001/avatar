// A stand-in for Tally: answers the requests Avatar Sync really makes, from
// made-up books, and accepts sales orders. For trying things out and for tests.
//   node tests/fake-tally/server.mjs [port]        (default 5601)
// Look inside with GET /totals (what the books add up to), /orders (every order
// it was sent, as received) and /log (every request, in order).
import http from 'node:http';
import { XMLParser } from 'fast-xml-parser';
import { makeBooks } from './books.mjs';

const companies = makeBooks();
const orders = [];
const log = [];
let busy = 0;
let mostAtOnce = 0;

const esc = (value) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\u0004/g, '&#4;');
const unesc = (value) => value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const tags = (record) => Object.entries(record).map(([tag, value]) => (Array.isArray(value) ? value.map((each) => `<${tag}>${tags(each)}</${tag}>`).join('') : `<${tag}>${esc(value)}</${tag}>`)).join('');
const collection = (body) => `<ENVELOPE><HEADER><VERSION>1</VERSION><STATUS>1</STATUS></HEADER><BODY><DESC></DESC><DATA><COLLECTION>${body}</COLLECTION></DATA></BODY></ENVELOPE>`;
const object = (tag, name, record) => `<${tag} NAME="${esc(name)}" RESERVEDNAME="">${tags(record)}<LANGUAGENAME.LIST><NAME.LIST TYPE="String"><NAME>${esc(name)}</NAME></NAME.LIST></LANGUAGENAME.LIST></${tag}>`;
const quantity = (n) => ` ${n} Nos`;
const amount = (n) => n.toFixed(2);
const today = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
const longDay = (ymd) => `${Number(ymd.slice(6))}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(ymd.slice(4, 6)) - 1]}-${ymd.slice(0, 4)}`;

function voucherXml(voucher) {
  return `<VOUCHER REMOTEID="${esc(voucher.guid)}" VCHTYPE="${esc(voucher.type)}" ACTION="Create">${tags({
    DATE: voucher.date, EFFECTIVEDATE: voucher.date, GUID: voucher.guid, NARRATION: voucher.narration, VOUCHERTYPENAME: voucher.type, VOUCHERNUMBER: voucher.number,
    REFERENCE: voucher.reference, PARTYLEDGERNAME: voucher.party, PARTYNAME: voucher.party, BASICBUYERNAME: voucher.party, ISDELETED: 'No', ISCANCELLED: 'No', ISOPTIONAL: voucher.optional ? 'Yes' : 'No',
    ISINVOICE: voucher.lines.length ? 'Yes' : 'No', ALTERID: ` ${voucher.alterId}`, MASTERID: ` ${voucher.id}`, VOUCHERKEY: ` ${voucher.id}000`, AMOUNT: amount(voucher.entries[0]?.amount || 0),
    'ALLINVENTORYENTRIES.LIST': voucher.lines.map((line) => ({
      STOCKITEMNAME: line.item, ISDEEMEDPOSITIVE: line.amount < 0 ? 'Yes' : 'No', RATE: `${amount(line.rate)}/Nos`, AMOUNT: amount(line.amount), ACTUALQTY: quantity(line.qty), BILLEDQTY: quantity(line.qty),
      'BATCHALLOCATIONS.LIST': [{ GODOWNNAME: voucher.godown, BATCHNAME: 'Primary Batch', AMOUNT: amount(line.amount), ACTUALQTY: quantity(line.qty), BILLEDQTY: quantity(line.qty) }],
      'ACCOUNTINGALLOCATIONS.LIST': [{ LEDGERNAME: voucher.account, ISDEEMEDPOSITIVE: line.amount < 0 ? 'Yes' : 'No', AMOUNT: amount(line.amount) }],
    })),
    'ALLLEDGERENTRIES.LIST': voucher.entries.map((entry) => ({
      LEDGERNAME: entry.ledger, ISDEEMEDPOSITIVE: entry.amount < 0 ? 'Yes' : 'No', ISPARTYLEDGER: entry.ledger === voucher.party ? 'Yes' : 'No', AMOUNT: amount(entry.amount),
      ...(entry.bill ? { 'BILLALLOCATIONS.LIST': [{ NAME: entry.bill.name, BILLTYPE: entry.bill.type, AMOUNT: amount(entry.amount) }] } : {}),
    })),
  })}</VOUCHER>`;
}

function answerExport(xml, company) {
  const from = xml.match(/<SVFROMDATE[^>]*>(\d{8})/)?.[1] || '00000000';
  const to = xml.match(/<SVTODATE[^>]*>(\d{8})/)?.[1] || '99999999';
  if (/<ID>List of Companies<\/ID>/.test(xml)) return collection(companies.map((c) => object('COMPANY', c.name, { NAME: c.name })).join(''));
  if (/<ID>Trial Balance<\/ID>/.test(xml)) {
    const roots = new Map(company.masters.group.filter((g) => g.PARENT.includes('Primary')).map((g) => [g.name, 0]));
    for (const ledger of company.ledgers) { const root = company.rootOf(ledger.parent); roots.set(root, roots.get(root) + company.balance(ledger, to)); }
    return `<ENVELOPE>${[...roots].map(([name, total]) => `<DSPACCNAME><DSPDISPNAME>${esc(name)}</DSPDISPNAME></DSPACCNAME><DSPACCINFO><DSPCLDRAMT><DSPCLDRAMTA>${total < 0 ? amount(total) : ''}</DSPCLDRAMTA></DSPCLDRAMT><DSPCLCRAMT><DSPCLCRAMTA>${total > 0 ? amount(total) : ''}</DSPCLCRAMTA></DSPCLCRAMT></DSPACCINFO>`).join('')}</ENVELOPE>`;
  }
  const type = (xml.match(/<COLLECTION [\s\S]*?<TYPE>([^<]+)<\/TYPE>/)?.[1] || '').toLowerCase().replace(/\s/g, '');
  if (type === 'company') {
    const wanted = /##SVCURRENTCOMPANY/.test(xml) ? [company || companies[0]] : companies;
    return collection(wanted.map((c) => object('COMPANY', c.name, {
      NAME: c.name, GUID: `${c.tag}-company`, BOOKSFROM: longDay(c.booksFrom), STARTINGFROM: c.yearStart, ENDINGAT: today(), ALTVCHID: ` ${c.voucherNo}`, ALTMSTID: ` ${c.masterNo}`,
    })).join(''));
  }
  if (!company) return '<ENVELOPE><BODY><DATA><LINEERROR>No company is chosen</LINEERROR></DATA></BODY></ENVELOPE>';
  const range = xml.match(/\$ALTERID &gt;= (\d+) &amp; \$ALTERID &lt;= (\d+)/i);
  const inRange = (record) => !range || (record.alterId >= Number(range[1]) && record.alterId <= Number(range[2]));
  if (type === 'voucher') {
    const only = xml.match(/\$VOUCHERTYPENAME = (?:"|&quot;)([\s\S]*?)(?:"|&quot;)/i);
    const chosen = company.vouchers.filter((v) => v.date >= from && v.date <= to && inRange(v) && (!only || v.type === unesc(only[1])));
    if (/<FETCH>ALTERID<\/FETCH>/.test(xml)) return collection(chosen.map((v) => `<VOUCHER REMOTEID="${esc(v.guid)}" VCHTYPE="${esc(v.type)}"><ALTERID TYPE="Number"> ${v.alterId}</ALTERID></VOUCHER>`).join(''));
    return collection(chosen.map(voucherXml).join(''));
  }
  if (type === 'ledger') {
    return collection(company.ledgers.filter(inRange).map((l) => object('LEDGER', l.name, {
      GUID: l.guid, PARENT: l.parent, ALTERID: ` ${l.alterId}`, MASTERID: ` ${l.id}`, ISDELETED: 'No', ISBILLWISEON: 'Yes',
      OPENINGBALANCE: amount(from === '00000000' ? l.opening : company.balance(l, from, false)), CLOSINGBALANCE: amount(company.balance(l, to)),
    })).join(''));
  }
  if (type === 'stockitem') {
    return collection(company.items.filter(inRange).map((item) => {
      const closing = company.stock(item, to);
      return object('STOCKITEM', item.name, {
        GUID: item.guid, PARENT: 'Goods', BASEUNITS: 'Nos', ALTERID: ` ${item.alterId}`, MASTERID: ` ${item.id}`, ISDELETED: 'No', GSTAPPLICABLE: 'Applicable',
        OPENINGBALANCE: quantity(item.opening), OPENINGRATE: `${amount(item.cost)}/Nos`, OPENINGVALUE: amount(-item.opening * item.cost), CLOSINGBALANCE: quantity(closing), CLOSINGVALUE: amount(-closing * item.cost), RATE: `${amount(item.cost)}/Nos`,
      });
    }).join(''));
  }
  if (type === 'batch') {
    const item = company.items.find((each) => each.name === unesc(xml.match(/<CHILDOF>"([\s\S]*?)"<\/CHILDOF>/)?.[1] || ''));
    if (!item) return collection('');
    return collection(company.masters.godown.map((g) => `<BATCH NAME="Primary Batch"><GODOWNNAME TYPE="String">${g.name}</GODOWNNAME><BATCHNAME TYPE="String">Primary Batch</BATCHNAME><CLOSINGBALANCE TYPE="Quantity">${quantity(company.stock(item, '99999999', g.name))}</CLOSINGBALANCE></BATCH>`).join(''));
  }
  const tag = type.toUpperCase();
  return collection((company.masters[type] || []).map(({ name, guid, id, alterId, ...rest }) => object(tag, name, { GUID: guid, ALTERID: ` ${alterId}`, MASTERID: ` ${id}`, ...rest })).join(''));
}

function answerImport(xml) {
  const parsed = new XMLParser({ ignoreAttributes: false, parseTagValue: false }).parse(xml);
  const find = (node, key) => { if (!node || typeof node !== 'object') return undefined; if (key in node) return node[key]; for (const child of Object.values(node)) { const found = find(child, key); if (found !== undefined) return found; } return undefined; };
  const voucher = find(parsed, 'VOUCHER');
  const list = (value) => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
  const company = companies.find((c) => c.name === find(parsed, 'SVCURRENTCOMPANY'));
  const wrong = !company ? 'Could not find the company' : !voucher ? 'No voucher in the message'
    : [...list(voucher['ALLINVENTORYENTRIES.LIST']).map((line) => (company.items.some((i) => i.name === line.STOCKITEMNAME) ? '' : `Stock Item '${line.STOCKITEMNAME}' does not exist!`)),
      ...list(voucher['ALLLEDGERENTRIES.LIST'] ?? voucher['LEDGERENTRIES.LIST']).map((line) => (company.ledgers.some((l) => l.name === line.LEDGERNAME) ? '' : `Ledger '${line.LEDGERNAME}' does not exist!`)),
      company.masters.vouchertype.some((t) => t.name === voucher.VOUCHERTYPENAME) ? '' : `Voucher Type '${voucher.VOUCHERTYPENAME}' does not exist!`].find(Boolean);
  orders.push({ at: new Date().toISOString(), company: company?.name, accepted: !wrong, error: wrong || '', xml });
  if (wrong) return `<RESPONSE><LINEERROR>${esc(wrong)}</LINEERROR><CREATED>0</CREATED><ALTERED>0</ALTERED><ERRORS>1</ERRORS></RESPONSE>`;
  const guid = voucher['@_REMOTEID'];
  // Like Tally: the same REMOTEID again changes the voucher, it does not add one.
  const known = company.vouchers.find((v) => v.guid === guid);
  const lines = list(voucher['ALLINVENTORYENTRIES.LIST']).map((line) => ({ item: line.STOCKITEMNAME, qty: parseFloat(line.ACTUALQTY), rate: parseFloat(line.RATE), amount: parseFloat(line.AMOUNT) }));
  if (known) { company.voucherNo += 1; Object.assign(known, { lines, alterId: company.voucherNo }); return `<RESPONSE><CREATED>0</CREATED><ALTERED>1</ALTERED><LASTVCHID>${known.id}</LASTVCHID><ERRORS>0</ERRORS></RESPONSE>`; }
  const saved = company.add({
    guid, type: voucher.VOUCHERTYPENAME, number: String(voucher.VOUCHERNUMBER || `So/${company.voucherNo + 1}`), date: String(voucher.DATE), party: voucher.PARTYLEDGERNAME, narration: voucher.NARRATION || '', reference: String(voucher.REFERENCE || ''),
    optional: voucher.ISOPTIONAL === 'Yes', lines, account: list(voucher['ALLINVENTORYENTRIES.LIST'])[0]?.['ACCOUNTINGALLOCATIONS.LIST']?.LEDGERNAME,
    entries: list(voucher['ALLLEDGERENTRIES.LIST'] ?? voucher['LEDGERENTRIES.LIST']).map((line) => ({ ledger: line.LEDGERNAME, amount: parseFloat(line.AMOUNT) })),
  });
  return `<RESPONSE><CREATED>1</CREATED><ALTERED>0</ALTERED><DELETED>0</DELETED><LASTVCHID>${saved.id}</LASTVCHID><LASTMID>0</LASTMID><COMBINED>0</COMBINED><IGNORED>0</IGNORED><ERRORS>0</ERRORS><CANCELLED>0</CANCELLED></RESPONSE>`;
}

const server = http.createServer((req, res) => {
  const show = { '/totals': () => companies.map((c) => c.totals()), '/orders': () => orders, '/log': () => ({ mostAtOnce, requests: log }) }[req.url];
  if (req.method === 'GET' && show) return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(show(), null, 2));
  if (req.method === 'GET') return res.writeHead(200, { 'Content-Type': 'text/xml' }).end('<RESPONSE>TallyPrime Server is Running</RESPONSE>');
  mostAtOnce = Math.max(mostAtOnce, ++busy);
  const parts = [];
  req.on('data', (part) => parts.push(part));
  req.on('end', () => {
    const xml = Buffer.concat(parts).toString('utf8');
    const wanted = unesc(xml.match(/<SVCURRENTCOMPANY>([^<]*)<\/SVCURRENTCOMPANY>/i)?.[1] || '');
    const company = companies.find((c) => c.name.toLowerCase() === wanted.toLowerCase());
    const isImport = /<TALLYREQUEST>\s*Import/i.test(xml);
    log.push({ at: new Date().toISOString(), import: isImport, company: wanted, ask: (xml.match(/<ID>([^<]*)<\/ID>/)?.[1] || '').replace(/_[a-z0-9]+$/, '') });
    let answer;
    try {
      answer = isImport ? answerImport(xml) : wanted && !company ? `<ENVELOPE><BODY><DATA><LINEERROR>Could not set 'SVCurrentCompany' to '${esc(wanted)}'</LINEERROR></DATA></BODY></ENVELOPE>` : answerExport(xml, company);
    } catch (error) {
      console.error(error);
      answer = `<ENVELOPE><BODY><DATA><LINEERROR>${esc(error.message)}</LINEERROR></DATA></BODY></ENVELOPE>`;
    }
    setTimeout(() => { busy -= 1; res.writeHead(200, { 'Content-Type': 'text/xml;charset=utf-8' }).end(answer); }, 5);
  });
});
const port = Number(process.argv[2]) || 5601;
server.listen(port, '127.0.0.1', () => console.log(`Fake Tally is at 127.0.0.1:${port}`));
