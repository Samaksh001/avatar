
const MARK = 'AVATAR_UNDER_TEST';

export function underTest() {
  if (typeof process === 'undefined') return false;
  return process.env?.[MARK] === '1' || process.env?.NODE_ENV === 'test' || /\.test\.m?js$/i.test(String(process.argv?.[1] || ''));
}

if (underTest()) process.env[MARK] = '1';

function hostOf(url) {
  try { return new URL(String(url)).host; } catch { return 'the network'; }
}

async function refusedFetch(url) {
  throw new Error(`Tests never reach ${hostOf(url)} (testRun.mjs): pass a fake fetch.`);
}

export function safeFetch(fetchImpl = globalThis.fetch) {
  return underTest() && fetchImpl === globalThis.fetch ? refusedFetch : fetchImpl;
}
