import React from 'react';
import { useAsync } from '../../app/useAsync';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { Loading, ErrorState } from '../../components/common/States';

export default function HelpInputGuideTab() {
  const { data, loading, error, reload } = useAsync(() => pricingRepo.help(), []);

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-3 max-w-3xl">
      <p className="text-sm text-[var(--text-3)]">
        How the Pricing Workbook actually computes things, end to end — nothing here is decorative, every section maps to a real
        calculation or workflow rule enforced by the backend.
      </p>
      {(data?.sections || []).map((s, i) => (
        <details key={s.id} className="card p-4" open={i === 0}>
          <summary className="cursor-pointer text-sm font-semibold text-[var(--text-2)]">{s.title}</summary>
          <p className="mt-2 text-sm text-[var(--text-2)] leading-relaxed">{s.body}</p>
        </details>
      ))}
    </div>
  );
}
