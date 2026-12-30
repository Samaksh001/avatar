import type { PIStatus, PIClassification } from '../../types/productIntelligence';

export const ALL_STATUSES: PIStatus[] = [
  'Range Keeper', 'Selling', 'High Potential', 'New Launch', 'Seasonal',
  'Cost Issue', 'Product Issue', 'Complaint Issue', 'Old Stock',
  'Slow Moving', 'Dead Stock', 'Contractor Product', 'Retail Product',
  'Rural Product', 'Urban Product', 'Market Specific',
  'Do Not Push', 'Push Carefully', 'Priority Push',
];

export const ALL_CLASSIFICATIONS: PIClassification[] = ['Avatar', 'Wholesale', 'Unknown'];

export const STATUS_COLORS: Record<string, string> = {
  'Range Keeper':     'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  'Selling':          'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  'High Potential':   'bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300',
  'New Launch':       'bg-teal-100 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300',
  'Seasonal':         'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300',
  'Cost Issue':       'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  'Product Issue':    'bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300',
  'Complaint Issue':  'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  'Old Stock':        'bg-yellow-100 text-yellow-700 dark:bg-yellow-950/50 dark:text-yellow-300',
  'Slow Moving':      'bg-slate-100 text-slate-600 dark:bg-slate-800/50 dark:text-slate-400',
  'Dead Stock':       'bg-gray-200 text-gray-700 dark:bg-gray-800 dark:text-gray-400',
  'Contractor Product':'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300',
  'Retail Product':   'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  'Rural Product':    'bg-lime-100 text-lime-700 dark:bg-lime-950/50 dark:text-lime-300',
  'Urban Product':    'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
  'Market Specific':  'bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-950/50 dark:text-fuchsia-300',
  'Do Not Push':      'bg-red-50 text-red-600 ring-1 ring-red-400 dark:bg-red-950/30 dark:text-red-400',
  'Push Carefully':   'bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400',
  'Priority Push':    'bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
};

export const CLASS_COLORS: Record<string, string> = {
  Avatar:   'bg-[var(--accent-soft)] text-[var(--accent-text)]',
  Wholesale: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300',
  Unknown:   'bg-[var(--surface-3)] text-[var(--text-3)]',
};

export const PUSH_PRIORITY_OPTIONS = ['Normal', 'Low', 'High', 'Priority', 'Avoid'];

export const RISK_STATUSES: PIStatus[] = ['Complaint Issue', 'Product Issue', 'Cost Issue', 'Do Not Push', 'Dead Stock'];

export const STATUS_WARNINGS: Partial<Record<PIStatus, { level: 'red' | 'amber'; msg: string }>> = {
  'Complaint Issue': { level: 'red',   msg: 'Complaint Issue product — active push should be avoided.' },
  'Product Issue':   { level: 'red',   msg: 'Product Issue — controlled push only. Review issue reason.' },
  'Cost Issue':      { level: 'amber', msg: 'Cost Issue — difficult to sell at current margins.' },
  'Do Not Push':     { level: 'red',   msg: 'Do Not Push — exclude from recommendations.' },
  'Dead Stock':      { level: 'amber', msg: 'Dead Stock — controlled liquidation only, no aggressive push.' },
};
