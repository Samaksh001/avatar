import { useEffect, useState } from 'react';

let tallest = 0; let width = 0;
function keyboardUp() {
  if (typeof window === 'undefined') return false;
  const h = window.visualViewport?.height ?? window.innerHeight;
  if (window.innerWidth !== width) { width = window.innerWidth; tallest = 0; }
  tallest = Math.max(tallest, h);
  const typing = (() => { const el = document.activeElement as HTMLElement | null; return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable); })();
  return typing && tallest - h > 150;
}

export function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(keyboardUp);
  useEffect(() => {
    const check = () => setOpen(keyboardUp());
    const vv = window.visualViewport;
    window.addEventListener('resize', check);
    vv?.addEventListener('resize', check);
    document.addEventListener('focusin', check);
    const later = () => setTimeout(check, 120);
    document.addEventListener('focusout', later);
    return () => { window.removeEventListener('resize', check); vv?.removeEventListener('resize', check); document.removeEventListener('focusin', check); document.removeEventListener('focusout', later); };
  }, []);
  return open;
}

export function hideKeyboard() {
  const el = document.activeElement as HTMLElement | null;
  if (el && typeof el.blur === 'function') el.blur();
}
