import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { aiOrderWriterRepo } from '../../data/repositories/aiOrderWriterRepo';
import type { AiChatParseResponse, AiChatBlock, AiChatItem, AiCandidate } from '../../types/aiOrderWriter';


const SAMPLE = `GREEN LIGHT LAKEVIEW
BAJAJ
40 PC CHARGING BULB
2 PC DX2 BLACK
2 PC MX4 STEAM IRON
2 PC HERCULO
1 PETI 15M MIX COLOUR
AVATAR
1 PETI 15M MIX COLOUR
100 angle holdar avatar sade wale
50 strip 120 led 3k
15w LED 10pc
50w LEd bulb 1peti`;

function confTone(c: string, priceMissing?: boolean) {
  if (c === 'High') return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300';
  if (c === 'Medium') return priceMissing
    ? 'bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300';
  if (c === 'Low') return 'bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300';
  return 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300';
}

function LineCard({ it }: { it: AiChatItem }) {
  const priceMissing = it.priceMissing && it.matchQuality === 'High';
  const label = it.confidence === 'High' ? 'High · auto-adds'
    : priceMissing ? 'Confident · needs a price'
    : it.confidence === 'Medium' ? 'Medium · confirm'
    : it.confidence === 'Low' ? 'Low · likely wrong'
    : 'No match';
  return (
    <div className="rounded-lg border border-[var(--border)] p-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`chip text-[11px] ${confTone(it.confidence, it.priceMissing)}`}>{label}</span>
        <span className="font-mono text-[var(--text-3)]">"{it.raw}"</span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-3)]">
        <span>qty <b className="text-[var(--text-2)]">{it.qty ?? '—'}</b>{it.unit ? ` ${it.unit}` : ''}</span>
        <span>item <b className="text-[var(--text-2)]">{it.itemText || '—'}</b></span>
        {it.prefix && <span>header <b className="text-[var(--text-2)]">{it.prefix}</b></span>}
        {it.brandHint && <span>brand <b className="text-[var(--text-2)]">{it.brandHint}</b></span>}
        {it.focNote && <span className="text-violet-600 dark:text-violet-300">{it.focNote}</span>}
      </div>
      {it.candidates.length > 0 ? (
        <div className="mt-1.5 space-y-0.5">
          {it.candidates.map((c: AiCandidate, i: number) => (
            <div key={i} className={`flex items-center justify-between gap-2 rounded px-1.5 py-0.5 ${i === 0 ? 'bg-[var(--surface-2)]' : ''}`}>
              <span className="truncate">
                {i === 0 && <span className="mr-1 text-[var(--text-4)]">▶</span>}{c.name}
                {c.brand && <span className="ml-1 text-[10px] text-[var(--text-4)]">{'{'}{c.brand}{'}'}</span>}
              </span>
              <span className="shrink-0 tabular-nums text-[var(--text-4)]">{Math.round(c.score * 100)}% · {c.method}</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-1 text-[11px] text-[var(--text-4)]">No candidate in the catalog scored high enough — likely not stocked, or needs an alias.</p>
      )}
    </div>
  );
}

function BlockCard({ b }: { b: AiChatBlock }) {
  return (
    <div className="card space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-2">
        <span className="text-sm font-semibold">{b.retailerNameGuess || '(no retailer header)'}</span>
        {b.retailerMatch ? (
          <span className="text-[11px] text-[var(--text-3)]">→ {b.retailerMatch.name} <span className="text-[var(--text-4)]">({b.retailerMatch.confidence}, {Math.round(b.retailerMatch.score * 100)}%)</span></span>
        ) : <span className="text-[11px] text-red-500">→ no retailer matched</span>}
      </div>
      <div className="space-y-1.5">{b.items.map((it, i) => <LineCard key={i} it={it} />)}</div>
      {b.notes.length > 0 && <div className="text-[11px] text-[var(--text-4)]">Notes skipped: {b.notes.join(' · ')}</div>}
    </div>
  );
}

export default function AiOrderDebugPage() {
  const { firm } = useApp();
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AiChatParseResponse | null>(null);

  const analyze = async () => {
    if (!text.trim()) return;
    setLoading(true); setError(null);
    try { setResult(await aiOrderWriterRepo.parseChat(firm, text)); }
    catch (e: any) { setError(e.message || 'Failed to analyze'); }
    finally { setLoading(false); }
  };

  const summary = useMemo(() => {
    const s = { High: 0, needsPrice: 0, Medium: 0, Low: 0, None: 0, total: 0 };
    for (const b of result?.blocks || []) for (const it of b.items) {
      s.total++;
      if (it.confidence === 'High') s.High++;
      else if (it.priceMissing && it.matchQuality === 'High') s.needsPrice++;
      else if (it.confidence === 'Medium') s.Medium++;
      else if (it.confidence === 'Low') s.Low++;
      else s.None++;
    }
    return s;
  }, [result]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">AI Order Debug Bench</h1>
        <p className="text-sm text-[var(--text-4)]">Paste a real (messy) WhatsApp order and see exactly how each line was understood and matched — the parsed quantity, the brand it locked onto, the confidence, and every candidate it scored. Use it to spot and fix wrong matches. The engine only ever proposes real catalog items; it never invents a product or a price.</p>
      </div>

      <div className="card space-y-2 p-4">
        <textarea className="input min-h-[160px] w-full font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste an order message…" />
        <div className="flex flex-wrap items-center gap-2">
          <button className="btn-primary text-sm" disabled={loading || !text.trim()} onClick={analyze}>{loading ? 'Analyzing…' : 'Analyze order'}</button>
          <button className="btn-ghost text-xs" onClick={() => { setText(''); setResult(null); }}>Clear</button>
          {!text && <button className="btn-ghost text-xs" onClick={() => setText(SAMPLE)}>Fill in an example</button>}
          <span className="text-[11px] text-[var(--text-4)]">Firm: {firm === '__combined__' ? 'All Firms' : firm}</span>
        </div>
        {error && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
      </div>

      {result && (
        <>
          <div className="card flex flex-wrap items-center gap-2 p-3 text-xs">
            <span className="font-semibold">{summary.total} lines:</span>
            <span className="chip bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">{summary.High} auto-add</span>
            <span className="chip bg-sky-100 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">{summary.needsPrice} confident · need price</span>
            <span className="chip bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">{summary.Medium} confirm</span>
            <span className="chip bg-orange-100 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300">{summary.Low} likely wrong</span>
            <span className="chip bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300">{summary.None} no match</span>
          </div>
          <div className="space-y-3">{result.blocks.map((b, i) => <BlockCard key={i} b={b} />)}</div>
        </>
      )}
    </div>
  );
}
