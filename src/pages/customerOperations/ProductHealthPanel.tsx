import { indiaIsoDate } from '../../utils/indiaDate';
import React, { useEffect, useMemo, useRef, useState } from 'react';

function useShowOnOpen(dep: unknown) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => { try { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch {  } }, [dep]);
  return ref;
}
import { FirmSeg } from '../expenses/look';
import { ownBrand, useCompany, useHasOwnBrand } from '../../app/company';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';


type Row = Record<string, any>;
type View = 'service' | 'family' | 'model' | 'town' | 'shop' | 'centre' | 'months' | 'sheet';

const today = () => indiaIsoDate();
const toYmd = (iso: string) => iso.replace(/-/g, '');
const fromYmd = (y?: string | null) => (y && y.length === 8 ? `${y.slice(6, 8)}-${y.slice(4, 6)}-${y.slice(0, 4)}` : '—');
const inr = (n: any) => (n == null ? '—' : `₹${Math.round(Number(n)).toLocaleString('en-IN')}`);
const big = (n: number) => (n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(2)} lakh` : inr(n));
const num = (n: any) => (n == null ? '—' : Math.round(Number(n)).toLocaleString('en-IN'));
const tone = (v: any, warn: number, bad: number) => (v == null ? 'var(--text-3)' : v >= bad ? 'var(--bad, #b42318)' : v >= warn ? 'var(--warn, #b7791f)' : 'var(--good, #2f855a)');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthName = (m: string) => `${MONTHS[Number(m.slice(4, 6)) - 1]} ${m.slice(2, 4)}`;
const shopName = (s: string) => String(s || '').replace(/^\d+\s+/, '');

async function call(path: string, init?: RequestInit) {
  const token = getToken();
  const res = await fetch(`/api/customer-operations${path}`, { ...init, headers: { ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 403) throw new Error('Only the office team that runs the Service desk can see Product health.');
  if (!res.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}

const PERIODS: Array<[string, string, () => [string, string]]> = [
  ['sheet', 'Since the complaint sheet began', () => ['2025-09-17', today()]],
  ['fy', 'This year (from 1 Apr)', () => { const d = new Date(); const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; return [`${y}-04-01`, today()]; }],
  ['12m', 'Last 12 months', () => { const d = new Date(); d.setFullYear(d.getFullYear() - 1); return [indiaIsoDate(d), today()]; }],
  ['90d', 'Last 3 months', () => { const d = new Date(); d.setDate(d.getDate() - 90); return [indiaIsoDate(d), today()]; }],
];

const fewSold = (r: Row) => (Number(r.soldQ) || 0) < 20 && ((Number(r.replQ) || 0) > 0 || (Number(r.units) || 0) > 0);
const FewSold = () => <span className="text-[11px]" style={{ color: 'var(--text-3)' }} title="Fewer than 20 sold in these dates, so a rate would mislead. Choose longer dates.">few sold</span>;

type Col = { key: string; label: string; num?: boolean; render?: (r: Row) => React.ReactNode; title?: string };
const C = {
  sold: { key: 'soldQ', label: 'Sold', num: true, render: (r: Row) => num(r.soldQ) },
  replQ: { key: 'replQ', label: 'Replaced', num: true, render: (r: Row) => num(r.replQ), title: 'Pieces on replacement notes in Tally' },
  repl100: { key: 'replPer100', label: 'Replaced /100', num: true, render: (r: Row) => (fewSold(r) ? <FewSold /> : <b style={{ color: tone(r.replPer100, 5, 8) }}>{r.replPer100 ?? '—'}</b>), title: 'Replaced for every 100 sold' },
  units: { key: 'units', label: 'Complaints', num: true, render: (r: Row) => (r.units ? num(r.units) : <span style={{ color: 'var(--text-3)' }}>—</span>), title: 'Pieces with a service complaint (installations not counted)' },
  c100: { key: 'complaintsPer100', label: 'Complaints /100', num: true, render: (r: Row) => (fewSold(r) && r.units ? <FewSold /> : <b style={{ color: tone(r.complaintsPer100, 5, 10) }}>{r.units ? (r.complaintsPer100 ?? '—') : '—'}</b>) },
  swapped: { key: 'swapped', label: 'Swapped', num: true, render: (r: Row) => num(r.swapped), title: 'Service jobs closed by giving a new piece (tag)' },
  repaired: { key: 'repaired', label: 'Repaired', num: true, render: (r: Row) => num(r.repaired) },
  cost: { key: 'cost', label: 'Total cost', num: true, render: (r: Row) => inr(r.cost), title: 'Replacement value + centre fee for every finished visit' },
  cpp: { key: 'costPerPiece', label: 'Cost per piece sold', num: true, render: (r: Row) => inr(r.costPerPiece) },
  cpct: { key: 'costPctOfSales', label: 'Cost % of sales', num: true, render: (r: Row) => <b style={{ color: tone(r.costPctOfSales, 5, 8) }}>{r.costPctOfSales == null ? '—' : `${r.costPctOfSales}%`}</b> },
  replV: { key: 'replV', label: 'Replaced value', num: true, render: (r: Row) => inr(r.replV) },
  mostly: { key: 'mostly', label: 'Mostly', render: (r: Row) => <span className="text-xs" style={{ color: 'var(--text-3)' }}>{r.mostly || ''}</span> },
};

function Table({ rows, cols, onOpen, open, initialSort = 'cost', empty = 'Nothing here for these dates.' }: { rows: Row[]; cols: Col[]; onOpen?: (r: Row) => void; open?: string | null; initialSort?: string; empty?: string }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: initialSort, dir: -1 });
  const [limit, setLimit] = useState(60);
  const sorted = useMemo(() => [...rows].sort((a, b) => {
    const x = a[sort.key], y = b[sort.key];
    if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
    return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort.dir;
  }), [rows, sort]);
  if (!rows.length) return <p className="p-4 text-sm" style={{ color: 'var(--text-3)' }}>{empty}</p>;
  return (
    <div className="overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-[var(--surface-2)] text-left text-xs text-[var(--text-3)]">
          <tr>{cols.map((c) => (
            <th key={c.key} title={c.title} className={`cursor-pointer select-none p-2 ${c.num ? 'text-right' : ''}`} onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : (c.num ? -1 : 1) }))}>
              {c.label}{sort.key === c.key ? (sort.dir === -1 ? ' ↓' : ' ↑') : ''}
            </th>))}</tr>
        </thead>
        <tbody>{sorted.slice(0, limit).map((r) => (
          <tr key={r.key} className={`border-t border-[var(--border)] ${onOpen ? 'cursor-pointer hover:bg-[var(--surface-2)]' : ''}`} style={open === r.key ? { background: 'var(--surface-2)' } : undefined} onClick={() => onOpen?.(r)}>
            {cols.map((c) => <td key={c.key} className={`p-2 ${c.num ? 'text-right tabular-nums whitespace-nowrap' : ''}`}>{c.render ? c.render(r) : r[c.key]}</td>)}
          </tr>))}</tbody>
      </table>
      {sorted.length > limit && <button className="btn-outline m-2 text-xs" onClick={() => setLimit((n) => n + 100)}>Show more ({sorted.length - limit} left)</button>}
    </div>
  );
}

function MonthBars({ months, family }: { months: Row[]; family: string }) {
  const list = months.filter((m) => m.family === family);
  if (!list.length) return <p className="p-4 text-sm" style={{ color: 'var(--text-3)' }}>No sales or complaints for this product in these dates.</p>;
  const all = [...new Set(list.map((m) => m.month))].sort();
  const max = Math.max(1, ...list.map((m) => Math.max(m.sold, m.replaced * 4, m.complaints * 4)));
  return (
    <div className="overflow-auto p-3">
      <div className="flex items-end gap-1" style={{ minWidth: all.length * 46 }}>
        {all.map((m) => { const r = list.find((x) => x.month === m) || { sold: 0, replaced: 0, complaints: 0 }; return (
          <div key={m} className="flex-1 text-center text-[11px]" style={{ minWidth: 42 }}>
            <div className="flex items-end justify-center gap-[2px]" style={{ height: 130 }}>
              <span title={`sold ${r.sold}`} style={{ width: 10, height: `${(r.sold / max) * 100}%`, background: '#9ca3af', borderRadius: '3px 3px 0 0' }} />
              <span title={`replaced ${r.replaced}`} style={{ width: 10, height: `${((r.replaced * 4) / max) * 100}%`, background: '#d97706', borderRadius: '3px 3px 0 0' }} />
              <span title={`complaints ${r.complaints}`} style={{ width: 10, height: `${((r.complaints * 4) / max) * 100}%`, background: '#b42318', borderRadius: '3px 3px 0 0' }} />
            </div>
            <div className="tabular-nums" style={{ color: 'var(--text-2, #4b5563)' }}>{r.sold}</div>
            <div className="tabular-nums" style={{ color: '#d97706' }}>{r.replaced}</div>
            <div className="tabular-nums font-semibold" style={{ color: '#b42318' }}>{r.complaints}</div>
            <div style={{ color: 'var(--text-3)' }}>{monthName(m)}</div>
          </div>); })}
      </div>
      <p className="mt-2 text-xs" style={{ color: 'var(--text-3)' }}>
        <span style={{ color: '#6b7280' }}>■</span> sold &nbsp; <span style={{ color: '#d97706' }}>■</span> replaced in Tally &nbsp; <span style={{ color: '#b42318' }}>■</span> service complaints. Replaced and complaints are drawn 4× taller so they show.
      </p>
    </div>
  );
}

function ServiceProducts({ data, firm, open, onOpen, onSaved }: { data: Row; firm: string; open: string | null; onOpen: (r: Row) => void; onSaved: () => void }) {
  const [editing, setEditing] = useState<Row | null>(null);
  const rows: Row[] = data.serviceProducts || [], own = useHasOwnBrand() ? ownBrand() : '';
  return (
    <div className="space-y-3">
      <div className="card overflow-hidden">
        <div className="border-b border-[var(--border)] p-3 text-xs" style={{ color: 'var(--text-3)' }}>
          The products in the Service app, each with the {own} items in Tally it stands for. Complaints are the ones filed in the Service app for that exact product. <b>Linked items</b> marked "suggested" were matched by name — press <b>Links</b> to check or change them. Tap a row to see its jobs and replacement notes.
        </div>
        <Table rows={rows} open={open} onOpen={onOpen} initialSort="jobs" empty="No Service products yet." cols={[
          { key: 'name', label: 'Service product', render: (r) => <div><b>{r.name}</b>{r.category && r.category.trim().length > 3 && !/^(explicit)$/i.test(r.category.trim()) && r.category.trim().toLowerCase() !== String(r.name).trim().toLowerCase() ? <div className="text-[11px]" style={{ color: 'var(--text-3)' }}>{r.category}</div> : null}</div> },
          { key: 'linkedCount', label: 'Linked Tally items', render: (r) => (
            <div className="flex items-center gap-2">
              <span className="text-xs" title={r.linked.map(shopName).join(', ')}>{r.linked.length ? `${r.linked.length} item${r.linked.length === 1 ? '' : 's'}` : <b style={{ color: 'var(--bad, #b42318)' }}>none</b>}{r.suggested && r.linked.length ? <span className="chip ml-1" style={{ fontSize: 11 }}>suggested</span> : null}</span>
              <button className="btn-outline text-[11px]" onClick={(e) => { e.stopPropagation(); setEditing(r); }}>Links</button>
            </div>) },
          C.sold, C.replQ, C.repl100,
          { key: 'jobs', label: 'Complaints', num: true, render: (r) => num(r.jobs) },
          C.c100, C.swapped, C.repaired,
          { key: 'pending', label: 'Open', num: true, render: (r) => num(r.pending) },
          { key: 'medianDays', label: 'Median days', num: true, render: (r) => <b style={{ color: tone(r.medianDays, 7, 10) }}>{r.medianDays ?? '—'}</b> },
          C.cost, C.cpp, C.cpct,
        ]} />
      </div>
      {editing && <LinkEditor product={editing} choices={data.itemChoices || []} firm={firm} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onSaved(); }} />}
    </div>
  );
}

function LinkEditor({ product, choices, firm, onClose, onSaved }: { product: Row; choices: Row[]; firm: string; onClose: () => void; onSaved: () => void }) {
  const showRef = useShowOnOpen(product.id);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(product.linked));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return choices.filter((c) => picked.has(c.item) || !words.length || words.every((w) => `${c.item} ${c.family}`.toLowerCase().includes(w)))
      .sort((a, b) => Number(picked.has(b.item)) - Number(picked.has(a.item)) || a.family.localeCompare(b.family) || b.sold - a.sold);
  }, [choices, q, picked]);
  const toggle = (item: string) => setPicked((p) => { const n = new Set(p); if (n.has(item)) n.delete(item); else n.add(item); return n; });
  const save = async (items: string[]) => {
    setBusy(true); setError('');
    try { await call('/product-health/product-links', { method: 'POST', body: JSON.stringify({ firm, productId: product.id, items }) }); onSaved(); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  };
  return (
    <div ref={showRef} className="card overflow-hidden" style={{ borderColor: 'var(--accent, #5b3fd6)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] p-3">
        <div><div className="text-xs" style={{ color: 'var(--text-3)' }}>Items in Tally that "{product.name}" stands for</div><div className="font-semibold">{picked.size} ticked{product.suggested ? ' · now showing the suggestion' : ''}</div></div>
        <div className="flex flex-wrap gap-2">
          <input className="input w-56" placeholder="Search items (e.g. rapido 1200)" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn-primary text-xs" disabled={busy} onClick={() => save([...picked])}>{busy ? 'Saving…' : 'Save links'}</button>
          {!product.suggested && <button className="btn-outline text-xs" disabled={busy} onClick={() => save([])} title="Forget the saved links and use the name match again">Use suggestion</button>}
          <button className="btn-outline text-xs" onClick={onClose}>Cancel</button>
        </div>
      </div>
      {error && <p className="p-3 text-xs text-red-700">{error}</p>}
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-xs"><thead className="bg-[var(--surface-2)] text-left text-[var(--text-3)]"><tr><th className="p-1.5"></th><th className="p-1.5">Tally item</th><th className="p-1.5">Type</th><th className="p-1.5 text-right">Sold</th><th className="p-1.5 text-right">Replaced</th></tr></thead>
          <tbody>{shown.slice(0, 250).map((c) => (
            <tr key={c.item} className="cursor-pointer border-t border-[var(--border)] hover:bg-[var(--surface-2)]" onClick={() => toggle(c.item)}>
              <td className="p-1.5"><input type="checkbox" readOnly checked={picked.has(c.item)} /></td><td className="p-1.5">{shopName(c.item)}</td><td className="p-1.5">{c.family}</td><td className="p-1.5 text-right">{num(c.sold)}</td><td className="p-1.5 text-right">{num(c.replaced)}</td>
            </tr>))}</tbody></table>
        {shown.length > 250 && <p className="p-2 text-xs" style={{ color: 'var(--text-3)' }}>Showing 250 of {shown.length} — search to narrow.</p>}
      </div>
    </div>
  );
}

function Detail({ query, focus, onClose }: { query: string; focus: { kind: string; key: string; label: string }; onClose: () => void }) {
  const showRef = useShowOnOpen(`${focus.kind}:${focus.key}`);
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setData(null); setError('');
    call(`/product-health?${query}&focusKind=${encodeURIComponent(focus.kind)}&focusKey=${encodeURIComponent(focus.key)}`).then((b) => setData(b.detail)).catch((e) => setError(e.message));
  }, [query, focus.kind, focus.key]);
  const mini = (title: string, list: Row[]) => (list?.length ? <div><div className="mb-1 text-xs font-semibold">{title}</div>{list.map((x) => <div key={x.name} className="flex justify-between gap-2 text-xs"><span className="break-words">{shopName(x.name)}</span><span className="tabular-nums">{num(x.qty)}</span></div>)}</div> : null);
  return (
    <div ref={showRef} className="card mt-3 overflow-hidden" style={{ borderColor: 'var(--accent, #5b3fd6)' }}>
      <div className="flex items-center justify-between border-b border-[var(--border)] p-3">
        <div><div className="text-xs" style={{ color: 'var(--text-3)' }}>Behind the numbers</div><div className="font-semibold">{focus.label}</div></div>
        <button className="btn-outline text-xs" onClick={onClose}>Close</button>
      </div>
      {error && <p className="p-3 text-sm text-red-700">{error}</p>}
      {!data && !error && <p className="p-3 text-sm" style={{ color: 'var(--text-3)' }}>Loading…</p>}
      {data && (<div className="space-y-4 p-3">
        <div className="grid gap-4 md:grid-cols-3">{mini('Sold most (pieces)', data.soldByModel)}{mini('Bought most (pieces)', data.soldByShop)}{mini('Replaced most (pieces)', data.replacedByModel)}</div>
        <div>
          <div className="mb-1 text-sm font-semibold">Replacement notes in Tally ({data.replacements.length}{data.replacements.length >= 300 ? '+' : ''})</div>
          {data.replacements.length ? <div className="max-h-80 overflow-auto"><table className="w-full text-xs"><thead className="bg-[var(--surface-2)] text-left text-[var(--text-3)]"><tr><th className="p-1.5">Date</th><th className="p-1.5">Note</th><th className="p-1.5">Shop</th><th className="p-1.5">Town</th><th className="p-1.5">Item</th><th className="p-1.5 text-right">Pcs</th><th className="p-1.5 text-right">Value</th></tr></thead>
            <tbody>{data.replacements.map((r: Row, i: number) => <tr key={i} className="border-t border-[var(--border)]"><td className="p-1.5 whitespace-nowrap">{fromYmd(r.date)}</td><td className="p-1.5 whitespace-nowrap">{r.company} {r.note}</td><td className="p-1.5">{shopName(r.shop) || '—'}</td><td className="p-1.5">{r.town || '—'}</td><td className="p-1.5">{shopName(r.item)}</td><td className="p-1.5 text-right">{num(r.qty)}</td><td className="p-1.5 text-right">{inr(r.value)}</td></tr>)}</tbody></table></div>
            : <p className="text-xs" style={{ color: 'var(--text-3)' }}>None in these dates.</p>}
        </div>
        <div>
          <div className="mb-1 text-sm font-semibold">Service jobs ({data.jobs.length}{data.jobs.length >= 300 ? '+' : ''})</div>
          {data.jobs.length ? <div className="max-h-96 overflow-auto"><table className="w-full text-xs"><thead className="bg-[var(--surface-2)] text-left text-[var(--text-3)]"><tr><th className="p-1.5">Date</th><th className="p-1.5">Centre</th><th className="p-1.5">Customer</th><th className="p-1.5">Shop</th><th className="p-1.5">Town</th><th className="p-1.5">Product</th><th className="p-1.5">What happened</th><th className="p-1.5">Days</th></tr></thead>
            <tbody>{data.jobs.map((j: Row, i: number) => { const days = j.resolved && j.date ? Math.round((Date.parse(fromYmd(j.resolved).split('-').reverse().join('-')) - Date.parse(fromYmd(j.date).split('-').reverse().join('-'))) / 864e5) : null; return (
              <tr key={i} className="border-t border-[var(--border)]" title={j.remark || ''}><td className="p-1.5 whitespace-nowrap">{fromYmd(j.date)}{j.source === 'app' ? ' · app' : ''}</td><td className="p-1.5">{j.centre || '—'}</td><td className="p-1.5">{j.customer || '—'}</td><td className="p-1.5">{shopName(j.shop) || '—'}</td><td className="p-1.5">{j.town || '—'}</td><td className="p-1.5">{j.product}</td>
                <td className="p-1.5">{j.install ? 'Installation' : j.outcome}{j.part ? ` · ${j.part}` : ''}{j.remark && !j.install ? <span style={{ color: 'var(--text-3)' }}> — {j.remark}</span> : null}</td><td className="p-1.5 text-right">{days != null && days >= 0 ? days : '—'}</td></tr>); })}</tbody></table></div>
            : <p className="text-xs" style={{ color: 'var(--text-3)' }}>{focus.kind === 'model' ? 'Complaints are kept by product type, not by model — open the product type to see its jobs.' : 'None in these dates.'}</p>}
        </div>
      </div>)}
    </div>
  );
}

export default function ProductHealthPanel({ firm }: { firm: string }) {
  const [period, setPeriod] = useState('sheet');
  const [range, setRange] = useState<[string, string]>(PERIODS[0][2]());
  const [company, setCompany] = useState('all');
  const hasOwn = useHasOwnBrand();
  const firmCount = useCompany((s) => s.firms.filter((f) => !f.hidden).length);
  const [fee, setFee] = useState(() => useCompany.getState().profile.service.feeTown);
  const [view, setView] = useState<View>('service');
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState<{ kind: string; key: string; label: string } | null>(null);
  const [monthFamily, setMonthFamily] = useState('Induction');
  const [upload, setUpload] = useState<{ busy: boolean; msg: string; error: string }>({ busy: false, msg: '', error: '' });

  const query = `firm=${encodeURIComponent(firm)}&from=${toYmd(range[0])}&to=${toYmd(range[1])}&company=${company}&fee=${fee}`;
  const load = () => { setBusy(true); setError(''); call(`/product-health?${query}`).then((b) => setData(b)).catch((e) => setError(e.message)).finally(() => setBusy(false)); };
  useEffect(() => { if (firm && firm !== '__combined__') load(); }, [query]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setFocus(null); }, [view, query]);

  const sendSheet = async (file?: File | null) => {
    if (!file) return;
    setUpload({ busy: true, msg: '', error: '' });
    const form = new FormData(); form.append('file', file);
    try {
      const r = await call(`/product-health/complaint-sheet?firm=${encodeURIComponent(firm)}`, { method: 'POST', body: form });
      setUpload({ busy: false, error: '', msg: `Loaded ${num(r.imported)} complaints from the "${r.sheet}" tab (${fromYmd(r.from)} to ${fromYmd(r.to)})${r.replaced ? `, replacing the ${num(r.replaced)} loaded before` : ''}.${r.skipped ? ` ${r.skipped} lines had no date or product and were skipped.` : ''}` });
      load();
    } catch (e: any) { setUpload({ busy: false, msg: '', error: e.message }); }
  };

  if (!firm || firm === '__combined__') return <div className="card p-4 text-sm">Choose a company to see Product health.</div>;
  const t = data?.total;
  const open = (kind: string, label: (r: Row) => string) => (r: Row) => setFocus((f) => (f && f.kind === kind && f.key === r.key ? null : { kind, key: r.key, label: label(r) }));
  const families: string[] = data ? data.families.map((f: Row) => f.key) : [];

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-3 p-3">
        <label className="text-xs"><div className="mb-1" style={{ color: 'var(--text-3)' }}>Dates</div>
          <select className="input" value={period} onChange={(e) => { setPeriod(e.target.value); const p = PERIODS.find((x) => x[0] === e.target.value); if (p) setRange(p[2]()); }}>
            {PERIODS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}<option value="custom">Choose dates…</option>
          </select></label>
        {period === 'custom' && <>
          <label className="text-xs"><div className="mb-1" style={{ color: 'var(--text-3)' }}>From</div><input type="date" className="input" value={range[0]} onChange={(e) => setRange([e.target.value, range[1]])} /></label>
          <label className="text-xs"><div className="mb-1" style={{ color: 'var(--text-3)' }}>To</div><input type="date" className="input" value={range[1]} onChange={(e) => setRange([range[0], e.target.value])} /></label>
        </>}
        {firmCount > 1 && <div className="text-xs"><div className="mb-1" style={{ color: 'var(--text-3)' }}>Company</div><FirmSeg value={company} onChange={setCompany} /></div>}
        <label className="text-xs" title="What a service centre is paid for one visit. Complaints closed in the app use their own fee."><div className="mb-1" style={{ color: 'var(--text-3)' }}>Centre fee per visit (₹)</div>
          <input type="number" min={0} max={5000} step={10} className="input w-28" value={fee} onChange={(e) => setFee(Math.max(0, Math.min(5000, Number(e.target.value) || 0)))} /></label>
        {busy && <span className="text-xs" style={{ color: 'var(--text-3)' }}>Working it out…</span>}
      </div>

      {error && <div className="card p-3 text-sm text-red-700">{error}</div>}
      {data?.loading?.length > 0 && <div className="card p-3 text-xs" style={{ color: 'var(--text-3)' }}>Still opening older books ({data?.loading.join(', ')}). Their bills will be added in a minute — press reload then.</div>}

      {t && data && (<>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            [hasOwn ? `${ownBrand()} products sold` : 'Products sold', big(t.soldV), `${num(t.soldQ)} pieces`, 'var(--text)'],
            ['Given back as replacements', big(t.replV), `${num(t.replQ)} pieces · ${t.replPctOfSales ?? '—'}% of sales`, tone(t.replPctOfSales, 3, 5)],
            ['Service complaints', num(t.units), `pieces, + ${num(t.installs)} installations`, 'var(--text)'],
            ['Total after-sales cost', big(t.cost), `${t.costPctOfSales ?? '—'}% of sales · repair fees ${big(t.fees)}${t.expectedFees ? ` · about ${big(t.expectedFees)} more when open jobs are done` : ''}${t.installFees ? ` · installation fees ${big(t.installFees)} kept apart` : ''}`, tone(t.costPctOfSales, 4, 6)],
          ].map(([label, value, sub, color]) => (
            <div key={label} className="card p-3"><div className="text-xs" style={{ color: 'var(--text-3)' }}>{label}</div><div className="mt-1 text-2xl font-semibold tabular-nums" style={{ color }}>{value}</div><div className="text-xs" style={{ color: 'var(--text-3)' }}>{sub}</div></div>
          ))}
        </div>
        {data.corrections?.notes > 0 && <div className="card p-3 text-xs" style={{ borderLeft: '4px solid var(--warn, #b7791f)' }}>
          <b>{data.corrections.notes} "replacement" notes ({num(data.corrections.units)} pieces, {inr(data.corrections.value)}) only undo a wrong bill</b> — each gives back a whole sales bill of the same shop within 45 days. They are left out of every number here. <span style={{ color: 'var(--text-3)' }}>{data.corrections.list.slice(0, 8).map((c: Row) => `${c.company} ${c.note} (${shopName(c.shop)})`).join(' · ')}</span>
        </div>}
      </>)}

      <div className="flex flex-wrap gap-2">
        {([['service', 'Service products'], ['family', 'Products'], ['model', 'Models'], ['town', 'Towns'], ['shop', 'Shops'], ['centre', 'Service centres'], ['months', 'Month by month'], ['sheet', 'Complaint sheet']] as const).map(([id, label]) =>
          <button key={id} className={view === id ? 'btn-primary text-xs' : 'btn-outline text-xs'} onClick={() => setView(id)}>{label}</button>)}
      </div>

      {data && view === 'service' && <ServiceProducts data={data} firm={firm} open={focus?.kind === 'serviceProduct' ? focus.key : null} onOpen={(r) => setFocus((f) => (f && f.kind === 'serviceProduct' && f.key === r.key ? null : { kind: 'serviceProduct', key: r.key, label: r.name }))} onSaved={load} />}
      {data && view !== 'sheet' && view !== 'months' && view !== 'service' && (
        <div className="card overflow-hidden">
          <div className="border-b border-[var(--border)] p-3 text-xs" style={{ color: 'var(--text-3)' }}>
            {view === 'family' && 'Cost = replacement value in Tally + the centre fee for every finished visit. Irons, kettles and rods are swapped at the shop and never reach a centre, so their whole cost is in Tally. Tap a product to see its notes and jobs.'}
            {view === 'model' && 'Each Tally item: pieces sold against pieces replaced. A model replaced far more often than its twins points to a bad batch or supplier.'}
            {view === 'town' && `Towns come from each shop's Tally address (the Geo page's reading). ${num(t?.piecesTownUnknown)} pieces went to shops whose address names no known town.`}
            {view === 'shop' && `Shops with replacements or complaints. Complaint-sheet shop names are matched to Tally shops by name and town (${num(t?.shopsMatched)} of ${num(t?.jobsWithShop)} jobs matched). A shop with replacements but no sales here needs a look.`}
            {view === 'centre' && 'From the complaint sheet and the app. Swap share = jobs closed by giving a new piece. Days = complaint to resolve date.'}
          </div>
          {view === 'family' && <Table rows={data.families} open={focus?.key} onOpen={open('family', (r) => r.key)} cols={[{ key: 'key', label: 'Product', render: (r) => <b>{r.key}</b> }, C.sold, { key: 'avgPrice', label: 'Avg price', num: true, render: (r) => inr(r.avgPrice) }, C.replQ, C.repl100, C.units, C.c100, C.swapped, C.repaired, { key: 'installs', label: 'Installs', num: true, render: (r) => num(r.installs) }, C.cost, C.cpp, C.cpct]} />}
          {view === 'model' && <Table rows={data.models} open={focus?.key} initialSort="replV" onOpen={open('model', (r) => shopName(r.key))} cols={[{ key: 'key', label: 'Model', render: (r) => shopName(r.key) }, { key: 'family', label: 'Type', render: (r) => <span className="text-xs">{r.family}</span> }, C.sold, C.replQ, C.repl100, C.replV, { key: 'soldV', label: 'Sold value', num: true, render: (r) => inr(r.soldV) }]} />}
          {view === 'town' && <Table rows={data.towns} open={focus?.key} onOpen={open('town', (r) => r.key)} cols={[{ key: 'key', label: 'Town', render: (r) => <b>{r.key}</b> }, C.sold, { key: 'shops', label: 'Shops', num: true, render: (r) => num(r.shops) }, C.replQ, C.repl100, C.units, C.c100, C.swapped, C.cost, C.cpct, C.mostly]} />}
          {view === 'shop' && <Table rows={data.shops} open={focus?.key} onOpen={open('shop', (r) => shopName(r.key))} cols={[{ key: 'key', label: 'Shop', render: (r) => shopName(r.key) }, { key: 'company', label: 'Co.', render: (r) => <span className="text-xs">{r.company || ''}</span> }, { key: 'town', label: 'Town' }, C.sold, C.replQ, C.repl100, C.units, C.replV, C.cost, C.mostly]} />}
          {view === 'centre' && <Table rows={data.centres} open={focus?.key} initialSort="jobs" onOpen={open('centre', (r) => r.key)} cols={[{ key: 'key', label: 'Centre', render: (r) => <b>{r.key}</b> }, { key: 'jobs', label: 'Jobs', num: true, render: (r) => num(r.jobs) }, { key: 'installs', label: 'Installs', num: true, render: (r) => num(r.installs) }, C.swapped, C.repaired, { key: 'swapShare', label: 'Swap share', num: true, render: (r) => <b style={{ color: tone(r.swapShare, 25, 33) }}>{r.swapShare == null ? '—' : `${r.swapShare}%`}</b> }, { key: 'medianDays', label: 'Median days', num: true, render: (r) => <b style={{ color: tone(r.medianDays, 7, 10) }}>{r.medianDays ?? '—'}</b> }, { key: 'closedIn3Days', label: 'Closed in 3 days', num: true, render: (r) => (r.closedIn3Days == null ? '—' : `${r.closedIn3Days}%`) }, { key: 'pending', label: 'Pending', num: true, render: (r) => num(r.pending) }, { key: 'fees', label: 'Fees', num: true, render: (r) => inr(r.fees) }, C.mostly]} />}
        </div>
      )}

      {data && view === 'months' && (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] p-3">
            <span className="text-xs" style={{ color: 'var(--text-3)' }}>Product</span>
            <select className="input" value={monthFamily} onChange={(e) => setMonthFamily(e.target.value)}>{families.map((f) => <option key={f}>{f}</option>)}</select>
            <span className="text-xs" style={{ color: 'var(--text-3)' }}>Complaints usually come 1–3 months after the sale.</span>
          </div>
          <MonthBars months={data.months} family={monthFamily} />
          <div className="border-t border-[var(--border)] p-3 text-xs">
            <div className="mb-1 font-semibold">How {monthFamily} complaints ended</div>
            <div className="flex flex-wrap gap-1">{data.outcomes.filter((o: Row) => o.family === monthFamily).map((o: Row) => <span key={`${o.outcome}${o.part}`} className="chip">{o.outcome}{o.part ? ` · ${o.part}` : ''}: {o.units}</span>)}</div>
          </div>
        </div>
      )}

      {view === 'sheet' && (
        <div className="card space-y-3 p-4 text-sm">
          <div className="font-semibold">Master Complain Sheet</div>
          {data?.sheet?.n ? <p>{num(data.sheet.n)} complaints loaded, {fromYmd(data.sheet.from)} to {fromYmd(data.sheet.to)}{data.sheet.file ? `, from "${data.sheet.file}"` : ''}{data.sheet.importedBy ? `, by ${data.sheet.importedBy}` : ''}{data.sheet.importedAt ? ` on ${new Date(data.sheet.importedAt).toLocaleString('en-IN')}` : ''}.</p>
            : <p>No complaint sheet loaded yet. Only complaints filed in the app are counted.</p>}
          <p className="text-xs" style={{ color: 'var(--text-3)' }}>Upload the office's Excel sheet (.xlsx). The tab with the most complaints is read. Uploading again replaces the old copy, so upload the latest whole sheet. A complaint that is both in the sheet and in the app (same phone, same product, within 20 days) is counted once{data?.duplicatesSkipped ? ` — ${num(data.duplicatesSkipped)} app complaints were matched to sheet lines` : ''}.</p>
          <p className="text-xs" style={{ color: 'var(--text-3)' }}>Read from the sheet: "Tag issued", "PC changed" or "replaced" means the piece was swapped. Stator, PCB, motor or capacitor means it was repaired. "2 INDUCTION" counts as 2 pieces, and so does a count in the complaint number ("AJM/24.12.25/4 Geysers Repair" = 4); each piece is one centre fee. A line marked Installation (or "Instsallation") is a new piece fitted, not a fault: its fee is kept apart and never added to the cost.</p>
          <label className="btn-primary inline-block cursor-pointer text-xs">{upload.busy ? 'Loading…' : 'Upload complaint sheet (.xlsx)'}
            <input type="file" accept=".xlsx" className="hidden" disabled={upload.busy} onChange={(e) => { sendSheet(e.target.files?.[0]); e.currentTarget.value = ''; }} /></label>
          {upload.msg && <p className="text-xs text-emerald-700">{upload.msg}</p>}
          {upload.error && <p className="text-xs text-red-700">{upload.error}</p>}
          <SheetLinkBox firm={firm} onLoaded={load} />
        </div>
      )}

      {focus && <Detail query={query} focus={focus} onClose={() => setFocus(null)} />}
      {data && <p className="text-xs" style={{ color: 'var(--text-3)' }}>Books read: {data.books.map((b: Row) => `${b.name}${b.until ? ` (to ${fromYmd(b.until)})` : ''}`).join(', ')}. Sold = real sales bills to shops; orders, purchases, spares and bills between your own companies ({num(t?.ownCompanyPieces)} pieces) are left out (spares sold: {num(data.spares.reduce((s: number, x: Row) => s + x.qty, 0))} pieces). Replaced = pieces on replacement notes. {num(t?.fromSheet)} jobs from the sheet, {num(t?.fromApp)} from the app.</p>}
    </div>
  );
}

function SheetLinkBox({ firm, onLoaded }: { firm: string; onLoaded: () => void }) {
  const [link, setLink] = useState<Row | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  const q = `firm=${encodeURIComponent(firm)}`;
  const read = () => call(`/product-health/sheet-link?${q}`).then((b) => { setLink(b.link); setText(b.link?.url || ''); }).catch((e) => setMsg({ error: e.message }));
  useEffect(() => { read(); }, [firm]); // eslint-disable-line react-hooks/exhaustive-deps
  const said = (r: Row | null) => (r?.unchanged ? 'The sheet has not changed since it was last read.' : r ? `Loaded ${num(r.imported)} complaints from the "${r.sheet}" tab (${fromYmd(r.from)} to ${fromYmd(r.to)}).` : '');
  const run = (p: Promise<Row>) => { setBusy(true); setMsg({}); p.then((b) => { setLink(b.link ?? null); if (b.error) setMsg({ error: `Link saved, but: ${b.error}` }); else setMsg({ ok: said(b.loaded) }); if (b.loaded && !b.loaded.unchanged) onLoaded(); }).catch((e) => setMsg({ error: e.message })).finally(() => setBusy(false)); };
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
  return (
    <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--border-soft)' }}>
      <div className="font-semibold">Or keep it on Google Drive</div>
      <p className="text-xs" style={{ color: 'var(--text-3)' }}>Paste the link of the sheet (Google Sheets, or the Excel file on Google Drive). It is read now and again every 30 minutes, so the office can keep filling the same sheet. Share it first: Share, General access, "Anyone with the link" (Viewer). A sheet that suddenly has less than half the complaints is not loaded, so a half-saved copy never replaces the good one.</p>
      <div className="flex flex-wrap gap-2">
        <input className="input text-xs" style={{ flex: '1 1 320px', minWidth: 0 }} placeholder="https://docs.google.com/spreadsheets/d/…" value={text} onChange={(e) => setText(e.target.value)} disabled={busy} />
        <button className="btn-primary text-xs" disabled={busy || !text.trim() || text.trim() === link?.url} onClick={() => run(call(`/product-health/sheet-link?${q}`, { method: 'PUT', body: JSON.stringify({ url: text.trim() }) }))}>{busy ? 'Reading…' : link ? 'Save new link' : 'Save link'}</button>
        {link && <button className="btn-outline text-xs" disabled={busy} onClick={() => run(call(`/product-health/sheet-link/sync?${q}`, { method: 'POST' }))}>Read it now</button>}
        {link && <button className="btn-outline text-xs" disabled={busy} onClick={() => { if (window.confirm('Stop reading the sheet from this link? The complaints already loaded stay.')) run(call(`/product-health/sheet-link?${q}`, { method: 'DELETE' }).then(() => ({ link: null }))); }}>Stop using the link</button>}
      </div>
      {link && <p className="text-xs" style={{ color: 'var(--text-3)' }}>{link.lastOk ? `Last loaded ${when(link.lastOk)}${link.lastRows != null ? `, ${num(link.lastRows)} complaints` : ''}.` : 'Not loaded from the link yet.'}{link.lastTry && link.lastTry !== link.lastOk ? ` Last checked ${when(link.lastTry)}.` : ''}{link.setBy ? ` Link saved by ${link.setBy}.` : ''}</p>}
      {link?.lastError && !msg.error && <p className="text-xs text-red-700">{link.lastError}</p>}
      {msg.ok && <p className="text-xs text-emerald-700">{msg.ok}</p>}
      {msg.error && <p className="text-xs text-red-700">{msg.error}</p>}
    </div>
  );
}
