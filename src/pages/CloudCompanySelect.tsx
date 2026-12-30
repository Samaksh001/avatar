import React from 'react';
import { useCloudAuth } from '../app/useCloudAuth';
import { AppMark } from '../components/brand/AppMark';

export function CloudCompanySelect({ onSelected }: { onSelected: (companyId: string) => void }) {
  const availableCompanyIds = useCloudAuth((s) => s.availableCompanyIds);
  const enrichedUser = useCloudAuth((s) => s.enrichedUser);
  const selectCompany = useCloudAuth((s) => s.selectCompany);
  const busy = useCloudAuth((s) => s.busy);
  const error = useCloudAuth((s) => s.error);
  const logout = useCloudAuth((s) => s.logout);

  const options = [...availableCompanyIds];
  if (enrichedUser?.legacy?.combinedEligible) options.push('__combined__');

  const choose = async (companyId: string) => {
    const ok = await selectCompany(companyId);
    if (ok) onSelected(companyId);
  };

  return (
    <div className="grid min-h-screen place-items-center bg-[var(--bg)] p-6">
      <div className="card w-full max-w-sm p-8">
        <div className="mb-6 flex items-center gap-3">
          <AppMark className="h-11 w-11 rounded-xl text-lg" />
          <div>
            <h1 className="text-lg font-bold text-[var(--text)]">Choose a company</h1>
            <p className="text-sm text-[var(--text-4)]">Signed in as {enrichedUser?.email}</p>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          {options.map((companyId) => (
            <button
              key={companyId}
              className="btn-outline w-full justify-start"
              disabled={busy}
              onClick={() => choose(companyId)}
            >
              {companyId === '__combined__' ? 'Combined (all companies)' : enrichedUser?.legacy?.companyNames?.[companyId] || companyId}
              {enrichedUser?.legacy?.newerBooks?.[companyId] ? ' (old books)' : ''}
            </button>
          ))}
        </div>
        {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
        <button className="btn-ghost mt-4 w-full text-sm" disabled={busy} onClick={() => { void logout(); }}>
          Sign out
        </button>
      </div>
    </div>
  );
}
