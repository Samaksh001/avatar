import type { PIStatus } from './productIntelligence';
import type { GeoConfidence, GeoOverview } from './geoMarket';

export type DistLevel = 'city' | 'district' | 'state' | 'salesmen' | 'marketLabel';

export interface DistributionOverview extends GeoOverview {
  avatarCategoryCount: number;
  avgWidthPercent: number;
  avgDepth: number;
  avgWidthNumerator?: number;
  avgWidthWeight?: number;
  avgDepthNumerator?: number;
  avgDepthWeight?: number;
  retailersWithRangeKeeper: number;
  conversionTargets: number;
}

export interface TerritoryRow {
  territory: string; level: DistLevel; city: string; district: string; state: string;
  avatarSales: number; avatarQty: number; wholesaleSales: number;
  totalRetailers: number; retailersBuyingAvatar: number;
  widthPercent: number; avgDepth: number; rangeKeeperPresencePercent: number;
  avatarProductCount: number; avatarCategoryCount: number; wholesaleCategoryCount: number;
  topAvatarProduct: string; topWholesaleProduct: string;
  growthPercent: number | null; trend: string; opportunityScore: number; riskScore: number;
  classification: string; confidence: GeoConfidence;
}
export interface TerritoryResponse { rows: TerritoryRow[]; level: DistLevel; total: { avatarSales: number; wholesaleSales: number } }

export interface RetailerDepthRow {
  retailer: string; firm: string; city: string; district: string; salesman: string;
  totalSales: number; avatarSales: number; wholesaleSales: number;
  avatarCategoryCount: number; avatarProductCount: number;
  rangeKeeperBought: number; rangeKeeperMissing: number;
  depthScore: number; wholesaleDependencyScore: number; opportunityFlag: boolean;
  lastAvatarPurchase: string; classification: string; recommendation: string;
}
export interface RetailerDepthResponse { rows: RetailerDepthRow[]; rkUniverse: number }

export interface ProductDistRow {
  product: string; isRolledUp?: boolean; skuCount?: number; matchedStockGroup?: string;
  classification: string; statuses: PIStatus[];
  citiesSoldIn: number; districtsSoldIn: number; retailersBuying: number;
  totalSales: number; totalQuantity: number;
  strongestCity: string; weakestCity: string; absentHighValueCities: string[];
  pushAllowed: string; recommendation: string;
}
export interface ProductDistResponse { rows: ProductDistRow[] }
export interface ProductCityRow { city: string; district: string; retailersBuying: number; sales: number; qty: number; lastSaleDate: string }
export interface ProductCityResponse { rows: ProductCityRow[] }

export interface CrossSellRow {
  retailer: string; city: string; district: string; salesman: string;
  boughtXAmount: number; boughtXQty: number; lastPurchaseDate: string;
  suggested: string; suggestedType: string; productStatus: PIStatus[]; pushAllowed: string;
  opportunityScore: number; reason: string;
}
export interface CrossSellResponse {
  rows: CrossSellRow[]; options: { products: string[]; categories: string[] };
  target?: { x: string; xType: string; y: string; yType: string; yStatuses: PIStatus[]; pushAllowed: string };
  blockedReason?: string; needsInput?: boolean;
}

export interface WholesaleToAvatarRow {
  retailer: string; city: string; district: string; salesman: string;
  wholesaleCategory: string; wholesaleSales: number; wholesaleQty: number;
  equivalentAvatarCategory: string; currentAvatarSales: number; missingAvatarCategory: string;
  opportunityScore: number; suggestedAction: string;
}
export interface UnmappedWholesaleCategory { category: string; sales: number; qty: number; retailerCount: number }
export interface WholesaleToAvatarResponse {
  rows: WholesaleToAvatarRow[]; mappingNote: string;
  unmappedCategories: UnmappedWholesaleCategory[]; avatarCategoryOptions: string[];
}

export interface WholesaleCategoryMapRow {
  id: number; wholesale_category: string; avatar_category: string; note: string | null; created_by: string; created_at: string;
}

export interface ProductRollupMapRow {
  id: number; stock_group: string; rollup_name: string; note: string | null; created_by: string; created_at: string; updated_at: string;
}
export interface ProductRollupCandidateRow {
  stockGroup: string; parentStockGroup: string; skuCount: number; sampleSkus: string[];
  sales: number; qty: number; currentRollupName: string;
}
export interface ProductRollupCandidatesResponse { rows: ProductRollupCandidateRow[] }

export interface SalespersonRow {
  salesman: string; avatarSales: number; wholesaleSales: number;
  cityCoverage: number; districtCoverage: number; totalRetailers: number; retailersBuyingAvatar: number;
  widthPercent: number; avgDepth: number; rangeKeeperPresencePercent: number; avatarCategoryCount: number;
  opportunityScore: number; riskScore: number; riskProductCount: number;
  topProducts: string[]; weakProducts: string[]; growthPercent: number | null; recommendation: string;
}
export interface SalespersonResponse { rows: SalespersonRow[] }

export interface ExpansionFrontierPoint {
  key: string; city: string; district: string; state: string; lat: number; lng: number;
  totalRetailers: number; hasRetailers: boolean;
  distanceKm: number; nearestActiveMarket: string; nearestActiveSales: number;
}
export interface ExpansionFrontierResponse { points: ExpansionFrontierPoint[]; radiusKm: number; level: string }

export interface MarketMeta {
  notes: { id: number; firm: string; market_label: string; level: string; note: string; created_at: string }[];
  tags: { id: number; firm: string; market_label: string; level: string; tag: string; created_at: string }[];
}

export interface AreaParty { name: string; totalSales: number; brandSales: number }
export interface AreaFigures { retailers: number; buyers: number; brandBuyers: number; totalSales: number; brandSales: number; sharePct: number; reachPct: number; parties?: AreaParty[] }
export interface AreaTown extends AreaFigures { city: string; district: string; state: string; lat: number; lng: number }
export interface AreaResponse { brand: string; cities: AreaTown[]; unplaced: AreaFigures; total: AreaFigures; brands: { name: string; amount: number }[] }

export type ShopOfferKind = 'rangeKeeper' | 'crossSell' | 'wholesale' | 'noAvatar';
export interface ShopToVisitRow {
  firm: string; shop: string; town: string; district: string; salesman: string; phone: string;
  offer: string; offerKind: ShopOfferKind; taskType: string; taskProduct: string;
  atStake: number; why: string; also: string[];
  avatarSales: number; totalSales: number; lastBill: string;
}
export interface ShopsToVisitResponse { rows: ShopToVisitRow[]; total: number; counts: Record<ShopOfferKind, number>; brand: string; whyEmpty?: 'noBills' | 'noOwnBrand' | 'noTowns' | 'nothingToOffer' | null; note: string }
