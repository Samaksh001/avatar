import React, { useEffect, useMemo, useRef, useState } from 'react';
import { shopChatRepo, type ShopChatShop, type ShopThread, type ShopThreadDetail } from '../../data/repositories/shopChatRepo';

const when = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Date().toDateString() === d.toDateString()
    ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

export function ShopChatPanel({ firm, phone = false, openShop }: { firm?: string; phone?: boolean; openShop?: string }) {
  const [threads, setThreads] = useState<ShopThread[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [detail, setDetail] = useState<ShopThreadDetail | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [starting, setStarting] = useState(false);
  const [shops, setShops] = useState<ShopChatShop[] | null>(null);
  const end = useRef<HTMLDivElement>(null);

  const loadThreads = () => shopChatRepo.threads(firm).then((r) => { setThreads(r.rows); setError(''); }).catch((e) => setError(e.message || 'Could not load chats.'));
  const loadThread = (id: number) => shopChatRepo.thread(id).then((d) => { setDetail(d); setThreads((list) => (list || []).map((t) => (t.accountId === id ? { ...t, unread: 0 } : t))); }).catch((e) => setError(e.message || 'Could not open the chat.'));
  useEffect(() => { void loadThreads(); }, [firm]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState !== 'visible') return; void loadThreads(); if (open) void loadThread(open); }, 20_000);
    return () => window.clearInterval(t);
  }, [open, firm]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) void loadThread(open); else setDetail(null); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [detail?.rows.length]);
  useEffect(() => { if (starting && !shops) shopChatRepo.shops().then((r) => setShops(r.rows)).catch((e) => setError(e.message)); }, [starting, shops]);
  useEffect(() => {
    if (!openShop) return;
    const t = (threads || []).find((x) => x.shop === openShop);
    if (t) { setOpen(t.accountId); return; }
    shopChatRepo.shops().then((r) => { setShops(r.rows); const s = r.rows.find((x) => x.shop === openShop); if (s) setOpen(s.accountId); }).catch(() => {});
  }, [openShop, threads === null]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send() {
    const body = text.trim();
    if (!open || !body) return;
    setBusy(true);
    try { const d = await shopChatRepo.reply(open, body); setDetail(d); setText(''); void loadThreads(); }
    catch (e: any) { setError(e.message || 'Could not send.'); }
    finally { setBusy(false); }
  }

  const query = q.trim().toLowerCase();
  const listed = useMemo(() => (threads || []).filter((t) => !query || `${t.shop} ${t.salesman}`.toLowerCase().includes(query)), [threads, query]);
  const pickable = useMemo(() => (shops || []).filter((s) => !query || `${s.shop} ${s.town}`.toLowerCase().includes(query)).slice(0, 60), [shops, query]);
  const showList = !phone || !open;
  const showThread = !phone || !!open;

  return (
    <div className={phone ? '' : 'grid min-h-[560px] grid-cols-[320px_minmax(0,1fr)] overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]'}>
      {showList && (
        <div className={phone ? 'space-y-2' : 'flex flex-col border-r border-[var(--border)]'}>
          <div className={`flex items-center gap-2 ${phone ? '' : 'border-b border-[var(--border)] p-3'}`}>
            <input className="input min-w-0 flex-1 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={starting ? 'Find a shop with the app' : 'Find a chat'} />
            <button type="button" onClick={() => { setStarting((s) => !s); setQ(''); }} className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-text)]">{starting ? 'Chats' : '+ New'}</button>
          </div>
          {error && <div className="p-3 text-xs text-[var(--bad)]">{error}</div>}
          <div className={phone ? 'overflow-hidden rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)]' : 'flex-1 overflow-y-auto'}>
            {starting ? (
              shops == null ? <div className="p-4 text-sm text-[var(--text-4)]">Loading shops…</div>
                : pickable.length === 0 ? <div className="p-4 text-sm text-[var(--text-4)]">No shop with the app by that name.</div>
                : pickable.map((s) => (
                  <button key={s.accountId} type="button" onClick={() => { setOpen(s.accountId); setStarting(false); setQ(''); }} className="block w-full border-b border-[var(--border)] px-4 py-3 text-left last:border-0 hover:bg-[var(--surface-2)]">
                    <div className="break-words text-sm font-semibold text-[var(--text)]">{s.shop}</div>
                    <div className="break-words text-xs text-[var(--text-4)]">{[s.town, s.salesman, s.company].filter(Boolean).join(' · ')}</div>
                  </button>
                ))
            ) : threads == null ? <div className="p-4 text-sm text-[var(--text-4)]">Loading…</div>
              : listed.length === 0 ? <div className="p-6 text-center text-sm text-[var(--text-4)]">{query ? 'No chat by that name.' : 'No shop has written yet. Shops chat from the retailer app; "+ New" starts one.'}</div>
              : listed.map((t) => (
                <button key={t.accountId} type="button" onClick={() => setOpen(t.accountId)} className={`flex w-full items-start gap-3 border-b border-[var(--border)] px-4 py-3 text-left last:border-0 hover:bg-[var(--surface-2)] ${open === t.accountId ? 'bg-[var(--surface-2)]' : ''}`}>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent-text)]">{t.shop.replace(/^\s*\d+\s+/, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2"><span className={`break-words text-sm ${t.unread ? 'font-bold' : 'font-semibold'} text-[var(--text)]`}>{t.shop}</span><span className="shrink-0 text-[11px] text-[var(--text-4)]">{when(t.at)}</span></span>
                    <span className="flex items-center justify-between gap-2"><span className="truncate text-xs text-[var(--text-3)]">{t.lastSide === 'staff' ? 'You: ' : ''}{t.last}</span>{t.unread > 0 && <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[var(--accent)] px-1.5 text-[11px] font-bold text-white">{t.unread}</span>}</span>
                  </span>
                </button>
              ))}
          </div>
        </div>
      )}
      {showThread && (
        <div className={`flex min-h-0 flex-col ${phone ? 'min-h-[calc(100vh-220px)]' : ''}`}>
          {!detail ? <div className="grid flex-1 place-items-center p-8 text-sm text-[var(--text-4)]">{open ? 'Opening…' : 'Pick a chat'}</div> : (
            <>
              <div className={`flex items-center gap-3 ${phone ? 'pb-2' : 'border-b border-[var(--border)] px-4 py-3'}`}>
                {phone && <button type="button" onClick={() => setOpen(null)} className="text-sm font-semibold text-[var(--accent-text)]">‹ Chats</button>}
                <div className="min-w-0"><div className="break-words text-sm font-bold text-[var(--text)]">{detail.shop}</div><div className="break-words text-xs text-[var(--text-4)]">{[detail.company, detail.salesman].filter(Boolean).join(' · ')}</div></div>
              </div>
              <div className={`flex-1 space-y-2 overflow-y-auto ${phone ? 'pb-3' : 'max-h-[520px] p-4'}`}>
                {detail.rows.length === 0 && <div className="py-10 text-center text-sm text-[var(--text-4)]">No messages yet. Write the first one; the shop gets a notification.</div>}
                {detail.rows.map((m) => {
                  const ours = m.side === 'staff';
                  return (
                    <div key={m.id} className={`flex ${ours ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[80%] rounded-[18px] px-3.5 py-2 text-sm leading-snug ${ours ? 'rounded-br-[6px] bg-[var(--accent)] text-white' : 'rounded-bl-[6px] border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]'}`}>
                        <div className={`mb-0.5 text-[11px] font-bold ${ours ? 'text-white/80' : 'text-[var(--accent-text)]'}`}>{m.author}</div>
                        <div className="whitespace-pre-wrap break-words">{m.body}</div>
                        <div className={`mt-0.5 text-right text-[10.5px] ${ours ? 'text-white/70' : 'text-[var(--text-4)]'}`}>{when(m.at)}</div>
                      </div>
                    </div>
                  );
                })}
                <div ref={end} />
              </div>
              <div className={`flex items-end gap-2 ${phone ? 'sticky bottom-[calc(72px+env(safe-area-inset-bottom))] rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-[var(--sh-2)]' : 'border-t border-[var(--border)] p-3'}`}>
                <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (!phone && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
                  placeholder={`Message ${detail.shop}`} aria-label="Message" className="max-h-32 min-h-[40px] flex-1 resize-none rounded-xl bg-transparent px-3 py-2 text-sm outline-none" />
                <button type="button" onClick={() => void send()} disabled={busy || !text.trim()} className="h-10 rounded-full bg-[var(--accent)] px-4 text-sm font-bold text-white disabled:opacity-40">{busy ? '…' : 'Send'}</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
