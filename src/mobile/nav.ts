import type { Role } from '../types/iam';
import { menuText } from '../app/nav';
import { pageOff } from '../../server/lib/companyProfileCore.mjs';
import {
  IconSales, IconReceipt, IconUsers, IconWallet, IconBox, IconClock,
  IconSpark, IconTrophy, IconTag, IconRefresh, IconShield, IconLayers, IconHome, IconTask, IconBell, IconBook, IconCart, IconMap, IconChat, IconBoard,
} from '../components/ui/Icons';

export interface MTab { to: string; label: string; icon: any }
export type MoreGroup = 'Field team' | 'Retailers' | 'Orders' | 'Tools';
export interface MMoreItem { to: string; label: string; icon: any; roles: Role[]; group: MoreGroup }

export const BOTTOM_NAV: Record<Role, MTab[]> = {
  'Company Salesman': [], 
  Admin: [
    { to: '/m', label: 'Home', icon: IconHome },
    { to: '/m/reports', label: 'Reports', icon: IconSales },
    { to: '/m/parties', label: 'Parties', icon: IconUsers },
    { to: '/m/stock', label: 'Stock', icon: IconBox },
    { to: '/m/order-desk', label: 'Orders', icon: IconReceipt },
  ],
  Accountant: [
    { to: '/m', label: 'Home', icon: IconHome },
    { to: '/m/order-desk', label: 'Orders', icon: IconReceipt },
    { to: '/m/shortage', label: 'Shortages', icon: IconTag },
    { to: '/m/parties', label: 'Parties', icon: IconUsers },
    { to: '/m/reports', label: 'Reports', icon: IconSales },
  ],
  Salesman: [
    { to: '/m', label: 'Home', icon: IconHome },
    { to: '/m/retailers', label: 'Retailers', icon: IconUsers },
    { to: '/m/orders', label: 'Orders', icon: IconReceipt },
    { to: '/m/credit', label: 'Collect', icon: IconWallet },
    { to: '/m/visits', label: 'Visits', icon: IconMap },
  ],
  'Senior Salesman': [
    { to: '/m', label: 'Home', icon: IconHome },
    { to: '/m/team', label: 'Team', icon: IconUsers },
    { to: '/m/retailers', label: 'Retailers', icon: IconBook },
    { to: '/m/orders', label: 'Orders', icon: IconReceipt },
    { to: '/m/visits', label: 'Visits', icon: IconMap },
  ],
  Dispatcher: [
    { to: '/m', label: 'Home', icon: IconHome },
    { to: '/m/bills', label: 'Bills', icon: IconReceipt },
    { to: '/m/packing', label: 'Packing', icon: IconBox },
    { to: '/m/transport', label: 'Transport', icon: IconLayers },
    { to: '/m/purchases', label: 'Purchases', icon: IconCart },
  ],
};

export const MORE_GROUPS: MoreGroup[] = ['Orders', 'Field team', 'Retailers', 'Tools'];
export const MORE_ITEMS: MMoreItem[] = [
  { to: '/m/order', label: 'Post an order', icon: IconCart, roles: ['Salesman', 'Senior Salesman'], group: 'Orders' },
  { to: '/m/credit', label: 'Collections & promises', icon: IconWallet, roles: ['Senior Salesman'], group: 'Orders' },
  { to: '/m/credit?tab=promises', label: 'Payment promises', icon: IconClock, roles: ['Admin', 'Accountant'], group: 'Orders' },
  { to: '/m/dispatch', label: 'App orders in dispatch', icon: IconBox, roles: ['Salesman', 'Senior Salesman', 'Dispatcher', 'Admin'], group: 'Orders' },
  { to: '/m/approvals', label: 'Approve orders', icon: IconShield, roles: ['Admin'], group: 'Orders' },
  { to: '/m/bills', label: 'Bills & dispatch (to send / sent)', icon: IconReceipt, roles: ['Admin'], group: 'Orders' },
  { to: '/m/packing', label: 'Packing', icon: IconBox, roles: ['Admin'], group: 'Orders' },
  { to: '/m/transport', label: 'Transport (vehicle, LR, nag, freight)', icon: IconLayers, roles: ['Admin'], group: 'Orders' },
  { to: '/m/purchases', label: 'Purchase bills: transport, nag, freight', icon: IconCart, roles: ['Admin'], group: 'Orders' },
  { to: '/m/buying', label: 'Buying & safety stock (what to buy, orders)', icon: IconCart, roles: ['Admin'], group: 'Orders' },
  { to: '/m/credit', label: 'Collections, holds & promises', icon: IconWallet, roles: ['Admin'], group: 'Orders' },
  { to: '/m/shortage', label: 'Shortages', icon: IconTag, roles: ['Salesman', 'Senior Salesman', 'Admin', 'Dispatcher', 'Accountant'], group: 'Orders' },
  { to: '/m/bills', label: 'Bills & dispatch', icon: IconReceipt, roles: ['Salesman', 'Senior Salesman'], group: 'Orders' },
  { to: '/m/visits', label: 'Attendance & visits', icon: IconClock, roles: ['Admin'], group: 'Field team' },
  { to: '/m/meet', label: 'Electrician meet', icon: IconUsers, roles: ['Admin', 'Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher'], group: 'Field team' },
  { to: '/m/tasks', label: 'Tasks', icon: IconTask, roles: ['Admin', 'Salesman', 'Senior Salesman', 'Dispatcher'], group: 'Field team' },
  { to: '/m/task-machine', label: 'Task Machine', icon: IconTrophy, roles: ['Admin', 'Salesman', 'Senior Salesman'], group: 'Field team' },
  { to: '/m/competitor', label: 'Competitor report', icon: IconTag, roles: ['Admin', 'Salesman', 'Senior Salesman'], group: 'Field team' },
  { to: '/m/retailers', label: 'Retailer 360', icon: IconUsers, roles: ['Admin', 'Accountant'], group: 'Retailers' },
  { to: '/m/stock', label: 'Stock', icon: IconBox, roles: ['Senior Salesman', 'Salesman', 'Accountant', 'Dispatcher'], group: 'Retailers' },
  { to: '/m/prices', label: 'Price list', icon: IconTag, roles: ['Admin', 'Salesman', 'Senior Salesman', 'Accountant'], group: 'Retailers' },
  { to: '/m/schemes', label: 'Schemes', icon: IconTrophy, roles: ['Admin', 'Salesman', 'Senior Salesman', 'Accountant'], group: 'Retailers' },
  { to: '/m/chat', label: 'Chat', icon: IconChat, roles: ['Admin', 'Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher'], group: 'Retailers' },
  { to: '/m/advertisement', label: 'Advertisement', icon: IconTag, roles: ['Admin', 'Salesman', 'Senior Salesman', 'Accountant'], group: 'Retailers' },
  { to: '/m/people', label: 'People & logins', icon: IconUsers, roles: ['Admin'], group: 'Tools' },
  { to: '/m/operations', label: 'Operations', icon: IconLayers, roles: ['Admin'], group: 'Tools' },
  { to: '/m/search', label: 'Search everything', icon: IconBook, roles: ['Admin'], group: 'Tools' },
  { to: '/m/ai', label: 'Number cards (old AI)', icon: IconSpark, roles: ['Admin'], group: 'Tools' },
  { to: '/m/reports/all', label: 'Ledger & stock trees', icon: IconSales, roles: ['Admin', 'Accountant'], group: 'Tools' },
  { to: '/m/notifications', label: 'Notifications', icon: IconBell, roles: ['Admin', 'Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher'], group: 'Tools' },
  { to: '/m/outbox', label: 'Offline queue', icon: IconRefresh, roles: ['Admin', 'Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher'], group: 'Tools' },
];

export interface MAction { label: string; to: string; icon: any; needs?: string }
export const HOME_ACTIONS: Record<Role, MAction[]> = {
  'Company Salesman': [],
  Salesman: [
    { label: 'Order', to: '/m/order', icon: IconCart },
    { label: 'Promise', to: '/m/credit?new=promise', icon: IconClock },
    { label: 'Statement', to: '/m/retailers?for=statement', icon: IconBook },
    { label: 'Tasks', to: '/m/tasks', icon: IconTask },
    { label: 'Prices', to: '/m/prices', icon: IconTag },
    { label: 'Map', to: '/m/retailers?v=map', icon: IconMap },
    { label: 'Chat', to: '/m/chat', icon: IconChat },
    { label: 'Boards', to: '/m/advertisement', icon: IconBoard },
  ],
  'Senior Salesman': [
    { label: 'Order', to: '/m/order', icon: IconCart },
    { label: 'Collect', to: '/m/credit?tab=outstanding', icon: IconWallet },
    { label: 'Tasks', to: '/m/tasks', icon: IconTask },
    { label: 'New task', to: '/m/tasks?new=1', icon: IconShield, needs: 'createTasks' },
    { label: 'Prices', to: '/m/prices', icon: IconTag },
    { label: 'Map', to: '/m/retailers?v=map', icon: IconMap },
    { label: 'Chat', to: '/m/chat', icon: IconChat },
    { label: 'Boards', to: '/m/advertisement', icon: IconBoard },
  ],
  Admin: [
    { label: 'Post order', to: '/m/order', icon: IconCart },
    { label: 'Approve', to: '/m/approvals', icon: IconShield },
    { label: 'Field team', to: '/m/team', icon: IconMap },
    { label: 'Ask AI', to: '/m/assistant', icon: IconSpark },
    { label: 'People', to: '/m/people', icon: IconUsers },
    { label: 'Chat', to: '/m/chat', icon: IconChat },
  ],
  Accountant: [
    { label: 'Approve', to: '/m/approvals', icon: IconShield },
    { label: 'Holds', to: '/m/credit?tab=holds', icon: IconWallet },
    { label: 'Promises', to: '/m/credit', icon: IconClock },
    { label: 'Day book', to: '/m/reports/daybook', icon: IconBook },
  ],
  Dispatcher: [
    { label: 'To send', to: '/m/bills', icon: IconClock },
    { label: 'Sent', to: '/m/bills?tab=sent', icon: IconReceipt },
    { label: 'In dispatch', to: '/m/dispatch', icon: IconBox },
    { label: 'Chat', to: '/m/chat?tab=team', icon: IconChat },
    { label: 'Tasks', to: '/m/tasks', icon: IconTask },
  ],
};

export function moreForRole(role: Role): MMoreItem[] {
  const onBar = new Set((BOTTOM_NAV[role] || []).map((t) => t.to));
  return MORE_ITEMS.filter((i) => i.roles.includes(role) && !onBar.has(i.to) && !pageOff(i.to)).map((i) => ({ ...i, label: menuText(i.label) }));
}
