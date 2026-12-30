import React, { useEffect, useRef, useState } from 'react';

export interface AgentAction { tool: string; args: Record<string, unknown>; summary: string }
export interface AgentReply { ok: boolean; reply?: string; actions?: AgentAction[]; error?: string; provider?: string; model?: string; products?: string[] }
interface Msg { role: 'user' | 'assistant'; content: string; actions?: (AgentAction & { state?: 'busy' | 'done' | 'failed' | 'dismissed'; note?: string })[]; meta?: string; error?: boolean }

const PROVIDER_NAMES: Record<string, string> = { nvidia: 'NVIDIA', groq: 'Groq', cloudflare: 'Cloudflare', gemini: 'Gemini', openrouter: 'OpenRouter', ollama: 'office PC' };

export default function AgentChat({ send, confirm, suggestions = [], placeholder = 'Ask anything…', intro, storageKey, initialQuestion }: {
  send: (messages: { role: 'user' | 'assistant'; content: string }[]) => Promise<AgentReply>;
  confirm: (action: AgentAction) => Promise<{ ok: boolean; error?: string }>;
  suggestions?: string[];
  placeholder?: string;
  intro?: React.ReactNode;
  storageKey?: string;
  initialQuestion?: string;
}) {
  const [msgs, setMsgs] = useState<Msg[]>(() => {
    if (!storageKey) return [];
    try { return JSON.parse(sessionStorage.getItem(storageKey) || '[]'); } catch { return []; }
  });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (storageKey) { try { sessionStorage.setItem(storageKey, JSON.stringify(msgs.slice(-30))); } catch {  } }
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs, storageKey]);

  const askedFirst = useRef(false);
  useEffect(() => {
    if (initialQuestion && !askedFirst.current) { askedFirst.current = true; void ask(initialQuestion); }
  }, [initialQuestion]); // eslint-disable-line react-hooks/exhaustive-deps

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: q }];
    setMsgs(next); setText(''); setBusy(true);
    try {
      const r = await send(next.filter((m) => !m.error).map(({ role, content }) => ({ role, content })));
      if (!r.ok) throw new Error(r.error || 'No answer.');
      setMsgs([...next, { role: 'assistant', content: r.reply || '', actions: r.actions || [], meta: r.provider ? `Answered by ${PROVIDER_NAMES[r.provider] || r.provider}` : undefined }]);
    } catch (e: any) {
      setMsgs([...next, { role: 'assistant', content: e?.message || 'Could not reach the assistant. Check the internet and try again.', error: true }]);
    } finally { setBusy(false); }
  }

  async function act(mi: number, ai: number, dismiss = false) {
    const setState = (state: 'busy' | 'done' | 'failed' | 'dismissed', note?: string) =>
      setMsgs((cur) => cur.map((m, i) => (i !== mi ? m : { ...m, actions: m.actions!.map((a, j) => (j !== ai ? a : { ...a, state, note })) })));
    if (dismiss) { setState('dismissed'); return; }
    const action = msgs[mi].actions![ai];
    setState('busy');
    try {
      const r = await confirm({ tool: action.tool, args: action.args, summary: action.summary });
      setState(r.ok ? 'done' : 'failed', r.ok ? undefined : r.error);
    } catch (e: any) { setState('failed', e?.message); }
  }

  return (
    <div className="flex min-h-[60vh] flex-col">
      <div className="flex-1 space-y-3 pb-3">
        {!msgs.length && (
          <div className="space-y-3">
            {intro}
            {suggestions.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => ask(s)}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-left text-[13px] text-[var(--text-2)] active:bg-[var(--surface-3)]">{s}</button>
                ))}
              </div>
            )}
          </div>
        )}
        {msgs.map((m, mi) => (
          <div key={mi} className={m.role === 'user' ? 'flex justify-end' : 'flex justify-start'}>
            <div className={`max-w-[88%] rounded-[var(--r-lg)] px-3.5 py-2.5 text-[14px] leading-relaxed ${m.role === 'user' ? 'bg-[var(--accent)] text-white' : m.error ? 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text-3)]' : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'}`}>
              <div className="whitespace-pre-wrap break-words">{m.content}</div>
              {(m.actions || []).map((a, ai) => (
                <div key={ai} className="mt-2.5 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--bg)] p-2.5">
                  <div className="text-[13px] font-semibold">{a.summary}</div>
                  {!a.state && (
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => act(mi, ai)} className="rounded-[var(--r-md)] bg-[var(--accent)] px-3 py-1.5 text-[13px] font-bold text-white">Confirm</button>
                      <button type="button" onClick={() => act(mi, ai, true)} className="rounded-[var(--r-md)] px-3 py-1.5 text-[13px] font-semibold text-[var(--text-3)]">Not now</button>
                    </div>
                  )}
                  {a.state === 'busy' && <div className="mt-1.5 text-[12.5px] text-[var(--text-3)]">Sending…</div>}
                  {a.state === 'done' && <div className="mt-1.5 text-[12.5px] font-semibold text-[var(--green-text,#15803d)]">Done</div>}
                  {a.state === 'failed' && <div className="mt-1.5 text-[12.5px] text-[var(--red-text,#b91c1c)]">{a.note || 'Could not do that.'}</div>}
                  {a.state === 'dismissed' && <div className="mt-1.5 text-[12.5px] text-[var(--text-4)]">Not sent</div>}
                </div>
              ))}
              {m.meta && <div className="mt-1.5 text-[11px] text-[var(--text-4)]">{m.meta}</div>}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex justify-start">
            <div className="rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-[13px] text-[var(--text-3)]">Looking it up…</div>
          </div>
        )}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void ask(text); }}
        className="sticky bottom-0 flex items-end gap-2 border-t border-[var(--border)] bg-[var(--bg)] py-2">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder={placeholder}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(text); } }}
          className="max-h-32 min-h-[44px] flex-1 resize-none rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-[15px] outline-none focus:border-[var(--accent)]" />
        <button type="submit" disabled={busy || !text.trim()} className="h-[44px] shrink-0 rounded-[var(--r-md)] bg-[var(--accent)] px-4 text-[14px] font-bold text-white disabled:opacity-40">Ask</button>
        {msgs.length > 0 && <button type="button" onClick={() => setMsgs([])} disabled={busy} className="h-[44px] shrink-0 px-1 text-[12px] font-semibold text-[var(--text-3)]">New</button>}
      </form>
    </div>
  );
}
