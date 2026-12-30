import React, { useState } from 'react';
import { indiaDateLabel } from '../../utils/indiaDate';

type Row = Record<string, any>;
type Call = (path: string, init?: RequestInit) => Promise<any>;

export default function ComplaintCleanUp({ firm, call, onChanged }: { firm: string; call: Call; onChanged: () => Promise<void> }) {
  const [look, setLook] = useState<{ count: number; toClose: number } | null>(null);
  const [trash, setTrash] = useState<Row[] | null>(null);
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const post = (path: string, body: Row) => call(path, { method: 'POST', body: JSON.stringify({ firm, ...body }) });
  const typed = word.trim().toUpperCase() === 'DELETE';

  const load = async () => {
    try {
      const [n, t] = await Promise.all([post('/complaints/delete-finished', { dryRun: true }), call(`/complaint-trash?firm=${encodeURIComponent(firm)}`)]);
      setLook({ count: Number(n.count) || 0, toClose: Number(n.toClose) || 0 }); setTrash(t.rows || []);
    } catch (e: any) { setSaid({ ok: false, text: e.message || 'Could not read the finished complaints.' }); }
  };
  const run = async (name: string, work: () => Promise<string>) => {
    setBusy(name); setSaid(null);
    try { const text = await work(); await onChanged(); await load(); setSaid({ ok: true, text }); }
    catch (e: any) { setSaid({ ok: false, text: e.message || 'That did not work.' }); }
    finally { setBusy(''); }
  };
  const many = (n: number) => `${n} complaint${n === 1 ? '' : 's'}`;
  const remove = () => run('delete', async () => { const r = await post('/complaints/delete-finished', { confirm: 'DELETE' }); setWord(''); return `Removed ${many(Number(r.deleted) || 0)} from the lists. They can be put back below.`; });
  const restore = (batch: string) => run(batch, async () => `Put back ${many(Number((await post(`/complaint-trash/${encodeURIComponent(batch)}/restore`, {})).restored) || 0)}.`);

  return <details className="card p-3 text-sm" onToggle={(e) => { if ((e.target as HTMLDetailsElement).open) void load(); }}>
    <summary className="cursor-pointer font-semibold text-[var(--text-2)]">Clean up (Admin)</summary>
    <div className="mt-3 space-y-4">
      {said && <div role="status" className={`rounded-lg border px-3 py-2 ${said.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-[var(--bad-line)] bg-[var(--bad-bg)] text-[var(--bad)]'}`}>{said.text}</div>}
      <div className="rounded-lg border border-[var(--bad-line)] bg-[var(--bad-bg)] p-3">
        <div className="font-medium text-[var(--bad)]">{look ? `Remove the ${look.count === 1 ? 'one finished complaint' : `${look.count} finished complaints`} from the lists` : 'Remove the finished complaints from the lists'}</div>
        <p className="mt-1 text-xs text-[var(--text-3)]">
          Finished means done by the centre, closed, cancelled or rejected, for every company.
          {look && look.toClose > 0 ? ` ${look.toClose} of them ${look.toClose === 1 ? 'is' : 'are'} done by the centre but not closed by the office yet, and will no longer show as "to close".` : ''}
          {' '}Their spares and account entries stay. You can put them back below.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input className="input w-40 text-xs" placeholder="Type DELETE" value={word} onChange={(e) => setWord(e.target.value)} />
          <button type="button" className="btn-outline text-xs text-red-600" disabled={!!busy || !look?.count || !typed} onClick={remove}>{busy === 'delete' ? 'Removing…' : look ? `Delete finished (${look.count})` : 'Delete finished'}</button>
        </div>
      </div>
      <div>
        <div className="font-medium text-[var(--text-2)]">Recently deleted</div>
        {trash === null ? <div className="text-xs text-[var(--text-4)]">Loading…</div> : !trash.length ? <div className="text-xs text-[var(--text-4)]">Nothing to put back.</div> : (
          <ul className="mt-1 space-y-1">{trash.map((t) => (
            <li key={t.batch} className="flex flex-wrap items-center justify-between gap-2 rounded bg-[var(--surface-2)] px-2 py-1.5 text-xs">
              <span>{indiaDateLabel(t.at)} · {many(t.cases)}{t.by ? ` · by ${t.by}` : ''} · <span className="text-[var(--text-4)]">{(t.references || []).join(', ')}{t.cases > (t.references || []).length ? '…' : ''}</span></span>
              <button type="button" className="btn-outline text-xs" disabled={!!busy} onClick={() => restore(t.batch)}>{busy === t.batch ? 'Putting back…' : 'Put back'}</button>
            </li>))}</ul>
        )}
      </div>
    </div>
  </details>;
}
