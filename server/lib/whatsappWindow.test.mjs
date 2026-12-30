import { sessionWindowState, SESSION_WINDOW_MS } from './whatsappConnect.mjs';

let pass = 0; const fails = [];
const check = (name, cond) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } };

const NOW = Date.parse('2026-07-26T12:00:00.000Z');
const at = (msAgo) => new Date(NOW - msAgo).toISOString();
const inbound = (msAgo) => ({ direction: 'inbound', created_at: at(msAgo) });
const outbound = (msAgo) => ({ direction: 'outbound', created_at: at(msAgo) });
const HOUR = 60 * 60 * 1000;

console.log('\nInside the window: free-form replies are allowed');
{
  const w = sessionWindowState([inbound(2 * HOUR)], NOW);
  check('a 2-hour-old customer message leaves the window open', w.open === true);
  check('remaining time is ~22h', Math.round(w.msRemaining / HOUR) === 22);
  check('no blocking reason', w.reason === null);
  check('expiry is 24h after the inbound message', Date.parse(w.expiresAt) - Date.parse(w.lastInboundAt) === SESSION_WINDOW_MS);
}

console.log('\nOutside the window: free-form must be refused');
{
  const w = sessionWindowState([inbound(25 * HOUR)], NOW);
  check('a 25-hour-old customer message closes the window', w.open === false);
  check('reason is window_expired', w.reason === 'window_expired');
  check('no remaining time is reported', w.msRemaining === 0);
}

console.log('\nOnly INBOUND messages open the window — our own replies never do');
{
  const w = sessionWindowState([inbound(30 * HOUR), outbound(1 * HOUR)], NOW);
  check('THE TRAP: a recent staff reply does NOT reopen an expired window', w.open === false);
  check('the window still anchors to the customer message', Math.abs(Date.parse(w.lastInboundAt) - (NOW - 30 * HOUR)) < 1000);
}

console.log('\nThe LATEST inbound message anchors the window');
{
  const w = sessionWindowState([inbound(40 * HOUR), inbound(1 * HOUR), outbound(30 * HOUR)], NOW);
  check('an older message does not drag the window closed', w.open === true);
  check('anchored to the most recent customer message', Math.abs(Date.parse(w.lastInboundAt) - (NOW - 1 * HOUR)) < 1000);
}

console.log('\nEdge cases');
{
  check('no messages at all -> closed, no_inbound_message', sessionWindowState([], NOW).reason === 'no_inbound_message');
  check('outbound-only (we messaged first) -> closed', sessionWindowState([outbound(1 * HOUR)], NOW).open === false);
  check('null/undefined input is safe', sessionWindowState(null, NOW).open === false);
  check('a malformed timestamp is ignored, not crashed on', sessionWindowState([{ direction: 'inbound', created_at: 'not-a-date' }], NOW).reason === 'no_inbound_message');
  const exact = sessionWindowState([inbound(SESSION_WINDOW_MS)], NOW);
  check('exactly 24h old is closed (boundary is not inclusive)', exact.open === false);
  const justInside = sessionWindowState([inbound(SESSION_WINDOW_MS - 60000)], NOW);
  check('one minute inside 24h is still open', justInside.open === true);
}

console.log(`\nwhatsappWindow: ${pass} passed, ${fails.length} failed`);
if (fails.length) { for (const f of fails) console.log('  FAILED:', f); process.exit(1); }
