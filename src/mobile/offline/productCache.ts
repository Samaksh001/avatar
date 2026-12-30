import { stockRepo } from '../../data/repositories';
import { containsTest } from '../../../server/lib/shopWords.mjs';
import { readPack, writePack } from './db';

export interface CachedProduct { name: string; group: string; closingQty: number; godowns?: Record<string, number>; godownsAt?: string | null }

let warmedKey: string | null = null; 

export function warmProductCache(ownerUserId: number, firm: string, role: string): void {
  const key = `${ownerUserId}:${firm}`;
  if (warmedKey === key) return;
  warmedKey = key;
  (async () => {
    try {
      const res = await stockRepo.summary(firm, 'stockItem', '');
      const rows: CachedProduct[] = (res.rows || []).map((r: any) => ({ name: r.name, group: r.group, closingQty: r.closingQty }));
      await writePack({ ownerUserId, firm, kind: 'products', role, data: rows });
    } catch {
      warmedKey = null; 
    }
  })();
}

export async function readCachedProducts(ownerUserId: number, firm: string): Promise<{ rows: CachedProduct[]; cachedAt: string } | null> {
  const pack = await readPack<CachedProduct[]>(ownerUserId, firm, 'products');
  return pack ? { rows: pack.data, cachedAt: pack.cachedAt } : null;
}

export function searchCachedProducts(rows: CachedProduct[], query: string, limit = 50): CachedProduct[] {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];
  const found = containsTest(q);
  return rows.filter((r) => found(r.name.toLowerCase())).slice(0, limit);
}
