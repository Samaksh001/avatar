import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { exportCsv } from '../../components/export/csv';
import { exportXlsx } from '../../utils/xlsxExport';
import { downloadLabel } from '../../utils/downloadName';
import { iamRepo } from '../../data/repositories/iamRepo';

const FILE_COLUMNS = [['when', 'Date and time'], ['author', 'Who'], ['action', 'What'], ['source', 'Part of the app'], ['module', 'Module'], ['entity', 'Record'], ['entityId', 'Record number'], ['firm', 'Firm'], ['note', 'Note']]
  .map(([key, header]) => ({ key, header }));
function save(kind: 'csv' | 'xlsx', logs: any[]) {
  const rows = logs.map((r) => ({ ...r, when: r.createdAt ? new Date(r.createdAt).toLocaleString('en-IN') : '', author: r.author || 'System' }));
  const l = downloadLabel({ what: 'Audit logs', ext: kind });
  if (kind === 'csv') exportCsv(l.fileName, FILE_COLUMNS, rows, l.title); else exportXlsx(l.fileName, FILE_COLUMNS, rows, 'Sheet1', l.title);
}

export default function AuditLogsPage() {
  const [filters, setFilters] = useState<Record<string, string>>({});
  const { data: sources } = useAsync(() => iamRepo.unifiedAuditSources(), []);
  const { data, loading, error, reload } = useAsync(() => iamRepo.unifiedAuditLogs(filters), [JSON.stringify(filters)]);
  const set = (k: string, v: string) => setFilters((f) => ({ ...f, [k]: v }));
  const rows = data?.rows || [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Audit Logs</h1>
        <p className="text-sm text-[var(--text-4)]">Unified feed across every module — IAM, Orders, Credit Control, Dispatch & Shortage, Field Force, Schemes, Tasks, Advertisement. Admin-only.</p>
      </div>
      <div className="card flex flex-wrap items-end gap-2 p-3">
        <label className="text-xs">Source
          <select className="input mt-1 block w-40" onChange={(e) => set('source', e.target.value)}>
            <option value="">All modules</option>
            {(sources?.sources || []).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="text-xs">Search<input className="input mt-1 block w-56" placeholder="search everything…" onChange={(e) => set('search', e.target.value)} /></label>
        <button className="btn-outline text-xs" onClick={() => save('csv', rows)}>Export CSV</button>
        <button className="btn-outline text-xs" onClick={() => save('xlsx', rows)}>Excel</button>
      </div>
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="card overflow-hidden p-0">
          <div className="px-3 py-2 text-xs text-[var(--text-4)]">{rows.length.toLocaleString('en-IN')} entries</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                <th className="px-3 py-2">When</th><th className="px-2 py-2">Source</th><th className="px-2 py-2">Author</th><th className="px-2 py-2">Action</th><th className="px-2 py-2">Entity</th><th className="px-2 py-2">Firm</th><th className="px-2 py-2">Note</th>
              </tr></thead>
              <tbody>{rows.slice(0, 500).map((a) => (
                <tr key={`${a.source}-${a.id}`} className="border-b border-[var(--border)] last:border-0">
                  <td className="px-3 py-1.5 text-xs text-[var(--text-3)]">{new Date(a.createdAt).toLocaleString('en-IN')}</td>
                  <td className="px-2 py-1.5 text-xs"><span className="chip border border-[var(--border)] text-[10px] text-[var(--text-3)]">{a.source}</span></td>
                  <td className="px-2 py-1.5 text-xs">{a.author || 'System'}</td>
                  <td className="px-2 py-1.5">{a.action}</td>
                  <td className="px-2 py-1.5 text-xs">{a.entity ? `${a.entity} #${a.entityId}` : (a.entityId ? `#${a.entityId}` : '—')}</td>
                  <td className="px-2 py-1.5 text-xs text-[var(--text-4)]">{a.firm || '—'}</td>
                  <td className="px-2 py-1.5 text-xs text-[var(--text-3)]">{a.note || ''}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
