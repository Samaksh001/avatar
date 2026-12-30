import React from 'react';
import { useLocation } from 'react-router-dom';
import { useBooksLoadingText } from '../../app/booksLoading';

export function BooksLoadingNote({ phone = false }: { phone?: boolean }) {
  const text = useBooksLoadingText(useLocation().pathname);
  if (!text) return null;
  return (
    <div role="status" className={phone
      ? 'border-b border-[var(--warn-line)] bg-[var(--warn-bg)] px-4 py-1.5 text-center text-[12px] font-medium text-[var(--warn)]'
      : 'mb-4 rounded-[12px] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-4 py-3 text-sm text-[var(--warn)]'}>
      {text}
    </div>
  );
}
