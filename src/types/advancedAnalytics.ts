
export interface AnalyticsMeta { dimensions: string[]; modes: string[]; retailerOnlyModes: string[]; timeModes: string[]; timeModeLabels: Record<string, string> }

export interface AnalyticsViewResponse {
  dimension?: string; mode?: string; range?: { from: string; to: string }; compareLabel?: string;
  columns: string[]; rows: Record<string, any>[]; error?: string;
}

export interface MonthlyTrendResponse { months: string[]; rows: Record<string, any>[] }

export interface CompareResponse { dimension: string; range: { from: string; to: string }; a: Record<string, any>; b: Record<string, any> }

export interface AvatarVsWholesaleResponse {
  range: { from: string; to: string }; avatar: { amount: number; qty: number }; wholesale: { amount: number; qty: number }; avatarSharePct: number;
}
