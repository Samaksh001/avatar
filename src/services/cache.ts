const store = new Map<string, { ts: number; value: Promise<any> }>();
const TTL = 60_000;

export function memo<T>(key: string, factory: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.ts < TTL) return hit.value as Promise<T>;
  const value = factory().catch((e) => { store.delete(key); throw e; });
  store.set(key, { ts: Date.now(), value });
  return value;
}

export function clearCache() { store.clear(); }
export function sig(...parts: any[]): string { return parts.map((p) => JSON.stringify(p)).join('|'); }
