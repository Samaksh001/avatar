import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ReportView } from '../../components/report/ReportView';
import { PageHeader, GROUP_BY_OPTIONS } from '../../components/filters/Filters';
import { WarningBanner } from '../../components/common/States';
import { useApp } from '../../app/store';
import type { FactKind, GroupByDim } from '../../types';

function Page({ title, subtitle, fact, defaultGroupBy, initialSearch, options, note, links }: {
  title: string; subtitle: string; fact: FactKind; defaultGroupBy?: GroupByDim;
  initialSearch?: string; options?: { value: GroupByDim; label: string; group?: string }[]; note?: string;
  links?: React.ReactNode;
}) {
  return (
    <div className="space-y-4">
      <PageHeader title={title} subtitle={subtitle} />
      {links}
      {note && <WarningBanner warnings={[note]} />}
      <ReportView fact={fact} defaultGroupBy={defaultGroupBy} initialSearch={initialSearch} groupByOptions={options || GROUP_BY_OPTIONS} />
    </div>
  );
}

const pick = (...vals: string[]) => GROUP_BY_OPTIONS.filter((o) => vals.includes(o.value));
const STOCK_OPTIONS = pick('stockItem', 'directStockGroup', 'parentStockGroup', 'rootStockGroup', 'stockGroupPath', 'stockCategory', 'month', 'firm');
const MONEY_OPTIONS = pick('ledger', 'directLedgerGroup', 'parentLedgerGroup', 'rootLedgerGroup', 'ledgerGroupPath', 'voucherType', 'month', 'date', 'quarter', 'fy', 'firm');

export function SalesPage() {
  const { state } = useLocation();
  const dashboardLink = state as { groupBy?: GroupByDim; search?: string } | null;
  return <Page title="Sales Report" subtitle="Sales before GST, grouped. Click a row to open its bills." fact="sales" defaultGroupBy={dashboardLink?.groupBy || 'ledger'} initialSearch={dashboardLink?.search} links={<SalesOtherViews />} />;
}
const SALES_VIEWS: [string, string][] = [
  ['/stock-group', 'by stock group'], ['/stock-category', 'by stock category'], ['/ledger-group', 'by ledger group'],
  ['/month-wise', 'month by month'], ['/firm-wise', 'company by company'],
];
function SalesOtherViews() {
  // With one company there is nothing to put side by side.
  const many = useApp((s) => s.companies.length > 1);
  const views = SALES_VIEWS.filter(([to]) => many || to !== '/firm-wise');
  return (
    <div className="-mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-[var(--text-4)]">
      <span>Other ways to see sales:</span>
      {views.map(([to, label], i) => (
        <React.Fragment key={to}>
          {i > 0 && <span aria-hidden>·</span>}
          <Link to={to} className="text-[var(--accent-text)] hover:underline max-md:inline-flex max-md:min-h-[44px] max-md:items-center">{label}</Link>
        </React.Fragment>
      ))}
    </div>
  );
}
export const PurchasePage = () => <Page title="Purchase Report" subtitle="Purchase vouchers, grouped and drillable" fact="purchase" defaultGroupBy="ledger" />;
export const ReceiptPage = () => <Page title="Receipts" subtitle="Money received from parties" fact="receipt" defaultGroupBy="ledger" options={MONEY_OPTIONS} />;
export const PaymentPage = () => <Page title="Payments" subtitle="Money paid to parties" fact="payment" defaultGroupBy="ledger" options={MONEY_OPTIONS} />;
export const ExpensesPage = () => <Page title="Expenses" subtitle="What the books hold under Direct Expenses and Indirect Expenses in Tally" fact="expense" defaultGroupBy="ledger" options={MONEY_OPTIONS} />;

export const LedgerGroupPage = () => <Page title="Sales by Ledger Group" subtitle="Sales grouped by ledger group hierarchy (direct → parent → root)" fact="sales" defaultGroupBy="parentLedgerGroup" />;
export const StockGroupPage = () => <Page title="Sales by Stock Group" subtitle="Sales value (not stock on hand) grouped by stock group: direct → parent → root. Stock on hand is on the Stock page." fact="sales" defaultGroupBy="parentStockGroup" options={STOCK_OPTIONS} />;
export const StockCategoryPage = () => <Page title="Sales by Stock Category" subtitle="Sales value (not stock on hand) grouped by stock category. Stock on hand is on the Stock page." fact="sales" defaultGroupBy="stockCategory" options={STOCK_OPTIONS} />;
export const MonthWisePage = () => <Page title="Month-wise Report" subtitle="Sales trended across months, quarters and financial years" fact="sales" defaultGroupBy="month"
  options={pick('month', 'quarter', 'fy', 'date')} />;
export const FirmWisePage = () => <Page title={useApp((s) => s.companies.length > 1) ? 'Firm-wise Combined Report' : 'Company Sales Report'} subtitle={useApp((s) => s.companies.length > 1) ? 'Your firms side by side. Choose All Firms (Combined) in the top bar to see them together.' : 'Sales of your company, before GST.'} fact="sales" defaultGroupBy="firm"
  options={pick('firm', 'month', 'quarter', 'fy', 'parentLedgerGroup', 'parentStockGroup')} />;
export const VoucherRegisterPage = () => <Page title="Voucher Register" subtitle="All voucher classes by type, drillable to individual vouchers" fact={'all' as FactKind} defaultGroupBy="voucherType"
  options={pick('voucherType', 'ledger', 'parentLedgerGroup', 'parentStockGroup', 'month', 'date', 'firm')} />;
