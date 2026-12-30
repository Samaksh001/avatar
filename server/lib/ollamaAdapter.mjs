import { getAiSettings } from './aiSettings.mjs';
import * as Cloud from './llmGateway.mjs';
const CLOUD_PRIVATE = ['groq', 'cerebras', 'sambanova', 'github', 'nvidia', 'cloudflare'];
const cloudReady = () => { try { return Cloud.status().some((p) => CLOUD_PRIVATE.includes(p.id) && p.hasKey && !p.resting); } catch { return false; } };
async function cloudText(prompt, { json = false, timeoutMs = 25000 } = {}) {
  const messages = json
    ? [{ role: 'system', content: 'Reply with one compact JSON object only. No explanation, no code fences.' }, { role: 'user', content: prompt }]
    : [{ role: 'user', content: prompt }];
  const r = await Cloud.chat({ messages, private: true, only: CLOUD_PRIVATE, temperature: 0, maxTokens: json ? 300 : 700, timeoutMs });
  if (!r.ok) return null;
  return String(r.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim() || null;
}
function parseJson(text) {
  if (!text) return null;
  const t = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch { const m = t.match(/\{[\s\S]*\}/); try { return m ? JSON.parse(m[0]) : null; } catch { return null; } }
}

let _cfg = null, _cfgAt = 0;
function cfg() {
  const now = Date.now();
  if (_cfg && now - _cfgAt < 5000) return _cfg;
  _cfg = getAiSettings();
  _cfgAt = now;
  return _cfg;
}

let _availCache = null, _availAt = 0, _availUrl = null;
async function probeReachable(url) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 1500);
    const res = await fetch(`${url}/api/tags`, { signal: ctrl.signal });
    clearTimeout(t);
    return res.ok;
  } catch { return false; }
}
async function localAvailable() {
  const c = cfg();
  const now = Date.now();
  if (_availCache !== null && _availUrl === c.url && now - _availAt < 30000) return _availCache;
  _availCache = await probeReachable(c.url);
  _availUrl = c.url;
  _availAt = now;
  return _availCache;
}
export async function isAvailable() {
  const c = cfg();
  if (!c.enabled) return false; 
  return (await localAvailable()) || cloudReady();
}

/** Only the AI on this PC, by its own answer. A saved key for an outside service does not count. */
export async function isLocalRunning() { return !!cfg().enabled && localAvailable(); }
export const localModel = () => cfg().model;
/** The outside AI services with a saved key. "working" only after one of them has really answered. */
export function outsideServices() {
  try {
    return Cloud.status().filter((p) => p.hasKey && p.id !== 'ollama')
      .map((p) => ({ label: p.label, state: p.tested ? 'working' : p.lastError ? 'not answering' : 'not checked' }));
  } catch { return []; }
}

const KEEP_ALIVE = '30m';

async function generateJson(prompt) {
  if (!(await localAvailable())) return parseJson(await cloudText(prompt, { json: true }));
  const c = cfg();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), c.timeoutMs);
  try {
    const res = await fetch(`${c.url}/api/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
      body: JSON.stringify({ model: c.model, prompt, stream: false, format: 'json', keep_alive: KEEP_ALIVE, options: { temperature: c.temperature } }),
    });
    clearTimeout(t);
    if (!res.ok) return null;
    const data = await res.json();
    try { return JSON.parse(data.response || '{}'); } catch { return null; }
  } catch { clearTimeout(t); return null; }
}

export async function classifyIntent(question, intents) {
  if (!(await isAvailable())) return null;
  const list = intents.map((i) => `- ${i.id}: ${i.label}`).join('\n');
  const prompt = `You are an intent classifier for a distributor business-intelligence tool. `
    + `Pick the SINGLE best-matching intent id for the user's question — ONLY if it's a genuinely close match. `
    + `If nothing fits well, reply "none". Do not force-pick the closest-sounding option when the underlying topic is actually different — a wrong pick is worse than admitting you don't know.\n\n`
    + `Example 1 — Question: "who has falling sales" -> matches falling_sales_salesmen -> {"intent":"falling_sales_salesmen"}\n`
    + `Example 2 — Question: "which stock item has top sales in Ajmer" with no product-sales intent available -> no real match -> {"intent":"none"}\n\n`
    + `Reply ONLY with compact JSON: {"intent":"<id or none>"}. Do not explain.\n\n`
    + `Intents:\n${list}\n\nQuestion: ${question}`;
  const parsed = await generateJson(prompt);
  const id = (parsed?.intent || '').trim();
  if (!id || id === 'none') return null;
  return intents.some((i) => i.id === id) ? id : null;
}

export async function normaliseOrderLine(rawLine, { trainingContext = '' } = {}) {
  if (!(await isAvailable())) return null;
  const prompt = `You are correcting a distributor's messy handwritten-style order line for an Indian electrical-goods company (LED lights, wire, switches, appliances). `
    + `Fix obvious spelling/phonetic typos in the product name (e.g. "beem"->"beam", "wyre"->"wire", "elegans"->"elegance", "onemm"->"1mm"). `
    + `Keep spec tokens like "9w", "6k", "16A", "1mm" as-is. Extract the quantity and unit if present.\n\n`
    + `Example: "hi beem pixl 3" -> {"product":"high beam pixel","qty":3,"unit":null}\n\n`
    + (trainingContext ? `Validated local vocabulary notes (helpful only; never invent an item):\n${String(trainingContext).slice(0, 1600)}\n\n` : '')
    + `Reply ONLY with compact JSON: {"product":"...","qty":<number or null>,"unit":"<unit or null>"}.\n\nLine: ${rawLine}`;
  const parsed = await generateJson(prompt);
  if (!parsed || typeof parsed.product !== 'string') return null;
  return { product: parsed.product.trim(), qty: parsed.qty ?? null, unit: parsed.unit || null };
}

export async function generateText(prompt, { timeoutMs } = {}) {
  if (!(await isAvailable())) return null;
  if (!(await localAvailable())) return cloudText(prompt, { timeoutMs: Number(timeoutMs) || 25000 });
  const c = cfg();
  const to = Number(timeoutMs) || c.timeoutMs;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), to);
  try {
    const res = await fetch(`${c.url}/api/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
      body: JSON.stringify({ model: c.model, prompt, stream: false, keep_alive: KEEP_ALIVE, options: { temperature: Math.min(c.temperature, 0.4) } }),
    });
    clearTimeout(t);
    if (!res.ok) return null;
    const data = await res.json();
    const out = String(data.response || '').trim();
    return out || null;
  } catch { clearTimeout(t); return null; }
}

export function config() {
  const c = cfg();
  if (_availCache === false && cloudReady()) return { url: 'free cloud models', model: 'NVIDIA / Groq / Cloudflare' };
  return { url: c.url, model: c.model };
}

const KEEP_WARM_INTERVAL_MS = 20 * 60 * 1000;
let _keepWarmTimer = null;
let _keepWarmInFlight = false;
async function keepWarmPing() {
  if (_keepWarmInFlight) return;
  _keepWarmInFlight = true;
  try {
    const c = cfg();
    if (!c.enabled) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), c.timeoutMs);
    try {
      await fetch(`${c.url}/api/generate`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ model: c.model, prompt: 'OK', stream: false, keep_alive: KEEP_ALIVE, options: { temperature: 0, num_predict: 1 } }),
      });
    } finally { clearTimeout(t); }
  } catch {  }
  finally { _keepWarmInFlight = false; }
}
export function startKeepWarm() {
  if (_keepWarmTimer) return;
  keepWarmPing();
  _keepWarmTimer = setInterval(keepWarmPing, KEEP_WARM_INTERVAL_MS);
}

export async function listModels(url) {
  const target = url || cfg().url;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    const res = await fetch(`${target}/api/tags`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.models || []).map((m) => m.name).filter(Boolean);
  } catch { return []; }
}

export async function gatewayStatus() {
  const c = getAiSettings();
  const reachable = await probeReachable(c.url);
  const models = reachable ? await listModels(c.url) : [];
  return {
    enabled: c.enabled,
    url: c.url,
    model: c.model,
    timeoutMs: c.timeoutMs,
    temperature: c.temperature,
    reachable,
    active: c.enabled && reachable,
    models,
    modelPulled: models.length === 0 ? null : models.some((m) => m === c.model || m.split(':')[0] === c.model.split(':')[0]),
  };
}

export async function testGenerate({ prompt, model, timeoutMs } = {}) {
  const c = getAiSettings();
  const useModel = (model && String(model).trim()) || c.model;
  const to = Number(timeoutMs) || c.timeoutMs;
  if (!prompt || !String(prompt).trim()) return { ok: false, error: 'Prompt is empty', model: useModel };
  const started = Date.now();
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), to);
  try {
    const res = await fetch(`${c.url}/api/generate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
      body: JSON.stringify({ model: useModel, prompt: String(prompt), stream: false, keep_alive: KEEP_ALIVE, options: { temperature: c.temperature } }),
    });
    clearTimeout(t);
    const ms = Date.now() - started;
    if (!res.ok) return { ok: false, error: `Ollama HTTP ${res.status}`, model: useModel, ms };
    const data = await res.json();
    return { ok: true, model: useModel, ms, response: String(data.response ?? ''), evalCount: data.eval_count ?? null };
  } catch (e) {
    clearTimeout(t);
    const ms = Date.now() - started;
    return { ok: false, error: e.name === 'AbortError' ? `Timed out after ${to}ms (model may be cold-loading — try again)` : String(e.message || e), model: useModel, ms };
  }
}
