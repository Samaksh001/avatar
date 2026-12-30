export interface ModuleCluster {
  id: string;
  label: string;
  views: { to: string; label: string }[];
}

export const MODULE_CLUSTERS: ModuleCluster[] = [
  { id: 'order-workspace', label: 'Order Workspace', views: [
    { to: '/order-management', label: 'Orders' }, { to: '/sales-orders', label: 'Tally orders' }, { to: '/dispatch-shortage', label: 'Dispatch & shortage' },
  ] },
  { id: 'retailer', label: 'Retailer 360', views: [
    { to: '/retailer-360', label: '360 profile' }, { to: '/inactive-customers', label: 'Gone quiet' },
  ] },
  { id: 'stock', label: 'Stock', views: [
    { to: '/stock', label: 'By item' }, { to: '/inactive-items', label: 'Not moving' }, { to: '/replacement-ratio', label: 'Replacement ratio' },
  ] },
  { id: 'product-intel', label: 'Product Intelligence', views: [
    { to: '/product-intelligence', label: 'Classification' }, { to: '/product-strategy', label: 'Strategy & forecast' },
  ] },
  { id: 'transaction-reports', label: 'Transaction reports', views: [
    { to: '/sales', label: 'Sales' }, { to: '/purchase', label: 'Purchases' }, { to: '/receipt', label: 'Receipts' }, { to: '/payment', label: 'Payments' },
  ] },
  { id: 'books', label: 'Books & accounts', views: [
    { to: '/daybook', label: 'Day Book' }, { to: '/voucher-register', label: 'Vouchers' }, { to: '/cash-bank', label: 'Cash & bank' }, { to: '/ledger', label: 'Ledger' },
    { to: '/trial-balance', label: 'Trial balance' }, { to: '/profit-loss', label: 'Profit & loss' }, { to: '/gst', label: 'GST' },
  ] },
  { id: 'outstanding', label: 'Outstanding', views: [
    { to: '/outstanding/receivable', label: 'Receivable' }, { to: '/outstanding/payable', label: 'Payable' },
  ] },
  { id: 'comparisons', label: 'Comparisons', views: [
    { to: '/compare', label: 'Compare anything' },
  ] },
  { id: 'credit', label: 'Credit Control', views: [
    { to: '/credit-control', label: 'Limits & holds' }, { to: '/promises', label: 'Promises' }, { to: '/payment-reminders', label: 'Who to call' }, { to: '/bulk-formula-editor', label: 'Limit formula' },
  ] },
  { id: 'collections', label: 'Collections', views: [
    { to: '/payment-inbox', label: 'Payment inbox' }, { to: '/account-confirmation', label: 'Confirmations' },
  ] },
  { id: 'geography', label: 'Geography & market', views: [
    { to: '/geo-distribution', label: 'Distribution' }, { to: '/geo-distribution?tab=map', label: 'Map' }, { to: '/market-intelligence', label: 'Market' },
  ] },
  { id: 'service', label: 'Complaints & replacements', views: [
    { to: '/customer-operations', label: 'Combined' }, { to: '/service-centres', label: 'Service centres' }, { to: '/replacement-management', label: 'Replacements' },
  ] },
  { id: 'tasks', label: 'Tasks & points', views: [
    { to: '/tasks', label: 'Assigned work' }, { to: '/task-machine', label: 'Task Machine' },
  ] },
  { id: 'conversations', label: 'Conversations', views: [
    { to: '/whatsapp-connect', label: 'Retailers (WhatsApp)' }, { to: '/chat', label: 'Staff' },
  ] },
  { id: 'ai-bench', label: 'AI settings & benches', views: [
    { to: '/ai-settings', label: 'Settings & models' }, { to: '/ai-order-debug', label: 'Order debug' },
  ] },
  { id: 'system', label: 'System & startup', views: [
    { to: '/avatar-sync', label: 'Tally & sync' }, { to: '/sync-queue', label: 'Offline queue' }, { to: '/data-quality', label: 'Data quality' }, { to: '/health', label: 'Health' },
  ] },
  { id: 'people', label: 'People & devices', views: [
    { to: '/team', label: 'People' }, { to: '/device-management', label: 'Devices' },
  ] },
];

export function moduleClusterFor(pathname: string) {
  return MODULE_CLUSTERS.find((cluster) => cluster.views.some((view) => view.to === pathname)) || null;
}
