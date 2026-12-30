import { round2, normName } from './util.mjs';
import { resolveWarehouses } from './warehouseRuntime.mjs';
import { refreshForRead, salesmanMap } from './billLifecycle.mjs';
import * as Lifecycle from './billLifecycleStore.mjs';
import * as Plan from './dispatchPlanStore.mjs';

const HOLD_LABEL = new Map(Plan.HOLD_REASONS.map((r) => [r.code, r.label]));
const ROLL_LABEL = new Map(Plan.ROLL_REASONS.map((r) => [r.code, r.label]));
export const reasonLabel = (code) => HOLD_LABEL.get(code) || ROLL_LABEL.get(code) || null;

function decorate(firm, asOf) {
  refreshForRead(firm, { asOf });
  const smMap = salesmanMap(resolveWarehouses(firm || '__combined__'));
  const snapshots = new Map(Lifecycle.listSnapshots(firm).map((s) => [s.firm + '::' + s.external_key, s]));
  const holds = new Map(Lifecycle.listHolds(firm).map((h) => [h.firm + '::' + h.external_key, h]));
  return Plan.listPlans(firm).map((p) => {
    const key = p.firm + '::' + p.external_key;
    const snap = snapshots.get(key);
    const items = snap?.items || [];
    return {
      firm: p.firm,
      externalKey: p.external_key,
      voucherNumber: p.voucher_number,
      retailer: p.party_ledger_name,
      salesman: p.salesman || smMap.get(p.firm + '::' + normName(p.party_ledger_name)) || '',
      tallyVoucherDate: p.tally_voucher_date,
      originalPlannedDate: p.original_planned_date,
      plannedDate: p.planned_dispatch_date,
      actualDispatchDate: p.actual_dispatch_date,
      status: p.status,
      reasonCode: p.reason_code,
      reasonLabel: reasonLabel(p.reason_code),
      reasonNote: p.reason_note,
      rollCount: p.roll_count,
      needsReason: !!p.unexplained,
      slipDays: daysBetween(p.original_planned_date, p.actual_dispatch_date || p.planned_dispatch_date),
      itemCount: items.length,
      amount: round2(items.reduce((a, it) => a + (Number(it.amount) || 0), 0)),
      creditHold: holds.get(key)?.status === 'Held' ? (holds.get(key)?.reason || 'Held') : null,
    };
  });
}

function daysBetween(fromYmd, toYmd) {
  if (!/^\d{8}$/.test(String(fromYmd || '')) || !/^\d{8}$/.test(String(toYmd || ''))) return 0;
  const d = (s) => new Date(Number(s.slice(0, 4)), Number(s.slice(4, 6)) - 1, Number(s.slice(6, 8)));
  return Math.round((d(String(toYmd)) - d(String(fromYmd))) / 86400000);
}

export function getBoard({ firm, asOf } = {}) {
  const day = asOf || Plan.today();
  const tomorrow = Plan.addDays(day, 1);
  const rows = decorate(firm, asOf);

  const open = rows.filter((r) => r.status === 'PLANNED' || r.status === 'HELD');
  const today = open.filter((r) => r.plannedDate === day);
  const next = open.filter((r) => r.plannedDate === tomorrow);
  const later = open.filter((r) => r.plannedDate > tomorrow);
  const dispatchedToday = rows.filter((r) => r.status === 'DISPATCHED' && r.actualDispatchDate === day);
  const needsReason = open.filter((r) => r.needsReason);
  const repeatedlyPushed = open.filter((r) => r.rollCount >= 3);

  const money = (list) => round2(list.reduce((a, r) => a + r.amount, 0));
  return {
    asOf: day,
    tomorrow,
    cards: {
      todayPlanned: today.length,
      todayPlannedValue: money(today),
      todayHeld: today.filter((r) => r.status === 'HELD').length,
      dispatchedToday: dispatchedToday.length,
      dispatchedTodayValue: money(dispatchedToday),
      tomorrowPlanned: next.length,
      tomorrowPlannedValue: money(next),
      needsReason: needsReason.length,
      repeatedlyPushed: repeatedlyPushed.length,
    },
    today: {
      ready: today.filter((r) => r.status === 'PLANNED' && !r.creditHold),
      held: today.filter((r) => r.status === 'HELD'),
      creditHeld: today.filter((r) => r.status === 'PLANNED' && r.creditHold),
      dispatched: dispatchedToday,
    },
    next: { planned: next.filter((r) => r.status === 'PLANNED'), held: next.filter((r) => r.status === 'HELD') },
    later,
    needsReason,
    repeatedlyPushed,
    reasons: { hold: Plan.HOLD_REASONS, roll: Plan.ROLL_REASONS },
  };
}

export function getBillTimeline({ firm, externalKey }) {
  if (!firm || firm === '__combined__') return { error: 'A single firm is required.' };
  if (!externalKey) return { error: 'externalKey is required.' };
  const plan = Plan.getPlan(firm, externalKey);
  const snapshot = Lifecycle.getSnapshot(firm, externalKey);
  const confirmation = Lifecycle.getConfirmation(firm, externalKey);
  const events = Plan.listEvents(firm, externalKey).map((e) => ({
    event: e.event, fromDate: e.from_date, toDate: e.to_date,
    reasonCode: e.reason_code, reasonLabel: reasonLabel(e.reason_code),
    note: e.note, author: e.author, at: e.created_at,
  }));
  return {
    plan: plan ? {
      status: plan.status, plannedDate: plan.planned_dispatch_date, originalPlannedDate: plan.original_planned_date,
      tallyVoucherDate: plan.tally_voucher_date, actualDispatchDate: plan.actual_dispatch_date,
      rollCount: plan.roll_count, reasonCode: plan.reason_code, reasonLabel: reasonLabel(plan.reason_code),
      reasonNote: plan.reason_note, needsReason: !!plan.unexplained,
      slipDays: daysBetween(plan.original_planned_date, plan.actual_dispatch_date || plan.planned_dispatch_date),
    } : null,
    orderedItems: snapshot?.items || confirmation?.originalItems || [],
    dispatchedItems: confirmation?.finalItems || [],
    events,
  };
}

export function getDelayReasons({ firm, asOf } = {}) {
  const rows = decorate(firm, asOf);
  const open = rows.filter((r) => r.status === 'PLANNED' || r.status === 'HELD');
  const byReason = new Map();
  for (const r of open) {
    if (!r.rollCount && r.status !== 'HELD') continue;
    const key = r.reasonCode || '(no reason given)';
    const a = byReason.get(key) || { code: r.reasonCode || null, label: reasonLabel(r.reasonCode) || 'No reason given', bills: 0, value: 0, totalRolls: 0 };
    a.bills += 1; a.value = round2(a.value + r.amount); a.totalRolls += r.rollCount;
    byReason.set(key, a);
  }
  const bySalesman = new Map();
  for (const r of open.filter((x) => x.rollCount > 0)) {
    const key = r.salesman || '(Unassigned)';
    const a = bySalesman.get(key) || { label: key, bills: 0, value: 0, totalRolls: 0 };
    a.bills += 1; a.value = round2(a.value + r.amount); a.totalRolls += r.rollCount;
    bySalesman.set(key, a);
  }
  return {
    asOf: asOf || Plan.today(),
    byReason: [...byReason.values()].sort((a, b) => b.value - a.value),
    bySalesman: [...bySalesman.values()].sort((a, b) => b.totalRolls - a.totalRolls),
    oldest: open.filter((r) => r.rollCount > 0).sort((a, b) => b.slipDays - a.slipDays).slice(0, 20),
  };
}
