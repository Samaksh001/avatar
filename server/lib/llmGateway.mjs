import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from '../appPaths.mjs';
import { publicAppUrl } from './webAddress.mjs';
import { isLocked, lock, unlock } from './secretBox.mjs';

export const KEY_FILE = path.join(DATA_ROOT, 'secrets', 'ai-keys.json');

const PROVIDERS = [
  { id: 'groq', label: 'Groq', base: 'https://api.groq.com/openai/v1', private: true,
    models: ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'] },
  { id: 'nvidia', label: 'NVIDIA', base: 'https://integrate.api.nvidia.com/v1', private: true,
    models: ['openai/gpt-oss-20b'], timeoutMs: 90000 },
  { id: 'cerebras', label: 'Cerebras', base: 'https://api.cerebras.ai/v1', private: true,
    models: ['gpt-oss-120b', 'qwen-3-235b-a22b-instruct-2507', 'llama-3.3-70b'] },
  { id: 'sambanova', label: 'SambaNova', base: 'https://api.sambanova.ai/v1', private: true,
    models: ['gpt-oss-120b', 'Meta-Llama-3.3-70B-Instruct', 'DeepSeek-V3.1'] },
  { id: 'github', label: 'GitHub Models', base: 'https://models.github.ai/inference', private: true,
    models: ['openai/gpt-4.1-mini', 'openai/gpt-4o-mini', 'meta/Llama-3.3-70B-Instruct'] },
  { id: 'cloudflare', label: 'Cloudflare', base: null, private: true,
    models: ['@cf/meta/llama-3.3-70b-instruct-fp8-fast'] },
  { id: 'gemini', label: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', private: false,
    models: ['gemini-3.5-flash'] },
  { id: 'mistral', label: 'Mistral', base: 'https://api.mistral.ai/v1', private: false,
    models: ['mistral-small-latest', 'mistral-medium-latest'] },
  { id: 'openrouter', label: 'OpenRouter', base: 'https://openrouter.ai/api/v1', private: false,
    models: ['nvidia/nemotron-3-ultra-550b-a55b:free', 'google/gemma-4-31b-it:free'] },
  { id: 'ollama', label: 'This PC (Ollama)', base: (process.env.OLLAMA_URL || 'http://127.0.0.1:11434') + '/v1', private: true,
    models: [process.env.OLLAMA_MODEL || 'qwen2.5:14b-instruct'], local: true },
];

const eachKey = (file, fn) => Object.fromEntries(Object.entries(file).map(([id, v]) => [id, v && typeof v === 'object' ? eachKey(v, fn) : typeof v === 'string' ? fn(v) : v]));
function writeFile(file) {
  fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true });
  fs.writeFileSync(`${KEY_FILE}.tmp`, JSON.stringify(eachKey(file, lock), null, 2), { mode: 0o600 });
  fs.renameSync(`${KEY_FILE}.tmp`, KEY_FILE);
}
/** The file as it is on the disk, keys locked. Keys an older version saved open are locked at the first read. */
function readFile() {
  let file = {};
  try { file = JSON.parse(fs.readFileSync(KEY_FILE, 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; }
  if (!file || typeof file !== 'object' || Array.isArray(file)) return {};
  let open = false;
  eachKey(file, (v) => { if (v && !isLocked(v)) open = true; return v; });
  if (open) { try { writeFile(file); } catch (e) { console.warn(`  The saved AI keys could not be locked: ${e.code || 'error'}`); } }
  return file;
}
const openFile = () => eachKey(readFile(), unlock);

let _keys = null, _keysAt = 0;
function readKeys() {
  const now = Date.now();
  if (_keys && now - _keysAt < 60000) return _keys;
  const file = openFile();
  const cf = file.cloudflare || {};
  _keys = {
    nvidia: process.env.NVIDIA_API_KEY || file.nvidia || '',
    groq: process.env.GROQ_API_KEY || file.groq || '',
    gemini: process.env.GEMINI_API_KEY || file.gemini || '',
    openrouter: process.env.OPENROUTER_API_KEY || file.openrouter || '',
    cerebras: process.env.CEREBRAS_API_KEY || file.cerebras || '',
    sambanova: process.env.SAMBANOVA_API_KEY || file.sambanova || '',
    mistral: process.env.MISTRAL_API_KEY || file.mistral || '',
    github: process.env.GITHUB_MODELS_TOKEN || file.github || '',
    cloudflare: { token: process.env.CLOUDFLARE_AI_TOKEN || cf.token || '', accountId: process.env.CLOUDFLARE_ACCOUNT_ID || cf.accountId || '' },
    ollama: process.env.AVATAR_AI_OLLAMA === '0' ? '' : 'local',
  };
  _keysAt = now;
  return _keys;
}
export function reloadKeys() { _keys = null; }

function endpoint(p) {
  const k = readKeys();
  if (p.id === 'cloudflare') {
    if (!k.cloudflare.token || !k.cloudflare.accountId) return null;
    return { base: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(k.cloudflare.accountId)}/ai/v1`, key: k.cloudflare.token };
  }
  if (!k[p.id]) return null;
  return { base: p.base, key: p.local ? '' : k[p.id] };
}

const BAD_MODEL_MS = 6 * 3600_000;
const state = new Map();
function st(id) {
  if (!state.has(id)) state.set(id, { restUntil: 0, lastError: '', okCalls: 0, failedCalls: 0, lastOkAt: '', lastMs: 0, badModels: new Map(), modelRest: new Map(), day: '', today: 0 });
  return state.get(id);
}
function rest(id, ms, why) { const s = st(id); s.restUntil = Date.now() + ms; s.lastError = why; s.failedCalls++; }

async function callOne(p, ep, model, body, timeoutMs) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  const started = Date.now();
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (ep.key) headers.Authorization = `Bearer ${ep.key}`;
    if (p.id === 'openrouter') { const site = publicAppUrl(); if (site) headers['HTTP-Referer'] = site; headers['X-Title'] = 'Avatar'; }
    const res = await fetch(`${ep.base}/chat/completions`, { method: 'POST', headers, signal: ctrl.signal, body: JSON.stringify({ ...body, model }) });
    const text = await res.text();
    let data = null; try { data = JSON.parse(text); } catch {  }
    if (!res.ok) {
      const msg = String(data?.error?.message || data?.errors?.[0]?.message || data?.detail || text || res.status).slice(0, 200);
      return { ok: false, status: res.status, error: msg, retryAfter: Number(res.headers.get('retry-after')) || 0 };
    }
    const choice = data?.choices?.[0];
    if (!choice?.message) return { ok: false, status: 502, error: 'Empty answer' };
    return { ok: true, message: choice.message, usage: data.usage || null, ms: Date.now() - started };
  } catch (e) {
    return { ok: false, status: 0, error: e?.name === 'AbortError' ? 'Timed out' : String(e?.message || e).slice(0, 200) };
  } finally { clearTimeout(t); }
}

export async function chat({ messages, tools, private: isPrivate = true, temperature = 0.2, maxTokens = 1200, timeoutMs = 45000, only = null, budgetMs = 0, effort = '' } = {}) {
  const until = budgetMs > 0 ? Date.now() + budgetMs : 0;
  const tried = [];
  const body = { messages, temperature, max_tokens: maxTokens };
  if (tools?.length) { body.tools = tools; body.tool_choice = 'auto'; }
  for (const p of PROVIDERS) {
    if (only && !only.includes(p.id)) continue;
    if (isPrivate && !p.private) continue;
    const ep = endpoint(p);
    if (!ep) continue;
    const s = st(p.id);
    if (s.restUntil > Date.now()) { tried.push(`${p.id}: resting`); continue; }
    for (const model of p.models) {
      if ((s.badModels.get(model) || 0) > Date.now()) continue;
      if ((s.modelRest.get(model) || 0) > Date.now()) { tried.push(`${p.id}/${model}: at its limit`); continue; }
      const full = p.local ? Math.max(timeoutMs, 240000) : (p.timeoutMs || timeoutMs);
      const left = until ? until - Date.now() : full;
      if (left < 300) return { ok: false, error: 'No AI model answered in time', tried: [...tried, 'out of time'] };
      const send = effort && /gpt-oss/.test(model) ? { ...body, reasoning_effort: effort } : body;
      const r = await callOne(p, ep, model, send, Math.min(full, left));
      if (r.ok) {
        const day = new Date().toISOString().slice(0, 10);
        if (s.day !== day) { s.day = day; s.today = 0; }
        s.today++; s.okCalls++; s.lastOkAt = new Date().toISOString(); s.lastMs = r.ms; s.lastError = '';
        return { ok: true, message: r.message, provider: p.id, model, ms: r.ms, usage: r.usage };
      }
      tried.push(`${p.id}/${model}: ${r.status || ''} ${r.error}`);
      if (r.status === 404 || r.status === 410 || /model.*(not|does not) (exist|found)|unknown model|not a valid model|end of life|no longer available|unavailable for free/i.test(r.error)) { s.badModels.set(model, Date.now() + BAD_MODEL_MS); continue; }
      if (r.status === 400 && tools?.length && /tool/i.test(r.error)) { s.badModels.set(model, Date.now() + BAD_MODEL_MS); continue; }
      if (r.status === 401 || r.status === 403) { rest(p.id, 30 * 60000, 'Key refused'); break; }
      if (r.status === 429) { s.modelRest.set(model, Date.now() + Math.max(15000, r.retryAfter * 1000)); s.lastError = 'Free limit reached'; s.failedCalls++; continue; }
      if (r.error === 'Timed out' && left < Math.min(full, 8000)) break;
      rest(p.id, 60000, r.error); break;
    }
  }
  return { ok: false, error: 'No AI model answered', tried };
}

export function status() {
  const now = Date.now();
  const file = openFile();
  return PROVIDERS.map((p) => {
    const s = st(p.id);
    return {
      id: p.id, label: p.label, private: p.private, hasKey: !!endpoint(p), tested: s.okCalls > 0 && !s.lastError, saved: !!file[p.id], models: p.models,
      resting: s.restUntil > now ? Math.round((s.restUntil - now) / 1000) : 0,
      lastError: s.lastError, okCalls: s.okCalls, failedCalls: s.failedCalls, today: s.today, lastOkAt: s.lastOkAt, lastMs: s.lastMs,
    };
  });
}

const KEY_IDS = PROVIDERS.filter((p) => !p.local).map((p) => p.id);
const keyProblem = (v) => (typeof v !== 'string' || /\s/.test(v.trim()) || v.trim().length < 12 || v.trim().length > 400 ? 'That does not look like a key. Copy the whole key, with no spaces.' : '');
/** An empty box keeps the saved key. { remove: 'groq' } takes one key away. */
export function saveKeys(patch = {}) {
  const cur = readFile();
  const changed = [];
  if (patch.remove !== undefined) {
    if (!KEY_IDS.includes(patch.remove)) return { ok: false, status: 400, error: 'Pick the key to remove.' };
    delete cur[patch.remove];
    changed.push(patch.remove);
  }
  for (const id of KEY_IDS) {
    if (id === 'cloudflare' || patch[id] === undefined || patch[id] === '') continue;
    const bad = keyProblem(patch[id]);
    if (bad) return { ok: false, status: 400, field: id, error: `${PROVIDERS.find((p) => p.id === id).label}: ${bad}` };
    cur[id] = patch[id].trim();
    changed.push(id);
  }
  if (patch.cloudflare && (patch.cloudflare.token || patch.cloudflare.accountId)) {
    if (patch.cloudflare.token && keyProblem(patch.cloudflare.token)) return { ok: false, status: 400, field: 'cloudflare', error: `Cloudflare: ${keyProblem(patch.cloudflare.token)}` };
    if (patch.cloudflare.accountId && !/^[0-9a-f]{32}$/i.test(String(patch.cloudflare.accountId).trim())) return { ok: false, status: 400, field: 'cloudflare', error: 'Cloudflare: the account id has 32 letters and numbers.' };
    changed.push('cloudflare');
    cur.cloudflare = { ...(cur.cloudflare || {}), ...Object.fromEntries(Object.entries(patch.cloudflare).filter(([, v]) => typeof v === 'string' && v.trim()).map(([k, v]) => [k, v.trim()])) };
  }
  writeFile(cur);
  reloadKeys();
  for (const id of changed) state.delete(id); // a new key starts as not tested
  return { ok: true, providers: status().map((p) => ({ id: p.id, hasKey: p.hasKey })) };
}
