import {
  IconDashboard, IconSales, IconCart, IconReceipt, IconWallet, IconUsers, IconBox,
  IconBook, IconLayers, IconScale, IconTrophy, IconShield, IconGrid, IconMinus, IconDB, IconSpark, IconMap, IconTag, IconClock, IconRefresh, IconChat,
} from '../components/ui/Icons';
import type { Role } from '../types/iam';
import { brandText, firmList, pageOff, wordText } from '../../server/lib/companyProfileCore.mjs';

export interface NavItem { to: string; label: string; icon: any; roles?: Role[]; cloudHidden?: boolean; keywords?: string }
export interface NavSection { title: string; icon?: any; items: NavItem[] }

const WORKSPACE_PATHS: Record<string, string> = {
  Today: '/',
  'Customers & Sales': '/workspace/customers',
  'Products & Supply': '/workspace/products',
  Money: '/workspace/money',
  'Expenses & Service Cost': '/workspace/expenses',
  'Service & Field': '/workspace/service',
  'Electrician Meet': '/workspace/meet',
  Insights: '/workspace/insights',
  Control: '/workspace/control',
  'Older pages': '/workspace/older',
};

/** A menu text with the company's own names and words in it. */
export const menuText = (label: string) => wordText(brandText(label));

export function workspacePath(title: string) {
  return WORKSPACE_PATHS[title] || '/';
}

const ALL_ROLES: Role[] = ['Admin', 'Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher'];
const OPS_ROLES: Role[] = ['Admin', 'Salesman', 'Senior Salesman', 'Accountant'];
/** The dispatcher sends spares and runs the service desk, so these pages are his too. */
const SERVICE_ROLES: Role[] = [...OPS_ROLES, 'Dispatcher'];
const ACCOUNTING_ROLES: Role[] = ['Admin', 'Accountant'];

export const NAV: NavSection[] = [
  {
    title: 'Today', icon: IconDashboard,
    items: [
      { to: '/', label: 'Dashboard', icon: IconDashboard, roles: ALL_ROLES },
      { to: '/dispatch-shortage?tab=shortage', label: 'Shortages', icon: IconBox, roles: ['Accountant'], keywords: 'shortage dispatch transport not sent' },
    ],
  },
  {
    title: 'Customers & Sales', icon: IconUsers,
    items: [
      { to: '/sales-orders', label: 'Tally Orders', icon: IconReceipt, roles: OPS_ROLES, keywords: 'sales orders tally' },
      { to: '/inactive-customers', label: 'Inactive Customers', icon: IconUsers, roles: OPS_ROLES },
      { to: '/order-management', label: 'Order Workspace', icon: IconReceipt, roles: OPS_ROLES },
      { to: '/sales-targets', label: 'Sales Targets', icon: IconTrophy, roles: OPS_ROLES },
      { to: '/retailer-360', label: 'Retailer 360', icon: IconUsers, roles: OPS_ROLES },
      { to: '/dispatch-shortage', label: 'Dispatch & Shortage', icon: IconBox, roles: [...OPS_ROLES, 'Dispatcher'], keywords: 'dispatch packing transport transporter rate card freight bilty lr vehicle station' },
      { to: '/schemes', label: 'Scheme Intelligence', icon: IconTrophy, roles: OPS_ROLES },
      { to: '/distribution-scheme', label: 'Distribution Scheme', icon: IconTrophy, roles: ['Admin', 'Salesman', 'Senior Salesman'] },
      { to: '/advertisement', label: 'Advertisement Requests', icon: IconTag, roles: OPS_ROLES },
      { to: '/owner-send', label: 'Send on WhatsApp', icon: IconChat },
      { to: '/tasks', label: 'Tasks', icon: IconGrid, roles: ['Admin', 'Salesman', 'Senior Salesman'] },
      { to: '/field-force', label: 'Attendance & Visits', icon: IconClock, roles: ['Admin', 'Salesman', 'Senior Salesman'] },
    ],
  },
  {
    title: 'Products & Supply', icon: IconBox,
    items: [
      { to: '/price-book', label: 'Price Book', icon: IconTag },
      { to: '/purchase-plan', label: 'Buying & Safety Stock', icon: IconCart, keywords: 'purchase order reorder minimum safety stock supplier rate buy low stock lead time' },
      { to: '/stock', label: 'Stock Report', icon: IconBox, roles: ['Dispatcher'], keywords: 'stock items quantity godown' },
      { to: '/inactive-items', label: 'Inactive Items', icon: IconBox },
      { to: '/product-intelligence', label: 'Products', icon: IconSpark, keywords: 'product intelligence item sale who buys' },
      { to: '/product-strategy', label: 'Product plan', icon: IconTrophy, keywords: 'product strategy forecast' },
    ],
  },
  {
    title: 'Money', icon: IconWallet,
    items: [
      { to: '/sales', label: 'Sales Report', icon: IconSales, roles: OPS_ROLES },
      { to: '/receipt', label: 'Receipts', icon: IconReceipt, roles: OPS_ROLES },
      { to: '/outstanding/receivable', label: 'Outstanding Receivable', icon: IconUsers, roles: OPS_ROLES, keywords: 'who owes us money dues udhar udhari baki baaki lena उधार उधारी बाकी बकाया लेना' },
      { to: '/purchase', label: 'Purchase Report', icon: IconCart, roles: ACCOUNTING_ROLES },
      { to: '/payment', label: 'Payments', icon: IconWallet, roles: ACCOUNTING_ROLES },
      { to: '/online-payments', label: 'Online Payments', icon: IconWallet, roles: ACCOUNTING_ROLES, keywords: 'razorpay upi card shop pay link receipt test' },
      { to: '/outstanding/payable', label: 'Outstanding Payable', icon: IconUsers, roles: ACCOUNTING_ROLES },
      { to: '/daybook', label: 'Day Book', icon: IconBook, roles: ACCOUNTING_ROLES, keywords: 'daybook vouchers entries' },
      { to: '/voucher-register', label: 'Voucher Register', icon: IconReceipt, roles: ACCOUNTING_ROLES, keywords: 'vouchers bills register' },
      { to: '/cash-bank', label: 'Cash & Bank', icon: IconWallet, roles: ACCOUNTING_ROLES, keywords: 'cash bank balance' },
      { to: '/ledger', label: 'Ledger Statement (any ledger)', icon: IconBook, roles: ACCOUNTING_ROLES, keywords: 'ledger account statement party supplier bank expense party statement khata hisab खाता हिसाब' },
      { to: '/trial-balance', label: 'Trial Balance', icon: IconScale, roles: ACCOUNTING_ROLES, keywords: 'tb trial balance groups' },
      { to: '/profit-loss', label: 'Profit & Loss', icon: IconScale, roles: ACCOUNTING_ROLES, keywords: 'pl pnl p&l profit loss income gross net' },
      { to: '/gst', label: 'GST (output, input, HSN, GSTR-1 check)', icon: IconReceipt, roles: ACCOUNTING_ROLES, keywords: 'gst gstr gstr1 gstr3b hsn tax cgst sgst igst gstin return' },
      { to: '/ledger-group', label: 'Sales by Ledger Group', icon: IconLayers, roles: ACCOUNTING_ROLES, keywords: 'ledger group' },
      { to: '/compare', label: 'Compare (brands, salesmen, parties)', icon: IconLayers },
      { to: '/credit-control', label: 'Credit Control', icon: IconWallet, roles: OPS_ROLES },
      { to: '/promises', label: 'Payment Promises', icon: IconClock, roles: OPS_ROLES },
      { to: '/payment-reminders', label: 'Payment Reminders', icon: IconClock, roles: OPS_ROLES },
      { to: '/bulk-formula-editor', label: 'Credit Limit Formula', icon: IconScale, roles: OPS_ROLES },
    ],
  },
  {
    title: 'Expenses & Service Cost', icon: IconMinus,
    items: [
      { to: '/expense-ratio', label: 'Expense Ratio', icon: IconScale },
      { to: '/service-cost', label: 'Service & Replacement Cost', icon: IconWallet },
      { to: '/transport-expenses/purchase', label: 'Purchase Transport Expenses', icon: IconBox, roles: ['Admin', 'Dispatcher'], keywords: 'transporter freight bilty rate card' },
      { to: '/transport-expenses/sales', label: 'Sales Transport Expenses', icon: IconBox, roles: ['Admin', 'Dispatcher'], keywords: 'transporter freight bilty rate card station' },
      { to: '/attendance', label: 'Staff Attendance', icon: IconUsers, roles: ACCOUNTING_ROLES, keywords: 'attendance present absent leave half day tour salary da staff payroll' },
      { to: '/customer-operations', label: 'Service & Replacements (Combined)', icon: IconBox, roles: SERVICE_ROLES },
      { to: '/service-centres', label: 'Service Centre', icon: IconBox, roles: SERVICE_ROLES },
      { to: '/spares', label: 'Spares', icon: IconBox, roles: ['Admin'], keywords: 'spare parts service centre send refill stator pcb element motor capacitor replacement stock' },
      { to: '/replacement-management', label: 'Replacement Operations', icon: IconRefresh, roles: SERVICE_ROLES },
      { to: '/replacement-ratio', label: 'Replacement Ratio', icon: IconBox },
    ],
  },
  {
    title: 'Service & Field', icon: IconRefresh,
    items: [
      { to: '/whatsapp-connect', label: 'WhatsApp Operations', keywords: 'whatsapp connect chat inbox', icon: IconSpark, roles: ACCOUNTING_ROLES },
      { to: '/retailer-app', label: 'Retailer App', icon: IconUsers, roles: ['Admin'] },
      { to: '/chat', label: 'Chat', icon: IconUsers, roles: ALL_ROLES },
    ],
  },
  {
    title: 'Electrician Meet', icon: IconUsers,
    items: [
      { to: '/meet/dashboard', label: 'Meet Dashboard', icon: IconDashboard, keywords: 'electrician meet spend cost per site per electrician app downloads' },
      { to: '/meet/plan', label: 'Meet Plan', icon: IconMap, roles: ALL_ROLES, keywords: 'electrician meet plan city date visit days spend' },
      { to: '/meet/register', label: 'Register at Meet', icon: IconUsers, roles: ALL_ROLES, keywords: 'electrician meet register site sites app download' },
      { to: '/meet/visits', label: 'Site Visits', icon: IconMap, roles: ALL_ROLES, keywords: 'electrician meet site visit next day' },
      { to: '/meet/calling', label: 'Calling (office follow-up)', icon: IconClock, roles: ALL_ROLES, keywords: 'electrician meet calling caller follow up maam sites' },
      { to: '/meet/commission', label: 'Meet Commission', icon: IconWallet, keywords: 'electrician meet commission 250 group site statement excel' },
      { to: '/meet/team', label: 'Meet Team', icon: IconUsers, keywords: 'electrician meet staff caller login' },
      { to: '/meet/settings', label: 'Meet Settings', icon: IconDB, keywords: 'electrician meet settings cost 1500 commission' },
    ],
  },
  {
    title: 'Insights', icon: IconMap,
    items: [
      { to: '/geo-distribution', label: 'Shops to visit', icon: IconMap, keywords: 'geo map where we sell town area' },
      { to: '/market-intelligence', label: 'Market Intelligence', icon: IconMap },
      { to: '/top', label: 'Top Report', icon: IconTrophy, roles: OPS_ROLES, keywords: 'top performers best shops products' },
      { to: '/ai-agent', label: 'Avatar AI (ask anything)', icon: IconSpark },
      { to: '/ai-command-centre', label: 'AI Command Centre', icon: IconSpark },
      { to: '/ai-training', label: 'AI Training Studio', icon: IconSpark },
    ],
  },
  {
    title: 'Control', icon: IconShield,
    items: [
      { to: '/team', label: 'People', icon: IconUsers, keywords: 'team staff users login password change password पासवर्ड' },
      { to: '/device-management', label: 'Device Management', icon: IconShield },
      { to: '/audit-logs', label: 'Audit Logs', icon: IconShield },
      { to: '/notifications', label: 'Notifications', icon: IconDashboard, roles: ALL_ROLES },
      { to: '/sync-queue', label: 'Offline Sync Queue', icon: IconRefresh },
      { to: '/avatar-sync', label: 'System & Startup (Tally / Sync / AI)', icon: IconRefresh, roles: ALL_ROLES },
      { to: '/health', label: 'System Health', icon: IconShield },
      { to: '/data-quality', label: 'Data Quality', icon: IconShield },
      { to: '/loyalty', label: 'Loyalty', icon: IconSpark, keywords: 'loyalty points electrician qr code scan warranty rewards cash out labels' },
      { to: '/company-settings', label: 'Company settings', icon: IconDB, keywords: 'company brand logo colour firm short name voucher tally words menu role credit days' },
      { to: '/settings', label: 'Settings', icon: IconDB },
    ],
  },
  {
    title: 'Older pages', icon: IconGrid,
    items: [
      { to: '/retailer-prestige', label: 'Retailer Prestige (tier now shows in Retailer 360)', icon: IconTrophy, roles: OPS_ROLES },
      { to: '/task-machine', label: 'Task Machine (leaderboard and gifts)', icon: IconTrophy, roles: ['Admin', 'Salesman', 'Senior Salesman', 'Accountant'] },
      { to: '/item-movement', label: 'Item Movement', icon: IconBox },
      { to: '/stock-group', label: 'Sales by Stock Group', icon: IconLayers },
      { to: '/stock-category', label: 'Sales by Stock Category', icon: IconLayers },
      { to: '/month-wise', label: 'Month-wise Report', icon: IconLayers },
      { to: '/firm-wise', label: 'Firm-wise Combined', icon: IconLayers },
      { to: '/expenses', label: 'Expenses (payments only; see Expense Ratio)', icon: IconMinus, roles: ACCOUNTING_ROLES },
      { to: '/payment-inbox', label: 'Payment Inbox', icon: IconWallet, roles: ['Admin', 'Accountant'] },
      { to: '/account-confirmation', label: 'Account Confirmation', icon: IconScale, roles: OPS_ROLES },
      { to: '/pricing', label: 'Pricing Workbook (old; use Price Book)', icon: IconTag },
      { to: '/reconciliation', label: 'Reconciliation', icon: IconScale },
      { to: '/priority-queue', label: 'Priorities', icon: IconDashboard, keywords: 'priority queue' },
      { to: '/salesman-distribution', label: 'Salesman Distribution', icon: IconUsers },
      { to: '/advanced-analytics', label: 'Advanced Analytics', icon: IconLayers },
      { to: '/formulas', label: 'Formula Governance (raw formulas)', icon: IconScale },
      { to: '/ai-settings', label: 'AI Settings & Model Lab', icon: IconSpark },
      { to: '/ai-order-debug', label: 'AI Order Debug Bench', icon: IconReceipt },
      { to: '/usage-budget', label: 'API Usage & Cost Guard', icon: IconShield, cloudHidden: true },
    ],
  },
];

let PAGE_ACCESS: Record<string, Record<string, boolean>> = {};
export function setPageAccessOverrides(map: Record<string, Record<string, boolean>> | null | undefined) {
  PAGE_ACCESS = map || {};
}
export function pageAccessOverrides() { return PAGE_ACCESS; }
export function roleCanOpen(role: Role | undefined, item: NavItem): boolean {
  if (!role) return false;
  if (role === 'Admin') return true;
  const override = PAGE_ACCESS[role]?.[item.to];
  if (typeof override === 'boolean') return override;
  return !!item.roles?.includes(role);
}

export function filterNavByRole(nav: NavSection[], role: Role | undefined, isCloud = false): NavSection[] {
  if (!role) return [];
  // One company has nothing to set side by side.
  const oneFirm = firmList().length === 1;
  // Pages switched off in Company settings go for everybody. Labels use the company's own words.
  const visible = nav.map((section) => ({
    ...section,
    items: section.items.filter((item) => !(isCloud && item.cloudHidden) && !pageOff(item.to) && !(oneFirm && item.to === '/firm-wise')).map((item) => ({ ...item, label: menuText(item.label) })),
  }));
  if (role === 'Admin') return visible.filter((section) => section.items.length > 0);
  return visible
    .map((section) => ({ ...section, items: section.items.filter((item) => roleCanOpen(role, item)) }))
    .filter((section) => section.items.length > 0);
}

export function findNavCrumb(pathname: string): { workspace: string; label: string } {
  if (pathname === '/' || pathname === '') return { workspace: '', label: 'Dashboard' };
  const workspace = Object.entries(WORKSPACE_PATHS).find(([, path]) => path === pathname);
  if (workspace) return { workspace: '', label: workspace[0] };
  if (pathname === '/all-apps') return { workspace: '', label: 'All apps' };
  let best: { workspace: string; label: string; len: number } | null = null;
  for (const section of NAV) {
    for (const item of section.items) {
      if (item.to === '/') continue;
      if (pathname === item.to || pathname.startsWith(item.to + '/') || pathname.startsWith(item.to)) {
        if (!best || item.to.length > best.len) best = { workspace: section.title, label: item.label, len: item.to.length };
      }
    }
  }
  return best ? { workspace: best.workspace, label: menuText(best.label) } : { workspace: '', label: '' };
}
