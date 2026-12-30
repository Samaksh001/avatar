import fs from 'node:fs';
import Database from 'better-sqlite3';

export const heavyColumn = (table, column) => column === 'raw_json'
  || (/^(tally_entity_snapshots|raw_tally_responses)$/.test(table) && /_(xml|json)$/.test(column));

const q = (name) => `"${String(name).replace(/"/g, '""')}"`;

export function copyWithoutRaw(sourcePath, destPath, { batch = 2000 } = {}) {
  const started = Date.now();
  const part = `${destPath}.part`;
  const clear = (f) => { for (const x of [f, `${f}-journal`, `${f}-wal`, `${f}-shm`]) fs.rmSync(x, { force: true }); };
  clear(part);
  const src = new Database(sourcePath, { readonly: true, fileMustExist: true });
  const out = new Database(part);
  const tables = {}; const nulled = []; let rows = 0;
  try {
    out.pragma('journal_mode = OFF');
    out.pragma('synchronous = OFF');
    const master = src.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").all();
    const list = master.filter((o) => o.type === 'table' && !/^\s*CREATE\s+VIRTUAL/i.test(o.sql));
    for (const t of list) out.exec(t.sql);
    for (const t of list) {
      const cols = src.pragma(`table_info(${q(t.name)})`).map((c) => c.name);
      if (!cols.length) continue;
      const pick = cols.map((c) => (heavyColumn(t.name, c) ? `NULL AS ${q(c)}` : q(c)));
      for (const c of cols) if (heavyColumn(t.name, c)) nulled.push(`${t.name}.${c}`);
      const read = src.prepare(`SELECT ${pick.join(', ')} FROM ${q(t.name)}`).raw(true).safeIntegers(true);
      const write = out.prepare(`INSERT INTO ${q(t.name)} (${cols.map(q).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).safeIntegers(true);
      const flush = out.transaction((chunk) => { for (const r of chunk) write.run(r); });
      let chunk = []; let n = 0;
      for (const r of read.iterate()) { chunk.push(r); n++; if (chunk.length >= batch) { flush(chunk); chunk = []; } }
      if (chunk.length) flush(chunk);
      tables[t.name] = n; rows += n;
    }
    for (const o of master.filter((x) => x.type === 'index' || x.type === 'view')) out.exec(o.sql);
    for (const t of list) {
      const a = Number(src.prepare(`SELECT count(*) n FROM ${q(t.name)}`).get().n);
      const b = Number(out.prepare(`SELECT count(*) n FROM ${q(t.name)}`).get().n);
      if (a !== b || a !== tables[t.name]) throw new Error(`${t.name}: ${b} rows copied of ${a}`);
    }
    const check = out.pragma('quick_check', { simple: true });
    if (check !== 'ok') throw new Error(`the copy failed its check: ${check}`);
  } catch (error) {
    out.close(); src.close(); clear(part);
    throw error;
  }
  out.close(); src.close();
  clear(destPath);
  fs.renameSync(part, destPath);
  return { tables, rows, nulled, slimSize: fs.statSync(destPath).size, ms: Date.now() - started };
}
