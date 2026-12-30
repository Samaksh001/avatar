import { useEffect } from 'react';
import { useApp } from '../app/store';

export function useDeviceTheme(): void {
  const picked = useApp((s) => s.themePicked);
  useEffect(() => {
    if (picked) return;
    let mq: MediaQueryList;
    try { mq = window.matchMedia('(prefers-color-scheme: dark)'); } catch { return; }
    const apply = () => {
      const theme = mq.matches ? 'dark' : 'light';
      document.documentElement.classList.toggle('dark', theme === 'dark');
      if (useApp.getState().theme !== theme) useApp.setState({ theme });
    };
    apply();
    try { mq.addEventListener('change', apply); } catch {  }
    return () => { try { mq.removeEventListener('change', apply); } catch {  } };
  }, [picked]);
}
