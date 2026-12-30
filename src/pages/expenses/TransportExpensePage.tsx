import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/useAuth';
import { concreteFirmAccess } from '../../app/firmScopeRules';
import { call, post, inr, pc, num, dmy, toYmd, type Row } from './api';
import { Hero, Fact, Card, Btn, Seg, Empty, Spinner, Pill, lakh, FirmSeg, firmName, useDraft, DraftNote, useOneFirm } from './look';
import { useTopBarFirm3, useTopBarDates } from './topBar';
import { exportMultiSheetXlsx } from '../../utils/xlsxExport';
import { ratesForParty } from '../../mobile/screens/transportFields';
import { can } from '../../lib/permissions';
import { rupees } from '../../app/purchaseFreight';
import { PurchaseForm, PurchaseRegister } from './PurchaseRegister';
import { SplitCards, TransporterWise, transportWiseExcel, bucketLabel, type Bucket } from './TransportSplit';

type Kind = 'purchase' | 'sales';
type Show = 'pending' | 'done' | 'all';
type Quick = 'today' | 'yesterday' | 'week' | 'd30' | 'month' | 'last' | 'year' | 'last12' | 'custom';
type Rate = { company?: string; party?: string; name: string; station?: string; perNag: number | string; bilty?: number | string; confirmed?: boolean };
const rkey = (s: string) => String(s || '').normalize('NFC').trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function rangeOf(q: Quick, custom: { from: string; to: string }, now = new Date()) {
  const t = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (q === 'today') return { from: iso(t), to: iso(t) };
  if (q === 'yesterday') { const y = new Date(t.getTime() - 864e5); return { from: iso(y), to: iso(y) }; }
  if (q === 'week') { const back = (t.getDay() + 6) % 7; return { from: iso(new Date(t.getTime() - back * 864e5)), to: iso(t) }; }
  if (q === 'd30') return { from: iso(new Date(t.getTime() - 29 * 864e5)), to: iso(t) };
  if (q === 'month') return { from: iso(new Date(t.getFullYear(), t.getMonth(), 1)), to: iso(t) };
  if (q === 'last') return { from: iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)), to: iso(new Date(t.getFullYear(), t.getMonth(), 0)) };
  if (q === 'year') return { from: iso(new Date(t.getMonth() >= 3 ? t.getFullYear() : t.getFullYear() - 1, 3, 1)), to: iso(t) };
  if (q === 'last12') return { from: iso(new Date(t.getFullYear(), t.getMonth() - 11, 1)), to: iso(t) };
  return custom;
}
const QUICK: { key: Quick; label: string }[] = [
  { key: 'today', label: 'Today' }, { key: 'yesterday', label: 'Yesterday' }, { key: 'week', label: 'This week' },
  { key: 'd30', label: 'Last 30 days' }, { key: 'month', label: 'This month' }, { key: 'last', label: 'Last month' },
  { key: 'year', label: 'This year' }, { key: 'last12', label: 'Last 12 months' }, { key: 'custom', label: 'Dates' },
];
const TITLE: Record<Kind, string> = { purchase: 'Purchase transport expenses', sales: 'Sales transport expenses' };
const PATH: Record<Kind, string> = { purchase: '/transport-expenses/purchase', sales: '/transport-expenses/sales' };

const agoText = (iso: string | null) => {
  if (!iso) return 'never';
  const h = (Date.now() - Date.parse(iso)) / 36e5;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
};
function SyncNote({ d, kind }: { d: Row; kind: Kind }) {
  const syncs: { name: string; company: string; syncedAt: string | null }[] = d.latest?.syncs || [];
  const stale = syncs.filter((s) => !s.syncedAt || Date.now() - Date.parse(s.syncedAt) > 6 * 36e5);
  if (!d.fallback && !stale.length) return null;
  const word = kind === 'sales' ? 'sales' : 'purchase';
  return (
    <div className="pb-card" style={{ padding: '12px 16px', borderLeft: '3px solid var(--warn)', display: 'grid', gap: 4 }}>
      {d.fallback && <div style={{ fontWeight: 600 }}>No {word} bills dated {dmy(d.asked.from)} to {dmy(d.asked.to)} in the books yet. Showing the latest week of bills: {dmy(d.from)} to {dmy(d.to)}.</div>}
      {stale.length > 0 && (
        <div className="dim" style={{ fontSize: 'var(--t-small)' }}>
          Tally last sent data {stale.map((s) => `${s.company} ${agoText(s.syncedAt)}`).join(', ')}. Bills made after that are not here yet: open TallyPrime on the office PC with every company open, and they come in by themselves.
        </div>
      )}
    </div>
  );
}

export default function TransportExpensePage({ kind }: { kind: Kind }) {
  const nav = useNavigate();
  const [company, setCompany] = useTopBarFirm3();
  const [quick, setQuick0] = useState<Quick>('d30');
  const [custom, setCustom0] = useState(() => rangeOf('month', { from: '', to: '' }));
  const { from, to } = useMemo(() => rangeOf(quick, custom), [quick, custom]);
  const { setKey: setQuick, setCustom } = useTopBarDates<Quick>({
    key: quick, setKey: setQuick0, custom, setCustom: setCustom0, window: { from, to },
    presetOf: { today: 'today', yesterday: 'yesterday', week: 'thisWeek', month: 'thisMonth', last: 'lastMonth', year: 'thisFY' },
    rangeOf: (k, c) => rangeOf(k, c), customKey: 'custom',
  });
  const [show, setShow] = useState<Show>('all');
  const [bucket, setBucket] = useState<Bucket>('we');
  const [find, setFind] = useState('');
  const [d, setD] = useState<Row | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [tick, setTick] = useState(0);
  const [open, setOpen] = useState('');
  const [rates, setRates] = useState<Rate[]>([]);
  const [rateTick, setRateTick] = useState(0);
  const { user, permissions } = useAuth();
  // A login that may not see every company asks for its own companies one by one.
  const ownFirms = user?.role === 'Admin' ? '' : concreteFirmAccess(user).join('|');
  useEffect(() => {
    let live = true;
    const paths = ownFirms ? ownFirms.split('|').map((f) => `/transport-rates?firm=${encodeURIComponent(f)}`) : ['/transport-rates'];
    Promise.all(paths.map((p) => call(p))).then((all) => { if (live) setRates(all.flatMap((r) => r.rates || [])); }).catch(() => {});
    return () => { live = false; };
  }, [rateTick, open, ownFirms]);

  useEffect(() => {
    if (!from || !to) return;
    setBusy(true); setErr('');
    call(`/transport-expenses?kind=${kind}&from=${toYmd(from)}&to=${toYmd(to)}&company=${encodeURIComponent(company)}`).then(setD).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  }, [kind, from, to, company, tick]);

  const all: Row[] = d?.rows || [];
  const rows = useMemo(() => {
    const q = find.trim().toLowerCase();
    return all.filter((r) => (show === 'all' || r.status === show) && (!q || [r.party, r.no, r.transporter, r.lr, r.vehicle, r.dispatchLabel].some((x) => String(x || '').toLowerCase().includes(q))));
  }, [all, show, find]);
  // On the screen: bills still to do come first, and 100 bills at a time. The Excel keeps every bill in its own order.
  const [shown, setShown] = useState(100);
  useEffect(() => { setShown(100); }, [show, find, kind, from, to, company]);
  const onScreen = useMemo(() => [...rows.filter((r) => r.status === 'pending'), ...rows.filter((r) => r.status !== 'pending')], [rows]);
  const t: Row = d?.totals || {};
  const payers: Record<string, string> = d?.payers || {};
  const partyWord = kind === 'purchase' ? 'Supplier' : 'Party';

  const replace = (row: Row | null, key: string) => {
    if (!row) { setTick((x) => x + 1); return; }
    setD((cur) => (cur ? { ...cur, rows: (cur.rows || []).map((r: Row) => (r.key === key ? row : r)) } : cur));
    setOpen('');
    setTick((x) => x + 1);
  };

  const firmLabel = firmName(company);
  const downloadSplit = (b: Bucket) => {
    if (!d?.split) return;
    const title = `${TITLE[kind]} · ${firmLabel} · ${dmy(d.from)} to ${dmy(d.to)}`;
    transportWiseExcel({ kind, split: d.split, bucket: b, rows: all, title, fileName: `${TITLE[kind]} ${bucketLabel(kind, b)} transport-wise ${firmLabel} ${d.from} to ${d.to}` });
  };

  const download = () => {
    const label = firmLabel;
    const billCols = [
      { key: 'date', header: 'Date' }, { key: 'company', header: 'Company' }, { key: 'no', header: 'Bill no' }, { key: 'type', header: 'Voucher type' },
      { key: 'party', header: partyWord }, ...(kind === 'sales' ? [{ key: 'city', header: 'City' }] : []), { key: 'value', header: 'Bill value ₹' }, { key: 'goodsQty', header: 'Goods qty' },
      { key: 'transporter', header: 'Transporter' }, { key: 'station', header: 'Station' }, { key: 'lr', header: 'LR / bilty' }, { key: 'vehicle', header: 'Vehicle' },
      { key: 'nag', header: 'Nag' }, { key: 'freight', header: 'Freight ₹' }, { key: 'payerLabel', header: 'Who pays' },
      { key: 'pct', header: 'Freight % of bill' }, { key: 'perNag', header: 'Freight per nag ₹' }, { key: 'tallyFreight', header: 'Freight line in Tally bill ₹' },
      { key: 'rate', header: 'Rate per nag ₹' }, { key: 'bilty', header: 'Bilty (GR) charge ₹' }, { key: 'expected', header: 'Should cost ₹ (nag x rate + bilty)' }, { key: 'extra', header: 'Extra spent ₹ (+ over, - under)' },
      { key: 'statusLabel', header: 'Status' }, { key: 'note', header: 'Note' }, { key: 'by', header: 'Entered by' },
    ];
    const group = (keyOf: (r: Row) => string, head: string) => {
      const m = new Map<string, Row[]>();
      for (const r of rows) { const k = keyOf(r) || '(none)'; if (!m.has(k)) m.set(k, []); m.get(k)!.push(r); }
      return [...m.entries()].map(([k, list]) => {
        const done = list.filter((r) => r.status === 'done');
        const s = (l: Row[], f: string) => Math.round(l.reduce((a, r) => a + (Number(r[f]) || 0), 0) * 100) / 100;
        const value = list.some((r) => r.value == null) ? null : s(list, 'value'); 
        const doneValue = s(done, 'value'); const freight = s(done, 'freight'); const nag = s(done, 'nag');
        const nagFreight = s(done.filter((r) => r.nag > 0), 'freight'); const rated = done.filter((r) => r.extra != null);
        return { [head]: k, gr: s(done, 'bilty'), bills: list.length, done: done.length, pending: list.length - done.length, value, freight,
          pct: doneValue > 0 ? Math.round((freight / doneValue) * 10000) / 100 : null, nag, perNag: nag > 0 ? Math.round((nagFreight / nag) * 100) / 100 : null,
          expected: s(rated, 'expected'), ratedActual: s(rated, 'freight'), extra: s(rated, 'extra') };
      }).sort((a: any, b: any) => (head === 'month' ? String(a[head]).localeCompare(String(b[head])) : b.freight - a.freight));
    };
    const sumCols = (head: string, title: string) => [
      { key: head, header: title }, { key: 'bills', header: 'Bills' }, { key: 'done', header: 'With transport' }, { key: 'pending', header: 'Pending' },
      { key: 'value', header: 'Bill value ₹' }, { key: 'freight', header: 'Freight ₹ (done bills)' }, { key: 'pct', header: 'Freight % of value' },
      { key: 'nag', header: 'Nag' }, { key: 'gr', header: 'GR (bilty) charges ₹' }, { key: 'perNag', header: 'Freight per nag ₹' }, { key: 'expected', header: 'Should cost ₹ (rated bills)' },
      { key: 'ratedActual', header: 'Spent ₹ (rated bills)' }, { key: 'extra', header: 'Extra ₹ (+ over, - under)' },
    ];
    const monthShown = (k: string) => { const n = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(k.slice(5, 7)) - 1]; return n ? `${n} ${k.slice(0, 4)}` : k; };
    const monthOf = (r: Row) => `${String(r.date).slice(0, 4)}-${String(r.date).slice(4, 6)}`;
    exportMultiSheetXlsx(`${TITLE[kind]} ${label} ${from} to ${to}`, [
      { name: 'Bills', columns: billCols, rows: rows.map((r) => ({ ...r, date: dmy(r.date), statusLabel: r.status === 'pending' ? 'Pending' : r.source === 'Tally bill' ? 'From Tally bill' : 'Entered' })) },
      { name: 'By month', columns: sumCols('month', 'Month'), rows: group(monthOf, 'month').map((r: any) => ({ ...r, month: monthShown(r.month) })) },
      { name: 'By transporter', columns: sumCols('transporter', 'Transporter'), rows: group((r) => r.transporter, 'transporter') },
      { name: 'By station', columns: sumCols('station', 'Transporter · station'), rows: group((r) => (r.transporter ? `${r.transporter}${r.station ? ` · ${r.station}` : ''}` : ''), 'station') },
      { name: kind === 'purchase' ? 'By supplier' : 'By party', columns: sumCols('party', partyWord), rows: group((r) => r.party, 'party') },
    ]);
  };

  return (
    <div className="pb" style={{ display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <Hero<Kind>
        eyebrow="Expenses · Transport"
        title={TITLE[kind]}
        sub={kind === 'sales'
          ? 'Every sales bill with its freight, nag and who pays. The dispatcher fills these in the Dispatch app with the vehicle and LR; anything missing can be entered here.'
          : 'Every purchase bill with the freight paid to bring it in, its nag and who paid. Enter the freight on each bill; a freight line already on the Tally bill is counted.'}
        facts={d ? <>
          <Fact value={num(t.pending)} label="bills pending" tone={t.pending ? 'warn' : 'ok'} />
          <Fact value={lakh(t.freight)} label="freight entered" />
          <Fact value={t.pct == null ? '—' : pc(t.pct)} label="of bill value" />
          <Fact value={t.perNag == null ? '—' : inr(t.perNag)} label="per nag" />
        </> : null}
        tabs={[{ key: 'purchase', label: 'Purchase' }, { key: 'sales', label: 'Sales' }]}
        tab={kind} onTab={(k) => nav(PATH[k])}
      />

      {kind === 'purchase' && <PurchaseRegister company={company} onSaved={() => setTick((x) => x + 1)} />}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <Seg<Quick> value={quick} onChange={setQuick} options={QUICK} />
        {quick === 'custom' && (
          <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="date" className="pb-input" style={{ width: 150 }} value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            <span style={{ color: 'var(--text-3)' }}>to</span>
            <input type="date" className="pb-input" style={{ width: 150 }} value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
          </span>
        )}
        <FirmSeg value={company} onChange={setCompany} />
        {busy && <span className="pb-spin" />}
      </div>

      {err && <div className="pb-card" style={{ padding: 14, color: 'var(--bad)' }}>{err}</div>}
      {!d && !err && <Spinner label="Reading the bills…" />}
      {d && <SyncNote d={d} kind={kind} />}

      {d && (
        <>
          {d.split && (
            <>
              <SplitCards kind={kind} split={d.split} bucket={bucket} onBucket={setBucket} />
              {d.split.pending?.bills > 0 && (
                <div className="dim" style={{ fontSize: 'var(--t-sm)', marginTop: -6 }}>
                  {num(d.split.pending.bills)} bills have no transport entered yet and are in none of these.{' '}
                  <button className="pb-link" style={{ background: 'none', border: 0, padding: 0, color: 'var(--accent, var(--info))', cursor: 'pointer', textDecoration: 'underline' }} onClick={() => setShow('pending')}>Show them below</button>
                </div>
              )}
              <TransporterWise kind={kind} split={d.split} bucket={bucket} rows={all} title={`${dmy(d.from)} to ${dmy(d.to)} · ${firmLabel}`} onExcel={() => downloadSplit(bucket)} />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <span className="dim" style={{ fontSize: 'var(--t-sm)' }}>Excel transport-wise:</span>
                {(['we', 'party', 'own'] as Bucket[]).map((b) => <Btn key={b} small tone={b === 'we' ? 'primary' : undefined} onClick={() => downloadSplit(b)} disabled={!d.split[b]?.bills}>{bucketLabel(kind, b)}</Btn>)}
                <Btn small tone="ghost" onClick={download} disabled={!rows.length}>Old Excel (all bills)</Btn>
              </div>
            </>
          )}
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
            <Tile label="Bills" value={num(t.bills)} sub={`${lakh(t.value)} bill value`} />
            <Tile label="Pending (no transport)" value={num(t.pending)} sub={`${lakh(t.pendingValue)} bill value`} tone={t.pending ? 'var(--warn)' : 'var(--ok)'} onClick={() => setShow('pending')} />
            <Tile label="Freight on done bills" value={lakh(t.freight)} sub={`${t.pct == null ? '—' : pc(t.pct)} of ${lakh(t.doneValue)}`} onClick={() => setShow('done')} />
            <Tile label="We pay + own vehicle" value={lakh(t.ourFreight)} sub={`${t.ourPct == null ? '—' : pc(t.ourPct)} of bill value · ${kind === 'sales' ? 'party pays' : 'supplier paid'} ${lakh(t.partyFreight)}`} />
            <Tile label="Nag" value={num(t.nag)} sub={`${t.perNag == null ? '—' : inr(t.perNag)} freight per nag · ${num(t.goodsQty)} goods qty`} />
            <Tile label="Rate card vs spent" value={t.ratedBills ? `${t.extra > 0 ? '+' : ''}${inr(t.extra)}` : '—'} tone={t.extra > 0 ? 'var(--bad)' : t.ratedBills ? 'var(--ok)' : undefined}
              sub={t.ratedBills ? `${num(t.ratedBills)} bills should cost ${inr(t.expected)}, spent ${inr(t.ratedActual)}` : 'Bills with a rate-card transporter and nag show here'} />
          </div>

          <RateCard all={rates} company={company} canEdit={can(permissions, 'managePricing')} onSaved={() => setRateTick((x) => x + 1)} />

          <Card
            title={show === 'pending' ? 'Bills with no transport yet' : show === 'done' ? 'Bills with transport entered' : 'All bills'}
            sub={`${dmy(d.from)} to ${dmy(d.to)} · ${rows.length} bills. Tap a bill to enter or change its transport.` + (kind === 'sales' && t.dispatch ? ` Dispatch: ${t.dispatch.sent || 0} marked sent, ${t.dispatch.packed || 0} packed, ${t.dispatch.to_send || 0} to send, ${t.dispatch.not_sent || 0} not sent, ${t.dispatch.assumed || 0} never marked (older than 3 days, counted as sent). The dispatcher has filled transport on ${t.done || 0} of ${t.bills || 0} bills.` : '')}
            right={<div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <Seg<Show> value={show} onChange={setShow} options={[{ key: 'pending', label: `Pending ${t.pending || 0}` }, { key: 'done', label: `Done ${t.done || 0}` }, { key: 'all', label: 'All' }]} />
              <input className="pb-input pb-search" style={{ width: 'min(220px, 100%)' }} placeholder={`Find ${partyWord.toLowerCase()}, bill, LR`} value={find} onChange={(e) => setFind(e.target.value)} />
              <Btn small onClick={download} disabled={!rows.length}>Download Excel</Btn>
            </div>}
          >
            {!rows.length ? <Empty title={show === 'pending' ? 'No bill is pending' : 'No bills here'} sub={show === 'pending' ? 'Every bill of these dates has its transport entered.' : 'Try other dates or firms.'} /> : (
              <div style={{ overflowX: 'auto' }}>
                <table className="pb-table">
                  <thead><tr>
                    <th>Date</th><th>Bill</th><th>{partyWord}</th>{kind === 'sales' && <th>Dispatch</th>}<th className="num">Bill value</th><th className="num">Goods</th>
                    <th>Transporter / LR</th><th className="num">Nag</th><th className="num">Freight</th><th>Who pays</th><th className="num">% of bill</th><th className="num">Per nag</th><th className="num">Rate / nag</th><th className="num">Should cost</th><th className="num">Extra</th><th />
                  </tr></thead>
                  <tbody>
                    {onScreen.slice(0, shown).map((r) => (
                      <React.Fragment key={r.firm + r.key}>
                        <tr onClick={() => setOpen(open === r.key ? '' : r.key)} style={{ cursor: 'pointer' }}>
                          <td>{dmy(r.date)}</td>
                          <td className="normal-nums">{r.no}<div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{r.company}</div></td>
                          <td style={{ maxWidth: 260 }}>{r.party}{r.city ? <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>→ {r.city}</div> : null}</td>
                          {kind === 'sales' && <td>{r.dispatch === 'sent' ? <Pill tone="ok">{r.dispatchLabel}</Pill> : r.dispatch === 'packed' ? <Pill tone="info">Packed</Pill> : r.dispatch === 'not_sent' ? <Pill tone="bad">{r.dispatchLabel}</Pill> : r.dispatch === 'to_send' ? <Pill tone="warn">To send</Pill> : <span className="dim" title="Older than 3 days and never marked: the Dispatch app counts it as sent">{r.dispatchLabel}</span>}</td>}
                          <td className="num">{inr(r.value)}</td>
                          <td className="num">{num(r.goodsQty)}</td>
                          <td>{[r.station ? `${r.transporter} → ${r.station}` : r.transporter, r.lr ? `LR ${r.lr}` : '', r.vehicle].filter(Boolean).join(' · ') || <span className="dim">—</span>}</td>
                          <td className="num">{r.nag ? num(r.nag) : '—'}</td>
                          <td className="num">{r.freight == null ? '—' : inr(r.freight)}{r.tallyFreight && r.source !== 'Tally bill' ? <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>Tally bill {inr(r.tallyFreight)}</div> : null}</td>
                          <td>{r.status === 'pending' ? <Pill tone="warn">Pending</Pill> : <>{r.payerLabel || '—'}{r.source === 'Tally bill' && <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>from Tally bill</div>}</>}</td>
                          <td className="num">{r.pct == null ? '—' : pc(r.pct)}</td>
                          <td className="num">{r.perNag == null ? '—' : inr(r.perNag)}</td>
                          <td className="num">{r.rate == null ? '—' : inr(r.rate)}</td>
                          <td className="num">{r.expected == null ? '—' : inr(r.expected)}</td>
                          <td className="num" style={{ color: r.extra > 0 ? 'var(--bad)' : r.extra < 0 ? 'var(--ok)' : undefined, fontWeight: r.extra ? 600 : undefined }}>{r.extra == null ? '—' : `${r.extra > 0 ? '+' : ''}${inr(r.extra)}`}</td>
                          <td className="dim">{open === r.key ? '▾' : '›'}</td>
                        </tr>
                        {open === r.key && (
                          <tr><td colSpan={15} style={{ background: 'var(--surface-2)' }}>
                            {kind === 'purchase' ? <PurchaseForm row={r} rows={all} hints={d.hints?.[r.company]} onSaved={() => { setOpen(''); setTick((x) => x + 1); }} onCancel={() => setOpen('')} /> : <EntryForm kind={kind} row={r} payers={payers} rates={ratesForParty(rates.filter((x) => x.company === r.company), r.party)} onSaved={(row) => replace(row, r.key)} onCancel={() => setOpen('')} />}
                          </td></tr>
                        )}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
                {onScreen.length > shown && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '12px 16px' }}>
                    <Btn small onClick={() => setShown((n) => n + 100)}>Show 100 more</Btn>
                    <span className="dim" style={{ fontSize: 'var(--t-sm)' }}>Showing {num(shown)} of {num(onScreen.length)} bills. Use the search box to find one bill.</span>
                  </div>
                )}
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, sub, tone, onClick }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string; onClick?: () => void }) {
  return (
    <button className="pb-card" onClick={onClick} disabled={!onClick} style={{ textAlign: 'left', padding: '14px 16px', borderLeft: `4px solid ${tone || 'var(--border)'}`, cursor: onClick ? 'pointer' : 'default' }}>
      <div className="dim" style={{ fontSize: 'var(--t-tiny)', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>{label}</div>
      <div className="pb-num" style={{ fontFamily: 'var(--f-display)', fontSize: 26, fontWeight: 700, lineHeight: 1.2, color: tone }}>{value}</div>
      {sub && <div className="dim" style={{ fontSize: 'var(--t-sm)' }}>{sub}</div>}
    </button>
  );
}

function EntryForm({ kind, row, payers, rates, onSaved, onCancel }: { kind: Kind; row: Row; payers: Record<string, string>; rates: Rate[]; onSaved: (row: Row | null) => void; onCancel: () => void }) {
  const entered = row.source === 'Entered';
  const [f, setF, dropDraft, draftState, discard] = useDraft(`${kind}|${row.firm}|${row.key}`, () => ({
    transporter: row.transporter || '', station: row.station || '', lr: row.lr || '', vehicle: row.vehicle || '',
    nag: row.nag ? String(row.nag) : '', freight: entered && row.freight != null ? String(row.freight) : '', payer: entered ? row.payer || '' : '', note: row.note || '',
  }), row.at || '');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  const cardOf = (name: string, station: string) => (rkey(station) && rates.find((x) => rkey(x.name) === rkey(name) && rkey(x.station || '') === rkey(station))) || rates.find((x) => rkey(x.name) === rkey(name) && !rkey(x.station || '')) || null;
  const shouldOf = (v: typeof f) => { const c = cardOf(v.transporter, v.station); const n = rupees(v.nag); return c && n > 0 && v.payer !== 'own' ? Math.round((Number(c.perNag) * n + (Number(c.bilty) || 0)) * 100) / 100 : null; };
  const autoOf = (v: typeof f) => { const x = shouldOf(v); return x == null ? '' : String(x); };
  const stations = [...new Set(rates.filter((x) => rkey(x.name) === rkey(f.transporter) && x.station).map((x) => x.station as string))];
  const setFA = (next: typeof f) => {
    if (next.freight !== f.freight) { setF(next); return; }
    const wasAuto = f.freight === '' || f.freight === autoOf(f);
    setF(wasAuto ? { ...next, freight: autoOf(next) } : next);
  };
  const card = cardOf(f.transporter, f.station); const should = shouldOf(f);
  const paid = rupees(f.freight);
  const pct = paid > 0 && row.value > 0 ? (paid / row.value) * 100 : null;
  const perNag = paid > 0 && rupees(f.nag) > 0 ? paid / rupees(f.nag) : null;
  const save = async (clear = false) => {
    setBusy(true); setMsg('');
    try {
      const body = clear ? { ...f, nag: '', freight: '', payer: '' } : f;
      const r = await post('/transport-expenses/save', { kind, key: row.key, firm: row.firm, baseAt: row.at || '', ...body });
      dropDraft(); onSaved(r.row || null);
    } catch (e: any) { setMsg(e.message); } finally { setBusy(false); }
  };
  const input = (k: keyof typeof f, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label style={{ display: 'grid', gap: 4, fontSize: 'var(--t-sm)' }}><span className="dim">{label}</span>
      <input className="pb-input" value={f[k]} onChange={(e) => setFA({ ...f, [k]: e.target.value })} {...props} /></label>
  );
  return (
    <div style={{ display: 'grid', gap: 12, padding: '6px 2px' }} onClick={(e) => e.stopPropagation()}>
      <DraftNote state={draftState} onDiscard={discard} />
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        {input('transporter', 'Transporter', { list: 'te-rate-names' })}
        <datalist id="te-rate-names">{[...new Set(rates.map((r) => r.name))].map((n) => <option key={n} value={n} />)}</datalist>
        {input('station', card ? `Station (₹${card.perNag}/nag${Number(card.bilty) ? ` + ₹${card.bilty} bilty` : ''})` : 'Station', { list: 'te-rate-stations' })}
        <datalist id="te-rate-stations">{stations.map((x) => <option key={x} value={x} />)}</datalist>
        {input('lr', 'LR / bilty no')}
        {input('vehicle', 'Vehicle no')}
        {input('nag', 'Nag (packages)', { inputMode: 'numeric' })}
        {input('freight', 'Freight ₹', { inputMode: 'decimal' })}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <span className="dim" style={{ fontSize: 'var(--t-sm)' }}>Who pays</span>
        <Seg<string> value={f.payer} onChange={(v) => setFA({ ...f, payer: v })} options={Object.entries(payers).map(([key, label]) => ({ key, label }))} />
        <span className="dim" style={{ fontSize: 'var(--t-sm)' }}>{pct != null ? `${pc(pct)} of the bill` : ''}{perNag != null ? ` · ${inr(perNag)} per nag` : ''}{should != null ? ` · rate says ${inr(should)}` : ''}</span>
      </div>
      {input('note', 'Note')}
      {msg && <div style={{ color: 'var(--bad)', fontSize: 'var(--t-sm)' }}>{msg}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Btn tone="primary" onClick={() => save(false)} disabled={busy || !(f.freight.trim() || f.payer)}>{busy ? 'Saving…' : 'Save'}</Btn>
        {entered && <Btn tone="ghost" onClick={() => save(true)} disabled={busy}>Clear freight (back to pending)</Btn>}
        <Btn tone="ghost" onClick={() => { dropDraft(); onCancel(); }} disabled={busy}>Cancel</Btn>
      </div>
      {kind === 'sales' && <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>Saved on the bill's dispatch record, so the Dispatch app shows it too. It does not change whether the bill is marked sent.</div>}
    </div>
  );
}

type RateRow = { party: string; name: string; station: string; perNag: string; bilty: string; confirmed: boolean };
const toRow = (r: Rate): RateRow => ({ party: r.party || '', name: r.name, station: r.station || '', perNag: String(r.perNag ?? ''), bilty: Number(r.bilty) ? String(r.bilty) : '', confirmed: r.confirmed !== false });
export function parseRates(text: string): RateRow[] {
  const out: RateRow[] = [];
  const hasStatus = /\t[^\t\n]*confirm/i.test(text);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    if (!line.trim()) continue;
    const cells = line.split('\t').map((c) => c.trim());
    if (cells.length >= 3) {
      const [name, station, nagC, bilty, status] = cells;
      const p = String(nagC || '').replace(/[^0-9.]/g, '');
      if (!name || !p || /transporter/i.test(name)) continue;
      out.push({ party: '', name, station: station || '', perNag: p, bilty: String(bilty || '').replace(/[^0-9.]/g, ''), confirmed: status ? !/karna|pending|not/i.test(status) : !hasStatus });
      continue;
    }
    const m = line.trim().match(/^(.*?)[\s,:\-\t=]+(?:rs\.?|₹)?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:\/-|per nag|\/nag)?\s*$/i);
    if (m && m[1].trim()) out.push({ party: '', name: m[1].trim(), station: '', perNag: m[2], bilty: '', confirmed: true });
  }
  return out;
}
function PartyAdd({ disabled, onAdd }: { disabled: boolean; onAdd: (party: string, perNag: string) => void }) {
  const [party, setParty] = useState(''); const [perNag, setPerNag] = useState('');
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <input className="pb-input" style={{ flex: '1 1 220px' }} list="te-rate-parties" placeholder="Party name" aria-label="Party name" value={party} onChange={(e) => setParty(e.target.value)} />
      <input className="pb-input" style={{ width: 110 }} inputMode="decimal" placeholder="₹ per nag" aria-label="Rupees per nag" value={perNag} onChange={(e) => setPerNag(e.target.value.replace(/[^0-9.]/g, ''))} />
      <Btn small disabled={disabled || !party.trim() || !Number(perNag)} onClick={() => { onAdd(party.trim(), perNag); setParty(''); setPerNag(''); }}>+ Add party</Btn>
    </div>
  );
}
function RateCard({ all, company, canEdit, onSaved }: { all: Rate[]; company: string; canEdit: boolean; onSaved: () => void }) {
  const [co, setCo, firms] = useOneFirm(company);
  const coName = firmName(co);
  const rates = useMemo(() => all.filter((r) => r.company === co), [all, co]);
  const [open, setOpen] = useState(false);
  const [list, putList] = useState<RateRow[]>([]);
  // Changed rates of each firm, kept until they are saved. Another firm's button or fresh rates from the server do not replace them.
  const unsaved = useRef<Record<string, RateRow[]>>({});
  const setList = (next: RateRow[]) => { unsaved.current[co] = next; putList(next); };
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  useEffect(() => { putList(unsaved.current[co] || rates.map(toRow)); }, [rates, co]);
  const k = (r: RateRow) => `${rkey(r.name)}|${rkey(r.station)}|${rkey(r.party)}`;
  const [parties, setParties] = useState<string[]>([]);
  const [partyPaste, setPartyPaste] = useState('');
  useEffect(() => {
    if (!open || !canEdit) return undefined;
    let live = true; setParties([]);
    call(`/transport-rates/parties?company=${encodeURIComponent(co)}`).then((r) => { if (live) setParties(r.parties || []); }).catch(() => {});
    return () => { live = false; };
  }, [open, co, canEdit]);
  const inTally = useMemo(() => new Map(parties.map((p) => [rkey(p), p])), [parties]);
  const main = list.find((r) => r.name && !r.party && !r.station) || list.find((r) => r.name && !r.party);
  const partyRow = (party: string, perNag: string, bilty?: string): RateRow => ({ party, name: main?.name || '', station: '', perNag, bilty: bilty || main?.bilty || '', confirmed: true });
  const addPartyPaste = () => {
    const add: RateRow[] = []; const bad: string[] = [];
    for (const line of partyPaste.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const m = line.includes('\t') ? line.split('\t').map((x) => x.trim()) : (line.trim().match(/^(.*?)[\s,:\-=]+(?:rs\.?|₹)?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:\/-)?$/i) || []).slice(1);
      const rate = String(m[1] || '').replace(/[^0-9.]/g, '');
      if (!m[0] || !rate) { bad.push(line.trim()); continue; }
      add.push(partyRow(inTally.get(rkey(m[0])) || m[0], rate, String(m[2] || '').replace(/[^0-9.]/g, '')));
    }
    if (!main) { setMsg('Add the transporter and its usual rate first.'); return; }
    if (!add.length) { setMsg('No party rates found. Write one party on each line, like "Lakeview Electricals - 60".'); return; }
    const byKey = new Map(list.map((r) => [k(r), r]));
    for (const r of add) byKey.set(k(r), r);
    setList([...byKey.values()]); setPartyPaste(bad.join('\n'));
    setMsg(`${add.length} party rates added below. Press Save rate card.${bad.length ? ` ${bad.length} lines were not understood and are still in the box.` : ''}`);
  };
  const addPasted = () => {
    const add = parseRates(paste);
    if (!add.length) { setMsg('No rate lines found. Copy the Transporter, Station, Nag charge, Bilty and Status columns from Excel.'); return; }
    const byKey = new Map(list.map((r) => [k(r), r]));
    for (const r of add) byKey.set(k(r), r);
    setList([...byKey.values()]); setPaste(''); setMsg(`${add.length} added to the list below. Press Save rate card.`);
  };
  const save = async () => {
    setBusy(true); setMsg('');
    try { await post('/transport-rates/save', { company: co, rates: list.filter((r) => String(r.name).trim()) }); delete unsaved.current[co]; setMsg('Saved.'); onSaved(); }
    catch (e: any) { setMsg(e.message); } finally { setBusy(false); }
  };
  const set = (i: number, patch: Partial<RateRow>) => setList(list.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const names = new Set(rates.map((r) => rkey(r.name))).size;
  const own = rates.filter((r) => r.party).length;
  const unconfirmed = rates.filter((r) => r.confirmed === false).length;
  const waiting = firms.filter((x) => x.key !== co && unsaved.current[x.key]).map((x) => x.label);
  return (
    <Card title={`Transport rate card${firms.length ? ` · ${coName}` : ''}`} sub={rates.length ? `${names} transporters, ${rates.length - own} rates${own ? `, ${own} parties with their own rate` : ''}${unconfirmed ? ` (${unconfirmed} not confirmed yet)` : ''}. The Dispatch app fills freight as nag × rate + bilty; the dispatcher can change it.` : `No rates for ${coName} yet. Paste the rate list from Excel.`}
      right={<span style={{ display: 'flex', gap: 6 }}>
        {firms.map((x) => <Btn key={x.key} small tone={x.key === co ? 'primary' : 'ghost'} onClick={() => { setMsg(''); setPaste(''); setCo(x.key); }}>{x.label}</Btn>)}
        <Btn small onClick={() => setOpen(!open)}>{open ? 'Close' : !canEdit ? 'See rates' : rates.length ? 'Edit rates' : 'Add rates'}</Btn>
      </span>}>
      {waiting.length > 0 && <p className="dim" style={{ margin: '0 0 10px', fontSize: 'var(--t-sm)', color: 'var(--warn)' }}>Changed rates of {waiting.join(' and ')} are kept here but not saved yet. Open {waiting.length > 1 ? 'each firm' : 'that firm'} and press Save rate card.</p>}
      {open && (
        <fieldset disabled={!canEdit} style={{ display: 'grid', gap: 12, border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <div style={{ overflowX: 'auto' }}>
            <table className="pb-table">
              <thead><tr><th>Transporter</th><th>Station</th><th className="num">₹ per nag</th><th className="num">Bilty ₹</th><th>Confirmed</th><th /></tr></thead>
              <tbody>
                {list.map((r, i) => (r.party ? null : (
                  <tr key={i}>
                    <td><input className="pb-input" value={r.name} onChange={(e) => set(i, { name: e.target.value })} /></td>
                    <td><input className="pb-input" value={r.station} placeholder="any" onChange={(e) => set(i, { station: e.target.value })} /></td>
                    <td className="num"><input className="pb-input" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" value={r.perNag} onChange={(e) => set(i, { perNag: e.target.value.replace(/[^0-9.]/g, '') })} /></td>
                    <td className="num"><input className="pb-input" style={{ width: 80, textAlign: 'right' }} inputMode="decimal" value={r.bilty} onChange={(e) => set(i, { bilty: e.target.value.replace(/[^0-9.]/g, '') })} /></td>
                    <td><input type="checkbox" checked={r.confirmed} onChange={(e) => set(i, { confirmed: e.target.checked })} aria-label={`${r.name} ${r.station} rate confirmed`} /></td>
                    <td><Btn small tone="ghost" onClick={() => setList(list.filter((_, j) => j !== i))}>Remove</Btn></td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
          {canEdit ? (<>
          <div><Btn small tone="ghost" onClick={() => setList([...list, { party: '', name: '', station: '', perNag: '', bilty: '', confirmed: true }])}>+ Add a rate</Btn></div>
          <label style={{ display: 'grid', gap: 4, fontSize: 'var(--t-sm)' }}><span className="dim">Or paste from Excel: Transporter, Station, Nag charge, Bilty, Status columns (or "Bharat Roadways - 45")</span>
            <textarea className="pb-input" rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} /></label>
          <div style={{ display: 'grid', gap: 8, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
            <b>Parties with their own rate</b>
            <span className="dim" style={{ fontSize: 'var(--t-sm)' }}>Every other party is charged the usual rate above.</span>
            <datalist id="te-rate-parties">{parties.map((p) => <option key={p} value={p} />)}</datalist>
            {list.some((r) => r.party) && (
              <div style={{ overflowX: 'auto' }}>
                <table className="pb-table">
                  <thead><tr><th>Party</th><th>Transporter</th><th className="num">₹ per nag</th><th className="num">Bilty ₹</th><th /></tr></thead>
                  <tbody>
                    {list.map((r, i) => (!r.party ? null : (
                      <tr key={i}>
                        <td>{r.party}{parties.length > 0 && !inTally.has(rkey(r.party)) && <div style={{ color: 'var(--bad)', fontSize: 'var(--t-tiny)' }}>Not a party name in Tally. Remove it and pick the right name.</div>}</td>
                        <td>{r.name}{r.station ? ` · ${r.station}` : ''}</td>
                        <td className="num"><input className="pb-input" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" aria-label={`${r.party} rupees per nag`} value={r.perNag} onChange={(e) => set(i, { perNag: e.target.value.replace(/[^0-9.]/g, '') })} /></td>
                        <td className="num"><input className="pb-input" style={{ width: 80, textAlign: 'right' }} inputMode="decimal" aria-label={`${r.party} bilty`} value={r.bilty} onChange={(e) => set(i, { bilty: e.target.value.replace(/[^0-9.]/g, '') })} /></td>
                        <td><Btn small tone="ghost" onClick={() => setList(list.filter((_, j) => j !== i))}>Remove</Btn></td>
                      </tr>
                    )))}
                  </tbody>
                </table>
              </div>
            )}
            <PartyAdd disabled={!main} onAdd={(party, perNag) => { const r = partyRow(inTally.get(rkey(party)) || party, perNag); setList([...list.filter((x) => k(x) !== k(r)), r]); setMsg('Added. Press Save rate card.'); }} />
            <label style={{ display: 'grid', gap: 4, fontSize: 'var(--t-sm)' }}><span className="dim">Or paste a list, one party on each line: "Lakeview Electricals - 60" (or Party, Rate, Bilty columns from Excel)</span>
              <textarea className="pb-input" rows={3} value={partyPaste} onChange={(e) => setPartyPaste(e.target.value)} /></label>
            {partyPaste.trim() && <div><Btn small onClick={addPartyPaste}>Add these parties</Btn></div>}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {paste.trim() && <Btn small onClick={addPasted}>Add pasted list</Btn>}
            <Btn tone="primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save rate card'}</Btn>
            {msg && <span className="dim" style={{ fontSize: 'var(--t-sm)' }}>{msg}</span>}
          </div>
          <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>A rate removed here is switched off; bills already saved keep the rate they had. "Station: any" is used when the station has no rate of its own.</div>
          </>) : <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>Only the office can change these rates.</div>}
        </fieldset>
      )}
    </Card>
  );
}
