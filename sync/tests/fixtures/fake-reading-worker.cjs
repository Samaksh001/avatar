// A pass of eight reads through the REAL request queue, against the fake Tally in workerData.payload.port.
const { parentPort, workerData } = require("node:worker_threads");
const path = require("node:path");
const out = "../../dist/main";
const { installTurn } = require(out + "/tally/tallyTurn.js");
const { enqueueTallyRequest } = require(out + "/tally/tallyRequestQueue.js");
installTurn(workerData.turnBuffer);
const stop = new Int32Array(workerData.stopBuffer);
const { port, reads = 8 } = workerData.payload;
(async () => {
  let done = 0;
  for (; done < reads && Atomics.load(stop, 0) === 0; done += 1) {
    await enqueueTallyRequest(() => fetch("http://127.0.0.1:" + port, { method: "POST", body: "read " + done }).then((r) => r.text()));
  }
  parentPort.postMessage({ ok: true, result: { done, stopped: Atomics.load(stop, 0) === 1 } });
})();
