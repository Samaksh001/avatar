import { workerData, parentPort } from 'node:worker_threads';
import Database from 'better-sqlite3';
import './companyProfile.mjs'; // the owner's own voucher kinds
import { readBillsNow } from './billMirrorRead.mjs';

const db = new Database(workerData.path, { readonly: true, fileMustExist: true });
try { parentPort.postMessage(db.transaction(() => readBillsNow(db, workerData.pendingKeys))()); } finally { db.close(); }
