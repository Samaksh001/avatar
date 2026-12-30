import React, { useState } from 'react';
import { post } from './api';
import type { PbBook, PbList } from './model';
import { Btn, Drawer, Pill, toast } from './ui';

type Draft = { id?: number; name: string; note: string; base: PbList['base']; base_list_id: number | null; op: 'less' | 'plus'; pct: string; use_product_discount: boolean; round_to: string };
const toDraft = (l?: PbList): Draft => l
  ? { id: l.id, name: l.name, note: l.note, base: l.base, base_list_id: l.base_list_id, op: l.op, pct: l.pct == null ? '' : String(l.pct), use_product_discount: !!l.use_product_discount, round_to: String(l.round_to || 0) }
  : { name: '', note: '', base: 'list', base_list_id: null, op: 'less', pct: '', use_product_discount: false, round_to: '1' };

function example(book: PbBook, d: Draft): string | null {
  const p = book.products.find((x) => x.rlp && x.landing) || book.products[0];
  if (!p) return null;
  let base: number | null = null; let from = '';
  if (d.base === 'rlp') { base = p.rlp; from = 'RLP'; }
  else if (d.base === 'landing') { base = (p.landing || 0) + (p.fixed || 0); from = 'total cost'; }
  else if (d.base === 'cost') { base = p.cost; from = 'purchase cost'; }
  else if (d.base === 'list' && d.base_list_id) { base = p.prices[d.base_list_id]?.price ?? null; from = book.lists.find((l) => l.id === d.base_list_id)?.name || ''; }
  if (base == null || d.base === 'none') return null;
  const pct = (d.use_product_discount ? Number(p.discount_pct) : 0) + (Number(d.pct) || 0);
  let v = d.op === 'plus' ? base * (1 + pct / 100) : base * (1 - pct / 100);
  if (Number(d.round_to) > 0) v = Math.round(v / Number(d.round_to)) * Number(d.round_to);
  return `${p.code} ${p.name}: ${from} ₹${base.toFixed(2)} → ₹${v.toFixed(2)}`;
}

export default function ListsDrawer({ book, onClose, reload }: { book: PbBook; onClose: () => void; reload: () => Promise<void> }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const ordersList = book.settings.ordersUseList;

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      await post('/lists', { ...draft, pct: draft.pct === '' ? null : Number(draft.pct), round_to: Number(draft.round_to) || 0 });
      await reload();
      toast(draft.id ? `Saved the ${draft.name} list.` : `Added the ${draft.name} list.`);
      setDraft(null);
    } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(false); }
  };
  const remove = async (l: PbList) => {
    try { await post(`/lists/${l.id}/remove`); await reload(); toast(`Removed the ${l.name} list. History can bring it back.`); } catch (e) { toast((e as Error).message, 'bad'); }
  };
  const setOrders = async (id: number | null) => {
    try { await post('/orders-list', { listId: id }); await reload(); toast(id ? `Orders now take prices from ${book.lists.find((l) => l.id === id)?.name}.` : 'Orders use the old price list again.'); } catch (e) { toast((e as Error).message, 'bad'); }
  };

  if (draft) {
    const others = book.lists.filter((l) => l.id !== draft.id);
    const ex = example(book, draft);
    const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
    return (
      <Drawer title={draft.id ? `Edit ${draft.name}` : 'New price list'} sub="A list works its prices out by a rule. You can still type over any single price in the grid." onClose={() => setDraft(null)}
        footer={<><Btn onClick={() => setDraft(null)}>Back</Btn><Btn tone="primary" disabled={busy || !draft.name.trim()} onClick={() => void save()}>{draft.id ? 'Save' : 'Add list'}</Btn></>}>
        <div style={{ display: 'grid', gap: 16 }}>
          <div>
            <label className="pb-label">Name</label>
            <input className="pb-input" style={{ width: '100%' }} autoFocus placeholder="Distributor, Sub-stockist, Project…" value={draft.name} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div>
            <label className="pb-label">Prices are worked out from</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <select className="pb-input" value={draft.base === 'list' ? `list:${draft.base_list_id ?? ''}` : draft.base} onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith('list:')) set({ base: 'list', base_list_id: Number(v.slice(5)) || null }); else set({ base: v as Draft['base'], base_list_id: null });
              }}>
                <option value="none">nothing, I type every price</option>
                <option value="rlp">RLP</option>
                <option value="landing">total cost (landing + fixed)</option>
                <option value="cost">purchase cost</option>
                {others.map((l) => <option key={l.id} value={`list:${l.id}`}>the {l.name} list</option>)}
              </select>
              {draft.base !== 'none' && (
                <>
                  <select className="pb-input" value={draft.op} onChange={(e) => set({ op: e.target.value as Draft['op'] })}>
                    <option value="less">less</option>
                    <option value="plus">plus</option>
                  </select>
                  {draft.base === 'rlp' && (
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t-sm)' }}>
                      <input type="checkbox" checked={draft.use_product_discount} onChange={(e) => set({ use_product_discount: e.target.checked })} />
                      each product’s dealer discount{draft.use_product_discount ? ', and' : ''}
                    </label>
                  )}
                  <input className="pb-input pb-num" style={{ width: 80, textAlign: 'right' }} placeholder="0" value={draft.pct} onChange={(e) => set({ pct: e.target.value })} />
                  <span style={{ fontSize: 'var(--t-sm)' }}>%</span>
                </>
              )}
            </div>
          </div>
          {draft.base !== 'none' && (
            <div>
              <label className="pb-label">Round to</label>
              <select className="pb-input" value={draft.round_to} onChange={(e) => set({ round_to: e.target.value })}>
                <option value="0">paise (no rounding)</option><option value="0.5">50 paise</option><option value="1">₹1</option><option value="5">₹5</option><option value="10">₹10</option>
              </select>
            </div>
          )}
          {ex && <div className="pb-note">For example, {ex}</div>}
          <div>
            <label className="pb-label">Note (who this list is for)</label>
            <textarea className="pb-input" style={{ width: '100%', height: 70, padding: 8 }} value={draft.note} onChange={(e) => set({ note: e.target.value })} />
          </div>
        </div>
      </Drawer>
    );
  }

  return (
    <Drawer title="Price lists" sub="One price book, a list for each kind of buyer. Each list has a rule; a price typed in the grid wins over the rule." onClose={onClose}
      footer={<Btn tone="primary" onClick={() => setDraft(toDraft())}>+ New list</Btn>}>
      <div style={{ display: 'grid', gap: 12 }}>
        {book.lists.map((l) => {
          const typedCount = book.products.filter((p) => p.prices[l.id]?.typed).length;
          const priced = book.products.filter((p) => p.prices[l.id]?.price != null).length;
          return (
            <div key={l.id} className="pb-card" style={{ padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
                <div style={{ fontFamily: 'var(--f-display)', fontWeight: 700, fontSize: 'var(--t-md)' }}>{l.name}</div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {ordersList === l.id && <Pill tone="accent" title="New orders take their prices from this list">Orders</Pill>}
                  <Btn small onClick={() => setDraft(toDraft(l))}>Edit</Btn>
                </div>
              </div>
              <div style={{ marginTop: 6, fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>{l.rule}</div>
              {l.note && <div style={{ marginTop: 4, fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{l.note}</div>}
              <div style={{ marginTop: 10, display: 'flex', gap: 14, alignItems: 'center', fontSize: 'var(--t-tiny)', color: 'var(--text-3)', flexWrap: 'wrap' }}>
                <span><b style={{ color: 'var(--text)' }}>{priced}</b> priced</span>
                <span><b style={{ color: 'var(--text)' }}>{typedCount}</b> typed over the rule</span>
                <span style={{ flex: 1 }} />
                {ordersList === l.id
                  ? <Btn small tone="ghost" onClick={() => void setOrders(null)}>Stop using for orders</Btn>
                  : <Btn small tone="ghost" onClick={() => void setOrders(l.id)} title="Orders made in the app take this list's price for every product in the book">Use for orders</Btn>}
                <Btn small tone="ghost" onClick={() => void remove(l)}>Remove</Btn>
              </div>
            </div>
          );
        })}
        <div className="pb-note" style={{ marginTop: 4 }}>
          A rule can build on another list, for example <b>Distributor = Dealer less 5%, rounded to ₹1</b>, so changing an RLP moves every list at once.
        </div>
      </div>
    </Drawer>
  );
}
