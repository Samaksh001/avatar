import React, { Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './useAuth';
import { pcPathOpen } from './routeAccess';
import { pageOff } from '../../server/lib/companyProfileCore.mjs';
import { isCloudNativeCached } from './cloudCapability';
import { Sidebar } from '../components/layout/Sidebar';
import { Topbar } from '../components/layout/Topbar';
import { useRecordNavTrail } from './navTrail';
import { useFirmInUrl } from './firmInUrl';
import { ModuleViewSwitcher } from '../components/layout/ModuleViewSwitcher';
import { OldBooksBanner } from '../components/layout/OldBooksBanner';
import { BooksLoadingNote as OlderBooksNote } from '../components/common/BooksLoadingNote';
import { CompareTray } from '../components/compare/CompareTray';
import { AiAssistantDrawer } from '../components/layout/AiAssistantDrawer';
import { CommandPalette } from '../components/common/CommandPalette';
import { DialogKeeper } from '../components/common/DialogKeeper';
import RoleHomePage from '../pages/home/RoleHomePage';
import { Link } from 'react-router-dom';
import { lazyPage } from './lazyPage';
import { EmptyState, Loading } from '../components/common/States';
import { BooksLoadingNote } from '../components/books/BooksLoadingNote';

const PriorityQueuePage = lazyPage(() => import('../pages/home/PriorityQueuePage'));
const UserManagementPage = lazyPage(() => import('../pages/userManagement/UserManagementPage'));
const AuditLogsPage = lazyPage(() => import('../pages/auditLogs/AuditLogsPage'));
const NotificationCenterPage = lazyPage(() => import('../pages/notifications/NotificationCenterPage'));
const SalesPage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.SalesPage })));
const PurchasePage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.PurchasePage })));
const ReceiptPage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.ReceiptPage })));
const PaymentPage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.PaymentPage })));
const ExpensesPage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.ExpensesPage })));
const LedgerGroupPage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.LedgerGroupPage })));
const StockGroupPage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.StockGroupPage })));
const StockCategoryPage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.StockCategoryPage })));
const MonthWisePage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.MonthWisePage })));
const FirmWisePage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.FirmWisePage })));
const VoucherRegisterPage = lazyPage(() => import('../pages/reports/GroupedReportPages').then((m) => ({ default: m.VoucherRegisterPage })));
const OutstandingPage = lazyPage(() => import('../pages/outstanding/OutstandingPage'));
const ComparePage = lazyPage(() => import('../pages/compare/ComparePage'));
const CashBankPage = lazyPage(() => import('../pages/outstanding/CashBankPage'));
const DayBookPage = lazyPage(() => import('../pages/ledger/DayBookPage'));
const LedgerReportPage = lazyPage(() => import('../pages/ledger/LedgerReportPage'));
const TrialBalancePage = lazyPage(() => import('../pages/accounts/TrialBalancePage'));
const ProfitLossPage = lazyPage(() => import('../pages/accounts/ProfitLossPage'));
const GstPage = lazyPage(() => import('../pages/accounts/GstPage'));
const StockPage = lazyPage(() => import('../pages/stock/StockPage'));
const ItemMovementPage = lazyPage(() => import('../pages/stock/ItemMovementPage'));
const SalesOrdersPage = lazyPage(() => import('../pages/orders/SalesOrdersPage'));
const TopReportPage = lazyPage(() => import('../pages/reports/TopReportPage'));
const InactiveCustomersPage = lazyPage(() => import('../pages/reports/InactiveCustomersPage'));
const InactiveItemsPage = lazyPage(() => import('../pages/reports/InactiveItemsPage'));
const ReplacementRatioPage = lazyPage(() => import('../pages/reports/ReplacementRatioPage'));
const ReconciliationPage = lazyPage(() => import('../pages/reports/ReconciliationPage'));
const DataQualityPage = lazyPage(() => import('../pages/data-quality/DataQualityPage'));
const CloudTeamPage = lazyPage(() => import('../pages/CloudTeamPage').then((m) => ({ default: m.CloudTeamPage })));
const DeviceManagementPage = lazyPage(() => import('../pages/DeviceManagementPage').then((m) => ({ default: m.DeviceManagementPage })));
const RetailerAppPage = lazyPage(() => import('../pages/RetailerAppPage').then((m) => ({ default: m.RetailerAppPage })));
const LoyaltyPage = lazyPage(() => import('../pages/LoyaltyPage'));
const AiAgentPage = lazyPage(() => import('../pages/AiAgentPage').then((m) => ({ default: m.AiAgentPage })));
const SettingsPage = lazyPage(() => import('../pages/settings/SettingsPage'));
const ProductIntelligencePage = lazyPage(() => import('../pages/product-intelligence/ProductIntelligencePage'));
const MarketIntelligencePage = lazyPage(() => import('../pages/market-intelligence/MarketIntelligencePage'));
const GeoMarketPage = lazyPage(() => import('../pages/geo-market/GeoMarketPage'));
const GeoDistributionPage = lazyPage(() => import('../pages/geo-distribution/GeoDistributionPage'));
const SalesmanDistributionPage = lazyPage(() => import('../pages/salesmanDistribution/SalesmanDistributionPage'));
const PricingWorkbookPage = lazyPage(() => import('../pages/pricing/PricingWorkbookPage'));
const PriceBookPage = lazyPage(() => import('../pages/priceBook/PriceBookPage'));
const ExpenseRatioPage = lazyPage(() => import('../pages/expenses/ExpenseRatioPage'));
const ServiceCostPage = lazyPage(() => import('../pages/expenses/ServiceCostPage'));
const SparesPage = lazyPage(() => import('../pages/spares/SparesPage'));
const OnlinePaymentsPage = lazyPage(() => import('../pages/onlinePay/OnlinePaymentsPage'));
const TransportExpensePage = lazyPage(() => import('../pages/expenses/TransportExpensePage'));
const AttendancePage = lazyPage(() => import('../pages/attendance/AttendancePage'));
const MeetPage = lazyPage(() => import('../pages/meet/MeetPage'));
const PurchasePlanPage = lazyPage(() => import('../pages/purchasePlan/PurchasePlanPage'));
const DistributionSchemePage = lazyPage(() => import('../pages/distributionScheme/DistributionSchemePage'));
const OwnerSendPage = lazyPage(() => import('../pages/ownerSend/OwnerSendPage'));
const OrderManagementPage = lazyPage(() => import('../pages/orders/OrderManagementPage'));
const WhatsAppConnectPage = lazyPage(() => import('../pages/whatsapp/WhatsAppConnectPage'));
const CustomerOperationsPage = lazyPage(() => import('../pages/customerOperations/CustomerOperationsPage'));
const CollectionsCommandCentrePage = lazyPage(() => import('../pages/creditControl/CollectionsCommandCentrePage'));
const ChatPage = lazyPage(() => import('../pages/chat/ChatPage'));
const PaymentInboxPage = lazyPage(() => import('../pages/chat/PaymentInboxPage'));
const Retailer360Page = lazyPage(() => import('../pages/retailer360/Retailer360Page'));
const RetailerProfilePage = lazyPage(() => import('../pages/retailer360/RetailerProfileDrawer').then((m) => ({ default: m.RetailerProfilePage })));
const RetailerPrestigePage = lazyPage(() => import('../pages/retailerPrestige/RetailerPrestigePage'));
const CreditControlPage = lazyPage(() => import('../pages/creditControl/CreditControlPage'));
const AccountConfirmationSimplePage = lazyPage(() => import('../pages/accountConfirmation/AccountConfirmationSimplePage'));
const DispatchShortagePage = lazyPage(() => import('../pages/dispatchShortage/DispatchShortagePage'));
const FieldForcePage = lazyPage(() => import('../pages/fieldForce/FieldForcePage'));
const SchemesPage = lazyPage(() => import('../pages/schemes/SchemesPage'));
const TasksPage = lazyPage(() => import('../pages/tasks/TasksPage'));
const AdvertisementPage = lazyPage(() => import('../pages/advertisement/AdvertisementPage'));
const SalesTargetsPage = lazyPage(() => import('../pages/salesTargets/SalesTargetsPage'));
const TaskMachinePage = lazyPage(() => import('../pages/taskMachine/TaskMachinePage'));
const AiCommandCentrePage = lazyPage(() => import('../pages/aiCommandCentre/AiCommandCentrePage'));
const AiSettingsPage = lazyPage(() => import('../pages/aiSettings/AiSettingsPage'));
const AiOrderDebugPage = lazyPage(() => import('../pages/aiOrderDebug/AiOrderDebugPage'));
const AiTrainingPage = lazyPage(() => import('../pages/aiTraining/AiTrainingPage'));
const CompanySettingsPage = lazyPage(() => import('../pages/companySettings/CompanySettingsPage'));
const SyncQueuePage = lazyPage(() => import('../pages/syncQueue/SyncQueuePage'));
const ProductStrategyPage = lazyPage(() => import('../pages/productStrategy/ProductStrategyPage'));
const AdvancedAnalyticsPage = lazyPage(() => import('../pages/advancedAnalytics/AdvancedAnalyticsPage'));
const AvatarSyncPage = lazyPage(() => import('../pages/avatarSync/AvatarSyncPage'));
const HealthPage = lazyPage(() => import('../pages/health/HealthPage'));
const UsageBudgetPage = lazyPage(() => import('../pages/usageBudget/UsageBudgetPage'));
const BulkFormulaEditorPage = lazyPage(() => import('../pages/bulkFormulaEditor/BulkFormulaEditorPage'));
const FormulaGovernancePage = lazyPage(() => import('../pages/formulas/FormulaGovernancePage'));
const WorkspaceHubPage = lazyPage(() => import('../pages/workspaces/WorkspaceHubPage'));
const AllAppsPage = lazyPage(() => import('../pages/workspaces/WorkspaceHubPage').then((m) => ({ default: m.AllAppsPage })));

function PageGate({ children }: { children: React.ReactNode }) {
  const { pathname, search } = useLocation();
  const user = useAuth((s) => s.user);
  const permissions = useAuth((s) => s.permissions);
  useAuth((s) => s.pageAccessTick);
  if (!user || pcPathOpen(user.role, pathname + search, permissions)) return <>{children}</>;
  if (pageOff(pathname + search)) return (
    <div className="flex flex-col items-center gap-3">
      <EmptyState title="This page is switched off" message={user.role === 'Admin' ? 'You can switch it on in Company settings, under Menus & words.' : 'Your company does not use this page.'} />
      <Link to={user.role === 'Admin' ? '/company-settings?tab=menus' : '/'} className="text-sm text-brand-600 underline dark:text-brand-400">{user.role === 'Admin' ? 'Company settings' : 'Go to Home'}</Link>
    </div>
  );
  return (
    <div className="flex flex-col items-center gap-3">
      <EmptyState title="This screen is not open to you" message="Your login does not have this page. Ask the owner if you need it." />
      <Link to="/" className="text-sm text-brand-600 underline dark:text-brand-400">Go to Home</Link>
    </div>
  );
}

function NotFoundRoute() {
  return (
    <div className="flex flex-col items-center gap-3">
      <EmptyState title="Page not found" message="No page matches this address." />
      <Link to="/" className="text-sm text-brand-600 underline dark:text-brand-400">Go to Home</Link>
    </div>
  );
}

export default function DesktopApp({ lastSync, verdict }: { lastSync?: string | null; verdict?: string }) {
  useRecordNavTrail();
  useFirmInUrl();
  return (
    <div className="desktop-shell flex h-screen overflow-hidden">
      {/* First, so it hears Esc before any screen under the pop-up does. */}
      <DialogKeeper />
      <a href="#main-content" className="skip-link" onClick={(e) => { e.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a>
      <Sidebar />
      { }
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto md:overflow-hidden">
        <Topbar lastSync={lastSync} verdict={verdict} />
        <main id="main-content" tabIndex={-1} className="flex-1 p-3 outline-none md:overflow-y-auto md:p-4 lg:p-6">
          <div className="mx-auto max-w-[1500px]">
            <BooksLoadingNote className="mb-3" />
            <OldBooksBanner />
            <OlderBooksNote />
            <ModuleViewSwitcher />
            <Suspense fallback={<Loading />}>
            <PageGate>
            <Routes>
              <Route path="/" element={<RoleHomePage />} />
              <Route path="/workspace/:hubId" element={<WorkspaceHubPage />} />
              <Route path="/all-apps" element={<AllAppsPage />} />
              <Route path="/sales" element={<SalesPage />} />
              <Route path="/purchase" element={<PurchasePage />} />
              <Route path="/receipt" element={<ReceiptPage />} />
              <Route path="/payment" element={<PaymentPage />} />
              <Route path="/expenses" element={<ExpensesPage />} />
              <Route path="/daybook" element={<DayBookPage />} />
              <Route path="/voucher-register" element={<VoucherRegisterPage />} />
              <Route path="/priority-queue" element={<PriorityQueuePage />} />
              <Route path="/outstanding/:type" element={<OutstandingPage />} />
              <Route path="/cash-bank" element={<CashBankPage />} />
              <Route path="/ledger" element={<LedgerReportPage />} />
              <Route path="/trial-balance" element={<TrialBalancePage />} />
              <Route path="/profit-loss" element={<ProfitLossPage />} />
              <Route path="/gst" element={<GstPage />} />
              <Route path="/ledger-group" element={<LedgerGroupPage />} />
              <Route path="/stock" element={<StockPage />} />
              <Route path="/item-movement" element={<ItemMovementPage />} />
              <Route path="/stock-group" element={<StockGroupPage />} />
              <Route path="/stock-category" element={<StockCategoryPage />} />
              <Route path="/sales-orders" element={<SalesOrdersPage />} />
              <Route path="/purchase-orders" element={<Navigate to="/purchase-plan?tab=orders" replace />} />
              <Route path="/purchase-plan" element={<PurchasePlanPage />} />
              <Route path="/top" element={<TopReportPage />} />
              <Route path="/month-wise" element={<MonthWisePage />} />
              <Route path="/compare" element={<ComparePage />} />
              <Route path="/firm-wise" element={<FirmWisePage />} />
              <Route path="/inactive-customers" element={<InactiveCustomersPage />} />
              <Route path="/inactive-items" element={<InactiveItemsPage />} />
              <Route path="/replacement-ratio" element={<ReplacementRatioPage />} />
              <Route path="/reconciliation" element={<ReconciliationPage />} />
              <Route path="/product-intelligence" element={<ProductIntelligencePage />} />
              <Route path="/market-intelligence" element={<MarketIntelligencePage />} />
              <Route path="/geo-market" element={<GeoMarketPage />} />
              <Route path="/geo-distribution" element={<GeoDistributionPage />} />
              <Route path="/salesman-distribution" element={<SalesmanDistributionPage />} />
              <Route path="/pricing" element={<PricingWorkbookPage />} />
              <Route path="/price-book" element={<PriceBookPage />} />
              <Route path="/expense-ratio" element={<ExpenseRatioPage />} />
              <Route path="/service-cost" element={<ServiceCostPage />} />
              <Route path="/spares" element={<SparesPage />} />
              <Route path="/online-payments" element={<OnlinePaymentsPage />} />
              <Route path="/transport-expenses" element={<Navigate to="/transport-expenses/sales" replace />} />
              <Route path="/transport-expenses/purchase" element={<TransportExpensePage kind="purchase" />} />
              <Route path="/transport-expenses/sales" element={<TransportExpensePage kind="sales" />} />
              <Route path="/attendance" element={<AttendancePage />} />
              <Route path="/meet" element={<MeetPage />} />
              <Route path="/meet/:tab" element={<MeetPage />} />
        <Route path="/distribution-scheme" element={<DistributionSchemePage />} />
              <Route path="/owner-send" element={<OwnerSendPage />} />
              <Route path="/order-management" element={<OrderManagementPage />} />
              <Route path="/sales-targets" element={<SalesTargetsPage />} />
              <Route path="/task-machine" element={<TaskMachinePage />} />
              <Route path="/whatsapp-connect" element={<WhatsAppConnectPage />} />
              <Route path="/customer-operations" element={<CustomerOperationsPage />} />
              <Route path="/service-centres" element={<CustomerOperationsPage module="service" />} />
              <Route path="/replacement-management" element={<CustomerOperationsPage module="replacement" />} />
              <Route path="/chat" element={<ChatPage />} />
              <Route path="/payment-inbox" element={<PaymentInboxPage />} />
              <Route path="/retailer-360" element={<Retailer360Page />} />
              { }
              <Route path="/retailer-360/:id" element={<RetailerProfilePage />} />
              <Route path="/retailer-prestige" element={<RetailerPrestigePage />} />
              <Route path="/credit-control" element={<CreditControlPage />} />
              <Route path="/promises" element={<CreditControlPage only="Collection Promises" />} />
              <Route path="/payment-reminders" element={<CollectionsCommandCentrePage />} />
              <Route path="/account-confirmation" element={<AccountConfirmationSimplePage />} />
              <Route path="/dispatch-shortage" element={<DispatchShortagePage />} />
              <Route path="/field-force" element={<FieldForcePage />} />
              <Route path="/schemes" element={<SchemesPage />} />
              <Route path="/tasks" element={<TasksPage />} />
              <Route path="/advertisement" element={<AdvertisementPage />} />
              <Route path="/ai-command-centre" element={<AiCommandCentrePage />} />
              <Route path="/ai-settings" element={<AiSettingsPage />} />
              <Route path="/ai-order-debug" element={<AiOrderDebugPage />} />
              <Route path="/ai-training" element={<AiTrainingPage />} />
              <Route path="/sync-queue" element={<SyncQueuePage />} />
              <Route path="/product-strategy" element={<ProductStrategyPage />} />
              <Route path="/advanced-analytics" element={<AdvancedAnalyticsPage />} />
              <Route path="/avatar-sync" element={<AvatarSyncPage />} />
              <Route path="/health" element={<HealthPage />} />
              <Route path="/usage-budget" element={<UsageBudgetPage />} />
              <Route path="/user-management" element={<UserManagementPage />} />
              { }
              <Route path="/team" element={isCloudNativeCached() ? <CloudTeamPage /> : <UserManagementPage />} />
              <Route path="/users" element={<Navigate to="/team" replace />} />
              <Route path="/device-management" element={<DeviceManagementPage />} />
              <Route path="/retailer-app" element={<RetailerAppPage />} />
              <Route path="/loyalty" element={<LoyaltyPage />} />
              <Route path="/avatar-scan" element={<Navigate to="/loyalty" replace />} />
              <Route path="/ai-agent" element={<AiAgentPage />} />
              <Route path="/audit-logs" element={<AuditLogsPage />} />
              <Route path="/notifications" element={<NotificationCenterPage />} />
              <Route path="/data-quality" element={<DataQualityPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/company-settings" element={<CompanySettingsPage />} />
              <Route path="/bulk-formula-editor" element={<BulkFormulaEditorPage />} />
              <Route path="/formulas" element={<FormulaGovernancePage />} />
              { }
              <Route path="*" element={<NotFoundRoute />} />
            </Routes>
            </PageGate>
            </Suspense>
          </div>
        </main>
      </div>
      <CompareTray />
      <CommandPalette />
      <AiAssistantDrawer />
    </div>
  );
}
