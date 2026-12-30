export interface SyncCompanyRow {
  company?: string; key?: string;
  lastSyncedAt?: string | null; lastCheckedAt?: string | null;
  retired?: boolean; verdict?: { code?: string } | null;
}

const syncedAt = (c: SyncCompanyRow) => [c.lastCheckedAt, c.lastSyncedAt].filter(Boolean).sort().pop() as string | undefined;

export function syncBadge(rows: SyncCompanyRow[] | null | undefined, firm: string | null | undefined): { lastSync?: string | null; verdict?: string } {
  if (!rows) return {};
  const mine = firm && firm !== '__combined__' ? rows.filter((c) => c.key === firm || c.company === firm) : [];
  const pool = mine.length ? mine : rows;
  const codes = pool.map((c) => c.verdict?.code);
  const verdict = codes.includes('FAILED') ? 'FAILED'
    : codes.includes('REVIEW_REQUIRED') ? 'REVIEW_REQUIRED'
    : codes.includes('SYNCING') ? 'SYNCING'
    : 'OK';
  const dated = pool.filter((c) => syncedAt(c));
  if (mine.length) return { verdict, lastSync: dated.map(syncedAt).sort().pop() || null };
  const real = dated.filter((c) => !c.retired && !/testing/i.test(c.company || '') && (c.company || '') !== 'Alpha Electricals 15');
  const lastSync = (real.length ? real.map(syncedAt).sort()[0] : dated.map(syncedAt).sort().pop()) || null;
  return { verdict, lastSync };
}
