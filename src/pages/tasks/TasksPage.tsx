import React, { useEffect, useState } from 'react';
import { roleText } from '../../../server/lib/companyProfileCore.mjs';
import { Link } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { taskRepo } from '../../data/repositories/taskRepo';
import { salesTargetsRepo } from '../../data/repositories/salesTargetsRepo';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { pointsRepo, type PointsLedgerEntry } from '../../data/repositories/taskMachineRepo';
import { can } from '../../lib/permissions';
import { PeoplePicker } from '../../components/people/PeoplePicker';
import { taskCompany, taskCompanyChoices } from '../../utils/taskFirm';
import type { TaskRow } from '../../types/task';
import { fmtDate, inr } from '../retailer360/Retailer360Page';

const TABS = ['Overview', 'Tasks', 'Salesman points', 'Audit Log'] as const;
type Tab = typeof TABS[number];

function ymdToInput(ymd: string) { return ymd && ymd.length === 8 ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : ''; }
function inputToYmd(v: string) { return v.replace(/-/g, ''); }

function Kpi({ label, value, tone = 'ink' }: { label: string; value: string | number; tone?: string }) {
  const tones: Record<string, string> = {
    ink: 'text-[var(--text)]', green: 'text-emerald-600 dark:text-emerald-400',
    red: 'text-red-600 dark:text-red-400', amber: 'text-amber-600 dark:text-amber-400',
  };
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
      <div className="text-[11px] uppercase tracking-wide text-[var(--text-4)]">{label}</div>
      <div className={`mt-1 text-xl font-semibold ${tones[tone] || tones.ink}`}>{value}</div>
    </div>
  );
}
function StatusChip({ status }: { status: string }) {
  const tone: Record<string, string> = {
    Completed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    Failed: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    Pending: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    Assigned: 'border border-[var(--border)] text-[var(--text-3)]',
  };
  return <span className={`chip text-[11px] ${tone[status] || 'border border-[var(--border)] text-[var(--text-3)]'}`}>{status}</span>;
}

function OverviewTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => taskRepo.overview(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const c = data.cards;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <Kpi label="Total Assigned" value={c.totalAssigned} />
        <Kpi label="Pending" value={c.pending} tone="amber" />
        <Kpi label="Completed" value={c.completed} tone="green" />
        <Kpi label="Failed" value={c.failed} tone={c.failed > 0 ? 'red' : 'ink'} />
        <Kpi label="Overdue" value={c.overdue} tone={c.overdue > 0 ? 'red' : 'ink'} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card overflow-hidden p-0">
          <div className="px-3 py-2 text-sm font-semibold">Salesman-wise</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
                <th className="px-3 py-2">Salesman</th><th className="px-2 py-2 text-right">Assigned</th><th className="px-2 py-2 text-right">Done</th><th className="px-2 py-2 text-right">Failed</th>
              </tr></thead>
              <tbody>{data.bySalesman.map((r) => (
                <tr key={r.salesman} className="border-b border-[var(--border)] last:border-0">
                  <td className="px-3 py-1.5">{r.salesman}</td><td className="px-2 py-1.5 text-right tabular-nums">{r.assigned}</td>
                  <td className="px-2 py-1.5 text-right text-emerald-600 dark:text-emerald-400">{r.completed}</td>
                  <td className="px-2 py-1.5 text-right text-red-600 dark:text-red-400">{r.failed || '—'}</td>
                </tr>
              ))}</tbody>
            </table>
            {data.bySalesman.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No tasks assigned yet.</div>}
          </div>
        </div>
        <div className="card overflow-hidden p-0">
          <div className="px-3 py-2 text-sm font-semibold">Product-wise</div>
          <div className="space-y-1 p-3 text-xs">{data.productWise.map((p) => (
            <div key={p.product} className="flex justify-between"><span className="text-[var(--text-3)]">{p.product}</span><span className="tabular-nums">{p.completed}/{p.assigned} done</span></div>
          ))}
          {data.productWise.length === 0 && <div className="p-3 text-center text-[var(--text-4)]">No product-scoped tasks.</div>}</div>
        </div>
      </div>
    </div>
  );
}

function CreateTaskForm({ firm, onCreated, onCancel }: { firm: string; onCreated: (r: { title: string; firm: string; who?: string }) => void; onCancel: () => void }) {
  const { data: types } = useAsync(() => taskRepo.types(), []);
  const { data: assignees, error: assigneesError } = useAsync(() => taskRepo.assignees(), []);
  const [form, setForm] = useState<{ title: string; taskType: string; firm: string; assignedToUserId: number;
    targetRetailerLedgerName: string; targetProductName: string; targetBrand: string; frequency: 'Once' | 'Daily' | 'Weekly'; dueDate: string; notes: string; points: string }>({
    title: '', taskType: '', firm: firm === '__combined__' ? '__combined__' : firm, assignedToUserId: 0,
    targetRetailerLedgerName: '', targetProductName: '', targetBrand: '', frequency: 'Once', dueDate: '', notes: '', points: '',
  });
  const person = assignees?.rows.find((a) => a.id === form.assignedToUserId) || null;
  const { companies } = useApp();
  const [company, setCompany] = useState('');
  const choices = taskCompanyChoices(form.firm, person, companies);
  const taskFirm = taskCompany(form.firm, person, choices, company);
  const needsShop = /visit/i.test(form.taskType) || form.taskType === 'Collect payment';
  const byBrand = form.taskType === 'Push a brand';
  const { data: brands } = useAsync(() => (byBrand && taskFirm && taskFirm !== '__combined__' ? salesTargetsRepo.brands(taskFirm) : Promise.resolve(null)), [byBrand, taskFirm]);
  const [retailerSearch, setRetailerSearch] = useState('');
  const [retailerResults, setRetailerResults] = useState<{ ledgerName: string }[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [productResults, setProductResults] = useState<{ name: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!retailerSearch.trim()) { setRetailerResults([]); return; }
    const t = setTimeout(() => { retailerRepo.list({ firm: taskFirm, search: retailerSearch, limit: 10 }).then((r) => setRetailerResults(r.rows)).catch(() => setRetailerResults([])); }, 250);
    return () => clearTimeout(t);
  }, [retailerSearch, taskFirm]);
  useEffect(() => {
    if (!productSearch.trim()) { setProductResults([]); return; }
    let current = true;
    const t = setTimeout(() => { orderManagementRepo.stockItemSearch(taskFirm, productSearch).then((r) => { if (current) setProductResults(r.rows.slice(0, 10)); }).catch(() => { if (current) setProductResults([]); }); }, 250);
    return () => { current = false; clearTimeout(t); };
  }, [productSearch, taskFirm]);

  const submit = async () => {
    setError(null);
    if (!form.title || !form.taskType || !form.dueDate) { setError('Write a title, pick what kind of task, and pick the due date.'); return; }
    if (!taskFirm || taskFirm === '__combined__') { setError('Pick the company this task is for.'); return; }
    if (needsShop && !form.targetRetailerLedgerName) { setError(form.taskType === 'Collect payment' ? 'Pick the shop to collect from.' : 'Pick the shop to visit.'); return; }
    if (byBrand && !form.targetBrand) { setError('Pick the brand to push.'); return; }
    if (inputToYmd(form.dueDate) < today()) { setError('The due date has passed. Pick today or later.'); return; }
    setSaving(true);
    try {
      const r = await taskRepo.create({ ...form, firm: taskFirm, targetProductName: byBrand ? undefined : form.targetProductName, targetBrand: byBrand ? form.targetBrand : undefined, assignedToUserId: form.assignedToUserId || undefined, assignedToName: person?.name, dueDate: inputToYmd(form.dueDate), points: form.points === '' ? undefined : Number(form.points) });
      if (r.ok === false) { setError(r.error || 'Could not give the task.'); return; }
      onCreated({ title: r.title || form.title, firm: r.firm || taskFirm, who: person?.name });
    } catch (e: any) { setError(e.message || 'Could not give the task.'); }
    finally { setSaving(false); }
  };

  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors ${on ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--accent)]'}`;
  const label = 'mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--text-4)]';
  const QUICK = [{ l: 'Today', d: 0 }, { l: 'Tomorrow', d: 1 }, { l: 'In 3 days', d: 3 }, { l: 'This week', d: 6 }];
  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface)] px-6 py-4">
        <h2 className="text-lg font-bold text-[var(--text)]">Give a task</h2>
        <button type="button" onClick={onCancel} className="grid h-9 w-9 place-items-center rounded-full text-xl text-[var(--text-3)] hover:bg-[var(--surface-3)]" aria-label="Close">×</button>
      </div>
      <div className="flex-1 space-y-5 p-6">
        <div>
          <span className={label}>Who</span>
          <PeoplePicker people={assignees?.rows || []} value={form.assignedToUserId || null} allowNone noneLabel="Nobody yet (give it later)"
            onChange={(id) => setForm((f) => ({ ...f, assignedToUserId: id || 0, targetRetailerLedgerName: '', targetProductName: '', targetBrand: '' }))}
            emptyText="Nobody to give tasks to yet." />
          {assigneesError && <span className="mt-1 block text-xs text-[var(--bad)]">Could not load who you can give tasks to: {assigneesError}</span>}
          {person && !choices.length && taskFirm !== form.firm && <span className="mt-1 block rounded-lg bg-[var(--warn-bg)] px-2 py-1.5 text-xs text-[var(--warn)]">{person.name} works in {taskFirm}, so the task goes there, not under {form.firm === '__combined__' ? 'All Firms' : form.firm}.</span>}
        </div>
        {choices.length > 1 && (
          <label className="block"><span className={label}>Company</span>
            <select className="input w-full" value={taskFirm} onChange={(e) => { setCompany(e.target.value); setForm((f) => ({ ...f, targetRetailerLedgerName: '', targetProductName: '', targetBrand: '' })); }}>
              <option value="">Pick the company</option>
              {choices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
          </label>
        )}
        <div>
          <span className={label}>What kind</span>
          <div className="flex flex-wrap gap-1.5">
            {(types?.types || []).map((t) => <button key={t} type="button" className={chip(form.taskType === t)} onClick={() => setForm((f) => ({ ...f, taskType: t, title: f.title || t }))}>{t}{types?.autoTrackable.includes(t) ? ' ⚡' : ''}</button>)}
          </div>
          <span className="mt-1 block text-xs text-[var(--text-4)]">⚡ ticks itself off from the books (a sale, visit, payment…).</span>
        </div>
        <label className="block"><span className={label}>Title</span><input className="input w-full text-base" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} placeholder="Offer the new product to Green Light Traders" /></label>
        <div className="relative">
          <span className={label}>{form.taskType === 'Collect payment' ? 'Shop to collect from' : needsShop ? 'Shop to visit' : 'Retailer (optional)'}</span>
          <input className="input w-full" value={form.targetRetailerLedgerName || retailerSearch} onChange={(e) => { setRetailerSearch(e.target.value); setForm((f) => ({ ...f, targetRetailerLedgerName: '' })); }} placeholder="Search a shop…" />
          {retailerResults.length > 0 && !form.targetRetailerLedgerName && (
            <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--sh-3)]">
              {retailerResults.map((r) => <button key={r.ledgerName} className="block w-full px-4 py-2 text-left text-sm hover:bg-[var(--surface-3)]" onClick={() => { setForm((f) => ({ ...f, targetRetailerLedgerName: r.ledgerName })); setRetailerResults([]); setRetailerSearch(''); }}>{r.ledgerName}</button>)}
            </div>
          )}
        </div>
        {byBrand ? (
          <label className="block"><span className={label}>Brand to push</span>
            <select className="input w-full" value={form.targetBrand} onChange={(e) => setForm((f) => ({ ...f, targetBrand: e.target.value }))}>
              <option value="">{brands ? '— pick —' : !taskFirm || taskFirm === '__combined__' ? 'Pick the company first' : 'Loading brands…'}</option>
              {(brands?.rows || []).map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <span className="mt-1 block text-xs text-[var(--text-4)]">Done by itself once the salesman bills any item of this brand{form.targetRetailerLedgerName ? ' to this retailer' : ''}.</span>
          </label>
        ) : (
          <div className="relative">
            <span className={label}>Product (optional)</span>
            <input className="input w-full" value={form.targetProductName || productSearch} onChange={(e) => { setProductSearch(e.target.value); setForm((f) => ({ ...f, targetProductName: '' })); }} placeholder="Search an item…" />
            {productResults.length > 0 && !form.targetProductName && (
              <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--sh-3)]">
                {[...new Map(productResults.map((r) => [r.name, r])).values()].map((r) => <button key={r.name} className="block w-full px-4 py-2 text-left text-sm hover:bg-[var(--surface-3)]" onClick={() => { setForm((f) => ({ ...f, targetProductName: r.name })); setProductResults([]); setProductSearch(''); }}>{r.name}</button>)}
              </div>
            )}
          </div>
        )}
        <div>
          <span className={label}>Due</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK.map((q) => <button key={q.l} type="button" className={chip(form.dueDate === addDays(q.d))} onClick={() => setForm((f) => ({ ...f, dueDate: addDays(q.d) }))}>{q.l}</button>)}
            <input type="date" className="input w-44" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
          </div>
        </div>
        <div>
          <span className={label}>Points when done</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {['', '10', '30', '50', '100'].map((p) => <button key={p || 'usual'} type="button" className={chip(form.points === p)} onClick={() => setForm((f) => ({ ...f, points: p }))}>{p ? `+${p}` : 'Usual'}</button>)}
            <input type="number" min={0} className="input w-28" value={form.points} onChange={(e) => setForm((f) => ({ ...f, points: e.target.value }))} placeholder="Other" />
          </div>
          <span className="mt-1 block text-xs text-[var(--text-4)]">The salesman sees the points with the task from the start. Usual: 50 to push a product, 30 to collect, 10 for a visit.</span>
        </div>
        <div>
          <span className={label}>Repeat</span>
          <div className="flex gap-1.5">{(['Once', 'Daily', 'Weekly'] as const).map((fr) => <button key={fr} type="button" className={chip(form.frequency === fr)} onClick={() => setForm((f) => ({ ...f, frequency: fr }))}>{fr}</button>)}</div>
        </div>
        <label className="block"><span className={label}>Notes</span><textarea className="input w-full" rows={3} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="What exactly to do, what to say" /></label>
      </div>
      <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-[var(--border)] bg-[var(--surface)] px-6 py-4">
        {error && <div role="alert" className="w-full rounded-lg bg-[var(--bad-bg)] p-2.5 text-sm text-[var(--bad)]">{error}</div>}
        <button className="btn-ghost px-4 py-2 text-sm" onClick={onCancel}>Cancel</button>
        <button className="btn-primary px-5 py-2 text-sm" disabled={saving} onClick={submit}>{saving ? 'Giving…' : person ? `Give to ${person.name}` : 'Create task'}</button>
      </div>
    </div>
  );
}

const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10).replace(/-/g, '');
const addDays = (n: number) => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
const initials = (s: string | null) => String(s || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const COLUMNS: { key: string; title: string; match: (t: TaskRow) => boolean; tone: string }[] = [
  { key: 'todo', title: 'To do', match: (t) => t.status === 'Assigned', tone: 'var(--accent)' },
  { key: 'doing', title: 'In progress', match: (t) => t.status === 'Pending' || t.status === 'In Progress', tone: '#d68a12' },
  { key: 'done', title: 'Done', match: (t) => t.status === 'Completed', tone: 'var(--ok)' },
  { key: 'failed', title: 'Failed', match: (t) => t.status === 'Failed', tone: 'var(--bad)' },
];

function TaskCard({ task, canManage, canReview, onChanged, onSaid }: { task: TaskRow; canManage: boolean; canReview: boolean; onChanged: () => void; onSaid?: (text: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const people = useAsync(() => (editing ? taskRepo.assignees() : Promise.resolve(null)), [editing]);
  const [draft, setDraft] = useState({ who: Number(task.assigned_to_user_id) || 0, title: task.title, dueDate: ymdToInput(task.due_date), points: String(task.points ?? 0), notes: task.notes || '' });
  const [err, setErr] = useState('');
  const [sendBack, setSendBack] = useState<string | null>(null);
  const open = task.status !== 'Completed' && task.status !== 'Failed';
  const late = open && task.due_date && task.due_date < today();
  const waiting = task.status === 'Completed' && task.review_status === 'Waiting';
  const act = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { const r: any = await fn(); if (r && r.ok === false) throw new Error(r.error || 'Could not do that.'); onChanged(); } catch (e: any) { setErr(e.message || 'Could not do that.'); } finally { setBusy(false); } };
  const accept = () => act(async () => { const r = await taskRepo.review(task.id, 'accept'); if (r.ok) onSaid?.(`${task.assigned_to_name || 'He'} gets +${r.pointsAdded ?? task.points ?? 0} points for "${task.title}".`); return r; });
  const back = () => act(async () => { const r = await taskRepo.review(task.id, 'send_back', sendBack || ''); if (r.ok) { setSendBack(null); onSaid?.(`"${task.title}" is back with ${task.assigned_to_name || 'him'}. He sees your note.`); } return r; });
  const save = () => act(async () => { const r = await taskRepo.edit(task.id, { title: draft.title, dueDate: inputToYmd(draft.dueDate), points: Number(draft.points) || 0, notes: draft.notes, ...(draft.who !== (Number(task.assigned_to_user_id) || 0) ? { assignedToUserId: draft.who } : {}) }); if (r.ok === false) throw new Error(r.error || 'Could not save.'); setEditing(false); });
  if (editing) {
    return (
      <div className="space-y-2 rounded-xl border border-[var(--accent)] bg-[var(--surface)] p-3">
        <input className="input w-full text-sm" value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
        {open && (
          <select className="input w-full text-sm" aria-label="Who" value={draft.who} onChange={(e) => setDraft((d) => ({ ...d, who: Number(e.target.value) }))}>
            <option value={0}>Nobody yet (give it later)</option>
            {!!task.assigned_to_user_id && !people.data?.rows.some((p) => p.id === Number(task.assigned_to_user_id)) && <option value={Number(task.assigned_to_user_id)}>{task.assigned_to_name}</option>}
            {(people.data?.rows || []).filter((p) => !p.firms?.length || task.firm === '__combined__' || p.firms.includes(task.firm)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <div className="grid grid-cols-2 gap-2">
          <input type="date" className="input w-full text-sm" value={draft.dueDate} onChange={(e) => setDraft((d) => ({ ...d, dueDate: e.target.value }))} />
          <input type="number" min={0} className="input w-full text-sm" value={draft.points} onChange={(e) => setDraft((d) => ({ ...d, points: e.target.value }))} placeholder="Points" />
        </div>
        <textarea className="input w-full text-sm" rows={2} value={draft.notes} onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))} placeholder="Notes" />
        <div className="flex gap-2"><button disabled={busy} className="btn-primary px-3 py-1 text-xs" onClick={save}>Save</button><button className="btn-ghost px-3 py-1 text-xs" onClick={() => setEditing(false)}>Cancel</button></div>
        {err && <div className="text-xs text-[var(--bad)]">{err}</div>}
      </div>
    );
  }
  return (
    <div className={`group rounded-xl border bg-[var(--surface)] p-3 shadow-[0_1px_0_rgba(0,0,0,0.03)] transition-shadow hover:shadow-[var(--sh-2)] ${late ? 'border-[var(--bad)]' : 'border-[var(--border)]'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold leading-snug text-[var(--text)]">{task.title}</div>
          <div className="mt-0.5 truncate text-xs text-[var(--text-4)]">{task.task_type}</div>
        </div>
        {!!task.points && <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-bold text-[var(--accent-text)]">+{task.points}</span>}
      </div>
      {(task.target_retailer_ledger_name || task.target_product_name) && <div className="mt-2 break-words rounded-lg bg-[var(--surface-2)] px-2 py-1 text-xs text-[var(--text-2)]">{task.target_retailer_ledger_name || task.target_product_name}</div>}
      {task.notes && <div className="mt-1.5 line-clamp-2 text-xs text-[var(--text-4)]">Note: {task.notes}</div>}
      {task.progress_note && <div className="mt-1.5 whitespace-pre-line text-xs text-[var(--text-3)]">{task.progress_note}</div>}
      {open && task.review_status === 'Sent back' && task.review_note && <div className="mt-1.5 rounded-lg bg-[var(--warn-bg)] px-2 py-1 text-xs text-[var(--warn)]">Sent back{task.reviewed_by ? ` by ${task.reviewed_by}` : ''}: {task.review_note}</div>}
      {waiting && (
        <div className="mt-2 space-y-1.5 rounded-lg border border-[var(--warn-line)] bg-[var(--warn-bg)] p-2 text-xs text-[var(--warn)]">
          <div className="normal-nums">Marked done by {task.assigned_to_name || 'him'}. The {task.points || 0} points wait for a check.</div>
          {canReview && sendBack === null && (
            <div className="flex flex-wrap gap-1.5">
              <button disabled={busy} className="btn-primary px-2.5 py-1 text-xs" onClick={() => void accept()}>Accept · +{task.points || 0}</button>
              <button disabled={busy} className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setSendBack('')}>Send back</button>
            </div>
          )}
          {canReview && sendBack !== null && (
            <div className="space-y-1.5">
              <input className="input w-full text-xs" autoFocus value={sendBack} onChange={(e) => setSendBack(e.target.value)} placeholder="What is still missing? He sees this." />
              <div className="flex gap-1.5"><button disabled={busy || !sendBack.trim()} className="btn-primary px-2.5 py-1 text-xs" onClick={() => void back()}>Send back</button><button className="btn-ghost px-2.5 py-1 text-xs" onClick={() => setSendBack(null)}>Cancel</button></div>
            </div>
          )}
        </div>
      )}
      {task.status === 'Completed' && task.review_status === 'Accepted' && task.reviewed_by && <div className="mt-1.5 text-xs text-[var(--ok)]">Checked by {task.reviewed_by}</div>}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--surface-3)] text-[10px] font-bold text-[var(--text-2)]">{initials(task.assigned_to_name)}</span>
          <span className="break-words text-xs text-[var(--text-2)]">{task.assigned_to_name || 'Unassigned'}</span>
        </div>
        <span className={`shrink-0 text-xs font-semibold ${late ? 'text-[var(--bad)]' : 'text-[var(--text-3)]'}`}>{late ? 'Overdue · ' : ''}{fmtDate(task.due_date)}</span>
      </div>
      {canManage && (
        <div className="mt-2.5 flex flex-wrap gap-1 border-t border-[var(--border)] pt-2 opacity-70 transition-opacity group-hover:opacity-100">
          {open && <button disabled={busy} className="rounded-md px-2 py-1 text-xs font-semibold text-[var(--ok)] hover:bg-[var(--ok-bg)]" onClick={() => act(() => taskRepo.setStatus(task.id, 'Completed'))}>✓ Done</button>}
          {open && <button disabled={busy} className="rounded-md px-2 py-1 text-xs font-semibold text-[var(--text-3)] hover:bg-[var(--surface-3)]" onClick={() => act(() => taskRepo.setStatus(task.id, 'Failed'))}>Failed</button>}
          <button disabled={busy} className="rounded-md px-2 py-1 text-xs font-semibold text-[var(--text-3)] hover:bg-[var(--surface-3)]" onClick={() => setEditing(true)}>Edit</button>
          <button disabled={busy} className="ml-auto rounded-md px-2 py-1 text-xs font-semibold text-[var(--bad)] hover:bg-[var(--bad-bg)]" onClick={() => { if (confirm(`Delete "${task.title}"? The audit log keeps a record.`)) void act(() => taskRepo.remove(task.id)); }}>Delete</button>
        </div>
      )}
      {err && <div className="mt-1 text-xs text-[var(--bad)]">{err}</div>}
    </div>
  );
}

function TasksTab({ firm }: { firm: string }) {
  const { permissions, user } = useAuth();
  const { data, loading, error, reload } = useAsync(() => taskRepo.list({ firm }), [firm]);
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState('');
  const [who, setWho] = useState('');
  const [said, setSaid] = useState('');
  const canCreate = can(permissions, 'createTasks');
  const canReview = canCreate || user?.role === 'Senior Salesman';
  const waitingCount = (data?.rows || []).filter((t) => t.status === 'Completed' && t.review_status === 'Waiting').length;
  const rows = (data?.rows || []).filter((t) => (!who || (t.assigned_to_name || 'Unassigned') === who) && (!q || `${t.title} ${t.task_type} ${t.target_retailer_ledger_name || ''} ${t.target_product_name || ''}`.toLowerCase().includes(q.toLowerCase())));
  const people = [...new Set((data?.rows || []).map((t) => t.assigned_to_name || 'Unassigned'))].sort();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input min-w-[240px] flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a task, retailer or product" />
        <select className="input w-48" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Salesman"><option value="">Everyone</option>{people.map((p) => <option key={p} value={p}>{p}</option>)}</select>
        {canCreate && <button className="btn-primary px-4 py-2 text-sm" onClick={() => setCreating(true)}>+ New task</button>}
      </div>
      {!canCreate && user?.role === 'Senior Salesman' && <div className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-3)]">Only the owner gives tasks here (his rule). You can give your salesmen sales targets in <Link to="/task-machine" className="font-semibold text-[var(--accent-text)]">Task Machine</Link>, and check the tasks they mark done.</div>}
      {said && <div role="status" className="flex items-start justify-between gap-2 rounded-lg bg-[var(--ok-bg)] px-3 py-2 text-sm text-[var(--ok)]"><span>{said}</span><button className="text-xs font-semibold" onClick={() => setSaid('')}>OK</button></div>}
      {canReview && waitingCount > 0 && <div className="rounded-lg bg-[var(--warn-bg)] px-3 py-2 text-sm text-[var(--warn)]">{waitingCount} task{waitingCount === 1 ? '' : 's'} marked done by the salesman wait{waitingCount === 1 ? 's' : ''} for your check (Done column). The points count once you accept.</div>}
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((c) => {
            const list = rows.filter(c.match).sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
            const pts = list.reduce((n, t) => n + (t.points || 0), 0);
            return (
              <section key={c.key} className="flex min-h-[200px] flex-col rounded-2xl bg-[var(--surface-2)] p-3">
                <div className="mb-3 flex items-center justify-between px-1">
                  <div className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c.tone }} /><span className="text-sm font-bold text-[var(--text)]">{c.title}</span><span className="text-xs text-[var(--text-4)]">{list.length}</span></div>
                  {pts > 0 && <span className="text-xs text-[var(--text-4)]">{pts} pts</span>}
                </div>
                <div className="space-y-2.5">
                  {list.map((t) => <TaskCard key={t.id} task={t} canManage={canCreate} canReview={canReview} onChanged={reload} onSaid={setSaid} />)}
                  {!list.length && <div className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--text-4)]">{c.key === 'todo' && canCreate ? <button className="font-semibold text-[var(--accent-text)]" onClick={() => setCreating(true)}>+ Give a task</button> : 'Nothing here'}</div>}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {creating && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="New task">
          <div className="absolute inset-0 bg-black/30" onClick={() => setCreating(false)} />
          <aside className="relative h-full w-full max-w-[520px] overflow-y-auto bg-[var(--bg)] shadow-[var(--sh-4)]">
            <CreateTaskForm firm={firm} onCreated={(r) => {
              setCreating(false); reload();
              const where = r.firm !== firm && firm !== '__combined__' ? ` It is under ${r.firm}: choose that company at the top to see it here.` : '';
              setSaid(`Task given${r.who ? ` to ${r.who}` : ''}: ${r.title}.${where}`);
            }} onCancel={() => setCreating(false)} />
          </aside>
        </div>
      )}
    </div>
  );
}

function PointsTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => pointsRepo.balances(), []);
  const [userId, setUserId] = useState<number | null>(null);
  const ledger = useAsync(() => (userId ? pointsRepo.ledger({ userId }) : Promise.resolve({ rows: [] as PointsLedgerEntry[] })), [userId]);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const person = data?.rows.find((r) => r.userId === userId) || null;
  const change = async (sign: 1 | -1) => {
    if (!userId) return;
    const n = Math.round(Number(amount) || 0);
    if (!n || n < 0) { setMsg('Write how many points.'); return; }
    setBusy(true); setMsg('');
    try {
      const r = await pointsRepo.adjust(userId, sign * n, reason, firm);
      if (r.ok === false) setMsg(r.error || 'Could not change the points.');
      else { setAmount(''); setReason(''); reload(); ledger.reload(); }
    } catch (e: any) { setMsg(e.message || 'Could not change the points.'); } finally { setBusy(false); }
  };
  const undo = async (entry: PointsLedgerEntry) => {
    if (!confirm(`Undo ${entry.points_impact > 0 ? '+' : ''}${entry.points_impact} points (${entry.reason || entry.event_type})?`)) return;
    setBusy(true); setMsg('');
    try { const r = await pointsRepo.undo(entry.id); if (r.ok === false) setMsg(r.error || 'Could not undo.'); reload(); ledger.reload(); }
    catch (e: any) { setMsg(e.message || 'Could not undo.'); } finally { setBusy(false); }
  };
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
      <div className="card overflow-hidden p-0">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">Salesman</th><th className="px-2 py-2 text-right">Points now</th><th className="px-2 py-2 text-right">Earned in all</th>
          </tr></thead>
          <tbody>{(data?.rows || []).map((r) => (
            <tr key={r.userId} onClick={() => { setUserId(r.userId); setMsg(''); }} className={`cursor-pointer border-b border-[var(--border)] last:border-0 hover:bg-[var(--surface-2)] ${userId === r.userId ? 'bg-[var(--accent-soft)]' : ''}`}>
              <td className="px-3 py-1.5">{r.name}<div className="text-[11px] text-[var(--text-4)]">{roleText(r.role)}</div></td>
              <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{r.balance.toLocaleString('en-IN')}</td>
              <td className="px-2 py-1.5 text-right text-xs tabular-nums text-[var(--text-3)]">{r.earned.toLocaleString('en-IN')}</td>
            </tr>
          ))}</tbody>
        </table>
        {!data?.rows.length && <div className="p-4 text-sm text-[var(--text-4)]">No salesmen yet.</div>}
      </div>
      <div className="card space-y-3 p-4">
        {!person ? <p className="text-sm text-[var(--text-4)]">Pick a salesman to change his points or see where they came from.</p> : <>
          <div className="text-sm font-semibold">{person.name} · {person.balance.toLocaleString('en-IN')} points</div>
          <div className="grid gap-2 md:grid-cols-[120px_1fr_auto_auto]">
            <input type="number" min={1} className="input" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Points" />
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why (he sees this)" />
            <button disabled={busy} className="btn-primary text-xs" onClick={() => change(1)}>Add</button>
            <button disabled={busy} className="btn-outline text-xs" onClick={() => change(-1)}>Take away</button>
          </div>
          {msg && <div className="text-xs" style={{ color: 'var(--bad)' }}>{msg}</div>}
          <div className="max-h-[420px] overflow-y-auto">
            <table className="w-full text-sm">
              <tbody>{(ledger.data?.rows || []).map((e) => (
                <tr key={e.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="px-2 py-1.5 text-xs text-[var(--text-4)]">{new Date(e.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</td>
                  <td className="px-2 py-1.5 text-xs">{e.reason || e.event_type}{e.author && e.author !== 'system' ? <span className="text-[var(--text-4)]"> · {e.author}</span> : null}</td>
                  <td className={`px-2 py-1.5 text-right text-xs font-semibold tabular-nums ${e.points_impact < 0 ? 'text-[var(--bad)]' : 'text-[var(--ok)]'}`}>{e.points_impact > 0 ? '+' : ''}{e.points_impact}</td>
                  <td className="px-2 py-1.5 text-right">{e.event_type !== 'redemption_reversed' && !String(e.source_id).endsWith(':reversed') && <button disabled={busy} className="btn-ghost px-2 py-0.5 text-[11px]" onClick={() => undo(e)}>Undo</button>}</td>
                </tr>
              ))}</tbody>
            </table>
            {ledger.data && !ledger.data.rows.length && <p className="p-2 text-xs text-[var(--text-4)]">No points yet.</p>}
          </div>
        </>}
      </div>
    </div>
  );
}

function AuditLogTab() {
  const { data, loading, error, reload } = useAsync(() => taskRepo.auditLog(200), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div className="card overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">When</th><th className="px-2 py-2">Action</th><th className="px-2 py-2">Firm</th><th className="px-2 py-2">Author</th>
          </tr></thead>
          <tbody>{(data?.rows || []).map((r: any) => (
            <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
              <td className="px-3 py-1.5 text-xs">{new Date(r.created_at).toLocaleString('en-IN')}</td>
              <td className="px-2 py-1.5">{r.action}</td><td className="px-2 py-1.5 text-xs">{r.firm || '—'}</td><td className="px-2 py-1.5 text-xs">{r.author}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

export default function TasksPage() {
  const { firm } = useApp();
  const { permissions } = useAuth();
  const [tab, setTab] = useState<Tab>('Tasks');
  const visibleTabs = TABS.filter((t) => (t !== 'Audit Log' || can(permissions, 'viewAuditLogs')) && (t !== 'Salesman points' || can(permissions, 'manageProductTasks')));
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--f-display)] text-2xl font-bold">Tasks</h1>
        <p className="text-sm text-[var(--text-4)]">Give salesmen work with points. Most tasks tick themselves off from the books; the rest are marked by hand.</p>
        <Link to="/task-machine" className="mt-1 inline-block text-xs text-[var(--accent-text)] hover:underline">Leaderboard and gifts (Task Machine) →</Link>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-[var(--border)]">
        {visibleTabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>{t}</button>
        ))}
      </div>
      {tab === 'Overview' && <OverviewTab firm={firm} />}
      {tab === 'Tasks' && <TasksTab firm={firm} />}
      {tab === 'Salesman points' && <PointsTab firm={firm} />}
      {tab === 'Audit Log' && <AuditLogTab />}
    </div>
  );
}
