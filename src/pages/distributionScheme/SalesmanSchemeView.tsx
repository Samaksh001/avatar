import { ownBrand } from '../../app/company';
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { telHref, waHref, shop360Href } from '../../components/tasks/AssignTaskModal';
import { Hero, Fact, Card, LoadingBooks, Foot, Bar, Note, Btn, Seg, Empty, Spinner, Pill, lakh, monthShort, FirmSeg, firmName, type Firm3 } from '../expenses/look';

type Row = Record<string, any>;

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`; };
const shift = (ym: string, n: number) => { const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(4, 6)) - 1 + n, 1); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthLong = (ym: string) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(4, 6)) - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
const pct1 = (n: any) => (n == null ? '—' : `${n > 0 ? '+' : ''}${Number(n).toFixed(1)}%`);

async function loadMine(month: string, firm: string) {
  const token = getToken();
  const res = await fetch(`/api/distribution-scheme/mine?month=${month}&which=${encodeURIComponent(firm)}`, { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 403) throw new Error('This page is for salesmen.');
  if (!res.ok || body.ok === false) throw new Error(body.error || 'Could not load the scheme.');
  return body as Row;
}

const pitch = (r: Row, month: string) => (r.qualified
  ? `Namaste! ${r.party} has reached its ${ownBrand()} target for ${monthLong(month)}. Thank you for the business.`
  : `Namaste! ${r.party}: your ${ownBrand()} target for ${monthLong(month)} is ${lakh(r.target)}. You are at ${lakh(r.sales)}, ${lakh(r.toGo)} to go. Shall I send an order?`);

export default function SalesmanSchemeView({ ownerPreview, onBack }: { ownerPreview?: boolean; onBack?: () => void }) {
  const [month, setMonth] = useState(thisMonth());
  const [firm, setFirm] = useState<Firm3>('all');
  const [data, setData] = useState<Row | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [find, setFind] = useState('');
  const [show, setShow] = useState<'push' | 'all'>('push');

  useEffect(() => {
    let live = true;
    setBusy(true); setErr('');
    loadMine(month, firm).then((d) => { if (live) setData(d); }).catch((e) => { if (live) setErr(e.message); }).finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [month, firm]);

  const isNow = month === thisMonth();
  const s = data?.settings || {};
  const t = data?.totals;
  const q = find.trim().toLowerCase();
  const shops: Row[] = useMemo(() => (data?.shops || [])
    .filter((r: Row) => (!q || `${r.party} ${r.salesman}`.toLowerCase().includes(q)) && (show === 'all' || !r.qualified))
    .sort((a: Row, b: Row) => Number(a.qualified) - Number(b.qualified) || Number(a.newShop) - Number(b.newShop) || (a.toGo || 0) - (b.toGo || 0)), [data, q, show]);

  return (
    <div className="pb" style={{ display: 'grid', gap: 16 }}>
      <Hero
        eyebrow="Customers & Sales"
        title={ownerPreview ? 'Distribution scheme — what salesmen see' : 'My scheme shops'}
        sub={<>Your shops in the top-shop scheme. A shop that grows its {ownBrand()} buying by {s.growthPct ?? 15}% over its usual month earns a bonus. Push the ones still short.</>}
        facts={t && <>
          <Fact value={`${t.qualified} / ${t.shops}`} label="shops reached the target" tone={t.qualified ? 'ok' : 'mute'} />
          <Fact value={t.onPace} label="on pace to reach it" tone={t.onPace ? 'info' : 'mute'} />
          <Fact value={lakh(t.toGo)} label="still to sell, all shops" tone="warn" />
        </>}
      />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        {ownerPreview && onBack && <Btn small onClick={onBack}>‹ Back to the owner's page</Btn>}
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          <Btn small onClick={() => setMonth(shift(month, -1))} title="Month before">‹</Btn>
          <b style={{ minWidth: 130, textAlign: 'center' }}>{monthLong(month)}</b>
          <Btn small onClick={() => setMonth(shift(month, 1))} disabled={isNow} title="Month after">›</Btn>
        </span>
        <FirmSeg value={firm} onChange={setFirm} />
        <Seg<'push' | 'all'> value={show} onChange={setShow} options={[{ key: 'push', label: 'Still to push' }, { key: 'all', label: 'All my shops' }]} />
        <input className="pb-input pb-search" style={{ width: 200 }} placeholder="Find a shop" value={find} onChange={(e) => setFind(e.target.value)} />
        {busy && <span className="pb-spin" />}
      </div>

      {err && <Note tone="bad">{err}</Note>}
      <LoadingBooks loading={data?.loading} />
      {!data && !err && <Spinner label="Reading the bills…" />}

      {data && (
        <Card title={`${monthLong(month)}${isNow ? ` · ${Math.round(data.elapsedPct)}% of the month gone` : ''}`}
          sub="Tap Call or WhatsApp to talk to the shop. WhatsApp opens with the message ready; you press send.">
          {shops.length ? (
            <div style={{ overflowX: 'auto' }}>
              <table className="pb-table">
                <thead><tr>
                  <th>Shop</th>{data.shops.some((r: Row) => r.salesman !== data.shops[0]?.salesman) && <th>Salesman</th>}
                  <th className="num">Usual month</th><th className="num">Target</th><th className="num">This month</th>
                  <th style={{ minWidth: 100 }}>Progress</th><th className="num">Still to go</th><th className="num">Shop's bonus</th><th />
                </tr></thead>
                <tbody>
                  {shops.map((r) => {
                    const prog = r.target > 0 ? (r.sales / r.target) * 100 : 0;
                    const tone = r.qualified ? 'ok' : r.onPace ? 'info' : r.newShop ? 'mute' : 'warn';
                    const tel = telHref(r.phone);
                    const wa = waHref(r.phone, pitch(r, month));
                    return (
                      <tr key={`${r.firm}|${r.party}`}>
                        <td><b>{r.party}</b><div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{firmName(r.book || r.firm)}{r.onPace && !r.qualified ? ' · on pace' : ''}</div></td>
                        {data.shops.some((x: Row) => x.salesman !== data.shops[0]?.salesman) && <td>{r.salesman}</td>}
                        <td className="num">{r.newShop ? '—' : lakh(r.usual)}<div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)', fontWeight: 400 }}>{r.newShop ? '' : r.basis === 'lastYear' ? 'last year' : 'avg'}</div></td>
                        <td className="num">{r.newShop ? '—' : lakh(r.target)}</td>
                        <td className="num"><b>{lakh(r.sales)}</b><div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)', fontWeight: 400 }}>{pct1(r.growthPct)}</div></td>
                        <td><Bar pct={prog} tone={tone as any} /></td>
                        <td className="num">{r.qualified ? <Pill tone="ok">Earned</Pill> : r.newShop ? <Pill tone="mute" title={`No ${ownBrand()} buying in the months before`}>No history</Pill> : <b>{lakh(r.toGo)}</b>}</td>
                        <td className="num">{r.qualified ? <b style={{ color: 'var(--ok)' }}>{lakh(r.bonus)}</b> : <span style={{ color: 'var(--text-3)' }} title="What the shop earns if it reaches the target">{lakh(r.bonusIfMet)}</span>}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <span style={{ display: 'inline-flex', gap: 6 }}>
                            {tel ? <a className="pb-btn" style={{ textDecoration: 'none' }} href={tel}>Call</a> : <span className="pb-btn" style={{ opacity: 0.45 }} title="No phone number in Tally">Call</span>}
                            {wa ? <a className="pb-btn" style={{ textDecoration: 'none' }} href={wa} target="_blank" rel="noreferrer">WhatsApp</a> : <span className="pb-btn" style={{ opacity: 0.45 }} title="No phone number in Tally">WhatsApp</span>}
                            {r.book && <Link className="pb-btn" style={{ textDecoration: 'none' }} to={shop360Href(r.book, r.party)}>Open shop</Link>}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <Empty title={data.shops?.length ? 'Every shop has reached its target' : 'None of your shops is in the scheme this month'} sub={data.shops?.length ? 'Choose "All my shops" to see them.' : `The scheme covers the biggest ${ownBrand()} buyers of each company.`} />}
          <Foot>Usual month = the shop's {ownBrand()} buying in {data.lastYearMonth ? monthShort(data.lastYearMonth) : 'the same month last year'}{s.baseMode === 'avg' ? '' : ' (same month last year)'}, or the average of the last {s.baseMonths} months when it had none. Target = usual + {s.growthPct}% unless the owner set the shop its own. Products at 0% in the price book don't count. Bills are before GST, returns taken off.</Foot>
        </Card>
      )}
    </div>
  );
}
