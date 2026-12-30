import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { useDebouncedValue } from '../../app/useDebouncedValue';
import { miRepo } from '../../data/repositories/marketIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { asOnLabel } from '../../utils/downloadName';
import { SearchBox } from '../../components/filters/Filters';
import { IconClose } from '../../components/ui/Icons';
import { SourceBadge, ConfidenceBadge } from './MIComponents';
import type { MIResolvedRetailerRow } from '../../types/marketIntelligence';

export default function MarketOverridesTab() {
  const { firm } = useApp();
  const [search, setSearch] = useState('');
  const [tick, setTick] = useState(0);
  const [editing, setEditing] = useState<MIResolvedRetailerRow | null>(null);

  const asked = useDebouncedValue(search); 
  const { data, loading, error, reload } = useAsync(() => miRepo.resolvedRetailers(firm, asked), [firm, asked, tick]);

  const rows = data?.rows || [];

  return (
    <div className="space-y-3">
      <p className="text-xs text-[var(--text-4)]">
        Manual overrides correct the market label for a specific retailer when automatic resolution (city / district / address parsing / route fallback) is wrong or missing.
        Overrides are stored in <code className="rounded bg-[var(--surface-3)] px-1">avatar_meta.db</code> and survive Tally re-syncs.
      </p>
      <div className="w-72"><SearchBox value={search} onChange={setSearch} placeholder="Search retailer…" /></div>

      {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : (
        <DataTable<MIResolvedRetailerRow>
          exportFilter={searched(search)}
          exportName="market-resolved-retailers"
          exportPeriod={asOnLabel()}
          onRowClick={(r) => setEditing(r)}
          rowKey={(r) => r.retailer}
          rows={rows}
          columns={[
            { key: 'retailer', header: 'Retailer' },
            { key: 'marketLabel', header: 'Resolved Market', render: (r) => (
              <div>
                <div className="font-medium">{r.marketLabel}</div>
                <div className="mt-0.5 flex gap-1"><SourceBadge value={r.source} /><ConfidenceBadge value={r.confidence} /></div>
              </div>
            ) },
            { key: 'city', header: 'City' },
            { key: 'district', header: 'District' },
            { key: 'note', header: 'Override Note', render: (r) => r.note ? <span className="text-xs text-violet-600 dark:text-violet-300">{r.note}</span> : '—' },
            { key: 'updatedAt', header: 'Last Updated', render: (r) => r.updatedAt ? <span className="text-xs text-[var(--text-4)]">{r.updatedAt}</span> : '—' },
          ]}
        />
      )}

      {editing && (
        <OverrideEditor
          firm={firm}
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); setTick((t) => t + 1); }}
        />
      )}
    </div>
  );
}

function OverrideEditor({ firm, row, onClose, onSaved }: { firm: string; row: MIResolvedRetailerRow; onClose: () => void; onSaved: () => void }) {
  const [city, setCity] = useState(row.overrideCity || row.city || '');
  const [district, setDistrict] = useState(row.overrideDistrict || row.district || '');
  const [marketLabel, setMarketLabel] = useState(row.overrideMarketLabel || row.marketLabel || '');
  const [note, setNote] = useState(row.note || '');
  const [busy, setBusy] = useState(false);
  const hasOverride = !!(row.overrideCity || row.overrideDistrict || row.overrideMarketLabel);

  const save = async () => {
    setBusy(true);
    try {
      await miRepo.setOverride({ firm, ledgerName: row.retailer, city, district, marketLabel, note });
      onSaved();
    } catch (e: any) { alert(e.message); }
    finally { setBusy(false); }
  };

  const clear = async () => {
    setBusy(true);
    try {
      await miRepo.deleteOverride(firm, row.retailer);
      onSaved();
    } catch (e: any) { alert(e.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[1px]" onClick={onClose}>
      <div className="card w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-[var(--text)]">Override Market — {row.retailer}</h3>
          <button className="btn-ghost" onClick={onClose}><IconClose /></button>
        </div>
        <div className="space-y-3">
          <Field label="City"><input className="input w-full" value={city} onChange={(e) => setCity(e.target.value)} /></Field>
          <Field label="District"><input className="input w-full" value={district} onChange={(e) => setDistrict(e.target.value)} /></Field>
          <Field label="Market Label"><input className="input w-full" value={marketLabel} onChange={(e) => setMarketLabel(e.target.value)} /></Field>
          <Field label="Note"><input className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why this override exists…" /></Field>
        </div>
        <div className="mt-5 flex items-center justify-between">
          {hasOverride ? <button className="btn-outline text-sm text-red-600" disabled={busy} onClick={clear}>Remove override</button> : <span />}
          <div className="flex gap-2">
            <button className="btn-ghost text-sm" onClick={onClose}>Cancel</button>
            <button className="btn-primary text-sm" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save override'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="label mb-1 block">{label}</span>{children}</label>;
}
