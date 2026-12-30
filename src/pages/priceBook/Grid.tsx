import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { post } from './api';
import { buildColumns, clip, colName, display, fmt, makePricer, totalCost, type Col, type PbBook, type PbProduct } from './model';
import { Btn, Dialog, Seg, toast } from './ui';
import { sheetNames } from '../../utils/sheetLabel';

type Edit = { productId: number; field: string; value: string | number | null };
type Change = { productId: number; field: string; before: string | number | null; after: string | number | null };
type Item = { kind: 'group'; key: string; section: string; count: number } | { kind: 'row'; p: PbProduct; i: number };
type Pos = { r: number; c: number };
export type Show = 'all' | 'look' | 'below' | 'untallied' | 'typed';
export type GridAsk = { q?: string; show?: Show; n: number };

const ROW = 30;
const HEAD = 36; // the same as --head in priceBook.css
const ALL = '__all__';
const HIDE_KEY = 'pb.hiddenCols.v1';

const parseNum = (s: string): number | null => {
  const t = s.replace(/[₹,%\s]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};
function issuesOf(p: PbProduct, dealer: number | null): string[] {
  const out: string[] = [];
  const tc = totalCost(p);
  if (p.rlp == null) out.push('no RLP');
  if (tc == null) out.push('no cost');
  if (dealer != null && tc != null && dealer < tc) out.push('dealer price below cost');
  return out;
}

export default function Grid({ book, setBook, reload, onOpenLists, onNewColumn, ask }: {
  book: PbBook; setBook: React.Dispatch<React.SetStateAction<PbBook | null>>; reload: () => Promise<void>;
  onOpenLists: () => void; onNewColumn: () => void; ask?: GridAsk | null;
}) {
  const typed = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of book.products) for (const [lid, v] of Object.entries(p.prices)) if (v.typed && v.price != null) m.set(`${p.id}:${lid}`, v.price);
    return m;
  }, [book.products]);
  const price = useMemo(() => makePricer(book.lists, typed), [book.lists, typed]);
  const dealerList = book.lists.find((l) => l.base === 'rlp' && l.use_product_discount) || book.lists[0];
  const [hidden, setHidden] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(HIDE_KEY) || '["section","unit","gst_pct","planned"]')); } catch { return new Set(['section', 'unit', 'gst_pct', 'planned']); }
  });
  useEffect(() => { try { localStorage.setItem(HIDE_KEY, JSON.stringify([...hidden])); } catch {  } }, [hidden]);
  const allCols = useMemo(() => buildColumns(book, price), [book, price]);
  const cols = useMemo(() => allCols.filter((c) => c.frozen || !hidden.has(c.key)), [allCols, hidden]);
  const frozenCount = cols.filter((c) => c.frozen).length;
  const lefts = useMemo(() => { const out: number[] = []; let x = 46; for (const c of cols) { out.push(x); x += c.width; } return out; }, [cols]);
  const width = 46 + cols.reduce((n, c) => n + c.width, 0);

  const [sheet, setSheet] = useState<string>(() => book.sheets[0] || ALL);
  const [q, setQ] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  useEffect(() => { if (sheet !== ALL && !book.sheets.includes(sheet)) setSheet(book.sheets[0] || ALL); }, [book.sheets, sheet]);
  useEffect(() => {
    if (!ask) return;
    setSheet(ALL); setQ(ask.q ?? ''); setShow(ask.show ?? 'all');
  }, [ask?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => {
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let list = book.products.filter((p) => sheet === ALL || p.sheet === sheet);
    if (terms.length) list = list.filter((p) => { const hay = `${p.code} ${p.name} ${p.section} ${p.notes} ${p.links.map((l) => l.tallyName).join(' ')}`.toLowerCase(); return terms.every((t) => hay.includes(t)); });
    if (show === 'look') list = list.filter((p) => issuesOf(p, dealerList ? price(p, dealerList.id).price : null).length);
    if (show === 'below') list = list.filter((p) => { const v = dealerList ? price(p, dealerList.id).price : null; const tc = totalCost(p); return v != null && !!tc && v < tc; });
    if (show === 'untallied') list = list.filter((p) => !p.links.length);
    if (show === 'typed') list = list.filter((p) => Object.values(p.prices).some((v) => v.typed));
    if (sort) {
      const col = allCols.find((c) => c.key === sort.key);
      if (col) list = [...list].sort((a, b) => {
        const x = col.get(a); const y = col.get(b);
        if (x == null || x === '') return 1; if (y == null || y === '') return -1;
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })) * sort.dir;
      });
    }
    return list;
  }, [book.products, sheet, q, show, sort, allCols, price, dealerList]);

  const items: Item[] = useMemo(() => {
    if (sort || q.trim()) return rows.map((p, i) => ({ kind: 'row' as const, p, i }));
    const out: Item[] = [];
    let cur = '';
    const counts = new Map<string, number>();
    for (const p of rows) counts.set(`${p.sheet}|${p.section}`, (counts.get(`${p.sheet}|${p.section}`) || 0) + 1);
    rows.forEach((p, i) => {
      const k = `${p.sheet}|${p.section}`;
      if (k !== cur) { cur = k; out.push({ kind: 'group', key: k, section: p.section || p.sheet, count: counts.get(k) || 0 }); }
      if (!closed.has(k)) out.push({ kind: 'row', p, i });
    });
    return out;
  }, [rows, sort, q, closed]);
  const yOfRow = useMemo(() => { const m = new Map<number, number>(); items.forEach((it, k) => { if (it.kind === 'row') m.set(it.i, k * ROW); }); return m; }, [items]);
  const visibleRows = useMemo(() => items.filter((it): it is Extract<Item, { kind: 'row' }> => it.kind === 'row').map((it) => it.i), [items]);

  const [anchor, setAnchor] = useState<Pos>({ r: 0, c: frozenCount - 1 });
  const [focus, setFocus] = useState<Pos>({ r: 0, c: frozenCount - 1 });
  const [editing, setEditingState] = useState<{ value: string; fromBar?: boolean } | null>(null);
  const editingRef = useRef<{ value: string; fromBar?: boolean } | null>(null);
  const setEditing = (v: { value: string; fromBar?: boolean } | null) => { editingRef.current = v; setEditingState(v); };
  const [errCells, setErrCells] = useState<Set<string>>(new Set());
  const scrollRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLInputElement>(null);
  const sinkRef = useRef<HTMLTextAreaElement>(null);
  const focusSink = () => sinkRef.current?.focus({ preventScroll: true });
  const dragging = useRef(false);
  const [viewport, setViewport] = useState({ top: 0, left: 0, height: 600 });

  const sel = useMemo(() => ({ r0: Math.min(anchor.r, focus.r), r1: Math.max(anchor.r, focus.r), c0: Math.min(anchor.c, focus.c), c1: Math.max(anchor.c, focus.c) }), [anchor, focus]);
  const inSel = (r: number, c: number) => r >= sel.r0 && r <= sel.r1 && c >= sel.c0 && c <= sel.c1;
  const clampR = (r: number) => Math.max(0, Math.min(rows.length - 1, r));
  const clampC = (c: number) => Math.max(0, Math.min(cols.length - 1, c));
  useEffect(() => { setAnchor((a) => ({ r: clampR(a.r), c: clampC(a.c) })); setFocus((f) => ({ r: clampR(f.r), c: clampC(f.c) })); }, [rows.length, cols.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const moveTo = useCallback((r: number, c: number, extend = false) => {
    let rr = clampR(r);
    if (!yOfRow.has(rr) && visibleRows.length) rr = visibleRows.reduce((best, x) => (Math.abs(x - rr) < Math.abs(best - rr) ? x : best), visibleRows[0]);
    const cc = clampC(c);
    setFocus({ r: rr, c: cc });
    if (!extend) setAnchor({ r: rr, c: cc });
  }, [rows.length, cols.length, yOfRow, visibleRows]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const el = scrollRef.current; if (!el) return;
    const y = (yOfRow.get(focus.r) ?? 0) + ROW * 2 - 2 + 22; 
    if (y - ROW < el.scrollTop + 22 + HEAD) el.scrollTop = Math.max(0, y - ROW - 22 - HEAD - ROW);
    else if (y > el.scrollTop + el.clientHeight) el.scrollTop = y - el.clientHeight + ROW;
    const col = cols[focus.c]; if (!col || col.frozen) return;
    const frozenW = 46 + cols.slice(0, frozenCount).reduce((n, c) => n + c.width, 0);
    const x = lefts[focus.c];
    if (x < el.scrollLeft + frozenW) el.scrollLeft = x - frozenW;
    else if (x + col.width > el.scrollLeft + el.clientWidth) el.scrollLeft = x + col.width - el.clientWidth + 8;
  }, [focus, yOfRow, cols, lefts, frozenCount]);

  const onScroll = () => { const el = scrollRef.current; if (el) setViewport({ top: el.scrollTop, left: el.scrollLeft, height: el.clientHeight }); };
  useEffect(() => { onScroll(); const r = () => onScroll(); window.addEventListener('resize', r); return () => window.removeEventListener('resize', r); }, []);

  const [saving, setSaving] = useState(0);
  const [saveError, setSaveError] = useState(false);
  const undoStack = useRef<{ label: string; changes: Change[] }[]>([]);
  const redoStack = useRef<{ label: string; changes: Change[] }[]>([]);

  const rawValue = (p: PbProduct, field: string): string | number | null => {
    if (field.startsWith('list:')) { const v = p.prices[Number(field.slice(5))]; return v?.typed ? v.price : null; }
    if (field.startsWith('col:')) return p.cells[Number(field.slice(4))] ?? null;
    return (p as unknown as Record<string, string | number | null>)[field] ?? null;
  };

  const commit = useCallback(async (edits: Edit[], label: string, record: 'undo' | 'redo' | 'none' = 'undo') => {
    if (!edits.length) return;
    const byId = new Map(book.products.map((p) => [p.id, p]));
    const changes: Change[] = edits.map((e) => ({ productId: e.productId, field: e.field, before: rawValue(byId.get(e.productId)!, e.field), after: e.value })).filter((c) => String(c.before ?? '') !== String(c.after ?? ''));
    if (!changes.length) return;
    setBook((b) => b && ({
      ...b,
      products: b.products.map((p) => {
        const mine = changes.filter((c) => c.productId === p.id);
        if (!mine.length) return p;
        const n: PbProduct = { ...p, prices: { ...p.prices }, cells: { ...p.cells } };
        for (const c of mine) {
          if (c.field.startsWith('list:')) { const id = Number(c.field.slice(5)); n.prices[id] = { price: c.after == null || c.after === '' ? null : Number(c.after), typed: !(c.after == null || c.after === '') }; }
          else if (c.field.startsWith('col:')) n.cells[Number(c.field.slice(4))] = c.after == null ? '' : String(c.after);
          else (n as unknown as Record<string, unknown>)[c.field] = c.after;
        }
        return n;
      }),
    }));
    if (record === 'undo') { undoStack.current.push({ label, changes }); redoStack.current = []; }
    setSaving((n) => n + 1);
    try {
      const res = await post<{ ok: boolean; errors: (Edit & { error: string })[] }>('/edits', { label, edits: changes.map((c) => ({ productId: c.productId, field: c.field, value: c.after ?? '' })) });
      setSaveError(false);
      if (res.errors?.length) {
        setErrCells(new Set(res.errors.map((e) => `${e.productId}:${e.field}`)));
        toast(`${res.errors.length === 1 ? 'One cell was' : `${res.errors.length} cells were`} not saved: ${res.errors[0].error}`, 'bad');
        await reload();
      } else setErrCells(new Set());
    } catch (e) {
      setSaveError(true);
      toast(`Not saved: ${(e as Error).message}`, 'bad', { label: 'Reload', run: () => { void reload(); } });
    } finally { setSaving((n) => n - 1); }
  }, [book.products, setBook, reload]);

  const undo = useCallback(() => {
    const last = undoStack.current.pop();
    if (!last) { toast('Nothing to undo here. Older changes are under History.', 'info'); return; }
    redoStack.current.push(last);
    void commit(last.changes.map((c) => ({ productId: c.productId, field: c.field, value: c.before })), `Undo: ${last.label}`, 'none');
    toast(`Undone: ${last.label}`, 'info');
  }, [commit]);
  const redo = useCallback(() => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(next);
    void commit(next.changes.map((c) => ({ productId: c.productId, field: c.field, value: c.after })), next.label, 'none');
  }, [commit]);

  const cellAt = (r: number, c: number) => ({ p: rows[r], col: cols[c] });
  const startedBy = useRef<'type' | 'open'>('open');
  const startEdit = (initial?: string, fromBar = false) => {
    startedBy.current = initial != null ? 'type' : 'open';
    const { p, col } = cellAt(focus.r, focus.c);
    if (!p || !col) return;
    if (!col.field) { toast(`${col.label} is worked out${col.how ? ` (${col.how(p)})` : ''}. Change the figures it comes from.`, 'info'); return; }
    const v = col.get(p);
    setEditing({ value: initial ?? (v == null ? '' : String(v)), fromBar });
  };
  const finishEdit = (move: 'down' | 'up' | 'right' | 'left' | 'none' = 'none') => {
    const cur = editingRef.current;
    if (!cur) return;
    const { p, col } = cellAt(focus.r, focus.c);
    setEditing(null);
    focusSink();
    if (p && col?.field) {
      let value: string | number | null = cur.value.trim();
      if (col.kind !== 'text') {
        const n = parseNum(value);
        if (Number.isNaN(n)) { toast(`“${cur.value}” is not a number.`, 'bad'); return; }
        value = n;
      }
      const before = col.get(p);
      const same = col.field.startsWith('list:') ? (value === '' || value == null ? !p.prices[Number(col.field.slice(5))]?.typed : value === before && p.prices[Number(col.field.slice(5))]?.typed) : String(before ?? '') === String(value ?? '');
      if (!same) void commit([{ productId: p.id, field: col.field, value }], `${col.label} of ${p.name}`);
    }
    if (move === 'down') moveTo(nextRow(focus.r, 1), focus.c);
    if (move === 'up') moveTo(nextRow(focus.r, -1), focus.c);
    if (move === 'right') moveTo(focus.r, focus.c + 1);
    if (move === 'left') moveTo(focus.r, focus.c - 1);
  };
  const nextRow = (r: number, d: 1 | -1) => {
    const k = visibleRows.indexOf(r);
    const n = visibleRows[Math.max(0, Math.min(visibleRows.length - 1, (k < 0 ? 0 : k) + d))];
    return n ?? r;
  };
  useEffect(() => { if (editing && !editing.fromBar) { const el = editRef.current; el?.focus(); if (el) { if (startedBy.current === 'type') el.setSelectionRange(el.value.length, el.value.length); else el.select(); } } }, [editing?.fromBar, editing === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectedEditable = (): { p: PbProduct; col: Col }[] => {
    const out: { p: PbProduct; col: Col }[] = [];
    for (let r = sel.r0; r <= sel.r1; r++) {
      if (!yOfRow.has(r)) continue;
      for (let c = sel.c0; c <= sel.c1; c++) { const col = cols[c]; if (col?.field && rows[r]) out.push({ p: rows[r], col }); }
    }
    return out;
  };

  const clearSelection = () => {
    const cells = selectedEditable().filter(({ col }) => col.field !== 'name');
    if (!cells.length) return;
    void commit(cells.map(({ p, col }) => ({ productId: p.id, field: col.field!, value: col.kind === 'text' ? '' : null })), cells.length > 1 ? `Cleared ${cells.length} cells` : `Cleared ${cells[0].col.label}`);
  };

  const fillDown = () => {
    if (sel.r1 === sel.r0) return;
    const edits: Edit[] = [];
    for (let c = sel.c0; c <= sel.c1; c++) {
      const col = cols[c]; const top = rows[sel.r0];
      if (!col?.field || !top) continue;
      const v = col.field.startsWith('list:') ? (top.prices[Number(col.field.slice(5))]?.typed ? top.prices[Number(col.field.slice(5))].price : null) : col.get(top);
      for (let r = sel.r0 + 1; r <= sel.r1; r++) if (rows[r] && yOfRow.has(r)) edits.push({ productId: rows[r].id, field: col.field, value: v });
    }
    void commit(edits, `Filled down ${edits.length} cells`);
  };

  const copyText = () => {
    const lines: string[] = [];
    for (let r = sel.r0; r <= sel.r1; r++) {
      if (!yOfRow.has(r) || !rows[r]) continue;
      const cells: string[] = [];
      for (let c = sel.c0; c <= sel.c1; c++) cells.push(clip(cols[c], cols[c].get(rows[r])));
      lines.push(cells.join('\t'));
    }
    return lines.join('\n');
  };
  const onCopy = (e: React.ClipboardEvent) => {
    if (editing) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', copyText());
    const n = (sel.r1 - sel.r0 + 1) * (sel.c1 - sel.c0 + 1);
    toast(n > 1 ? `Copied ${n} cells. Paste them into Excel or back here.` : 'Copied.', 'info');
  };
  const onCut = (e: React.ClipboardEvent) => { onCopy(e); clearSelection(); };
  const onPaste = (e: React.ClipboardEvent) => {
    if (editing) return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain').replace(/\r/g, '').replace(/\n$/, '');
    if (!text) return;
    const grid = text.split('\n').map((l) => l.split('\t'));
    const edits: Edit[] = []; let skipped = 0; let bad = 0;
    const single = grid.length === 1 && grid[0].length === 1;
    const rTargets = single ? visibleRows.filter((r) => r >= sel.r0 && r <= sel.r1) : null;
    const put = (r: number, c: number, raw: string) => {
      const p = rows[r]; const col = cols[c];
      if (!p || !col) return;
      if (!col.field) { skipped++; return; }
      if (col.kind === 'text') { edits.push({ productId: p.id, field: col.field, value: raw.trim() }); return; }
      const n = parseNum(raw);
      if (Number.isNaN(n)) { bad++; return; }
      edits.push({ productId: p.id, field: col.field, value: n });
    };
    if (single && rTargets) { for (const r of rTargets) for (let c = sel.c0; c <= sel.c1; c++) put(r, c, grid[0][0]); }
    else {
      let r = sel.r0;
      for (const line of grid) {
        if (r >= rows.length) break;
        line.forEach((raw, k) => put(r, sel.c0 + k, raw));
        r = nextRow(r, 1) === r ? rows.length : nextRow(r, 1);
      }
    }
    if (edits.length) void commit(edits, edits.length > 1 ? `Pasted ${edits.length} cells` : 'Pasted a cell');
    const notes = [skipped ? `${skipped} worked-out cells were left as they are` : '', bad ? `${bad} values were not numbers` : ''].filter(Boolean);
    if (notes.length) toast(notes.join('; ') + '.', bad ? 'bad' : 'info');
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const pending = editingRef.current;
    if (pending) {
      if (pending.fromBar || document.activeElement === editRef.current) return;
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) { e.preventDefault(); setEditing({ value: pending.value + e.key }); }
      else if (e.key === 'Enter') { e.preventDefault(); finishEdit(e.shiftKey ? 'up' : 'down'); }
      else if (e.key === 'Tab') { e.preventDefault(); finishEdit(e.shiftKey ? 'left' : 'right'); }
      else if (e.key === 'Backspace') { e.preventDefault(); setEditing({ value: pending.value.slice(0, -1) }); }
      else if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    if (mod && (k === 'z' || k === 'Z') && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (mod && (k === 'y' || ((k === 'z' || k === 'Z') && e.shiftKey))) { e.preventDefault(); redo(); return; }
    if (mod && (k === 'd' || k === 'D')) { e.preventDefault(); fillDown(); return; }
    if (mod && (k === 'a' || k === 'A')) { e.preventDefault(); setAnchor({ r: 0, c: 0 }); setFocus({ r: rows.length - 1, c: cols.length - 1 }); return; }
    if (mod && (k === 'f' || k === 'F')) { e.preventDefault(); document.getElementById('pb-search')?.focus(); return; }
    const ext = e.shiftKey;
    const f = focus;
    const pageRows = Math.max(1, Math.floor((viewport.height - 60) / ROW));
    switch (k) {
      case 'ArrowDown': e.preventDefault(); moveTo(mod ? rows.length - 1 : nextRow(f.r, 1), f.c, ext); return;
      case 'ArrowUp': e.preventDefault(); moveTo(mod ? 0 : nextRow(f.r, -1), f.c, ext); return;
      case 'ArrowRight': e.preventDefault(); moveTo(f.r, mod ? cols.length - 1 : f.c + 1, ext); return;
      case 'ArrowLeft': e.preventDefault(); moveTo(f.r, mod ? 0 : f.c - 1, ext); return;
      case 'PageDown': e.preventDefault(); moveTo(f.r + pageRows, f.c, ext); return;
      case 'PageUp': e.preventDefault(); moveTo(f.r - pageRows, f.c, ext); return;
      case 'Home': e.preventDefault(); moveTo(mod ? 0 : f.r, 0, ext); return;
      case 'End': e.preventDefault(); moveTo(mod ? rows.length - 1 : f.r, cols.length - 1, ext); return;
      case 'Tab': e.preventDefault(); moveTo(f.r, f.c + (e.shiftKey ? -1 : 1)); return;
      case 'Enter': e.preventDefault(); if (e.shiftKey) moveTo(nextRow(f.r, -1), f.c); else startEdit(); return;
      case 'F2': e.preventDefault(); startEdit(); return;
      case 'Delete': case 'Backspace': e.preventDefault(); clearSelection(); return;
      case 'Escape': setAnchor(f); return;
      case 'Insert': e.preventDefault(); void addRow(); return;
      default:
        if (k.length === 1 && !mod && !e.altKey) { e.preventDefault(); startEdit(k); }
    }
  };

  const addingRow = useRef(false); // a double click adds one row
  const [adding, setAdding] = useState(false);
  const addRow = async () => {
    if (addingRow.current) return;
    addingRow.current = true; setAdding(true);
    const after = rows[focus.r];
    const sheetName = sheet === ALL ? after?.sheet || book.sheets[0] || 'General' : sheet;
    try {
      const res = await post<{ ids: number[]; batch: string }>('/products', { rows: [{ name: 'New product', sheet: sheetName, section: after?.section || '' }], afterId: after?.id });
      await reload();
      setQ(''); setSort(null);
      toast('Added a row. Type its name.', 'ok', { label: 'Undo', run: () => { void post('/undo', { batch: res.batch }).then(reload).catch((e) => toast((e as Error).message, 'bad')); } });
      setTimeout(() => {
        setBook((b) => { if (b) { const list = b.products.filter((p) => sheet === ALL || p.sheet === sheetName); const r = list.findIndex((p) => p.id === res.ids[0]); if (r >= 0) { const c = cols.findIndex((x) => x.key === 'name'); setAnchor({ r, c }); setFocus({ r, c }); setEditing({ value: '' }); } } return b; });
      }, 30);
    } catch (e) { toast((e as Error).message, 'bad'); }
    // The second click of a slow double click must not add another row either.
    finally { setTimeout(() => { addingRow.current = false; setAdding(false); }, 400); }
  };
  const [confirmRemove, setConfirmRemove] = useState<PbProduct[] | null>(null);
  const removeRows = async (list: PbProduct[]) => {
    setConfirmRemove(null);
    try {
      const res = await post<{ batch: string }>('/products/remove', { ids: list.map((p) => p.id) });
      await reload();
      toast(list.length > 1 ? `Removed ${list.length} products.` : `Removed ${list[0].name}.`, 'ok', { label: 'Undo', run: () => { void post('/undo', { batch: res.batch }).then(reload).catch((e) => toast((e as Error).message, 'bad')); } });
    } catch (e) { toast((e as Error).message, 'bad'); }
  };
  const selectedProducts = () => visibleRows.filter((r) => r >= sel.r0 && r <= sel.r1).map((r) => rows[r]).filter(Boolean);

  const [adjusting, setAdjusting] = useState(false);
  const adjustable = selectedEditable().filter(({ col }) => col.kind === 'money');
  const applyAdjust = (op: string, amount: number, roundStep: number) => {
    const edits: Edit[] = [];
    for (const { p, col } of adjustable) {
      const v = col.get(p);
      if (op !== 'set' && (v == null || typeof v !== 'number')) continue;
      let n = op === 'set' ? amount : op === 'pct' ? (v as number) * (1 + amount / 100) : (v as number) + amount;
      if (roundStep > 0) n = Math.round(n / roundStep) * roundStep;
      edits.push({ productId: p.id, field: col.field!, value: Math.round(n * 100) / 100 });
    }
    setAdjusting(false);
    void commit(edits, `Adjusted ${edits.length} prices`);
  };

  const stats = useMemo(() => {
    let n = 0; let sum = 0; let count = 0;
    if ((sel.r1 - sel.r0 + 1) * (sel.c1 - sel.c0 + 1) <= 1) return null;
    for (let r = sel.r0; r <= sel.r1; r++) {
      if (!yOfRow.has(r) || !rows[r]) continue;
      for (let c = sel.c0; c <= sel.c1; c++) { const v = cols[c]?.get(rows[r]); if (v != null && v !== '') count++; if (typeof v === 'number') { n++; sum += v; } }
    }
    return { count, n, sum, avg: n ? sum / n : 0 };
  }, [sel, rows, cols, yOfRow]);

  const focusP = rows[focus.r];
  const focusCol = cols[focus.c];
  const ref = focusCol && focusP ? `${colName(focus.c)}${focus.r + 1}` : '';
  const sheetTitle = useMemo(() => sheetNames(book.products, book.sheets), [book.products, book.sheets]);
  const sheetCounts = useMemo(() => { const m = new Map<string, number>(); for (const p of book.products) m.set(p.sheet, (m.get(p.sheet) || 0) + 1); return m; }, [book.products]);
  const bands = useMemo(() => {
    const out: { label: string; from: number; width: number; list: boolean }[] = [];
    cols.forEach((c, i) => {
      const last = out[out.length - 1];
      if (last && last.label === c.band && !(c.frozen && !cols[i - 1]?.frozen)) last.width += c.width;
      else out.push({ label: c.band, from: i, width: c.width, list: book.lists.some((l) => l.name === c.band) });
    });
    return out;
  }, [cols, book.lists]);
  const first = Math.max(0, Math.floor(viewport.top / ROW) - 8);
  const last = Math.min(items.length, Math.ceil((viewport.top + viewport.height) / ROW) + 8);
  const stickyLeft = (i: number) => (cols[i]?.frozen ? lefts[i] : undefined);

  const cellClass = (p: PbProduct, col: Col, r: number, c: number) => {
    const cls = ['pb-cell'];
    if (col.kind !== 'text') cls.push('num');
    if (!col.field) cls.push('calc');
    else if (col.field.startsWith('list:')) cls.push(col.typed?.(p) ? 'typed' : 'rule');
    const t = col.tone?.(p); if (t) cls.push(`tone-${t}`);
    if (col.frozen) { cls.push('frozen'); if (c === frozenCount - 1) cls.push('last'); }
    if (inSel(r, c)) cls.push('in');
    if (r === focus.r && c === focus.c) cls.push('active');
    if (col.field && errCells.has(`${p.id}:${col.field}`)) cls.push('err');
    return cls.join(' ');
  };

  const onCellDown = (e: React.MouseEvent, r: number, c: number) => {
    if (e.button !== 0) return;
    if (editing) finishEdit();
    if (e.shiftKey) setFocus({ r, c }); else { setAnchor({ r, c }); setFocus({ r, c }); }
    dragging.current = true;
    focusSink();
  };
  useEffect(() => { const up = () => { dragging.current = false; }; window.addEventListener('mouseup', up); return () => window.removeEventListener('mouseup', up); }, []);

  const editorStyle = (): React.CSSProperties => {
    const c = focus.c; const col = cols[c];
    const y = (yOfRow.get(focus.r) ?? 0) + 22 + HEAD;
    const x = col?.frozen ? viewport.left + lefts[c] : lefts[c];
    return { top: y, left: x, width: Math.max(col?.width || 100, col?.kind === 'text' ? 260 : 120), textAlign: col?.kind === 'text' ? 'left' : 'right' };
  };

  const [colMenu, setColMenu] = useState(false);
  const optional = allCols.filter((c) => !c.frozen && (c.optional || c.key.startsWith('markup:') || c.key === 'tally' || c.key === 'notes' || ['cost', 'landing', 'fixed', 'total', 'discount_pct'].includes(c.key)));

  return (
    <div className="pb-sheet pb">
      <div className="pb-toolbar">
        <div className="pb-search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4-4" /></svg>
          <input id="pb-search" className="pb-input" placeholder="Find a code or product" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') setQ(''); focusSink(); } }} />
        </div>
        <Seg<Show> value={show} onChange={setShow} options={[
          { key: 'all', label: 'All' },
          { key: 'look', label: 'Needs a look', title: 'No RLP, no cost, or dealer price below cost' },
          { key: 'below', label: 'Below cost', title: `${dealerList?.name || 'Dealer'} price under the total cost` },
          { key: 'untallied', label: 'Not in Tally', title: 'Not linked to any Tally item' },
          { key: 'typed', label: 'Typed prices', title: 'Prices typed over a list’s rule' },
        ]} />
        <div className="pb-grow" />
        <Btn disabled={adding} onClick={() => void addRow()} title="Add a product below the selected one (Insert)">+ Product</Btn>
        <Btn disabled={!adjustable.length} onClick={() => setAdjusting(true)} title="Raise or cut the selected prices by a % or an amount">Adjust {adjustable.length > 1 ? `${adjustable.length} prices` : 'prices'}</Btn>
        <Btn onClick={() => { const list = selectedProducts(); if (list.length) setConfirmRemove(list); }} title="Remove the selected rows">Remove rows</Btn>
        <div style={{ position: 'relative' }}>
          <Btn onClick={() => setColMenu((v) => !v)}>Columns</Btn>
          {colMenu && (
            <div className="pb-menu" style={{ right: 0, top: 36 }} onMouseLeave={() => setColMenu(false)}>
              {optional.map((c) => (
                <label key={c.key}><input type="checkbox" checked={!hidden.has(c.key)} onChange={() => setHidden((h) => { const n = new Set(h); if (n.has(c.key)) n.delete(c.key); else n.add(c.key); return n; })} />{c.key.startsWith('markup:') ? `${c.band} markup` : c.label}</label>
              ))}
              <hr />
              <button onClick={() => { setColMenu(false); onNewColumn(); }}>+ A column of your own</button>
            </div>
          )}
        </div>
        <Btn tone="primary" onClick={onOpenLists}>Price lists</Btn>
      </div>

      <div className="pb-fx">
        <div className="pb-fx-ref">{ref}</div>
        <div className="pb-fx-f">fx</div>
        <div className="pb-fx-body">
          {focusP && focusCol && (editing?.fromBar ? (
            <input autoFocus value={editing.value} onChange={(e) => setEditing({ value: e.target.value, fromBar: true })}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); finishEdit('down'); } if (e.key === 'Escape') { setEditing(null); focusSink(); } }}
              onBlur={() => finishEdit()} />
          ) : focusCol.field ? (
            <>
              <span className="v" onClick={() => startEdit(undefined, true)} style={{ cursor: 'text' }}>{display(focusCol, focusCol.get(focusP)) || <span className="missing">empty -- type to fill</span>}</span>
              <span className="how">{focusCol.how ? focusCol.how(focusP) : `${focusP.name}${focusP.source ? ` · from ${focusP.source}` : ''}${focusP.updated_by ? ` · last changed by ${focusP.updated_by}` : ''}`}</span>
            </>
          ) : (
            <>
              <span className="v">{display(focusCol, focusCol.get(focusP)) || '—'}</span>
              <span className="how">{focusCol.how?.(focusP)}</span>
            </>
          ))}
        </div>
      </div>

      <div ref={scrollRef} className="pb-scroll" tabIndex={-1} onFocus={(e) => { if (e.target === scrollRef.current) focusSink(); }} onScroll={onScroll} onKeyDown={onKeyDown} onCopy={onCopy} onCut={onCut} onPaste={onPaste}
        aria-label="Price list. Arrow keys move, type to edit, Enter to edit, Ctrl+C and Ctrl+V work with Excel.">
        <div className="pb-grid" style={{ width, height: items.length * ROW + 22 + HEAD }}>
          <div className="pb-hrow" style={{ width }}>
            <div className="pb-band" style={{ width: 46, position: 'sticky', left: 0, zIndex: 3, background: 'var(--surface-2)' }} />
            {bands.map((b, k) => (
              <div key={k} className={`pb-band${b.list ? ' list' : ''}`} style={{ width: b.width, ...(cols[b.from]?.frozen ? { position: 'sticky', left: lefts[b.from], zIndex: 3, background: 'var(--surface-2)' } : {}) }}>{b.label}</div>
            ))}
          </div>
          <div className="pb-hrow" style={{ top: 22, width }}>
            <div className="pb-hcell" style={{ width: 46, position: 'sticky', left: 0, zIndex: 3 }} />
            {cols.map((c, i) => (
              <div key={c.key} className={`pb-hcell${c.kind !== 'text' ? ' num' : ''}${!c.field ? ' calc' : ''}${i >= sel.c0 && i <= sel.c1 ? ' sel' : ''}`}
                style={{ width: c.width, ...(c.frozen ? { position: 'sticky', left: lefts[i], zIndex: 3, background: 'var(--surface-2)' } : {}) }}
                title={`${c.field ? 'Typed in' : 'Worked out'}. Click to select the column, double-click to sort.`}
                onMouseDown={(e) => { if (e.shiftKey) setFocus({ r: rows.length - 1, c: i }); else { setAnchor({ r: 0, c: i }); setFocus({ r: rows.length - 1, c: i }); } focusSink(); }}
                onDoubleClick={() => setSort((s) => (s?.key !== c.key ? { key: c.key, dir: 1 } : s.dir === 1 ? { key: c.key, dir: -1 } : null))}>
                <span>{c.label}</span>{sort?.key === c.key && <span className="sort">{sort.dir === 1 ? '▲' : '▼'}</span>}
              </div>
            ))}
          </div>

          {items.slice(first, last).map((it, k) => {
            const y = (first + k) * ROW + 22 + HEAD;
            if (it.kind === 'group') {
              const open = !closed.has(it.key);
              return (
                <div key={`g:${it.key}`} className="pb-group" style={{ top: y, width }}>
                  <div className="pb-group-label">
                    <button onClick={() => setClosed((s) => { const n = new Set(s); if (n.has(it.key)) n.delete(it.key); else n.add(it.key); return n; })} aria-label={open ? 'Fold' : 'Unfold'}>{open ? '▾' : '▸'}</button>
                    {it.section}<em>{it.count}</em>
                  </div>
                </div>
              );
            }
            const { p, i: r } = it;
            return (
              <div key={p.id} className="pb-row" style={{ top: y, width }}>
                <div className={`pb-cell rownum${r >= sel.r0 && r <= sel.r1 ? ' sel' : ''}`}
                  onMouseDown={(e) => { if (e.shiftKey) setFocus({ r, c: cols.length - 1 }); else { setAnchor({ r, c: 0 }); setFocus({ r, c: cols.length - 1 }); } dragging.current = true; focusSink(); }}>{r + 1}</div>
                {cols.map((col, c) => {
                  const v = col.get(p);
                  return (
                    <div key={col.key} className={cellClass(p, col, r, c)} style={{ width: col.width, left: stickyLeft(c) }}
                      onMouseDown={(e) => onCellDown(e, r, c)}
                      onMouseEnter={() => { if (dragging.current) setFocus({ r, c }); }}
                      onDoubleClick={() => startEdit()}>
                      {display(col, v)}
                    </div>
                  );
                })}
              </div>
            );
          })}

          <textarea ref={sinkRef} className="pb-sink" aria-hidden tabIndex={-1} value="" onChange={() => {  }}
            onInput={(e) => { const v = (e.target as HTMLTextAreaElement).value; (e.target as HTMLTextAreaElement).value = ''; if (!v) return; const cur = editingRef.current; if (cur) setEditing({ value: cur.value + v }); else startEdit(v); }} />
          {editing && !editing.fromBar && (
            <input ref={editRef} className="pb-edit" style={editorStyle()} value={editing.value} onInput={(e) => e.stopPropagation()} onPaste={(e) => e.stopPropagation()} onCopy={(e) => e.stopPropagation()} onCut={(e) => e.stopPropagation()}
              onChange={(e) => setEditing({ value: e.target.value })}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') { e.preventDefault(); finishEdit(e.shiftKey ? 'up' : 'down'); }
                else if (e.key === 'Tab') { e.preventDefault(); finishEdit(e.shiftKey ? 'left' : 'right'); }
                else if (e.key === 'Escape') { e.preventDefault(); setEditing(null); focusSink(); }
                else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && cols[focus.c]?.kind !== 'text') { e.preventDefault(); finishEdit(e.key === 'ArrowDown' ? 'down' : 'up'); }
              }}
              onBlur={() => finishEdit()} />
          )}
          {!rows.length && <div className="pb-empty" style={{ position: 'absolute', top: 60, left: 0, right: 0 }}><div className="pb-empty-t">{q ? 'Nothing matches' : show !== 'all' ? 'Nothing here' : 'This sheet is empty'}</div><div className="pb-empty-s">{q ? 'Try fewer words, or another sheet.' : 'Add a product, or import your Excel under Import & export.'}</div></div>}
        </div>
      </div>

      <div className="pb-foot">
        <div className="pb-sheettabs">
          {book.sheets.length > 1 && <button className={sheet === ALL ? 'on' : ''} onClick={() => setSheet(ALL)}>All sheets<i>{book.products.length}</i></button>}
          {book.sheets.map((s) => <button key={s} className={sheet === s ? 'on' : ''} onClick={() => setSheet(s)} title={s}>{sheetTitle.get(s) || s}<i>{sheetCounts.get(s)}</i></button>)}
        </div>
        <div className="pb-status">
          {stats && <span>Count <b>{stats.count}</b></span>}
          {stats && stats.n > 0 && <span>Sum <b>{stats.sum.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b></span>}
          {stats && stats.n > 0 && <span>Average <b>{stats.avg.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</b></span>}
          <span className="pb-saved"><span className={`pb-dot${saving ? ' busy' : saveError ? ' bad' : ''}`} />{saving ? 'Saving…' : saveError ? 'Not saved' : 'All changes saved'}</span>
        </div>
      </div>

      {adjusting && <AdjustDialog count={adjustable.length} sample={adjustable[0] ? { label: adjustable[0].col.label, name: adjustable[0].p.name, value: adjustable[0].col.get(adjustable[0].p) as number | null } : null} onClose={() => setAdjusting(false)} onApply={applyAdjust} />}
      {confirmRemove && (
        <Dialog title={confirmRemove.length > 1 ? `Remove ${confirmRemove.length} products?` : `Remove ${confirmRemove[0].name}?`} onClose={() => setConfirmRemove(null)}
          footer={<><Btn onClick={() => setConfirmRemove(null)}>Keep</Btn><Btn tone="danger" onClick={() => void removeRows(confirmRemove)}>Remove</Btn></>}>
          <p style={{ color: 'var(--text-3)', fontSize: 'var(--t-sm)', margin: 0 }}>They leave the price book and its lists. Their Tally links stay, and Undo brings them back.</p>
        </Dialog>
      )}
    </div>
  );
}

function AdjustDialog({ count, sample, onClose, onApply }: { count: number; sample: { label: string; name: string; value: number | null } | null; onClose: () => void; onApply: (op: string, amount: number, round: number) => void }) {
  const [op, setOp] = useState<'pct' | 'add' | 'set'>('pct');
  const [amount, setAmount] = useState('5');
  const [round, setRound] = useState('0');
  const n = Number(amount);
  const ok = amount.trim() !== '' && Number.isFinite(n);
  const preview = sample?.value != null && ok ? (() => { let v = op === 'set' ? n : op === 'pct' ? sample.value * (1 + n / 100) : sample.value + n; if (Number(round) > 0) v = Math.round(v / Number(round)) * Number(round); return v; })() : null;
  return (
    <Dialog title={`Adjust ${count} ${count === 1 ? 'price' : 'prices'}`} onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" disabled={!ok} onClick={() => onApply(op, n, Number(round))}>Apply to {count}</Btn></>}>
      <div style={{ display: 'grid', gap: 12 }}>
        <Seg value={op} onChange={setOp} options={[{ key: 'pct', label: 'Change by %' }, { key: 'add', label: 'Add or take off ₹' }, { key: 'set', label: 'Set to ₹' }]} />
        <div>
          <label className="pb-label">{op === 'pct' ? 'Percent (use −5 to cut 5%)' : op === 'add' ? 'Rupees (use −10 to take off ₹10)' : 'Rupees'}</label>
          <input className="pb-input" style={{ width: '100%' }} autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && ok) onApply(op, n, Number(round)); }} />
        </div>
        <div>
          <label className="pb-label">Round to</label>
          <Seg value={round} onChange={setRound} options={[{ key: '0', label: 'Paise' }, { key: '1', label: '₹1' }, { key: '5', label: '₹5' }, { key: '10', label: '₹10' }]} />
        </div>
        {sample && preview != null && <div className="pb-note">{sample.name}: {sample.label} {fmt(sample.value)} → <b>{fmt(preview)}</b></div>}
        <p style={{ margin: 0, color: 'var(--text-3)', fontSize: 'var(--t-tiny)' }}>Only money cells you typed or imported change. Worked-out cells follow by themselves. Ctrl+Z undoes it.</p>
      </div>
    </Dialog>
  );
}
