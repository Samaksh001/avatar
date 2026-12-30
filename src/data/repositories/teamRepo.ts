import { getToken } from './iamRepo';

export interface TeamMember {
  userId: number; name: string; role: string; self: boolean; tallyGroup: string; handAssigned: number;
  shops: number; sales: number; due: number; owing: number;
  promises: { made: number; open: number; kept: number; broken: number; keptValue: number; brokenValue: number; reliability: number | null };
  today: { checkedIn: boolean; checkInTime: string | null; visits: number };
  leadsOnly?: boolean; 
  problem: string | null;
}
export interface TeamSummaryResponse {
  ok: boolean; everyone?: boolean; error?: string;
  members: TeamMember[];
  totals: { salesmen: number; shops: number; sales: number; due: number; owing: number } | null;
  topShops?: { id: string; firm: string; ledgerName: string; ownerId: number; ownerName: string; totalSales: number; outstanding: number }[];
}

export const teamRepo = {
  async summary(firm: string): Promise<TeamSummaryResponse> {
    const token = getToken();
    const res = await fetch(`/api/team/summary?${new URLSearchParams({ firm })}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) { const b = await res.json().catch(() => ({})); throw Object.assign(new Error(b.error || `${res.status}`), { status: res.status }); }
    return res.json();
  },
};
