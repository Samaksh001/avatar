import React, { useState } from 'react';
import { useAsync } from '../../app/useAsync';
import { reportService } from '../../services';
import { inr, inrExact, isRegister, numFmt, pct } from '../../utils/format';
import type { AdvFilter, DateRange, FactKind, FirmSelection, GroupRow } from '../../types';

export interface SubGroupRowsProps {
  firm: FirmSelection;
  range: DateRange | null;
  fact: FactKind;
  filters: AdvFilter[];
  group: string;
  parentAmount: number;
  showQty?: boolean;
  onOpenShop?: (name: string) => void;
  depth?: number;
  kind?: 'ledger' | 'stock';
  exclude?: string[];
}

const key = (s: string) => String(s || '').trim().toLowerCase();

interface Line { name: string; amount: number; qty: number; vouchers: number; group: boolean }

export function SubGroupRows({ firm, range, fact, filters, group, parentAmount, showQty, onOpenShop, depth = 0, kind = 'ledger', exclude = [] }: SubGroupRowsProps) {
  const stock = kind === 'stock';
  const inside: AdvFilter[] = [...filters, { field: stock ? 'stockGroupAny' : 'ledgerGroupAny', values: [group] }];
  const skip = new Set(exclude.map(key)); skip.delete(key(group));
  const { data, loading, error } = useAsync(async () => {
    const byPath = await reportService.grouped({ firm, range, fact, groupBy: stock ? 'stockGroupPath' : 'ledgerGroupPath', valueMode: 'amount', filters: inside });
    const groups = new Map<string, Line>();
    let direct = false;
    for (const r of byPath.rows as GroupRow[]) {
      const parts = String(r.name).split(' / ').map((s) => s.trim());
      const at = parts.findIndex((p) => key(p) === key(group));
      const child = at >= 0 ? parts[at + 1] : undefined;
      if (!child || skip.has(key(child))) { if (!child) direct = true; continue; }
      const g = groups.get(key(child)) || { name: child, amount: 0, qty: 0, vouchers: 0, group: true };
      g.amount += r.amount; g.qty += r.qty || 0; g.vouchers += r.voucherCount || 0;
      groups.set(key(child), g);
    }
    let shops: Line[] = [];
    if (direct) {
      const byShop = await reportService.grouped({ firm, range, fact, groupBy: stock ? 'stockItem' : 'ledger', valueMode: 'amount', filters: [...filters, { field: stock ? 'directStockGroup' : 'directLedgerGroup', values: [group] }] });
      shops = (byShop.rows as GroupRow[]).map((r) => ({ name: r.name, amount: r.amount, qty: r.qty || 0, vouchers: r.voucherCount || 0, group: false }));
    }
    const sort = (a: Line, b: Line) => b.amount - a.amount;
    return { groups: [...groups.values()].sort(sort), shops: shops.sort(sort) };
  }, [firm, range, fact, JSON.stringify(filters), group, kind, exclude.join('|')]);

  if (loading) return <div className="px-3 py-2 text-[length:var(--t-sm)] text-[var(--text-4)]">Opening {group}…</div>;
  if (error) return <div className="px-3 py-2 text-[length:var(--t-sm)] text-[var(--danger,#c0392b)]">Could not open {group}: {String((error as any)?.message || error)}</div>;
  if (!data) return null;
  const lines = [...data.groups, ...data.shops];
  if (!lines.length) return <div className="px-3 py-2 text-[length:var(--t-sm)] text-[var(--text-4)]">Nothing inside {group} for these filters.</div>;
  const sum = lines.reduce((a, l) => a + l.amount, 0);
  const money = isRegister(fact) ? inrExact : inr;

  return (
    <div className={depth ? '' : 'rounded-[var(--r-md)] border bg-[var(--surface)]'} style={depth ? undefined : { borderColor: 'var(--border)' }}>
      {depth === 0 && (
        <div className="flex items-baseline justify-between gap-3 border-b px-3 py-2 text-[length:var(--t-tiny)] text-[var(--text-4)]" style={{ borderColor: 'var(--border-soft, var(--border))' }}>
          <span>Inside <b className="text-[var(--text-2)]">{group}</b> · {data.groups.length ? `${data.groups.length} group${data.groups.length > 1 ? 's' : ''}` : ''}{data.groups.length && data.shops.length ? ' and ' : ''}{data.shops.length ? `${data.shops.length} ${stock ? 'item' : 'shop'}${data.shops.length > 1 ? 's' : ''} directly in it` : ''}</span>
          <span className="tabular-nums">adds up to {money(sum)}{Math.abs(sum - parentAmount) > 1 ? ` (row shows ${money(parentAmount)})` : ''}</span>
        </div>
      )}
      <table className="w-full text-[length:var(--t-sm)]">
        <tbody>
          {lines.map((l) => <Row key={(l.group ? 'g:' : 's:') + l.name} line={l} parentAmount={parentAmount} depth={depth} showQty={showQty}
            sub={{ firm, range, fact, filters, onOpenShop, kind }} />)}
        </tbody>
      </table>
    </div>
  );
}

function Row({ line, parentAmount, depth, showQty, sub }: { line: Line; parentAmount: number; depth: number; showQty?: boolean; sub: Omit<SubGroupRowsProps, 'group' | 'parentAmount'> }) {
  const [open, setOpen] = useState(false);
  const share = parentAmount ? (line.amount / parentAmount) * 100 : 0;
  return (
    <>
      <tr className="border-b last:border-0 hover:bg-[var(--surface-2)]" style={{ borderColor: 'var(--border-soft, var(--border))' }}>
        <td className="py-1.5 pr-2" style={{ paddingLeft: 12 + depth * 18 }}>
          {line.group ? (
            <button type="button" className="inline-flex items-center gap-1.5 text-left font-semibold text-[var(--text)] hover:text-[var(--accent)]" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              <span className="inline-block w-3 text-[var(--text-4)]">{open ? '▾' : '▸'}</span>{line.name}
            </button>
          ) : (
            <button type="button" className="inline-flex items-center gap-1.5 text-left text-[var(--text-2)] hover:text-[var(--accent)]" onClick={() => sub.onOpenShop?.(line.name)}>
              <span className="inline-block w-3" />{line.name}
            </button>
          )}
        </td>
        <td className="w-32 whitespace-nowrap py-1.5 pr-3 text-right font-medium tabular-nums">{(isRegister(sub.fact) ? inrExact : inr)(line.amount)}</td>
        {showQty && <td className="w-24 py-1.5 pr-3 text-right tabular-nums text-[var(--text-2)]">{numFmt(line.qty)}</td>}
        <td className="w-40 py-1.5 pr-3 text-right">
          <span className="inline-flex items-center justify-end gap-2">
            <span className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-[var(--surface-3)] sm:inline-block">
              <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.min(100, Math.max(0, share))}%` }} />
            </span>
            <span className="w-12 tabular-nums text-[var(--text-3)]">{pct(share)}</span>
          </span>
        </td>
        <td className="w-20 py-1.5 pr-3 text-right tabular-nums text-[var(--text-3)]">{numFmt(line.vouchers, 0)}</td>
      </tr>
      {open && line.group && (
        <tr><td colSpan={showQty ? 5 : 4} className="p-0">
          <SubGroupRows {...sub} group={line.name} parentAmount={line.amount} showQty={showQty} depth={depth + 1} />
        </td></tr>
      )}
    </>
  );
}
