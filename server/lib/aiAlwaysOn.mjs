import { chat as realChat, status as realStatus } from './llmGateway.mjs';
import { HOW_ASK, PROMISE, latin } from './shopCounter.mjs';

const OUTSIDE = ['gemini', 'mistral', 'openrouter'];
const OURS = /\b(order\w*|bill\w*|invoice|payment|paid|pay|paisa|paise|paisey|udhaar|udhar|baki|bakaya|balance|khata|ledger|statement|hisa+b|credit|due|promise|cheque|gst|pan|aadhaar|bank|upi|rate|rates|price|cost|kitne|kitna|kitni|bhav|daam|discount|scheme|offer|complaint|return|wapas|dispatch\w*|deliver\w*|transport|lr|salesman|office|dukaan|dukan|shop|customer|grahak|naam|name|address|pata|phone|mobile|number|whatsapp|otp|password|login|points|account|mujhe|hamara|hamari|humara|mera naam|bhai|sir ka|seth|ji ka)\b/i;
export function mayGoOutside(question) {
  const q = String(question || '').trim(); const l = latin(q);
  return q.length >= 8 && q.length <= 200 && HOW_ASK.test(l) && !OURS.test(l) && !/\d[\d\s-]{3,}\d/.test(l) && !/[@/\\]|www|http/i.test(q);
}
const MONEY = /₹|\brs\.?\s*\d|\brupees?\b|\brupay|\d\s*\/-/i;
export async function generalHelp(question, { hi = true, otherBrands = [], chat = realChat } = {}) {
  if (!mayGoOutside(question)) return null;
  const system = `You answer electrical shopkeepers in India about how electrical goods work, how to choose them and simple fault finding.
Reply in at most 4 short sentences, in ${/[ऀ-ॿ]/.test(question) ? 'Hindi (Devanagari)' : hi ? 'Hinglish written in English letters' : 'simple English'}. Say "aap", never "tum".
Never mention a price, a brand or company, an offer, a warranty, delivery or stock. Never promise anything. If it involves live wires or a burning smell, say to switch off the supply and call an electrician. If you are not sure, reply only: NOT SURE`;
  const r = await chat({ messages: [{ role: 'system', content: system }, { role: 'user', content: String(question).trim() }], private: false, only: OUTSIDE, temperature: 0.3, maxTokens: 700, budgetMs: 9000 });
  if (!r.ok) return null;
  const text = String(r.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/\*\*/g, '').trim();
  const l = latin(text).toLowerCase();
  if (!text || text.length > 900 || /not sure/i.test(text) || MONEY.test(text) || PROMISE.test(l)) return null;
  if (otherBrands.some((b) => String(b).length > 2 && new RegExp(`\\b${String(b).toLowerCase().replace(/[^a-z0-9 ]/g, '.')}\\b`).test(l))) return null;
  return { reply: text, provider: r.provider, model: r.model, usage: r.usage || null };
}

const EVERY = 15 * 60_000;
export function makeWatch({ notify, chat = realChat, status = realStatus, now = () => Date.now() }) {
  let misses = 0, told = false, since = 0;
  return async function look() {
    const list = status().filter((p) => p.private && p.hasKey && p.id !== 'ollama');
    let ok = list.some((p) => p.lastOkAt && now() - Date.parse(p.lastOkAt) < EVERY);
    if (!ok) ok = (await chat({ messages: [{ role: 'user', content: 'Reply with the word OK.' }], private: true, maxTokens: 60, timeoutMs: 25_000, budgetMs: 60_000, effort: 'low' })).ok;
    if (ok) {
      if (told) notify({ title: 'The AI is answering again', message: `It was down for about ${Math.max(1, Math.round((now() - since) / 60_000))} minutes.` });
      misses = 0; told = false; return true;
    }
    if (!misses++) since = now();
    if (misses >= 2 && !told) {
      told = true;
      notify({ title: 'The AI is not answering', priority: 'High', message: `${list.map((p) => `${p.label}: ${p.lastError || 'no answer'}`).join('. ') || 'No AI key is set'}. Shops still get rates, orders and Learn answers. It tries again by itself every 15 minutes.` });
    }
    return false;
  };
}
export function startWatch(notify) {
  const look = makeWatch({ notify }); let busy = false;
  const run = async () => { if (busy) return; busy = true; try { await look(); } catch (e) { console.warn('AI watch:', e?.message || e); } finally { busy = false; } };
  setTimeout(run, 5 * 60_000).unref();
  setInterval(run, EVERY).unref();
}
