
export interface StatementSnapshot {
  id: number;
  statement_number: string;
  firm: string;
  retailer_ledger_name: string;
  retailer_id: string;
  period_start: string;
  period_end: string;
  cutoff_date: string;
  cutoff_time: string;
  source_sync_captured_at: string | null;
  source_sync_age_hours: number | null;
  opening_balance_paise: number;
  closing_balance_paise: number;
  total_debit_paise: number;
  total_credit_paise: number;
  entry_count: number;
  content_hash: string;
  pdf_path: string | null;
  pdf_hash: string | null;
  generated_by: string;
  generated_at: string;
  supersedes_id: number | null;
  stale_override_reason: string | null;
  status: string;
}

export interface StatementEntry {
  id: number;
  snapshot_id: number;
  seq: number;
  entry_date: string;
  voucher_type: string;
  voucher_number: string;
  description: string;
  debit_paise: number;
  credit_paise: number;
  running_balance_paise: number;
}

export interface StatementWithEntries extends StatementSnapshot {
  entries: StatementEntry[];
}

export interface AccountConfirmationSettings {
  id: number;
  stale_sync_threshold_hours: number;
  otp_expiry_minutes: number;
  otp_max_attempts: number;
  otp_resend_cooldown_seconds: number;
  otp_daily_phone_limit: number;
  session_ttl_minutes: number;
  invitation_ttl_days: number;
  max_attachment_mb: number;
  reminder_schedule_days: string;
  otp_whatsapp_enabled: number;
  campaign_whatsapp_enabled: number;
  updated_at: string;
}

export interface Campaign {
  id: number;
  name: string;
  firm: string;
  cutoff_date: string;
  filter_json: string | null;
  channel: string;
  reminder_schedule_json: string | null;
  expiry_date: string | null;
  owner: string | null;
  status: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}
export interface CampaignFilter {
  minOutstanding?: number;
  salesman?: string;
  riskLevel?: 'risky' | 'opportunity';
  activity?: 'active' | 'inactive';
  penetration?: 'none' | 'low' | 'high';
  search?: string;
}
export interface CampaignPreviewRow {
  retailerLedgerName: string; outstanding: number; salesman: string | null; phoneOk: boolean; willSkip: boolean; skipReason: string | null;
}
export interface CampaignPreview { ok: boolean; error?: string; total: number; eligible: number; rows: CampaignPreviewRow[]; }
export interface CampaignDetail { ok: boolean; error?: string; campaign?: Campaign; requests?: ConfirmationRequest[]; }
export interface LaunchResultRow {
  retailer: string; ok: boolean; skipped: boolean; reason?: string; requestId?: number; statementNumber?: string;
  deliveryStatus?: string; deliveryChannel?: string; noRetailerApp?: boolean;
}
export interface LaunchResult {
  ok: boolean; error?: string; campaignId?: number; total?: number; campaignStatus?: string; sent?: number; readyForManualSend?: number;
  skipped?: number; failed?: number; autoSendWasEnabled?: boolean; results?: LaunchResultRow[];
  toRetailerApp?: number; noRetailerApp?: string[];
}
export interface ReminderResultRow {
  requestId: number; retailer: string; action: 'reminded' | 'expired' | 'not_due' | 'skipped_no_phone' | 'failed';
  daysSinceSent?: number; reminderNumber?: number; deliveryStatus?: string; deliveryChannel?: string; reason?: string;
}
export interface ReminderRunResult {
  ok: boolean; error?: string; total?: number; autoSendWasEnabled?: boolean; reminded?: number; expired?: number;
  notDue?: number; skippedOrFailed?: number; results?: ReminderResultRow[];
}

export interface GenerateSnapshotResult {
  ok: boolean;
  error?: string;
  snapshotId?: number;
  statementNumber?: string;
  contentHash?: string;
  staleSyncHours?: number | null;
  threshold?: number;
  pdfPath?: string;
  pdfHash?: string;
}

export interface ConfirmationRequest {
  id: number;
  firm: string;
  retailer_ledger_name: string;
  retailer_id: string;
  snapshot_id: number;
  status: string;
  phone_normalized: string | null;
  channel: string | null;
  sent_at: string | null;
  viewed_at: string | null;
  otp_verified_at: string | null;
  resolved_at: string | null;
  invitation_expires_at: string | null;
  last_reminder_at: string | null;
  reminder_count: number;
  campaign_id: number | null;
  created_by: string | null;
  created_at: string;
  salesmanUserId?: number | null;
  salesmanName?: string | null;
}
export interface InviteResult {
  ok: boolean; error?: string; requestId?: number; token?: string; expiresAt?: string; phone?: string; phoneSource?: string;
  ambiguous?: boolean; candidates?: { phone: string; source: string }[];
  link?: string | null; linkIsPublic?: boolean;
}
export interface DisputeItem {
  id: number; dispute_id: number; entry_id: number | null; category: string;
  disputed_amount_paise: number | null; expected_amount_paise: number | null; explanation: string | null;
  payment_date: string | null; payment_mode: string | null; reference: string | null; created_at: string;
}
export interface DisputeAttachment {
  id: number; dispute_id: number; dispute_item_id: number | null; original_file_name: string | null;
  mime_type: string | null; size_bytes: number | null; uploaded_by_type: string; uploaded_by: string | null; uploaded_at: string;
}
export interface Dispute {
  id: number; request_id: number; acceptance_id: number | null; scope: string; status: string; created_at: string; updated_at: string;
}
export interface RequestDetail {
  ok: boolean; error?: string;
  request?: ConfirmationRequest;
  acceptances?: any[];
  disputes?: (Dispute & { items: DisputeItem[]; attachments?: DisputeAttachment[] })[];
}
export interface DisputeDetail {
  ok: boolean; error?: string; dispute?: Dispute; items?: DisputeItem[]; attachments?: DisputeAttachment[]; request?: ConfirmationRequest;
}
export interface ChainVerification {
  ok: boolean; error?: string; chainIntact: boolean; totalEvents: number;
  events: { id: number; requestId: string; actorType: string; action: string; createdAt: string; ok: boolean; hashMatches: boolean; linkMatches: boolean }[];
}
export interface SnapshotVerification {
  ok: boolean; error?: string; snapshotId: number; statementNumber: string;
  contentIntact: boolean; pdfIntact: boolean | null; fullyIntact: boolean;
}
export interface PublicUrlTestResult {
  ok: boolean; error?: string;
  validation?: { ok: boolean; errors: string[]; warnings: string[]; value: string };
  checks?: {
    root: { reachable: boolean; status?: number; error?: string };
    confirmPage: { reachable: boolean; status?: number; error?: string; url: string };
    api: { reachable: boolean; status?: number; error?: string; url: string };
  };
  previewLink?: string;
}
