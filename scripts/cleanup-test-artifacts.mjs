// Removes old throw-away test folders, and nothing else.
// A folder goes only if it is directly inside test-data-roots/ and carries the marker
// file that create-test-data-root.mjs writes. Anything else there is left alone.
//   node scripts/cleanup-test-artifacts.mjs           shows what would go
//   node scripts/cleanup-test-artifacts.mjs --apply   removes it
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(import.meta.url);
export const TEST_ROOTS_DIR = path.join(path.dirname(HERE), '..', 'test-data-roots');
export const MARKER = '.avatar-test-root-marker.json';

function sizeOf(dir) {
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    try { total += e.isDirectory() ? sizeOf(full) : fs.statSync(full).size; } catch { /* gone meanwhile */ }
  }
  return total;
}
// Windows refuses to rename a folder that a program still has open.
const isFree = (dir) => { try { fs.renameSync(dir, dir); return true; } catch { return false; } };

/** Old test folders: all but the newest `keep`, once older than `maxAgeHours`. */
export function findOld({ keep = 2, maxAgeHours = 6, dir = TEST_ROOTS_DIR } = {}) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && fs.existsSync(path.join(dir, e.name, MARKER)))
    // A test running beside this one may remove its folder at any moment.
    .map((e) => ({ path: path.join(dir, e.name), at: fs.statSync(path.join(dir, e.name, MARKER), { throwIfNoEntry: false })?.mtimeMs }))
    .filter((r) => r.at)
    .sort((a, b) => b.at - a.at).slice(keep)
    .filter((r) => Date.now() - r.at > maxAgeHours * 3600000 && isFree(r.path));
}

export function pruneQuietly(options) {
  const out = { removed: 0, bytes: 0 };
  for (const row of findOld(options)) {
    try { const bytes = sizeOf(row.path); fs.rmSync(row.path, { recursive: true, force: true }); out.removed++; out.bytes += bytes; } catch { /* next run */ }
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === HERE) {
  if (process.argv.includes('--apply')) console.log(pruneQuietly());
  else console.log(findOld().map((r) => r.path).join('\n') || 'Nothing to remove.');
}
