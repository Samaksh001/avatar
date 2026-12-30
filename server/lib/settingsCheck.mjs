// One small check for every settings save. A rule is
//   { label, type: 'int' | 'number' | 'flag' | 'time' | 'text' | 'url' | 'email' | 'phone' | 'days', min, max, blank }
// A wrong value stops the whole save with a 400 that names the field. Nothing is half saved.

const URL_OK = /^https?:\/\/[^\s"'<>/]+[^\s"'<>]*$/i;
const PATTERNS = {
  url: [URL_OK, 'must be a web address that starts with https://'],
  email: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'must be an email like name@example.com'],
  phone: [/^\+?[\d\s()/,-]{8,60}$/, 'must be a phone number'],
};

export function valueProblem(rule, value) {
  const say = (what) => ({ error: `${rule.label} ${what}.` });
  if (rule.type === 'flag') {
    if ([true, false, 0, 1, '0', '1'].includes(value)) return { value: rule.asNumber ? (value === true || value === 1 || value === '1' ? 1 : 0) : (value === true || value === 1 || value === '1') };
    return say('must be on or off');
  }
  if (rule.type === 'int' || rule.type === 'number') {
    const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
    if (!Number.isFinite(n) || n < rule.min || n > rule.max || (rule.type === 'int' && !Number.isInteger(n))) return say(`must be ${rule.type === 'int' ? 'a whole number' : 'a number'} from ${rule.min} to ${rule.max}`);
    return { value: n };
  }
  if (rule.type === 'days') {
    let days = value;
    if (typeof value === 'string') { try { days = JSON.parse(value); } catch { days = value.split(',').map((x) => (x.trim() ? Number(x) : NaN)); } }
    if (!Array.isArray(days) || days.length > 20 || days.some((d) => !Number.isInteger(d) || d < rule.min || d > rule.max)) return say(`must be a list of whole days from ${rule.min} to ${rule.max}, like 3, 7, 14`);
    return { value: JSON.stringify(days) };
  }
  if (value !== null && typeof value !== 'string' && typeof value !== 'number') return say('must be text');
  const text = String(value ?? '').trim();
  if (!text) return rule.blank === false ? say('cannot be empty') : { value: '' };
  if (text.length > (rule.max || 300)) return say(`is too long (at most ${rule.max || 300} letters)`);
  if (rule.type === 'time') return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? { value: text } : say('must be a time like 09:30');
  const p = PATTERNS[rule.type];
  return p && !p[0].test(text) ? say(p[1]) : { value: text };
}

/** Returns the patch with checked values. Fields without a rule are left out, unless keepOthers. */
export function checkSettings(patch, rules, { keepOthers = false } = {}) {
  const input = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
  const out = keepOthers ? { ...input } : {};
  for (const [field, rule] of Object.entries(rules)) {
    if (!Object.hasOwn(input, field) || input[field] === undefined) continue;
    const r = valueProblem(rule, input[field]);
    if (r.error) throw Object.assign(new Error(r.error), { status: 400, field });
    out[field] = r.value;
  }
  return out;
}
