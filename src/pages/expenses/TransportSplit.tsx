import React, { useMemo, useState } from 'react';
import { inr, num, dmy, type Row } from './api';
import { Card, Btn, Empty } from './look';
import { exportMultiSheetXlsx, BOLD } from '../../utils/xlsxExport';

export type Bucket = 'we' | 'party' | 'own';
type Kind = 'purchase' | 'sales';
export const BUCKETS: Bucket[] = ['we', 'party', 'own'];
export const bucketLabel = (kind: Kind, b: Bucket) => (kind === 'sales'
  ? { we: 'We pay (paid bilty)', party: 'Party pays (to-pay bilty)', own: 'Own vehicle' }
  : { we: 'We pay', party: 'Supplier paid', own: 'Own vehicle' })[b];
const bucketSub = (kind: Kind, b: Bucket) => (b === 'we' ? 'Freight we pay the transporter'
  : b === 'party' ? (kind === 'sales' ? 'The party pays the transporter on delivery' : 'The supplier paid the transporter')
  : 'Sent in our own vehicle: no bilty');
const TONE: Record<Bucket, string> = { we: 'var(--accent, var(--info))', party: 'var(--ok)', own: 'var(--text-3)' };

const r2 = (n: number) => Math.round(n * 100) / 100;
const rateText = (g: Row) => (g.rate != null ? inr(g.rate) : g.rates?.length ? `${inr(g.rates[0])}–${inr(g.rates[g.rates.length - 1])}` : '—');
const fareOf = (total: any, bilty: any) => (total == null ? null : r2(Number(total) - (Number(bilty) || 0)));
const diffText = (x: any) => (x == null ? '—' : `${x > 0 ? '+' : ''}${inr(x)}`);
const diffColor = (x: any) => (x > 0 ? 'var(--bad)' : x < 0 ? 'var(--ok)' : undefined);
const many = (n: number, word: string) => `${num(n)} ${n === 1 ? word : word + 's'}`;

export function SplitCards({ kind, split, bucket, onBucket }: { kind: Kind; split: Row; bucket: Bucket; onBucket: (b: Bucket) => void }) {
  return (
    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))' }}>
      {BUCKETS.map((b) => {
        const g = split[b] || {}; const on = bucket === b;
        return (
          <button key={b} className="pb-card" onClick={() => onBucket(b)} aria-pressed={on}
            style={{ textAlign: 'left', padding: '14px 16px', cursor: 'pointer', borderLeft: `4px solid ${TONE[b]}`, outline: on ? `2px solid ${TONE[b]}` : undefined, background: on ? 'var(--surface-2)' : undefined, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-sm)', fontWeight: 700 }}>{bucketLabel(kind, b)}</div>
            <div className="pb-num" style={{ fontFamily: 'var(--f-display)', fontSize: 26, fontWeight: 700, lineHeight: 1.2 }}>{inr(g.total || 0)}</div>
            <div className="dim" style={{ fontSize: 'var(--t-sm)' }}>{many(g.bills || 0, 'bill')} · {num(g.nag || 0)} nag · {many(g.transporters?.length || 0, 'transporter')}</div>
            <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{bucketSub(kind, b)}{b === 'we' && g.unmarked ? ` · includes ${many(g.unmarked, 'bill')} where "who pays" is not marked` : ''}</div>
          </button>
        );
      })}
    </div>
  );
}

export function TransporterWise({ kind, split, bucket, rows, title, onExcel }: { kind: Kind; split: Row; bucket: Bucket; rows: Row[]; title: string; onExcel: () => void }) {
  const g: Row = split[bucket] || { transporters: [] };
  const byKey = useMemo(() => new Map(rows.map((r) => [`${r.firm}|${r.key}`, r])), [rows]);
  const [openT, setOpenT] = useState<string>('');
  const [openC, setOpenC] = useState<string>('');
  const tr: Row[] = g.transporters || [];
  return (
    <Card title={`${bucketLabel(kind, bucket)}: transporter-wise`}
      sub={`${title} · ${many(g.bills || 0, 'bill')}, ${num(g.nag || 0)} nag, ${inr(g.total || 0)} (bilty ${inr(g.bilty || 0)}). Tap a transporter to see its cities, and a city to see its bills.`}
      right={<Btn small onClick={onExcel} disabled={!tr.length}>Excel transport-wise</Btn>}>
      {!tr.length ? <Empty title="No bills here" sub={`No bill of these dates is marked "${bucketLabel(kind, bucket)}".`} /> : (
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table">
            <thead><tr>
              <th>Transporter / city / bill</th><th className="num">Bills</th><th className="num">Nag</th><th className="num">Rate / nag</th>
              <th className="num">Freight</th><th className="num">Bilty</th><th className="num">Total</th><th className="num">Should cost</th><th className="num">Difference</th>
            </tr></thead>
            <tbody>
              {tr.map((t) => {
                const tk = t.name; const tOpen = openT === tk;
                return (
                  <React.Fragment key={tk}>
                    <tr onClick={() => { setOpenT(tOpen ? '' : tk); setOpenC(''); }} style={{ cursor: 'pointer', fontWeight: 600 }}>
                      <td>{tOpen ? '▾ ' : '› '}{t.name}<div className="dim" style={{ fontSize: 'var(--t-tiny)', fontWeight: 400 }}>{t.cities} {t.cities === 1 ? 'city' : 'cities'}</div></td>
                      <td className="num">{num(t.bills)}</td><td className="num">{num(t.nag)}</td><td className="num">—</td>
                      <td className="num">{inr(fareOf(t.total, t.bilty))}</td><td className="num">{inr(t.bilty)}</td><td className="num">{inr(t.total)}</td>
                      <td className="num">{t.ratedBills ? inr(t.expected) : '—'}</td>
                      <td className="num" style={{ color: diffColor(t.extra) }}>{t.ratedBills ? diffText(t.extra) : '—'}</td>
                    </tr>
                    {tOpen && (t.stations || []).map((c: Row) => {
                      const ck = `${tk}|${c.name}`; const cOpen = openC === ck;
                      const bills = (c.keys || []).map((k: string) => byKey.get(k)).filter(Boolean).sort((a: Row, b: Row) => String(a.date).localeCompare(String(b.date)) || String(a.no).localeCompare(String(b.no)));
                      return (
                        <React.Fragment key={ck}>
                          <tr onClick={() => setOpenC(cOpen ? '' : ck)} style={{ cursor: 'pointer', background: 'var(--surface-2)' }}>
                            <td style={{ paddingLeft: 24 }}>{cOpen ? '▾ ' : '› '}{c.name}</td>
                            <td className="num">{num(c.bills)}</td><td className="num">{num(c.nag)}</td><td className="num">{rateText(c)}</td>
                            <td className="num">{inr(fareOf(c.total, c.bilty))}</td><td className="num">{inr(c.bilty)}</td><td className="num">{inr(c.total)}</td>
                            <td className="num">{c.ratedBills ? inr(c.expected) : '—'}</td>
                            <td className="num" style={{ color: diffColor(c.extra) }}>{c.ratedBills ? diffText(c.extra) : '—'}</td>
                          </tr>
                          {cOpen && bills.map((r: Row) => (
                            <tr key={r.firm + r.key} className="dim" style={{ fontSize: 'var(--t-sm)' }}>
                              <td style={{ paddingLeft: 44, maxWidth: 320 }}>{dmy(r.date)} · {r.no} · {r.party}
                                <div style={{ fontSize: 'var(--t-tiny)' }}>{[r.company, r.city && r.city !== c.name ? `→ ${r.city}` : '', r.lr ? `LR ${r.lr}` : '', r.vehicle].filter(Boolean).join(' · ')}</div></td>
                              <td className="num">1</td><td className="num">{r.nag ? num(r.nag) : '—'}</td><td className="num">{r.rate == null ? '—' : inr(r.rate)}</td>
                              <td className="num">{inr(fareOf(r.freight, r.bilty))}</td><td className="num">{r.bilty == null ? '—' : inr(r.bilty)}</td><td className="num">{inr(r.freight)}</td>
                              <td className="num">{r.expected == null ? '—' : inr(r.expected)}</td>
                              <td className="num" style={{ color: diffColor(r.extra) }}>{diffText(r.extra)}</td>
                            </tr>
                          ))}
                          {cOpen && !bills.length && <tr><td colSpan={9} className="dim" style={{ paddingLeft: 44 }}>These bills are not loaded: refresh the page.</td></tr>}
                        </React.Fragment>
                      );
                    })}
                  </React.Fragment>
                );
              })}
              <tr style={{ fontWeight: 700, borderTop: '2px solid var(--border)' }}>
                <td>Total</td><td className="num">{num(g.bills)}</td><td className="num">{num(g.nag)}</td><td className="num">—</td>
                <td className="num">{inr(fareOf(g.total, g.bilty))}</td><td className="num">{inr(g.bilty)}</td><td className="num">{inr(g.total)}</td>
                <td className="num">{g.ratedBills ? inr(g.expected) : '—'}</td><td className="num" style={{ color: diffColor(g.extra) }}>{g.ratedBills ? diffText(g.extra) : '—'}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <div className="dim" style={{ fontSize: 'var(--t-tiny)', marginTop: 8 }}>
        Total = freight entered on the bill. Bilty = the rate card's bilty (GR) charge; Freight = Total less bilty. Should cost = nag × rate + bilty, for bills whose transporter is on the rate card. Difference: + means more was spent than the rate card says.
      </div>
    </Card>
  );
}

export function transportWiseExcel(opts: Parameters<typeof transportWiseSheets>[0] & { fileName: string }) {
  exportMultiSheetXlsx(opts.fileName, transportWiseSheets(opts));
}
export function transportWiseSheets({ kind, split, bucket, rows, title }: { kind: Kind; split: Row; bucket: Bucket; rows: Row[]; title: string }) {
  const g: Row = split[bucket] || { transporters: [] };
  const byKey = new Map(rows.map((r) => [`${r.firm}|${r.key}`, r]));
  const money = (n: any) => (n == null ? null : r2(Number(n)));
  const hasValue = rows.some((r) => r.value != null);
  const valueCols = hasValue ? [{ key: 'value', header: 'Bill value ₹' }, { key: 'pct', header: 'Transport % of bill value' }] : [];
  const pctOf = (total: any, value: any) => (total != null && Number(value) > 0 ? r2((Number(total) / Number(value)) * 100) : null);
  const keysOf = (x: Row): string[] => x.keys || (x.stations || x.transporters || []).flatMap(keysOf);
  const valueOf = (x: Row) => {
    const list = keysOf(x).map((k) => byKey.get(k)?.value);
    return list.some((v) => v == null) ? null : r2(list.reduce((s, v) => s + Number(v), 0));
  };
  const worth = (x: Row) => { const value = valueOf(x); return { value, pct: pctOf(x.total, value) }; };
  const sums = (x: Row) => ({ ...worth(x), bills: x.bills, nag: x.nag, freight: money(fareOf(x.total, x.bilty)), bilty: money(x.bilty), total: money(x.total), expected: x.ratedBills ? money(x.expected) : null, diff: x.ratedBills ? money(x.extra) : null });
  const sumCols = [
    { key: 'transporter', header: 'Transporter' }, { key: 'city', header: 'City / station' }, { key: 'bills', header: 'Bills' }, { key: 'nag', header: 'Nag' },
    { key: 'rate', header: 'Rate per nag ₹' }, { key: 'freight', header: 'Freight ₹' }, { key: 'bilty', header: 'Bilty (GR) ₹' }, { key: 'total', header: 'Total ₹' }, ...valueCols,
    { key: 'expected', header: 'Should cost ₹ (nag x rate + bilty)' }, { key: 'diff', header: 'Difference ₹ (+ spent more)' },
  ];
  const billCols = [
    { key: 'transporter', header: 'Transporter' }, { key: 'date', header: 'Date' }, { key: 'no', header: 'Bill no' }, { key: 'party', header: kind === 'purchase' ? 'Supplier' : 'Party' },
    { key: 'city', header: 'City / station' }, { key: 'lr', header: 'LR / bilty no' }, { key: 'nag', header: 'Nag' }, { key: 'rate', header: 'Rate per nag ₹' },
    { key: 'freight', header: 'Freight ₹' }, { key: 'bilty', header: 'Bilty (GR) ₹' }, { key: 'total', header: 'Total ₹' }, ...valueCols,
    { key: 'expected', header: 'Should cost ₹ (nag x rate + bilty)' }, { key: 'diff', header: 'Difference ₹ (+ spent more)' }, { key: 'company', header: 'Company' },
  ];
  const summary: Row[] = [];
  for (const t of g.transporters || []) {
    for (const c of t.stations || []) summary.push({ transporter: t.name, city: c.name, rate: c.rate != null ? c.rate : c.rates?.length ? `${c.rates[0]}-${c.rates[c.rates.length - 1]}` : null, ...sums(c) });
    summary.push({ [BOLD]: true, transporter: `${t.name} total`, city: `${t.cities} ${t.cities === 1 ? 'city' : 'cities'}`, ...sums(t) });
  }
  summary.push({}, { [BOLD]: true, transporter: 'GRAND TOTAL', city: `${(g.transporters || []).length} transporters`, ...sums(g) });

  const billLine = (t: Row, c: Row, r: Row) => ({ transporter: t.name, date: dmy(r.date), no: r.no, party: r.party, city: c.name, lr: r.lr || null, nag: r.nag || null, rate: r.rate,
    freight: money(fareOf(r.freight, r.bilty)), bilty: money(r.bilty), total: money(r.freight), value: money(r.value), pct: pctOf(r.freight, r.value), expected: money(r.expected), diff: money(r.extra), company: r.company });
  const blockOf = (t: Row) => {
    const out: Row[] = [];
    for (const c of t.stations || []) {
      const bills = (c.keys || []).map((k: string) => byKey.get(k)).filter(Boolean).sort((a: Row, b: Row) => String(a.date).localeCompare(String(b.date)) || String(a.no).localeCompare(String(b.no)));
      for (const r of bills) out.push(billLine(t, c, r));
    }
    out.push({ [BOLD]: true, transporter: `${t.name} total`, party: `${t.bills} ${t.bills === 1 ? 'bill' : 'bills'}`, city: `${t.cities} ${t.cities === 1 ? 'city' : 'cities'}`, ...sums(t) });
    return out;
  };
  const blocks: Row[] = [];
  for (const t of g.transporters || []) blocks.push(...blockOf(t), {});
  blocks.push({ [BOLD]: true, transporter: 'GRAND TOTAL', party: `${g.bills} ${g.bills === 1 ? 'bill' : 'bills'}`, ...sums(g) });

  const sp = (b: Bucket) => split[b] || {};
  const whoCols = [{ key: 'who', header: 'Who pays' }, { key: 'bills', header: 'Bills' }, { key: 'nag', header: 'Nag' }, { key: 'total', header: 'Freight ₹' }, ...valueCols, { key: 'note', header: 'Note' }];
  const everyone = { total: BUCKETS.reduce((s, b) => s + (sp(b).total || 0), 0), transporters: BUCKETS.flatMap((b) => sp(b).transporters || []) };
  const who: Row[] = [
    ...BUCKETS.map((b) => ({ [BOLD]: b === bucket, who: bucketLabel(kind, b), bills: sp(b).bills || 0, nag: sp(b).nag || 0, total: money(sp(b).total || 0), ...worth(sp(b)),
      note: b === 'we' && sp(b).unmarked ? `includes ${sp(b).unmarked} bills where who pays is not marked` : b === bucket ? 'this Excel' : '' })),
    { who: 'No transport entered yet', bills: split.pending?.bills || 0, nag: null, total: null, note: 'not counted' },
    { [BOLD]: true, who: 'All freight entered', bills: BUCKETS.reduce((s, b) => s + (sp(b).bills || 0), 0), nag: BUCKETS.reduce((s, b) => s + (sp(b).nag || 0), 0), total: money(everyone.total), ...worth(everyone) },
  ];
  return [
    { name: 'Who pays', title, columns: whoCols, rows: who },
    { name: 'Transporter x city', title: `${bucketLabel(kind, bucket)} · ${title}`, columns: sumCols, rows: summary },
    { name: 'Bills by transporter', title: `${bucketLabel(kind, bucket)} · ${title}`, columns: billCols, rows: blocks },
    ...(g.transporters || []).slice(0, 60).map((t: Row) => ({ name: t.name, title: `${t.name} · ${bucketLabel(kind, bucket)} · ${title}`, columns: billCols, rows: blockOf(t) })),
  ];
}

