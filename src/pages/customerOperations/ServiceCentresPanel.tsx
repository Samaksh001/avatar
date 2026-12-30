import React, { useEffect, useMemo, useState } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import SearchPicker, { PickerOption } from './SearchPicker';
import { useServiceRights } from './serviceBits';

type Row = Record<string, any>;
async function api(path: string, init?: RequestInit) {
  const token = getToken();
  const response = await fetch(`/api/customer-operations${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}
const CLOSED = /^(closed|cancelled|rejected)$/i;
const age = (hours?: number | null) => (hours == null ? '' : hours < 24 ? `${Math.round(hours)}h` : `${Math.floor(hours / 24)}d`);
const ageOf = (iso: string) => age((Date.now() - new Date(iso).getTime()) / 3_600_000);
const statusTone = (s = '') => /resolved|closed/i.test(s) ? 'bg-emerald-100 text-emerald-700' : /escalat|cancel|reject/i.test(s) ? 'bg-red-100 text-red-700' : /new|await|spare|pending/i.test(s) ? 'bg-amber-100 text-amber-800' : 'bg-[var(--accent-soft-2)] text-[var(--accent-text)]';

type Filter = 'all' | 'open' | 'late' | 'off';

export default function ServiceCentresPanel({ firm, centres, complaints, onChanged, onOpenComplaint }: {
  firm: string; centres: Row[]; complaints: Row[]; onChanged: () => Promise<void>; onOpenComplaint: (id: number) => void;
}) {
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false); const [showShort, setShowShort] = useState(false);
  const { manage } = useServiceRights();
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const say = (msg: string) => { setNotice(msg); setError(''); };
  const fail = (e: any) => { setError(e?.message || String(e)); setNotice(''); };
  const [health, setHealth] = useState<{ centres: Health[]; shortages: Shortage[]; companies?: { id: string; label: string }[] } | null>(null);
  const companies = health?.companies || [];
  const loadHealth = async () => { try { const r = await api(`/service-centre-visits?firm=${encodeURIComponent(firm)}`); setHealth({ centres: r.centres || [], shortages: r.shortages || [], companies: r.companies || [] }); } catch {  } };
  useEffect(() => { void loadHealth(); }, [firm, centres]); // eslint-disable-line react-hooks/exhaustive-deps
  const healthOf = (id: number) => health?.centres.find((h) => h.id === Number(id));

  const jobsByCentre = useMemo(() => {
    const m = new Map<number, Row[]>();
    for (const c of complaints) if (c.service_centre_id && !CLOSED.test(c.status || '')) {
      const list = m.get(Number(c.service_centre_id)) || []; list.push(c); m.set(Number(c.service_centre_id), list);
    }
    for (const list of m.values()) list.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    return m;
  }, [complaints]);

  const counts = useMemo(() => ({
    all: centres.length,
    open: centres.filter((c) => Number(c.open_complaint_count) > 0).length,
    late: centres.filter((c) => Number(c.oldest_open_hours) > 24 * 7).length,
    off: centres.filter((c) => !c.active).length,
  }), [centres]);

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return centres
      .filter((c) => filter === 'all' || (filter === 'open' ? Number(c.open_complaint_count) > 0 : filter === 'late' ? Number(c.oldest_open_hours) > 24 * 7 : !c.active))
      .filter((c) => !term || [c.ledger_name, c.city, c.contact_name, c.phone, ...(c.area_coverage || [])].join(' ').toLowerCase().includes(term))
      .sort((a, b) => Number(b.active) - Number(a.active) || Number(b.open_complaint_count || 0) - Number(a.open_complaint_count || 0) || String(a.ledger_name).localeCompare(String(b.ledger_name)));
  }, [centres, q, filter]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-72 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a centre, town, person or phone" />
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {([['all', 'All'], ['open', 'With open jobs'], ['late', 'Waiting over a week'], ['off', 'Switched off']] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setFilter(id)}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ${filter === id ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`}>
              {label} <span className="tabular-nums opacity-70">{counts[id]}</span>
            </button>
          ))}
        </div>
        {manage && <button type="button" className="btn-primary ml-auto text-sm" onClick={() => setAdding((v) => !v)}>{adding ? 'Close' : '+ Add centre'}</button>}
      </div>

      {(error || notice) && <div className={`rounded-lg border px-3 py-2 text-sm ${error ? 'border-red-200 bg-red-50 text-red-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{error || notice}</div>}

      {adding && <AddCentre firm={firm} onDone={async (msg) => { setAdding(false); say(msg); await onChanged(); }} onError={fail} />}

      {health && (health.shortages.length > 0 || health.centres.some((h) => h.overdue) || (companies.length > 1 && health.centres.some((h) => !h.company))) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {health.shortages.length > 0 && <button type="button" className="font-semibold underline-offset-2 hover:underline" onClick={() => setShowShort((v) => !v)}>{health.shortages.length} spare{health.shortages.length === 1 ? '' : 's'} will run short at a centre before its visit {showShort ? '▴' : '▾'}</button>}
            {health.centres.some((h) => h.overdue) && <span>{health.centres.filter((h) => h.overdue).length} centre visit{health.centres.filter((h) => h.overdue).length === 1 ? '' : 's'} late</span>}
            {companies.length > 1 && health.centres.some((h) => !h.company) && <span>{health.centres.filter((h) => !h.company).length} centre{health.centres.filter((h) => !h.company).length === 1 ? ' has' : 's have'} no company set: open it, Visits &amp; spares</span>}
          </div>
          {showShort && (
            <table className="mt-2 w-full text-left text-xs">
              <thead className="text-amber-800"><tr><th className="py-1 pr-2">Centre</th><th className="pr-2">Spare</th><th className="pr-2 text-right">Fresh left</th><th className="pr-2 text-right">Uses a month</th><th className="pr-2 text-right">Lasts</th><th className="pr-2 text-right">Visit in</th><th className="text-right">Send</th></tr></thead>
              <tbody>{health.shortages.map((x) => (
                <tr key={`${x.centreId}-${x.spareId}`} className="cursor-pointer border-t border-amber-200 hover:bg-amber-100" onClick={() => setOpenId(x.centreId)}>
                  <td className="py-1 pr-2 font-medium">{x.centre}</td><td className="pr-2">{x.spare}</td><td className={`pr-2 text-right tabular-nums ${x.out ? 'font-semibold text-red-700' : ''}`}>{x.fresh}</td>
                  <td className="pr-2 text-right tabular-nums">{x.perMonth}</td><td className="pr-2 text-right tabular-nums">{x.runsOutInDays == null ? '' : `${x.runsOutInDays} d`}</td>
                  <td className="pr-2 text-right tabular-nums">{x.daysToVisit < 0 ? `late ${-x.daysToVisit} d` : `${x.daysToVisit} d`}</td><td className="text-right tabular-nums font-semibold">{x.suggestGive || ''}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      )}

      <div className="card overflow-hidden p-0">
        {shown.map((c) => {
          const open = openId === c.id;
          const jobs = jobsByCentre.get(Number(c.id)) || [];
          const late = Number(c.oldest_open_hours) > 24 * 7;
          return (
            <div key={c.id} className={`border-b border-[var(--border)] last:border-0 ${open ? 'bg-[var(--surface-2)]' : ''}`}>
              <button type="button" onClick={() => setOpenId(open ? null : c.id)} aria-expanded={open}
                className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">
                <svg aria-hidden viewBox="0 0 24 24" width={16} height={16} className={`shrink-0 text-[var(--text-4)] transition-transform ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="break-words font-semibold text-[var(--text)]">{c.ledger_name}</span>
                    {!c.active && <span className="chip bg-slate-200 text-slate-600">Switched off</span>}
                    {(() => { const h = healthOf(c.id); if (!h) return null; return (<>
                      <span className={`chip ${h.company ? 'bg-[var(--accent-soft-2)] text-[var(--accent-text)]' : 'bg-amber-100 text-amber-800'}`}>{h.company ? h.companyLabel : 'No company'}</span>
                      {h.overdue && <span className="chip bg-red-100 text-red-700">visit {-h.daysToVisit}d late</span>}
                      {h.shortCount > 0 && <span className="chip bg-red-100 text-red-700">{h.shortCount} spare{h.shortCount === 1 ? '' : 's'} short</span>}
                    </>); })()}
                  </div>
                  <div className="break-words text-xs text-[var(--text-3)]">{[c.city, c.contact_name, c.phone].filter(Boolean).join(' · ') || 'No contact saved'}{(c.area_coverage || []).length ? ` · covers ${(c.area_coverage || []).join(', ')}` : ''}</div>
                </div>
                <div className="hidden w-28 text-right text-xs text-[var(--text-3)] sm:block">{Number(c.product_count) || 0} product{Number(c.product_count) === 1 ? '' : 's'}</div>
                <div className="w-40 text-right">
                  { }
                  {Number(c.open_complaint_count) > 0
                    ? <span className="chip bg-amber-100 font-semibold text-amber-800" title={`${c.open_complaint_count} open in all: ${Number(c.to_do_count) || 0} to do at the centre, ${Number(c.to_close_count) || 0} done by the centre and waiting for the office to close${Number(c.open_complaint_count) - (Number(c.to_do_count) || 0) - (Number(c.to_close_count) || 0) > 0 ? `, ${Number(c.open_complaint_count) - (Number(c.to_do_count) || 0) - (Number(c.to_close_count) || 0)} not sent yet` : ''}`}>{Number(c.to_do_count) || 0} to do{Number(c.to_close_count) ? ` · ${c.to_close_count} to close` : ''}</span>
                    : <span className="text-xs text-[var(--text-4)]">no open jobs</span>}
                </div>
                <div className={`w-28 text-right text-xs tabular-nums ${late ? 'font-semibold text-red-600' : 'text-[var(--text-3)]'}`}>{c.oldest_open_hours ? `oldest ${age(Number(c.oldest_open_hours))}` : ''}</div>
              </button>
              {open && (
                <div className="grid gap-4 px-4 pb-4 pl-11 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)]">
                  <CentreDetails firm={firm} centre={c} onSaved={async () => { say(`${c.ledger_name} saved.`); await onChanged(); }} onError={fail} />
                  <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
                    <div className="border-b border-[var(--border)] px-3 py-2 text-sm font-semibold">Open jobs <span className="text-[var(--text-4)]">{jobs.length}</span></div>
                    <div className="max-h-80 overflow-y-auto">
                      {jobs.map((j) => (
                        <button key={j.id} type="button" onClick={() => onOpenComplaint(Number(j.id))}
                          className="flex w-full items-start gap-2 border-b border-[var(--border)] px-3 py-2 text-left last:border-0 hover:bg-[var(--surface-2)]">
                          <div className="min-w-0 flex-1">
                            <div className="break-words text-sm font-medium text-[var(--text)]">{j.customer_name || j.retailer_ledger_name || 'Customer'} · <span className="text-[var(--text-3)]">{j.product_name || 'product'}</span></div>
                            <div className="break-words text-xs text-[var(--text-4)]">{j.reference}{j.issue_text ? ` · ${j.issue_text}` : ''}</div>
                          </div>
                          <span className={`chip shrink-0 ${statusTone(j.status)}`}>{j.status}</span>
                          <span className="w-10 shrink-0 text-right text-xs tabular-nums text-[var(--text-3)]">{ageOf(j.created_at)}</span>
                        </button>
                      ))}
                      {!jobs.length && <div className="px-3 py-6 text-center text-sm text-[var(--text-4)]">Nothing open at this centre.</div>}
                    </div>
                  </section>
                  <CentreProducts firm={firm} centre={c} onChanged={async (msg) => { say(msg); await onChanged(); }} onError={fail} />
                  <div className="lg:col-span-3"><CentreVisits firm={firm} centre={c} health={healthOf(c.id)} companies={companies} onSaved={async (msg) => { say(msg); await loadHealth(); }} onError={fail} /></div>
                </div>
              )}
            </div>
          );
        })}
        {!shown.length && <div className="p-8 text-center text-sm text-[var(--text-4)]">{centres.length ? 'No centre matches.' : 'No service centres linked yet. Use "+ Add centre".'}</div>}
      </div>
    </div>
  );
}

function CentreDetails({ firm, centre, onSaved, onError }: { firm: string; centre: Row; onSaved: () => Promise<void>; onError: (e: any) => void }) {
  const initial = () => ({ contactName: centre.contact_name || '', phone: centre.phone || '', email: centre.email || '', city: centre.city || '', address: centre.address || '', areaCoverage: (centre.area_coverage || []).join(', '), notes: centre.notes || '', active: !!centre.active });
  const [f, setF] = useState(initial);
  const { manage } = useServiceRights();
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(initial()); }, [centre.id, centre.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(f) !== JSON.stringify(initial());
  const save = async () => {
    setBusy(true);
    try {
      await api(`/service-centres/${centre.id}/edit`, { method: 'POST', body: JSON.stringify({ firm: centre.sourceFirm || firm, ...f, areaCoverage: String(f.areaCoverage).split(',').map((x) => x.trim()).filter(Boolean) }) });
      await onSaved();
    } catch (e) { onError(e); } finally { setBusy(false); }
  };
  const field = (key: keyof typeof f, label: string, wide = false) => (
    <label className={`block text-xs font-medium text-[var(--text-3)] ${wide ? 'col-span-2' : ''}`}>{label}
      <input className="input mt-1 w-full text-sm" value={String(f[key])} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </label>
  );
  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold">Details</div>
        <label className="flex items-center gap-1.5 text-xs text-[var(--text-2)]">
          <input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} className="accent-[var(--accent)]" /> Taking jobs
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {field('contactName', 'Contact person')}
        {field('phone', 'Phone')}
        {field('city', 'Town')}
        {field('email', 'Email')}
        {field('address', 'Address', true)}
        {field('areaCoverage', 'Areas it covers (comma between)', true)}
        {field('notes', 'Notes', true)}
      </div>
      <div className="mt-2 text-[11px] text-[var(--text-4)]">Tally ledger: {centre.ledger_name} (fixed)</div>
      {manage && dirty && (
        <div className="mt-2 flex gap-2">
          <button type="button" className="btn-primary text-sm" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save changes'}</button>
          <button type="button" className="btn-outline text-sm" disabled={busy} onClick={() => setF(initial())}>Undo</button>
        </div>
      )}
    </section>
  );
}

function CentreProducts({ firm, centre, onChanged, onError }: { firm: string; centre: Row; onChanged: (msg: string) => Promise<void>; onError: (e: any) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [candidates, setCandidates] = useState<Row[]>([]);
  const [pick, setPick] = useState('');
  const { manage } = useServiceRights();
  const scope = centre.sourceFirm || firm;
  const load = async () => { try { setRows((await api(`/service-centres/${centre.id}/products?firm=${encodeURIComponent(scope)}`)).rows || []); } catch (e) { onError(e); } };
  const search = async (q = '') => { try { setCandidates((await api(`/avatar-product-candidates?firm=${encodeURIComponent(firm)}&q=${encodeURIComponent(q)}`)).rows || []); } catch {  } };
  useEffect(() => { void load(); void search(); }, [centre.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const options: PickerOption[] = useMemo(() => candidates.map((r) => ({ value: r.key, label: r.name, detail: [r.group, r.unit].filter(Boolean).join(' · ') })), [candidates]);
  const add = async (key: string) => {
    const product = candidates.find((r) => r.key === key); if (!product) return;
    try {
      await api(`/service-centres/${centre.id}/products`, { method: 'POST', body: JSON.stringify({ firm: product.sourceFirm || scope, itemCode: product.sourceKey }) });
      setPick(''); await load(); await onChanged(`${product.name} added to ${centre.ledger_name}.`);
    } catch (e) { onError(e); }
  };
  const remove = async (r: Row) => {
    if (!window.confirm(`Stop sending ${r.item_name} jobs to ${centre.ledger_name}?`)) return;
    try { await api(`/service-centres/${centre.id}/products/${r.id}/remove`, { method: 'POST', body: JSON.stringify({ firm: scope }) }); await load(); await onChanged(`${r.item_name} removed from ${centre.ledger_name}.`); } catch (e) { onError(e); }
  };
  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="border-b border-[var(--border)] px-3 py-2 text-sm font-semibold">Products it services <span className="text-[var(--text-4)]">{rows?.length ?? ''}</span></div>
      {manage && <div className="p-3">
        <SearchPicker label="Add a product" value={pick} options={options} placeholder="Search a product…" emptyText="No product matched." onQueryChange={search} onChange={(key) => { setPick(key); void add(key); }} />
      </div>}
      <div className="max-h-64 overflow-y-auto">
        {(rows || []).map((r) => (
          <div key={r.id} className="flex items-center gap-2 border-t border-[var(--border)] px-3 py-1.5 text-sm">
            <span className="min-w-0 flex-1 break-words">{r.item_name}</span>
            {manage && <button type="button" onClick={() => void remove(r)} className="rounded-md px-2 py-0.5 text-xs font-semibold text-red-600 hover:bg-red-50" aria-label={`Remove ${r.item_name}`}>Remove</button>}
          </div>
        ))}
        {rows && !rows.length && <div className="border-t border-[var(--border)] px-3 py-4 text-center text-xs text-[var(--text-4)]">No products linked. Jobs are matched by town until you add some.</div>}
      </div>
    </section>
  );
}

function AddCentre({ firm, onDone, onError }: { firm: string; onDone: (msg: string) => Promise<void>; onError: (e: any) => void }) {
  const [candidates, setCandidates] = useState<Row[]>([]);
  const [f, setF] = useState({ ledgerKey: '', contactName: '', phone: '', city: '', areaCoverage: '' });
  const search = async (q = '') => { try { setCandidates((await api(`/ledger-candidates?firm=${encodeURIComponent(firm)}&q=${encodeURIComponent(q)}`)).rows || []); } catch {  } };
  useEffect(() => { void search(); }, [firm]); // eslint-disable-line react-hooks/exhaustive-deps
  const options: PickerOption[] = useMemo(() => candidates.map((r) => ({ value: r.key, label: r.name, detail: [r.city, r.mobile || r.phone, r.address].filter(Boolean).join(' · ') })), [candidates]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ledger = candidates.find((r) => r.key === f.ledgerKey);
    if (!ledger) { onError(new Error('Choose the centre\'s Tally ledger from the suggestions.')); return; }
    try {
      await api('/service-centres', { method: 'POST', body: JSON.stringify({ firm: ledger.sourceFirm, ledgerKey: ledger.sourceKey, contactName: f.contactName, phone: f.phone, city: f.city, areaCoverage: String(f.areaCoverage).split(',').map((x) => x.trim()).filter(Boolean) }) });
      await onDone(`${ledger.name} added as a service centre.`);
    } catch (err) { onError(err); }
  };
  return (
    <form onSubmit={submit} className="card grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_1.5fr_auto] xl:items-end">
      <SearchPicker label="Tally ledger" required value={f.ledgerKey} options={options} placeholder="Search Tally ledger, phone or address…" emptyText="No synced ledger matched." onQueryChange={search} onChange={(ledgerKey) => setF({ ...f, ledgerKey })} />
      {([['contactName', 'Contact person'], ['phone', 'Phone'], ['city', 'Town'], ['areaCoverage', 'Areas (comma between)']] as const).map(([key, label]) => (
        <label key={key} className="block text-xs font-medium text-[var(--text-2)]">{label}<input className="input mt-1 w-full" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} /></label>
      ))}
      <button className="btn-primary justify-center">Add centre</button>
    </form>
  );
}

type CentreSpare = { spareId: number; name: string; fresh: number; used: number; perMonth: number; runsOutInDays: number | null; short: boolean; out: boolean; suggestGive: number };
type Health = { id: number; name: string; company: string | null; companyLabel: string; tallyLedger: string; tallyFirm: string; visitEveryDays: number; daysToVisit: number; overdue: boolean; due: boolean; nextVisitAt: number;
  lastVisit: { at: number; by: string; usedCollected: number; freshGiven: number; note: string } | null; fresh: number; used: number; shortCount: number; spares: CentreSpare[] };
type Shortage = { centreId: number; centre: string; spareId: number; spare: string; fresh: number; perMonth: number; runsOutInDays: number | null; daysToVisit: number; out: boolean; suggestGive: number };
const shortDate = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

function CentreVisits({ firm, centre, health, companies, onSaved, onError }: { firm: string; centre: Row; health?: Health; companies: { id: string; label: string }[]; onSaved: (msg: string) => Promise<void>; onError: (e: any) => void }) {
  const [company, setCompany] = useState(health?.company || '');
  const { manage } = useServiceRights();
  const [every, setEvery] = useState(String(health?.visitEveryDays || 60));
  const [ledgerKey, setLedgerKey] = useState('');
  const [candidates, setCandidates] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [tally, setTally] = useState<Row | null>(null);
  const [tallyErr, setTallyErr] = useState('');
  const [visits, setVisits] = useState<Row[] | null>(null);
  useEffect(() => { setCompany(health?.company || ''); setEvery(String(health?.visitEveryDays || 60)); }, [health?.company, health?.visitEveryDays]);
  const search = async (q = '') => { try { setCandidates((await api(`/ledger-candidates?firm=${encodeURIComponent(firm)}&q=${encodeURIComponent(q)}`)).rows || []); } catch {  } };
  const loadTally = async () => { setTallyErr(''); try { setTally(await api(`/service-centres/${centre.id}/tally?firm=${encodeURIComponent(firm)}`)); } catch (e: any) { setTally(null); setTallyErr(e?.message || String(e)); } };
  useEffect(() => {
    void search(centre.ledger_name || ''); void loadTally();
    api(`/service-centres/${centre.id}/visits?firm=${encodeURIComponent(firm)}`).then((r) => setVisits(r.rows || [])).catch(() => setVisits([]));
  }, [centre.id, health?.tallyLedger]); // eslint-disable-line react-hooks/exhaustive-deps
  const options: PickerOption[] = useMemo(() => candidates.map((r) => ({ value: r.key, label: r.name, detail: [r.sourceFirm, r.city, r.mobile || r.phone].filter(Boolean).join(' · ') })), [candidates]);
  const dirty = !!health && (company !== (health.company || '') || Number(every) !== health.visitEveryDays || !!ledgerKey);
  const save = async () => {
    const days = Number(every);
    if (!Number.isFinite(days) || days < 7 || days > 365) { onError(new Error('Visit every 7 to 365 days.')); return; }
    const ledger = candidates.find((r) => r.key === ledgerKey);
    setBusy(true);
    try {
      await api(`/service-centres/${centre.id}/visit-settings`, { method: 'POST', body: JSON.stringify({ firm: ledger?.sourceFirm || firm, company, visitEveryDays: days, ...(ledger ? { ledgerKey: ledger.sourceKey } : {}) }) });
      setLedgerKey('');
      await onSaved(`${centre.ledger_name}: visits saved.`);
    } catch (e) { onError(e); } finally { setBusy(false); }
  };
  if (!health) return <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm text-[var(--text-4)]">Loading visits and spares…</section>;
  const lines: Row[] = tally?.lines || [];
  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-3 py-2">
        <div className="text-sm font-semibold">Visits &amp; spares</div>
        <span className={`text-xs ${health.overdue ? 'font-semibold text-red-600' : 'text-[var(--text-3)]'}`}>
          {health.daysToVisit < 0 ? `Visit ${-health.daysToVisit} days late` : health.daysToVisit === 0 ? 'Visit due today' : `Next visit in ${health.daysToVisit} days (${shortDate(health.nextVisitAt)})`}
          {' · '}{health.lastVisit ? `last ${shortDate(health.lastVisit.at)} by ${health.lastVisit.by}: took ${health.lastVisit.usedCollected} used, left ${health.lastVisit.freshGiven} fresh` : 'not visited yet'}
        </span>
      </div>
      <div className="grid gap-4 p-3 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="space-y-2">
          {companies.length > 1 && <div>
            <div className="text-xs font-medium text-[var(--text-3)]">Company (whose pickup staff visit)</div>
            <div className="mt-1 inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
              {[...companies, { id: '', label: 'Not set' }].map(({ id, label }) => (
                <button key={id || 'none'} type="button" onClick={() => setCompany(id)} className={`rounded-full px-3 py-1 text-sm font-medium ${company === id ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`}>{label}</button>
              ))}
            </div>
          </div>}
          <SearchPicker label={`Tally ledger${health.tallyLedger ? ` (now: ${health.tallyLedger}${health.tallyFirm ? `, ${health.tallyFirm}` : ''})` : ' (not linked)'}`} value={ledgerKey} options={options} placeholder="Search the centre's Tally ledger…" emptyText="No synced ledger matched." onQueryChange={search} onChange={setLedgerKey} />
          <label className="block text-xs font-medium text-[var(--text-3)]">Visit every (days)
            <input className="input mt-1 w-28 text-sm" inputMode="numeric" value={every} onChange={(e) => setEvery(e.target.value.replace(/\D/g, '').slice(0, 3))} />
          </label>
          {manage && dirty && <div className="flex gap-2"><button type="button" className="btn-primary text-sm" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="btn-outline text-sm" disabled={busy} onClick={() => { setCompany(health.company || ''); setEvery(String(health.visitEveryDays)); setLedgerKey(''); }}>Undo</button></div>}
        </div>
        <div>
          <div className="mb-1 text-xs font-medium text-[var(--text-3)]">Spares at the centre: {health.fresh} fresh · {health.used} used to collect</div>
          <div className="max-h-64 overflow-y-auto rounded-lg border border-[var(--border)]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--surface-2)] text-[var(--text-3)]"><tr><th className="px-2 py-1">Spare</th><th className="px-2 text-right">Fresh</th><th className="px-2 text-right">Used</th><th className="px-2 text-right">Uses/month</th><th className="px-2 text-right">Lasts</th></tr></thead>
              <tbody>{health.spares.map((x) => (
                <tr key={x.spareId} className={`border-t border-[var(--border)] ${x.short ? 'bg-red-50' : ''}`}>
                  <td className="px-2 py-1">{x.name}{x.short && <span className="ml-1 font-semibold text-red-700">{x.out ? 'out' : 'short'}{x.suggestGive ? ` · send ${x.suggestGive}` : ''}</span>}</td>
                  <td className="px-2 text-right tabular-nums">{x.fresh}</td><td className="px-2 text-right tabular-nums">{x.used}</td>
                  <td className="px-2 text-right tabular-nums">{x.perMonth || ''}</td><td className="px-2 text-right tabular-nums">{x.runsOutInDays == null ? '' : `${x.runsOutInDays} d`}</td>
                </tr>
              ))}</tbody>
            </table>
            {!health.spares.length && <div className="px-3 py-4 text-center text-xs text-[var(--text-4)]">No spares at this centre yet.</div>}
          </div>
          {visits && visits.length > 0 && (
            <div className="mt-2 space-y-1 text-xs text-[var(--text-3)]">
              {visits.slice(0, 5).map((v) => <div key={v.id}>{shortDate(v.at)} · {v.by}: took {v.usedCollected} used, left {v.freshGiven} fresh{v.charged ? ` · ₹${Math.round(v.charged)} charged` : ''}{v.note ? ` · ${v.note}` : ''}</div>)}
            </div>
          )}
        </div>
        <div>
          <div className="mb-1 flex items-center justify-between text-xs font-medium text-[var(--text-3)]"><span>From Tally{tally?.ledger ? `: ${tally.ledger}` : ''}</span><button type="button" className="text-[var(--accent-text)] hover:underline" onClick={() => void loadTally()}>Refresh</button></div>
          {tallyErr ? <div className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800">{tallyErr}</div>
            : !tally ? <div className="text-xs text-[var(--text-4)]">Reading Tally…</div>
            : (
              <div>
                <div className="mb-1 text-xs text-[var(--text-3)]">{tally.bills ? `${tally.bills} bill${tally.bills === 1 ? '' : 's'}${tally.lastAt ? `, last ${tally.lastAt}` : ''}${(tally.companies || []).length ? ` (${tally.companies.join(', ')})` : ''}` : 'No bill to this ledger in Tally.'}</div>
                {lines.length > 0 && (
                  <div className="max-h-56 overflow-y-auto rounded-lg border border-[var(--border)]">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-[var(--surface-2)] text-[var(--text-3)]"><tr><th className="px-2 py-1">Item</th><th className="px-2 text-right">Billed</th><th className="px-2 text-right">Back</th><th className="px-2 text-right">Net</th></tr></thead>
                      <tbody>{lines.map((l) => (
                        <tr key={l.item} className="border-t border-[var(--border)]"><td className="px-2 py-1">{l.item}{!l.spareId && <span className="ml-1 text-[var(--text-4)]">(not a spare)</span>}</td><td className="px-2 text-right tabular-nums">{l.given}</td><td className="px-2 text-right tabular-nums">{l.returned || ''}</td><td className="px-2 text-right tabular-nums font-semibold">{l.net}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
        </div>
      </div>
    </section>
  );
}
