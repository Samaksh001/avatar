import React, { useMemo } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell } from 'recharts';
import { inr } from '../../utils/format';
import type { CostWaterfall } from '../../types/pricing';

interface Step { name: string; base: number; delta: number; fill: string; isTotal?: boolean }

export function CostWaterfallChart({ waterfall, sellingPrice }: { waterfall: CostWaterfall; sellingPrice: number | null }) {
  const steps = useMemo<Step[]>(() => {
    const cost = waterfall.selectedCost || 0;
    const freight = waterfall.freightAmount || 0;
    const additional = waterfall.additionalCost || 0;
    const packing = waterfall.packingCost || 0;
    const handling = waterfall.handlingCost || 0;
    const buffer = waterfall.bufferAmount || 0;
    const safeCost = waterfall.safeCost ?? (cost + freight + additional + packing + handling + buffer);
    let cum = 0;
    const flow: Step[] = [];
    const add = (name: string, delta: number, fill: string) => { flow.push({ name, base: cum, delta, fill }); cum += delta; };
    add('Cost', cost, '#64748b');
    add('+Freight', freight, '#5d87f9');
    add('+Additional', additional, '#f59e0b');
    add('+Packing', packing, '#8b5cf6');
    add('+Handling', handling, '#14b8a6');
    add('+Buffer', buffer, '#a855f7');
    flow.push({ name: 'Safe Cost', base: 0, delta: safeCost, fill: '#1e293b', isTotal: true });
    if (sellingPrice != null) {
      flow.push({ name: 'Selling Price', base: 0, delta: sellingPrice, fill: sellingPrice >= safeCost ? '#10b981' : '#ef4444', isTotal: true });
    }
    return flow;
  }, [waterfall, sellingPrice]);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={steps} margin={{ left: 4, right: 8, top: 8 }}>
        <CartesianGrid vertical={false} stroke="#eef0f5" />
        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#8590a8' }} axisLine={false} tickLine={false} interval={0} angle={-15} textAnchor="end" height={50} />
        <YAxis tick={{ fontSize: 11, fill: '#8590a8' }} axisLine={false} tickLine={false} tickFormatter={(v) => inr(v)} />
        <Tooltip
          cursor={{ fill: 'rgba(39,72,232,.06)' }}
          formatter={(value: any, key: any) => (key === 'delta' ? [inr(Number(value)), 'Amount'] : [null, null])}
          labelFormatter={(label) => label}
        />
        <Bar dataKey="base" stackId="wf" fill="transparent" isAnimationActive={false} />
        <Bar dataKey="delta" stackId="wf" radius={[4, 4, 0, 0]} isAnimationActive={false}>
          {steps.map((s, i) => <Cell key={i} fill={s.fill} stroke={s.isTotal ? s.fill : undefined} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
