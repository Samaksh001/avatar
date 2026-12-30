import React from 'react';
import type { Found } from './find';
import { useT } from './lang';

export function FoundNote({ found }: { found: Found }) {
  const t = useT();
  if (!found.note) return null;
  const text = found.note === 'size' ? t('Not in {x}. The nearest sizes:', { x: found.says })
    : found.note === 'close' ? t('Not exactly that. These are close:')
    : t('Showing results for {x}', { x: found.says });
  return <div className="mb-2 text-[12.5px] text-[var(--text-3)]">{text}</div>;
}
