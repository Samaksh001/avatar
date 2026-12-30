import { indiaIsoDate, indiaYmd } from '../../utils/indiaDate';
import { CSV_BOM, csvCell } from '../../utils/csvCell';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useFirm } from '../../app/firmScope';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { aiCommandCentreRepo } from '../../data/repositories/aiCommandCentreRepo';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { getPreferences, patchPreferences } from '../../data/repositories/preferencesRepo';
import { Loading } from '../../components/common/States';
import { exportXlsx } from '../../utils/xlsxExport';
import { blankIn, needsAName, selectBlank } from '../../lib/questionBlanks';
import StructuredQueryPanel from './StructuredQueryPanel';
import type { AiAnswer, GuidedQuery, StrategyInsight } from '../../types/aiCommandCentre';

interface Turn { id: string; question: string; answer: AiAnswer }
const newTurnId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

interface SavedInsight {
  id: string;
  question: string;
  insight: string;
  suggestedAction?: string;
  matchedIntent: string | null;
  confidence: string;
  dataSource?: string;
  firm: string;
  savedAt: string;
}

const DRILLDOWN: Record<string, { label: string; to: string }> = {
  retailer_brand_share: { label: 'Open Retailer 360', to:'/retailer-360' },
  push_in_market: { label: 'Open Geo Distribution Intelligence', to:'/geo-distribution' },
  market_summary: { label: 'Open Geo Distribution Intelligence', to:'/geo-distribution' },
  top_product_in_market: { label: 'Open Geo Distribution Intelligence', to:'/geo-distribution' },
  opportunity_product_in_market: { label: 'Open Geo Distribution Intelligence', to:'/geo-distribution' },
  top_outstanding: { label: 'Open Credit Control', to:'/credit-control' },
  wholesale_not_avatar: { label: 'Open Geo Distribution Intelligence', to:'/geo-distribution' },
  complaint_still_pushed: { label: 'Open Product Intelligence', to:'/product-intelligence' },
  wholesale_clear_first: { label: 'Open Product Intelligence', to:'/product-intelligence' },
  low_penetration_district: { label: 'Open Geo Distribution Intelligence', to:'/geo-distribution' },
  falling_sales_salesmen: { label: 'Open Advanced Analytics', to:'/advanced-analytics' },
  wasting_visits: { label: 'Open Attendance & Visits', to:'/field-force' },
  not_following_up_restocked: { label: 'Open Dispatch & Shortage', to:'/dispatch-shortage' },
  high_outstanding_active_orders: { label: 'Open Credit Control', to:'/credit-control' },
  shortage_revenue_loss: { label: 'Open Dispatch & Shortage', to:'/dispatch-shortage' },
  scheme_billed_not_verified: { label: 'Open Schemes', to:'/schemes' },
  advertisement_support: { label: 'Open Advertisement Requests', to:'/advertisement' },
  margin_risk_still_pushed: { label: 'Open Pricing Workbook', to:'/pricing' },
  firm_performance: { label: 'Open Advanced Analytics', to:'/advanced-analytics' },
  top_retailers_firm: { label: 'Open Retailer 360', to:'/retailer-360' },
  top_products_firm: { label: 'Open Top Performers', to:'/top' },
  collection_summary: { label: 'Open Receipts', to:'/receipt' },
  target_progress: { label: 'Open Sales Targets', to:'/sales-targets' },
  promise_status: { label: 'Open Credit Control', to:'/credit-control' },
  attendance_today: { label: 'Open Attendance & Visits', to:'/field-force' },
  pending_approvals: { label: 'Open Sales Orders', to:'/order-management' },
  pending_confirmations: { label: 'Open Dispatch & Shortage', to:'/dispatch-shortage' },
  inactive_retailers: { label: 'Open Inactive Customers', to:'/inactive-customers' },
  salesman_summary: { label: 'Open Salesman Distribution', to:'/salesman-distribution' },
  product_lookup: { label: 'Open Item Movement', to:'/item-movement' },
  compare_entities: { label: 'Open Geo Distribution Intelligence', to:'/geo-distribution' },
};

function ConfidenceChip({ level }: { level: string }) {
  const tone: Record<string, string> = {
    High: 'bg-[var(--ok-bg)] text-[var(--ok)]',
    Medium: 'bg-[var(--warn-bg)] text-[var(--warn)]',
    Low: 'bg-[var(--bad-bg)] text-[var(--bad)]',
    None: 'border border-[var(--border)] text-[var(--text-3)]',
  };
  return <span className={`chip text-[11px] ${tone[level] || tone.None}`}>{level} confidence</span>;
}

function downloadCsv(rows: any[]) {
  const cols = Object.keys(rows[0]);
  const csv = CSV_BOM + [cols.map(csvCell).join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = `command-centre-evidence-${indiaIsoDate()}.csv`;
  a.click(); URL.revokeObjectURL(url);
}

function EvidenceTable({ rows }: { rows: any[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!rows.length) return null;
  const cols = Object.keys(rows[0]).slice(0, 7);
  const shown = expanded ? rows.slice(0, 50) : rows.slice(0, 6);
  return (
    <div className="rounded border border-[var(--border)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-3)] px-2 py-1">
        <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-3)]">Evidence · {rows.length} row{rows.length === 1 ? '' : 's'}</span>
        <span className="flex gap-3"><button className="text-[11px] text-[var(--accent-text)] hover:underline" onClick={() => downloadCsv(rows)}>Export CSV ↓</button>
        <button className="text-[11px] text-[var(--accent-text)] hover:underline" onClick={() => exportXlsx(`command-centre-evidence-${indiaIsoDate()}`, Object.keys(rows[0] || {}).map((key) => ({ key, header: key })), rows)}>Excel ↓</button></span>
      </div>
      <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-3)] text-left uppercase tracking-wide text-[var(--text-3)]">
          {cols.map((k) => <th key={k} className="px-2 py-1.5">{k.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase())}</th>)}
        </tr></thead>
        <tbody>{shown.map((row, i) => (
          <tr key={i} className="enter row-live border-b border-[var(--border)] last:border-0" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
            {cols.map((k) => <td key={k} className="px-2 py-1.5">{typeof row[k] === 'number' ? (Number.isInteger(row[k]) ? row[k].toLocaleString('en-IN') : row[k].toFixed(2)) : String(row[k] ?? '—').slice(0, 60)}</td>)}
          </tr>
        ))}</tbody>
      </table>
      </div>
      {rows.length > 6 && (
        <button className="w-full border-t border-[var(--border)] py-1 text-center text-[11px] text-[var(--accent-text)] hover:underline" onClick={() => setExpanded((e) => !e)}>
          {expanded ? 'Show fewer rows' : `Show rows behind this (${rows.length} total)`}
        </button>
      )}
    </div>
  );
}

function taskTypeForIntent(intent: string | null): string {
  const m: Record<string, string> = {
    opportunity_product_in_market: 'Convert wholesale buyer to Avatar buyer',
    wholesale_not_avatar: 'Convert wholesale buyer to Avatar buyer',
    push_in_market: 'Push specific Avatar product',
    top_product_in_market: 'Push specific Avatar product',
    complaint_still_pushed: 'Avoid Complaint Issue product',
    margin_risk_still_pushed: 'Avoid Complaint Issue product',
    top_outstanding: 'Collect payment',
    high_outstanding_active_orders: 'Collect payment',
    shortage_revenue_loss: 'Follow up shortage',
    not_following_up_restocked: 'Follow up shortage',
    low_penetration_district: 'Open new retailer',
    scheme_billed_not_verified: 'Follow up scheme product',
  };
  return (intent && m[intent]) || 'Push specific Avatar product';
}
function plusDaysYMD(days: number) {
  return indiaYmd(Date.now() + days * 86_400_000);
}

function AnswerCard({ turn, firm, saved, onSave, isNew }: { turn: Turn; firm: string; saved: boolean; onSave: () => void; isNew?: boolean }) {
  const a = turn.answer;
  const navigate = useNavigate();
  const drill = a.matchedIntent ? DRILLDOWN[a.matchedIntent] : null;
  const isSuggestionList = a.matchedIntent === null && Array.isArray(a.supportingData) && typeof a.supportingData[0] === 'string';
  const [taskState, setTaskState] = useState<'idle' | 'creating' | 'done' | 'error'>('idle');
  const [taskMsg, setTaskMsg] = useState('');
  const createTask = async () => {
    setTaskState('creating');
    try {
      const row0: any = (!isSuggestionList && Array.isArray(a.supportingData) && a.supportingData[0]) || {};
      const targetProductName = typeof row0 === 'object' ? (row0.product || row0.topAvatarProduct || undefined) : undefined;
      const taskType = taskTypeForIntent(a.matchedIntent);
      await aiCommandCentreRepo.createTask({
        title: (a.suggestedAction || a.insight || 'Follow up on AI insight').slice(0, 140),
        taskType,
        // A payment task closes when the shop pays, so it needs the shop at the top of the answer.
        targetRetailerLedgerName: taskType === 'Collect payment' ? row0.retailer || undefined : undefined,
        firm,
        dueDate: plusDaysYMD(7),
        notes: `From AI Command Centre — "${turn.question}". ${a.insight || ''}`.slice(0, 500),
        targetProductName,
      });
      setTaskState('done'); setTaskMsg('Task created — assign it on the Tasks page.');
    } catch (e: any) { setTaskState('error'); setTaskMsg(e.message === '403' ? 'You do not have permission to create tasks.' : (e.message || 'Could not create task')); }
  };
  const part = (i: number) => (isNew ? { className: 'enter', style: { ['--enter-i' as any]: i } } : {});
  return (
    <div className={`card space-y-2 p-4 ${isNew ? 'enter' : ''}`}>
      <div className="text-xs text-[var(--text-4)]">You asked</div>
      <div className="text-sm font-medium">{turn.question}</div>
      <div className="mt-2 flex flex-wrap items-center gap-2" {...part(0)}>
        <ConfidenceChip level={a.confidence} />
        {a.synthesized
          ? <span className="chip bg-[var(--accent-soft-2)] text-[var(--accent-text)] text-[11px]" title="Your local model wrote this reply from your real figures. Every number is checked against your data — it can't invent one.">✦ written by your local AI</span>
          : a.llmAssisted && <span className="chip bg-[var(--accent-soft-2)] text-[var(--accent-text)] text-[11px]" title="Your local model understood the phrasing; the numbers still come only from your real data.">local model understood the question</span>}
        {a.contextUsed && <span className="chip bg-[var(--info-bg)] text-[var(--info)] text-[11px]" title="This short follow-up was answered using your previous question's subject.">follow-up — carried context</span>}
        {a.dataSource && <span className="text-[11px] text-[var(--text-4)]">Source: {a.dataSource}</span>}
      </div>
      <p className="text-sm whitespace-pre-line" {...part(1)}>{a.insight}</p>
      {a.synthesized && a.factLine && (
        <div className="text-[11px] text-[var(--text-4)]" title="The exact figure line the reply was written from." {...part(2)}>Exact figures: {a.factLine}</div>
      )}
      {a.suggestedAction && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-3)] p-2 text-xs" {...part(3)}>
          <span className="font-medium text-[var(--text-2)]">Recommended action: </span>{a.suggestedAction}
        </div>
      )}
      {!isSuggestionList && Array.isArray(a.supportingData) && a.supportingData.length > 0 && (
        <div {...part(4)}><EvidenceTable rows={a.supportingData} /></div>
      )}
      {isSuggestionList && (
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-[var(--text-3)]">
          {a.supportingData.map((q: string) => <li key={q}>{q}</li>)}
        </ul>
      )}
      {!isSuggestionList && (
        <div className="flex flex-wrap items-center gap-2 pt-1" {...part(5)}>
          <button className="btn-outline text-xs" onClick={onSave} disabled={saved} title={saved ? 'Already in Saved Insights' : 'Pin this answer to Saved Insights'}>{saved ? '★ Saved' : '☆ Save'}</button>
          {drill && <button className="btn-outline text-xs" onClick={() => navigate(drill.to)}>{drill.label} →</button>}
          {a.suggestedAction && a.matchedIntent && (
            <button className="btn-outline text-xs" disabled={taskState === 'creating' || taskState === 'done'} onClick={createTask}>
              {taskState === 'creating' ? 'Creating…' : taskState === 'done' ? '✓ Task created' : '+ Create task'}
            </button>
          )}
          {taskState === 'done' && <button className="text-xs text-[var(--accent-text)] hover:underline" onClick={() => navigate('/tasks')}>Open Tasks →</button>}
          {taskMsg && <span className={`text-[11px] ${taskState === 'error' ? 'text-[var(--bad)]' : 'text-[var(--text-4)]'}`}>{taskMsg}</span>}
        </div>
      )}
    </div>
  );
}

function ExampleQuestionsPanel({ queries, onPick }: { queries: GuidedQuery[]; onPick: (q: GuidedQuery) => void }) {
  const [open, setOpen] = useState(false);
  const byCategory = new Map<string, GuidedQuery[]>();
  for (const q of queries) { if (!byCategory.has(q.category)) byCategory.set(q.category, []); byCategory.get(q.category)!.push(q); }
  const categories = [...byCategory.keys()];
  const [active, setActive] = useState<string | null>(null);
  const shown = active ? byCategory.get(active) || [] : [];
  return (
    <div className="card p-3">
      <button className="flex w-full items-center justify-between text-left" onClick={() => { setOpen((o) => !o); if (open) setActive(null); }}>
        <span className="text-sm font-medium text-[var(--text-2)]">Not sure what to ask? Browse {queries.length} example questions</span>
        <span className="text-xs text-[var(--text-4)]">{open ? 'Hide' : 'Browse'}</span>
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <button key={c} onClick={() => setActive(active === c ? null : c)}
                className={`chip cursor-pointer text-xs ${active === c ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'border border-[var(--border)] text-[var(--text-2)]'}`}>
                {c} <span className="opacity-60">({byCategory.get(c)!.length})</span>
              </button>
            ))}
          </div>
          {active && (
            <div className="flex flex-wrap gap-1.5">
              {shown.map((q, i) => (
                <button key={q.id} onClick={() => onPick(q)} className="enter rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-left text-xs hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]"
                  style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
                  {q.label}
                </button>
              ))}
            </div>
          )}
          {!active && <p className="text-[11px] text-[var(--text-4)]">Pick a category to see its questions — or just type anything in your own words above.</p>}
        </div>
      )}
    </div>
  );
}

function AccountConfirmationInsightCard({ firm }: { firm: string }) {
  const navigate = useNavigate();
  const { data: confirmations, loading: l1 } = useAsync(() => accountConfirmationRepo.latestPerRetailer(firm), [firm]);
  const { data: overview, loading: l2 } = useAsync(() => retailerRepo.overview(firm), [firm]);
  if (l1 || l2 || !confirmations || !overview) return null;
  const rows = confirmations.rows || [];
  const disputed = rows.filter((r) => r.status === 'Disputed').length;
  const totalRetailers = overview.cards.totalRetailers || 0;
  const neverSent = Math.max(0, totalRetailers - rows.length);
  if (disputed === 0 && neverSent === 0) return null;
  return (
    <div className="card space-y-2 p-4">
      <div className="text-sm font-semibold">Account Confirmation</div>
      <div className="rounded-lg border p-3 text-xs" style={{ borderColor: disputed > 0 ? 'var(--bad-line)' : 'var(--info-line)', background: disputed > 0 ? 'var(--bad-bg)' : 'var(--info-bg)' }}>
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="font-semibold uppercase tracking-wide text-[10px] text-[var(--text-3)]">Credit Risk</span>
          <button className="text-[var(--accent-text)] hover:underline" onClick={() => navigate('/account-confirmation')}>Open Account Confirmation →</button>
        </div>
        <p className="text-[var(--text-2)]">
          {disputed > 0 && `${disputed} retailer${disputed === 1 ? '' : 's'} disputed their statement — needs accountant review.`}
          {disputed > 0 && neverSent > 0 && ''}
          {neverSent > 0 && `${neverSent} of ${totalRetailers} retailers have never been sent a confirmation statement.`}
        </p>
      </div>
    </div>
  );
}

function InsightCard({ ins, firm }: { ins: StrategyInsight; firm: string }) {
  const range = useApp((s) => s.range);
  const navigate = useNavigate();
  const drill = DRILLDOWN[ins.id];
  const [state, setState] = useState<'idle' | 'loading' | 'open' | 'error'>('idle');
  const [explain, setExplain] = useState<{ insight: string; factLine?: string; suggestedAction: string | null; supportingData: any[]; synthesized?: boolean } | null>(null);
  const [error, setError] = useState('');

  const onExplain = async () => {
    if (state === 'open') { setState('idle'); return; } 
    setState('loading');
    try {
      const r = await aiCommandCentreRepo.explainInsight(ins.id, firm, range);
      if (!r.ok) { setError(r.error || 'Could not explain this right now.'); setState('error'); return; }
      setExplain({ insight: r.insight || ins.insight, factLine: r.factLine, suggestedAction: r.suggestedAction ?? ins.suggestedAction, supportingData: r.supportingData || [], synthesized: r.synthesized });
      setState('open');
    } catch (e: any) { setError(e?.message || 'Could not explain this right now.'); setState('error'); }
  };

  return (
    <div className="lift rounded-lg border p-3 text-xs" style={{ borderColor: ins.tone === 'risk' ? 'var(--bad-line)' : 'var(--info-line)', background: ins.tone === 'risk' ? 'var(--bad-bg)' : 'var(--info-bg)' }}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-semibold uppercase tracking-wide text-[10px] text-[var(--text-3)]">{ins.category}{ins.dates && <span className="ml-1.5 font-normal normal-case tracking-normal text-[var(--text-4)]">· {ins.dates}</span>}</span>
        <div className="flex items-center gap-2">
          <button className="text-[var(--text-3)] hover:underline" onClick={onExplain}>
            {state === 'loading' ? 'Explaining…' : state === 'open' ? 'Hide explanation' : 'Explain'}
          </button>
          {drill && <button className="text-[var(--accent-text)] hover:underline" onClick={() => navigate(drill.to)}>{drill.label} →</button>}
        </div>
      </div>
      <p className="text-[var(--text-2)]">{ins.insight}</p>
      {ins.suggestedAction && <p className="mt-1 text-[var(--text-3)]">→ {ins.suggestedAction}</p>}
      {state === 'error' && <p className="mt-2 text-[var(--bad)]">{error}</p>}
      {state === 'open' && explain && (
        <div className="mt-2 space-y-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] p-2">
          <p className="text-[var(--text-2)]">{explain.insight}</p>
          {explain.factLine && explain.factLine !== explain.insight && (
            <p className="text-[10px] text-[var(--text-4)]">Exact figures: {explain.factLine}</p>
          )}
          {explain.supportingData.length > 0 && (
            <ul className="ml-3 list-disc space-y-0.5 text-[var(--text-3)]">
              {explain.supportingData.slice(0, 8).map((row, i) => (
                <li key={i}>{typeof row === 'object' ? Object.entries(row).map(([k, v]) => `${k}: ${v}`).join(', ') : String(row)}</li>
              ))}
            </ul>
          )}
          {!explain.synthesized && <p className="text-[10px] text-[var(--text-4)]">(Local AI model is off/unavailable — showing the exact deterministic data only.)</p>}
        </div>
      )}
    </div>
  );
}

function TopInsightsPanel({ firm }: { firm: string }) {
  const range = useApp((s) => s.range);
  const { data, loading } = useAsync(() => aiCommandCentreRepo.topInsights(firm, 6, range), [firm, range?.from, range?.to]);
  if (loading) return null;
  if (!data || data.insights.length === 0) return null;
  return (
    <div className="card space-y-2 p-4">
      <div className="text-sm font-semibold">Today&apos;s Top Insights</div>
      <p className="text-xs text-[var(--text-4)]">Auto-generated from real data — the {data.insights.length} biggest findings, for the dates picked at the top. Each card says its own dates.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {data.insights.map((ins, i) => (
          <div key={ins.id} className="enter" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
            <InsightCard ins={ins} firm={firm} />
          </div>
        ))}
      </div>
    </div>
  );
}

function SavedInsightsPanel({ items, onReAsk, onRemove }: { items: SavedInsight[]; onReAsk: (q: string) => void; onRemove: (id: string) => void }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false); 
  if (items.length === 0) return null;
  return (
    <div className="card p-3">
      <button className="flex w-full items-center justify-between text-left" onClick={() => setOpen((o) => !o)}>
        <span className="text-sm font-semibold">★ Saved insights <span className="font-normal text-[var(--text-4)]">({items.length})</span></span>
        <span className="text-xs text-[var(--text-4)]">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {items.map((s, i) => {
            const drill = s.matchedIntent ? DRILLDOWN[s.matchedIntent] : null;
            return (
              <div key={s.id} className="enter lift rounded-lg border border-[var(--border)] p-2 text-xs" style={{ ['--enter-i' as any]: Math.min(i, 12) }}>
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium">{s.question}</span>
                  <button className="shrink-0 text-[var(--text-4)] hover:text-[var(--bad)]" title="Remove from Saved Insights" onClick={() => onRemove(s.id)}>✕</button>
                </div>
                {s.insight && <p className="mt-0.5 text-[var(--text-2)]">{s.insight}</p>}
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-4)]">
                  <span>{s.firm === '__combined__' ? 'All Firms' : s.firm}</span>
                  <span>·</span>
                  <span>saved {new Date(s.savedAt).toLocaleDateString('en-IN')}</span>
                  <button className="text-[var(--accent-text)] hover:underline" onClick={() => onReAsk(s.question)}>Re-ask ↻</button>
                  {drill && <button className="text-[var(--accent-text)] hover:underline" onClick={() => navigate(drill.to)}>{drill.label} →</button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AiCommandCentrePage() {
  const { data: guided } = useAsync(() => aiCommandCentreRepo.guidedQueries(), []);
  const [question, setQuestion] = useState('');
  const [hint, setHint] = useState('');
  const box = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedInsight[]>([]);
  const scopeFirm = useFirm();
  const { data: status } = useAsync(() => aiCommandCentreRepo.status(scopeFirm).catch(() => null), [scopeFirm]);

  useEffect(() => { getPreferences().then((p) => { if (Array.isArray(p.savedInsights)) setSaved(p.savedInsights); }); }, []);
  const persistSaved = (next: SavedInsight[]) => { setSaved(next); patchPreferences({ savedInsights: next }); };

  useEffect(() => { getPreferences().then((p) => { if (Array.isArray(p.commandCentreConversation)) setTurns(p.commandCentreConversation.filter((t: Turn) => t?.question && t.answer)); }); }, []);
  const persistTurns = (next: Turn[]) => { const capped = next.slice(0, 20); setTurns(capped); patchPreferences({ commandCentreConversation: capped }); };
  const clearConversation = () => persistTurns([]);
  const isSaved = (t: Turn) => saved.some((s) => s.question.toLowerCase() === t.question.toLowerCase() && s.firm === scopeFirm);
  const saveInsight = (t: Turn) => {
    if (isSaved(t)) return;
    const s: SavedInsight = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      question: t.question,
      insight: t.answer.insight || '',
      suggestedAction: t.answer.suggestedAction || '',
      matchedIntent: t.answer.matchedIntent ?? null,
      confidence: t.answer.confidence,
      dataSource: t.answer.dataSource || '',
      firm: scopeFirm,
      savedAt: new Date().toISOString(),
    };
    persistSaved([s, ...saved].slice(0, 40)); 
  };
  const removeSaved = (id: string) => persistSaved(saved.filter((s) => s.id !== id));

  const ask = async (q: string) => {
    if (!q.trim()) return;
    const blank = blankIn(q);
    if (blank) { setHint(blank); selectBlank(box.current); return; }
    setHint('');
    setAsking(true); setError(null);
    try {
      const history = turns.slice(0, 6).map((t) => ({ q: t.question, a: t.answer.insight })).reverse();
      const answer = await aiCommandCentreRepo.ask(scopeFirm, q, turns[0]?.question, history);
      persistTurns([{ id: newTurnId(), question: q, answer }, ...turns]); setQuestion('');
    }
    catch (e: any) { setError(e.message || 'Failed to get an answer'); }
    finally { setAsking(false); }
  };
  const pickGuided = (q: GuidedQuery) => {
    const blank = needsAName(q);
    if (blank) { setQuestion(blank.text); setHint(blank.hint); setTimeout(() => selectBlank(box.current), 0); return; }
    ask(q.label);
  };

  const downloadReport = async () => {
    if (!question.trim()) return;
    setReporting(true); setReportError(null);
    try {
      const { blob, filename } = await aiCommandCentreRepo.report(scopeFirm, question);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
    } catch (e: any) { setReportError(e.message || 'Could not generate that report'); }
    finally { setReporting(false); }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">AI Command Centre</h1>
        <p className="text-sm text-[var(--text-4)]">Answers only from real Tally/app data — never a guess, and no number ever comes from an AI. Pick a guided question below, or type your own in English or Hinglish: sales, purchase, expenses, profit, outstanding, what we owe, cash and bank, shops, products and salesmen. If it doesn't recognize your question, it says so and lists what it can answer.</p>
        {status && (
          status.available ? (
            <div className="mt-1.5 inline-flex items-center gap-1.5 text-[11px]">
              <span className="chip bg-[var(--accent-soft-2)] text-[var(--accent-text)]"
                title={status.localModel ? `${status.localModel.model} via ${status.localModel.url}` : 'Reached through the office PC connected as a companion'}>
                ● Language model connected{status.localModel ? ` (${status.localModel.model})` : ''} — free, offline, understands any phrasing
              </span>
            </div>
          ) : (
            <div className="mt-2 rounded-[var(--r-md)] border p-2.5 text-[12px]"
              style={{ borderColor: 'var(--warn)', background: 'color-mix(in srgb, var(--warn) 8%, transparent)' }}>
              <b style={{ color: 'var(--text)' }}>No language model is connected, so answers below are fixed report lines rather than written replies.</b>
              <span className="ml-1 text-[var(--text-3)]">
                {status.transport === 'companion'
                  ? `${status.reason || 'No companion PC is connected for this company.'} Connect the office PC as a companion in Devices to get conversational answers here. The figures below are real either way.`
                  : 'Start Ollama on this machine (ollama.com) and keep a model such as qwen2.5:14b-instruct pulled. The figures below are real either way.'}
              </span>
            </div>
          )
        )}
      </div>
      { }
      <div className="card space-y-2 p-4">
        <div className="flex flex-wrap gap-2">
          <input ref={box} className="input min-w-[12rem] flex-1" autoFocus placeholder="Try: sales this month, aaj ki sale, total outstanding, profit this year" value={question}
            onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') ask(question); }} />
          <button className="btn-primary text-sm" disabled={asking || !question.trim()} onClick={() => ask(question)}>{asking ? 'Thinking…' : 'Ask'}</button>
          <button className="btn-outline text-sm" disabled={reporting || !question.trim()} title="Export the same question as a real Excel file instead of a chat answer — e.g. &quot;highest sales in Jaipur district, retailer-wise with products sold&quot;"
            onClick={downloadReport}>{reporting ? 'Building…' : '⬇ Excel Report'}</button>
        </div>
        {hint && <div className="text-xs text-[var(--warn)]">{hint}</div>}
        {error && <div className="rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">{error}</div>}
        {reportError && <div className="rounded bg-[var(--bad-bg)] p-2 text-xs text-[var(--bad)]">{reportError}</div>}
      </div>
      { }
      {asking && <Loading label="Checking your real Tally/app data for an answer…" />}
      <details className="card group">
        <summary className="cursor-pointer list-none p-4"><div className="flex items-center justify-between gap-3"><div><div className="text-sm font-semibold">Build a custom Excel report</div><p className="mt-1 text-xs text-[var(--text-4)]">Optional advanced mode: review the interpretation, edit it, preview it, then export every matching row.</p></div><span className="text-xs text-[var(--accent-text)]">Open builder</span></div></summary>
        <div className="border-t border-[var(--border)] p-4"><StructuredQueryPanel /></div>
      </details>
      {turns.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs text-[var(--text-4)]" title="Remembered across visits — follow-ups like 'aur last month?' use this to know what you're still talking about.">
              Conversation memory · {turns.length} turn{turns.length === 1 ? '' : 's'}
            </span>
            <button className="text-xs text-[var(--text-4)] underline hover:text-[var(--text-2)]" onClick={clearConversation}>New conversation</button>
          </div>
          {turns.map((t, i) => <AnswerCard key={t.id || i} turn={t} firm={scopeFirm} saved={isSaved(t)} onSave={() => saveInsight(t)} isNew={i === 0} />)}
        </div>
      )}
      {guided && <ExampleQuestionsPanel queries={guided.queries} onPick={pickGuided} />}
      <SavedInsightsPanel items={saved} onReAsk={(q) => ask(q)} onRemove={removeSaved} />
      { }
      <div data-adv className="space-y-4">
        <AccountConfirmationInsightCard firm={scopeFirm} />
        <TopInsightsPanel firm={scopeFirm} />
      </div>
    </div>
  );
}
