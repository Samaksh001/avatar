import { indiaIsoDate } from '../../utils/indiaDate';
import React, { useEffect, useState } from 'react';
import { roleText } from '../../../server/lib/companyProfileCore.mjs';
import { useApp } from '../../app/store';
import { useFirm } from '../../app/firmScope';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState, EmptyState } from '../../components/common/States';
import { can } from '../../lib/permissions';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import {
  productTasksRepo, pointsRepo, giftsRepo,
  type ProductTask, type ProductTaskTargetType, type LeaderboardRow, type Gift, type GiftRewardType, type GiftRedemption,
} from '../../data/repositories/taskMachineRepo';
import { MyTasks, TaskBoard, ConfirmRetailers } from './SmartTasks';

const ALL_TABS = ['My Tasks', 'Manage Tasks', 'Confirm new retailers', 'Leaderboard', 'Gift Store', 'Manage Gifts', 'Redemption Requests'] as const;
type Tab = typeof ALL_TABS[number];

function ymdToInput(ymd: string) { return ymd && ymd.length === 8 ? `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}` : ''; }
function inputToYmd(v: string) { return v.replace(/-/g, ''); }
function todayInput() { return indiaIsoDate(); }

function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-3)]">
      <div className={`h-full rounded-full ${percent >= 100 ? 'bg-emerald-500' : 'bg-[var(--accent)]'}`} style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}
function StatusChip({ status }: { status: string }) {
  const tone: Record<string, string> = {
    Active: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
    Completed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    Expired: 'bg-[var(--surface-3)] text-[var(--text-3)]',
    Cancelled: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    Requested: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    Approved: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
    Rejected: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    Fulfilled: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  };
  return <span className={`chip text-[11px] ${tone[status] || 'border border-[var(--border)] text-[var(--text-3)]'}`}>{status}</span>;
}

function MyTasksTab({ firm, userId }: { firm: string; userId: number }) {
  const { data, loading, error, reload } = useAsync(() => productTasksRepo.list({ firm }), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const rows = data.rows;
  if (!rows.length) return <EmptyState title="No product tasks yet" message="Product tasks assigned to you will appear here, with live progress toward each target." />;
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {rows.map((t) => <TaskCard key={t.id} task={t} />)}
    </div>
  );
}
function TaskCard({ task }: { task: ProductTask }) {
  const { data } = useAsync(() => productTasksRepo.get(task.id), [task.id]);
  const progress = data && 'progress' in data ? data.progress : null;
  return (
    <div className="card space-y-2 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="text-sm font-semibold">{task.title}</div>
        <StatusChip status={task.status} />
      </div>
      {task.description && <p className="text-xs text-[var(--text-3)]">{task.description}</p>}
      <div className="text-xs text-[var(--text-4)]">
        {task.target_type === 'category' ? `Category: ${task.target_category}` : task.targetItems.join(', ')}
      </div>
      {progress && (
        <>
          <ProgressBar percent={progress.percent} />
          <div className="flex justify-between text-xs text-[var(--text-3)]">
            <span>{progress.soldQty} / {progress.targetQty} units</span>
            <span>{progress.percent}%</span>
          </div>
        </>
      )}
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--text-4)]">{ymdToInput(task.period_start)} → {ymdToInput(task.period_end)}</span>
        <span className="font-semibold text-[var(--accent-text)]">+{task.points_value} pts</span>
      </div>
    </div>
  );
}

function LeaderboardTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => pointsRepo.leaderboard({ firm }), [firm]);
  const { data: balanceData } = useAsync(() => pointsRepo.balance(), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="space-y-3">
      {balanceData && (
        <div className="card flex items-center justify-between p-3">
          <span className="text-sm text-[var(--text-3)]">Your points balance</span>
          <span className="text-xl font-semibold text-[var(--accent-text)]">{balanceData.balance} pts</span>
        </div>
      )}
      <div className="card overflow-hidden p-0">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">Rank</th><th className="px-2 py-2">Salesman</th><th className="px-2 py-2 text-right">Points Earned</th><th className="px-2 py-2 text-right">Current Balance</th>
          </tr></thead>
          <tbody>{data.rows.map((r: LeaderboardRow) => (
            <tr key={r.userId} className="border-b border-[var(--border)] last:border-0">
              <td className="px-3 py-2 font-semibold">{r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : `#${r.rank}`}</td>
              <td className="px-2 py-2">{r.name}</td>
              <td className="px-2 py-2 text-right tabular-nums text-emerald-600 dark:text-emerald-400">{r.pointsEarned}</td>
              <td className="px-2 py-2 text-right tabular-nums">{r.pointsBalance}</td>
            </tr>
          ))}</tbody>
        </table>
        {data.rows.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No points earned yet — complete a product task to appear here.</div>}
      </div>
    </div>
  );
}

function GiftStoreTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => giftsRepo.list({ firm }), [firm]);
  const { data: balanceData, reload: reloadBalance } = useAsync(() => pointsRepo.balance(), []);
  const [chooseFor, setChooseFor] = useState<Gift | null>(null);
  const [chosenItem, setChosenItem] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const redeem = async (gift: Gift, chosenItemName?: string) => {
    setBusy(true); setMsg(null);
    try {
      const r = await giftsRepo.redeem(gift.id, { firm, chosenItemName });
      if (r.ok) { setMsg(`Requested "${gift.name}" — pending approval.`); setChooseFor(null); reload(); reloadBalance(); }
      else setMsg(r.error || 'Could not redeem this gift');
    } catch (e: any) { setMsg(e.message || 'Could not redeem this gift'); }
    finally { setBusy(false); }
  };

  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const balance = balanceData?.balance ?? 0;
  return (
    <div className="space-y-3">
      <div className="card flex items-center justify-between p-3">
        <span className="text-sm text-[var(--text-3)]">Your points balance</span>
        <span className="text-xl font-semibold text-[var(--accent-text)]">{balance} pts</span>
      </div>
      {msg && <div className="rounded bg-blue-50 p-2 text-xs text-blue-700 dark:bg-blue-950/30 dark:text-blue-300">{msg}</div>}
      {data.rows.length === 0 && <EmptyState title="No gifts available yet" message="Gifts staff can redeem their points for will appear here once an admin adds some." />}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.rows.map((g) => {
          const affordable = balance >= g.points_cost;
          return (
            <div key={g.id} className="card space-y-2 p-3">
              <div className="text-sm font-semibold">{g.name}</div>
              {g.description && <p className="text-xs text-[var(--text-3)]">{g.description}</p>}
              <div className="text-xs text-[var(--text-4)]">
                {g.reward_type === 'single_product' && `Product: ${g.items[0]}`}
                {g.reward_type === 'choice_of_products' && `Choose one: ${g.items.join(', ')}`}
                {g.reward_type === 'category' && `Any item in: ${g.category_name}`}
              </div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--accent-text)]">{g.points_cost} pts</span>
                <button className="btn-primary text-xs" disabled={!affordable || busy}
                  onClick={() => (g.reward_type === 'single_product' ? redeem(g) : setChooseFor(g))}>
                  {affordable ? 'Redeem' : 'Not enough points'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {chooseFor && (
        <>
          <div className="fixed inset-0 z-40 bg-black/30" onClick={() => setChooseFor(null)} />
          <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-pop">
            <div className="mb-2 text-sm font-semibold">{chooseFor.reward_type === 'category' ? `Which item from ${chooseFor.category_name}?` : 'Choose your item'}</div>
            {chooseFor.reward_type === 'choice_of_products' ? (
              <select className="input mb-3 block w-full" value={chosenItem} onChange={(e) => setChosenItem(e.target.value)}>
                <option value="">— select —</option>
                {chooseFor.items.map((it) => <option key={it} value={it}>{it}</option>)}
              </select>
            ) : (
              <input className="input mb-3 block w-full" placeholder="Type the exact item you want" value={chosenItem} onChange={(e) => setChosenItem(e.target.value)} />
            )}
            <div className="flex justify-end gap-2">
              <button className="btn-outline text-xs" onClick={() => setChooseFor(null)}>Cancel</button>
              <button className="btn-primary text-xs" disabled={!chosenItem || busy} onClick={() => redeem(chooseFor, chosenItem)}>Confirm redemption</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function CreateProductTaskForm({ firm: firmProp, onCreated }: { firm: string; onCreated: () => void }) {
  const { companies } = useApp();
  const [pickedFirm, setPickedFirm] = useState(firmProp !== '__combined__' ? firmProp : (companies[0]?.key || ''));
  const firm = firmProp !== '__combined__' ? firmProp : pickedFirm;
  const { data: assignees, loading: assigneesLoading, error: assigneesError } = useAsync(() => productTasksRepo.assignees(), []);
  const { data: categories } = useAsync(() => productTasksRepo.categories(firm), [firm]);
  const [targetType, setTargetType] = useState<ProductTaskTargetType>('item');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignedToUserId, setAssignedToUserId] = useState(0);
  const [targetCategory, setTargetCategory] = useState('');
  const [targetQuantity, setTargetQuantity] = useState('');
  const [pointsValue, setPointsValue] = useState('');
  const [periodStart, setPeriodStart] = useState(todayInput());
  const [periodEnd, setPeriodEnd] = useState('');
  const [items, setItems] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [productResults, setProductResults] = useState<{ name: string }[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!productSearch.trim() || targetType === 'category' || !firm) { setProductResults([]); return; }
    let current = true;
    const t = setTimeout(() => { orderManagementRepo.stockItemSearch(firm, productSearch).then((r) => { if (current) setProductResults(r.rows.slice(0, 10)); }).catch(() => { if (current) setProductResults([]); }); }, 250);
    return () => { current = false; clearTimeout(t); };
  }, [productSearch, firm, targetType]);

  const addItem = (name: string) => { if (!items.includes(name)) setItems((cur) => targetType === 'item' ? [name] : [...cur, name]); setProductSearch(''); setProductResults([]); };

  const submit = async () => {
    setError(null);
    const assignee = assignees?.rows.find((a) => a.id === assignedToUserId);
    if (!firm) { setError('Pick a firm'); return; }
    if (!title || !assignee) { setError('Title and an assignee are required'); return; }
    if (!periodEnd) { setError('An end date is required'); return; }
    if (targetType === 'category' ? !targetCategory : items.length === 0) { setError(targetType === 'category' ? 'Pick a category' : 'Pick at least one product'); return; }
    if (!(Number(targetQuantity) > 0) || !(Number(pointsValue) > 0)) { setError('Target quantity and points value must be greater than 0'); return; }
    setSaving(true);
    try {
      const r = await productTasksRepo.create({
        firm, title, description: description || undefined, targetType,
        targetItems: targetType !== 'category' ? items : undefined, targetCategory: targetType === 'category' ? targetCategory : undefined,
        targetQuantity: Number(targetQuantity), pointsValue: Math.round(Number(pointsValue)),
        assignedToUserId: assignee.id, assignedToName: assignee.name,
        periodStart: inputToYmd(periodStart), periodEnd: inputToYmd(periodEnd),
      });
      if (r.ok) { setTitle(''); setDescription(''); setItems([]); setTargetQuantity(''); setPointsValue(''); onCreated(); }
      else setError(r.error || 'Could not create task');
    } catch (e: any) { setError(e.message || 'Could not create task'); }
    finally { setSaving(false); }
  };

  return (
    <div className="card max-w-2xl space-y-3 p-4">
      <div className="text-sm font-semibold">New Product Task</div>
      {error && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
      {firmProp === '__combined__' && (
        <label className="block text-xs">Firm (a product task must belong to one specific firm)
          <select className="input mt-1 block w-full" value={pickedFirm} onChange={(e) => setPickedFirm(e.target.value)}>
            {companies.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
        </label>
      )}
      <label className="block text-xs">Title<input className="input mt-1 block w-full" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="block text-xs">Description (optional)<textarea className="input mt-1 block w-full" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs">Assign to
          <select className="input mt-1 block w-full" value={assignedToUserId} onChange={(e) => setAssignedToUserId(Number(e.target.value))} disabled={assigneesLoading || !assignees?.rows.length}>
            <option value={0}>{assigneesLoading ? "Loading people..." : "— select —"}</option>
            {(assignees?.rows || []).map((a) => <option key={a.id} value={a.id}>{a.name} ({roleText(a.role)})</option>)}
          </select>
          {assigneesError && <span className="mt-1 block text-[11px]" style={{ color: "var(--bad)" }}>Could not load who you can assign to: {assigneesError}</span>}
          {!assigneesError && !assigneesLoading && !assignees?.rows.length && (
            <span className="mt-1 block text-[11px]" style={{ color: "var(--text-4)" }}>
              A product task can only be given to a <b>Salesman</b> or <b>Senior Salesman</b>, and this firm has none yet. Add one under Control, then come back.
            </span>
          )}
        </label>
        <label className="text-xs">Target type
          <select className="input mt-1 block w-full" value={targetType} onChange={(e) => { setTargetType(e.target.value as ProductTaskTargetType); setItems([]); setTargetCategory(''); }}>
            <option value="item">Single product</option>
            <option value="multi_item">Multiple products (any combination)</option>
            <option value="category">Whole category</option>
          </select>
        </label>
      </div>
      {targetType === 'category' ? (
        <label className="block text-xs">Category
          <select className="input mt-1 block w-full" value={targetCategory} onChange={(e) => setTargetCategory(e.target.value)}>
            <option value="">— select —</option>
            {(categories?.rows || []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      ) : (
        <div className="text-xs">
          <div className="mb-1 flex flex-wrap gap-1">{items.map((it) => (
            <span key={it} className="chip bg-[var(--surface-3)] text-[11px]">{it} <button onClick={() => setItems((cur) => cur.filter((x) => x !== it))} className="ml-1 text-red-500">×</button></span>
          ))}</div>
          <input className="input block w-full" placeholder="Search product…" value={productSearch} onChange={(e) => setProductSearch(e.target.value)} />
          {productResults.length > 0 && (
            <div className="mt-1 max-h-40 overflow-y-auto rounded border border-[var(--border)] bg-[var(--surface)]">
              {productResults.map((p) => <div key={p.name} className="cursor-pointer px-2 py-1 hover:bg-[var(--surface-3)]" onClick={() => addItem(p.name)}>{p.name}</div>)}
            </div>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs">Target quantity (units)<input type="number" className="input mt-1 block w-full" value={targetQuantity} onChange={(e) => setTargetQuantity(e.target.value)} /></label>
        <label className="text-xs">Points on completion<input type="number" className="input mt-1 block w-full" value={pointsValue} onChange={(e) => setPointsValue(e.target.value)} /></label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs">Period start<input type="date" className="input mt-1 block w-full" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} /></label>
        <label className="text-xs">Period end<input type="date" className="input mt-1 block w-full" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} /></label>
      </div>
      <button className="btn-primary text-sm" disabled={saving} onClick={submit}>{saving ? 'Creating…' : 'Create task'}</button>
    </div>
  );
}
function ManageTasksTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => productTasksRepo.list({ firm }), [firm]);
  const [showForm, setShowForm] = useState(false);
  return (
    <div className="space-y-3">
      <button className="btn-primary text-sm" onClick={() => setShowForm((s) => !s)}>{showForm ? 'Close' : '+ New product task'}</button>
      {showForm && <CreateProductTaskForm firm={firm} onCreated={() => { setShowForm(false); reload(); }} />}
      {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data ? null : (
        <div className="card overflow-hidden p-0">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Title</th><th className="px-2 py-2">Assigned</th><th className="px-2 py-2">Target</th><th className="px-2 py-2">Period</th><th className="px-2 py-2">Points</th><th className="px-2 py-2">Status</th><th className="px-2 py-2"></th>
            </tr></thead>
            <tbody>{data.rows.map((t: ProductTask) => (
              <tr key={t.id} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5">{t.title}</td>
                <td className="px-2 py-1.5">{t.assigned_to_name}</td>
                <td className="px-2 py-1.5">{t.target_quantity} {t.target_type === 'category' ? `(${t.target_category})` : ''}</td>
                <td className="px-2 py-1.5 text-xs text-[var(--text-4)]">{ymdToInput(t.period_start)}–{ymdToInput(t.period_end)}</td>
                <td className="px-2 py-1.5">{t.points_value}</td>
                <td className="px-2 py-1.5"><StatusChip status={t.status} /></td>
                <td className="px-2 py-1.5">{t.status === 'Active' && <button className="text-xs text-red-600 dark:text-red-400" onClick={async () => { await productTasksRepo.cancel(t.id); reload(); }}>Cancel</button>}</td>
              </tr>
            ))}</tbody>
          </table>
          {data.rows.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No product tasks created yet.</div>}
        </div>
      )}
    </div>
  );
}

function CreateGiftForm({ firm, onCreated }: { firm: string; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [pointsCost, setPointsCost] = useState('');
  const [rewardType, setRewardType] = useState<GiftRewardType>('single_product');
  const [categoryName, setCategoryName] = useState('');
  const [items, setItems] = useState<string[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [productResults, setProductResults] = useState<{ name: string }[]>([]);
  const { data: categories } = useAsync(() => productTasksRepo.categories(firm), [firm]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!productSearch.trim() || rewardType === 'category') { setProductResults([]); return; }
    let current = true;
    const t = setTimeout(() => { orderManagementRepo.stockItemSearch(firm, productSearch).then((r) => { if (current) setProductResults(r.rows.slice(0, 10)); }).catch(() => { if (current) setProductResults([]); }); }, 250);
    return () => { current = false; clearTimeout(t); };
  }, [productSearch, firm, rewardType]);

  const submit = async () => {
    setError(null);
    if (!name.trim()) { setError('Write the name of the gift.'); return; }
    if (!Number.isInteger(Number(pointsCost)) || Number(pointsCost) < 1) { setError('Points cost must be a whole number, 1 or more.'); return; }
    if (rewardType === 'category' ? !categoryName : items.length === 0) { setError(rewardType === 'category' ? 'Pick a category' : 'Pick at least one product'); return; }
    setSaving(true);
    try {
      const r = await giftsRepo.create({ firm, name, description: description || undefined, pointsCost: Number(pointsCost), rewardType, categoryName: rewardType === 'category' ? categoryName : undefined, items: rewardType !== 'category' ? items : undefined });
      if (r.ok) { setName(''); setDescription(''); setPointsCost(''); setItems([]); setCategoryName(''); onCreated(); }
      else setError(r.error || 'Could not create gift');
    } catch (e: any) { setError(e.message || 'Could not create gift'); }
    finally { setSaving(false); }
  };

  return (
    <div className="card max-w-2xl space-y-3 p-4">
      <div className="text-sm font-semibold">New Gift</div>
      {error && <div className="rounded bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950/30 dark:text-red-300">{error}</div>}
      <label className="block text-xs">Name<input className="input mt-1 block w-full" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="block text-xs">Description (optional)<textarea className="input mt-1 block w-full" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-xs">Points cost<input type="number" min={1} step={1} className="input mt-1 block w-full" value={pointsCost} onChange={(e) => setPointsCost(e.target.value)} /></label>
        <label className="text-xs">Reward type
          <select className="input mt-1 block w-full" value={rewardType} onChange={(e) => { setRewardType(e.target.value as GiftRewardType); setItems([]); setCategoryName(''); }}>
            <option value="single_product">Single product</option>
            <option value="choice_of_products">Choice among several products</option>
            <option value="category">Any item in a category</option>
          </select>
        </label>
      </div>
      {rewardType === 'category' ? (
        <label className="block text-xs">Category
          <select className="input mt-1 block w-full" value={categoryName} onChange={(e) => setCategoryName(e.target.value)}>
            <option value="">— select —</option>
            {(categories?.rows || []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      ) : (
        <div className="text-xs">
          <div className="mb-1 flex flex-wrap gap-1">{items.map((it) => (
            <span key={it} className="chip bg-[var(--surface-3)] text-[11px]">{it} <button onClick={() => setItems((cur) => cur.filter((x) => x !== it))} className="ml-1 text-red-500">×</button></span>
          ))}</div>
          <input className="input block w-full" placeholder="Search product…" value={productSearch} onChange={(e) => setProductSearch(e.target.value)} />
          {productResults.length > 0 && (
            <div className="mt-1 max-h-40 overflow-y-auto rounded border border-[var(--border)] bg-[var(--surface)]">
              {productResults.map((p) => <div key={p.name} className="cursor-pointer px-2 py-1 hover:bg-[var(--surface-3)]" onClick={() => { if (!items.includes(p.name)) setItems((cur) => rewardType === 'single_product' ? [p.name] : [...cur, p.name]); setProductSearch(''); }}>{p.name}</div>)}
            </div>
          )}
        </div>
      )}
      <button className="btn-primary text-sm" disabled={saving} onClick={submit}>{saving ? 'Creating…' : 'Create gift'}</button>
    </div>
  );
}
function ManageGiftsTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => giftsRepo.list({ firm, activeOnly: '0' }), [firm]);
  const [showForm, setShowForm] = useState(false);
  return (
    <div className="space-y-3">
      <button className="btn-primary text-sm" onClick={() => setShowForm((s) => !s)}>{showForm ? 'Close' : '+ New gift'}</button>
      {showForm && <CreateGiftForm firm={firm} onCreated={() => { setShowForm(false); reload(); }} />}
      {loading ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data ? null : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.rows.map((g: Gift) => (
            <div key={g.id} className={`card space-y-2 p-3 ${!g.active ? 'opacity-50' : ''}`}>
              <div className="flex items-start justify-between"><span className="text-sm font-semibold">{g.name}</span><span className="text-xs">{g.active ? 'Active' : 'Inactive'}</span></div>
              <div className="text-xs text-[var(--text-4)]">{g.reward_type === 'category' ? g.category_name : g.items.join(', ')}</div>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--accent-text)]">{g.points_cost} pts</span>
                <button className="btn-outline text-xs" onClick={async () => { await giftsRepo.update(g.id, { active: !g.active }); reload(); }}>{g.active ? 'Deactivate' : 'Reactivate'}</button>
              </div>
            </div>
          ))}
          {data.rows.length === 0 && <div className="col-span-full p-6 text-center text-sm text-[var(--text-4)]">No gifts created yet.</div>}
        </div>
      )}
    </div>
  );
}

function RedemptionRequestsTab({ firm }: { firm: string }) {
  const { data, loading, error, reload } = useAsync(() => giftsRepo.redemptions({ firm, all: '1' }), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!data) return null;
  const decide = async (id: number, decision: 'Approved' | 'Rejected') => { await giftsRepo.decide(id, decision); reload(); };
  const fulfil = async (id: number) => { await giftsRepo.fulfil(id); reload(); };
  return (
    <div className="card overflow-hidden p-0">
      <table className="w-full text-sm">
        <thead><tr className="border-b border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
          <th className="px-3 py-2">Requested</th><th className="px-2 py-2">Item</th><th className="px-2 py-2 text-right">Points</th><th className="px-2 py-2">Status</th><th className="px-2 py-2"></th>
        </tr></thead>
        <tbody>{data.rows.map((r: GiftRedemption) => (
          <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
            <td className="px-3 py-1.5 text-xs text-[var(--text-4)]">{r.requested_at.slice(0, 10)}</td>
            <td className="px-2 py-1.5">{r.chosen_item_name || '—'}</td>
            <td className="px-2 py-1.5 text-right tabular-nums">{r.points_spent}</td>
            <td className="px-2 py-1.5"><StatusChip status={r.status} /></td>
            <td className="px-2 py-1.5 space-x-2">
              {r.status === 'Requested' && (<><button className="text-xs text-emerald-600 dark:text-emerald-400" onClick={() => decide(r.id, 'Approved')}>Approve</button><button className="text-xs text-red-600 dark:text-red-400" onClick={() => decide(r.id, 'Rejected')}>Reject</button></>)}
              {r.status === 'Approved' && <button className="text-xs text-[var(--accent-text)]" onClick={() => fulfil(r.id)}>Mark fulfilled</button>}
            </td>
          </tr>
        ))}</tbody>
      </table>
      {data.rows.length === 0 && <div className="p-6 text-center text-sm text-[var(--text-4)]">No redemption requests yet.</div>}
    </div>
  );
}

export default function TaskMachinePage() {
  const { user, permissions } = useAuth();
  const canManageTasks = can(permissions, 'manageProductTasks');
  const canManageGifts = can(permissions, 'manageGifts');
  const firm = useFirm();
  const isAccounts = user?.role === 'Accountant';
  const canConfirm = user?.role === 'Admin' || isAccounts;
  const visibleTabs = ALL_TABS.filter((t) => {
    if (isAccounts) return t === 'Confirm new retailers';
    return (t !== 'Manage Tasks' || canManageTasks) && (t !== 'Confirm new retailers' || canConfirm) && (t !== 'Manage Gifts' && t !== 'Redemption Requests' || canManageGifts);
  });
  const [tab, setTab] = useState<Tab>(isAccounts ? 'Confirm new retailers' : canManageTasks ? 'Manage Tasks' : 'My Tasks');
  const companies = useApp((st) => st.companies);
  const firms = companies.map((c) => c.key).sort((a, b) => Number(/testing/i.test(a)) - Number(/testing/i.test(b)));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Task Machine</h1>
        <p className="text-sm text-[var(--text-4)]">Tasks earn points, redeemable for gifts: new buyers for a product, new retailers, retailers won back, quantities and values. Progress is counted from real Tally bills.</p>
      </div>
      <div className="flex flex-wrap gap-1 border-b border-[var(--border)]">
        {visibleTabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>{t}</button>
        ))}
      </div>
      {tab === 'My Tasks' && user && <MyTasks firm={firm} />}
      {tab === 'Leaderboard' && <LeaderboardTab firm={firm} />}
      {tab === 'Gift Store' && <GiftStoreTab firm={firm} />}
      {tab === 'Manage Tasks' && canManageTasks && <TaskBoard firm={firm} firms={firms} />}
      {tab === 'Confirm new retailers' && canConfirm && <ConfirmRetailers />}
      {tab === 'Manage Gifts' && canManageGifts && <ManageGiftsTab firm={firm} />}
      {tab === 'Redemption Requests' && canManageGifts && <RedemptionRequestsTab firm={firm} />}
    </div>
  );
}
