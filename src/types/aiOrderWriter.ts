
export interface AiCandidate { name: string; group: string; unit: string; closingQty: number; rate: number; score: number; method: string; brand?: string | null }

export interface AiParsedLine {
  logId: number; raw: string; qty: number | null; unit: string | null; itemText: string;
  matched: AiCandidate | null; confidence: 'High' | 'Medium' | 'Low' | 'None';
  method: string; score: number; candidates: AiCandidate[];
  matchQuality?: 'High' | 'Medium' | 'Low' | 'None';
  priceMissing?: boolean;
  brandHint?: string | null;
  llmAssisted?: boolean;
}

export interface AiParseResponse { ok: boolean; lines: AiParsedLine[] }

export interface RetailerMatch { name: string; firm: string; score: number; confidence: 'High' | 'Medium' | 'Low' }

export interface AiChatItem extends AiParsedLine {
  focQty: number; focNote: string | null; prefix: string | null; usedPrefix: boolean; combinedText: string;
}
export interface AiChatBlock {
  retailerNameGuess: string; retailerMatch: RetailerMatch | null; orderNumberGuess: string | null;
  notes: string[]; items: AiChatItem[];
}
export interface AiChatParseResponse { ok: boolean; blocks: AiChatBlock[] }

export interface AiWriterReports {
  cards: { totalParsed: number; matched: number; lowConfidence: number; corrections: number; failedSearch: number };
  aiMatchedOrderReport: any[]; lowConfidenceItemReport: any[]; manualCorrectionReport: any[];
  aliasImprovementReport: { typedAs: string; shouldMatchTo: string; occurrences: number }[];
  failedProductSearchReport: any[]; mostSearchedProductReport: { text: string; count: number }[];
}
