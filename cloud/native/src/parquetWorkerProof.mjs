import { createWorkerHistoricalParquetCodec } from './parquetWorkerCodec.mjs';
import { activateHistoricalPartition, historicalActivePointerKey, readActiveHistoricalPartition, uploadAndVerifyHistoricalPartition } from './historicalArchiveStore.mjs';
import { stagePartition } from './lifecyclePolicy.mjs';

const fields = [
  { name: 'id', type: 'INTEGER' },
  { name: 'company_name', type: 'TEXT' },
  { name: 'is_connected', type: 'INTEGER' },
  { name: 'external_key', type: 'TEXT' },
];
const rows = [
  { id: 1, company_name: 'Synthetic One', is_connected: 1, external_key: 'synthetic:one' },
  { id: 2, company_name: 'Synthetic Two', is_connected: 0, external_key: null },
];

export default {
  async fetch(request, env) {
    let staged;
    let pointerKey;
    try {
      if (!env.HISTORY_ARCHIVE) throw new Error('Synthetic proof R2 binding is unavailable');
      const codec = await createWorkerHistoricalParquetCodec();
      const encoded = await codec.encode({ fields, rows, rowGroupSize: 2 });
      staged = stagePartition({ companyId: 'synthetic', dataFamily: 'sales', period: '202403', version: 1, sourceSyncId: 'synthetic-worker-sync-001', rowCount: rows.length, contentHash: encoded.contentHash, createdAt: '2026-08-13T12:00:00Z' });
      pointerKey = historicalActivePointerKey(staged);
      const verified = await uploadAndVerifyHistoricalPartition({ bucket: env.HISTORY_ARCHIVE, codec, manifest: staged, fields, rows });
      const activated = await activateHistoricalPartition({ bucket: env.HISTORY_ARCHIVE, verifiedManifest: verified, activatedAt: '2026-08-13T12:02:00Z' });
      const decoded = await codec.decode({ fields, bytes: encoded.bytes });
      const historical = await readActiveHistoricalPartition({ bucket: env.HISTORY_ARCHIVE, codec, companyId: staged.companyId, dataFamily: staged.dataFamily, period: staged.period, schemaVersion: staged.schemaVersion, fields });
      await env.HISTORY_ARCHIVE.delete([staged.objectKey, pointerKey]);
      const afterDelete = await env.HISTORY_ARCHIVE.head(staged.objectKey);
      return Response.json({ ok: true, rowCount: verified.rowCount, contentHash: encoded.contentHash, exactRoundTrip: JSON.stringify(decoded) === JSON.stringify(rows), historicalReadExact: JSON.stringify(historical?.rows) === JSON.stringify(rows), activeVersion: activated.active.version, pointerKey, cleanupVerified: afterDelete === null });
    } catch (error) {
      if (staged && env.HISTORY_ARCHIVE) {
        try { await env.HISTORY_ARCHIVE.delete([staged.objectKey, pointerKey || historicalActivePointerKey(staged)]); } catch (cleanupError) { console.error('Synthetic historical proof cleanup failed', cleanupError); }
      }
      return Response.json({ ok: false, error: String(error?.stack || error) }, { status: 500 });
    }
  },
};
