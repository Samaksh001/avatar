import { firmShort, hasOwnBrand, mentionsOwnBrand } from './companyProfileCore.mjs';

const GENERIC = new Set(['testing', 'test', 'demo', 'new', 'old', 'pvt', 'private', 'ltd', 'limited', 'llp', 'co', 'company', 'the', 'and', 'of', 'm', 's', 'ms', 'firm']);
const CUSTOMER_BEFORE = new Set(['to', 'ko', 'from', 'se']);
const tokens = (text) => [...String(text || '').matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map((m) => ({ word: m[0].toLowerCase(), at: m.index, end: m.index + m[0].length }));

// A short name ("ZEN") counts only when the next word is an ordinary word of a question: "Pearl Electricals" is a shop, "Pearl sales" the company.
const ASKING = new Set(('sale sales sold bikri purchase purchases profit munafa loss stock dues due outstanding overdue baki baaki balance cash bank expenses kharch collection receipts returns orders targets salesman salesmen bills '
  + 'this last today yesterday aaj kal is pichle month year week quarter ki ka ke ko mein me in for on and or vs versus with than how what kitna kitni kitne top best report company firm').split(' '));
function matchShort(qTokens, name, shown) {
  const short = tokens(shown).map((t) => t.word);
  if (!short.length || short.join('').length < 3 || (hasOwnBrand() && mentionsOwnBrand(short.join(' ')))) return null;
  for (let i = 0; i + short.length <= qTokens.length; i += 1) {
    const next = qTokens[i + short.length]?.word;
    if (short.every((w, n) => qTokens[i + n].word === w) && (!next || ASKING.has(next) || /[\u0900-\u097f]|^\d/.test(next))) return { from: i, to: i + short.length - 1, score: short.length, full: false };
  }
  return null;
}

function matchOne(qTokens, name) {
  const nameWords = tokens(name).map((t) => t.word);
  const core = nameWords.filter((w) => !GENERIC.has(w));
  if (!core.length) return null;
  const coreSet = new Set(core);
  let best = null;
  for (let i = 0; i < qTokens.length; i += 1) {
    const initials = core.map((w) => w[0]).join('');
    if (initials.length >= 3 && qTokens[i].word === initials) {
      const hit = { from: i, to: i, score: core.length, full: true };
      if (!best || hit.score > best.score) best = hit;
      continue;
    }
    if (qTokens[i].word !== core[0]) continue;
    const seen = new Set(); let j = i;
    while (j < qTokens.length && (coreSet.has(qTokens[j].word) || (qTokens[j].word === 'and' && coreSet.has(qTokens[j + 1]?.word)))) { if (coreSet.has(qTokens[j].word)) seen.add(qTokens[j].word); j += 1; }
    while (j < qTokens.length && GENERIC.has(qTokens[j].word) && nameWords.includes(qTokens[j].word)) j += 1;
    const hit = { from: i, to: j - 1, score: seen.size, full: seen.size === core.length };
    // A name of one word is taken as the company too, unless it is also our brand: "sales of Orchid" asks for the brand.
    const oneWord = core.length === 1 && core[0].length >= 3 && !(hasOwnBrand() && mentionsOwnBrand(core[0]));
    if ((hit.score >= 2 || oneWord) && (!best || hit.score > best.score)) best = hit;
  }
  return best;
}

export function companyNamedIn(question, companies = []) {
  const qTokens = tokens(question);
  const hits = [];
  for (const company of companies) {
    const hit = matchOne(qTokens, company.name) || matchShort(qTokens, company.name, firmShort(company.name)) || matchShort(qTokens, company.name, firmShort(company.name, { firms: {} }));
    if (!hit) continue;
    if (hit.from > 0 && CUSTOMER_BEFORE.has(qTokens[hit.from - 1].word)) continue;
    hits.push({ company, ...hit });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b.score - a.score || Number(b.full) - Number(a.full));
  const top = hits.filter((h) => h.score === hits[0].score);
  const span = hits[0];
  const text = String(question);
  const start = qTokens[span.from].at; const end = qTokens[span.to].end;
  return {
    company: top.length === 1 ? top[0].company : null,
    ambiguous: top.length > 1 ? top.map((h) => h.company) : null,
    phrase: text.slice(start, end),
    stripped: `${text.slice(0, start)}${text.slice(end)}`.replace(/\s{2,}/g, ' ').trim(),
  };
}

export function chooseCompanyForQuestion(question, { current, companies = [] } = {}) {
  const named = companyNamedIn(question, companies);
  if (!named) return { companyId: current, named: null };
  if (named.company) return { companyId: named.company.id, named, switched: named.company.id !== current };
  const keep = named.ambiguous.find((c) => c.id === current);
  if (keep) return { companyId: current, named: { ...named, company: keep } };
  if (current && current !== '__combined__') return { companyId: current, named: null };
  return { companyId: null, named, needsChoice: true };
}

export function companyNote(named, { switched } = {}) {
  if (!named?.company) return null;
  return switched
    ? `Read "${named.phrase}" as the company ${named.company.name}, so this answer is from its books.`
    : `Read "${named.phrase}" as the company ${named.company.name}.`;
}

export function withCompanyNote(answer, pick) {
  const note = companyNote(pick?.named, { switched: pick?.switched });
  if (!note || !answer || answer.ok === false || answer.failed) return answer;
  return { ...answer, answeredFor: pick.named.company.name, dataSource: answer.dataSource ? `${note} ${answer.dataSource}` : note };
}

export function whichCompanyAnswer(named) {
  const names = named.ambiguous.map((c) => c.name);
  return {
    ok: true, matchedIntent: 'which_company', confidence: 'None', noNarrate: true,
    insight: `"${named.phrase}" could be ${names.slice(0, -1).join(', ')} or ${names.at(-1)}. Pick the company at the top of the screen, or name it in full, and ask again.`,
    supportingData: [], suggestedAction: null, dataSource: null,
  };
}
