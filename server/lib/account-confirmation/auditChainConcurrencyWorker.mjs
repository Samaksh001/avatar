import { assertTestEnvironment } from '../testEnvironmentGuard.mjs';
assertTestEnvironment();
import '../metaDb.mjs';
import * as Store from './accountConfirmationStore.mjs';

const [, , workerId, countArg, actionPrefix] = process.argv;
const count = Number(countArg);

function sleepMs(ms) {
  const sab = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(sab), 0, 0, ms);
}

for (let seq = 0; seq < count; seq++) {
  sleepMs(Math.floor(Math.random() * 15));
  const result = Store.appendAuditEvent({
    requestId: null,
    actorType: 'retailer',
    actorId: `worker-${workerId}`,
    action: `${actionPrefix}_${seq}`,
    metadata: { workerId, seq },
  });
  console.log(JSON.stringify({ ...result, workerId, seq }));
}
