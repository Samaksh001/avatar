import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PeoplePicker } from '../../components/people/PeoplePicker';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import { indiaIsoDate, indiaYmd } from '../../utils/indiaDate';
import { taskCompany, taskCompanyChoices } from '../../utils/taskFirm';
import { retailerIdFor } from '../retailerId';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { taskRepo } from '../../data/repositories/taskRepo';
import { salesTargetsRepo } from '../../data/repositories/salesTargetsRepo';
import { can } from '../../lib/permissions';
import type { CreateTaskPayload, TaskRow } from '../../types/task';
import { dropRefused, submitWrite, useOutbox } from '../offline/outbox';
import {
  BigButton, BottomSheet, EmptyState, Field, FilterChips,
  InlineError, ListRow, MCard, MInput, MTextarea, Notice, Pill, Skeleton, Tone,
} from '../ui';
import { ymdToDisplay, isoToTimeAgo } from '../../utils/format';
import { useRegisterRefresh } from '../usePullToRefresh';
import { hapticConfirm } from '../haptics';
import { readPack, writePack } from '../offline/db';

const isVisitTask = (type: string | null | undefined) => /visit/i.test(String(type || ''));

type Filter = 'Pending' | 'Completed' | 'Failed' | 'all';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'Pending', label: 'Due' },
  { key: 'Completed', label: 'Done' },
  { key: 'Failed', label: 'Failed' },
  { key: 'all', label: 'All' },
];
const SELECT_CLASS = 'w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-[15px] outline-none focus:border-[var(--accent-line)]';

function overdue(task: TaskRow): boolean {
  return (task.status === 'Assigned' || task.status === 'Pending')
    && !!task.due_date
    && task.due_date < indiaYmd();
}

const isActionable = (task: TaskRow) => task.status === 'Assigned' || task.status === 'Pending';
const inputToYmd = (value: string) => value.replace(/-/g, '');
// Closes from the books. An older one without a shop cannot, so it is closed by hand.
const isPaymentTask = (task: TaskRow) => task.task_type === 'Collect payment' && !!task.target_retailer_ledger_name;

function defaultDueDate(): string {
  return indiaIsoDate(Date.now() + 86_400_000);
}

export default function Tasks() {
  const { firm } = useApp();
  const { user, permissions } = useAuth();
  const online = useOutbox((state) => state.online);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedNewTask = searchParams.get('new') === '1';
  const [filter, setFilter] = useState<Filter>('Pending');
  const [selected, setSelected] = useState<TaskRow | null>(null);
  const [creating, setCreating] = useState(requestedNewTask);
  const canCreate = can(permissions, 'createTasks');
  const canReview = canCreate || user?.role === 'Senior Salesman' || user?.role === 'Admin';
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  useEffect(() => { if (!said) return undefined; const t = setTimeout(() => setSaid(''), 8000); return () => clearTimeout(t); }, [said]);

  const { data, loading, error, reload } = useAsync(async () => {
    if (!online) {
      if (!user?.id) throw new Error('Sign in to browse cached tasks offline.');
      const pack = await readPack<{ rows: TaskRow[] }>(user.id, firm, 'myTasks');
      if (pack) { setCachedAt(pack.cachedAt); return pack.data; }
      return taskRepo.list({ firm }); 
    }
    setCachedAt(null);
    const fresh = await taskRepo.list({ firm });
    if (user?.id) writePack({ ownerUserId: user.id, firm, kind: 'myTasks', role: user.role, data: fresh }).catch(() => {  });
    return fresh;
  }, [firm, online, user?.id]);

  const outboxItems = useOutbox((s) => s.items);
  const pendingTaskUpdates = useMemo(() => {
    const map = new Map<number, 'Completed' | 'Failed'>();
    for (const item of outboxItems) {
      if (item.entityType !== 'task_update' || (item.status !== 'pending' && item.status !== 'syncing')) continue;
      const taskId = item.payload?.taskId;
      const status = item.payload?.status;
      if (taskId != null && (status === 'Completed' || status === 'Failed')) map.set(taskId, status);
    }
    return map;
  }, [outboxItems]);

  const rows = (data?.rows || [])
    .map((task) => ({ task, effectiveStatus: pendingTaskUpdates.get(task.id) || task.status, pending: pendingTaskUpdates.has(task.id) }))
    .filter(({ effectiveStatus }) => {
      if (filter === 'all') return true;
      if (filter === 'Pending') return effectiveStatus === 'Assigned' || effectiveStatus === 'Pending';
      return effectiveStatus === filter;
    });

  useRegisterRefresh(reload);

  useEffect(() => {
    if (requestedNewTask && canCreate) setCreating(true);
  }, [canCreate, requestedNewTask]);

  function closeCreate() {
    setCreating(false);
    if (!requestedNewTask) return;
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="text-[12px] text-[var(--text-3)]">{rows.length} task{rows.length === 1 ? '' : 's'} in this view</div>
        {canCreate && (
          <button onClick={() => setCreating(true)} className="min-h-10 rounded-[var(--r-md)] bg-[var(--accent)] px-3 text-[13px] font-bold text-white active:bg-[var(--accent-hover)]">
            + New task
          </button>
        )}
      </div>
      <FilterChips options={FILTERS} value={filter} onChange={setFilter} />
      {said && <div role="status" className="rounded-[var(--r-md)] border border-[var(--ok-line)] bg-[var(--ok-bg)] px-3 py-2.5 text-[13px] font-semibold text-[var(--ok)]">{said}</div>}
      {cachedAt && data && (
        <div className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] px-3 py-2 text-[12px] text-[var(--warn)]">
          Offline — showing tasks cached {isoToTimeAgo(cachedAt)}. Will refresh automatically once you're back online.
        </div>
      )}
      {loading ? <Skeleton rows={6} /> : error ? <InlineError error={error} onRetry={reload} /> : rows.length === 0 ? (
        <EmptyState title="No tasks here" sub={filter === 'Pending' ? 'Assigned and pending tasks will appear here.' : 'Try another status filter.'} />
      ) : (
        <MCard>
          {rows.map(({ task, effectiveStatus, pending }) => {
            const isOverdue = overdue(task) && effectiveStatus !== 'Completed' && effectiveStatus !== 'Failed';
            const tone: Tone = effectiveStatus === 'Completed' ? 'green' : effectiveStatus === 'Failed' ? 'red' : isOverdue ? 'red' : 'amber';
            return (
              <ListRow
                key={task.id}
                title={task.title}
                subtitle={<span>{task.task_type}{task.target_retailer_ledger_name ? ` · ${task.target_retailer_ledger_name}` : ''}{task.target_product_name ? ` · ${task.target_product_filter_type === 'brand' ? 'brand ' : ''}${task.target_product_name}` : ''}</span>}
                right={<Pill tone={task.review_status === 'Waiting' && effectiveStatus === 'Completed' ? 'amber' : tone}>{pending ? `${effectiveStatus}…` : isOverdue ? 'Overdue' : task.review_status === 'Waiting' && task.status === 'Completed' ? 'Waiting for check' : task.review_status === 'Sent back' && isActionable(task) ? 'Sent back' : task.status}</Pill>}
                rightSub={<span>{task.points ? <b className="text-[var(--accent-text)]">+{task.points} pts · </b> : null}{ymdToDisplay(task.due_date)}</span>}
                onClick={() => setSelected(task)}
              />
            );
          })}
        </MCard>
      )}

      <TaskSheet task={selected} canReview={canReview} isOwner={user?.role === 'Admin'} meId={user?.id ?? null} online={online} onClose={() => setSelected(null)} onDone={(text) => { setSelected(null); if (text) setSaid(text); reload(); }} />
      {creating && (
        <CreateTaskSheet
          firm={firm}
          online={online}
          onClose={closeCreate}
          onDone={(text) => { closeCreate(); setFilter('Pending'); if (text) setSaid(text); reload(); }}
        />
      )}
    </div>
  );
}

function TaskSheet({ task, canReview, isOwner, meId, online, onClose, onDone }: {
  task: TaskRow | null; canReview: boolean; isOwner: boolean; meId: number | null; online: boolean;
  onClose: () => void; onDone: (said?: string) => void;
}) {
  const nav = useNavigate();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [sendBack, setSendBack] = useState<string | null>(null);

  useEffect(() => {
    setNote('');
    setMessage('');
    setSendBack(null);
  }, [task?.id]);

  if (!task) return null;
  const currentTask = task;
  const points = task.points || 0;
  const paymentLocked = isPaymentTask(task) && !isOwner;
  const waiting = task.status === 'Completed' && task.review_status === 'Waiting';
  const mine = !!meId && task.assigned_to_user_id === meId;

  async function act(status: 'Completed' | 'Failed') {
    hapticConfirm();
    setBusy(true);
    setMessage('');
    const result = await submitWrite({
      entityType: 'task_update',
      firm: currentTask.firm,
      label: `Task ${status} · ${currentTask.title}`,
      payload: { taskId: currentTask.id, status, note: note.trim() || undefined },
    });
    setBusy(false);
    const answer = result.result || {};
    const said = status === 'Failed' ? `Marked failed: ${currentTask.title}.`
      : answer.pointsAdded > 0 ? `Done. +${answer.pointsAdded} points added.`
        : answer.pointsWaiting > 0 ? `Done. The ${answer.pointsWaiting} points are added once the owner checks it.`
          : `Done: ${currentTask.title}.`;
    if (result.status === 'synced' || result.status === 'conflict') onDone(said);
    else if (result.queued) onDone(`Saved on the phone. It is sent when the internet is back${points && status === 'Completed' ? `; the ${points} points follow after the owner's check` : ''}.`);
    else { dropRefused(result); setMessage(result.error || 'Could not update this task.'); }
  }

  async function saveNote() {
    if (!note.trim()) { setMessage('Write the note first.'); return; }
    if (!online) { setMessage('A note needs the internet. Try again when you are online.'); return; }
    setBusy(true); setMessage('');
    try {
      const r = await taskRepo.note(currentTask.id, note.trim());
      if (r.ok === false) setMessage(r.error || 'Could not save the note.');
      else onDone('Note saved on the task.');
    } catch (e: any) { setMessage(e.message || 'Could not save the note.'); } finally { setBusy(false); }
  }

  async function review(decision: 'accept' | 'send_back') {
    if (!online) { setMessage('Checking a task needs the internet.'); return; }
    setBusy(true); setMessage('');
    try {
      const r = await taskRepo.review(currentTask.id, decision, decision === 'send_back' ? (sendBack || '') : undefined);
      if (r.ok === false) setMessage(r.error || 'Could not do that.');
      else onDone(decision === 'accept' ? `Accepted. ${currentTask.assigned_to_name || 'He'} gets +${r.pointsAdded ?? points} points.` : `Sent back to ${currentTask.assigned_to_name || 'him'} with your note.`);
    } catch (e: any) { setMessage(e.message || 'Could not do that.'); } finally { setBusy(false); }
  }

  const promiseLink = task.target_retailer_ledger_name ? `/m/retailer/${encodeURIComponent(retailerIdFor(task.firm, task.target_retailer_ledger_name))}?promise=1` : '';
  let footer: React.ReactNode;
  if (isActionable(task) && paymentLocked) {
    footer = (
      <div className="grid grid-cols-2 gap-2">
        <BigButton tone="ghost" onClick={() => void saveNote()} disabled={busy || !note.trim()}>Save note</BigButton>
        <BigButton onClick={() => promiseLink && nav(promiseLink)} disabled={!promiseLink}>Record promise</BigButton>
      </div>
    );
  } else if (isActionable(task)) {
    footer = (
      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <BigButton tone="danger" onClick={() => act('Failed')} disabled={busy}>Mark failed</BigButton>
          <BigButton onClick={() => act('Completed')} disabled={busy}>Complete</BigButton>
        </div>
        {note.trim() && <button type="button" className="w-full text-center text-[13px] font-semibold text-[var(--accent-text)]" onClick={() => void saveNote()} disabled={busy}>Only save the note, keep the task open</button>}
      </div>
    );
  } else if (waiting && canReview && !mine) {
    footer = sendBack === null ? (
      <div className="grid grid-cols-2 gap-2">
        <BigButton tone="ghost" onClick={() => setSendBack('')} disabled={busy}>Send back</BigButton>
        <BigButton onClick={() => void review('accept')} disabled={busy}>Accept · +{points}</BigButton>
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-2">
        <BigButton tone="ghost" onClick={() => setSendBack(null)} disabled={busy}>Cancel</BigButton>
        <BigButton onClick={() => void review('send_back')} disabled={busy || !sendBack.trim()}>Send back</BigButton>
      </div>
    );
  }

  return (
    <BottomSheet open={!!task} onClose={onClose} title={task.title} footer={footer}>
      <div className="space-y-2 text-[13px]">
        <div><span className="text-[var(--text-4)]">Type: </span>{task.task_type}</div>
        <div><span className="text-[var(--text-4)]">Given to: </span>{task.assigned_to_name || 'Nobody yet'}{task.created_by && task.created_by !== 'admin' ? <span className="text-[var(--text-4)]"> · by {task.created_by}</span> : null}</div>
        {task.target_retailer_ledger_name && <div><span className="text-[var(--text-4)]">Retailer: </span>{task.target_retailer_ledger_name}</div>}
        {task.target_product_name && <div><span className="text-[var(--text-4)]">{task.target_product_filter_type === 'brand' ? 'Brand' : 'Product'}: </span>{task.target_product_name}</div>}
        <div><span className="text-[var(--text-4)]">Due: </span>{ymdToDisplay(task.due_date)}</div>
        {!!points && (
          <div className="rounded-[var(--r-md)] bg-[var(--accent-soft)] px-2.5 py-2 font-semibold text-[var(--accent-text)]">
            {waiting ? `${points} points wait for the owner's check` : task.status === 'Completed' ? `Earned ${points} points` : `Worth ${points} points when done`}
          </div>
        )}
        {task.notes && <div className="whitespace-pre-line rounded-[var(--r-md)] bg-[var(--surface-3)] p-2.5">{task.notes}</div>}
        {task.review_status === 'Sent back' && isActionable(task) && task.review_note && <div className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] p-2.5 text-[var(--warn)]"><span className="font-semibold">Sent back{task.reviewed_by ? ` by ${task.reviewed_by}` : ''}: </span>{task.review_note}</div>}
        {paymentLocked && isActionable(task) && <div className="rounded-[var(--r-md)] border border-[var(--border)] p-2.5 text-[var(--text-3)]">This task closes by itself when Tally shows the shop's payment. Until then, save what the shop said as a note, or record the shop's promise.</div>}
        {isVisitTask(task.task_type) && isActionable(task) && (
          <div className="rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface-2)] p-2.5">
            <div>{task.target_retailer_ledger_name ? `This task is done when you visit ${task.target_retailer_ledger_name}.` : 'This task is done when you visit the shop.'} Start the visit there, then tap Complete.</div>
            {task.target_retailer_ledger_name && (
              <a href={`/m/visits?tab=visit&retailer=${encodeURIComponent(task.target_retailer_ledger_name)}&firm=${encodeURIComponent(task.firm || '')}`} className="mt-2 flex min-h-11 items-center justify-center rounded-[var(--r-md)] bg-[var(--accent)] px-3 text-center text-[14px] font-semibold text-[var(--on-accent)]">Go to the visit</a>
            )}
          </div>
        )}
        {task.task_type === 'Ask for a Google review' && <a href={`/m/review-card?shop=${encodeURIComponent(task.target_retailer_ledger_name || '')}`} className="block rounded-[var(--r-md)] bg-[var(--accent)] px-3 py-2.5 text-center text-[14px] font-semibold text-[var(--on-accent)]">Show the QR card</a>}
        {task.progress_note && <div className="whitespace-pre-line rounded-[var(--r-md)] border border-[var(--border)] p-2.5"><span className="font-semibold">Progress: </span>{task.progress_note}</div>}
        {task.failed_reason && <div className="rounded-[var(--r-md)] border border-[var(--bad-line)] bg-[var(--bad-bg)] p-2.5 text-[var(--bad)]">{task.failed_reason}</div>}
        {isActionable(task) && (
          <div className="pt-1"><MTextarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} placeholder={paymentLocked ? 'What did the shop say? (saved on the task)' : 'A note: what you did, what the shop said (optional)'} /></div>
        )}
        {waiting && canReview && !mine && sendBack !== null && (
          <div className="pt-1"><MTextarea rows={2} value={sendBack} onChange={(event) => setSendBack(event.target.value)} placeholder="What is still missing? He sees this." /></div>
        )}
        {message && <div className="text-[12px] text-[var(--warn)]">{message}</div>}
      </div>
    </BottomSheet>
  );
}

type TaskForm = {
  title: string;
  taskType: string;
  assignedToUserId: number;
  targetRetailerLedgerName: string;
  targetProductName: string;
  targetBrand: string;
  frequency: 'Once' | 'Daily' | 'Weekly';
  dueDate: string;
  notes: string;
};

function CreateTaskSheet({ firm, online, onClose, onDone }: { firm: string; online: boolean; onClose: () => void; onDone: (said?: string) => void }) {
  const types = useAsync(() => taskRepo.types(), []);
  const assignees = useAsync(() => taskRepo.assignees(), []);
  const [form, setForm] = useState<TaskForm>({
    title: '', taskType: '', assignedToUserId: 0, targetRetailerLedgerName: '', targetProductName: '', targetBrand: '',
    frequency: 'Once', dueDate: defaultDueDate(), notes: '',
  });
  const assignee = assignees.data?.rows.find((row) => row.id === form.assignedToUserId) || null;
  const { companies } = useApp();
  const [company, setCompany] = useState('');
  const choices = taskCompanyChoices(firm, assignee, companies);
  const taskFirm = taskCompany(firm, assignee, choices, company);
  const collecting = form.taskType === 'Collect payment';
  const byBrand = form.taskType === 'Push a brand';
  const brands = useAsync(() => (byBrand && taskFirm && taskFirm !== '__combined__' ? salesTargetsRepo.brands(taskFirm) : Promise.resolve(null)), [byBrand, taskFirm]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const specificFirm = !!taskFirm && taskFirm !== '__combined__';
  const selectedTypeIsAutoTracked = !!form.taskType && !!types.data?.autoTrackable.includes(form.taskType);
  const [shopQ, setShopQ] = useState('');
  const [shops, setShops] = useState<string[]>([]);
  useEffect(() => {
    if (!shopQ.trim() || !specificFirm || !online) { setShops([]); return undefined; }
    let live = true;
    const t = setTimeout(() => { retailerRepo.list({ firm: taskFirm, search: shopQ.trim(), limit: 8 }).then((r) => { if (live) setShops(r.rows.map((x) => x.ledgerName)); }).catch(() => { if (live) setShops([]); }); }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [shopQ, taskFirm, specificFirm, online]);

  async function submit() {
    setFormError('');
    if (!specificFirm) {
      setFormError('Pick the company this task is for.');
      return;
    }
    const missing = [!form.title.trim() && 'write the title', !form.taskType && 'pick the task type', !form.dueDate && 'pick the due date'].filter(Boolean).join(' and ');
    if (missing) {
      setFormError(`${missing[0].toUpperCase()}${missing.slice(1)}.`);
      return;
    }
    if (byBrand && !form.targetBrand) {
      setFormError('Pick the brand to push.');
      return;
    }
    if (isVisitTask(form.taskType) && !form.targetRetailerLedgerName.trim()) {
      setFormError('A visit task needs the shop to visit. Search the shop and pick it.');
      return;
    }
    if (collecting && !form.targetRetailerLedgerName.trim()) {
      setFormError('Pick the shop to collect from.');
      return;
    }
    if (inputToYmd(form.dueDate) < indiaYmd()) {
      setFormError('The due date has passed. Pick today or later.');
      return;
    }
    hapticConfirm();
    const payload: CreateTaskPayload = {
      title: form.title.trim(),
      taskType: form.taskType,
      firm: taskFirm,
      assignedToUserId: form.assignedToUserId || undefined,
      assignedToName: assignee?.name,
      targetRetailerLedgerName: form.targetRetailerLedgerName.trim() || undefined,
      targetProductName: byBrand ? undefined : form.targetProductName.trim() || undefined,
      targetBrand: byBrand ? form.targetBrand : undefined,
      frequency: form.frequency,
      dueDate: inputToYmd(form.dueDate),
      notes: form.notes.trim() || undefined,
    };
    setSaving(true);
    const result = await submitWrite({ entityType: 'task_create', firm: taskFirm, label: `New task: ${payload.title}`, payload });
    setSaving(false);
    const where = taskFirm !== firm && firm !== '__combined__' ? ` It is under ${taskFirm}.` : '';
    if (result.status === 'synced' || result.status === 'conflict') { onDone(`Task given${assignee ? ` to ${assignee.name}` : ''}.${where}`); return; }
    if (result.queued) { onDone(`Saved on the phone. The task is given when the internet is back.${where}`); return; }
    dropRefused(result); 
    setFormError(result.error || 'Could not give this task.');
  }

  return (
    <BottomSheet open onClose={onClose} title="Assign a new task" footer={<div className="space-y-2">{formError && <Notice role="alert">{formError}</Notice>}<BigButton onClick={submit} disabled={saving}>{saving ? 'Assigning…' : 'Assign task'}</BigButton></div>}>
      <div className="space-y-3 py-1">
        {!online && (
          <div role="status" className="rounded-[var(--r-md)] border border-[var(--warn-line)] bg-[var(--warn-bg)] p-3 text-[12px] text-[var(--warn)]">
            You're offline — this task will queue and assign automatically once the connection returns. Check the Offline Queue to track it.
          </div>
        )}
        {types.error && <InlineError error={`Task types: ${types.error}`} onRetry={types.reload} />}
        {assignees.error && <InlineError error={`Assignees: ${assignees.error}`} onRetry={assignees.reload} />}
        <Field label="Title">
          <MInput value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} placeholder="What needs to be done?" />
        </Field>
        <Field label="Task type" hint={selectedTypeIsAutoTracked ? 'This type can complete automatically from real sales or field evidence.' : form.taskType ? 'This type needs a manual completion update.' : undefined}>
          <select className={SELECT_CLASS} value={form.taskType} onChange={(event) => setForm((current) => ({ ...current, taskType: event.target.value }))} disabled={types.loading}>
            <option value="">Select task type</option>
            {(types.data?.types || []).map((type) => <option key={type} value={type}>{type}</option>)}
          </select>
        </Field>
        <Field label="Give to">
          <PeoplePicker people={assignees.data?.rows || []} value={form.assignedToUserId || null} allowNone noneLabel="Nobody yet (give it later)"
            onChange={(id) => setForm((current) => ({ ...current, assignedToUserId: id || 0, targetRetailerLedgerName: '' }))}
            emptyText={assignees.loading ? 'Loading…' : 'Nobody to give tasks to yet.'} listClassName="max-h-52" />
          {assignee && !choices.length && taskFirm !== firm && <div className="mt-1 text-[12px] text-[var(--warn)]">{assignee.name} works in {taskFirm}, so the task goes there.</div>}
        </Field>
        {choices.length > 1 && (
          <Field label="Company">
            <select className={SELECT_CLASS} value={taskFirm} onChange={(event) => { setCompany(event.target.value); setForm((current) => ({ ...current, targetRetailerLedgerName: '', targetBrand: '' })); }}>
              <option value="">Pick the company</option>
              {choices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
            </select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Frequency">
            <select className={SELECT_CLASS} value={form.frequency} onChange={(event) => setForm((current) => ({ ...current, frequency: event.target.value as TaskForm['frequency'] }))}>
              <option value="Once">Once</option><option value="Daily">Daily</option><option value="Weekly">Weekly</option>
            </select>
          </Field>
          <Field label="Due date">
            <MInput type="date" value={form.dueDate} onChange={(event) => setForm((current) => ({ ...current, dueDate: event.target.value }))} />
          </Field>
        </div>
        <Field label={collecting ? 'Shop to collect from' : isVisitTask(form.taskType) ? 'Shop to visit' : 'Shop (optional)'} hint={form.targetRetailerLedgerName ? undefined : 'Type part of the shop name and pick it.'}>
          {form.targetRetailerLedgerName ? (
            <div className="flex items-center justify-between gap-2 rounded-[var(--r-md)] border border-[var(--border)] px-3 py-2.5 text-[14px]">
              <span className="min-w-0 break-words font-semibold">{form.targetRetailerLedgerName}</span>
              <button type="button" className="shrink-0 text-[13px] font-semibold text-[var(--accent-text)]" onClick={() => setForm((current) => ({ ...current, targetRetailerLedgerName: '' }))}>Change</button>
            </div>
          ) : (
            <>
              <MInput value={shopQ} onChange={(event) => setShopQ(event.target.value)} placeholder="Search a shop" />
              {shops.length > 0 && (
                <div className="mt-1 overflow-hidden rounded-[var(--r-md)] border border-[var(--border)]">
                  {shops.map((name) => <button key={name} type="button" className="block w-full border-b border-[var(--border)] px-3 py-2 text-left text-[14px] last:border-0 active:bg-[var(--surface-3)]" onClick={() => { setForm((current) => ({ ...current, targetRetailerLedgerName: name })); setShopQ(''); setShops([]); }}>{name}</button>)}
                </div>
              )}
            </>
          )}
        </Field>
        {byBrand ? (
          <Field label="Brand to push" hint="Done by itself once any item of this brand is billed.">
            <select className={SELECT_CLASS} value={form.targetBrand} onChange={(event) => setForm((current) => ({ ...current, targetBrand: event.target.value }))} disabled={brands.loading}>
              <option value="">{brands.loading ? 'Loading brands…' : 'Select brand'}</option>
              {(brands.data?.rows || []).map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </Field>
        ) : (
          <Field label="Target product (optional)" hint="Use the exact stock item name for product-linked evidence.">
            <MInput value={form.targetProductName} onChange={(event) => setForm((current) => ({ ...current, targetProductName: event.target.value }))} placeholder="Stock item name" />
          </Field>
        )}
        <Field label="Notes">
          <MTextarea rows={3} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Context for the assignee…" />
        </Field>
      </div>
    </BottomSheet>
  );
}
