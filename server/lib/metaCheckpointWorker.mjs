import { workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';

const db = new Database(workerData.file, { fileMustExist: true });
try { db.pragma('wal_checkpoint(PASSIVE)'); } finally { db.close(); }
