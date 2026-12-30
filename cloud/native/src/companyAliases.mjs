export function companyAliases(env) {
  const map = new Map();
  for (const pair of String(env?.NATIVE_COMPANY_ALIASES || '').split(/[\s,]+/)) {
    const [from, to] = pair.split('=').map((part) => (part || '').trim());
    if (from && to) map.set(from, to);
  }
  return map;
}

export const currentCompany = (aliases, id) => (aliases && aliases.get(id)) || id;
