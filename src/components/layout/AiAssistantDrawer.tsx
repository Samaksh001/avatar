import React, { FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { aiCommandCentreRepo } from '../../data/repositories/aiCommandCentreRepo';
import type { AiAnswer } from '../../types/aiCommandCentre';
import { IconClose, IconSpark } from '../ui/Icons';

type Turn = { question: string; answer: AiAnswer };
const destinations: Record<string, { label: string; to: string }> = {
  top_outstanding: { label: 'Open Credit Control', to:'/credit-control' },
  high_outstanding_active_orders: { label: 'Open Credit Control', to:'/credit-control' },
  shortage_revenue_loss: { label: 'Open Dispatch & Shortage', to:'/dispatch-shortage' },
  not_following_up_restocked: { label: 'Open Dispatch & Shortage', to:'/dispatch-shortage' },
  pending_approvals: { label: 'Open Order Workspace', to:'/order-management' },
  collection_summary: { label: 'Open Receipts', to:'/receipt' },
  retailer_brand_share: { label: 'Open Retailer 360', to:'/retailer-360' },
  top_products_firm: { label: 'Open Top Performers', to:'/top' },
  firm_performance: { label: 'Open Analytics', to:'/advanced-analytics' },
  top_payers: { label: 'Open Receipts', to:'/receipt' },
  top_retailers_firm: { label: 'Open Top Performers', to:'/top' },
  promise_status: { label: 'Open Credit Control', to:'/credit-control' },
};

function AnswerRows({ rows, onAsk }: { rows: unknown[]; onAsk: (q: string) => void }) {
  if (!Array.isArray(rows) || !rows.length) return null;
  if (typeof rows[0] === 'string') {
    return (
      <div className="mt-3 flex flex-wrap gap-1.5">
        {(rows as string[]).filter((q) => !q.includes('<')).slice(0, 10).map((q) => (
          <button key={q} type="button" className="rounded-full border border-[var(--border)] px-2.5 py-1 text-left text-xs text-[var(--text-2)] hover:bg-[var(--surface-2)]" onClick={() => onAsk(q)}>{q}</button>
        ))}
      </div>
    );
  }
  const list = rows.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object').slice(0, 10);
  if (!list.length) return null;
  const cols = Object.keys(list[0]).slice(0, 4);
  const cell = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : String(v ?? '—').slice(0, 40));
  return (
    <div className="mt-3 overflow-x-auto rounded-lg border border-[var(--border)]">
      <table className="w-full text-xs">
        <thead><tr className="bg-[var(--surface-2)] text-left text-[var(--text-3)]">{cols.map((c) => <th key={c} className="px-2 py-1 font-medium">{c.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase())}</th>)}</tr></thead>
        <tbody>{list.map((r, i) => <tr key={i} className="border-t border-[var(--border)]">{cols.map((c) => <td key={c} className={`px-2 py-1 ${typeof r[c] === 'number' ? 'text-right tabular-nums' : ''}`}>{cell(r[c])}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export function AiAssistantDrawer() {
  const navigate = useNavigate();
  const { firm } = useApp();
  const [open, setOpen] = useState(false); const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  useEffect(() => { const show = () => setOpen(true); window.addEventListener('avatar:open-ai-assistant', show); return () => window.removeEventListener('avatar:open-ai-assistant', show); }, []);
  const ask = async (event?: FormEvent, asked?: string) => {
    event?.preventDefault(); const text = (asked ?? question).trim(); if (!text || busy) return;
    setBusy(true); setError('');
    try {
      const previous = turns.length ? turns[turns.length - 1].question : undefined;
      const history = turns.slice(-4).map((turn) => ({ q: turn.question, a: turn.answer.insight }));
      const answer = await aiCommandCentreRepo.ask(firm, text, previous, history);
      setTurns((current) => [...current, { question: text, answer }]); setQuestion('');
    } catch (cause: any) { setError(cause?.message || 'The assistant could not answer right now.'); } finally { setBusy(false); }
  };
  if (!open) return null;
  return <><button aria-label="Close assistant" className="fixed inset-0 z-40 cursor-default bg-[color-mix(in_srgb,var(--surface-invert)_55%,transparent)]" onClick={() => setOpen(false)} />
    <aside aria-label="Ask Avatar" className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--surface)] shadow-2xl">
      <header className="flex items-start justify-between border-b border-[var(--border)] px-5 py-4"><div><div className="flex items-center gap-2 text-sm font-bold text-[var(--text)] dark:text-white"><span className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--accent)] text-white"><IconSpark width={17} height={17} /></span>Ask Avatar</div><p className="mt-1 text-xs text-[var(--text-3)]">Answers are grounded in your selected firm and data access.</p></div><button className="btn-ghost !p-2" onClick={() => setOpen(false)} aria-label="Close"><IconClose width={18} height={18} /></button></header>
      <div className="flex-1 space-y-4 overflow-y-auto p-5">{turns.length === 0 && <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm text-[var(--text-2)]"><strong className="block text-[var(--text)]">What would you like to know?</strong><p className="mt-1">Try “Which retailers need a payment follow-up?” or “What is blocking dispatch?”</p></div>}{turns.map((turn, index) => { const target = turn.answer.matchedIntent ? destinations[turn.answer.matchedIntent] : null; return <div key={`${turn.question}-${index}`} className="space-y-2"><div className="ml-8 rounded-2xl bg-[var(--accent)] px-3 py-2 text-sm text-white">{turn.question}</div><div className="mr-5 rounded-2xl border border-[var(--border)] p-3 text-sm"><p className="whitespace-pre-line leading-6">{turn.answer.insight}</p><AnswerRows rows={turn.answer.supportingData as unknown[]} onAsk={(q) => ask(undefined, q)} />{turn.answer.suggestedAction && <p className="mt-3 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-3)]"><strong className="text-[var(--text-2)]">Suggested next step: </strong>{turn.answer.suggestedAction}</p>}{target && <button className="btn-outline mt-3 text-xs" onClick={() => { setOpen(false); navigate(target.to); }}>{target.label} →</button>}<p className="mt-3 text-[11px] text-[var(--text-4)]">{turn.answer.synthesized ? 'Local Ollama explanation · ' : ''}Source: {turn.answer.dataSource || 'Avatar data'}</p></div></div>; })}{error && <p className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</p>}</div>
      <form className="border-t border-[var(--border)] p-4" onSubmit={ask}><label className="sr-only" htmlFor="ai-question">Ask about your business</label><textarea id="ai-question" rows={3} className="input w-full resize-none" value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); ask(); } }} placeholder="Ask about sales, collections, stock, dispatch, or a retailer… (Enter to ask, Shift+Enter for a new line)" /><div className="mt-2 flex justify-end"><button className="btn-primary" disabled={busy || !question.trim()}>{busy ? 'Checking your data…' : 'Ask AI'}</button></div></form>
    </aside></>;
}
