import React, { useMemo, useRef, useState } from 'react';
import { fileToBase64, post } from './api';
import { exportMultiSheetXlsx } from '../../utils/xlsxExport';
import { fmt, makePricer, totalCost, r2, gstRateOf, listWithGst, type PbBook } from './model';
import { useCompany } from '../../app/company';
import { Btn, Pill, Seg, toast } from './ui';
import { indiaIsoDate } from '../../utils/indiaDate';

interface Block { id: string; title: string; headerRow: number; rows: number; skipped: number; columns: Record<string, string | null>; options?: { col: string; label: string }[]; sample: { code: string; name: string; landing: number | null; fixed: number | null; rlp: number | null; discount: number; dealer: number | null; issues: string[] }[] }
interface Preview {
  format: 'flat' | 'workbook';
  sheets: { name: string; isPriceSheet: boolean; products: number; blocks: Block[] }[];
  counts: { incoming: number; added: number; updated: number; unchanged: number; removed: number; notInFile: number };
  added: { sheet: string; section: string; code: string; name: string; rlp: number | null; landing: number | null }[];
  updated: { id: number; name: string; sheet: string; code: string; changes: { field: string; old: unknown; new: unknown }[] }[];
  removed: { id: number; sheet: string; code: string; name: string }[];
  bigMoves: { id: number; name: string; code: string; old: number; new: number }[];
  issues: { sheet: string; row: number; code: string; name: string; issues: string[] }[];
  issueCount: number;
}
const FIELD = { sheet: 'Sheet', section: 'Section', code: 'Code', name: 'Name', unit: 'Unit', gst_pct: 'GST %', cost: 'Purchase', landing: 'Landing', fixed: 'Fixed', rlp: 'RLP', discount_pct: 'Dealer disc.', planned: 'Sheet selling', notes: 'Notes' } as Record<string, string>;

export default function ImportTab({ book, reload }: { book: PbBook; reload: () => Promise<void> }) {
  const app = useCompany((s) => s.profile.app.name);
  const [file, setFile] = useState<{ name: string; base64: string } | null>(null);
  const [mode, setMode] = useState<'update' | 'replace'>('update');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  type Pick = { landing?: string; selling?: string; rlp?: string };
  const [overrides, setOverrides] = useState<Record<string, Pick>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<{ batch: string; summary: Record<string, number>; links?: { found?: number } } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const run = async (next: { base64: string; name: string }, m = mode, sheets = chosen, blocks = skip, ov = overrides) => {
    setBusy('Reading the file…'); setDone(null);
    try {
      const p = await post<Preview>('/import/preview', { base64: next.base64, mode: m, sheets: sheets ? [...sheets] : undefined, skipBlocks: [...blocks], overrides: ov });
      setPreview(p);
      if (!sheets) setChosen(new Set(p.sheets.filter((s) => s.isPriceSheet).map((s) => s.name)));
    } catch (e) { toast((e as Error).message, 'bad'); setPreview(null); } finally { setBusy(null); }
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) { toast('Choose an Excel workbook (.xlsx). Older .xls files: open in Excel and Save As .xlsx.', 'bad'); return; }
    const base64 = await fileToBase64(f);
    const next = { name: f.name, base64 };
    setFile(next); setChosen(null); setSkip(new Set()); setOverrides({}); setPreview(null);
    await run(next, mode, null, new Set(), {});
  };
  const apply = async () => {
    if (!file || !preview) return;
    setBusy(mode === 'replace' ? 'Replacing the book…' : 'Updating the book…');
    try {
      const res = await post<{ batch: string; summary: Record<string, number>; links?: { found?: number } }>('/import', { base64: file.base64, filename: file.name, mode, sheets: chosen ? [...chosen] : undefined, skipBlocks: [...skip], overrides });
      await reload();
      setDone(res); setPreview(null); setFile(null);
      toast('Imported.', 'ok', { label: 'Undo', run: () => void undo(res.batch) });
    } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(null); }
  };
  const undo = async (batch: string) => {
    try { await post('/undo', { batch }); await reload(); setDone(null); toast('The import was undone. The book is as it was.'); } catch (e) { toast((e as Error).message, 'bad'); }
  };

  const typedMap = useMemo(() => { const m = new Map<string, number>(); for (const p of book.products) for (const [lid, v] of Object.entries(p.prices)) if (v.typed && v.price != null) m.set(`${p.id}:${lid}`, v.price); return m; }, [book]);
  const price = useMemo(() => makePricer(book.lists, typedMap), [book, typedMap]);
  const exportBook = () => {
    const columns = [
      { key: 'id', header: 'ID' }, { key: 'sheet', header: 'Sheet' }, { key: 'section', header: 'Section' }, { key: 'code', header: 'Code' }, { key: 'name', header: 'Product' },
      { key: 'unit', header: 'Unit' }, { key: 'gst_pct', header: 'GST % (sheet)' }, { key: 'gstTally', header: 'GST % (Tally, worked out)' }, { key: 'cost', header: 'Purchase cost without GST' }, { key: 'landing', header: 'Landing with GST' }, { key: 'fixed', header: 'Fixed cost' },
      { key: 'total', header: 'Total cost with GST (worked out)' }, { key: 'rlp', header: 'RLP with GST' }, { key: 'discount_pct', header: 'Dealer discount %' }, { key: 'planned', header: 'Planned selling with GST' },
      ...book.lists.flatMap((l) => [{ key: `l${l.id}`, header: `List: ${l.name}` }, ...(listWithGst(l, book.lists) ? [{ key: `x${l.id}`, header: `${l.name} without GST (worked out)` }] : []), { key: `m${l.id}`, header: `${l.name} markup % (worked out)` }]),
      ...book.columns.map((c) => ({ key: `c${c.id}`, header: `Column: ${c.label}` })),
      { key: 'notes', header: 'Notes' },
    ];
    const rowsOf = (sheet: string) => book.products.filter((p) => p.sheet === sheet).map((p) => {
      const tc = totalCost(p);
      const row: Record<string, unknown> = { ...p, total: r2(tc), gstTally: gstRateOf(p) };
      for (const l of book.lists) { const v = price(p, l.id).price; row[`l${l.id}`] = v; row[`x${l.id}`] = v != null ? r2(v / (1 + gstRateOf(p) / 100)) : null; row[`m${l.id}`] = v != null && tc ? r2((v / tc - 1) * 100) : null; }
      for (const c of book.columns) row[`c${c.id}`] = p.cells[c.id] ?? '';
      return row;
    });
    exportMultiSheetXlsx(`${app} Price Book ${indiaIsoDate()}.xlsx`, book.sheets.map((s) => ({ name: s.slice(0, 31), columns, rows: rowsOf(s) })));
    toast('Downloaded. Edit it in Excel and import it back here with Update. Only what you change moves.');
  };
  const [shareList, setShareList] = useState<number>(book.lists[0]?.id ?? 0);
  const exportShare = () => {
    const l = book.lists.find((x) => x.id === shareList);
    if (!l) return;
    const inc = listWithGst(l, book.lists);
    const columns = [{ key: 'section', header: 'Range' }, { key: 'code', header: 'Code' }, { key: 'name', header: 'Product' }, { key: 'rlp', header: 'RLP with GST' },
      ...(inc ? [{ key: 'price', header: `${l.name} price with GST` }, { key: 'priceEx', header: `${l.name} price without GST` }, { key: 'gst', header: 'GST %' }] : [{ key: 'price', header: `${l.name} price without GST` }])];
    exportMultiSheetXlsx(`${app} ${l.name} price list ${indiaIsoDate()}.xlsx`, book.sheets.map((s) => ({
      name: s.slice(0, 31), columns,
      rows: book.products.filter((p) => p.sheet === s && price(p, l.id).price != null).map((p) => { const v = price(p, l.id).price; return { section: p.section, code: p.code, name: p.name, rlp: p.rlp, price: v, priceEx: v != null ? r2(v / (1 + gstRateOf(p) / 100)) : null, gst: gstRateOf(p) }; }),
    })));
    toast(`Downloaded the ${l.name} price list. It has no costs or margins in it.`);
  };

  const c = preview?.counts;
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="pb-grid2">
        <section className="pb-card">
          <div className="pb-card-h"><div><h3>Import your Excel</h3><p>Your working sheet (stacked tables are fine) or a Price Book file you downloaded and edited.</p></div></div>
          <div style={{ padding: 16, display: 'grid', gap: 14 }}>
            <Seg value={mode} onChange={(m) => { setMode(m); if (file) void run(file, m); }} options={[
              { key: 'update', label: 'Update the book', title: 'Matched products take the file’s figures; new ones are added; nothing is removed' },
              { key: 'replace', label: 'Replace the whole book', title: 'The book becomes exactly the file; products not in it are removed' },
            ]} />
            <p style={{ margin: 0, fontSize: 'var(--t-sm)', color: 'var(--text-3)' }}>
              {mode === 'update'
                ? 'Products in the file get its figures, new ones are added, and products the file does not have stay as they are. A blank cell never wipes a figure.'
                : 'The book becomes the file: products it does not have are removed. Hand-typed list prices and your own columns stay on products that remain.'}
              {' '}Either way the whole book is backed up first, and one Undo puts it back.
            </p>
            <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); void pick(e.dataTransfer.files[0]); }}
              onClick={() => input.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') input.current?.click(); }}
              style={{ border: `1.5px dashed ${drag ? 'var(--accent)' : 'var(--border-strong)'}`, background: drag ? 'var(--accent-soft)' : 'var(--surface-2)', borderRadius: 'var(--r-lg)', padding: '26px 16px', textAlign: 'center', cursor: 'pointer' }}>
              <div style={{ fontWeight: 700, color: 'var(--text)' }}>{file ? file.name : 'Drop the .xlsx here, or click to choose'}</div>
              <div style={{ marginTop: 4, fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{file ? 'Choose another file to start over' : 'Nothing changes until you press Import'}</div>
              <input ref={input} type="file" accept=".xlsx" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            {busy && <div className="pb-loading" style={{ padding: 8 }}><span className="pb-spin" />{busy}</div>}
            {done && (
              <div className="pb-note ok" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span>Done: {done.summary.added} added, {done.summary.updated} updated, {done.summary.unchanged} unchanged{done.summary.removed ? `, ${done.summary.removed} removed` : ''}. {done.links?.found ? `${done.links.found} Tally items linked.` : ''}</span>
                <span style={{ flex: 1 }} /><Btn small onClick={() => void undo(done.batch)}>Undo this import</Btn>
              </div>
            )}
          </div>
        </section>

        <section className="pb-card">
          <div className="pb-card-h"><div><h3>Download</h3><p>Excel files made from the book as it is now.</p></div></div>
          <div style={{ padding: 16, display: 'grid', gap: 18 }}>
            <div>
              <div style={{ fontWeight: 700 }}>The whole price book</div>
              <p style={{ margin: '4px 0 10px', fontSize: 'var(--t-sm)', color: 'var(--text-3)' }}>Every sheet, cost, RLP, list price and your own columns. Edit it in Excel, then import it back with Update.</p>
              <Btn tone="primary" onClick={exportBook} disabled={!book.products.length}>Download the book (.xlsx)</Btn>
            </div>
            <div>
              <div style={{ fontWeight: 700 }}>A price list to send out</div>
              <p style={{ margin: '4px 0 10px', fontSize: 'var(--t-sm)', color: 'var(--text-3)' }}>Code, product, RLP and one list’s price. No costs, no margins.</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <select className="pb-input" value={shareList} onChange={(e) => setShareList(Number(e.target.value))}>{book.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
                <Btn onClick={exportShare} disabled={!book.products.length}>Download</Btn>
              </div>
            </div>
          </div>
        </section>
      </div>

      {preview && c && (
        <section className="pb-card">
          <div className="pb-card-h">
            <div>
              <h3>What the import will do</h3>
              <p>{preview.format === 'workbook' ? 'Read as your working sheet: every table on every sheet is read with its own header row.' : 'Read as a Price Book file.'}</p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Btn onClick={() => { setPreview(null); setFile(null); }}>Cancel</Btn>
              <Btn tone="primary" disabled={!!busy || !c.incoming} onClick={() => void apply()}>{mode === 'replace' ? `Replace the book with ${c.incoming} products` : `Import ${c.added + c.updated} changes`}</Btn>
            </div>
          </div>
          <div style={{ padding: 16, display: 'grid', gap: 16 }}>
            <div className="pb-facts">
              <div className="pb-fact"><b>{c.incoming}</b><span>products in the file</span></div>
              <div className="pb-fact"><b style={{ color: 'var(--ok)' }}>{c.added}</b><span>new</span></div>
              <div className="pb-fact"><b style={{ color: 'var(--info)' }}>{c.updated}</b><span>with changed figures</span></div>
              <div className="pb-fact"><b>{c.unchanged}</b><span>the same</span></div>
              {mode === 'replace' ? <div className="pb-fact"><b style={{ color: 'var(--bad)' }}>{c.removed}</b><span>to be removed</span></div> : <div className="pb-fact"><b>{c.notInFile}</b><span>in the book, not in the file (kept)</span></div>}
              <div className="pb-fact"><b style={{ color: preview.issueCount ? 'var(--warn)' : undefined }}>{preview.issueCount}</b><span>rows to look at</span></div>
            </div>

            <div>
              <div className="pb-label">Sheets to take</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {preview.sheets.map((s) => (
                  <label key={s.name} className="pb-btn" style={{ cursor: 'pointer', opacity: s.products ? 1 : 0.5 }}>
                    <input type="checkbox" disabled={!s.products} checked={!!chosen?.has(s.name)} onChange={() => { const n = new Set(chosen || []); if (n.has(s.name)) n.delete(s.name); else n.add(s.name); setChosen(n); if (file) void run(file, mode, n, skip); }} />
                    {s.name} <span style={{ color: 'var(--text-4)', fontWeight: 500 }}>{s.products ? `${s.products}` : s.isPriceSheet ? '' : 'not a price table'}</span>
                  </label>
                ))}
              </div>
            </div>

            {preview.bigMoves.length > 0 && (
              <div className="pb-note warn"><b>{preview.bigMoves.length} RLPs move 15% or more.</b> {preview.bigMoves.slice(0, 6).map((m) => `${m.code} ${m.name} ${fmt(m.old, 0)} → ${fmt(m.new, 0)}`).join(' · ')}{preview.bigMoves.length > 6 ? ' …' : ''}</div>
            )}

            {preview.format === 'workbook' && (
              <div>
                <div className="pb-label">How each table was read. Open one to check its figures. Untick a table to leave it out.</div>
                <div className="pb-card" style={{ overflow: 'hidden' }}>
                  <table className="pb-table">
                    <thead><tr><th style={{ width: 34 }} /><th>Sheet · table</th><th className="num">Products</th><th>Landing from</th><th>Selling from</th><th>RLP from</th><th /></tr></thead>
                    <tbody>
                      {preview.sheets.filter((s) => chosen?.has(s.name)).flatMap((s) => s.blocks.filter((b) => b.rows).map((b) => (
                        <React.Fragment key={b.id}>
                          <tr>
                            <td><input type="checkbox" checked={!skip.has(b.id)} onChange={() => { const n = new Set(skip); if (n.has(b.id)) n.delete(b.id); else n.add(b.id); setSkip(n); if (file) void run(file, mode, chosen, n); }} /></td>
                            <td><b>{b.title}</b> <span className="dim">· {s.name} row {b.headerRow}</span></td>
                            <td className="num">{b.rows}</td>
                            {(['landing', 'selling', 'rlp'] as const).map((k) => (
                              <td key={k}>
                                <select className="pb-input" style={{ height: 30, maxWidth: 230, fontWeight: overrides[b.id]?.[k] ? 700 : 400 }} title={`Guessed: ${b.columns[k] || 'none'}`}
                                  value={overrides[b.id]?.[k] || ''}
                                  onChange={(e) => { const n = { ...overrides, [b.id]: { ...overrides[b.id], [k]: e.target.value || undefined } }; setOverrides(n); if (file) void run(file, mode, chosen, skip, n); }}>
                                  <option value="">{b.columns[k] ? `Auto: ${b.columns[k]}` : 'Auto: none'}</option>
                                  {(b.options || []).map((o) => <option key={o.col} value={o.col}>{o.col}{o.label ? ` "${o.label}"` : ''}</option>)}
                                </select>
                              </td>
                            ))}
                            <td><Btn small tone="ghost" onClick={() => setOpen(open === b.id ? null : b.id)}>{open === b.id ? 'Hide' : 'Check'}</Btn></td>
                          </tr>
                          {open === b.id && (
                            <tr><td /><td colSpan={6} style={{ background: 'var(--surface-2)' }}>
                              <table className="pb-table" style={{ background: 'var(--surface)' }}>
                                <thead><tr><th>Code</th><th>Product</th><th className="num">Landing</th><th className="num">Fixed</th><th className="num">RLP</th><th className="num">Disc.</th><th className="num">Dealer price</th><th /></tr></thead>
                                <tbody>{b.sample.map((r, k) => (
                                  <tr key={k}><td>{r.code}</td><td>{r.name}</td><td className="num">{fmt(r.landing)}</td><td className="num">{fmt(r.fixed)}</td><td className="num">{fmt(r.rlp)}</td><td className="num">{r.discount}%</td><td className="num">{fmt(r.dealer)}</td>
                                    <td>{r.issues.map((i) => <Pill key={i} tone="warn">{i}</Pill>)}</td></tr>
                                ))}</tbody>
                              </table>
                              <div style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)', padding: '6px 2px' }}>First rows of this table. Dealer price = RLP less the discount the row itself works out to.</div>
                            </td></tr>
                          )}
                        </React.Fragment>
                      )))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="pb-grid2">
              {preview.updated.length > 0 && (
                <div className="pb-card" style={{ maxHeight: 320, overflow: 'auto' }}>
                  <table className="pb-table"><thead><tr><th>Changing</th><th>What</th></tr></thead>
                    <tbody>{preview.updated.slice(0, 150).map((u) => (
                      <tr key={u.id}><td><b>{u.code}</b> {u.name}</td><td className="dim">{u.changes.map((ch) => `${FIELD[ch.field] || ch.field}: ${ch.old ?? '—'} → ${ch.new}`).join(' · ')}</td></tr>
                    ))}</tbody></table>
                </div>
              )}
              {preview.issues.length > 0 && (
                <div className="pb-card" style={{ maxHeight: 320, overflow: 'auto' }}>
                  <table className="pb-table"><thead><tr><th>Row</th><th>Product</th><th>To look at</th></tr></thead>
                    <tbody>{preview.issues.slice(0, 200).map((r, k) => (
                      <tr key={k}><td className="dim">{r.sheet} {r.row}</td><td><b>{r.code}</b> {r.name}</td><td>{r.issues.map((i) => <Pill key={i} tone={/below cost|error/.test(i) ? 'bad' : 'warn'}>{i}</Pill>)}</td></tr>
                    ))}</tbody></table>
                </div>
              )}
              {mode === 'replace' && preview.removed.length > 0 && (
                <div className="pb-card" style={{ maxHeight: 320, overflow: 'auto' }}>
                  <table className="pb-table"><thead><tr><th>Will be removed</th><th>Sheet</th></tr></thead>
                    <tbody>{preview.removed.map((r) => <tr key={r.id}><td><b>{r.code}</b> {r.name}</td><td className="dim">{r.sheet}</td></tr>)}</tbody></table>
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
