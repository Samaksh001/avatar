import React from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { asOnLabel } from '../../utils/downloadName';
import { MoneyCell, MatchMethodLabel, PricingKpi, VersionPicker, useVersionSelector, SectionCard } from './PricingComponents';

export default function DiagnosticsTab({ onNavigate }: { onNavigate?: (tab: string) => void }) {
  const { firm } = useApp();
  const { versions, versionId, setVersionId } = useVersionSelector(firm);
  const { data, loading, error, reload } = useAsync(
    () => (versionId ? pricingRepo.diagnostics({ firm, versionId }) : Promise.resolve(null)), [firm, versionId],
  );

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data?.version) return <EmptyState title="No price list version yet" message="Import a price list on the Import Workbook tab first." />;

  const s = data.summary;

  return (
    <div className="space-y-4">
      <VersionPicker versions={versions} value={versionId} onChange={setVersionId} />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
        <PricingKpi label="Total Rows" value={String(s.totalRows)} tone="ink" />
        <PricingKpi label="Skipped During Import" value={String(s.skippedRowCount)} tone="gray" formula="Rows the import wizard could not read (validation errors not included in the version) — see Import Workbook for details at import time." />
        <PricingKpi label="Unmatched" value={String(s.unmatchedCount)} tone="gray" />
        <PricingKpi label="Multiple Matches" value={String(s.multipleMatchesCount)} tone="orange" />
        <PricingKpi label="Low Confidence" value={String(s.lowConfidenceCount)} tone="amber" />
        <PricingKpi label="No Cost Set" value={String(s.noCostCount)} tone="amber" />
        <PricingKpi label="No Purchase History" value={String(s.noPurchaseHistoryCount)} tone="yellow" />
        <PricingKpi label="Missing Selling Price" value={String(s.missingSellingPriceCount)} tone="red" />
        <PricingKpi label="Margin Risk" value={String(s.marginRiskCount)} tone="orange" />
        <PricingKpi label="Loss Making" value={String(s.lossMakingCount)} tone="red" />
        <PricingKpi label="Manually Locked" value={String(s.manualLockedCount)} tone="purple" />
        <PricingKpi label="Needing Review" value={String(s.needingReviewCount)} tone="yellow" />
        <PricingKpi label="Duplicate Codes" value={String(s.duplicateCodeCount)} tone="red" />
        <PricingKpi label="Tally Items Not In Price List" value={String(s.avatarNotInPriceListCount)} tone="blue" formula="Real Tally stock items classified Avatar that never appear matched in this version — products you sell but haven't priced." />
      </div>

      <SectionCard title="Unmatched Products" action={data.unmatched.length > 0 && <button className="btn-outline text-xs" onClick={() => onNavigate?.('matching')}>Fix in Product Matching →</button>}>
        <DataTable
          exportName="pricing-diagnostics-unmatched"
          exportPeriod={asOnLabel()}
          rowKey={(r: any) => String(r.id)}
          rows={data.unmatched}
          columns={[
            { key: 'productCode', header: 'Code' },
            { key: 'importedName', header: 'Product Name' },
            { key: 'sellingPrice', header: 'Selling Price', align: 'right', render: (r: any) => <MoneyCell value={r.sellingPrice} /> },
          ]}
        />
        {data.unmatched.length === 0 && <p className="text-sm text-[var(--text-4)] mt-2">Every row is matched to a Tally item.</p>}
      </SectionCard>

      <SectionCard title="Multiple Matches" action={data.multipleMatches.length > 0 && <button className="btn-outline text-xs" onClick={() => onNavigate?.('matching')}>Resolve in Product Matching →</button>}>
        <DataTable
          exportName="pricing-diagnostics-multiple-matches"
          exportPeriod={asOnLabel()}
          rowKey={(r: any) => String(r.id)}
          rows={data.multipleMatches}
          columns={[
            { key: 'productCode', header: 'Code' },
            { key: 'importedName', header: 'Product Name' },
            { key: 'sellingPrice', header: 'Selling Price', align: 'right', render: (r: any) => <MoneyCell value={r.sellingPrice} /> },
          ]}
        />
        {data.multipleMatches.length === 0 && <p className="text-sm text-[var(--text-4)] mt-2">No row has more than one equally-plausible Tally match.</p>}
      </SectionCard>

      <SectionCard title="Low-Confidence Matches" action={data.lowConfidence.length > 0 && <button className="btn-outline text-xs" onClick={() => onNavigate?.('matching')}>Review in Product Matching →</button>}>
        <DataTable
          exportName="pricing-diagnostics-lowconfidence"
          exportPeriod={asOnLabel()}
          rowKey={(r: any) => String(r.id)}
          rows={data.lowConfidence}
          columns={[
            { key: 'productCode', header: 'Code' },
            { key: 'importedName', header: 'Imported Name' },
            { key: 'matchedTallyName', header: 'Matched To' },
            { key: 'matchMethod', header: 'Method', render: (r: any) => <MatchMethodLabel value={r.matchMethod} /> },
          ]}
        />
        {data.lowConfidence.length === 0 && <p className="text-sm text-[var(--text-4)] mt-2">No low-confidence matches — good sign.</p>}
      </SectionCard>

      <SectionCard title="No Cost Set" action={data.noCost.length > 0 && <button className="btn-outline text-xs" onClick={() => onNavigate?.('costEngine')}>Fix in Tally Purchase Cost Review →</button>}>
        <DataTable
          exportName="pricing-diagnostics-nocost"
          exportPeriod={asOnLabel()}
          rowKey={(r: any) => String(r.id)}
          rows={data.noCost}
          columns={[
            { key: 'productCode', header: 'Code' },
            { key: 'importedName', header: 'Product Name' },
            { key: 'matchedTallyName', header: 'Matched To' },
            { key: 'isLocked', header: 'Locked', render: (r: any) => r.isLocked ? 'Yes' : 'No' },
          ]}
        />
        {data.noCost.length === 0 && <p className="text-sm text-[var(--text-4)] mt-2">Every matched product has a usable cost.</p>}
      </SectionCard>

      <SectionCard title="Missing Selling Price" action={data.missingSellingPrice.length > 0 && <button className="btn-outline text-xs" onClick={() => onNavigate?.('workbook')}>Fix in Editable Workbook →</button>}>
        <DataTable
          exportName="pricing-diagnostics-missing-price"
          exportPeriod={asOnLabel()}
          rowKey={(r: any) => String(r.id)}
          rows={data.missingSellingPrice}
          columns={[
            { key: 'productCode', header: 'Code' },
            { key: 'importedName', header: 'Product Name' },
            { key: 'sellingPrice', header: 'Selling Price', align: 'right', render: (r: any) => <MoneyCell value={r.sellingPrice} /> },
          ]}
        />
        {data.missingSellingPrice.length === 0 && <p className="text-sm text-[var(--text-4)] mt-2">Every row has a usable selling price.</p>}
      </SectionCard>

      <SectionCard title="Duplicate Product Codes" action={data.duplicateCodes.length > 0 && <button className="btn-outline text-xs" onClick={() => onNavigate?.('workbook')}>Review in Editable Workbook →</button>}>
        <DataTable
          exportName="pricing-diagnostics-duplicate-codes"
          exportPeriod={asOnLabel()}
          rowKey={(r: any) => String(r.productCode)}
          rows={data.duplicateCodes}
          columns={[
            { key: 'productCode', header: 'Product Code' },
            { key: 'count', header: 'Times Used', align: 'right' },
          ]}
        />
        {data.duplicateCodes.length === 0 && <p className="text-sm text-[var(--text-4)] mt-2">No product code is reused across more than one row.</p>}
      </SectionCard>

      <SectionCard title="Tally Items Not In This Price List">
        <p className="text-xs text-[var(--text-4)] mb-2">Real Tally stock items classified Avatar that have no matched row in this version — products you sell in Tally but haven't priced here yet.</p>
        <DataTable
          exportName="pricing-diagnostics-avatar-not-in-pricelist"
          exportPeriod={asOnLabel()}
          rowKey={(r: any) => r.itemKey}
          rows={data.avatarNotInPriceList}
          columns={[
            { key: 'tallyName', header: 'Tally Item Name' },
            { key: 'firm', header: 'Firm' },
          ]}
        />
        {data.avatarNotInPriceList.length === 0 && <p className="text-sm text-[var(--text-4)] mt-2">Every Avatar-classified Tally item has a priced row in this version.</p>}
      </SectionCard>
    </div>
  );
}
