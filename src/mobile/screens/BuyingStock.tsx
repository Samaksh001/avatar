import { inrExact } from '../../utils/format';
import React, { useMemo, useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { MCard, ListRow, Skeleton, EmptyState, InlineError, FilterChips, MInput } from '../ui';
import { useRegisterRefresh } from '../usePullToRefresh';
import { useCompany, useFirmButtons, firmShort } from '../../app/company';
import { useTopBarFirm3 } from '../../pages/expenses/topBar';

type Row = Record<string, any>;
async function load() {
  const token = getToken();
  const res = await fetch('/api/purchase-plan', { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(body.error || 'Could not load');
  return body;
}
const inr = (n: any) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const q = (n: any) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const dmy = (s?: string) => (s && s.length === 8 ? `${s.slice(6, 8)}-${s.slice(4, 6)}` : '');

export default function BuyingStock() {
  const data = useAsync(load, []);
  useRegisterRefresh(() => data.reload());
  const [firm, setFirm] = useTopBarFirm3();
  const firms = useFirmButtons('All firms');
  const brandMode = useCompany((s) => s.profile.brand.mode);
  const [tab, setTab] = useState<'buy' | 'orders'>('buy');
  const [find, setFind] = useState('');
  const rows: Row[] = (data.data?.rows || []).filter((r: Row) => r.buy > 0 && (firm === 'all' || r.tag === firm));
  const orders: Row[] = (data.data?.orders || []).filter((o: Row) => (o.state === 'pending' || o.state === 'part') && (firm === 'all' || o.tag === firm));
  const groups = useMemo(() => {
    const f = find.trim().toLowerCase();
    const m = new Map<string, Row>();
    for (const r of rows) {
      if (f && !`${r.name} ${r.supplier}`.toLowerCase().includes(f)) continue;
      const k = `${r.tag}|${r.supplier}`;
      const g = m.get(k) || { k, tag: r.tag, supplier: r.supplier || 'No supplier yet', own: r.ownFirmSupplier, rows: [] as Row[], value: 0 };
      g.rows.push(r); g.value += r.buyValue; m.set(k, g);
    }
    return [...m.values()].sort((a, b) => Number(a.own) - Number(b.own) || b.value - a.value);
  }, [rows, find]);
  if (data.error) return <InlineError error={data.error} onRetry={data.reload} />;
  if (!data.data) return <Skeleton rows={6} />;
  return (
    <div className="space-y-3 p-3">
      {firms.length > 0 && <FilterChips value={firm} onChange={setFirm} options={firms} />}
      <FilterChips value={tab} onChange={setTab} options={[{ key: 'buy', label: `Buy now (${rows.length})` }, { key: 'orders', label: `Orders waiting (${orders.length})` }]} />
      {tab === 'buy' ? (
        <>
          <MInput placeholder="Find product or supplier" value={find} onChange={(e) => setFind(e.target.value)} />
          {!groups.length && (!(data.data.books || []).length ? <EmptyState title="No company books could be read yet" sub="Connect Tally, or run the sync, then pull down to refresh." />
            : !(data.data.rows || []).length ? (brandMode === 'match' ? <EmptyState title="No own-brand product to plan" sub="Check the own brand in Settings > Company." />
              : <EmptyState title="Nothing to plan" sub="No product was sold in the last 91 days." />)
              : <EmptyState title={find.trim() ? 'Nothing matches your search' : 'Nothing is below its minimum'} />)}
          {groups.map((g) => (
            <MCard key={g.k}>
              <div className="px-4 pt-3 text-[15px] font-semibold">{g.supplier}</div>
              <div className="px-4 pb-1 text-[12px] text-[var(--text-3)]">{firmShort(g.tag)}{g.own ? ' · from our other firm' : ''} · {g.rows.length} products · {inr(g.value)}</div>
              {g.rows.slice(0, 40).map((r: Row) => (
                <ListRow key={r.key} title={r.name} tone={r.status === 'out' ? 'red' : 'amber'}
                  subtitle={`${r.status === 'out' ? 'None left' : `${q(r.stock)} left, ${r.daysLeft ?? '—'} days`} · sells ${q(r.perDay)}/day · min ${q(r.min)}${r.stockDoubt === 'big' ? ' · Tally stock is minus, check' : ''}`}
                  right={`Buy ${q(r.buy)}`} rightSub={r.rate ? `@ ${inrExact(r.rate)}` : undefined} />
              ))}
            </MCard>
          ))}
        </>
      ) : (
        <>
          {!orders.length && <EmptyState title="No order is waiting" sub="Make orders on the PC page Buying & Safety Stock." />}
          {orders.map((o) => (
            <MCard key={o.id}>
              <ListRow title={o.supplier} subtitle={`${firmShort(o.tag)} · ordered ${dmy(o.orderDate)} · ${o.state === 'part' ? 'part came' : 'nothing came yet'}`} right={inr(o.pendingValue)} rightSub="still to come" />
              {o.lines.filter((l: Row) => l.pending > 0).slice(0, 20).map((l: Row) => <ListRow key={l.id} title={l.name} subtitle={`ordered ${q(l.qty)}, came ${q(l.received)}`} right={`${q(l.pending)} due`} />)}
            </MCard>
          ))}
        </>
      )}
    </div>
  );
}
