import type { PIStatus } from './productIntelligence';

export type MarketSource = 'ledger_city' | 'ledger_district' | 'parsed_address' | 'ledger_group_route' | 'salesman_route' | 'manual_override' | 'unknown';
export type MarketConfidence = 'High' | 'Medium' | 'Low';
export type PushAllowed = 'Yes' | 'Limited' | 'Careful' | 'No' | 'Liquidation only' | 'Unknown';
export type MarketLevel = 'marketLabel' | 'city' | 'district' | 'salesmenRoute';

export interface MIOverview {
  totalSales: number; totalQty: number;
  activeMarkets: number; activeCities: number; activeDistricts: number;
  activeRetailers: number; activeProducts: number;
  strongMarkets: number; weakMarkets: number;
  marketOpportunityValue: number;
  complaintIssueSales: number; doNotPushSales: number; unknownMarketSales: number;
  highPotentialMarkets: number; rangeKeeperMissingMarkets: number;
}

export interface MIMarketRow {
  market: string; city: string; district: string; source: MarketSource; confidence: MarketConfidence;
  totalSales: number; totalQty: number;
  retailerCount: number; activeRetailerCount: number;
  avatarProductCount: number; avatarCategoryCount: number;
  topProduct: string; topCategory: string;
  growthPercent: number | null; trend: 'Rising' | 'Stable' | 'Declining' | 'New';
  penetrationScore: number; opportunityScore: number; riskScore: number;
  marketFitFactors: Record<string, number>; opportunityFactors: Record<string, any>; riskFactors: string[];
  classification: 'Strong' | 'Average' | 'Weak';
  pushAllowed: PushAllowed; recommendation: string;
}
export interface MIMarketPerformanceResponse { rows: MIMarketRow[]; total: { sales: number; qty: number } }

export interface MIProductMarketRow {
  product: string; statuses: PIStatus[]; market: string; city: string; district: string;
  sales: number; quantity: number; retailerCount: number; repeatRetailerCount: number; lastSaleDate: string;
  growthPercent: number | null; marketFitScore: number; marketFitFactors: Record<string, number>;
  pushAllowed: PushAllowed; pushWarning: string | null; recommendation: string;
}
export interface MIProductMarketResponse { rows: MIProductMarketRow[]; total: { sales: number } }

export interface MICategoryMarketRow {
  category: string; market: string; sales: number; quantity: number;
  retailerCount: number; productCount: number; avatarProductCount: number;
  growthPercent: number | null; trend: string; weakMarketFlag: boolean; opportunityScore: number;
}
export interface MICategoryMarketResponse { rows: MICategoryMarketRow[]; total: { sales: number } }

export interface MIStrongMarketRow {
  market: string; city: string; district: string; product: string; category: string;
  sales: number; quantity: number; retailerCount: number; growthPercent: number | null;
  reasonStrong: string; recommendedAction: string;
}
export interface MIStrongMarketsResponse { rows: MIStrongMarketRow[]; thresholdInfo: string }

export interface MIWeakMarketRow {
  market: string; product: string; category: string; expectedDemandIndicator: string;
  currentSales: number; missingRetailers: number | null; lowRepeatRate: boolean;
  weakReason: string; recommendedAction: string;
}
export interface MIWeakMarketsResponse { rows: MIWeakMarketRow[]; thresholdInfo: string }

export interface MIGapRow {
  market: string; productOrCategory: string;
  totalActiveRetailers: number; retailersBuying: number; missingRetailers: number;
  currentSales: number; estimatedPotential: number; estimatedPotentialNote: string;
  opportunityScore: number; suggestedAction: string;
}
export interface MIGapResponse { rows: MIGapRow[] }

export interface MIOpportunityRow {
  market: string; productOrCategory: string; opportunityScore: number; opportunityFactors: Record<string, any>;
  estimatedOpportunityValue: number; recommendedProduct: string; productStatus: PIStatus[];
  pushAllowed: PushAllowed; nextAction: string;
}
export interface MIOpportunityResponse { rows: MIOpportunityRow[]; formula: string }

export interface MIRiskRow {
  market: string; product: string; status: string; sales: number; qty: number; retailerCount: number;
  riskReason: string; action: string;
}
export interface MIRiskResponse { rows: MIRiskRow[] }

export interface MIRangeKeeperRow {
  product: string; market: string; eligibleRetailerCount: number; retailersBuying: number;
  missingRetailers: number; presencePercent: number; sales: number; qty: number; recommendation: string;
}
export interface MIRangeKeeperResponse { rows: MIRangeKeeperRow[]; formula: string }

export interface MIDiagnostics {
  totalRetailers: number; withCity: number; withDistrict: number; withAddressParsing: number;
  withRouteFallback: number; withManualOverride: number; unknownRetailers: number; unknownMarketSales: number;
  bySource: Record<MarketSource, number>;
  topUnresolvedBySales: { retailer: string; sales: number; source: MarketSource }[];
}

export interface MIDrilldownRetailerRow { retailer: string; sales: number; qty: number; voucherCount: number; lastSaleDate: string }
export interface MIDrilldownProductRow { product: string; statuses: PIStatus[]; sales: number; qty: number; lastSaleDate: string }

export interface MIOverrideRow {
  id: number; ledger_key: string; firm: string; ledger_name: string;
  city: string | null; district: string | null; state: string | null; market_label: string | null;
  note: string | null; updated_by: string; updated_at: string;
}

export interface MIResolvedRetailerRow {
  firm: string; retailer: string; city: string; district: string; state: string; marketLabel: string;
  source: MarketSource; confidence: MarketConfidence;
  overrideCity: string; overrideDistrict: string; overrideMarketLabel: string; note: string;
  updatedBy: string; updatedAt: string;
}

export interface MIGoneQuietRow {
  firm: string; shop: string; town: string; district: string; salesman: string; phone: string;
  lastBill: string; daysQuiet: number; usedToBuy: number; bills: number; topGroups: string[];
}
export interface MIGoneQuietResponse { rows: MIGoneQuietRow[]; total: number; fromDays: number; toDays: number; note: string }
