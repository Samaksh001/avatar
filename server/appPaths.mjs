import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DATA_ROOT = process.env.AVATAR_DATA_ROOT || path.join(__dirname, '..', 'data');

export const SETTINGS_FILE = process.env.AVATAR_DATA_ROOT
  ? path.join(DATA_ROOT, 'settings.json')
  : path.join(__dirname, 'settings.json');
