// What goes into the setup file, and the check that nothing private goes along.
import fs from 'node:fs';
import path from 'node:path';

const slash = (p) => p.split(path.sep).join('/');
function walk(root, keep = () => true, dir = root, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name), rel = slash(path.relative(root, full));
    if (!keep(rel, e)) continue;
    if (e.isDirectory()) walk(root, keep, full, out); else out.push({ full, rel });
  }
  return out;
}

const TESTS = /(^|\/)(tests?|__tests__|fixtures|test-data-roots|e2e)(\/|$)|\.(test|spec)\.[a-z]+$/i;
const PARTS = {
  dist: () => true,
  demo: () => true,
  server: (rel) => !/^settings\.json/.test(rel),
  loyalty: (rel) => !/^(deploy|data|node_modules|package-lock\.json)(\/|$)/.test(rel),
};
// Left out of other people's packages: only for programmers, or for other kinds of computer.
const PACKAGE_EXTRAS = /^(\.github|docs?|examples?|benchmarks?|coverage|man|tests?|__tests__)(\/|$)|\.(map|md|markdown|ts|mts|cts|flow|c|cc|cpp|h|hpp|gyp|gypi|pdb|obj|lib|iobj|ipdb|tlog|lastbuildstate|recipe|vcxproj|filters|sln|yml|yaml)$/i;
const isLicence = (rel) => /(^|\/)(licen[sc]e|copying|notice)[^/]*$/i.test(rel);

const importsOf = (code) => [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"])([^'"\n]+)\1/g)].map((m) => m[2]);
const packageOf = (name) => name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/');

function packageFolder(name, from, root) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const here = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(here, 'package.json'))) return here;
    if (dir === root || dir === path.dirname(dir)) return null;
  }
}
/** Every package folder these packages need, their own needs included. */
function closure(names, root) {
  const found = new Map();
  const add = (name, from, optional) => {
    const dir = packageFolder(name, from, root);
    if (!dir) { if (optional) return; throw new Error(`The package ${name} is not installed. Run npm install first.`); }
    if (found.has(dir)) return;
    const about = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    found.set(dir, about);
    for (const need of Object.keys(about.dependencies || {})) add(need, dir, about.optionalDependencies?.[need]);
  };
  for (const name of names) add(name, root, false);
  return found;
}

/** The list of files: { to, from } for a copy, { to, text } for one made here. */
export function collect(root, { version }) {
  const files = [];
  const about = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const [part, keep] of Object.entries(PARTS)) {
    const dir = path.join(root, part);
    if (!fs.existsSync(dir)) { if (part === 'loyalty') continue; throw new Error(`The folder ${part} is missing.`); }
    for (const f of walk(dir, (rel) => (part === 'dist' || !TESTS.test(rel)) && keep(rel))) files.push({ to: `app/${part}/${f.rel}`, from: f.full });
  }
  for (const f of walk(path.join(root, 'installer', 'run'))) files.push({ to: `app/run/${f.rel}`, from: f.full });

  // From cloud\ only the few files the server itself loads.
  const inCloud = (from, code) => importsOf(code).filter((n) => n.startsWith('.')).map((n) => path.resolve(path.dirname(from), n)).filter((f) => slash(path.relative(root, f)).startsWith('cloud/') && fs.existsSync(f));
  const cloud = new Set(), todo = files.filter((f) => /\.(mjs|cjs|js)$/.test(f.to) && !f.to.startsWith('app/dist/')).map((f) => f.from);
  while (todo.length) { const from = todo.pop(); for (const f of inCloud(from, fs.readFileSync(from, 'utf8'))) if (!cloud.has(f)) { cloud.add(f); todo.push(f); } }
  for (const f of cloud) files.push({ to: `app/${slash(path.relative(root, f))}`, from: f });

  const used = new Set(), have = new Set(files.map((f) => f.to)), missing = [];
  for (const f of files) {
    if (!/\.(mjs|cjs|js)$/.test(f.to) || f.to.startsWith('app/dist/') || f.to.includes('/public/')) continue;
    for (const name of importsOf(fs.readFileSync(f.from, 'utf8'))) {
      if (name.startsWith('.')) { if (/\.(mjs|cjs|js|json)$/.test(name) && !have.has(path.posix.join(path.posix.dirname(f.to), name))) missing.push(`${f.to} needs ${name}`); }
      else if (about.dependencies[packageOf(name)]) used.add(packageOf(name));
    }
  }
  if (missing.length) throw new Error(`Files are missing in the package:\n${missing.join('\n')}`);

  for (const [dir] of closure(used, root)) {
    const at = slash(path.relative(root, dir));
    const native = path.basename(dir) === 'better-sqlite3';
    const keep = (rel) => !/^node_modules(\/|$)/.test(rel) && (isLicence(rel) || (!PACKAGE_EXTRAS.test(rel)
      && !(native && /^(deps|src)(\/|$)|^build\/(?!Release(\/better_sqlite3\.node)?$)/.test(rel))));
    for (const f of walk(dir, keep)) files.push({ to: `app/${at}/${f.rel}`, from: f.full });
  }
  files.push({ to: 'app/package.json', text: JSON.stringify({ name: 'avatar', version, private: true, type: 'module' }) });

  const sync = path.join(root, 'sync', 'release', 'Avatar Sync');
  const hasSync = fs.existsSync(path.join(sync, 'Avatar Sync.exe'));
  if (hasSync) for (const f of walk(sync, (rel) => !/^logs(\/|$)/.test(rel))) files.push({ to: `sync/${f.rel}`, from: f.full });

  files.push({ to: 'runtime/node.exe', from: process.execPath });
  files.push({ to: 'version.txt', text: version });
  for (const f of walk(path.join(root, 'installer', 'licences'))) files.push({ to: `licences/${f.rel}`, from: f.full });
  if (fs.existsSync(path.join(root, 'LICENSE'))) files.push({ to: 'licences/Avatar-LICENSE.txt', from: path.join(root, 'LICENSE') });
  // The built screens hold packages too (React and others), so the licences of all packages go along, not only the copied ones.
  const texts = [];
  for (const [dir, p] of closure(Object.keys(about.dependencies), root)) {
    const licence = fs.readdirSync(dir).filter(isLicence).map((n) => path.join(dir, n)).filter((n) => fs.statSync(n).isFile()).map((n) => fs.readFileSync(n, 'utf8').trim());
    texts.push(`==== ${p.name} ${p.version} (${typeof p.license === 'string' ? p.license : p.license?.type || 'see text'})\n${licence.join('\n\n') || 'No licence text in the package.'}\n`);
  }
  files.push({ to: 'licences/packages.txt', text: texts.sort().join('\n') });

  const seen = new Set();
  for (const f of files) {
    if (seen.has(f.to.toLowerCase())) throw new Error(`Twice in the package: ${f.to}`);
    seen.add(f.to.toLowerCase());
    if (f.to.length > 180) throw new Error(`This path is too long for Windows: ${f.to}`);
  }
  return { files, hasSync };
}

// ---- the privacy check ----
const BAD_NAME = /\.(db|sqlite3?|db-wal|db-shm|sqlite-wal|sqlite-shm|pem|key|pfx|p12|ppk|jks|keystore|bak|log)$|(^|\/)(\.env(\..*)?|\.git|\.npmrc|id_(rsa|ed25519|ecdsa)|settings\.json|[^/]*secrets?\.json|data|test-data-roots|backups)(\/|$)/i;
const NAME_IS_FINE = /(^|\/)node_modules\/|^sync\/(?!resources\/app\/)/;   // other people's packages may have a folder called "data"
const KEY_FILE = /\.(pem|key|pfx|p12|ppk|jks|keystore|db|sqlite3?)$|(^|\/)\.env$/i;
const CONTENT = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\r\n]+[A-Za-z0-9+/=]{40}/, 'a private key'],
  [/\b(sk-(ant|proj)-[\w-]{20}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36}|EAA[A-Za-z0-9]{60}|AIza[\w-]{35}|rzp_live_\w{10})/, 'a service key'],
  [/[A-Z]:[\\/]+Users[\\/]+(?!(you|me|name|user|username|example|public|shop)\b)[a-z0-9]/i, 'a folder of the computer it was built on'],
];

/** Private words, one per line, kept outside the project so that they are not published with it. */
export function readWords(file) {
  if (!file || !fs.existsSync(file)) return null;
  return fs.readFileSync(file, 'utf8').split(/\r?\n/).map((w) => w.trim()).filter((w) => w && !w.startsWith('#'));
}
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function makeCheck(words = []) {
  const joined = (list, edge) => (list.length ? new RegExp(`${edge ? '(?<![a-z0-9])' : ''}(${list.map((w) => escape(w).replace(/[\s_.-]+/g, '[\\s_.-]*')).join('|')})${edge ? '(?![a-z0-9])' : ''}`, 'i') : null);
  const long = joined(words.filter((w) => w.length >= 7), false), all = joined(words, true);
  /** What is wrong with this file, or null. */
  return (to, bytes) => {
    const theirs = NAME_IS_FINE.test(to);
    if (theirs ? KEY_FILE.test(to) : BAD_NAME.test(to.replace(/^app\//, '').replace(/^server\/data\//, 'server/'))) return 'this kind of file must not be packed';
    if (!theirs && TESTS.test(to)) return 'a test';
    if (long?.test(to) || all?.test(to)) return 'a private word in the file name';
    if (bytes.subarray(0, 15).toString('latin1') === 'SQLite format 3') return 'a database';
    const binary = bytes.subarray(0, 8000).includes(0);
    const text = bytes.toString(binary ? 'latin1' : 'utf8');
    if (!binary && !theirs) for (const [pattern, what] of CONTENT) { const m = text.match(pattern); if (m) return `${what}: ${m[0].slice(0, 30)}`; }
    const m = long?.exec(text) || (!binary && all?.exec(text)) || (binary && long?.exec(bytes.toString('utf16le')));
    return m ? `a private word: ${m[0]}` : null;
  };
}
