import assert from 'node:assert/strict';
import { businessHoursState } from './whatsappConnect.mjs';

let assertions = 0;
function equal(actual, expected, message) {
  assertions += 1;
  assert.equal(actual, expected, message);
}

const base = {
  enabled: true,
  timezone: 'Asia/Kolkata',
  outOfHoursMode: 'handover',
  afterHoursReply: 'We will reply during business hours.',
  days: {
    sun: { enabled: false, start: '09:00', end: '19:00' },
    mon: { enabled: true, start: '09:00', end: '19:00' },
    tue: { enabled: true, start: '09:00', end: '19:00' },
    wed: { enabled: true, start: '09:00', end: '19:00' },
    thu: { enabled: true, start: '09:00', end: '19:00' },
    fri: { enabled: true, start: '09:00', end: '19:00' },
    sat: { enabled: true, start: '09:00', end: '19:00' },
  },
};

{
  const open = businessHoursState(base, new Date('2026-07-27T06:00:00.000Z')); 
  equal(open.withinHours, true, 'weekday inside configured hours is open');
  equal(open.action, 'bot', 'normal bot pipeline runs during business hours');
  equal(open.day, 'mon', 'timezone-aware weekday is used');
}

{
  const closed = businessHoursState(base, new Date('2026-07-27T15:00:00.000Z')); 
  equal(closed.withinHours, false, 'weekday after closing is outside hours');
  equal(closed.action, 'handover', 'configured after-hours action is returned');
}

{
  const sunday = businessHoursState(base, new Date('2026-07-26T06:00:00.000Z')); 
  equal(sunday.withinHours, false, 'disabled weekday stays closed');
  equal(sunday.reason, 'day_disabled', 'disabled-day reason is explicit');
}

{
  const disabled = businessHoursState({ ...base, enabled: false }, new Date('2026-07-26T23:00:00.000Z'));
  equal(disabled.withinHours, true, 'disabled policy preserves existing always-on behavior');
  equal(disabled.action, 'bot', 'disabled policy never changes bot behavior');
}

{
  const overnight = {
    ...base,
    days: { ...base.days, mon: { enabled: true, start: '20:00', end: '02:00' } },
  };
  const beforeMidnight = businessHoursState(overnight, new Date('2026-07-27T17:30:00.000Z')); 
  const afterMidnight = businessHoursState(overnight, new Date('2026-07-27T20:00:00.000Z')); 
  equal(beforeMidnight.withinHours, true, 'overnight shift is open before midnight');
  equal(afterMidnight.withinHours, true, 'overnight shift remains open after midnight');
}

{
  const badZone = businessHoursState({ ...base, timezone: 'Not/A_Timezone' }, new Date());
  equal(badZone.withinHours, false, 'invalid timezone fails closed');
  equal(badZone.reason, 'invalid_timezone', 'invalid timezone is diagnosable');
}

console.log(`WhatsApp business-hours tests passed (${assertions} assertions).`);
