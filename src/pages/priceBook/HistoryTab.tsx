import React, { useEffect, useState } from 'react';
import { get, post } from './api';
import { Btn, Dialog, Empty, Pill, Spinner, toast } from './ui';

interface Batch { batch: string; at: string; by: string | null; label: string; changes: number; undone: number; kind: string | null }
interface Line { id: number; product_id: number | null; field: string; old: string | null; new: string | null }
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const FIELD: Record<string, string> = { rlp: 'RLP', cost: 'Purchase', landing: 'Landing', fixed: 'Fixed', discount_pct: 'Dealer disc.', planned: 'Sheet selling', name: 'Name', code: 'Code', section: 'Section', sheet: 'Sheet', notes: 'Notes', gst_pct: 'GST %', unit: 'Unit', active: 'In the book' };

export default function HistoryTab({ reload, names }: { reload: () => Promise<void>; names: Map<number, string> }) {
  const [rows, setRows] = useState<Batch[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const load = async () => { try { setRows((await get<{ rows: Batch[] }>('/history')).rows); } catch (e) { toast((e as Error).message, 'bad'); } };
  useEffect(() => { void load(); }, []);
  const show = async (b: string) => {
    if (open === b) { setOpen(null); return; }
    setOpen(b);
    try { setLines((await get<{ rows: Line[] }>(`/history/${b}`)).rows); } catch { setLines([]); }
  };
  const [asking, setAsking] = useState<{ b: Batch; why: string } | null>(null);
  const undo = async (b: Batch, newer = '') => {
    setAsking(null);
    try {
      const r = await post<{ kept?: number }>('/undo', { batch: b.batch, newer });
      toast(r.kept ? `Undone: ${b.label}. ${r.kept} changed again later ${r.kept === 1 ? 'was' : 'were'} left as now.` : `Undone: ${b.label}`);
      await Promise.all([load(), reload()]);
    } catch (e) {
      if ((e as { status?: number }).status === 409 && !newer) setAsking({ b, why: (e as Error).message });
      else toast((e as Error).message, 'bad');
    }
  };
  if (!rows) return <Spinner />;
  if (!rows.length) return <Empty title="No changes yet" sub="Every edit, import and list change shows up here, and can be undone." />;
  return (
    <section className="pb-card">
      {asking && (
        <Dialog title="Undo an older change?" onClose={() => setAsking(null)} footer={<>
          <Btn onClick={() => setAsking(null)}>Do not undo</Btn>
          {asking.b.changes > 1 && !asking.b.kind && <Btn onClick={() => void undo(asking.b, 'keep')}>Undo only the rest</Btn>}
          <Btn tone="danger" onClick={() => void undo(asking.b, 'replace')}>Undo all, lose the newer values</Btn>
        </>}><p>{asking.why}</p></Dialog>
      )}
      <div className="pb-card-h"><div><h3>Every change to the book</h3><p>Newest first. Undo puts the old figures back; an import’s undo restores the whole book from its backup.</p></div></div>
      <table className="pb-table">
        <thead><tr><th>When</th><th>Who</th><th>What</th><th className="num">Cells</th><th /></tr></thead>
        <tbody>
          {rows.map((b) => (
            <React.Fragment key={b.batch}>
              <tr>
                <td className="dim" style={{ whiteSpace: 'nowrap' }}>{when(b.at)}</td>
                <td>{b.by || '—'}</td>
                <td><button style={{ fontWeight: 600, textAlign: 'left' }} onClick={() => void show(b.batch)}>{b.label || 'A change'}</button> {b.undone ? <Pill tone="mute">undone</Pill> : null}</td>
                <td className="num dim">{b.changes}</td>
                <td style={{ textAlign: 'right' }}>{!b.undone && b.kind !== '__undo' && <Btn small onClick={() => void undo(b)}>Undo</Btn>}</td>
              </tr>
              {open === b.batch && (
                <tr><td colSpan={5} style={{ background: 'var(--surface-2)' }}>
                  {lines.filter((l) => !l.field.startsWith('__')).slice(0, 200).map((l) => (
                    <div key={l.id} style={{ fontSize: 'var(--t-sm)', padding: '2px 0' }}>
                      <b>{l.product_id ? names.get(l.product_id) || `#${l.product_id}` : ''}</b> · {FIELD[l.field] || (l.field.startsWith('list:') ? 'List price' : l.field.startsWith('col:') ? 'Your column' : l.field)}: <span className="dim">{l.old ?? 'empty'}</span> → {l.new ?? 'empty'}
                    </div>
                  ))}
                  {lines.some((l) => l.field.startsWith('__')) && lines.filter((l) => !l.field.startsWith('__')).length === 0 && <div className="dim">{b.label}</div>}
                </td></tr>
              )}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </section>
  );
}
