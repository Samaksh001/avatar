import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { pcPathOpen } from '../../app/routeAccess';
import { useAuth } from '../../app/useAuth';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import ServiceInventoryPanel from './ServiceInventoryPanel';
import SpareOperationsPanel from './SpareOperationsPanel';
import ReplacementCasePanel from './ReplacementCasePanel';
import ReplacementSimplePanel from './ReplacementSimplePanel';
import AiSupportCallPanel from './AiSupportCallPanel';
import ComplaintCasePanel from './ComplaintCasePanel';
import ServiceCentreLedgerPanel from './ServiceCentreLedgerPanel';
import SpareRequestsPanel from './SpareRequestsPanel';
import ServiceLoginsPanel from './ServiceLoginsPanel';
import ServiceCentresPanel from './ServiceCentresPanel';
import ProductHealthPanel from './ProductHealthPanel';
import TechnicianOperationsPanel from './TechnicianOperationsPanel';
import ServiceCataloguePanel from './ServiceCataloguePanel';
import WarrantyOutreachPanel from './WarrantyOutreachPanel';
import { useServiceRights } from './serviceBits';
import { Hero, Fact, Card, Note, Foot, Btn, Pill, useMore, fyStartIso } from '../expenses/look';
import type { SendPrefill } from './centreLinks';
import { tagOwnFirm } from './caseCompany';
import { lateWords,OPEN_REPLACEMENT_WORDS, openBreakdown } from '../../utils/complaintStage';

type Row = Record<string, any>;
async function api(path: string, init?: RequestInit) {
  const token = getToken();
  const response = await fetch(`/api/customer-operations${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw new Error(body.error || 'Request failed');
  return body;
}
const statusTone = (status = ''): 'ok' | 'bad' | 'warn' | 'info' => (/closed|received|approved|resolved/i.test(status) ? 'ok' : /cancel|reject|breach/i.test(status) ? 'bad' : /await|review|new/i.test(status) ? 'warn' : 'info');
/** A cancelled or refused complaint was never completed: it ended when it was last changed. */
const finishedAt = (row: Row) => row.completed_at || row.closed_at || (/cancelled|rejected/i.test(row.status || '') ? row.updated_at : '') || '';
type OpsTab ='overview' | 'centres' | 'technicians' | 'inventory' | 'complaints' | 'spareRequests' | 'history' | 'logins' | 'health' | 'replacements' | 'support';

export default function CustomerOperationsPage({ module = 'combined' }: { module?: 'service' | 'replacement' | 'combined' }) {
  const { firm, companies } = useApp();
  const { user, permissions } = useAuth();
  const opens = (to: string) => pcPathOpen(user?.role, to, permissions);
  const rights = useServiceRights();
  const [stockNo, setStockNo] = useState(0);
  const [tab, setTab] = useState<OpsTab>(module === 'replacement' ? 'replacements' : 'overview');
  const serviceModule = module !== 'replacement'; const replacementModule = module !== 'service';
  const [overview, setOverview] = useState<Row>({}); const [stages, setStages] = useState({ notSent: 0, atCentre: 0, toClose: 0 }); const [centres, setCentres] = useState<Row[]>([]); const [complaints, setComplaints] = useState<Row[]>([]); const [replacements, setReplacements] = useState<Row[]>([]);
  const [bundles, setBundles] = useState<Row[]>([]);
  const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
  const scopes = useMemo(() => {
    if (firm !== '__combined__') return firm ? [firm] : [];
    const first = companies.map((company) => company.key).find((key) => key && key !== '__combined__');
    return first ? [first] : [];
  }, [firm, companies]);
  const load = async () => { if (!scopes.length) { setLoading(false); return; } setLoading(true); try {
    const batches = await Promise.all(scopes.map(async (sourceFirm) => {
      const q = `?firm=${encodeURIComponent(sourceFirm)}`;
      const rq = firm === '__combined__' ? `${q}&allCompanies=1` : q;
      const [o, c, co, r, b] = await Promise.all([api(`/overview${rq}`), api(`/service-centres${q}`), api(`/complaints${q}`), api(`/replacements${rq}`), api(`/replacement-bundles${rq}`)]);
      const own = (rows?: Row[]) => tagOwnFirm(rows || [], companies, firm, sourceFirm);
      return { o, centres: (c.rows || []).map((row: Row) => ({ ...row, sourceFirm })), complaints: own(co.rows), replacements: own(r.rows), bundles: own(b.rows) };
    }));
    const stageSum = (key: string) => batches.reduce((n, batch) => n + Number(batch.o?.stages?.[key] || 0), 0);
    setStages({ notSent: stageSum('notSent'), atCentre: stageSum('atCentre'), toClose: stageSum('toClose') });
    setOverview(batches.reduce((total, batch) => ({ serviceCentres: (total.serviceCentres || 0) + Number(batch.o.serviceCentres || 0), openComplaints: (total.openComplaints || 0) + Number(batch.o.openComplaints || 0), pendingComplaints:(total.pendingComplaints||0)+Number(batch.o.pendingComplaints||0),waitingForSpare:(total.waitingForSpare||0)+Number(batch.o.waitingForSpare||0),late: (total.late || 0) + Number(batch.o.late || 0),completedToday:(total.completedToday||0)+Number(batch.o.completedToday||0),openSpareRequests:(total.openSpareRequests||0)+Number(batch.o.openSpareRequests||0), replacements: (total.replacements || 0) + Number(batch.o.replacements || 0) }), {} as Row));
    setCentres(batches.flatMap((batch) => batch.centres)); setComplaints(batches.flatMap((batch) => batch.complaints)); setReplacements(batches.flatMap((batch) => batch.replacements)); setBundles(batches.flatMap((batch) => batch.bundles)); setError('');
  } catch (e: any) { setError(e.message); } finally { setLoading(false); } };
  useEffect(() => { load(); }, [scopes]); // eslint-disable-line react-hooks/exhaustive-deps
  const anyFirm = scopes[0] || firm;

  const [searchParams, setSearchParams] = useSearchParams();
  const focusComplaintId = searchParams.get('complaint');
  const focusReplacementId = searchParams.get('replacement');
  useEffect(() => {
    if (focusComplaintId && serviceModule) setTab('complaints');
    else if (focusReplacementId && replacementModule) setTab('replacements');
  }, [focusComplaintId, focusReplacementId]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearFocus = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('complaint'); next.delete('replacement');
    setSearchParams(next, { replace: true });
  };
  const matchId = (rows: Row[], id: string | null) => (id ? rows.filter((row) => String(row.id) === String(id)) : rows);
  const focusedComplaints = matchId(complaints, focusComplaintId);
  const focusedReplacements = matchId(replacements, focusReplacementId);
  const complaintMissing = !!focusComplaintId && focusedComplaints.length === 0 && !loading;
  const replacementMissing = !!focusReplacementId && focusedReplacements.length === 0 && !loading;
  const shownComplaints = complaintMissing ? complaints : focusedComplaints;
  const shownReplacements = replacementMissing ? replacements : focusedReplacements;
  const focusNote = (focusComplaintId || focusReplacementId)
    ? (complaintMissing || replacementMissing
      ? 'That case is not in the currently selected firm — showing every case instead. Switch firm in the top bar to find it.'
      : 'Showing the one case you opened.')
    : '';
  const openComplaint = (id: number | string) => { const next = new URLSearchParams(searchParams); next.delete('replacement'); next.set('complaint', String(id)); setSearchParams(next); setTab('complaints'); };
  const [sendPrefill, setSendPrefill] = useState<SendPrefill | null>(null);

  const pace = (rows: Row[]) => {
    const start = fyStartIso(); const t0 = Date.parse(`${start}T00:00:00`); const end = Date.parse(`${Number(start.slice(0, 4)) + 1}-03-31T23:59:59`); const now = Date.now();
    const n = rows.filter((r) => { const t = Date.parse(String(r.created_at || '').replace(' ', 'T')); return Number.isFinite(t) && t >= t0; }).length;
    const done = (now - t0) / 864e5; const left = (end - now) / 864e5;
    return { n, by: done > 0 && left > 0 ? Math.round((n * (done + left)) / done) : n };
  };
  const jobs = useMemo(() => pace(complaints), [complaints]); // eslint-disable-line react-hooks/exhaustive-deps
  const cases = useMemo(() => pace(replacements), [replacements]); // eslint-disable-line react-hooks/exhaustive-deps
  const isFinal = (s: string) => ['Closed', 'Rejected', 'Cancelled'].includes(s);
  const historyRows = useMemo(() => complaints.filter((row) => isFinal(row.status)), [complaints]);
  const history = useMore(historyRows, 50);
  const officeJobs = useMemo(() => complaints.filter((row) => (!isFinal(row.status) && row.returned_note != null) || (Number(row.fee_hold) === 1 && row.status !== 'Cancelled' && row.status !== 'Rejected')), [complaints]);
  const short = (text: any, max = 60) => { const s = String(text || ''); return s.length > max ? `${s.slice(0, max)}…` : s; };
  const v = (x: any) => (loading ? '—' : x ?? 0);
  const title = module === 'service' ? 'Service Centre' : module === 'replacement' ? 'Replacement Operations' : 'Service & Replacements';
  const sub = module === 'service' ? 'Centre-linked service stock, complaint ageing, technicians and product coverage.' : module === 'replacement' ? 'Case, customer, product, how long it has been pending, and where it is kept.' : 'Manage centre-linked service work, spares and customer replacement cases.';
  const openTitle = loading ? undefined : `Open = ${openBreakdown(stages)}`;
  const facts = module === 'service' ? (<>
    <Fact value={v(stages.notSent)} label="not sent to a centre" tone={stages.notSent > 0 ? 'warn' : undefined} />
    <Fact value={v(stages.atCentre)} label="at centres, to do" tone={stages.atCentre > 0 ? 'warn' : undefined} title={`Includes ${overview.waitingForSpare ?? 0} waiting for a spare`} />
    <Fact value={v(stages.toClose)} label="done, waiting to close" />
    <Fact value={v(overview.waitingForSpare)} label="of these, waiting for spare" />
    <Fact value={v(overview.late)} label={lateWords()} tone={overview.late > 0 ? 'bad' : undefined} />
    <Fact value={v(overview.completedToday)} label="completed today" tone="ok" />
    <Fact value={v(overview.openSpareRequests)} label="spare requests" />
    <Fact value={loading ? '—' : jobs.n} label={`jobs since 1 April · about ${jobs.by} by 31 March`} title="At this year's pace per day" />
  </>) : module === 'replacement' ? (<>
    <Fact value={v(overview.replacements)} label={OPEN_REPLACEMENT_WORDS} tone={overview.replacements > 0 ? 'warn' : undefined} />
    <Fact value={loading ? '—' : cases.n} label={`cases since 1 April · about ${cases.by} by 31 March`} title="At this year's pace per day" />
  </>) : (<>
    <Fact value={v(overview.serviceCentres)} label="active centres" />
    <Fact value={v(overview.openComplaints)} label={loading ? 'open complaints' : `open complaints: ${openBreakdown(stages)}`} tone={overview.openComplaints > 0 ? 'warn' : undefined} title={openTitle} />
    <Fact value={v(overview.late)} label={lateWords()} tone={overview.late > 0 ? 'bad' : undefined} />
    <Fact value={v(overview.replacements)} label={OPEN_REPLACEMENT_WORDS} />
    <Fact value={loading ? '—' : jobs.n} label={`jobs since 1 April · about ${jobs.by} by 31 March`} title="At this year's pace per day" />
  </>);
  const tabList: { key: OpsTab; label: string }[] = [
    ...(serviceModule ? ([['overview', 'Overview'], ['complaints', 'Complaints'], ['centres', 'Centres'], ['technicians', 'Technicians & visits'], ['spareRequests', 'Spare Requests'], ['inventory', 'Stock & Ledger'], ['history', 'History'], ...(rights.logins ? [['logins', 'App logins']] : []), ['health', rights.manage ? 'Product health' : 'Warranty follow-up']] as [OpsTab, string][]) : []),
    ...(replacementModule ? ([['replacements', 'Replacement cases'], ['support', 'AI support']] as [OpsTab, string][]) : []),
  ].map(([key, label]) => ({ key, label }));

  return <div className="pb pb-x" style={{ display: 'grid', gap: 16 }}>
    <Hero<OpsTab> title={title} sub={sub} facts={facts} tabs={module === 'replacement' ? undefined : tabList} tab={tab} onTab={setTab} />
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      <Btn small onClick={load} disabled={loading}>Refresh</Btn>
      {loading && <span className="pb-spin" />}
      <span style={{ flex: 1 }} />
      {opens('/service-cost') && <Link className="pb-btn pb-btn-quiet pb-btn-sm" to="/service-cost">Service &amp; replacement cost</Link>}
      {opens('/replacement-ratio') && <Link className="pb-btn pb-btn-quiet pb-btn-sm" to="/replacement-ratio">Replacement ratio</Link>}
    </div>
    {focusNote && (
      <div className="pb-note" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span>{focusNote}</span>
        <Btn small onClick={clearFocus}>Show all cases</Btn>
      </div>
    )}
    {error && <Note tone="bad">{error}</Note>}
    { }
    {module === 'replacement' ? (
      <ReplacementSimplePanel firm={firm} companies={companies} replacements={shownReplacements} bundles={bundles} onChanged={load} />
    ) : <>
      {tab === 'health' && rights.manage && <ProductHealthPanel firm={scopes[0] || ''} />}
      {tab === 'centres' && <ServiceCentresPanel firm={firm} centres={centres} complaints={complaints} onChanged={load} onOpenComplaint={openComplaint} />}
      {tab === 'overview' && rights.manage && officeJobs.length > 0 && <Card title="The office must decide" sub="Jobs a centre sent back, and jobs whose payout is not agreed yet.">
        <div style={{ overflowX: 'auto' }}><table className="pb-table"><tbody>{officeJobs.map((row) => <tr key={row.id}><td><b>{row.legacy_reference || row.reference}</b></td><td>{short(row.customer_name || row.retailer_ledger_name) || '—'}</td><td>{row.returned_note != null ? <><Pill tone="warn">Sent back by the centre</Pill> <span>{short(row.returned_note, 200)}</span></> : <><Pill tone="warn">Payout not agreed</Pill> <span className="dim">{row.service_centre_name}</span></>}</td><td><Btn small onClick={() => openComplaint(row.id)}>Open</Btn></td></tr>)}</tbody></table></div>
      </Card>}
      {tab === 'technicians' && <TechnicianOperationsPanel firm={anyFirm} centres={centres} complaints={complaints} onChanged={load} />}
      {tab === 'overview' && <Card title="Work needing attention" sub="Open complaints ordered by latest activity. Open one to see its full detail and finish it.">
        <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Reference</th><th>Customer</th><th>Centre</th><th>Status</th><th></th></tr></thead>
          <tbody>{complaints.filter((row) => !isFinal(row.status)).slice(0, 12).map((row) => <tr key={row.id}><td><b>{row.legacy_reference || row.reference}</b></td><td>{short(row.customer_name || row.retailer_ledger_name) || '—'}</td><td className={row.service_centre_name ? '' : 'dim'}>{row.service_centre_name || 'Unassigned'}</td><td><Pill tone={statusTone(row.status)}>{row.status}</Pill></td><td><Btn small onClick={() => openComplaint(row.id)}>Open</Btn></td></tr>)}</tbody></table></div>
        {!loading && complaints.every((row) => isFinal(row.status)) && <Foot>No open complaints.</Foot>}
      </Card>}
      {tab === 'inventory' && <div style={{ display: 'grid', gap: 16 }}><ServiceInventoryPanel key={stockNo} firm={anyFirm} centres={centres} prefill={sendPrefill} /><SpareOperationsPanel firm={anyFirm} pageFirm={firm} centres={centres} onOpenComplaint={openComplaint} onSend={(p) => setSendPrefill({ ...p, nonce: Date.now() })} /><ServiceCataloguePanel firm={anyFirm} onChanged={() => setStockNo((n) => n + 1)} /><ServiceCentreLedgerPanel firm={anyFirm} pageFirm={firm} centres={centres} /></div>}
      {tab === 'logins' && <ServiceLoginsPanel centres={centres} />}
      {tab === 'health' && <div style={{ marginTop: 16 }}><WarrantyOutreachPanel firm={anyFirm} /></div>}
      {tab === 'spareRequests' && <SpareRequestsPanel firm={anyFirm} centres={centres} onChanged={load} />}
      {tab === 'complaints' && <ComplaintCasePanel firm={firm} companies={companies} centres={centres} complaints={shownComplaints} onChanged={load} onReplacementCreated={() => setTab('replacements')} openId={complaintMissing ? null : focusComplaintId} />}
      {tab === 'history' && <Card title="Completed and final complaints" sub={`Newest first · ${historyRows.length.toLocaleString('en-IN')} cases. Open one to see its history.`}>
        <div style={{ overflowX: 'auto' }}><table className="pb-table"><thead><tr><th>Reference</th><th>Customer</th><th>Product</th><th>Centre</th><th>Final status</th><th>Finished</th><th></th></tr></thead>
          <tbody>{history.shown.map((row) => <tr key={row.id}><td><b>{row.legacy_reference || row.reference}</b></td><td>{short(row.customer_name || row.retailer_ledger_name) || '—'}</td><td>{short(row.product_name || row.model) || '—'}</td><td>{row.service_centre_name || '—'}</td><td><Pill tone={statusTone(row.status)}>{row.status}</Pill></td><td className="dim">{finishedAt(row) ? new Date(finishedAt(row)).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'}</td><td><Btn small onClick={() => openComplaint(row.id)}>Open</Btn></td></tr>)}</tbody></table>{history.more}</div>
        {!loading && !historyRows.length && <Foot>No completed complaints yet.</Foot>}
      </Card>}
      {tab === 'support' && <AiSupportCallPanel firm={firm} onChanged={load} />}
      {tab === 'replacements' && <ReplacementCasePanel firm={firm} companies={companies} replacements={shownReplacements} parcels={bundles} onChanged={load} />}
    </>}
  </div>;
}
