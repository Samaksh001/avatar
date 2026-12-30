import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/useAuth';
import { chatRepo, ChatConversation, ChatMessage, ChatPerson } from '../../data/repositories/chatRepo';
import { PageHeader } from '../../components/filters/Filters';
import { ChatImage } from '../../components/chat/ChatImage';
import { ShopChatPanel } from '../../components/shopChat/ShopChatPanel';
import { PeoplePicker } from '../../components/people/PeoplePicker';
import { useApp } from '../../app/store';

const inr = (n: number | null | undefined) =>
  n == null ? '' : '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });

function timeLabel(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export default function ChatPage() {
  const { user } = useAuth();
  const [convos, setConvos] = useState<ChatConversation[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const loadConvos = async () => {
    try { const r = await chatRepo.conversations(); setConvos(r.rows); }
    catch {  }
  };
  const loadMessages = async (id: number) => {
    setLoadingMsgs(true);
    try { const r = await chatRepo.messages(id); setMessages(r.rows); }
    catch (e: any) { setMessages([]); }
    finally { setLoadingMsgs(false); }
  };

  useEffect(() => { loadConvos(); }, []);
  useEffect(() => {
    const look = () => { if (document.visibilityState !== 'visible') return; loadConvos(); if (activeId) loadMessages(activeId); };
    const t = setInterval(look, 6000);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);
  useEffect(() => { if (activeId) loadMessages(activeId); }, [activeId]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length]);

  const active = convos.find((c) => c.id === activeId) || null;
  const firm = useApp((s) => s.firm);
  const [params] = useSearchParams();
  const openShop = params.get('shop') || undefined;
  const [tab, setTab] = useState<'team' | 'shops'>(() => (params.get('tab') === 'shops' || openShop ? 'shops' : 'team'));

  return (
    <div className="space-y-4">
      <PageHeader title="Chat" subtitle="Message your team and answer the shops — send photos, and report collections to the accountant. Internal only; nothing here posts to Tally." />
      <div className="flex gap-2">
        <button className={`chip cursor-pointer ${tab === 'team' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)]'}`} onClick={() => setTab('team')}>Team</button>
        <button className={`chip cursor-pointer ${tab === 'shops' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)]'}`} onClick={() => setTab('shops')}>Shops (retailer app)</button>
      </div>

      {tab === 'shops' && <div className="card p-3"><ShopChatPanel firm={firm} openShop={openShop} /></div>}

      { }
      {tab === 'team' && <div className="card overflow-hidden p-0 h-[calc(100dvh-13rem)] min-h-[24rem] md:h-[72vh]">
        <div className="flex h-full">
          { }
          <div className={`${active ? 'hidden md:flex' : 'flex'} w-full shrink-0 flex-col border-r border-[var(--border)] md:w-72`}>
            <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-3)]">Chats</span>
              <button className="btn-primary text-xs" onClick={() => setNewChatOpen(true)}>New</button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {convos.length === 0 && <div className="p-4 text-sm text-[var(--text-4)]">No conversations yet. Tap New to start one.</div>}
              {convos.map((c) => (
                <button key={c.id} onClick={() => setActiveId(c.id)}
                  className={`flex w-full items-center gap-2 border-b border-[var(--border)] px-3 py-2.5 text-left hover:bg-[var(--surface-2)] ${c.id === activeId ? 'bg-[var(--accent-soft)]' : ''}`}>
                  <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-semibold ${c.kind === 'group' ? 'bg-[var(--accent)] text-white' : 'bg-[var(--surface-3)] text-[var(--text-2)]'}`}>
                    {c.kind === 'group' ? '#' : (c.title || '?').slice(0, 1).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="break-words text-sm font-medium">{c.title}</span>
                      <span className="shrink-0 text-[10px] text-[var(--text-4)]">{timeLabel(c.lastAt)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs text-[var(--text-3)]">{c.lastBody || 'No messages yet'}</span>
                      {c.unread > 0 && <span className="grid h-4 min-w-[16px] place-items-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold text-white">{c.unread}</span>}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          { }
          <div className={`${active ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
            {!active && <div className="grid flex-1 place-items-center text-sm text-[var(--text-4)]">Pick a conversation, or start a new one.</div>}
            {active && (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2 md:px-4">
                  <button className="btn-ghost shrink-0 px-2 py-1 text-sm md:hidden" onClick={() => setActiveId(null)} aria-label="Back to chats">‹ Chats</button>
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-sm font-semibold">{active.title}</div>
                    <div className="break-words text-xs text-[var(--text-4)]">
                      {active.kind === 'group' ? `${active.members.length} members · ${active.members.map((m) => m.name).join(', ')}` : active.members.find((m) => m.id !== user?.id)?.role}
                    </div>
                  </div>
                  {active.canDelete && (
                    <button
                      className="btn-ghost shrink-0 px-2 py-1 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                      onClick={async () => {
                        if (!confirm(`Delete "${active.title}"? This removes it for everyone and can't be undone.`)) return;
                        try { await chatRepo.deleteGroup(active.id); setActiveId(null); loadConvos(); }
                        catch (e: any) { alert(e.message || 'Could not delete group'); }
                      }}
                    >
                      Delete group
                    </button>
                  )}
                </div>

                <div className="flex-1 space-y-2 overflow-y-auto bg-[var(--surface-2)] px-2 py-3 md:px-4">
                  {loadingMsgs && messages.length === 0 && <div className="text-center text-xs text-[var(--text-4)]">Loading…</div>}
                  {messages.map((m) => <MessageBubble key={m.id} m={m} isGroup={active.kind === 'group'} onSettle={() => loadMessages(active.id)} canSettle={user?.role === 'Accountant' || user?.role === 'Admin'} />)}
                  <div ref={endRef} />
                </div>

                <Composer conversationId={active.id} onSent={() => { loadMessages(active.id); loadConvos(); }} onOpenPayment={() => setPayOpen(true)} />
              </>
            )}
          </div>
        </div>
      </div>}

      {newChatOpen && <NewChatModal onClose={() => setNewChatOpen(false)} onOpened={(id) => { setNewChatOpen(false); loadConvos(); setActiveId(id); }} />}
      {payOpen && active && <PaymentModal conversationId={active.id} onClose={() => setPayOpen(false)} onSent={() => { setPayOpen(false); loadMessages(active.id); loadConvos(); }} />}
    </div>
  );
}

function MessageBubble({ m, isGroup, onSettle, canSettle }: { m: ChatMessage; isGroup: boolean; onSettle: () => void; canSettle: boolean }) {
  if (m.kind === 'system') {
    return <div className="text-center text-[11px] text-[var(--text-4)]">{m.body}</div>;
  }
  const mine = m.mine;
  return (
    <div className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
      <div className={`min-w-[5rem] max-w-[85%] rounded-lg px-3 py-2 text-sm md:max-w-[78%] ${mine ? 'bg-[var(--accent)] text-white' : 'bg-[var(--surface)] border border-[var(--border)]'}`}>
        {isGroup && !mine && <div className="mb-0.5 text-[11px] font-semibold text-[var(--accent-text)]">{m.senderName}</div>}
        {m.attachment && <ChatImage url={m.attachment.url} name={m.attachment.name} className="mb-1 max-h-56 max-w-full rounded" />}
        {m.payment && <PaymentCard m={m} onSettle={onSettle} canSettle={canSettle} mine={mine} />}
        {m.body && <div className="whitespace-pre-wrap break-words">{m.body}</div>}
        <div className={`mt-0.5 text-right text-[10px] ${mine ? 'text-white/70' : 'text-[var(--text-4)]'}`}>{timeLabel(m.at)}</div>
      </div>
    </div>
  );
}

function PaymentCard({ m, onSettle, canSettle, mine }: { m: ChatMessage; onSettle: () => void; canSettle: boolean; mine: boolean }) {
  const p = m.payment!;
  const [busy, setBusy] = useState(false);
  const settle = async (status: string) => {
    setBusy(true);
    try { await chatRepo.settlePayment(p.messageId, status); onSettle(); }
    finally { setBusy(false); }
  };
  const badge = { reported: 'bg-amber-500', acknowledged: 'bg-blue-500', recorded: 'bg-emerald-500', disputed: 'bg-red-500' }[p.status] || 'bg-[var(--text-4)]';
  return (
    <div className={`mb-1 rounded-md border p-2 text-xs ${mine ? 'border-white/30 bg-white/10' : 'border-[var(--border)] bg-[var(--surface-2)]'}`}>
      <div className="flex items-center justify-between">
        <span className="font-semibold">💰 Collection reported</span>
        <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold text-white ${badge}`}>{p.status}</span>
      </div>
      <div className="mt-1 space-y-0.5">
        {p.amount != null && <div><b>{inr(p.amount)}</b>{p.mode ? ` · ${p.mode}` : ''}</div>}
        {p.retailer && <div>From: {p.retailer}</div>}
        {p.reference && <div>Ref: {p.reference}</div>}
        {p.collectedOn && <div>On: {p.collectedOn}</div>}
        {p.statusNote && <div className="italic opacity-80">“{p.statusNote}”</div>}
      </div>
      {canSettle && p.status !== 'recorded' && (
        <div className="mt-1.5 flex gap-1">
          {p.status === 'reported' && <button disabled={busy} className={`rounded px-1.5 py-0.5 text-[10px] ${mine ? 'bg-white/20' : 'border border-[var(--border)]'}`} onClick={() => settle('acknowledged')}>Acknowledge</button>}
          <button disabled={busy} className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-semibold text-white" onClick={() => settle('recorded')}>Mark recorded in Tally</button>
          <button disabled={busy} className={`rounded px-1.5 py-0.5 text-[10px] ${mine ? 'bg-white/20' : 'border border-[var(--border)]'}`} onClick={() => settle('disputed')}>Dispute</button>
        </div>
      )}
    </div>
  );
}

function Composer({ conversationId, onSent, onOpenPayment }: { conversationId: number; onSent: () => void; onOpenPayment: () => void }) {
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const send = async () => {
    if (!text.trim() && !photo) return;
    setBusy(true);
    try { await chatRepo.send(conversationId, text.trim(), photo); setText(''); setPhoto(null); if (fileRef.current) fileRef.current.value = ''; onSent(); }
    catch (e: any) { alert(e.message || 'Could not send'); }
    finally { setBusy(false); }
  };

  return (
    <div className="border-t border-[var(--border)] p-2">
      {photo && <div className="mb-1 flex items-center gap-2 text-xs text-[var(--text-3)]"><span>📎 {photo.name}</span><button className="text-red-500" onClick={() => { setPhoto(null); if (fileRef.current) fileRef.current.value = ''; }}>remove</button></div>}
      <div className="flex items-end gap-1 md:gap-2">
        <button className="btn-ghost shrink-0 px-1.5 py-2 text-lg md:px-2" title="Report a collection to the accountant" aria-label="Report a collection" onClick={onOpenPayment}>💰</button>
        <label className="btn-ghost shrink-0 cursor-pointer px-1.5 py-2 text-lg md:px-2" title="Send a photo" aria-label="Send a photo">
          📷
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
        </label>
        <textarea className="input max-h-28 min-h-[40px] min-w-0 flex-1 resize-none py-2" placeholder="Type a message…" value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <button className="btn-primary shrink-0" disabled={busy || (!text.trim() && !photo)} onClick={send}>{busy ? '…' : 'Send'}</button>
      </div>
    </div>
  );
}

function NewChatModal({ onClose, onOpened }: { onClose: () => void; onOpened: (id: number) => void }) {
  const [people, setPeople] = useState<ChatPerson[]>([]);
  const [mode, setMode] = useState<'direct' | 'group'>('direct');
  const [selected, setSelected] = useState<number[]>([]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { chatRepo.people().then((r) => setPeople(r.rows)).catch(() => setPeople([])); }, []);

  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const go = async () => {
    setBusy(true);
    try {
      if (mode === 'direct') {
        if (selected.length !== 1) { alert('Pick one person'); return; }
        const r = await chatRepo.openDirect(selected[0]); onOpened(r.conversation.id);
      } else {
        if (!title.trim()) { alert('Name the group'); return; }
        const r = await chatRepo.createGroup(title.trim(), selected); onOpened(r.conversation.id);
      }
    } catch (e: any) { alert(e.message || 'Failed'); }
    finally { setBusy(false); }
  };

  return (
    <Modal title="New conversation" onClose={onClose}>
      <div className="mb-2 flex gap-2">
        <button className={`chip ${mode === 'direct' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)]'}`} onClick={() => setMode('direct')}>Direct</button>
        <button className={`chip ${mode === 'group' ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)]'}`} onClick={() => setMode('group')}>Group</button>
      </div>
      {mode === 'group' && <input className="input mb-2 w-full" placeholder="Group name (e.g. Bagru route)" value={title} onChange={(e) => setTitle(e.target.value)} />}
      { }
      {mode === 'direct'
        ? <PeoplePicker people={people.map((p) => ({ id: p.id, name: p.name, role: p.role, hint: p.hint || p.role, lookAlike: p.lookAlike }))} value={selected[0] ?? null} onChange={(id) => setSelected(id == null ? [] : [id])} placeholder="Search a name, role or route" emptyText="No other users to message." />
        : <PeoplePicker multiple people={people.map((p) => ({ id: p.id, name: p.name, role: p.role, hint: p.hint || p.role, lookAlike: p.lookAlike }))} values={selected} onChange={(id) => { if (id != null) toggle(id); }} placeholder="Search a name, role or route" emptyText="No other users to message." />}
      <div className="mt-3 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={go}>{busy ? '…' : mode === 'direct' ? 'Message' : 'Create group'}</button>
      </div>
    </Modal>
  );
}

function PaymentModal({ conversationId, onClose, onSent }: { conversationId: number; onClose: () => void; onSent: () => void }) {
  const [body, setBody] = useState('');
  const [retailer, setRetailer] = useState('');
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('Cash');
  const [reference, setReference] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true); setNote(null);
    try {
      const r = await chatRepo.reportPayment(conversationId, {
        body: body.trim(), retailer: retailer.trim() || undefined,
        amount: amount.trim() || undefined, mode, reference: reference.trim() || undefined,
      }, photo);
      if (retailer.trim() && !r.retailerResolved) {
        setNote(`Sent. Note: “${r.retailerText}” didn’t match a Tally ledger, so it was kept as free text for the accountant to confirm.`);
        setTimeout(onSent, 1400);
      } else { onSent(); }
    } catch (e: any) { alert(e.message || 'Could not send'); }
    finally { setBusy(false); }
  };

  return (
    <Modal title="Report a collection" onClose={onClose}>
      <p className="mb-2 text-xs text-[var(--text-3)]">Tell the accountant what you collected. Everything is optional — a quick note or a photo is enough. This does <b>not</b> post to Tally; the accountant records it.</p>
      <div className="grid grid-cols-2 gap-2">
        <label className="col-span-2 text-xs">Note<textarea className="input mt-1 w-full" rows={2} placeholder="e.g. 5000 cash from City Electric" value={body} onChange={(e) => setBody(e.target.value)} /></label>
        <label className="text-xs">Retailer<input className="input mt-1 w-full" placeholder="shop name (optional)" value={retailer} onChange={(e) => setRetailer(e.target.value)} /></label>
        <label className="text-xs">Amount ₹<input className="input mt-1 w-full" type="number" inputMode="decimal" placeholder="optional" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label className="text-xs">Mode
          <select className="input mt-1 w-full" value={mode} onChange={(e) => setMode(e.target.value)}>
            {['Cash', 'UPI', 'Cheque', 'Bank Transfer', 'Other'].map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <label className="text-xs">Reference<input className="input mt-1 w-full" placeholder="cheque/UPI no (optional)" value={reference} onChange={(e) => setReference(e.target.value)} /></label>
        <label className="col-span-2 text-xs">Photo of the payment (optional)<input className="mt-1 block w-full text-xs" type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] || null)} /></label>
      </div>
      {note && <div className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">{note}</div>}
      <div className="mt-3 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={busy} onClick={submit}>{busy ? '…' : 'Send report'}</button>
      </div>
    </Modal>
  );
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div className="card w-full max-w-md p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold">{title}</h3>
          <button className="text-[var(--text-4)] hover:text-[var(--text-2)]" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}
