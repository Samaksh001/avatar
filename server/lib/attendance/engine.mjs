import { isRealDate } from '../realDate.mjs';

export const STATUSES = {
  P: { label: 'Present', paid: 1, worked: 1 },
  H: { label: 'Half day', paid: 0.5, worked: 0.5 },
  A: { label: 'Absent', paid: 0, worked: 0 },
  L: { label: 'Leave', paid: null, worked: 0 }, 
  T: { label: 'On tour / field', paid: 1, worked: 1 },
  WO: { label: 'Weekly off', paid: 1, worked: 0 },
  HO: { label: 'Holiday', paid: 1, worked: 0 },
};
export const STATUS_CODES = Object.keys(STATUSES);

export const STAFF_KINDS = {
  office: 'Office / accounts',
  sales: 'Sales staff',
  dispatch: 'Dispatch / godown',
};

export const DEFAULT_RULES = {
  dayBasis: 'calendar',      
  weeklyOff: [0],            
  sundayPaid: true,          
  unmarkedAs: 'present',     
  paidLeavePerMonth: 0,      
  halfDayValue: 0.5,         
  officeStart: '',           
  lateMarksPerHalfDay: 0,    
  accountantsSeePay: false,  
};

export function normaliseRules(raw) {
  const r = { ...DEFAULT_RULES, ...(raw && typeof raw === 'object' ? raw : {}) };
  if (!['calendar', '26', '30'].includes(String(r.dayBasis))) r.dayBasis = 'calendar';
  r.dayBasis = String(r.dayBasis);
  r.weeklyOff = Array.isArray(r.weeklyOff) ? [...new Set(r.weeklyOff.map(Number).filter((d) => d >= 0 && d <= 6))] : [0];
  r.sundayPaid = r.sundayPaid !== false;
  r.unmarkedAs = r.unmarkedAs === 'absent' ? 'absent' : 'present';
  r.paidLeavePerMonth = clampNum(r.paidLeavePerMonth, 0, 31);
  r.halfDayValue = clampNum(r.halfDayValue, 0, 1, 0.5);
  r.officeStart = /^\d{2}:\d{2}$/.test(String(r.officeStart || '')) ? String(r.officeStart) : '';
  r.lateMarksPerHalfDay = Math.round(clampNum(r.lateMarksPerHalfDay, 0, 31));
  r.accountantsSeePay = r.accountantsSeePay === true;
  delete r.confirmed;
  return r;
}

function clampNum(v, lo, hi, dflt = lo) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
}

export const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
export const isDate = isRealDate;

export function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthDates(month) {
  const n = daysInMonth(month);
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

export const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

const round2 = (n) => Math.round(n * 100) / 100;
const rupees = (n) => Math.round(n);

export function summariseMonth({ staff = {}, marks = [], month, rules: rawRules, holidays = [], today = null }) {
  const rules = normaliseRules(rawRules);
  const dates = monthDates(month);
  const hol = new Set(holidays instanceof Set ? [...holidays] : holidays);
  const byDate = new Map();
  for (const m of marks) if (m && isDate(m.date) && STATUSES[m.status]) byDate.set(m.date, m);

  const counts = { P: 0, H: 0, A: 0, L: 0, T: 0, WO: 0, HO: 0, unmarked: 0, notYet: 0, notEmployed: 0 };
  let late = 0;
  const days = [];
  for (const d of dates) {
    let code = null;
    let auto = false;
    const mark = byDate.get(d);
    if ((staff.joinDate && d < staff.joinDate) || (staff.leaveDate && d > staff.leaveDate)) {
      counts.notEmployed++;
      days.push({ date: d, code: '-', auto: true });
      continue;
    }
    if (today && d > today && !mark) {
      counts.notYet++;
      days.push({ date: d, code: '', auto: true });
      continue;
    }
    if (mark) code = mark.status;
    else if (hol.has(d)) { code = 'HO'; auto = true; }
    else if (rules.weeklyOff.includes(weekday(d))) { code = 'WO'; auto = true; }
    if (!code) {
      counts.unmarked++;
      days.push({ date: d, code: '?', auto: true });
      continue;
    }
    counts[code]++;
    if (mark && rules.officeStart && mark.inTime && /^\d{2}:\d{2}$/.test(mark.inTime) && mark.inTime > rules.officeStart && (code === 'P' || code === 'H')) late++;
    days.push({ date: d, code, auto, inTime: mark?.inTime || '', outTime: mark?.outTime || '' });
  }

  const monthDays = dates.length;
  const countedDays = monthDays - counts.notYet - counts.notEmployed; 
  const paidLeave = Math.min(counts.L, rules.paidLeavePerMonth);
  const unpaidLeave = counts.L - paidLeave;
  const unmarkedPaid = rules.unmarkedAs === 'present' ? counts.unmarked : 0;
  const weeklyOffPaid = rules.sundayPaid ? counts.WO : 0;
  const lateCut = rules.lateMarksPerHalfDay > 0 ? Math.floor(late / rules.lateMarksPerHalfDay) * rules.halfDayValue : 0;

  const paidDays = round2(Math.max(0,
    counts.P + counts.T + counts.HO + weeklyOffPaid + paidLeave + unmarkedPaid
    + counts.H * rules.halfDayValue - lateCut));
  const workedDays = round2(counts.P + counts.T + counts.H * rules.halfDayValue);
  // A 26 day month already leaves the weekly offs out, so unpaid Sundays are not cut a second time.
  const offAlreadyOut = rules.dayBasis === '26' && !rules.sundayPaid ? counts.WO : 0;
  const payDays = countedDays - offAlreadyOut;
  const unpaidDays = round2(Math.max(0, payDays - paidDays));
  // Days this month that carry pay: every day, or on the 26 day rule every day that is not a weekly off.
  const by26 = rules.dayBasis === '26';
  const offInDays = by26 ? counts.WO : 0;
  const awayDays = days.filter((d) => d.code === '-' || d.code === '').filter((d) => !by26 || !rules.weeklyOff.includes(weekday(d.date))).length;
  const dutyDays = countedDays - offInDays + awayDays;
  const paidDuty = round2(Math.max(0, paidDays - (by26 ? weeklyOffPaid : 0)));

  const monthly = Math.max(0, Number(staff.monthlySalary) || 0);
  const basis = rules.dayBasis === 'calendar' ? monthDays : Number(rules.dayBasis);
  const perDay = monthly / basis;
  // 26 and 30 day months: here for half the month or more, the days away are cut from the full salary;
  // here for less, only the days worked are paid. A day before joining or after leaving is cut like an absent day.
  const payFor = (n) => (n <= 0 ? 0 : Math.max(0, Math.min(monthly, n * 2 < dutyDays ? perDay * n : monthly - perDay * (dutyDays - n))));
  let salaryEarned;
  if (rules.dayBasis === 'calendar') salaryEarned = perDay * paidDays;
  else salaryEarned = payFor(paidDuty);
  const fullSalarySoFar = rules.dayBasis === 'calendar' ? perDay * countedDays
    : payFor(countedDays - offInDays);
  const deduction = Math.max(0, fullSalarySoFar - salaryEarned);

  const da = (Number(staff.daPerTourDay) || 0) * counts.T;
  const conveyance = (Number(staff.conveyancePerDay) || 0) * (counts.P + counts.H * rules.halfDayValue);

  return {
    month,
    monthDays,
    countedDays,
    counts,
    late,
    lateCut,
    paidLeave,
    unpaidLeave,
    paidDays,
    workedDays,
    unpaidDays,
    perDay: round2(perDay),
    monthlySalary: rupees(monthly),
    salaryFull: rupees(fullSalarySoFar),
    deduction: rupees(deduction),
    salaryPayable: rupees(salaryEarned),
    tourDays: counts.T,
    da: rupees(da),
    conveyance: rupees(conveyance),
    totalExpense: rupees(salaryEarned) + rupees(da) + rupees(conveyance),
    days,
    rules,
  };
}

export const SALARY_HEAD = {
  sales: 'Sales Staff Salary',
  office: 'Accounts Staff Salary',
  dispatch: 'Dispatch Staff Salary',
};

export function expenseWorkbook({ month, people }) {
  const kindLabel = (k) => STAFF_KINDS[k] || k;
  const summaryRows = [];
  const heads = new Map(); 
  const addHead = (company, head, amount) => {
    if (!amount) return;
    const key = `${company}|${head}`;
    const h = heads.get(key) || { company, head, people: 0, amount: 0 };
    h.people++; h.amount += amount;
    heads.set(key, h);
  };
  const sorted = [...people].sort((a, b) =>
    String(a.staff.company || '').localeCompare(String(b.staff.company || ''))
    || String(a.staff.kind).localeCompare(String(b.staff.kind))
    || String(a.staff.name).localeCompare(String(b.staff.name)));
  const totals = { salaryFull: 0, deduction: 0, salaryPayable: 0, da: 0, conveyance: 0, totalExpense: 0 };
  for (const { staff, summary: s } of sorted) {
    summaryRows.push({
      name: staff.name,
      kind: kindLabel(staff.kind),
      company: staff.company || '',
      present: s.counts.P,
      tour: s.counts.T,
      half: s.counts.H,
      leave: s.counts.L,
      absent: s.counts.A,
      off: s.counts.WO + s.counts.HO,
      unmarked: s.counts.unmarked,
      late: s.late,
      paidDays: s.paidDays,
      monthlySalary: s.monthlySalary,
      perDay: s.perDay,
      salaryFull: s.salaryFull,
      deduction: s.deduction,
      salaryPayable: s.salaryPayable,
      daRate: Number(staff.daPerTourDay) || 0,
      da: s.da,
      conveyance: s.conveyance,
      totalExpense: s.totalExpense,
      salaryLedger: staff.salaryLedger || '',
      tourLedger: staff.tourLedger || '',
    });
    for (const k of Object.keys(totals)) totals[k] += s[k];
    const company = staff.company || 'No company set';
    addHead(company, SALARY_HEAD[staff.kind] || 'Salary', s.salaryPayable);
    addHead(company, 'Tour Exp (DA)', s.da);
    addHead(company, 'Conveyance', s.conveyance);
  }
  summaryRows.push({ __bold: true, name: 'TOTAL', ...totals });

  const headRows = [...heads.values()]
    .sort((a, b) => a.company.localeCompare(b.company) || a.head.localeCompare(b.head))
    .map((h) => ({ company: h.company, head: h.head, people: h.people, amount: rupees(h.amount) }));
  headRows.push({ __bold: true, company: 'TOTAL', amount: rupees(headRows.reduce((n, h) => n + h.amount, 0)) });

  const dates = monthDates(month);
  const gridRows = sorted.map(({ staff, summary: s }) => {
    const row = { name: staff.name, kind: kindLabel(staff.kind) };
    s.days.forEach((d, i) => { row[`d${i + 1}`] = d.code; });
    row.paidDays = s.paidDays;
    return row;
  });

  const postingRows = [];
  for (const { staff, summary: s } of sorted) {
    if (s.salaryPayable) postingRows.push({ company: staff.company || '', debit: SALARY_HEAD[staff.kind] || 'Salary', credit: staff.salaryLedger || `${staff.name} Salary (Staff)`, amount: s.salaryPayable, note: `${s.paidDays} paid days of ${s.countedDays}` });
    if (s.da) postingRows.push({ company: staff.company || '', debit: 'Tour Exp', credit: staff.tourLedger || `${staff.name} Tour Exp`, amount: s.da, note: `${s.tourDays} tour days x ${Number(staff.daPerTourDay) || 0}` });
    if (s.conveyance) postingRows.push({ company: staff.company || '', debit: 'Conveyance', credit: staff.salaryLedger || staff.name, amount: s.conveyance, note: 'local field days' });
  }

  return {
    sheets: [
      {
        name: 'Salary & expenses',
        columns: [
          { key: 'name', header: 'Name' }, { key: 'kind', header: 'Staff type' }, { key: 'company', header: 'Company' },
          { key: 'present', header: 'Present' }, { key: 'tour', header: 'On tour' }, { key: 'half', header: 'Half days' },
          { key: 'leave', header: 'Leave' }, { key: 'absent', header: 'Absent' }, { key: 'off', header: 'Sundays + holidays' },
          { key: 'unmarked', header: 'Not marked' }, { key: 'late', header: 'Late marks' }, { key: 'paidDays', header: 'Paid days' },
          { key: 'monthlySalary', header: 'Monthly salary' }, { key: 'perDay', header: 'Per day' },
          { key: 'salaryFull', header: 'Full salary (days run)' }, { key: 'deduction', header: 'Deduction' },
          { key: 'salaryPayable', header: 'Salary payable' }, { key: 'daRate', header: 'DA per tour day' },
          { key: 'da', header: 'Tour DA' }, { key: 'conveyance', header: 'Conveyance' }, { key: 'totalExpense', header: 'Total expense' },
          { key: 'salaryLedger', header: 'Tally salary ledger' }, { key: 'tourLedger', header: 'Tally tour ledger' },
        ],
        rows: summaryRows,
      },
      {
        name: 'Expense heads',
        columns: [{ key: 'company', header: 'Company' }, { key: 'head', header: 'Expense head' }, { key: 'people', header: 'People' }, { key: 'amount', header: 'Amount' }],
        rows: headRows,
      },
      {
        name: 'Tally entries (by hand)',
        columns: [{ key: 'company', header: 'Company' }, { key: 'debit', header: 'Debit (expense)' }, { key: 'credit', header: 'Credit (person)' }, { key: 'amount', header: 'Amount' }, { key: 'note', header: 'Why' }],
        rows: postingRows,
      },
      {
        name: 'Day grid',
        columns: [{ key: 'name', header: 'Name' }, { key: 'kind', header: 'Staff type' },
          ...dates.map((d, i) => ({ key: `d${i + 1}`, header: `${i + 1} ${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][weekday(d)]}` })),
          { key: 'paidDays', header: 'Paid days' }],
        rows: gridRows,
      },
    ],
    totals: { ...Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, rupees(v)])) },
  };
}

export function cleanStaffName(ledger) {
  let s = String(ledger || '');
  s = s.replace(/\(+[^)]*\)+/g, ' ');
  s = s.replace(/\b(salary|salery|staff|dispatech|dispatched|dispatch|replacement|closed|driver|a\/c)\b/gi, ' ');
  s = s.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
  return s.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w+/g, (w) => w.toLowerCase());
}

export const kindForGroup = (group) => {
  const g = String(group || '').toLowerCase();
  if (g.includes('sales staff')) return 'sales';
  if (g.includes('dispatch')) return 'dispatch';
  if (g.includes('accounts')) return 'office';
  return 'office';
};

const NOT_A_PERSON = /\b(rent|godown|electricity|wife)\b/i;
export const isPersonLedger = (name) => !NOT_A_PERSON.test(String(name || ''));

export function typicalMonthly(amounts) {
  const xs = (amounts || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (!xs.length) return 0;
  const max = Math.max(...xs);
  const real = xs.filter((n) => n >= max * 0.4).sort((a, b) => a - b);
  const mid = Math.floor(real.length / 2);
  const med = real.length % 2 ? real[mid] : (real[mid - 1] + real[mid]) / 2;
  return Math.round(med / 100) * 100;
}

const words = (t) => String(t || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const looseHas = (tokens, w) => w.length >= 3 && tokens.some((t) => t === w || (w.length >= 5 && t.length >= 5 && editDistance(t, w) <= 2));

export function assignTourLedgers(people, ledgers) {
  const out = new Map(people.map((p) => [p.key, []]));
  for (const l of ledgers || []) {
    const own = words(l.ledger);
    const all = [...own, ...words(l.group)];
    let cands = people.filter((p) => { const f = words(p.name)[0]; return f && f.length >= 3 && own.includes(f); });
    if (cands.length > 1) { const sales = cands.filter((p) => p.kind === 'sales'); if (sales.length) cands = sales; }
    if (cands.length > 1) {
      const bySurname = cands.filter((p) => words(p.name).slice(1).some((w) => looseHas(all, w)));
      if (bySurname.length) cands = bySurname;
      else { const plain = cands.filter((p) => words(p.name).length === 1); cands = plain.length === 1 ? plain : cands; }
    }
    if (cands.length === 1) out.get(cands[0].key).push(l.ledger);
  }
  return out;
}

export const mainTourLedger = (list) => [...(list || [])].sort((a, b) => a.length - b.length || a.localeCompare(b))[0] || '';
