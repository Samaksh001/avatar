import React, { useCallback, useEffect, useState } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { useAuth } from '../../app/useAuth';
import { firmShort } from '../../app/company';
import { useFirm } from '../../app/firmScope';
import type { Row } from '../expenses/api';
import { Hero, Fact, Card, Btn, Spinner, Note, Foot, Empty } from '../expenses/look';
import { Toasts, toast } from '../priceBook/ui';

async function call(path: string, body?: unknown) {
  const token = getToken();
  const res = await fetch(`/api/online-payments${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.ok === false) throw Object.assign(new Error(out.error || 'Request failed'), { needConfirm: out.needConfirm });
  return out;
}
const rs = (n: number | null | undefined) => (n == null ? '—' : `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`);
const when = (s?: string) => (s ? new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const WORDS: Record<string, string> = { open: 'Link open, not paid', unknown: 'Razorpay not answering', expired: 'Link expired, not paid', cancelled: 'Link closed, not paid', failed: 'Link was not made', paid: 'Paid' };
type Tab = 'enter' | 'all' | 'setup';
const td: React.CSSProperties = { padding: '9px 10px', borderTop: '1px solid var(--border)', verticalAlign: 'top', fontSize: 13 };
const th: React.CSSProperties = { padding: '8px 10px', textAlign: 'left', fontSize: 12, color: 'var(--text-3)', fontWeight: 600, whiteSpace: 'nowrap' };
const box: React.CSSProperties = { width: '100%', minHeight: 40, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface)', color: 'var(--text)', fontSize: 14 };

export default function OnlinePaymentsPage() {
  const { user } = useAuth();
  const owner = user?.role === 'Admin';
  const firm = useFirm();
  const [find, setFind] = useState('');
  const [tab, setTab] = useState<Tab>('enter');
  const [data, setData] = useState<Row | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => { setErr(''); try { setData(await call(firm ? `?firm=${encodeURIComponent(firm)}` : '')); } catch (e: any) { setErr(e.message); } }, [firm]);
  useEffect(() => { load(); }, [load]);
  const rows: Row[] = data?.rows || [];
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (l: Row[]) => l.filter((r) => { const text = `${r.shop} ${r.firm} ${r.amount} ${r.ref} ${r.paymentId} ${r.receiptNo} ${WORDS[r.status] || ''}`.toLowerCase(); return words.every((w) => text.includes(w)); });
  const toEnter = rows.filter((r) => r.status === 'paid' && !r.test && !r.entered);
  const tabs = [{ key: 'enter' as Tab, label: `To enter in Tally (${toEnter.length})` }, { key: 'all' as Tab, label: 'All payments' }, ...(owner ? [{ key: 'setup' as Tab, label: 'Razorpay set-up' }] : [])];
  return (
    <div className="page" style={{ display: 'grid', gap: 14 }}>
      <Toasts />
      <Hero eyebrow="Payments" title="Online Payments" sub="Paid by shops through Razorpay. A shop’s balance changes only after the Receipt is entered in Tally."
        tabs={tabs} tab={tab} onTab={setTab}
        facts={data ? (
          <>
            <Fact value={rs(data.summary.toEnterAmount)} label={`to enter in Tally (${data.summary.toEnter})`} tone={data.summary.toEnter ? 'warn' : 'ok'} />
            <Fact value={rs(data.summary.paidAmount)} label={`paid online (${data.summary.paid})`} />
            <Fact value={rs(data.summary.fees)} label="Razorpay’s fees" />
            <Fact value={!data.on ? 'Off' : data.mode === 'live' ? 'Live' : 'Test'} label="online payment" tone={data.on && data.mode === 'live' ? 'ok' : 'mute'} />
          </>
        ) : undefined} />
      {err && <Note tone="bad">{err} <Btn onClick={load}>Try again</Btn></Note>}
      {data?.on && data.mode === 'test' && <Note tone="warn">Test mode: no real money moves. Only the shop logins ticked in the set-up, and the office, can see it. Never enter a TEST payment in Tally.</Note>}
      {!data && !err && <Spinner />}
      {data && tab !== 'setup' && rows.length > 0 && <input type="search" aria-label="Find a payment" placeholder="Find a shop, amount, payment or Receipt number" style={{ ...box, maxWidth: 420 }} value={find} onChange={(e) => setFind(e.target.value)} />}
      {data && tab !== 'setup' && <List finding={words.length > 0} rows={found(tab === 'enter' ? toEnter : rows)} tab={tab} reload={load} />}
      {tab === 'setup' && owner && <Setup reload={load} />}
    </div>
  );
}

function List({ rows, tab, finding, reload }: { rows: Row[]; tab: Tab; finding: boolean; reload: () => void }) {
  const [busy, setBusy] = useState(0);
  const [nos, setNos] = useState<Record<number, string>>({});
  async function act(id: number, path: string, body: unknown, done: (p: Row) => string) {
    setBusy(id);
    try { const { payment } = await call(`/${id}/${path}`, body); toast(done(payment)); reload(); } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(0); }
  }
  if (!rows.length) return <Card title={tab === 'enter' ? 'To enter in Tally' : 'All payments'}><Empty title={finding ? 'Nothing found.' : tab === 'enter' ? 'Nothing to enter. Paid online payments show here.' : 'No online payments yet.'} /></Card>;
  return (
    <Card title={tab === 'enter' ? 'To enter in Tally' : 'All payments'} sub={tab === 'enter' ? 'Enter the Receipt in Tally, then type its number here.' : 'Newest 500'}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
          <thead><tr>{['Shop', 'Amount', 'Status', 'Razorpay payment', 'Fee', 'Tally'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td style={td}><b>{r.shop}</b><div style={{ color: 'var(--text-3)', fontSize: 12 }}>{firmShort(r.firm)} · {r.source === 'shop' ? 'from the shop app' : `link by ${r.byName}`}</div></td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}><b>{rs(r.amount)}</b>{r.test && <div style={{ color: 'var(--warn)', fontWeight: 700, fontSize: 12 }}>TEST</div>}</td>
                <td style={td}>{WORDS[r.status] || r.status}<div style={{ color: 'var(--text-3)', fontSize: 12 }}>{when(r.paidAt || r.at)}{r.message ? ` · ${r.message}` : ''}</div></td>
                <td style={{ ...td, fontSize: 12 }}>{r.paymentId || '—'}{r.method ? ` · ${r.method}` : ''}<div style={{ color: 'var(--text-3)' }}>{r.ref}</div></td>
                <td style={td}>{rs(r.fee)}</td>
                <td style={td}>
                  {r.status !== 'paid' ? (r.status === 'open' || r.status === 'unknown' ? <Btn disabled={busy === r.id} onClick={() => act(r.id, 'check', {}, (p) => (p.status === 'paid' ? `Paid ${rs(p.amount)}` : WORDS[p.status] || p.status))}>Check now</Btn> : '—')
                    : r.test ? 'Not to be entered'
                      : r.entered ? <>Receipt {r.receiptNo}<div style={{ color: 'var(--text-3)', fontSize: 12 }}>{r.enteredBy}, {when(r.enteredAt)} <button type="button" style={{ textDecoration: 'underline' }} disabled={busy === r.id} onClick={() => act(r.id, 'entered', { entered: false }, () => 'Moved back to “To enter in Tally”')}>Undo</button></div></>
                        : <div style={{ display: 'flex', gap: 6 }}><input aria-label={`Receipt number for ${r.shop}`} style={{ ...box, width: 120 }} placeholder="Receipt no." value={nos[r.id] || ''} onChange={(e) => setNos({ ...nos, [r.id]: e.target.value })} /><Btn disabled={busy === r.id || !(nos[r.id] || '').trim()} onClick={() => act(r.id, 'entered', { entered: true, receiptNo: nos[r.id] }, () => 'Marked as entered')}>Entered</Btn></div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Setup({ reload }: { reload: () => void }) {
  const [s, setS] = useState<Row | null>(null);
  const [err, setErr] = useState('');
  const [keyId, setKeyId] = useState('');
  const [secret, setSecret] = useState('');
  const [find, setFind] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { call('/settings').then(setS).catch((e) => setErr(e.message)); }, []);
  async function save(body: unknown, done: string, what = 'save'): Promise<boolean> {
    setBusy(what);
    try { const r = await call('/settings', body); setS(r); toast(done); reload(); return true; } catch (e: any) {
      if (e.needConfirm === 'otherMode' && window.confirm(e.message)) return save({ ...(body as Row), otherMode: true }, done, what);
      toast(e.message, 'bad'); return false;
    } finally { setBusy(''); }
  }
  if (err) return <Note tone="bad">{err}</Note>;
  if (!s) return <Spinner />;
  const c: Row = s.config;
  const live = c.mode === 'live';
  const key: Row = live ? c.live : c.test;
  const ticked = new Set<number>(c.testShops);
  const f = find.trim().toLowerCase();
  const shops: Row[] = (s.shops as Row[]).filter((x) => ticked.has(x.id) || (f && `${x.shop} ${x.login}`.toLowerCase().includes(f))).slice(0, 40);
  const toggle = (id: number) => { const n = new Set(ticked); if (n.has(id)) n.delete(id); else n.add(id); save({ testShops: [...n] }, n.has(id) ? 'This login can now test' : 'Test closed for this login'); };
  return (
    <div style={{ display: 'grid', gap: 14, maxWidth: 820 }}>
      <Card title="1. Test or Live" sub={c.on ? `Online payment is ON in ${live ? 'Live' : 'Test'} mode` : 'Online payment is OFF'} pad>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Btn disabled={!!busy} tone={live ? undefined : 'primary'} onClick={() => !live || save({ mode: 'test' }, 'Test mode. Turned off; turn it on when ready.')}>Test</Btn>
          <Btn disabled={!!busy} tone={live ? 'primary' : undefined} onClick={() => live || (window.confirm('Go to Live? Real money. It stays off until you turn it on.') && save({ mode: 'live' }, 'Live mode. Turned off; turn it on when ready.'))}>Live</Btn>
          <span style={{ flex: 1 }} />
          <Btn disabled={!!busy || (!c.on && !key.hasSecret)} tone={c.on ? undefined : 'primary'} onClick={() => save({ on: !c.on }, c.on ? 'Turned off' : 'Turned on')}>{c.on ? 'Turn off' : 'Turn on'}</Btn>
        </div>
        <Foot>{live ? 'Live: every shop login and salesman sees it, with real money.' : 'Test: only the logins ticked below and Admins see it. No real money moves.'}</Foot>
      </Card>
      <Card title={`2. ${live ? 'Live' : 'Test'} key`} sub={key.keyId ? `Saved: ${key.keyId}` : 'Not saved yet'} pad>
        <form autoComplete="off" onSubmit={async (e) => { e.preventDefault(); if (await save({ keyId, keySecret: secret }, 'Key saved', 'key')) { setKeyId(''); setSecret(''); } }} style={{ display: 'grid', gap: 10 }}>
          <label style={{ fontSize: 13 }}>Key ID<input style={box} value={keyId} onChange={(e) => setKeyId(e.target.value.trim())} placeholder={key.keyId ? 'Saved. Paste only to change it' : live ? 'rzp_live_…' : 'rzp_test_…'} autoComplete="off" /></label>
          <label style={{ fontSize: 13 }}>Key Secret<input style={box} type="password" placeholder={key.hasSecret ? 'Saved. Paste only to change it' : ''} value={secret} onChange={(e) => setSecret(e.target.value.trim())} autoComplete="new-password" /></label>
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn type="submit" tone="primary" disabled={!!busy || !keyId || !secret}>Save key</Btn>
            <Btn type="button" disabled={!!busy || !key.hasSecret} onClick={async () => { setBusy('check'); try { await call('/settings/check', {}); toast('Razorpay accepted the key'); } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(''); } }}>{busy === 'check' ? 'Checking…' : 'Check the key'}</Btn>
            {key.keyId && <Btn type="button" disabled={!!busy} onClick={() => window.confirm(`Remove the saved ${live ? 'Live' : 'Test'} key? ${c.on ? 'Online payment is turned off too.' : ''}`) && save({ remove: c.mode }, 'Key removed')}>Remove key</Btn>}
          </div>
        </form>
        <Foot>Where to find it: Razorpay dashboard, switch to {live ? 'Live' : 'Test'} mode, Account & Settings → API Keys. The Key Secret shows there only once, when the key is made.{live ? '' : ' The test key used in Loyalty works here too.'} We never show it again after saving.</Foot>
      </Card>
      {!live && (
        <Card title="3. Who can test in the shop app" sub={`${ticked.size} login${ticked.size === 1 ? '' : 's'} ticked`} pad>
          <input style={box} value={find} onChange={(e) => setFind(e.target.value)} placeholder="Type a shop name or login" aria-label="Find a shop login" />
          <div style={{ display: 'grid', gap: 2, marginTop: 8 }}>
            {shops.map((x) => <label key={x.id} style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 40, fontSize: 14 }}><input type="checkbox" checked={ticked.has(x.id)} disabled={!!busy} onChange={() => toggle(x.id)} />{x.shop}<span style={{ color: 'var(--text-3)', fontSize: 12 }}>{x.login} · {firmShort(x.firm)}</span></label>)}
            {!shops.length && <Foot>{f ? 'No shop login matches.' : 'Type a name to find a login.'}</Foot>}
          </div>
          <Foot>Tick only your own test login. A ticked shop could think it has paid.</Foot>
        </Card>
      )}
      <Card title={`${live ? 3 : 4}. Instant updates from Razorpay (optional${live ? '' : ', skip it for Test'})`} sub="Razorpay tells us at once. Without it, payments are checked every minute." pad>
        <label style={{ fontSize: 13 }}>Webhook URL<input style={box} readOnly value={c.hookUrl} onFocus={(e) => e.target.select()} /></label>
        <label style={{ fontSize: 13 }}>Webhook secret (copy this one into Razorpay)<input style={box} readOnly value={c.hookSecret || 'Made when you save the key'} onFocus={(e) => e.target.select()} /></label>
        <Foot>In Razorpay: Account & Settings → Webhooks → Add. Tick the event payment_link.paid.</Foot>
      </Card>
    </div>
  );
}
