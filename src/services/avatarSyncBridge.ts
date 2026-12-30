const BRIDGE_PORTS = [5174, 5175, 5176, 5177];
const DISCOVERY_TIMEOUT_MS = 1500;

export interface AvatarSyncHealth {
  ok: boolean;
  app: string;
  version: string;
  role: string;
  activePort: number;
  baseUrl: string;
}

async function fetchWithTimeout(url: string, opts: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...opts, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function discoverAvatarSyncBridge(): Promise<AvatarSyncHealth | null> {
  for (const port of BRIDGE_PORTS) {
    try {
      const res = await fetchWithTimeout(`http://127.0.0.1:${port}/api/avatar-sync/health`, { method: 'GET' }, DISCOVERY_TIMEOUT_MS);
      if (!res.ok) continue;
      const data = await res.json();
      if (data && data.ok === true && data.app === 'Avatar Sync') {
        return { ...data, activePort: data.activePort ?? port, baseUrl: data.baseUrl || `http://127.0.0.1:${port}` };
      }
    } catch {
    }
  }
  return null;
}
