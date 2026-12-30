
export interface ProductForecast {
  itemKey: string; firm?: string; tallyName: string; category: string; statuses: string[];
  strategicScore: number; classification: string; forecastMode: 'Demand' | 'Liquidation';
  pushRecommendation: boolean; pushRecommendationReason: string | null;
  forecastScore: number; lowerForecast: number; expectedForecast: number; upperForecast: number; forecastRevenue: number;
  confidenceScore: number; stockoutRisk: string; overstockRisk: string; recommendedReorder: number; reorderDate: string | null; stockCoverageDays: number;
  retailerOpportunity: number; marketOpportunity: number; salesmanOpportunity: number;
  topPositiveFactors: string[]; topNegativeFactors: string[]; actionRecommendation: string;
  currentStock: number; stockValue: number; salesQty: number; salesValue: number; retailerCount: number;
  orderNow?: boolean; onOrder?: number; minStock?: number;
  monthlySalesQty?: number; salesWindowDays?: number; lastSaleDate?: string;
}

export interface LiquidationPlan {
  itemKey: string; tallyName: string; expectedMonthsToClear: number | null;
  bestRetailers: string[]; bestMarkets: string[]; suggestion: string;
}

export interface ProductStrategyReport {
  cards: { totalProducts: number; pushRecommended: number; neverPush: number; deadStock: number; highStockoutRisk: number; reorderNow: number };
  classificationBreakdown: { classification: string; count: number }[];
  forecasts: ProductForecast[];
  liquidation: LiquidationPlan[];
}

export interface RetailerDepthRow { retailer: string; currentCategories: number; possibleCategories: number; depthPct: number; missingCategories: number; totalSales: number }
export interface SalesmanExecutionRow { salesman: string; visits: number; productive: number; flagged: number; productivePct: number; avgMinutes: number; taskCompletion: number; taskTotal: number; taskCompletionPct: number }

export interface StrategyWeights {
  historicalDemand: number; retailerDepth: number; marketOpportunity: number; salesmanExecution: number;
  wholesaleConversion: number; strategicScore: number; schemeImpact: number; seasonalIndex: number; lostOrderRecovery: number;
  updatedAt: string;
}
