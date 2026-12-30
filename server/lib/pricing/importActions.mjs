import { listWorkbookSheets, parseWorkbookSheet } from './importParser.mjs';
import { suggestColumnMapping, requiredFields, allMappableFields, applyMapping } from './importParserCore.mjs';
export { applyMapping };

export function listImportSheets(base64, filename, mimeType) {
  const buffer = Buffer.from(base64, 'base64');
  return listWorkbookSheets(buffer, { filename, mimeType });
}

export function parseImportSheet({ base64, filename, mimeType, sheetIndex, headerRowIndex }) {
  const buffer = Buffer.from(base64, 'base64');
  const parsed = parseWorkbookSheet(buffer, { filename, mimeType, sheetIndex, headerRowIndex });
  const suggestedMapping = suggestColumnMapping(parsed.columns);
  return {
    ...parsed, grid: parsed.grid ? parsed.grid.slice(0, 50) : null,
    suggestedMapping, requiredFields: requiredFields(), mappableFields: allMappableFields(), filename,
  };
}
