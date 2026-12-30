const FIELD_SYNONYMS = {
  productCode: ['productcode', 'code', 'itemcode', 'sku', 'skucode', 'productid'],
  importedName: ['productname', 'product', 'name', 'itemname', 'description', 'item'],
  sellingPrice: ['sellingprice', 'price', 'rate', 'sp', 'saleprice', 'sellprice'],
  category: ['category', 'cat', 'group', 'productcategory'],
  unit: ['unit', 'uom', 'units'],
  mrp: ['mrp', 'maxretailprice'],
  dealerPrice: ['dealerprice', 'dealer', 'dp'],
  distributorPrice: ['distributorprice', 'distributor', 'distprice', 'distp'],
  baseCostImported: ['basecost', 'cost', 'costprice', 'cp', 'purchasecost'],
  gstRate: ['gst', 'gstrate', 'gstpercent', 'taxrate', 'tax'],
  hsnCode: ['hsn', 'hsncode', 'hsnsac'],
  effectiveDate: ['effectivedate', 'date', 'validfrom', 'effective'],
  remarks: ['remarks', 'note', 'notes', 'comment', 'comments'],
};
const REQUIRED_FIELDS = ['productCode', 'importedName', 'sellingPrice'];

function cleanHeader(h) {
  return (h || '').toString().toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function suggestColumnMapping(columns) {
  const mapping = {};
  const used = new Set();
  for (const col of columns) {
    const clean = cleanHeader(col);
    let bestField = null;
    for (const [field, synonyms] of Object.entries(FIELD_SYNONYMS)) {
      if (used.has(field)) continue;
      if (synonyms.includes(clean)) { bestField = field; break; }
    }
    if (!bestField) {
      for (const [field, synonyms] of Object.entries(FIELD_SYNONYMS)) {
        if (used.has(field)) continue;
        if (synonyms.some((s) => clean.includes(s) || s.includes(clean))) { bestField = field; break; }
      }
    }
    if (bestField) { mapping[col] = bestField; used.add(bestField); }
  }
  return mapping;
}

export function requiredFields() { return [...REQUIRED_FIELDS]; }
export function allMappableFields() { return Object.keys(FIELD_SYNONYMS); }

const NUM_FIELDS = ['sellingPrice', 'mrp', 'dealerPrice', 'distributorPrice', 'baseCostImported', 'gstRate'];

export function applyColumnMapping(rawRows, columns, mapping) {
  const colIndex = new Map(columns.map((c, i) => [c, i]));
  const mappedCols = new Set(Object.keys(mapping).filter((c) => mapping[c]));
  const unmappedCols = columns.filter((c) => !mappedCols.has(c));
  return rawRows.map((r) => {
    const out = {};
    for (const [col, field] of Object.entries(mapping)) {
      if (!field) continue;
      const idx = colIndex.get(col);
      const raw = idx != null ? r[idx] : '';
      if (NUM_FIELDS.includes(field)) {
        const n = parseFloat(String(raw).replace(/[^0-9.\-]/g, ''));
        out[field] = raw === '' || raw == null ? null : (Number.isFinite(n) ? n : NaN);
      } else {
        out[field] = (raw ?? '').toString().trim();
      }
    }
    if (unmappedCols.length > 0) {
      out.extraColumns = {};
      for (const col of unmappedCols) {
        const idx = colIndex.get(col);
        out.extraColumns[col] = (idx != null ? r[idx] : '' ?? '').toString().trim();
      }
    }
    return out;
  });
}

export function validateImportRows(rows) {
  const issues = []; 
  const codeCount = new Map();
  const seenRowKey = new Set();

  rows.forEach((r, i) => {
    if (!r.importedName) issues.push({ rowIndex: i, field: 'importedName', severity: 'error', message: 'Product name is blank.' });
    if (!r.productCode) issues.push({ rowIndex: i, field: 'productCode', severity: 'warning', message: 'Product code is blank — matching will rely on name only.' });
    if (r.sellingPrice == null || Number.isNaN(r.sellingPrice)) issues.push({ rowIndex: i, field: 'sellingPrice', severity: 'error', message: 'Selling price is missing or not a valid number.' });
    else if (r.sellingPrice < 0) issues.push({ rowIndex: i, field: 'sellingPrice', severity: 'error', message: 'Selling price is negative.' });
    else if (r.sellingPrice === 0) issues.push({ rowIndex: i, field: 'sellingPrice', severity: 'warning', message: 'Selling price is zero.' });

    for (const f of ['mrp', 'dealerPrice', 'distributorPrice', 'baseCostImported']) {
      if (r[f] != null && Number.isNaN(r[f])) issues.push({ rowIndex: i, field: f, severity: 'error', message: `${f} is not a valid number.` });
      else if (r[f] != null && r[f] < 0) issues.push({ rowIndex: i, field: f, severity: 'error', message: `${f} is negative.` });
    }
    if (r.gstRate != null && !Number.isNaN(r.gstRate) && (r.gstRate < 0 || r.gstRate > 100)) {
      issues.push({ rowIndex: i, field: 'gstRate', severity: 'error', message: 'GST rate must be between 0 and 100.' });
    }
    if (r.baseCostImported != null && !Number.isNaN(r.baseCostImported) && r.sellingPrice != null && !Number.isNaN(r.sellingPrice) && r.baseCostImported > 0 && r.sellingPrice < r.baseCostImported) {
      issues.push({ rowIndex: i, field: 'sellingPrice', severity: 'warning', message: `Selling price (₹${r.sellingPrice}) is below the imported base cost (₹${r.baseCostImported}) — likely a loss-making entry.` });
    }
    if (r.productCode) {
      codeCount.set(r.productCode, (codeCount.get(r.productCode) || 0) + 1);
    }
    const rowKey = `${r.productCode}::${normalize(r.importedName)}::${r.sellingPrice}`;
    if (seenRowKey.has(rowKey)) issues.push({ rowIndex: i, field: '_row', severity: 'warning', message: 'Exact duplicate of an earlier row in this file.' });
    seenRowKey.add(rowKey);
  });
  for (const [code, count] of codeCount) {
    if (count > 1) {
      rows.forEach((r, i) => { if (r.productCode === code) issues.push({ rowIndex: i, field: 'productCode', severity: 'error', message: `Product code "${code}" appears ${count} times in this file.` }); });
    }
  }
  const errorCount = issues.filter((x) => x.severity === 'error').length;
  const warningCount = issues.filter((x) => x.severity === 'warning').length;
  return { issues, errorCount, warningCount, rowCount: rows.length, cleanRowCount: rows.length - new Set(issues.filter((x) => x.severity === 'error').map((x) => x.rowIndex)).size };
}
function normalize(s) { return (s || '').toString().toLowerCase().replace(/\s+/g, ' ').trim(); }

export function applyMapping({ columns, rows, mapping }) {
  const typed = applyColumnMapping(rows, columns, mapping);
  const validation = validateImportRows(typed);
  return { rows: typed, validation };
}
