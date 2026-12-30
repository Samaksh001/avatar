import { useEffect, useSyncExternalStore } from 'react';

const AS_ON = [/^\/outstanding(\/|$)/, /^\/cash-bank$/, /^\/stock$/];
export const isAsOnPage = (pathname: string): boolean => AS_ON.some((re) => re.test(pathname));

/** Pages that do not read the dates of the top bar (they keep their own, or have none). The top bar hides its dates there. */
const NO_DATES = new RegExp(`^/(?:${[
  'all-apps', 'service-cost', 'expense-ratio', 'transport-expenses', 'company-settings', 'replacement-ratio', 'purchase-plan', 'compare', 'meet', 'field-force', 'product-strategy', 'settings', 'team', 'user-management',
  'data-quality', 'device-management', 'retailer-app', 'loyalty', 'ai-agent', 'audit-logs', 'notifications', 'sync-queue', 'avatar-sync', 'health', 'usage-budget',
  'bulk-formula-editor', 'formulas', 'chat', 'payment-inbox', 'online-payments', 'attendance', 'price-book', 'pricing', 'spares', 'owner-send', 'inactive-customers',
  'inactive-items', 'credit-control', 'promises', 'payment-reminders', 'account-confirmation', 'retailer-prestige', 'advertisement', 'schemes', 'tasks', 'task-machine',
  'sales-targets', 'whatsapp-connect', 'customer-operations', 'service-centres', 'replacement-management', 'market-intelligence', 'priority-queue', 'distribution-scheme', 'retailer-360', 'ai-settings', 'ai-order-debug', 'ai-training',
].join('|')})(?:/|$)`);
export const usesTopDates = (pathname: string): boolean => !NO_DATES.test(pathname);

// A page with tabs: only some tabs read the dates, so the page itself says when the open tab does not.
let hidden = 0;
const heard = new Set<() => void>();
const change = (by: number) => { hidden += by; heard.forEach((fn) => fn()); };
export function useHideTopDates(hide: boolean) {
  useEffect(() => {
    if (!hide) return;
    change(1);
    return () => change(-1);
  }, [hide]);
}
export const useTopDatesHidden = (): boolean => useSyncExternalStore((fn) => { heard.add(fn); return () => { heard.delete(fn); }; }, () => hidden > 0);
