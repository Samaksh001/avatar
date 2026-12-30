import { useCallback, useEffect, useState } from 'react';
import { discoverAvatarSyncBridge, type AvatarSyncHealth } from '../services/avatarSyncBridge';

export interface AvatarSyncBridgeState {
  bridge: AvatarSyncHealth | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function useAvatarSyncBridge(): AvatarSyncBridgeState {
  const [bridge, setBridge] = useState<AvatarSyncHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let alive = true;
    setLoading(true); setError(null);
    discoverAvatarSyncBridge()
      .then((res) => { if (alive) { setBridge(res); setLoading(false); } })
      .catch((e) => { if (alive) { setError(String(e.message || e)); setBridge(null); setLoading(false); } });
    return () => { alive = false; };
  }, [tick]);

  return { bridge, loading, error, refresh };
}
