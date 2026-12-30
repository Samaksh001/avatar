import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

async function get<T>(base: string, path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const token = getToken();
  const res = await fetch(`${base}${path}${qs ? '?' + qs : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}
async function post<T>(base: string, path: string, body: any): Promise<T> {
  const token = getToken();
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body) });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export type ProductTaskTargetType = 'item' | 'multi_item' | 'category' | 'range' | 'any';
export type ProductTaskGoal = 'qty' | 'value' | 'buyers' | 'new_buyers' | 'new_retailers' | 'reactivate';
export type ProductTaskStatus = 'Active' | 'Completed' | 'Expired' | 'Cancelled';

export interface ProductTask {
  id: number; firm: string; title: string; description: string | null;
  target_type: ProductTaskTargetType; targetItems: string[]; target_category: string | null;
  target_quantity: number; points_value: number;
  assigned_to_user_id: number | null; assigned_to_name: string;
  period_start: string; period_end: string;
  status: ProductTaskStatus; completed_at: string | null;
  created_by: string | null; created_at: string; updated_at: string;
  goal?: ProductTaskGoal; scope_type?: string | null; scope?: { items?: string[]; category?: string; sheet?: string; section?: string };
}
export interface ProductTaskProgress {
  soldQty: number; targetQty: number; percent: number; done: boolean;
  amount?: number; target?: number; unit?: 'units' | 'rupees' | 'retailers'; waiting?: number;
  counted?: { party: string; date: string; value: number; qty: number; status: string }[];
}
export interface TaskSuggestion { party: string; phone: string; city: string; lastBill: string | null; boughtThisBefore: number; similar180: number; year: number }

export interface CreateProductTaskPayload {
  firm: string; title: string; description?: string;
  targetType: ProductTaskTargetType; targetItems?: string[]; targetCategory?: string;
  targetQuantity: number; pointsValue: number;
  assignedToUserId?: number; assignedToName: string;
  periodStart: string; periodEnd: string;
}

const TASKS_BASE = '/api/product-tasks';
export const productTasksRepo = {
  list: (params: { firm?: string; status?: ProductTaskStatus; assignedToUserId?: number }) => get<{ rows: ProductTask[] }>(TASKS_BASE, '', params),
  get: (id: number) => get<{ task: ProductTask; progress: ProductTaskProgress } | { error: string }>(TASKS_BASE, `/${id}`),
  categories: (firm: string) => get<{ rows: string[] }>(TASKS_BASE, '/categories', { firm }),
  assignees: () => get<{ rows: { id: number; name: string; role: string }[] }>(TASKS_BASE, '/assignees'),
  create: (payload: CreateProductTaskPayload) => post<{ ok: boolean; task?: ProductTask; error?: string }>(TASKS_BASE, '', payload),
  suggestions: (id: number) => get<{ tip: string; rows: TaskSuggestion[] }>(TASKS_BASE, `/${id}/suggestions`),
  cancel: (id: number, reason?: string) => post<{ ok: boolean; task?: ProductTask; error?: string }>(TASKS_BASE, `/${id}/cancel`, { reason }),
  auditLog: () => get<{ rows: any[] }>('', '/api/product-tasks-audit-log'),
};

export interface LeaderboardRow { userId: number; name: string; role: string | null; pointsEarned: number; pointsBalance: number; rank: number }
export interface PointsLedgerEntry { id: number; user_id: number; firm: string | null; event_type: string; source_type: string; source_id: string; points_impact: number; reason: string | null; author: string | null; created_at: string }

const POINTS_BASE = '/api/points';
export const pointsRepo = {
  balance: (userId?: number) => get<{ userId: number; balance: number }>(POINTS_BASE, '/balance', { userId }),
  ledger: (params: { userId?: number; firm?: string } = {}) => get<{ rows: PointsLedgerEntry[] }>(POINTS_BASE, '/ledger', params),
  leaderboard: (params: { firm?: string; periodStart?: string; periodEnd?: string } = {}) => get<{ rows: LeaderboardRow[] }>(POINTS_BASE, '/leaderboard', params),
  balances: () => get<{ rows: { userId: number; name: string; role: string; balance: number; earned: number }[] }>(POINTS_BASE, '/balances'),
  adjust: (userId: number, points: number, reason: string, firm?: string) => post<{ ok: boolean; error?: string }>(POINTS_BASE, '/adjust', { userId, points, reason, firm }),
  undo: (entryId: number) => post<{ ok: boolean; error?: string }>(POINTS_BASE, `/${entryId}/undo`, {}),
};

export type GiftRewardType = 'single_product' | 'choice_of_products' | 'category';
export type RedemptionStatus = 'Requested' | 'Approved' | 'Rejected' | 'Fulfilled';

export interface Gift {
  id: number; firm: string | null; name: string; description: string | null;
  points_cost: number; reward_type: GiftRewardType; category_name: string | null;
  active: boolean; items: string[]; created_by: string | null; created_at: string; updated_at: string;
}
export interface GiftRedemption {
  id: number; gift_id: number; user_id: number; firm: string | null; points_spent: number;
  chosen_item_name: string | null; status: RedemptionStatus; note: string | null;
  requested_at: string; decided_by: string | null; decided_at: string | null; decision_note: string | null; fulfilled_at: string | null;
}

const GIFTS_BASE = '/api/gifts';
export const giftsRepo = {
  list: (params: { firm?: string; activeOnly?: '0' | '1' } = {}) => get<{ rows: Gift[] }>(GIFTS_BASE, '', params),
  create: (payload: { firm?: string; name: string; description?: string; pointsCost: number; rewardType: GiftRewardType; categoryName?: string; items?: string[] }) =>
    post<{ ok: boolean; gift?: Gift; error?: string }>(GIFTS_BASE, '', payload),
  update: (id: number, patch: { name?: string; description?: string; pointsCost?: number; active?: boolean }) => post<{ ok: boolean; gift?: Gift; error?: string }>(GIFTS_BASE, `/${id}`, patch),
  redeem: (id: number, payload: { firm?: string; chosenItemName?: string; note?: string } = {}) => post<{ ok: boolean; redemption?: GiftRedemption; error?: string }>(GIFTS_BASE, `/${id}/redeem`, payload),
  redemptions: (params: { firm?: string; status?: RedemptionStatus; userId?: number; all?: '1' } = {}) => get<{ rows: GiftRedemption[] }>('', '/api/gift-redemptions', params),
  decide: (id: number, decision: 'Approved' | 'Rejected', note?: string) => post<{ ok: boolean; redemption?: GiftRedemption; error?: string }>('', `/api/gift-redemptions/${id}/decide`, { decision, note }),
  fulfil: (id: number) => post<{ ok: boolean; redemption?: GiftRedemption; error?: string }>('', `/api/gift-redemptions/${id}/fulfill`, {}),
};
