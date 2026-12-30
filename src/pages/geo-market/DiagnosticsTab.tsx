import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { geoRepo } from '../../data/repositories/geoMarketRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { inr, numFmt } from '../../utils/format';
import { GeoKpi, SourceBadge } from './GeoComponents';
import { OverrideEditor } from './OverrideManagerTab';
import type { GeoSource } from '../../types/geoMarket';

export default function DiagnosticsTab() {
  const { firm, range } = useApp();
  const [busy, setBusy] = useState(false);
  const [snapMsg, setSnapMsg] = useState('');
  const [editingRow, setEditingRow] = useState<{ retailer: string; firm: string } | null>(null);
  const { data, loading, error, reload } = useAsync(() => geoRepo.diagnostics({ firm, from: range?.from, to: range?.to }), [firm, range]);
  const { data: editingResolved } = useAsync(
    () => editingRow ? geoRepo.resolvedRetailers(editingRow.firm, editingRow.retailer) : Promise.resolve(null),
    [editingRow],
  );
  const editingResolvedRow = editingRow && editingResolved?.rows.find((r) => r.retailer === editingRow.retailer && r.firm === editingRow.firm);

  if (loading) return <Loading />;
  if (error || !data) return <ErrorState error={error || 'Failed'} onRetry={reload} />;

  const sources = Object.entries(data.bySource || {}) as [GeoSource, number][];
  const resolvedPct = data.totalCustomerLedgers ? Math.round((data.withCity / data.totalCustomerLedgers) * 100) : 0;

  const refresh = async () => {
    setBusy(true); setSnapMsg('');
    try {
      const r = await geoRepo.refresh(firm);
      const tot = r.results.reduce((a, x) => a + (x.stats?.city_resolved || 0), 0);
      setSnapMsg(`Snapshot saved — ${numFmt(tot, 0)} ledgers city-resolved across ${r.results.length} firm(s).`);
    } catch (e: any) { setSnapMsg(e.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <GeoKpi label="Customer Ledgers" value={numFmt(data.totalCustomerLedgers, 0)} tone="ink" />
        <GeoKpi label="High Confidence" value={numFmt(data.highConfidence, 0)} tone="green" sub={`${resolvedPct}% city-resolved`} />
        <GeoKpi label="Medium Confidence" value={numFmt(data.mediumConfidence, 0)} tone="amber" />
        <GeoKpi label="Low Confidence" value={numFmt(data.lowConfidence, 0)} tone="amber" />
        <GeoKpi label="Unknown" value={numFmt(data.unknown, 0)} tone={data.unknown > 0 ? 'red' : 'green'} />
        <GeoKpi label="Manual Overrides" value={numFmt(data.withManualOverride, 0)} tone="violet" />
        <GeoKpi label="Resolved to City" value={numFmt(data.withCity, 0)} tone="green" />
        <GeoKpi label="Resolved to District" value={numFmt(data.withDistrict, 0)} tone="green" />
        <GeoKpi label="Resolved to State" value={numFmt(data.withState, 0)} tone="blue" />
        <GeoKpi label="Pincode but no City" value={numFmt(data.withPincodeNoCity, 0)} tone="amber" />
        <GeoKpi label="Missing Address" value={numFmt(data.missingAddress, 0)} tone={data.missingAddress > 0 ? 'amber' : 'green'} />
        <GeoKpi label="Master: Cities / Districts" value={`${data.masterCounts.cities}/${data.masterCounts.districts}`} tone="ink" />
      </div>

      <div className="flex items-center gap-3">
        <button className="btn-outline text-sm" disabled={busy} onClick={refresh}>{busy ? 'Saving…' : 'Save resolution snapshot'}</button>
        {snapMsg && <span className="text-xs text-[var(--text-3)]">{snapMsg}</span>}
      </div>

      <div className="card p-4">
        <p className="label mb-3">Resolution by Source</p>
        <div className="space-y-2">
          {sources.sort((a, b) => b[1] - a[1]).map(([source, count]) => {
            const p = data.totalCustomerLedgers ? Math.round((count / data.totalCustomerLedgers) * 100) : 0;
            return (
              <div key={source} className="flex items-center gap-3">
                <div className="w-36"><SourceBadge value={source} /></div>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface-3)]"><div className="h-full bg-[var(--accent)]" style={{ width: `${p}%` }} /></div>
                <span className="w-20 text-right text-xs text-[var(--text-3)]">{numFmt(count, 0)} ({p}%)</span>
              </div>
            );
          })}
        </div>
      </div>

      {data.commonUnrecognizedWords.length > 0 && (
        <div className="card p-4">
          <p className="label mb-1">Common Unrecognized Words</p>
          <p className="mb-3 text-xs text-[var(--text-4)]">Frequent address words in unresolved ledgers — likely towns/localities missing from the location master. Add them as aliases in the Address Override Manager.</p>
          <div className="flex flex-wrap gap-2">
            {data.commonUnrecognizedWords.map((w) => (
              <span key={w.word} className="chip bg-[var(--surface-3)] text-[var(--text-2)] text-xs">{w.word} <span className="text-[var(--text-4)]">×{w.count}</span></span>
            ))}
          </div>
        </div>
      )}

      <div>
        <p className="label mb-2">Top Unresolved Ledgers by Avatar Sales</p>
        <p className="mb-3 text-xs text-[var(--text-4)]">These carry real sales but no resolved city/district — the highest-value targets for a manual override. Click a row to assign its city/district/state right here.</p>
        <DataTable
          exportName="geo-diagnostics-unresolved"
          rowKey={(r: any, i: number) => `${r.retailer}::${i}`}
          rows={data.topUnresolvedBySales}
          onRowClick={(r: any) => setEditingRow({ retailer: r.retailer, firm: r.firm })}
          initialSort={[{ id: 'sales', desc: true }]}
          columns={[
            { key: 'retailer', header: 'Ledger' },
            { key: 'address', header: 'Address', render: (r: any) => <span className="text-xs text-[var(--text-3)] max-w-[280px] inline-block break-words">{r.address || '— no address —'}</span> },
            { key: 'state', header: 'State', render: (r: any) => <span className="text-xs">{r.state || '—'}</span> },
            { key: 'sales', header: 'Avatar Sales', align: 'right', render: (r: any) => <span className="font-semibold">{inr(r.sales)}</span> },
            { key: 'reason', header: 'Reason', render: (r: any) => <span className="text-[11px] text-[var(--text-4)] max-w-[220px] inline-block">{r.reason}</span> },
          ]}
        />
      </div>

      {editingRow && editingResolvedRow && (
        <OverrideEditor
          row={editingResolvedRow}
          onClose={() => setEditingRow(null)}
          onSaved={() => { setEditingRow(null); reload(); }}
        />
      )}
    </div>
  );
}
