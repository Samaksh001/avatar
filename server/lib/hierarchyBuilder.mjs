import { round2, normName, isAvatarRootGroup } from './util.mjs';
import { inRange, isSalesOnly, readsSaleLines } from './reports.mjs';
import { ownFirmTest } from './ownParties.mjs';
import { SALES_CLASSES } from './salesValue.mjs';
import { todayNorm } from './ledgerIdentity.mjs';
import { NO_SALESMAN } from './hierarchy.mjs';

const salesSource = (wh, classes) => (readsSaleLines(classes) ? wh.items : wh.vouchers);
const isReturnIn = (classes, fact) => fact.cls === 'CREDIT_NOTE' && classes.includes('SALES') && isSalesOnly(classes);
const factId = (classes, fact) => { const id = fact.voucherId != null ? fact.voucherId : fact.id; return id == null || isReturnIn(classes, fact) ? null : `${fact.firm || ''}::${id}`; };
const signedQty = (classes, fact) => (isReturnIn(classes, fact) || (fact.cls === 'SALES' && fact.qty < 0) ? -1 : 1) * Math.abs(fact.qty || 0);
const skipOwnFor = (classes) => { if (!isSalesOnly(classes)) return () => false; const isOwnFirm = ownFirmTest(); return (fact) => isOwnFirm(fact.party); };
const netSales = (classes) => (isSalesOnly(classes) ? SALES_CLASSES : classes);

function signedMagFor(classes, fact) {
  const netting = classes.includes('SALES') && classes.includes('CREDIT_NOTE');
  return (netting && fact.cls === 'CREDIT_NOTE') ? -fact.mag : fact.mag;
}
function hierOf(wh, type) { return type === 'stockGroup' ? wh.stockHier : wh.ledgerHier; }

function ledgerSetForSubtree(wh, groupName) {
  const hier = wh.ledgerHier;
  const keys = new Set([normName(groupName), ...hier.descendantGroupKeys(groupName)]);
  const out = new Set();
  for (const l of wh.ledgers.values()) if (keys.has(normName(l.directLedgerGroup))) out.add(l.norm);
  return out;
}
function itemGroupKeySetForSubtree(wh, groupName) {
  const hier = wh.stockHier;
  return new Set([normName(groupName), ...hier.descendantGroupKeys(groupName)]);
}

function aggregateSubtree(whs, { type, groupName, classes, range }) {
  let amount = 0, qty = 0;
  const vset = new Set();
  const ownSkip = skipOwnFor(classes);
  for (const wh of whs) {
    if (type === 'stockGroup') {
      const keys = itemGroupKeySetForSubtree(wh, groupName);
      for (const fact of wh.items) {
        if (!classes.includes(fact.cls) || !inRange(fact.date, range)) continue;
        if (!keys.has(normName(fact.directStockGroup)) || ownSkip(fact)) continue;
        amount += signedMagFor(classes, fact); qty += signedQty(classes, fact);
        if (factId(classes, fact) != null) vset.add(factId(classes, fact));
      }
    } else {
      const ledgerSet = ledgerSetForSubtree(wh, groupName);
      if (!ledgerSet.size) continue;
      for (const fact of salesSource(wh, classes)) {
        if (!classes.includes(fact.cls) || !inRange(fact.date, range)) continue;
        if (!ledgerSet.has(normName(fact.party)) || ownSkip(fact)) continue;
        amount += signedMagFor(classes, fact);
        if (factId(classes, fact) != null) vset.add(factId(classes, fact));
      }
    }
  }
  return { amount: round2(amount), qty: round2(qty), voucherCount: vset.size };
}

function buildNode(whs, { type, name, classes, range }) {
  let childrenCount = 0, descendantCount = 0;
  for (const wh of whs) {
    const hier = hierOf(wh, type);
    if (!hier.hasGroup(name)) continue;
    childrenCount = Math.max(childrenCount, hier.childrenCount(name));
    descendantCount = Math.max(descendantCount, hier.descendantCount(name));
  }
  const agg = aggregateSubtree(whs, { type, groupName: name, classes, range });
  return { name, childrenCount, descendantCount, hasChildren: childrenCount > 0, ...agg };
}

function breadcrumbFor(whs, type, groupName) {
  for (const wh of whs) {
    const hier = hierOf(wh, type);
    if (hier.hasGroup(groupName)) return hier.resolve(groupName).path;
  }
  return groupName;
}

export function getHierarchyRoots(whs, { type, classes, range }) {
  const names = new Set();
  for (const wh of whs) for (const d of hierOf(wh, type).asDimension()) names.add(d.rootName);
  const nodes = [...names].map((name) => buildNode(whs, { type, name, classes, range })).sort((a, b) => b.amount - a.amount);
  return { path: '', groupName: null, groups: nodes, leaves: [] };
}

export function getHierarchyChildren(whs, { type, groupName, classes, range }) {
  const childKeys = new Map();
  for (const wh of whs) for (const c of hierOf(wh, type).childGroups(groupName)) if (!childKeys.has(c.key)) childKeys.set(c.key, c.display);
  const groups = [...childKeys.values()].map((name) => buildNode(whs, { type, name, classes, range })).sort((a, b) => b.amount - a.amount);

  const leafAcc = new Map();
  const addLeaf = (name, amount, qty, id) => {
    let r = leafAcc.get(name);
    if (!r) { r = { name, amount: 0, qty: 0, vset: new Set() }; leafAcc.set(name, r); }
    r.amount += amount; r.qty += qty; if (id != null) r.vset.add(id);
  };
  const ownSkip = skipOwnFor(classes);
  for (const wh of whs) {
    if (type === 'stockGroup') {
      for (const fact of wh.items) {
        if (normName(fact.directStockGroup) !== normName(groupName)) continue;
        if (!classes.includes(fact.cls) || !inRange(fact.date, range) || ownSkip(fact)) continue;
        addLeaf(fact.name, signedMagFor(classes, fact), signedQty(classes, fact), factId(classes, fact));
      }
    } else {
      for (const fact of salesSource(wh, classes)) {
        if (!classes.includes(fact.cls) || !inRange(fact.date, range) || ownSkip(fact)) continue;
        const led = wh.ledgers.get(normName(fact.party));
        if (!led || normName(led.directLedgerGroup) !== normName(groupName)) continue;
        addLeaf(fact.party, signedMagFor(classes, fact), 0, factId(classes, fact));
      }
    }
  }
  const leaves = [...leafAcc.values()]
    .map((r) => ({ name: r.name, amount: round2(r.amount), qty: round2(r.qty), voucherCount: r.vset.size }))
    .sort((a, b) => b.amount - a.amount);

  return { groupName, path: breadcrumbFor(whs, type, groupName), groups, leaves };
}


function itemFactsForLedgerSubtree(wh, groupName, classes, range) {
  const ledgerSet = ledgerSetForSubtree(wh, groupName);
  if (!ledgerSet.size) return [];
  const out = [];
  const ownSkip = skipOwnFor(classes);
  for (const fact of wh.items) {
    if (!classes.includes(fact.cls) || !inRange(fact.date, range)) continue;
    if (!ledgerSet.has(normName(fact.party)) || ownSkip(fact)) continue;
    out.push(fact);
  }
  return out;
}
function itemFactsWithoutSalesman(wh, classes, range) {
  const covered = new Set();
  for (const c of wh.ledgerHier.childGroups('Sundry Debtors')) for (const k of ledgerSetForSubtree(wh, c.display)) covered.add(k);
  const out = [];
  const ownSkip = skipOwnFor(classes);
  for (const fact of wh.items) {
    if (!classes.includes(fact.cls) || !inRange(fact.date, range)) continue;
    if (covered.has(normName(fact.party)) || ownSkip(fact)) continue;
    out.push(fact);
  }
  return out;
}
function itemFactsForRetailer(wh, retailerName, classes, range) {
  const rn = todayNorm(wh, retailerName);
  const out = [];
  const ownSkip = skipOwnFor(classes);
  for (const fact of wh.items) {
    if (!classes.includes(fact.cls) || !inRange(fact.date, range)) continue;
    if (normName(fact.party) !== rn || ownSkip(fact)) continue;
    out.push(fact);
  }
  return out;
}
function aggregateItemFacts(facts, classes, topN = 20) {
  let total = 0, avatar = 0, wholesale = 0, qty = 0;
  const retailers = new Set(), vset = new Set(), productAgg = new Map();
  for (const fact of facts) {
    const amt = signedMagFor(classes, fact);
    const isAvatar = isAvatarRootGroup(fact.rootStockGroup);
    const isReturn = isReturnIn(classes, fact);
    total += amt; qty += signedQty(classes, fact);
    if (isAvatar) avatar += amt; else wholesale += amt;
    if (!isReturn) retailers.add(normName(fact.party));
    if (factId(classes, fact) != null) vset.add(factId(classes, fact));
    let p = productAgg.get(fact.name);
    if (!p) { p = { name: fact.name, amount: 0, qty: 0, isAvatar }; productAgg.set(fact.name, p); }
    p.amount += amt; p.qty += signedQty(classes, fact);
  }
  const topProducts = [...productAgg.values()].sort((a, b) => b.amount - a.amount).slice(0, topN)
    .map((p) => ({ name: p.name, amount: round2(p.amount), qty: round2(p.qty), isAvatar: p.isAvatar }));
  return {
    totalSales: round2(total), avatarSales: round2(avatar), wholesaleSales: round2(wholesale),
    avatarPct: total > 0 ? round2((avatar / total) * 100) : 0,
    qty: round2(qty), voucherCount: vset.size, retailerCount: retailers.size, productCount: productAgg.size, topProducts,
  };
}

function buildSalesmanNode(whs, { name, classes, range }) {
  let childrenCount = 0, descendantCount = 0;
  for (const wh of whs) {
    const h = wh.ledgerHier;
    if (!h.hasGroup(name)) continue;
    childrenCount = Math.max(childrenCount, h.childrenCount(name));
    descendantCount = Math.max(descendantCount, h.descendantCount(name));
  }
  let facts = [];
  for (const wh of whs) facts = facts.concat(itemFactsForLedgerSubtree(wh, name, classes, range));
  return { name, childrenCount, descendantCount, hasChildren: childrenCount > 0, ...aggregateItemFacts(facts, classes) };
}

const salesmanBooks = (whs, name) => whs.filter((wh) => wh.ledgerHier.childGroups('Sundry Debtors').some((c) => c.key === normName(name)));

export function getSalesmanDistributionOverview(whs, { classes: asked, range }) {
  const classes = netSales(asked);
  const names = new Map(); 
  for (const wh of whs) for (const c of wh.ledgerHier.childGroups('Sundry Debtors')) if (!names.has(c.key)) names.set(c.key, c.display);
  const salesmen = [...names.values()].map((name) => buildSalesmanNode(salesmanBooks(whs, name), { name, classes, range })).sort((a, b) => b.totalSales - a.totalSales);
  let loose = [];
  for (const wh of whs) loose = loose.concat(itemFactsWithoutSalesman(wh, classes, range));
  if (loose.length) salesmen.push({ name: NO_SALESMAN, noSalesman: true, childrenCount: 0, descendantCount: 0, hasChildren: false, ...aggregateItemFacts(loose, classes) });
  const totals = salesmen.reduce((a, s) => ({ totalSales: a.totalSales + s.totalSales, avatarSales: a.avatarSales + s.avatarSales, wholesaleSales: a.wholesaleSales + s.wholesaleSales, retailerCount: a.retailerCount + s.retailerCount }), { totalSales: 0, avatarSales: 0, wholesaleSales: 0, retailerCount: 0 });
  return {
    salesmen,
    totals: {
      totalSales: round2(totals.totalSales), avatarSales: round2(totals.avatarSales), wholesaleSales: round2(totals.wholesaleSales),
      avatarPct: totals.totalSales > 0 ? round2((totals.avatarSales / totals.totalSales) * 100) : 0, retailerCount: totals.retailerCount,
    },
  };
}

export function getSalesmanDistributionNode(allWhs, { groupName, salesman, classes: asked, range }) {
  const classes = netSales(asked);
  const own = salesmanBooks(allWhs, salesman || groupName);
  const whs = own.length ? own : allWhs;
  const childKeys = new Map();
  for (const wh of whs) for (const c of wh.ledgerHier.childGroups(groupName)) if (!childKeys.has(c.key)) childKeys.set(c.key, c.display);
  const routes = [...childKeys.values()].map((name) => buildSalesmanNode(whs, { name, classes, range })).sort((a, b) => b.totalSales - a.totalSales);

  const leafNames = new Set();
  for (const wh of whs) for (const l of wh.ledgers.values()) if (normName(l.directLedgerGroup) === normName(groupName)) leafNames.add(l.name);
  const retailers = [...leafNames].map((name) => {
    let facts = [];
    for (const wh of whs) facts = facts.concat(itemFactsForRetailer(wh, name, classes, range));
    const m = aggregateItemFacts(facts, classes, 15);
    return { name, ...m };
  }).filter((r) => r.totalSales !== 0 || r.qty !== 0).sort((a, b) => b.totalSales - a.totalSales);

  const node = buildSalesmanNode(whs, { name: groupName, classes, range });
  return { groupName, path: breadcrumbFor(whs, 'ledgerGroup', groupName), node, routes, retailers };
}
