
import { profile } from './companyProfileCore.mjs';

export const COMPLAINT_STAGE = {
  New: 'notSent', 'Verification Pending': 'notSent',
  Assigned: 'atCentre', 'Technician Assigned': 'atCentre', 'Visit scheduled': 'atCentre', 'In progress': 'atCentre',
  'Spare Required': 'atCentre', 'Awaiting spare': 'atCentre', 'Replacement recommended': 'atCentre', Escalated: 'atCentre',
  Resolved: 'toClose', 'Customer Confirmation Pending': 'toClose',
  Closed: 'closed', Rejected: 'stopped', Cancelled: 'stopped',
  Registered: 'notSent', Accepted: 'atCentre', WIP: 'atCentre', Completed: 'toClose',
};
export const stageOf = (status) => COMPLAINT_STAGE[String(status || '')] || 'atCentre';

export const lateDays = () => profile().service.lateDays;
export const lateWords = () => `late: at a centre, over ${lateDays()} days old`;
const msOf = (at) => (typeof at === 'number' ? at : Date.parse(String(at || '').replace(' ', 'T')));
export function isLateComplaint(status, loggedAt, nowMs = Date.now()) {
  const at = msOf(loggedAt);
  return stageOf(status) === 'atCentre' && Number.isFinite(at) && (nowMs - at) / 86_400_000 > lateDays();
}

const CASE_OVER = new Set(['Received', 'Closed', 'Rejected', 'Cancelled', 'Replaced', 'Completed']);
const PARCEL_OVER = new Set(['Received', 'Cancelled']);
export const OPEN_REPLACEMENT_WORDS = 'open replacements: not received yet';
export function finishedReplacements(cases, parcels) {
  const ofCase = new Map();
  for (const p of parcels || []) { const k = Number(p.replacement_id); if (!ofCase.has(k)) ofCase.set(k, []); ofCase.get(k).push(String(p.status || '')); }
  const done = new Set();
  for (const c of cases || []) {
    const mine = ofCase.get(Number(c.id)) || [];
    if (CASE_OVER.has(String(c.status || '')) || (mine.length > 0 && mine.every((s) => PARCEL_OVER.has(s)))) done.add(Number(c.id));
  }
  return done;
}
