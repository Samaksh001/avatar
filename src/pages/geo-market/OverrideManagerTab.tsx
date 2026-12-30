import { searched } from '../../utils/downloadName';
import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { useDebouncedValue } from '../../app/useDebouncedValue';
import { geoRepo } from '../../data/repositories/geoMarketRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { asOnLabel } from '../../utils/downloadName';
import { SearchBox } from '../../components/filters/Filters';
import { IconClose } from '../../components/ui/Icons';
import { ConfidenceBadge, SourceBadge } from './GeoComponents';
import type { GeoResolvedRow, GeoAliasRow } from '../../types/geoMarket';

export default function OverrideManagerTab() {
  const { firm } = useApp();
  const [search, setSearch] = useState('');
  const [tick, setTick] = useState(0);
  const [editing, setEditing] = useState<GeoResolvedRow | null>(null);

  const singleFirm = firm && firm !== '__combined__';
  const asked = useDebouncedValue(search); 
  const { data, loading, error, reload } = useAsync(() => geoRepo.resolvedRetailers(firm, asked), [firm, asked, tick]);
  const rows = data?.rows || [];

  return (
    <div className="space-y-5">
      <p className="text-xs text-[var(--text-4)]">
        Manual overrides correct a ledger's resolved city/district/state when address parsing is wrong or missing. Stored in
        <code className="mx-1 rounded bg-[var(--surface-3)] px-1">avatar_meta.db</code>, never written back to Tally, and they always beat automatic resolution.
        {!singleFirm && <span className="text-amber-600"> Tip: select a single company in the top bar to apply overrides (each override is per-company).</span>}
      </p>

      <AliasManager />

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium text-[var(--text-2)]">Ledger Resolution & Overrides</p>
          <div className="w-72"><SearchBox value={search} onChange={setSearch} placeholder="Search ledger…" /></div>
        </div>
        {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : (
          <DataTable<GeoResolvedRow>
            exportFilter={searched(search)}
            exportName="geo-resolved-retailers"
            exportPeriod={asOnLabel()}
            onRowClick={(r) => setEditing(r)}
            rowKey={(r) => `${r.firm}::${r.retailer}`}
            rows={rows}
            columns={[
              { key: 'retailer', header: 'Ledger', render: (r) => (
                <div><div className="font-medium max-w-[280px] break-words">{r.retailer}</div>
                <div className="text-[11px] text-[var(--text-4)] max-w-[280px] break-words">{r.rawAddress || '— no address —'}</div></div>
              ) },
              { key: 'marketLabel', header: 'Resolved', render: (r) => (
                <div><div className="font-medium">{r.marketLabel}</div>
                <div className="mt-0.5 flex gap-1"><SourceBadge value={r.source} /><ConfidenceBadge value={r.confidence} /></div></div>
              ) },
              { key: 'district', header: 'District', render: (r) => <span className="text-xs">{r.district || '—'}</span> },
              { key: 'state', header: 'State', render: (r) => <span className="text-xs">{r.state || '—'}</span> },
              { key: 'note', header: 'Override', render: (r) => r.overrideCity || r.overrideMarketLabel ? <span className="chip text-[10px] bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300">overridden</span> : '—' },
            ]}
          />
        )}
      </div>

      {editing && <OverrideEditor row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setTick((t) => t + 1); }} />}
    </div>
  );
}

export function OverrideEditor({ row, onClose, onSaved }: { row: GeoResolvedRow; onClose: () => void; onSaved: () => void }) {
  const [city, setCity] = useState(row.overrideCity || row.city || '');
  const [district, setDistrict] = useState(row.overrideDistrict || row.district || '');
  const [state, setState] = useState(row.overrideState || row.state || '');
  const [marketLabel, setMarketLabel] = useState(row.overrideMarketLabel || '');
  const [note, setNote] = useState(row.note || '');
  const [busy, setBusy] = useState(false);
  const hasOverride = !!(row.overrideCity || row.overrideDistrict || row.overrideState || row.overrideMarketLabel);

  const save = async () => {
    setBusy(true);
    try { await geoRepo.setOverride({ firm: row.firm, ledgerName: row.retailer, city, district, state, marketLabel, note }); onSaved(); }
    catch (e: any) { alert(e.message); } finally { setBusy(false); }
  };
  const clear = async () => {
    setBusy(true);
    try { await geoRepo.deleteOverride(row.firm, row.retailer); onSaved(); }
    catch (e: any) { alert(e.message); } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/30 backdrop-blur-[1px]" onClick={onClose}>
      <div className="card w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-1 flex items-center justify-between">
          <h3 className="font-semibold text-[var(--text)]">Override Location</h3>
          <button className="btn-ghost" onClick={onClose}><IconClose /></button>
        </div>
        <p className="mb-3 text-xs text-[var(--text-4)]">{row.retailer} · {row.firm}</p>
        <p className="mb-3 rounded bg-[var(--surface-2)] px-2 py-1.5 text-[11px] text-[var(--text-3)]">Address: {row.rawAddress || '— none —'}</p>
        <div className="space-y-3">
          <Field label="City"><input className="input w-full" value={city} onChange={(e) => setCity(e.target.value)} /></Field>
          <Field label="District"><input className="input w-full" value={district} onChange={(e) => setDistrict(e.target.value)} /></Field>
          <Field label="State"><input className="input w-full" value={state} onChange={(e) => setState(e.target.value)} /></Field>
          <Field label="Market Label (optional)"><input className="input w-full" value={marketLabel} onChange={(e) => setMarketLabel(e.target.value)} placeholder="defaults to city" /></Field>
          <Field label="Note"><input className="input w-full" value={note} onChange={(e) => setNote(e.target.value)} placeholder="why this override exists…" /></Field>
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

function AliasManager() {
  const [tick, setTick] = useState(0);
  const { data } = useAsync(() => geoRepo.aliases(), [tick]);
  const [alias, setAlias] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [state, setState] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const aliases: GeoAliasRow[] = data || [];

  const add = async () => {
    if (!alias.trim() || (!city && !district && !state)) { setProblem('Type the word in the address, and the town, district or state it means.'); return; }
    setBusy(true); setProblem('');
    try { await geoRepo.addAlias({ alias, city, district, state, lat, lng }); setAlias(''); setCity(''); setDistrict(''); setState(''); setLat(''); setLng(''); setTick((t) => t + 1); }
    catch (e: any) { setProblem(e.message); } finally { setBusy(false); }
  };
  const del = async (id: number) => { await geoRepo.deleteAlias(id); setTick((t) => t + 1); };

  return (
    <div className="card p-4">
      <p className="label mb-1">Add a town or a short name</p>
      <p className="mb-3 text-xs text-[var(--text-4)]">The app knows the main towns of India. If your shops are in a smaller town, or your addresses use a short name, add it here. For a new town also give its place on the map (latitude and longitude). Tally is not changed.</p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Word in the address"><input className="input w-40" value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="e.g. jpr" /></Field>
        <Field label="Town"><input className="input w-32" value={city} onChange={(e) => setCity(e.target.value)} /></Field>
        <Field label="District"><input className="input w-32" value={district} onChange={(e) => setDistrict(e.target.value)} /></Field>
        <Field label="State"><input className="input w-32" value={state} onChange={(e) => setState(e.target.value)} /></Field>
        <Field label="Latitude"><input className="input w-24" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="26.91" /></Field>
        <Field label="Longitude"><input className="input w-24" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="75.79" /></Field>
        <button className="btn-primary text-sm" disabled={busy} onClick={add}>{busy ? 'Adding…' : 'Add'}</button>
      </div>
      {problem && <p className="mt-2 text-sm text-red-600" role="alert">{problem}</p>}
      {aliases.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {aliases.map((a) => (
            <span key={a.id} className="chip bg-[var(--surface-3)] text-[var(--text-2)] text-xs">
              {a.alias} → {a.city || a.district || a.state}
              <button className="ml-1 text-[var(--text-4)] hover:text-red-600" onClick={() => del(a.id)}>×</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="label mb-1 block">{label}</span>{children}</label>;
}
