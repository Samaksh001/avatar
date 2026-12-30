import type { DataSourceAdapter } from './types';

const SAMPLE_FIRMS = ['Sample Traders (SAMPLE)', 'Sample Distributors (SAMPLE)'];

function grouped(names: string[]) {
  const rows = names.map((name, i) => ({
    name, amount: Math.round(50000 / (i + 1)), qty: (10 - i) * 4, voucherCount: 12 - i,
    contribution: Math.round((100 / (i + 1)) / 2), growth: i % 2 ? 12.5 : -4.2, prev: 40000,
  }));
  const total = rows.reduce((a, r) => a + r.amount, 0);
  return {
    groupBy: 'ledger', groupByLabel: 'Ledger (SAMPLE)', itemMode: false, rows,
    total: { amount: total, qty: 0, voucherCount: rows.length },
    chart: rows.map((r) => ({ name: r.name, value: r.amount })),
    warnings: ['This is SAMPLE data — no real synced data was found at the configured folder.'],
  };
}

export class MockAdapter implements DataSourceAdapter {
  readonly id = 'mock';
  readonly label = 'SAMPLE Data (no real data found)';

  async get<T>(path: string): Promise<T> {
    if (path === '/companies') {
      return { ok: true, sample: true, dataPath: '(sample)', defaultPath: '',
        companies: SAMPLE_FIRMS.map((n, i) => ({ key: `sample-${i}`, name: n, dbPath: '', sizeBytes: 0, mtime: 0 })) } as T;
    }
    if (path === '/dashboard') {
      return {
        sample: true,
        kpis: {
          sales: { amount: 1250000, count: 84 }, purchase: { amount: 980000, count: 41 },
          receipt: { amount: 1100000, count: 76 }, payment: { amount: 870000, count: 52 },
          receivable: { amount: 540000, count: 23 }, payable: { amount: 310000, count: 11 },
          cashBank: { amount: 220000, count: 0 }, stockValue: { amount: 760000, count: 120 },
          salesOrder: { amount: 430000, count: 14 }, voucherCount: { amount: 0, count: 253 },
        },
        trend: ['Apr 2026', 'May 2026', 'Jun 2026'].map((name, i) => ({ name, sales: 400000 + i * 50000, purchase: 320000 + i * 30000, receipt: 360000, payment: 290000 })),
        topLedgers: grouped(['ABC Retail (SAMPLE)', 'XYZ Stores (SAMPLE)']).chart,
        topItems: grouped(['Item A (SAMPLE)', 'Item B (SAMPLE)']).chart,
        topGroups: grouped(['Group 1 (SAMPLE)']).chart,
        vtypeDist: grouped(['Sales (SAMPLE)', 'Receipt (SAMPLE)']).chart,
      } as T;
    }
    if (path === '/report') return grouped(['ABC Retail (SAMPLE)', 'XYZ Stores (SAMPLE)', 'PQR Mart (SAMPLE)']) as T;
    return { rows: [], total: {}, sample: true, warnings: ['SAMPLE data.'] } as T;
  }
  async post<T>(): Promise<T> { return { rows: [], sample: true } as T; }
}
