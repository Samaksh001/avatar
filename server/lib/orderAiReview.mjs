import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import * as Orders from './orderManagement.mjs';
import { profile } from './companyProfileCore.mjs';
import * as Store from './orderManagementStore.mjs';
import { buildCandidateIndex, parseOrderTextWithPrefix, salesmanSpelling, getManualTrainingContext, rememberOrderLine } from './aiOrderWriterCore.mjs';

export const AI_AUTHOR = 'AI checker';
export const AI_CHANGED_MARK = 'AI checker changed this';
const SHORTLIST = 14;

const words = (s) => salesmanSpelling(String(s || '').toLowerCase())
  .replace(/(\d)\s*(w|watt|watts|a|amp|l|ltr|mm|m|mtr|k|kg)\b/g, '$1$2')
  .split(/[^a-z0-9.]+/).filter((t) => t.length >= 2 && !/^(pc|pcs|nos|no|box|pkt|the|and|of|for|ka|ki|ke)$/.test(t));
const tokenCache = new WeakMap();
const candWords = (c) => {
  let t = tokenCache.get(c);
  if (!t) { t = new Set(words(`${c.name} ${c.group || ''}`)); tokenCache.set(c, t); }
  return t;
};
export function shortlist(text, catalogue, keep = [], n = SHORTLIST) {
  const q = [...new Set(words(text))];
  if (!q.length || !catalogue?.length) return keep.slice(0, n);
  const df = new Map();
  for (const c of catalogue) { const t = candWords(c); for (const w of q) if (t.has(w)) df.set(w, (df.get(w) || 0) + 1); }
  const scored = [];
  for (const c of catalogue) {
    const t = candWords(c);
    let s = 0;
    for (const w of q) if (t.has(w)) s += Math.log(1 + catalogue.length / (df.get(w) || 1));
    if (s > 0) scored.push([s, c]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  const out = [];
  const seen = new Set();
  for (const c of [...keep, ...scored.map((x) => x[1])]) {
    const name = c?.name;
    if (!name || seen.has(name)) continue;
    seen.add(name); out.push({ name, closingQty: c.closingQty ?? null });
    if (out.length >= n) break;
  }
  return out;
}

const saidOf = (it) => String(it.note || '').match(/wrote "([^"]+)"/)?.[1]
  || (Orders.isUnmatchedItem(it) ? String(it.stock_item_name).slice('To match: '.length) : '');

const squash = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim();
export function headingOf(said, parsed = []) {
  const cut = String(said).indexOf(' › ');
  if (cut >= 0) return { heading: said.slice(0, cut).trim(), row: said.slice(cut + 3).trim() };
  const hit = parsed.find((pl) => squash(pl.raw) === squash(said)) || parsed.find((pl) => squash(said).includes(squash(pl.raw)) && squash(pl.raw).length > 3);
  const heading = hit ? (hit.rangeHeading || (hit.usedPrefix ? hit.prefix : '') || '') : '';
  return { heading, row: String(said).trim() };
}
export function codeConfirms(row, productName) {
  const codes = String(row || '').toUpperCase().match(/\b(?:[A-Z]{2,4}-)?\d{5,6}\b/g) || [];
  const first = String(productName || '').toUpperCase().split(/\s+/)[0] || '';
  return codes.some((c) => first === c || first.endsWith(`-${c.replace(/^[A-Z]+-/, '')}`));
}

export function buildPrompt({ message, lines, memory, owner = '' }) {
  const body = lines.map((l) => (l.sure ? `LINE ${l.n}: salesman wrote "${l.said}" -> ${l.current} (confirmed by its product code; do not judge it)` : [
    `LINE ${l.n}: salesman wrote "${l.said}"  qty on order: ${l.qty}`,
    `  on the order now: ${l.current}`,
    `  real products to choose from:`,
    ...l.options.map((o, i) => `    ${i + 1}. ${o.name}`),
  ].join('\n'))).join('\n\n');
  return `You check a salesman's order for ${profile().app.name}, ${profile().company.trade ? `a wholesaler (${profile().company.trade})` : 'an electrical wholesaler'} in India.
Salesmen write Hinglish with spelling mistakes. A brand or series heading ("Anchor Ziva", "Bajaj", "Ziva sheet crome") applies to every line under it until the next heading. "6amp" = 6A, "sokit" = socket, "sheet" = plate, "crome" = chrome, "12 modular" = 12M. Watts, amps, litres, sizes and colours must match exactly. A 5-6 digit number (or SIG-12345) is a product code: the product whose name starts with that code is the one he means. A heading's brand or series beats a different brand in the list.
${memory ? `\nThe office's own rules:\n${memory}\n` : ''}${owner ? `\nThe owner's own instructions for you (follow them, but never pick a product that is not in that line's list):\n${owner}\n` : ''}
THE MESSAGE HE SENT:
"""
${message}
"""

THE ORDER AS READ:
${body}

For each LINE decide:
- "ok": the product on the order is what he meant.
- "change": a different product from THAT line's list is what he meant. Give its number.
- "unsure": none of the list is clearly right, or the message is unclear.
Also check the quantity against the message; give "qty" only if the order's quantity is wrong.
Then list any product line of the message that is not on the order at all ("missing"). Notes about rates, schemes, delivery or greetings are not products.

Answer with ONLY this JSON, nothing else:
{"lines":[{"n":1,"verdict":"ok|change|unsure","pick":null,"qty":null,"why":"few words"}],"missing":[{"text":"his words","qty":1}]}`;
}

function tokenEnv() {
  const file = process.env.AVATAR_ORDER_AI_TOKEN_FILE || join(homedir(), 'office-data', 'secrets', 'claude-token.env');
  if (!existsSync(file)) return null;
  const m = readFileSync(file, 'utf8').match(/CLAUDE_CODE_OAUTH_TOKEN\s*=\s*["']?([^"'\s]+)/);
  return m ? m[1] : null;
}
function claudeBin() {
  if (process.env.AVATAR_ORDER_AI_CLAUDE_BIN) return process.env.AVATAR_ORDER_AI_CLAUDE_BIN;
  const own = join(homedir(), '.npm-global', 'bin', 'claude');
  return existsSync(own) ? own : 'claude';
}
const ENGINE = () => (process.env.AVATAR_ORDER_AI_ENGINE || 'codex').toLowerCase();
export const orderAiDir = () => process.env.AVATAR_ORDER_AI_DIR
  || (process.env.AVATAR_DATA_ROOT ? join(process.env.AVATAR_DATA_ROOT, 'order-ai') : '');
const inAiDir = (...p) => (orderAiDir() ? join(orderAiDir(), ...p) : '');
const codexHome = () => {
  if (process.env.CODEX_HOME) return process.env.CODEX_HOME;
  const mine = inAiDir('codex-home');
  return mine && existsSync(join(mine, 'auth.json')) ? mine : join(homedir(), '.codex');
};
function codexBin() {
  if (process.env.AVATAR_ORDER_AI_CODEX_BIN) return process.env.AVATAR_ORDER_AI_CODEX_BIN;
  const mine = inAiDir('codex-cli', 'bin', 'codex.js');
  if (mine && existsSync(mine)) return mine;
  const own = join(homedir(), '.npm-global', 'bin', 'codex');
  return existsSync(own) ? own : 'codex';
}
function childHome() {
  try { if (existsSync(homedir())) return homedir(); } catch {  }
  const h = inAiDir('home');
  if (h) { try { mkdirSync(h, { recursive: true }); return h; } catch {  } }
  return tmpdir();
}
export function aiOffReason() {
  if (process.env.NODE_ENV === 'test') return 'off in tests';
  if (process.env.AVATAR_ORDER_AI === '0') return 'switched off (AVATAR_ORDER_AI=0)';
  if (ENGINE() === 'claude') return tokenEnv() ? '' : 'no Claude sign-in file this process can read';
  if (!existsSync(join(codexHome(), 'auth.json'))) return `no Codex sign-in this process can read (looked in ${codexHome()})`;
  const bin = codexBin();
  if (bin.includes('/') && !existsSync(bin)) return `the codex program is missing (${bin})`;
  return '';
}
export function aiAvailable() { return !aiOffReason(); }
export function runCodex(prompt, { timeoutMs = 180_000, model = process.env.AVATAR_ORDER_AI_MODEL || '' } = {}) {
  const outFile = join(tmpdir(), `order-ai-${process.pid}-${Date.now()}.txt`);
  const args = ['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '--color', 'never', '--json', '-C', tmpdir(), '-o', outFile,
    '-c', `model_reasoning_effort="${process.env.AVATAR_ORDER_AI_EFFORT || 'low'}"`];
  if (model) args.push('-m', model);
  args.push('-');
  const env = { ...process.env, CODEX_HOME: codexHome(), HOME: childHome() };
  for (const k of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'OPENAI_BASE_URL']) delete env[k];
  const bin = codexBin();
  const [cmd, argv] = bin.endsWith('.js') ? [process.execPath, [bin, ...args]] : [bin, args];
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('the AI checker took too long')); }, timeoutMs);
    let usage = null;
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.includes('"usage"')) { try { usage = JSON.parse(line).usage || usage; } catch {  } } }
    });
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let text = '';
      try { text = readFileSync(outFile, 'utf8'); unlinkSync(outFile); } catch {  }
      if (text.trim()) return resolve({ text, usage });
      if (LIMIT_RE.test(err)) { pausedUntil = Date.now() + 3 * 3600e3; return reject(new Error('Codex plan limit reached; the AI checker rests for 3 hours')); }
      const why = /401|unauthorized|token_revoked|log ?in/i.test(err) ? 'Codex is signed out on the server (run: codex login --device-auth)' : (err.trim().split(/\r?\n/).pop() || `codex exited ${code}`);
      reject(new Error(why.slice(0, 200)));
    });
    child.stdin.end(prompt);
  });
}
export const runModel = (prompt) => (ENGINE() === 'claude' ? runClaude(prompt)
  : runCodex(prompt, { model: process.env.AVATAR_ORDER_AI_MODEL || 'gpt-6-luna' }).catch((e) => (/plan limit/.test(e.message) ? Promise.reject(e) : runCodex(prompt, { model: '' }))));
let pausedUntil = 0;
export const aiPausedUntil = () => pausedUntil;
const LIMIT_RE = /usage limit|rate.?limit|quota|limit reached|exceeded|insufficient|credits?|429|purchase/i;
export function runClaude(prompt, { timeoutMs = 120_000, model = process.env.AVATAR_ORDER_AI_MODEL || 'sonnet' } = {}) {
  const token = tokenEnv();
  if (!token) return Promise.reject(new Error('no Claude sign-in on this server'));
  const env = { ...process.env, CLAUDE_CODE_OAUTH_TOKEN: token };
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDECODE']) delete env[k];
  return new Promise((resolve, reject) => {
    const child = spawn(claudeBin(), ['-p', '--model', model, '--tools', '', '--no-session-persistence', '--output-format', 'json', '--max-turns', '1'],
      { env, cwd: '/tmp', stdio: ['pipe', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('the AI checker took too long')); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out);
        if (j.is_error) return reject(new Error(String(j.result || 'error').slice(0, 200)));
        resolve(String(j.result || ''));
      } catch { reject(new Error((err || out || 'no answer').slice(0, 200))); }
    });
    child.stdin.end(prompt);
  });
}

export function parseAnswer(text) {
  const s = String(text || '');
  const a = s.indexOf('{'); const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const j = JSON.parse(s.slice(a, b + 1));
    return { lines: Array.isArray(j.lines) ? j.lines : [], missing: Array.isArray(j.missing) ? j.missing : [] };
  } catch { return null; }
}

export async function reviewOrder(orderId, { message, run = runModel, dry = false } = {}) {
  const detail = Orders.getOrderDetail(orderId);
  if (!detail.ok) return { ok: false, error: detail.error };
  const { order } = detail;
  if (order.status !== 'Submitted') return { ok: true, skipped: `order is ${order.status}` };
  const items = detail.items;
  if (!items.length || !message) return { ok: true, skipped: 'nothing to check' };
  let catalogue = [];
  try { catalogue = buildCandidateIndex(order.firm) || []; } catch { catalogue = []; }
  const byName = new Map(catalogue.map((c) => [c.name, c]));
  const parsed = (() => { try { return parseOrderTextWithPrefix(message); } catch { return []; } })();
  const lines = items.map((it, i) => {
    const said = saidOf(it) || it.display_product_name || it.stock_item_name;
    const { heading, row } = headingOf(said, parsed);
    const current = Orders.isUnmatchedItem(it) ? '(no product yet)' : it.stock_item_name;
    const keep = Orders.isUnmatchedItem(it) ? [] : [byName.get(it.stock_item_name) || { name: it.stock_item_name }];
    const sure = !Orders.isUnmatchedItem(it) && codeConfirms(row, it.stock_item_name);
    return { n: i + 1, item: it, said: heading ? `${heading} › ${row}` : row, qty: Number(it.ordered_qty), current, sure, options: sure ? [] : shortlist(`${heading || ''} ${row}`, catalogue, keep) };
  });
  const productLines = parsed.length;
  if (lines.every((l) => l.sure) && productLines <= lines.length) {
    if (dry) return { ok: true, dry: true, aiCalled: false, summary: 'every line confirmed by its product code' };
    Store.addNote(order.id, { author: AI_AUTHOR, role: 'System', note: 'AI checker: every line is a product code that matches; nothing to check.' });
    return { ok: true, changed: [], unsure: [], added: [], summary: 'every line confirmed by its product code', aiCalled: false };
  }
  let memory = '';
  try { memory = getManualTrainingContext({ firm: order.firm }); } catch { memory = ''; }
  const t0 = Date.now();
  const raw = await run(buildPrompt({ message, lines, memory, owner: ownerInstructions() }));
  const answer = parseAnswer(typeof raw === 'string' ? raw : raw?.text);
  if (!answer) return { ok: false, error: 'the AI checker gave no readable answer' };
  if (dry) {
    const would = answer.lines.map((v) => {
      const l = lines.find((x) => x.n === Number(v.n));
      if (!l || l.sure) return null;
      const pick = v.verdict === 'change' ? l.options[Number(v.pick) - 1] : null;
      return { n: l.n, said: l.said, now: l.current, verdict: v.verdict, to: pick?.name || null, qty: Number(v.qty) > 0 && Number(v.qty) !== l.qty ? Number(v.qty) : null, why: String(v.why || '').slice(0, 140) };
    }).filter(Boolean);
    return { ok: true, dry: true, aiCalled: true, seconds: Math.round((Date.now() - t0) / 100) / 10, usage: raw?.usage || null, would, missing: answer.missing };
  }
  const done =applyAnswer(order, lines, { ...answer, lines: answer.lines.filter((v) => !lines.find((l) => l.n === Number(v.n))?.sure) }, { message });
  return { ...done, aiCalled: true, seconds: Math.round((Date.now() - t0) / 100) / 10, usage: raw?.usage || null };
}

export function applyAnswer(order, lines, answer, { message = '' } = {}) {
  const changed = []; const unsure = []; const added = [];
  const locked = !!Orders.tallyLock(Store.getOrder(order.id) || order);
  const advice = [];
  for (const v of answer.lines) {
    const l = lines.find((x) => x.n === Number(v.n));
    if (!l) continue;
    const why = String(v.why || '').replace(/\s+/g, ' ').slice(0, 140);
    const pick = v.verdict === 'change' ? l.options[Number(v.pick) - 1] : null;
    const qty = Number(v.qty) > 0 && Number(v.qty) !== l.qty && Number(v.qty) < 100000 ? Number(v.qty) : null;
    const newName = pick && pick.name !== l.item.stock_item_name ? pick.name : null;
    if ((newName || qty) && locked) {
      const say = [newName ? `product should be "${newName}"` : '', qty ? `qty should be ${qty}, not ${l.qty}` : ''].filter(Boolean).join(', ');
      Store.updateItemFields(l.item.id, { note: `${String(l.item.note || '').trim()} AI checker: not sure -- ${say}${why ? ` (${why})` : ''}.`.trim() });
      advice.push(`line ${l.n} ${say}`); unsure.push(l.n);
      continue;
    }
    if (newName || qty) {
      const r = Orders.editOrderItem(order.id, l.item.id, { ...(newName ? { stockItemName: newName } : {}), ...(qty ? { quantity: qty } : {}) }, { author: AI_AUTHOR, role: 'System', remember: false });
      if (r.ok) {
        const fresh = Store.getOrderItems(order.id).find((x) => x.id === l.item.id);
        const what = [newName ? `was "${l.current}"` : '', qty ? `qty was ${l.qty}` : ''].filter(Boolean).join(', ');
        Store.updateItemFields(l.item.id, { note: `${String(fresh?.note || '').trim()} ${AI_CHANGED_MARK} (${what})${why ? `: ${why}` : ''}.`.trim() });
        changed.push({ n: l.n, from: l.current, to: newName || l.current, qty });
        continue;
      }
    }
    if (v.verdict === 'unsure' || (v.verdict === 'change' && !newName && !qty)) {
      Store.updateItemFields(l.item.id, { note: `${String(l.item.note || '').trim()} AI checker: not sure${why ? ` -- ${why}` : ''}.`.trim() });
      unsure.push(l.n);
    }
  }
  const plain = String(message).toLowerCase().replace(/\s+/g, ' ');
  const have = new Set(lines.map((l) => String(l.said).toLowerCase().replace(/\s+/g, ' ').trim()));
  for (const m of answer.missing.slice(0, 12)) {
    const text = String(m?.text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text || !plain.includes(text.toLowerCase()) || have.has(text.toLowerCase())) continue;
    const qty = Number(m.qty) > 0 && Number(m.qty) < 100000 ? Number(m.qty) : 1;
    if (locked) { advice.push(`missing line "${text}" (${qty})`); have.add(text.toLowerCase()); continue; }
    Store.addItem(order.id, { stockItemName: `To match: ${text}`, orderedQty: qty, unit: 'PCS', rate: 0, amount: 0, note: `Salesman wrote "${text}". AI checker: this line was missing from the order -- pick the product.` });
    added.push(text);
    have.add(text.toLowerCase());
  }
  if (added.length) {
    const all = Store.getOrderItems(order.id);
    Store.updateOrderFields(order.id, { total_qty: all.reduce((a, it) => a + Number(it.ordered_qty || 0), 0) });
  }
  if (advice.length) Orders.tellTallyChange(Store.getOrder(order.id) || order, `AI checker thinks this order is wrong: ${advice.join('; ')}`.slice(0, 350), { author: AI_AUTHOR, role: 'System' });
  const summary = !changed.length && !unsure.length && !added.length && !advice.length
    ? 'AI checker: every line matches the message.'
    : `AI checker: ${[changed.length && `${changed.length} line${changed.length === 1 ? '' : 's'} corrected`, unsure.length && `${unsure.length} to check`, added.length && `${added.length} missing line${added.length === 1 ? '' : 's'} added`].filter(Boolean).join(', ')}.`;
  Store.addNote(order.id, { author: AI_AUTHOR, role: 'System', note: summary });
  return { ok: true, changed, unsure, added, summary };
}

export function rememberAiPicks(orderId) {
  let learned = 0;
  for (const it of Store.getOrderItems(orderId)) {
    const note = String(it.note || '');
    if (!note.includes(AI_CHANGED_MARK) || /Matched to "[^"]+" by (?!AI checker)/.test(note.split(AI_CHANGED_MARK).pop())) continue;
    const said = note.match(/wrote "([^"]+)"/)?.[1];
    const order = Store.getOrder(orderId);
    if (said && order) { const r = rememberOrderLine({ firm: order.firm, said, itemName: it.stock_item_name }); if (r?.learned) learned++; }
  }
  return learned;
}

Orders.setAfterApprove(rememberAiPicks);

export const OWNER_WORDS_MAX = 4000;
const linkDir = () => {
  if (process.env.AVATAR_ORDER_AI_LINK_DIR) return process.env.AVATAR_ORDER_AI_LINK_DIR;
  if (process.env.NODE_ENV === 'test') return '';
  const mine = inAiDir('bi-links');
  return mine && existsSync(mine) ? mine : join(homedir(), 'office-data', 'bi-links');
};
export function ownerInstructions() {
  const dir = linkDir();
  if (!dir) return '';
  try {
    const file = join(dir, 'order-checker-instructions.txt');
    if (!existsSync(file)) return '';
    return readFileSync(file, 'utf8').replace(/\r/g, '').trim().slice(0, OWNER_WORDS_MAX);
  } catch { return ''; }
}
const runState = { startedAt: new Date().toISOString(), checked: 0, aiCalls: 0, corrected: 0, unsure: 0, added: 0, failed: 0, rested: 0, skipped: 0, last: null };
export function writeCheckerStatus(patch = {}) {
  const dir = linkDir();
  if (!dir) return false;
  try {
    Object.assign(runState, patch);
    const engine = ENGINE();
    const body = {
      v: 1, engine, model: engine === 'claude' ? (process.env.AVATAR_ORDER_AI_MODEL || 'sonnet') : (process.env.AVATAR_ORDER_AI_MODEL || 'gpt-6-luna'),
      on: aiAvailable(), offReason: aiOffReason() || null, pausedUntil: Date.now() < pausedUntil ? new Date(pausedUntil).toISOString() : null,
      instructionsLetters: ownerInstructions().length, savedAt: new Date().toISOString(), ...runState,
    };
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'order-checker-status.json');
    writeFileSync(`${file}.tmp`, JSON.stringify(body, null, 1));
    renameSync(`${file}.tmp`, file);
    return true;
  } catch { return false; }
}
const bump = (k, n = 1) => { runState[k] += n; };
writeCheckerStatus();

const queue = [];
const seen = new Set();
let busy = false;
let runner = (prompt) => runModel(prompt);
let availableNow = () => aiAvailable();
const DRAIN_DELAY_MS = 1500; 
export function queueReview(orderId, message = '') {
  const id = Number(orderId);
  if (!id || !availableNow()) return false;
  const waiting = queue.find((j) => j.orderId === id);
  if (waiting) { if (message && !waiting.message) waiting.message = message; return true; }
  if (seen.has(id)) return false;
  seen.add(id);
  queue.push({ orderId: id, message: message || '' });
  if (!busy) { busy = true; setTimeout(() => { drain().catch(() => { busy = false; }); }, DRAIN_DELAY_MS).unref?.(); }
  return true;
}
export function messageFor(orderId) {
  const db = Store.metaDb ? Store.metaDb() : null;
  const tries = [
    'SELECT raw_input AS t FROM canonical_order_drafts WHERE linked_order_id = ? ORDER BY id DESC LIMIT 1',
    'SELECT source_text AS t FROM wa_order_drafts WHERE linked_order_id = ? ORDER BY id DESC LIMIT 1',
  ];
  for (const sql of tries) {
    try { const row = db?.prepare(sql).get(orderId); if (row?.t && String(row.t).trim()) return String(row.t); } catch {  }
  }
  return '';
}
const isPlanLimit = (e) => /plan limit/.test(String(e?.message || e));
async function drain() {
  busy = true;
  while (queue.length) {
    const job = queue.shift();
    const at = new Date().toISOString();
    if (Date.now() < pausedUntil) {
      try { Store.addNote(job.orderId, { author: AI_AUTHOR, role: 'System', note: 'AI checker resting (plan limit reached); check this order by hand.' }); } catch {  }
      bump('rested'); writeCheckerStatus({ last: { orderId: job.orderId, at, result: 'resting' } });
      continue;
    }
    const message = job.message || messageFor(job.orderId);
    if (!message) { bump('skipped'); writeCheckerStatus({ last: { orderId: job.orderId, at, result: 'no written message to compare' } }); continue; }
    try {
      const r = await reviewOrder(job.orderId, { message, run: runner });
      if (!r.ok) console.warn(`[order-ai] order ${job.orderId}: ${r.error}`);
      else if (r.summary) console.log(`[order-ai] order ${job.orderId}: ${r.summary}${r.aiCalled ? ` (${r.seconds}s, tokens in ${r.usage?.input_tokens ?? '?'} / cached ${r.usage?.cached_input_tokens ?? '?'} / out ${r.usage?.output_tokens ?? '?'})` : ' (no AI call)'}`);
      if (!r.ok) bump('failed');
      else if (r.summary) { bump('checked'); if (r.aiCalled) bump('aiCalls'); bump('corrected', r.changed?.length || 0); bump('unsure', r.unsure?.length || 0); bump('added', r.added?.length || 0); }
      else bump('skipped');
      writeCheckerStatus({ last: { orderId: job.orderId, at, result: r.ok ? (r.summary || r.skipped || 'done') : 'could not check', seconds: r.seconds ?? null } });
    } catch (e) {
      if (isPlanLimit(e) && Date.now() >= pausedUntil) pausedUntil = Date.now() + 3 * 3600e3;
      console.warn(`[order-ai] order ${job.orderId}: ${String(e?.message || e).slice(0, 200)}`);
      try { Store.addNote(job.orderId, { author: AI_AUTHOR, role: 'System', note: 'AI checker could not run on this order; check it by hand.' }); } catch {  }
      bump('failed'); writeCheckerStatus({ last: { orderId: job.orderId, at, result: isPlanLimit(e) ? 'plan limit reached; resting 3 hours' : 'could not run' } });
    }
  }
  busy = false;
}
Orders.setAfterSubmit((orderId) => { queueReview(orderId); });

export function catchUp({ hours = Number(process.env.AVATAR_ORDER_AI_CATCHUP_HOURS || 24), max = Number(process.env.AVATAR_ORDER_AI_CATCHUP_MAX ?? 10) } = {}) {
  if (!(max > 0) || !availableNow()) return [];
  const since = new Date(Date.now() - hours * 3600e3).toISOString();
  let rows = [];
  try {
    rows = Store.metaDb().prepare(`SELECT o.id FROM orders o WHERE o.status = 'Submitted' AND o.created_at >= ?
      AND NOT EXISTS (SELECT 1 FROM order_status_history h WHERE h.order_id = o.id AND h.changed_by = ?)
      ORDER BY o.created_at DESC LIMIT ?`).all(since, AI_AUTHOR, Math.min(max, 50));
  } catch { return []; }
  return rows.map((r) => r.id).filter((id) => queueReview(id));
}
const CATCHUP_DELAY_MS = 120_000;
if (process.env.NODE_ENV !== 'test') {
  const why = aiOffReason();
  if (why) console.warn(`[order-ai] the AI order checker is OFF: ${why}`);
  else console.log(`[order-ai] the AI order checker is on (${ENGINE()}, sign-in in ${ENGINE() === 'claude' ? 'the office' : codexHome()}); every submitted order is checked`);
  setTimeout(() => { try { const q = catchUp(); if (q.length) console.log(`[order-ai] catch-up: ${q.length} recent unchecked order(s) queued (${q.join(', ')})`); } catch {  } }, CATCHUP_DELAY_MS).unref?.();
}

export function _testQueue({ run, available, resetSeen = true, pause } = {}) {
  if (process.env.NODE_ENV !== 'test') throw new Error('test hook only');
  if (run) runner = run;
  if (available !== undefined) availableNow = () => !!available;
  if (resetSeen) seen.clear();
  if (pause !== undefined) pausedUntil = pause;
  return { idle: () => !busy && !queue.length, pausedUntil: () => pausedUntil };
}
