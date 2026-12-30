
export interface SaveCase {
  owner: number | null;      
  keyOf: number | null;      
  openedFor: number | 'nobody' | undefined; 
  mainOf: number | null;     
  noPersonKeys: boolean;     
}
export type SaveTo =
  | { to: 'main' }
  | { to: 'signin' }         
  | { to: 'waiting'; uid: number; whole: boolean } 
  | { to: 'nowhere' };

export function whereToSave(c: SaveCase): SaveTo {
  const rightKey = c.keyOf !== null && (c.owner === null || c.owner === c.keyOf);
  if (rightKey && c.openedFor === c.keyOf) return { to: 'main' };
  if (c.noPersonKeys && c.keyOf === null && c.mainOf === null && c.openedFor !== undefined) return { to: 'signin' };
  if (c.owner === null) return { to: 'nowhere' };
  return { to: 'waiting', uid: c.owner, whole: c.openedFor === c.owner };
}

export function mayOpenWaiting(copyOf: number, keyOf: number | null): boolean {
  return keyOf !== null && Number(copyOf) === Number(keyOf);
}

type Row = { key?: string; ownerUserId?: number };
const parse = (text: string | null) => { try { return text ? JSON.parse(text) : null; } catch { return null; } };
const rowsOf = (saved: any): Row[] => (Array.isArray(saved?.state?.items) ? saved.state.items : []);

export function joinCopies(older: string | null, newer: string | null, uid: number, whole: boolean): string | null {
  const a = parse(older); const b = parse(newer);
  if (!b) return older;
  const own = rowsOf(b).filter((r) => r && (r.ownerUserId == null || Number(r.ownerUserId) === Number(uid)));
  const have = new Set(own.map((r) => r.key));
  const items = whole ? own : [...own, ...rowsOf(a).filter((r) => !have.has(r?.key))];
  return JSON.stringify({ ...(a || b), state: { ...(a?.state || b.state), items } });
}


export function forOldApp(text: string): string | null {
  const s = parse(text);
  if (!s?.state) return null;
  const items = rowsOf(s).map((r: any) => (r?.status === 'syncing' ? { ...r, status: 'pending' } : r));
  return JSON.stringify({ ...s, state: { clientId: s.state.clientId, items } });
}

export function joinOldCopy(own: string | null, old: string, uid: number): { mine: string | null; others: Map<number, string> } {
  const o = parse(old); const m = parse(own);
  const others = new Map<number, string>();
  if (!o?.state) return { mine: own, others };
  const oldMine: Row[] = [];
  const byOwner = new Map<number, Row[]>();
  for (const r of rowsOf(o)) {
    if (!r) continue;
    if (r.ownerUserId == null || Number(r.ownerUserId) === Number(uid)) oldMine.push(r);
    else byOwner.set(Number(r.ownerUserId), [...(byOwner.get(Number(r.ownerUserId)) || []), r]);
  }
  for (const [owner, rows] of byOwner) others.set(owner, JSON.stringify({ ...o, state: { ...o.state, items: rows } }));
  if (!m?.state) return { mine: JSON.stringify({ ...o, state: { ...o.state, items: oldMine } }), others };
  const sameRun = !!m.state.clientId && m.state.clientId === o.state.clientId;
  const ownRows = rowsOf(m);
  const have = new Set(ownRows.map((r) => r?.key));
  const items = sameRun ? oldMine : [...ownRows, ...oldMine.filter((r) => !have.has(r.key))];
  return { mine: JSON.stringify({ ...m, state: { ...m.state, items } }), others };
}
