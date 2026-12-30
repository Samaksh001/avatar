
export interface AiAnswer {
  ok: boolean; matchedIntent: string | null; confidence: 'High' | 'Medium' | 'Low' | 'None';
  insight: string; supportingData: any[]; suggestedAction: string | null; dataSource: string | null;
  llmAssisted?: boolean;
  contextUsed?: boolean;
  synthesized?: boolean;   
  factLine?: string;       
}

export interface AiStatus {
  available: boolean;
  localModel: { url: string; model: string } | null;
  transport?: 'local' | 'companion';
  reason?: string;
  deviceId?: string | null;
}

export interface StrategyInsight {
  id: string; category: string; label: string; insight: string; suggestedAction: string | null;
  /** The dates the figure is for, or "As of now". */
  dates?: string;
  dataSource: string | null; supportingCount: number; tone: 'risk' | 'opportunity';
}
export interface TopInsightsResponse { generatedAt: string; insights: StrategyInsight[]; totalFound: number }

export interface ExplainInsightResponse {
  ok: boolean; error?: string;
  id?: string; category?: string; label?: string;
  insight?: string; factLine?: string; suggestedAction?: string | null; dataSource?: string | null;
  supportingData?: any[]; synthesized?: boolean;
}

export interface GuidedQuery {
  id: string;
  category: string;
  label: string;
}
