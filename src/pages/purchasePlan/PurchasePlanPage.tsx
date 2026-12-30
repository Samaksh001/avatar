import { inrExact } from '../../utils/format';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { inr, type Row } from '../expenses/api';
import { Hero, Fact, Card, Btn, Seg, Spinner, Note, Foot, FirmSeg, firmName, useMore } from '../expenses/look';
import { useTopBarFirm3 } from '../expenses/topBar';
import { useCompany } from '../../app/company';
import { Drawer, Toasts, toast } from '../priceBook/ui';
import { exportXlsx } from '../../utils/xlsxExport';
import { indiaDateLabel } from '../../utils/indiaDate';

async function call(path: string, init?: RequestInit) {
  const token = getToken();
  const res = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}
const post = (path: string, body: unknown) => call(path, { method: 'POST', body: JSON.stringify(body) });

type Tab = 'buy' | 'levels' | 'orders' | 'suppliers';
const STATUS: Record<string, { label: string; tone: string }> = {
  out: { label: 'None left', tone: 'var(--bad)' },
  below: { label: 'Below minimum', tone: 'var(--warn)' },
  ordered: { label: 'On order', tone: 'var(--accent-text)' },
  'occasional-out': { label: 'Sells now and then · none left', tone: 'var(--text-3)' },
  occasional: { label: 'Sells now and then', tone: 'var(--text-3)' },
  excess: { label: 'Too much stock', tone: 'var(--accent-text)' },
  ok: { label: 'OK', tone: 'var(--ok)' },
  skip: { label: 'Not kept', tone: 'var(--text-3)' },
};
const ORDER_STATE: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Nothing came yet', tone: 'var(--warn)' },
  part: { label: 'Part came', tone: 'var(--warn)' },
  received: { label: 'All came', tone: 'var(--ok)' },
  closed: { label: 'Closed (rest not coming)', tone: 'var(--text-3)' },
  cancelled: { label: 'Cancelled', tone: 'var(--text-3)' },
};
const dmy = (s?: string | null) => (s && /^\d{8}$/.test(s) ? `${s.slice(6, 8)}-${s.slice(4, 6)}-${s.slice(0, 4)}` : '—');
const q = (n: any) => (n == null ? '—' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const todayYmd = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
const Dot = ({ s }: { s: string }) => <span style={{ color: STATUS[s]?.tone, fontWeight: 600, whiteSpace: 'nowrap' }}>{STATUS[s]?.label || s}</span>;

export default function PurchasePlanPage() {
  const [sp, setSp] = useSearchParams();
  const tab = (sp.get('tab') as Tab) || 'buy';
  const setTab = (t: Tab) => { const n = new URLSearchParams(sp); n.set('tab', t); setSp(n, { replace: true }); };
  const [firm, setFirm] = useTopBarFirm3();
  const [data, setData] = useState<Row | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [item, setItem] = useState<Row | null>(null);
  const load = useCallback(async () => {
    setBusy(true); setErr('');
    try { setData(await call('/purchase-plan')); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const rows: Row[] = useMemo(() => (data?.rows || []).filter((r: Row) => firm === 'all' || r.tag === firm), [data, firm]);
  const orders: Row[] = useMemo(() => (data?.orders || []).filter((o: Row) => firm === 'all' || o.tag === firm), [data, firm]);
  const toBuy = rows.filter((r) => r.buy > 0);
  const outside = toBuy.reduce((a, r) => a + (r.buyOutside || 0), 0);
  const fromOther = toBuy.reduce((a, r) => a + (r.buyValue - (r.buyOutside || 0)), 0);
  const openOrders = orders.filter((o) => o.state === 'pending' || o.state === 'part');
  const books = (data?.books || []) as Row[];
  const brand = useCompany((s) => s.profile.brand);
  const what = brand.mode !== 'match' ? 'All products.' : brand.name ? `${brand.name} brand products only.` : 'Our own brand products only.';
  const why = !books.length ? 'No company books could be read yet, so nothing can be worked out here. Connect Tally, or run the sync, then press Refresh.'
    : firm !== 'all' && !books.some((b) => b.tag === firm) ? `The books of ${firmName(firm)} could not be read, so nothing is shown for it.`
      : !rows.length && brand.mode !== 'match' ? 'No product was sold in the last 91 days, so there is nothing to plan.'
        : !rows.length ? 'No own-brand product was sold in the last 91 days, so there is nothing to plan. Check the own brand in Settings > Company.' : '';

  return (
    <div className="pb-page">
      <Toasts />
      <Hero<Tab>
        eyebrow="Products & Supply" title="Buying & safety stock"
        sub={<>{what} What to buy now, from whom, and the minimum stock of every selling product, from its sales speed and the supplier's delivery days. Sales up to {books.map((b) => `${firmName(b.tag)} ${dmy(b.asOf)}`).join(', ') || '…'}. Tally is only read.</>}
        facts={data && <>
          <Fact value={rows.filter((r) => r.status === 'out').length} label="none left" tone="bad" />
          <Fact value={rows.filter((r) => r.status === 'below').length} label="below minimum" tone="warn" />
          <Fact value={inr(outside)} label="to buy from suppliers" />
          {fromOther > 0 && <Fact value={inr(fromOther)} label="to get from our other firm" tone="mute" />}
        </>}
        tabs={[{ key: 'buy', label: 'Buy now', count: toBuy.length }, { key: 'levels', label: 'Safety stock' }, { key: 'orders', label: 'Orders', count: openOrders.length }, { key: 'suppliers', label: 'Suppliers' }]}
        tab={tab} onTab={setTab}
      />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '12px 0' }}>
        <FirmSeg value={firm} onChange={setFirm} />
        <Btn small onClick={load} disabled={busy}>Refresh</Btn>
        {busy && <span className="pb-spin" />}
      </div>
      {err && <Note tone="bad">{err}</Note>}
      {data && why && <Note tone="warn">{why}</Note>}
      {!data && !err ? <Spinner label="Reading the books…" /> : data && (
        tab === 'buy' ? <BuyNow rows={toBuy} known={rows.length > 0} onItem={setItem} onOrdered={load} />
          : tab === 'levels' ? <Levels rows={rows} onItem={setItem} />
            : tab === 'orders' ? <Orders orders={orders} onChanged={load} />
              : <Suppliers list={(data.suppliers || []).filter((s: Row) => firm === 'all' || s.tag === firm)} onChanged={load} />
      )}
      {item && <ItemDrawer row={item} onClose={() => setItem(null)} onSaved={() => { setItem(null); load(); }} />}
      <Foot>
        Minimum = sales during the supplier's delivery days + a cushion for busy weeks (enough about 19 weeks in 20). Order up to = minimum + sales until the next usual order.
        Sales speed = half the last 13 weeks, half the last 30 days. Products sold in fewer than 3 of the 13 weeks get no minimum (buy when ordered).
        Delivery days: what you set; else measured from your orders here once 2 have come; else 7 days (2 from our other firm). Shops' goods coming back on a purchase bill are not supplier rates.
      </Foot>
    </div>
  );
}

function BuyNow({ rows, known, onItem, onOrdered }: { rows: Row[]; known: boolean; onItem: (r: Row) => void; onOrdered: () => void }) {
  const [find, setFind] = useState('');
  const [making, setMaking] = useState<Row | null>(null);
  const groups = useMemo(() => {
    const f = find.trim().toLowerCase();
    const m = new Map<string, Row>();
    for (const r of rows) {
      if (f && !`${r.name} ${r.supplier} ${r.brand}`.toLowerCase().includes(f)) continue;
      const k = `${r.tag}|${r.supplier || '(no supplier yet)'}`;
      const g = m.get(k) || { key: k, tag: r.tag, supplier: r.supplier || '', own: r.ownFirmSupplier, rows: [] as Row[], value: 0, out: 0 };
      g.rows.push(r); g.value += r.buyValue; if (r.status === 'out') g.out++;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => Number(a.own) - Number(b.own) || b.out - a.out || b.value - a.value);
  }, [rows, find]);
  const excel = () => exportXlsx(`Buy now - ${indiaDateLabel(new Date())}`, [
    { key: 'tag', header: 'Firm' }, { key: 'supplier', header: 'Supplier' }, { key: 'name', header: 'Product' }, { key: 'unit', header: 'Unit' },
    { key: 'stock', header: 'Stock' }, { key: 'onOrder', header: 'On order' }, { key: 'perDay', header: 'Sells a day' }, { key: 'daysLeft', header: 'Days left' },
    { key: 'min', header: 'Minimum' }, { key: 'upTo', header: 'Order up to' }, { key: 'buy', header: 'Buy' }, { key: 'rate', header: 'Last rate' }, { key: 'buyValue', header: 'Value' },
  ], rows.map((r) => ({ ...r, tag: firmName(r.tag), daysLeft: r.daysLeft ?? '' })), 'Buy now', `Buy now · ${dmy(todayYmd())}`);
  return (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
        <input className="pb-input pb-search" style={{ width: 'min(260px, 100%)' }} placeholder="Find product, supplier, brand" value={find} onChange={(e) => setFind(e.target.value)} />
        <Btn small onClick={excel} disabled={!rows.length}>Download Excel</Btn>
      </div>
      {!groups.length && known && <Card pad><div className="dim">{rows.length ? 'Nothing matches your search.' : 'Nothing is below its minimum.'}</div></Card>}
      {groups.map((g) => <SupplierGroup key={g.key} g={g} onItem={onItem} onMake={() => setMaking(g)} />)}
      {making && <MakeOrder g={making} onClose={() => setMaking(null)} onDone={() => { setMaking(null); onOrdered(); }} />}
    </>
  );
}

function SupplierGroup({ g, onItem, onMake }: { g: Row; onItem: (r: Row) => void; onMake: () => void }) {
  const { shown, more } = useMore(g.rows as Row[], 12, 200);
  return (
    <Card title={<>{g.supplier || 'No supplier yet'} <span className="dim" style={{ fontWeight: 400 }}>· {firmName(g.tag)}{g.own ? ' · our other firm (a transfer)' : ''}</span></>}
      sub={<>{g.rows.length} product{g.rows.length === 1 ? '' : 's'}{g.out ? `, ${g.out} with none left` : ''} · {inr(g.value)}</>}
      right={g.supplier ? <Btn small tone="primary" onClick={onMake}>Make order</Btn> : null} style={{ marginBottom: 12 }}>
      <div style={{ overflowX: 'auto' }}>
        <table className="pb-table">
          <thead><tr><th>Product</th><th>Status</th><th className="num">Stock</th><th className="num">On order</th><th className="num">Sells a day</th><th className="num">Days left</th><th className="num">Minimum</th><th className="num">Buy</th><th className="num">Rate</th><th className="num">Value</th><th>Other rates</th></tr></thead>
          <tbody>
            {shown.map((r: Row) => (
              <tr key={r.tag + r.key} onClick={() => onItem(r)} style={{ cursor: 'pointer' }}>
                <td>{r.name}{r.stockDoubt === 'big' && <div style={{ color: 'var(--bad)', fontSize: 12 }}>Tally shows {q(r.stock)}: stock not right in Tally, check before buying</div>}
                  {r.otherFirmStock?.length > 0 && <div className="dim" style={{ fontSize: 12 }}>{r.otherFirmStock.map((o: Row) => `${firmName(o.tag)} has ${q(o.qty)}`).join(', ')}</div>}</td>
                <td><Dot s={r.status} /></td>
                <td className="num">{q(r.stock)} {r.unit}</td><td className="num">{r.onOrder ? q(r.onOrder) : ''}</td>
                <td className="num">{q(r.perDay)}</td><td className="num">{r.daysLeft ?? '—'}</td><td className="num">{q(r.min)}</td>
                <td className="num"><b>{q(r.buy)}</b>{r.usualBuyQty ? <div className="dim" style={{ fontSize: 12 }}>usually {q(r.usualBuyQty)}</div> : null}</td>
                <td className="num">{r.rate ? inrExact(r.rate) : '—'}</td><td className="num">{inr(r.buyValue)}</td>
                <td style={{ fontSize: 12 }}>{(r.rates || []).filter((x: Row) => x.party !== r.supplier).slice(0, 2).map((x: Row) => <div key={x.party}>{x.party}: {inrExact(x.rate)} <span className="dim">{dmy(x.date)}</span></div>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more}
    </Card>
  );
}

function MakeOrder({ g, onClose, onDone }: { g: Row; onClose: () => void; onDone: () => void }) {
  const [lines, setLines] = useState(() => (g.rows as Row[]).map((r) => ({ item: r.name, unit: r.unit, qty: String(r.buy), rate: r.rate || 0, on: true })));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const chosen = lines.filter((l) => l.on && Number(l.qty) > 0);
  const bad = lines.find((l) => l.on && l.qty.trim() !== '' && !(Number(l.qty) >= 0));
  const fullName = useCompany((s) => s.firms.find((f) => f.key === g.tag)?.name) || firmName(g.tag);
  const text = `Order from ${fullName} (${dmy(todayYmd())})\n${chosen.map((l, i) => `${i + 1}. ${l.item} - ${l.qty} ${l.unit || ''}`.trim()).join('\n')}${note ? `\n${note}` : ''}`;
  const save = async () => {
    if (bad) { toast(`Type a number for the quantity of ${bad.item}.`, 'bad'); return; }
    setSaving(true);
    try {
      await post('/purchase-plan/orders', { tag: g.tag, supplier: g.supplier, note, lines: chosen.map((l) => ({ item: l.item, qty: Number(l.qty), rate: l.rate, unit: l.unit })) });
      toast('Order saved. It shows as received when the purchase bill is in Tally.');
      onDone();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setSaving(false); }
  };
  return (
    <Drawer title={`Order to ${g.supplier}`} sub={`${firmName(g.tag)} · saved in this app only, nothing goes to Tally or to the supplier`} onClose={onClose} width={640}
      footer={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Btn tone="primary" onClick={save} disabled={saving || !chosen.length}>Save order ({chosen.length})</Btn>
        <Btn onClick={() => { navigator.clipboard?.writeText(text); toast('Order text copied: paste it to the supplier yourself.'); }} disabled={!chosen.length}>Copy order text</Btn>
        <Btn tone="ghost" onClick={onClose}>Close</Btn>
      </div>}>
      <table className="pb-table">
        <thead><tr><th></th><th>Product</th><th className="num">Qty</th><th className="num">Rate</th></tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={l.item}>
            <td><input type="checkbox" checked={l.on} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} /></td>
            <td>{l.item}</td>
            <td className="num"><input className="pb-input" style={{ width: 90, textAlign: 'right' }} inputMode="decimal" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} /> {l.unit}</td>
            <td className="num">{l.rate ? inrExact(l.rate) : '—'}</td>
          </tr>))}</tbody>
      </table>
      <textarea className="pb-input" style={{ width: '100%', marginTop: 10, minHeight: 60 }} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="dim" style={{ marginTop: 6 }}>Value {inr(chosen.reduce((a, l) => a + Number(l.qty) * (l.rate || 0), 0))}</div>
    </Drawer>
  );
}

function Levels({ rows, onItem }: { rows: Row[]; onItem: (r: Row) => void }) {
  const [find, setFind] = useState('');
  const [show, setShow] = useState<'all' | 'low' | 'excess' | 'doubt'>('all');
  const list = useMemo(() => {
    const f = find.trim().toLowerCase();
    return rows.filter((r) => (!f || `${r.name} ${r.brand} ${r.supplier} ${r.group}`.toLowerCase().includes(f))
      && (show === 'all' || (show === 'low' ? ['out', 'below', 'ordered'].includes(r.status) : show === 'excess' ? r.status === 'excess' : r.stockDoubt === 'big')));
  }, [rows, find, show]);
  const { shown, more } = useMore(list, 60, 300);
  const excel = () => exportXlsx(`Safety stock - ${indiaDateLabel(new Date())}`, [
    { key: 'tag', header: 'Firm' }, { key: 'name', header: 'Product' }, { key: 'brand', header: 'Brand' }, { key: 'unit', header: 'Unit' }, { key: 'statusLabel', header: 'Status' },
    { key: 'stock', header: 'Stock' }, { key: 'onOrder', header: 'On order' }, { key: 'sold91', header: 'Sold 91 days' }, { key: 'sold30', header: 'Sold 30 days' }, { key: 'perDay', header: 'Sells a day' },
    { key: 'supplier', header: 'Supplier' }, { key: 'leadDays', header: 'Delivery days' }, { key: 'cycleDays', header: 'Days between orders' }, { key: 'cushion', header: 'Cushion' },
    { key: 'min', header: 'Minimum' }, { key: 'upTo', header: 'Order up to' }, { key: 'buy', header: 'Buy now' }, { key: 'rate', header: 'Rate' },
  ], list.map((r) => ({ ...r, tag: firmName(r.tag), statusLabel: STATUS[r.status]?.label || r.status })), 'Safety stock');
  return (
    <Card title="Minimum stock of every selling product" sub={`${list.length} products. Tap one to set your own minimum, its supplier, or "we don't keep it".`}
      right={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Seg value={show} onChange={setShow} options={[{ key: 'all', label: 'All' }, { key: 'low', label: 'Low' }, { key: 'excess', label: 'Too much' }, { key: 'doubt', label: 'Minus in Tally' }]} />
        <input className="pb-input pb-search" style={{ width: 'min(220px, 100%)' }} placeholder="Find" value={find} onChange={(e) => setFind(e.target.value)} />
        <Btn small onClick={excel}>Excel</Btn>
      </div>}>
      <div style={{ overflowX: 'auto' }}>
        <table className="pb-table">
          <thead><tr><th>Firm</th><th>Product</th><th>Status</th><th className="num">Stock</th><th className="num">Sells a day</th><th className="num">90 / 30 days</th><th>Supplier · delivery</th><th className="num">Minimum</th><th className="num">Order up to</th></tr></thead>
          <tbody>{shown.map((r: Row) => (
            <tr key={r.tag + r.key} onClick={() => onItem(r)} style={{ cursor: 'pointer' }}>
              <td>{firmName(r.tag)}</td><td>{r.name}{r.manual && <span className="dim"> · your minimum</span>}</td><td><Dot s={r.status} /></td>
              <td className="num">{q(r.stock)} {r.unit}</td><td className="num">{q(r.perDay)}</td>
              <td className="num dim" style={{ fontSize: 12 }}>{q(r.perDay91)} / {q(r.perDay30)}</td>
              <td style={{ fontSize: 13 }}>{r.supplier || <span className="dim">none yet</span>}<span className="dim"> · {r.leadDays} days{r.leadFrom === 'default' ? ' (default)' : r.leadFrom === 'measured' ? ' (measured)' : ''}</span></td>
              <td className="num">{r.occasional ? <span className="dim">—</span> : q(r.min)}</td><td className="num">{r.occasional ? '' : q(r.upTo)}</td>
            </tr>))}</tbody>
        </table>
      </div>
      {more}
    </Card>
  );
}

function ItemDrawer({ row, onClose, onSaved }: { row: Row; onClose: () => void; onSaved: () => void }) {
  const [min, setMin] = useState(row.manual ? String(row.min) : '');
  const [skip, setSkip] = useState(row.status === 'skip');
  const [supplier, setSupplier] = useState<string>(row.buyFrom || '');
  const [hist, setHist] = useState<Row[] | null>(null);
  useEffect(() => { call(`/purchase-plan/item-history?item=${encodeURIComponent(row.name)}`).then((b) => setHist(b.rows)).catch(() => setHist([])); }, [row.name]);
  const save = async () => {
    const n = Number(min.trim().replace(/,/g, ''));
    if (min.trim() !== '' && !(Number.isFinite(n) && n >= 0)) { toast('Type a number, 0 or more, for the minimum. Leave it empty to have it worked out.', 'bad'); return; }
    try { await post('/purchase-plan/item', { tag: row.tag, item: row.name, minQty: min.trim() === '' ? null : n, skip, supplier: supplier || null }); toast('Saved.'); onSaved(); }
    catch (e: any) { toast(e.message, 'bad'); }
  };
  return (
    <Drawer title={row.name} sub={`${firmName(row.tag)} · ${STATUS[row.status]?.label || row.status}`} onClose={onClose} width={600}
      footer={<div style={{ display: 'flex', gap: 8 }}><Btn tone="primary" onClick={save}>Save</Btn><Btn tone="ghost" onClick={onClose}>Close</Btn></div>}>
      <table className="pb-table"><tbody>
        <tr><td>Stock in Tally</td><td className="num">{q(row.stock)} {row.unit}</td></tr>
        <tr><td>On order (this app)</td><td className="num">{q(row.onOrder)}</td></tr>
        <tr><td>Sold last 91 days / 30 days</td><td className="num">{q(row.sold91)} / {q(row.sold30)}</td></tr>
        <tr><td>Sells a day (used)</td><td className="num">{q(row.perDay)}</td></tr>
        <tr><td>Weeks it sold in (of 13)</td><td className="num">{row.weeksSold}</td></tr>
        <tr><td>Supplier · delivery days</td><td className="num">{row.supplier || '—'} · {row.leadDays}</td></tr>
        <tr><td>Sales during delivery + cushion</td><td className="num">{q(row.leadUse)} + {q(row.cushion)}</td></tr>
        <tr><td><b>Minimum</b> · order up to</td><td className="num"><b>{q(row.min)}</b> · {q(row.upTo)}</td></tr>
      </tbody></table>
      <h4 style={{ margin: '16px 0 6px' }}>Your settings</h4>
      <label style={{ display: 'block', marginBottom: 8 }}>Own minimum (empty = worked out) <input className="pb-input" style={{ width: 110 }} inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} /></label>
      <label style={{ display: 'block', marginBottom: 8 }}>Buy from <select className="pb-input" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
        <option value="">Last supplier ({row.lastBuy?.party || 'none'})</option>
        {row.buyFrom && !(row.rates || []).some((x: Row) => x.party === row.buyFrom) && <option value={row.buyFrom}>{row.buyFrom}</option>}
        {(row.rates || []).map((x: Row) => <option key={x.party} value={x.party}>{x.party} · {inrExact(x.rate)}</option>)}
      </select></label>
      <label style={{ display: 'block' }}><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} /> We don't keep this product (leave it off the lists)</label>
      <h4 style={{ margin: '16px 0 6px' }}>Purchase bills (rates over time)</h4>
      {!hist ? <Spinner label="Reading…" /> : !hist.length ? <div className="dim">No purchase bill from a supplier.</div> : (
        <table className="pb-table"><thead><tr><th>Date</th><th>Firm</th><th>Supplier</th><th className="num">Qty</th><th className="num">Rate</th></tr></thead>
          <tbody>{hist.slice(0, 30).map((h, i) => <tr key={i}><td>{dmy(h.date)}</td><td>{h.firm}</td><td>{h.party}</td><td className="num">{q(h.qty)}</td><td className="num">{inrExact(h.rate)}</td></tr>)}</tbody></table>
      )}
    </Drawer>
  );
}

function Orders({ orders, onChanged }: { orders: Row[]; onChanged: () => void }) {
  const [show, setShow] = useState<'open' | 'all'>('open');
  const [open, setOpen] = useState<number | null>(null);
  const list = orders.filter((o) => show === 'all' || o.state === 'pending' || o.state === 'part');
  const setStatus = async (id: number, status: string) => { try { await post(`/purchase-plan/orders/${id}/status`, { status }); toast('Saved.'); onChanged(); } catch (e: any) { toast(e.message, 'bad'); } };
  return (
    <Card title="Purchase orders" sub="Made here. A Tally purchase bill from the same supplier, for the same product, on or after the order date, marks it as come (oldest order first)."
      right={<Seg value={show} onChange={setShow} options={[{ key: 'open', label: 'Waiting' }, { key: 'all', label: 'All' }]} />}>
      {!list.length ? <div className="dim" style={{ padding: 12 }}>{show === 'open' ? 'No order is waiting. Make one from "Buy now".' : 'No orders yet.'}</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table">
            <thead><tr><th>Date</th><th>Firm</th><th>Supplier</th><th className="num">Products</th><th className="num">Value</th><th className="num">Still to come</th><th>Status</th><th></th></tr></thead>
            <tbody>{list.map((o) => (
              <React.Fragment key={o.id}>
                <tr onClick={() => setOpen(open === o.id ? null : o.id)} style={{ cursor: 'pointer' }}>
                  <td>{dmy(o.orderDate)}</td><td>{firmName(o.tag)}</td><td>{o.supplier}</td><td className="num">{o.lines.length}</td><td className="num">{inr(o.value)}</td>
                  <td className="num">{o.pendingValue ? inr(o.pendingValue) : ''}</td>
                  <td><span style={{ color: ORDER_STATE[o.state]?.tone, fontWeight: 600 }}>{ORDER_STATE[o.state]?.label || o.state}</span></td>
                  <td className="dim" style={{ fontSize: 12 }}>{o.createdBy}</td>
                </tr>
                {open === o.id && <tr><td colSpan={8}>
                  <table className="pb-table"><thead><tr><th>Product</th><th className="num">Ordered</th><th className="num">Came</th><th className="num">Pending</th><th>Bills</th></tr></thead>
                    <tbody>{o.lines.map((l: Row) => <tr key={l.id}><td>{l.name}</td><td className="num">{q(l.qty)} {l.unit}</td><td className="num">{q(l.received)}</td><td className="num">{l.pending ? <b>{q(l.pending)}</b> : ''}</td>
                      <td style={{ fontSize: 12 }}>{l.bills.map((b: Row) => `${b.voucherNo} ${dmy(b.date)} (${q(b.qty)})`).join(', ')}</td></tr>)}</tbody></table>
                  {o.note && <div className="dim" style={{ margin: '6px 0' }}>Note: {o.note}</div>}
                  <div style={{ display: 'flex', gap: 8, margin: '8px 0' }}>
                    {(o.state === 'pending' || o.state === 'part') && <Btn small onClick={() => setStatus(o.id, 'closed')}>Close: the rest is not coming</Btn>}
                    {o.state === 'pending' && <Btn small tone="danger" onClick={() => setStatus(o.id, 'cancelled')}>Cancel order</Btn>}
                    {(o.state === 'closed' || o.state === 'cancelled') && <Btn small onClick={() => setStatus(o.id, 'open')}>Open again</Btn>}
                  </div>
                </td></tr>}
              </React.Fragment>))}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Suppliers({ list, onChanged }: { list: Row[]; onChanged: () => void }) {
  const [find, setFind] = useState('');
  const [edit, setEdit] = useState<Row | null>(null);
  const rows = list.filter((s) => !find.trim() || s.supplier.toLowerCase().includes(find.trim().toLowerCase()));
  const { shown, more } = useMore(rows, 40, 200);
  return (
    <Card title="Suppliers" sub="Delivery days decide each product's minimum. Set the days you know; until then 7 (2 from our other firm), or what your orders here measured."
      right={<input className="pb-input pb-search" style={{ width: 'min(220px, 100%)' }} placeholder="Find supplier" value={find} onChange={(e) => setFind(e.target.value)} />}>
      <div style={{ overflowX: 'auto' }}>
        <table className="pb-table">
          <thead><tr><th>Firm</th><th>Supplier</th><th className="num">Bills (180 days)</th><th>Last bill</th><th className="num">Usual gap</th><th className="num">Delivery days</th><th className="num">Days between orders</th><th className="num">To buy now</th><th></th></tr></thead>
          <tbody>{shown.map((s: Row) => (
            <tr key={s.tag + s.supplier}>
              <td>{firmName(s.tag)}</td><td>{s.supplier}{s.own && <span className="dim"> · our other firm</span>}</td><td className="num">{s.bills180}</td><td>{dmy(s.lastBill)}</td>
              <td className="num">{s.usualGap == null ? '—' : `${s.usualGap} d`}</td>
              <td className="num">{s.leadDays ?? (s.measuredLead ? <span title={`${s.measuredLead.orders} orders`}>{s.measuredLead.days} (measured)</span> : <span className="dim">{s.own ? 2 : 7} (default)</span>)}</td>
              <td className="num">{s.cycleDays ?? <span className="dim">{s.usualGap == null ? 14 : Math.min(30, Math.max(7, s.usualGap))}</span>}</td>
              <td className="num">{s.toBuy ? `${s.toBuy} · ${inr(s.toBuyValue)}` : ''}</td>
              <td><Btn small onClick={() => setEdit(s)}>Set days</Btn></td>
            </tr>))}</tbody>
        </table>
      </div>
      {more}
      {edit && <SupplierEdit s={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); onChanged(); }} />}
    </Card>
  );
}

function SupplierEdit({ s, onClose, onSaved }: { s: Row; onClose: () => void; onSaved: () => void }) {
  const [lead, setLead] = useState(s.leadDays == null ? '' : String(s.leadDays));
  const [cycle, setCycle] = useState(s.cycleDays == null ? '' : String(s.cycleDays));
  const save = async () => {
    const wrong = [lead, cycle].some((v) => v.trim() !== '' && !(Number(v) >= 0));
    if (wrong) { toast('Type a number of days, 0 or more.', 'bad'); return; }
    try { await post('/purchase-plan/supplier', { tag: s.tag, supplier: s.supplier, leadDays: lead.trim() === '' ? null : Number(lead), cycleDays: cycle.trim() === '' ? null : Number(cycle) }); toast('Saved.'); onSaved(); }
    catch (e: any) { toast(e.message, 'bad'); }
  };
  return (
    <Drawer title={s.supplier} sub={firmName(s.tag)} onClose={onClose} width={440}
      footer={<div style={{ display: 'flex', gap: 8 }}><Btn tone="primary" onClick={save}>Save</Btn><Btn tone="ghost" onClick={onClose}>Close</Btn></div>}>
      <label style={{ display: 'block', marginBottom: 10 }}>Days from our order to the goods here <input className="pb-input" style={{ width: 90 }} inputMode="numeric" value={lead} onChange={(e) => setLead(e.target.value)} placeholder={String(s.measuredLead?.days ?? (s.own ? 2 : 7))} /></label>
      <label style={{ display: 'block', marginBottom: 10 }}>Days between our orders <input className="pb-input" style={{ width: 90 }} inputMode="numeric" value={cycle} onChange={(e) => setCycle(e.target.value)} placeholder={String(s.usualGap == null ? 14 : Math.min(30, Math.max(7, s.usualGap)))} /></label>
      <div className="dim">Leave a box empty to go back to the worked-out number.</div>
    </Drawer>
  );
}
