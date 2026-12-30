import { useAsync } from '../app/useAsync';
import { taskRepo } from '../data/repositories/taskRepo';
import { productTasksRepo, type ProductTask } from '../data/repositories/taskMachineRepo';
import type { TaskRow } from '../types/task';

export function waitingPoints(tasks: TaskRow[], targets: ProductTask[], userId?: number | null): number {
  const mine = tasks.filter((t) => !userId || t.assigned_to_user_id === userId || !t.assigned_to_user_id);
  const open = mine.filter((t) => t.status !== 'Completed' && t.status !== 'Failed').reduce((n, t) => n + (t.points || 0), 0);
  const checking = mine.filter((t) => t.status === 'Completed' && t.review_status === 'Waiting').reduce((n, t) => n + (t.points || 0), 0);
  const running = targets.filter((t) => t.status === 'Active' && (!userId || t.assigned_to_user_id === userId || !t.assigned_to_user_id)).reduce((n, t) => n + (Number(t.points_value) || 0), 0);
  return open + checking + running;
}

export const POINTS_RULE = 'Points come from tasks. Sales targets count Tally bills, so an order counts once it is billed.';

export function useWaitingPoints(firm: string, userId?: number | null) {
  return useAsync(async () => {
    if (!userId) return null;
    const [plain, product] = await Promise.all([
      taskRepo.list({ firm, assignedToUserId: userId }).catch(() => ({ rows: [] as TaskRow[] })),
      productTasksRepo.list({ firm }).catch(() => ({ rows: [] as ProductTask[] })),
    ]);
    return waitingPoints(plain.rows, product.rows, userId);
  }, [firm, userId]);
}
