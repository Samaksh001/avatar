import { useApp } from './store';
import { COMBINED } from './firmScopeRules';

let installed = false;

export function installCloudFirmHeader(): void {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const target = new URL(raw, window.location.href);
      const firm = useApp.getState().firm;
      if (
        firm && firm !== COMBINED
        && target.origin === window.location.origin
        && target.pathname.startsWith('/api/')
        && !target.pathname.startsWith('/api/native/')
        && !target.searchParams.get('firm')
      ) {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        if (!headers.has('x-avatar-firm')) headers.set('x-avatar-firm', firm);
        return original(input, { ...init, headers });
      }
    } catch {  }
    return original(input, init);
  };
}
