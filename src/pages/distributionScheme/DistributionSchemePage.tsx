import { ownBrand, ownOr } from '../../app/company';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { Hero, Fact, Card, Headline, LoadingBooks, Foot, Bar, Note, Btn, Seg, Empty, Spinner, Pill, lakh, n0, monthShort, FirmSeg, firmName, type Firm3 } from '../expenses/look';
import { Drawer } from '../priceBook/ui';
import { useAuth } from '../../app/useAuth';
import { useApp } from '../../app/store';
import { useTopBarFirm3 } from '../expenses/topBar';
import SalesmanSchemeView from './SalesmanSchemeView';

type Row = Record<string, any>;

async function call(path: string, init?: RequestInit) {
  const token = getToken();
  const res = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 403) throw new Error('Only the owner (Admin) can see the distribution scheme.');
  if (!res.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`; };
const shift = (ym: string, n: number) => { const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(4, 6)) - 1 + n, 1); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthLong = (ym: string) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(4, 6)) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
async function downloadExcel(month: string, firm: string) {
  const token = getToken();
  const res = await fetch(`/api/distribution-scheme/export.xlsx?month=${month}&firm=${encodeURIComponent(firm)}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error(b.error || 'Export failed'); }
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || `Distribution scheme ${month}.xlsx`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const basisText = (r: Row, baseMonths: number) => (r.basis === 'lastYear' ? `${monthShort(r.lastYearMonth)} (last year)` : `${baseMonths}-month average`);
const pct1 = (n: any) => (n == null ? '—' : `${n > 0 ? '+' : ''}${Number(n).toFixed(1)}%`);

type Tab = 'top' | 'budget';

export default function DistributionSchemePage() {
  const role = useAuth((s) => s.user?.role);
  const [preview, setPreview] = useState(false);
  if (role === 'Salesman' || role === 'Senior Salesman') return <SalesmanSchemeView />;
  if (preview) return <SalesmanSchemeView ownerPreview onBack={() => setPreview(false)} />;
  return <OwnerSchemePage onSalesmanView={() => setPreview(true)} />;
}

function OwnerSchemePage({ onSalesmanView }: { onSalesmanView: () => void }) {
  const [month, setMonth0] = useState(thisMonth());
  const [firm, setFirm] = useTopBarFirm3();
  const preset = useApp((s) => s.preset);
  const range = useApp((s) => s.range);
  const setPreset = useApp((s) => s.setPreset);
  const setCustomRange = useApp((s) => s.setCustomRange);
  useEffect(() => {
    const now = thisMonth();
    let m = preset === 'thisMonth' ? now : preset === 'lastMonth' ? shift(now, -1) : range?.to ? range.to.slice(0, 6) : now;
    if (m > now) m = now;
    setMonth0(m);
  }, [preset, range?.from, range?.to]);
  const setMonth = (m: string) => {
    setMonth0(m);
    const now = thisMonth();
    if (m === now) setPreset('thisMonth');
    else if (m === shift(now, -1)) setPreset('lastMonth');
    else setCustomRange({ from: `${m}01`, to: `${m}${String(new Date(Number(m.slice(0, 4)), Number(m.slice(4, 6)), 0).getDate()).padStart(2, '0')}` });
  };
  const [tab, setTab] = useState<Tab>('top');
  const [data, setData] = useState<Row | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shop, setShop] = useState<Row | null>(null);
  const [man, setMan] = useState<Row | null>(null);
  const [find, setFind] = useState('');
  const [xlNote, setXlNote] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const exportXl = () => { setXlNote(null); setBusy(true); downloadExcel(month, firm).catch((e) => setXlNote({ tone: 'bad', text: e.message })).finally(() => setBusy(false)); };
  const importXl = (f: File) => {
    setXlNote(null); setBusy(true);
    const r = new FileReader();
    r.onload = () => call('/distribution-scheme/import', { method: 'POST', body: JSON.stringify({ base64: String(r.result) }) })
      .then((x) => {
        const parts: string[] = [];
        if (x.kind === 'price-sheet') parts.push(`Price sheet read: ${x.matched} products filled (${x.withMarkup} carry a markup).`);
        if (x.shops) parts.push(`${x.shops.changed} shop${x.shops.changed === 1 ? '' : 's'} got a new custom target, growth or bonus.`);
        if (x.products && x.kind !== 'price-sheet') parts.push(`${x.products.changed} product${x.products.changed === 1 ? '' : 's'} got a new Distribution %${x.products.unknown ? ` (${x.products.unknown} IDs not in the book, skipped)` : ''}.`);
        if (x.rules) parts.push(x.rules.changed?.length ? `Rules changed: ${x.rules.changed.join(', ')}.` : 'Rules unchanged.');
        setXlNote({ tone: 'ok', text: parts.join(' ') || 'Nothing changed.' });
        load(true);
      })
      .catch((e) => setXlNote({ tone: 'bad', text: e.message })).finally(() => setBusy(false));
    r.readAsDataURL(f);
  };

  const load = (refresh = false) => {
    setBusy(true); setErr('');
    call(`/distribution-scheme?month=${month}&firm=${encodeURIComponent(firm)}${refresh ? '&refresh=1' : ''}`)
      .then((d) => setData(d)).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  };
  useEffect(() => { load(); }, [month, firm]); // eslint-disable-line react-hooks/exhaustive-deps

  const s = data?.settings;
  const t = data?.totals;
  const isNow = month === thisMonth();
  const q = find.trim().toLowerCase();
  const top: Row[] = useMemo(() => (data?.top || []).filter((r: Row) => !q || `${r.party} ${r.salesman}`.toLowerCase().includes(q)), [data, q]);
  const salesmen: Row[] = useMemo(() => (data?.salesmen || []).filter((r: Row) => !q || r.salesman.toLowerCase().includes(q)), [data, q]);
  const maxBudget = Math.max(1, ...(data?.salesmen || []).map((x: Row) => x.budget));

  return (
    <div className="pb" style={{ display: 'grid', gap: 16 }}>
      <Hero<Tab>
        eyebrow="Customers & Sales"
        title="Distribution scheme"
        sub={<>The price book's distribution markup, put to work. Your top {s?.topN ?? 25} shops earn it back when they grow; on every other shop it is a budget for the salesmen.</>}
        facts={t && <>
          <Fact value={`${t.qualified} / ${t.topShops}`} label="top shops earned it" tone={t.qualified ? 'ok' : 'mute'} />
          <Fact value={lakh(t.bonus)} label="bonus earned" tone={t.bonus ? 'ok' : 'mute'} />
          <Fact value={lakh(t.budget)} label="salesman budget" tone="info" />
        </>}
        tabs={[{ key: 'top', label: `Top ${s?.topN ?? 25} shops` }, { key: 'budget', label: 'Salesman budget', count: data?.salesmen?.length }]}
        tab={tab} onTab={setTab}
      />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          <Btn small onClick={() => setMonth(shift(month, -1))} title="Month before">‹</Btn>
          <b style={{ minWidth: 130, textAlign: 'center' }}>{monthLong(month)}</b>
          <Btn small onClick={() => setMonth(shift(month, 1))} disabled={isNow} title="Month after">›</Btn>
        </span>
        <FirmSeg value={firm} onChange={setFirm} />
        <input className="pb-input pb-search" style={{ width: 220 }} placeholder={tab === 'top' ? 'Find a shop or salesman' : 'Find a salesman'} value={find} onChange={(e) => setFind(e.target.value)} />
        <Btn small onClick={() => setSettingsOpen(true)}>Scheme rules</Btn>
        <Btn small onClick={exportXl} disabled={busy} title="Top shops, salesman budget, every product's Distribution % and the rules, in one Excel file">Export to Excel</Btn>
        <Btn small onClick={() => importRef.current?.click()} disabled={busy} title="Bring back the exported file after changing custom targets, Distribution % or rules">Import from Excel</Btn>
        <input ref={importRef} type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) importXl(f); e.target.value = ''; }} />
        <Btn small onClick={() => load(true)} disabled={busy}>Refresh</Btn>
        <Btn small onClick={onSalesmanView} title="The read-only page salesmen get: their own shops and targets, no budget or markup">What salesmen see</Btn>
        {busy && <span className="pb-spin" />}
      </div>

      {err && <Note tone="bad">{err}</Note>}
      {xlNote && <Note tone={xlNote.tone}>{xlNote.text}</Note>}
      <LoadingBooks loading={data?.loading} />
      {data && !data.productsWithMarkup && (
        <Note tone="warn">
          <b>No product has a distribution markup yet.</b> The price book has not read the sheet's "4% DISTRIBUTION" column. Open <b>Scheme rules</b> and choose the price sheet once; only that column is filled, nothing else in the book changes.
        </Note>
      )}

      {!data && !err && <Spinner label="Reading the bills…" />}

      {data && tab === 'top' && (
        <>
          <Headline
            eyebrow={`${monthLong(month)}${isNow ? ` · ${Math.round(data.elapsedPct)}% of the month gone` : ''}`}
            value={`${t.qualified} of ${t.topShops} shops`}
            tone={t.qualified ? 'ok' : 'mute'}
            sentence={<>grew their markup sales by {s.growthPct}% or more over the same month last year{isNow && t.onPace ? <>; <b>{t.onPace}</b> more are on pace to</> : null}. They earn {lakh(t.bonus)}; the markup on the shops that missed, {lakh(t.kept)}, stays with us.</>}
            facts={<>
              <Fact value={lakh(t.topMarkup)} label="markup in their bills this month" />
              <Fact value={`+${s.growthPct}%`} label={s.baseMode === 'avg' ? `target over the last ${s.baseMonths} months' average` : `target over ${monthShort(data.lastYearMonth)} (or the ${s.baseMonths}-month average if none)`} />
              <Fact value={s.payOn === 'extra' ? 'Extra sales only' : 'All markup sales'} label="bonus is paid on" />
            </>}
          />
          { }
          {[...top.reduce((m: Map<string, Row[]>, r: Row) => m.set(r.firm, [...(m.get(r.firm) || []), r]), new Map<string, Row[]>())].map(([fname, rows], gi, groups) => (
          <Card key={fname} title={`${firmName(rows[0]?.book || fname)} — top ${rows.length} shops · ${rows.filter((r) => r.qualified).length} earned`} sub={`Ranked within ${firmName(rows[0]?.book || fname)} by ${ownOr(ownBrand() + ' ')}sales ${monthShort(data.rankWindow.from)} – ${monthShort(data.rankWindow.to)}. "Markup sales" leave out products at 0% markup. Tap a shop for its months.`}>
            {rows.length ? (
              <div style={{ overflowX: 'auto' }}>
                <table className="pb-table">
                  <thead><tr>
                    <th>#</th><th>Shop</th><th>Salesman</th>
                    <th className="num">Usual month</th><th className="num">Target</th><th className="num">This month</th>
                    <th style={{ minWidth: 110 }}>Progress</th><th className="num">Growth</th><th className="num">Still to go</th><th className="num">Bonus</th>
                  </tr></thead>
                  <tbody>
                    {rows.map((r) => {
                      const prog = r.target > 0 ? (r.sales / r.target) * 100 : 0;
                      const tone = r.qualified ? 'ok' : r.onPace ? 'info' : r.newShop ? 'mute' : 'warn';
                      return (
                        <tr key={`${r.firm}|${r.party}`} onClick={() => setShop(r)} style={{ cursor: 'pointer' }}>
                          <td className="num">{r.rank}</td>
                          <td><b>{r.party}</b></td>
                          <td>{r.salesman}</td>
                          <td className="num" title={basisText(r, s.baseMonths)}>{r.newShop ? '—' : lakh(r.usual)}<div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)', fontWeight: 400 }}>{r.newShop ? '' : r.basis === 'lastYear' ? 'last year' : 'avg'}</div></td>
                          <td className="num">{r.newShop ? '—' : lakh(r.target)}{r.custom && <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--accent)' }}>custom</div>}</td>
                          <td className="num"><b>{lakh(r.sales)}</b></td>
                          <td><Bar pct={prog} tone={tone as any} /></td>
                          <td className="num" style={{ color: r.growthPct == null ? undefined : r.growthPct >= s.growthPct ? 'var(--ok)' : r.growthPct < 0 ? 'var(--bad)' : undefined }}>{pct1(r.growthPct)}</td>
                          <td className="num">{r.qualified ? <Pill tone="ok">Earned</Pill> : r.newShop ? <Pill tone="mute" title="No markup sales in the months before">No history</Pill> : lakh(r.toGo)}</td>
                          <td className="num">{r.qualified ? <b style={{ color: 'var(--ok)' }}>{lakh(r.bonus)}</b> : <span style={{ color: 'var(--text-3)' }} title="What it would earn if it reaches the target">{lakh(r.bonusIfMet)}</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : <Empty title="No shops to rank" sub={`No ${ownOr(ownBrand() + ' ')}sales in the months before this one.`} />}
            {gi === groups.length - 1 && <Foot>Usual month = {s.baseMode === 'avg' ? <>average markup sales over {data.baseMonths.map(monthShort).join(', ')}</> : <>markup sales in {monthShort(data.lastYearMonth)} (same month last year); when a shop had none then, the average over {data.baseMonths.map(monthShort).join(', ')}</>}. Target = usual + {s.growthPct}%, unless a shop has its own (click the shop, or fill the Custom columns in Excel). Bonus = the markup's share of the bills ({data.column ? `price book column "${data.column}"` : 'no column yet'}; at 4.25% that is 4.08% of the bill), {s.payOn === 'extra' ? 'on the sales above the usual month only' : 'on all of the month’s markup sales'}. Bills are before GST, returns taken off. Grey bonus = what it would earn at the target.</Foot>}
          </Card>
          ))}
          {!top.length && <Card title="Top shops"><Empty title="No shops to rank" sub={`No ${ownOr(ownBrand() + ' ')}sales in the months before this one.`} /></Card>}
        </>
      )}

      {data && tab === 'budget' && (
        <>
          <Headline
            eyebrow={`${monthLong(month)} · every shop outside the top ${s.topN}`}
            value={lakh(t.budget)}
            tone="info"
            sentence={<>is the distribution markup in what {n0(t.otherShops)} other shops bought this month, {lakh(t.otherEligible)} of markup sales. It is the salesmen's budget, to be spent through tasks.</>}
            facts={<Link to="/tasks" className="pb-btn" style={{ textDecoration: 'none' }}>Open Tasks</Link>}
          />
          <Card title={`Budget by salesman (${salesmen.length})`} sub="Each salesman's budget is the markup on his own shops' bills. Tap a salesman for the shops behind it.">
            {salesmen.length ? (
              <div style={{ overflowX: 'auto' }}>
                <table className="pb-table">
                  <thead><tr><th>Salesman</th><th className="num">Shops</th><th className="num">Markup sales</th><th className="num">Budget</th><th style={{ minWidth: 140 }} /></tr></thead>
                  <tbody>
                    {salesmen.map((r) => (
                      <tr key={r.salesman} onClick={() => setMan(r)} style={{ cursor: 'pointer' }}>
                        <td><b>{r.salesman}</b></td>
                        <td className="num">{n0(r.shops)}</td>
                        <td className="num">{lakh(r.eligible)}</td>
                        <td className="num"><b>{lakh(r.budget)}</b></td>
                        <td><Bar pct={(r.budget / maxBudget) * 100} tone="info" /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <Empty title="No budget yet this month" sub="No markup sales from shops outside the top list so far." />}
            <Foot>Salesman = the Tally ledger group of the shop. The top {s.topN} shops are left out here: their markup is their own growth bonus.</Foot>
          </Card>
        </>
      )}

      {settingsOpen && s && <SettingsDrawer settings={s} onClose={() => setSettingsOpen(false)} onSaved={() => { setSettingsOpen(false); load(true); }} />}

      {shop && (
        <Drawer title={shop.party} sub={`${firmName(shop.book || shop.firm)} · ${shop.salesman} · rank ${shop.rank}`} onClose={() => setShop(null)}>
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="pb-facts">
              <Fact value={lakh(shop.sales)} label={`markup sales, ${monthShort(month)}`} tone={shop.qualified ? 'ok' : undefined} />
              <Fact value={lakh(shop.target)} label="target" />
              <Fact value={lakh(shop.allSales)} label={`all ${ownOr(ownBrand() + ' ')}sales this month`} />
            </div>
            <table className="pb-table">
              <thead><tr><th>Month</th><th className="num">Markup sales</th></tr></thead>
              <tbody>
                <tr><td>{monthShort(shop.lastYearMonth)} (last year)</td><td className="num">{lakh(shop.lastYear)}</td></tr>
                {shop.months.map((m: Row) => <tr key={m.month}><td>{monthShort(m.month)}</td><td className="num">{lakh(m.eligible)}</td></tr>)}
                <tr><td><b>Usual</b> <span style={{ color: 'var(--text-3)' }}>· {basisText(shop, s.baseMonths)}</span></td><td className="num"><b>{lakh(shop.usual)}</b></td></tr>
                <tr><td><b>{monthShort(month)}</b></td><td className="num"><b>{lakh(shop.sales)}</b> {pct1(shop.growthPct)}</td></tr>
              </tbody>
            </table>
            <Note tone={shop.qualified ? 'ok' : 'warn'}>
              {shop.qualified ? <>Earned <b>{lakh(shop.bonus)}</b> this month.</> : shop.newShop ? <>No markup sales in the months before, so there is no usual month to beat yet.</> : <>Needs <b>{lakh(shop.toGo)}</b> more markup sales to earn {lakh(shop.bonusIfMet)}.</>}
            </Note>
            <CustomEditor key={`${shop.firm}|${shop.party}`} month={month} shop={shop} settings={s} onSaved={(custom) => { setShop({ ...shop, custom }); load(true); }} />
          </div>
        </Drawer>
      )}

      {man && (
        <Drawer title={man.salesman} sub={`${monthLong(month)} · budget ${lakh(man.budget)}`} onClose={() => setMan(null)}>
          <table className="pb-table">
            <thead><tr><th>Shop</th><th className="num">Markup sales</th><th className="num">Budget</th></tr></thead>
            <tbody>{man.topShops.map((x: Row) => <tr key={`${x.firm}|${x.party}`}><td>{x.party}<div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{firmName(x.book || x.firm)}</div></td><td className="num">{lakh(x.eligible)}</td><td className="num">{lakh(x.budget)}</td></tr>)}</tbody>
          </table>
          {man.shops > man.topShops.length && <Foot>The {man.topShops.length} biggest of {man.shops} shops.</Foot>}
        </Drawer>
      )}
    </div>
  );
}

function CustomEditor({ month, shop, settings, onSaved }: { month: string; shop: Row; settings: Row; onSaved: (c: Row | null) => void }) {
  const c = shop.custom || {};
  const [v, setV] = useState({ target: c.target ?? '', growthPct: c.growthPct ?? '', bonus: c.bonus ?? '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [ok, setOk] = useState('');
  const save = (body: Row) => {
    setBusy(true); setErr(''); setOk('');
    call('/distribution-scheme/override', { method: 'PUT', body: JSON.stringify({ month, firm: shop.firm, party: shop.party, ...body }) })
      .then((x) => { setOk('Saved for ' + monthShort(month) + '.'); onSaved(x.custom && Object.keys(x.custom).length ? x.custom : null); })
      .catch((e) => setErr(e.message)).finally(() => setBusy(false));
  };
  const inp = (key: 'target' | 'growthPct' | 'bonus', label: string, ph: string) => (
    <label style={{ display: 'grid', gap: 4 }}>
      <span style={{ fontWeight: 600, fontSize: 'var(--t-sm)' }}>{label}</span>
      <input className="pb-input" inputMode="decimal" placeholder={ph} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} />
    </label>
  );
  return (
    <div style={{ display: 'grid', gap: 8, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
      <b>This shop's own terms for {monthShort(month)}</b>
      <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>Leave blank to follow the rules. A target in ₹ wins over growth %.</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
        {inp('target', 'Target ₹', lakh(shop.usual * (1 + Number(v.growthPct === '' ? settings.growthPct : v.growthPct) / 100)))}
        {inp('growthPct', 'Growth %', String(settings.growthPct))}
        {inp('bonus', 'Bonus ₹', 'from markup')}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Btn small tone="primary" onClick={() => save(v)} disabled={busy}>Save for this shop</Btn>
        {shop.custom && <Btn small onClick={() => { setV({ target: '', growthPct: '', bonus: '' }); save({ target: null, growthPct: null, bonus: null }); }} disabled={busy}>Back to the rules</Btn>}
      </div>
      {ok && <Note tone="ok">{ok}</Note>}
      {err && <Note tone="bad">{err}</Note>}
    </div>
  );
}

function SettingsDrawer({ settings, onClose, onSaved }: { settings: Row; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState({ ...settings });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const [fill, setFill] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const save = () => {
    setBusy(true); setErr('');
    call('/distribution-scheme/settings', { method: 'PUT', body: JSON.stringify(v) }).then(onSaved).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  };
  const readSheet = (f: File) => {
    setBusy(true); setErr(''); setFill('');
    const r = new FileReader();
    r.onload = () => call('/distribution-scheme/fill-from-sheet', { method: 'POST', body: JSON.stringify({ base64: String(r.result) }) })
      .then((x) => setFill(`Read ${x.rows} rows: ${x.matched} products filled (${x.withMarkup} carry a markup), ${x.unmatched} not found in the book.`))
      .catch((e) => setErr(e.message)).finally(() => setBusy(false));
    r.readAsDataURL(f);
  };
  const field = (label: string, key: string, suffix?: string, hint?: string) => (
    <label style={{ display: 'grid', gap: 4 }}>
      <span style={{ fontWeight: 600 }}>{label}</span>
      <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
        <input className="pb-input" style={{ width: 90 }} inputMode="decimal" value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} />{suffix}
      </span>
      {hint && <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{hint}</span>}
    </label>
  );
  return (
    <Drawer title="Scheme rules" sub="How the top shops earn the markup" onClose={onClose}
      footer={<div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={save} disabled={busy}>Save rules</Btn></div>}>
      <div style={{ display: 'grid', gap: 14 }}>
        {field('Top shops', 'topN', 'shops', 'How many of the biggest shops are in the growth scheme.')}
        {field('Growth target', 'growthPct', '% a month', 'How much a shop must grow over its usual month to earn the markup.')}
        <div style={{ display: 'grid', gap: 6 }}>
          <span style={{ fontWeight: 600 }}>Usual month is</span>
          <Seg<string> value={v.baseMode || 'lastYear'} onChange={(x) => setV({ ...v, baseMode: x })} options={[{ key: 'lastYear', label: 'Same month last year' }, { key: 'avg', label: 'Average of recent months' }]} />
        </div>
        {field('Average of', 'baseMonths', 'months', 'Used when a shop had no sales in the same month last year (or always, with "Average of recent months").')}
        {field('Rank shops on', 'rankMonths', 'months of sales', 'The top shops are the biggest over this many months before.')}
        <div style={{ display: 'grid', gap: 6 }}>
          <span style={{ fontWeight: 600 }}>Bonus is paid on</span>
          <Seg<string> value={v.payOn} onChange={(x) => setV({ ...v, payOn: x })} options={[{ key: 'all', label: 'All markup sales of the month' }, { key: 'extra', label: 'Only the sales above usual' }]} />
        </div>
        <hr style={{ border: 0, borderTop: '1px solid var(--line)' }} />
        <div style={{ display: 'grid', gap: 6 }}>
          <span style={{ fontWeight: 600 }}>Distribution % from the price sheet</span>
          <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>Reads only the "4% DISTRIBUTION" column of the sheet and fills each product's Distribution %. Nothing else in the book changes; one Undo in the Price Book puts it back. A normal Price Book import fills it too from now on.</span>
          <input ref={fileRef} type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; if (f) readSheet(f); e.target.value = ''; }} />
          <span><Btn small onClick={() => fileRef.current?.click()} disabled={busy}>Choose the price sheet (.xlsx)</Btn></span>
          {fill && <Note tone="ok">{fill}</Note>}
        </div>
        {err && <Note tone="bad">{err}</Note>}
      </div>
    </Drawer>
  );
}
