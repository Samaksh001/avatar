import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { piRepo } from '../../data/repositories/productIntelligenceRepo';
import { Loading, ErrorState } from '../../components/common/States';
import { StatusBadge, ClassBadge, WarningBanners } from './PIComponents';
import { inr, ymdToDisplay, numFmt } from '../../utils/format';
import { IconClose, IconBox, IconSales, IconUsers, IconAlert } from '../../components/ui/Icons';
import type { PIStatus, PIWeeklyProduct } from '../../types/productIntelligence';
import { StatusCheckboxes } from './PIComponents';
import { PUSH_PRIORITY_OPTIONS, ALL_CLASSIFICATIONS } from './piConstants';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { retailerIdFor } from '../../mobile/retailerId';
import type { FirmSelection } from '../../types';
import { ProductSales } from '../../components/product/ProductSales';
import { PITaskButton, PITaskModal, piTaskKind, type PITaskKind, type PITaskTarget } from './PITaskButton';

const TABS = ['Overview', 'Sales History', 'Retailers', 'Stock', 'Intelligence', 'History'] as const;
type Tab = typeof TABS[number];

export function ProductDetailDrawer({
  productKey, firm, onClose, onSaved, weekly,
}: {
  productKey: string;
  firm: string;
  onClose: () => void;
  onSaved: () => void;
  weekly?: PIWeeklyProduct;
}) {
  const navigate = useNavigate();
  const { companies } = useApp();
  const [tab, setTab] = useState<Tab>('Overview');
  const [editing, setEditing] = useState(false);
  const [taskKind, setTaskKind] = useState<PITaskKind | null>(null);
  const [given, setGiven] = useState(false);

  const { data, loading, error, reload } = useAsync(
    () => piRepo.detail(firm, productKey),
    [productKey, firm],
  );

  if (loading) return (
    <DrawerShell onClose={onClose} title="Loading…">
      <Loading />
    </DrawerShell>
  );
  if (error || !data) return (
    <DrawerShell onClose={onClose} title="Error">
      <ErrorState error={error || 'No data'} onRetry={reload} />
    </DrawerShell>
  );

  const statuses: string[] = data.intelligence?.statuses || [];
  const computed: any = data.computed || {};
  const target: PITaskTarget = weekly || {
    tallyName: data.tally_name, displayName: data.display_name, classification: data.intelligence?.classification,
    statuses, currentStock: computed.currentStock, stockValue: computed.stockValue, retailerCount: computed.retailerCount, lastSaleDate: computed.lastSaleDate,
  };
  const canPush = weekly?.weeklyAction !== 'Do Not Push' && !statuses.includes('Do Not Push') && !statuses.includes('Complaint Issue');
  const canClear = (target.currentStock ?? 0) > 0;
  const suggested = piTaskKind(target);

  return (
    <>
    <DrawerShell onClose={onClose} title={data.display_name || data.tally_name}>
      {(canPush || canClear) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-4 py-2 text-xs">
          <span className="text-[var(--text-4)]">Hand it to someone:</span>
          {canPush && <PITaskButton kind="push" primary={suggested === 'push'} onClick={() => setTaskKind('push')} />}
          {canClear && <PITaskButton kind="clear" primary={suggested === 'clear'} onClick={() => setTaskKind('clear')} />}
          {given && <span className="text-emerald-700 dark:text-emerald-300">Task made. The salesman sees it in Tasks and on his phone.</span>}
        </div>
      )}
      { }
      <div className="flex gap-0.5 overflow-x-auto border-b border-[var(--border)] px-4">
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`shrink-0 px-3 py-2 text-sm font-medium transition-colors ${
              tab === t ? 'border-b-2 border-[var(--accent)] text-[var(--accent-text)]' : 'text-[var(--text-3)] hover:text-[var(--text)]'
            }`}>
            {t}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {tab === 'Overview' && <OverviewTab data={data} />}
        {tab === 'Sales History' && <ProductSales wide firm={firm as FirmSelection} item={data.tally_name} onShop={(shop, book) => navigate(`/retailer-360/${retailerIdFor(companies.find((c) => c.key === book || c.name === book)?.name || book, shop)}`)} />}
        {tab === 'Retailers' && <RetailersTab data={data} />}
        {tab === 'Stock' && <StockTab data={data} />}
        {tab === 'Intelligence' && (
          editing
            ? <EditIntelligenceTab data={data} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); onSaved(); }} />
            : <IntelligenceTab data={data} onEdit={() => setEditing(true)} />
        )}
        {tab === 'History' && <HistoryTab data={data} />}
      </div>
    </DrawerShell>
    {taskKind && <PITaskModal firm={firm} kind={taskKind} target={target} onClose={() => setTaskKind(null)} onCreated={() => setGiven(true)} />}
    </>
  );
}

function DrawerShell({ onClose, title, children }: { onClose: () => void; title: string; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-[var(--surface)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <h2 className="break-words text-sm font-semibold text-[var(--text)]">{title}</h2>
          <button onClick={onClose} className="btn-ghost p-1.5"><IconClose width={16} height={16} /></button>
        </div>
        <div className="flex flex-1 flex-col overflow-hidden">{children}</div>
      </div>
    </div>
  );
}

function OverviewTab({ data }: { data: any }) {
  const { intelligence, computed, meta } = data;
  return (
    <div className="space-y-4">
      <WarningBanners statuses={intelligence.statuses} />
      <div className="grid grid-cols-2 gap-3">
        <InfoCard label="Classification"><ClassBadge cls={intelligence.classification} /></InfoCard>
        <InfoCard label="Stock Group">{meta.directStockGroup || '—'}</InfoCard>
        <InfoCard label="Group Path"><span className="text-xs">{meta.stockGroupPath || '—'}</span></InfoCard>
        <InfoCard label="Category">{meta.category || '—'}</InfoCard>
        <InfoCard label="Unit">{meta.unit || '—'}</InfoCard>
        <InfoCard label="Last Sale">{ymdToDisplay(computed.lastSaleDate || '')}</InfoCard>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <StatCard label="Sales Value" value={inr(computed.salesValue)} />
        <StatCard label="Sales Qty" value={numFmt(computed.salesQty, 0)} />
        <StatCard label="Retailers" value={String(computed.retailerCount)} />
        <StatCard label="Current Stock" value={numFmt(computed.currentStock, 2)} />
        <StatCard label="Stock Value" value={inr(computed.stockValue)} />
        <StatCard label="Vouchers" value={String(computed.voucherCount)} />
      </div>
      {intelligence.statuses.length > 0 && (
        <div>
          <p className="label mb-2">Statuses</p>
          <div className="flex flex-wrap gap-1.5">
            {intelligence.statuses.map((s: PIStatus) => <StatusBadge key={s} status={s} />)}
          </div>
        </div>
      )}
    </div>
  );
}

function RetailersTab({ data }: { data: any }) {
  const retailers = data.retailers || [];
  if (!retailers.length) return <p className="text-sm text-[var(--text-4)] py-8 text-center">No retailer data found.</p>;
  return (
    <table className="w-full text-sm">
      <thead><tr className="border-b border-[var(--border)] text-left">
        <th className="label pb-2">Retailer</th>
        <th className="label pb-2 text-right">Qty</th>
        <th className="label pb-2 text-right">Value</th>
        <th className="label pb-2 text-right">Last Purchase</th>
      </tr></thead>
      <tbody>
        {retailers.map((r: any) => (
          <tr key={r.name} className="border-b border-[var(--border)]/50 hover:bg-[var(--surface-2)]">
            <td className="py-2 font-medium">{r.name}</td>
            <td className="py-2 text-right">{numFmt(r.qty, 0)}</td>
            <td className="py-2 text-right">{inr(r.value)}</td>
            <td className="py-2 text-right text-[var(--text-4)]">{ymdToDisplay(r.lastDate)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function StockTab({ data }: { data: any }) {
  const { computed, meta } = data;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <StatCard label="Current Stock" value={`${numFmt(computed.currentStock, 2)} ${meta.unit || ''}`} />
        <StatCard label="Stock Value" value={inr(computed.stockValue)} />
        <StatCard label="Purchase Qty" value={numFmt(computed.purchaseQty, 0)} />
        <StatCard label="Purchase Value" value={inr(computed.purchaseValue)} />
      </div>
    </div>
  );
}

const WEEKLY_ACTION_COLOR: Record<string, string> = {
  'Push This Week':      'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  'Watch':               'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
  'Hold':                'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  'Keep Range Only':     'bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  'Reorder Watch':       'bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300',
  'On order':            'bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300',
  'Clear Slowly':        'bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300',
  'Do Not Push':         'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  'Manual Review Needed':'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
};
const RISK_COLOR: Record<string, string> = {
  High:   'text-red-600 dark:text-red-400',
  Medium: 'text-amber-600 dark:text-amber-400',
  Low:    'text-emerald-600 dark:text-emerald-400',
};

function IntelligenceTab({ data, onEdit }: { data: any; onEdit: () => void }) {
  const { intelligence, weeklyScore } = data;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="label">Intelligence</p>
        <button className="btn-outline text-xs" onClick={onEdit}>Edit</button>
      </div>
      <WarningBanners statuses={intelligence.statuses} />

      {weeklyScore && (
        <div className="rounded-xl border border-[var(--border)] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="label">Weekly Recommendation</p>
            <span className="text-xs text-[var(--text-4)]">last 90 days basis</span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`chip font-semibold text-xs ${WEEKLY_ACTION_COLOR[weeklyScore.weeklyAction] || ''}`}>
              {weeklyScore.weeklyAction}
            </span>
            <span className="text-xs font-bold text-[var(--text-2)]">Score {weeklyScore.weeklyScore}/100</span>
            <span className={`text-xs font-medium ${RISK_COLOR[weeklyScore.riskLevel] || ''}`}>
              {weeklyScore.riskLevel} Risk
            </span>
            <span className="text-xs text-[var(--text-4)]">{weeklyScore.confidence} confidence</span>
          </div>
          <p className="text-xs text-[var(--text-3)]">{weeklyScore.weeklyReason}</p>
          <div className="flex items-center gap-2 pt-1 border-t border-[var(--border)]/60">
            <span className="label">Stock Pressure</span>
            <span className="text-xs text-[var(--text-2)]">{weeklyScore.stockPressure}</span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <InfoCard label="Classification"><ClassBadge cls={intelligence.classification} /></InfoCard>
        <InfoCard label="Push Priority">{intelligence.pushPriority}</InfoCard>
      </div>
      {intelligence.statuses.length > 0 && (
        <div><p className="label mb-2">Statuses</p>
          <div className="flex flex-wrap gap-1.5">{intelligence.statuses.map((s: PIStatus) => <StatusBadge key={s} status={s} />)}</div>
        </div>
      )}
      {intelligence.complaintReason && <InfoCard label="Complaint Reason">{intelligence.complaintReason}</InfoCard>}
      {intelligence.costIssueReason && <InfoCard label="Cost Issue">{intelligence.costIssueReason}</InfoCard>}
      {intelligence.productIssueReason && <InfoCard label="Product Issue">{intelligence.productIssueReason}</InfoCard>}
      {intelligence.sellingMarkets?.length > 0 && <InfoCard label="Selling Markets">{intelligence.sellingMarkets.join(', ')}</InfoCard>}
      {intelligence.weakMarkets?.length > 0 && <InfoCard label="Weak Markets">{intelligence.weakMarkets.join(', ')}</InfoCard>}
      {intelligence.avoidMarkets?.length > 0 && <InfoCard label="Avoid Markets">{intelligence.avoidMarkets.join(', ')}</InfoCard>}
      {intelligence.adminNotes && <InfoCard label="Admin Notes">{intelligence.adminNotes}</InfoCard>}
      {intelligence.aliases?.length > 0 && <InfoCard label="Aliases">{intelligence.aliases.join(', ')}</InfoCard>}
    </div>
  );
}

function EditIntelligenceTab({ data, onCancel, onSaved }: { data: any; onCancel: () => void; onSaved: () => void }) {
  const [cls, setCls] = useState(data.intelligence.classification);
  const [statuses, setStatuses] = useState<PIStatus[]>(data.intelligence.statuses);
  const [priority, setPriority] = useState(data.intelligence.pushPriority);
  const [complaintReason, setComplaintReason] = useState(data.intelligence.complaintReason);
  const [costReason, setCostReason] = useState(data.intelligence.costIssueReason);
  const [productReason, setProductReason] = useState(data.intelligence.productIssueReason);
  const [notes, setNotes] = useState(data.intelligence.adminNotes);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await piRepo.update(data.itemKey, {
        firm: data.firm,
        tallyName: data.tally_name,
        classification: cls,
        statuses,
        pushPriority: priority,
        complaintRisk: statuses.includes('Complaint Issue'),
        complaintReason,
        costIssueReason: costReason,
        productIssueReason: productReason,
        adminNotes: notes,
        sellingMarkets: data.intelligence.sellingMarkets,
        weakMarkets: data.intelligence.weakMarkets,
        avoidMarkets: data.intelligence.avoidMarkets,
        aliases: data.intelligence.aliases,
      });
      onSaved();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <Field label="Classification">
        <div className="flex gap-2">
          {ALL_CLASSIFICATIONS.map((c) => (
            <button key={c} onClick={() => setCls(c)}
              className={`chip cursor-pointer ${c === cls ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] hover:bg-[var(--surface-2)]'}`}>
              {c}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Push Priority">
        <select className="input" value={priority} onChange={(e) => setPriority(e.target.value)}>
          {PUSH_PRIORITY_OPTIONS.map((p) => <option key={p}>{p}</option>)}
        </select>
      </Field>
      <Field label="Statuses">
        <StatusCheckboxes selected={statuses} onChange={setStatuses} />
      </Field>
      {statuses.includes('Complaint Issue') && (
        <Field label="Complaint Reason">
          <textarea className="input w-full" rows={2} value={complaintReason} onChange={(e) => setComplaintReason(e.target.value)} placeholder="Describe the complaint issue…" />
        </Field>
      )}
      {statuses.includes('Cost Issue') && (
        <Field label="Cost Issue Reason">
          <textarea className="input w-full" rows={2} value={costReason} onChange={(e) => setCostReason(e.target.value)} placeholder="Describe the cost issue…" />
        </Field>
      )}
      {statuses.includes('Product Issue') && (
        <Field label="Product Issue Reason">
          <textarea className="input w-full" rows={2} value={productReason} onChange={(e) => setProductReason(e.target.value)} placeholder="Describe the product issue…" />
        </Field>
      )}
      <Field label="Admin Notes">
        <textarea className="input w-full" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Internal notes…" />
      </Field>
      <div className="flex gap-2 pt-2">
        <button className="btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        <button className="btn-outline" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function HistoryTab({ data }: { data: any }) {
  const history = data.history || [];
  if (!history.length) return <p className="text-sm text-[var(--text-4)] py-8 text-center">No history yet.</p>;
  return (
    <div className="space-y-2">
      {history.map((h: any) => (
        <div key={h.id} className="flex items-start gap-3 rounded-lg border border-[var(--border)] p-3 text-sm">
          <span className="chip bg-[var(--surface-3)] text-[var(--text-2)] shrink-0">{h.change_type}</span>
          <div className="flex-1 min-w-0">
            {h.old_value && <span className="text-[var(--text-4)] line-through mr-1">{h.old_value}</span>}
            {h.new_value && <span className="font-medium">{h.new_value}</span>}
          </div>
          <span className="text-xs text-[var(--text-4)] shrink-0">{h.changed_at?.slice(0, 10)}</span>
        </div>
      ))}
    </div>
  );
}

function InfoCard({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-[var(--border)] p-3">
      <p className="label mb-1">{label}</p>
      <div className="text-sm font-medium text-[var(--text)]">{children}</div>
    </div>
  );
}
function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[var(--border)] p-3">
      <p className="label mb-1">{label}</p>
      <p className="text-base font-bold text-[var(--text)]">{value}</p>
    </div>
  );
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="label">{label}</p>
      {children}
    </div>
  );
}
