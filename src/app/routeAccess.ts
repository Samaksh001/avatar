import type { Permissions, Role } from '../types/iam';
import { NAV, roleCanOpen, type NavItem } from './nav';
import { pageOff } from '../../server/lib/companyProfileCore.mjs';

const BELONGS_TO: Record<string, string[]> = {
  '/geo-market': ['/geo-distribution', '/geo-market'],
  '/ledger': ['/ledger', '/retailer-360', '/account-confirmation', '/daybook'],
};
const PREFIX_BELONGS_TO: [string, string][] = [
  ['/retailer-360/', '/retailer-360'],
];
const SHELL = new Set(['/', '/all-apps', '/notifications', '/chat', '/avatar-sync', '/settings']);
const BOOKS_PAGES = new Set([
  '/sales', '/purchase', '/receipt', '/payment', '/expenses', '/daybook', '/voucher-register',
  '/outstanding/receivable', '/outstanding/payable', '/cash-bank', '/ledger', '/ledger-group',
  '/stock', '/item-movement', '/stock-group', '/stock-category', '/purchase-orders', '/top',
  '/month-wise', '/compare', '/firm-wise', '/inactive-customers', '/inactive-items', '/reconciliation',
  '/product-intelligence', '/product-strategy', '/market-intelligence', '/geo-market', '/geo-distribution',
  '/salesman-distribution', '/pricing', '/advanced-analytics',
]);

// These pages show nothing without their own permission.
const NEEDS: Record<string, keyof Permissions> = { '/user-management': 'manageUsers', '/pricing': 'managePricing', '/product-strategy': 'manageProductIntelligence' };

function itemsFor(path: string): NavItem[] {
  const out: NavItem[] = [];
  for (const section of NAV) for (const item of section.items) {
    if (item.to.split('?')[0] === path) out.push(item);
  }
  return out;
}

export function pcPathOpen(role: Role | undefined, pathname: string, permissions: Permissions | null | undefined): boolean {
  if (!role || pageOff(pathname)) return false;
  if (role === 'Admin') return true;
  const path = (pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  if (SHELL.has(path) || path.startsWith('/workspace/')) return true;
  if (NEEDS[path]) return !!permissions?.[NEEDS[path]];
  const prefix = PREFIX_BELONGS_TO.find(([p]) => path.startsWith(p));
  const owners = BELONGS_TO[path] || (prefix ? [prefix[1]] : [path]);
  const items = owners.flatMap(itemsFor);
  if (!items.length) return true; 
  if (items.some((item) => roleCanOpen(role, item))) return true;
  return !!permissions?.viewAllSalesmen && BOOKS_PAGES.has(path);
}
