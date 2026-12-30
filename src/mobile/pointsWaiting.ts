import type { TaskRow } from '../types/task';
import type { ProductTask } from '../data/repositories/taskMachineRepo';
import { waitingPoints } from './taskPoints';

export function pointsWaiting(fieldRows: TaskRow[] | null | undefined, productRows: ProductTask[] | null | undefined, userId?: number | null): number {
  return waitingPoints(fieldRows || [], productRows || [], userId);
}

export function pointsBalanceText(data: { balance?: unknown } | null | undefined, loading: boolean): string {
  const n = data?.balance;
  if (typeof n === 'number' && Number.isFinite(n)) return n.toLocaleString('en-IN');
  return loading ? '…' : '—';
}
