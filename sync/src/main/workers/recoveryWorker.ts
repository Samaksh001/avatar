import { parentPort } from "node:worker_threads";
import { recoverInterruptedSyncs } from "../sync/syncRecovery";

parentPort?.postMessage(recoverInterruptedSyncs());
