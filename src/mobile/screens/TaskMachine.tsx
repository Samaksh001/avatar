import React, { useState } from 'react';
import { useFirm } from '../../app/firmScope';
import { useAsync } from '../../app/useAsync';
import { productTasksRepo, pointsRepo, giftsRepo, type Gift, type ProductTask, type TaskSuggestion } from '../../data/repositories/taskMachineRepo';
import { BigButton, EmptyState, FilterChips, InlineError, ListRow, MCard, Pill, Skeleton } from '../ui';
import { useOutbox } from '../offline/outbox';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/useAuth';
import { taskRepo } from '../../data/repositories/taskRepo';
import type { TaskRow } from '../../types/task';
import { indiaDateLabel, indiaYmd } from '../../utils/indiaDate';
import { POINTS_RULE, waitingPoints } from '../taskPoints';

type Section = 'tasks' | 'leaderboard' | 'gifts';
const SECTIONS: { key: Section; label: string }[] = [
  { key: 'tasks', label: 'My Tasks' },
  { key: 'leaderboard', label: 'Leaderboard' },
  { key: 'gifts', label: 'Gift Store' },
];

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const ymdShort = (ymd: string) => (ymd ? indiaDateLabel(ymd).replace(/ \d{4}$/, '') : '—');
const SCOPE = (task: ProductTask) => task.scope_type === 'any' ? 'Any product' : task.scope_type === 'range' ? (task.scope?.section || task.scope?.sheet || '') : task.target_type === 'category' ? task.target_category : task.targetItems.join(', ');

function TaskProgressRow({ task }: { task: ProductTask }) {
  const { data } = useAsync(() => productTasksRepo.get(task.id), [task.id]);
  const progress = data && 'progress' in data ? data.progress : null;
  const [open, setOpen] = useState(false);
  const [tryList, setTryList] = useState<{ tip: string; rows: TaskSuggestion[] } | null>(null);
  const unit = progress?.unit || 'units';
  const amount = progress?.amount ?? progress?.soldQty ?? 0;
  const target = progress?.target ?? progress?.targetQty ?? 0;
  const showTry = task.status === 'Active' && task.goal !== 'new_retailers';
  const toggle = async () => { setOpen(!open); if (!tryList) { try { setTryList(await productTasksRepo.suggestions(task.id)); } catch { setTryList({ tip: 'Could not load the list. Try again online.', rows: [] }); } } };
  return (
    <MCard className="p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="text-[15px] font-semibold">{task.title}</div>
        <Pill tone={task.status === 'Completed' ? 'green' : task.status === 'Active' ? 'blue' : 'ink'}>{task.status}</Pill>
      </div>
      <div className="mt-1 text-[12px] text-[var(--text-4)]">{SCOPE(task)}</div>
      { }
      <div className="mt-1 text-[12px] text-[var(--text-3)]">{ymdShort(task.period_start)} to {ymdShort(task.period_end)}{task.created_by && task.created_by !== 'admin' ? ` · from ${task.created_by}` : ''}</div>
      {task.description && <div className="mt-1.5 whitespace-pre-line rounded-[var(--r-sm)] bg-[var(--surface-3)] px-2.5 py-2 text-[13px]">{task.description}</div>}
      {progress && (
        <>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-3)]">
            <div className={`h-full rounded-full ${progress.percent >= 100 ? 'bg-emerald-500' : 'bg-brand-500'}`} style={{ width: `${Math.min(100, progress.percent)}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-[12px] text-[var(--text-3)]">
            <span>{unit === 'rupees' ? `${inr(amount)} of ${inr(target)}` : `${amount} of ${target} ${unit}`}</span><span>{progress.percent}%</span>
          </div>
          {!!progress.waiting && <div className="mt-1 text-[12px] text-[var(--warn)]">{progress.waiting} waiting for the accountant to confirm</div>}
        </>
      )}
      <div className="mt-2 flex items-center justify-between gap-2">
        {showTry ? <button type="button" onClick={() => void toggle()} className="rounded-[var(--r-sm)] bg-[var(--accent-soft-2)] px-3 py-1.5 text-[13px] font-semibold text-[var(--accent-text)]">{open ? 'Hide' : 'Who to try'}</button> : <span />}
        <span className="text-[13px] font-bold text-[var(--accent-text)]">+{task.points_value} pts</span>
      </div>
      {open && (
        <div className="mt-2 space-y-1.5">
          {!tryList ? <Skeleton /> : <>
            <div className="text-[12px] text-[var(--text-3)]">{tryList.tip}</div>
            {tryList.rows.slice(0, 20).map((r) => (
              <div key={r.party} className="flex items-center gap-2 rounded-[var(--r-sm)] bg-[var(--surface-2)] px-2.5 py-2">
                <div className="min-w-0 flex-1">
                  <div className="break-words text-[13.5px] font-semibold">{r.party}</div>
                  <div className="text-[11.5px] text-[var(--text-3)]">{r.boughtThisBefore > 0 ? `Bought this ${inr(r.boughtThisBefore)} last year` : r.similar180 > 0 ? `Buys similar: ${inr(r.similar180)}` : r.year > 0 ? `${inr(r.year)} last year` : 'Your retailer'}</div>
                </div>
                {r.phone && <a href={`tel:${r.phone.replace(/[^d+]/g, '')}`} className="rounded-[var(--r-sm)] border border-[var(--border)] px-3 py-1.5 text-[13px] font-semibold">Call</a>}
              </div>
            ))}
          </>}
        </div>
      )}
    </MCard>
  );
}

function FieldTaskCard({ task }: { task: TaskRow }) {
  const nav = useNavigate();
  const today = indiaYmd();
  const open = task.status !== 'Completed' && task.status !== 'Failed';
  const late = open && task.due_date && task.due_date < today;
  const due = task.due_date ? `${task.due_date.slice(6, 8)}-${task.due_date.slice(4, 6)}` : '';
  return (
    <button type="button" onClick={() => nav('/m/tasks')} className="block w-full text-left">
      <MCard className="p-3.5">
        <div className="flex items-start gap-3">
          <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-[var(--r-md)] font-[family-name:var(--f-display)] text-[17px] font-bold ${task.status === 'Completed' ? 'bg-[var(--ok-bg)] text-[var(--ok)]' : 'bg-[var(--accent-soft)] text-[var(--accent-text)]'}`}>+{task.points || 0}</div>
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-semibold leading-snug">{task.title}</div>
            <div className="mt-0.5 break-words text-[12px] text-[var(--text-3)]">{task.target_retailer_ledger_name || task.target_product_name || task.task_type}</div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px]">
              <Pill tone={task.status === 'Completed' ? 'green' : task.status === 'Failed' ? 'red' : late ? 'red' : 'blue'}>{late ? 'Overdue' : task.status}</Pill>
              {due && <span className="normal-nums text-[var(--text-3)]">Due {due}</span>}
              {task.progress_note && <span className="truncate normal-nums text-[var(--text-4)]">· {task.progress_note}</span>}
            </div>
          </div>
        </div>
      </MCard>
    </button>
  );
}

function MyTasksSection({ firm }: { firm: string }) {
  const { user } = useAuth();
  const product = useAsync(() => productTasksRepo.list({ firm }), [firm]);
  const field = useAsync(() => (user?.id ? taskRepo.list({ firm, assignedToUserId: user.id }) : Promise.resolve({ rows: [] as TaskRow[] })), [firm, user?.id]);
  if (product.loading && field.loading) return <Skeleton />;
  if (product.error && field.error) return <InlineError error={field.error} onRetry={() => { product.reload(); field.reload(); }} />;
  const tasks = (field.data?.rows || []).filter((t) => !user?.id || t.assigned_to_user_id === user.id || !t.assigned_to_user_id);
  const openTasks = tasks.filter((t) => t.status !== 'Completed' && t.status !== 'Failed');
  const doneTasks = tasks.filter((t) => t.status === 'Completed' || t.status === 'Failed').slice(0, 10);
  const prows = product.data?.rows || [];
  if (!tasks.length && !prows.length) return <EmptyState title="No tasks yet" sub="Tasks from the office show here with their points." />;
  const waiting = waitingPoints(tasks, prows, user?.id);
  return (
    <div className="space-y-3">
      {waiting > 0 && <MCard className="p-3"><div className="flex items-center justify-between"><span className="text-[13px] text-[var(--text-3)]">Points waiting in your tasks</span><span className="text-[20px] font-bold text-[var(--accent-text)]">+{waiting}</span></div><div className="mt-1 text-[12px] text-[var(--text-4)]">{POINTS_RULE}</div></MCard>}
      {openTasks.map((t) => <FieldTaskCard key={`f${t.id}`} task={t} />)}
      {prows.map((t) => <TaskProgressRow key={`p${t.id}`} task={t} />)}
      {doneTasks.length > 0 && <div className="pt-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--text-4)]">Finished</div>}
      {doneTasks.map((t) => <FieldTaskCard key={`d${t.id}`} task={t} />)}
    </div>
  );
}

function LeaderboardSection({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => pointsRepo.leaderboard({ firm }), [firm]);
  const { data: balanceData } = useAsync(() => pointsRepo.balance(), []);
  if (loading) return <Skeleton />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="space-y-2">
      {balanceData && (
        <MCard className="flex items-center justify-between p-3">
          <span className="text-[13px] text-[var(--text-3)]">Your points balance</span>
          <span className="text-[20px] font-bold text-[var(--accent-text)]">{balanceData.balance}</span>
        </MCard>
      )}
      {data.rows.length === 0 ? <EmptyState title="No points earned yet" sub="Complete a product task to appear on the leaderboard." /> : data.rows.map((r) => (
        <ListRow key={r.userId} title={`${r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : `#${r.rank}`}  ${r.name}`} subtitle={`Balance: ${r.pointsBalance} pts`} right={`${r.pointsEarned} pts`} />
      ))}
    </div>
  );
}

function GiftsSection({ firm }: { firm: string }) {
  const online = useOutbox((s) => s.online);
  const { data, loading, error, reload } = useAsync(() => giftsRepo.list({ firm }), [firm]);
  const { data: balanceData, reload: reloadBalance } = useAsync(() => pointsRepo.balance(), []);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const redeem = async (gift: Gift) => {
    if (gift.reward_type !== 'single_product') { setMsg('Choosing a specific item is desktop-only for now — ask your manager to redeem this one.'); return; }
    setBusyId(gift.id); setMsg(null);
    try {
      const r = await giftsRepo.redeem(gift.id, { firm });
      setMsg(r.ok ? `Requested "${gift.name}" — pending approval.` : (r.error || 'Could not redeem'));
      if (r.ok) { reload(); reloadBalance(); }
    } catch (e: any) { setMsg(e.message || 'Could not redeem'); }
    finally { setBusyId(null); }
  };

  if (loading) return <Skeleton />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  if (!data) return null;
  const balance = balanceData?.balance ?? 0;
  return (
    <div className="space-y-2">
      <MCard className="flex items-center justify-between p-3">
        <span className="text-[13px] text-[var(--text-3)]">Your points balance</span>
        <span className="text-[20px] font-bold text-[var(--accent-text)]">{balance}</span>
      </MCard>
      {!online && <div className="rounded-[var(--r-md)] bg-[var(--warn-bg)] p-2 text-[12px] text-[var(--warn)]">Offline — gift redemption needs a connection.</div>}
      {msg && <div className="rounded-[var(--r-md)] bg-[var(--info-bg)] p-2 text-[12px] text-[var(--info)]">{msg}</div>}
      {data.rows.length === 0 ? <EmptyState title="No gifts available yet" sub="Ask your admin to add gifts to the catalog." /> : data.rows.map((g) => (
        <MCard key={g.id} className="p-3">
          <div className="text-[15px] font-semibold">{g.name}</div>
          <div className="mt-0.5 text-[12px] text-[var(--text-4)]">
            {g.reward_type === 'single_product' && `Product: ${g.items[0]}`}
            {g.reward_type === 'choice_of_products' && `Choose one: ${g.items.join(', ')}`}
            {g.reward_type === 'category' && `Any item in: ${g.category_name}`}
          </div>
          <div className="mt-2 flex items-center justify-between">
            <span className="text-[15px] font-bold text-[var(--accent-text)]">{g.points_cost} pts</span>
            <button className="rounded-full bg-[var(--accent)] px-4 py-2 text-[13px] font-bold text-white disabled:opacity-40" disabled={!online || busyId === g.id || balance < g.points_cost}
              onClick={() => redeem(g)}>
              {balance < g.points_cost ? 'Not enough points' : busyId === g.id ? 'Requesting…' : 'Redeem'}
            </button>
          </div>
        </MCard>
      ))}
    </div>
  );
}

export default function TaskMachine() {
  const firm = useFirm();
  const [section, setSection] = useState<Section>('tasks');
  return (
    <div className="space-y-3 p-3">
      <FilterChips options={SECTIONS} value={section} onChange={setSection} />
      {section === 'tasks' && <MyTasksSection firm={firm} />}
      {section === 'leaderboard' && <LeaderboardSection firm={firm} />}
      {section === 'gifts' && <GiftsSection firm={firm} />}
    </div>
  );
}
