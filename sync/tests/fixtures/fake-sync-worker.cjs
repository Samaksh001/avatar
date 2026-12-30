const { parentPort, workerData } = require("node:worker_threads");
const { execFileSync } = require("node:child_process");
const behave = workerData.payload && workerData.payload.behave;
if (behave === "block") {
  execFileSync(process.execPath, ["-e", "setTimeout(() => {}, 3000)"]);
  parentPort.postMessage({ ok: true, result: { status: "success", late: true } });
} else {
  parentPort.postMessage({ ok: true, result: { status: "success", company: workerData.payload.company } });
}
