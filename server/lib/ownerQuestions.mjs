/**
 * The everyday questions of an owner about the whole business: sales, purchase, expenses, profit, collection,
 * what customers owe, what we owe suppliers, and cash and bank. English and Hinglish, with a period or without.
 * The figures come from the same functions as the Dashboard, Outstanding and Profit & Loss pages.
 * A question that also names a shop, city, product or salesman is left to the other answers (returns null).
 */
import { periodBooks, resolveWarehouses } from './warehouseRuntime.mjs';
import { todayIndiaYmd } from './promiseRules.mjs';
import { dashboard, computeOutstanding, profitAndLoss } from './reports.mjs';
import { round2 } from './util.mjs';

const inr = (n) => `${n < 0 ? '-' : ''}₹${Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-IN')}`;
const day = (d) => (d ? `${d.slice(6, 8)}-${d.slice(4, 6)}-${d.slice(0, 4)}` : '');
const toDate = (ymd) => new Date(Date.UTC(+ymd.slice(0, 4), +ymd.slice(4, 6) - 1, +ymd.slice(6, 8)));
const toYmd = (d) => d.toISOString().slice(0, 10).replaceAll('-', '');
const addDays = (ymd, n) => toYmd(new Date(toDate(ymd).getTime() + n * 86400000));
const utc = (y, m, d) => toYmd(new Date(Date.UTC(y, m, d)));

const HINDI = [['आज', 'aaj'], ['कल', 'kal'], ['इस', 'is'], ['पिछले', 'pichle'], ['पिछली', 'pichli'], ['महीने', 'mahine'], ['महीना', 'mahina'], ['साल', 'saal'], ['हफ्ते', 'hafte'],
  ['सेल्स', 'sales'], ['सेल', 'sale'], ['बिक्री', 'bikri'], ['खरीद', 'kharid'], ['खर्चा', 'kharcha'], ['खर्च', 'kharch'], ['मुनाफा', 'munafa'], ['मुनाफ़ा', 'munafa'], ['लाभ', 'labh'],
  ['बाकी', 'baaki'], ['बकाया', 'bakaya'], ['उधार', 'udhaar'], ['वसूली', 'vasooli'], ['कैश', 'cash'], ['बैंक', 'bank'], ['सप्लायर', 'supplier'], ['कितनी', 'kitni'], ['कितना', 'kitna'], ['कितने', 'kitne'],
  ['कुल', 'kul'], ['और', 'aur'], ['फायदा', 'munafa'], ['फ़ायदा', 'munafa'], ['की', 'ki'], ['का', 'ka'], ['के', 'ke'], ['को', 'ko'], ['में', 'mein'], ['है', 'hai'], ['हैं', 'hain'], ['थी', 'thi'], ['हुई', 'hui'], ['हुआ', 'hua'], ['हमें', 'hume'], ['हमारी', 'hamari'], ['हमारा', 'hamara'], ['देना', 'dena']];
/** The usual Hindi words of a question in English letters: "इस महीने" is "is mahine". */
export const readHindi = (q) => {
  let s = String(q || '');
  if (/[\u0900-\u097f]/.test(s)) for (const [h, r] of HINDI) s = s.replaceAll(new RegExp(`(?<![\\u0900-\\u097f])${h}(?![\\u0900-\\u097f])`, 'g'), r);
  return s;
};
export const plain = (q) => {
  const s = readHindi(` ${String(q || '').toLowerCase()} `);
  return s.replace(/what's/g, 'what is').replace(/[?.,!:;"'()]/g, ' ').replace(/\s+/g, ' ');
};

const THIS = '(?:this|current|is|iss)';
const LAST = '(?:last|previous|past|pichh?l[eia])';
const MONTH = '(?:months?|mah[ei]n[aei])';
const YEAR = '(?:financial year|fin year|fy|years?|saal|sal)';
const WEEK = '(?:weeks?|haft[ae])';
const mStart = (t, back = 0) => utc(+t.slice(0, 4), +t.slice(4, 6) - 1 - back, 1);
const fyOf = (t) => (+t.slice(4, 6) >= 4 ? +t.slice(0, 4) : +t.slice(0, 4) - 1);
const monday = (t) => addDays(t, -((toDate(t).getUTCDay() + 6) % 7));
const quarter = (t, back) => { const q = Math.floor((+t.slice(4, 6) - 1) / 3) - back; const y = +t.slice(0, 4); return { from: utc(y, q * 3, 1), to: back ? utc(y, q * 3 + 3, 0) : t }; };
const PERIODS = [
  { re: /\b(?:today'?s?|aaj)\b/, name: 'today', mk: (t) => ({ from: t, to: t }), before: 'yesterday' },
  { re: /\b(?:yesterday'?s?|kal)\b/, name: 'yesterday', mk: (t) => ({ from: addDays(t, -1), to: addDays(t, -1) }) },
  { re: new RegExp(`\\b${THIS} ${WEEK}\\b`), name: 'this week', mk: (t) => ({ from: monday(t), to: t }), before: 'last week' },
  { re: new RegExp(`\\b${LAST} ${WEEK}\\b`), name: 'last week', mk: (t) => ({ from: addDays(monday(t), -7), to: addDays(monday(t), -1) }) },
  { re: new RegExp(`\\b${THIS} ${MONTH}\\b`), name: 'this month', mk: (t) => ({ from: mStart(t), to: t }), before: 'last month' },
  { re: new RegExp(`\\b${LAST} ${MONTH}\\b`), name: 'last month', mk: (t) => ({ from: mStart(t, 1), to: addDays(mStart(t), -1) }) },
  { re: new RegExp(`\\b${THIS} quarter\\b`), name: 'this quarter', mk: (t) => quarter(t, 0), before: 'last quarter' },
  { re: new RegExp(`\\b${LAST} quarter\\b`), name: 'last quarter', mk: (t) => quarter(t, 1) },
  { re: new RegExp(`\\b${THIS} ${YEAR}\\b`), name: 'this financial year', mk: (t) => ({ from: `${fyOf(t)}0401`, to: t }), before: 'last financial year' },
  { re: new RegExp(`\\b${LAST} ${YEAR}\\b`), name: 'last financial year', mk: (t) => ({ from: `${fyOf(t) - 1}0401`, to: `${fyOf(t)}0331` }) },
];
/** Today, yesterday, this week or last week in a question, or null. */
export function nearDays(question, today = todayIndiaYmd()) {
  const s = plain(question);
  const p = PERIODS.slice(0, 4).find((x) => x.re.test(s));
  return p ? p.mk(today) : null;
}
const periodNamed = (name, today) => ({ name, ...PERIODS.find((p) => p.name === name).mk(today) });

const COMPARE = /\b(?:compare|compared|comparison|vs|versus|against|than|muqable|tulna)\b/;
/** What was already paid, and taxes, are not what we owe suppliers. */
const NOT_PAYABLES = /\b(?:gst|igst|cgst|sgst|tax(?:es)?|tds|tcs|paid|did (?:we|i) pay|have (?:we|i) paid|diya|diye|di|chuka[ya]\w*)\b/;
const OWED_TO_US = /\bowes? (?:to )?us\b|\bare we owed\b|\bwe are owed\b/;
/** The first one that fits is what the question is about. */
const SUBJECTS = [
  { id: 'payables', re: /\b(?:we|i|hum|humein|hume|hamein|hamen|humko|hamko)\b.*\b(?:owe|(?:dena|deni|chukana) (?:hai|h|hain|baa?ki))\b|\b(?:payables?|creditors?)\b|\b(?:suppliers?|vendors?)\b.*\b(?:owed?|dues?|outstanding|balance|dena|baa?ki|bakaya|pay|payment|pending)\b|\b(?:owed?|dues?|outstanding|balance|dena|baa?ki|bakaya|pay|payment|pending)\b.*\b(?:suppliers?|vendors?)\b/, not: new RegExp(`${OWED_TO_US.source}|${NOT_PAYABLES.source}`) },
  { id: 'profit', re: /\b(?:profits?|munafa|munafe|labh|p&l|p & l|pnl|profit and loss)\b/ },
  { id: 'expenses', re: /\b(?:expenses?|expenditure|kharch[ae]?|kharche)\b/ },
  { id: 'cash_bank', re: /\b(?:cash|bank)\b/, not: /\bcash (?:sales?|discount|customers?|memo|party|parties)\b/ },
  { id: 'purchase', re: /\b(?:purchases?|khareed\w*|kharid\w*)\b/ },
  { id: 'collected', re: /\b(?:collections?|collected|collect|receipts?|vasooli|vasuli|recovery|recovered)\b/ },
  { id: 'receivable', re: /\b(?:outstanding|receivables?|dues?|baa?ki|baaqi|bakaya|udhaa?r|debtors?|owed)\b|\bowes? (?:to )?us\b/ },
  { id: 'sales', re: /\b(?:sales?|sold|sell|bikri|turnover|revenue|billing)\b/ },
];
const FILLER = new Set(('what is was are were am be been our ours my mine the a an total totals net gross how much many did do does done doing we us have has had i me show tell give please pls of for in on at to from by '
  + 'so far till until now date current currently overall all company business firm firms amount value figure figures number rs rupees rupee money kitni kitna kitne hai h hain tha thi the hua hui hue hoga ki ka ke ko se mein me main '
  + 'batao bata bataiye dikhao dikha do dijiye bolo kya abhi tak poora pura poori puri kul humara hamara hamari humari hamare apna apni hum humein hume hamein hamen humko hamko raha rahi ho gaya gayi kiya kiye ki aaya aayi aaye and aur or ya with between '
  + 'made make made earn earned there right today month year week and compare compared comparison vs versus against than muqable tulna get got statement report').split(' '));
const MORE_FILLER = {
  payables: 'owe owed owes supplier suppliers vendor vendors creditor creditors sundry payable payables due dues outstanding balance dena deni chukana baki baaki bakaya pay payment payments pending who whom which most kis kisko kise list party parties paisa paise',
  profit: 'profit profits loss munafa munafe labh p&l p & l pnl percent % margin sale sales bikri',
  expenses: 'expense expenses expenditure kharch kharcha kharche spend spent indirect',
  cash_bank: 'cash bank banks balance balances hand paisa paise account accounts',
  purchase: 'purchase purchases purchased bills maal',
  collected: 'collection collections collected collect receipt receipts vasooli vasuli recovery recovered received payment payments',
  receivable: 'outstanding receivable receivables due dues baki baaki baaqi bakaya udhar udhaar debtors sundry balance owe owes owed customer customers retailer retailers shop shops party parties market payment payments pending paisa paise',
  sales: 'sale sales sold sell bikri turnover revenue billing bills billed selling performance',
};
for (const k of Object.keys(MORE_FILLER)) MORE_FILLER[k] = new Set(MORE_FILLER[k].split(' '));

/** What the question asks for: { id, periods: [{name, from, to}], compare } — or null when it is not one of these. */
export function readOwnerQuestion(question, { today = todayIndiaYmd(), range = null } = {}) {
  let s = plain(question);
  // A follow-up arrives as "new question — earlier question": the new one's dates win.
  const [now, ...earlier] = String(question || '').split(' — ').map(plain);
  if (earlier.length && PERIODS.some((p) => p.re.test(now))) s = `${now} ${PERIODS.reduce((t, p) => t.replace(new RegExp(p.re.source, 'g'), ' '), earlier.join(' '))}`;
  const found = [];
  for (const p of PERIODS) {
    const m = s.match(p.re);
    if (!m) continue;
    found.push({ at: m.index, name: p.name, before: p.before, ...p.mk(today) });
    s = s.replace(new RegExp(p.re.source, 'g'), (w) => ' '.repeat(w.length));
  }
  found.sort((a, b) => a.at - b.at);
  const compare = COMPARE.test(s) || /\b(?:higher|lower|more|less|better) than\b/.test(s);
  let subject = SUBJECTS.find((x) => x.re.test(s) && !(x.not && x.not.test(s)));
  if (!subject && compare && found.length) subject = SUBJECTS.find((x) => x.id === 'sales');
  if (!subject) return null;
  // "total sales in june 2026": the dates were read by the caller, so only take their words out here.
  if (range && !found.length) {
    found.push({ name: `${day(range.from)} to ${day(range.to)}`, from: range.from, to: range.to });
    s = s.replace(/\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b|\b\d{1,4}(?:st|nd|rd|th)?\b|[-/]|\b(?:last|past|pichh?l[ei]|days?|din|months?|quarter|q[1-4]|fy)\b/g, ' ');
  }
  const left = s.split(/\s+/).filter((w) => w && !/^[-–—/&]+$/.test(w) && !FILLER.has(w) && !MORE_FILLER[subject.id].has(w));
  if (left.length && subject.id !== 'payables') return null;
  let periods = found.slice(0, 2).map(({ name, from, to, before }) => ({ name, from, to, before }));
  if (compare && periods.length === 1 && periods[0].before) periods.push(periodNamed(periods[0].before, today));
  if (compare && !periods.length && ['sales', 'purchase', 'expenses', 'profit', 'collected'].includes(subject.id)) periods = [periodNamed('this month', today), periodNamed('last month', today)];
  return { id: subject.id, periods, compare: periods.length === 2, names: left };
}

const said = (p) => (p.from === p.to ? `${p.name} (${day(p.from)})` : /\d{2}-\d{2}-\d{4} to/.test(p.name) ? p.name : `${p.name} (${day(p.from)} to ${day(p.to)})`);
const lastEntry = (whs) => whs.map((wh) => wh.voucherMaxDate || '').sort().at(-1) || '';
const stale = (whs, p) => { const last = lastEntry(whs); return last && last < p.to ? ` The last entry in the books is dated ${day(last)}.` : ''; };

const MONEY = {
  sales: { label: 'Net sales', of: (firm, p) => dashboard(periodBooks(firm), p).kpis.sales, source: 'Dashboard sales (after returns, before GST)', page: 'Dashboard' },
  purchase: { label: 'Total purchase', of: (firm, p) => dashboard(periodBooks(firm), p).kpis.purchase, source: 'Dashboard purchase', page: 'Dashboard' },
  collected: { label: 'Collected', of: (firm, p) => dashboard(periodBooks(firm), p).kpis.receipt, source: 'Dashboard collections (receipts from customers)', page: 'Dashboard' },
  expenses: { label: 'Expenses', of: (firm, p) => ({ amount: pnl(firm, p).expenses }), source: 'Profit & Loss (Indirect Expenses)', page: 'Profit & Loss' },
  profit: { label: 'Net profit', of: (firm, p) => ({ amount: pnl(firm, p).net }), source: 'Profit & Loss', page: 'Profit & Loss' },
};
function pnl(firm, p) {
  const r = profitAndLoss(resolveWarehouses(firm), p);
  const line = (rows, label) => rows.find((x) => x.label === label)?.amount || 0;
  return { companies: r.companies, net: r.netProfit, gross: r.grossProfit, sales: line(r.income, 'Sales Accounts'), cost: line(r.expenses, 'Net Cost of Goods'), expenses: line(r.expenses, 'Indirect Expenses'), incomes: line(r.income, 'Indirect Incomes'), warnings: r.warnings || [] };
}
const fact = (x) => ({ confidence: 'High', noNarrate: true, ...x });

function onePeriod(id, firm, p) {
  const m = MONEY[id];
  const whs = resolveWarehouses(firm);
  if (id === 'profit' || id === 'expenses') {
    const f = pnl(firm, p);
    if (id === 'expenses') {
      return fact({ insight: `Expenses for ${said(p)}: ${inr(f.expenses)}.${stale(whs, p)}`, supportingData: [{ name: 'Indirect expenses', amount: f.expenses }, { name: 'Sales for the same dates', amount: f.sales }],
        suggestedAction: 'Open Profit & Loss to see each expense account.', dataSource: m.source });
    }
    if (f.net === null) {
      return fact({
        insight: `Net profit for ${said(p)}: ${f.companies.map((c) => `${c.firm} ${inr(c.net)}${c.stockKnown ? '' : ' (before the change in stock)'}`).join('; ')}. ${f.warnings.join(' ')}${stale(whs, p)}`,
        supportingData: f.companies.map((c) => ({ company: c.firm, sales: c.sales, 'gross profit': c.gross, 'net profit': c.net, 'stock counted': c.stockKnown ? 'Yes' : 'No' })),
        suggestedAction: 'Open Profit & Loss for the full statement.', confidence: 'Medium', dataSource: m.source,
      });
    }
    return fact({
      insight: `${f.net < 0 ? 'Net loss' : 'Net profit'} for ${said(p)}: ${inr(Math.abs(f.net))}. ${f.gross < 0 ? 'Gross loss' : 'Gross profit'}: ${inr(Math.abs(f.gross))}.${stale(whs, p)}${f.warnings.length ? ` ${f.warnings.join(' ')}` : ''}`,
      supportingData: [{ name: 'Sales', amount: f.sales }, { name: 'Cost of goods', amount: f.cost }, { name: 'Gross profit', amount: f.gross }, { name: 'Other income', amount: f.incomes }, { name: 'Expenses', amount: f.expenses }, { name: 'Net profit', amount: f.net }],
      suggestedAction: 'Open Profit & Loss for the full statement.', confidence: f.warnings.length ? 'Medium' : 'High', dataSource: m.source,
    });
  }
  const v = m.of(firm, p);
  return fact({
    insight: `${m.label} for ${said(p)}: ${inr(v.amount)}${v.count ? ` in ${v.count.toLocaleString('en-IN')} ${id === 'collected' ? 'receipt' : 'bill'}${v.count === 1 ? '' : 's'}` : ''}.${stale(whs, p)}`,
    supportingData: [{ name: m.label, amount: round2(v.amount) }], suggestedAction: `Open ${m.page} and pick the same dates for the full picture.`, dataSource: m.source,
  });
}
const BACK_MONTHS = { 'this month': 1, 'this quarter': 3, 'this financial year': 12 };
/** A month, quarter, year or week that is still running is compared with the same days of the one before it. */
export function sameDaysBefore(now, then) {
  if (then.name !== now.before) return then;
  let to = then.to;
  const back = BACK_MONTHS[now.name];
  if (back) {
    const y = +now.to.slice(0, 4), m = +now.to.slice(4, 6) - 1, d = +now.to.slice(6, 8), monthEnd = (mm) => +utc(y, mm + 1, 0).slice(6, 8);
    to = utc(y, m - back, d === monthEnd(m) ? monthEnd(m - back) : Math.min(d, monthEnd(m - back)));
  } else if (now.name === 'this week') to = addDays(now.to, -7);
  return to < then.to ? { ...then, name: `the same days of ${then.name}`, to } : then;
}
function twoPeriods(id, firm, [a, b]) {
  const m = MONEY[id];
  const [now, whole] = a.from >= b.from ? [a, b] : [b, a];
  const then = sameDaysBefore(now, whole);
  const x = m.of(firm, now).amount; const y = m.of(firm, then).amount;
  if (x === null || y === null) return fact({ insight: `${m.label} of these two periods cannot be compared for all companies together: Tally's stock value for the dates is not known for every company. Pick one company and ask again.`, supportingData: [], suggestedAction: `Open ${m.page} for each company.`, dataSource: m.source });
  const pct = y > 0 ? round2(((x - y) / y) * 100) : null;
  const change = x === y ? 'No change' : `${x > y ? 'Up' : 'Down'} ${inr(Math.abs(x - y))}${pct == null ? '' : ` (${Math.abs(pct)}%)`}`;
  const partOnly = then !== whole ? ` ${now.name[0].toUpperCase()}${now.name.slice(1)} is not over yet, so only the same days are compared.` : '';
  return fact({
    insight: `${m.label}: ${inr(x)} for ${said(now)}, against ${inr(y)} for ${said(then)}. ${change}.${partOnly}${stale(resolveWarehouses(firm), now)}`,
    supportingData: [{ name: said(now), amount: round2(x) }, { name: said(then), amount: round2(y) }],
    suggestedAction: `Open ${m.page} to see what changed.`, dataSource: m.source,
  });
}

function asOnToday(id, firm, names) {
  if (id === 'cash_bank') {
    const rows = resolveWarehouses(firm).flatMap((wh) => wh.ledgersArr.filter((l) => wh.isCashBank(l.name) && Math.abs(l.closing) > 0.5).map((l) => ({ name: l.name, amount: round2(-l.closing), company: wh.name })));
    const total = round2(rows.reduce((a, r) => a + r.amount, 0));
    return fact({ insight: `Cash and bank balance now: ${inr(total)} in ${rows.length} account${rows.length === 1 ? '' : 's'}.`, supportingData: rows.sort((a, b) => b.amount - a.amount).slice(0, 15),
      suggestedAction: 'Open Cash & Bank for the entries.', dataSource: 'Cash and bank ledgers in the books' });
  }
  const whs = resolveWarehouses(firm);
  const o = computeOutstanding(whs, { leaveOutProjects: true });
  const many = whs.length > 1; // the same name can be in the books of two companies
  const inCompany = (r) => (many && r.firm ? ` (${r.firm})` : '');
  const withCompany = (r) => ({ name: r.name, amount: round2(r.amount), ...(many && r.firm ? { company: r.firm } : {}) });
  if (id === 'receivable') {
    const top = [...o.receivable].sort((a, b) => b.amount - a.amount);
    return fact({
      insight: `Customers owe us ${inr(o.receivableTotal)} in total${o.advanceTotal ? `, after taking off ${inr(o.advanceTotal)} paid in advance` : ''}. ${o.receivableCount} customers have a balance.`,
      supportingData: top.slice(0, 10).map(withCompany), suggestedAction: 'Open Outstanding for the full list and the age of each bill.', dataSource: 'Outstanding (customer ledgers)',
    });
  }
  const all = [...o.payable].sort((a, b) => b.amount - a.amount);
  const named = names.length ? all.filter((r) => names.every((w) => r.name.toLowerCase().includes(w))) : [];
  if (names.length && !named.length) return null; // it asks about something else than a supplier we know
  if (named.length) {
    const total = named.length > 1 ? ` That is ${inr(named.reduce((a, r) => a + r.amount, 0))} in total.` : '';
    return fact({ insight: named.map((r) => `We owe ${r.name}${inCompany(r)} ${inr(r.amount)}`).slice(0, 5).join('. ') + `.${named.length > 5 ? ` And ${named.length - 5} more.` : ''}${total}`, supportingData: named.slice(0, 10).map(withCompany), suggestedAction: 'Open Outstanding, then Payable, for the bills.', dataSource: 'Outstanding (supplier ledgers)' });
  }
  return fact({
    insight: all.length ? `We owe suppliers ${inr(o.payableTotal)} in total, to ${o.payableCount} supplier${o.payableCount === 1 ? '' : 's'}. The most is to ${all[0].name}${inCompany(all[0])}: ${inr(all[0].amount)}.` : 'We owe nothing to suppliers in the books now.',
    supportingData: all.slice(0, 15).map(withCompany), suggestedAction: 'Open Outstanding, then Payable, for the full list.', dataSource: 'Outstanding (supplier ledgers)',
  });
}

const handlerFor = (id) => (q, { firm, range = null } = {}) => {
  const asked = readOwnerQuestion(q, { range });
  if (!asked || asked.id !== id) return null;
  if (!MONEY[id]) return asked.periods.length && !['today'].includes(asked.periods[0].name) && (id !== 'payables' || !/^this\b/.test(asked.periods[0].name)) ? withNowNote(asOnToday(id, firm, asked.names)) : asOnToday(id, firm, asked.names);
  if (asked.compare) return twoPeriods(id, firm, asked.periods);
  const period = asked.periods[0] || periodNamed('this financial year', todayIndiaYmd());
  const answer = onePeriod(id, firm, period);
  // "This month's sale and profit" asks for both.
  return id === 'profit' && /\b(?:sales?|bikri)\b/.test(plain(q)) ? { ...answer, insight: `${onePeriod('sales', firm, period).insight} ${answer.insight}` } : answer;
};
const withNowNote = (r) => r && ({ ...r, insight: `${r.insight} This is the balance now, not of an earlier date.` });

export const OWNER_PATTERNS = [
  ['sales', 'Sales', 'Compare this month with last month', 'compare_months'],
  ['sales', 'Sales', 'What are our sales this month?'],
  ['receivable', 'Money', 'What is our total outstanding?'],
  ['payables', 'Money', 'How much do we owe suppliers?'],
  ['cash_bank', 'Money', 'How much cash is in the bank?'],
  ['collected', 'Money', 'How much was collected this month?'],
  ['purchase', 'Money', 'What is our total purchase this year?'],
  ['expenses', 'Money', 'What are our expenses this year?'],
  ['profit', 'Money', 'What is our profit this year?'],
].map(([id, category, label, own]) => ({ id: own || `owner_${id}`, category, label, re: SUBJECTS.find((x) => x.id === id).re, handler: handlerFor(id), signals: {} }));
const compareMonths = OWNER_PATTERNS.find((p) => p.id === 'compare_months');
compareMonths.re = COMPARE;
compareMonths.handler = (q, ctx = {}) => (readOwnerQuestion(q, { range: ctx.range })?.compare ? handlerFor('sales')(q, ctx) : null);
export const OWNER_IDS = new Set(OWNER_PATTERNS.map((p) => p.id));
