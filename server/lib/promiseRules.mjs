const ymd = (s) => String(s || '').slice(0, 10).replace(/-/g, '');
const isYmd = (s) => /^\d{8}$/.test(s);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayLabel = (s) => { const v = ymd(s); return isYmd(v) ? `${Number(v.slice(6, 8))} ${MONTHS[Number(v.slice(4, 6)) - 1]} ${v.slice(0, 4)}` : String(s || ''); };
export const rupees = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

const indiaDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
export function todayIndiaYmd(at = new Date()) {
  return indiaDate.format(at).replace(/-/g, '');
}

function daysApart(laterYmd, earlierYmd) {
  const t = (s) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
  return Math.round((t(laterYmd) - t(earlierYmd)) / 86400000);
}

export const RECORDED_OFFLINE_GRACE_DAYS = 3;

export function promiseProblem({ promiseDate, promiseAmount, balance = null, confirmOver = false, overReason = '', recordedOn = null, takenOn = null }, { today = todayIndiaYmd() } = {}) {
  const day = ymd(promiseDate);
  const real = isYmd(day) && new Date(Date.UTC(+day.slice(0, 4), +day.slice(4, 6) - 1, +day.slice(6, 8))).toISOString().slice(0, 10).replace(/-/g, '') === day;
  if (!real) return { ok: false, code: 'date', error: 'Pick the day the shop will pay.' };
  let floor = today;
  const rec = ymd(recordedOn);
  if (isYmd(rec) && rec < today && daysApart(today, rec) <= RECORDED_OFFLINE_GRACE_DAYS) floor = rec;
  const taken = ymd(takenOn);
  if (isYmd(taken) && taken < floor) floor = taken;
  if (day < floor) return { ok: false, code: 'past_date', error: `${dayLabel(day)} has already gone. Pick today or a later day.` };
  if (daysApart(day, today) > 366) return { ok: false, code: 'date', error: `${dayLabel(day)} is more than a year away. Check the year.` };
  const amount = Number(promiseAmount);
  if (!(amount > 0)) return { ok: false, code: 'amount', error: 'Type the amount the shop promised to pay.' };
  const owes = balance == null || balance === '' ? null : Number(balance);
  if (owes != null && Number.isFinite(owes) && amount > owes + 0.5) {
    const what = owes > 0.5 ? `the shop owes ${rupees(owes)}` : '';
    if (!confirmOver) return { ok: false, code: 'over_balance', needsConfirm: true, balance: owes, error: what ? `${rupees(amount)} is more than ${what}. Check the amount, or confirm it with a reason.` : 'This shop owes nothing now. Check the shop, or confirm it with a reason.' };
    if (!String(overReason || '').trim()) return { ok: false, code: 'over_reason', needsConfirm: true, balance: owes, error: what ? `Write why the promise is more than ${what}.` : 'This shop owes nothing now. Write why it promised to pay.' };
  }
  return null;
}

export function promiseOutcome(p, today = todayIndiaYmd()) {
  const status = String(p?.promise_status || '');
  if (/^cancel/i.test(status)) return null;
  if (status === 'Fulfilled') return 'kept';
  if (status === 'Partially Fulfilled') return 'part';
  if (status === 'Failed') return 'broken';
  const day = ymd(p?.promise_date);
  return isYmd(day) && day < today ? 'late' : 'open';
}

export function promiseCounts(list, today = todayIndiaYmd()) {
  const n = { made: 0, kept: 0, part: 0, broken: 0, late: 0, open: 0 };
  for (const p of list || []) { const o = promiseOutcome(p, today); if (o) { n.made += 1; n[o] += 1; } }
  return { ...n, unpaid: n.open + n.late, due: n.kept + n.part + n.broken + n.late };
}

export function cancelProblem({ promise, reason }) {
  if (!promise) return { ok: false, error: 'promise not found' };
  if (!String(reason || '').trim()) return { ok: false, code: 'cancel_reason', error: 'Write why this promise is cancelled (for example: typed by mistake).' };
  if (['Fulfilled', 'Cancelled'].includes(promise.promise_status)) return { ok: false, error: `This promise is already ${String(promise.promise_status).toLowerCase()}.` };
  return null;
}
