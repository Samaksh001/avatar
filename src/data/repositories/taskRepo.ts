import type { TaskRow, TaskOverview, CreateTaskPayload } from '../../types/task';
import type { PickPerson } from '../../components/people/PeoplePicker';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/tasks';

async function get<T>(path: string, params?: Record<string, any>): Promise<T> {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const qs = sp.toString();
  const token = getToken();
  const res = await fetch(`${BASE}${path}${qs ? '?' + qs : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}
async function post<T>(path: string, body: any): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() }, body: JSON.stringify(body) });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
  return res.json();
}

export const taskRepo = {
  overview: (firm: string) => get<TaskOverview>('/overview', { firm }),
  types: () => get<{ types: string[]; autoTrackable: string[] }>('/types'),
  assignees: () => get<{ rows: PickPerson[] }>('/assignees'),
  list: (params: { firm?: string; status?: string; assignedToUserId?: number; taskType?: string }) => get<{ rows: TaskRow[] }>('', params),
  detail: (id: number) => get<{ ok: boolean; task: TaskRow }>(`/${id}`),
  create: (payload: CreateTaskPayload) => post<TaskRow & { ok?: boolean; error?: string; movedTo?: string }>('', payload),
  setStatus: (id: number, status: 'Completed' | 'Failed' | 'Pending', note?: string) => post<{ ok: boolean; task: TaskRow; error?: string; pointsAdded?: number; pointsWaiting?: number }>(`/${id}/status`, { status, note }),
  note: (id: number, note: string) => post<{ ok: boolean; task?: TaskRow; error?: string }>(`/${id}/note`, { note }),
  review: (id: number, decision: 'accept' | 'send_back', note?: string) => post<{ ok: boolean; task?: TaskRow; error?: string; pointsAdded?: number }>(`/${id}/review`, { decision, note }),
  edit: (id: number, patch: { title?: string; dueDate?: string; points?: number; notes?: string; assignedToUserId?: number; assignedToName?: string }) => post<{ ok: boolean; task?: TaskRow; error?: string }>(`/${id}/edit`, patch),
  remove: (id: number) => post<{ ok: boolean; error?: string }>(`/${id}/delete`, {}),
  auditLog: (limit?: number) => get<{ rows: any[] }>('/audit-log', { limit }),
};
