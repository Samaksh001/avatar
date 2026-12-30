import '../lib/metaDb.mjs';
import { openMetaDb } from '../lib/metaDbRuntime.mjs';
import { compactIfWorthIt, freeMegabytes } from '../lib/dbMaintenance.mjs';

const db = openMetaDb();
const before = freeMegabytes({ db });
if (before < 100) { console.log(`Only ${before} MB of the file is empty; nothing to do.`); process.exit(0); }
console.log(`${before} MB of the file is empty. Compacting…`);
const started = Date.now();
try {
  db.pragma('busy_timeout = 60000');
  const freed = compactIfWorthIt({ db });
  console.log(`Done in ${Math.round((Date.now() - started) / 1000)} s: ${freed} MB handed back to the disk.`);
} catch (e) {
  console.error(`Not compacted (${e.message}). The file is unchanged; try again when nothing is saving.`);
  process.exit(1);
}
