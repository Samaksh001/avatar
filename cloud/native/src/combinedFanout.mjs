function stubFor(env, companyId) {
  if (!env.NATIVE_EDGE_SHARED_SECRET) throw new Error('Internal cloud authorization is not configured');
  return env.AVATAR_COMPANY_HOT.get(env.AVATAR_COMPANY_HOT.idFromName(companyId));
}

export async function identityAuthorizeCombined(env, request, { requireCapability } = {}) {
  if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) throw new Error('Identity service is not configured');
  const headers = new Headers({ 'content-type': 'application/json', 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET });
  const cookie = request.headers.get('cookie');
  if (cookie) headers.set('cookie', cookie);
  const stub = env.AVATAR_IDENTITY.get(env.AVATAR_IDENTITY.idFromName('avatar-identity-v1'));
  const response = await stub.fetch(new Request('https://avatar.internal/identity/combined/authorize', { method: 'POST', headers, body: JSON.stringify({ requireCapability }) }));
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) throw Object.assign(new Error(String(payload?.error || 'Combined authorization failed')), { status: response.status || 401 });
  return payload;
}

export async function fanOutCombined(env, request, perCompany) {
  const authorization = await identityAuthorizeCombined(env, request);
  if (!authorization.companies.length) throw Object.assign(new Error('No companies are registered for this account\'s Combined view yet'), { status: 403 });
  const actor = authorization.actor;
  const settled = await Promise.all(authorization.companies.map(async (companyId) => {
    try { return { companyId, ok: true, result: await perCompany(companyId, actor) }; }
    catch (error) { return { companyId, ok: false, error: String(error?.message || error) }; }
  }));
  return { companies: authorization.companies, actor, settled };
}

const KEY_CANDIDATES = ['label', 'name'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function monthOrder(label) {
  const match = /^([A-Z][a-z]{2}) (\d{4})$/.exec(String(label ?? ''));
  return match && MONTH_NAMES.includes(match[1]) ? Number(match[2]) * 12 + MONTH_NAMES.indexOf(match[1]) : null;
}
function keyFieldOf(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  return KEY_CANDIDATES.find((k) => k in x) || null;
}
function deepMergeTwo(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a + b;
  if (Array.isArray(a) && Array.isArray(b)) {
    const keyField = a.length && b.length ? (keyFieldOf(a[0]) && a.every((x) => keyFieldOf(x) === keyFieldOf(a[0])) ? keyFieldOf(a[0]) : null) : null;
    if (keyField && b.every((x) => keyFieldOf(x) === keyField)) {
      const map = new Map(a.map((item) => [item[keyField], item]));
      for (const item of b) map.set(item[keyField], map.has(item[keyField]) ? deepMergeTwo(map.get(item[keyField]), item) : item);
      const merged = [...map.values()];
      if (merged.every((row) => monthOrder(row[keyField]) !== null)) return merged.sort((x, y) => monthOrder(x[keyField]) - monthOrder(y[keyField]));
      const numericFields = Object.keys(merged[0] || {}).filter((k) => k !== keyField && merged.every((row) => typeof row[k] === 'number'));
      if (numericFields.length === 1) merged.sort((x, y) => y[numericFields[0]] - x[numericFields[0]]);
      return merged;
    }
    return [...a, ...b];
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const out = { ...a };
    for (const key of Object.keys(b)) out[key] = key in out ? deepMergeTwo(out[key], b[key]) : b[key];
    return out;
  }
  return a ?? b;
}
export function mergeCombinedDashboardResults(results) {
  if (!results.length) return null;
  return results.reduce((acc, cur) => deepMergeTwo(acc, cur));
}

export async function fanOutCompanyRequest(env, request, { compatPath, buildBody, method = 'POST' }) {
  return fanOutCombined(env, request, async (companyId, actor) => {
    const stub = stubFor(env, companyId);
    const { pathname, body } = buildBody(companyId);
    const rawBody = JSON.stringify({ pathname, body: { ...body, firm: companyId }, actor });
    const headers = new Headers({ 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET, 'content-type': 'application/json' });
    const response = await stub.fetch(new Request(`https://avatar.internal${compatPath}`, { method, headers, body: rawBody }));
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(String(payload?.error || `${compatPath} failed for ${companyId}`));
    return payload;
  });
}
