import React, { useEffect, useMemo, useState } from 'react';
import { pricingRepo } from '../../data/repositories/pricingRepo';
import { Loading } from '../../components/common/States';
import { ChartCard } from '../../components/charts/Charts';
import { IconClose } from '../../components/ui/Icons';
import {
  MoneyCell, PctCell, RiskBadgeGroup, PricingKpi, COST_METHOD_LABELS, ROUNDING_RULE_LABELS,
} from './PricingComponents';
import { CostWaterfallChart } from './CostWaterfallChart';
import type { PricingRow, CostMethod, RoundingRule, SimulateOverrides, SimulateResponse } from '../../types/pricing';

export function PriceSimulatorDrawer({ row, onClose }: { row: PricingRow; onClose: () => void }) {
  const [costMethod, setCostMethod] = useState<CostMethod | ''>(row.costMethod || '');
  const [freightPct, setFreightPct] = useState(String(row.freightPct ?? ''));
  const [additionalCost, setAdditionalCost] = useState(String(row.additionalCost ?? ''));
  const [bufferPct, setBufferPct] = useState(String(row.bufferPct ?? ''));
  const [targetMarginPct, setTargetMarginPct] = useState(String(row.targetMarginPct ?? ''));
  const [roundingRule, setRoundingRule] = useState<RoundingRule | ''>(row.roundingRule || '');
  const [newSellingPrice, setNewSellingPrice] = useState('');
  const [costIncreasePct, setCostIncreasePct] = useState('');
  const [costDecreasePct, setCostDecreasePct] = useState('');
  const [competitorPrice, setCompetitorPrice] = useState('');

  const [result, setResult] = useState<SimulateResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const overrides: SimulateOverrides = useMemo(() => ({
    costMethod: costMethod || undefined,
    freightPct: freightPct === '' ? undefined : Number(freightPct),
    additionalCost: additionalCost === '' ? undefined : Number(additionalCost),
    bufferPct: bufferPct === '' ? undefined : Number(bufferPct),
    targetMarginPct: targetMarginPct === '' ? undefined : Number(targetMarginPct),
    roundingRule: roundingRule || undefined,
    newSellingPrice: newSellingPrice === '' ? undefined : Number(newSellingPrice),
    costIncreasePct: costIncreasePct === '' ? undefined : Number(costIncreasePct),
    costDecreasePct: costDecreasePct === '' ? undefined : Number(costDecreasePct),
    competitorPrice: competitorPrice === '' ? undefined : Number(competitorPrice),
  }), [costMethod, freightPct, additionalCost, bufferPct, targetMarginPct, roundingRule, newSellingPrice, costIncreasePct, costDecreasePct, competitorPrice]);

  useEffect(() => {
    const t = setTimeout(async () => {
      setLoading(true); setError(null);
      try { setResult(await pricingRepo.simulate(row.id, overrides)); }
      catch (e: any) { setError(e.message || String(e)); }
      finally { setLoading(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [row.id, overrides]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-3xl flex-col bg-[var(--surface)] shadow-pop">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3">
          <div className="min-w-0">
            <p className="label">Price Simulator</p>
            <h3 className="font-semibold text-[var(--text)] break-words">{row.importedName}</h3>
          </div>
          <button className="btn-ghost shrink-0" onClick={onClose}><IconClose /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="card p-4">
            <p className="text-sm font-semibold text-[var(--text-2)] mb-3">Adjust Inputs</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <label className="text-xs">Cost Method
                <select className="input w-full mt-1" value={costMethod} onChange={(e) => setCostMethod(e.target.value as CostMethod)}>
                  {Object.entries(COST_METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="text-xs">Freight %<input className="input w-full mt-1" type="number" value={freightPct} onChange={(e) => setFreightPct(e.target.value)} /></label>
              <label className="text-xs">Additional ₹<input className="input w-full mt-1" type="number" value={additionalCost} onChange={(e) => setAdditionalCost(e.target.value)} /></label>
              <label className="text-xs">Buffer %<input className="input w-full mt-1" type="number" value={bufferPct} onChange={(e) => setBufferPct(e.target.value)} /></label>
              <label className="text-xs">Target Margin %<input className="input w-full mt-1" type="number" value={targetMarginPct} onChange={(e) => setTargetMarginPct(e.target.value)} /></label>
              <label className="text-xs">Rounding
                <select className="input w-full mt-1" value={roundingRule} onChange={(e) => setRoundingRule(e.target.value as RoundingRule)}>
                  {Object.entries(ROUNDING_RULE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="text-xs">New Selling Price ₹<input className="input w-full mt-1" type="number" value={newSellingPrice} onChange={(e) => setNewSellingPrice(e.target.value)} placeholder={String(row.sellingPrice)} /></label>
              <label className="text-xs">Cost Increase %<input className="input w-full mt-1" type="number" value={costIncreasePct} onChange={(e) => setCostIncreasePct(e.target.value)} /></label>
              <label className="text-xs">Cost Decrease %<input className="input w-full mt-1" type="number" value={costDecreasePct} onChange={(e) => setCostDecreasePct(e.target.value)} /></label>
              <label className="text-xs">Competitor Price ₹<input className="input w-full mt-1" type="number" value={competitorPrice} onChange={(e) => setCompetitorPrice(e.target.value)} /></label>
            </div>
          </div>

          {loading && <Loading label="Simulating…" />}
          {error && <p className="text-sm text-red-600">{error}</p>}

          {result && result.ok && (
            <>
              <div className={`rounded-xl border px-4 py-3 text-sm font-medium ${result.riskFlags.lossMaking ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300' : result.riskFlags.marginRisk ? 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-900/50 dark:bg-orange-950/30 dark:text-orange-300' : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300'}`}>
                {result.recommendation}
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <PricingKpi label="Current Margin" value={result.baseline.marginPct != null ? `${result.baseline.marginPct}%` : '—'} tone="ink" />
                <PricingKpi label="New Margin" value={result.simulated.newMargin != null ? `${result.simulated.newMargin}%` : '—'} tone={result.riskFlags.lossMaking ? 'red' : result.riskFlags.marginRisk ? 'orange' : 'green'} />
                <PricingKpi label="Profit / Unit Change" value={result.simulated.profitChange != null ? `₹${result.simulated.profitChange}` : '—'} tone={(result.simulated.profitChange || 0) >= 0 ? 'green' : 'red'} />
                <PricingKpi label="Est. Total Profit Change" value={result.simulated.profitTotalChange != null ? `₹${result.simulated.profitTotalChange.toLocaleString('en-IN')}` : '—'} tone={(result.simulated.profitTotalChange || 0) >= 0 ? 'green' : 'red'} />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <ChartCard title="Current Cost Bridge" height={220}>
                  <CostWaterfallChart waterfall={result.baseline.waterfall} sellingPrice={result.baseline.sellingPrice} />
                </ChartCard>
                <ChartCard title="Simulated Cost Bridge" height={220}>
                  <CostWaterfallChart waterfall={result.simulated.waterfall} sellingPrice={result.simulated.sellingPrice} />
                </ChartCard>
              </div>

              <div className="card p-4">
                <p className="text-sm font-semibold text-[var(--text-2)] mb-3">Detail</p>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-sm mb-3">
                  <div><p className="text-xs text-[var(--text-4)]">Safe Cost</p><MoneyCell value={result.simulated.safeCost} /></div>
                  <div><p className="text-xs text-[var(--text-4)]">Markup %</p><PctCell value={result.simulated.markupPct} /></div>
                  <div><p className="text-xs text-[var(--text-4)]">Required Price (target margin)</p><MoneyCell value={result.simulated.requiredPrice} /></div>
                  <div><p className="text-xs text-[var(--text-4)]">Suggested Price (rounded)</p><MoneyCell value={result.simulated.suggestedPrice} /></div>
                </div>
                {result.warnings.length > 0 && (
                  <ul className="space-y-1 text-xs text-[var(--text-3)] mb-3">{result.warnings.map((w, i) => <li key={i}>• {w}</li>)}</ul>
                )}
                <RiskBadgeGroup riskFlags={result.riskFlags} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
