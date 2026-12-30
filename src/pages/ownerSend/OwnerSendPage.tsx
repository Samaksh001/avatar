import React, { useEffect, useMemo, useState } from 'react';
import '../priceBook/priceBook.css';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { Btn, Dialog, Empty, Pill, Seg, Spinner, Toasts, toast } from '../priceBook/ui';
import SmsTab from './SmsTab';

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/owner-send${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(method === 'POST' ? { 'Content-Type': 'application/json', ...cloudCsrfHeader() } : {}) }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || (json as { error?: string }).error) throw new Error((json as { error?: string }).error || `The server said ${res.status}.`);
  return json as T;
}
const get = <T,>(p: string) => call<T>('GET', p);
const post = <T,>(p: string, b?: unknown) => call<T>('POST', p, b);

interface Template { name: string; language: string; category: string; status: string; body: string; vars: number }
interface Rates { marketing: number; utility: number; authentication: number; service: number; freeServicePerMonth: number; gstPct: number; asOf: string }
interface Replies { month: string; sent: number; free: number; freeLeft: number; billable: number; net: number; gst: number; cost: number; perMessage: number; gstPct: number }
interface Setup { templates: Template[]; fields: { key: string; label: string }[]; rates: Rates; sentThisMonth: number; replies?: Replies }
interface Row { firm: string; ledger: string; phone: string; text: string; status: string; reason?: string; facts: { salesman: string; grade: string; place: string; sales: number; outstanding: number; overdue: number; maxOverdueDays: number; lastBill: string } }
interface Estimate { count: number; category: string; perMessage: number; net: number; gst: number; total: number; ratesAsOf: string }
interface Preview { template: Template | null; ready: number; skipped: number; reasons: Record<string, number>; estimate: Estimate; rows: Row[]; problems: string[] }
interface Campaign { id: number; title: string; status: string; source: string; created_by: string; template_name: string; template_language: string; template_category: string; fills: Record<string, Fill>; filters: Filters; note: string | null; scheduled_at: string | null; sent_at: string | null; created_at: string; recipients: number; delivered: number; estimate: Estimate | null }
type Fill = { field?: string; text?: string };
interface Filters { from?: string; to?: string; minSales?: string; maxSales?: string; towns?: string; salesmen?: string[]; grades?: string[]; minOutstanding?: string; minOverdue?: string; minOverdueDays?: string; bought?: { text?: string; mode?: 'bought' | 'not' }; inactiveDays?: string; lastBillAfter?: string; search?: string; only?: { firm: string; ledger: string }[] }

const isTestTemplate = (t: { name: string }) => /test|hello_world|sample/i.test(t.name);
interface Person { firm: string; ledger: string; place: string; salesman: string; phone: boolean; lastBill: string }
type Way = 'group' | 'shops' | 'towns' | 'salesmen';
const rs = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const rs2 = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const show = (y: string) => (y && y.length === 8 ? new Date(`${y.slice(0, 4)}-${y.slice(4, 6)}-${y.slice(6, 8)}`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }) : '—');
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

export default function OwnerSendPage() {
  const [tab, setTab] = useState<'new' | 'drafts' | 'sent' | 'sms' | 'settings'>('new');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [editing, setEditing] = useState<Campaign | null>(null);
  const [counts, setCounts] = useState({ drafts: 0 });
  const load = () => get<Setup>('/setup').then(setSetup).catch((e) => toast((e as Error).message, 'bad'));
  useEffect(() => { void load(); get<{ rows: Campaign[] }>('/campaigns').then((r) => setCounts({ drafts: r.rows.filter((c) => c.status === 'draft' || c.status === 'scheduled').length })).catch(() => {}); }, [tab]);
  return (
    <div className="pb" style={{ display: 'grid', gap: 16 }}>
      <Toasts />
      <header className="pb-hero">
        <div className="pb-eyebrow">Only you</div>
        <h1>Send on WhatsApp and SMS</h1>
        <p className="pb-hero-sub">Pick retailers, pick an approved template, see every message and what it costs. Nothing goes until you press send -- drafts from the office and staff wait here for you.</p>
        <nav className="pb-tabs">
          {([['new', 'New message'], ['drafts', 'Drafts and scheduled'], ['sent', 'Sent'], ['sms', 'SMS from my phone'], ['settings', 'Rates and opt-outs']] as const).map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setOpen(null); }}>{l}{k === 'drafts' && counts.drafts > 0 && <span className="pb-count">{counts.drafts}</span>}</button>
          ))}
        </nav>
      </header>
      {!setup ? <Spinner /> : (
        <>
          {setup.replies && <RepliesMeter r={setup.replies} />}
          {tab === 'new' && <Composer setup={setup} draft={editing} onSaved={(id) => { setEditing(null); setTab('drafts'); setOpen(id); }} />}
          {(tab === 'drafts' || tab === 'sent') && (open
            ? <CampaignView id={open} setup={setup} onBack={() => setOpen(null)} onEdit={(c) => { setEditing(c); setTab('new'); }} />
            : <CampaignList kind={tab} onOpen={setOpen} />)}
          {tab === 'sms' && <SmsTab />}
          {tab === 'settings' && <SettingsTab setup={setup} reload={load} />}
        </>
      )}
    </div>
  );
}

function RepliesMeter({ r }: { r: Replies }) {
  const pct = r.free ? Math.min(100, (r.sent / r.free) * 100) : 100;
  const over = r.billable > 0;
  const month = new Date(`${r.month}-01`).toLocaleDateString('en-IN', { month: 'long' });
  return (
    <section className="pb-card" style={{ display: 'grid', gap: 10, borderColor: over ? 'var(--bad, #b42318)' : undefined }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'baseline', justifyContent: 'space-between' }}>
        <div>
          <div className="pb-eyebrow">Replies on WhatsApp · {month}</div>
          <div style={{ fontSize: 'var(--t-h2, 22px)', fontWeight: 700 }}>
            {r.sent.toLocaleString('en-IN')} replies
            <span style={{ fontWeight: 400, color: 'var(--text-3)', fontSize: 'var(--t-small)' }}> by the bot and staff</span>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
          <div className="pb-fact"><b>{r.freeLeft.toLocaleString('en-IN')}</b><span>of {r.free.toLocaleString('en-IN')} free left</span></div>
          <div className="pb-fact"><b>{r.billable.toLocaleString('en-IN')}</b><span>paid replies</span></div>
          <div className="pb-fact"><b style={{ color: over ? 'var(--bad, #b42318)' : undefined }}>{rs2(r.cost)}</b><span>cost so far · {rs2(r.perMessage)} + {r.gstPct}% GST each</span></div>
        </div>
      </div>
      <div style={{ height: 8, borderRadius: 4, background: 'var(--surface-2, #eee)', overflow: 'hidden' }} aria-label={`${Math.round(pct)}% of the free replies used`}>
        <div style={{ width: `${pct}%`, height: '100%', background: over ? 'var(--bad, #b42318)' : pct > 80 ? 'var(--warn, #b54708)' : 'var(--accent)' }} />
      </div>
      <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>
        Replies keep going whatever the count. {over ? 'The free ones are used up: ' : 'When the free ones run out, '}a high-priority notice goes to your phone app, then again every 500 replies with the cost so far.
      </div>
    </section>
  );
}


function Composer({ setup, draft, onSaved }: { setup: Setup; draft: Campaign | null; onSaved: (id: number) => void }) {
  const now = new Date();
  const [filters, setFilters] = useState<Filters>(() => draft?.filters || { from: isoDay(new Date(now.getFullYear(), now.getMonth() - 2, 1)), to: isoDay(now), grades: [], salesmen: [] });
  const approved = setup.templates.filter((t) => t.status === 'approved');
  const firstReal = approved.find((t) => !isTestTemplate(t));
  const [tplKey, setTplKey] = useState(() => (draft ? `${draft.template_name}|${draft.template_language}` : firstReal ? `${firstReal.name}|${firstReal.language}` : ''));
  const tpl = setup.templates.find((t) => `${t.name}|${t.language}` === tplKey) || null;
  const [fills, setFills] = useState<Record<string, Fill>>(draft?.fills || {});
  const [title, setTitle] = useState(draft?.title || '');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'ready' | 'skipped'>('ready');
  const [confirm, setConfirm] = useState<'send' | 'schedule' | null>(null);
  const [moreFilters, setMoreFilters] = useState(false);
  const [showList, setShowList] = useState(false);
  const [openRow, setOpenRow] = useState<string | null>(null);
  const [showTest, setShowTest] = useState(false);
  const set = (p: Partial<Filters>) => setFilters((f) => ({ ...f, ...p }));
  const payload = { filters, only: filters.only?.length ? filters.only : undefined, templateName: tpl?.name, language: tpl?.language, fills, title: title.trim() || undefined, id: draft?.id };

  useEffect(() => {
    const t = setTimeout(() => { setBusy(true); post<Preview>('/preview', payload).then(setPreview).catch((e) => toast((e as Error).message, 'bad')).finally(() => setBusy(false)); }, 450);
    return () => clearTimeout(t);
  }, [JSON.stringify(filters), tplKey, JSON.stringify(fills)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!tpl || draft) return;
    const guess: Record<string, Fill> = {};
    for (let i = 1; i <= tpl.vars; i++) guess[i] = fills[i] || (i === 1 ? { field: 'ledger' } : {});
    setFills(guess);
  }, [tplKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (then?: 'send' | 'schedule', at?: string) => {
    setBusy(true);
    try {
      const r = await post<{ id: number; ready: number }>('/drafts', payload);
      if (then === 'send') { const s = await post<{ sent: number; simulated: number; failed: number }>(`/campaigns/${r.id}/send`); toast(`Sent ${s.sent}${s.simulated ? `, ${s.simulated} simulated (no WhatsApp key here)` : ''}${s.failed ? `, ${s.failed} failed` : ''}.`, s.failed ? 'bad' : 'ok'); }
      else if (then === 'schedule' && at) { await post(`/campaigns/${r.id}/schedule`, { at }); toast(`Scheduled for ${when(new Date(at).toISOString())}.`); }
      else toast('Saved as a draft. Nothing was sent.');
      onSaved(r.id);
    } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(false); setConfirm(null); }
  };

  const salesmen = useMemo(() => [...new Set((preview?.rows || []).map((r) => r.facts.salesman).filter(Boolean))].sort(), [preview]);
  const [allSalesmen, setAllSalesmen] = useState<string[]>([]);
  useEffect(() => { if (salesmen.length > allSalesmen.length && !(filters.salesmen?.length)) setAllSalesmen(salesmen); }, [salesmen]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = (preview?.rows || []).filter((r) => (view === 'ready' ? r.status === 'ready' : r.status !== 'ready'));
  const est = preview?.estimate;
  const canSend = !!preview && !preview.problems.length && preview.ready > 0;
  const lbl = (t: string) => <div className="pb-label" style={{ marginBottom: 4 }}>{t}</div>;

  const isTest = isTestTemplate;
  const choices = setup.templates.filter((t) => showTest || !isTest(t) || `${t.name}|${t.language}` === tplKey);
  const back = (days: number) => isoDay(new Date(Date.now() - days * 86_400_000));
  const QUICK: { key: string; label: string; sub: string; f: Filters }[] = [
    { key: 'recent', label: 'Bought in the last 3 months', sub: 'every shop with a bill since ' + show(back(90).replace(/-/g, '')), f: { from: back(90), to: isoDay(now), grades: [], salesmen: [], lastBillAfter: back(90) } },
    { key: 'owe', label: 'Owe you money', sub: 'shops with a bill past its due date', f: { from: back(365), to: isoDay(now), grades: [], salesmen: [], minOverdue: '1' } },
    { key: 'quiet', label: 'Stopped buying', sub: 'no bill for 60 days or more', f: { from: back(365), to: isoDay(now), grades: [], salesmen: [], inactiveDays: '60' } },
    { key: 'best', label: 'Your biggest buyers', sub: 'the shops that buy the most from you', f: { from: back(365), to: isoDay(now), grades: ['A', 'B'], salesmen: [] } },
    { key: 'all', label: 'Every shop', sub: 'anyone with a bill in the last 2 years', f: { from: back(730), to: isoDay(now), grades: [], salesmen: [], lastBillAfter: back(730) } },
  ];
  const [people, setPeople] = useState<Person[] | null>(null);
  useEffect(() => { get<{ rows: Person[] }>('/people').then((r) => setPeople(r.rows)).catch(() => setPeople([])); }, []);
  const [way, setWay] = useState<Way>(() => (draft?.filters?.only?.length ? 'shops' : draft?.filters?.towns ? 'towns' : draft?.filters?.salesmen?.length ? 'salesmen' : 'group'));
  const everyone = (): Filters => ({ from: back(730), to: isoDay(now), grades: [], salesmen: [] });
  const pickWay = (w: Way) => { setWay(w); setFilters(w === 'group' ? QUICK[0].f : { ...everyone(), ...(w === 'shops' ? { only: [] } : {}) }); };
  const quickOn = QUICK.find((q) => JSON.stringify(q.f) === JSON.stringify({ ...filters, only: undefined }))?.key;
  const filterWords = [
    filters.grades?.length ? `grade ${filters.grades.map((g) => (g === 'NONE' ? 'none' : g)).join('/')}` : '',
    way !== 'towns' ? filters.towns || '' : '', way !== 'salesmen' && filters.salesmen?.length ? `${filters.salesmen.length} salesm${filters.salesmen.length === 1 ? 'an' : 'en'}` : '',
    filters.minSales || filters.maxSales ? `sales ${filters.minSales || 0}–${filters.maxSales || 'any'}` : '',
    filters.minOverdue || filters.minOutstanding ? 'owes money' : '', filters.inactiveDays ? `no bill ${filters.inactiveDays}+ days` : '',
    filters.bought?.text ? `${filters.bought.mode === 'not' ? 'did not buy' : 'bought'} "${filters.bought.text}"` : '', filters.search ? `name has "${filters.search}"` : '',
  ].filter(Boolean);
  const firstReady = preview?.rows.find((x) => x.status === 'ready') || null;
  const step = (n: number, t: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span className="pb-num" style={{ width: 26, height: 26, borderRadius: 13, display: 'grid', placeItems: 'center', background: 'var(--accent)', color: 'var(--on-accent)', fontWeight: 700, fontSize: 13 }}>{n}</span>
      <span style={{ fontFamily: 'var(--f-display)', fontWeight: 700, fontSize: 17 }}>{t}</span>
    </div>
  );

  return (
    <div style={{ display: 'grid', gap: 14, maxWidth: 1080 }}>
      <section className="pb-card" style={{ padding: 16, display: 'grid', gap: 12 }}>
        {step(1, 'Who gets it')}
        <Seg value={way} onChange={pickWay} options={[{ key: 'group', label: 'A group' }, { key: 'shops', label: 'Pick shops' }, { key: 'towns', label: 'Towns' }, { key: 'salesmen', label: 'A salesman\'s shops' }]} />
        {way === 'group' && (
          <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
            {QUICK.map((q) => (
              <button key={q.key} type="button" onClick={() => setFilters(q.f)} className="pb-card"
                style={{ padding: '10px 12px', textAlign: 'left', borderColor: quickOn === q.key ? 'var(--accent)' : undefined, boxShadow: quickOn === q.key ? '0 0 0 2px var(--accent)' : undefined }}>
                <div style={{ fontWeight: 700 }}>{q.label}</div>
                <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{q.sub}</div>
              </button>
            ))}
          </div>
        )}
        {way === 'shops' && <PickShops people={people} picked={filters.only || []} onChange={(only) => set({ only })} />}
        {way === 'towns' && <PickMany people={people} what="town" keyOf={(p) => p.place} chosen={(filters.towns || '').split(',').map((t) => t.trim()).filter(Boolean)} onChange={(v) => set({ towns: v.join(', ') })} />}
        {way === 'salesmen' && <PickMany people={people} what="salesman" keyOf={(p) => p.salesman} chosen={filters.salesmen || []} onChange={(v) => set({ salesmen: v })} />}
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 'var(--t-sm)' }}>
          {filterWords.length ? <span className="dim">Also: {filterWords.join(' · ')}</span> : null}
          <button type="button" className="pb-btn pb-btn-sm" onClick={() => setMoreFilters((v) => !v)}>{moreFilters ? 'Hide extra filters' : 'Narrow it down more'}</button>
        </div>
        {moreFilters && (
          <div className="pb-filters" style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', paddingTop: 4 }}>
        <div>{lbl('Sales between')}<div style={{ display: 'grid', gap: 6 }}><input type="date" className="pb-input" value={filters.from || ''} onChange={(e) => set({ from: e.target.value })} /><input type="date" className="pb-input" value={filters.to || ''} onChange={(e) => set({ to: e.target.value })} /></div></div>
        <div>{lbl('Sales in that time, ₹')}<div style={{ display: 'flex', gap: 6 }}><input className="pb-input pb-num" style={{ flex: 1 }} placeholder="from" value={filters.minSales || ''} onChange={(e) => set({ minSales: e.target.value })} /><input className="pb-input pb-num" style={{ flex: 1 }} placeholder="up to" value={filters.maxSales || ''} onChange={(e) => set({ maxSales: e.target.value })} /></div></div>
        <div>{lbl('Grade')}<div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{['A', 'B', 'C', 'D', 'NONE'].map((g) => {
          const on = filters.grades?.includes(g);
          return <button key={g} className="pb-btn pb-btn-sm" style={on ? { background: 'var(--accent)', color: 'var(--on-accent)', borderColor: 'var(--accent)' } : undefined} onClick={() => set({ grades: on ? filters.grades!.filter((x) => x !== g) : [...(filters.grades || []), g] })}>{g === 'NONE' ? 'No grade' : g}</button>;
        })}</div></div>
        <div>{lbl('Town (comma for more)')}<input className="pb-input" style={{ width: '100%' }} placeholder="Udaipur, Jodhpur" value={filters.towns || ''} onChange={(e) => set({ towns: e.target.value })} /></div>
        <div>{lbl('Salesman')}<select className="pb-input" style={{ width: '100%', height: 'auto', minHeight: 32 }} multiple size={Math.min(6, Math.max(2, allSalesmen.length))} value={filters.salesmen || []} onChange={(e) => set({ salesmen: [...e.target.selectedOptions].map((o) => o.value) })}>{allSalesmen.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
        <div>{lbl('Owes us at least ₹ / overdue ₹ / overdue days')}<div style={{ display: 'flex', gap: 6 }}><input className="pb-input pb-num" style={{ flex: 1, minWidth: 0 }} placeholder="owes" value={filters.minOutstanding || ''} onChange={(e) => set({ minOutstanding: e.target.value })} /><input className="pb-input pb-num" style={{ flex: 1, minWidth: 0 }} placeholder="overdue" value={filters.minOverdue || ''} onChange={(e) => set({ minOverdue: e.target.value })} /><input className="pb-input pb-num" style={{ flex: 1, minWidth: 0 }} placeholder="days" value={filters.minOverdueDays || ''} onChange={(e) => set({ minOverdueDays: e.target.value })} /></div></div>
        <div>{lbl('Products (words in the item name)')}<div style={{ display: 'flex', gap: 6 }}><select className="pb-input" value={filters.bought?.mode || 'bought'} onChange={(e) => set({ bought: { ...(filters.bought || {}), mode: e.target.value as 'bought' | 'not' } })}><option value="bought">bought</option><option value="not">did not buy</option></select><input className="pb-input" style={{ flex: 1, minWidth: 0 }} placeholder="cob, panel…" value={filters.bought?.text || ''} onChange={(e) => set({ bought: { ...(filters.bought || {}), text: e.target.value } })} /></div></div>
        <div>{lbl('No bill for at least (days)')}<input className="pb-input pb-num" style={{ width: '100%' }} placeholder="e.g. 60" value={filters.inactiveDays || ''} onChange={(e) => set({ inactiveDays: e.target.value })} /></div>
        <div>{lbl('Name has')}<input className="pb-input" style={{ width: '100%' }} value={filters.search || ''} onChange={(e) => set({ search: e.target.value })} /></div>
          </div>
        )}
      </section>

      <section className="pb-card" style={{ padding: 16, display: 'grid', gap: 12 }}>
        {step(2, 'The message')}
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <select className="pb-input" value={tplKey} onChange={(e) => { setTplKey(e.target.value); setFills({}); }} style={{ minWidth: 280 }}>
            <option value="">{setup.templates.length ? 'Pick a message…' : 'No templates -- sync them from Meta in WhatsApp Connect'}</option>
            {choices.map((t) => <option key={`${t.name}|${t.language}`} value={`${t.name}|${t.language}`} disabled={t.status !== 'approved'}>{t.name.replace(/_/g, ' ')} ({t.language}){t.status !== 'approved' ? ` · ${t.status || 'not approved'}` : ''}</option>)}
          </select>
          {tpl && <Pill tone={tpl.category === 'marketing' ? 'warn' : 'info'}>{tpl.category} · {rs2(setup.rates[tpl.category as keyof Rates] as number || setup.rates.utility)} a message</Pill>}
          {setup.templates.some(isTest) && (
            <label style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)', display: 'flex', gap: 4, alignItems: 'center' }}>
              <input type="checkbox" checked={showTest} onChange={(e) => setShowTest(e.target.checked)} /> show Meta's test templates
            </label>
          )}
        </div>
        {!firstReal && !tpl && (
          <div className="pb-note warn">None of your own messages is approved at Meta yet, so there is nothing real to send. Write one in WhatsApp Connect and wait for Meta to approve it (usually minutes to a day). Meta's test messages are only for trying the screen.</div>
        )}
        {tpl && (
          <div style={{ padding: 12, borderRadius: 10, background: 'var(--surface-2)', fontSize: 'var(--t-sm)', whiteSpace: 'pre-wrap' }}>
            {firstReady ? <><div className="dim" style={{ fontSize: 'var(--t-tiny)', marginBottom: 4 }}>What {firstReady.ledger} will get:</div>{firstReady.text}</> : tpl.body}
          </div>
        )}
        {tpl && tpl.vars > 0 && (
          <div style={{ display: 'grid', gap: 6, gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
            {Array.from({ length: tpl.vars }, (_, i) => i + 1).map((n) => {
              const f = fills[n] || {};
              return (
                <div key={n} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <b className="pb-num" style={{ width: 34 }}>{`{{${n}}}`}</b>
                  <select className="pb-input" style={{ flex: 1, minWidth: 0 }} value={f.field ? f.field : f.text != null ? '__text' : ''} onChange={(e) => setFills({ ...fills, [n]: e.target.value === '__text' ? { text: '' } : e.target.value ? { field: e.target.value } : {} })}>
                    <option value="">Fill with…</option>
                    {setup.fields.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                    <option value="__text">The same text for all</option>
                  </select>
                  {f.text != null && <input className="pb-input" style={{ flex: 1, minWidth: 0 }} value={f.text} onChange={(e) => setFills({ ...fills, [n]: { text: e.target.value } })} />}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="pb-card" style={{ padding: 16, display: 'grid', gap: 12 }}>
        {step(3, 'Send')}
        <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 30, lineHeight: 1.1 }} className="pb-num">{preview ? preview.ready.toLocaleString('en-IN') : '—'} <span style={{ fontSize: 'var(--t-md)', fontWeight: 600, color: 'var(--text-3)' }}>shops</span></div>
            {est && <div style={{ fontSize: 'var(--t-sm)' }}>about <b style={{ color: 'var(--accent-text)' }}>{rs(est.total)}</b> <span className="dim">({est.count.toLocaleString('en-IN')} × {rs2(est.perMessage)} + {setup.rates.gstPct}% GST)</span></div>}
            {preview && preview.ready > 0 && (() => {
              const names = preview.rows.filter((x) => x.status === 'ready').slice(0, 3).map((x) => `${x.ledger}${x.facts.place ? ` (${x.facts.place})` : ''}`);
              return <div style={{ fontSize: 'var(--t-sm)', marginTop: 2 }}>To {names.join(', ')}{preview.ready > names.length ? ` and ${(preview.ready - names.length).toLocaleString('en-IN')} more` : ''}</div>;
            })()}
            {preview && preview.skipped > 0 && <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{preview.skipped.toLocaleString('en-IN')} left out: {Object.entries(preview.reasons).map(([k, v]) => `${v} ${k}`).join(', ')}</div>}
          </div>
          <div style={{ flex: 1 }} />
          {busy && <span className="pb-spin" />}
          <input className="pb-input" placeholder="Name this send (optional)" value={title} onChange={(e) => setTitle(e.target.value)} style={{ minWidth: 200 }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn disabled={!preview || !tpl || busy} onClick={() => void save()}>Save draft</Btn>
            <Btn disabled={!canSend || busy} onClick={() => setConfirm('schedule')}>Schedule…</Btn>
            <Btn tone="primary" disabled={!canSend || busy} onClick={() => setConfirm('send')}>Send now…</Btn>
          </div>
        </div>
        <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>Nothing goes out until you press Send now and confirm.</div>
        {preview?.problems.length ? <div className="pb-note warn">{preview.problems.join(' ')}</div> : null}
        <div>
          <button type="button" className="pb-btn pb-btn-sm" onClick={() => setShowList((v) => !v)}>{showList ? 'Hide the list' : `See the ${(preview?.ready ?? 0).toLocaleString('en-IN')} shops`}</button>
        </div>
        {showList && (
          <div style={{ display: 'grid', gap: 8 }}>
            <Seg value={view} onChange={setView} options={[{ key: 'ready', label: `Will get it (${preview?.ready ?? 0})` }, { key: 'skipped', label: `Left out (${preview?.skipped ?? 0})` }]} />
            {!preview ? <Spinner label="Building the list…" /> : !rows.length ? <Empty title="Nobody here" sub="Change who gets it above." /> : (
              <div style={{ maxHeight: 520, overflow: 'auto' }}>
                <table className="pb-table">
                  <thead><tr><th>Shop</th><th>Number</th><th className="num">Sales</th><th className="num">Owes</th><th>Last bill</th>{view === 'skipped' && <th>Why left out</th>}</tr></thead>
                  <tbody>{rows.slice(0, 500).map((r) => {
                    const k = `${r.firm}|${r.ledger}`;
                    return (
                      <React.Fragment key={k}>
                        <tr onClick={() => view === 'ready' && setOpenRow(openRow === k ? null : k)} style={{ cursor: view === 'ready' ? 'pointer' : undefined }} title={view === 'ready' ? 'Click to see the exact message' : undefined}>
                          <td><b>{r.ledger}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{[r.facts.place, r.facts.salesman, r.facts.grade && `grade ${r.facts.grade}`].filter(Boolean).join(' · ')}</div></td>
                          <td className="dim pb-num">{r.phone || '—'}</td>
                          <td className="num">{rs(r.facts.sales)}</td>
                          <td className="num">{r.facts.outstanding ? rs(r.facts.outstanding) : '—'}{r.facts.maxOverdueDays ? <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{r.facts.maxOverdueDays} days late</div> : null}</td>
                          <td className="dim">{show(r.facts.lastBill)}</td>
                          {view === 'skipped' && <td style={{ fontSize: 'var(--t-tiny)' }}>{r.reason}</td>}
                        </tr>
                        {openRow === k && <tr><td colSpan={5} style={{ fontSize: 'var(--t-sm)', whiteSpace: 'pre-wrap', background: 'var(--surface-2)' }}>{r.text}</td></tr>}
                      </React.Fragment>
                    );
                  })}</tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
      {confirm && preview && est && <ConfirmSend kind={confirm} count={preview.ready} est={est} template={tpl!} onClose={() => setConfirm(null)} onGo={(at) => void save(confirm, at)} />}
    </div>
  );
}


const chip: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 6px 4px 10px', borderRadius: 999, background: 'var(--accent-soft, #f3e8ff)', color: 'var(--accent-text)', fontSize: 'var(--t-sm)', fontWeight: 600 };
const rowBtn: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '8px 10px', textAlign: 'left', borderBottom: '1px solid var(--border)' };

function PickShops({ people, picked, onChange }: { people: Person[] | null; picked: { firm: string; ledger: string }[]; onChange: (v: { firm: string; ledger: string }[]) => void }) {
  const [q, setQ] = useState('');
  const has = (p: { firm: string; ledger: string }) => picked.some((x) => x.firm === p.firm && x.ledger === p.ledger);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = !people || !words.length ? [] : people.filter((p) => words.every((w) => `${p.ledger} ${p.place}`.toLowerCase().includes(w))).slice(0, 25);
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {picked.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {picked.map((p) => <span key={`${p.firm}|${p.ledger}`} style={chip}>{p.ledger}<button type="button" aria-label={`Remove ${p.ledger}`} onClick={() => onChange(picked.filter((x) => !(x.firm === p.firm && x.ledger === p.ledger)))} style={{ width: 20, height: 20, borderRadius: 10, fontWeight: 700 }}>×</button></span>)}
          <button type="button" className="pb-btn pb-btn-sm" onClick={() => onChange([])}>Clear</button>
        </div>
      )}
      <input className="pb-input" autoFocus placeholder={people ? 'Type a shop name or town to add it' : 'Loading your shops…'} value={q} onChange={(e) => setQ(e.target.value)} />
      {found.length > 0 && (
        <div className="pb-card" style={{ padding: 0, maxHeight: 300, overflow: 'auto' }}>
          {found.map((p) => {
            const on = has(p);
            return (
              <button key={`${p.firm}|${p.ledger}`} type="button" style={rowBtn} onClick={() => onChange(on ? picked.filter((x) => !(x.firm === p.firm && x.ledger === p.ledger)) : [...picked, { firm: p.firm, ledger: p.ledger }])}>
                <input type="checkbox" readOnly checked={on} />
                <span style={{ flex: 1, minWidth: 0 }}><b>{p.ledger}</b><span className="dim" style={{ fontSize: 'var(--t-tiny)' }}> · {[p.place, p.salesman].filter(Boolean).join(' · ')}</span></span>
                {!p.phone && <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>no WhatsApp number</span>}
              </button>
            );
          })}
        </div>
      )}
      {!picked.length && !words.length && <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>Add one shop or as many as you like.</div>}
    </div>
  );
}

function PickMany({ people, what, keyOf, chosen, onChange }: { people: Person[] | null; what: 'town' | 'salesman'; keyOf: (p: Person) => string; chosen: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState('');
  const all = useMemo(() => {
    const m = new Map<string, { name: string; shops: number; phones: number }>();
    for (const p of people || []) {
      const name = keyOf(p).trim();
      if (!name) continue;
      const k = name.toLowerCase();
      const e = m.get(k) || { name, shops: 0, phones: 0 };
      e.shops++; if (p.phone) e.phones++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.phones - a.phones);
  }, [people]); // eslint-disable-line react-hooks/exhaustive-deps
  const isOn = (n: string) => chosen.some((c) => c.toLowerCase() === n.toLowerCase());
  const shown = all.filter((x) => !q.trim() || x.name.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 60);
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      {chosen.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {chosen.map((c) => <span key={c} style={chip}>{c}<button type="button" aria-label={`Remove ${c}`} onClick={() => onChange(chosen.filter((x) => x !== c))} style={{ width: 20, height: 20, borderRadius: 10, fontWeight: 700 }}>×</button></span>)}
        </div>
      )}
      <input className="pb-input" placeholder={people ? `Find a ${what}` : 'Loading…'} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="pb-card" style={{ padding: 0, maxHeight: 300, overflow: 'auto' }}>
        {shown.map((x) => (
          <button key={x.name} type="button" style={rowBtn} onClick={() => onChange(isOn(x.name) ? chosen.filter((c) => c.toLowerCase() !== x.name.toLowerCase()) : [...chosen, x.name])}>
            <input type="checkbox" readOnly checked={isOn(x.name)} />
            <span style={{ flex: 1, minWidth: 0, fontWeight: 600 }}>{x.name}</span>
            <span className="dim pb-num" style={{ fontSize: 'var(--t-tiny)' }}>{x.phones} of {x.shops} shops on WhatsApp</span>
          </button>
        ))}
        {people && !shown.length && <div className="dim" style={{ padding: 12, fontSize: 'var(--t-sm)' }}>No {what} by that name.</div>}
      </div>
    </div>
  );
}

function ConfirmSend({ kind, count, est, template, onClose, onGo }: { kind: 'send' | 'schedule'; count: number; est: Estimate; template: Template; onClose: () => void; onGo: (at?: string) => void }) {
  const [at, setAt] = useState(() => { const d = new Date(Date.now() + 60 * 60_000); d.setMinutes(0, 0, 0); return `${isoDay(d)}T${String(d.getHours()).padStart(2, '0')}:00`; });
  return (
    <Dialog title={kind === 'send' ? `Send ${count} WhatsApp messages now?` : `Schedule ${count} WhatsApp messages?`} onClose={onClose}
      footer={<><Btn onClick={onClose}>Not now</Btn><Btn tone="primary" onClick={() => onGo(kind === 'schedule' ? new Date(at).toISOString() : undefined)}>{kind === 'send' ? `Send ${count}` : 'Schedule'}</Btn></>}>
      <div style={{ display: 'grid', gap: 10, fontSize: 'var(--t-sm)' }}>
        <div>Template <b>{template.name}</b> ({template.category}) to <b>{count}</b> retailers.</div>
        <div className="pb-note warn">Estimated cost <b>{rs2(est.total)}</b> including GST ({count} × {rs2(est.perMessage)} + {rs2(est.gst)} GST). Meta charges for each delivered message.</div>
        {kind === 'schedule' && <label>Send at <input type="datetime-local" className="pb-input" value={at} onChange={(e) => setAt(e.target.value)} /></label>}
        <div style={{ color: 'var(--text-3)', fontSize: 'var(--t-tiny)' }}>{kind === 'send' ? 'Once sent, messages cannot be taken back.' : 'It goes at that time unless you cancel it under Drafts and scheduled.'}</div>
      </div>
    </Dialog>
  );
}


function CampaignList({ kind, onOpen }: { kind: 'drafts' | 'sent'; onOpen: (id: number) => void }) {
  const [rows, setRows] = useState<Campaign[] | null>(null);
  useEffect(() => { get<{ rows: Campaign[] }>('/campaigns').then((r) => setRows(r.rows)).catch((e) => toast((e as Error).message, 'bad')); }, [kind]);
  if (!rows) return <Spinner />;
  const list = rows.filter((c) => (kind === 'drafts' ? ['draft', 'scheduled'].includes(c.status) : !['draft', 'scheduled'].includes(c.status)));
  if (!list.length) return <Empty title={kind === 'drafts' ? 'No drafts waiting' : 'Nothing sent yet'} sub={kind === 'drafts' ? 'Drafts you save, and drafts the office leaves, wait here for you.' : undefined} />;
  return (
    <section className="pb-card" style={{ overflow: 'hidden' }}>
      <table className="pb-table">
        <thead><tr><th>Message</th><th>From</th><th className="num">Retailers</th><th className="num">Cost</th><th>Status</th><th /></tr></thead>
        <tbody>{list.map((c) => (
          <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => onOpen(c.id)}>
            <td><b>{c.title}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{c.template_name} · {when(c.created_at)}</div></td>
            <td>{c.source === 'office' ? <Pill tone="info">Office</Pill> : c.source === 'staff' ? <Pill>Staff</Pill> : <Pill tone="accent">You</Pill>}</td>
            <td className="num">{kind === 'sent' ? `${c.delivered} / ${c.recipients}` : c.estimate?.count ?? c.recipients}</td>
            <td className="num">{c.estimate ? rs2(c.estimate.total) : '—'}</td>
            <td>{c.status === 'scheduled' ? <Pill tone="warn">Goes {when(c.scheduled_at)}</Pill> : c.status === 'sent' ? <Pill tone="ok">Sent {when(c.sent_at)}</Pill> : <Pill>{c.status}</Pill>}</td>
            <td style={{ textAlign: 'right' }}><Btn small>Open</Btn></td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

interface Detail extends Campaign { rows: (Row & { id: number; values: Record<string, string> })[]; template: Template | null; counts: Record<string, number> }
function CampaignView({ id, setup, onBack, onEdit }: { id: number; setup: Setup; onBack: () => void; onEdit: (c: Campaign) => void }) {
  const [c, setC] = useState<Detail | null>(null);
  const [confirm, setConfirm] = useState<'send' | 'schedule' | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => get<Detail>(`/campaigns/${id}`).then(setC).catch((e) => toast((e as Error).message, 'bad'));
  useEffect(() => { void load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return <Spinner />;
  const ready = c.rows.filter((r) => r.status === 'ready').length;
  const est: Estimate = c.estimate || { count: ready, category: c.template_category, perMessage: setup.rates.utility, net: 0, gst: 0, total: 0, ratesAsOf: setup.rates.asOf };
  const act = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); try { await fn(); toast(done); await load(); } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(false); setConfirm(null); } };
  const open = ['draft', 'scheduled'].includes(c.status);
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Btn small tone="ghost" onClick={onBack}>← All</Btn>
        <div style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 'var(--t-lg)', flex: 1 }}>{c.title}</div>
        {open && <Btn disabled={busy} onClick={() => onEdit(c)}>Change filters or message</Btn>}
        {open && <Btn disabled={busy} onClick={() => void act(() => post(`/campaigns/${id}/cancel`), 'Cancelled. Nothing was sent.')}>Cancel</Btn>}
        {open && <Btn disabled={busy || !ready} onClick={() => setConfirm('schedule')}>{c.status === 'scheduled' ? 'Change time…' : 'Schedule…'}</Btn>}
        {open && <Btn tone="primary" disabled={busy || !ready} onClick={() => setConfirm('send')}>Send now…</Btn>}
      </div>
      {c.note && <div className="pb-note">{c.note}</div>}
      <div className="pb-facts" style={{ marginTop: 0 }}>
        <div className="pb-fact"><b>{c.source === 'office' ? 'The office' : c.created_by || 'You'}</b><span>made this draft</span></div>
        <div className="pb-fact"><b>{c.template_name}</b><span>{c.template_category}</span></div>
        {Object.entries(c.counts).map(([k, v]) => <div className="pb-fact" key={k}><b>{v}</b><span>{k === 'ready' ? 'to send' : k}</span></div>)}
        {open && <div className="pb-fact"><b style={{ color: 'var(--accent-text)' }}>{rs2(est.total)}</b><span>estimated cost with GST</span></div>}
        {c.status === 'scheduled' && <div className="pb-fact"><b>{when(c.scheduled_at)}</b><span>goes at</span></div>}
      </div>
      <section className="pb-card" style={{ maxHeight: 600, overflow: 'auto' }}>
        <table className="pb-table">
          <thead><tr><th>Retailer</th><th>Number</th><th>Message</th><th>Status</th></tr></thead>
          <tbody>{c.rows.slice(0, 1000).map((r) => (
            <tr key={r.id}><td><b>{r.ledger}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{r.firm}</div></td><td className="dim pb-num">{r.phone || '—'}</td>
              <td style={{ fontSize: 'var(--t-tiny)', maxWidth: 440, whiteSpace: 'pre-wrap' }}>{r.status === 'skipped' ? <span className="dim">{r.reason}</span> : r.text}</td>
              <td><Pill tone={r.status === 'sent' ? 'ok' : r.status === 'failed' ? 'bad' : r.status === 'skipped' ? 'mute' : r.status === 'simulated' ? 'info' : 'accent'}>{r.status === 'ready' ? 'waiting' : r.status}</Pill>{r.status === 'failed' && <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{r.reason}</div>}</td></tr>
          ))}</tbody>
        </table>
      </section>
      {confirm && c.template && <ConfirmSend kind={confirm} count={ready} est={est} template={c.template} onClose={() => setConfirm(null)}
        onGo={(at) => void (confirm === 'send'
          ? act(async () => { const s = await post<{ sent: number; simulated: number; failed: number }>(`/campaigns/${id}/send`); if (s.failed) throw new Error(`${s.sent} sent, ${s.failed} failed.`); }, 'Sent.')
          : act(() => post(`/campaigns/${id}/schedule`, { at }), 'Scheduled.'))} />}
    </div>
  );
}


function SettingsTab({ setup, reload }: { setup: Setup; reload: () => void }) {
  const [r, setR] = useState<Rates>(setup.rates);
  const [opts, setOpts] = useState<{ phone: string; ledger: string | null; note: string | null; created_at: string }[] | null>(null);
  const [phone, setPhone] = useState('');
  const loadOpts = () => get<{ rows: typeof opts }>('/opt-outs').then((x) => setOpts(x.rows)).catch(() => setOpts([]));
  useEffect(() => { void loadOpts(); }, []);
  const saveRates = async () => { try { await post('/rates', r); toast('Rates saved.'); reload(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const num = (k: keyof Rates) => <input className="pb-input pb-num" style={{ width: 100 }} value={String(r[k])} onChange={(e) => setR({ ...r, [k]: e.target.value as unknown as number })} />;
  return (
    <div className="pb-grid2">
      <section className="pb-card" style={{ padding: 16, display: 'grid', gap: 10 }}>
        <div style={{ fontFamily: 'var(--f-display)', fontWeight: 700 }}>What Meta charges, per message (₹, before GST)</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'auto auto', gap: 8, alignItems: 'center', fontSize: 'var(--t-sm)' }}>
          <span>Marketing</span>{num('marketing')}<span>Utility</span>{num('utility')}<span>Authentication</span>{num('authentication')}
          <span>Replies (service), after the free ones</span>{num('service')}<span>Free replies a month</span>{num('freeServicePerMonth')}<span>GST %</span>{num('gstPct')}
          <span>Rates as of</span><input type="date" className="pb-input" value={r.asOf} onChange={(e) => setR({ ...r, asOf: e.target.value })} />
        </div>
        <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>Filled from Meta’s India rate card as reported for 1 Oct 2026. Change them when Meta does. {setup.sentThisMonth} template messages sent from here this month.</div>
        <div><Btn tone="primary" onClick={() => void saveRates()}>Save rates</Btn></div>
      </section>
      <section className="pb-card" style={{ padding: 16, display: 'grid', gap: 10 }}>
        <div style={{ fontFamily: 'var(--f-display)', fontWeight: 700 }}>Retailers who asked not to be messaged</div>
        <div style={{ display: 'flex', gap: 6 }}><input className="pb-input" style={{ flex: 1 }} placeholder="+91 number" value={phone} onChange={(e) => setPhone(e.target.value)} /><Btn onClick={() => void post('/opt-outs', { phone: phone.replace(/[^\d+]/g, '').replace(/^(\d{10})$/, '+91$1') }).then(() => { setPhone(''); void loadOpts(); })}>Add</Btn></div>
        {!opts ? <Spinner /> : !opts.length ? <div className="dim" style={{ fontSize: 'var(--t-sm)' }}>Nobody yet.</div> : opts.map((o) => (
          <div key={o.phone} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 'var(--t-sm)' }}><span className="pb-num" style={{ flex: 1 }}>{o.phone} {o.ledger ? `· ${o.ledger}` : ''}</span><Btn small tone="ghost" onClick={() => void post('/opt-outs', { phone: o.phone, remove: true }).then(loadOpts)}>Remove</Btn></div>
        ))}
      </section>
    </div>
  );
}
