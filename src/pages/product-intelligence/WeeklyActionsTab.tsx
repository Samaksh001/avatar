import { ownBrand, ownOr } from '../../app/company';
import { CSV_BOM, csvCell, dayText } from '../../utils/csvCell';
import React, { useMemo, useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { useApp } from '../../app/store';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { inr, ymdToDisplay, numFmt } from '../../utils/format';
import { IconSearch, IconDownload, IconAlert } from '../../components/ui/Icons';
import { ProductDetailDrawer } from './ProductDetailDrawer';
import { classText } from './PIComponents';
import { PITaskButton, PITaskModal, piTaskKind, type PITaskKind } from './PITaskButton';
import { exportCsvTextAsXlsx } from '../../utils/xlsxExport';
import { downloadLabel, firmLabel, periodLabel } from '../../utils/downloadName';
import type { PIWeeklyProduct, PIWeeklyAction, PIRiskLevel, PIConfidence } from '../../types/productIntelligence';

const ACTION_CONFIG: Record<string, { color: string; bg: string }> = {
  'Push This Week':     { color: 'text-emerald-700 dark:text-emerald-300', bg: 'bg-emerald-100 dark:bg-emerald-950/50' },
  'Watch':              { color: 'text-blue-700 dark:text-blue-300',       bg: 'bg-blue-100 dark:bg-blue-950/50' },
  'Hold':               { color: 'text-amber-700 dark:text-amber-300',     bg: 'bg-amber-100 dark:bg-amber-950/50' },
  'Keep Range Only':    { color: 'text-sky-700 dark:text-sky-300',         bg: 'bg-sky-100 dark:bg-sky-950/50' },
  'Reorder Watch':      { color: 'text-purple-700 dark:text-purple-300',   bg: 'bg-purple-100 dark:bg-purple-950/50' },
  'On order':           { color: 'text-purple-700 dark:text-purple-300',   bg: 'bg-purple-100 dark:bg-purple-950/50' },
  'Clear Slowly':       { color: 'text-orange-700 dark:text-orange-300',   bg: 'bg-orange-100 dark:bg-orange-950/50' },
  'Do Not Push':        { color: 'text-red-700 dark:text-red-300',         bg: 'bg-red-100 dark:bg-red-950/50' },
  'Manual Review Needed':{ color: 'text-slate-600 dark:text-slate-400',   bg: 'bg-slate-100 dark:bg-slate-800' },
};
const RISK_CONFIG: Record<string, string> = {
  High:   'text-red-700 bg-red-100 dark:text-red-300 dark:bg-red-950/50',
  Medium: 'text-amber-700 bg-amber-100 dark:text-amber-300 dark:bg-amber-950/50',
  Low:    'text-emerald-700 bg-emerald-100 dark:text-emerald-300 dark:bg-emerald-950/50',
};
const CONF_CONFIG: Record<string, string> = {
  High:   'text-emerald-700 bg-emerald-100 dark:text-emerald-300 dark:bg-emerald-950/50',
  Medium: 'text-blue-700 bg-blue-100 dark:text-blue-300 dark:bg-blue-950/50',
  Low:    'text-slate-600 bg-slate-100 dark:text-slate-400 dark:bg-slate-800',
};
const ALL_ACTIONS: PIWeeklyAction[] = ['Push This Week','Reorder Watch','On order','Watch','Keep Range Only','Hold','Clear Slowly','Do Not Push','Manual Review Needed'];
const RECENCY_OPTIONS = [
  { id: '7',   label: 'Sold in last 7 days' },
  { id: '30',  label: 'Sold in last 30 days' },
  { id: '90',  label: 'Sold in last 90 days' },
  { id: 'old', label: 'No sale in 90+ days' },
];

function daysSince(ymd: string): number {
  if (!ymd || ymd.length < 8) return 99999;
  const y = +ymd.slice(0, 4), m = +ymd.slice(4, 6) - 1, d = +ymd.slice(6, 8);
  return Math.floor((Date.now() - new Date(y, m, d).getTime()) / 86400000);
}

function ActionBadge({ action }: { action: string }) {
  const cfg = ACTION_CONFIG[action] || { color: 'text-[var(--text-2)]', bg: 'bg-[var(--surface-3)]' };
  return <span className={`chip text-xs font-semibold ${cfg.bg} ${cfg.color}`}>{action}</span>;
}
function RiskBadge({ level }: { level: string }) {
  return <span className={`chip text-xs ${RISK_CONFIG[level] || ''}`}>{level}</span>;
}
function ConfBadge({ level }: { level: string }) {
  return <span className={`chip text-xs ${CONF_CONFIG[level] || ''}`}>{level}</span>;
}

function toCSV(rows: PIWeeklyProduct[], cols: string[], pick: (r: PIWeeklyProduct) => (string | number)[]): string {
  const body = rows.map((r) => pick(r).map(csvCell).join(','));
  return [cols.join(','), ...body].join('\n');
}
function downloadCSV(csv: string, filename: string) {
  const blob = new Blob([CSV_BOM + csv], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
}

export default function WeeklyActionsTab({ initialAction, initialRisk, initialCategory }: { initialAction?: string; initialRisk?: string; initialCategory?: string } = {}) {
  const { firm, range, companies } = useApp();
  const from = range?.from;
  const to = range?.to;

  const { data, loading, error, reload } = useAsync(
    () => piRepo.weeklyActions(firm, from, to),
    [firm, from, to],
  );

  const [search, setSearch] = useState('');
  const [fileType, setFileType] = useState<'xlsx' | 'csv'>('xlsx');
  const save = (csv: string, what: string, filter?: string) => {
    const l = downloadLabel({ firm: firmLabel(firm, companies), what, period: periodLabel(range), filter, ext: fileType });
    if (fileType === 'xlsx') exportCsvTextAsXlsx(l.fileName, csv, 'Sheet1', l.title); else downloadCSV(`${csvCell(l.title)}\n${csv}`, l.fileName);
  };
  const [filterAction, setFilterAction] = useState<string>(initialAction || '');
  const [filterRisk, setFilterRisk] = useState<string>(initialRisk || '');
  const [filterConf, setFilterConf] = useState<string>('');
  const [filterClass, setFilterClass] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');
  const [filterCategory, setFilterCategory] = useState<string>(initialCategory || '');
  const [filterSubGroup, setFilterSubGroup] = useState<string>('');
  const [filterGroup, setFilterGroup] = useState<string>('');
  const [filterStock, setFilterStock] = useState<string>('');
  const [filterRecency, setFilterRecency] = useState<string>('');
  const [openProduct, setOpenProduct] = useState<string | null>(null);
  const [expandedWl, setExpandedWl] = useState<Set<string>>(new Set(['push_week']));
  const [showTable, setShowTable] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [taskFor, setTaskFor] = useState<{ p: PIWeeklyProduct; kind: PITaskKind } | null>(null);
  const [given, setGiven] = useState<string | null>(null);

  const options = useMemo(() => {
    if (!data) return { categories: [], subGroups: [], groups: [], statuses: [] };
    const categories = new Set<string>(), subGroups = new Set<string>(), groups = new Set<string>(), statuses = new Set<string>();
    for (const p of data.products) {
      if (p.category) categories.add(p.category);
      if (p.parentStockGroup) subGroups.add(p.parentStockGroup);
      if (p.directStockGroup) groups.add(p.directStockGroup);
      for (const s of p.statuses) statuses.add(s);
    }
    return {
      categories: [...categories].sort(), subGroups: [...subGroups].sort(),
      groups: [...groups].sort(), statuses: [...statuses].sort(),
    };
  }, [data]);

  if (loading) return <Loading label="Computing weekly product scores…" />;
  if (error || !data) return <ErrorState error={error || 'Failed'} onRetry={reload} />;

  const { products, summary, watchlists } = data;

  const filtered = products.filter((p) => {
    if (filterAction && p.weeklyAction !== filterAction) return false;
    if (filterRisk && p.riskLevel !== filterRisk) return false;
    if (filterConf && p.confidence !== filterConf) return false;
    if (filterClass && p.classification !== filterClass) return false;
    if (filterStatus && !p.statuses.includes(filterStatus as any)) return false;
    if (filterCategory && p.category !== filterCategory) return false;
    if (filterSubGroup && p.parentStockGroup !== filterSubGroup) return false;
    if (filterGroup && p.directStockGroup !== filterGroup) return false;
    if (filterStock === 'in' && p.currentStock <= 0) return false;
    if (filterStock === 'out' && p.currentStock > 0) return false;
    if (filterRecency) {
      const d = daysSince(p.lastSaleDate);
      if (filterRecency === '7' && d > 7) return false;
      if (filterRecency === '30' && d > 30) return false;
      if (filterRecency === '90' && d > 90) return false;
      if (filterRecency === 'old' && d <= 90) return false;
    }
    if (search && !p.tallyName.toLowerCase().includes(search.toLowerCase()) && !p.displayName.toLowerCase().includes(search.toLowerCase()) && !p.productCode.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const activeFilterCount = [filterAction, filterRisk, filterConf, filterClass, filterStatus, filterCategory, filterSubGroup, filterGroup, filterStock, filterRecency, search].filter(Boolean).length;
  const clearAllFilters = () => {
    setFilterAction(''); setFilterRisk(''); setFilterConf(''); setFilterClass(''); setFilterStatus('');
    setFilterCategory(''); setFilterSubGroup(''); setFilterGroup(''); setFilterStock(''); setFilterRecency(''); setSearch('');
  };

  const toggleWl = (id: string) => setExpandedWl((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const narrowed = filtered.length < products.length ? `${filtered.length} of ${products.length} products (page filters on)` : undefined;
  const exportCSV = (rows: PIWeeklyProduct[], what: string, filter?: string) => {
    const csv = toCSV(rows, ['Product','Category','Sub-group','Action','Score','Risk','Confidence','Stock Value','Sales Value','Last Sale','Reason'],
      (r) => [r.tallyName, r.category, r.parentStockGroup, r.weeklyAction, r.weeklyScore, r.riskLevel, r.confidence, r.stockValue, r.salesValue, dayText(r.lastSaleDate), r.weeklyReason]);
    save(csv, what, filter);
  };

  const exportWeeklyPushList = () => exportCSV(filtered.filter(p => p.weeklyAction === 'Push This Week'), 'Push this week', narrowed);
  const exportRiskProducts = () => exportCSV(filtered.filter(p => p.riskLevel === 'High'), 'Risk products', narrowed);
  const exportManualReviewList = () => {
    const rows = filtered.filter(p => p.weeklyAction === 'Manual Review Needed');
    const csv = toCSV(rows, ['Product Code','Product Name','Classification','Status','Problem','Suggested Action','Reviewed By','Reviewed Date'],
      (r) => [r.productCode, r.tallyName, classText(r.classification), r.statuses.join('; '), r.reviewReasonTag || '', r.weeklyAction, r.reviewedBy || '', r.reviewedAt || '']);
    save(csv, 'Manual review list', narrowed);
  };
  const exportReorderWatchList = () => exportCSV(filtered.filter(p => p.weeklyAction === 'Reorder Watch'), 'Reorder watch list', narrowed);
  const exportFullReport = () => {
    const csv = toCSV(filtered, ['Product Code','Product','Classification','Category','Sub-group','Group','Statuses','Action','Score','Risk','Confidence','Stock Qty','Stock Value','Sales Value','Prev Sales Value','Retailers','Last Sale','Manual Decision','Reason'],
      (r) => [r.productCode, r.tallyName, classText(r.classification), r.category, r.parentStockGroup, r.directStockGroup, r.statuses.join('; '), r.weeklyAction, r.weeklyScore, r.riskLevel, r.confidence, r.currentStock, r.stockValue, r.salesValue, r.prevSalesValue, r.retailerCount, dayText(r.lastSaleDate), r.manualDecision || '', r.weeklyReason]);
    save(csv, 'Product intelligence report', narrowed);
  };

  return (
    <div className="space-y-5">
      { }
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        {ALL_ACTIONS.map((a) => {
          const count = summary.byAction[a] || 0;
          const cfg = ACTION_CONFIG[a] || { color: 'text-[var(--text-2)]', bg: 'bg-[var(--surface-2)]' };
          return (
            <button key={a} onClick={() => setFilterAction(filterAction === a ? '' : a)}
              className={`rounded-xl border p-3 text-left transition-all ${filterAction === a ? 'ring-2 ring-[var(--accent)]' : ''} ${cfg.bg} border-transparent`}>
              <p className={`text-[10px] font-semibold leading-tight mb-1 ${cfg.color}`}>{a}</p>
              <p className={`text-xl font-bold ${cfg.color} ${count === 0 ? 'opacity-30' : ''}`}>{numFmt(count)}</p>
            </button>
          );
        })}
      </div>

      { }
      <div className="card p-3 flex flex-wrap gap-2 items-center">
        <span className="text-xs text-[var(--text-4)] mr-1">Weekly Exports:</span>
        <select className="input h-7 w-auto text-xs" value={fileType} onChange={(e) => setFileType(e.target.value as any)} aria-label="File type"><option value="xlsx">Excel</option><option value="csv">CSV</option></select>
        <button className="btn-outline text-xs" onClick={exportWeeklyPushList}><IconDownload width={12} height={12} /> Push list</button>
        <button className="btn-outline text-xs" onClick={exportRiskProducts}><IconDownload width={12} height={12} /> Risk products</button>
        <button className="btn-outline text-xs" onClick={exportManualReviewList}><IconDownload width={12} height={12} /> Manual review list</button>
        <button className="btn-outline text-xs" onClick={exportReorderWatchList}><IconDownload width={12} height={12} /> Reorder watch list</button>
        <button className="btn-outline text-xs" onClick={exportFullReport}><IconDownload width={12} height={12} /> Full intelligence report</button>
        <span className="text-xs text-[var(--text-4)] ml-auto">{numFmt(filtered.length)} of {numFmt(products.length)} match current filters</span>
      </div>

      { }
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="text-[var(--text-4)] self-center">Risk:</span>
        {(['High','Medium','Low'] as const).map((r) => (
          <button key={r} onClick={() => setFilterRisk(filterRisk === r ? '' : r)}
            className={`chip cursor-pointer ${filterRisk === r ? 'ring-2 ring-[var(--accent)]' : ''} ${RISK_CONFIG[r]}`}>
            {r} ({numFmt(summary.byRisk[r] || 0)})
          </button>
        ))}
        <span className="text-[var(--text-4)] self-center ml-2">Confidence:</span>
        {(['High','Medium','Low'] as const).map((c) => (
          <button key={c} onClick={() => setFilterConf(filterConf === c ? '' : c)}
            className={`chip cursor-pointer ${filterConf === c ? 'ring-2 ring-[var(--accent)]' : ''} ${CONF_CONFIG[c]}`}>
            {c} ({numFmt(summary.byConfidence[c] || 0)})
          </button>
        ))}
        <button className="chip cursor-pointer border border-[var(--border)] text-[var(--text-3)] ml-2" onClick={() => setShowFilters(!showFilters)}>
          {showFilters ? 'Hide' : 'More'} filters
        </button>
        {activeFilterCount > 0 && (
          <button className="chip cursor-pointer border border-[var(--border)] text-[var(--text-3)]" onClick={clearAllFilters}>
            Clear all filters ({activeFilterCount})
          </button>
        )}
      </div>

      { }
      {showFilters && (
        <div className="card p-3 flex flex-wrap gap-2 items-center">
          <div className="relative flex-1 min-w-40">
            <IconSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-4)] pointer-events-none" width={14} height={14} />
            <input className="input w-full pl-8 text-sm" placeholder="Search name or code…"
              value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="input text-sm" value={filterClass} onChange={(e) => setFilterClass(e.target.value)}>
            <option value="">All Classifications</option>
            {ownOr('own') && <option value="Avatar">{ownBrand()}</option>}<option>Wholesale</option><option>Unknown</option>
          </select>
          <select className="input text-sm" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)}>
            <option value="">All Statuses</option>
            {options.statuses.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="input text-sm" value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)}>
            <option value="">All Categories</option>
            {options.categories.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select className="input text-sm" value={filterSubGroup} onChange={(e) => setFilterSubGroup(e.target.value)}>
            <option value="">All Sub-groups</option>
            {options.subGroups.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="input text-sm" value={filterGroup} onChange={(e) => setFilterGroup(e.target.value)}>
            <option value="">All Groups</option>
            {options.groups.map((g) => <option key={g}>{g}</option>)}
          </select>
          <select className="input text-sm" value={filterStock} onChange={(e) => setFilterStock(e.target.value)}>
            <option value="">Any Stock</option>
            <option value="in">In Stock</option>
            <option value="out">Out of Stock</option>
          </select>
          <select className="input text-sm" value={filterRecency} onChange={(e) => setFilterRecency(e.target.value)}>
            <option value="">Any Last-Sale Recency</option>
            {RECENCY_OPTIONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </div>
      )}

      { }
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <p className="text-sm font-semibold text-[var(--text-2)]">Weekly Watchlists</p>
          <button className="text-xs text-[var(--accent-text)] underline" onClick={() => setShowTable(!showTable)}>
            {showTable ? 'Hide full table' : 'Show full scored table'}
          </button>
        </div>
        {watchlists.map((wl) => (
          <div key={wl.id} className="card overflow-hidden">
            <button
              className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-[var(--surface-2)] transition-colors"
              onClick={() => toggleWl(wl.id)}>
              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold text-[var(--text)]">{wl.label}</span>
                <span className="chip bg-[var(--surface-3)] text-[var(--text-3)] text-xs">{wl.products.length}</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-[var(--text-4)] hidden sm:block">{wl.desc}</span>
                <span className="text-[var(--text-4)]">{expandedWl.has(wl.id) ? '▲' : '▼'}</span>
              </div>
            </button>
            {expandedWl.has(wl.id) && (
              <div className="border-t border-[var(--border)]">
                {wl.products.length === 0 ? (
                  <p className="text-xs text-[var(--text-4)] py-4 text-center">No products in this category this week.</p>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="border-b border-[var(--border)]">
                          <tr>
                            <th className="label px-3 py-2 text-left">Product</th>
                            <th className="label px-3 py-2 text-left">Category</th>
                            <th className="label px-3 py-2 text-left">Action</th>
                            <th className="label px-3 py-2 text-right">Score</th>
                            <th className="label px-3 py-2 text-right">Stock ₹</th>
                            <th className="label px-3 py-2 text-right">Sales ₹</th>
                            <th className="label px-3 py-2 text-right">Last Sale</th>
                            <th className="label px-3 py-2 text-left">Reason</th>
                            <th className="label px-3 py-2 text-left">Task</th>
                          </tr>
                        </thead>
                        <tbody>
                          {wl.products.map((p) => (
                            <tr key={p.key}
                              className="border-b border-[var(--border)]/40 hover:bg-[var(--surface-2)] cursor-pointer"
                              onClick={() => setOpenProduct(p.key)}>
                              <td className="px-3 py-2 font-medium text-[var(--text)] max-w-[280px] break-words">{p.displayName || p.tallyName}</td>
                              <td className="px-3 py-2 text-[var(--text-3)]">{p.category || '—'}</td>
                              <td className="px-3 py-2"><ActionBadge action={p.weeklyAction} /></td>
                              <td className="px-3 py-2 text-right font-bold">{p.weeklyScore}</td>
                              <td className="px-3 py-2 text-right">{inr(p.stockValue)}</td>
                              <td className="px-3 py-2 text-right">{inr(p.salesValue)}</td>
                              <td className="px-3 py-2 text-right text-[var(--text-4)]">{ymdToDisplay(p.lastSaleDate)}</td>
                              <td className="px-3 py-2 text-[var(--text-3)] max-w-[200px] truncate">{p.weeklyReason}</td>
                              <td className="px-3 py-2">{(() => { const k = piTaskKind(p, wl.id); return k ? <PITaskButton kind={k} onClick={() => setTaskFor({ p, kind: k })} /> : null; })()}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="px-3 py-2 border-t border-[var(--border)]/30 flex justify-end">
                      <button className="text-xs text-[var(--accent-text)] flex items-center gap-1"
                        onClick={() => exportCSV(wl.products, wl.label)}>
                        <IconDownload width={12} height={12} /> Export
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      { }
      {showTable && (
        <div className="space-y-3">
          <div className="card overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-[var(--border)]">
                <tr>
                  <th className="label px-3 py-2.5 text-left">Code</th>
                  <th className="label px-3 py-2.5 text-left">Product</th>
                  <th className="label px-3 py-2.5 text-left">Category</th>
                  <th className="label px-3 py-2.5 text-left">Sub-group</th>
                  <th className="label px-3 py-2.5 text-left">Action</th>
                  <th className="label px-3 py-2.5 text-right">Score</th>
                  <th className="label px-3 py-2.5 text-left">Risk</th>
                  <th className="label px-3 py-2.5 text-left">Conf.</th>
                  <th className="label px-3 py-2.5 text-right">Stock ₹</th>
                  <th className="label px-3 py-2.5 text-right">Sales ₹</th>
                  <th className="label px-3 py-2.5 text-right">Retailers</th>
                  <th className="label px-3 py-2.5 text-right">Last Sale</th>
                  <th className="label px-3 py-2.5 text-left">Reason</th>
                  <th className="label px-3 py-2.5 text-left">Task</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, 300).map((p) => (
                  <tr key={p.key}
                    className="border-b border-[var(--border)]/40 hover:bg-[var(--surface-2)] cursor-pointer"
                    onClick={() => setOpenProduct(p.key)}>
                    <td className="px-3 py-2 text-[var(--text-4)]">{p.productCode || '—'}</td>
                    <td className="px-3 py-2 font-medium text-[var(--text)] max-w-[280px] break-words">{p.displayName || p.tallyName}</td>
                    <td className="px-3 py-2 text-[var(--text-3)]">{p.category || '—'}</td>
                    <td className="px-3 py-2 text-[var(--text-3)]">{p.parentStockGroup || '—'}</td>
                    <td className="px-3 py-2"><ActionBadge action={p.weeklyAction} /></td>
                    <td className="px-3 py-2 text-right font-bold">{p.weeklyScore}</td>
                    <td className="px-3 py-2"><RiskBadge level={p.riskLevel} /></td>
                    <td className="px-3 py-2"><ConfBadge level={p.confidence} /></td>
                    <td className="px-3 py-2 text-right">{inr(p.stockValue)}</td>
                    <td className="px-3 py-2 text-right">{inr(p.salesValue)}</td>
                    <td className="px-3 py-2 text-right">{p.retailerCount}</td>
                    <td className="px-3 py-2 text-right text-[var(--text-4)]">{ymdToDisplay(p.lastSaleDate)}</td>
                    <td className="px-3 py-2 text-[var(--text-3)] max-w-[200px] truncate">{p.weeklyReason}</td>
                    <td className="px-3 py-2">{(() => { const k = piTaskKind(p); return k ? <PITaskButton kind={k} onClick={() => setTaskFor({ p, kind: k })} /> : null; })()}</td>
                  </tr>
                ))}
                {filtered.length === 0 && (
                  <tr><td colSpan={14} className="py-10 text-center text-[var(--text-4)]">No products match the current filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {filtered.length > 300 && (
            <p className="text-xs text-[var(--text-4)] text-center">Showing 300 of {numFmt(filtered.length)} results — use filters to narrow down.</p>
          )}
        </div>
      )}

      {openProduct && (
        <ProductDetailDrawer
          productKey={openProduct}
          firm={firm}
          onClose={() => setOpenProduct(null)}
          onSaved={reload}
          weekly={products.find((x) => x.key === openProduct)}
        />
      )}
      {taskFor && (
        <PITaskModal firm={firm} kind={taskFor.kind} target={taskFor.p}
          onClose={() => setTaskFor(null)}
          onCreated={() => setGiven(`Task made: ${taskFor.kind === 'push' ? 'push' : 'clear'} ${taskFor.p.displayName || taskFor.p.tallyName}. The salesman sees it in Tasks and on his phone.`)} />
      )}
      {given && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800 shadow-lg dark:bg-emerald-950/60 dark:text-emerald-200" role="status">
          {given} <button className="ml-2 underline" onClick={() => setGiven(null)}>OK</button>
        </div>
      )}
    </div>
  );
}
