import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { FilterChips, InlineError, Skeleton, EmptyState } from '../ui';
import { ShopChatPanel } from '../../components/shopChat/ShopChatPanel';
import { chatRepo, type ChatConversation, type ChatMessage } from '../../data/repositories/chatRepo';
import { ChatImage } from '../../components/chat/ChatImage';

type Tab = 'shops' | 'team';
const when = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Date().toDateString() === d.toDateString() ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

function TeamChat() {
  const [list, setList] = useState<ChatConversation[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<ChatConversation | null>(null);
  const [msgs, setMsgs] = useState<ChatMessage[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const load = () => chatRepo.conversations().then((r) => { setList(r.rows); setError(''); }).catch((e) => setError(e.message || 'Could not load chats.'));
  const loadMsgs = (id: number) => chatRepo.messages(id).then((r) => setMsgs(r.rows)).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, []);
  useEffect(() => { if (open) void loadMsgs(open.id); else setMsgs(null); }, [open?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState !== 'visible') return; if (open) void loadMsgs(open.id); else void load(); }, 15_000);
    return () => window.clearInterval(t);
  }, [open?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs?.length]);
  async function send() {
    if (!open || !text.trim()) return;
    setBusy(true);
    try { await chatRepo.send(open.id, text.trim()); setText(''); await loadMsgs(open.id); }
    catch (e: any) { setError(e.message || 'Could not send.'); }
    finally { setBusy(false); }
  }
  if (error && !list) return <InlineError error={error} onRetry={() => void load()} />;
  if (!open) {
    if (list == null) return <Skeleton rows={4} />;
    if (!list.length) return <EmptyState title="No team chats yet" sub="The office starts team chats from the Chat page on the PC." />;
    return (
      <div className="overflow-hidden rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)]">
        {list.map((c) => (
          <button key={c.id} type="button" onClick={() => setOpen(c)} className="flex w-full items-start gap-3 border-b border-[var(--border)] px-4 py-3 text-left last:border-0 active:bg-[var(--surface-3)]">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent-text)]">{c.title.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2"><span className={`break-words text-[15px] ${c.unread ? 'font-bold' : 'font-semibold'}`}>{c.title}</span><span className="shrink-0 text-[11px] text-[var(--text-4)]">{when(c.lastAt)}</span></span>
              <span className="flex items-center justify-between gap-2"><span className="truncate text-[12.5px] text-[var(--text-3)]">{c.lastBody}</span>{c.unread > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[var(--accent)] px-1.5 text-[11px] font-bold text-white">{c.unread}</span>}</span>
            </span>
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="flex min-h-[calc(100vh-220px)] flex-col">
      <div className="flex items-center gap-3 pb-2"><button type="button" onClick={() => { setOpen(null); void load(); }} className="text-sm font-semibold text-[var(--accent-text)]">‹ Chats</button><b className="break-words text-[15px]">{open.title}</b></div>
      <div className="flex-1 space-y-2 pb-3">
        {msgs == null ? <Skeleton rows={3} /> : msgs.map((m) => (
          <div key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[82%] rounded-[18px] px-3.5 py-2 text-[14.5px] leading-snug ${m.mine ? 'rounded-br-[6px] bg-[var(--accent)] text-white' : 'rounded-bl-[6px] border border-[var(--border)] bg-[var(--surface)]'}`}>
              {!m.mine && open.kind === 'group' && <div className="mb-0.5 text-[11px] font-bold text-[var(--accent-text)]">{m.senderName}</div>}
              {m.attachment && m.attachment.mime.startsWith('image/') && <ChatImage url={m.attachment.url} name={m.attachment.name} className="mb-1 max-h-60 max-w-full rounded-xl" />}
              <div className="whitespace-pre-wrap break-words">{m.deleted ? <i className="opacity-70">deleted</i> : m.body}</div>
              <div className={`mt-0.5 text-right text-[10.5px] ${m.mine ? 'text-white/70' : 'text-[var(--text-4)]'}`}>{when(m.at)}</div>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {error && <div className="pb-2 text-[12px] text-[var(--bad)]">{error}</div>}
      <div className="sticky bottom-[calc(72px+env(safe-area-inset-bottom))] flex items-end gap-2 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-[var(--sh-2)]">
        <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Message" aria-label="Message" className="max-h-32 min-h-[40px] flex-1 resize-none bg-transparent px-3 py-2 text-[15px] outline-none" />
        <button type="button" onClick={() => void send()} disabled={busy || !text.trim()} className="h-10 rounded-full bg-[var(--accent)] px-4 text-[14px] font-bold text-white disabled:opacity-40">{busy ? '…' : 'Send'}</button>
      </div>
    </div>
  );
}

export default function Chat() {
  const { firm } = useApp();
  const [sp] = useSearchParams();
  const shop = sp.get('shop') || undefined;
  const { user } = useAuth();
  const teamOnly = user?.role === 'Dispatcher';
  const [tab, setTab] = useState<Tab>(teamOnly || sp.get('tab') === 'team' ? 'team' : 'shops');
  return (
    <div className="space-y-3 p-3">
      {teamOnly ? null : <FilterChips options={[{ key: 'shops', label: 'Shops' }, { key: 'team', label: 'Team' }]} value={tab} onChange={setTab} />}
      {tab === 'shops' && !teamOnly ? <ShopChatPanel phone firm={firm} openShop={shop} /> : <TeamChat />}
    </div>
  );
}
