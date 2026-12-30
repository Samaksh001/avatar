// Makes installer\dist\Avatar-Setup-<version>.exe, the one file a shop owner needs.
//   node installer/build-installer.mjs [--no-build]     --no-build: use the screens already built in dist\
// Needs only Node.js and Windows itself: the C# compiler used here is a part of Windows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import archiver from 'archiver';
import { collect, makeCheck, readWords } from './package-files.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const APP = path.join(HERE, 'app');
const NET = path.join(process.env.windir || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const say = (text) => console.log(`${((performance.now()) / 1000).toFixed(1).padStart(6)} s  ${text}`);

function compile(out, version, resources) {
  const about = path.join(path.dirname(out), 'About.cs');
  fs.writeFileSync(about, `using System.Reflection;
[assembly: AssemblyTitle("Avatar")] [assembly: AssemblyProduct("Avatar")] [assembly: AssemblyDescription("Avatar")]
[assembly: AssemblyVersion("${version}.0")] [assembly: AssemblyFileVersion("${version}.0")] [assembly: AssemblyInformationalVersion("${version}")]
static class Build { public const string Version = "${version}"; }`);
  const wpf = path.join(NET, 'WPF');
  const refs = ['System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Xaml.dll', 'System.IO.Compression.dll', path.join(wpf, 'PresentationFramework.dll'), path.join(wpf, 'PresentationCore.dll'), path.join(wpf, 'WindowsBase.dll'), path.join(wpf, 'UIAutomationTypes.dll')];
  execFileSync(path.join(NET, 'csc.exe'), ['/nologo', '/target:winexe', '/main:Program', '/optimize+', '/debug-', '/warnaserror+', `/out:${out}`, `/win32manifest:${path.join(APP, 'Avatar.manifest')}`,
    `/win32icon:${path.join(ROOT, 'public', 'icons', 'avatar.ico')}`, ...refs.map((r) => `/r:${r}`), ...Object.entries(resources).map(([name, file]) => `/resource:${file},${name}`),
    about, ...fs.readdirSync(APP).filter((n) => n.endsWith('.cs')).map((n) => path.join(APP, n))], { stdio: 'inherit' });
}

/** change(files) lets the test make a broken or newer copy. */
export async function build({ out = path.join(HERE, 'dist'), version, change = (files) => files, wordsFile = process.env.AVATAR_PRIVATE_WORDS || path.join(ROOT, '..', 'avatar-private-words.txt') } = {}) {
  version ||= JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-build-'));
  try {
    const { files: listed, hasSync } = collect(ROOT, { version });
    const files = change(listed);
    say(`${files.length} files${hasSync ? ', with Avatar Sync' : '. NOTE: sync\\release\\Avatar Sync is not there, so this setup file cannot copy books out of Tally'}`);
    const icon = path.join(ROOT, 'public', 'icons', 'icon-192-any.png');
    const launcher = path.join(work, 'Avatar.exe');
    compile(launcher, version, { 'icon.png': icon });
    files.push({ to: 'Avatar.exe', from: launcher });

    const words = readWords(wordsFile);
    if (words) say(`Checking every file for ${words.length} private words, keys and databases`);
    else say(`NOTE: no list of private words at ${wordsFile}. Only keys, databases and folder names are checked`);
    const check = makeCheck(words || []), wrong = [];
    const payload = path.join(work, 'payload.zip');
    const zip = archiver('zip', { zlib: { level: 6 } });
    const file = fs.createWriteStream(payload);
    const closed = once(file, 'close');
    zip.pipe(file);
    let waiting = 0;
    for (const f of files) {
      const bytes = f.from ? fs.readFileSync(f.from) : Buffer.from(f.text);
      const problem = check(f.to, bytes);
      if (problem) wrong.push(`${f.to}: ${problem}`);
      if (wrong.length) continue;
      zip.append(bytes, { name: f.to });
      if ((waiting += bytes.length) > 100e6) { await once(zip, 'entry'); waiting = 0; }
    }
    if (wrong.length) { zip.abort(); throw new Error(`Not built. These files must not be in the package:\n${wrong.slice(0, 60).join('\n')}${wrong.length > 60 ? `\nand ${wrong.length - 60} more` : ''}`); }
    await zip.finalize();
    await closed;
    say(`Packed: ${(fs.statSync(payload).size / 1e6).toFixed(0)} MB`);

    const name = `Avatar-Setup-${version}.exe`, made = path.join(work, name);
    compile(made, version, { 'icon.png': icon, 'payload.zip': payload });
    fs.mkdirSync(out, { recursive: true });
    for (const old of fs.readdirSync(out)) if (/^Avatar-Setup-.*\.exe(\.sha256)?$/.test(old)) fs.rmSync(path.join(out, old));
    fs.copyFileSync(made, path.join(out, name));
    const hash = crypto.createHash('sha256').update(fs.readFileSync(made)).digest('hex');
    fs.writeFileSync(path.join(out, `${name}.sha256`), `${hash}  ${name}\n`);
    say(`Ready: ${path.join(out, name)}\n          sha256 ${hash}`);
    return path.join(out, name);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.platform !== 'win32') { console.error('The setup file can only be made on Windows.'); process.exit(1); }
  if (!process.argv.includes('--no-build')) execFileSync('npm', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: true });
  try { await build(); } catch (e) { console.error(e.message); process.exit(1); }
}
