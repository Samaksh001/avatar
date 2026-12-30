import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AgentAction } from '../components/AgentChat';
import { api, SignedOut } from './api';
import { ProductStrip, useCatalog } from './kit';
import { TOOLS, ToolPanel } from './tools';
import type { SignedOutFn } from './shared';
import { Notice } from '../mobile/ui';
import { askWords, STARTERS } from './counter';
import { useLang } from './lang';
import { useElectrical, useHasOwnBrand } from '../app/company';

interface Msg { role: 'user' | 'assistant'; content: string; products?: string[]; actions?: (AgentAction & { state?: 'busy' | 'done' | 'failed' | 'dismissed' | 'sure'; note?: string })[]; error?: boolean }
const KEY = 'avatar.agent.r2';
const GROUPS: { title: string; items: string[] }[] = [
  { title: 'My account', items: ['Kitna baaki hai?', 'Mera last order kahan hai?', 'Is mahine kitne ka maal liya?', 'Kaunse items short aaye?'] },
  { title: 'Products and prices', items: ['15W panel light ka rate', 'Pichli baar wire kitne ka liya?', 'Naye Avatar products dikhao', 'Mere usual items order karo'] },
  { title: 'Electrical help', items: ['12x14 kamre ke liye kaunsa pankha?', 'Geyser ke liye kaunsa wire aur MCB?', 'LED light flicker kyu karti hai?', 'Dukaan ke liye kitni lights?'] },
];

// The same questions without the electrical goods, for a firm that sells something else.
const OTHER_GROUPS: typeof GROUPS = [GROUPS[0], { title: 'Products and prices', items: ['Naye products dikhao', 'Mere usual items order karo', 'Sabse zyada kya liya?'] }];

const READY = new Set([...GROUPS.flatMap((g) => g.items), ...STARTERS, 'Naye products dikhao']);

export function AskScreen({ onSignedOut }: { onSignedOut: SignedOutFn }) {
  const electrical = useElectrical(), ownBrand = useHasOwnBrand();
  const { t, line } = useLang();
  const { learn } = useCatalog();
  const [sp, setSp] = useSearchParams();
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { return []; } });
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [tool, setTool] = useState<(typeof TOOLS)[number]['id'] | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const askedFirst = useRef(false);

  useEffect(() => { try { sessionStorage.setItem(KEY, JSON.stringify(msgs.slice(-30))); } catch {  } end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs]);
  useEffect(() => {
    const q = sp.get('q');
    if (q && !askedFirst.current) { askedFirst.current = true; sp.delete('q'); setSp(sp, { replace: true }); void ask(q); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    const next: Msg[] = [...msgs, { role: 'user', content: q }];
    setMsgs(next); setText(''); setBusy(true); setTool(null);
    try {
      const r = await api.assistant(next.filter((m) => !m.error).map(({ role, content, products }) => ({ role, content, ...(products?.length ? { products } : {}) })));
      if (!r.ok) throw new Error(r.error || 'No answer');
      setMsgs([...next, { role: 'assistant', content: r.reply || '', products: r.products || [], actions: r.actions || [] }]);
    } catch (e: any) {
      if (e instanceof SignedOut) { onSignedOut(); return; }
      setMsgs([...next, { role: 'assistant', content: line(e?.message || 'Could not reach Avatar. Check the internet and try again.'), error: true }]);
    } finally { setBusy(false); }
  }
  async function act(mi: number, ai: number, dismiss = false, sure = false) {
    const setState = (state: 'busy' | 'done' | 'failed' | 'dismissed' | 'sure', note?: string) =>
      setMsgs((cur) => cur.map((m, i) => (i !== mi ? m : { ...m, actions: m.actions!.map((a, j) => (j !== ai ? a : { ...a, state, note })) })));
    if (dismiss) { setState('dismissed'); return; }
    const a = msgs[mi].actions![ai];
    setState('busy');
    try { const r = await api.assistantConfirm({ tool: a.tool, args: sure ? { ...a.args, confirm: true } : a.args, summary: a.summary }); setState(r.ok ? 'done' : r.needConfirm && !sure ? 'sure' : 'failed', r.ok ? undefined : r.error); }
    catch (e: any) { if (e instanceof SignedOut) onSignedOut(); else setState('failed', e?.message); }
  }

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-4 pb-4">
        {!msgs.length ? (
          <>
            <div className="pt-1">
              <div className="r-h text-[26px] leading-tight">{t('Ask Avatar')}</div>
              <p className="mt-1 text-[14px] text-[var(--text-3)]">{t(electrical ? 'Your account, prices, orders, and any electrical question. Hindi, English or Hinglish. It checks your real figures first.' : 'Your account, prices and orders. Hindi, English or Hinglish. It checks your real figures first.')}</p>
            </div>
            {(electrical ? GROUPS : OTHER_GROUPS).map((g) => (
              <div key={g.title}>
                <div className="r-eyebrow mb-2">{t(g.title)}</div>
                <div className="flex flex-wrap gap-2">
                  {g.items.map((s) => askWords(s, ownBrand)).map((s) => <button key={s} type="button" onClick={() => void ask(s)} className="r-press rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[13.5px] font-medium">{t(s)}</button>)}
                </div>
              </div>
            ))}
            {electrical && <div>
              <div className="r-eyebrow mb-2">{t('Measure it yourself')}</div>
              <div className="grid grid-cols-2 gap-2">
                {TOOLS.map((x) => (
                  <button key={x.id} type="button" onClick={() => setTool(tool === x.id ? null : x.id)} aria-expanded={tool === x.id}
                    className={`r-press rounded-[var(--r-lg)] border p-3 text-left ${tool === x.id ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)] bg-[var(--surface)]'}`}>
                    <div className="text-[22px] leading-none" aria-hidden>{x.icon}</div>
                    <div className="mt-2 text-[14px] font-bold">{t(x.title)}</div>
                    <div className="text-[11.5px] leading-snug text-[var(--text-3)]">{t(x.sub)}</div>
                  </button>
                ))}
              </div>
              {tool && <div className="mt-2"><ToolPanel id={tool} /></div>}
            </div>}
            {electrical && <Link to="/r/learn" className="r-card flex items-center justify-between p-4">
              <span><span className="block text-[14px] font-bold">{t('{n} ready answers', { n: learn?.answers.length || 506 })}</span><span className="block text-[12.5px] text-[var(--text-3)]">{t('Wiring, MCB, earthing, LED, fans, geysers. English and हिंदी')}</span></span>
              <span aria-hidden>→</span>
            </Link>}
          </>
        ) : (
          msgs.map((m, mi) => (
            <div key={mi} className={m.role === 'user' ? 'flex justify-end' : 'space-y-2'}>
              {m.role === 'user' ? (
                <div className="max-w-[85%] rounded-[20px] rounded-br-md bg-[var(--accent)] px-4 py-2.5 text-[15px] text-white">{READY.has(m.content) ? t(m.content) : m.content}</div>
              ) : (
                <>
                  <div className={`max-w-[92%] rounded-[20px] rounded-bl-md border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[15px] leading-relaxed ${m.error ? 'text-[var(--text-3)]' : ''}`}>
                    <div className="whitespace-pre-wrap break-words">{m.content.replace(/\*\*(.+?)\*\*/g, '$1')}</div>
                  </div>
                  {!!m.products?.length && <ChatProducts names={m.products} />}
                  {(m.actions || []).map((a, ai) => (
                    <div key={ai} className="rounded-[var(--r-lg)] border-2 border-[var(--accent-line)] bg-[var(--surface)] p-3.5">
                      <div className="text-[14px] font-semibold">{a.summary}</div>
                      {!a.state && (
                        <div className="mt-2.5 flex gap-2">
                          <button type="button" onClick={() => void act(mi, ai)} className="r-press h-11 flex-1 rounded-full bg-[var(--accent)] text-[14px] font-bold text-white">{t('Confirm')}</button>
                          <button type="button" onClick={() => void act(mi, ai, true)} className="h-11 px-4 text-[14px] font-semibold text-[var(--text-3)]">{t('Not now')}</button>
                        </div>
                      )}
                      {a.state === 'busy' && <div className="mt-2 text-[13px] text-[var(--text-3)]">{t('Sending…')}</div>}
                      {a.state === 'done' && <div className="mt-2 text-[13px] font-bold text-[var(--ok)]">{t('Done ✓')}</div>}
                      {a.state === 'sure' && <div className="mt-2 space-y-2">
                        <Notice tone="amber" role="alert">{line(a.note || '')}</Notice>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => void act(mi, ai, false, true)} className="min-h-11 rounded-full bg-[var(--accent)] px-4 text-[13px] font-bold text-white">{t('It is right, send it')}</button>
                          <button type="button" onClick={() => void act(mi, ai, true)} className="min-h-11 rounded-full border border-[var(--border)] px-4 text-[13px] font-semibold">{t('Not now')}</button>
                        </div>
                      </div>}
                      {a.state === 'failed' && <div className="mt-2 text-[13px] text-[var(--bad)]">{line(a.note || 'Could not do that.')}</div>}
                      {a.state === 'dismissed' && <div className="mt-2 text-[13px] text-[var(--text-4)]">{t('Not sent')}</div>}
                    </div>
                  ))}
                </>
              )}
            </div>
          ))
        )}
        {busy && <div className="r-typing inline-flex rounded-[20px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5" aria-label={t('Thinking')}><span /><span /><span /></div>}
        <div ref={end} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void ask(text); }}
        className="sticky bottom-0 z-40 -mx-3 flex flex-wrap items-end gap-2 border-t border-[var(--border)] bg-[var(--bg)] px-3 pb-1.5 pt-2">
        {msgs.length > 0 && <button type="button" onClick={() => setMsgs([])} disabled={busy} className="h-12 min-w-11 shrink-0 px-1.5 text-[13px] font-semibold text-[var(--text-2)]">{t('New')}</button>}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder={t('Ask anything…')}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(text); } }}
          className="max-h-32 min-h-[48px] flex-1 resize-none rounded-[24px] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[16px] outline-none focus:border-[var(--accent)]" />
        <button type="submit" disabled={busy || !text.trim()} aria-label={t('Send')} className="r-press grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-white disabled:opacity-40">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden><path d="M3.4 20.4 21 12 3.4 3.6l.1 6.5L15 12 3.5 13.9z" /></svg>
        </button>
        <p className="w-full text-center text-[12px] leading-snug text-[var(--text-3)]">{t('Avatar AI is still learning and can be wrong. Your bill has the final price.')}</p>
      </form>
    </div>
  );
}

function ChatProducts({ names }: { names: string[] }) {
  const { byName } = useCatalog();
  const items = names.map((n) => byName.get(n)).filter(Boolean) as NonNullable<ReturnType<typeof byName.get>>[];
  if (!items.length) return null;
  return <ProductStrip items={items} />;
}
