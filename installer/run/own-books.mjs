// Where an installed copy keeps the company's own data.
import fs from 'node:fs';
import path from 'node:path';

export function ownBooks(data) {
  const root = path.join(data, 'own');
  const books = path.join(data, 'sync', 'companies');
  for (const folder of [root, books]) fs.mkdirSync(folder, { recursive: true });
  Object.assign(process.env, { AVATAR_DATA_ROOT: root, AVATAR_SYNC_DATA: books, AVATAR_DATA_PATH: books });
  // The server reads the books from the folder named in its settings.
  const file = path.join(root, 'settings.json');
  let settings = {};
  if (fs.existsSync(file)) settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!settings.dataPath) fs.writeFileSync(file, JSON.stringify({ ...settings, dataPath: books }, null, 2));
}
