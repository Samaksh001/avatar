import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getToken } from '../../data/repositories/iamRepo';
import { useAuth } from '../../app/useAuth';
import { can } from '../../lib/permissions';
import { AssignTaskModal, telHref, waHref, shop360Href } from '../../components/tasks/AssignTaskModal';
import { fmtDate, inr } from '../retailer360/Retailer360Page';
import type { Scheme } from '../../types/scheme';

interface NotBuyingRow { firm: string; party: string; salesman: string; phone: string; familyValue: number; familyBills: number; lastFamilyDate: string }
interface NotBuyingData { ok: boolean; family: string; from: string; to: string; boughtShops: number; note: string; lookbackDays: number; total: number; rows: NotBuyingRow[] }

async function loadNotBuying(id: number, refresh = false): Promise<NotBuyingData> {
  const token = getToken();
  const res = await fetch(`/api/schemes/${id}/not-buying${refresh ? '?refresh=1' : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const body = await res.json().catch(() => ({}));
  if (res.status === 503) throw new Error('The books are still loading. Try again in a minute.');
  if (!res.ok) throw new Error(body.error || 'Could not load the shops.');
  return body as NotBuyingData;
}

export function ShopsNotBuying({ scheme }: { scheme: Scheme & { daysLeft?: number } }) {
  const { permissions } = useAuth();
  const canGive = can(permissions, 'createTasks');
  const [data, setData] = useState<NotBuyingData | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [find, setFind] = useState('');
  const [show, setShow] = useState(25);
  const [give, setGive] = useState<NotBuyingRow | null>(null);
  const [given, setGiven] = useState<Record<string, boolean>>({});

  const load = (refresh = false) => {
    setBusy(true); setErr('');
    loadNotBuying(scheme.id, refresh).then(setData).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  };
  useEffect(() => { load(); }, [scheme.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = find.trim().toLowerCase();
  const rows = useMemo(() => (data?.rows || []).filter((r) => !q || `${r.party} ${r.salesman}`.toLowerCase().includes(q)), [data, q]);
  const product = scheme.product_filter_value;
  const ended = Number(scheme.daysLeft) < 0;
  const pitch = (r: NotBuyingRow) => `Namaste! ${r.party}: there is a scheme on ${product} till ${fmtDate(scheme.end_date)}. You already buy from this range. Shall I send some ${product} with your next order?`;

  return (
    <div className="card overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div>
          <div className="text-sm font-semibold">Shops not buying yet {data ? <span className="font-normal text-[var(--text-4)]">({data.total})</span> : null}</div>
          <div className="text-xs text-[var(--text-4)]">
            {data?.family
              ? <>They buy {scheme.product_filter_type === 'item' ? 'this product group' : 'this brand'} ({data.family}) but no {product} in the scheme period{ended ? '' : ' yet'}. Biggest buyers first.</>
              : <>Shops that buy this brand or product group but not the scheme items.</>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input className="input text-xs" style={{ width: 180 }} placeholder="Find a shop or salesman" value={find} onChange={(e) => setFind(e.target.value)} />
          <button className="btn-outline text-xs" disabled={busy} onClick={() => load(true)}>{busy ? 'Reading…' : 'Refresh'}</button>
        </div>
      </div>
      {err && <div className="px-3 pb-2 text-xs text-red-600 dark:text-red-400">{err}</div>}
      {data?.note && <div className="px-3 pb-2 text-xs text-[var(--text-4)]">{data.note}</div>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">Shop</th><th className="px-2 py-2">Salesman</th>
            <th className="px-2 py-2 text-right" title={`Bills of the same range from ${data?.from ? fmtDate(data.from) : ''} to ${data?.to ? fmtDate(data.to) : ''}, before GST`}>Buys of this range</th>
            <th className="px-2 py-2">Last bill</th><th className="px-2 py-2">Act</th>
          </tr></thead>
          <tbody>{rows.slice(0, show).map((r) => {
            const tel = telHref(r.phone);
            const wa = waHref(r.phone, pitch(r));
            const key = `${r.firm}|${r.party}`;
            return (
              <tr key={key} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5">{r.party}<div className="text-[11px] text-[var(--text-4)]">{r.firm}</div></td>
                <td className="px-2 py-1.5">{r.salesman || '—'}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{inr(r.familyValue)}</td>
                <td className="px-2 py-1.5 text-xs">{fmtDate(r.lastFamilyDate)}</td>
                <td className="px-2 py-1.5">
                  <div className="flex flex-wrap gap-1">
                    {tel ? <a className="btn-outline text-xs" href={tel}>Call</a> : <span className="btn-outline text-xs opacity-40" title="No phone number in Tally">Call</span>}
                    {wa ? <a className="btn-outline text-xs" href={wa} target="_blank" rel="noreferrer">WhatsApp</a> : <span className="btn-outline text-xs opacity-40" title="No phone number in Tally">WhatsApp</span>}
                    {canGive && (given[key]
                      ? <span className="chip text-xs border border-[var(--border)] text-emerald-600 dark:text-emerald-400">Task given</span>
                      : <button className="btn-outline text-xs" onClick={() => setGive(r)}>Give to salesman</button>)}
                    <Link className="btn-outline text-xs" to={shop360Href(r.firm, r.party)}>Open shop</Link>
                  </div>
                </td>
              </tr>
            );
          })}</tbody>
        </table>
        {data && rows.length === 0 && !data.note && <div className="p-6 text-center text-sm text-[var(--text-4)]">{q ? 'No shop matches.' : 'Every shop that buys this range has bought the scheme items.'}</div>}
        {!data && !err && <div className="p-6 text-center text-sm text-[var(--text-4)]">Reading the bills…</div>}
        {rows.length > show && <div className="p-2 text-center"><button className="btn-outline text-xs" onClick={() => setShow((n) => n + 50)}>Show more ({rows.length - show} left)</button></div>}
        {data && data.total > data.rows.length && <div className="px-3 pb-2 text-[11px] text-[var(--text-4)]">Showing the biggest {data.rows.length} of {data.total} shops.</div>}
      </div>
      {give && (
        <AssignTaskModal
          firm={give.firm}
          heading="Give to salesman"
          defaultTitle={`Follow up scheme product: ${product} at ${give.party}`}
          defaultTaskType="Follow up scheme product"
          targetProductName={scheme.product_filter_type === 'item' ? product : undefined}
          targetRetailerLedgerName={give.party}
          defaultNotes={`Scheme "${scheme.name}" runs till ${fmtDate(scheme.end_date)}. The shop buys this range (${inr(give.familyValue)} since ${data?.from ? fmtDate(data.from) : 'earlier'}) but no ${product} yet.`}
          dueInDays={Math.max(1, Math.min(7, Number(scheme.daysLeft) || 7))}
          onClose={() => setGive(null)}
          onCreated={() => { setGiven((g) => ({ ...g, [`${give.firm}|${give.party}`]: true })); setGive(null); }}
        />
      )}
    </div>
  );
}
