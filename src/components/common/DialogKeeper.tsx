import { useContext, useEffect } from 'react';
import { UNSAFE_NavigationContext, useLocation } from 'react-router-dom';
import { setBackGuard } from '../../app/backGuard';

/**
 * One keeper for every pop-up form on the computer screens, so each page does not need its own copy.
 * Esc closes the top one, the first box gets the cursor, Tab stays inside, the cursor goes back where
 * it was, and typed text is not thrown away without asking. It also guards the settings pages.
 */
const ASK = 'Discard changes? What you typed is not saved.';
const FORM_PAGES = /^\/(settings|ai-settings|meet\/settings)(\/|$)/;
const TEXT_BOX = 'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=button]):not([type=submit]):not([type=hidden]):not([type=range]):not([type=color]), textarea';
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const first = new WeakMap<Element, string>();
type Box = HTMLInputElement | HTMLTextAreaElement;

const shown = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
const isSearch = (el: Element) => /search|find|filter/i.test(`${el.getAttribute('type')} ${el.getAttribute('placeholder')} ${el.getAttribute('aria-label')}`);
const isDialog = (el: Element) => el.childElementCount > 0 && (el.getAttribute('role') === 'dialog' || /(^|\s)(items-(center|start|end)|justify-(center|end)|place-items-center)(\s|$)/.test(el.getAttribute('class') || ''));

function overlays(): HTMLElement[] {
  const all = [...document.querySelectorAll<HTMLElement>('.fixed.inset-0')].filter((el) => shown(el) && getComputedStyle(el).position === 'fixed');
  const z = (el: HTMLElement) => { let top = 0; for (let n: HTMLElement | null = el; n && n !== document.body; n = n.parentElement) top = Number(getComputedStyle(n).zIndex) || top; return top; };
  return all.map((el, i) => ({ el, i, z: z(el) })).sort((a, b) => a.z - b.z || a.i - b.i).map((x) => x.el);
}
const dialogs = () => overlays().filter(isDialog);
const backdropOf = (dialog: HTMLElement) => [...dialog.children].find((c) => c.childElementCount === 0 && c.classList.contains('absolute') && c.classList.contains('inset-0')) as HTMLElement | undefined;
const panelOf = (dialog: HTMLElement) => ([...dialog.children].find((c) => c !== backdropOf(dialog)) as HTMLElement | undefined) || dialog;

function changed(root: Element): boolean {
  return [...root.querySelectorAll<Box>(TEXT_BOX)].some((el) => first.has(el) && !isSearch(el) && el.value !== first.get(el) && !el.readOnly && !el.disabled);
}
function forget(root: Element) {
  root.querySelectorAll<Box>(TEXT_BOX).forEach((el) => { if (first.has(el)) first.set(el, el.value); });
}

function closeDialog(dialog: HTMLElement) {
  const target = backdropOf(dialog) || dialog;
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  if (dialog.hasAttribute('data-asks')) return;
  // Some forms do not close on an outside click: press their own Close or Cancel.
  window.setTimeout(() => {
    if (!dialog.isConnected || !shown(dialog)) return;
    const button = [...dialog.querySelectorAll<HTMLButtonElement>('button:not([disabled])')]
      .find((b) => /^(close|cancel|not now|×|✕|✖|✗)\b|^(×|✕|✖|✗)$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
    button?.click();
  }, 60);
}

export function DialogKeeper() {
  const { navigator } = useContext(UNSAFE_NavigationContext) as any;
  const location = useLocation();

  useEffect(() => {
    const open: { el: HTMLElement; back: HTMLElement | null }[] = [];
    let lastOutside: HTMLElement | null = null;
    let own = false; // a click this keeper makes itself
    let downInside = false;

    const enter = (el: HTMLElement) => {
      if (!el.getAttribute('role')) el.setAttribute('role', 'dialog');
      el.setAttribute('aria-modal', 'true');
      if (!el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) {
        const name = el.querySelector('h1,h2,h3,h4,.font-semibold')?.textContent?.trim();
        if (name) el.setAttribute('aria-label', name.slice(0, 80));
      }
      const active = document.activeElement as HTMLElement | null;
      open.push({ el, back: active && active !== document.body && !el.contains(active) ? active : lastOutside });
      if (active && el.contains(active)) return;
      const box = [...el.querySelectorAll<HTMLElement>(`${TEXT_BOX}, select`)].find((x) => shown(x) && !(x as HTMLInputElement).disabled && !isSearch(x) && (x as HTMLInputElement).type !== 'date');
      const panel = panelOf(el);
      if (box) box.focus({ preventScroll: true });
      else { if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1'); panel.style.outline = 'none'; panel.focus({ preventScroll: true }); }
    };
    const check = () => {
      const now = dialogs();
      for (let i = open.length - 1; i >= 0; i--) {
        if (now.includes(open[i].el)) continue;
        const [gone] = open.splice(i, 1);
        const active = document.activeElement;
        if ((!active || active === document.body) && gone.back?.isConnected) gone.back.focus({ preventScroll: true });
      }
      for (const el of now) if (!open.some((o) => o.el === el)) enter(el);
    };
    let frame = 0;
    const watch = new MutationObserver(() => { if (!frame) frame = window.setTimeout(() => { frame = 0; check(); }, 16); });
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });

    const onFocusIn = (e: FocusEvent) => {
      const el = e.target as HTMLElement;
      if (el.matches?.(TEXT_BOX) && !first.has(el)) first.set(el, (el as Box).value);
      if (el !== document.body && !dialogs().some((d) => d.contains(el))) lastOutside = el;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        const top = dialogs().pop();
        if (!top) return;
        const stops = [...top.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(shown);
        if (!stops.length) { e.preventDefault(); return; }
        const at = document.activeElement as HTMLElement;
        const inside = top.contains(at);
        const start = stops[0]; const end = stops[stops.length - 1];
        if (!inside || (e.shiftKey && (at === start || !stops.includes(at))) || (!e.shiftKey && at === end)) { e.preventDefault(); (e.shiftKey ? end : start).focus(); }
        return;
      }
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return;
      // A box that closed itself on this key (an edit inside a table, say) has already used it.
      if (e.target instanceof Element && !e.target.isConnected) { e.stopImmediatePropagation(); return; }
      const top = overlays().filter((el) => isDialog(el) || el.childElementCount === 0).pop();
      if (!top) return;
      e.stopImmediatePropagation();
      if (!isDialog(top)) { top.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); return; }
      if (!top.hasAttribute('data-asks') && changed(top) && !window.confirm(ASK)) return;
      own = true;
      try { closeDialog(top); } finally { own = false; }
    };
    const outsideOf = (t: EventTarget | null): HTMLElement | null => {
      const top = dialogs().pop();
      return top && (t === top || t === backdropOf(top)) ? top : null;
    };
    const onDown = (e: PointerEvent) => { const top = dialogs().pop(); downInside = !!top && top.contains(e.target as Node) && !outsideOf(e.target); };
    const onClick = (e: MouseEvent) => {
      if (own) return;
      const top = outsideOf(e.target);
      if (top) {
        const dragged = downInside; downInside = false;
        // Selecting text and letting go outside the form is not a wish to close it.
        if (dragged || (!top.hasAttribute('data-asks') && changed(top) && !window.confirm(ASK))) { e.preventDefault(); e.stopImmediatePropagation(); }
        return;
      }
      const button = (e.target as Element)?.closest?.('button');
      if (button && /^(save|apply|update|set|add|create)\b/i.test(button.textContent?.trim() || '')) {
        const card = button.closest('form, .card, .pb-card, section') || button.parentElement;
        // Only after the save has gone through; a refused save keeps the question.
        if (card && !dialogs().some((d) => d.contains(card))) window.setTimeout(() => { if (card.isConnected && !/could not|failed|not saved|error/i.test(card.textContent || '')) forget(card); }, 1200);
      }
    };
    window.addEventListener('focusin', onFocusIn);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('click', onClick, true);
    check();
    return () => {
      watch.disconnect(); window.clearTimeout(frame);
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('click', onClick, true);
    };
  }, []);

  // The settings pages: ask before leaving with typed text that is not saved.
  const guarded = FORM_PAGES.test(location.pathname);
  useEffect(() => {
    if (!guarded) return;
    const main = () => document.getElementById('main-content');
    const dirty = () => { const m = main(); return !!m && changed(m); };
    const here = window.location.pathname;
    const idx = Number(window.history.state?.idx);
    const push = navigator.push; const replace = navigator.replace;
    const pathOf = (to: any) => (typeof to === 'string' ? to.split(/[?#]/)[0] : to?.pathname) || here;
    const leave = (to: any) => pathOf(to) === here || !dirty() || window.confirm(ASK);
    navigator.push = (to: any, ...rest: any[]) => { if (leave(to)) push.call(navigator, to, ...rest); };
    navigator.replace = (to: any, ...rest: any[]) => { if (leave(to)) replace.call(navigator, to, ...rest); };
    let undoing = false;
    const onPop = (e: PopStateEvent) => {
      if (undoing) { undoing = false; e.stopImmediatePropagation(); return; }
      if (window.location.pathname === here || !dirty() || window.confirm(ASK)) return;
      e.stopImmediatePropagation();
      const to = Number(window.history.state?.idx);
      undoing = true;
      window.history.go(Number.isFinite(to) && Number.isFinite(idx) && to !== idx ? idx - to : 1);
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } };
    const freeBack = setBackGuard(onPop);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      navigator.push = push; navigator.replace = replace;
      freeBack();
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [guarded, location.key, navigator]);

  return null;
}
