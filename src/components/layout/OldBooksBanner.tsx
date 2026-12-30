import React from 'react';
import { useApp } from '../../app/store';

export function OldBooksBanner() {
  const { firm, setFirm, companies } = useApp();
  const company = companies.find((c) => c.key === firm || c.name === firm);
  if (!company?.oldBooks) return null;
  const current = company.successor ? companies.find((c) => c.name === company.successor || c.key === company.successor) : null;
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[12px] border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
      <span className="min-w-0 flex-1">
        <b>{company.name}</b> is old books: nothing new is entered here.
        {current ? <> New bills, payments and orders are in <b>{current.name}</b>.</> : null}
      </span>
      {current && (
        <button className="btn-primary shrink-0 text-sm" onClick={() => setFirm(current.key)}>
          Open {current.name}
        </button>
      )}
    </div>
  );
}
