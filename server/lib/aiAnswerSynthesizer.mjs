import * as Ollama from './ollamaAdapter.mjs';
import { profile, sellsElectrical } from './companyProfileCore.mjs';

function scanNumbers(s) {
  const out = [];
  const str = String(s == null ? '' : s);
  const re = /(₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(%)?/gi;
  let m;
  while ((m = re.exec(str)) !== null) {
    const digits = m[2];
    const norm = digits.replace(/,/g, '');
    const val = Number(norm);
    if (!Number.isFinite(val)) continue;
    const digitIndex = m.index + m[0].indexOf(digits);
    out.push({ raw: digits, norm, val, currency: !!m[1], percent: !!m[3], index: digitIndex, end: digitIndex + digits.length });
  }
  return out;
}

export function buildFactSet(facts) {
  const parts = [];
  const walk = (v) => {
    if (v == null) return;
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (typeof v === 'object') { Object.keys(v).forEach((k) => walk(v[k])); return; }
    parts.push(String(v));
  };
  walk(facts);
  const blob = parts.join(' | ');
  const nums = scanNumbers(blob);
  const normSet = new Set(nums.map((n) => n.norm));
  const values = nums.map((n) => n.val);
  for (const v of values) { normSet.add(String(Math.round(v))); normSet.add(String(Math.trunc(v))); }
  const { set: derived, values: derivedValues } = derivedSet(values);
  return { normSet, values, blob, derived, derivedValues };
}

const MAX_DERIVE_VALUES = 40;
function derivedSet(values) {
  const out = new Set();
  const list = [];
  const distinct = [...new Set(values)].slice(0, MAX_DERIVE_VALUES);
  const add = (n) => {
    if (!Number.isFinite(n) || n < 0) return;
    out.add(String(Math.round(n)));
    out.add(String(Math.trunc(n)));
    out.add(String(Math.round(n * 10) / 10));
    list.push(n);
  };
  for (let i = 0; i < distinct.length; i += 1) {
    for (let j = i + 1; j < distinct.length; j += 1) {
      const a = distinct[i];
      const b = distinct[j];
      add(Math.abs(a - b));
      add(a + b);
      if (b !== 0) add((a / b) * 100);
      if (a !== 0) add((b / a) * 100);
    }
  }
  return { set: out, values: list };
}

const near = (a, b, tol) => b !== 0 && Math.abs(a - b) / Math.abs(b) <= tol;
const SCALE_WORD = /^\s*(?:crore|cr\b|karod|lakhs?|lac|laakh|thousand|k\b|hazaar)/i;

const SCALES = [
  { re: /(\d+(?:\.\d+)?)\s*(?:crore|cr\b|karod)/gi, mult: 1e7 },
  { re: /(\d+(?:\.\d+)?)\s*(?:lakhs?|lac|laakh)/gi, mult: 1e5 },
  { re: /(\d+(?:\.\d+)?)\s*(?:thousand|k\b|hazaar)/gi, mult: 1e3 },
];

function accountedFor(tok, factSet, scaleFollowing) {
  if (factSet.normSet.has(tok.norm)) return true;                    
  const derived = factSet.derived;
  if (tok.percent) {
    for (const v of factSet.values) {
      if (Math.round(v) === Math.round(tok.val)) return true;        
      if (Math.round(v * 10) === Math.round(tok.val * 10)) return true;
    }
    if (derived && (derived.has(String(Math.round(tok.val))) || derived.has(String(Math.round(tok.val * 10) / 10)))) return true;
    return false;                                                    
  }
  if (scaleFollowing) return false;                                  
  if (derived && derived.has(String(Math.round(tok.val)))) return true;
  if (!tok.currency && Number.isInteger(tok.val) && tok.val >= 0 && tok.val <= 10) return true; 
  if (Number.isInteger(tok.val) && tok.val >= 1990 && tok.val <= 2099) return true;             
  return false;
}

export function verifyGrounded(text, factSet) {
  const s = String(text || '');
  const consumed = []; 
  for (const { re, mult } of SCALES) {
    re.lastIndex = 0; let m;
    while ((m = re.exec(s)) !== null) {
      const written = m[1];
      const decimals = written.includes('.') ? written.split('.')[1].length : 0;
      const roundsTo = (v) => Number((v / mult).toFixed(decimals)) === Number(written);
      if (factSet.values.some(roundsTo)) consumed.push([m.index, re.lastIndex]);
    }
  }
  const inConsumed = (i) => consumed.some(([a, b]) => i >= a && i < b);
  const offenders = [];
  for (const tok of scanNumbers(s)) {
    if (inConsumed(tok.index)) continue;
    const scaleFollowing = SCALE_WORD.test(s.slice(tok.end, tok.end + 10));
    if (!accountedFor(tok, factSet, scaleFollowing)) offenders.push(tok.raw);
  }
  return { ok: offenders.length === 0, offenders };
}

const persona = () => `You are the sharp, trusted in-house data analyst for ${profile().app.name}, an Indian ${profile().company.trade || 'electrical-goods'} distributor${sellsElectrical() ? ' (LED lights, wire, switches, fans, appliances)' : ''}. You are talking to the owner.`;

const RULES = `Rules:
- Every figure must come from FACTS, or be a plain difference, sum or share of two figures in FACTS (e.g. the gap between billing and receipts, or what share one is of the other). Never invent, estimate or guess anything else. You MAY round in words ("about 3.6 crore", "roughly 68 thousand").
- Sound like a smart colleague, not a report. Lead with the direct answer, then a sharp takeaway or next step the FACTS support.
- Answer the question that was actually asked. If they ask whether to worry, say yes or no and why. If they ask what to do, say what to do. If they ask something the FACTS cannot settle, say plainly what is missing and answer the part you can.
- 2 to 5 sentences, plain prose. No headings, no bullet dumps, no restating the question.
- Indian number style (lakh/crore); ₹ for money. Write in the language named under LANGUAGE, and only that.
- Never mention "FACTS", "data", "the report", "handler", or that you looked anything up. Just talk.
- You only answer. You cannot prepare, attach, export, send or save any file, sheet or report, so never say you did. If they asked for Excel and FACTS name a way to get it, repeat that way.`;

const ACTION_CLAIM_RES = [
  /\b(?:i|we|i've|we've|i'll|we'll|let me|here(?:'s| is| are))\b[^.!?\n]{0,80}?\b(?:prepared|prepare|created|create|made|generated|exported|export|attached|attach|sent|send|shared|emailed|saved|compiled|put together|built)\b[^.!?\n]{0,80}?\b(?:excel|sheets?|spreadsheet|files?|pdf|csv|xlsx|report|document|attachment|download)\b/i,
  /\b(?:excel|sheet|spreadsheet|file|pdf|csv|xlsx|report|attachment|download)\b[^.!?\n]{0,40}?\b(?:is|are|has been|have been)\s+(?:ready|attached|prepared|created|sent|shared|generated)\b/i,
  /\b(?:bana\s+(?:diya|di|diye)|bhej\s+(?:diya|di|diye)|attach\s+kar\s+(?:diya|di)|taiyar\s+(?:kar\s+)?(?:diya|di|hai))\b/i,
];
export function withoutActionClaims(text) {
  const sentences = String(text || '').split(/(?<=[.!?।])\s+/);
  const kept = sentences.filter((s) => !ACTION_CLAIM_RES.some((re) => re.test(s)));
  return kept.join(' ').trim();
}

function factsBlock(result, range, periodLabel) {
  const lines = [];
  if (result.insight) lines.push(result.insight);
  const rows = Array.isArray(result.supportingData) ? result.supportingData.slice(0, 12) : [];
  for (const r of rows) {
    if (r == null) continue;
    if (typeof r === 'object') lines.push('- ' + Object.entries(r).map(([k, v]) => `${k}: ${v}`).join(', '));
    else lines.push('- ' + String(r));
  }
  if (result.suggestedAction) lines.push('Suggested next step: ' + result.suggestedAction);
  if (range && periodLabel) lines.push('Period: ' + periodLabel);
  return lines.join('\n');
}

function historyBlock(history) {
  const turns = (history || []).filter((h) => h && h.q && h.a).slice(-2);
  if (!turns.length) return '';
  return '\nEarlier in this chat (for context only, do not repeat):\n'
    + turns.map((t) => `Owner asked: ${t.q}\nYou answered: ${t.a}`).join('\n') + '\n';
}

const DEVANAGARI = /[ऀ-ॿ]/;
const HINGLISH = /\b(kya|kitna|kitne|kitni|hai|hain|mujhe|mera|meri|batao|bataiye|kab|nahi|nahin|wala|wali|abhi|kaun|kaunsa|chahiye|karo|kaise|kyun|aur|ka|ki|ke)\b/i;
export function replyLanguage(question) {
  const q = String(question || '');
  if (DEVANAGARI.test(q)) return 'Hindi, in Devanagari script';
  if (HINGLISH.test(q)) return 'Hinglish (Hindi words written in English letters, never Devanagari)';
  return 'English (never Hindi, never Devanagari)';
}
export const inRightScript = (text, question) => DEVANAGARI.test(String(question || '')) || !DEVANAGARI.test(String(text || ''));

export async function synthesizeAnswer({ question, result, history, range, periodLabel, ollama = Ollama } = {}) {
  if (!result || !result.insight) return null;
  if (!(await ollama.isAvailable())) return null;
  const facts = factsBlock(result, range, periodLabel);
  const factSet = buildFactSet([result.insight, result.supportingData, result.suggestedAction, periodLabel]);
  const base = `${persona()}\n\nThe owner asked a question and you have ALREADY looked up the exact answer in the real accounts. Write your reply.\n\n${RULES}\n${historyBlock(history)}\nLANGUAGE: ${replyLanguage(question)}\nQUESTION: ${question}\n\nFACTS (the real figures — your single source of truth):\n${facts}\n\nYour reply:`;
  let out = await ollama.generateText(base, { timeoutMs: 45000 });
  if (out && !inRightScript(out, question)) out = await ollama.generateText(`${base}\n\nYour previous attempt was in the wrong language. Write it in ${replyLanguage(question)}.`, { timeoutMs: 45000 });
  if (out && !inRightScript(out, question)) return null;
  if (out) {
    const v = verifyGrounded(out, factSet);
    if (v.ok) return clean(out);
    const retry = `${base}\n\nYour previous attempt was: "${out}"\nThat used ${JSON.stringify(v.offenders)}, which is NOT in FACTS. Rewrite using ONLY figures that appear in FACTS. Do not introduce any other number.`;
    const second = await ollama.generateText(retry, { timeoutMs: 45000 });
    if (second && inRightScript(second, question) && verifyGrounded(second, factSet).ok) return clean(second);
    const wordy = `${base}\n\nWrite the answer WITHOUT any numbers at all except ones copied exactly from FACTS. If you are unsure a figure is in FACTS, describe it in words instead ("well behind", "most of the value") and write no digits for it.`;
    const third = await ollama.generateText(wordy, { timeoutMs: 45000 });
    if (third && inRightScript(third, question) && verifyGrounded(third, factSet).ok) return clean(third);
  }
  return null; 
}

export async function synthesizeFromSnapshot({ question, snapshot, history, ollama = Ollama } = {}) {
  if (!(await ollama.isAvailable())) return null;
  const blocks = (snapshot || []).filter((s) => s && s.result && s.result.insight);
  if (!blocks.length) return null;
  const facts = blocks.map((s) => `# ${s.label}\n${factsBlock(s.result)}`).join('\n\n');
  const factSet = buildFactSet(blocks.map((s) => [s.result.insight, s.result.supportingData, s.result.suggestedAction]));
  const prompt = `${persona()}\n\nThe owner asked a question that doesn't map to a single standard report, so here is a live snapshot of the business. Answer the owner directly from it.\n\n${RULES}\n- If the snapshot genuinely doesn't contain what they asked, say so in one line and suggest a sharper question — do NOT make anything up.\n${historyBlock(history)}\nLANGUAGE: ${replyLanguage(question)}\nQUESTION: ${question}\n\nBUSINESS SNAPSHOT (your only source of figures):\n${facts}\n\nYour reply:`;
  const out = await ollama.generateText(prompt, { timeoutMs: 45000 });
  const insight = out && inRightScript(out, question) && verifyGrounded(out, factSet).ok ? clean(out) : null;
  return insight ? { insight } : null;
}

function clean(s) {
  const text = withoutActionClaims(regroupIndianDigits(
    String(s).replace(/^\s*(?:reply|answer|response)\s*:\s*/i, '').replace(/^["'\s]+|["'\s]+$/g, '').trim()
  ));
  return text || null;
}

function regroupIndianDigits(text) {
  return String(text).replace(/\d[\d,]*\d|\d/g, (match) => {
    if (!match.includes(',')) return match;
    const digits = match.replace(/,/g, '');
    if (digits.length <= 3) return digits;
    const last3 = digits.slice(-3);
    const rest = digits.slice(0, -3);
    return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
  });
}
