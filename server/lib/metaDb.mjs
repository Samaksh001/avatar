import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { DATA_ROOT } from '../appPaths.mjs';
import { configureLocalMetaDb, openMetaDb } from './metaDbRuntime.mjs';

export const META_DB = path.join(DATA_ROOT, 'avatar_meta.db');

function openLocalMetaDb() {
  fs.mkdirSync(path.dirname(META_DB), { recursive: true });
  const db = new Database(META_DB);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  return db;
}

configureLocalMetaDb(openLocalMetaDb);

export { openMetaDb };
