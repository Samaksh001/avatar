// Every loyalty test, six at a time, each in its own throwaway folder.   node loyalty/test/run.mjs [part of a name]
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url)), only = process.argv[2] || '';
const files = readdirSync(dir).filter((f) => f.endsWith('.test.mjs') && f.includes(only)), bad = [];
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(SCAN_|OTP_|SMS_|HTTPSMS_|AVATAR_|RAZORPAY)/.test(k)));
env.SCAN_TEST_CODES = '1'; // sign-in codes in the answer, for tests only
const one = (f) => new Promise((done) => {
  const c = spawn(process.execPath, [path.join(dir, f)], { env, windowsHide: true }); let out = '';
  const stop = setTimeout(() => c.kill(), 120e3);
  c.stdout.on('data', (b) => { out += b; }); c.stderr.on('data', (b) => { out += b; });
  c.on('close', (code) => { clearTimeout(stop); if (code) { bad.push(f); console.log(`FAIL ${f}\n${out.trim().split('\n').slice(-40).join('\n')}`); } else console.log(`ok   ${out.trim().split('\n').at(-1).trim()}`); done(); });
});
const queue = [...files];
await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await one(queue.shift()); }));
console.log(`${files.length - bad.length} of ${files.length} test files passed`);
process.exit(bad.length ? 1 : 0);
