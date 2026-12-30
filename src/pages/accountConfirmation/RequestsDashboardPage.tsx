import { csvCell } from '../../utils/csvCell';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { exportXlsx } from '../../utils/xlsxExport';
import { asOnLabel, downloadLabel, firmLabel } from '../../utils/downloadName';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import type { ConfirmationRequest, RequestDetail, ChainVerification } from '../../types/accountConfirmation';


const STATUS_OPTIONS = ['All', 'Draft', 'Sent', 'Confirmed', 'Disputed', 'Reconciled', 'Expired'] as const;

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
}

export default function RequestsDashboardPage() {
  const { companies, firm: appFirm } = useApp();
  const navigate = useNavigate();
  const [firm, setFirm] = useState(appFirm && appFirm !== '__combined__' ? appFirm : (companies[0]?.key || ''));
  const [rows, setRows] = useState<ConfirmationRequest[]>([]);
  const [salesmen, setSalesmen] = useState<{ id: number; name: string; role: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<typeof STATUS_OPTIONS[number]>('All');
  const [salesmanId, setSalesmanId] = useState<string>('All');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [overdueDays, setOverdueDays] = useState(7);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actingOn, setActingOn] = useState<number | null>(null);
  const [detailFor, setDetailFor] = useState<ConfirmationRequest | null>(null);

  const load = () => {
    if (!firm) return;
    setLoading(true);
    Promise.all([
      accountConfirmationRepo.latestPerRetailer(firm),
      accountConfirmationRepo.salesmen(firm),
    ]).then(([r, s]) => { setRows(r.rows || []); setSalesmen(s.rows || []); }).finally(() => setLoading(false));
  };
  useEffect(load, [firm]); // eslint-disable-line

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (status !== 'All' && r.status !== status) return false;
      if (salesmanId !== 'All') {
        if (salesmanId === 'Unassigned') { if (r.salesmanUserId != null) return false; }
        else if (String(r.salesmanUserId ?? '') !== salesmanId) return false;
      }
      if (search && !r.retailer_ledger_name.toLowerCase().includes(search.toLowerCase())) return false;
      if (dateFrom && r.created_at < dateFrom) return false;
      if (dateTo && r.created_at > dateTo + 'T23:59:59') return false;
      if (overdueOnly) {
        const openUnresolved = ['Draft', 'Sent'].includes(r.status);
        const age = daysSince(r.sent_at || r.created_at);
        if (!openUnresolved || age == null || age < overdueDays) return false;
      }
      return true;
    });
  }, [rows, status, salesmanId, search, dateFrom, dateTo, overdueOnly, overdueDays]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { All: rows.length };
    for (const r of rows) c[r.status] = (c[r.status] || 0) + 1;
    return c;
  }, [rows]);

  const sendOrReissue = (r: ConfirmationRequest) => {
    setActingOn(r.id); setActionMsg(null);
    const action = r.status === 'Draft' || r.status === 'Expired'
      ? accountConfirmationRepo.invite(r.snapshot_id)
      : accountConfirmationRepo.reissueRequest(r.id);
    action
      .then((res: any) => {
        if (!res.ok) { setActionMsg(`Failed for ${r.retailer_ledger_name}: ${res.error}`); return; }
        if (res.link) {
          navigator.clipboard?.writeText(res.link).catch(() => {});
          setActionMsg(`Link copied to clipboard for ${r.retailer_ledger_name} (expires ${res.expiresAt ? new Date(res.expiresAt).toLocaleString() : 'soon'}).`);
        } else {
          setActionMsg(`Invitation created for ${r.retailer_ledger_name}, but no public web address is configured (Settings → Public web address) — no shareable link could be generated.`);
        }
        load();
      })
      .catch((e) => setActionMsg(`Failed for ${r.retailer_ledger_name}: ${String(e.message || e)}`))
      .finally(() => setActingOn(null));
  };

  const expireNow = (r: ConfirmationRequest) => {
    if (!window.confirm(`Mark ${r.retailer_ledger_name}'s open request as Expired? This cannot be undone from here.`)) return;
    setActingOn(r.id); setActionMsg(null);
    accountConfirmationRepo.expireRequest(r.id)
      .then((res) => { if (!res.ok) { setActionMsg(`Failed to expire for ${r.retailer_ledger_name}: ${res.error}`); return; } setActionMsg(`${r.retailer_ledger_name}'s request marked Expired.`); load(); })
      .catch((e) => setActionMsg(`Failed for ${r.retailer_ledger_name}: ${String(e.message || e)}`))
      .finally(() => setActingOn(null));
  };

  const exportCsv = () => {
    const cols: [string, (r: ConfirmationRequest) => any][] = [
      ['Retailer', (r) => r.retailer_ledger_name], ['Firm', (r) => r.firm], ['Salesman', (r) => r.salesmanName || 'Unassigned'], ['Status', (r) => r.status],
      ['Created', (r) => r.created_at], ['Sent', (r) => r.sent_at], ['Viewed', (r) => r.viewed_at],
      ['Resolved', (r) => r.resolved_at], ['Reminders sent', (r) => r.reminder_count], ['Channel', (r) => r.channel],
    ];
    const header = cols.map(([h]) => csvCell(h)).join(',');
    const body = filtered.map((r) => cols.map(([, f]) => csvCell(f(r))).join(',')).join('\n');
    const l = statusLabel('csv');
    const blob = new Blob([String.fromCharCode(0xfeff) + csvCell(l.title) + '\n' + header + '\n' + body], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = l.fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportExcel = () => {
    const cols = [['Retailer', 'retailer_ledger_name'], ['Firm', 'firm'], ['Salesman', 'salesmanName'], ['Status', 'status'], ['Created', 'created_at'], ['Sent', 'sent_at'], ['Viewed', 'viewed_at'], ['Resolved', 'resolved_at'], ['Reminders sent', 'reminder_count'], ['Channel', 'channel']];
    const l = statusLabel('xlsx');
    exportXlsx(l.fileName, cols.map(([header, key]) => ({ key, header })),
      filtered.map((r: any) => ({ ...r, salesmanName: r.salesmanName || 'Unassigned' })), 'Sheet1', l.title);
  };
  function statusLabel(ext: 'csv' | 'xlsx') { return downloadLabel({ firm: firmLabel(firm, companies), what: 'Account confirmation status', period: asOnLabel(), ext }); }

  return (
    <div className="space-y-4 p-4">
      <div>
        <h1 className="text-lg font-semibold">Account Confirmation — Status Dashboard</h1>
        <p className="text-sm text-[var(--text-3)]">Every retailer's latest confirmation request for the selected firm, with Send/Resend and export.</p>
      </div>

      <div className="flex flex-wrap items-end gap-2 text-xs">
        <label className="flex flex-col gap-1"><span className="text-[var(--text-3)]">Firm</span>
          <select className="input py-1 text-xs" value={firm} onChange={(e) => setFirm(e.target.value)}>
            {companies.map((c) => <option key={c.key} value={c.key}>{c.key}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1"><span className="text-[var(--text-3)]">Status</span>
          <select className="input py-1 text-xs" value={status} onChange={(e) => setStatus(e.target.value as any)}>
            {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s} ({counts[s] || 0})</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1"><span className="text-[var(--text-3)]">Salesman</span>
          <select className="input py-1 text-xs" value={salesmanId} onChange={(e) => setSalesmanId(e.target.value)}>
            <option value="All">All</option>
            <option value="Unassigned">Unassigned</option>
            {salesmen.map((s) => <option key={s.id} value={String(s.id)}>{s.name}{s.role === 'Senior Salesman' ? ' (Senior)' : ''}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1"><span className="text-[var(--text-3)]">Retailer search</span><input className="input py-1 text-xs" value={search} onChange={(e) => setSearch(e.target.value)} /></label>
        <label className="flex flex-col gap-1"><span className="text-[var(--text-3)]">From</span><input type="date" className="input py-1 text-xs" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} /></label>
        <label className="flex flex-col gap-1"><span className="text-[var(--text-3)]">To</span><input type="date" className="input py-1 text-xs" value={dateTo} onChange={(e) => setDateTo(e.target.value)} /></label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
          <span className="text-[var(--text-3)]">Overdue (open &gt;</span>
          <input type="number" className="input w-14 py-1 text-xs" value={overdueDays} onChange={(e) => setOverdueDays(Number(e.target.value))} min={1} />
          <span className="text-[var(--text-3)]">days)</span>
        </label>
        <button className="btn-outline px-2 py-1 text-xs" onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
        <button className="btn-outline px-2 py-1 text-xs" onClick={exportCsv} disabled={!filtered.length}>Export CSV</button>
        <button className="btn-outline px-2 py-1 text-xs" onClick={exportExcel} disabled={!filtered.length}>Excel</button>
      </div>

      {actionMsg && <p className="rounded-lg border border-[var(--border)] p-2 text-xs text-[var(--text-2)]">{actionMsg}</p>}

      <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
        <table className="w-full text-left text-xs">
          <thead className="bg-[var(--surface-2)]"><tr>
            <th className="p-2">Retailer</th><th className="p-2">Salesman</th><th className="p-2">Status</th><th className="p-2">Sent</th><th className="p-2">Viewed</th>
            <th className="p-2">Resolved</th><th className="p-2">Reminders</th><th className="p-2">Age (days)</th><th className="p-2">Actions</th>
          </tr></thead>
          <tbody>
            {filtered.map((r) => {
              const openState = ['Draft', 'Sent', 'Viewed'].includes(r.status);
              return (
              <tr key={r.id} className="border-t border-[var(--border)]">
                <td className="p-2 font-medium">{r.retailer_ledger_name}</td>
                <td className="p-2 text-[var(--text-3)]">{r.salesmanName || <span className="italic text-[var(--text-4)]">Unassigned</span>}</td>
                <td className="p-2">
                  <span className={
                    r.status === 'Confirmed' || r.status === 'Reconciled' ? 'text-emerald-600 dark:text-emerald-400' :
                    r.status === 'Disputed' ? 'text-red-600 dark:text-red-400' :
                    r.status === 'Expired' ? 'text-[var(--text-4)]' : 'text-blue-600 dark:text-blue-400'
                  }>{r.status}</span>
                </td>
                <td className="p-2">{r.sent_at ? new Date(r.sent_at).toLocaleDateString() : '—'}</td>
                <td className="p-2">{r.viewed_at ? new Date(r.viewed_at).toLocaleDateString() : '—'}</td>
                <td className="p-2">{r.resolved_at ? new Date(r.resolved_at).toLocaleDateString() : '—'}</td>
                <td className="p-2">{r.reminder_count}</td>
                <td className="p-2">{daysSince(r.sent_at || r.created_at) ?? '—'}</td>
                <td className="p-2">
                  <div className="flex flex-wrap gap-1">
                    {(r.status === 'Draft' || r.status === 'Expired' || r.status === 'Sent' || r.status === 'Viewed') && (
                      <button className="btn-ghost px-1.5 py-0.5 text-[11px]" disabled={actingOn === r.id} onClick={() => sendOrReissue(r)}>
                        {actingOn === r.id ? '…' : r.status === 'Draft' || r.status === 'Expired' ? 'Send' : 'Resend / reissue'}
                      </button>
                    )}
                    <button className="btn-ghost px-1.5 py-0.5 text-[11px]" onClick={() => navigate(`/retailer-360?id=${encodeURIComponent(r.retailer_id)}&tab=${encodeURIComponent('Account Statement')}`)}>Open</button>
                    <button className="btn-ghost px-1.5 py-0.5 text-[11px]" onClick={() => setDetailFor(r)}>Details</button>
                    {(r.status === 'Disputed' || r.status === 'Reconciled') && <button className="btn-ghost px-1.5 py-0.5 text-[11px]" onClick={() => navigate('/account-confirmation-queue')}>View dispute</button>}
                    {openState && <button className="btn-ghost px-1.5 py-0.5 text-[11px] text-red-500" disabled={actingOn === r.id} onClick={() => expireNow(r)}>Expire</button>}
                  </div>
                </td>
              </tr>
            );})}
            {!filtered.length && !loading && <tr><td colSpan={9} className="p-4 text-center text-[var(--text-4)]">No requests match this filter.</td></tr>}
          </tbody>
        </table>
      </div>

      {detailFor && <RequestDetailPanel request={detailFor} onClose={() => setDetailFor(null)} onResolved={load} />}
    </div>
  );
}

function RequestDetailPanel({ request, onClose, onResolved }: { request: ConfirmationRequest; onClose: () => void; onResolved: () => void }) {
  const [detail, setDetail] = useState<RequestDetail | null>(null);
  const [chain, setChain] = useState<ChainVerification | null>(null);
  const [loading, setLoading] = useState(true);
  const [resolveNote, setResolveNote] = useState('');
  const [resolving, setResolving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      accountConfirmationRepo.requestDetail(request.id),
      accountConfirmationRepo.verifyChain(request.id),
    ]).then(([d, c]) => { setDetail(d); setChain(c); }).finally(() => setLoading(false));
  }, [request.id]);

  const openDispute = detail?.disputes?.find((d) => d.status === 'Open');
  const attachments = (detail?.disputes || []).flatMap((d) => d.attachments || []);

  const resolve = (decision: 'accepted' | 'rejected' | 'partially_accepted') => {
    if (!openDispute) return;
    if (!resolveNote.trim()) { setMsg('A resolution note is required.'); return; }
    setResolving(true); setMsg(null);
    accountConfirmationRepo.resolveDispute(openDispute.id, decision, resolveNote.trim())
      .then((res) => {
        if (!res.ok) { setMsg(res.error || 'Failed to resolve.'); return; }
        setMsg(`Dispute ${decision.replace('_', ' ')}.`);
        onResolved();
      })
      .catch((e) => setMsg(String(e.message || e)))
      .finally(() => setResolving(false));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-lg bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold">{request.retailer_ledger_name} — Request Detail</h3>
          <button className="btn-ghost px-2 py-0.5 text-xs" onClick={onClose}>Close</button>
        </div>
        {loading && <p className="text-xs text-[var(--text-4)]">Loading…</p>}
        {!loading && (
          <div className="space-y-4 text-xs">
            <section>
              <h4 className="mb-1 font-semibold text-[var(--text-2)]">Audit Trail</h4>
              {chain ? (
                <>
                  <p className={chain.chainIntact ? 'text-emerald-600' : 'text-amber-600'}>
                    {chain.chainIntact ? 'Chain intact for this request.' : 'This request\'s events are individually valid, but the overall ledger has a historical integrity gap elsewhere (does not affect this request\'s own events).'}
                  </p>
                  <table className="mt-1 w-full text-left">
                    <thead><tr className="text-[var(--text-3)]"><th className="py-0.5 pr-2">When</th><th className="py-0.5 pr-2">Actor</th><th className="py-0.5 pr-2">Action</th><th className="py-0.5">OK</th></tr></thead>
                    <tbody>
                      {chain.events.filter((e) => e.requestId === String(request.id)).map((e) => (
                        <tr key={e.id} className="border-t border-[var(--border)]">
                          <td className="py-0.5 pr-2 whitespace-nowrap">{new Date(e.createdAt).toLocaleString()}</td>
                          <td className="py-0.5 pr-2">{e.actorType}</td>
                          <td className="py-0.5 pr-2">{e.action}</td>
                          <td className="py-0.5">{e.ok ? '✓' : '✗'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              ) : <p className="text-[var(--text-4)]">No audit data.</p>}
            </section>

            {attachments.length > 0 && (
              <section>
                <h4 className="mb-1 font-semibold text-[var(--text-2)]">Attachments</h4>
                <ul className="space-y-1">
                  {attachments.map((a) => (
                    <li key={a.id} className="flex items-center justify-between">
                      <span>{a.original_file_name || `Attachment #${a.id}`} <span className="text-[var(--text-4)]">({a.mime_type}, {a.size_bytes ? Math.round(a.size_bytes / 1024) + 'KB' : '?'})</span></span>
                      <button className="btn-ghost px-1.5 py-0.5 text-[11px]" onClick={() => accountConfirmationRepo.downloadAttachment(a.id, a.original_file_name || `attachment-${a.id}`)}>Download</button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {openDispute && (
              <section>
                <h4 className="mb-1 font-semibold text-[var(--text-2)]">Resolve Dispute</h4>
                <textarea className="input w-full text-xs" rows={2} placeholder="Resolution note (required for the audit trail)" value={resolveNote} onChange={(e) => setResolveNote(e.target.value)} />
                <div className="mt-1 flex gap-2">
                  <button className="btn-outline px-2 py-1 text-xs" disabled={resolving} onClick={() => resolve('accepted')}>Accept</button>
                  <button className="btn-outline px-2 py-1 text-xs" disabled={resolving} onClick={() => resolve('rejected')}>Reject</button>
                  <button className="btn-outline px-2 py-1 text-xs" disabled={resolving} onClick={() => resolve('partially_accepted')}>Partially accept</button>
                </div>
              </section>
            )}
            {msg && <p className="text-[var(--text-2)]">{msg}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
