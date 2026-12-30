import { getToken } from '../data/repositories/iamRepo';
import type { DateRange, FirmSelection } from '../types';
import type { HierarchyLevel, HierarchyType } from '../types/hierarchy';

export interface MobileOutstandingRow {
  name: string;
  group?: string;
  amount: number;
  firm?: string;
  mobile?: string;
  gstin?: string;
}

export interface MobileOutstandingResponse {
  rows: MobileOutstandingRow[];
  total: { amount: number; count: number; gross?: number; advances?: number };
}

function rangeParams(range: DateRange | null): Record<string, string> {
  return range ? { from: range.from, to: range.to } : {};
}

async function authenticatedGet<T>(path: string, params: Record<string, unknown>): Promise<T> {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const token = getToken();
  const response = await fetch(`${path}?${search.toString()}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${response.status}`);
  }
  return response.json();
}

export const mobileReportingRepo = {
  outstanding: (firm: FirmSelection, type: 'receivable' | 'payable') =>
    authenticatedGet<MobileOutstandingResponse>('/api/outstanding', { firm, type }),

  hierarchyRoots: (firm: FirmSelection, type: HierarchyType, fact: string, range: DateRange | null) =>
    authenticatedGet<HierarchyLevel>('/api/hierarchy/roots', { firm, type, fact, ...rangeParams(range) }),

  hierarchyChildren: (firm: FirmSelection, type: HierarchyType, group: string, fact: string, range: DateRange | null) =>
    authenticatedGet<HierarchyLevel>('/api/hierarchy/children', { firm, type, group, fact, ...rangeParams(range) }),
};
