import type { AttendanceDays, AttendanceRow, VisitRow, FieldForceOverview, VisitReasons, FieldForceSettings, EndVisitResponse, TodayShopsResponse } from '../../types/fieldForce';
import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';

const BASE = '/api/field-force';

export type MyCompany = { firm: string; name: string; oldBooks: boolean; shops: number | null };
export type MyCompaniesResponse = { ok: boolean; everyone?: boolean; firms: MyCompany[] };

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
  return res.json(); 
}

export const fieldForceRepo = {
  days: async (from: string, to: string): Promise<AttendanceDays> => {
    const token = getToken();
    const res = await fetch(`/api/attendance/days?${new URLSearchParams({ from, to })}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(body.error || `${res.status}`), { status: res.status });
    return body;
  },
  overview: (firm: string) => get<FieldForceOverview>('/overview', { firm }),
  attendanceToday: () => get<{ ok: boolean; attendance: AttendanceRow | null }>('/attendance/today'),
  attendance: (params: { month?: string; date?: string; salesman?: string }) => get<{ rows: AttendanceRow[] }>('/attendance', params),
  checkIn: (firm: string, lat?: number, lng?: number, note?: string) => post<{ ok: boolean; error?: string; attendance?: AttendanceRow }>('/check-in', { firm, lat, lng, note }),
  checkOut: (lat?: number, lng?: number) => post<{ ok: boolean; error?: string; attendance?: AttendanceRow }>('/check-out', { lat, lng }),
  visits: (params: { firm?: string; flagOnly?: boolean; retailer?: string; salesman?: string; month?: string }) => get<{ rows: VisitRow[] }>('/visits', { ...params, flagOnly: params.flagOnly ? '1' : undefined }),
  pastVisits: (params: { firm?: string; from: string; to: string }) => get<{ rows: (VisitRow & { city?: string })[] }>('/visits', { ...params, withTown: '1' }),
  startVisit: (firm: string, retailerLedgerName: string, lat?: number, lng?: number, note?: string) => post<{ ok: boolean; error?: string; id?: number }>('/visits/start', { firm, retailerLedgerName, lat, lng, note }),
  endVisit: (id: number, patch: { orderCreated?: boolean; orderRef?: string; noOrderReason?: string; longVisitReason?: string; note?: string }) => post<EndVisitResponse>(`/visits/${id}/end`, patch),
  reviewVisit: (id: number, status: string, note?: string, moveShopHere?: boolean) => post<{ ok: boolean; error?: string; visit?: VisitRow }>(`/visits/${id}/review`, { status, note: note || undefined, moveShopHere: moveShopHere || undefined }),
  visitReasons: () => get<VisitReasons>('/visit-reasons'),
  visitRetailers: (firm: string, search: string) => get<{ rows: { id?: string; ledgerName: string; state?: string; firm?: string; mine: boolean; exact?: boolean; underSalesman?: string | null }[]; more?: { mine: number; others: number } }>('/visit-retailers', { firm, search }),
  visitParty: (firm: string, retailerLedgerName: string, source: 'visit-search' | 'search' = 'visit-search') =>
    post<{ ok: boolean; error?: string; inScope?: boolean; firm?: string; ledgerName?: string; underSalesman?: string | null }>('/visit-party', { firm, retailerLedgerName, source }),
  openVisit: (firm?: string) => get<{ ok: boolean; visit: VisitRow | null; visits?: VisitRow[] }>('/visits/open', { firm }),
  todayShops: (firm: string, limit?: number) => get<TodayShopsResponse>('/today-shops', { firm, limit }),
  myCompanies: () => get<MyCompaniesResponse>('/my-companies'),
  settings: () => get<FieldForceSettings>('/settings'),
  saveSettings: (patch: Record<string, any>) => post<{ ok: boolean; error?: string; field?: string; settings: FieldForceSettings }>('/settings', patch),
  auditLog: () => get<{ rows: any[] }>('/audit-log'),
};
