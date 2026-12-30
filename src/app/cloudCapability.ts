let cached: boolean | null = null;
let inFlight: Promise<boolean> | null = null;

export async function isCloudNative(): Promise<boolean> {
  if (cached !== null) return cached;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const stop = new AbortController(); const timer = setTimeout(() => stop.abort(), 8000);
    try {
      const res = await fetch('/api/native/health', { credentials: 'same-origin', signal: stop.signal });
      if (!res.ok) { cached = false; return cached; }
      const body = await res.json().catch(() => null);
      cached = body?.ok === true && body?.service === 'avatar-cloud-native';
    } catch {
      cached = false;
    } finally {
      clearTimeout(timer);
      inFlight = null;
    }
    return cached;
  })();
  return inFlight;
}

export function __setCloudNativeCacheForTests(value: boolean | null): void {
  cached = value;
  inFlight = null;
}

export function isCloudNativeCached(): boolean {
  return cached === true;
}
