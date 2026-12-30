import React from 'react';

const KEY = 'avatar.chunkReloadAt';

export function lazyRetry<T extends React.ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return React.lazy(() => load().catch((err) => {
    let last = 0;
    try { last = Number(sessionStorage.getItem(KEY) || 0); } catch {  }
    if (Date.now() - last > 30_000) {
      try { sessionStorage.setItem(KEY, String(Date.now())); } catch {  }
      window.location.reload();
      return new Promise<{ default: T }>(() => {});
    }
    throw err;
  }));
}
