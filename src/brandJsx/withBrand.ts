import { Fragment } from 'react/jsx-runtime';
import { Link, NavLink } from 'react-router-dom';
import { brandText, labelText, wordText } from '../../server/lib/companyProfileCore.mjs';

/**
 * Every page is built with this (jsxImportSource in vite.config.ts). It puts the company's own
 * names into the fixed texts people read, at the moment they reach the screen. Only real page
 * elements are touched, never the props of our own components, so saved values stay as they are.
 * Put translate="no" on an element that shows a name exactly as it was typed (the app name, a person).
 */
const READ_OUT = ['title', 'placeholder', 'alt', 'aria-label', 'label'] as const;

/** Headings and column names are fixed texts, so the company's own words go in too. Elsewhere only a label that is nothing but the word ("All Retailers"). */
const HEADING = new Set(['h1', 'h2', 'h3', 'h4', 'th', 'legend']);

export function withBrand<P>(type: unknown, props: P): P {
  if (typeof type !== 'string' && type !== Fragment && type !== Link && type !== NavLink) return props;
  const p = props as Record<string, unknown>;
  if (p.translate === 'no') return props;
  const said = typeof type === 'string' && HEADING.has(type) ? (s: string) => wordText(brandText(s)) : (s: string) => labelText(brandText(s));
  let out: Record<string, unknown> | null = null;
  const put = (k: string, v: unknown) => { (out ??= { ...p })[k] = v; };
  const kids = p.children;
  if (typeof kids === 'string') {
    const text = said(kids);
    if (text !== kids) {
      put('children', text);
      if (type === 'option' && p.value === undefined) put('value', kids); // the picked value stays the real one
    }
  } else if (Array.isArray(kids) && kids.some((c) => typeof c === 'string' && said(c) !== c)) {
    put('children', kids.map((c) => (typeof c === 'string' ? said(c) : c)));
  }
  for (const k of READ_OUT) {
    const v = p[k];
    if (typeof v !== 'string') continue;
    const text = said(v);
    if (text !== v) put(k, text);
  }
  return (out ?? props) as P;
}
