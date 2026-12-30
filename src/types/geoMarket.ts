import type { PIStatus } from './productIntelligence';

export type GeoConfidence = 'High' | 'Medium' | 'Low' | 'Unknown';
export type GeoSource =
  | 'address_city_match' | 'name_city_match' | 'address_district_match' | 'name_district_match'
  | 'state_only' | 'route_fallback' | 'manual_override' | 'unknown';
export type GeoLevel = 'city' | 'district' | 'state';
export type GeoMetric = 'sales' | 'quantity' | 'retailers' | 'products' | 'penetration' | 'width' | 'depth' | 'rangeKeeper' | 'opportunity' | 'risk';

export interface GeoOverview {
  totalLocatedLedgers: number; unknownAddressLedgers: number; totalCustomerLedgers: number;
  activeCities: number; activeDistricts: number; activeStates: number;
  totalAvatarSales: number; totalAvatarQty: number;
  retailersBuyingAvatar: number; avatarProductsSold: number; wholesaleProductsSold: number;
  highOpportunityMarkets: number; highRiskMarkets: number; unknownMarketSales: number;
}

export interface GeoMarketRow {
  market: string; city: string; district: string; state: string;
  lat: number | null; lng: number | null; confidence: GeoConfidence; source: GeoSource;
  avatarSales: number; avatarQty: number; wholesaleSales: number; wholesaleQty: number;
  totalRetailers: number; retailersBuyingAvatar: number;
  avatarProductCount: number; avatarCategoryCount: number; wholesaleCategoryCount: number;
  penetrationPercent: number; repeatRate: number; growthPercent: number | null; trend: string;
  lastSaleDate: string; topAvatarProduct: string; topWholesaleProduct: string;
  complaintIssueSales: number; doNotPushSales: number;
  penetrationScore: number; opportunityScore: number; riskScore: number;
  marketFitFactors: Record<string, number>; opportunityFactors: Record<string, any>; riskFactors: string[];
  classification: 'Strong' | 'Average' | 'Weak'; riskFlag: boolean; recommendation: string;
}
export interface GeoMarketTableResponse { rows: GeoMarketRow[]; total: { avatarSales: number; wholesaleSales: number; retailers: number } }

export interface GeoMapPoint {
  key: string; city: string; district: string; state: string; lat: number; lng: number;
  metricValue: number; avatarSales: number; retailersBuyingAvatar: number;
  penetrationPercent: number; opportunityScore: number; riskScore: number;
  classification: string; confidence: GeoConfidence;
}
export interface GeoMapResponse { points: GeoMapPoint[]; metric: GeoMetric; level: GeoLevel; max: number; notOnMap?: { value: number | null; places: number } }

export interface NameValue { name: string; value: number }
export interface GeoMarketSummary {
  market: string; level: GeoLevel;
  avatarSales: number; avatarQty: number; wholesaleSales: number; wholesaleQty: number;
  totalRetailers: number; retailersBuyingAvatar: number; retailersNotBuyingAvatar: number;
  avatarCategories: number; wholesaleCategories: number; repeatBuyingRetailers: number; lastSaleDate: string;
  monthlyTrend: { month: string; value: number }[];
  topProducts: NameValue[]; topRetailers: NameValue[]; categorySplit: NameValue[]; statusSplit: NameValue[];
  avatarVsWholesale: NameValue[];
}

export interface GeoLedgerRow {
  retailer: string; firm: string; address: string; city: string; district: string; state: string;
  confidence: GeoConfidence; source: GeoSource; salesman: string; ledgerGroupPath: string;
  totalSales: number; avatarSales: number; wholesaleSales: number;
  avatarProducts: number; wholesaleProducts: number; lastSaleDate: string;
}
export interface GeoLedgerResponse { rows: GeoLedgerRow[] }

export interface GeoProductRow {
  product: string; isRolledUp?: boolean; skuCount?: number; matchedStockGroup?: string;
  classification: string; isAvatar: boolean; statuses: PIStatus[];
  stockGroupPath: string; directStockGroup: string; sales: number; quantity: number;
  retailerCount: number; repeatRetailerCount: number; lastSaleDate: string;
  pushAllowed: string; pushWarning: string | null; recommendation: string;
  marketFitScore?: number; marketFitFactors?: Record<string, number>;
}
export interface GeoProductResponse { rows: GeoProductRow[]; total: { sales: number } }

export interface GeoWholesaleRow {
  product: string; category: string; sales: number; quantity: number;
  retailerCount: number; topRetailers: string[]; avatarPresentInCategory: boolean; possibleAvatarOpportunity: string;
}
export interface GeoWholesaleResponse { rows: GeoWholesaleRow[]; total: { sales: number } }

export interface GeoPotentialBasis {
  method: 'average-per-buying-shop' | 'share-of-wholesale' | 'none';
  note: string;
  product?: string;
  totalRetailers?: number | null;
  retailersBuying?: number | null;
  missingRetailers?: number | null;
  avgPerBuyingRetailer?: number;
  baseSales?: number;
  wholesaleSales?: number;
  sharePercent?: number;
  presencePercent?: number;
}

export interface GeoOpportunityRow {
  market: string; city: string; district: string; opportunityType: string; productOrCategory: string;
  currentAvatarSales: number; currentWholesaleSales: number; missingRetailers: number | null; estimatedPotential: number;
  productStatus: PIStatus[]; pushAllowed: string; opportunityScore: number; opportunityFactors: Record<string, any>;
  reason: string; suggestedAction: string;
  potentialBasis?: GeoPotentialBasis;
}
export interface GeoOpportunityResponse { rows: GeoOpportunityRow[]; formula: string }

export interface GeoRangeKeeperRow {
  product: string; market: string; district: string; eligibleRetailerCount: number; retailersBuying: number;
  missingRetailers: number; presencePercent: number; sales: number; qty: number; recommendation: string;
}
export interface GeoRangeKeeperResponse { rows: GeoRangeKeeperRow[]; formula: string }

export interface GeoSuggestionRow {
  product: string; status: string; market: string; action: 'Avoid' | 'Caution' | 'Liquidate' | 'Push' | 'Configure';
  suggestedAction: string; evidence: string; confidence: string; source: string;
}
export interface GeoSuggestionResponse { rows: GeoSuggestionRow[] }

export interface GeoDiagnostics {
  totalCustomerLedgers: number;
  highConfidence: number; mediumConfidence: number; lowConfidence: number; unknown: number;
  withCity: number; withDistrict: number; withState: number; withManualOverride: number;
  withPincodeNoCity: number; withCityNoDistrict: number; missingAddress: number;
  bySource: Record<string, number>;
  masterCounts: { cities: number; districts: number; states: number };
  topUnresolvedBySales: { retailer: string; firm: string; address: string; sales: number; state: string; source: GeoSource; reason: string }[];
  commonUnrecognizedWords: { word: string; count: number }[];
}

export interface GeoResolvedRow {
  firm: string; retailer: string; rawAddress: string;
  city: string; district: string; state: string; marketLabel: string;
  confidence: GeoConfidence; source: GeoSource; unresolvedReason: string;
  overrideCity: string; overrideDistrict: string; overrideState: string; overrideMarketLabel: string;
  note: string; updatedAt: string;
}
export interface GeoResolvedResponse { rows: GeoResolvedRow[] }

export interface GeoOverrideRow {
  ledger_key: string; firm: string; ledger_name: string;
  override_city: string | null; override_district: string | null; override_state: string | null; override_market_label: string | null;
  note: string | null; updated_by: string; updated_at: string;
}
export interface GeoAliasRow {
  id: number; alias: string; city: string | null; district: string | null; state: string | null;
  note: string | null; created_by: string; created_at: string;
}
