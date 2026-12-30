import { orderStageOf } from './retailerPortal.mjs';
const cases = [
  ['Submitted', 'Under review'], ['Approved', 'Confirmed'], ['Partially Approved', 'Confirmed'],
  ['Sent to Dispatch', 'Confirmed'], ['Dispatched', 'Dispatched'], ['Delivered', 'Delivered'],
  ['Rejected', 'Cancelled'], ['Cancelled', 'Cancelled'],
];
let bad = 0;
for (const [status, want] of cases) {
  const got = orderStageOf(status);
  console.log(`  ${got === want ? 'PASS' : 'FAIL'} ${status} -> ${got}${got === want ? '' : ` (want ${want})`}`);
  if (got !== want) bad++;
}
console.log(`${cases.length - bad} passed, ${bad} failed`);
process.exit(bad ? 1 : 0);
