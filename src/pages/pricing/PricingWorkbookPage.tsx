import React, { useState } from 'react';
import { PageHeader } from '../../components/filters/Filters';
import { useImportWizard } from './useImportWizard';
import ImportPriceListTab from './ImportPriceListTab';
import ColumnMappingTab from './ColumnMappingTab';
import ProductMatchingTab from './ProductMatchingTab';
import CategoryPriceListTab from './CategoryPriceListTab';
import CostEngineTab from './CostEngineTab';
import ProfitabilityPage from './ProfitabilityPage';
import ManualReviewTab from './ManualReviewTab';
import OverrideLockManagerTab from './OverrideLockManagerTab';
import DiagnosticsTab from './DiagnosticsTab';
import HelpInputGuideTab from './HelpInputGuideTab';

const TABS = [
  { id: 'workbook', label: 'Price Lists' },
  { id: 'import', label: 'Import Workbook' },
  { id: 'mapping', label: 'Column Mapping' },
  { id: 'matching', label: 'Product Matching' },
  { id: 'costEngine', label: 'Tally Purchase Cost Review' },
  { id: 'profitability', label: 'Profitability' },
  { id: 'review', label: 'Manual Review Queue' },
  { id: 'locks', label: 'Override / Lock Manager' },
  { id: 'diagnostics', label: 'Diagnostics' },
  { id: 'help', label: 'Help / Input Guide' },
] as const;
type TabId = typeof TABS[number]['id'];

export default function PricingWorkbookPage() {
  const [tab, setTab] = useState<TabId>('workbook');
  const wizard = useImportWizard();
  const navigate = (id: string) => setTab(id as TabId);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pricing Workbook"
        subtitle="Import price lists, match to real Tally products, compute landed cost and margin from real purchase history, and run every price change through manual review — nothing here ever writes back to Tally."
      />

      <div className="flex gap-0.5 overflow-x-auto border-b border-[var(--border)]">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={`shrink-0 px-3.5 py-2.5 text-sm font-medium transition-colors ${tab === t.id ? 'border-b-2 border-[var(--accent)] text-[var(--accent-text)]' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`}>
            {t.label}
          </button>
        ))}
      </div>

      <div>
        {tab === 'workbook' && <CategoryPriceListTab />}
        {tab === 'import' && <ImportPriceListTab wizard={wizard} onNavigate={navigate} />}
        {tab === 'mapping' && <ColumnMappingTab wizard={wizard} onNavigate={navigate} />}
        {tab === 'matching' && <ProductMatchingTab wizard={wizard} onNavigate={navigate} onImported={() => navigate('workbook')} />}
        {tab === 'costEngine' && <CostEngineTab />}
        {tab === 'profitability' && <ProfitabilityPage />}
        {tab === 'review' && <ManualReviewTab />}
        {tab === 'locks' && <OverrideLockManagerTab />}
        {tab === 'diagnostics' && <DiagnosticsTab onNavigate={navigate} />}
        {tab === 'help' && <HelpInputGuideTab />}
      </div>
    </div>
  );
}
