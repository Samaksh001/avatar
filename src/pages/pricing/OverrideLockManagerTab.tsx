import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { asOnLabel } from '../../utils/downloadName';
import { MoneyCell, PricingKpi, VersionPicker, useVersionSelector, SectionCard, RiskBadge } from './PricingComponents';
import type { LockedRowSummary, AuditLogRow } from '../../types/pricing';

export default function OverrideLockManagerTab() {
  const { firm } = useApp();
  const { versions, versionId, setVersionId } = useVersionSelector(firm);
  const { data: locks, loading, error, reload } = useAsync(
    () => (versionId ? pricingRepo.locks(versionId) : Promise.resolve([])), [versionId],
  );
  const { data: auditLog, reload: reloadAudit } = useAsync(
    () => (versionId ? pricingRepo.auditLog({ versionId }) : Promise.resolve([])), [versionId],
  );
  const [busyId, setBusyId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const lockHistory = useMemo(() => (auditLog || []).filter((a) => a.change_type === 'lock' || a.change_type === 'unlock'), [auditLog]);

  const unlock = async (r: LockedRowSummary) => {
    setBusyId(r.id); setActionError(null);
    try { await pricingRepo.unlockRow(r.id); reload(); reloadAudit(); }
    catch (e: any) { setActionError(e.message || String(e)); } finally { setBusyId(null); }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!versionId) return <EmptyState title="No price list version yet" message="Import a price list on the Import Price List tab first." />;

  return (
    <div className="space-y-4">
      <VersionPicker versions={versions} value={versionId} onChange={setVersionId} />
      {actionError && <p className="text-sm text-red-600">{actionError}</p>}

      <PricingKpi label="Currently Locked Rows" value={String((locks || []).length)} tone="purple"
        formula="A locked row's manual cost always wins over its automatic cost-method calculation until explicitly unlocked." />

      <SectionCard title="Locked Rows">
        <DataTable<LockedRowSummary>
          exportName="pricing-locked-rows"
          exportPeriod={asOnLabel()}
          rowKey={(r) => String(r.id)}
          rows={locks || []}
          columns={[
            { key: 'productCode', header: 'Code' },
            { key: 'importedName', header: 'Product' },
            { key: 'manualLockedCost', header: 'Locked Cost', align: 'right', render: (r) => <MoneyCell value={r.manualLockedCost} /> },
            { key: 'updatedAt', header: 'Last Updated', render: (r) => new Date(r.updatedAt).toLocaleString('en-IN') },
            {
              key: '_action', header: '', sortable: false,
              render: (r) => <button className="btn-ghost text-xs" disabled={busyId === r.id} onClick={() => unlock(r)}>{busyId === r.id ? 'Unlocking…' : 'Unlock'}</button>,
            },
          ]}
        />
        {(locks || []).length === 0 && <p className="text-sm text-[var(--text-4)] mt-2">No rows are locked in this version.</p>}
      </SectionCard>

      <SectionCard title="Lock / Unlock History">
        <DataTable<AuditLogRow>
          exportName="pricing-lock-history"
          exportPeriod={asOnLabel()}
          rowKey={(r) => String(r.id)}
          rows={lockHistory}
          initialSort={[{ id: 'changed_at', desc: true }]}
          columns={[
            { key: 'changed_at', header: 'When', render: (r) => new Date(r.changed_at).toLocaleString('en-IN') },
            { key: 'row_id', header: 'Row ID' },
            { key: 'change_type', header: 'Action', render: (r) => <RiskBadge tone={r.change_type === 'lock' ? 'purple' : 'gray'} label={r.change_type} /> },
            { key: 'field', header: 'Field' },
            { key: 'old_value', header: 'Old Value' },
            { key: 'new_value', header: 'New Value' },
            { key: 'changed_by', header: 'By' },
          ]}
        />
        {lockHistory.length === 0 && <p className="text-sm text-[var(--text-4)] mt-2">No lock/unlock actions recorded for this version yet.</p>}
      </SectionCard>
    </div>
  );
}
