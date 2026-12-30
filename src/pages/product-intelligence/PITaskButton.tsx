import React from 'react';
import { AssignTaskModal } from '../../components/tasks/AssignTaskModal';
import { inr, numFmt, ymdToDisplay } from '../../utils/format';


export type PITaskKind = 'push' | 'clear';
export interface PITaskTarget {
  tallyName: string;
  displayName?: string;
  classification?: string;
  statuses?: string[];
  weeklyAction?: string;
  currentStock?: number;
  stockValue?: number;
  retailerCount?: number;
  lastSaleDate?: string;
  weeklyReason?: string;
}

const CLEAR_LISTS = new Set(['clear', 'high_stock', 'no_sale', 'declining']);
const SLOW = ['Slow Moving', 'Dead Stock', 'Old Stock'];

export function piTaskKind(p: PITaskTarget, listId?: string): PITaskKind | null {
  if (p.weeklyAction === 'Do Not Push' || p.weeklyAction === 'Manual Review Needed') return null;
  if (p.weeklyAction === 'Push This Week' || listId === 'push_week') return 'push';
  const hasStock = (p.currentStock ?? 1) > 0;
  if (hasStock && (p.weeklyAction === 'Clear Slowly' || (listId && CLEAR_LISTS.has(listId)) || (p.statuses || []).some((s) => SLOW.includes(s)))) return 'clear';
  return null;
}

export function piTaskType(kind: PITaskKind, p: PITaskTarget): string {
  if (kind === 'clear') return p.classification === 'Wholesale' ? 'Clear wholesale stock' : 'Move dead stock carefully';
  return (p.statuses || []).includes('New Launch') ? 'Promote new launch' : 'Push specific Avatar product';
}

export const piTaskLabel = (kind: PITaskKind) => (kind === 'push' ? 'Give to salesman' : 'Clearing task');

export function PITaskButton({ kind, onClick, primary }: { kind: PITaskKind; onClick: () => void; primary?: boolean }) {
  return (
    <button
      className={`${primary ? 'btn-primary' : 'btn-outline'} whitespace-nowrap px-2 py-1 text-[11px]`}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      title={kind === 'push' ? 'Make a task for a salesman to push this product' : 'Make a task for a salesman to clear this stock'}
    >{piTaskLabel(kind)}</button>
  );
}

export function PITaskModal({ firm, kind, target, onClose, onCreated }: {
  firm: string; kind: PITaskKind; target: PITaskTarget; onClose: () => void; onCreated?: () => void;
}) {
  const name = target.tallyName;
  const stock = target.currentStock != null ? `${numFmt(target.currentStock, 0)} in stock${target.stockValue ? ` (${inr(target.stockValue)})` : ''}` : '';
  const lastSale = target.lastSaleDate ? `last sold ${ymdToDisplay(target.lastSaleDate)}` : '';
  const notes = kind === 'push'
    ? [target.retailerCount != null ? `Sold to ${target.retailerCount} shops so far` : '', stock, 'Take it to shops that do not buy it yet.', target.weeklyReason ? `Why: ${target.weeklyReason}` : ''].filter(Boolean).join('. ').replace(/\.\./g, '.')
    : [stock, lastSale, 'Clear it slowly, no deep price cuts.', target.weeklyReason ? `Why: ${target.weeklyReason}` : ''].filter(Boolean).join('. ').replace(/\.\./g, '.');
  return (
    <AssignTaskModal
      firm={firm}
      heading={kind === 'push' ? 'Give to salesman' : 'Clearing task'}
      defaultTitle={`${kind === 'push' ? 'Push' : 'Clear stock'}: ${target.displayName || name}`}
      defaultTaskType={piTaskType(kind, target)}
      targetProductName={name}
      defaultNotes={notes}
      dueInDays={kind === 'push' ? 7 : 14}
      onClose={onClose}
      onCreated={onCreated || (() => {})}
    />
  );
}
