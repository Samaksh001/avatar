const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const RAW_COLUMN = /(^|_)(raw|xml|payload)(_|$)/i;
const MAX_COLUMNS = 256;
const MAX_ROWS_PER_PARTITION = 250_000;
const MAX_ROW_GROUP_SIZE = 10_000;

export const HISTORICAL_PARQUET_FORMAT = 'avatar-normalized-parquet-v1';

function fail(message) { throw new Error(message); }

function assertFields(fields) {
  if (!Array.isArray(fields) || fields.length < 1 || fields.length > MAX_COLUMNS) fail('Invalid historical Parquet field contract');
  const names = new Set();
  return fields.map((field) => {
    const name = String(field?.name || '');
    const type = String(field?.type || '').toUpperCase();
    if (!IDENTIFIER.test(name) || RAW_COLUMN.test(name)) fail('Historical Parquet rejects raw payload columns');
    if (names.has(name)) fail('Historical Parquet field names must be unique');
    names.add(name);
    if (type === 'INTEGER') return Object.freeze({ name, sourceType: type, parquetType: 'int64', nullable: true });
    if (type === 'TEXT') return Object.freeze({ name, sourceType: type, parquetType: 'string', nullable: true });
    fail(`Unsupported historical Parquet field type: ${type}`);
  });
}

function normalizedInteger(value, fieldName) {
  if (value === null) return null;
  if (!Number.isSafeInteger(value)) fail(`Historical integer ${fieldName} must be a safe integer`);
  return value;
}

function normalizedText(value, fieldName) {
  if (value === null) return null;
  if (typeof value !== 'string') fail(`Historical text ${fieldName} must be a string or null`);
  return value;
}

function assertRows(rows, contract) {
  if (!Array.isArray(rows) || rows.length > MAX_ROWS_PER_PARTITION) fail('Historical Parquet partition has an invalid row count');
  const fields = new Set(contract.map((field) => field.name));
  return rows.map((row, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) fail(`Historical Parquet row ${index} must be an object`);
    const names = Object.keys(row);
    if (names.length !== contract.length || names.some((name) => !fields.has(name))) fail(`Historical Parquet row ${index} does not match its field contract`);
    const result = {};
    for (const field of contract) {
      if (!Object.hasOwn(row, field.name)) fail(`Historical Parquet row ${index} is missing ${field.name}`);
      result[field.name] = field.sourceType === 'INTEGER'
        ? normalizedInteger(row[field.name], field.name)
        : normalizedText(row[field.name], field.name);
    }
    return Object.freeze(result);
  });
}

function decodedInteger(value, fieldName) {
  if (value === null) return null;
  if (typeof value === 'bigint') {
    const asNumber = Number(value);
    if (!Number.isSafeInteger(asNumber)) fail(`Historical integer ${fieldName} exceeds JavaScript safe precision`);
    return asNumber;
  }
  if (!Number.isSafeInteger(value)) fail(`Historical integer ${fieldName} decoded incorrectly`);
  return value;
}

export async function sha256Bytes(bytes) {
  if (!(bytes instanceof Uint8Array)) fail('Historical Parquet bytes are required');
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createHistoricalParquetCodec({ writeParquet, readParquet, readMetadata }) {
  if (typeof writeParquet !== 'function' || typeof readParquet !== 'function' || typeof readMetadata !== 'function') {
    fail('Historical Parquet codec functions are required');
  }

  return Object.freeze({
    format: HISTORICAL_PARQUET_FORMAT,
    async encode({ fields, rows, rowGroupSize = MAX_ROW_GROUP_SIZE }) {
      const contract = assertFields(fields);
      const normalizedRows = assertRows(rows, contract);
      const groupSize = Number(rowGroupSize);
      if (!Number.isInteger(groupSize) || groupSize < 1 || groupSize > MAX_ROW_GROUP_SIZE) fail('Invalid historical Parquet row-group size');
      const columns = Object.fromEntries(contract.map((field) => [field.name, normalizedRows.map((row) => row[field.name])]));
      const bytes = await writeParquet(contract.map(({ name, parquetType, nullable }) => ({ name, type: parquetType, nullable })), columns, { compression: 'snappy', rowGroupSize: groupSize, version: 'v1' });
      if (!(bytes instanceof Uint8Array) || bytes.byteLength < 8) fail('Historical Parquet writer returned invalid bytes');
      return Object.freeze({ bytes, contentHash: await sha256Bytes(bytes), rowCount: normalizedRows.length, fields: contract.map(({ name, sourceType }) => Object.freeze({ name, type: sourceType })) });
    },
    async inspect(bytes) {
      const metadata = await readMetadata(bytes);
      const rowCount = Number(metadata?.num_rows ?? metadata?.numRows);
      if (!Number.isSafeInteger(rowCount) || rowCount < 0) fail('Historical Parquet metadata has an invalid row count');
      return Object.freeze({ rowCount, rowGroupCount: Number(metadata?.num_row_groups ?? metadata?.numRowGroups), columns: metadata?.columns || [] });
    },
    async decode({ fields, bytes }) {
      const contract = assertFields(fields);
      const columns = await readParquet(bytes, contract.map((field) => field.name));
      if (!columns || typeof columns !== 'object') fail('Historical Parquet reader returned invalid columns');
      const rowCount = contract.length ? columns[contract[0].name]?.length : 0;
      if (!Number.isSafeInteger(rowCount) || rowCount < 0 || rowCount > MAX_ROWS_PER_PARTITION) fail('Historical Parquet reader returned an invalid row count');
      for (const field of contract) if (!Array.isArray(columns[field.name]) || columns[field.name].length !== rowCount) fail(`Historical Parquet column ${field.name} is invalid`);
      return Object.freeze(Array.from({ length: rowCount }, (_, index) => Object.freeze(Object.fromEntries(contract.map((field) => [field.name, field.sourceType === 'INTEGER' ? decodedInteger(columns[field.name][index], field.name) : normalizedText(columns[field.name][index], field.name)])) )));
    },
  });
}
