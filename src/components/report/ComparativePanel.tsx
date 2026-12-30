import React, { useState } from 'react';
import { useApp } from '../../app/store';
import { reportService } from '../../services';
import { comparativePeriods } from '../../utils/dateRanges';
import { DataTable } from '../tables/DataTable';
import { Loading, ErrorState } from '../common/States';
import { SearchBox } from '../filters/Filters';
import { inr, numFmt } from '../../utils/format';
import { IconSpark } from '../ui/Icons';
import type { FactKind, GroupByDim, AdvFilter } from '../../types';

const METRICS = [{ v: 'amount', l: 'Sales Amount' }, { v: 'quantity', l: 'Quantity' }];
const DISPLAYS = [{ v: 'amount', l: 'Amount' }, { v: 'index', l: 'Index / Base 100' }, { v: 'percentage', l: 'Percentage of column' }];

export function ComparativePanel({ fact, groupBy, filters = [] }: { fact: FactKind; groupBy: GroupByDim; filters?: AdvFilter[] }) {
  const { firm } = useApp();
  const allPeriods = React.useMemo(() => comparativePeriods(), []);
  const [selected, setSelected] = useState<string[]>(['April', 'May', 'June']);
  const [metric, setMetric] = useState('amount');
  const [display, setDisplay] = useState('index');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debSearch, setDebSearch] = useState('');

  React.useEffect(() => {
    const t = setTimeout(() => setDebSearch(search.trim().toLowerCase()), 220);
    return () => clearTimeout(t);
  }, [search]);

  const togglePeriod = (label: string) => setSelected((s) => s.includes(label) ? s.filter((x) => x !== label) : [...s, label]);

  const run = () => {
    const periods = allPeriods.filter((p) => selected.includes(p.label));
    if (periods.length === 0) { setError('Select at least one period.'); return; }
    setLoading(true); setError(null);
    reportService.comparative({ firm, fact, groupBy, metric, display, periods, baseIndex: 0, filters })
      .then((d) => { setData(d); setLoading(false); })
      .catch((e) => { setError(String(e.message || e)); setLoading(false); });
  };

  const isIndexed = display !== 'amount' && data?.rows?.[0]?.indexed;
  const fmtVal = (v: number) => (metric === 'quantity' ? numFmt(v) : inr(v));
  const allRows = data?.rows || [];
  const visibleRows = debSearch ? allRows.filter((r: any) => r.name.toLowerCase().includes(debSearch)) : allRows;
  const colTotal = (i: number, rows: any[]) => rows.reduce((a: number, r: any) => a + (r.values[i] || 0), 0);

  return (
    <div className="card space-y-4 p-4">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-violet-50 text-violet-600 dark:bg-violet-950/40"><IconSpark width={16} height={16} /></span>
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-2)]">Advanced Comparative Columns</h3>
          <p className="text-xs text-[var(--text-4)]">Compare each {data?.groupByLabel || 'group'} across multiple periods side-by-side.</p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <label className="flex items-center gap-2 text-sm"><span className="label">Metric</span>
          <select className="input" value={metric} onChange={(e) => setMetric(e.target.value)}>{METRICS.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}</select>
        </label>
        <label className="flex items-center gap-2 text-sm"><span className="label">Display</span>
          <select className="input" value={display} onChange={(e) => setDisplay(e.target.value)}>{DISPLAYS.map((m) => <option key={m.v} value={m.v}>{m.l}</option>)}</select>
        </label>
        <button className="btn-primary" onClick={run}>Build comparison</button>
      </div>

      <div>
        <p className="label mb-1.5">Periods (first selected = base 100)</p>
        <div className="flex flex-wrap gap-1.5">
          {allPeriods.map((p) => (
            <button key={p.label} onClick={() => togglePeriod(p.label)}
              className={`chip border ${selected.includes(p.label) ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border)] text-[var(--text-3)]'}`}>
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={run} />}
      {data && !loading && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="max-w-xs flex-1"><SearchBox value={search} onChange={setSearch} placeholder={`Search ${data.groupByLabel}…`} /></div>
            <span className="text-xs text-[var(--text-4)]">
              {debSearch ? `${visibleRows.length} of ${allRows.length} rows` : `${allRows.length} rows`}
            </span>
          </div>
          <DataTable
            exportName="comparative"
            exportPeriod={(data.periods || []).join(' vs ')}
            rows={visibleRows.slice(0, 500)}
            totalRow={{
              name: debSearch ? `FILTERED TOTAL (${visibleRows.length})` : 'TOTAL',
              ...Object.fromEntries(data.periods.map((_: string, i: number) => [`p${i}`, fmtVal(colTotal(i, visibleRows))])),
            }}
            columns={[
              { key: 'name', header: data.groupByLabel },
              ...data.periods.map((p: string, i: number) => ({
                key: `p${i}`, header: p, align: 'right' as const,
                render: (r: any) => {
                  const raw = r.values[i];
                  if (isIndexed) {
                    const idx = r.indexed[i];
                    return (
                      <span title={fmtVal(raw)}>
                        {idx === null ? '—' : `${numFmt(idx, 1)}${display === 'index' || display === 'percentage' ? '%' : ''}`}
                      </span>
                    );
                  }
                  return fmtVal(raw);
                },
                csv: (r: any) => (isIndexed ? r.indexed[i] : r.values[i]),
              })),
            ]}
          />
        </div>
      )}
    </div>
  );
}
