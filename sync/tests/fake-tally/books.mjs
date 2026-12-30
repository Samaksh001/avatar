// Made-up books of two companies, held in memory the way Tally holds them:
// every record has a GUID and a change number, a debit is a minus amount.
const YEAR = (() => { const now = new Date(); return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1; })();
const day = (monthDay) => `${YEAR}${monthDay}`;
const round = (n) => Math.round(n * 100) / 100;

const GROUPS = [
  ['Sundry Debtors', 'Current Assets'], ['Sundry Creditors', 'Current Liabilities'], ['Current Assets', ''], ['Current Liabilities', ''],
  ['Cash-in-Hand', 'Current Assets'], ['Bank Accounts', 'Current Assets'], ['Stock-in-Hand', 'Current Assets'], ['Duties & Taxes', 'Current Liabilities'],
  ['Sales Accounts', ''], ['Purchase Accounts', ''], ['Indirect Expenses', ''], ['Capital Account', ''], ['North Shops', 'Sundry Debtors'],
];
const TYPES = [['Sales', 'Sales'], ['Purchase', 'Purchase'], ['Receipt', 'Receipt'], ['Payment', 'Payment'], ['Journal', 'Journal'], ['Credit Note', 'Credit Note'], ['Sales Order', 'Sales Order'], ['Purchase Order', 'Purchase Order'], ['Delivery Note', 'Delivery Note']];

export class Company {
  constructor({ name, tag, salesLedger, shops, supplier, items, booksFrom }) {
    Object.assign(this, { name, tag, salesLedger, booksFrom, yearStart: `${booksFrom.slice(0, 4)}0401` });
    this.masterNo = 0;
    this.voucherNo = 0;
    this.vouchers = [];
    const master = (type, record) => ({ ...record, guid: `${tag}-${type}-${++this.masterNo}`, id: this.masterNo, alterId: this.masterNo });
    this.masters = {
      group: GROUPS.map(([group, parent]) => master('group', { name: group, PARENT: parent || '\u0004 Primary', PRIMARYGROUP: '', RESERVEDNAME: group === 'North Shops' ? '' : group })),
      stockgroup: [master('stockgroup', { name: 'Goods', PARENT: '\u0004 Primary' })],
      stockcategory: [],
      unit: [master('unit', { name: 'Nos', FORMALNAME: 'Numbers' })],
      godown: ['Main Location', 'Shop'].map((godown) => master('godown', { name: godown, PARENT: '\u0004 Primary' })),
      vouchertype: TYPES.map(([type, parent]) => master('vouchertype', { name: type, PARENT: parent, NUMBERINGMETHOD: 'Manual' })),
      pricelevel: [], costcategory: [], costcentre: [], budget: [],
      currency: [master('currency', { name: '₹', MAILINGNAME: 'INR' })],
    };
    this.ledgers = [
      ...shops.map(([shop, group, opening]) => ({ name: shop, parent: group, opening: -opening })),
      { name: supplier, parent: 'Sundry Creditors', opening: 5000 },
      { name: salesLedger, parent: 'Sales Accounts', opening: 0 },
      { name: 'Sales Returns', parent: 'Sales Accounts', opening: 0 },
      { name: 'Purchase GST', parent: 'Purchase Accounts', opening: 0 },
      { name: 'CGST', parent: 'Duties & Taxes', opening: 0 }, { name: 'SGST', parent: 'Duties & Taxes', opening: 0 },
      { name: 'Cash', parent: 'Cash-in-Hand', opening: -20000 }, { name: 'City Bank', parent: 'Bank Accounts', opening: -50000 },
      { name: 'Shop Rent', parent: 'Indirect Expenses', opening: 0 },
    ].map((ledger) => master('ledger', ledger));
    const others = this.ledgers.reduce((sum, ledger) => sum + ledger.opening, 0);
    this.ledgers.push(master('ledger', { name: 'Owner Capital', parent: 'Capital Account', opening: round(-others) }));
    this.items = items.map(([item, opening, cost]) => master('item', { name: item, opening, cost }));
  }

  add(voucher) {
    const id = ++this.voucherNo;
    const saved = { godown: 'Main Location', lines: [], entries: [], narration: '', reference: '', optional: false, ...voucher, id, alterId: id, guid: voucher.guid || `${this.tag}-voucher-${id}` };
    this.vouchers.push(saved);
    return saved;
  }

  // side: 1 for goods going out (sales), -1 for goods coming in.
  invoice(type, number, monthDay, party, lines, ledger, side, extra = {}) {
    const goods = lines.map(([item, qty, rate]) => ({ item, qty, rate, amount: round(qty * rate) * side }));
    const net = round(goods.reduce((sum, line) => sum + line.amount, 0));
    const tax = round(net * 0.09);
    const entries = [
      { ledger: party, amount: round(-(net + tax + tax)), bill: { name: number, type: extra.against ? 'Agst Ref' : 'New Ref' } },
      { ledger: 'CGST', amount: tax }, { ledger: 'SGST', amount: tax },
    ];
    if (extra.against) entries[0].bill.name = extra.against;
    return this.add({ type, number, date: day(monthDay), party, lines: goods, account: ledger, entries, ...extra });
  }

  money(type, number, monthDay, party, amount, ledger, against) {
    const side = type === 'Receipt' ? 1 : -1;
    return this.add({
      type, number, date: day(monthDay), party,
      entries: [{ ledger: party, amount: side * amount, ...(against ? { bill: { name: against, type: 'Agst Ref' } } : {}) }, { ledger, amount: -side * amount }],
    });
  }

  counts(voucher) { return !voucher.optional && !/order/i.test(voucher.type); }

  balance(ledger, toDate, includeToDate = true) {
    let total = ledger.opening;
    for (const voucher of this.vouchers) {
      if (!this.counts(voucher) || (includeToDate ? voucher.date > toDate : voucher.date >= toDate)) continue;
      for (const entry of voucher.entries) if (entry.ledger === ledger.name) total += entry.amount;
      if (voucher.account === ledger.name) total += voucher.lines.reduce((sum, line) => sum + line.amount, 0);
    }
    return round(total);
  }

  stock(item, toDate, godown) {
    let total = godown && godown !== 'Main Location' ? 0 : item.opening;
    for (const voucher of this.vouchers) {
      if (!this.counts(voucher) || voucher.date > toDate || (godown && voucher.godown !== godown)) continue;
      for (const line of voucher.lines) if (line.item === item.name) total -= line.qty * Math.sign(line.amount);
    }
    return total;
  }

  rootOf(groupName) {
    const group = this.masters.group.find((each) => each.name === groupName);
    return group.PARENT.includes('Primary') ? group.name : this.rootOf(group.PARENT);
  }

  // What the books add up to, for comparing with Avatar.
  totals(toDate = '99999999') {
    const sum = (type, count) => round(this.vouchers.filter((v) => v.type === type && !v.optional && v.date <= toDate).reduce((total, v) => total + count(v), 0));
    const net = (v) => Math.abs(v.lines.reduce((total, line) => total + line.amount, 0));
    const gross = (v) => Math.abs(v.entries[0].amount);
    const shops = this.ledgers.filter((l) => ['Sundry Debtors', 'North Shops'].includes(l.parent));
    return {
      company: this.name,
      sales: { count: this.vouchers.filter((v) => v.type === 'Sales' && !v.optional).length, net: sum('Sales', net), gross: sum('Sales', gross) },
      returns: { net: sum('Credit Note', net), gross: sum('Credit Note', gross) },
      purchases: { net: sum('Purchase', net), gross: sum('Purchase', gross) },
      receipts: sum('Receipt', gross),
      receivable: round(-shops.reduce((total, l) => total + Math.min(0, this.balance(l, toDate)), 0)),
      shops: Object.fromEntries(shops.map((l) => [l.name, round(-this.balance(l, toDate))])),
      stock: Object.fromEntries(this.items.map((item) => [item.name, this.stock(item, toDate)])),
      optionalOrders: this.vouchers.filter((v) => v.optional).length,
    };
  }
}

export function makeBooks() {
  const alpha = new Company({
    name: 'Alpha Electricals', tag: 'alpha', salesLedger: 'GST Sales', booksFrom: `${YEAR - 1}0401`, supplier: 'Bright Lamps Factory',
    shops: [['Green Traders', 'Sundry Debtors', 10000], ['Hill Electric House', 'North Shops', 0], ['Lake View Stores', 'North Shops', 2500]],
    items: [['LED Bulb 9W', 500, 60], ['Ceiling Fan 48in', 40, 1100], ['Copper Wire 1.5mm', 200, 900]],
  });
  alpha.invoice('Purchase', 'P/1', '0410', 'Bright Lamps Factory', [['LED Bulb 9W', 300, 60], ['Ceiling Fan 48in', 20, 1100]], 'Purchase GST', -1);
  alpha.invoice('Sales', 'S/1', '0415', 'Green Traders', [['LED Bulb 9W', 100, 80], ['Ceiling Fan 48in', 5, 1500]], 'GST Sales', 1, { narration: 'Paid & packed <today>' });
  alpha.money('Receipt', 'R/1', '0502', 'Green Traders', 12000, 'City Bank', 'S/1');
  alpha.invoice('Sales', 'S/2', '0611', 'Hill Electric House', [['Copper Wire 1.5mm', 12, 1200]], 'GST Sales', 1);
  alpha.invoice('Credit Note', 'CN/1', '0620', 'Hill Electric House', [['Copper Wire 1.5mm', 2, 1200]], 'Sales Returns', -1, { against: 'S/2' });
  alpha.money('Payment', 'PY/1', '0705', 'Bright Lamps Factory', 15000, 'City Bank', 'P/1');
  alpha.money('Payment', 'PY/2', '0706', 'Shop Rent', 4000, 'Cash');
  alpha.invoice('Sales', 'S/3', '0801', 'Lake View Stores', [['LED Bulb 9W', 50, 82], ['Copper Wire 1.5mm', 3, 1180]], 'GST Sales', 1, { godown: 'Shop' });
  alpha.money('Receipt', 'R/2', '0820', 'Hill Electric House', 5000, 'Cash', 'S/2');
  alpha.add({ type: 'Sales Order', number: 'So/1', date: day('0901'), party: 'Green Traders', account: 'GST Sales', lines: [{ item: 'Ceiling Fan 48in', qty: 4, rate: 1500, amount: 6000 }], entries: [{ ledger: 'Green Traders', amount: -6000 }] });
  alpha.invoice('Sales', 'S/4', '1005', 'Green Traders', [['LED Bulb 9W', 200, 78]], 'GST Sales', 1);

  const beta = new Company({
    name: 'Beta Pipes', tag: 'beta', salesLedger: 'Pipe Sales', booksFrom: `${YEAR}0401`, supplier: 'River Polymers',
    shops: [['Green Traders', 'Sundry Debtors', 0], ['Stone Bridge Sanitary', 'Sundry Debtors', 7000]],
    items: [['PVC Pipe 1in', 1000, 90], ['Brass Tap', 80, 210]],
  });
  beta.invoice('Sales', 'B/1', '0512', 'Stone Bridge Sanitary', [['PVC Pipe 1in', 150, 110], ['Brass Tap', 10, 260]], 'Pipe Sales', 1);
  beta.money('Receipt', 'BR/1', '0530', 'Stone Bridge Sanitary', 9000, 'City Bank', 'B/1');
  beta.invoice('Purchase', 'BP/1', '0603', 'River Polymers', [['PVC Pipe 1in', 400, 88]], 'Purchase GST', -1);
  return [alpha, beta];
}
