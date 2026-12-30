import { searched } from '../../utils/downloadName';
import React, { useMemo, useState } from 'react';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { asOnLabel } from '../../utils/downloadName';
import { SearchBox } from '../../components/filters/Filters';
import { inr, ymdToShort } from '../../utils/format';
import { ShopActionButtons, OneCompanyHint, type GiveTaskSpec } from '../geo-distribution/ShopActions';
import type { MIGoneQuietResponse, MIGoneQuietRow } from '../../types/marketIntelligence';

const WA_TEXT = 'Namaste! We have not had an order from you for some time. Do you need anything? Send us your order and we will send it quickly.';

function taskFor(r: MIGoneQuietRow): GiveTaskSpec {
  const bought = r.usedToBuy > 0 ? ` Used to buy ${inr(r.usedToBuy)} a year${r.topGroups.length ? ` (${r.topGroups.join(', ')})` : ''}.` : '';
  return {
    title: `Visit ${r.shop}: no order for ${r.daysQuiet} days`,
    taskType: 'Visit inactive retailer',
    shop: r.shop,
    notes: `Last bill ${ymdToShort(r.lastBill)}.${bought} Ask why they stopped and take an order.`,
    dueInDays: 3,
  };
}

export function GoneQuietList({ data, loading, error, reload, onClose }: {
  data: MIGoneQuietResponse | null | undefined; loading: boolean; error: any; reload: () => void; onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const [salesman, setSalesman] = useState('');
  const all = data?.rows || [];
  const salesmen = useMemo(() => [...new Set(all.map((r) => r.salesman).filter(Boolean))].sort(), [all]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((r) => (!salesman || r.salesman === salesman)
      && (!q || r.shop.toLowerCase().includes(q) || r.town.toLowerCase().includes(q) || r.phone.includes(q)));
  }, [all, salesman, search]);

  return (
    <section className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--sh-1)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-[family-name:var(--f-display)] text-[22px] font-semibold leading-tight text-[var(--text)]">Shops gone quiet: call them</h3>
          <p className="mt-1 text-sm text-[var(--text-3)]">No bill for {data?.fromDays ?? 45} to {data?.toDays ?? 120} days. Biggest buyers first.</p>
        </div>
        <button type="button" className="btn-outline text-xs" onClick={onClose}>Close list</button>
      </div>
      <OneCompanyHint />
      {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[var(--text-3)]">{rows.length} shop{rows.length === 1 ? '' : 's'} · used to buy {inr(rows.reduce((n, r) => n + (r.usedToBuy || 0), 0), { compact: true })} a year</p>
            <div className="flex flex-wrap items-center gap-2">
              <select className="input text-sm" value={salesman} onChange={(e) => setSalesman(e.target.value)} aria-label="Salesman">
                <option value="">All salesmen</option>
                {salesmen.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <div className="w-56"><SearchBox value={search} onChange={setSearch} placeholder="Search shop, town, phone…" /></div>
            </div>
          </div>
          {all.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--text-4)]">No shop has gone quiet. Every shop billed in the last {data?.fromDays ?? 45} days, or stopped long ago.</p>
          ) : (
            <DataTable<MIGoneQuietRow>
              exportFilter={searched(search)}
              exportName="shops-gone-quiet"
              exportPeriod={asOnLabel()}
              rowKey={(r) => `${r.firm}::${r.shop}`}
              rows={rows}
              initialSort={[{ id: 'usedToBuy', desc: true }]}
              columns={[
                { key: 'shop', header: 'Shop', render: (r) => <div className="max-w-[280px] break-words font-medium" title={r.shop}>{r.shop}</div> },
                { key: 'town', header: 'Town', render: (r) => r.town || '—' },
                { key: 'lastBill', header: 'Last bought', render: (r) => (
                  <div>
                    <div>{ymdToShort(r.lastBill)}</div>
                    <div className="text-[11px] text-[var(--text-4)]">{r.daysQuiet} days ago</div>
                  </div>
                ) },
                { key: 'usedToBuy', header: 'Used to buy', align: 'right', render: (r) => (
                  <div>
                    <div className="font-semibold">{inr(r.usedToBuy)}</div>
                    <div className="text-[11px] text-[var(--text-4)]">{r.bills} bill{r.bills === 1 ? '' : 's'} in 12 months</div>
                  </div>
                ) },
                { key: 'topGroups', header: 'What they bought', sortable: false, csv: (r) => r.topGroups.join(', '), render: (r) => <span className="inline-block max-w-[200px] text-xs text-[var(--text-3)]">{r.topGroups.join(', ') || '—'}</span> },
                { key: 'phone', header: 'Phone', render: (r) => <span className="text-xs">{r.phone || '—'}</span> },
                { key: 'salesman', header: 'Salesman', render: (r) => <span className="inline-block max-w-[120px] break-words text-xs text-[var(--text-3)]">{r.salesman || '—'}</span> },
                { key: 'actions', header: '', sortable: false, csv: () => '', render: (r) => (
                  <ShopActionButtons firm={r.firm} shop={r.shop} phone={r.phone} waText={WA_TEXT} task={taskFor(r)} />
                ) },
              ]}
            />
          )}
          {data?.note && <p className="text-[11px] text-[var(--text-4)]">{data.note}</p>}
        </>
      )}
    </section>
  );
}
