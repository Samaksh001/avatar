import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { inr, type Row } from '../expenses/api';
import { Hero, Fact, Card, Btn, Seg, Spinner, Note, Foot, useMore, FirmSeg, type Firm3 } from '../expenses/look';
import { useCompany } from '../../app/company';
import { Toasts, toast } from '../priceBook/ui';
import { exportMultiSheetXlsx } from '../../utils/xlsxExport';

async function call(path: string, init?: RequestInit) {
  const token = getToken();
  const res = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}
const post = (path: string, body: unknown) => call(path, { method: 'POST', body: JSON.stringify(body) });

type Tab = 'all' | 'place' | 'replacements' | 'settings';
const q = (n: any) => (n == null || n === '' ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 1 }));
const dmy = (s?: string | null) => (s && /^\d{8}$/.test(s) ? `${s.slice(6, 8)}-${s.slice(4, 6)}-${s.slice(0, 4)}` : s || '—');
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const placeName = (s: Row) => (s.kind === 'centre' ? (String(s.name).split(' – ')[0].replace(/service\s*cent(er|re)/i, '').trim() || s.city || s.name) : s.name);
const FLAG: Record<string, string> = { dead: 'Dead: nothing out in 12 months', slow: 'Slow: none out in 6 months', over12: 'More than 12 months of stock' };
const monthLabel = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

export default function SparesPage() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as Tab) || 'all';
  const place = sp.get('place') || '';
  const brand = useCompany((s) => (s.profile.brand.mode === 'match' ? s.profile.brand.name : '')) || 'Our own';
  const go = (t: Tab, p?: string) => { const n = new URLSearchParams(sp); n.set('tab', t); if (p) n.set('place', p); setSp(n, { replace: true }); };
  const [data, setData] = useState<Row | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true); setErr('');
    try { setData(await call('/spares')); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!data?.status?.building) return undefined; const t = setTimeout(load, 20_000); return () => clearTimeout(t); }, [data, load]);
  const model: Row | null = data?.model || null;
  const scopes: Row[] = model?.scopes || [];
  const centres = scopes.filter((s) => s.kind === 'centre');
  const backs = scopes.filter((s) => s.kind === 'backend');
  const needPlaces = scopes.filter((s) => s.totals.need > 0);
  const sendPieces = centres.reduce((a, s) => a + s.totals.need, 0);
  const sendValue = centres.reduce((a, s) => a + s.totals.needValue, 0);
  const stuck = backs.reduce((a, s) => a + s.totals.slowValue + s.totals.deadValue, 0);
  const rebuild = async () => { try { await post('/spares/rebuild', {}); toast('Reading the books in the background. This takes a few minutes.'); setTimeout(load, 3000); } catch (e: any) { toast(e.message, 'bad'); } };

  const excel = () => {
    if (!model) return;
    const sheets: any[] = [{
      name: 'Summary', title: `Spares · as of ${dmy(model.asOf)}`,
      columns: [{ key: 'place', header: 'Place' }, { key: 'firm', header: 'Firm' }, { key: 'complaints12', header: 'Complaints 12 m' }, { key: 'sent', header: 'Spares out 12 m' }, { key: 'need', header: 'Send / buy now (pieces)' }, { key: 'needValue', header: 'Send / buy now (Rs)' }, { key: 'keepValue', header: 'Value to keep' }, { key: 'stuck', header: 'Slow + dead stock (Rs)' }],
      rows: scopes.map((s) => ({ place: s.name, firm: s.firm, complaints12: s.totals.complaints12 ?? '', sent: s.totals.sent12 ?? s.totals.out12, need: s.totals.need, needValue: s.totals.needValue, keepValue: s.totals.keepValue ?? '', stuck: s.kind === 'backend' ? s.totals.slowValue + s.totals.deadValue : '' })),
    }];
    for (const s of scopes) sheets.push({
      name: placeName(s), title: s.name,
      columns: [{ key: 'key', header: 'Spare (product – part)' }, { key: 'names', header: 'Tally names' }, { key: 'm3', header: 'Out 3 m' }, { key: 'm12', header: 'Out 12 m' }, { key: 'perMonth', header: 'Used / month' }, ...(s.kind === 'centre' ? [{ key: 'perMonthJobs', header: 'Per month (complaints)' }, { key: 'back12', header: 'Faulty back 12 m' }] : [{ key: 'stockValue', header: 'Stock value' }, { key: 'flag', header: 'Flag' }]), { key: 'onHand', header: s.kind === 'centre' ? 'Likely at centre' : 'Stock' }, { key: 'keep', header: 'Keep' }, { key: 'need', header: s.kind === 'centre' ? 'Send now' : 'Buy now' }, { key: 'needValue', header: 'Value' }, { key: 'last', header: 'Last out' }],
      rows: s.rows.map((r: Row) => ({ ...r, names: (r.names || []).join(' | '), flag: FLAG[r.flag] || '', keep: r.regular ? r.keep : 'on request' })),
    });
    sheets.push({ name: 'Replacements', title: `Defective ${brand} products taken back from shops`, columns: [{ key: 'tag', header: 'Firm' }, { key: 'product', header: 'Product' }, { key: 'm3', header: 'Back 3 m' }, { key: 'm12', header: 'Back 12 m' }, { key: 'perMonth', header: 'Per month' }, { key: 'keepAside', header: 'Keep aside' }, { key: 'value12', header: 'Value 12 m' }], rows: (model.replacements || []).filter((r: Row) => r.avatar) });
    exportMultiSheetXlsx(`Spares ${model.asOf}`, sheets);
  };

  return (
    <div className="pb-page">
      <Toasts />
      <Hero<Tab>
        title="Spares"
        sub={<>{brand} brand spare parts each service centre and our back office need (other brands are left out): use per month, what is there, what to keep, what to send or buy now. From the Tally ledgers of the service centres, our spare stock, the complaint register and the app's complaints. {model ? <>Books up to {dmy(model.asOf)}; read {when(data?.status?.builtAt)}.</> : null} Tally is only read.</>}
        facts={model && <>
          <Fact value={needPlaces.length} label="places need spares" tone={needPlaces.length ? 'warn' : 'ok'} />
          <Fact value={q(sendPieces)} label="pieces to send to centres" />
          <Fact value={inr(sendValue)} label="to send (value)" />
          <Fact value={inr(stuck)} label="slow / dead spares" tone="mute" />
        </>}
        tabs={[{ key: 'all', label: 'All places', count: needPlaces.length }, { key: 'place', label: 'One place' }, { key: 'replacements', label: 'Replacements' }, { key: 'settings', label: 'Refill days' }]}
        tab={tab} onTab={(t) => go(t)}
      />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '12px 0' }}>
        <Btn small onClick={load} disabled={busy}>Refresh</Btn>
        <Btn small onClick={rebuild} disabled={!!data?.status?.building} title="Reads the Tally copies again in the background (a few minutes). It also runs every night.">{data?.status?.building ? 'Reading the books…' : 'Read the books again'}</Btn>
        <Btn small onClick={excel} disabled={!model}>Download Excel</Btn>
        {busy && <span className="pb-spin" />}
      </div>
      {err && <Note tone="bad">{err}</Note>}
      {data?.status?.lastError && <Note tone="bad">The last read failed: {data.status.lastError.message}</Note>}
      {!data && !err ? <Spinner label="Loading…" /> : data && !model ? (
        <Card pad><div>No spares plan yet. It is read from Tally every night{data.status?.building ? ' — reading now, this page updates by itself.' : '. Press "Read the books again" to read now (a few minutes).'}</div></Card>
      ) : model && (
        tab === 'all' ? <AllPlaces scopes={scopes} onOpen={(id) => go('place', id)} alertSince={data?.alertSince || {}} />
          : tab === 'place' ? <Place scopes={scopes} id={place || scopes[0]?.id} onPick={(id) => go('place', id)} months={model.months} />
            : tab === 'replacements' ? <Replacements rows={model.replacements || []} months={model.months} />
              : <Settings scopes={centres} settings={model.settings} onSaved={load} />
      )}
      <Foot>
        Use per month = half the last 3 months + 30% of 6 months + 20% of 12 months. Keep = use per month × (refill days + days between refills) ÷ 30 + a cushion for busy months (about 19 months in 20).
        At a centre, use is the higher of what we sent it and its repair complaints × spares per repair across all centres. "Likely at centre" = sent in the last 45 days minus 1.5 months of use (used when a centre has not counted its stock).
        Spares used in fewer than 2 of 12 months are sent on request. Back office stock is Tally closing stock; minus stock is shown apart. A bell note goes to the owner once a day when a place drops below what to keep or its use jumps.
      </Foot>
    </div>
  );
}

function AllPlaces({ scopes, onOpen, alertSince }: { scopes: Row[]; onOpen: (id: string) => void; alertSince: Record<string, string> }) {
  const sinceOf = (s: Row) => Object.entries(alertSince).filter(([k]) => k.startsWith(`${s.id}|low:`)).map(([, v]) => v).sort()[0];
  return (
    <Card title="Every service centre and our back office" sub="Click a place for its spares list.">
      <div style={{ overflowX: 'auto' }}>
        <table className="pb-table">
          <thead><tr><th>Place</th><th>Firm</th><th className="num">Complaints 12 m</th><th className="num">Last 3 m</th><th className="num">Spares out 12 m</th><th className="num">Value out</th><th className="num">Send / buy now</th><th className="num">Value</th><th className="num">Use jumped</th><th>Short since</th><th className="num">Slow + dead stock</th></tr></thead>
          <tbody>
            {scopes.map((s) => {
              const t = s.totals;
              return (
                <tr key={s.id} onClick={() => onOpen(s.id)} style={{ cursor: 'pointer' }}>
                  <td><b>{placeName(s)}</b><div className="dim" style={{ fontSize: 12 }}>{s.kind === 'centre' ? (s.ledgers || []).join(' + ') : 'our godown + replacement desk'}</div></td>
                  <td>{s.firm}</td>
                  <td className="num">{t.complaints12 ?? '—'}</td><td className="num">{t.complaints3 ?? '—'}</td>
                  <td className="num">{q(t.sent12 ?? t.out12)}</td><td className="num">{t.sentValue12 != null ? inr(t.sentValue12) : '—'}</td>
                  <td className="num" style={{ color: t.need ? 'var(--warn)' : undefined }}><b>{q(t.need)}</b>{t.needKinds ? <span className="dim"> ({t.needKinds} kinds)</span> : null}</td>
                  <td className="num">{inr(t.needValue)}</td>
                  <td className="num">{t.spikes || ''}</td>
                  <td>{dmy(sinceOf(s))}</td>
                  <td className="num">{s.kind === 'backend' ? inr(t.slowValue + t.deadValue) : t.appIdleValue ? <span className="dim" title="By the centre's app count in June">{inr(t.appIdleValue)}*</span> : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Foot>* At a centre: spares by its June app count that we have not sent or it has not used in 6 months.</Foot>
    </Card>
  );
}

function Place({ scopes, id, onPick, months }: { scopes: Row[]; id: string; onPick: (id: string) => void; months: string[] }) {
  const s = scopes.find((x) => x.id === id) || scopes[0];
  const [find, setFind] = useState('');
  const [only, setOnly] = useState<'need' | 'kept' | 'all'>('need');
  const [fam, setFam] = useState('');
  const families = useMemo(() => [...new Set((s?.rows || []).map((r: Row) => r.family))].sort(), [s]);
  const rows = useMemo(() => {
    const f = find.trim().toLowerCase();
    return (s?.rows || []).filter((r: Row) => (only === 'all' || (only === 'need' ? r.need > 0 || r.spike : r.regular)) && (!fam || r.family === fam) && (!f || `${r.key} ${(r.names || []).join(' ')}`.toLowerCase().includes(f)));
  }, [s, find, only, fam]);
  const { shown, more } = useMore<Row>(rows as Row[], 60, 200);
  if (!s) return null;
  const centre = s.kind === 'centre';
  return (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10, alignItems: 'center' }}>
        <select className="pb-input" value={s.id} onChange={(e) => onPick(e.target.value)}>
          {scopes.map((x) => <option key={x.id} value={x.id}>{placeName(x)}{x.totals.need ? ` · ${x.totals.need} to ${x.kind === 'centre' ? 'send' : 'buy'}` : ''}</option>)}
        </select>
        <Seg<'need' | 'kept' | 'all'> value={only} onChange={setOnly} options={[{ key: 'need', label: centre ? 'Send now' : 'Buy now' }, { key: 'kept', label: 'Spares to keep' }, { key: 'all', label: 'All spares' }]} />
        <select className="pb-input" value={fam} onChange={(e) => setFam(e.target.value)}><option value="">Every product</option>{families.map((f) => <option key={f as string} value={f as string}>{f as string}</option>)}</select>
        <input className="pb-input pb-search" style={{ width: 'min(240px, 100%)' }} placeholder="Find a spare" value={find} onChange={(e) => setFind(e.target.value)} />
      </div>
      <Card title={s.name} sub={<>{s.firm} · {centre ? `refill ${s.leadDays} days, every ${s.cycleDays} days` : `buying ${s.leadDays} days, every ${s.cycleDays} days`} · {rows.length} spare{rows.length === 1 ? '' : 's'} shown · {centre ? 'send' : 'buy'} now {q(s.totals.need)} pieces, {inr(s.totals.needValue)}</>} style={{ marginBottom: 12 }}>
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table">
            <thead><tr><th>Spare</th><th className="num">Out 3 m</th><th className="num">Out 12 m</th><th className="num">Used / month</th>{centre && <th className="num">By complaints</th>}{centre && <th className="num">Faulty back</th>}<th className="num">{centre ? 'Likely at centre' : 'Stock'}</th><th className="num">Keep</th><th className="num">{centre ? 'Send now' : 'Buy now'}</th><th className="num">Value</th><th>Last out</th>{!centre && <th>Note</th>}<th>12 months</th></tr></thead>
            <tbody>
              {shown.map((r: Row) => (
                <tr key={r.key}>
                  <td><b>{r.key}</b>{r.spike && <span style={{ color: 'var(--warn)', fontSize: 12 }}> · use jumped ({q(r.last30)} in 30 days)</span>}<div className="dim" style={{ fontSize: 12 }}>{(r.names || []).slice(0, 2).join(' | ')}</div></td>
                  <td className="num">{q(r.m3)}</td><td className="num">{q(r.m12)}</td><td className="num">{q(r.perMonth)}</td>
                  {centre && <td className="num" title="Repair complaints x spares per repair across all centres">{r.perMonthJobs ? q(r.perMonthJobs) : '—'}</td>}
                  {centre && <td className="num">{r.back12 || ''}</td>}
                  <td className="num">{q(r.onHand)}{centre && r.appCount != null ? <div className="dim" style={{ fontSize: 12 }}>app count {q(r.appCount)} (June)</div> : null}{!centre && r.minus ? <div style={{ color: 'var(--bad)', fontSize: 12 }}>{q(r.minus)} minus in Tally</div> : null}</td>
                  <td className="num">{r.regular ? q(r.keep) : <span className="dim">on request</span>}</td>
                  <td className="num" style={{ color: r.need ? 'var(--warn)' : undefined }}><b>{r.need || ''}</b></td>
                  <td className="num">{r.needValue ? inr(r.needValue) : ''}</td>
                  <td>{r.last || '—'}</td>
                  {!centre && <td style={{ fontSize: 12 }}>{FLAG[r.flag] || ''}{r.flag ? <div className="dim">{inr(r.stockValue)} in stock</div> : null}</td>}
                  <td><Spark values={r.monthly} months={months} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {more}
        {!rows.length && <div className="dim" style={{ padding: 16 }}>Nothing here{only === 'need' ? ' to send or buy now' : ''}.</div>}
      </Card>
      {centre && (s.complaints || []).length > 0 && (
        <Card title="Complaints by product (last 12 months)" sub="From the complaint register and the app" style={{ marginBottom: 12 }}>
          <div style={{ overflowX: 'auto' }}>
            <table className="pb-table">
              <thead><tr><th>Product</th><th className="num">Complaints</th><th className="num">Last 3 m</th><th className="num">Per month</th><th className="num">Installations</th><th className="num">Replaced</th><th className="num">Repaired</th><th className="num">Spares sent</th><th className="num">Spares per repair</th><th>Parts named</th></tr></thead>
              <tbody>{s.complaints.map((c: Row) => <tr key={c.family}><td>{c.family}</td><td className="num">{c.total12}</td><td className="num">{c.m3}</td><td className="num">{q(c.perMonth)}</td><td className="num">{c.installs || ''}</td><td className="num">{c.replaced || ''}</td><td className="num">{c.repaired || ''}</td><td className="num">{c.spares12 || ''}</td><td className="num">{c.sparesPerJob ?? '—'}</td><td style={{ fontSize: 12 }}>{c.parts}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
      {centre && (s.defectiveBack || []).length > 0 && (
        <Card title="Whole products this centre sent back as defective (12 months)">
          <div style={{ overflowX: 'auto' }}>
            <table className="pb-table"><thead><tr><th>Product</th><th className="num">Pieces</th><th className="num">Value</th></tr></thead>
              <tbody>{s.defectiveBack.slice(0, 50).map((p: Row) => <tr key={p.name}><td>{p.name}</td><td className="num">{q(p.units)}</td><td className="num">{inr(p.value)}</td></tr>)}</tbody></table>
          </div>
        </Card>
      )}
    </>
  );
}

function Spark({ values, months }: { values: number[]; months: string[] }) {
  const max = Math.max(1, ...(values || []));
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 1, height: 22 }} title={(values || []).map((v, i) => `${monthLabel(months[i] || '')}: ${v}`).join('\n')}>
      {(values || []).map((v, i) => <i key={i} style={{ display: 'block', width: 5, height: `${Math.max(v ? 3 : 1, (v / max) * 22)}px`, background: v ? 'var(--accent-text)' : 'var(--border, #ddd)' }} />)}
    </div>
  );
}

function Replacements({ rows, months }: { rows: Row[]; months: string[] }) {
  const [sam, setSam] = useState<'avatar' | 'all'>('avatar');
  const brand = useCompany((s) => (s.profile.brand.mode === 'match' ? s.profile.brand.name : '')) || 'Our own';
  const [firm, setFirm] = useState<Firm3>('all');
  const [find, setFind] = useState('');
  const list = useMemo(() => { const f = find.trim().toLowerCase(); return rows.filter((r) => (sam === 'all' || r.avatar) && (firm === 'all' || r.tag === firm) && (!f || `${r.product} ${r.family}`.toLowerCase().includes(f))); }, [rows, sam, firm, find]);
  const { shown, more } = useMore(list, 60, 200);
  const units = list.reduce((a, r) => a + r.m12, 0), value = list.reduce((a, r) => a + r.value12, 0);
  return (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <Seg<'avatar' | 'all'> value={sam} onChange={setSam} options={[{ key: 'avatar', label: `${brand} brand` }, { key: 'all', label: 'All brands' }]} />
        <FirmSeg value={firm} onChange={setFirm} />
        <input className="pb-input pb-search" style={{ width: 'min(240px, 100%)' }} placeholder="Find a product" value={find} onChange={(e) => setFind(e.target.value)} />
      </div>
      <Card title={sam === 'avatar' ? `Defective ${brand} products taken back from shops` : 'Defective products taken back from shops (all brands)'} sub={<>Replacement vouchers, last 12 months: {q(units)} pieces, {inr(value)} at our cost. Each needs a fresh piece or a repair: keep aside = pieces per month × (buying days + 30) ÷ 30 + cushion.</>}>
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table">
            <thead><tr><th>Product</th><th>Firm</th><th className="num">Back 3 m</th><th className="num">Back 12 m</th><th className="num">Per month</th><th className="num">Keep aside</th><th className="num">Value 12 m</th><th>Last</th><th>12 months</th></tr></thead>
            <tbody>{shown.map((r) => <tr key={r.tag + r.product}><td>{r.product}{r.spike && <span style={{ color: 'var(--warn)', fontSize: 12 }}> · more coming back lately</span>}<div className="dim" style={{ fontSize: 12 }}>{r.family}</div></td><td>{r.tag}</td><td className="num">{q(r.m3)}</td><td className="num">{q(r.m12)}</td><td className="num">{q(r.perMonth)}</td><td className="num"><b>{r.keepAside || ''}</b></td><td className="num">{inr(r.value12)}</td><td>{r.last}</td><td><Spark values={r.monthly} months={months} /></td></tr>)}</tbody>
          </table>
        </div>
        {more}
      </Card>
    </>
  );
}

function Settings({ scopes, settings, onSaved }: { scopes: Row[]; settings: Row; onSaved: () => void }) {
  const [lead, setLead] = useState<Record<string, string>>(() => Object.fromEntries(scopes.map((s) => [String(s.centreId), String(settings?.centreLead?.[s.centreId] ?? '')])));
  const [cycle, setCycle] = useState(String(settings?.centreCycleDays ?? 30));
  const [back, setBack] = useState(String(settings?.backLeadDays ?? 7));
  const [backCycle, setBackCycle] = useState(String(settings?.backCycleDays ?? 30));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try { await post('/spares/settings', { centreLead: lead, centreCycleDays: cycle, backLeadDays: back, backCycleDays: backCycle }); toast('Saved. The plan is worked out again.'); onSaved(); }
    catch (e: any) { toast(e.message, 'bad'); } finally { setSaving(false); }
  };
  return (
    <Card title="Refill and buying days" sub={`Empty = ${settings?.centreLeadDays ?? 7} days, the usual refill time. Change it only for a centre that takes longer or shorter.`} pad>
      <table className="pb-table" style={{ maxWidth: 620 }}>
        <thead><tr><th>Service centre</th><th className="num">Days for spares to reach it</th></tr></thead>
        <tbody>{scopes.map((s) => <tr key={s.id}><td>{placeName(s)} <span className="dim">· {s.firm}</span></td><td className="num"><input className="pb-input" style={{ width: 80 }} inputMode="numeric" value={lead[String(s.centreId)] ?? ''} placeholder={String(settings?.centreLeadDays ?? 7)} onChange={(e) => setLead({ ...lead, [String(s.centreId)]: e.target.value })} /></td></tr>)}</tbody>
      </table>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', margin: '14px 0' }}>
        <label>Days between refills <input className="pb-input" style={{ width: 70 }} value={cycle} onChange={(e) => setCycle(e.target.value)} /></label>
        <label>Back office buying days <input className="pb-input" style={{ width: 70 }} value={back} onChange={(e) => setBack(e.target.value)} /></label>
        <label>Days between buying <input className="pb-input" style={{ width: 70 }} value={backCycle} onChange={(e) => setBackCycle(e.target.value)} /></label>
      </div>
      <Btn tone="primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Btn>
    </Card>
  );
}
