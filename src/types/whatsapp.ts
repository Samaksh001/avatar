
export type WaMode = 'bot' | 'human';
export type WaConvStatus = 'open' | 'pending_human' | 'unknown' | 'resolved' | 'blocked';
export type WaIdentityStatus = 'linked' | 'needs_review' | 'multiple_matches' | 'unknown' | 'blocked';

export interface WaConversation {
  id: number;
  phone: string;
  phoneRaw?: string | null;
  profileName?: string | null;
  firm?: string | null;
  retailerLedgerId?: string | null;
  retailerName?: string | null;
  mode: WaMode;
  assignedStaff?: string | null;
  status: WaConvStatus;
  identityStatus: WaIdentityStatus;
  unreadCount: number;
  lastMessage?: string | null;
  lastIntent?: string | null;
  lastConfidence?: number | null;
  lastMessageAt?: string | null;
  updatedAt?: string;
  waiting1h?: boolean;
}

export interface WaStaffSilent {
  handedOver: boolean;
  waiting1h: boolean;
  waitingSince: string | null;
  autoAnswerAt: string | null;
  autoAnswerOff: boolean;
  fallbackEnabled: boolean;
  minutes: number;
  last: { outcome: string; reason?: string | null; at?: string } | null;
}

export type WaFolderKey = 'lead' | 'order' | 'payment' | 'service' | 'complaint' | 'dispatch' | 'scheme' | 'staff' | 'other';
export interface WaFolderDef { key: WaFolderKey; label: string; short: string; }
export interface WaFolderCount { key: WaFolderKey | 'all'; label: string; short: string; total: number; unread: number; unreadChats: number; }
export interface WaHandoff { kind: 'complaint' | 'replacement'; id: number; reference?: string | null; by?: string | null; at?: string | null; }
export interface WaSort {
  category: WaFolderKey;
  confidence: number | null;
  reason: string | null;
  source: 'rule' | 'model' | 'person';
  ruleCategory?: WaFolderKey | null;
  ruleConfidence?: number | null;
  ruleReason?: string | null;
  modelCategory?: WaFolderKey | null;
  modelReason?: string | null;
  setBy?: string | null;
  setAt?: string | null;
  handoff: WaHandoff | null;
  leadId: number | null;
}
export interface WaLead { id: number; phone: string | null; name: string; town: string; kind: string; text: string; created_at: string; status: string; conversation_id: number | null; assigned_to?: string | null; source?: string | null; }

export interface WaInboxResponse { rows: (WaConversation & { sort?: WaSort | null })[]; counts: Record<string, number>; folders?: WaFolderCount[]; }

export interface WaMessage {
  id: number;
  direction: 'inbound' | 'outbound';
  body?: string | null;
  type?: string;
  intent?: string | null;
  confidence?: number | null;
  toolCalled?: string | null;
  toolSuccess?: number | null;
  status?: string;
  error?: string | null;
  author?: string | null;
  at: string;
  entities?: any;
  modelUsed?: string | null;
}

export interface WaSuggestion { firm: string; retailerLedgerId: string; retailerLedgerName: string; via: string; }

export interface WaRetailerContext {
  linked: boolean;
  status?: WaIdentityStatus;
  retailer?: string;
  firm?: string;
  retailerLedgerId?: string;
  outstanding?: number | null;
  pendingOrders?: number;
  dispatch?: any[];
  shortages?: any[];
  schemes?: any[];
}

export interface WaEvidence { intent?: string; confidence?: number; modelUsed?: string; toolCalled?: string; success?: number; entities?: any; at?: string; }

export interface WaReplyWindow {
  open: boolean;
  lastInboundAt: string | null;
  expiresAt: string | null;
  msRemaining: number;
  reason: 'no_inbound_message' | 'window_expired' | null;
}

export interface WaConversationDetail {
  ok: boolean;
  conversation: WaConversation;
  messages: WaMessage[];
  context: WaRetailerContext;
  evidence: WaEvidence | null;
  handover: any | null;
  suggested: WaSuggestion[];
  replyWindow?: WaReplyWindow;
  staffSilent?: WaStaffSilent | null;
  sort?: WaSort | null;
  lead?: WaLead | null;
  folders?: WaFolderDef[];
}

export interface WaUnknownRow extends WaConversation { suggested: WaSuggestion[]; firstMessage?: string | null; }

export interface WaHandover { id: number; firm?: string | null; conversationId: number; reason?: string; priority?: string; assignedStaff?: string | null; status: string; createdAt: string; resolvedBy?: string | null; resolvedAt?: string | null; }

export interface WaIntent { id: number; firm?: string | null; conversationId?: number; messageText?: string; intent?: string; confidence?: number; modelUsed?: string; toolCalled?: string; success?: number; lowConfidence?: number; reviewed?: number; at: string; entities?: any; }

export interface WaOrderDraft { id: number; conversationId?: number; firm: string; retailerName: string; sourceText?: string; parsed?: any[]; matched?: any[]; confidence?: string; status: string; linkedOrderId?: number | null; linkedOrderNumber?: string | null; createdAt: string; note?: string | null; }

export interface WaTemplate {
  id: number;
  name: string;
  category?: string;
  language?: string;
  body?: string;
  status?: string;
  provider_template_id?: string | null;
  rejection_reason?: string | null;
  provider_components_json?: string | null;
  provider_updated_at?: string | null;
  created_at?: string;
}

export interface WaSendLogRow { id: number; conversation_id?: number; recipient?: string; message_type?: string; template_name?: string; status?: string; error?: string; author?: string; created_at: string; }

export interface WaSettings {
  autoReplyEnabled: boolean;
  botMode: 'bot' | 'off';
  autoLinkUniqueMatch: boolean;
  confidenceThreshold: number;
  handoverKeywords: string[];
  businessHours: {
    enabled: boolean;
    timezone: string;
    outOfHoursMode: 'bot' | 'acknowledge' | 'handover';
    afterHoursReply: string;
    days: Record<'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat', { enabled: boolean; start: string; end: string }>;
  };
  unknownNumberReply: string;
  menuEnabled: boolean;
  naturalReplies?: boolean;
  staffSilentFallbackEnabled?: boolean;
  staffSilentFallbackMinutes?: number;
  ownerLeadAlertEnabled?: boolean;
  ownerLeadAlertPhone?: string;
  model: string;
}

export interface WaProviderStatus {
  mode: string;
  configured: boolean;
  phoneNumberId?: string;      
  hasToken?: boolean;
  hasAccessToken?: boolean;
  hasVerifyToken?: boolean;
  hasAppSecret?: boolean;
  secretsFilePresent?: boolean;
  publicWebhookUrl?: string;   
  configError?: string;
}

export interface WaMetaHealth {
  ok: boolean;
  configured: boolean;
  checkedAt: string;
  waba: { configured: boolean; discovered: boolean; id: string; name: string; accountReviewStatus?: string; businessVerificationStatus?: string };
  phone: { configured: boolean; matched: boolean; id: string; displayPhone: string; verifiedName: string; status: string; qualityRating: string };
  app: {
    configured: boolean;
    subscribed: boolean;
    messagesFieldSubscribed: boolean | null;
    templateStatusFieldSubscribed: boolean | null;
    id: string;
    name: string;
    fieldCheckError: string;
  };
  subscriptionCount: number;
  canRepair: boolean;
  warnings: string[];
  error: string;
}

export interface WaBridgeStatus {
  tunnelUsed?: boolean; webhookUrl?: string;
  serviceRunning: boolean | null;   
  localWebhookRunning: boolean;
  tunnelRunning: boolean;
  publicUrl: string | null;
  expectedPublicUrl: string | null;
  unexpectedTunnelUrl: string | null; 
  ngrokAgentRunning: boolean;
  providerConfigured: boolean;
  providerMode: string;
  checkedAt: string;
}

export interface WaStatus {
  provider: WaProviderStatus;
  ollama: { available: boolean; model: string };
  settings: WaSettings;
  phoneIndex: WaPhoneIndexAudit | null; // null while the books are loading
  bridge?: WaBridgeStatus;
}

export interface WaPhoneIndexAudit {
  totalLedgers: number;
  withMobile: number;
  withPhone: number;
  indexedRows: number;
  uniqueNormalizedMatches: number;
  duplicateNormalizedMatches: number;
  invalidPhoneValues: number;
  unlinkedWhatsappContacts: number;
}

export interface WaStatementPreview {
  firm: string;
  retailer: string;
  periodFrom: string;
  periodTo: string;
  openingBalance: number;
  debit: number;
  credit: number;
  closingBalance: number;
  transactionCount: number;
}

export interface WaStatementResult {
  ok: boolean;
  error?: string;
  windowClosed?: boolean;
  documentId?: number;
  filename?: string;
  deliveryStatus?: string;
  preview?: WaStatementPreview;
  window?: WaReplyWindow;
}

export interface WaPaymentReminderPreview {
  outstanding: number;
  overdue: number;
  asOf: string;
  body: string;
  suggestedAction?: string | null;
}

export interface WaReminderResult {
  ok: boolean;
  error?: string;
  windowClosed?: boolean;
  duplicatePrevented?: boolean;
  reminderId?: number;
  deliveryStatus?: string;
  templateName?: string | null;
  reminder?: WaPaymentReminderPreview;
  window?: WaReplyWindow;
  freeRoute?: { retailerApp: boolean; noRetailerApp: boolean; waMeLink: string | null };
}

export interface WaPaymentReminderRow {
  id: number;
  conversation_id: number;
  firm: string;
  retailer_ledger_name: string;
  outstanding: number;
  overdue: number;
  as_of: string;
  template_name?: string | null;
  status: string;
  error?: string | null;
  author?: string | null;
  created_at: string;
}

export interface WaTestBotResult {
  conversationId: number;
  identityStatus: WaIdentityStatus;
  authorizedRetailer?: string | null;
  suggested?: WaSuggestion[];
  reply?: string | null;
  intent?: string | null;
  confidence?: number | null;
  toolCalled?: string | null;
  entities?: any;
  handover?: boolean;
  deliveryStatus?: string | null;
}
