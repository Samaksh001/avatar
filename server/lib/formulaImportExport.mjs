import ExcelJS from 'exceljs';
import { Readable } from 'stream';
import { importRowsOf } from './formulaImportCore.mjs';

export * from './formulaImportCore.mjs';
export { buildExportWorkbook, buildTemplateWorkbook, buildHistoryWorkbook } from './formulaExportWorkbook.mjs';


export async function parseImportBuffer(buffer, filename) {
  const isCsv = /\.csv$/i.test(filename || '');
  const wb = new ExcelJS.Workbook();
  if (isCsv) {
    await wb.csv.read(Readable.from(buffer.toString('utf8')));
  } else {
    await wb.xlsx.load(buffer);
  }
  const sheet = wb.worksheets[0];
  if (!sheet) return [];
  const rowArrays = [];
  sheet.eachRow({ includeEmpty: true }, (row) => { rowArrays.push((row.values || []).slice(1)); });
  return importRowsOf(rowArrays);
}
