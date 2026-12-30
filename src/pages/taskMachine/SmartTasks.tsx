import React, { useEffect, useMemo, useState } from 'react';
import '../priceBook/priceBook.css';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { Btn, Empty, Pill, Seg, Spinner, Toasts, toast } from '../priceBook/ui';

async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(method === 'POST' ? { 'Content-Type': 'application/json', ...cloudCsrfHeader() } : {}) },
    body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || (json as { error?: string }).error) throw new Error((json as { error?: string }).error || `The server said ${res.status}.`);
  return json as T;
}
const get = <T,>(p: string) => call<T>('GET', p);
const post = <T,>(p: string, b?: unknown) => call<T>('POST', p, b);

export type Goal = 'qty' | 'value' | 'buyers' | 'new_buyers' | 'new_retailers' | 'reactivate';
type ScopeType = 'items' | 'category' | 'range' | 'any';
export interface Task {
  id: number; firm: string; title: string; description: string | null; goal: Goal; scope_type: ScopeType | null; scope: { items?: string[]; category?: string; sheet?: string; section?: string };
  options: { minBillValue?: number; minQty?: number; dormantDays?: number; accountantConfirms?: boolean };
  target_type: string; targetItems: string[]; target_category: string | null; target_quantity: number; points_value: number;
  assigned_to_user_id: number | null; assigned_to_name: string; period_start: string; period_end: string; status: string; batch_id: string | null; created_at: string;
}
interface Counted { party: string; date: string; value: number; qty: number; status: 'counted' | 'pending' | 'confirmed' | 'rejected' }
interface Progress { amount?: number; target?: number; soldQty: number; targetQty: number; percent: number; done: boolean; unit?: 'units' | 'rupees' | 'retailers'; counted?: Counted[]; waiting?: number; historyFrom?: string | null; historyShort?: boolean }
interface Suggest { tip: string; historyShort?: boolean; historyFrom?: string | null; rows: { party: string; phone: string; city: string; lastBill: string | null; lastBoughtThis: string | null; boughtThisBefore: number; similar180: number; year: number }[] }

const GOALS: { key: Goal; title: string; sub: string; target: string; icon: string }[] = [
  { key: 'new_buyers', title: 'New buyers for a product', sub: 'Sell it to retailers who have never bought it', target: 'How many retailers', icon: '✦' },
  { key: 'buyers', title: 'Spread a product', sub: 'Sell it to N different retailers', target: 'How many retailers', icon: '◎' },
  { key: 'qty', title: 'Sell a quantity', sub: 'N units of chosen items', target: 'How many units', icon: '#' },
  { key: 'value', title: 'Sell a value', sub: '₹ of chosen items, a range or anything', target: 'How many rupees', icon: '₹' },
  { key: 'new_retailers', title: 'Open new retailers', sub: 'First bill in the period; the accountant confirms each', target: 'How many retailers', icon: '+' },
  { key: 'reactivate', title: 'Bring retailers back', sub: 'Retailers who stopped buying bill again', target: 'How many retailers', icon: '↺' },
];
const goalOf = (g: Goal) => GOALS.find((x) => x.key === g)!;
const ymd = (iso: string) => iso.replace(/-/g, '');
const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const show = (y: string | null | undefined) => (y && y.length === 8 ? new Date(`${y.slice(0, 4)}-${y.slice(4, 6)}-${y.slice(6, 8)}`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—');
const rs = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const amountText = (p: Progress, unit = p.unit) => {
  const a = p.amount ?? p.soldQty; const t = p.target ?? p.targetQty;
  if (unit === 'rupees') return `${rs(a)} of ${rs(t)}`;
  return `${a.toLocaleString('en-IN')} of ${t.toLocaleString('en-IN')} ${unit === 'retailers' ? 'retailers' : 'units'}`;
};
const scopeText = (t: Task) => {
  const st = t.scope_type || (t.target_type === 'category' ? 'category' : 'items');
  if (st === 'any') return 'Any product';
  if (st === 'range') return t.scope.section ? `${t.scope.section} (${t.scope.sheet})` : `All of ${t.scope.sheet}`;
  if (st === 'category') return t.scope.category || t.target_category || '';
  const items = t.scope.items || t.targetItems;
  return items.length > 2 ? `${items.slice(0, 2).join(', ')} +${items.length - 2}` : items.join(', ');
};


export function TaskCard({ task, mine, onCancel }: { task: Task; mine?: boolean; onCancel?: () => void }) {
  const [p, setP] = useState<Progress | null>(null);
  const [open, setOpen] = useState<'counted' | 'try' | null>(null);
  const [sug, setSug] = useState<Suggest | null>(null);
  useEffect(() => { get<{ progress: Progress }>(`/product-tasks/${task.id}`).then((r) => setP(r.progress)).catch(() => setP(null)); }, [task.id]);
  const loadTry = async () => {
    setOpen(open === 'try' ? null : 'try');
    if (!sug) { try { setSug(await get<Suggest>(`/product-tasks/${task.id}/suggestions`)); } catch (e) { toast((e as Error).message, 'bad'); } }
  };
  const g = goalOf(task.goal || 'qty');
  const left = Math.ceil((new Date(`${task.period_end.slice(0, 4)}-${task.period_end.slice(4, 6)}-${task.period_end.slice(6, 8)}`).getTime() - Date.now()) / 864e5);
  const tone = task.status === 'Completed' ? 'ok' : task.status === 'Active' ? 'accent' : 'mute';
  return (
    <div className="pb-card" style={{ padding: 16, display: 'grid', gap: 10, alignContent: 'start' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ width: 38, height: 38, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'var(--accent-soft-2)', color: 'var(--accent-text)', fontWeight: 800, fontSize: 18, flex: 'none' }}>{g.icon}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: 'var(--f-display)', fontWeight: 700, fontSize: 'var(--t-md)', lineHeight: 1.25 }}>{task.title}</div>
          <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)', marginTop: 2 }}>{scopeText(task)}{!mine && ` · ${task.assigned_to_name}`}</div>
        </div>
        <Pill tone={tone}>{task.status === 'Active' ? (left >= 0 ? `${left} days left` : 'Waiting') : task.status}</Pill>
      </div>
      {task.description && <div style={{ fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>{task.description}</div>}
      {!p ? <div className="pb-bar" style={{ height: 8 }} /> : (
        <>
          <div className="pb-bar" style={{ height: 8 }}><i style={{ width: `${p.percent}%`, background: p.done ? 'var(--ok)' : undefined }} /></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--t-sm)' }}>
            <b className="pb-num">{amountText(p)}</b>
            <span style={{ color: 'var(--text-3)' }}>{p.percent}%</span>
          </div>
          {!!p.waiting && <div className="pb-note warn" style={{ padding: '6px 10px', fontSize: 'var(--t-tiny)' }}>{p.waiting} new {p.waiting === 1 ? 'retailer is' : 'retailers are'} waiting for the accountant to confirm.</div>}
          {p.historyShort && <div className="pb-note" style={{ padding: '6px 10px', fontSize: 'var(--t-tiny)' }}>Bills in these books start {show(p.historyFrom)}, so a retailer who last bought before that can look new.</div>}
        </>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-4)' }}>{show(task.period_start)} – {show(task.period_end)}</span>
        <span style={{ flex: 1 }} />
        <b style={{ color: 'var(--accent-text)', fontSize: 'var(--t-sm)' }}>+{task.points_value} pts</b>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {!!p?.counted?.length && <Btn small onClick={() => setOpen(open === 'counted' ? null : 'counted')}>{open === 'counted' ? 'Hide' : `Counted (${p.counted.length})`}</Btn>}
        {task.status === 'Active' && task.goal !== 'new_retailers' && <Btn small tone={mine ? 'primary' : 'quiet'} onClick={() => void loadTry()}>{open === 'try' ? 'Hide' : 'Who to try'}</Btn>}
        {onCancel && task.status === 'Active' && <Btn small tone="ghost" onClick={onCancel}>Cancel task</Btn>}
      </div>
      {open === 'counted' && p?.counted && (
        <div style={{ display: 'grid', gap: 4, maxHeight: 220, overflow: 'auto' }}>
          {p.counted.map((c) => (
            <div key={c.party} style={{ display: 'flex', gap: 8, fontSize: 'var(--t-sm)', alignItems: 'center' }}>
              <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{c.party}</span>
              <span className="pb-num" style={{ color: 'var(--text-3)' }}>{show(c.date)} · {rs(c.value)}</span>
              {c.status !== 'counted' && <Pill tone={c.status === 'confirmed' ? 'ok' : c.status === 'rejected' ? 'bad' : 'warn'}>{c.status === 'pending' ? 'to confirm' : c.status}</Pill>}
            </div>
          ))}
        </div>
      )}
      {open === 'try' && (!sug ? <Spinner label="Looking at your retailers…" /> : (
        <div style={{ display: 'grid', gap: 6 }}>
          <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{sug.tip}</div>
          {!sug.rows.length && <div style={{ fontSize: 'var(--t-sm)', color: 'var(--text-3)' }}>No one to suggest right now.</div>}
          <div style={{ display: 'grid', gap: 4, maxHeight: 280, overflow: 'auto' }}>
            {sug.rows.map((r) => (
              <div key={r.party} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 8px', borderRadius: 8, background: 'var(--surface-2)' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 'var(--t-sm)', overflowWrap: 'anywhere' }}>{r.party}</div>
                  <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>
                    {r.boughtThisBefore > 0 ? `Bought this ${rs(r.boughtThisBefore)} last year` : r.similar180 > 0 ? `Buys similar: ${rs(r.similar180)} in 6 months` : r.year > 0 ? `${rs(r.year)} with us last year` : 'A retailer of yours'}
                    {r.lastBill ? ` · last bill ${show(r.lastBill)}` : ''}
                  </div>
                </div>
                {r.phone && <a className="pb-btn pb-btn-sm" href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}>Call</a>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}


export function MyTasks({ firm }: { firm: string }) {
  const [rows, setRows] = useState<Task[] | null>(null);
  const [show_, setShow] = useState<'Active' | 'done'>('Active');
  useEffect(() => { get<{ rows: Task[] }>(`/product-tasks?firm=${encodeURIComponent(firm)}`).then((r) => setRows(r.rows)).catch((e) => toast((e as Error).message, 'bad')); }, [firm]);
  if (!rows) return <Spinner />;
  const list = rows.filter((t) => (show_ === 'Active' ? t.status === 'Active' : t.status !== 'Active'));
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Toasts />
      <Seg value={show_} onChange={setShow} options={[{ key: 'Active', label: `Now (${rows.filter((t) => t.status === 'Active').length})` }, { key: 'done', label: 'Finished' }]} />
      {!list.length ? <Empty title={show_ === 'Active' ? 'No tasks right now' : 'Nothing finished yet'} sub="Tasks given to you show here with their progress, counted from real bills." /> : (
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>{list.map((t) => <TaskCard key={t.id} task={t} mine />)}</div>
      )}
    </div>
  );
}


interface Salesman { id: number; name: string; role: string; login?: string; hint?: string; firms?: string[] }
export function TaskBuilder({ firm, firms, onMade, onClose }: { firm: string; firms: string[]; onMade: () => void; onClose: () => void }) {
  const [goal, setGoal] = useState<Goal>('new_buyers');
  const [scopeType, setScopeType] = useState<ScopeType>('range');
  const [items, setItems] = useState<string[]>([]);
  const [itemQ, setItemQ] = useState('');
  const [itemHits, setItemHits] = useState<{ tallyName: string; firm: string }[]>([]);
  const [category, setCategory] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [ranges, setRanges] = useState<{ sheet: string; section: string; products: number }[]>([]);
  const [range, setRange] = useState<{ sheet: string; section: string }>({ sheet: '', section: '' });
  const [target, setTarget] = useState('3');
  const [points, setPoints] = useState('50');
  const [who, setWho] = useState<Set<number>>(new Set());
  const [people, setPeople] = useState<Salesman[]>([]);
  const [from, setFrom] = useState(isoOf(new Date()));
  const [to, setTo] = useState(isoOf(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0)));
  const [minBill, setMinBill] = useState('');
  const [minQty, setMinQty] = useState('');
  const [dormant, setDormant] = useState('90');
  const [confirmFirst, setConfirmFirst] = useState(false);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [firmPick, setFirmPick] = useState(firm && firm !== '__combined__' ? firm : firms[0] || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    get<{ rows: Salesman[] }>('/product-tasks/assignees').then((r) => setPeople(r.rows)).catch(() => setPeople([]));
  }, []);
  useEffect(() => {
    if (!firmPick) return;
    get<{ rows: { sheet: string; section: string; products: number }[] }>(`/product-tasks-ranges?firm=${encodeURIComponent(firmPick)}`).then((r) => {
      setRanges(r.rows);
      setRange((cur) => (r.rows.some((x) => x.sheet === cur.sheet) ? cur : { sheet: r.rows.find((x) => /led/i.test(x.sheet))?.sheet || r.rows[0]?.sheet || '', section: '' }));
    }).catch(() => setRanges([]));
  }, [firmPick]);
  const pickedFirms = [...new Set(people.filter((p) => who.has(p.id)).flatMap((p) => (p.firms?.length === 1 ? p.firms : [])))];
  useEffect(() => { if (pickedFirms.length === 1 && pickedFirms[0] !== firmPick && firms.includes(pickedFirms[0])) setFirmPick(pickedFirms[0]); }, [pickedFirms.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (firmPick) get<{ rows: string[] }>(`/product-tasks/categories?firm=${encodeURIComponent(firmPick)}`).then((r) => setCategories(r.rows)).catch(() => setCategories([])); }, [firmPick]);
  useEffect(() => {
    const t = setTimeout(() => { if (itemQ.trim().length >= 2) get<{ rows: { tallyName: string; firm: string }[] }>(`/product-tasks-items?q=${encodeURIComponent(itemQ)}`).then((r) => setItemHits(r.rows)).catch(() => setItemHits([])); else setItemHits([]); }, 200);
    return () => clearTimeout(t);
  }, [itemQ]);
  useEffect(() => { if (goal === 'new_retailers' || goal === 'reactivate') setScopeType('any'); setConfirmFirst(goal === 'new_retailers'); setTarget(goal === 'value' ? '50000' : goal === 'qty' ? '100' : '3'); }, [goal]);

  const sheets = useMemo(() => [...new Set(ranges.map((r) => r.sheet))], [ranges]);
  const sections = ranges.filter((r) => r.sheet === range.sheet);
  const scope = scopeType === 'items' ? { items } : scopeType === 'category' ? { category } : scopeType === 'range' ? { sheet: range.sheet, section: range.section || undefined } : {};
  const scopeOk = scopeType === 'any' || (scopeType === 'items' && items.length > 0) || (scopeType === 'category' && !!category) || (scopeType === 'range' && !!range.sheet);
  const n = Number(target);
  const what = scopeType === 'any' ? 'anything' : scopeType === 'range' ? (range.section || `the ${range.sheet} range`) : scopeType === 'category' ? category || '…' : items.length === 1 ? items[0] : `${items.length || '…'} items`;
  const sentence = {
    qty: `Sell ${n || '…'} units of ${what}`,
    value: `Sell ₹${(n || 0).toLocaleString('en-IN')} of ${what}`,
    buyers: `Sell ${what} to ${n || '…'} retailers`,
    new_buyers: `Sell ${what} to ${n || '…'} retailers who have never bought it`,
    new_retailers: `Open ${n || '…'} new retailers`,
    reactivate: `Bring back ${n || '…'} retailers who stopped buying for ${dormant || 90} days`,
  }[goal];
  const ok = scopeOk && n > 0 && Number(points) > 0 && who.size > 0 && from && to && from <= to && !!firmPick;

  const make = async () => {
    setBusy(true);
    try {
      const r = await post<{ ok: boolean; tasks: Task[]; error?: string }>('/product-tasks', {
        firm: firmPick, goal, scopeType, scope, targetQuantity: n, pointsValue: Number(points), title: title.trim() || undefined, description: note.trim() || undefined,
        periodStart: ymd(from), periodEnd: ymd(to),
        options: { minBillValue: Number(minBill) || undefined, minQty: Number(minQty) || undefined, dormantDays: goal === 'reactivate' ? Number(dormant) || 90 : undefined, accountantConfirms: confirmFirst || undefined },
        assignees: people.filter((p) => who.has(p.id)).map((p) => ({ id: p.id, name: p.name })),
      });
      if (r.ok === false && !r.tasks?.length) { toast(r.error || 'Could not give the task.', 'bad'); return; }
      const elsewhere = firmPick !== firm ? ` It is under ${firmPick}: choose that company at the top to see it in this list.` : '';
      toast(`Given to ${r.tasks.length} ${r.tasks.length === 1 ? 'salesman' : 'salesmen'}.${elsewhere}${r.error ? ` Not given: ${r.error}` : ''}`);
      onMade();
    } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(false); }
  };

  const section = (label: string, children: React.ReactNode) => <div style={{ display: 'grid', gap: 8 }}><div className="pb-label" style={{ margin: 0 }}>{label}</div>{children}</div>;
  return (
    <section className="pb-card" style={{ padding: 18, display: 'grid', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontFamily: 'var(--f-display)', fontWeight: 800, fontSize: 'var(--t-lg)' }}>New task</div>
        <Btn small tone="ghost" onClick={onClose}>Close</Btn>
      </div>
      {section('1 · What should they do?', (
        <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))' }}>
          {GOALS.map((g) => (
            <button key={g.key} onClick={() => setGoal(g.key)} style={{ textAlign: 'left', padding: 12, borderRadius: 12, border: `1.5px solid ${goal === g.key ? 'var(--accent)' : 'var(--border)'}`, background: goal === g.key ? 'var(--accent-soft)' : 'var(--surface)', display: 'flex', gap: 10 }}>
              <span style={{ width: 28, height: 28, borderRadius: 8, display: 'grid', placeItems: 'center', background: goal === g.key ? 'var(--accent)' : 'var(--surface-3)', color: goal === g.key ? 'var(--on-accent)' : 'var(--text-3)', fontWeight: 800, flex: 'none' }}>{g.icon}</span>
              <span><b style={{ display: 'block', fontSize: 'var(--t-sm)' }}>{g.title}</b><span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{g.sub}</span></span>
            </button>
          ))}
        </div>
      ))}

      {goal !== 'new_retailers' && section('2 · Which products?', (
        <>
          <Seg<ScopeType> value={scopeType} onChange={setScopeType} options={[{ key: 'range', label: 'A Price Book range' }, { key: 'items', label: 'Chosen items' }, { key: 'category', label: 'A stock group' }, { key: 'any', label: 'Anything' }]} />
          {scopeType === 'range' && !sheets.length && <div className="pb-note warn">No Price Book products are linked to {firmPick || 'this company'}'s Tally items yet. Pick items or a stock group instead.</div>}
          {scopeType === 'range' && sheets.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select className="pb-input" value={range.sheet} onChange={(e) => setRange({ sheet: e.target.value, section: '' })}>{sheets.map((s) => <option key={s} value={s}>{s}</option>)}</select>
              <select className="pb-input" value={range.section} onChange={(e) => setRange({ ...range, section: e.target.value })}>
                <option value="">The whole sheet</option>
                {sections.map((s) => <option key={s.section} value={s.section}>{s.section} ({s.products})</option>)}
              </select>
            </div>
          )}
          {scopeType === 'items' && (
            <div style={{ display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{items.map((i) => <span key={i} className="pb-pill pb-pill-accent" style={{ height: 24 }}>{i} <button style={{ marginLeft: 6 }} onClick={() => setItems(items.filter((x) => x !== i))}>×</button></span>)}</div>
              <input className="pb-input" placeholder="Type a code or name to add an item" value={itemQ} onChange={(e) => setItemQ(e.target.value)} />
              {itemHits.length > 0 && <div className="pb-card" style={{ maxHeight: 200, overflow: 'auto', padding: 4 }}>{itemHits.filter((h) => !items.includes(h.tallyName)).map((h) => <button key={`${h.firm}${h.tallyName}`} className="pb-btn pb-btn-ghost" style={{ width: '100%', justifyContent: 'space-between' }} onClick={() => { setItems([...items, h.tallyName]); setItemQ(''); }}><span>{h.tallyName}</span><span style={{ color: 'var(--text-4)', fontSize: 'var(--t-micro)' }}>{h.firm}</span></button>)}</div>}
            </div>
          )}
          {scopeType === 'category' && <select className="pb-input" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Pick a stock group</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>}
        </>
      ))}

      {section(`3 · ${goalOf(goal).target}`, (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <input className="pb-input pb-num" style={{ width: 130, fontSize: 'var(--t-md)', fontWeight: 700 }} value={target} onChange={(e) => setTarget(e.target.value)} />
          {['buyers', 'new_buyers', 'reactivate', 'new_retailers'].includes(goal) && (
            <label style={{ fontSize: 'var(--t-sm)' }}>A retailer counts from a bill of ₹ <input className="pb-input pb-num" style={{ width: 90 }} placeholder="any" value={minBill} onChange={(e) => setMinBill(e.target.value)} /></label>
          )}
          {['buyers', 'new_buyers'].includes(goal) && <label style={{ fontSize: 'var(--t-sm)' }}>and at least <input className="pb-input pb-num" style={{ width: 70 }} placeholder="any" value={minQty} onChange={(e) => setMinQty(e.target.value)} /> units</label>}
          {goal === 'reactivate' && <label style={{ fontSize: 'var(--t-sm)' }}>No bill for <input className="pb-input pb-num" style={{ width: 70 }} value={dormant} onChange={(e) => setDormant(e.target.value)} /> days before the task starts</label>}
        </div>
      ))}

      {section('4 · Who and when', (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <Btn small onClick={() => setWho(who.size === people.length ? new Set() : new Set(people.map((p) => p.id)))}>{who.size === people.length && people.length ? 'Nobody' : 'Everyone below'}</Btn>
            {people.map((p) => (
              <label key={p.id} className="pb-btn pb-btn-sm" style={{ cursor: 'pointer', background: who.has(p.id) ? 'var(--accent-soft-2)' : undefined, borderColor: who.has(p.id) ? 'var(--accent-line)' : undefined }}>
                <input type="checkbox" checked={who.has(p.id)} onChange={() => { const s = new Set(who); if (s.has(p.id)) s.delete(p.id); else s.add(p.id); setWho(s); }} style={{ display: 'none' }} />{p.name}{p.hint ? <span style={{ marginLeft: 6, color: 'var(--text-4)', fontSize: 'var(--t-micro)' }}>{p.hint.replace(/^(Senior )?Salesman( · )?/, '')}</span> : p.login && people.filter((o) => o.name === p.name).length > 1 ? ` (${p.login})` : ''}
              </label>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {firms.length > 1 && <select className="pb-input" value={firmPick} onChange={(e) => setFirmPick(e.target.value)} aria-label="Company">{firms.map((f) => <option key={f} value={f}>{f}</option>)}</select>}
            {pickedFirms.length > 1 && <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--warn)' }}>The salesmen you picked work in different companies; each task is counted from {firmPick}'s bills.</span>}
            <input type="date" className="pb-input" value={from} onChange={(e) => setFrom(e.target.value)} />
            <span style={{ color: 'var(--text-3)' }}>to</span>
            <input type="date" className="pb-input" value={to} onChange={(e) => setTo(e.target.value)} />
            <span style={{ fontSize: 'var(--t-sm)', marginLeft: 8 }}>Points</span>
            <input className="pb-input pb-num" style={{ width: 80 }} value={points} onChange={(e) => setPoints(e.target.value)} />
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 'var(--t-sm)' }}>
            <input type="checkbox" checked={confirmFirst} disabled={goal === 'new_retailers'} onChange={(e) => setConfirmFirst(e.target.checked)} />
            The accountant confirms each retailer before it counts{goal === 'new_retailers' ? ' (always, for new retailers)' : ''}
          </label>
        </>
      ))}

      <div style={{ display: 'grid', gap: 8 }}>
        <input className="pb-input" placeholder={sentence} value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className="pb-input" placeholder="A note for the salesman (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: 12, borderRadius: 12, background: 'var(--surface-2)' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 700 }}>{title.trim() || sentence}</div>
          <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{who.size ? `${who.size} ${who.size === 1 ? 'salesman' : 'salesmen'}, each on their own retailers` : 'Pick who'} · {points} points each · counted from Tally bills, never a bill between our own firms</div>
        </div>
        <Btn tone="primary" disabled={!ok || busy} onClick={() => void make()}>{busy ? 'Giving…' : 'Give the task'}</Btn>
      </div>
    </section>
  );
}


export function TaskBoard({ firm, firms }: { firm: string; firms: string[] }) {
  const [rows, setRows] = useState<Task[] | null>(null);
  const [making, setMaking] = useState(false);
  const [view, setView] = useState<'Active' | 'all'>('Active');
  const load = () => get<{ rows: Task[] }>(`/product-tasks?firm=${encodeURIComponent(firm)}`).then((r) => setRows(r.rows)).catch((e) => toast((e as Error).message, 'bad'));
  useEffect(() => { void load(); }, [firm]); // eslint-disable-line react-hooks/exhaustive-deps
  const cancel = async (t: Task) => { try { await post(`/product-tasks/${t.id}/cancel`, {}); toast('Cancelled.'); void load(); } catch (e) { toast((e as Error).message, 'bad'); } };
  const list = (rows || []).filter((t) => view === 'all' || t.status === 'Active');
  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <Toasts />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        {!making && <Btn tone="primary" onClick={() => setMaking(true)}>+ New task</Btn>}
        <Seg value={view} onChange={setView} options={[{ key: 'Active', label: 'Running' }, { key: 'all', label: 'All' }]} />
      </div>
      {making && <TaskBuilder firm={firm} firms={firms} onClose={() => setMaking(false)} onMade={() => { setMaking(false); void load(); }} />}
      {!rows ? <Spinner /> : !list.length ? <Empty title="No tasks running" sub="Give one: new buyers for a product, open new retailers, bring back those who stopped buying…" /> : (
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>{list.map((t) => <TaskCard key={t.id} task={t} onCancel={() => void cancel(t)} />)}</div>
      )}
    </div>
  );
}


interface Confirmation { task_id: number; party: string; status: string; first_date: string | null; value: number | null; title: string; assigned_to_name: string; firm: string; decided_by: string | null; note: string | null }
export function ConfirmRetailers() {
  const [rows, setRows] = useState<Confirmation[] | null>(null);
  const [status, setStatus] = useState<'pending' | 'confirmed' | 'rejected'>('pending');
  const load = () => get<{ rows: Confirmation[] }>(`/product-tasks-confirmations?status=${status}`).then((r) => setRows(r.rows)).catch((e) => toast((e as Error).message, 'bad'));
  useEffect(() => { setRows(null); void load(); }, [status]); // eslint-disable-line react-hooks/exhaustive-deps
  const decide = async (c: Confirmation, next: 'confirmed' | 'rejected' | 'pending') => {
    try { await post(`/product-tasks/${c.task_id}/confirm`, { party: c.party, status: next }); toast(next === 'confirmed' ? `${c.party} counts for ${c.assigned_to_name}.` : next === 'rejected' ? `${c.party} will not count.` : 'Put back to decide later.'); void load(); } catch (e) { toast((e as Error).message, 'bad'); }
  };
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <Toasts />
      <div className="pb-note">A salesman’s new retailer counts for his task only after you confirm it is a genuinely new shop -- not an old customer under a new ledger, a duplicate, or a one-off cash bill.</div>
      <Seg value={status} onChange={setStatus} options={[{ key: 'pending', label: 'To confirm' }, { key: 'confirmed', label: 'Confirmed' }, { key: 'rejected', label: 'Not counted' }]} />
      {!rows ? <Spinner /> : !rows.length ? <Empty title={status === 'pending' ? 'Nothing to confirm' : 'None here'} /> : (
        <section className="pb-card" style={{ overflow: 'hidden' }}>
          <table className="pb-table">
            <thead><tr><th>Retailer</th><th>First bill</th><th className="num">Billed</th><th>Salesman · task</th><th /></tr></thead>
            <tbody>{rows.map((c) => (
              <tr key={`${c.task_id}|${c.party}`}>
                <td><b>{c.party}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{c.firm}</div></td>
                <td>{show(c.first_date)}</td>
                <td className="num">{c.value != null ? rs(c.value) : '—'}</td>
                <td>{c.assigned_to_name}<div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{c.title}</div></td>
                <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                  {status === 'pending' ? <><Btn small tone="primary" onClick={() => void decide(c, 'confirmed')}>Confirm</Btn> <Btn small onClick={() => void decide(c, 'rejected')}>Not new</Btn></>
                    : <><span className="dim" style={{ fontSize: 'var(--t-tiny)', marginRight: 8 }}>by {c.decided_by}</span><Btn small tone="ghost" onClick={() => void decide(c, 'pending')}>Undo</Btn></>}
                </td>
              </tr>
            ))}</tbody>
          </table>
        </section>
      )}
    </div>
  );
}
