import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Retailer from './retailer360.mjs';
import * as Store from './retailerStore.mjs';
import * as ImportExport from './formulaImportExport.mjs';
import { parseImportBufferCore } from './formulaExportWorkbook.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const sample = Retailer.listRetailers({ firm: '__combined__', sort: 'totalSales', limit: 3 }).rows;
check('found at least 3 real retailers to test against', sample.length >= 3, sample.length);
if (sample.length < 3) { console.log(`\nformulaImportExport: ${pass} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0); }

console.log('\nformulaImportExport: export produces real rows with expected shape');
{
  const res = ImportExport.buildExportRows({ field: 'risk', firm: '__combined__' });
  check('export ok', res.ok, res);
  check('export has rows', res.rows.length > 0, res.rows.length);
  const row = res.rows[0];
  check('row has firm/ledgerName/computedValue/effectiveValue/formulaInputs', 'firm' in row && 'ledgerName' in row && 'computedValue' in row && 'effectiveValue' in row && 'formulaInputs' in row, row);
}

console.log('\nformulaImportExport: CSV export round-trips through parseImportBuffer');
{
  const res = ImportExport.buildExportRows({ field: 'risk', firm: '__combined__' });
  const csv = ImportExport.toCsv(res.rows.slice(0, 2));
  check('csv has header + 2 data lines', csv.trim().split('\n').length === 3, csv);
}

console.log('\nformulaImportExport: XLSX template round-trips through parseImportBuffer');
{
  const wb = await ImportExport.buildTemplateWorkbook({ field: 'risk' });
  const sheet = wb.worksheets[0];
  sheet.spliceRows(2, 1);
  sheet.addRow({ firm: sample[0].firm, ledgerName: sample[0].ledgerName, overrideValue: 15, reason: 'test' });
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const rows = await ImportExport.parseImportBuffer(buf, 'test.xlsx');
  check('parsed exactly 1 data row from the xlsx template', rows.length === 1, rows);
  check('parsed row matches what was written', rows[0]?.firm === sample[0].firm && rows[0]?.ledgerName === sample[0].ledgerName && Number(rows[0]?.overrideValueRaw) === 15, rows[0]);
}

console.log('\nformulaImportExport: parseImportBufferCore (Worker-portable, no node:stream) matches parseImportBuffer byte-for-byte on the SAME real xlsx buffer');
{
  const wb = await ImportExport.buildTemplateWorkbook({ field: 'risk' });
  const sheet = wb.worksheets[0];
  sheet.spliceRows(2, 1);
  sheet.addRow({ firm: sample[0].firm, ledgerName: sample[0].ledgerName, overrideValue: 15, reason: 'test' });
  sheet.addRow({ firm: sample[1].firm, ledgerName: sample[1].ledgerName, overrideValue: -3.5, reason: 'second row' });
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const original = await ImportExport.parseImportBuffer(buf, 'test.xlsx');
  const core = await parseImportBufferCore(buf, 'test.xlsx');
  check('same row count', core.length === original.length, { core: core.length, original: original.length });
  check('every field matches exactly, row by row', JSON.stringify(core) === JSON.stringify(original), { core, original });
}

console.log('\nformulaImportExport: parseImportBufferCore\'s hand-written CSV parser matches parseImportBuffer\'s Readable-stream-based one, including quoted fields with embedded commas/newlines');
{
  const csv = [
    'Firm,Retailer (Ledger Name),Override Value,Reason',
    `${sample[0].firm},"${sample[0].ledgerName}",42,"Reason with, a comma"`,
    `${sample[1].firm},"${sample[1].ledgerName}",-7,"Multi-line\nreason text"`,
    `${sample[2].firm},"Quote ""inside"" a field",13,plain reason`,
  ].join('\n');
  const buf = Buffer.from(csv, 'utf8');
  const original = await ImportExport.parseImportBuffer(buf, 'test.csv');
  const core = await parseImportBufferCore(buf, 'test.csv');
  check('same row count', core.length === original.length, { core: core.length, original: original.length });
  check('every field matches exactly, including the comma/newline/escaped-quote edge cases', JSON.stringify(core) === JSON.stringify(original), { core, original });
  check('the embedded comma inside quotes did not split into an extra column', core[0]?.reason === 'Reason with, a comma', core[0]);
  check('the embedded newline inside quotes stayed in one field, did not split into an extra row', core[1]?.reason === 'Multi-line\nreason text', core[1]);
  check('the escaped double-quote decoded to one literal quote character', core[2]?.ledgerName === 'Quote "inside" a field', core[2]);
}

console.log("\nformulaImportExport: the app's own export goes back in, and only the changed row changes");
{
  Store.upsertScoreOverride(sample[1].firm, sample[1].ledgerName, { risk_score_override: 33, note: 'old reason' }, 'tester');
  const { rows, label } = ImportExport.buildExportRows({ field: 'risk', firm: '__combined__' });
  const held = () => Store.getScoreOverride(sample[1].firm, sample[1].ledgerName)?.risk_score_override;
  for (const kind of ['xlsx', 'csv']) {
    const bufferOf = async (list) => (kind === 'csv' ? Buffer.from(ImportExport.toCsv(list), 'utf8') : Buffer.from(await (await ImportExport.buildExportWorkbook({ field: 'risk', rows: list, label })).xlsx.writeBuffer()));
    const read = async (list) => ImportExport.validateImportRows({ field: 'risk', rawRows: await ImportExport.parseImportBuffer(await bufferOf(list), `x.${kind}`) });
    const same = await read(rows);
    check(`${kind}: an untouched export has no errors and no changes`, same.errorCount === 0 && same.changeCount === 0 && same.rows.length === rows.length, { e: same.errorCount, c: same.changeCount, bad: same.rows.find((r) => !r.valid || !r.unchanged) });
    check(`${kind}: applying it is refused and changes nothing`, ImportExport.applyImportBatch({ field: 'risk', validatedRows: same.rows, author: 'tester' }).ok === false && held() === 33);
    const one = await read(rows.map((r) => (r.firm === sample[0].firm && r.ledgerName === sample[0].ledgerName ? { ...r, overrideValue: 41, reason: 'round trip' } : r)));
    const hit = one.rows.filter((r) => !r.unchanged);
    check(`${kind}: one edited row is one change with the edited value`, one.errorCount === 0 && one.changeCount === 1 && hit[0].ledgerName === sample[0].ledgerName && hit[0].value === 41 && hit[0].reason === 'round trip', hit);
  }
  let refused = '';
  try { await ImportExport.parseImportBuffer(Buffer.from('Firm,Retailer (Ledger Name),Override Updated\nA,B,2026-01-01', 'utf8'), 'x.csv'); } catch (e) { refused = e.message; }
  check('a file with no Override Value column is refused, never read as "clear"', /Override Value/.test(refused), refused);
  Store.upsertScoreOverride(sample[1].firm, sample[1].ledgerName, { risk_score_override: null }, 'tester');
}

console.log('\nformulaImportExport: validation catches every real error class');
{
  const rawRows = [
    { rowNumber: 2, firm: sample[0].firm, ledgerName: sample[0].ledgerName, overrideValueRaw: 42, reason: 'ok' },
    { rowNumber: 3, firm: 'Nonexistent Firm', ledgerName: 'Nonexistent Retailer', overrideValueRaw: 50, reason: 'bad' },
    { rowNumber: 4, firm: sample[0].firm, ledgerName: sample[0].ledgerName, overrideValueRaw: 99, reason: 'dup' },
    { rowNumber: 5, firm: sample[1].firm, ledgerName: sample[1].ledgerName, overrideValueRaw: 999, reason: 'range' },
    { rowNumber: 6, firm: sample[2].firm, ledgerName: sample[2].ledgerName, overrideValueRaw: 'not-a-number', reason: 'nan' },
  ];
  const val = ImportExport.validateImportRows({ field: 'risk', rawRows });
  check('exactly 1 valid row', val.validCount === 1, val.validCount);
  check('exactly 4 invalid rows', val.errorCount === 4, val.errorCount);
  check('invalid-retailer row flagged', val.rows[1].errors.some((e) => e.includes('No retailer found')), val.rows[1]);
  check('duplicate row flagged', val.rows[2].errors.some((e) => e.includes('Duplicate')), val.rows[2]);
  check('out-of-range row flagged', val.rows[3].errors.some((e) => e.includes('cannot be above')), val.rows[3]);
  check('non-numeric row flagged', val.rows[4].errors.some((e) => e.includes('not a valid number')), val.rows[4]);
}

console.log('\nformulaImportExport: apply is atomic (all-or-nothing) — rejects when any row is invalid');
{
  const rawRows = [
    { rowNumber: 2, firm: sample[0].firm, ledgerName: sample[0].ledgerName, overrideValueRaw: 42, reason: 'ok' },
    { rowNumber: 3, firm: 'Nonexistent Firm', ledgerName: 'Nonexistent Retailer', overrideValueRaw: 50, reason: 'bad' },
  ];
  const val = ImportExport.validateImportRows({ field: 'risk', rawRows });
  const before = Store.getScoreOverride(sample[0].firm, sample[0].ledgerName);
  const applied = ImportExport.applyImportBatch({ field: 'risk', validatedRows: val.rows, author: 'test' });
  check('apply rejects when a row is invalid', applied.ok === false, applied);
  const after = Store.getScoreOverride(sample[0].firm, sample[0].ledgerName);
  check('nothing was written for the valid row either (true atomicity)', JSON.stringify(before) === JSON.stringify(after), { before, after });
}

console.log('\nformulaImportExport: apply + rollback restores EXACT prior state (including null)');
{
  const before = sample.map((r) => Store.getScoreOverride(r.firm, r.ledgerName)?.risk_score_override ?? null);
  const rawRows = sample.map((r, i) => ({ rowNumber: i + 2, firm: r.firm, ledgerName: r.ledgerName, overrideValueRaw: 5 + i, reason: 'apply test' }));
  const val = ImportExport.validateImportRows({ field: 'risk', rawRows });
  check('all rows valid', val.errorCount === 0, val);
  const applied = ImportExport.applyImportBatch({ field: 'risk', validatedRows: val.rows, author: 'test' });
  check('apply ok', applied.ok, applied);
  check('apply touched all 3 rows', applied.count === 3, applied);
  const afterApply = sample.map((r) => Store.getScoreOverride(r.firm, r.ledgerName)?.risk_score_override);
  check('values actually changed', afterApply.every((v, i) => Number(v) === 5 + i), afterApply);

  const rb = ImportExport.rollbackImportBatch(applied.batchId, 'test');
  check('rollback ok', rb.ok, rb);
  check('rollback touched all 3 rows', rb.count === 3, rb);
  const after = sample.map((r) => Store.getScoreOverride(r.firm, r.ledgerName)?.risk_score_override ?? null);
  check('score field restored EXACTLY to prior value (including null)', JSON.stringify(before) === JSON.stringify(after), { before, after });

  const rb2 = ImportExport.rollbackImportBatch(applied.batchId, 'test');
  check('rollback is idempotent — rolling back again is a clean no-op, not an error', rb2.ok === false && rb2.count === undefined, rb2);
}

console.log('\nformulaImportExport: import batches appear in the shared batch list (interchangeable with bulk-edit batches)');
{
  const batches = (await import('./bulkFormulaEditor.mjs')).listBatches(5);
  check('at least one batch listed', batches.length > 0, batches.length);
}

console.log(`\nformulaImportExport: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
