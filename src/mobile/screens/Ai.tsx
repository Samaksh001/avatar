import React, { useRef, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { aiCommandCentreRepo } from '../../data/repositories/aiCommandCentreRepo';
import type { AiAnswer } from '../../types/aiCommandCentre';
import { MCard, BigButton, MInput, Skeleton, EmptyState, Pill, Tone, SectionTitle } from '../ui';
import { inr } from '../../utils/format';
import { blankIn, needsAName, selectBlank } from '../../lib/questionBlanks';
import { useRegisterRefresh } from '../usePullToRefresh';

export default function Ai() {
  const { firm } = useApp();
  const guided = useAsync(() => aiCommandCentreRepo.guidedQueries(), []);
  const status = useAsync(() => aiCommandCentreRepo.status(), []);
  const [q, setQ] = useState('');
  const [answer, setAnswer] = useState<AiAnswer | null>(null);
  const [asking, setAsking] = useState(false);
  const [hint, setHint] = useState('');
  const top = useRef<HTMLDivElement>(null);
  const box = () => top.current?.querySelector('input') || null;
  useRegisterRefresh(() => { guided.reload(); status.reload(); });

  function pick(g: { id: string; label: string }) {
    const blank = needsAName(g);
    if (!blank) { void ask(g.label); return; }
    setQ(blank.text); setHint(blank.hint); setAnswer(null);
    top.current?.scrollIntoView({ block: 'center' });
    setTimeout(() => selectBlank(box()), 0);
  }
  async function ask(question: string) {
    const blank = blankIn(question);
    if (blank) { setHint(blank); selectBlank(box()); return; }
    setHint(''); setQ(question); setAsking(true); setAnswer(null);
    try { setAnswer(await aiCommandCentreRepo.ask(firm, question)); }
    catch { setAnswer({ ok: false, matchedIntent: null, confidence: 'None', insight: 'Could not reach the AI engine.', supportingData: [], suggestedAction: null, dataSource: null }); }
    finally { setAsking(false); }
  }

  const confTone: Record<string, Tone> = { High: 'green', Medium: 'amber', Low: 'red', None: 'ink' };

  return (
    <div className="space-y-3">
      <div ref={top} className="flex items-center gap-2">
        <MInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about sales, retailers, dispatch…" onKeyDown={(e) => { if (e.key === 'Enter') ask(q); }} />
        <button onClick={() => ask(q)} disabled={!q.trim()} className="shrink-0 rounded-[var(--r-md)] bg-[var(--accent)] px-4 py-2.5 text-[14px] font-bold text-white disabled:opacity-40">Ask</button>
      </div>
      {hint && <div className="text-[13px] text-[var(--warn)]" role="status">{hint}</div>}
      {status.data && !status.data.available && <div className="text-center text-[12px] text-[var(--text-4)]">Local AI model offline — answers use the deterministic engine (numbers are always real).</div>}

      {asking && <Skeleton rows={3} />}

      {answer && (
        <MCard className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="text-[15px] font-semibold leading-snug">{answer.insight}</div>
            <Pill tone={confTone[answer.confidence]}>{answer.confidence}</Pill>
          </div>
          {answer.suggestedAction && <div className="mt-2 rounded-[var(--r-md)] bg-[var(--accent-soft-2)] p-2.5 text-[12.5px] text-brand-800">→ {answer.suggestedAction}</div>}
          {(answer.supportingData || []).length > 0 && (
            <div className="mt-3 overflow-hidden rounded-[var(--r-md)] border border-[var(--border)]">
              {answer.supportingData.slice(0, 8).map((row: any, i: number) => (
                <div key={i} className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2 text-[12.5px] last:border-0">
                  { }
                  {typeof row === 'string' ? <span className="pr-2">{row}</span> : <>
                  <span className="break-words pr-2">{row.name || row.label || row.retailer || row.product || row.salesman || Object.values(row)[0]}</span>
                  <span className="shrink-0 font-semibold">{typeof (row.value ?? row.amount ?? row.outstanding) === 'number' ? inr(row.value ?? row.amount ?? row.outstanding) : String(row.value ?? row.count ?? '')}</span>
                  </>}
                </div>
              ))}
            </div>
          )}
          {answer.dataSource && <div className="mt-2 text-[11.5px] text-[var(--text-4)]">Source: {answer.dataSource}</div>}
        </MCard>
      )}

      <div>
        <SectionTitle>Questions you can ask</SectionTitle>
        {guided.loading ? <Skeleton rows={4} /> : (guided.data?.queries || []).length === 0 ? <EmptyState title="No guided questions" /> : (
          <div className="space-y-2">
            {(guided.data?.queries || []).map((g) => (
              <button key={g.id} onClick={() => pick(g)} className="flex w-full items-center justify-between rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-3 text-left active:bg-[var(--surface-3)]">
                <span className="text-[13.5px] font-semibold">{g.label}</span>
                <span className="text-[12px] text-[var(--text-4)]">{g.category}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
