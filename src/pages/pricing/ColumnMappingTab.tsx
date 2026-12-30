import React, { useMemo } from 'react';
import { EmptyState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { asOnLabel } from '../../utils/downloadName';
import { RiskBadge, SectionCard } from './PricingComponents';
import type { ImportWizard } from './useImportWizard';

const FIELD_LABELS: Record<string, string> = {
  productCode: 'Product Code', importedName: 'Product Name', sellingPrice: 'Selling Price',
  category: 'Category', unit: 'Unit', mrp: 'MRP', dealerPrice: 'Dealer Price', distributorPrice: 'Distributor Price',
  baseCostImported: 'Base Cost (imported)', gstRate: 'GST Rate %', hsnCode: 'HSN Code', effectiveDate: 'Effective Date', remarks: 'Remarks',
};
const HARD_REQUIRED = ['importedName', 'sellingPrice'];

export default function ColumnMappingTab({ wizard, onNavigate }: { wizard: ImportWizard; onNavigate?: (tab: string) => void }) {
  const { state, setMapping, runValidation } = wizard;
  const { parseResult, mapping, validation } = state;

  const mappedFieldsUsed = useMemo(() => new Set(Object.values(mapping).filter(Boolean)), [mapping]);
  const canValidate = HARD_REQUIRED.every((f: string) => mappedFieldsUsed.has(f));

  if (!parseResult) {
    return (
      <EmptyState title="Nothing to map yet" message="Import a price list on the Import Price List tab first." />
    );
  }

  const issueRows = (validation?.issues || []).map((iss, i) => ({ ...iss, _k: i }));

  return (
    <div className="space-y-4">
      <SectionCard title="2. Map Columns to Pricing Fields">
        <p className="text-sm text-[var(--text-3)] mb-3">
          Match each column from your file to a pricing field. We pre-filled best guesses — review and correct any that look wrong.
        </p>
        <div className="flex flex-wrap gap-2 mb-3">
          {(parseResult.requiredFields || []).map((f: string) => (
            <RiskBadge key={f} tone={mappedFieldsUsed.has(f) ? 'green' : (HARD_REQUIRED.includes(f) ? 'red' : 'yellow')}
              label={`${FIELD_LABELS[f] || f} ${mappedFieldsUsed.has(f) ? '✓ mapped' : '— unmapped'}`} />
          ))}
        </div>
        <p className="text-xs text-[var(--text-4)] mb-2">
          Columns you leave as "Ignore" aren't dropped — they're kept on each row as original Excel columns and shown in the Editable
          Workbook and the product's Excel Row Data tab, just not used in cost/margin calculations.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wide text-[var(--text-3)]">
                <th className="py-2 pr-3">Your Column</th>
                <th className="py-2 pr-3">Sample Value</th>
                <th className="py-2">Maps To</th>
              </tr>
            </thead>
            <tbody>
              {parseResult.columns.map((col: string, i: number) => (
                <tr key={col} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2 pr-3 font-medium">{col}</td>
                  <td className="py-2 pr-3 text-[var(--text-4)] truncate max-w-[200px]">{parseResult.rows[0]?.[i] || '—'}</td>
                  <td className="py-2">
                    <select className="input" value={mapping[col] || ''} onChange={(e) => setMapping(col, e.target.value)}>
                      <option value="">— Ignore this column (kept as original data) —</option>
                      {parseResult.mappableFields.map((f: string) => (
                        <option key={f} value={f} disabled={mappedFieldsUsed.has(f) && mapping[col] !== f}>
                          {FIELD_LABELS[f] || f}{parseResult.requiredFields.includes(f) ? ' (required)' : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex items-center justify-between">
          <p className="text-xs text-[var(--text-4)]">{!canValidate && 'Map Product Name and Selling Price to continue.'}</p>
          <button className="btn-primary" disabled={!canValidate || state.validating} onClick={runValidation}>
            {state.validating ? 'Validating…' : 'Validate data →'}
          </button>
        </div>
      </SectionCard>

      {validation && (
        <SectionCard title="Validation Results">
          <div className="flex flex-wrap gap-3 mb-3 text-sm">
            <RiskBadge tone="green" label={`${validation.cleanRowCount} clean rows`} />
            {validation.warningCount > 0 && <RiskBadge tone="yellow" label={`${validation.warningCount} warnings`} />}
            {validation.errorCount > 0 && <RiskBadge tone="red" label={`${validation.errorCount} errors`} />}
          </div>
          {issueRows.length > 0 && (
            <DataTable
              exportName="pricing-validation-issues"
              exportPeriod={asOnLabel()}
              rowKey={(r) => String(r._k)}
              rows={issueRows}
              columns={[
                { key: 'rowIndex', header: 'Row', width: 60, render: (r) => r.rowIndex + 1 },
                { key: 'field', header: 'Field' },
                { key: 'severity', header: 'Severity', render: (r) => <RiskBadge tone={r.severity === 'error' ? 'red' : 'yellow'} label={r.severity} /> },
                { key: 'message', header: 'Issue' },
              ]}
            />
          )}
          <div className="mt-4 flex justify-end">
            <button className="btn-primary" onClick={() => { wizard.goToStep('matching'); onNavigate?.('matching'); }}>
              Continue to Product Matching →
            </button>
          </div>
        </SectionCard>
      )}
    </div>
  );
}
