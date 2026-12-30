import { safeSegment } from '../../shared/bridgeProtocol.mjs';

const DATASETS = new Set(['normalized-facts', 'analytics-rollup']);

export function historyObjectKey({ companyId, fiscalYear, dataset, revision }) {
  const company = safeSegment(companyId, 'company id');
  const year = String(fiscalYear || '');
  const version = safeSegment(revision, 'history revision');
  if (!/^FY\d{4}-\d{2}$/.test(year)) throw new Error('Invalid fiscal year');
  if (!DATASETS.has(dataset)) throw new Error('Invalid historical dataset');
  return `history/${company}/${year}/${dataset}/${version}.parquet`;
}

export function validateHistoricalPartition({ companyId, fiscalYear, dataset, revision, checksum, contentType }) {
  const key = historyObjectKey({ companyId, fiscalYear, dataset, revision });
  if (!/^[a-f0-9]{64}$/i.test(String(checksum || ''))) throw new Error('Historical partition checksum is invalid');
  if (contentType !== 'application/vnd.apache.parquet') throw new Error('Historical partition must be Parquet');
  return { key, checksum: String(checksum).toLowerCase(), contentType };
}