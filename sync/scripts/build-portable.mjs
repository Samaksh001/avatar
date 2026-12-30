// Builds the program people run: "release/Avatar Sync/", a folder that needs no
// installing. Usage: node scripts/build-portable.mjs [--out <folder>] [--no-build]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outAt = process.argv.indexOf('--out');
const OUT = path.resolve(outAt > 0 ? process.argv[outAt + 1] : path.join(ROOT, 'release', 'Avatar Sync'));
const DIST = path.join(ROOT, 'dist');
const MODULES = path.join(ROOT, 'node_modules');
const ELECTRON = path.join(MODULES, 'electron', 'dist');
const EXE_NAME = 'Avatar Sync.exe';

if (!process.argv.includes('--no-build')) execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
if (!fs.existsSync(path.join(DIST, 'main', 'boot.js'))) throw new Error('Nothing is built yet. Run this again without --no-build.');
if (!fs.existsSync(path.join(ELECTRON, 'electron.exe'))) throw new Error('Electron is missing. Run "npm install" in this folder first.');
// The database part has to be built for this Electron, not for Node.
execFileSync(path.join(ELECTRON, 'electron.exe'), ['-e', 'new (require("better-sqlite3"))(":memory:").close()'],
  { cwd: ROOT, stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });

// The packages the built program loads, and the packages those load.
function packagesLoadedBy(dir, found = new Set()) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) packagesLoadedBy(full, found);
    else if (entry.name.endsWith('.js')) {
      for (const [, name] of fs.readFileSync(full, 'utf8').matchAll(/require(?:Native)?\(\s*["']([^"']+)["']\s*\)/g)) {
        if (name.startsWith('.') || name.startsWith('node:') || name === 'electron') continue;
        found.add(name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/'));
      }
    }
  }
  return found;
}
const direct = packagesLoadedBy(path.join(DIST, 'main'));
const needed = new Set();
for (const queue = [...direct]; queue.length;) {
  const name = queue.shift();
  if (needed.has(name)) continue;
  const folder = path.join(MODULES, name);
  if (!fs.existsSync(folder)) throw new Error(`The program needs "${name}", which is not installed. Run "npm install".`);
  needed.add(name);
  const own = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  queue.push(...Object.keys(own.dependencies || {}).filter((dep) => dep !== 'prebuild-install'), ...Object.keys(own.optionalDependencies || {}).filter((dep) => fs.existsSync(path.join(MODULES, dep))));
}

// 1. The Electron runtime under our own name.
fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(ELECTRON, OUT, { recursive: true });
fs.rmSync(path.join(OUT, 'resources', 'default_app.asar'), { force: true });
fs.renameSync(path.join(OUT, 'electron.exe'), path.join(OUT, EXE_NAME));

// 2. The program. Electron starts resources/app by itself.
const APP = path.join(OUT, 'resources', 'app');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
fs.cpSync(DIST, path.join(APP, 'dist'), { recursive: true, filter: (file) => !file.endsWith('.map') });
fs.cpSync(path.join(ROOT, 'build'), path.join(APP, 'build'), { recursive: true });
// The database part's C++ source is only for building it.
const source = ['deps', 'src'].map((dir) => path.join(MODULES, 'better-sqlite3', dir));
for (const name of needed) fs.cpSync(path.join(MODULES, name), path.join(APP, 'node_modules', name), { recursive: true, filter: (file) => !source.includes(file) });
fs.writeFileSync(path.join(APP, 'package.json'), JSON.stringify({
  name: manifest.name,
  version: manifest.version,
  description: manifest.description,
  main: manifest.main,
  license: manifest.license,
  dependencies: Object.fromEntries(Object.entries(manifest.dependencies).filter(([name]) => direct.has(name)))
}, null, 2));

// The copy must open a database with nothing but what is inside it.
execFileSync(path.join(OUT, EXE_NAME), ['-e', 'new (require(process.argv[1]))(":memory:").close()', path.join(APP, 'node_modules', 'better-sqlite3')],
  { cwd: OUT, stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });

// 3. Our name and icon on the program file.
const ICON = path.join(ROOT, 'build', 'avatar-sync.ico');
execFileSync(path.join(MODULES, 'rcedit', 'bin', 'rcedit-x64.exe'), [
  path.join(OUT, EXE_NAME),
  '--set-version-string', 'ProductName', 'Avatar Sync',
  '--set-version-string', 'FileDescription', 'Avatar Sync',
  '--set-version-string', 'CompanyName', 'Avatar',
  '--set-version-string', 'LegalCopyright', 'Avatar',
  '--set-version-string', 'OriginalFilename', EXE_NAME,
  '--set-file-version', `${manifest.version}.0`,
  '--set-product-version', `${manifest.version}.0`,
  '--set-icon', ICON
], { stdio: 'inherit' });

// 4. Two ways to start it. Avatar's own "Start" button looks for these names.
const launcher = (extra) => `@echo off\r\ncd /d "%~dp0"\r\nstart "" "%~dp0${EXE_NAME}"${extra}\r\n`;
fs.writeFileSync(path.join(OUT, 'Start Avatar Sync.bat'), launcher(''));
fs.writeFileSync(path.join(OUT, 'Start Avatar Sync Bridge Background.bat'), launcher(' --background'));

fs.writeFileSync(path.join(OUT, 'READ ME FIRST.txt'), [
  'Avatar Sync',
  '===========',
  '',
  'Nothing to install. Keep this folder on the PC that runs Tally.',
  '',
  '1. Open Tally and open your company.',
  '2. Double-click "Avatar Sync.exe".',
  '3. It finds Tally and lists your open companies. Tick the ones you want.',
  '4. Press Start. The first copy can take a while for big books.',
  '',
  'After that it stays up to date by itself, every 5 minutes.',
  'Tick "Start Avatar Sync when Windows starts" so nobody has to remember it.',
  '',
  'If Tally is closed, it waits and tries again.',
  'It only reads from Tally. It writes nothing unless you tick',
  '"Send approved orders to Tally", and then only orders approved in Avatar.',
  ''
].join('\r\n'));

console.log(`Avatar Sync ${manifest.version} is ready in ${OUT}`);
