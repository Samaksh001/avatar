import * as Reports from '../../../server/lib/reports.mjs';
import { activateHistoricalPartition, historicalActivePointerKey, uploadAndVerifyHistoricalPartition } from './historicalArchiveStore.mjs';
import { HISTORICAL_REPORT_ITEM_FIELDS, HISTORICAL_REPORT_ITEMS_FAMILY, HISTORICAL_REPORT_SCHEMA_VERSION, HISTORICAL_REPORT_VOUCHER_FIELDS, HISTORICAL_REPORT_VOUCHERS_FAMILY, projectHistoricalGroupedReportPeriod, readHistoricalGroupedReportWarehouse } from './historicalGroupedReport.mjs';
import { stagePartition } from './lifecyclePolicy.mjs';
import { createWorkerHistoricalParquetCodec } from './parquetWorkerCodec.mjs';

const warehouse = {
  name: 'Synthetic Co',
  vouchers: [
    { id: 1, externalKey: 'voucher-001', no: 'S/1', type: 'Sales', cls: 'SALES', date: '20240302', party: 'Retailer One', mag: 150.5, firm: 'Synthetic Co' },
    { id: 2, externalKey: 'voucher-002', no: 'S/2', type: 'Sales', cls: 'SALES', date: '20240303', party: 'Retailer Two', mag: 50, firm: 'Synthetic Co' },
  ],
  items: [
    { voucherId: 1, voucherNo: 'S/1', voucherType: 'Sales', name: 'Item A', directStockGroup: 'Lights', parentStockGroup: 'Lights', rootStockGroup: 'Electrical', stockGroupPath: 'Primary > Electrical > Lights', category: 'LED', qty: 2, mag: 150.5, cls: 'SALES', date: '20240302', party: 'Retailer One', firm: 'Synthetic Co' },
    { voucherId: 2, voucherNo: 'S/2', voucherType: 'Sales', name: 'Item B', directStockGroup: 'Fans', parentStockGroup: 'Fans', rootStockGroup: 'Electrical', stockGroupPath: 'Primary > Electrical > Fans', category: 'Fans', qty: 1, mag: 50, cls: 'SALES', date: '20240303', party: 'Retailer Two', firm: 'Synthetic Co' },
  ],
  ledgers: new Map([
    ['retailer one', { address: 'City One', state: 'Gujarat', priceLevel: 'Retail' }],
    ['retailer two', { address: 'City Two', state: 'Maharashtra', priceLevel: 'Wholesale' }],
  ]),
  ledgerGroupOf(party) {
    return party === 'Retailer One'
      ? { direct: 'Retail', parent: 'Sundry Debtors', salesmen: 'North', root: 'Assets', path: 'Primary > Assets > Sundry Debtors > Retail' }
      : { direct: 'Trade', parent: 'Sundry Debtors', salesmen: 'West', root: 'Assets', path: 'Primary > Assets > Sundry Debtors > Trade' };
  },
};

export default {
  async fetch(request, env) {
    const cleanupKeys = [];
    try {
      if (!env.HISTORY_ARCHIVE) throw new Error('Synthetic grouped-report proof R2 binding is unavailable');
      const codec = await createWorkerHistoricalParquetCodec();
      const projected = projectHistoricalGroupedReportPeriod(warehouse, '202403');
      for (const entry of [
        { family: HISTORICAL_REPORT_VOUCHERS_FAMILY, fields: HISTORICAL_REPORT_VOUCHER_FIELDS, rows: projected.vouchers, sync: 'synthetic-report-vouchers' },
        { family: HISTORICAL_REPORT_ITEMS_FAMILY, fields: HISTORICAL_REPORT_ITEM_FIELDS, rows: projected.items, sync: 'synthetic-report-items' },
      ]) {
        const encoded = await codec.encode({ fields: entry.fields, rows: entry.rows, rowGroupSize: 2 });
        const staged = stagePartition({ companyId: 'synthetic', dataFamily: entry.family, period: '202403', schemaVersion: HISTORICAL_REPORT_SCHEMA_VERSION, version: 1, sourceSyncId: entry.sync, rowCount: entry.rows.length, contentHash: encoded.contentHash, createdAt: '2026-08-13T14:00:00Z' });
        const verified = await uploadAndVerifyHistoricalPartition({ bucket: env.HISTORY_ARCHIVE, codec, manifest: staged, fields: entry.fields, rows: entry.rows });
        await activateHistoricalPartition({ bucket: env.HISTORY_ARCHIVE, verifiedManifest: verified, activatedAt: '2026-08-13T14:01:00Z' });
        cleanupKeys.push(staged.objectKey, historicalActivePointerKey(staged));
      }
      const ledgerOptions = { classes: ['SALES'], groupBy: 'ledgerAddress', range: { from: '20240301', to: '20240331' }, filters: [], compareWith: 'none' };
      const stockOptions = { classes: ['SALES'], groupBy: 'stockGroup', range: { from: '20240301', to: '20240331' }, filters: [], compareWith: 'none' };
      const ledgerHistory = await readHistoricalGroupedReportWarehouse({ bucket: env.HISTORY_ARCHIVE, codec, companyId: 'synthetic', options: ledgerOptions });
      const stockHistory = await readHistoricalGroupedReportWarehouse({ bucket: env.HISTORY_ARCHIVE, codec, companyId: 'synthetic', options: stockOptions });
      const ledgerParity = JSON.stringify(Reports.groupedReport([ledgerHistory], ledgerOptions)) === JSON.stringify(Reports.groupedReport([warehouse], ledgerOptions));
      const stockParity = JSON.stringify(Reports.groupedReport([stockHistory], stockOptions)) === JSON.stringify(Reports.groupedReport([warehouse], stockOptions));
      await env.HISTORY_ARCHIVE.delete(cleanupKeys);
      const cleanupVerified = (await Promise.all(cleanupKeys.map((key) => env.HISTORY_ARCHIVE.head(key)))).every((object) => object === null);
      return Response.json({ ok: true, ledgerParity, stockParity, projectedVoucherRows: projected.vouchers.length, projectedItemRows: projected.items.length, cleanupVerified });
    } catch (error) {
      if (cleanupKeys.length && env.HISTORY_ARCHIVE) {
        try { await env.HISTORY_ARCHIVE.delete(cleanupKeys); } catch (cleanupError) { console.error('Synthetic grouped-report cleanup failed', cleanupError); }
      }
      return Response.json({ ok: false, error: String(error?.stack || error) }, { status: 500 });
    }
  },
};
