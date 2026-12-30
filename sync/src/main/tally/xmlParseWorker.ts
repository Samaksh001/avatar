// Worker-thread entry point for large Tally XML parses. Runs the exact same
// parseXmlSync logic as the inline fast path (xmlParseCore.ts) -- moving it
// off the main thread only changes WHERE it runs, not what it does, so a
// bounded parse behaves identically to today's unbounded one when it
// finishes within the timeout. See tallyClient.ts's parseXml for the
// threshold that decides whether a given response uses this path.
import { parentPort, workerData } from "node:worker_threads";
import { parseXmlSync } from "./xmlParseCore";

try {
  const result = parseXmlSync(String(workerData?.xml ?? ""));
  parentPort?.postMessage({ ok: true, result });
} catch (error) {
  parentPort?.postMessage({ ok: false, error: error instanceof Error ? error.message : String(error) });
}
