import { inrExact } from '../../utils/format';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { whatsappRepo } from '../../data/repositories/whatsappRepo';
import { priceLevelsRepo, type PriceLevelRate } from '../../data/repositories/priceLevelsRepo';
import { approveAndPushToTally } from '../../data/services/tallyExportFlow';
import { useAuth } from '../../app/useAuth';
import { useApp } from '../../app/store';
import { can } from '../../lib/permissions';
import { WhatsAppKeysCard } from './WhatsAppKeysCard';
import { inr, fmtDate, encodeRetailerId } from '../retailer360/Retailer360Page';
import {
  IconAlert, IconBook, IconCart, IconClock, IconDB,
  IconSettings, IconSpark, IconUsers,
} from '../../components/ui/Icons';
import type {
  WaConversation, WaConversationDetail, WaSuggestion, WaSort, WaFolderDef, WaFolderCount, WaReplyWindow, WaSettings, WaTestBotResult, WaOrderDraft, WaHandover, WaIntent, WaReminderResult, WaStaffSilent,
} from '../../types/whatsapp';

const TABS = ['Inbox', 'Unknown Numbers', 'Human Handover', 'Leads', 'Bot Intents', 'Order Drafts', 'Templates', 'Send Logs', 'Phone Index', 'Settings', 'Test Bot'] as const;
type Tab = typeof TABS[number];

type WaNavItem = {
  tab: Tab;
  icon: React.ComponentType<React.SVGProps<SVGSVGElement>>;
};

const TAB_META: Record<Tab, { eyebrow: string; description: string }> = {
  Inbox: { eyebrow: 'Inbox', description: 'Every chat is sorted into a folder on its own. Move one by hand and it stays there.' },
  'Unknown Numbers': { eyebrow: 'Control', description: 'Resolve unmatched senders before any private account data is disclosed.' },
  'Human Handover': { eyebrow: 'Operations', description: 'Work the conversations that need a person, then return them to automation.' },
  Leads: { eyebrow: 'Customers', description: 'Dealer, project and electrician enquiries from customers on WhatsApp. Call them, then mark them.' },
  'Bot Intents': { eyebrow: 'Automation', description: 'Inspect what retailers ask for and where confidence needs improvement.' },
  'Order Drafts': { eyebrow: 'Operations', description: 'Review retailer-scoped order drafts before staff approval or Tally execution.' },
  Templates: { eyebrow: 'Automation', description: 'Manage approved utility templates for statements, reminders, and closed reply windows.' },
  'Send Logs': { eyebrow: 'Control', description: 'Audit every outbound attempt, Meta delivery state, and failure reason.' },
  'Phone Index': { eyebrow: 'Control', description: 'Verify the Tally-derived retailer phone index used for identity isolation.' },
  Settings: { eyebrow: 'Control', description: 'Configure guarded bot behaviour, hours, and operational fallbacks.' },
  'Test Bot': { eyebrow: 'Automation', description: 'Run the real inbound decision pipeline without sending a WhatsApp message.' },
};

const QUEUE_ITEMS: WaNavItem[] = [
  { tab: 'Leads', icon: IconSpark },
  { tab: 'Human Handover', icon: IconUsers },
];
const MORE_ITEMS: WaNavItem[] = [
  { tab: 'Order Drafts', icon: IconCart },
  { tab: 'Unknown Numbers', icon: IconAlert },
  { tab: 'Bot Intents', icon: IconSpark },
  { tab: 'Send Logs', icon: IconClock },
];
const SETTINGS_ITEMS: WaNavItem[] = [
  { tab: 'Templates', icon: IconBook },
  { tab: 'Settings', icon: IconSettings },
  { tab: 'Phone Index', icon: IconDB },
  { tab: 'Test Bot', icon: IconSpark },
];
const NAV_LABEL: Partial<Record<Tab, string>> = { Settings: 'Bot settings' };

const BOT_TEST_PRESETS = [
  'Which brand do I buy the most?',
  'Which sub-category under Avatar do I buy the most?',
  'Share my outstanding statement',
];

function tone(s: string) {
  const m: Record<string, string> = {
    linked: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    needs_review: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    multiple_matches: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    unknown: 'bg-[var(--surface-3)] text-[var(--text-2)]',
    blocked: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    pending_human: 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300',
    resolved: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    open: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
    queued: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
    accepted: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
    sent: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    delivered: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    read: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200',
    pending: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    paused: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    rejected: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    deleted: 'bg-[var(--surface-3)] text-[var(--text-3)]',
    simulated: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300',
    failed: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    human: 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300',
    bot: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  };
  return m[s] || 'bg-[var(--surface-3)] text-[var(--text-2)]';
}
function Chip({ children, s }: { children: React.ReactNode; s?: string }) { return <span className={`chip text-[10px] ${tone(s || String(children))}`}>{children}</span>; }
function Conf({ v }: { v?: number | null }) {
  if (v == null) return null;
  const t = v >= 0.8 ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : v >= 0.5 ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300';
  return <span className={`chip text-[10px] ${t}`}>{Math.round(v * 100)}%</span>;
}

const TONE: Record<string, string> = {
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  amber: 'bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
  red: 'bg-red-100 text-red-800 dark:bg-red-950/40 dark:text-red-300',
  neutral: 'bg-[var(--surface-3)] text-[var(--text-2)]',
};
function StatusDot({ tone, children, title }: { tone: keyof typeof TONE; children: React.ReactNode; title?: string }) {
  return <span title={title} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${TONE[tone]}`}>{children}</span>;
}

function StatusBanner({ firm, isCloud }: { firm: string; isCloud: boolean }) {
  const [statusRefresh, setStatusRefresh] = useState(0);
  const [metaRefresh, setMetaRefresh] = useState(0);
  const { data, loading: statusLoading } = useAsync(() => (isCloud ? Promise.resolve(null) : whatsappRepo.status(statusRefresh > 0)), [statusRefresh, isCloud]);
  const { data: meta, error: metaError } = useAsync(() => whatsappRepo.metaHealth(metaRefresh > 0, firm), [metaRefresh, firm]);
  const { permissions, user } = useAuth();
  const isOwner = user?.role === 'Admin';
  const [starting, setStarting] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [startMsg, setStartMsg] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const isAdmin = can(permissions, 'manageUsers');
  const metaTone: keyof typeof TONE = metaError || meta?.error ? 'red' : !meta ? 'neutral' : meta.ok ? 'green' : 'amber';

  const repair = async () => {
    setRepairing(true); setStartMsg(null);
    try {
      const r = await whatsappRepo.repairMetaSubscription(firm);
      setStartMsg(r.ok ? (r.repaired ? 'Meta WABA subscription repaired.' : 'Meta WABA subscription is already healthy.') : (r.error || 'Could not repair the Meta subscription.'));
      setMetaRefresh((value) => value + 1);
    } catch (e: any) { setStartMsg(e.message || 'Could not repair the Meta subscription.'); }
    finally { setRepairing(false); }
  };

  if (isCloud) {
    const cloudOn = !!meta?.ok && !metaError && !meta?.error;
    return (
      <div className="wa-status-strip">
        <PlainWaLine on={cloudOn} text={cloudOn ? 'WhatsApp is on: messages go out and shop replies come in.' : !meta && !metaError ? 'Checking WhatsApp…' : 'WhatsApp sending is off. The office computer has to connect the WhatsApp account.'} details={details} onDetails={() => setDetails((v) => !v)} />
        {details && <>
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusDot tone={metaTone} title={metaError || meta?.error || meta?.app.fieldCheckError || meta?.warnings?.join(' ') || 'Meta subscription health is verified server-side.'}>
            {metaError || meta?.error ? 'Meta health failed' : !meta ? 'Checking Meta subscription' : meta.ok ? 'Messages webhook active' : meta.app.subscribed ? 'Messages webhook missing' : 'WABA not subscribed'}
          </StatusDot>
          <div className="ml-auto flex items-center gap-1">
            <button className="btn-ghost px-1.5 py-0.5 text-[11px]" onClick={() => setMetaRefresh((value) => value + 1)}>Refresh status</button>
            {isAdmin && meta?.canRepair && !meta.app.subscribed && (
              <button className="btn-outline px-1.5 py-0.5 text-[11px]" disabled={repairing} onClick={repair}>
                {repairing ? 'Repairing...' : 'Repair Meta subscription'}
              </button>
            )}
          </div>
        </div>
        <div className="text-[11px] text-[var(--text-4)]">Bridge, tunnel, phone-index, and Ollama diagnostics reflect the local install's own machine state and aren't visible from the cloud app. If retailers report no bot replies, check the local install directly.</div>
        {(metaError || meta?.error || meta?.app.fieldCheckError) && <div className="text-[11px] text-red-600 dark:text-red-400">Meta Graph: {metaError || meta?.error || meta?.app.fieldCheckError}</div>}
        {meta?.warnings?.map((warning) => <div key={warning} className="text-[11px] text-amber-700 dark:text-amber-300">{warning}</div>)}
        {meta?.phone?.verifiedName && <div className="text-[11px] text-[var(--text-4)]">Meta number: {meta.phone.verifiedName} {meta.phone.displayPhone} · {meta.phone.status || 'status unknown'} · quality {meta.phone.qualityRating || 'unknown'}</div>}
        </>}
        {startMsg && <div className="text-[11px] text-[var(--text-3)]">{startMsg}</div>}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="wa-status-strip flex items-center justify-between gap-3 text-xs text-[var(--text-3)]">
        <span>{statusLoading ? 'Checking WhatsApp services in the background...' : 'WhatsApp service status is temporarily unavailable.'}</span>
        <button className="btn-ghost px-1.5 py-0.5 text-[11px]" onClick={() => setStatusRefresh((value) => value + 1)}>Retry</button>
      </div>
    );
  }
  const p = data.provider || ({} as any);
  const b = data.bridge;
  const idx = data.phoneIndex;

  const configTone: keyof typeof TONE = p.configError ? 'red' : p.configured ? 'green' : 'amber';
  const webhookTone: keyof typeof TONE = b ? (b.localWebhookRunning ? 'green' : 'amber') : 'neutral';
  const tunnelTone: keyof typeof TONE = !b ? 'neutral' : b.tunnelRunning ? 'green' : (b.unexpectedTunnelUrl ? 'red' : 'amber');
  const indexTone: keyof typeof TONE = !idx ? 'neutral' : idx.indexedRows > 0 ? 'green' : 'amber';
  // A tunnel is only used on a PC that has its start script. Everybody else gives WhatsApp the app's own web address.
  const tunnelUsed = !!b?.tunnelUsed;
  const runtimeStopped = tunnelUsed && (!b.tunnelRunning || !b.localWebhookRunning);

  const start = async () => {
    setStarting(true); setStartMsg(null);
    try {
      const r = await whatsappRepo.startBridge();
      setStartMsg(r.ok ? (r.alreadyRunning ? 'Already running.' : 'Bridge started.') : (r.reason || 'Could not start the bridge.'));
      setStatusRefresh((value) => value + 1);
    } catch (e: any) { setStartMsg(e.message || 'Could not start the bridge.'); }
    finally { setStarting(false); }
  };
  const refreshAll = () => {
    setStatusRefresh((value) => value + 1);
    setMetaRefresh((value) => value + 1);
  };
  const sendingOn = !!p.configured && !p.configError && !metaError && !meta?.error;
  const repliesIn = !tunnelUsed ? !!b?.webhookUrl && !!meta?.ok : !!b && !!b.localWebhookRunning && !!b.tunnelRunning && !b.unexpectedTunnelUrl;
  const plain = sendingOn
    ? (repliesIn ? 'WhatsApp is on: messages go out and shop replies come in.' : 'WhatsApp sending is on, but shop replies are not coming in right now.')
    : (p.configured ? 'WhatsApp sending is off: WhatsApp did not answer the last check.' : 'WhatsApp sending is off: no WhatsApp account is connected yet.');

  return (
    <div className="wa-status-strip">
      <PlainWaLine on={sendingOn && repliesIn} text={plain} details={details} onDetails={() => setDetails((v) => !v)}>
        {isAdmin && runtimeStopped && !details && (
          <button className="btn-outline px-2 py-0.5 text-[11px]" disabled={starting} onClick={start}>
            {starting ? 'Starting…' : 'Turn on shop replies'}
          </button>
        )}
        {isOwner && !p.configured && <a className="btn-outline px-2 py-0.5 text-[11px]" href="?tab=settings">Connect WhatsApp</a>}
      </PlainWaLine>
      {details && <>
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusDot tone={configTone} title={p.configError || (p.configured ? `Mode: ${p.mode}. Phone ID ${p.phoneNumberId || 'set'}.` : 'No Meta credentials saved yet.')}>
          {p.configError ? 'Cloud API config error' : p.configured ? 'Cloud API configured' : 'Cloud API not configured'}
        </StatusDot>
        <StatusDot tone={metaTone} title={metaError || meta?.error || meta?.app.fieldCheckError || meta?.warnings?.join(' ') || 'Meta subscription health is verified server-side.'}>
          {metaError || meta?.error ? 'Meta health failed' : !meta ? 'Checking Meta subscription' : meta.ok ? 'Messages webhook active' : meta.app.subscribed ? 'Messages webhook missing' : 'WABA not subscribed'}
        </StatusDot>
        {tunnelUsed && <><StatusDot tone={webhookTone} title="The local guarded webhook listener the tunnel forwards to.">
          {b?.localWebhookRunning ? 'Webhook service running' : 'Webhook service stopped'}
        </StatusDot>
        <StatusDot tone={tunnelTone} title={b?.unexpectedTunnelUrl ? `A different tunnel is live: ${b.unexpectedTunnelUrl}. Meta points at ${b.expectedPublicUrl}.` : (b?.expectedPublicUrl || 'Public tunnel that carries Meta webhooks.')}>
          {b?.tunnelRunning ? 'Public tunnel running' : b?.unexpectedTunnelUrl ? 'Wrong tunnel URL live' : 'Public tunnel stopped'}
        </StatusDot></>}
        {!tunnelUsed && b && <StatusDot tone={b.webhookUrl ? 'green' : 'amber'} title="The address WhatsApp sends shop messages to.">{b.webhookUrl ? 'Webhook address ready' : 'No webhook address yet'}</StatusDot>}
        <StatusDot tone={indexTone} title="Retailer phone index derived from the Tally mirror — the basis of identity resolution.">
          {!idx ? 'Phone index not ready yet' : idx.indexedRows ? `Phone index ready (${idx.indexedRows})` : 'Phone index empty'}
        </StatusDot>
        <StatusDot tone={data.ollama?.available ? 'green' : 'neutral'} title={data.ollama?.available ? 'Replies are phrased by the local model, grounded in real figures.' : 'Optional. The deterministic keyword bot handles everything without it.'}>
          {data.ollama?.available ? `Ollama available (${data.ollama.model})` : 'Keyword fallback (Ollama off)'}
        </StatusDot>
        <div className="ml-auto flex items-center gap-1">
          <button className="btn-ghost px-1.5 py-0.5 text-[11px]" onClick={refreshAll}>Refresh status</button>
          {isAdmin && meta?.canRepair && !meta.app.subscribed && (
            <button className="btn-outline px-1.5 py-0.5 text-[11px]" disabled={repairing} onClick={repair}>
              {repairing ? 'Repairing...' : 'Repair Meta subscription'}
            </button>
          )}
          {isAdmin && runtimeStopped && (
            <button className="btn-outline px-1.5 py-0.5 text-[11px]" disabled={starting} onClick={start}>
              {starting ? 'Starting…' : 'Start WhatsApp bridge'}
            </button>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-4)]">
        <span>{idx?.uniqueNormalizedMatches ?? 0} unique · {idx?.duplicateNormalizedMatches ?? 0} duplicate numbers</span>
        {b?.webhookUrl && <span>Webhook: {b.webhookUrl}</span>}
        { }
        <span>The keys are saved on this computer only.</span>
      </div>
      {p.configError && <div className="text-[11px] text-red-600 dark:text-red-400">{p.configError}</div>}
      {(metaError || meta?.error || meta?.app.fieldCheckError) && <div className="text-[11px] text-red-600 dark:text-red-400">Meta Graph: {metaError || meta?.error || meta?.app.fieldCheckError}</div>}
      {meta?.warnings?.map((warning) => <div key={warning} className="text-[11px] text-amber-700 dark:text-amber-300">{warning}</div>)}
      {meta?.phone?.verifiedName && <div className="text-[11px] text-[var(--text-4)]">Meta number: {meta.phone.verifiedName} {meta.phone.displayPhone} · {meta.phone.status || 'status unknown'} · quality {meta.phone.qualityRating || 'unknown'}</div>}
      {b?.unexpectedTunnelUrl && <div className="text-[11px] text-red-600 dark:text-red-400">A different tunnel is live ({b.unexpectedTunnelUrl}) — Meta is configured for {b.expectedPublicUrl}, so inbound messages will not arrive.</div>}
      </>}
      {startMsg && <div className="text-[11px] text-[var(--text-3)]">{startMsg}</div>}
    </div>
  );
}

function PlainWaLine({ on, text, details, onDetails, children }: { on: boolean; text: string; details: boolean; onDetails: () => void; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${on ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true" />
      <span className="text-sm font-medium text-[var(--text)]">{text}</span>
      <span className="ml-auto flex items-center gap-1">
        {children}
        <button type="button" className="btn-ghost px-1.5 py-0.5 text-[11px]" aria-expanded={details} onClick={onDetails}>{details ? 'Hide details' : 'Details'}</button>
      </span>
    </div>
  );
}

const FOLDER_DEFS: WaFolderDef[] = [
  { key: 'lead', label: 'New lead / enquiry', short: 'Leads' },
  { key: 'order', label: 'Order', short: 'Orders' },
  { key: 'payment', label: 'Payment & balance', short: 'Payments' },
  { key: 'service', label: 'Service centre / repair / replacement', short: 'Service' },
  { key: 'complaint', label: 'Complaint', short: 'Complaints' },
  { key: 'dispatch', label: 'Dispatch & delivery', short: 'Dispatch' },
  { key: 'scheme', label: 'Scheme & price', short: 'Scheme & price' },
  { key: 'staff', label: 'Staff / internal', short: 'Staff' },
  { key: 'other', label: 'Spam / other', short: 'Other' },
];
const folderShort = (k?: string | null) => FOLDER_DEFS.find((f) => f.key === k)?.short || 'Other';
const SOURCE_LABEL: Record<string, string> = { rule: 'Auto', model: 'AI', person: 'Set by staff' };

function FolderTag({ sort }: { sort?: WaSort | null }) {
  if (!sort) return null;
  return (
    <span className={`wa-folder-tag wa-f-${sort.category}`} title={sort.reason || ''}>
      <i aria-hidden="true" />{folderShort(sort.category)}
      {sort.source === 'person' && <b className="wa-folder-pin" aria-label="set by staff">·&nbsp;fixed</b>}
    </span>
  );
}

function timeShort(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function ReplyWindowBar({ win }: { win?: WaReplyWindow }) {
  if (!win) return null;
  const HOUR = 3600_000;
  if (!win.open) {
    return (
      <div className="wa-window wa-window-closed" role="status">
        <span className="wa-window-text"><b>Reply window closed</b> · {win.reason === 'no_inbound_message' ? 'they have never written to us' : `last message ${win.lastInboundAt ? new Date(win.lastInboundAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}`}. Reply free from your own phone.</span>
      </div>
    );
  }
  const pct = Math.max(2, Math.min(100, (win.msRemaining / (24 * HOUR)) * 100));
  const hours = win.msRemaining / HOUR;
  const left = hours >= 1 ? `${Math.floor(hours)}h ${Math.round((hours % 1) * 60)}m left` : `${Math.max(1, Math.round(hours * 60))} min left`;
  return (
    <div className={`wa-window ${hours < 4 ? 'wa-window-low' : ''}`} role="status">
      <span className="wa-window-text"><b>Reply window open</b> · {left} to reply free</span>
      <span className="wa-window-track" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
    </div>
  );
}

const STATUS_FILTERS = [
  { key: '', label: 'Any status' }, { key: 'open', label: 'Open' }, { key: 'pending_human', label: 'Needs a person' },
  { key: 'unknown', label: 'Unknown number' }, { key: 'low_confidence', label: 'Bot unsure' }, { key: 'resolved', label: 'Resolved' }, { key: 'today', label: 'Today' },
];

function InboxTab({ firm, fallbackFirm, folder, onFolders, onFolderChange }: {
  firm: string; fallbackFirm: string; folder: string;
  onFolders: (f: WaFolderCount[]) => void; onFolderChange: (f: string) => void;
}) {
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get('retailer') || '');
  const [debouncedSearch, setDebouncedSearch] = useState(() => (new URLSearchParams(window.location.search).get('retailer') || '').trim());
  const [selected, setSelected] = useState<{ id: number; firm: string } | null>(() => { const c = Number(new URLSearchParams(window.location.search).get('c')); return Number.isInteger(c) && c > 0 ? { id: c, firm: fallbackFirm } : null; });
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const { data, loading, error, reload } = useAsync(
    () => whatsappRepo.inbox({ filter, search: debouncedSearch, folder: folder === 'all' ? undefined : folder, firm }),
    [filter, debouncedSearch, folder, firm],
  );
  useEffect(() => { if (data?.folders) onFolders(data.folders); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const folderLabel = folder === 'all' ? 'All chats' : (FOLDER_DEFS.find((f) => f.key === folder)?.label || folder);
  return (
    <div className={`wa-inbox-grid ${selected ? 'wa-has-selection' : ''}`}>
      <div className="wa-panel wa-conversation-list">
        <div className="wa-list-head">
          <div className="wa-list-title">{folderLabel}<span>{data ? data.rows.length : ''}</span></div>
          <div className="wa-list-tools">
            <input className="input py-1 text-sm" type="search" aria-label="Search chats" placeholder="Search name, phone or message" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="input py-1 text-xs" aria-label="Filter by status" value={filter} onChange={(e) => setFilter(e.target.value)}>
              {STATUS_FILTERS.map((f) => <option key={f.key} value={f.key}>{f.label}{data?.counts && f.key && data.counts[f.key] != null ? ` (${data.counts[f.key]})` : ''}</option>)}
            </select>
          </div>
        </div>
        <div className="wa-list-scroll">
          {loading && <Loading />}
          {error && <ErrorState error={error} onRetry={reload} />}
          {data && data.rows.length === 0 && (
            <EmptyState title="Nothing in this folder" message={folder === 'all' ? 'New WhatsApp messages land here and are sorted into folders. Use Test Bot under More tools to try one.' : 'Chats move here on their own when a customer writes about this. Pick All chats to see everything.'} />
          )}
          {data?.rows.map((c) => {
            const name = c.retailerName || c.profileName || c.phone;
            const active = selected?.id === c.id;
            return (
              <button key={c.id} aria-current={active ? 'true' : undefined} onClick={() => setSelected({ id: c.id, firm: c.firm || fallbackFirm })}
                className={`wa-row ${active ? 'wa-row-active' : ''} ${c.unreadCount > 0 ? 'wa-row-unread' : ''}`}>
                <span className={`wa-avatar wa-f-${c.sort?.category || 'other'}`} aria-hidden="true">{String(name).replace(/[^A-Za-z0-9ऀ-ॿ]/g, '').slice(0, 1).toUpperCase() || '#'}</span>
                <span className="wa-row-body">
                  <span className="wa-row-top">
                    <span className="wa-row-name">{name}</span>
                    <span className="wa-row-time">{timeShort(c.lastMessageAt)}</span>
                  </span>
                  <span className="wa-row-msg">{c.lastMessage || '—'}</span>
                  <span className="wa-row-meta">
                    {folder === 'all' && <FolderTag sort={c.sort} />}
                    {c.identityStatus !== 'linked' && <Chip s={c.identityStatus}>{c.identityStatus === 'unknown' ? 'new number' : c.identityStatus.replace('_', ' ')}</Chip>}
                    {c.status === 'pending_human' && <Chip s="pending_human">needs a person</Chip>}
                    {c.waiting1h && <span className="chip bg-amber-100 text-[10px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300" title="The customer has waited an hour or more for a staff reply">Waiting 1h+</span>}
                    {c.assignedStaff && <span className="wa-row-assignee">→ {c.assignedStaff}</span>}
                    {firm === '__combined__' && c.firm && <span className="chip bg-[var(--surface-3)] text-[9px] text-[var(--text-3)]">{c.firm}</span>}
                    {c.unreadCount > 0 && <span className="wa-unread" aria-label={`${c.unreadCount} unread`}>{c.unreadCount}</span>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="wa-panel wa-chat-panel">
        {selected
          ? <ConversationDetail key={selected.id} id={selected.id} firm={selected.firm} onChanged={reload} onBack={() => setSelected(null)} onOpenFolder={onFolderChange} />
          : <EmptyState title="Pick a chat" message="Choose a conversation to read it, reply, and move it on: assign it, make the order, or send it to the service centre." />}
      </div>
    </div>
  );
}

function StaffSilentLine({ st, onToggle }: { st: WaStaffSilent | null; onToggle: (off: boolean) => void }) {
  if (!st || !st.handedOver) return null;
  const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  let text: string | null = null;
  if (!st.fallbackEnabled) text = null;
  else if (st.autoAnswerOff) text = 'Bot will not auto-answer this chat.';
  else if (st.autoAnswerAt) text = `Bot will auto-answer at ${hhmm(st.autoAnswerAt)} if nobody replies.`;
  else if (st.last?.outcome === 'replied') text = 'Bot auto-answered while nobody replied. A person still needs to reply.';
  else if (st.last?.outcome === 'flagged') text = st.last.reason === 'outside_24h_window' ? 'Too late for a free WhatsApp reply. Call the customer or wait for them to write again.' : 'The bot could not answer this one. A person needs to reply.';
  if (!st.fallbackEnabled && !st.waiting1h) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-amber-50 px-3 py-1 text-[11px] text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" role="status">
      {st.waiting1h && <span className="chip bg-amber-200 text-[10px] text-amber-900 dark:bg-amber-900/50 dark:text-amber-100">Waiting 1h+</span>}
      {text && <span>{text}</span>}
      {st.fallbackEnabled && (
        <label className="ml-auto flex items-center gap-1">
          <input type="checkbox" checked={st.autoAnswerOff} onChange={(e) => onToggle(e.target.checked)} />
          <span>Don't auto-answer this chat</span>
        </label>
      )}
    </div>
  );
}

function ServiceHandoffPanel({ id, firm, defaultText, onDone, onCancel }: { id: number; firm: string; defaultText: string; onDone: () => void; onCancel: () => void }) {
  const [kind, setKind] = useState<'complaint' | 'replacement'>('complaint');
  const [issue, setIssue] = useState(defaultText);
  const [product, setProduct] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await whatsappRepo.serviceHandoff(id, { kind, issueText: issue, productName: product }, firm);
      if (!r.ok) { setErr(r.error || 'The service centre did not accept it.'); return; }
      onDone();
    } catch (e: any) { setErr(e.message || 'The service centre did not accept it.'); } finally { setBusy(false); }
  };
  return (
    <div className="wa-sheet" role="group" aria-label="Send to service centre">
      <div className="wa-sheet-title">Send to service centre</div>
      <div className="flex flex-wrap gap-1">
        <button className={kind === 'complaint' ? 'btn-primary text-xs' : 'btn-outline text-xs'} onClick={() => setKind('complaint')}>Repair / complaint</button>
        <button className={kind === 'replacement' ? 'btn-primary text-xs' : 'btn-outline text-xs'} onClick={() => setKind('replacement')}>Replacement</button>
      </div>
      <label className="wa-field">Product{kind === 'replacement' ? '' : ' (if known)'}
        <input className="input py-1 text-sm" value={product} onChange={(e) => setProduct(e.target.value)} placeholder="e.g. Ninja 1200mm fan" />
      </label>
      <label className="wa-field">What is wrong
        <textarea className="input text-sm" rows={3} value={issue} onChange={(e) => setIssue(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary text-xs" disabled={busy || !issue.trim() || (kind === 'replacement' && !product.trim())} onClick={submit}>
          {busy ? 'Creating…' : kind === 'replacement' ? 'Create replacement case' : 'Create service complaint'}
        </button>
        <button className="btn-ghost text-xs" onClick={onCancel}>Cancel</button>
        <span className="text-[10px] text-[var(--text-4)]">Nothing is sent to the customer.</span>
      </div>
      {err && <div className="text-[11px] text-red-600 dark:text-red-400">{err}</div>}
    </div>
  );
}

function ConversationDetail({ id, firm, onChanged, onBack, onOpenFolder }: { id: number; firm: string; onChanged: () => void; onBack: () => void; onOpenFolder: (f: string) => void }) {
  const { data, loading, error, reload } = useAsync(() => whatsappRepo.conversation(id, firm), [id, firm]);
  const { data: staff } = useAsync(() => whatsappRepo.staff(firm), [firm]);
  const navigate = useNavigate();
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const { permissions } = useAuth();
  const canManageCredit = can(permissions, 'manageCreditControl');
  const canHandoff = can(permissions, 'createOrders') || can(permissions, 'manageDispatch');
  const canOrder = can(permissions, 'createOrders');
  const { data: templates } = useAsync(() => whatsappRepo.templates(firm), [firm]);
  const [templatePreview, setTemplatePreview] = useState<string | null>(null);
  const refresh = () => { reload(); onChanged(); };
  const openedId = data?.ok ? data.conversation.id : null;
  useEffect(() => { if (openedId != null) onChanged(); }, [openedId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data || !data.ok) return <ErrorState error={(data as any)?.error || 'not found'} />;
  const conv = data.conversation;
  const win = data.replyWindow;
  const sort = data.sort || null;
  const lead = data.lead || null;
  const approvedTemplates = templates?.rows.filter((template) => String(template.status).toLowerCase() === 'approved') || [];
  const lastInbound = data.messages.filter((m) => m.direction === 'inbound' && (m.body || '').trim()).slice(-4).map((m) => (m.body || '').trim()).join('\n');
  const act = async (fn: () => Promise<any>, failText: string) => {
    setReplyError(null);
    try { const r = await fn(); if (r && r.ok === false) { setReplyError(r.error || failText); return false; } refresh(); return true; }
    catch (e: any) { setReplyError(e.message || failText); return false; }
  };
  const doReply = async () => {
    if (!reply.trim()) return;
    setSending(true); setReplyError(null);
    try {
      const res = await whatsappRepo.reply(id, reply.trim(), firm);
      if (!res.ok) { setReplyError(res.error || 'Could not send'); refresh(); return; }
      setReply('');
      refresh();
    } catch (e: any) {
      setReplyError(e.message || 'Could not send');
    } finally { setSending(false); }
  };
  const sendSelfServiceMenu = async () => {
    setSending(true);
    await act(() => whatsappRepo.sendSelfServiceMenu(id, firm), 'Could not send the self-service menu');
    setSending(false);
  };
  const link = (s: WaSuggestion) => act(() => whatsappRepo.link(id, s), 'Could not link this retailer');
  const setBotMode = (mode: 'bot' | 'human') => act(() => whatsappRepo.setMode(id, mode, firm), `Could not switch to ${mode === 'bot' ? 'bot' : 'human'} mode`);
  const moveFolder = async (category: string) => {
    if (await act(() => whatsappRepo.setFolder(id, category, firm), 'Could not move this chat')) {
      setNote(category === 'auto' ? 'Folder is automatic again.' : `Moved to ${folderShort(category)}. It stays there when new messages come in.`);
    }
  };
  const assign = async (staffName: string) => {
    if (await act(() => whatsappRepo.assign(id, staffName, firm), 'Could not assign this chat')) setNote(staffName ? `Assigned to ${staffName}.` : 'Unassigned.');
  };
  const assignLeadTo = (staffName: string) => lead && act(() => whatsappRepo.assignLead(lead.id, staffName), 'Could not assign the lead');
  const makeOrder = async () => {
    setReplyError(null);
    try {
      const r = await whatsappRepo.orderPaste(id, firm);
      if (!r.ok) { setReplyError(r.error || 'Could not read the chat'); return; }
      navigate(`/order-management?tab=new&paste=${encodeURIComponent(r.text || '')}`);
    } catch (e: any) { setReplyError(e.message || 'Could not read the chat'); }
  };
  const retailerHref = conv.identityStatus === 'linked' && conv.firm && conv.retailerName ? `/retailer-360/${encodeURIComponent(encodeRetailerId(conv.firm, conv.retailerName))}` : null;
  const handoff = sort?.handoff || null;
  const handoffHref = handoff ? (handoff.kind === 'replacement' ? `/replacement-management?replacement=${handoff.id}` : `/service-centres?complaint=${handoff.id}`) : null;
  const serviceish = sort?.category === 'service' || sort?.category === 'complaint';
  const staffNames = staff?.rows || [];
  return (
    <div className="wa-chat">
      <div className="wa-chat-main">
        <div className="wa-chat-head">
          <button className="wa-back btn-ghost text-xs" onClick={onBack} aria-label="Back to the chat list">← Chats</button>
          <div className="min-w-0 flex-1">
            <div className="wa-chat-name">{conv.retailerName || conv.profileName || conv.phone}</div>
            <div className="wa-chat-sub">
              <a href={`tel:${conv.phone}`} className="hover:underline">{conv.phone}</a>
              <Chip s={conv.identityStatus}>{conv.identityStatus === 'unknown' ? 'new number' : conv.identityStatus.replace('_', ' ')}</Chip>
              {conv.firm && <span>{conv.firm}</span>}
              <Chip s={conv.mode}>{conv.mode === 'bot' ? 'bot replying' : 'staff replying'}</Chip>
            </div>
          </div>
        </div>
        <ReplyWindowBar win={win} />
        <StaffSilentLine st={data.staffSilent || null} onToggle={(off) => act(() => whatsappRepo.setAutoAnswerOff(id, off, firm), 'Could not change auto-answer for this chat')} />

        { }
        <div className="wa-why">
          {sort ? (
            <>
              <button className={`wa-folder-tag wa-f-${sort.category}`} onClick={() => onOpenFolder(sort.category)} title="Open this folder"><i aria-hidden="true" />{folderShort(sort.category)}</button>
              <span className="wa-why-text">
                {sort.reason}
                <span className="wa-why-src"> · {SOURCE_LABEL[sort.source] || sort.source}{sort.source !== 'person' && sort.confidence != null ? ` ${Math.round(sort.confidence * 100)}%` : ''}</span>
                {sort.source === 'person' && sort.ruleCategory && sort.ruleCategory !== sort.category && <span className="wa-why-src"> · auto would say {folderShort(sort.ruleCategory)}</span>}
              </span>
            </>
          ) : <span className="wa-why-text">Not sorted yet.</span>}
        </div>

        { }
        <div className="wa-actions" role="toolbar" aria-label="Chat actions">
          <label className="wa-action-select">
            <span>Assign</span>
            <select className="input py-0.5 text-xs" value={conv.assignedStaff || ''} onChange={(e) => void assign(e.target.value)}>
              <option value="">Nobody</option>
              {conv.assignedStaff && !staffNames.some((s) => s.name === conv.assignedStaff) && <option value={conv.assignedStaff}>{conv.assignedStaff}</option>}
              { }
              {[...new Set(staffNames.map((s) => s.role || 'Other'))].sort().map((role) => (
                <optgroup key={role} label={role}>
                  {staffNames.filter((s) => (s.role || 'Other') === role).map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="wa-action-select">
            <span>Folder</span>
            <select className="input py-0.5 text-xs" value={sort?.source === 'person' ? sort.category : ''} onChange={(e) => void moveFolder(e.target.value || 'auto')}>
              <option value="">Automatic{sort && sort.source !== 'person' ? ` (${folderShort(sort.category)})` : ''}</option>
              {FOLDER_DEFS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
          </label>
          {retailerHref
            ? <a className="btn-outline text-xs" href={retailerHref}>Retailer 360</a>
            : <span className="btn-outline pointer-events-none text-xs opacity-50" title="Link this number to a retailer first">Retailer 360</span>}
          {canOrder && <button className="btn-outline text-xs" onClick={makeOrder} title="Opens Order Workspace with this chat pasted in. Nothing is created until you approve it there.">Make order</button>}
          {handoff
            ? <a className="btn-outline text-xs wa-action-done" href={handoffHref || '#'}>{handoff.kind === 'replacement' ? 'Replacement' : 'Service'} {handoff.reference || `#${handoff.id}`} ↗</a>
            : canHandoff && <button className={`${serviceish ? 'btn-primary' : 'btn-outline'} text-xs`} onClick={() => setHandoffOpen((v) => !v)}>Send to service centre</button>}
          <span className="wa-actions-spacer" />
          {conv.mode === 'bot'
            ? <button className="btn-outline text-xs" onClick={() => setBotMode('human')}>Take over</button>
            : <button className="btn-outline text-xs" onClick={() => setBotMode('bot')}>Hand back to bot</button>}
          <div className="relative">
            <button className="btn-ghost text-xs" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>More ▾</button>
            {moreOpen && (
              <div className="wa-menu" role="menu" onClick={() => setMoreOpen(false)}>
                {win?.open && <button role="menuitem" disabled={sending} onClick={sendSelfServiceMenu}>Send self-service menu</button>}
                <button role="menuitem" onClick={() => act(() => whatsappRepo.resolve(id, firm), 'Could not resolve this conversation')}>Mark resolved</button>
                <button role="menuitem" onClick={() => setEvidenceOpen((v) => !v)}>{evidenceOpen ? 'Hide bot evidence' : 'Show bot evidence'}</button>
                <button role="menuitem" className="text-red-600" onClick={() => act(() => whatsappRepo.block(id, firm), 'Could not block this number')}>Block this number</button>
              </div>
            )}
          </div>
        </div>
        {note && <div className="wa-note" role="status">{note}<button className="ml-2 text-[var(--text-4)]" aria-label="Dismiss" onClick={() => setNote(null)}>×</button></div>}
        {handoffOpen && !handoff && <ServiceHandoffPanel id={id} firm={firm} defaultText={lastInbound} onCancel={() => setHandoffOpen(false)} onDone={() => { setHandoffOpen(false); setNote('Sent to the service centre. Open it from the button above.'); refresh(); }} />}
        {evidenceOpen && data.evidence && (
          <div className="border-b border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs">
            <div className="font-medium">Bot decision</div>
            <div className="text-[var(--text-3)]">intent <b>{data.evidence.intent || '—'}</b> · conf {data.evidence.confidence != null ? Math.round(data.evidence.confidence * 100) + '%' : '—'} · model {data.evidence.modelUsed || '—'} · tool {data.evidence.toolCalled || 'none'} {data.evidence.success ? '✓' : ''}</div>
            {data.evidence.entities && <div className="text-[var(--text-4)]">entities: {JSON.stringify(data.evidence.entities)}</div>}
          </div>
        )}
        <div className="wa-messages">
          {data.messages.length === 0 && <EmptyState title="No messages yet" />}
          {data.messages.map((m) => (
            <div key={m.id} className={`flex ${m.direction === 'inbound' ? 'justify-start' : 'justify-end'}`}>
              <div className={`wa-bubble ${m.direction === 'inbound' ? 'wa-bubble-in' : 'wa-bubble-out'}`}>
                {m.type && !['text', 'interactive', 'interactive_list', 'interactive_button'].includes(m.type) && <div className="wa-bubble-type">{m.type}</div>}
                <div className="whitespace-pre-wrap">{m.body}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-[var(--text-4)]">
                  <span className={m.author === 'bot · staff-silent fallback' ? 'font-medium text-amber-700 dark:text-amber-300' : undefined}>{m.author}</span>
                  {m.intent && <span>· {m.intent}</span>}
                  {m.confidence != null && <Conf v={m.confidence} />}
                  {m.status && m.direction === 'outbound' && <Chip s={m.status}>{m.status}</Chip>}
                  <span>· {new Date(m.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span>
                </div>
                {m.error && <div className="mt-1 text-[10px] text-red-600 dark:text-red-400">{m.error}</div>}
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-[var(--border)] p-2">
          {data.suggested && data.suggested.length > 0 && conv.identityStatus !== 'linked' && (
            <div className="mb-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs dark:border-amber-800 dark:bg-amber-950/30">
              <div className="mb-1 font-medium text-amber-700 dark:text-amber-300">Suggested retailer link (staff approval required):</div>
              {data.suggested.map((s, i) => (
                <div key={i} className="flex items-center justify-between gap-2 py-0.5">
                  <span>{s.retailerLedgerName} <span className="text-[var(--text-4)]">· {s.firm} · {s.via.replace(/_/g, ' ')}</span></span>
                  <button className="btn-outline text-[11px]" onClick={() => link(s)}>Link</button>
                </div>
              ))}
            </div>
          )}
          {win && !win.open && approvedTemplates.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-1 text-[11px]">
              <span className="text-[var(--text-3)]">Preview a template (preview only, templates cost money):</span>
              {approvedTemplates.slice(0, 6).map((t) => (
                <button key={t.id} className="btn-outline px-1.5 py-0.5 text-[11px]" disabled={sending}
                  onClick={async () => {
                    setReplyError(null);
                    try {
                      const result = await whatsappRepo.sendTemplateTest(id, t.name, t.language, firm);
                      if (!result.ok) setReplyError(result.error || 'Template preview failed');
                      else setTemplatePreview(result.preview || '');
                    } catch (e: any) {
                      setReplyError(e.message || 'Template preview failed');
                    }
                  }}>
                  {t.name} ({t.language || 'en'})
                </button>
              ))}
            </div>
          )}
          {templatePreview != null && (
            <div className="mb-2 rounded bg-[var(--surface-2)] p-1.5 text-[11px]">
              <div className="whitespace-pre-wrap">{templatePreview}</div>
              <div className="mt-1 flex gap-2">
                <button className="btn-outline px-1.5 py-0.5 text-[11px]" onClick={() => setReply(templatePreview)}>Use this text</button>
                <button className="px-1.5 py-0.5 text-[11px] text-[var(--text-3)]" onClick={() => setTemplatePreview(null)}>Close</button>
              </div>
              <div className="mt-0.5 text-[10px] opacity-80">Preview only: nothing was sent.</div>
            </div>
          )}
          <div className="flex gap-2">
            <input className="input min-w-0 flex-1 py-1 text-sm"
              aria-label="Reply"
              placeholder={win && !win.open ? 'Type here, then open WhatsApp on your phone…' : (conv.mode === 'bot' ? 'Replying pauses the bot for this chat…' : 'Type a reply…')}
              value={reply} onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (!win || win.open) && doReply()} />
            {win && !win.open
              ? <a className={`btn-primary whitespace-nowrap text-sm ${reply.trim() ? '' : 'pointer-events-none opacity-50'}`} href={waMe(conv.phone, reply.trim())} target="_blank" rel="noreferrer">Open on my phone</a>
              : <button className="btn-primary text-sm" disabled={sending || !reply.trim()} onClick={doReply}>{sending ? '…' : 'Send'}</button>}
          </div>
          {replyError && <div className="mt-1 text-[11px] text-red-600 dark:text-red-400">{replyError}</div>}
        </div>
      </div>
      <aside className="wa-chat-side text-xs">
        {lead && (
          <div className="wa-side-card">
            <div className="wa-side-title">Lead</div>
            <div className="font-medium">{lead.name || conv.profileName || 'No name yet'}</div>
            <div className="text-[var(--text-3)]">{lead.town || 'Town not known'}</div>
            <div className="mt-1 text-[var(--text-2)]">“{lead.text || '—'}”</div>
            <label className="wa-field mt-1">Assigned to
              <select className="input py-0.5 text-xs" value={lead.assigned_to || ''} onChange={(e) => void assignLeadTo(e.target.value)}>
                <option value="">Nobody</option>
                {lead.assigned_to && !staffNames.some((s) => s.name === lead.assigned_to) && <option value={lead.assigned_to}>{lead.assigned_to}</option>}
                {staffNames.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
              </select>
            </label>
            <div className="mt-1 text-[10px] text-[var(--text-4)]">Status: {lead.status}. All leads are under More tools → Leads.</div>
          </div>
        )}
        <div className="wa-side-card">
          <div className="wa-side-title">Retailer</div>
          {data.context?.linked ? (
            <div className="space-y-1">
              <div className="font-medium">{data.context.retailer}</div>
              <div className="text-[var(--text-4)]">{data.context.firm}</div>
              <div className="rounded bg-[var(--surface-2)] p-1.5">Outstanding: <b>{inr(data.context.outstanding)}</b></div>
              <div>Pending orders: <b>{data.context.pendingOrders ?? 0}</b></div>
              <div>Dispatches: <b>{data.context.dispatch?.length ?? 0}</b></div>
              <div>Shortage items: <b>{data.context.shortages?.length ?? 0}</b></div>
              <div>Active schemes: <b>{data.context.schemes?.length ?? 0}</b></div>
              {retailerHref && <a className="text-[var(--accent-text)] hover:underline" href={retailerHref}>Open Retailer 360 ↗</a>}
              {canManageCredit && <FinancialActions conversationId={id} firm={firm} onChanged={refresh} />}
            </div>
          ) : (
            <div className="text-[var(--text-4)]">Not linked to a retailer yet. Link from the suggestions below the chat, or in Unknown Numbers. No account data is shown until a staff member links this number.</div>
          )}
        </div>
      </aside>
    </div>
  );
}

function waMe(phone: string, text: string) {
  const digits = String(phone || '').replace(/\D/g, '');
  return `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}?text=${encodeURIComponent(text)}`;
}

function isoDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function FinancialActions({
  conversationId,
  firm,
  onChanged,
}: {
  conversationId: number;
  firm: string;
  onChanged: () => void;
}) {
  const { isCloud } = useAuth();
  const today = new Date();
  const defaultFrom = new Date(today.getFullYear(), today.getMonth() - 2, 1);
  const [from, setFrom] = useState(isoDate(defaultFrom));
  const [to, setTo] = useState(isoDate(today));
  const [statement, setStatement] = useState<any>(null);
  const [reminder, setReminder] = useState<any>(null);
  const [freeRoute, setFreeRoute] = useState<WaReminderResult['freeRoute'] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const previewStatement = async () => {
    setBusy('statement-preview'); setMessage(null);
    try {
      const result = await whatsappRepo.statementPreview(conversationId, from, to, firm);
      if (!result.ok) throw new Error(result.error || 'Statement preview failed');
      setStatement(result.preview);
    } catch (error: any) { setMessage(error.message || 'Statement preview failed'); }
    finally { setBusy(null); }
  };
  const sendStatement = async () => {
    setBusy('statement-send'); setMessage(null);
    try {
      const result = await whatsappRepo.sendStatement(conversationId, from, to, firm);
      if (!result.ok) throw new Error(result.error || 'Statement could not be sent');
      setMessage(`Statement PDF ${result.deliveryStatus || 'queued'}.`);
      if (result.documentId) {
        if (isCloud) setMessage((current) => `${current || ''} A staff copy download isn't available from the cloud app yet — the message was still delivered.`.trim());
        else await whatsappRepo.downloadDocument(result.documentId);
      }
      onChanged();
    } catch (error: any) { setMessage(error.message || 'Statement could not be sent'); }
    finally { setBusy(null); }
  };
  const previewReminder = async () => {
    setBusy('reminder-preview'); setMessage(null);
    try {
      const result = await whatsappRepo.reminderPreview(conversationId, firm);
      if (!result.ok) throw new Error(result.error || 'Reminder preview failed');
      setReminder(result);
    } catch (error: any) { setMessage(error.message || 'Reminder preview failed'); }
    finally { setBusy(null); }
  };
  const sendReminder = async () => {
    if (!reminder?.reminder) return;
    if (!window.confirm(`Send payment reminder for ${inr(reminder.reminder.outstanding)}?`)) return;
    setBusy('reminder-send'); setMessage(null); setFreeRoute(null);
    try {
      const result = await whatsappRepo.sendReminder(conversationId, undefined, undefined, firm);
      if (!result.ok && !result.freeRoute) throw new Error(result.error || 'Reminder could not be sent');
      if (result.freeRoute) {
        setFreeRoute(result.freeRoute);
        setMessage(result.freeRoute.retailerApp
          ? 'Posted to the shop’s retailer app (free). You can also send it from your phone.'
          : 'This shop has no retailer app login. Send it from your own phone (free).');
      } else setMessage(result.duplicatePrevented ? 'An identical reminder was already sent; duplicate blocked.' : `Payment reminder ${result.deliveryStatus || 'queued'} on WhatsApp (free, inside the 24-hour window).`);
      onChanged();
    } catch (error: any) { setMessage(error.message || 'Reminder could not be sent'); }
    finally { setBusy(null); }
  };

  return (
    <div className="mt-3 space-y-2 border-t border-[var(--border)] pt-2">
      <div className="font-semibold">Financial actions</div>
      <div className="grid grid-cols-2 gap-1">
        <label className="text-[10px] text-[var(--text-4)]">From<input type="date" className="input mt-0.5 w-full px-1 py-0.5 text-[11px]" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="text-[10px] text-[var(--text-4)]">To<input type="date" className="input mt-0.5 w-full px-1 py-0.5 text-[11px]" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      </div>
      <button className="btn-outline w-full text-[11px]" disabled={!!busy} onClick={previewStatement}>{busy === 'statement-preview' ? 'Preparing...' : 'Preview statement'}</button>
      {statement && (
        <div className="rounded bg-[var(--surface-2)] p-1.5 text-[11px]">
          <div>{statement.transactionCount} transactions</div>
          <div>Opening <b>{inr(statement.openingBalance)}</b></div>
          <div>Debit {inr(statement.debit)} · Credit {inr(statement.credit)}</div>
          <div>Closing <b>{inr(statement.closingBalance)}</b></div>
          <button className="btn-primary mt-1.5 w-full text-[11px]" disabled={!!busy} onClick={sendStatement}>{busy === 'statement-send' ? 'Sending...' : 'Send PDF and download copy'}</button>
        </div>
      )}
      <button className="btn-outline w-full text-[11px]" disabled={!!busy} onClick={previewReminder}>{busy === 'reminder-preview' ? 'Checking...' : 'Preview payment reminder'}</button>
      {reminder?.reminder && (
        <div className="rounded border border-amber-200 bg-amber-50 p-1.5 text-[11px] text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100">
          <div>Outstanding <b>{inr(reminder.reminder.outstanding)}</b></div>
          <div>Overdue <b>{inr(reminder.reminder.overdue)}</b> as of {reminder.reminder.asOf}</div>
          <div className="mt-1 whitespace-pre-wrap text-[10px]">{reminder.reminder.body}</div>
          {!reminder.window?.open && <div className="mt-1 text-[10px]">The 24-hour window is closed, so this goes to the shop’s retailer app, and you can send it from your own phone. Never a paid template.</div>}
          <button className="btn-primary mt-1.5 w-full text-[11px]" disabled={!!busy} onClick={sendReminder}>{busy === 'reminder-send' ? 'Sending...' : 'Send payment reminder'}</button>
          {freeRoute?.waMeLink && <a className="btn-outline mt-1 block w-full text-center text-[11px]" href={freeRoute.waMeLink} target="_blank" rel="noreferrer">Open WhatsApp on my phone</a>}
          {freeRoute?.noRetailerApp && <div className="mt-1 text-[10px] font-medium">No retailer app login for this shop.</div>}
        </div>
      )}
      {message && <div className="text-[10px] text-[var(--text-3)]">{message}</div>}
    </div>
  );
}

function UnknownTab({ firm, fallbackFirm }: { firm: string; fallbackFirm: string }) {
  const { data, loading, error, reload } = useAsync(() => whatsappRepo.unknown(firm), [firm]);
  const [actionError, setActionError] = useState<string | null>(null);
  const linkFirst = async (r: { id: number; suggested: WaSuggestion[] }) => {
    try { await whatsappRepo.link(r.id, r.suggested[0]); reload(); }
    catch (e: any) { setActionError(e.message || 'Could not link this number'); }
  };
  const block = async (id: number, rowFirm?: string | null) => {
    try { await whatsappRepo.block(id, rowFirm || fallbackFirm); reload(); }
    catch (e: any) { setActionError(e.message || 'Could not block this number'); }
  };
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data || data.rows.length === 0) return <EmptyState title="No unknown numbers" message="Numbers that couldn't be matched to a single retailer will appear here for staff linking." />;
  return (
    <div className="space-y-2">
      {actionError && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{actionError}</div>}
    <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase text-[var(--text-3)]">
          <th className="px-2 py-1.5">Phone</th><th className="px-2 py-1.5">Profile</th><th className="px-2 py-1.5">First message</th><th className="px-2 py-1.5">Status</th><th className="px-2 py-1.5">Suggested retailer(s)</th><th className="px-2 py-1.5"></th>
        </tr></thead>
        <tbody>{data.rows.map((r) => (
          <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
            <td className="px-2 py-1.5">{r.phone}</td>
            <td className="px-2 py-1.5">{r.profileName || '—'}</td>
            <td className="px-2 py-1.5 max-w-[220px] truncate">{r.firstMessage || '—'}</td>
            <td className="px-2 py-1.5"><Chip s={r.identityStatus}>{r.identityStatus.replace('_', ' ')}</Chip></td>
            <td className="px-2 py-1.5">{r.suggested?.length ? r.suggested.map((s, i) => <div key={i} className="text-xs">{s.retailerLedgerName} <span className="text-[var(--text-4)]">· {s.firm}</span></div>) : <span className="text-[var(--text-4)]">none</span>}</td>
            <td className="px-2 py-1.5 text-right">
              {r.suggested?.[0] && <button className="btn-outline text-[11px]" onClick={() => linkFirst(r)}>Link 1st</button>}
              <button className="btn-ghost ml-1 text-[11px] text-red-600" onClick={() => block(r.id, r.firm)}>Block</button>
            </td>
          </tr>
        ))}</tbody>
      </table>
    </div>
    </div>
  );
}

function LeadsTab() {
  const { data, loading, error, reload } = useAsync(() => whatsappRepo.customerLeads(), []);
  const KIND: Record<string, string> = { dealer: 'Dealer', project: 'Project / BOQ', electrician: 'Electrician', enquiry: 'Enquiry' };
  async function mark(id: number, status: string) { try { await whatsappRepo.setLeadStatus(id, status); reload(); } catch {  } }
  if (loading) return <Loading />;
  if (error) return <ErrorState error={String(error)} onRetry={reload} />;
  const rows = data?.rows || [];
  if (!rows.length) return <EmptyState title="No leads yet" message="Dealer, project and electrician enquiries from customers on WhatsApp show here." />;
  return (
    <div className="card overflow-x-auto p-0">
      <table className="w-full min-w-[900px] text-sm">
        <thead><tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wide text-[var(--text-4)]">
          <th className="px-3 py-2">When</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Town</th><th className="px-3 py-2">Wants</th><th className="px-3 py-2">What they said</th><th className="px-3 py-2">Phone</th><th className="px-3 py-2">Status</th>
        </tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className="border-b border-[var(--border)] align-top last:border-0">
            <td className="px-3 py-2 text-xs text-[var(--text-3)]">{fmtDate(r.created_at)}</td>
            <td className="px-3 py-2 font-medium text-[var(--text)]">{r.name}</td>
            <td className="px-3 py-2">{r.town}</td>
            <td className="px-3 py-2">{KIND[r.kind] || r.kind}</td>
            <td className="px-3 py-2 text-[var(--text-2)]">{r.text}</td>
            <td className="px-3 py-2 whitespace-nowrap">{r.phone ? <a className="text-[var(--accent-text)]" href={`tel:${r.phone}`}>{r.phone}</a> : '—'}</td>
            <td className="px-3 py-2">
              <select className="input text-xs" value={r.status} onChange={(e) => void mark(r.id, e.target.value)}>
                {['new', 'contacted', 'converted', 'not interested'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function HandoverTab({ firm, fallbackFirm }: { firm: string; fallbackFirm: string }) {
  const { data, loading, error, reload } = useAsync(() => whatsappRepo.handovers('pending', firm), [firm]);
  const [actionError, setActionError] = useState<string | null>(null);
  const resolve = async (h: WaHandover) => {
    try { await whatsappRepo.resolveHandover(h.id, h.firm || fallbackFirm); reload(); }
    catch (e: any) { setActionError(e.message || 'Could not resolve this handover'); }
  };
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data || data.rows.length === 0) return <EmptyState title="No pending handovers" message="When the bot escalates a conversation, it shows here." />;
  return (
    <div className="space-y-2">
      {actionError && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{actionError}</div>}
      {data.rows.map((h) => (
        <div key={`${h.firm || ''}:${h.id}`} className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 text-sm">
          <Chip s={h.priority === 'High' || h.priority === 'Urgent' ? 'failed' : 'open'}>{h.priority}</Chip>
          <span className="mr-auto">{h.reason} <span className="text-[var(--text-4)]">· {firm === '__combined__' && h.firm ? `${h.firm} · ` : ''}conv #{h.conversationId} · {new Date(h.createdAt).toLocaleString('en-IN')}</span></span>
          <span className="text-xs text-[var(--text-3)]">{h.assignedStaff || 'unassigned'}</span>
          <button className="btn-outline text-xs" onClick={() => resolve(h)}>Resolve</button>
        </div>
      ))}
    </div>
  );
}

function IntentsTab({ firm, fallbackFirm }: { firm: string; fallbackFirm: string }) {
  const [lowOnly, setLowOnly] = useState(false);
  const { data, loading, error, reload } = useAsync(() => whatsappRepo.intents(lowOnly, firm), [lowOnly, firm]);
  const [actionError, setActionError] = useState<string | null>(null);
  const markReviewed = async (r: WaIntent) => {
    try { await whatsappRepo.reviewIntent(r.id, r.firm || fallbackFirm); reload(); }
    catch (e: any) { setActionError(e.message || 'Could not mark this reviewed'); }
  };
  return (
    <div>
      <label className="mb-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Low-confidence review only</label>
      {actionError && <div className="mb-2 rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{actionError}</div>}
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && data.rows.length === 0 && <EmptyState title="No intents logged" message="Each inbound message the bot classifies is logged here." />}
      {data && data.rows.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase text-[var(--text-3)]">
              <th className="px-2 py-1.5">Message</th><th className="px-2 py-1.5">Intent</th><th className="px-2 py-1.5">Conf</th><th className="px-2 py-1.5">Model</th><th className="px-2 py-1.5">Tool</th><th className="px-2 py-1.5">OK</th><th className="px-2 py-1.5"></th>
            </tr></thead>
            <tbody>{data.rows.map((r) => (
              <tr key={`${r.firm || ''}:${r.id}`} className={`border-b border-[var(--border)] last:border-0 ${r.lowConfidence ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''}`}>
                <td className="px-2 py-1.5 max-w-[280px] truncate">{r.messageText}{firm === '__combined__' && r.firm && <span className="ml-1 text-[11px] text-[var(--text-4)]">· {r.firm}</span>}</td>
                <td className="px-2 py-1.5">{r.intent || '—'}</td>
                <td className="px-2 py-1.5"><Conf v={r.confidence} /></td>
                <td className="px-2 py-1.5 text-xs text-[var(--text-3)]">{r.modelUsed}</td>
                <td className="px-2 py-1.5 text-xs">{r.toolCalled || '—'}</td>
                <td className="px-2 py-1.5">{r.success ? '✓' : r.success === 0 ? '✗' : ''}</td>
                <td className="px-2 py-1.5 text-right">{!r.reviewed && <button className="btn-ghost text-[11px]" onClick={() => markReviewed(r)}>Mark reviewed</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DraftLineRow({ draftId, firm, line, disabled, rateInfo, onCorrected }: {
  draftId: number; firm: string; line: any; disabled: boolean;
  rateInfo?: { rate: number; overridden: boolean; level: string } | null;
  onCorrected: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [quantity, setQuantity] = useState(line.qty == null ? '' : String(line.qty));
  const [remember, setRemember] = useState(true);
  useEffect(() => { setQuantity(line.qty == null ? '' : String(line.qty)); }, [line.qty]);
  const correct = async (chosenItemName?: string) => {
    const parsedQuantity = Number(quantity);
    if (!(parsedQuantity > 0)) { alert('Enter a positive quantity before saving this line.'); return; }
    setBusy(true);
    try {
      const r = await whatsappRepo.correctDraftLine(draftId, line.logId, firm, chosenItemName, parsedQuantity, chosenItemName ? remember : undefined);
      if (!r.ok) alert(r.error || 'Could not save correction');
      else onCorrected();
    } catch (e: any) { alert(e.message || 'Could not save correction'); }
    finally { setBusy(false); }
  };
  return (
    <div className="rounded border border-[var(--border)] p-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[var(--text-3)]">{line.qty ?? '?'} {line.unit || ''} — "{line.itemText}"{line.prefix ? <span className="ml-1 text-[var(--text-4)]">[{line.prefix}]</span> : null}</span>
        <span className={`chip text-[10px] ${line.confidence === 'High' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : line.confidence === 'None' ? 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'}`}>{line.confidence}</span>
      </div>
      {!disabled && (
        <div className="mt-1 flex items-center gap-1.5">
          <label className="text-[10px] text-[var(--text-3)]">Qty</label>
          <input className="input h-6 w-20 px-1.5 text-xs" type="number" min="0.001" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          {line.matched && <button disabled={busy} className="btn-outline px-1.5 py-0.5 text-[10px]" onClick={() => correct()}>{busy ? 'Saving…' : 'Save quantity'}</button>}
        </div>
      )}
      {line.matched ? (
        <div className="mt-1 flex items-center justify-between text-emerald-700 dark:text-emerald-300">
          <span>→ {line.matched.name}</span>
          {rateInfo && (
            <span className="flex items-center gap-1.5">
              <span className={rateInfo.overridden ? 'font-semibold' : ''}>{rateInfo.rate > 0 ? inrExact(rateInfo.rate) : 'no rate yet'}</span>
              {rateInfo.overridden && <span className="chip bg-blue-100 px-1 py-0 text-[9px] text-blue-700 dark:bg-blue-950/40 dark:text-blue-300" title={`"${rateInfo.level}" price level rate`}>{rateInfo.level}</span>}
            </span>
          )}
        </div>
      ) : line.candidates && line.candidates.length > 0 && !disabled ? (
        <div className="mt-1 space-y-1">
          <div className="flex flex-wrap gap-1">
            {line.candidates.map((cand: any) => (
              <button key={cand.name} disabled={busy} className="btn-outline px-1.5 py-0.5 text-[10px]" onClick={() => correct(cand.name)}>{cand.name} ({Math.round(cand.score * 100)}%)</button>
            ))}
          </div>
          <label className="flex items-center gap-1 text-[10px] text-[var(--text-4)]">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember this correction for "{line.itemText}" next time
          </label>
        </div>
      ) : !line.matched ? (
        <div className="mt-1 text-red-600 dark:text-red-400">No matching product found{disabled ? '' : ' — no close candidates to pick from'}</div>
      ) : null}
    </div>
  );
}

function DraftCard({ d, onChanged }: { d: WaOrderDraft; onChanged: () => void }) {
  const { permissions } = useAuth();
  const canExpressExport = can(permissions, 'approveOrders') && can(permissions, 'exportToTally');
  const lines = d.parsed || [];
  const matchedCount = lines.filter((l: any) => l.matched).length;
  const readyForApproval = lines.length > 0 && lines.every((line: any) => line.matched?.name && Number(line.qty) > 0);
  const editable = ['pending', 'needs_correction', 'confirmed'].includes(d.status) && !d.linkedOrderId;
  const { data: levelData } = useAsync(() => (d.firm ? priceLevelsRepo.list(d.firm) : Promise.resolve({ rows: [] })), [d.firm]);
  const [selectedLevel, setSelectedLevel] = useState('');
  const [levelRates, setLevelRates] = useState<Record<string, PriceLevelRate | null>>({});
  const [approving, setApproving] = useState(false);
  const matchedNames = [...new Set(lines.filter((l: any) => l.matched).map((l: any) => l.matched.name as string))].sort();
  const namesKey = matchedNames.join('|');
  useEffect(() => {
    if (!selectedLevel || !d.firm || !namesKey) { setLevelRates({}); return; }
    let cancelled = false;
    priceLevelsRepo.rates(d.firm, selectedLevel, matchedNames).then((r) => { if (!cancelled) setLevelRates(r.rates); }).catch(() => { if (!cancelled) setLevelRates({}); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLevel, d.firm, namesKey]);
  const effectiveRate = (line: any) => (selectedLevel && line.matched && levelRates[line.matched.name]?.rate) || Number(line.matched?.rate || 0);

  const approve = async () => {
    setApproving(true);
    try {
      const r = await whatsappRepo.approveDraft(d.id, selectedLevel || undefined, d.firm);
      if (!r.ok) alert(r.error || 'Could not approve');
      onChanged();
    } catch (e: any) { alert(e.message || 'Could not approve — the order was NOT created.'); }
    finally { setApproving(false); }
  };
  const [rejecting, setRejecting] = useState(false);
  const reject = async () => {
    setRejecting(true);
    try { await whatsappRepo.rejectDraft(d.id, d.firm); onChanged(); }
    catch (e: any) { alert(e.message || 'Could not reject this draft'); }
    finally { setRejecting(false); }
  };
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const exportToTally = async () => {
    setExporting(true); setExportMsg(null);
    try {
      let orderId = d.linkedOrderId;
      let orderNumber = d.linkedOrderNumber || undefined;
      if (!orderId) {
        setExportMsg('Approving draft — creating order…');
        const r: any = await whatsappRepo.approveDraft(d.id, selectedLevel || undefined, d.firm);
        if (!r.ok || !r.orderId) { setExportMsg(r.error || 'Could not approve — the order was NOT created.'); return; }
        orderId = r.orderId; orderNumber = r.orderNumber;
      }
      const totalAmount = lines.reduce((a: number, l: any) => a + effectiveRate(l) * Number(l.qty || 0), 0);
      const outcome = await approveAndPushToTally({
        orderId: orderId!, firm: d.firm, retailerName: d.retailerName, itemCount: lines.length, totalAmount, onStatus: setExportMsg,
      });
      setExportMsg(`Order ${orderNumber || orderId}: ${outcome.message}`);
      onChanged();
    } catch (e: any) { setExportMsg(e.message || 'Could not export to Tally'); }
    finally { setExporting(false); }
  };

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 text-sm">
      <div className="flex items-center gap-2">
        <span className="font-medium">{d.retailerName}</span>
        <span className="text-[var(--text-4)]">· {d.firm}</span>
        <Chip s={d.status === 'sent' ? 'sent' : d.status === 'rejected' ? 'failed' : 'open'}>{d.status}</Chip>
        {d.confidence && <Chip>{d.confidence}</Chip>}
        <span className="ml-auto text-xs text-[var(--text-4)]">{new Date(d.createdAt).toLocaleString('en-IN')}</span>
      </div>
      <div className="mt-1 rounded bg-[var(--surface-2)] p-1.5 text-xs">“{d.sourceText}”</div>
      <div className="mt-1 text-xs text-[var(--text-3)]">{matchedCount} matched of {lines.length} line(s)</div>
      {editable && !!levelData?.rows.length && (
        <div className="mt-1.5 flex items-center gap-2">
          <label className="text-xs text-[var(--text-3)]">Price level</label>
          <select className="input text-xs" value={selectedLevel} onChange={(e) => setSelectedLevel(e.target.value)} title="Tally's own price level for this order — leave as Standard to use the default price.">
            <option value="">Standard</option>
            {levelData!.rows.map((lvl) => <option key={lvl.name} value={lvl.name}>{lvl.name}</option>)}
          </select>
          {selectedLevel && <span className="text-[11px] text-[var(--text-4)]">Applies where this level has its own rate for a matched item — otherwise the default rate is used.</span>}
        </div>
      )}
      {lines.length > 0 && (
        <div className="mt-1.5 space-y-1">
          {lines.map((line: any, i: number) => {
            const defaultRate = line.matched ? Number(line.matched.rate || 0) : 0;
            const levelRate = selectedLevel && line.matched ? levelRates[line.matched.name]?.rate : undefined;
            const rateInfo = line.matched ? { rate: levelRate || defaultRate, overridden: !!levelRate, level: selectedLevel } : null;
            return <DraftLineRow key={line.logId ?? i} draftId={d.id} firm={d.firm} line={line} disabled={!editable} rateInfo={rateInfo} onCorrected={onChanged} />;
          })}
        </div>
      )}
      {editable && (
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <button className="btn-primary text-xs" disabled={approving || !readyForApproval} onClick={approve}>{approving ? 'Approving…' : 'Approve → create order'}</button>
          {canExpressExport && (
            <button className="btn-primary text-xs" disabled={exporting || !readyForApproval} onClick={exportToTally}
              title="Approves the draft, starts the Tally Sync bridge if needed, validates it with the bridge, shows the resolved voucher, and pushes an OPTIONAL Sales Order into Tally on your confirm — no need to reopen this order in Order Management.">
              {exporting ? 'Working…' : '⚡ Export to Tally'}
            </button>
          )}
          <button className="btn-ghost text-xs text-red-600" disabled={rejecting} onClick={reject}>{rejecting ? 'Rejecting…' : 'Reject'}</button>
          {!readyForApproval && <span className="text-[11px] text-[var(--text-4)]">Choose a verified product and enter a positive quantity for every line before approval.</span>}
        </div>
      )}
      {!editable && d.linkedOrderId && canExpressExport && (
        <div className="mt-1.5">
          <button className="btn-primary text-xs" disabled={exporting} onClick={exportToTally}>{exporting ? 'Working…' : '⚡ Export to Tally'}</button>
        </div>
      )}
      {exportMsg && <div className="mt-1 text-xs text-[var(--text-2)]">{exportMsg}</div>}
      {d.note && <div className="mt-1 text-xs text-[var(--text-3)]">{d.note}</div>}
      {d.linkedOrderId && <div className="mt-1 text-xs text-emerald-600">Submitted as {d.linkedOrderNumber || `order #${d.linkedOrderId}`}. It appears in Orders now and moves to Dispatch after accountant approval.</div>}
    </div>
  );
}

function DraftSummaryRow({ d, open, onToggle }: { d: WaOrderDraft; open: boolean; onToggle: () => void }) {
  const lines = d.parsed || [];
  const matched = lines.filter((l: any) => l.matched).length;
  const unmatched = lines.length - matched;
  return (
    <button type="button" onClick={onToggle}
      className="flex w-full items-center gap-2 px-2.5 py-2 text-left text-sm hover:bg-[var(--surface-2)]"
      aria-expanded={open}>
      <span className="w-3 shrink-0 text-[var(--text-4)]">{open ? '▾' : '▸'}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">{d.retailerName}</span>
          <Chip s={d.status === 'sent' ? 'sent' : d.status === 'rejected' ? 'failed' : 'open'}>{d.status}</Chip>
          {d.linkedOrderNumber && <span className="chip bg-emerald-100 text-[10px] text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{d.linkedOrderNumber}</span>}
        </span>
        <span className="mt-0.5 block truncate text-xs text-[var(--text-4)]">{d.sourceText || '—'}</span>
      </span>
      <span className={`shrink-0 text-xs tabular-nums ${unmatched > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text-4)]'}`}>
        {matched}/{lines.length} matched
      </span>
      <span className="hidden shrink-0 text-xs text-[var(--text-4)] sm:block">{new Date(d.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
    </button>
  );
}

const DRAFT_PAGE = 25;
const DRAFT_FILTERS: { key: string; label: string }[] = [
  { key: 'pending', label: 'Pending' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: '', label: 'All' },
];

function DraftsTab({ firm }: { firm: string }) {
  const [status, setStatus] = useState('pending');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(DRAFT_PAGE);
  const [openId, setOpenId] = useState<number | null>(null);
  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput.trim()); setLimit(DRAFT_PAGE); }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);
  const { data, loading, error, reload } = useAsync(
    () => whatsappRepo.drafts(firm, status || undefined, { search: search || undefined, limit }),
    [firm, status, search, limit],
  );
  const rows = data?.rows || [];
  const total = data?.total ?? rows.length;
  const filters = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex flex-wrap gap-1">
        {DRAFT_FILTERS.map((f) => (
          <button key={f.key || 'all'} type="button"
            className={`chip text-xs ${status === f.key ? 'bg-[var(--brand)] text-white' : 'bg-[var(--surface-2)] text-[var(--text-3)]'}`}
            onClick={() => { setStatus(f.key); setLimit(DRAFT_PAGE); setOpenId(null); }}>{f.label}</button>
        ))}
      </div>
      <input className="input h-7 w-52 text-xs" placeholder="Search retailer or message…"
        value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
      <span className="ml-auto text-xs text-[var(--text-4)]">
        {loading ? 'Loading…' : `${Math.min(rows.length, total)} of ${total}`}
      </span>
    </div>
  );
  if (error) return <div className="space-y-2">{filters}<ErrorState error={error} onRetry={reload} /></div>;
  return (
    <div className="space-y-2">
      {filters}
      {loading && rows.length === 0 ? <Loading /> : rows.length === 0 ? (
        <EmptyState title="No order drafts"
          message={status || search ? 'Nothing matches this filter. Try All, or clear the search.' : 'Orders retailers send over WhatsApp are parsed into drafts here for staff approval.'} />
      ) : (
        <>
          <div className="divide-y divide-[var(--border-soft)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
            {rows.map((d) => (
              <div key={d.id}>
                <DraftSummaryRow d={d} open={openId === d.id} onToggle={() => setOpenId(openId === d.id ? null : d.id)} />
                {openId === d.id && <div className="border-t border-[var(--border-soft)] bg-[var(--surface-2)] p-2"><DraftCard d={d} onChanged={reload} /></div>}
              </div>
            ))}
          </div>
          {rows.length < total && (
            <button type="button" className="btn-outline w-full text-xs" disabled={loading}
              onClick={() => setLimit(limit + DRAFT_PAGE)}>
              {loading ? 'Loading…' : `Show ${Math.min(DRAFT_PAGE, total - rows.length)} more`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

function TemplatesTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => whatsappRepo.templates(firm), [firm]);
  const { permissions } = useAuth();
  const isAdmin = can(permissions, 'manageUsers');
  const [form, setForm] = useState({ name: '', category: 'utility', body: '' });
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const add = async () => {
    if (!form.name.trim()) return;
    try { await whatsappRepo.addTemplate(form, firm); setForm({ name: '', category: 'utility', body: '' }); reload(); }
    catch (e: any) { setSyncMessage(e.message || 'Could not add this template'); }
  };
  const syncMeta = async () => {
    setSyncing(true); setSyncMessage(null);
    try {
      const result = await whatsappRepo.syncMetaTemplates(firm);
      setSyncMessage(`Synced ${result.total} Meta templates (${result.inserted} new, ${result.updated} refreshed, ${result.removed} removed from Meta).`);
      reload();
    } catch (e: any) { setSyncMessage(e.message || 'Meta template sync failed.'); }
    finally { setSyncing(false); }
  };
  const approved = data?.rows.filter((row) => String(row.status).toLowerCase() === 'approved').length || 0;
  const remove = async (id: number) => {
    try { await whatsappRepo.deleteTemplate(id, firm); reload(); }
    catch (e: any) { setSyncMessage(e.message || 'Could not delete this template'); }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
        <div>
          <div className="text-sm font-semibold">WhatsApp templates</div>
          <div className="text-xs text-[var(--text-3)]">{data?.rows.length || 0} saved · {approved} approved and sendable. Meta remains the approval authority.</div>
        </div>
        {isAdmin && <button className="btn-primary text-sm" disabled={syncing} onClick={syncMeta}>{syncing ? 'Syncing...' : 'Sync approved templates from Meta'}</button>}
        {syncMessage && <div className="w-full text-xs text-[var(--text-3)]">{syncMessage}</div>}
      </div>
      <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
        <div>
          {loading && <Loading />}
          {error && <ErrorState error={error} onRetry={reload} />}
          {data && data.rows.length === 0 && <EmptyState title="No templates" message="Sync Meta to load approved templates. Local drafts cannot be sent until they are created and approved in WhatsApp Manager." />}
          <div className="space-y-2">{data?.rows.map((t) => {
            const providerManaged = !!t.provider_template_id;
            return (
              <div key={t.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t.name}</span>
                  <Chip>{t.category}</Chip>
                  <Chip>{t.language || 'en'}</Chip>
                  <Chip s={t.status === 'approved' ? 'sent' : t.status === 'rejected' ? 'failed' : 'open'}>{t.status}</Chip>
                  <span className="text-[10px] text-[var(--text-4)]">{providerManaged ? 'Meta managed' : 'Local draft'}</span>
                  {!providerManaged && <button className="btn-ghost ml-auto text-[11px] text-red-600" onClick={() => remove(t.id)}>Delete</button>}
                </div>
                <div className="mt-1 whitespace-pre-wrap text-xs text-[var(--text-3)]">{t.body || '(No body text returned)'}</div>
                {t.rejection_reason && <div className="mt-1 text-xs text-red-600">Rejected: {t.rejection_reason}</div>}
                {t.provider_updated_at && <div className="mt-1 text-[10px] text-[var(--text-4)]">Last synchronized {new Date(t.provider_updated_at).toLocaleString('en-IN')}</div>}
              </div>
            );
          })}</div>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
          <div className="mb-2 text-sm font-semibold">Local draft</div>
          <input className="input mb-2 w-full py-1 text-sm" placeholder="Meta template name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <select className="input mb-2 w-full py-1 text-sm" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}><option value="utility">Utility</option><option value="marketing">Marketing</option><option value="authentication">Authentication</option></select>
          <textarea className="input mb-2 h-24 w-full py-1 text-sm" placeholder="Message body" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          <button className="btn-outline w-full text-sm" onClick={add}>Save local draft</button>
          <p className="mt-2 text-[11px] text-[var(--text-4)]">A local draft is planning content only. Create/approve it in WhatsApp Manager, then use Sync from Meta before sending it.</p>
        </div>
      </div>
    </div>
  );
}
function SendLogTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => whatsappRepo.sendLog(300, firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data || data.rows.length === 0) return <EmptyState title="No sends yet" message="Every outbound message (real or simulated) is logged here." />;
  return (
    <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase text-[var(--text-3)]">
          <th className="px-2 py-1.5">When</th><th className="px-2 py-1.5">Recipient</th><th className="px-2 py-1.5">Type</th><th className="px-2 py-1.5">Status</th><th className="px-2 py-1.5">Author</th><th className="px-2 py-1.5">Error</th>
        </tr></thead>
        <tbody>{data.rows.map((r) => (
          <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
            <td className="px-2 py-1.5 text-xs text-[var(--text-3)]">{new Date(r.created_at).toLocaleString('en-IN')}</td>
            <td className="px-2 py-1.5">{r.recipient}</td>
            <td className="px-2 py-1.5">{r.message_type}{r.template_name ? ` (${r.template_name})` : ''}</td>
            <td className="px-2 py-1.5"><Chip s={r.status}>{r.status}</Chip></td>
            <td className="px-2 py-1.5 text-xs">{r.author}</td>
            <td className="px-2 py-1.5 text-xs text-red-600">{r.error || ''}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

type PhoneIndexAudit = {
  totalLedgers: number; withMobile: number; withPhone: number;
  withAddressNumber?: number; withAnyNumber?: number;
  indexedRows: number; uniqueNormalizedMatches: number; duplicateNormalizedMatches: number;
  invalidPhoneValues: number; unlinkedWhatsappContacts: number;
};
function PhoneIndexTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => whatsappRepo.phoneIndexAudit(firm) as Promise<PhoneIndexAudit>, [firm]);
  const [rebuilding, setRebuilding] = useState(false);
  const [rebuildMsg, setRebuildMsg] = useState<string | null>(null);
  const rebuild = async () => {
    setRebuilding(true); setRebuildMsg(null);
    try { await whatsappRepo.rebuildIndex(firm); setRebuildMsg('Phone index rebuilt.'); reload(); }
    catch (e: any) { setRebuildMsg(e.message || 'Could not rebuild the phone index'); }
    finally { setRebuilding(false); }
  };
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  const missingPhones = Math.max(0, data.withAnyNumber != null ? data.totalLedgers - data.withAnyNumber : data.totalLedgers - data.withMobile - data.withPhone);
  const cards: { label: string; value: number; hint: string; warn?: boolean }[] = [
    { label: 'Ledgers in mirror', value: data.totalLedgers, hint: 'ALL ledgers in the synced Tally mirror — including inactive and non-trading accounts' },
    { label: 'With mobile in Tally', value: data.withMobile, hint: 'Ledgers whose Tally master has a mobile number' },
    { label: 'With phone in Tally', value: data.withPhone, hint: 'Ledgers whose Tally master has a landline/phone' },
    ...(data.withAddressNumber != null ? [{ label: 'Number inside address text', value: data.withAddressNumber, hint: 'No mobile/phone field, but a 10-digit number typed in the address — mined into the index too' }] : []),
    { label: 'No number anywhere', value: missingPhones, hint: 'No number in any field OR the address text. Includes inactive ledgers — the active-buyer gap is much smaller', warn: missingPhones > 0 },
    { label: 'Indexed numbers', value: data.indexedRows, hint: 'Normalized phone rows in the identity index' },
    { label: 'Unique matches', value: data.uniqueNormalizedMatches, hint: 'Numbers that map to exactly ONE ledger — safe to auto-suggest' },
    { label: 'Duplicate matches', value: data.duplicateNormalizedMatches, hint: 'Numbers shared by 2+ ledgers — these always require staff handover, never auto-link', warn: data.duplicateNormalizedMatches > 0 },
    { label: 'Invalid values', value: data.invalidPhoneValues, hint: 'Unparseable phone values in Tally masters', warn: data.invalidPhoneValues > 0 },
    { label: 'Unlinked WhatsApp contacts', value: data.unlinkedWhatsappContacts, hint: 'Conversations still unknown/ambiguous — link them from Unknown Numbers', warn: data.unlinkedWhatsappContacts > 0 },
  ];
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-[var(--text-3)]">Phone → Tally-ledger identity index. Rebuild after a Tally sync brings in new/changed numbers.</p>
        <button className="btn-primary text-sm" disabled={rebuilding} onClick={rebuild}>
          {rebuilding ? 'Rebuilding…' : 'Rebuild phone index'}
        </button>
      </div>
      {rebuildMsg && <p className="text-[11px] text-[var(--text-3)]">{rebuildMsg}</p>}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className={`rounded-xl border p-3 ${c.warn ? 'border-amber-300 bg-amber-50/60 dark:border-amber-800 dark:bg-amber-950/20' : 'border-[var(--border)] bg-[var(--surface)]'}`}>
            <div className={`text-xl font-semibold tabular-nums ${c.warn ? 'text-amber-700 dark:text-amber-300' : ''}`}>{c.value.toLocaleString('en-IN')}</div>
            <div className="mt-0.5 text-[11px] font-medium">{c.label}</div>
            <div className="mt-1 text-[10px] leading-snug text-[var(--text-4)]">{c.hint}</div>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-[var(--text-4)]">
        Privacy rule (non-negotiable): a retailer is only ever answered as the ledger their phone resolves to. Zero matches → unknown (staff must link); multiple matches → ambiguous (staff handover); linking happens in <b>Unknown Numbers</b> or a conversation's detail pane — never automatically from a duplicate number.
      </p>
    </div>
  );
}

function SettingsTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => whatsappRepo.settings(firm), [firm]);
  const [s, setS] = useState<WaSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const [rebuildMsg, setRebuildMsg] = useState<string | null>(null);
  useEffect(() => { if (data?.settings) setS(data.settings); }, [data]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!s) return <Loading />;
  const save = async () => {
    setSaving(true); setSaveMsg(null);
    try { await whatsappRepo.saveSettings(s, firm); setSaveMsg('Saved.'); }
    catch (e: any) { setSaveMsg(e.message || 'Could not save these settings — they are NOT in effect.'); }
    finally { setSaving(false); }
  };
  const rebuild = async () => {
    setRebuilding(true); setRebuildMsg(null);
    try { await whatsappRepo.rebuildIndex(firm); setRebuildMsg('Phone index rebuilt.'); }
    catch (e: any) { setRebuildMsg(e.message || 'Could not rebuild the phone index'); }
    finally { setRebuilding(false); }
  };
  const num = (v: string, d: number) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const dayLabels = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']] as const;
  return (
    <div className="max-w-xl space-y-3 text-sm">
      <WhatsAppKeysCard />
      <label className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2"><span>Auto-reply (bot answers inbound)</span><input type="checkbox" checked={s.autoReplyEnabled} onChange={(e) => setS({ ...s, autoReplyEnabled: e.target.checked })} /></label>
      <label className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2"><span>Bot mode</span><select className="input py-1" value={s.botMode} onChange={(e) => setS({ ...s, botMode: e.target.value as any })}><option value="bot">Bot on</option><option value="off">Bot off</option></select></label>
      <label className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2"><span>Auto-link a unique Tally phone match <span className="text-[var(--text-4)]">(off = staff must approve)</span></span><input type="checkbox" checked={s.autoLinkUniqueMatch} onChange={(e) => setS({ ...s, autoLinkUniqueMatch: e.target.checked })} /></label>
      <label className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2"><span>Confidence threshold</span><input className="input w-24 py-1 text-right" type="number" step="0.05" min="0" max="1" value={s.confidenceThreshold} onChange={(e) => setS({ ...s, confidenceThreshold: num(e.target.value, 0.5) })} /></label>
      <label className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2"><span>Menu on greeting</span><input type="checkbox" checked={s.menuEnabled} onChange={(e) => setS({ ...s, menuEnabled: e.target.checked })} /></label>
      <label className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2"><span>Conversational replies <span className="text-[var(--text-4)]">(GPT-style phrasing via local model — every figure still comes only from real data)</span></span><input type="checkbox" checked={s.naturalReplies !== false} onChange={(e) => setS({ ...s, naturalReplies: e.target.checked })} /></label>
      <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
        <label className="flex items-center justify-between"><span>Answer when staff are silent <span className="text-[var(--text-4)]">(a chat handed to a person with no reply gets one bot answer, only if the bot is sure; free 24h window only)</span></span><input type="checkbox" checked={s.staffSilentFallbackEnabled !== false} onChange={(e) => setS({ ...s, staffSilentFallbackEnabled: e.target.checked })} /></label>
        <label className="flex items-center justify-between"><span>Wait before the bot answers (minutes)</span><input className="input w-24 py-1 text-right" type="number" min="5" max="1440" step="5" value={s.staffSilentFallbackMinutes ?? 60} onChange={(e) => setS({ ...s, staffSilentFallbackMinutes: num(e.target.value, 60) })} /></label>
      </div>
      <div className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
        <label className="flex items-center justify-between"><span>Alert the owner about new leads and chats waiting 1h+ <span className="text-[var(--text-4)]">(bell + one SMS from the owner's SMS phone; never WhatsApp)</span></span><input type="checkbox" checked={s.ownerLeadAlertEnabled !== false} onChange={(e) => setS({ ...s, ownerLeadAlertEnabled: e.target.checked })} /></label>
        <label className="flex items-center justify-between gap-2"><span>Owner's phone for the SMS <span className="text-[var(--text-4)]">(blank = the Admin login's mobile)</span></span><input className="input w-40 py-1" inputMode="tel" value={s.ownerLeadAlertPhone || ''} onChange={(e) => setS({ ...s, ownerLeadAlertPhone: e.target.value.replace(/[^\d+ ]/g, '').slice(0, 16) })} /></label>
      </div>
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2"><div className="mb-1">Human handover keywords (comma-separated)</div><input className="input w-full py-1" value={s.handoverKeywords.join(', ')} onChange={(e) => setS({ ...s, handoverKeywords: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></div>
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2"><div className="mb-1">Reply to unknown / unlinked numbers</div><textarea className="input h-20 w-full py-1" value={s.unknownNumberReply} onChange={(e) => setS({ ...s, unknownNumberReply: e.target.value })} /></div>
      <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><div className="font-medium">Business hours</div><div className="text-[11px] text-[var(--text-4)]">Timezone-aware policy applied before the AI or business tools run.</div></div>
          <label className="flex items-center gap-2"><span>Enable policy</span><input type="checkbox" checked={s.businessHours.enabled} onChange={(e) => setS({ ...s, businessHours: { ...s.businessHours, enabled: e.target.checked } })} /></label>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label><span className="mb-1 block text-[11px] uppercase text-[var(--text-4)]">Timezone</span><select className="input w-full py-1" value={s.businessHours.timezone} onChange={(e) => setS({ ...s, businessHours: { ...s.businessHours, timezone: e.target.value } })}><option value="Asia/Kolkata">India (Asia/Kolkata)</option></select></label>
          <label><span className="mb-1 block text-[11px] uppercase text-[var(--text-4)]">Outside hours</span><select className="input w-full py-1" value={s.businessHours.outOfHoursMode} onChange={(e) => setS({ ...s, businessHours: { ...s.businessHours, outOfHoursMode: e.target.value as WaSettings['businessHours']['outOfHoursMode'] } })}><option value="bot">Bot continues normally</option><option value="acknowledge">Acknowledge only</option><option value="handover">Acknowledge and queue staff handover</option></select></label>
        </div>
        <div className="space-y-1">
          {dayLabels.map(([key, label]) => {
            const day = s.businessHours.days[key];
            return <div key={key} className="grid grid-cols-[105px_1fr_1fr] items-center gap-2 rounded-lg bg-[var(--surface-2)] px-2 py-1">
              <label className="flex items-center gap-2"><input type="checkbox" checked={day.enabled} onChange={(e) => setS({ ...s, businessHours: { ...s.businessHours, days: { ...s.businessHours.days, [key]: { ...day, enabled: e.target.checked } } } })} /><span>{label}</span></label>
              <input className="input py-1" type="time" disabled={!day.enabled} value={day.start} onChange={(e) => setS({ ...s, businessHours: { ...s.businessHours, days: { ...s.businessHours.days, [key]: { ...day, start: e.target.value } } } })} />
              <input className="input py-1" type="time" disabled={!day.enabled} value={day.end} onChange={(e) => setS({ ...s, businessHours: { ...s.businessHours, days: { ...s.businessHours.days, [key]: { ...day, end: e.target.value } } } })} />
            </div>;
          })}
        </div>
        {s.businessHours.outOfHoursMode !== 'bot' && <label><span className="mb-1 block text-[11px] uppercase text-[var(--text-4)]">After-hours reply</span><textarea className="input h-20 w-full py-1" value={s.businessHours.afterHoursReply} onChange={(e) => setS({ ...s, businessHours: { ...s.businessHours, afterHoursReply: e.target.value } })} /></label>}
      </div>
      <div className="flex items-center gap-2">
        <button className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save settings'}</button>
        <button className="btn-outline" disabled={rebuilding} onClick={rebuild}>{rebuilding ? 'Rebuilding…' : 'Rebuild phone index'}</button>
        {(saveMsg || rebuildMsg) && <span className="text-[11px] text-[var(--text-3)]">{saveMsg}{saveMsg && rebuildMsg ? ' · ' : ''}{rebuildMsg}</span>}
      </div>
      <p className="text-[11px] text-[var(--text-4)]">Without saved keys nothing is sent: messages are only shown here as a trial.</p>
    </div>
  );
}

function TestBotTab({ firm }: { firm: string }) {
  const [text, setText] = useState('kitna baki hai');
  const [phone, setPhone] = useState('');
  const [res, setRes] = useState<WaTestBotResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const startedAt = Date.now();
    setElapsedMs(0);
    const t = setInterval(() => setElapsedMs(Date.now() - startedAt), 250);
    return () => clearInterval(t);
  }, [busy]);
  const run = async () => {
    setBusy(true); setRunError(null);
    try { setRes(await whatsappRepo.testBot(text, phone || undefined, firm)); }
    catch (e: any) { setRunError(e.message || 'Could not reach the bot pipeline'); }
    finally { setBusy(false); }
  };
  const waitHint = busy && elapsedMs > 4000
    ? `Still working (${(elapsedMs / 1000).toFixed(0)}s) — the local AI model may be warming up after sitting idle; a cold start can take up to ~20s, and replies are fast once it's warm.`
    : null;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
        <div className="mb-2 text-sm font-semibold">Simulate an inbound message</div>
        <input className="input mb-2 w-full py-1 text-sm" placeholder="Sender phone (optional, e.g. 9876543210)" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <textarea className="input mb-2 h-24 w-full py-1 text-sm" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="mb-2">
          <div className="mb-1 text-[10px] font-semibold text-[var(--text-4)]">Verified test prompts</div>
          <div className="flex flex-wrap gap-1">
            {BOT_TEST_PRESETS.map((preset) => (
              <button key={preset} type="button" className="wa-preset" onClick={() => setText(preset)}>{preset}</button>
            ))}
          </div>
        </div>
        <button className="btn-primary text-sm" disabled={busy || !text.trim()} onClick={run}>{busy ? `Running… ${(elapsedMs / 1000).toFixed(0)}s` : 'Send to bot'}</button>
        <p className="mt-2 text-[11px] text-[var(--text-4)]">{waitHint || 'Runs the exact inbound pipeline (identity resolution → intent → scoped tool → reply). No real message is sent.'}</p>
      </div>
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
        <div className="mb-2 font-semibold">Bot decision</div>
        {runError && <div className="mb-2 rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{runError}</div>}
        {!res ? <div className="text-[var(--text-4)]">{runError ? 'The last run failed — see the error above.' : 'Run a message to see the detected intent, entities, confidence, tool call, and reply preview.'}</div> : (
          <div className="space-y-1">
            <div>Identity: <Chip s={res.identityStatus}>{res.identityStatus.replace('_', ' ')}</Chip> {res.authorizedRetailer && <span className="text-[var(--text-3)]">{res.authorizedRetailer}</span>}</div>
            {res.suggested && res.suggested.length > 0 && <div className="text-xs text-[var(--text-4)]">suggested: {res.suggested.map((x) => x.retailerLedgerName).join(', ')}</div>}
            <div>Intent: <b>{res.intent || '—'}</b> <Conf v={res.confidence} /></div>
            <div>Tool: <b>{res.toolCalled || 'none'}</b></div>
            {res.entities && <div className="text-xs text-[var(--text-4)]">entities: {JSON.stringify(res.entities)}</div>}
            <div>Handover: {res.handover ? 'yes' : 'no'} · Delivery: <Chip s={res.deliveryStatus || ''}>{res.deliveryStatus}</Chip></div>
            <div className="mt-2 rounded-lg bg-[var(--surface-3)] px-3 py-2"><div className="mb-0.5 text-[10px] uppercase text-[var(--text-4)]">Reply preview</div><div className="whitespace-pre-wrap">{res.reply || '(bot stayed silent — human mode or auto-reply off)'}</div></div>
          </div>
        )}
      </div>
    </div>
  );
}

const COMBINED_CAPABLE_TABS: ReadonlySet<Tab> = new Set(['Inbox', 'Unknown Numbers', 'Human Handover', 'Bot Intents', 'Order Drafts']);

export default function WhatsAppConnectPage() {
  const [tab, setTab] = useState<Tab>(() => (/[?&]tab=settings\b/i.test(window.location.search) ? 'Settings' : 'Inbox'));
  const [folder, setFolder] = useState<string>('all');
  const [folderCounts, setFolderCounts] = useState<WaFolderCount[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const activeMeta = TAB_META[tab];
  const { firm: globalFirm, companies } = useApp();
  const { user, isCloud } = useAuth();
  const [pickedFirm, setPickedFirm] = useState(globalFirm !== '__combined__' ? globalFirm : (user?.firmAccess?.[0] || companies[0]?.key || ''));
  useEffect(() => { if (globalFirm !== '__combined__') setPickedFirm(globalFirm); }, [globalFirm]);
  const singleFirm = globalFirm !== '__combined__' ? globalFirm : pickedFirm;
  const listFirm = COMBINED_CAPABLE_TABS.has(tab) ? globalFirm : singleFirm;
  const moreActive = MORE_ITEMS.some((i) => i.tab === tab);
  const settingsActive = SETTINGS_ITEMS.some((i) => i.tab === tab);
  const navigate = useNavigate();
  const countOf = (key: string) => folderCounts.find((f) => f.key === key);
  const openFolder = (key: string) => { setFolder(key); setTab('Inbox'); };
  const headTitle = tab === 'Inbox' ? (folder === 'all' ? 'All chats' : (FOLDER_DEFS.find((f) => f.key === folder)?.label || 'Inbox')) : tab;

  return (
    <div className="wa-shell">
      <header className="wa-topbar">
        <div className="wa-brand-mark" aria-hidden="true">WA</div>
        <div className="min-w-0">
          <h1>WhatsApp Operations</h1>
          <p>Verified retailer messaging and commerce</p>
        </div>
        <div className="wa-readonly-badge">Tally mirror read-only</div>
      </header>

      <StatusBanner firm={singleFirm} isCloud={isCloud} />

      {globalFirm === '__combined__' && !COMBINED_CAPABLE_TABS.has(tab) && (
        <div className="wa-status-strip flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--text-3)]">{tab} belongs to one company at a time —</span>
          <select className="input py-0.5 text-xs" value={pickedFirm} onChange={(e) => setPickedFirm(e.target.value)}>
            {companies.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
          <span className="text-[var(--text-4)]">Inbox, Unknown Numbers, and Order Drafts show every authorized firm at once.</span>
        </div>
      )}

      <div className="wa-layout">
        <aside className="wa-nav" aria-label="WhatsApp operations">
          <div className="wa-nav-group">
            <div className="wa-nav-label">Folders</div>
            {[{ key: 'all', short: 'All chats' }, ...FOLDER_DEFS].map((f) => {
              const c = countOf(f.key);
              const active = tab === 'Inbox' && folder === f.key;
              return (
                <button type="button" key={f.key} onClick={() => openFolder(f.key)} aria-current={active ? 'true' : undefined}
                  className={`wa-nav-button wa-folder-button ${active ? 'wa-nav-button-active' : ''}`}>
                  <i className={`wa-folder-dot wa-f-${f.key}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{f.short}</span>
                  {c && c.unreadChats > 0 && <span className="wa-nav-unread" aria-label={`${c.unreadChats} with unread messages`}>{c.unreadChats}</span>}
                  {c && <span className="wa-nav-count">{c.total}</span>}
                </button>
              );
            })}
          </div>
          <div className="wa-nav-group">
            <div className="wa-nav-label">Work queues</div>
            {QUEUE_ITEMS.map(({ tab: navTab, icon: Icon }) => (
              <button type="button" key={navTab} onClick={() => setTab(navTab)} className={`wa-nav-button ${tab === navTab ? 'wa-nav-button-active' : ''}`}>
                <Icon width={16} height={16} aria-hidden="true" />
                <span>{navTab}</span>
              </button>
            ))}
          </div>
          <div className="wa-nav-group">
            <button type="button" className={`wa-nav-button wa-nav-more ${moreActive && !moreOpen ? 'wa-nav-button-active' : ''}`} aria-expanded={moreOpen || moreActive} onClick={() => setMoreOpen((v) => !v)}>
              <IconSpark width={16} height={16} aria-hidden="true" />
              <span className="flex-1">More</span>
              <span aria-hidden="true">{moreOpen || moreActive ? '▴' : '▾'}</span>
            </button>
            {(moreOpen || moreActive) && MORE_ITEMS.map(({ tab: navTab, icon: Icon }) => (
              <button type="button" key={navTab} onClick={() => setTab(navTab)} className={`wa-nav-button wa-nav-sub ${tab === navTab ? 'wa-nav-button-active' : ''}`}>
                <Icon width={16} height={16} aria-hidden="true" />
                <span>{NAV_LABEL[navTab] || navTab}</span>
              </button>
            ))}
          </div>
          <div className="wa-nav-group">
            <button type="button" className={`wa-nav-button wa-nav-more ${settingsActive && !settingsOpen ? 'wa-nav-button-active' : ''}`} aria-expanded={settingsOpen || settingsActive} onClick={() => setSettingsOpen((v) => !v)}>
              <IconSettings width={16} height={16} aria-hidden="true" />
              <span className="flex-1">Settings</span>
              <span aria-hidden="true">{settingsOpen || settingsActive ? '▴' : '▾'}</span>
            </button>
            {(settingsOpen || settingsActive) && SETTINGS_ITEMS.map(({ tab: navTab, icon: Icon }) => (
              <button type="button" key={navTab} onClick={() => setTab(navTab)} className={`wa-nav-button wa-nav-sub ${tab === navTab ? 'wa-nav-button-active' : ''}`}>
                <Icon width={16} height={16} aria-hidden="true" />
                <span>{NAV_LABEL[navTab] || navTab}</span>
              </button>
            ))}
          </div>
          <div className="wa-nav-assurance">
            <IconSettings width={15} height={15} aria-hidden="true" />
            <span>Identity and firm scope are enforced server-side.</span>
          </div>
        </aside>

        <main className="wa-content">
          <header className={`wa-content-head ${tab === 'Inbox' ? 'wa-content-head-compact' : ''}`}>
            <div>
              <div className="wa-content-eyebrow">{activeMeta.eyebrow}</div>
              <h2>{headTitle}</h2>
              <p>{activeMeta.description}</p>
            </div>
            <div className="wa-content-state">Live operations</div>
          </header>
          <div className="wa-content-body">
            {tab === 'Inbox' && <InboxTab firm={listFirm} fallbackFirm={singleFirm} folder={folder} onFolders={setFolderCounts} onFolderChange={openFolder} />}
            {tab === 'Unknown Numbers' && <UnknownTab firm={listFirm} fallbackFirm={singleFirm} />}
            {tab === 'Human Handover' && <HandoverTab firm={listFirm} fallbackFirm={singleFirm} />}
            {tab === 'Leads' && <LeadsTab />}
            {tab === 'Bot Intents' && <IntentsTab firm={listFirm} fallbackFirm={singleFirm} />}
            {tab === 'Order Drafts' && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-sm text-[var(--text-2)]">
                <span>WhatsApp orders are handled in Order Management → WhatsApp orders.</span>
                <button type="button" className="btn-outline px-3 py-1 text-xs" onClick={() => navigate('/order-management')}>Open Order Management</button>
              </div>
            )}
            {tab === 'Order Drafts' && <DraftsTab firm={listFirm} />}
            {tab === 'Templates' && <TemplatesTab firm={singleFirm} />}
            {tab === 'Send Logs' && <SendLogTab firm={singleFirm} />}
            {tab === 'Phone Index' && <PhoneIndexTab firm={singleFirm} />}
            {tab === 'Settings' && <SettingsTab firm={singleFirm} />}
            {tab === 'Test Bot' && <TestBotTab firm={singleFirm} />}
          </div>
        </main>
      </div>
    </div>
  );
}
