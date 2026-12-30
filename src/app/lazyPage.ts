import React from 'react';

const RELOADED = 'avatar.reloadedForNewVersion';

export function lazyPage<T extends React.ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return React.lazy(() => load().then(
    (page) => { try { sessionStorage.removeItem(RELOADED); } catch {  } return page; },
    (error) => {
      let already = true;
      try { already = !!sessionStorage.getItem(RELOADED); if (!already) sessionStorage.setItem(RELOADED, String(Date.now())); } catch {  }
      if (already) throw error;
      window.location.reload();
      return new Promise<{ default: T }>(() => {}); 
    },
  ));
}
