import React, { useState } from 'react';
import { useCompany } from '../../app/company';
import { Link } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { analyticsService } from '../../services';
import { getAdapter } from '../../config/dataSource';
import { encodeFilters } from '../../data/repositories/reportRepo';
import type { AdvFilter, FirmSelection } from '../../types';
import { PageHeader } from '../../components/filters/Filters';
import { useAdvancedFilters, AdvancedFilterBuilder, AdvancedFiltersButton, FilterChips } from '../../components/filters/AdvancedFilters';
import { DataTable } from '../../components/tables/DataTable';
import { asOnLabel } from '../../utils/downloadName';
import { Loading, ErrorState } from '../../components/common/States';
import { DrilldownDrawer, DrillRequest } from '../../components/drilldown/DrilldownDrawer';
import { AssignTaskModal, telHref, waHref, shop360Href } from '../../components/tasks/AssignTaskModal';
import { inr, ymdToShort } from '../../utils/format';

const SINCE = [30, 60, 90, 180, 365];

type QuietRow = {
  name: string; group: string; firm: string; lastSaleDate: string; lastSaleAmt: number; totalSales: number; outstanding: number;
  inactiveDays: number | null; salesman?: string; phone?: string; lastYearSales?: number; lastSaleInOldBooks?: boolean;
};
type QuietAnswer = {
  rows: QuietRow[]; total: { count: number };
  lastYear?: { from: string; to: string; label: string; booksRead: string[]; booksWaiting: string[] };
};

async function loadQuiet(firm: FirmSelection, sinceDays: number, filters: AdvFilter[]): Promise<QuietAnswer> {
  try {
    return await getAdapter().get<QuietAnswer>('/inactive-customers/lost', { firm, sinceDays, filters: encodeFilters(filters) });
  } catch (e: any) {
    if (e?.status === 503) throw e;
    return analyticsService.inactiveCustomers(firm, sinceDays, filters);
  }
}

const missYouText = (r: QuietRow) => `Namaste ${r.name} ji. We miss you! It has been a while since your last order with us. Is there anything we can help with? Reply here and we will share this month's rates and new products. Thank you.`;
const stop = (e: React.MouseEvent) => e.stopPropagation();

export default function InactiveCustomersPage() {
  const { firm } = useApp();
  const usual = useCompany((s) => s.profile.money.inactiveDays);
  const [since, setSince] = useState(usual);
  const [drill, setDrill] = useState<DrillRequest | null>(null);
  const [taskFor, setTaskFor] = useState<QuietRow | null>(null);
  const [notice, setNotice] = useState('');
  const fc = useAdvancedFilters();
  const { data, loading, error, reload } = useAsync(() => loadQuiet(firm, since, fc.filters), [firm, since, fc.filters]);
  const lastYear = data?.lastYear;
  const hasLostSales = !!lastYear;

  return (
    <div className="space-y-4">
      <PageHeader title="Inactive Customers" subtitle="Shops with no sales in the selected window, biggest buyer lost first. Call them, send a WhatsApp, or give the call to their salesman."
        right={<>
          <label className="flex items-center gap-2 text-sm"><span className="label">Inactive since</span>
            <select className="input" value={since} onChange={(e) => setSince(Number(e.target.value))}>{[...new Set([...SINCE, usual])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{d} days</option>)}</select>
          </label>
          <AdvancedFiltersButton ctrl={fc} />
        </>} />
      {fc.filters.length > 0 && <div className="card p-3"><FilterChips ctrl={fc} /></div>}
      <AdvancedFilterBuilder ctrl={fc} />
      {lastYear ? <p className="text-xs text-[var(--text-3)]">Last year's sales = {lastYear.label}.{lastYear.booksWaiting.length ? ` Old books not loaded yet: ${lastYear.booksWaiting.join(', ')}. Until they load (after working hours) last year's sales can show low.` : ''}</p> : null}
      {notice ? <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{notice}</div> : null}
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && (
        <DataTable
          exportName="inactive-customers"
          exportPeriod={asOnLabel()}
          compareLabel="Inactive Customers"
          rows={data.rows}
          onRowClick={(r: QuietRow) => setDrill({ title: r.name, fact: 'sales', dim: 'ledger', value: r.name })}
          initialSort={[{ id: hasLostSales ? 'lastYearSales' : 'inactiveDays', desc: true }]}
          columns={[
            { key: 'name', header: 'Customer', render: (r: QuietRow) => <div><Link className="font-medium hover:underline" to={shop360Href(r.firm, r.name)} onClick={stop} title="Open shop">{r.name}</Link><div className="text-xs text-[var(--text-4)]">{r.group}</div></div> },
            ...(hasLostSales ? [
              { key: 'salesman', header: 'Salesman', render: (r: QuietRow) => r.salesman || '—' },
              { key: 'phone', header: 'Phone', render: (r: QuietRow) => { const tel = telHref(r.phone); return tel ? <a className="whitespace-nowrap hover:underline" href={tel} onClick={stop} title="Dials from this phone or computer">{r.phone}</a> : <span className="text-[var(--text-4)]">No phone</span>; } },
              { key: 'lastYearSales', header: "Last year's sales", align: 'right' as const, render: (r: QuietRow) => ((r.lastYearSales || 0) > 0 ? <span className="font-medium">{inr(r.lastYearSales)}</span> : <span className="text-[var(--text-4)]">—</span>) },
            ] : [{ key: 'group', header: 'Group' }]),
            { key: 'lastSaleDate', header: 'Last Sale', render: (r: QuietRow) => <span title={r.lastSaleInOldBooks ? "From last year's books" : undefined}>{ymdToShort(r.lastSaleDate)}</span> },
            { key: 'inactiveDays', header: 'Inactive Days', align: 'right' as const, render: (r: QuietRow) => r.inactiveDays ?? 'Never' },
            { key: 'totalSales', header: 'Lifetime Sales', align: 'right' as const, render: (r: QuietRow) => inr(r.totalSales) },
            { key: 'outstanding', header: 'Outstanding', align: 'right' as const, render: (r: QuietRow) => inr(r.outstanding) },
            { key: 'firm', header: 'Firm' },
            { key: 'actions', header: '', sortable: false, csv: () => '', render: (r: QuietRow) => { const tel = telHref(r.phone); const wa = waHref(r.phone, missYouText(r)); return <div className="flex flex-wrap justify-end gap-1.5" onClick={stop}>
              {tel ? <a className="btn-primary text-xs" href={tel} title="Dials from this phone or computer. Nobody is called automatically.">Call</a> : null}
              {wa ? <a className="btn-outline text-xs" href={wa} target="_blank" rel="noreferrer" title="Opens WhatsApp with a friendly message. You press send.">WhatsApp</a> : null}
              <button className="btn-outline text-xs" onClick={() => setTaskFor(r)}>Give call to salesman</button>
              <Link className="btn-outline text-xs" to={shop360Href(r.firm, r.name)}>Open shop</Link>
            </div>; } },
          ]}
        />
      )}
      <DrilldownDrawer request={drill} onClose={() => setDrill(null)} />
      {taskFor ? <AssignTaskModal firm={firm} heading={`Give call to salesman — ${taskFor.name}`}
        defaultTitle={`Call ${taskFor.name}${taskFor.inactiveDays != null ? ` — no order for ${taskFor.inactiveDays} days` : ''}`} defaultTaskType="Visit inactive retailer" targetRetailerLedgerName={taskFor.name}
        defaultNotes={`${(taskFor.lastYearSales || 0) > 0 ? `Bought ${inr(taskFor.lastYearSales)} last year${lastYear ? ` (${lastYear.label})` : ''}. ` : ''}${taskFor.lastSaleDate ? `Last order ${ymdToShort(taskFor.lastSaleDate)}. ` : ''}Ask why they stopped and what they need. Phone: ${taskFor.phone || 'not in Tally'}.`} dueInDays={3}
        onClose={() => setTaskFor(null)} onCreated={() => setNotice(`Call given to the salesman for ${taskFor.name}. It shows in Tasks and on the phone.`)} /> : null}
    </div>
  );
}
