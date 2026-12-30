import { useEffect } from 'react';
import { create } from 'zustand';

export const BOOKS_HEADER = 'X-Books-Loading';

const useStore = create<{ byUrl: Record<string, string> }>(() => ({ byUrl: {} }));
let installed = false;

export function booksMissingFrom(res: Response): string {
  try { return decodeURIComponent(res.headers.get(BOOKS_HEADER) || ''); } catch { return ''; }
}
export function noteAnswer(url: string, books: string): void {
  const { byUrl } = useStore.getState();
  if ((byUrl[url] || '') === books) return;
  const next = { ...byUrl };
  if (books) next[url] = books; else delete next[url];
  useStore.setState({ byUrl: next });
}
export function clearBooksLoading(): void { if (Object.keys(useStore.getState().byUrl).length) useStore.setState({ byUrl: {} }); }
export function booksLoadingText(byUrl: Record<string, string>): string {
  const names = [...new Set(Object.values(byUrl).flatMap((v) => v.split(', ')).filter(Boolean))];
  return names.length ? `Some totals here are not complete yet: ${names.join(' and ')} (older books) ${names.length === 1 ? 'is' : 'are'} still loading. Please open this page again in a few minutes.` : '';
}
export const currentBooksLoadingText = (): string => booksLoadingText(useStore.getState().byUrl);

export const readKey = (url: URL): string => `${url.pathname}${url.searchParams.has('from') || url.searchParams.has('oldBooks') ? '?dates' : ''}`;

export const withoutBooksNote = (warnings?: string[]): string[] => (warnings || []).filter((w) => !w.startsWith('Older books still loading'));

export function installBooksLoading(): void {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') return;
  installed = true;
  const base = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await base(input, init);
    try {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.href);
      if (res.ok && url.origin === window.location.origin && url.pathname.startsWith('/api/')) noteAnswer(readKey(url), booksMissingFrom(res));
    } catch {  }
    return res;
  };
}

export function useBooksLoadingText(page: string): string {
  const byUrl = useStore((s) => s.byUrl);
  useEffect(() => clearBooksLoading, [page]);
  return booksLoadingText(byUrl);
}
