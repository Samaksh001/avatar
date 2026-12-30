import { BillDetails } from '../../components/records/BillDetails';
import React, { useEffect, useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { reportService } from '../../services';
import { Loading, ErrorState } from '../../components/common/States';
import { DataTable } from '../../components/tables/DataTable';
import { SearchBox } from '../../components/filters/Filters';
import { IconClose, IconArrow } from '../../components/ui/Icons';
import { inrFull, ymdToShort } from '../../utils/format';
import {
  MoneyCell, PctCell, RiskBadge, RiskBadgeGroup, MatchConfidenceBadge, MatchMethodLabel, ReviewStatusBadge, FormulaTag,
} from './PricingComponents';
import { CostWaterfallChart } from './CostWaterfallChart';
import type { PricingRow, MatchCandidate, ReviewDecision } from '../../types/pricing';

const SUB_TABS = [
  'Overview', 'Excel Row Data', 'Tally Match', 'Purchase History', 'Cost Build-up',
  'Margin Analysis', 'Price History', 'Manual Review', 'Product Intelligence', 'Audit Log',
] as const;
type SubTab = typeof SUB_TABS[number];

export function ProductDetailDrawer({ row, firm, onClose, onReload, initialTab }: { row: PricingRow | null; firm: string; onClose: () => void; onReload: () => void; initialTab?: SubTab }) {
  const [subTab, setSubTab] = useState<SubTab>(initialTab || 'Overview');
  useEffect(() => { setSubTab(initialTab || 'Overview'); }, [row?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!row) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-3xl flex-col bg-[var(--surface)] shadow-pop">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div className="min-w-0">
            <p className="label">Product Detail</p>
            <h3 className="font-semibold text-[var(--text)] break-words">{row.importedName}</h3>
            {row.productCode && <p className="text-xs text-[var(--text-4)]">{row.productCode}</p>}
          </div>
          <button className="btn-ghost shrink-0" onClick={onClose}><IconClose /></button>
        </div>
        <div className="flex gap-0.5 overflow-x-auto border-b border-[var(--border)] px-2">
          {SUB_TABS.map((t) => (
            <button key={t} onClick={() => setSubTab(t)}
              className={`shrink-0 px-2.5 py-2 text-xs font-medium transition-colors ${subTab === t ? 'border-b-2 border-[var(--accent)] text-[var(--accent-text)]' : 'text-[var(--text-3)] hover:text-[var(--text)]'}`}>
              {t}
            </button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          {subTab === 'Overview' && <OverviewTab row={row} />}
          {subTab === 'Excel Row Data' && <ExcelRowDataTab row={row} />}
          {subTab === 'Tally Match' && <TallyMatchTab row={row} firm={firm} onReload={onReload} />}
          {subTab === 'Purchase History' && <PurchaseHistoryTab row={row} />}
          {subTab === 'Cost Build-up' && <CostBuildupTab row={row} />}
          {subTab === 'Margin Analysis' && <MarginAnalysisTab row={row} />}
          {subTab === 'Price History' && <PriceHistoryTab row={row} />}
          {subTab === 'Manual Review' && <ManualReviewSubTab row={row} onReload={onReload} />}
          {subTab === 'Product Intelligence' && <ProductIntelligenceTab row={row} />}
          {subTab === 'Audit Log' && <AuditLogSubTab row={row} />}
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, formula }: { label: string; value: React.ReactNode; formula?: string }) {
  return <div><p className="label">{label}{formula && <FormulaTag hint={formula} />}</p><p className="font-medium text-[var(--text)]">{value ?? '—'}</p></div>;
}
function Grid({ children }: { children: React.ReactNode }) { return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 text-sm">{children}</div>; }
function Section({ title, children }: { title: string; children: React.ReactNode }) { return <div className="space-y-2"><p className="text-sm font-semibold text-[var(--text-2)]">{title}</p>{children}</div>; }

function OverviewTab({ row }: { row: PricingRow }) {
  return (
    <div className="space-y-5">
      <Section title="Product">
        <Grid>
          <Field label="Code" value={row.productCode} />
          <Field label="Category" value={row.category} />
          <Field label="Classification" value={row.classification} />
          <Field label="Unit" value={row.unit} />
          <Field label="HSN" value={row.hsnCode} />
          <Field label="GST %" value={row.gstRate} />
        </Grid>
      </Section>
      <Section title="Pricing">
        <Grid>
          <Field label="Selling Price" value={<MoneyCell value={row.sellingPrice} />} />
          <Field label="MRP" value={<MoneyCell value={row.mrp} />} />
          <Field label="Dealer Price" value={<MoneyCell value={row.dealerPrice} />} />
          <Field label="Distributor Price" value={<MoneyCell value={row.distributorPrice} />} />
          <Field label="Safe Cost" value={<MoneyCell value={row.safeCost} />} formula="Selected purchase cost + freight + additional + packing + handling + buffer." />
          <Field label="Margin %" value={<PctCell value={row.marginPct} goodAbove={(row.targetMarginPct || 25) + 15} warnAbove={row.targetMarginPct || 25} />} />
        </Grid>
      </Section>
      <Section title="Match & Status">
        <Grid>
          <Field label="Matched Tally Item" value={row.matchedTallyName || 'Unmatched'} />
          <Field label="Confidence" value={<MatchConfidenceBadge value={row.matchConfidence} />} />
          <Field label="Method" value={<MatchMethodLabel value={row.matchMethod} />} />
          <Field label="Decision" value={<ReviewStatusBadge status={row.decision} />} />
        </Grid>
      </Section>
      <Section title="Risk">
        <RiskBadgeGroup riskFlags={row.riskFlags} marginPct={row.marginPct} targetMarginPct={row.targetMarginPct} />
        {row.reviewReasons.length > 0 && (
          <ul className="space-y-0.5 text-xs text-[var(--text-3)] mt-2">{row.reviewReasons.map((r, i) => <li key={i}>• {r}</li>)}</ul>
        )}
      </Section>
    </div>
  );
}

function ExcelRowDataTab({ row }: { row: PricingRow }) {
  const extraEntries = Object.entries(row.extraColumns || {});
  return (
    <div className="space-y-5">
      <Section title="Mapped Fields (used in calculations)">
        <Grid>
          <Field label="Product Code" value={row.productCode} />
          <Field label="Product Name" value={row.importedName} />
          <Field label="Category" value={row.category} />
          <Field label="Unit" value={row.unit} />
          <Field label="MRP" value={row.mrp} />
          <Field label="Selling Price" value={row.sellingPrice} />
          <Field label="Dealer Price" value={row.dealerPrice} />
          <Field label="Distributor Price" value={row.distributorPrice} />
          <Field label="Base Cost (imported)" value={row.baseCostImported} />
          <Field label="HSN Code" value={row.hsnCode} />
          <Field label="GST Rate %" value={row.gstRate} />
          <Field label="Remarks" value={row.remarks} />
        </Grid>
      </Section>
      <Section title={`Original Excel Columns Not Used in Calculations (${extraEntries.length})`}>
        {extraEntries.length === 0 ? (
          <p className="text-xs text-[var(--text-4)]">Every column from the source file was mapped to a pricing field — nothing left over.</p>
        ) : (
          <Grid>{extraEntries.map(([k, v]) => <Field key={k} label={k} value={String(v ?? '') || '—'} />)}</Grid>
        )}
      </Section>
    </div>
  );
}

function TallyMatchTab({ row, firm, onReload }: { row: PricingRow; firm: string; onReload: () => void }) {
  const [editing, setEditing] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MatchCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = async (q: string) => {
    setQuery(q); setLoading(true);
    try { setResults(await pricingRepo.matchCandidates({ firm, search: q })); } finally { setLoading(false); }
  };
  const pick = async (c: MatchCandidate) => {
    setSaving(true); setError(null);
    try {
      const res = await pricingRepo.saveManualMatch({ rowId: row.id, firm, productCode: row.productCode || undefined, importedName: row.importedName, matchedItemKey: c.itemKey, matchedTallyName: c.tallyName, updatedBy: 'admin' });
      if (!res.ok) throw new Error(res.error || 'Could not save match');
      setEditing(false); onReload();
    } catch (e: any) { setError(e.message || String(e)); } finally { setSaving(false); }
  };

  return (
    <div className="space-y-5">
      <Section title="Current Match">
        <Grid>
          <Field label="Matched Tally Item" value={row.matchedTallyName || 'Unmatched'} />
          <Field label="Firm" value={row.matchedFirm} />
          <Field label="Confidence" value={<MatchConfidenceBadge value={row.matchConfidence} />} />
          <Field label="Method" value={<MatchMethodLabel value={row.matchMethod} />} />
          <Field label="Classification" value={row.classification} />
          <Field label="Statuses" value={row.statuses.length ? row.statuses.join(', ') : '—'} />
        </Grid>
      </Section>
      {row.matchMethod === 'multiple_matches' && (
        <div className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-700 dark:border-orange-900/50 dark:bg-orange-950/30 dark:text-orange-300">
          Multiple Tally items matched this product with no code to disambiguate. Pick the correct one below.
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!editing ? (
        <button className="btn-outline text-xs" onClick={() => { setEditing(true); setResults([]); setQuery(''); }}>Change match</button>
      ) : (
        <Section title="Search Tally Stock Items">
          <div className="w-72"><SearchBox value={query} onChange={search} placeholder="Search Tally stock items…" /></div>
          {loading && <p className="text-xs text-[var(--text-4)]">Searching…</p>}
          <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto">
            {results.length === 0 && <span className="text-xs text-[var(--text-4)]">No candidates — try a different search.</span>}
            {results.map((c) => (
              <button key={`${c.firm}::${c.itemKey}`} disabled={saving} onClick={() => pick(c)}
                className="chip cursor-pointer text-xs border border-[var(--border)] hover:bg-[var(--accent-soft)]">
                {c.tallyName} <span className="text-[var(--text-4)]">({c.firm}{c.classification ? `, ${c.classification}` : ''})</span>
              </button>
            ))}
          </div>
          <p className="text-[11px] text-[var(--text-4)]">Picking a match here is remembered for future imports of this product, and immediately applied to this row.</p>
        </Section>
      )}
    </div>
  );
}

function PurchaseHistoryTab({ row }: { row: PricingRow }) {
  const [openVoucherId, setOpenVoucherId] = useState<{ firm: string; id: number } | null>(null);
  if (openVoucherId) return <VoucherPeek firm={openVoucherId.firm} id={openVoucherId.id} onBack={() => setOpenVoucherId(null)} />;
  return (
    <div className="space-y-4">
      <Grid>
        <Field label="Cost Method" value={row.costMethodLabel} />
        <Field label="Selected Cost" value={<MoneyCell value={row.selectedCost} />} />
        <Field label="Purchases Found" value={row.purchaseEventCount} />
        <Field label="Cost Change %" value={row.costChangePct != null ? `${row.costChangePct > 0 ? '+' : ''}${row.costChangePct}%` : '—'} />
      </Grid>
      <DataTable
        rowKey={(r: any, i: number) => `${r.voucherNo}-${i}`}
        rows={row.purchaseHistory}
        columns={[
          { key: 'date', header: 'Date', render: (r: any) => ymdToShort(r.date) },
          { key: 'supplier', header: 'Supplier' },
          { key: 'voucherType', header: 'Type' },
          { key: 'voucherNo', header: 'Voucher #' },
          { key: 'qty', header: 'Qty', align: 'right' },
          { key: 'rate', header: 'Rate', align: 'right', render: (r: any) => <MoneyCell value={r.rate} /> },
          { key: 'amount', header: 'Amount', align: 'right', render: (r: any) => <MoneyCell value={r.amount} /> },
          { key: 'firm', header: 'Firm' },
          {
            key: '_open', header: '', sortable: false,
            render: (r: any) => r.voucherId != null ? <button className="btn-ghost text-xs" onClick={() => setOpenVoucherId({ firm: r.firm, id: r.voucherId })}>View voucher →</button> : null,
          },
        ]}
      />
      {row.purchaseHistory.length === 0 && <p className="text-sm text-[var(--text-4)]">No purchase history found for this matched Tally item.</p>}
    </div>
  );
}

function VoucherPeek({ firm, id, onBack }: { firm: string; id: number; onBack: () => void }) {
  const { data, loading, error } = useAsync(() => reportService.voucherDetail(firm, id), [firm, id]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} />;
  if (!data?.voucher) return <p className="text-[var(--text-4)]">Voucher not found.</p>;
  const v = data.voucher;
  return (
    <div className="space-y-4">
      <button className="btn-ghost text-sm" onClick={onBack}><IconArrow className="rotate-180" width={15} height={15} /> Back to purchase history</button>
      <Grid>
        <Field label="Voucher #" value={v.no} /><Field label="Type" value={v.type} /><Field label="Date" value={ymdToShort(v.date)} />
        <Field label="Party" value={v.party} /><Field label="Firm" value={v.firm} /><Field label="Amount" value={inrFull(v.mag)} />
      </Grid>
      {v.narration && <p className="rounded-lg bg-[var(--surface-2)] p-2 text-sm text-[var(--text-2)]">{v.narration}</p>}
      {data.bill && <BillDetails detail={data} />}
      {!data.bill && data.items.length > 0 && (
        <DataTable rows={data.items} columns={[
          { key: 'name', header: 'Item' },
          { key: 'qty', header: 'Qty', align: 'right', render: (r: any) => `${r.qty} ${r.unit || ''}` },
          { key: 'rate', header: 'Rate', align: 'right', render: (r: any) => inrFull(r.rate) },
          { key: 'amount', header: 'Amount', align: 'right', render: (r: any) => inrFull(r.amount) },
        ]} />
      )}
    </div>
  );
}

function CostBuildupTab({ row }: { row: PricingRow }) {
  const waterfall = { selectedCost: row.selectedCost, freightAmount: row.freightAmount, additionalCost: row.additionalCost, packingCost: row.packingCost, handlingCost: row.handlingCost, bufferAmount: row.bufferAmount, safeCost: row.safeCost };
  return (
    <div className="space-y-4">
      <Grid>
        <Field label="Latest Purchase Cost" value={<MoneyCell value={row.latestPurchaseCost} />} />
        <Field label="Latest Purchase Date" value={row.latestPurchaseDate} />
        <Field label="Latest Supplier" value={row.latestSupplier} />
        <Field label="Weighted Avg ×3" value={<MoneyCell value={row.weightedAvgLast3} />} />
        <Field label="Weighted Avg ×5" value={<MoneyCell value={row.weightedAvgLast5} />} />
        <Field label="Highest Recent" value={<MoneyCell value={row.highestRecentCost} />} />
        <Field label="Manual Locked Cost" value={<MoneyCell value={row.manualLockedCost} />} />
        <Field label="Cost Unknown" value={row.costUnknown ? 'Yes' : 'No'} />
      </Grid>
      <div>
        <p className="text-sm font-semibold text-[var(--text-2)] mb-2">Cost Bridge <FormulaTag hint="Safe Cost = Selected Cost + Freight + Additional + Packing + Handling + Buffer (buffer compounds on the running subtotal)." /></p>
        <div style={{ height: 220 }}><CostWaterfallChart waterfall={waterfall} sellingPrice={row.sellingPrice} /></div>
      </div>
      <Grid>
        <Field label="Freight" value={`${row.freightPct}% (₹${row.freightAmount ?? '—'})`} />
        <Field label="Additional ₹" value={row.additionalCost} />
        <Field label="Packing ₹" value={row.packingCost} />
        <Field label="Handling ₹" value={row.handlingCost} />
        <Field label="Buffer %" value={`${row.bufferPct}% (₹${row.bufferAmount ?? '—'})`} />
        <Field label="Locked" value={row.isLocked ? 'Yes — manual cost wins' : 'No'} />
      </Grid>
    </div>
  );
}

function MarginAnalysisTab({ row }: { row: PricingRow }) {
  return (
    <div className="space-y-4">
      <Grid>
        <Field label="Margin %" value={<PctCell value={row.marginPct} goodAbove={(row.targetMarginPct || 25) + 15} warnAbove={row.targetMarginPct || 25} />} formula="(Selling Price − Safe Cost) ÷ Selling Price × 100" />
        <Field label="Markup %" value={<PctCell value={row.markupPct} />} formula="(Selling Price − Safe Cost) ÷ Safe Cost × 100" />
        <Field label="Target Margin %" value={row.targetMarginPct} />
        <Field label="Required Selling Price" value={<MoneyCell value={row.requiredSellingPrice} />} formula="Safe Cost ÷ (1 − Target Margin %)" />
        <Field label="Price Gap" value={row.priceChangeNeeded != null ? <MoneyCell value={row.priceChangeNeeded} /> : '—'} />
        <Field label="Est. Profit / Unit" value={<MoneyCell value={row.estimatedProfitPerUnit} />} />
        <Field label="Sales Qty (range)" value={row.salesQty} />
        <Field label="Sales Value (range)" value={<MoneyCell value={row.salesValue} />} />
        <Field label="Est. Total Profit" value={<MoneyCell value={row.estimatedTotalProfit} />} formula="Sales Qty × (Selling Price − Safe Cost) over the selected date range." />
        <Field label="Contribution %" value={row.contributionPct != null ? `${row.contributionPct}%` : '—'} />
        <Field label="Last Sale Date" value={row.lastSaleDate} />
      </Grid>
      {row.safeCost == null && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
          Cost Missing — margin cannot be calculated without a usable cost. Set a cost method with purchase history, or a manual locked cost, in Cost Engine.
        </div>
      )}
      {row.matchedItemKey && <CompetitorPriceNote row={row} />}
    </div>
  );
}

function CompetitorPriceNote({ row }: { row: PricingRow }) {
  const { data, loading, reload } = useAsync(() => pricingRepo.competitors({ itemKey: row.matchedItemKey || undefined }), [row.matchedItemKey]);
  const [brand, setBrand] = useState('');
  const [price, setPrice] = useState('');
  const [saving, setSaving] = useState(false);

  const add = async () => {
    if (!row.matchedItemKey || !price) return;
    setSaving(true);
    try {
      await pricingRepo.addCompetitor({ itemKey: row.matchedItemKey, firm: row.matchedFirm || row.firm, competitorBrand: brand || undefined, competitorPrice: Number(price) });
      setBrand(''); setPrice(''); reload();
    } finally { setSaving(false); }
  };
  const remove = async (id: number) => { await pricingRepo.deleteCompetitor(id); reload(); };

  return (
    <Section title="Competitor Prices (manual notes)">
      {loading ? <p className="text-xs text-[var(--text-4)]">Loading…</p> : (data || []).length === 0 ? (
        <p className="text-xs text-[var(--text-4)]">No competitor prices noted for this product yet.</p>
      ) : (
        <div className="space-y-1">
          {(data || []).map((c) => (
            <div key={c.id} className="flex items-center justify-between text-xs border border-[var(--border)] rounded-lg px-2.5 py-1.5">
              <span>{c.competitor_brand || 'Unknown brand'} — <strong><MoneyCell value={c.competitor_price} /></strong>{c.market ? ` (${c.market})` : ''}</span>
              <button className="btn-ghost text-xs" onClick={() => remove(c.id)}>Delete</button>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-center gap-1.5 mt-2">
        <input className="input text-xs w-32" placeholder="Brand" value={brand} onChange={(e) => setBrand(e.target.value)} />
        <input className="input text-xs w-24" type="number" placeholder="Price ₹" value={price} onChange={(e) => setPrice(e.target.value)} />
        <button className="btn-outline text-xs" disabled={saving || !price} onClick={add}>{saving ? 'Saving…' : 'Add'}</button>
      </div>
    </Section>
  );
}

function PriceHistoryTab({ row }: { row: PricingRow }) {
  return (
    <div className="space-y-4">
      <Grid>
        <Field label="Current Selling Price" value={<MoneyCell value={row.sellingPrice} />} />
        <Field label="Previous Selling Price" value={row.previousSellingPrice != null ? <MoneyCell value={row.previousSellingPrice} /> : 'No prior active version'} />
        <Field label="Change" value={row.priceChangeValue != null ? <MoneyCell value={row.priceChangeValue} /> : '—'} />
        <Field label="Change %" value={row.priceChangePct != null ? `${row.priceChangePct > 0 ? '+' : ''}${row.priceChangePct}%` : '—'} />
      </Grid>
      <p className="text-xs text-[var(--text-4)]">
        Compared against this product's price in the firm's previously Active version at the time this row was matched. For the full
        version-by-version comparison across every import, use Version History → Compare Two Versions.
      </p>
    </div>
  );
}

function ManualReviewSubTab({ row, onReload }: { row: PricingRow; onReload: () => void }) {
  const [note, setNote] = useState(row.decisionNote || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: ReviewDecision) => {
    setBusy(true); setError(null);
    try {
      const res = await pricingRepo.decide({ versionId: row.versionId, rowId: row.id, decision, note: note || undefined, decidedBy: 'admin' });
      if (!res.ok) throw new Error(res.error || 'Could not save decision');
      onReload();
    } catch (e: any) { setError(e.message || String(e)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <Grid>
        <Field label="Decision" value={<ReviewStatusBadge status={row.decision} />} />
        <Field label="Risk Score" value={<span className={`font-bold ${row.riskScore >= 50 ? 'text-red-600' : row.riskScore >= 25 ? 'text-amber-600' : 'text-[var(--text-3)]'}`}>{row.riskScore}</span>} />
        <Field label="Needs Review" value={row.manualReviewRequired ? 'Yes' : 'No'} />
      </Grid>
      <Section title="Why">
        {row.reviewReasons.length === 0 ? <p className="text-xs text-[var(--text-4)]">No issues flagged.</p> : (
          <ul className="space-y-1 text-sm text-[var(--text-2)]">{row.reviewReasons.map((r, i) => <li key={i}>• {r}</li>)}</ul>
        )}
      </Section>
      <RiskBadgeGroup riskFlags={row.riskFlags} marginPct={row.marginPct} targetMarginPct={row.targetMarginPct} />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <textarea className="input w-full" rows={2} placeholder="Optional note…" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex flex-wrap gap-1.5">
        {(['Approved', 'Rejected', 'Ignored', 'Needs Review', 'Locked'] as ReviewDecision[]).map((d) => (
          <button key={d} disabled={busy} onClick={() => decide(d)}
            className={`chip cursor-pointer text-xs ${row.decision === d ? 'bg-[var(--accent)] text-white' : 'border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--surface-2)]'}`}>
            {d}
          </button>
        ))}
      </div>
    </div>
  );
}

function ProductIntelligenceTab({ row }: { row: PricingRow }) {
  return (
    <div className="space-y-4">
      <Grid>
        <Field label="Classification" value={row.classification} />
        <Field label="Statuses" value={row.statuses.length ? row.statuses.join(', ') : 'None'} />
        <Field label="Sales Qty (range)" value={row.salesQty} />
        <Field label="Sales Value (range)" value={<MoneyCell value={row.salesValue} />} />
        <Field label="Last Sale Date" value={row.lastSaleDate || '—'} />
        <Field label="Push Allowed" value={row.pushAllowed || '—'} />
        <Field label="Push Severity" value={row.pushSeverity || '—'} />
      </Grid>
      {(row.statuses.includes('Do Not Push') || row.statuses.includes('Cost Issue') || row.statuses.includes('Complaint Issue') || row.statuses.includes('Product Issue')) && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
          This product carries a Product Intelligence flag that affects pricing decisions — confirm before approving any price change.
        </div>
      )}
    </div>
  );
}

function AuditLogSubTab({ row }: { row: PricingRow }) {
  const { data, loading, error } = useAsync(() => pricingRepo.auditLog({ rowId: row.id }), [row.id]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} />;
  const rows = data || [];
  if (rows.length === 0) return <p className="text-sm text-[var(--text-4)]">No edits recorded for this row yet.</p>;
  return (
    <DataTable
      rowKey={(r: any) => String(r.id)}
      rows={rows}
      initialSort={[{ id: 'changed_at', desc: true }]}
      columns={[
        { key: 'changed_at', header: 'When', render: (r: any) => new Date(r.changed_at).toLocaleString('en-IN') },
        { key: 'change_type', header: 'Type', render: (r: any) => <RiskBadge tone={r.change_type === 'lock' ? 'purple' : r.change_type === 'unlock' ? 'gray' : 'blue'} label={r.change_type} /> },
        { key: 'field', header: 'Field' },
        { key: 'old_value', header: 'Old Value' },
        { key: 'new_value', header: 'New Value' },
        { key: 'changed_by', header: 'By' },
      ]}
    />
  );
}
