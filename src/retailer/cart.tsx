import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export interface CartLine { name: string; qty: number; unit: string; rate: number }
interface CartApi {
  lines: CartLine[];
  qtyOf: (name: string) => number;
  set: (line: Omit<CartLine, 'qty'>, qty: number) => void;
  clear: () => void;
  requestId: string;
  newRequest: () => void;
}
const Ctx = createContext<CartApi | null>(null);
const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

export function CartProvider({ owner, children }: { owner: string; children: React.ReactNode }) {
  const key = `avatar.retailer.cart.${owner}`;
  const [lines, setLines] = useState<CartLine[]>([]);
  const idKey = `${key}.id`;
  const [requestId, setRequestId] = useState(newId);
  useEffect(() => {
    if (!owner) return;
    try { const saved = JSON.parse(localStorage.getItem(key) || '[]'); if (Array.isArray(saved)) setLines(saved); } catch {  }
    try { const id = localStorage.getItem(idKey); if (id) setRequestId(id); else localStorage.setItem(idKey, requestId); } catch {  }
  }, [owner, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (owner) { try { localStorage.setItem(key, JSON.stringify(lines)); } catch {  } } }, [owner, key, lines]);

  const value = useMemo<CartApi>(() => ({
    lines,
    qtyOf: (name) => lines.find((l) => l.name === name)?.qty || 0,
    set: (line, qty) => setLines((cur) => {
      const rest = cur.filter((l) => l.name !== line.name);
      return qty > 0 ? [...rest, { ...line, qty }].sort((a, b) => a.name.localeCompare(b.name)) : rest;
    }),
    clear: () => setLines([]),
    requestId,
    newRequest: () => { const id = newId(); setRequestId(id); try { localStorage.setItem(idKey, id); } catch {  } },
  }), [lines, requestId, idKey]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartApi {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCart outside CartProvider');
  return c;
}
