export const RUNNING_AFTER_START_MS = 6 * 3600e3;
const indiaDay = (at) => {
  const d = new Date(at);
  return Number.isFinite(d.getTime()) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).replace(/-/g, '') : '';
};

export function visitRunning({ endedAt = null, visitDate = '', startedAt = '' }, now = Date.now()) {
  if (endedAt) return false;
  const day = String(visitDate || '').replace(/-/g, '') || indiaDay(startedAt);
  if (day && day === indiaDay(now)) return true;
  const t = Date.parse(startedAt || '');
  return Number.isFinite(t) && now - t < RUNNING_AFTER_START_MS;
}

export function endedOnLaterDay(startedAt, endedAt) {
  const a = Date.parse(startedAt || ''), b = Date.parse(endedAt || '');
  return Number.isFinite(a) && Number.isFinite(b) && b - a > RUNNING_AFTER_START_MS && indiaDay(b) > indiaDay(a);
}
