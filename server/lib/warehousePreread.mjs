import { workerData, parentPort } from 'node:worker_threads';
import Database from 'better-sqlite3';
import './companyProfile.mjs'; // the owner's own voucher kinds and brand words
import { buildWarehouseFromDb, warehouseData } from './warehouseCore.mjs';
import { getFailedBatchDetail } from './syncHistory.mjs';
import { setLinkedSalesmanGroups } from './hierarchy.mjs';
import { PRICE_ROWS_SQL } from './pricing/levelRate.mjs';
import { sendBooks } from './booksTransfer.mjs';

const { meta, readPath, send, linkedGroups, firstLoad, readPrices, sentAt } = workerData;
if (Array.isArray(linkedGroups)) setLinkedSalesmanGroups(linkedGroups);
const db = new Database(readPath || meta.dbPath, { readonly: true, fileMustExist: true });
try {
  const wh = buildWarehouseFromDb({ meta, db, getFailedBatchDetail, recordSyncSnapshot: null });
  if (send) await sendBooks(parentPort, warehouseData(wh), { sentAt }); 
  if (firstLoad || readPrices) {
    try { for (const _row of db.prepare(PRICE_ROWS_SQL).iterate()) {  } } catch {  }
  }
} finally {
  db.close();
}
